import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createDriveControls} from '../src/race/drive-controls';
import {
 createDefaultFeelTuning,
 createPbDeltaTracker,
 FEEL,
 formatKeyCode,
} from '../src/race/feel-tuning';
import {connect} from '../src/race/network';
import {createRace, humanInputToControls, stepRace, surfaceAt} from '../src/race/physics';
import {pitStrategyOdds} from '../src/race/pit-call';
import {getTrack} from '../src/race/track';

function resetFeel() {
 const fresh = createDefaultFeelTuning();
 Object.assign(FEEL.switches, fresh.switches);
 FEEL.motionIntensity = fresh.motionIntensity;
}

describe('Second Nature game-feel improvements', () => {
 beforeEach(() => {
  resetFeel();
 });
 afterEach(() => {
  resetFeel();
  vi.useRealTimers();
  vi.unstubAllGlobals();
 });

 it('classifies distinct physical surfaces and applies strong gravel/grass grip and drag', () => {
  const track = getTrack('monza');
  expect(surfaceAt(track, 200, 0, 'none')).toBe('track');
  const halfW = track.trackHalfWidth(200);
  expect(surfaceAt(track, 200, halfW + 2.2, 'none')).toBe('grass');

  // Compare deceleration on track vs off-track grass/gravel
  const onTrack = createRace(3, 'monza');
  const offTrack = createRace(3, 'monza');
  onTrack.phase = offTrack.phase = 'racing';
  onTrack.cars.a.distance = offTrack.cars.a.distance = 200;
  onTrack.cars.a.speed = offTrack.cars.a.speed = 60;
  offTrack.cars.a.offset = halfW + 2.2;

  const coast = {a: humanInputToControls(onTrack.cars.a, {throttle: 0, brake: 0, steer: 0})};
  for (let i = 0; i < 60; i++) {
   stepRace(onTrack, coast);
   stepRace(offTrack, coast);
  }
  expect(offTrack.cars.a.speed).toBeLessThan(onTrack.cars.a.speed - 3);
 });

 it('revs on the grid during lights and rewards optimal launch RPM with clutch bite', () => {
  const race = createRace(3, 'monza');
  race.phase = 'lights';
  race.countdown = 1.0;

  // Hold ~70% throttle into the 9200-11600 RPM launch window
  for (let i = 0; i < 115; i++) {
   const ctrl = {a: humanInputToControls(race.cars.a, {throttle: 0.72, brake: 0, steer: 0})};
   stepRace(race, ctrl);
  }
  expect(race.phase).toBe('lights');
  expect(race.cars.a.rpm).toBeGreaterThanOrEqual(FEEL.launch.optimalMinRpm);
  expect(race.cars.a.rpm).toBeLessThanOrEqual(FEEL.launch.optimalMaxRpm);

  // Step through lights out
  for (let i = 0; i < 10 && race.phase === 'lights'; i++) {
   const ctrl = {a: humanInputToControls(race.cars.a, {throttle: 0.72, brake: 0, steer: 0})};
   stepRace(race, ctrl);
  }
  expect(race.phase).toBe('racing');
  expect(race.cars.a.speed).toBeGreaterThanOrEqual(FEEL.launch.biteSpeedMs);
  expect(race.events.some(e => e.message.includes('OPTIMAL LAUNCH'))).toBe(true);
 });

 it('supports local low-latency stepping, 4s flashback rewind, and instant quickRestart', () => {
  vi.useFakeTimers();
  const conn = connect('a', {
   room: '55555555-5555-4555-8555-555555555555',
   token: '',
   links: null,
   local: {circuit: 'monza', laps: 3, speed: 1, solo: true, drive: true, watch: false},
  }, {role: 'driver'});

  conn.send({type: 'start'});
  vi.advanceTimersByTime(6_000);
  expect(conn.state?.race.phase).toBe('racing');

  for (let s = 0; s < 6; s++) {
   conn.send({type: 'control', input: {throttle: 1, brake: 0, steer: 0}});
   vi.advanceTimersByTime(1_000);
  }
  const distBefore = conn.state!.race.cars.a.distance;
  const timeBefore = conn.state!.race.time;
  expect(distBefore).toBeGreaterThan(100);

  expect(conn.flashback?.()).toBe(true);
  expect(conn.state!.race.time).toBeLessThan(timeBefore - 2.5);
  expect(conn.state!.race.cars.a.distance).toBeLessThan(distBefore);

  // Verify stepLocal continuously advances field cars on intermediate ticks (no 30 Hz judder)
  conn.send({type: 'control', input: {throttle: 1, brake: 0, steer: 0}});
  vi.advanceTimersByTime(1_000);
  const f1 = conn.stepLocal?.(performance.now());
  const d1 = f1!.field[0].distance;
  vi.advanceTimersByTime(8); // ~1 physics tick (mid-FIELD_STEP_TICKS)
  const f2 = conn.stepLocal?.(performance.now());
  const d2 = f2!.field[0].distance;
  expect(d2).toBeGreaterThan(d1);

  // Instant quickRestart skips lobby and goes straight to lights
  conn.quickRestart?.();
  expect(conn.state?.race.phase).toBe('lights');
  expect(conn.state?.race.time).toBe(0);
  conn.close();
 });

 it('computes live PB delta against the saved lap trace', () => {
  const tracker = createPbDeltaTracker('monza', 5793);
  // Complete lap 1 at 80s (200 m/s -> 0.05 s/m, simplified trace)
  for (let d = 5; d < 5790; d += 10) {
   tracker.update(d, 0, (d / 5793) * 80, 0, 5793, true);
  }
  const finished = tracker.update(5800, 1, 0.1, 80, 5793, true);
  expect(finished.newPb).toBe(true);
  expect(finished.bestLap).toBe(80);

  // On lap 2, arrive at 2000 m 0.5 s faster than PB
  const expectedAt2000 = (2000 / 5793) * 80;
  const midLap = tracker.update(5793 + 2000, 1, expectedAt2000 - 0.5, 80, 5793, true);
  expect(midLap.deltaSeconds).not.toBeNull();
  expect(midLap.deltaSeconds!).toBeLessThan(-0.3);
 });

 it('requires a complete, clean manual lap for a personal best and re-arms at the line',()=>{
  const t=createPbDeltaTracker('monza',5793);
  t.update(1,0,.1,0,5793,true);
  t.update(2500,0,32,0,5793,false);
  expect(t.update(5794,1,.02,78,5793,true).newPb).toBe(false);
  t.invalidate();
  expect(t.update(11587,2,.02,77,5793,true).newPb).toBe(false);
  expect(t.update(17380,3,.02,79,5793,true).newPb).toBe(true);
  t.reset('monza',5793);
  expect(t.update(9000,1,43,73,5793,true).newPb).toBe(false);
 });

 it('reports pit strategy rejoin position and compound rule odds without changing pitCard', () => {
  const race = createRace(5, 'monza');
  race.phase = 'racing';
  race.cars.a.distance = 2500;
  race.cars.a.speed = 65;
  const odds = pitStrategyOdds(race, 'a');
  expect(odds).not.toBeNull();
  expect(odds!.rejoinText).toMatch(/^Rejoin ~P\d+/);
  expect(odds!.ruleText).toBe('2nd dry compound required');
 });

 it('balances digital launch revs, then gives full throttle and prefers the newest steering direction', () => {
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const add = (type: string, fn: (e: unknown) => void) => {
   const arr = listeners.get(type) ?? [];
   arr.push(fn);
   listeners.set(type, arr);
  };
  vi.stubGlobal('window', {
   addEventListener: add,
   removeEventListener: () => {},
  });
  vi.stubGlobal('document', {
   addEventListener: () => {},
   querySelector: () => null,
   activeElement: null,
   hidden: false,
  });
  vi.stubGlobal('navigator', {getGamepads: () => []});
  vi.stubGlobal('Element', class {});
  vi.stubGlobal('HTMLElement', class {});

  const noop = () => {};
  const ctrl = createDriveControls({
   onCamera: noop, onMenu: noop, onMfdCycle: noop, onBoxToggle: noop, onCompoundCycle: noop,
   onErsMode: noop, onBrakeBias: noop, onHaloToggle: noop, onRacingLineToggle: noop, onAudioToggle: noop,
  });

  const emit = (type: string, code: string) => {
   for (const fn of listeners.get(type) ?? []) {
    fn({code, repeat: false, defaultPrevented: false, isComposing: false, metaKey: false, ctrlKey: false, altKey: false, target: null, preventDefault: noop});
   }
  };

  emit('keydown','KeyW');
  for(let i=0;i<30;i++)ctrl.poll(1/60,true,true);
  expect(ctrl.poll(1/60,true,true).inputs.throttle).toBe(.72);
  expect(ctrl.poll(1/60,true,false).inputs.throttle).toBe(1);
  emit('keyup','KeyW');
  ctrl.touch.throttle=1;
  expect(ctrl.poll(1/60,true,true).inputs.throttle).toBe(.72);
  ctrl.touch.throttle=0;

  emit('keydown', 'KeyA');
  let state = ctrl.poll(0.05, true);
  expect(state.inputs.steer).toBeGreaterThan(0);

  // Press KeyD while KeyA is still held -> newest direction wins (right = negative)
  emit('keydown', 'KeyD');
  for (let i = 0; i < 6; i++) state = ctrl.poll(0.05, true);
  expect(state.inputs.steer).toBeLessThan(0);

  // Release KeyD while KeyA still held -> snaps back left (positive)
  emit('keyup', 'KeyD');
  for (let i = 0; i < 6; i++) state = ctrl.poll(0.05, true);
  expect(state.inputs.steer).toBeGreaterThan(0);

  expect(formatKeyCode('Backspace')).toBe('Bksp');
  ctrl.dispose();
 });

 it('resolves sustained side-by-side contact and barrier scraping without violent yaw chatter', () => {
  const race = createRace(3, 'monza');
  race.phase = 'racing';
  race.field = [race.field[0]];
  const player = race.cars.a;
  const opp = race.field[0];
  Object.assign(player, {distance: 900, offset: 0, speed: 65, heading: -0.08});
  Object.assign(opp, {distance: 900.5, offset: 1.9, speed: 65, lateralVelocity: 0, service: 0, finishTime: null});
  race.cars.b.finishTime = 10;

  let maxHeadingStep = 0;
  let prevHeading = player.heading;
  for (let i = 0; i < 40; i++) {
   const ctrl = {a: humanInputToControls(player, {throttle: 0.8, brake: 0, steer: -0.35})};
   stepRace(race, ctrl);
   maxHeadingStep = Math.max(maxHeadingStep, Math.abs(player.heading - prevHeading));
   prevHeading = player.heading;
   expect(Math.abs(player.heading)).toBeLessThanOrEqual(0.6);
   expect(Math.abs(opp.impactYaw ?? 0)).toBeLessThanOrEqual(0.35);
  }
  expect(maxHeadingStep).toBeLessThan(0.16);
 });
});
