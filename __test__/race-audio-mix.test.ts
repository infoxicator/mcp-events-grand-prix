import {afterEach, describe, expect, it, vi} from 'vitest';
import {createDriveAudio} from '../src/race/drive-audio';
import {
 cameraProfile, engineBands, engineBlend, gearboxPitch, kerbFrequency, musicMix, spatialMix, startLights, still,
} from '../src/race/audio/mix';
import {contactNames} from '../src/race/grid';
import {createMusic} from '../src/race/audio/music';
import {createRaceMixer} from '../src/race/audio/race-mixer';
import {createSampleBank, fallbackMotor} from '../src/race/audio/samples';
import {carAudioSample, raceWeather} from '../src/race/audio/telemetry';
import {createRace, stepRace} from '../src/race/physics';
import {getTrack} from '../src/race/track';
import {startingRaceControl} from '../src/race/race-control';

afterEach(() => vi.unstubAllGlobals());

function audioDeviceStub() {
 const oneShots: string[] = [], loops: string[] = [], stops: string[] = [];
 const pans: number[] = [], musicStarts: number[] = [], lastLapStarts: number[] = [];
 const outputs = new Map<object, object[]>();
 const levels = new Map<object, {value: number}>();
 const sources = new Map<string, {playbackRate: {value: number}}>();
 const param = () => ({
  value: 0, cancelScheduledValues() {},
  setTargetAtTime(value: number) { this.value = value; },
 });
 const node = () => ({
  connect<T extends object>(output: T) {
   outputs.set(this, [...(outputs.get(this) ?? []), output]);
   return output;
  },
  disconnect() {},
 });
 const destination = node();
 const reachesOutput = (input: object): boolean => (levels.get(input)?.value ?? 1) > .0005
  && (input === destination || (outputs.get(input) ?? []).some(reachesOutput));
 const compressor = () => ({...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param()});
 const device = {
  currentTime: 1, sampleRate: 8000, destination,
  createGain: () => {
   const input = {...node(), gain: param()};
   levels.set(input, input.gain);
   return input;
  },
  createDynamicsCompressor: compressor,
  createWaveShaper: node,
  createConvolver: node,
  createStereoPanner: () => ({...node(), pan: {...param(), setTargetAtTime(value: number) { pans.push(value); }}}),
  createBiquadFilter: () => ({...node(), frequency: param(), Q: param(), gain: param()}),
  createBuffer: (_channels: number, frames: number) => ({getChannelData: () => new Float32Array(frames)}),
  createBufferSource: () => ({
   ...node(), playbackRate: param(), loop: false, buffer: undefined as {id: string} | undefined,
   start(_at = 0, offset = 0) {
    if (!this.buffer?.id) return;
    if (this.buffer.id === 'music-race') musicStarts.push(offset);
    if (this.buffer.id === 'music-last-lap') lastLapStarts.push(offset);
    (this.loop ? loops : oneShots).push(this.buffer.id);
    sources.set(this.buffer.id, this);
   },
   stop() { if (this.buffer?.id) stops.push(this.buffer.id); },
  }),
  decodeAudioData: async (data: ArrayBuffer) => ({id: new TextDecoder().decode(data), duration: 1}),
 };
 vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
  ok: true,
  arrayBuffer: async () => new TextEncoder().encode(url.split('/').at(-1)!.replace(/\.mp3.*/, '')).buffer,
 })));
 return {device, context: device as unknown as AudioContext, oneShots, loops, stops, pans, musicStarts, lastLapStarts,
  audible(id: string) { const voice = sources.get(id); return Boolean(voice && reachesOutput(voice)); },
  playbackRate(id: string) { return sources.get(id)?.playbackRate.value; },
 };
}

describe('racing audio mix', () => {
 it('crossfades neighboring engine bands at equal power and shifts to the overrun stem on lift', () => {
  const rpm = 7250;
  const onPower = engineBlend(rpm, 1);
  expect(onPower.map(x => x.gain)).toEqual([0, Math.SQRT1_2, expect.closeTo(Math.SQRT1_2), 0, 0]);
  for (const speed of [0, 3600, 5480, 5500, 5510, 8990, 9000, 12500, 13400, 15000]) {
   for (const throttle of [0, .27, .61, 1]) {
    const mix = engineBlend(speed, throttle);
    expect(mix.reduce((power, x) => power + x.gain ** 2, 0)).toBeCloseTo(1, 10);
    expect(mix.every(({rate}) => rate > 0 && rate <= 2.45)).toBe(true);
   }
  }
  expect(engineBlend(9000, 0)[4].gain).toBeCloseTo(1);
  expect(engineBlend(3600, 0)[0].gain).toBeCloseTo(1);
  const below = engineBlend(8999, 1), above = engineBlend(9001, 1);
  expect(below[2].gain).toBeCloseTo(above[2].gain, 5);
 });

 it('tunes each active engine loop to the same effective RPM and links gearbox pitch to wheel speed', () => {
  const rpm = 10000, approach = 1.18;
  for (const [i, layer] of engineBlend(rpm, .41, approach).entries()) {
   if (layer.gain > .001) expect(layer.rate * engineBands[i].rpm).toBeCloseTo(rpm * approach);
  }
  expect(gearboxPitch(48, 4)).toBeGreaterThan(gearboxPitch(37, 4));
  expect(gearboxPitch(48, 4)).toBeGreaterThan(gearboxPitch(48, 6));
 });

 it.each([true, false])('matches revs and separates upshift and downshift sounds on board (drive: %s)', async drive => {
  const {device, context, oneShots, loops, audible, playbackRate} = audioDeviceStub();
  const mixer = createRaceMixer(context, .5, false, drive);
  try {
   const race = createRace(), track = getTrack('monza');
   const frame = {camera: 'cockpit-a', visible: true, connected: true, replay: false};
   const car = Object.assign(race.cars.a, {distance: 100, offset: 0, speed: 52, gear: 4, rpm: 12000, throttle: .9});
   race.phase = 'racing';
   await new Promise<void>(resolve => setImmediate(resolve));
   mixer.update(race, 'a', track, frame);
   device.currentTime += .1;
   Object.assign(car, {gear: 5, rpm: 10000});
   mixer.update(race, 'a', track, frame);
   device.currentTime += .1;
   Object.assign(car, {gear: 4, rpm: 11500, throttle: 0, brake: .65});
   mixer.update(race, 'a', track, frame);
   expect(playbackRate('engine-overrun')).toBeCloseTo(10000 / 8100);

   device.currentTime += .035;
   mixer.update(race, 'a', track, frame);
   expect(playbackRate('engine-overrun')).toBeGreaterThan(11500 / 8100);
   expect(audible('engine-high')).toBe(true);

   device.currentTime += .15;
   mixer.update(race, 'a', track, frame);
   expect(playbackRate('engine-overrun')).toBeCloseTo(11500 / 8100);
   // The high harmonic hangs under the engine braking until the revs fall.
   expect(audible('engine-high')).toBe(true);
   car.rpm = 8500;
   mixer.update(race, 'a', track, frame);
   expect(audible('engine-high')).toBe(false);
   expect(oneShots).toEqual(['shift-up', 'shift-down']);
   expect(loops).toContain('engine-overrun');
   device.currentTime += .1;
   car.gear = 5;
   car.throttle = .84;
   mixer.update(race, 'a', track, {...frame, camera: 'trackside'});
   expect(oneShots).toEqual(['shift-up', 'shift-down']);
  } finally {
   mixer.dispose();
  }
 });

 it('silences a paused replay and resumes the score without repeating contact sounds',async()=>{
  const {context,device,loops,stops,oneShots,musicStarts}=audioDeviceStub();
  const mixer=createRaceMixer(context,.6,true,false),race=createRace(),track=getTrack('monza');
  race.phase='racing';race.time=44;race.tick=5280;
  const frame={camera:'helicopter',visible:true,connected:true,replay:true};
  try{
   mixer.update(race,'a',track,frame);
   await new Promise<void>(resolve=>setImmediate(resolve));
   mixer.update(race,'a',track,frame);
   expect(loops).toEqual(expect.arrayContaining(['crowd','rotor','music-race']));
   device.currentTime+=.42;
   mixer.update(race,'a',track,{...frame,paused:true});
   expect(stops).toEqual(expect.arrayContaining(['crowd','rotor','music-race']));
   device.currentTime+=4;
   race.tick-=120;race.time--;
   race.cars.a.lastImpact={time:race.time,source:'BARRIER',strength:.7,station:0};
   mixer.update(race,'a',track,{...frame,paused:true});
   mixer.update(race,'a',track,frame);
   expect(oneShots).not.toContain('impact');
   expect(musicStarts).toEqual([0,expect.closeTo(.42)]);
  }finally{mixer.dispose();}
 });

 it('loads the GT only in range, follows its pit slowdown and retires it on recall',async()=>{
  const {context,loops,stops,audible,playbackRate}=audioDeviceStub();
  const mixer=createRaceMixer(context,.55,false,true),race=createRace(),track=getTrack('monza');
  const render=()=>mixer.update(race,'a',track,{camera:'cockpit-a',visible:true,connected:true,replay:false});
  const requested=()=>vi.mocked(fetch).mock.calls.some(([url])=>String(url).includes('safety-v8'));
  race.phase='racing';
  race.cars.a.distance=100;
  race.control=startingRaceControl('dry');
  const gt=race.control.safetyCar={distance:450,speed:110/3.6,offset:0,releaseDistance:5000};
  try{
   render();await new Promise<void>(resolve=>setImmediate(resolve));
   expect(requested()).toBe(false);
   gt.distance=112;
   render();await new Promise<void>(resolve=>setImmediate(resolve));render();
   expect(requested()).toBe(true);
   expect(audible('safety-v8')).toBe(true);
   const trackRate=playbackRate('safety-v8')!;
   gt.speed=80/3.6;render();
   expect(playbackRate('safety-v8')).toBeLessThan(trackRate*.8);
   expect(loops.filter(name=>name==='safety-v8')).toHaveLength(1);
   delete race.control!.safetyCar;
   render();render();
   expect(stops.filter(name=>name==='safety-v8')).toHaveLength(1);
  }finally{mixer.dispose();vi.unstubAllGlobals();}
 });

 it('starts the rotor only on the helicopter cut and retires it on the next cut',async()=>{
  const {context,loops,stops}=audioDeviceStub();
  const mixer=createRaceMixer(context,.55,false,false),race=createRace(),track=getTrack('monza');
  const render=(camera:string)=>mixer.update(race,'a',track,{camera,visible:true,connected:true,replay:false});
  race.phase='racing';
  try{
   render('cable');await new Promise<void>(resolve=>setImmediate(resolve));render('cable');
   expect(loops).not.toContain('rotor');
   render('helicopter');await new Promise<void>(resolve=>setImmediate(resolve));render('helicopter');
   expect(loops.filter(name=>name==='rotor')).toHaveLength(1);
   render('trackside');render('chase');
   expect(stops.filter(name=>name==='rotor')).toHaveLength(1);
  }finally{mixer.dispose();vi.unstubAllGlobals();}
 });

 it('plays each corner on its own clock, stays quiet through a repair hold, and releases once', async () => {
  const {device, context, oneShots} = audioDeviceStub();
  const mixer = createRaceMixer(context, .65, false, true);
  const race = createRace(), track = getTrack('monza'), car = race.cars.a;
  const frame = {camera: 'cockpit-a', visible: true, connected: true, replay: false};
  const render = () => mixer.update(race, 'a', track, frame);
  try {
   race.phase = 'racing';
   car.pit = 'entry';
   render();
   await new Promise<void>(resolve => setImmediate(resolve));
   car.pit = 'stopped';
   car.totalStop = 5.6;
   for (let i = 0; i < 336; i++) {
    race.tick += 2;
    car.pitTime = race.time = device.currentTime = i / 60;
    render();
   }
   car.pit = 'exit';
   render();
   render();
   for (const id of ['pit-gun', 'pit-torque', 'pit-socket', 'pit-seat'])
    expect(oneShots.filter(name => name === id), id).toHaveLength(4);
   expect(oneShots.filter(name => name === 'pit-jack')).toHaveLength(2);
   expect(oneShots.filter(name => name === 'pit-release')).toHaveLength(1);
  } finally { mixer.dispose(); }
 });

 it('layers only the present impact, without replaying a prior severe crash on a light touch', async () => {
  const {context, oneShots} = audioDeviceStub();
  const mixer = createRaceMixer(context, .6, false, true);
  const race = createRace(), track = getTrack('monza'), car = race.cars.a;
  const frame = {camera: 'cockpit-a', visible: true, connected: true, replay: false};
  try {
   race.phase = 'racing';
   car.speed = 46;
   car.damage = [1, 0, 0, 0];
   for (const [time, strength, source] of [[1, .68, 'BARRIER'], [2, .03, 'ANT']] as const) {
    race.time = time;
    car.lastImpact = {time, strength, source, side: 1};
    for (let i = 0; i < 3; i++) mixer.update(race, 'a', track, frame);
    await new Promise<void>(resolve => setImmediate(resolve));
   }
   expect(oneShots.filter(name => name === 'impact')).toHaveLength(1);
   expect(oneShots.filter(name => name === 'contact')).toHaveLength(1);
   expect(oneShots.filter(name => name === 'carbon')).toHaveLength(1);
   expect(oneShots.filter(name => name === 'guardrail')).toHaveLength(1);
  } finally { mixer.dispose(); }
 });

 it('lets a rail scrape ring through repeated brushes, but responds to a new hard strike', async () => {
  const {context, oneShots} = audioDeviceStub(), mixer = createRaceMixer(context, .6, false, true);
  const race = createRace(), track = getTrack('las-vegas');
  try {
   race.phase = 'racing';
   for (const strength of [.034, .029, .026, .74]) {
    race.time += .84;
    race.cars.a.lastImpact = {time: race.time, speed: 53, source: 'BARRIER', side: -1, strength};
    mixer.update(race, 'a', track, {camera: 'cockpit-a', visible: true, connected: true, replay: false});
    await new Promise<void>(resolve => setImmediate(resolve));
   }
   expect(oneShots.filter(id => id === 'contact')).toHaveLength(1);
   expect(oneShots.filter(id => id === 'guardrail')).toHaveLength(2);
   expect(oneShots.filter(id => id === 'carbon')).toHaveLength(1);
  } finally { mixer.dispose(); }
 });

 it('plays one impact per pair, including two field cars and a brush on the front axle', async () => {
  const {context, oneShots} = audioDeviceStub();
  const mixer = createRaceMixer(context, .6, false, true);
  const race = createRace(), track = getTrack('monza');
  const frame = {camera: 'cockpit-a', visible: true, connected: true, replay: false};
  try {
   race.phase = 'racing';
   const cars = [race.cars.a, race.cars.b, ...race.field];
   for (const [i, car] of cars.entries()) Object.assign(car, {distance: 175 + i * 5, speed: 46});
   for (const [a, b, strength] of [[0, 1, .58], [2, 3, .32], [0, 2, .036]]) {
    const time = ++race.time;
    cars[a].lastImpact = {time, strength, source: contactNames[b], side: 1, lateral: strength < .1};
    cars[b].lastImpact = {time, strength, source: contactNames[a], side: -1, lateral: strength < .1};
    mixer.update(race, 'a', track, frame);
    mixer.update(race, 'a', track, frame);
    await new Promise<void>(resolve => setImmediate(resolve));
   }
   expect(oneShots.filter(name => name === 'impact')).toHaveLength(2);
   expect(oneShots.filter(name => name === 'carbon')).toHaveLength(2);
   expect(oneShots.filter(name => name === 'contact')).toHaveLength(1);
   expect(oneShots.filter(name => name === 'sideswipe')).toHaveLength(1);
  } finally { mixer.dispose(); }
 });

 it('keeps racing music audible during decode and enters the last lap on the same beat', async () => {
  const {context, device, stops, lastLapStarts, audible} = audioDeviceStub();
  const bank = createSampleBank(context);
  await bank.load('music-race');
  const score = createMusic(context, bank, context.destination);
  const racing = {visible: true, phase: 'racing', finalLap: false, replay: false} as const;
  try {
   score.update(racing);
   device.currentTime += 2;
   score.update({...racing, finalLap: true});
   expect(audible('music-race')).toBe(true);
   expect(stops).toEqual([]);
   device.currentTime += .31;
   await bank.load('music-last-lap');
   expect(stops).toEqual(['music-race']);
   expect(lastLapStarts).toEqual([expect.closeTo(2.31 - 240 / 140)]);
   expect(audible('music-last-lap')).toBe(true);
   score.update({...racing, phase: 'finished'});
   score.enable(false);
   await bank.load('music-finish');
   expect(audible('music-finish')).toBe(false);
   expect(audible('music-last-lap')).toBe(false);
  } finally { score.dispose(); bank.dispose(); }
 });

 it('uses the race leader for the broadcast score and the local car for Drive', async () => {
  for (const drive of [true, false]) {
   const {context, loops, oneShots} = audioDeviceStub();
   const race = createRace(3), track = getTrack('monza');
   const mixer = createRaceMixer(context, .6, true, drive);
   const frame = {camera: 'broadcast', visible: true, connected: true, replay: false};
   try {
    race.phase = 'racing';
    race.field[3].distance = track.LENGTH * 2 + 1;
    mixer.update(race, 'a', track, frame);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(loops).toContain(drive ? 'music-race' : 'music-last-lap');
    race.field[3].distance = track.LENGTH * 3;
    mixer.update(race, 'b', track, frame);
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(oneShots.includes('music-finish')).toBe(!drive);
   } finally { mixer.dispose(); }
  }
 });

 it('adds a nearby rival and distinct surface layers to the cockpit mix', async () => {
  const {context, loops, stops, pans, audible} = audioDeviceStub();
  const mixer = createRaceMixer(context, .5, false, true);
  try {
   const race = createRace(), track = getTrack('monza');
   const frame = {camera: 'cockpit-a', visible: true, connected: true, replay: false};
   race.phase = 'racing';
   race.field = [];
   race.control = {revision: 1, change: 'Rain', rain: 'heavy', wetness: .7};
   Object.assign(race.cars.a, {distance: 100, offset: 0, speed: 52, rpm: 12000, throttle: .9});
   Object.assign(race.cars.b, {distance: 100, offset: 3, speed: 48, rpm: 3600});
   await new Promise<void>(resolve => setImmediate(resolve));
   mixer.update(race, 'a', track, frame);
   expect(loops).toEqual(expect.arrayContaining(['engine-idle', 'engine-high', 'engine-body', 'tyre-roll', 'rain', 'spray']));
   expect(audible('engine-high')).toBe(true);
   expect(audible('engine-body')).toBe(true);
   expect(pans).toContain(.94);

   race.cars.b.distance += 420;
   mixer.update(race, 'a', track, frame);
   expect(stops).toContain('engine-idle');
   expect(stops).not.toContain('engine-high');
  } finally {
   mixer.dispose();
  }
 });

 it('keeps neighbouring engine voices across distance-order changes', async () => {
  const {device, context, loops, stops} = audioDeviceStub();
  const mixer = createRaceMixer(context, .5, false, true);
  try {
   const race = createRace(), track = getTrack('monza');
   const frame = {camera: 'cockpit-a', visible: true, connected: true, replay: false};
   race.phase = 'racing';
   Object.assign(race.cars.a, {distance: 100, offset: 0, speed: 52, rpm: 9600, throttle: .9});
   race.cars.b.distance = 1000;
   const [first, second] = race.field;
   Object.assign(first, {distance: 108, offset: -3, speed: 8});
   Object.assign(second, {distance: 125, offset: 3, speed: 76});
   race.field = [first, second];
   await new Promise<void>(resolve => setImmediate(resolve));
   mixer.update(race, 'a', track, frame);
   expect(loops).toEqual(expect.arrayContaining(['engine-idle', 'engine-high']));
   const started = loops.length;
   first.distance = 125;
   second.distance = 108;
   device.currentTime += .1;
   mixer.update(race, 'a', track, frame);
   expect(loops).toHaveLength(started);
   expect(stops).toEqual([]);
  } finally {
   mixer.dispose();
  }
 });

 it('plays a single debris cue on rejoining after sustained runoff contact', async () => {
  const {device, context, oneShots, loops} = audioDeviceStub();
  const mixer = createRaceMixer(context, .5, false, true);
  try {
   const race = createRace(), track = getTrack('monza');
   const frame = {camera: 'cockpit-a', visible: true, connected: true, replay: false};
   race.phase = 'racing';
   const distance = track.CORNERS[0].d;
   const car = Object.assign(race.cars.a, {distance, offset: track.trackHalfWidth(distance) + 8, speed: 37, throttle: .3});
   await new Promise<void>(resolve => setImmediate(resolve));
   mixer.update(race, 'a', track, frame);
   expect(loops).toContain('gravel');
   expect(oneShots).toEqual([]);
   car.offset = 0;
   device.currentTime += .4;
   mixer.update(race, 'a', track, frame);
   device.currentTime += .1;
   mixer.update(race, 'a', track, frame);
   expect(oneShots).toEqual(['tyre-pickup']);
  } finally {
   mixer.dispose();
  }
 });

 it('changes the exhaust, drivetrain, wind and reverb perspective with the camera', () => {
  const cockpit = cameraProfile('cockpit-b'), chase = cameraProfile('chase-a'), trackside = cameraProfile('trackside');
  expect(cockpit.cutoff).toBeLessThan(chase.cutoff);
  expect(cockpit.drivetrain).toBeGreaterThan(chase.drivetrain);
  expect(cockpit.cabin).toBeGreaterThan(trackside.cabin);
  expect(trackside.world).toBeGreaterThan(cockpit.world);
  expect(cameraProfile('nose-b').wind).toBeGreaterThan(cameraProfile('tcam-a').wind);
  expect(cameraProfile('side')).toEqual(trackside);
  expect(cameraProfile('helicopter').spatial).toBe(true);
  expect(chase.spatial).toBe(false);
 });

 it('models relative radial speed in three dimensions, left and right, and distance filtering', () => {
  const listener = {position: still, right: {x: 1, y: 0, z: 0}};
  const speed = {x: 0, y: 0, z: -78};
  const approaching = spatialMix(listener, {x: 0, y: 0, z: 20}, speed);
  const receding = spatialMix(listener, {x: 0, y: 0, z: -20}, speed);
  const following = spatialMix(listener, {x: 0, y: 0, z: 20}, speed, speed);
  const vertical = spatialMix(listener, {x: 0, y: -25, z: 0}, {x: 0, y: 40, z: 0});
  expect(approaching.pitch).toBeCloseTo(343 / (343 - 78));
  expect(receding.pitch).toBeLessThan(1);
  expect(following.pitch).toBeCloseTo(1);
  expect(vertical.pitch).toBeGreaterThan(1);
  expect(spatialMix(listener, {x: 10, y: 0, z: 8}, still).pan).toBeGreaterThan(.5);
  const distant = spatialMix(listener, {x: -50, y: 20, z: 30}, still);
  expect(distant.pan).toBeLessThan(-.5);
  expect(distant.gain).toBeLessThan(approaching.gain);
  expect(distant.cutoff).toBeLessThan(approaching.cutoff);
 });

 it('uses physical wheel tracks, rib pitch and wet-race telemetry', () => {
  const track = getTrack('monza'), race = createRace();
  const car = race.cars.a;
  const corner = track.CORNERS.find(x => x.speed < 78)!;
  car.distance = corner.d;
  car.offset = track.trackHalfWidth(car.distance) - .37;
  car.speed = 48;
  car.wheelspin = .31;
  car.lockup = .65;
  car.lateralG = 3.2;
  race.wetRace = true;
  const sample = carAudioSample(car, race, track);
  expect(kerbFrequency(car.speed)).toBeCloseTo(80);
  expect(kerbFrequency(-1)).toBe(0);
  expect(sample.kerbRight).toBeGreaterThan(.012);
  expect(sample.kerbLeft).toBe(0);
  expect(sample.runoff).toBeUndefined();
  expect(sample.wheelspin).toBe(.31);
  expect(sample.lockup).toBe(.65);
  expect(sample.lateralSlip).toBeGreaterThan(0);
  expect(sample.wetness).toBeGreaterThan(0);
  race.control = {revision: 1, change: 'Rain', rain: 'heavy', wetness: .94};
  expect(raceWeather(race, 0).rain).toBe(.94);
  car.offset *= -1;
  expect(carAudioSample(car, race, track).kerbLeft).toBeGreaterThan(.012);
 });

 it('carries excess drive force from live physics into the tyre mix', () => {
  const uncontrolled = createRace(), assisted = createRace();
  uncontrolled.phase = assisted.phase = 'racing';
  for (let i = 0; i < 36; i++) {
   const pedal = {throttle: 1, brake: 0, steering: 0};
   stepRace(uncontrolled, {a: {...pedal, tc: 'off'}});
   stepRace(assisted, {a: {...pedal, tc: 'full'}});
  }
  const track = getTrack('monza');
  expect(carAudioSample(uncontrolled.cars.a, uncontrolled, track).wheelspin).toBeGreaterThan(.2);
  expect(carAudioSample(assisted.cars.a, assisted, track).wheelspin).toBe(0);
 });

 it('moves from the grid through the lights to race and podium, with final lap, replay and ducking', () => {
  const grid = {phase: 'lobby', finalLap: false, replay: false, visible: true} as const;
  const racing = {...grid, phase: 'racing'} as const;
  expect(musicMix(grid, true, 0)).toEqual({cue: 'music-grid', gain: .43, loop: true});
  expect(musicMix({...grid, phase: 'lights'}, true, 0)).toMatchObject({cue: 'music-lights', loop: false});
  expect(musicMix({...grid, phase: 'finished'}, true, 0)).toMatchObject({cue: 'music-finish', loop: false});
  const regular = musicMix(racing, true, 0)!;
  const finalLap = musicMix({...racing, finalLap: true}, true, 0)!;
  const replay = musicMix({...grid, phase: 'finished', replay: true}, true, 0)!;
  expect(regular.cue).toBe('music-race');
  expect(regular.gain).toBeLessThan(musicMix(grid, true, 0)!.gain / 3);
  expect(finalLap).toMatchObject({cue: 'music-last-lap', loop: true});
  expect(finalLap.gain).toBeGreaterThan(regular.gain);
  expect(replay.cue).toBe(regular.cue);
  expect(replay.gain).toBeGreaterThan(finalLap.gain);
  expect(musicMix(racing, true, .9)!.gain).toBeLessThan(regular.gain * .33);
  expect(musicMix({...racing, paused: true}, true, 0)?.cue).toBe('music-grid');
  expect(musicMix({...racing, visible: false}, true, 0)).toBeNull();
  expect(musicMix(racing, false, 0)).toBeNull();
  expect([5, 4.5, 3.5, 2.5, 1.5, .5].map(startLights)).toEqual([0, 1, 2, 3, 4, 5]);
 });
});

describe('audio fallback', () => {
 it('opens only for playback and tolerates an environment without a device', () => {
  vi.stubGlobal('window', {});
  const audio = createDriveAudio();
  expect(() => {
   audio.setEnabled(false);
   audio.setEnabled(true);
   audio.unlock();
   audio.playStartBeep(false);
   audio.playImpact(.8);
   audio.dispose();
   audio.dispose();
  }).not.toThrow();
 });

 it('reuses an in-progress request and contains decode failures', async () => {
  const decodeAudioData = vi.fn(async () => { throw new Error('Unsupported decoder'); });
  const fetch = vi.fn(async () => new Response(new Uint8Array([0, 1, 2, 3])));
  vi.stubGlobal('fetch', fetch);
  const bank = createSampleBank({decodeAudioData} as unknown as AudioContext);
  const pending = bank.load('engine-idle');
  expect(bank.get('engine-idle')).toBeUndefined();
  expect(bank.load('engine-idle')).toBe(pending);
  await expect(pending).resolves.toBeUndefined();
  expect(fetch).toHaveBeenCalledOnce();
  expect(decodeAudioData).toHaveBeenCalledOnce();
  bank.dispose();
  await expect(bank.load('tyre')).resolves.toBeUndefined();
  expect(fetch).toHaveBeenCalledOnce();
 });

 it('keeps the emergency pressure-pulse bed audible and safely below full scale', () => {
  let signal = new Float32Array();
  const device = {
   sampleRate: 44100,
   createBuffer: (_channels: number, length: number) => {
    signal = new Float32Array(length);
    return {getChannelData: () => signal};
   },
  };
  fallbackMotor(device as unknown as AudioContext);
  expect(signal).toHaveLength(10584);
  const peak = Math.max(...signal), trough = Math.min(...signal);
  expect(peak).toBeGreaterThan(.18);
  expect(trough).toBeLessThan(-.12);
  expect(peak).toBeLessThan(1);
  expect(trough).toBeGreaterThan(-1);
 });
});

describe('engineer radio mix', () => {
 it.each(['mute', 'hide'])('stops speech and the carrier when the mixer must %s', async mode => {
  const {context, oneShots, loops, stops, audible} = audioDeviceStub();
  const mixer = createRaceMixer(context, .5, false, true);
  const callbacks = {start: vi.fn(), end: vi.fn()};
  const line = 'Bring the tyres in. Build the rhythm.';
  try {
   mixer.speakRadio(line, callbacks);
   await new Promise<void>(resolve => setImmediate(resolve));
   expect(callbacks.start).toHaveBeenCalledOnce();
   expect(audible('warm-up')).toBe(true);
   expect(oneShots).toContain('radio-on');
   expect(loops).toContain('radio-static');

   mixer.setVolume(.2);
   expect(audible('warm-up')).toBe(true);
   expect(stops).not.toContain('warm-up');
   if (mode === 'mute') mixer.setVolume(0);
   else mixer.setVisible(false);
   expect(stops).toEqual(expect.arrayContaining(['warm-up', 'radio-static']));
   expect(audible('warm-up')).toBe(false);
   expect(callbacks.end).toHaveBeenCalledOnce();
   expect(mixer.speakRadio(line, callbacks)).toBeUndefined();
  } finally {
   mixer.dispose();
  }
 });
});
