import {FEEL} from '../feel-tuning';
import {contactNames, type FieldCar} from '../grid';
import {cornerOffsets, serviceClock} from '../pit-service';
import type {Track} from '../track';
import type {Car, Race, Team} from '../types';
import {automaticGear, engineRpm, VEHICLE} from '../vehicle';
import {createMastering, type Bus} from './mastering';
import {cameraProfile, clamp, engineBands, kerbFrequency, spatialMix, startLights, still, type ListenerPose, type Vector} from './mix';
import {createMusic} from './music';
import {createPowerUnit, type PositionMix} from './power-unit';
import {createRadioVoice, type RadioSpeech} from './radio';
import {createSampleBank, fallbackMotor, gain, loopLayer, retireSource, source, target, type EffectSample, type LoopSample} from './samples';
import {carAudioSample, type DriveAudioSample} from './telemetry';

export type CockpitTone = 'drs-ready' | 'shift' | 'ui-click' | 'deny' | 'pb' | 'warning' | 'chequered';

const TONE_PATTERNS: Record<CockpitTone, readonly {freq: number; ms: number; delayMs?: number; gain: number; type?: OscillatorType}[]> = {
 'drs-ready': [
  {freq: 1760, ms: 42, gain: 0.14, type: 'sine'},
  {freq: 2093, ms: 58, delayMs: 52, gain: 0.16, type: 'sine'},
 ],
 shift: [{freq: 1480, ms: 34, gain: 0.11, type: 'triangle'}],
 'ui-click': [{freq: 920, ms: 20, gain: 0.08, type: 'triangle'}],
 deny: [
  {freq: 260, ms: 46, gain: 0.11, type: 'sawtooth'},
  {freq: 195, ms: 62, delayMs: 54, gain: 0.10, type: 'sawtooth'},
 ],
 pb: [
  {freq: 880, ms: 65, gain: 0.13, type: 'sine'},
  {freq: 1318.5, ms: 120, delayMs: 70, gain: 0.15, type: 'sine'},
 ],
 warning: [
  {freq: 640, ms: 48, gain: 0.12, type: 'square'},
  {freq: 640, ms: 48, delayMs: 68, gain: 0.11, type: 'square'},
 ],
 chequered: [
  {freq: 523.25, ms: 160, gain: 0.11, type: 'triangle'},
  {freq: 659.25, ms: 190, delayMs: 75, gain: 0.11, type: 'triangle'},
  {freq: 783.99, ms: 260, delayMs: 150, gain: 0.13, type: 'sine'},
 ],
};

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
const effects: EffectSample[] = ['impact', 'contact', 'shift-up', 'shift-down', 'kerb', 'pit-gun', 'pit-jack', 'pit-release',
 'red-light', 'lights-out', 'radio-on', 'radio-off', 'drs', 'tyre-pickup', 'rewind'];
const layers: LoopSample[] = ['engine-body', 'gearbox', 'turbo', 'inverter', 'tyre', 'tyre-roll', 'brakes', 'gravel', 'grass', 'skid',
 'wind', 'crowd', 'rain', 'spray', 'radio-static'];
// Trigger once when the simulation crosses the same cues that drive the hands
// and centre locks. A seek into a repair hold must not replay every wheel gun.
const wheelCues: readonly [number, EffectSample, number, number][] = [
 [.17, 'pit-gun', .24, 1], [.49, 'pit-socket', .16, 1], [1.62, 'pit-seat', .28, 1], [1.71, 'pit-torque', .23, 1.36],
];

export function createRaceMixer(context: AudioContext, volume: number, musicEnabled: boolean, drive: boolean) {
 const mix = createMastering(context, volume);
 const samples = createSampleBank(context);
 const score = createMusic(context, samples, mix.buses.music);
 score.enable(musicEnabled);
 const fallback = fallbackMotor(context);
 const own = createPowerUnit(context, samples, mix, fallback, 0, true);
 const rival = createPowerUnit(context, samples, mix, fallback, 9, !drive);
 const field = (drive ? [16, 25] : [16, 25, 34]).map(seed => ({
  index: -1,
  engine: createPowerUnit(context, samples, mix, fallback, seed, false),
 }));
 // Only two or three opponent voices can sound. Keep a bounded nearest
 // list instead of sorting and slicing the whole field on every audio tick.
 type FieldVoice = {index: number; position: Vector; metres: number; order: number};
 const closest: FieldVoice[] = [];
 const locations: FieldVoice[] = [];
 const surfacePan = context.createStereoPanner();
 surfacePan.connect(mix.buses.surface);
 const tyre = loopLayer(context, samples, 'tyre', surfacePan, 2);
 const rolling = loopLayer(context, samples, 'tyre-roll', surfacePan, 5);
 const brakes = loopLayer(context, samples, 'brakes', surfacePan, 4);
 const runoffPan = context.createStereoPanner();
 runoffPan.connect(mix.buses.surface);
 const gravel = loopLayer(context, samples, 'gravel', runoffPan, 6);
 const grass = loopLayer(context, samples, 'grass', runoffPan, 7);
 const skid = loopLayer(context, samples, 'skid', surfacePan, 8);
 // Only the airborne microphone carries the turbine and blade noise.
 // Leaving the camera retires the source rather than playing a silent loop.
 const rotor = loopLayer(context, samples, 'rotor', mix.buses.aeroWeather);
 let safetyVoice: {pan: StereoPannerNode; engine: ReturnType<typeof loopLayer>} | undefined;
 const wind = loopLayer(context, samples, 'wind', mix.buses.aeroWeather);
 const windFilter = context.createBiquadFilter();
 windFilter.type = 'lowpass';
 windFilter.connect(mix.buses.aeroWeather);
 const spray = loopLayer(context, samples, 'spray', windFilter, 2);
 const rain = loopLayer(context, samples, 'rain', mix.buses.aeroWeather, 6);
 const crowd = loopLayer(context, samples, 'crowd', mix.buses.aeroWeather, 1);
 const staticBed = loopLayer(context, samples, 'radio-static', mix.buses.radioUi, 3);
 const voiceover = createRadioVoice(context, mix.buses.radioUi, samples, radioGate);

 let drs = false, pit: Car['pit'] = 'none';
 let service = -1, lights = -1, lastPhase: Race['phase'] | undefined, previousTeam: Team | undefined;
 let previousTick = -1, wasReplay = false, wasPaused = false, previousTime = 0;
 let wheelPhase = 0, previousSurfaceTime = 0;
 let roughTrack: {since: number; side: number} | undefined;
 let duckUntil = 0, transientDuck = 0, radio = false, disposed = false, scoring = musicEnabled;
 const kerbNext = [0, 0];
 const heard = new Float64Array(contactNames.length).fill(-1);
 let lastBrush = -1;
 const railTime = new Float64Array(2).fill(-10), railSide = new Int8Array(2);
 const flatSpots: Record<Team, number> = {a: 0, b: 0};
 let previousListener: {position: Vector; time: number; camera: string} | undefined;
 let visibility = volume > 0, cueGeneration = 0;
 const oneShots = new Map<AudioBufferSourceNode, GainNode>();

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
  const dry = bus === 'radioUi';
  if (buffer) playBuffer(buffer, bus, amount, rate, pan, delay, dry);
  else {
   const expires = performance.now() + 210, generation = cueGeneration;
   void samples.load(id).then(ready => {
    if (ready && !disposed && visibility && generation === cueGeneration && performance.now() < expires)
     playBuffer(ready, bus, amount, rate, pan, delay, dry);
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
  const onPavement = sample.runoff !== 'gravel' && sample.runoff !== 'grass';
  const runoffSpread = profile.spatial ? .23 : .46;
  if (!onPavement) {
   const roughPan = position.pan + sample.runoffSide * runoffSpread;
   target(runoffPan.pan, clamp(roughPan, -.92, .92), now);
   roughTrack ??= {since: now, side: sample.runoffSide};
  } else if (roughTrack) {
   if (sample.pit === 'none' && sample.speed > 15 && now - roughTrack.since >= .12) {
    const pan = position.pan + roughTrack.side * runoffSpread;
    cue('tyre-pickup', (.24 + speed * .29) * level, 'surface', (.92 + speed * .22) * position.pitch, pan);
   }
   roughTrack = undefined;
  }
  rolling(onPavement ? speed ** .8 * .24 * (1 - .75 * sample.wetness) * level : 0, (.66 + speed * .65) * position.pitch);
  tyre(onPavement ? (grip ** 1.45 * .29 + .083 * flat + shoulder) * level * clamp((sample.speed + sample.wheelspin * 12) / 25) : 0,
   (.82 + .35 * grip) * position.pitch, flat > .015 ? .017 : .05);
  brakes(sample.brake ** 2 * (.094 + sample.lockup * .083) * clamp((sample.speed - 12) / 40) * level, (.78 + speed * .37) * position.pitch);
  gravel(sample.runoff === 'gravel' ? speed ** .65 * .35 * level : 0, (.66 + speed * .55) * position.pitch);
  grass(sample.runoff === 'grass' ? speed ** .73 * .29 * level : 0, (.69 + speed * .48) * position.pitch);
  skid(sample.sparks * .26 * level, .87 + speed * .43);
  wind(speed ** 1.85 * profile.wind * .26 * (drive ? 1 : .75), .79 + speed * .35);
  target(windFilter.frequency, 2200 + speed * 10200, now, .08);
  spray(onPavement ? sample.wetness * speed ** 1.30 * .40 * level : 0, .69 + speed * .53);
  kerbs(sample, position);
 }

 function carEffects(sample: DriveAudioSample, position: PositionMix, pitClock: number) {
  const {gain: level, pan} = position;
  if (sample.drs && !drs && drive) cue('drs', .18, 'radioUi');
  if (sample.pit === 'entry' && pit !== 'entry') {
   for (const [, id] of wheelCues) void samples.load(id);
  }
  if (sample.pit === 'stopped') {
   const previous = Math.max(service, pitClock - .19);
   if (previous < .08 && pitClock >= .08) cue('pit-jack', .31 * level, 'fx', 1.13, pan);
   if (pitClock > previous && level > .01) {
    let tools = false;
    for (let i = 0; i < 4; i++) {
     const offset = cornerOffsets[i];
     for (const [at, id, amount, rate] of wheelCues) {
      if (previous >= at + offset || pitClock < at + offset) continue;
      const side = i % 2 ? .46 : -.46;
      cue(id, amount * level * (i < 2 ? 1 : .83), 'fx', rate * (.93 + .047 * i), pan + side);
      tools = true;
     }
    }
    if (tools && level > .12) duck(.50, .40);
   }
   if (previous < 2.34 && pitClock >= 2.34) cue('pit-jack', .42 * level, 'fx', .81, pan);
   service = pitClock;
  } else {
   if (pit === 'stopped' && sample.pit === 'exit') cue('pit-release', .30 * level, 'fx', 1, pan);
   service = -1;
  }
  drs = sample.drs;
  pit = sample.pit;
 }

 function quietCars() {
  safetyVoice?.engine.stop();
  own.quiet();
  rival.quiet();
  for (const slot of field) {
   slot.engine.quiet();
   slot.index = -1;
  }
  tyre.stop(); rolling.stop(); brakes.stop(); gravel.stop(); grass.stop(); skid.stop(); wind.stop(); spray.stop();
  kerbNext.fill(0);
  wheelPhase = 0;
  previousSurfaceTime = 0;
  roughTrack = undefined;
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
  quietCars(); rotor.stop(); crowd.stop(); rain.stop(); staticBed.stop();
  retireEffects();
  voiceover.stop();
  duckUntil = 0;
  previousListener = undefined;
  applyDuck();
 }

 function update(race: Race, team: Team, track: Track, frame: AudioFrame) {
  if (disposed) return;
  setVisible(frame.visible && frame.connected && volume > 0);
  const playing = visibility && !frame.paused && (race.phase === 'racing' || race.phase === 'lights' || frame.replay);
  const paused=!!frame.paused;
  if(paused&&!wasPaused){
   retireEffects();staticBed.stop();
   duckUntil=0;
  }
  wasPaused=paused;
  const timelineChanged = race.tick < previousTick || frame.replay !== wasReplay;
  if (timelineChanged) {
   if(frame.replay)voiceover.stop();
   retireEffects();
   duckUntil = 0;
   heard.fill(-1);
   lastBrush = -1;
   railTime.fill(-10);
   flatSpots.a = flatSpots.b = 0;
   lights = -1;
   if (frame.replay && !wasReplay && visibility && !paused) cue('rewind', .30, 'radioUi');
  }
  if (timelineChanged || team !== previousTeam) {
   quietCars();
   previousListener = undefined;
   drs = false;
  }
  previousTeam = team;
  previousTick = race.tick;
  wasReplay = frame.replay;
  // Stay with the driver in Drive and the leader in the broadcast. Camera
  // cuts between cars on different laps must not restart the music.
  const car = race.cars[team];
  let distance = car.distance;
  if (!drive && race.phase === 'racing' && !frame.replay) {
   distance = Math.max(race.cars.a.distance, race.cars.b.distance);
   for (const entry of race.field) if (entry.distance > distance) distance = entry.distance;
  }
  const finish = race.laps * track.LENGTH;
  const flag = race.phase === 'racing' && (drive ? car.finishTime !== null : distance >= finish);
  const finalLap = distance >= finish - track.LENGTH || (drive && car.lap + 1 >= race.laps);
  // Pre-roll only the next start cue. Other scores load at their own cut.
  if (visibility && scoring && race.phase === 'lights' && lastPhase !== 'lights')
   void samples.load(race.laps === 1 ? 'music-last-lap' : 'music-race');
  score.update({
   phase: flag ? 'finished' : race.phase, finalLap,
   visible: visibility, paused: frame.paused, replay: frame.replay,
  });
  applyDuck();
  if (radio && visibility && !frame.paused) staticBed(.040, 1, .02);
  if (!frame.replay && race.phase === 'lights') {
   const count = startLights(race.countdown);
   if (visibility && count > Math.max(0, lights)) cue('red-light', .29, 'radioUi');
   lights = count;
  } else if (visibility && !frame.replay && race.phase === 'racing' && lastPhase === 'lights') {
   cue('lights-out', .30, 'radioUi');
   duck(.54, .38);
  } else lights = -1;
  lastPhase = race.phase;
  if(paused&&frame.replay){
   rotor.stop();rain.stop();crowd.stop();quietCars();previousListener=undefined;
   // Silent seeking establishes a new baseline. A previously heard impact
   // or torque pulse behind the playhead must not fire on resume.
   heard[0]=race.cars.a.lastImpact?.time??-1;heard[1]=race.cars.b.lastImpact?.time??-1;
   for(let i=0;i<race.field.length;i++)heard[i+2]=race.field[i].lastImpact?.time??-1;
   pit=race.cars[team].pit;service=serviceClock(race.cars[team]);drs=race.cars[team].drs;
   previousTime=race.time;
   return;
  }
  const sample = carAudioSample(car, race, track);
  const profile = cameraProfile(frame.camera);
  if (playing && frame.camera === 'helicopter') rotor(.16, 1, .18);
  else rotor.stop();
  rain(visibility && !frame.paused ? sample.rain * (profile.spatial ? .27 : .19) : 0, .91 + .14 * sample.rain);
  const station = track.wrap(car.distance);
  const pitStraight = Math.min(station, track.LENGTH - station);
  const grandstand = clamp(1 - pitStraight / 460);
  const crowdLevel = profile.spatial ? .045 + .13 * grandstand : .018 + .065 * grandstand;
  crowd(visibility && !frame.paused ? crowdLevel * (flag || race.phase === 'finished' ? 1.35 : 1) : 0, 1, .24);
  if (!playing) { quietCars(); previousListener = undefined; return; }

  const elevation = frame.elevation;
  function location(c: FieldCar): Vector {
   return {...track.pointAt(c.distance, c.offset), y: (elevation?.(c.distance) ?? 0) + .58};
  }
  const carPosition = location(car);
  const tangent = track.tangentAt(car.distance);
  const mapPosition = {x: carPosition.x - tangent.x * 17 + tangent.z * 16, y: carPosition.y + 9,
   z: carPosition.z - tangent.z * 17 - tangent.x * 16};
  const yaw = car.heading || 0;
  const forward = profile.spatial ? {x: carPosition.x - mapPosition.x, z: carPosition.z - mapPosition.z}
   : {x: tangent.x * Math.cos(yaw) + tangent.z * Math.sin(yaw), z: tangent.z * Math.cos(yaw) - tangent.x * Math.sin(yaw)};
  const horizontal = Math.hypot(forward.x, forward.z);
  const listener = frame.listener ?? {position: profile.spatial ? mapPosition : carPosition,
   right: {x: -forward.z / horizontal, y: 0, z: forward.x / horizontal}};
  const now = context.currentTime;
  const elapsed = now - (previousListener?.time ?? now);
  function velocityOf(c: FieldCar, direction = track.tangentAt(c.distance)): Vector {
   const lateral = c.lateralVelocity ?? 0;
   const y = elevation ? (elevation(c.distance + 4) - elevation(c.distance - 4)) / 8 * c.speed : 0;
   return {x: direction.x * c.speed - direction.z * lateral, y, z: direction.z * c.speed + direction.x * lateral};
  }
  const onboard = !profile.spatial;
  let listenerVelocity = onboard ? velocityOf(car, tangent) : still;
  if (!onboard && previousListener && previousListener.camera === frame.camera && elapsed > .005 && elapsed < .17) {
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
   return spatialMix(listener, position, velocityOf(c), listenerVelocity);
  }
  // A separate low-register GT recording. No sample request or Web Audio
  // nodes until the listener is within earshot of an active safety car.
  const gt = race.phase === 'racing' ? race.control?.safetyCar : undefined;
  if (gt) {
   const source = positionFor({...gt, finishTime: null, lateralVelocity: -Math.tan(gt.heading ?? 0) * gt.speed});
   const level = source.gain * clamp((125 - source.distance) / 45);
   if (level > .005) {
    if (!safetyVoice) {
     const pan = context.createStereoPanner();
     pan.connect(mix.buses.engine);
     safetyVoice = {pan, engine: loopLayer(context, samples, 'safety-v8', pan)};
    }
    target(safetyVoice.pan.pan, source.pan, now);
    const rate = clamp(gt.speed / (110 / 3.6), .58, 1.2);
    safetyVoice.engine((onboard ? .33 : .68) * level, rate * source.pitch, .09, .08);
   } else safetyVoice?.engine.stop();
  } else safetyVoice?.engine.stop();
  const spatial = profile.spatial ? positionFor(car, carPosition) : near;
  const street = track.id === 'las-vegas';
  const parked = car.finishTime !== null && car.speed < 3;
  const shift = parked ? own.quiet() : own.update(sample, profile, spatial, street);
  if (shift && !profile.spatial) {
   // The rev-match blip leads on the way down. A sequence of full-volume
   // dog-ring hits on heavy braking was easy to mistake for contact.
   const gain = shift === 'shift-up' ? .14 + .15 * sample.throttle : .075 + .095 * sample.brake;
   cue(shift, gain * profile.drivetrain, 'drivetrain', .91 + sample.gear * .023);
  }
  surface(sample, profile, spatial, team);
  carEffects(sample, spatial, serviceClock(car));

  // A collision appears on both cars in the simulation. Give the listener's
  // own car priority, then suppress the matching stamp on the other driver.
  function impact(car: FieldCar, index: number, position: PositionMix) {
   const hit = car.lastImpact;
   if (!hit || hit.time === heard[index] || hit.time > race.time) return;
   const time = heard[index] = hit.time;
   if (race.time - time > Math.min(.95, Math.max(.29, (race.time - previousTime) * 1.2))) return;
   const wall = hit.source === 'BARRIER';
   if (!wall) {
    const peer = contactNames.indexOf(hit.source);
    const other = peer === 0 ? race.cars.a : peer === 1 ? race.cars.b : race.field[peer - 2];
    if (other?.lastImpact?.time === time && other.lastImpact.source === contactNames[index]) heard[peer] = time;
   }
   const severity = clamp(hit.strength ?? .18, .025, 1);
   const hard = severity >= .18;
   const close = index === (team === 'a' ? 0 : 1);
   if (position.gain < .055 || (!close && !hard && (position.distance > 46 || time - lastBrush < .14))) return;
   if (!hard) lastBrush = time;
   if (wall && index < 2) {
    // A sustained slide can refresh the damage stamp several times before
    // the first steel tail ends. Let it ring unless a new hard blow lands.
    const rubbing = hit.side === railSide[index] && time - railTime[index] < 1.55;
    railTime[index] = time;
    railSide[index] = hit.side ?? 0;
    if (rubbing && severity < .09 && !hit.headOn) return;
   }
   const speed = hit.speed ?? car.speed;
   const pan = position.pan + (hit.side ?? 0) * (profile.spatial || !close ? -.08 : -.38);
   const level = position.gain * (close ? 1 : .80);
   // Small deterministic variations keep repeat contacts distinct and give
   // a replay the same material and pitch, with Doppler at the new camera.
   const variation = Math.sin(time * 67 + (hit.station ?? 0) * .83) * .065;
   const pitch = (1 + variation) * clamp(position.pitch, .83, 1.21);
   if (severity < .11 && !hit.headOn) {
    cue('contact', (.22 + severity * 2.40) * level, 'fx', pitch * (1.11 - severity), pan);
   } else {
    cue('impact', (.17 + .72 * Math.sqrt(severity)) * level, 'fx', pitch * (1.08 - severity * .30), pan);
   }
   if (wall && !hit.headOn && speed > 8) {
    cue('guardrail', (.21 + .44 * Math.sqrt(severity)) * level, 'fx', pitch * (1.30 - severity * .41), pan, .018);
   } else if (hit.lateral && speed > 12) {
    cue('sideswipe', (.18 + .23 * clamp(speed / 67)) * level, 'fx', pitch * (1.21 - severity * .32), pan, .012);
   }
   if (hard) {
    cue('carbon', .64 * Math.sqrt(severity) * level, 'fx', pitch * (1.08 - severity * .14), pan * .65, .042);
    if (level > .16) duck((.47 + severity * .33) * Math.sqrt(level), .23 + severity * .36);
   }
  }
  impact(car, team === 'a' ? 0 : 1, spatial);
  const otherCar = race.cars[team === 'a' ? 'b' : 'a'];
  const otherSpatial = positionFor(otherCar);
  const neighbourRange = drive ? 95 : 170;
  const externalProfile = onboard ? {...profile, spatial: true, exhaust: .91, drivetrain: .43,
   cutoff: Math.min(9300, profile.cutoff * 1.35), cabin: profile.cabin * .52, world: .16} : profile;
  if (otherSpatial.distance < neighbourRange && (otherCar.finishTime === null || otherCar.speed >= 3)) {
   const weight = (drive ? .53 : .65) * clamp((neighbourRange - otherSpatial.distance) / 24);
   rival.update(carAudioSample(otherCar, race, track), externalProfile, otherSpatial, street, weight);
  } else rival.quiet();
  impact(otherCar, team === 'a' ? 1 : 0, otherSpatial);
  closest.length = 0;
  const radiusSquared = neighbourRange * neighbourRange;
  for (let index = 0; index < race.field.length; index++) {
   const car = race.field[index];
   if (car.finishTime !== null && car.speed < 3) continue;
   const entry = locations[index] ??= {index, position: {x: 0, y: 0, z: 0}, metres: 0, order: 0};
   const p = entry.position;
   track.pointAt(car.distance, car.offset, p);
   const dx = p.x - listener.position.x, dz = p.z - listener.position.z;
   const horizontal2 = dx * dx + dz * dz;
   if (horizontal2 > radiusSquared) continue;
   p.y = (elevation?.(car.distance) ?? 0) + .58;
   const dy = p.y - listener.position.y;
   const metres2 = horizontal2 + dy * dy;
   if (metres2 > radiusSquared) continue;
   if (car.lastImpact && car.lastImpact.time !== heard[index + 2])
    impact(car, index + 2, positionFor(car, p));
   entry.metres = Math.sqrt(metres2);
   // Preserve a voice through a short crossover so its engine never restarts.
   entry.order = entry.metres;
   for (const slot of field) if (slot.index === index) { entry.order -= 9; break; }
   let place = closest.length;
   while (place && closest[place - 1].order > entry.order) place--;
   if (place >= field.length) continue;
   for (let i = Math.min(closest.length, field.length - 1); i > place; i--) closest[i] = closest[i - 1];
   closest[place] = entry;
  }
  previousTime = race.time;
  function updateField(slot: typeof field[number], entry: FieldVoice) {
   slot.index = entry.index;
   const car = race.field[entry.index];
   const {speed, harvesting, pit} = car;
   const gear = automaticGear(speed);
   const waiting = race.phase === 'lights';
   const rpm = waiting ? 5250 + (entry.index % 5) * 420 : engineRpm(speed, gear);
   const throttle = waiting ? .8 : pit === 'stopped' ? .04 : harvesting ? .2 : .73;
   const weight = (drive ? .57 : .69) * clamp((neighbourRange - entry.metres) / 24);
   slot.engine.update({speed, gear, rpm, throttle, ersPower: 0, onRevLimiter: false, pitLimit: false},
    externalProfile, positionFor(car, entry.position), street, weight);
  }
  for (const slot of field) {
   let match = -1;
   for (let i = 0; i < closest.length; i++) if (closest[i].index === slot.index) { match = i; break; }
   if (match >= 0) {
    updateField(slot, closest[match]);
    for (let i = match + 1; i < closest.length; i++) closest[i - 1] = closest[i];
    closest.pop();
   }
   else if (slot.index >= 0) {
    slot.engine.quiet();
    slot.index = -1;
   }
  }
  for (const slot of field) {
   if (slot.index !== -1) continue;
   const next = closest.shift();
   if (!next) break;
   updateField(slot, next);
  }
 }

 function tone(kind: CockpitTone) {
  if (disposed || !visibility || !FEEL.switches.cockpitCues || typeof context.createOscillator !== 'function') return;
  const now = context.currentTime;
  for (const step of TONE_PATTERNS[kind]) {
   const start = now + (step.delayMs ?? 0) / 1000;
   const dur = step.ms / 1000;
   const osc = context.createOscillator();
   const env = context.createGain();
   osc.type = step.type ?? 'sine';
   osc.frequency.setValueAtTime(step.freq, start);
   env.gain.setValueAtTime(0.0001, start);
   env.gain.linearRampToValueAtTime(step.gain, start + Math.min(0.008, dur * 0.25));
   env.gain.exponentialRampToValueAtTime(0.0001, start + dur);
   osc.connect(env).connect(mix.buses.radioUi);
   osc.onended = () => { osc.disconnect(); env.disconnect(); };
   osc.start(start);
   osc.stop(start + dur + 0.015);
  }
 }

 return {
  update, cue, tone,
  speakRadio(line: string, speech: RadioSpeech) {
   if (!disposed && visibility) return voiceover.speak(line, speech);
  },
  setVolume(value: number) {
   volume = value;
   mix.volume(value);
   if (!value) setVisible(false);
  },
  setMusic(enabled: boolean) {
   scoring = enabled;
   score.enable(enabled);
  },
  setVisible,
  dispose() {
   if (disposed) return;
   mix.volume(0);
   setVisible(false);
   disposed = true;
   score.dispose();
   safetyVoice?.pan.disconnect();
   samples.dispose();
  },
 };
}
export type RaceMixer = ReturnType<typeof createRaceMixer>;
