import type {FieldCar} from '../grid';
import type {Track} from '../track';
import type {Car, Race, Team} from '../types';
import {VEHICLE} from '../vehicle';
import {createMastering, type Bus} from './mastering';
import {cameraProfile, clamp, engineBands, kerbFrequency, spatialMix, startLights, still, type ListenerPose, type Vector} from './mix';
import {createMusic} from './music';
import {createPowerUnit, type PositionMix} from './power-unit';
import {createSampleBank, fallbackMotor, gain, loopLayer, retireSource, source, target, type EffectSample, type LoopSample, type Sample} from './samples';
import {carAudioSample, type DriveAudioSample} from './telemetry';

export interface AudioFrame {
 camera: string;
 visible: boolean;
 connected: boolean;
 replay: boolean;
 paused?: boolean;
 listener?: ListenerPose;
 elevation?: (distance: number) => number;
}

const near: PositionMix = {distance: 0, gain: 1, pitch: 1, cutoff: 16000, pan: 0};
const effects: EffectSample[] = ['impact', 'kerb', 'pit-gun', 'pit-jack', 'pit-release', 'flutter', 'pop',
 'red-light', 'lights-out', 'radio-on', 'radio-off', 'shift', 'drs', 'rewind'];
const layers: LoopSample[] = ['gearbox', 'turbo', 'inverter', 'tyre', 'brakes', 'gravel', 'grass', 'skid',
 'wind', 'crowd', 'spray', 'radio-static'];
const cues: Sample[] = ['music-grid', 'music-race', 'music-lights', 'music-finish'];

export function createRaceMixer(context: AudioContext, volume: number, musicEnabled: boolean, drive: boolean) {
 const mix = createMastering(context, volume);
 const samples = createSampleBank(context);
 const score = createMusic(context, samples, mix.buses.music);
 score.enable(musicEnabled);
 const fallback = fallbackMotor(context);
 const own = createPowerUnit(context, samples, mix, fallback, 0, true);
 const rival = !drive && createPowerUnit(context, samples, mix, fallback, 9, true);
 const field = drive ? [] : [16, 25].map(seed => createPowerUnit(context, samples, mix, fallback, seed, false));
 const surfacePan = context.createStereoPanner();
 surfacePan.connect(mix.buses.surface);
 const tyre = loopLayer(context, samples, 'tyre', surfacePan, 2);
 const brakes = loopLayer(context, samples, 'brakes', surfacePan, 4);
 const gravel = loopLayer(context, samples, 'gravel', surfacePan, 6);
 const grass = loopLayer(context, samples, 'grass', surfacePan, 7);
 const skid = loopLayer(context, samples, 'skid', surfacePan, 8);
 const wind = loopLayer(context, samples, 'wind', mix.buses.aeroWeather);
 const windFilter = context.createBiquadFilter();
 windFilter.type = 'lowpass';
 windFilter.connect(mix.buses.aeroWeather);
 const spray = loopLayer(context, samples, 'spray', windFilter, 2);
 const rain = loopLayer(context, samples, 'spray', mix.buses.aeroWeather, 6);
 const crowd = loopLayer(context, samples, 'crowd', mix.buses.aeroWeather, 1);
 const staticBed = loopLayer(context, samples, 'radio-static', mix.buses.radioUi, 3);

 let previousGear = 0, throttle = 0, shiftReady = true, drs = false, pit: Car['pit'] = 'none';
 let service = -1, lastFlutter = -1, lights = -1, lastPhase: Race['phase'] | undefined, previousTeam: Team | undefined;
 let previousTick = -1, wasReplay = false, previousTime = 0;
 let wheelPhase = 0, previousSurfaceTime = 0;
 let duckUntil = 0, transientDuck = 0, radio = false, disposed = false, musicReady = musicEnabled;
 const kerbNext = [0, 0];
 const heard: Record<Team, number> = {a: -1, b: -1};
 const flatSpots: Record<Team, number> = {a: 0, b: 0};
 let previousListener: {position: Vector; time: number; camera: string} | undefined;
 let visibility = volume > 0, cueGeneration = 0;
 const oneShots = new Map<AudioBufferSourceNode, GainNode>();

 if (musicEnabled) for (const id of cues) void samples.load(id);
 for (const band of engineBands) void samples.load(band.id);
 for (const id of [...effects, ...layers]) void samples.load(id);

 function playBuffer(buffer: AudioBuffer, bus: Bus, amount: number, rate: number, pan: number, delay: number, dry = true) {
  const level = gain(context, amount);
  const stereo = context.createStereoPanner();
  stereo.pan.value = clamp(pan, -.96, .96);
  level.connect(stereo).connect(mix.buses[bus]);
  const reflection = dry ? undefined : gain(context, .15);
  if (reflection) stereo.connect(reflection).connect(mix.reverbs.circuit);
  const voice = source(context, buffer, level, false, context.currentTime + delay, rate);
  oneShots.set(voice, level);
  voice.onended = () => {
   oneShots.delete(voice);
   voice.disconnect(); level.disconnect(); stereo.disconnect(); reflection?.disconnect();
  };
 }

 function cue(id: EffectSample, amount = .22, bus: Bus = 'fx', rate = 1, pan = 0, delay = 0) {
  if (disposed || !visibility || amount <= .002) return;
  const buffer = samples.get(id);
  if (buffer) playBuffer(buffer, bus, amount, rate, pan, delay, bus === 'radioUi');
  else {
   const expires = performance.now() + 210, generation = cueGeneration;
   void samples.load(id).then(ready => {
    if (ready && !disposed && visibility && generation === cueGeneration && performance.now() < expires)
     playBuffer(ready, bus, amount, rate, pan, delay, bus === 'radioUi');
   });
  }
 }

 function duck(amount: number, seconds: number) {
  const now = context.currentTime;
  transientDuck = Math.max(now < duckUntil ? transientDuck : 0, amount);
  duckUntil = Math.max(duckUntil, now + seconds);
  applyDuck();
 }

 function applyDuck() {
  const amount = Math.max(radio ? .90 : 0, context.currentTime < duckUntil ? transientDuck : 0);
  mix.duck(amount);
  score.duck(amount);
 }

 function radioGate(on: boolean) {
  if (radio === on) return;
  radio = on;
  if (on && visibility) staticBed(.040, 1, .02);
  else staticBed.stop();
  cue(on ? 'radio-on' : 'radio-off', .19, 'radioUi');
  applyDuck();
 }

 function kerbs(sample: DriveAudioSample, position: PositionMix) {
  const now = context.currentTime, buffer = samples.get('kerb');
  if (!buffer) return;
  const hz = kerbFrequency(sample.speed);
  const heights = [sample.kerbLeft, sample.kerbRight];
  for (let side = 0; side < heights.length; side++) {
   if (heights[side] < .012 || hz < 5) { kerbNext[side] = 0; continue; }
   const period = 1 / hz;
   kerbNext[side] = Math.max(now, kerbNext[side]);
   while (kerbNext[side] < now + .032) {
    const age = kerbNext[side] - now;
    const rate = (1.14 + .08 * Math.sin(kerbNext[side] * 67 + side)) * position.pitch;
    const amount = .092 * clamp(heights[side] / .067) * position.gain * clamp(38 / hz, .29, 1);
    const pan = position.pan + (side === 0 ? -.67 : .67) * (drive ? 1 : .45);
    playBuffer(buffer, 'surface', amount, rate, pan, age);
    kerbNext[side] += period;
   }
  }
 }

 function surface(sample: DriveAudioSample, profile: ReturnType<typeof cameraProfile>, position: PositionMix, team: Team) {
  const now = context.currentTime, speed = clamp(sample.speed / 93), grip = Math.max(sample.wheelspin, sample.lockup, sample.lateralSlip);
  const level = position.gain;
  target(surfacePan.pan, position.pan, now);
  if (sample.pit === 'stopped') flatSpots[team] = 0;
  else flatSpots[team] = Math.max(flatSpots[team], sample.lockup * .62);
  const wheelHz = sample.speed / (2 * Math.PI * VEHICLE.tyreRadius);
  wheelPhase = (wheelPhase + clamp(now - previousSurfaceTime, 0, .05) * wheelHz) % 1;
  previousSurfaceTime = now;
  const flat = flatSpots[team] * speed * (.22 + .78 * Math.sin(wheelPhase * Math.PI) ** 4);
  const shoulder = sample.runoff === 'asphalt' ? .06 * speed : 0;
  tyre((grip ** 1.45 * .29 + .083 * flat + shoulder) * level * clamp((sample.speed + sample.wheelspin * 12) / 25),
   (.82 + .35 * grip) * position.pitch, flat > .015 ? .017 : .05);
  brakes(sample.brake ** 2 * (.094 + sample.lockup * .083) * clamp((sample.speed - 12) / 40) * level, (.78 + speed * .37) * position.pitch);
  gravel(sample.runoff === 'gravel' ? speed ** .65 * .35 * level : 0, .66 + speed * .55);
  grass(sample.runoff === 'grass' ? speed ** .73 * .29 * level : 0, .69 + speed * .48);
  skid(sample.sparks * .26 * level, .87 + speed * .43);
  wind(speed ** 1.85 * profile.wind * .26 * (drive ? 1 : .75), .79 + speed * .35);
  target(windFilter.frequency, 2200 + speed * 10200, now, .08);
  spray(sample.wetness * speed ** 1.30 * .40 * level, .69 + speed * .53);
  kerbs(sample, position);
 }

 function carEffects(sample: DriveAudioSample, position: PositionMix) {
  const now = context.currentTime, {gain: level, pan, pitch} = position;
  if (previousGear > 0 && sample.gear > 0 && previousGear !== sample.gear) {
   cue('pop', (sample.gear < previousGear ? .28 : .13) * level, 'fx', pitch, pan);
  }
  if (throttle > .64 && sample.throttle < .27 && sample.rpm > 7100 && now - lastFlutter > .42) {
   cue('flutter', .23 * level, 'fx', pitch, pan);
   if (sample.rpm > 9900) cue('pop', .15 * level, 'fx', pitch * .88, pan, .079);
   lastFlutter = now;
  }
  if (sample.drs && !drs && drive) cue('drs', .18, 'radioUi');
  if (drive && sample.rpm >= 11750 && sample.gear < 8 && shiftReady) {
   cue('shift', .14, 'radioUi');
   shiftReady = false;
  } else if (sample.rpm < 11000 || sample.gear !== previousGear) shiftReady = true;
  if (sample.pit === 'stopped') {
   const next = sample.pitTime < .31 ? 0 : sample.pitTime < 1.36 ? 1 : sample.pitTime < 2.19 ? 2 : 3;
   if (next !== service) {
    if (next === 0) cue('pit-jack', .31 * level, 'fx', 1.13, pan);
    if (next === 1 || next === 2) {
     for (let corner = 0; corner < 4; corner++) {
      cue('pit-gun', .25 * level, 'fx', .89 + corner * .081, pan + (corner % 2 ? .53 : -.53), corner * .084);
     }
     if (level > .12) duck(.53, .58);
    }
    if (next === 3) cue('pit-jack', .42 * level, 'fx', .81, pan);
    service = next;
   }
  } else {
   if (pit === 'stopped' && sample.pit === 'exit') cue('pit-release', .30 * level, 'fx', 1, pan);
   service = -1;
  }
  drs = sample.drs;
  throttle = sample.throttle;
  previousGear = sample.gear;
  pit = sample.pit;
 }

 function quietCars() {
  own.quiet();
  if (rival) rival.quiet();
  for (const voice of field) voice.quiet();
  tyre.stop(); brakes.stop(); gravel.stop(); grass.stop(); skid.stop(); wind.stop(); spray.stop();
  kerbNext.fill(0);
  wheelPhase = 0;
  previousSurfaceTime = 0;
  previousGear = 0;
  throttle = 0;
  pit = 'none';
  service = -1;
 }

 function retireEffects() {
  cueGeneration++;
  for (const [voice, level] of oneShots) retireSource(voice, level, context.currentTime);
  oneShots.clear();
 }

 function setVisible(on: boolean) {
  on = on && volume > 0;
  if (visibility === on) return;
  visibility = on;
  if (on) return;
  score.update({phase: 'lobby', visible: false, finalLap: false, replay: false});
  quietCars(); crowd.stop(); rain.stop(); staticBed.stop();
  retireEffects();
  radio = false;
  duckUntil = 0;
  previousListener = undefined;
  applyDuck();
 }

 function update(race: Race, team: Team, track: Track, frame: AudioFrame) {
  if (disposed) return;
  setVisible(frame.visible && frame.connected && volume > 0);
  const playing = visibility && !frame.paused && (race.phase === 'racing' || race.phase === 'lights' || frame.replay);
  const timelineChanged = race.tick < previousTick || frame.replay !== wasReplay;
  if (timelineChanged) {
   retireEffects();
   duckUntil = 0;
   heard.a = heard.b = -1;
   flatSpots.a = flatSpots.b = 0;
   lights = -1;
   if (frame.replay && !wasReplay && visibility) cue('rewind', .30, 'radioUi');
  }
  if (timelineChanged || team !== previousTeam) {
   quietCars();
   previousListener = undefined;
   shiftReady = true;
   drs = false;
  }
  previousTeam = team;
  previousTick = race.tick;
  wasReplay = frame.replay;
  score.update({
   phase: race.phase, finalLap: race.cars[team].lap + 1 >= race.laps,
   visible: visibility, paused: frame.paused, replay: frame.replay,
  });
  applyDuck();
  if (radio && visibility) staticBed(.040, 1, .02);
  if (!frame.replay && race.phase === 'lights') {
   const count = startLights(race.countdown);
   if (visibility && count > Math.max(0, lights)) cue('red-light', .29, 'radioUi');
   lights = count;
  } else if (visibility && !frame.replay && race.phase === 'racing' && lastPhase === 'lights') {
   cue('lights-out', .30, 'radioUi');
   duck(.54, .38);
  } else lights = -1;
  lastPhase = race.phase;
  const car = race.cars[team], sample = carAudioSample(car, race, track);
  const profile = cameraProfile(frame.camera);
  rain(visibility ? sample.rain * .19 : 0, .77 + .26 * sample.rain);
  crowd(visibility ? (profile.spatial ? .13 : .033) * (race.phase === 'finished' ? 1.35 : 1) : 0);
  if (!playing) { quietCars(); previousListener = undefined; return; }

  const elevation = frame.elevation;
  function location(c: FieldCar): Vector {
   return {...track.pointAt(c.distance, c.offset), y: (elevation?.(c.distance) ?? 0) + .58};
  }
  const carPosition = location(car);
  const tangent = track.tangentAt(car.distance);
  const mapPosition = {x: carPosition.x - tangent.x * 17 + tangent.z * 16, y: carPosition.y + 9,
   z: carPosition.z - tangent.z * 17 - tangent.x * 16};
  const listener = frame.listener ?? {position: profile.spatial ? mapPosition : carPosition, right: {x: tangent.z, y: 0, z: -tangent.x}};
  const now = context.currentTime;
  const elapsed = now - (previousListener?.time ?? now);
  let listenerVelocity = still;
  if (previousListener && previousListener.camera === frame.camera && elapsed > .005 && elapsed < .17) {
   const prior = previousListener.position;
   const delta = {x: listener.position.x - prior.x, y: listener.position.y - prior.y, z: listener.position.z - prior.z};
   if (Math.hypot(delta.x, delta.y, delta.z) < 120 * elapsed) {
    listenerVelocity = {x: delta.x / elapsed, y: delta.y / elapsed, z: delta.z / elapsed};
   }
  }
  if (elapsed > .005 || !previousListener || previousListener.camera !== frame.camera) {
   previousListener = {camera: frame.camera, position: {...listener.position}, time: now};
  }
  function positionFor(c: FieldCar, position = location(c)) {
   const t = track.tangentAt(c.distance), lateral = c.lateralVelocity ?? 0;
   const y = elevation ? (elevation(c.distance + 4) - elevation(c.distance - 4)) / 8 * c.speed : 0;
   return spatialMix(listener, position, {x: t.x * c.speed - t.z * lateral, y, z: t.z * c.speed + t.x * lateral}, listenerVelocity);
  }
  const spatial = profile.spatial ? positionFor(car, carPosition) : near;
  const street = track.id === 'las-vegas';
  own.update(sample, profile, spatial, street);
  surface(sample, profile, spatial, team);
  carEffects(sample, spatial);

  function impact(car: Car, position: PositionMix) {
   const time = car.lastImpact?.time ?? -1;
   if (time < 0 || time === heard[car.team] || time > race.time) return;
   heard[car.team] = time;
   if (race.time - time > Math.min(.95, Math.max(.29, (race.time - previousTime) * 1.2))) return;
   const severity = clamp(Math.max(...(car.damage ?? [.18])) * 1.35, .22, 1);
   cue('impact', (.41 + severity * .63) * position.gain, 'fx', .98 - severity * .16, position.pan);
   if (position.gain > .1) duck(.51 + severity * .28, .58);
  }
  impact(car, spatial);
  const otherCar = race.cars[team === 'a' ? 'b' : 'a'];
  if (rival) {
   const otherSpatial = positionFor(otherCar);
   rival.update(carAudioSample(otherCar, race, track), profile, otherSpatial, street, .65);
   impact(otherCar, otherSpatial);
  }
  previousTime = race.time;
  if (!field.length) return;
  let first: {car: FieldCar; position: Vector; metres: number} | undefined;
  let second: typeof first;
  for (const candidate of race.field) {
   if (candidate.speed < 8) continue;
   const position = location(candidate);
   const metres = Math.hypot(position.x - listener.position.x, position.y - listener.position.y, position.z - listener.position.z);
   if (metres > 170) continue;
   if (!first || metres < first.metres) { second = first; first = {car: candidate, position, metres}; }
   else if (!second || metres < second.metres) second = {car: candidate, position, metres};
  }
  [first, second].forEach((entry, index) => {
   if (!entry) { field[index].quiet(); return; }
   const fieldCar = entry.car;
   const speed = fieldCar.speed, gear = clamp(1 + Math.floor((speed - 16) / 10), 1, 8);
   const rpm = 5000 + clamp(speed / 87) * 6700;
   field[index].update({speed, gear, rpm, throttle: fieldCar.harvesting ? .2 : .73,
    ersPower: 0, onRevLimiter: false, pitLimit: false}, profile, positionFor(fieldCar, entry.position), street, index ? .45 : .66);
  });
 }

 return {
  update, cue, radioGate,
  setVolume(value: number) {
   volume = value;
   mix.volume(value);
   if (!value) setVisible(false);
  },
  setMusic(enabled: boolean) {
   if (enabled && !musicReady) { musicReady = true; for (const id of cues) void samples.load(id); }
   score.enable(enabled);
  },
  setVisible,
  dispose() {
   if (disposed) return;
   mix.volume(0);
   setVisible(false);
   disposed = true;
   score.dispose();
   samples.dispose();
  },
 };
}
export type RaceMixer = ReturnType<typeof createRaceMixer>;
