import {autopilotIntent, mockDriver, mockEngineer, nextTyre} from './brains';
import {damageLevel} from './crashes';
import type {RaceLogData, RaceLogEntry, RaceLogKind, RaceLogUpdate} from './event-log';
import {FEEL, type DriveDifficulty} from './feel-tuning';
import {FIELD_STEP_TICKS} from './grid';
import {isMatchup, type DriverInfo, type Matchup} from './matchup';
import type {ConnectOptions, Connection} from './network';
import {createRace, dryCompoundRuleSatisfied, DT, event, FIA_MIN_FUEL_KG, humanInputToControls, stepRace, type DriverControls, type StepRaceOptions} from './physics';
import {applyHazard, compounds, parseHazard, raceControlTelemetry, weatherTyre, wetnessBand} from './race-control';
import {pitCommitmentPoint} from './strategy-calls';
import {canOrderPit,compoundName,driverCallStands,keepDriverCall,pitOrder,type DriverPitCall} from './pit-call';
import {projectFuelAtFlag, sectorGaps} from './strategy-observation';
import {strategistDue} from './strategy-radio';
import {getTrack, isCircuit} from './track';
import {
 TEAMS,
 type ClientMessage,
 type Decision,
 type DriverControlMode,
 type EngineerControlMode,
 type HostedRoom,
 type HumanControlInput,
 type Compound,
 type Instruction,
 type Race,
 type RaceState,
 type Radio,
 type Team,
} from './types';

const LOG_LIMIT: Record<RaceLogKind, number> = {strategy: 60, driver: 120, radio: 60};

function makePlayers(matchup: Matchup): Record<Team, DriverInfo> {
 return {
  a: {name: 'Jev', engine: 'jev', provider: 'mock', model: 'mock', mock: true, intervalMs: 200},
  b: matchup === 'jev-vs-luna'
   ? {name: 'Luna', engine: 'luna', provider: 'mock', model: 'mock', mock: true, intervalMs: 200}
   : {name: 'Jev', engine: 'jev', provider: 'mock', model: 'mock', mock: true, intervalMs: 200},
 };
}

function replayFrame(r: Race): Race {
 const copyCar = (c: Race['cars']['a']) => ({
  ...c,
  distance: +c.distance.toFixed(3),
  speed: +c.speed.toFixed(2),
  offset: +c.offset.toFixed(3),
  steering: +c.steering.toFixed(4),
  heading: +c.heading.toFixed(4),
  lateralVelocity: +c.lateralVelocity.toFixed(3),
  acceleration: +c.acceleration.toFixed(2),
  lateralG: +c.lateralG.toFixed(3),
  wear: +c.wear.toFixed(4),
  temperature: +c.temperature.toFixed(1),
  fuel: +c.fuel.toFixed(2),
  ers: +c.ers.toFixed(1),
  eligible: [...c.eligible],
  lapTimes: [...c.lapTimes],
  splits: [...c.splits],
  bestSectors: [...c.bestSectors],
  splitColours: [...c.splitColours],
  intent: {...c.intent},
  instruction: {...c.instruction},
  ...(c.damage ? {damage: [...c.damage] as [number, number, number, number]} : {}),
 });
 return {
  ...r,
  cars: {a: copyCar(r.cars.a), b: copyCar(r.cars.b)},
  field: r.field.map(f => ({
   distance: +f.distance.toFixed(3),
   offset: +f.offset.toFixed(3),
   speed: +f.speed.toFixed(2),
   finishTime: f.finishTime === null ? null : +f.finishTime.toFixed(3),
   service: +f.service.toFixed(2),
   compound: f.compound,
   ...(f.pit && f.pit !== 'none' ? {pit: f.pit} : {}),
   ...(f.pitHeading ? {pitHeading: +f.pitHeading.toFixed(3)} : {}),
  }) as Race['field'][number]),
  control: r.control ? {
   ...r.control,
   safetyCar: r.control.safetyCar ? {...r.control.safetyCar} : undefined,
   ...(r.control.sectorWetness ? {sectorWetness: [...r.control.sectorWetness] as [number, number, number]} : {}),
  } : undefined,
  fastest: r.fastest ? {...r.fastest} : null,
  events: [],
  radio: [],
 };
}

export function createLocalConnection(team: Team | null, room: HostedRoom, options?: ConnectOptions): Connection {
 const cfg = room.local!;
 const role=options?.role;
 const localTeam=cfg.solo&&team==='b'&&role!=='engineer'?null:team;
 let matchup: Matchup = cfg.matchup ?? 'jev-vs-jev';
 let players = makePlayers(matchup);
 let race = createRace(cfg.laps, cfg.circuit);
 let decisions: Record<Team, Decision | null> = {a: null, b: null};
 let intents = {a: 0, b: 0};
 let engineerCalls = {a: 0, b: 0};
 const driverStats = {a: {attempts: 0, successes: 0, fallbacks: 0}, b: {attempts: 0, successes: 0, fallbacks: 0}};
 const driverMode: Record<Team, DriverControlMode> = {a: cfg.drive ? 'human' : 'jev', b: 'jev'};
 const engineerMode: Record<Team, EngineerControlMode> = {
  a: role==='engineer'&&localTeam==='a'?'joined':'mock',
  b: role==='engineer'&&localTeam==='b'?'joined':'mock',
 };
 const humanInputs: Partial<Record<Team, {input: HumanControlInput; at: number}>> = {};
 let gapHistory: Record<Team, ReturnType<typeof sectorGaps>[]> = {a: [], b: []};
 let lastSector: Partial<Record<Team, number>> = {};
 let engineerWindow: Partial<Record<Team, {lap: number; change: string; controlRevision?: number}>> = {};
 let pendingBox: Partial<Record<Team, {lap: number; instruction: Instruction; source:'mock'|'live'}>> = {};
 let driverPit: Partial<Record<Team, DriverPitCall>> = {};
 let manualUntil = {a: 0, b: 0};
 interface SoloRadioState {
  flag: string;
  scIn: boolean;
  weatherTyre: string;
  damageWarned: boolean;
  wearWarned: boolean;
  fuelWarnedLap: number;
  pitWindowLap: number;
  pitExitStops: number;
  finished: boolean;
  lastAt: number;
 }
 const emptySoloState = (): SoloRadioState => ({
  flag: 'green', scIn: false, weatherTyre: 'dry', damageWarned: false, wearWarned: false,
  fuelWarnedLap: -9, pitWindowLap: -1, pitExitStops: 0, finished: false, lastAt: -100,
 });
 let soloRadio: Record<Team, SoloRadioState> = {a: emptySoloState(), b: emptySoloState()};
 let sequence = 0;
 let logSequence = 0;
 const eventLog: Record<RaceLogKind, RaceLogEntry[]> = {strategy: [], driver: [], radio: []};
 let eventLogSubscribed = false;
 let history: Race[] = [];
 let replay: Race[] = [];
 let bestReplayScore = 0;
 let captureUntil = 0;
 let flashbackSnaps: Race[] = [];
 let lastFlashbackTick = -999;
 let difficulty: DriveDifficulty = 'pro';
 let closeRacing = FEEL.switches.closeRacing;

 const clockNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
 let timer: ReturnType<typeof setInterval> | undefined;
 let prev = clockNow();
 let accumulator = 0;
 let closed = false;
 let lastExternalStepAt = 0;
 let lastPublishAt = 0;
 let lastPublishedPhase: Race['phase'] = race.phase;
 let lastPublishedEventId = 0;
 let lastPublishedRadioId = 0;

 // Reusable zero-GC presentation frame for smooth 60/120/144 Hz local rendering
 let viewRace: Race | undefined;
 let viewCarA: Race['cars']['a'] | undefined;
 let viewCarB: Race['cars']['b'] | undefined;
 let viewCars: Race['cars'] | undefined;
 let viewControl: NonNullable<Race['control']> | undefined;
 let viewSafety: NonNullable<NonNullable<Race['control']>['safetyCar']> | undefined;
 const viewField: NonNullable<Race['field']> = [];
 const viewFieldSlots: NonNullable<Race['field']> = [];

 function presentRace(): Race {
  if (race.phase !== 'racing') return race;
  const rem = Math.max(0, Math.min(DT, accumulator));
  const fieldAge = (race.tick % FIELD_STEP_TICKS) * DT;
  const dtField = fieldAge + rem;

  const projectCar = (src: Race['cars']['a'], dst: Race['cars']['a'] | undefined) => {
   const out = dst ? Object.assign(dst, src) : {...src};
   if (src.finishTime === null && src.pit !== 'stopped' && rem > 0) {
    out.distance = src.distance + src.speed * Math.cos(src.heading) * rem;
    out.offset = src.offset + src.lateralVelocity * rem;
   }
   return out;
  };
  viewCarA = projectCar(race.cars.a, viewCarA);
  viewCarB = projectCar(race.cars.b, viewCarB);
  viewCars ??= {a: viewCarA, b: viewCarB};
  viewCars.a = viewCarA;
  viewCars.b = viewCarB;

  viewField.length = race.field.length;
  for (let i = 0; i < race.field.length; i++) {
   const src = race.field[i];
   let slot = viewFieldSlots[i];
   if (!slot) slot = viewFieldSlots[i] = {...src};
   else Object.assign(slot, src);
   if (src.finishTime === null && src.pit !== 'stopped' && dtField > 0) {
    slot.distance = src.distance + src.speed * dtField;
    const recentHit = src.lastImpact && race.time - src.lastImpact.time < 0.25;
    slot.offset = src.offset + (src.lateralVelocity ?? 0) * (recentHit ? dtField * 0.25 : dtField);
   }
   viewField[i] = slot;
  }

  let control = race.control;
  if (control?.safetyCar && rem > 0) {
   viewSafety = viewSafety ? Object.assign(viewSafety, control.safetyCar) : {...control.safetyCar};
   viewSafety.distance = control.safetyCar.distance + control.safetyCar.speed * rem;
   viewControl = viewControl ? Object.assign(viewControl, control) : {...control};
   viewControl.safetyCar = viewSafety;
   control = viewControl;
  }

  if (!viewRace) {
   viewRace = {...race, time: race.time + rem, cars: viewCars, field: viewField, control};
  } else {
   Object.assign(viewRace, race);
   viewRace.time = race.time + rem;
   viewRace.cars = viewCars;
   viewRace.field = viewField;
   viewRace.control = control;
  }
  return viewRace;
 }

 const isHidden = () => typeof document !== 'undefined'
  && (document.hidden || document.documentElement?.dataset?.mcpHidden==='true');

 const emitLog = (update: RaceLogUpdate) => {
  if (eventLogSubscribed) c.onEventLog?.(update);
 };

 const log = (t: Team, data: RaceLogData, lap = race.cars[t].lap + 1) => {
  const entry: RaceLogEntry = {id: ++logSequence, time: race.time, lap, team: t, data: structuredClone(data)};
  const list = eventLog[data.kind];
  list.push(entry);
  const discarded = list.length > LOG_LIMIT[data.kind] ? list.shift()!.id : undefined;
  emitLog({type: 'event-log', entries: [entry], discarded});
 };

 const buildState = (): RaceState => ({
  type: 'state',
  room: room.room,
  race: structuredClone(race),
  replayAvailable:history.length>0,
  connected: {a: true, b: true},
  decisions: {a: decisions.a ? structuredClone(decisions.a) : null, b: decisions.b ? structuredClone(decisions.b) : null},
  intents: {...intents},
  engineerCalls: {...engineerCalls},
  driverStats: {a: {...driverStats.a}, b: {...driverStats.b}},
  matchup,
  players: {a: {...players.a}, b: {...players.b}},
  mode: 'mock',
  serverTime: Date.now(),
  physicsHz: 120,
  snapshotHz: 30,
  speed: cfg.speed,
  paidCalls: 0,
  ...(cfg.watch ? {watch: true} : {}),
  ...(cfg.solo ? {solo: true} : {}),
  ...(cfg.drive || driverMode.a !== 'jev' || driverMode.b !== 'jev' || engineerMode.a !== 'mock' || engineerMode.b !== 'mock'
   ? {drive: cfg.drive, driverMode: {...driverMode}, engineerMode: {...engineerMode}, engineerConnected: {a: role==='engineer'&&localTeam==='a', b: role==='engineer'&&localTeam==='b'}}
   : {}),
 });

 const publish = () => {
  if (closed) return;
  const s = buildState();
  c.state = s;
  c.received = performance.now();
  c.onSnapshot?.(s, c.received);
 };

 const applyInstruction = (t: Team, instruction: Instruction, source:'mock'|'live') => {
  const car = race.cars[t], track = getTrack(race.circuit);
  const position = track.wrap(car.distance);
  const late = race.phase === 'racing' && car.distance >= 0 && car.pit === 'none' && position > pitCommitmentPoint(track.PIT_ENTRY);
  const driverCall = driverPit[t];
  if (driverCallStands(car, driverCall)) instruction = keepDriverCall(instruction, car, driverCall);
  if (!driverCallStands(car, driverCall) || driverCall.lap <= car.lap) delete pendingBox[t];
  let applied = instruction.energy ? {...instruction, energy: {...instruction.energy, startJoules: car.ersDeployed ?? 0}} : instruction;
  if (late && instruction.box !== car.instruction.box) {
   if (instruction.box && car.lap + 1 < race.laps) pendingBox[t] = {lap: car.lap + 1, instruction: structuredClone(instruction), source};
   applied = {
    ...applied,
    box: car.instruction.box,
    line: instruction.box
     ? (pendingBox[t] ? 'Past pit commitment. Box next lap.' : 'Past pit commitment. Stay out to the flag.')
     : 'Pit entry committed. Continue to the box.',
   };
  }
  car.instruction = structuredClone(applied);
  car.intent.ers = false;
  decisions[t] = null;
  return applied;
 };

 const radio = (t: Team, instruction: Instruction, source: 'mock' | 'live' = 'mock') => {
  const applied = applyInstruction(t, instruction, source);
  const transmission: Radio = {id: ++sequence, time: race.time, team: t, speaker: 'ENGINEER', text: applied.line, source, responseMs: 0};
  race.radio.push(transmission);
  race.radio = race.radio.slice(-20);
  event(race, 'radio', t, applied.line);
  log(t, {kind: 'radio', speaker: transmission.speaker, source, text: transmission.text, responseMs: 0, instruction: applied});
  return transmission;
 };

 const callPit = (t: Team, box: boolean, tyre: Compound) => {
  const car = race.cars[t], queued = pendingBox[t];
  if (!canOrderPit(race, car) || (box && car.tyreSets && car.tyreSets[tyre] <= 0)) return;
  delete driverPit[t];
  if (box && (car.instruction.box || queued)) {
   // The stop is already ordered, so only its tyres change.
   Object.assign(queued?.instruction ?? car.instruction, {tyre, line: pitOrder(car, true, tyre).line});
   event(race, 'radio', t, `NEXT TYRES · ${compoundName(tyre).toUpperCase()}`);
  } else radio(t, pitOrder(car, box, tyre));
  const waiting = pendingBox[t];
  if (waiting || car.instruction.box === box) driverPit[t] = {lap: waiting?.lap ?? car.lap, stops: car.stops, box, tyre};
  publish();
 };

 const applyIntent = (t: Team, decision: Decision) => {
  race.cars[t].intent = structuredClone(decision.intent);
  intents[t]++;
  const {reply: spoken, ...intent} = decision.intent;
  log(t, {kind: 'driver', engine: players[t].engine, source: decision.source, responseMs: 0, sequence: decision.sequence, intent});
  const text = spoken.trim();
  if (text) race.cars[t].lastDriverReport = text;
  if (intents[t] === 1 || intents[t] % 20 === 0) {
   const reply: Radio = {id: ++sequence, time: race.time, team: t, speaker: players[t].engine === 'luna' ? 'LUNA' : 'JEV', text, source: 'mock', responseMs: 0};
   race.radio.push(reply);
   race.radio = race.radio.slice(-20);
  }
 };

 const updateSoloHumanEngineer = (t: Team) => {
  const car = race.cars[t];
  const st = soloRadio[t];
  if (car.finishTime !== null) {
   if (!st.finished) {
    st.finished = true;
    radio(t, {...car.instruction, box: false, line: 'Chequered flag. Bring the car in.'}, 'mock');
   }
   return;
  }
  const track = getTrack(race.circuit);
  const {flag} = raceControlTelemetry(race);
  const scIn = Boolean(race.control?.safetyCarInLap);
  const repairLaps = Math.max(0, race.laps - 1 - Math.floor((car.distance + track.LENGTH - track.PIT_ENTRY) / track.LENGTH));
  const advise = (line: string, urgent = false) => {
   if (!urgent && race.time - st.lastAt < 16) return;
   st.lastAt = race.time;
   engineerCalls[t]++;
   // Advisory only: preserve the player's own box decision instead of hijacking steering.
   radio(t, {...car.instruction, line}, 'mock');
  };

  // 1. Race Control changes (Safety Car, SC recall, Full-Course Yellow)
  if (flag !== st.flag || scIn !== st.scIn) {
   st.flag = flag;
   st.scIn = scIn;
   if (flag === 'yellow') {
    advise('Full-course yellow. Slow down and hold position.', true);
    return;
   }
   if (flag === 'safety-car') {
    advise(scIn
     ? 'Safety car in next lap. Hold position and prepare for the restart.'
     : car.wear > .45 && repairLaps > 1 && !car.instruction.box
      ? 'Safety car out. Box this lap for a cheap stop.'
      : 'Safety car out. Close up to the queue and hold position.', true);
    return;
   }
  }

  // 2. Pit exit clear after completing a stop
  if (car.stops > st.pitExitStops && car.pit === 'none') {
   st.pitExitStops = car.stops;
   st.damageWarned = false;
   st.wearWarned = false;
   advise('Pit exit clear. Push now. This is the undercut lap.', true);
   return;
  }
  if (car.pit !== 'none') return;

  // 3. Weather tyre crossover (dry <-> inter <-> full wet)
  const targetWeather = weatherTyre(race.control, car.compound);
  const weatherBucket = targetWeather === 'wet' ? 'wet' : targetWeather === 'intermediate' ? 'intermediate' : 'dry';
  const carBucket = car.compound === 'wet' ? 'wet' : car.compound === 'intermediate' ? 'intermediate' : 'dry';
  if (weatherBucket !== st.weatherTyre) {
   st.weatherTyre = weatherBucket;
   if (weatherBucket !== carBucket && repairLaps > 0) {
    const label = weatherBucket === 'wet' ? 'full wets' : weatherBucket === 'intermediate' ? 'intermediates' : 'slicks';
    advise(`Box for ${label}. Manage the grip until pit entry.`, true);
    return;
   }
  }

  // Stay completely quiet during the opening 12 seconds (lights launch & Turn 1) unless an urgent hazard fired above.
  if (race.time < 12) return;

  // 4. Genuine wing/aero damage (>= 22%, never trivial paint rubs)
  const dmg = damageLevel(car.damage);
  if (dmg >= .22 && !st.damageWarned && repairLaps > 0) {
   st.damageWarned = true;
   advise('Box for repairs. Bring the car back in one piece.', true);
   return;
  }

  // 5. Natural pit window approaching (never on lap 1 grid start; only when approaching pit entry on the real pit lap)
  const pitLap = race.laps <= 4 ? 1 : Math.max(1, Math.floor(race.laps / 2) - 1);
  const distToPit = track.wrap(track.PIT_ENTRY - car.distance);
  const mandatoryLastChance = repairLaps === 1 && !dryCompoundRuleSatisfied(race, car);
  if (!car.instruction.box && !pendingBox[t] && !race.wetRace && repairLaps > 0 && st.pitWindowLap !== car.lap
   && ((car.stops === 0 && car.lap >= pitLap && distToPit <= 1800 && distToPit > 240) || (mandatoryLastChance && distToPit <= 2000 && distToPit > 240))) {
   st.pitWindowLap = car.lap;
   const suggested = nextTyre(race, t);
   const line = suggested === 'soft'
    ? 'Box, box. Soft tyres. We are going for the undercut.'
    : suggested === 'medium'
     ? 'Box, box. Medium tyres. We are going for the undercut.'
     : 'Box, box. Hard tyres. We are going for the undercut.';
   advise(line);
   return;
  }

  // 6. Tyre cliff warning (once per stint)
  if (car.wear >= .68 && !st.wearWarned) {
   st.wearWarned = true;
   advise('Tyres are dropping. Manage the rears. Harvest on entry.');
   return;
  }

  // 7. Tight fuel sample on 10+ lap races
  if (race.laps >= 10 && car.lap - st.fuelWarnedLap >= 2 && projectFuelAtFlag(race, t) < FIA_MIN_FUEL_KG + .3) {
   st.fuelWarnedLap = car.lap;
   advise('Fuel tight for the FIA sample. Lift and coast in sector 2.');
  }
 };

 const updateStrategy = (t: Team) => {
  const car = race.cars[t];
  if (race.phase !== 'racing') return;
  if (driverMode[t] === 'human' && engineerMode[t] !== 'joined') {
   const pending = pendingBox[t];
   if (pending && car.lap >= pending.lap && car.pit === 'none' && car.finishTime === null) {
    radio(t, pending.instruction, pending.source);
    delete pendingBox[t];
    return;
   }
   updateSoloHumanEngineer(t);
   return;
  }
  if (car.finishTime !== null) return;
  if (lastSector[t] !== car.sector) {
   lastSector[t] = car.sector;
   if (car.distance > 0) {
    gapHistory[t].push(sectorGaps(race, t));
    if (gapHistory[t].length > 6) gapHistory[t].shift();
   }
  }
  const previous = engineerWindow[t];
  const controlRevision = race.control?.revision ?? 0;
  if (car.pit !== 'none') return;
  const wetBand = wetnessBand(race.control?.wetness ?? 0);
  const fuelThreshold = race.laps >= 10 ? FIA_MIN_FUEL_KG : 0;
  const fuelTight = projectFuelAtFlag(race, t) < fuelThreshold;
  const change = `${car.stops}/${Boolean(car.damage)}/${wetBand}/${fuelTight}/${dryCompoundRuleSatisfied(race, car)}`;
  const win = {lap: car.lap, change, controlRevision};
  const pending = pendingBox[t];
  if (pending && car.lap >= pending.lap && car.pit === 'none') {
   radio(t, pending.instruction, pending.source);
   engineerWindow[t] = win;
   return;
  }
  if (engineerMode[t] === 'joined') return;
  if (!strategistDue(previous, car.lap, change) || Date.now() <= manualUntil[t]) return;
  engineerWindow[t] = win;
  engineerCalls[t]++;
  radio(t, mockEngineer(race, t, true, gapHistory[t]), 'mock');
 };

 const stopClock = () => {
  if (timer) {
   clearInterval(timer);
   timer = undefined;
  }
  accumulator=0;
 };

 const reset = () => {
  stopClock();
  race = createRace(race.laps, race.circuit);
  decisions = {a: null, b: null};
  intents = {a: 0, b: 0};
  engineerCalls = {a: 0, b: 0};
  gapHistory = {a: [], b: []};
  lastSector = {};
  engineerWindow = {};
  pendingBox = {};
  driverPit = {};
  manualUntil = {a: 0, b: 0};
  soloRadio = {a: emptySoloState(), b: emptySoloState()};
  history = [];
  replay = [];
  bestReplayScore = 0;
  captureUntil = 0;
  flashbackSnaps = [];
  lastFlashbackTick = -999;
  delete humanInputs.a;
  delete humanInputs.b;
  for (const list of Object.values(eventLog)) list.length = 0;
  emitLog({type: 'event-log', reset: true, entries: []});
  publish();
 };

 const advance = (steps: number) => {
  if (race.phase === 'lobby' || race.phase === 'finished') return;
  const nowMs = Date.now();
  for (let n = 0; n < steps; n++) {
   const oldLeader = race.leader;
   let controls: Partial<Record<Team, DriverControls>> | undefined;
   for (const t of TEAMS) {
    if (driverMode[t] === 'human') {
     const entry = humanInputs[t];
     const input = entry && nowMs - entry.at < 1500 ? entry.input : {throttle: 0, brake: 0, steer: 0};
     (controls ??= {})[t] = humanInputToControls(race.cars[t], input);
    }
   }
   const stepOptions: StepRaceOptions | undefined = cfg.drive && cfg.solo && localTeam && driverMode[localTeam] === 'human'
    ? {
       paceScale: FEEL.difficultyPace[difficulty],
       focusDistance: race.cars[localTeam].distance,
       closeRacing,
      }
    : undefined;
   stepRace(race, controls, undefined, undefined, stepOptions);
   if ((race.phase as Race['phase']) === 'finished') break;
   if (race.phase === 'racing') {
    if (cfg.drive && cfg.solo && FEEL.switches.flashback && race.tick - lastFlashbackTick >= 30) {
     lastFlashbackTick = race.tick;
     flashbackSnaps.push(structuredClone(race));
     if (flashbackSnaps.length > 48) flashbackSnaps.shift();
    }
    if (race.tick % 24 === 0) {
     for (const t of TEAMS) {
      if (race.cars[t].finishTime !== null) continue;
      if (driverMode[t] === 'autopilot') {
       const decision: Decision = {sequence: race.tick, responseMs: 0, source: 'mock', intent: autopilotIntent(race, t)};
       decisions[t] = decision;
       applyIntent(t, decision);
      } else if (driverMode[t] === 'jev') {
       const decision: Decision = {sequence: race.tick, responseMs: 0, source: 'mock', intent: mockDriver(race, t)};
       decisions[t] = decision;
       applyIntent(t, decision);
      }
     }
    }
    for (const t of TEAMS) updateStrategy(t);
   }
   if (race.phase === 'racing' && race.tick % 8 === 0) {
    history.push(replayFrame(race));
    if (history.length > 120) history.shift();
   }
   if (race.phase === 'racing' && race.cars.a.finishTime === null && race.cars.b.finishTime === null && oldLeader !== race.leader && race.cars.a.pit === 'none' && race.cars.b.pit === 'none') {
    const score = 100 - Math.abs(race.cars.a.distance - race.cars.b.distance);
    if (score > bestReplayScore) {
     bestReplayScore = score;
     replay = history.slice();
     captureUntil = race.time + 3;
    }
   }
   if (race.phase === 'racing' && captureUntil > race.time && race.tick % 8 === 0 && replay.at(-1)?.tick !== race.tick) {
    replay.push(replayFrame(race));
    if (replay.length > 165) replay.shift();
   }
  }
 };

 const pump = (now = clockNow(), external = false) => {
  if (closed || race.phase === 'lobby' || race.phase === 'finished') return;
  if (isHidden()) { prev = now; return; }
  accumulator += Math.min(0.25, Math.max(0, (now - prev) / 1000)) * cfg.speed;
  prev = now;
  const steps = Math.min(120, Math.floor(accumulator * 120));
  accumulator -= steps / 120;
  if (steps > 0) advance(steps);
  const latestEv = race.events.at(-1)?.id ?? 0;
  const latestRad = race.radio.at(-1)?.id ?? 0;
  const urgent = race.phase !== lastPublishedPhase || latestEv !== lastPublishedEventId || latestRad !== lastPublishedRadioId;
  if (!external || urgent || now - lastPublishAt >= 33) {
   lastPublishAt = now;
   lastPublishedPhase = race.phase;
   lastPublishedEventId = latestEv;
   lastPublishedRadioId = latestRad;
   publish();
  }
  if ((race.phase as Race['phase']) === 'finished' || (race.phase as Race['phase']) === 'lobby') stopClock();
 };

 const startClock = () => {
  if (timer || closed || race.phase === 'lobby' || race.phase === 'finished') return;
  prev = clockNow();
  timer = setInterval(() => {
   if (closed) { stopClock(); return; }
   const now = clockNow();
   // Yield to requestAnimationFrame while stepLocal() is actively driving the clock.
   if (lastExternalStepAt > 0 && now - lastExternalStepAt < 100) return;
   pump(now, false);
  }, 33);
 };

 const onVisibility = () => {
  if (!isHidden()) prev = clockNow();
 };
 if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('mcp-visibility', onVisibility);
 }

 const c: Connection = {
  state: null,
  team:localTeam,
  role:localTeam?role:undefined,
  canReset: true,
  status: 'CONNECTED',
  latency: 0,
  received: performance.now(),
  onReplay: () => {},
  subscribeEventLog: (subscribe: boolean) => {
   if(closed)return;
   eventLogSubscribed = subscribe;
   if (subscribe) {
    emitLog({type: 'event-log', reset: true, entries: Object.values(eventLog).flat().sort((a, b) => a.id - b.id)});
   }
  },
  claimAudio: async () => !closed,
  releaseAudio: () => {},
  stepLocal: (nowMs?: number) => {
   if (closed || !FEEL.switches.lowLatencyLocal) return null;
   const now = nowMs ?? clockNow();
   lastExternalStepAt = now;
   pump(now, true);
   return presentRace();
  },
  flashback: () => {
   if (closed || !cfg.drive || !cfg.solo || !FEEL.switches.flashback || race.phase !== 'racing' || flashbackSnaps.length < 2) return false;
   const targetIdx = Math.max(0, flashbackSnaps.length - 16);
   const snap = flashbackSnaps[targetIdx];
   flashbackSnaps.length = targetIdx + 1;
   race = structuredClone(snap);
   lastFlashbackTick = race.tick;
   accumulator = 0;
   prev = clockNow();
   publish();
   return true;
  },
  quickRestart: () => {
   if (closed) return;
   reset();
   race.phase = 'lights';
   publish();
   startClock();
  },
  setLocalDriveOptions: (opts) => {
   if (opts.difficulty) difficulty = opts.difficulty;
   if (typeof opts.closeRacing === 'boolean') closeRacing = opts.closeRacing;
  },
  send: (msg: ClientMessage) => {
   if (closed) return;
   if (msg.type === 'start') {
    if (race.phase === 'lobby') {
     race.phase = 'lights';
     publish();
     startClock();
    }
    return;
   }
   if (msg.type === 'reset') { reset(); return; }
   if (msg.type === 'circuit' && isCircuit(msg.circuit)) { race.circuit = msg.circuit; reset(); return; }
   if (msg.type === 'laps' && cfg.drive && race.phase === 'lobby') { race.laps = msg.laps; reset(); return; }
   if (msg.type === 'matchup' && !cfg.solo && isMatchup(msg.matchup)) { matchup = msg.matchup; players = makePlayers(matchup); reset(); return; }
   if (msg.type === 'replay') { c.onReplay(structuredClone(replay.length ? replay : history)); return; }
   if (msg.type === 'race-control') {
    const hazard = parseHazard(msg.hazard);
    if (hazard && applyHazard(race, getTrack(race.circuit), hazard)) {
     for (const t of TEAMS) updateStrategy(t);
     publish();
    }
    return;
   }
   if (msg.type === 'driver-mode') {
    if(role==='engineer')return;
    const t = localTeam ?? 'a';
    if ((msg.mode === 'human' || msg.mode === 'jev' || msg.mode === 'autopilot') && driverMode[t] !== msg.mode) {
     driverMode[t] = msg.mode;
     decisions[t]=null;
     if (msg.mode !== 'human') delete humanInputs[t];
     if (race.phase === 'racing') {
      const label = msg.mode === 'human' ? 'MANUAL CONTROL · YOU ARE DRIVING' : msg.mode === 'jev' ? 'JEV IN CONTROL' : 'AUTOPILOT ENGAGED';
      event(race, 'radio', t, label);
     }
     publish();
    }
    return;
   }
   if (msg.type === 'engineer-mode') {
    const t = localTeam ?? 'a';
    if ((msg.mode === 'mock' || msg.mode === 'joined') && engineerMode[t] !== msg.mode) {
     engineerMode[t] = msg.mode;
     if (msg.mode === 'mock') { manualUntil[t] = 0; delete engineerWindow[t]; }
     publish();
    }
    return;
   }
   if (msg.type === 'control') {
    const input=msg.input;
    if(localTeam&&role!=='engineer'&&driverMode[localTeam]==='human'&&input&&
     [input.throttle,input.brake,input.steer].every(Number.isFinite)){
     humanInputs[localTeam] = {input:{...input}, at: Date.now()};
    }
    return;
   }
   if (msg.type === 'pit-call') {
    if (localTeam && role !== 'engineer' && driverMode[localTeam] === 'human' && typeof msg.box === 'boolean' && compounds.includes(msg.tyre)) callPit(localTeam, msg.box, msg.tyre);
    return;
   }
   if (msg.type === 'radio') {
    if(!localTeam)return;
    const t = localTeam;
    const i = msg.instruction;
    if (i && ['push', 'balanced', 'manage'].includes(i.pace) && ['deploy', 'balanced', 'harvest'].includes(i.ers) && compounds.includes(i.tyre) && ['attack', 'defend', 'hold'].includes(i.tactic) && typeof i.box === 'boolean' && typeof i.line === 'string' && i.line.length <= 180) {
     manualUntil[t] = Date.now() + 3000;
     delete driverPit[t];
     radio(t, {pace: i.pace, ers: i.ers, box: i.box, tyre: i.tyre, tactic: i.tactic, line: i.line}, role==='engineer'||engineerMode[t] === 'joined' ? 'live' : 'mock');
     publish();
    }
    return;
   }
  },
  close: () => {
   if (closed) return;
   closed = true;
   stopClock();
   c.onAudioLost?.();
   c.onSnapshot=c.onEventLog=c.onQuestionAccepted=c.onQuestionError=c.onAudioLost=undefined;
   c.onReplay=()=>{};
   c.team=null;c.role=undefined;c.canReset=false;c.status='DISCONNECTED';
   if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('mcp-visibility', onVisibility);
   }
  },
 };

 // Emit initial state asynchronously so callers can register onSnapshot first
 queueMicrotask(() => publish());
 return c;
}
