import type {CircuitId} from './track';

export type DriveDifficulty = 'rookie' | 'pro' | 'legend';

export type RemappableAction =
 | 'throttle'
 | 'brake'
 | 'steerLeft'
 | 'steerRight'
 | 'drs'
 | 'ers'
 | 'shiftUp'
 | 'shiftDown'
 | 'camera'
 | 'rearView'
 | 'pit'
 | 'tyre'
 | 'ersDown'
 | 'ersUp'
 | 'biasDown'
 | 'biasUp'
 | 'racingLine'
 | 'audio'
 | 'flashback'
 | 'restart';

export type KeyBindings = Record<RemappableAction, string>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
 throttle: 'KeyW',
 brake: 'KeyS',
 steerLeft: 'KeyA',
 steerRight: 'KeyD',
 drs: 'Space',
 ers: 'ShiftLeft',
 shiftUp: 'KeyE',
 shiftDown: 'KeyQ',
 camera: 'KeyC',
 rearView: 'KeyB',
 pit: 'KeyP',
 tyre: 'KeyT',
 ersDown: 'Digit1',
 ersUp: 'Digit2',
 biasDown: 'BracketLeft',
 biasUp: 'BracketRight',
 racingLine: 'KeyL',
 audio: 'KeyV',
 flashback: 'Backspace',
 restart: 'KeyR',
};

export const ACTION_LABELS: Record<RemappableAction, string> = {
 throttle: 'Gas',
 brake: 'Brake',
 steerLeft: 'Steer Left',
 steerRight: 'Steer Right',
 drs: 'DRS',
 ers: 'ERS Boost',
 shiftUp: 'Shift Up',
 shiftDown: 'Shift Down',
 camera: 'Camera',
 rearView: 'Rear View',
 pit: 'Pit / Stay Out',
 tyre: 'Next Tyres',
 ersDown: 'ERS Down',
 ersUp: 'ERS Up',
 biasDown: 'Brake Bias −',
 biasUp: 'Brake Bias +',
 racingLine: 'Racing Line',
 audio: 'Sound',
 flashback: 'Flashback (-4s)',
 restart: 'Quick Restart',
};

export interface FeelSwitches {
 lowLatencyLocal: boolean;
 newestDirectionWins: boolean;
 drsInputBuffer: boolean;
 cameraShake: boolean;
 speedFov: boolean;
 distinctSurfaces: boolean;
 interactiveLaunch: boolean;
 haptics: boolean;
 cockpitCues: boolean;
 pbDelta: boolean;
 closeRacing: boolean;
 flashback: boolean;
 finishBeat: boolean;
 colourBlindLine: boolean;
}

export interface FeelTuning {
 switches: FeelSwitches;
 motionIntensity: number; // 0..1 (scales camera shake + speed FOV)
 drsBufferMs: number;
 fov: {
  tcamMaxBoost: number;
  cockpitMaxBoost: number;
  noseBase: number;
  noseMaxBoost: number;
  chaseBase: number;
  chaseMaxBoost: number;
  boostPunch: number;
  chaseSmoothTau: number;
 };
 shake: {
  drainPerSec: number;
  maxPosM: number;
  maxRollRad: number;
  maxPitchRad: number;
  impactScale: number;
  kerbGain: number;
  offTrackGain: number;
  lockupGain: number;
 };
 surfaces: {
  gravelGrip: number;
  gravelDrag: number;
  grassGrip: number;
  grassDrag: number;
  asphaltRunoffGrip: number;
  asphaltRunoffDrag: number;
  wetKerbGrip: number;
 };
 launch: {
  optimalMinRpm: number;
  optimalMaxRpm: number;
  overRevRpm: number;
  biteSpeedMs: number;
 };
 difficultyPace: Record<DriveDifficulty, number>;
 closeRacingMaxPct: number;
 finishBeatMs: number;
}

export interface FeelPreferences {
 motionIntensity: number;
 ersToggle: boolean;
 rearViewToggle: boolean;
 touchAutoGas: boolean;
 difficulty: DriveDifficulty;
 closeRacing: boolean;
 bindings: KeyBindings;
}

const PREFS_KEY = 'jev-feel-prefs-v1';
const PB_KEY_PREFIX = 'jev-pb-v1:';
const SETUP_KEY = 'jev-last-setup-v1';
const TRACE_STEP_M = 10;

function readStorage(key: string): string | null {
 try {
  return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
 } catch {
  return null;
 }
}

function writeStorage(key: string, value: string): void {
 try {
  if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
 } catch {
  // Ignore storage restrictions in embedded iframes / private contexts.
 }
}

function defaultMotionIntensity(): number {
 try {
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
 } catch {
  // Ignore in non-browser environments.
 }
 return 1;
}

export function createDefaultFeelTuning(): FeelTuning {
 return {
  switches: {
   lowLatencyLocal: true,
   newestDirectionWins: true,
   drsInputBuffer: true,
   cameraShake: true,
   speedFov: true,
   distinctSurfaces: true,
   interactiveLaunch: true,
   haptics: true,
   cockpitCues: true,
   pbDelta: true,
   closeRacing: true,
   flashback: true,
   finishBeat: true,
   colourBlindLine: true,
  },
  motionIntensity: defaultMotionIntensity(),
  drsBufferMs: 200,
  fov: {
   tcamMaxBoost: 8.5,
   cockpitMaxBoost: 7.5,
   noseBase: 64,
   noseMaxBoost: 9.0,
   chaseBase: 55,
   chaseMaxBoost: 13.5,
   boostPunch: 2.8,
   chaseSmoothTau: 0.14,
  },
  shake: {
   drainPerSec: 2.1,
   maxPosM: 0.032,
   maxRollRad: 0.014,
   maxPitchRad: 0.009,
   impactScale: 0.52,
   kerbGain: 0.22,
   offTrackGain: 0.24,
   lockupGain: 0.16,
  },
  surfaces: {
   gravelGrip: 0.48,
   gravelDrag: 3.6,
   grassGrip: 0.58,
   grassDrag: 2.6,
   asphaltRunoffGrip: 0.94,
   asphaltRunoffDrag: 1.0,
   wetKerbGrip: 0.78,
  },
  launch: {
   optimalMinRpm: 9200,
   optimalMaxRpm: 11600,
   overRevRpm: 12200,
   biteSpeedMs: 4.8,
  },
  difficultyPace: {
   rookie: 0.88,
   pro: 0.97,
   legend: 1.03,
  },
  closeRacingMaxPct: 0.055,
  finishBeatMs: 1450,
 };
}

/** Shared live tuning object; every pattern can be toggled or tuned live at runtime. */
export const FEEL: FeelTuning = createDefaultFeelTuning();

export function loadFeelPreferences(): FeelPreferences {
 const base: FeelPreferences = {
  motionIntensity: defaultMotionIntensity(),
  ersToggle: false,
  rearViewToggle: false,
  touchAutoGas: false,
  difficulty: 'pro',
  closeRacing: true,
  bindings: {...DEFAULT_KEY_BINDINGS},
 };
 const raw = readStorage(PREFS_KEY);
 if (!raw) {
  FEEL.motionIntensity = base.motionIntensity;
  FEEL.switches.closeRacing = base.closeRacing;
  return base;
 }
 try {
  const parsed = JSON.parse(raw) as Partial<FeelPreferences>;
  if (typeof parsed.motionIntensity === 'number' && Number.isFinite(parsed.motionIntensity)) {
   base.motionIntensity = Math.max(0, Math.min(1, parsed.motionIntensity));
  }
  if (typeof parsed.ersToggle === 'boolean') base.ersToggle = parsed.ersToggle;
  if (typeof parsed.rearViewToggle === 'boolean') base.rearViewToggle = parsed.rearViewToggle;
  if (typeof parsed.touchAutoGas === 'boolean') base.touchAutoGas = parsed.touchAutoGas;
  if (parsed.difficulty === 'rookie' || parsed.difficulty === 'pro' || parsed.difficulty === 'legend') {
   base.difficulty = parsed.difficulty;
  }
  if (typeof parsed.closeRacing === 'boolean') base.closeRacing = parsed.closeRacing;
  if (parsed.bindings && typeof parsed.bindings === 'object') {
   for (const key of Object.keys(DEFAULT_KEY_BINDINGS) as RemappableAction[]) {
    const val = (parsed.bindings as Record<string, unknown>)[key];
    if (typeof val === 'string' && val.length > 0 && val.length <= 32) {
     base.bindings[key] = val;
    }
   }
  }
 } catch {
  // Corrupted storage falls back to defaults cleanly.
 }
 FEEL.motionIntensity = base.motionIntensity;
 FEEL.switches.closeRacing = base.closeRacing;
 return base;
}

export function saveFeelPreferences(prefs: FeelPreferences): void {
 FEEL.motionIntensity = Math.max(0, Math.min(1, prefs.motionIntensity));
 FEEL.switches.closeRacing = prefs.closeRacing;
 writeStorage(PREFS_KEY, JSON.stringify(prefs));
}

export function formatKeyCode(code: string): string {
 if (code.startsWith('Key')) return code.slice(3);
 if (code.startsWith('Digit')) return code.slice(5);
 if (code === 'Space') return 'Space';
 if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
 if (code === 'BracketLeft') return '[';
 if (code === 'BracketRight') return ']';
 if (code === 'ArrowUp') return '↑';
 if (code === 'ArrowDown') return '↓';
 if (code === 'ArrowLeft') return '←';
 if (code === 'ArrowRight') return '→';
 if (code === 'Backspace') return 'Bksp';
 return code;
}

export interface StoredSetup {
 circuit?: CircuitId;
 laps?: 3 | 5 | 10;
 gearbox?: 'auto' | 'manual';
 tc?: 'full' | 'medium' | 'off';
 abs?: boolean;
 line?: 'full' | 'corners' | 'off';
 pitAssist?: boolean;
 help?: 'off' | 'low' | 'high';
}

export function loadStoredSetup(): StoredSetup | null {
 const raw = readStorage(SETUP_KEY);
 if (!raw) return null;
 try {
  const parsed = JSON.parse(raw) as StoredSetup;
  return parsed && typeof parsed === 'object' ? parsed : null;
 } catch {
  return null;
 }
}

export function saveStoredSetup(setup: StoredSetup): void {
 writeStorage(SETUP_KEY, JSON.stringify(setup));
}

export interface CircuitPbRecord {
 bestLap: number;
 trace: number[];
 savedAt: number;
}

export function loadCircuitPb(circuit: CircuitId): CircuitPbRecord | null {
 const raw = readStorage(PB_KEY_PREFIX + circuit);
 if (!raw) return null;
 try {
  const parsed = JSON.parse(raw) as Partial<CircuitPbRecord>;
  if (typeof parsed.bestLap === 'number' && parsed.bestLap > 10 && Array.isArray(parsed.trace)) {
   return {
    bestLap: parsed.bestLap,
    trace: parsed.trace.map(v => (typeof v === 'number' && Number.isFinite(v) ? v : 0)),
    savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
   };
  }
 } catch {
  // Ignore malformed storage.
 }
 return null;
}

export function saveCircuitPb(circuit: CircuitId, bestLap: number, trace: number[]): void {
 if (!(bestLap > 10) || !Number.isFinite(bestLap)) return;
 const compact = trace.map(v => Math.round(v * 1000) / 1000);
 writeStorage(PB_KEY_PREFIX + circuit, JSON.stringify({bestLap, trace: compact, savedAt: Date.now()}));
}

export interface PbDeltaTracker {
 reset(circuit: CircuitId, trackLength: number): void;
 invalidate(): void;
 update(distance: number, lap: number, lapElapsed: number, lastLap: number, trackLength: number, valid: boolean): {
  deltaSeconds: number | null;
  bestLap: number;
  newPb: boolean;
  improvementSeconds: number;
 };
 readonly bestLap: number;
}

export function createPbDeltaTracker(initialCircuit: CircuitId, initialLength: number): PbDeltaTracker {
 let circuit = initialCircuit;
 let length = initialLength;
 let buckets = Math.ceil(length / TRACE_STEP_M) + 2;
 let currentTrace = new Array<number>(buckets).fill(NaN);
 let bestTrace: number[] | null = null;
 let bestLap = 0;
 let trackedLap = 0;
 let clean = true, started = false;

 function loadFor(c: CircuitId, len: number) {
  circuit = c;
  length = len;
  buckets = Math.ceil(len / TRACE_STEP_M) + 2;
  currentTrace = new Array<number>(buckets).fill(NaN);
  trackedLap = 0;
  clean = true; started = false;
  const saved = loadCircuitPb(c);
  if (saved && saved.trace.length >= Math.floor(buckets * 0.9)) {
   bestLap = saved.bestLap;
   bestTrace = saved.trace;
  } else {
   bestLap = saved?.bestLap ?? 0;
   bestTrace = null;
  }
 }

 loadFor(initialCircuit, initialLength);

 function fillTrace(raw: number[]): number[] {
  const filled = [...raw];
  let lastKnown = 0;
  for (let i = 0; i < filled.length; i++) {
   if (Number.isNaN(filled[i])) filled[i] = lastKnown;
   else lastKnown = filled[i];
  }
  return filled;
 }

 return {
  get bestLap() { return bestLap; },
  reset(c: CircuitId, len: number) {
   loadFor(c, len);
  },
  invalidate() { clean = false; },
  update(distance: number, lap: number, lapElapsed: number, lastLap: number, trackLength: number, valid: boolean) {
   if (trackLength !== length) loadFor(circuit, trackLength);
   let newPb = false;
   let improvementSeconds = 0;

   if (lap < trackedLap) {
    currentTrace.fill(NaN);
    trackedLap = lap;
    clean = false;
   } else if (lap > trackedLap) {
    if (started && clean && valid && lap===trackedLap+1 && lastLap > 10 && Number.isFinite(lastLap)) {
     const prevBest = bestLap;
     if (!bestLap || lastLap < bestLap) {
      improvementSeconds = prevBest > 0 ? prevBest - lastLap : 0;
      bestLap = lastLap;
      bestTrace = fillTrace(currentTrace);
      saveCircuitPb(circuit, bestLap, bestTrace);
      newPb = true;
     }
    }
    currentTrace.fill(NaN);
    trackedLap = lap;
    clean = true; started = false;
   }
   // A clean reading at the line cannot erase an earlier assisted or
   // off-track sector. A late join also lacks a usable reference trace.
   if (!started) { started = true; clean &&= lapElapsed < 2; }
   clean &&= valid;

   if (distance > 0 && lapElapsed >= 0 && Number.isFinite(lapElapsed)) {
    const wrapped = ((distance % length) + length) % length;
    const bucket = Math.floor(wrapped / TRACE_STEP_M);
    if (bucket >= 0 && bucket < currentTrace.length && Number.isNaN(currentTrace[bucket])) {
     currentTrace[bucket] = lapElapsed;
    }
    if (clean && bestTrace && bestTrace.length > 1) {
     const fIdx = wrapped / TRACE_STEP_M;
     const i0 = Math.min(bestTrace.length - 1, Math.floor(fIdx));
     const i1 = Math.min(bestTrace.length - 1, i0 + 1);
     const t0 = bestTrace[i0];
     const t1 = bestTrace[i1];
     if (Number.isFinite(t0) && Number.isFinite(t1)) {
      const refT = t0 + (t1 - t0) * (fIdx - i0);
      return {deltaSeconds: lapElapsed - refT, bestLap, newPb, improvementSeconds};
     }
    }
   }

   return {deltaSeconds: null, bestLap, newPb, improvementSeconds};
  },
 };
}
