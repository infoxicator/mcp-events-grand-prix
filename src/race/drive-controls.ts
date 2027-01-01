import type {PlayerInputs} from './drive-physics';
import {DEFAULT_KEY_BINDINGS, FEEL, type KeyBindings} from './feel-tuning';

export interface DriveActionCallbacks {
 onCamera: () => void;
 onMenu: () => void;
 onMfdCycle: () => void;
 onBoxToggle: () => void;
 onCompoundCycle: () => void;
 onErsMode: (dir: 1 | -1) => void;
 onBrakeBias: (delta: number) => void;
 onHaloToggle: () => void;
 onRacingLineToggle: () => void;
 onAudioToggle: () => void;
 onFlashback?: () => void;
 onQuickRestart?: () => void;
}

export type HapticEventKind = 'impact' | 'kerb' | 'offtrack' | 'lockup' | 'wheelspin' | 'shift' | 'drs' | 'pit-gun';

export interface TouchInputState {
 throttle: number;
 brake: number;
 steer: number;
 ersOvertake: boolean;
 drsPulse: boolean;
 shiftUpPulse: boolean;
 shiftDownPulse: boolean;
 lookBack: boolean;
}

export interface DriveControlState {
 inputs: PlayerInputs;
 lookBack: boolean;
 gamepadName: string | null;
}

export interface DriveControlOptions {
 bindings?: KeyBindings;
 ersToggle?: boolean;
 rearViewToggle?: boolean;
 touchAutoGas?: boolean;
}

export interface DriveControls {
 poll(dt: number, active: boolean, onGrid?: boolean): DriveControlState;
 rumble(strong: number, weak: number, durationMs?: number, priority?: number): void;
 haptic(kind: HapticEventKind, intensity?: number): void;
 setOptions(opts: Partial<DriveControlOptions>): void;
 setCapturingBind(capturing: boolean): void;
 readonly touch: TouchInputState;
 clearPulses(): void;
 dispose(): void;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const textControl='input, select, textarea, [role="textbox"], [contenteditable]:not([contenteditable="false"])';
function isTypingTarget(target:EventTarget|null){
 return target instanceof Element&&(target instanceof HTMLElement&&target.isContentEditable||Boolean(target.closest(textControl)));
}
export function blocksRaceHotkey(event:KeyboardEvent){
 return event.defaultPrevented||event.isComposing||event.metaKey||event.ctrlKey||event.altKey||
  isTypingTarget(event.target)||Boolean(document.querySelector('dialog[open]'));
}

function applyDeadzone(raw: number, deadzone = 0.07, linearity = 1.38): number {
 const abs = Math.abs(raw);
 if (abs <= deadzone) return 0;
 const norm = (abs - deadzone) / (1 - deadzone);
 return Math.sign(raw) * Math.pow(clamp(norm, 0, 1), linearity);
}

const HAPTIC_RECIPES: Record<HapticEventKind, {strong: number; weak: number; durationMs: number; priority: number}> = {
 impact: {strong: 0.95, weak: 0.72, durationMs: 210, priority: 4},
 'pit-gun': {strong: 0.36, weak: 0.68, durationMs: 55, priority: 3},
 drs: {strong: 0.14, weak: 0.42, durationMs: 36, priority: 2},
 shift: {strong: 0.18, weak: 0.28, durationMs: 24, priority: 2},
 kerb: {strong: 0.28, weak: 0.56, durationMs: 34, priority: 2},
 lockup: {strong: 0.44, weak: 0.74, durationMs: 75, priority: 1},
 offtrack: {strong: 0.52, weak: 0.36, durationMs: 85, priority: 1},
 wheelspin: {strong: 0.16, weak: 0.48, durationMs: 55, priority: 1},
};

export function createDriveControls(callbacks: DriveActionCallbacks, initialOptions: DriveControlOptions = {}): DriveControls {
 const keys = new Set<string>();
 const ac = new AbortController();
 const {signal} = ac;

 let bindings: KeyBindings = {...DEFAULT_KEY_BINDINGS, ...initialOptions.bindings};
 let ersToggleMode = Boolean(initialOptions.ersToggle);
 let rearViewToggleMode = Boolean(initialOptions.rearViewToggle);
 let touchAutoGas = Boolean(initialOptions.touchAutoGas);
 let capturingBind = false;

 // Newest-direction-wins tracking for keyboard steering
 let lastSteerKeyDir: 1 | -1 | 0 = 0;

 // Toggle states when hold-or-toggle accessibility modes are enabled
 let ersToggled = false;
 let rearViewToggled = false;

 // Edge-triggered pulses consumed on the next physics poll
 let drsPulse = false;
 let shiftUpPulse = false;
 let shiftDownPulse = false;

 // Crisp single-stage keyboard ramps (fast response + rapid return/counter-steer)
 let keyThrottle = 0;
 let keyBrake = 0;
 let keySteer = 0;

 // Track previous gamepad button states for edge detection
 const prevButtons = new Map<number, boolean>();
 let activeGamepadIndex: number | null = null;
 let activeGamepadName: string | null = null;
 let lastRumbleAt = 0;
 let lastRumblePriority = 0;
 let lastRumbleUntil = 0;

 const touch: TouchInputState = {
  throttle: 0,
  brake: 0,
  steer: 0,
  ersOvertake: false,
  drsPulse: false,
  shiftUpPulse: false,
  shiftDownPulse: false,
  lookBack: false,
 };

 function releaseInputs(){
  keys.clear();
  lastSteerKeyDir = 0;
  keyThrottle=keyBrake=keySteer=0;
  touch.throttle=touch.brake=touch.steer=0;
  touch.ersOvertake=touch.lookBack=false;
  clearPulses();
 }

 function isSteerLeftCode(code: string) {
  return code === bindings.steerLeft || (bindings.steerLeft === 'KeyA' && code === 'ArrowLeft');
 }
 function isSteerRightCode(code: string) {
  return code === bindings.steerRight || (bindings.steerRight === 'KeyD' && code === 'ArrowRight');
 }
 function isThrottleCode(code: string) {
  return code === bindings.throttle || (bindings.throttle === 'KeyW' && code === 'ArrowUp');
 }
 function isBrakeCode(code: string) {
  return code === bindings.brake || (bindings.brake === 'KeyS' && code === 'ArrowDown');
 }
 function isErsCode(code: string) {
  return code === bindings.ers || (bindings.ers === 'ShiftLeft' && (code === 'ShiftRight' || code === 'KeyO'));
 }
 function isRearViewCode(code: string) {
  return code === bindings.rearView || (bindings.rearView === 'KeyB' && code === 'KeyN');
 }

 const PREVENT_CODES = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
 ]);

 window.addEventListener(
  'keydown',
  e => {
   if (capturingBind) return;
   if (blocksRaceHotkey(e)) return;
   if (e.code === 'Space' && e.target instanceof Element && e.target.closest('button, summary, [role="button"]')) return;
   if (PREVENT_CODES.has(e.code)) e.preventDefault();

   const firstPress = !e.repeat && !keys.has(e.code);
   keys.add(e.code);
   if (firstPress) {
    if (isSteerLeftCode(e.code)) lastSteerKeyDir = 1;
    else if (isSteerRightCode(e.code)) lastSteerKeyDir = -1;
   }
   if (!firstPress) return;

   if (e.code === 'Escape') {
    e.preventDefault();
    callbacks.onMenu();
    return;
   }
   if (ersToggleMode && isErsCode(e.code)) {
    ersToggled = !ersToggled;
    return;
   }
   if (rearViewToggleMode && isRearViewCode(e.code)) {
    rearViewToggled = !rearViewToggled;
    return;
   }
   if (e.code === bindings.drs || (bindings.drs === 'Space' && e.code === 'KeyF')) {
    drsPulse = true;
   } else if (e.code === bindings.shiftUp || (bindings.shiftUp === 'KeyE' && (e.code === 'KeyX' || e.code === 'PageUp'))) {
    shiftUpPulse = true;
   } else if (e.code === bindings.shiftDown || (bindings.shiftDown === 'KeyQ' && (e.code === 'KeyZ' || e.code === 'PageDown'))) {
    shiftDownPulse = true;
   } else if (e.code === bindings.camera) {
    callbacks.onCamera();
   } else if (e.code === 'KeyM') {
    callbacks.onMfdCycle();
   } else if (e.code === bindings.pit) {
    callbacks.onBoxToggle();
   } else if (e.code === bindings.tyre) {
    callbacks.onCompoundCycle();
   } else if (e.code === bindings.ersDown || (bindings.ersDown === 'Digit1' && e.code === 'KeyJ')) {
    callbacks.onErsMode(-1);
   } else if (e.code === bindings.ersUp || (bindings.ersUp === 'Digit2' && e.code === 'KeyK')) {
    callbacks.onErsMode(1);
   } else if (e.code === bindings.biasDown) {
    callbacks.onBrakeBias(-1);
   } else if (e.code === bindings.biasUp) {
    callbacks.onBrakeBias(1);
   } else if (e.code === 'KeyH') {
    callbacks.onHaloToggle();
   } else if (e.code === bindings.racingLine) {
    callbacks.onRacingLineToggle();
   } else if (e.code === bindings.audio) {
    callbacks.onAudioToggle();
   } else if (e.code === bindings.flashback) {
    callbacks.onFlashback?.();
   } else if (e.code === bindings.restart) {
    callbacks.onQuickRestart?.();
   }
  },
  {signal},
 );

 window.addEventListener(
  'keyup',
  e => {
   keys.delete(e.code);
  },
  {signal},
 );

 window.addEventListener(
  'blur',
  releaseInputs,
  {signal},
 );
 document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseInputs();},{signal});
 document.addEventListener('focusin',event=>{
  if(isTypingTarget(event.target)||document.querySelector('dialog[open]'))releaseInputs();
 },{signal});

 window.addEventListener(
  'gamepadconnected',
  e => {
   activeGamepadIndex = e.gamepad.index;
   activeGamepadName = e.gamepad.id;
  },
  {signal},
 );

 window.addEventListener(
  'gamepaddisconnected',
  e => {
   if (activeGamepadIndex === e.gamepad.index) {
    activeGamepadIndex = null;
    activeGamepadName = null;
    prevButtons.clear();
   }
  },
  {signal},
 );

 function findGamepad(): Gamepad | null {
  if (!navigator.getGamepads) return null;
  const pads = navigator.getGamepads();
  if (activeGamepadIndex !== null) {
   const pad = pads[activeGamepadIndex];
   if (pad && pad.connected) return pad;
  }
  for (const pad of pads) {
   if (pad && pad.connected) {
    activeGamepadIndex = pad.index;
    activeGamepadName = pad.id;
    return pad;
   }
  }
  activeGamepadName = null;
  return null;
 }

 function edgeButton(pad: Gamepad, idx: number): boolean {
  const down = Boolean(pad.buttons[idx]?.pressed);
  const was = prevButtons.get(idx) ?? false;
  prevButtons.set(idx, down);
  return down && !was;
 }

 function poll(dt: number, active: boolean, onGrid = false): DriveControlState {
  const step = clamp(dt, 0.001, 0.05);
  const pad = findGamepad();
  const typing=isTypingTarget(document.activeElement);
  active=active&&!typing&&!capturingBind;

  // Handle gamepad edge-triggered buttons even when paused (so Start unpauses)
  let padDrs = false;
  let padShiftUp = false;
  let padShiftDown = false;
  let padLookBack = false;
  let padThrottle = 0;
  let padBrake = 0;
  let padSteer = 0;
  let padOvertake = false;

  if (pad) {
   if(edgeButton(pad,9)&&!typing&&!document.querySelector('dialog[open]:not(#drive-pause)'))callbacks.onMenu();
   if (active) {
    padDrs = edgeButton(pad, 3); // Y / Triangle
    padShiftUp = edgeButton(pad, 5); // RB / R1
    padShiftDown = edgeButton(pad, 4); // LB / L1
    if (edgeButton(pad, 8)) callbacks.onCamera(); // Back / Share
    if (edgeButton(pad, 1)) callbacks.onMfdCycle(); // B / Circle
    if (edgeButton(pad, 2)) callbacks.onBoxToggle(); // X / Square
    if (edgeButton(pad, 10)) callbacks.onCompoundCycle(); // L3
    if (edgeButton(pad, 12)) callbacks.onErsMode(1); // D-Pad Up
    if (edgeButton(pad, 13)) callbacks.onErsMode(-1); // D-Pad Down
    if (edgeButton(pad, 14)) callbacks.onBrakeBias(-1); // D-Pad Left
    if (edgeButton(pad, 15)) callbacks.onBrakeBias(1); // D-Pad Right
    if (ersToggleMode && edgeButton(pad, 0)) ersToggled = !ersToggled;
    if (rearViewToggleMode && edgeButton(pad, 11)) rearViewToggled = !rearViewToggled;
   } else {
    // Still track button state so releasing while unpausing doesn't misfire
    for (const idx of [0, 1, 2, 3, 4, 5, 8, 10, 11, 12, 13, 14, 15]) edgeButton(pad, idx);
   }

   padThrottle = clamp(pad.buttons[7]?.value ?? 0, 0, 1); // RT / R2
   padBrake = clamp(pad.buttons[6]?.value ?? 0, 0, 1); // LT / L2
   // Gamepad Left Stick X: left is -1, right is +1 -> negate so left is +1
   padSteer = applyDeadzone(-(pad.axes[0] ?? 0));
   padOvertake = ersToggleMode ? false : Boolean(pad.buttons[0]?.pressed); // A / Cross (hold)
   padLookBack = rearViewToggleMode ? false : Boolean(pad.buttons[11]?.pressed); // R3
  }

  if(!active){
   releaseInputs();
   return {inputs:{throttle:0,brake:0,steer:0,ersOvertake:false,drsToggle:false,shiftUp:false,shiftDown:false},lookBack:false,gamepadName:activeGamepadName};
  }

  // Digital keyboard inputs with crisp single-stage ramp & newest-direction-wins steering
  let rawThrottle = 0;
  let rawBrake = 0;
  let steerLeft = false;
  let steerRight = false;
  let keyErsHeld = false;
  let keyRearHeld = false;
  for (const code of keys) {
   if (isThrottleCode(code)) rawThrottle = 1;
   if (isBrakeCode(code)) rawBrake = 1;
   if (isSteerLeftCode(code)) steerLeft = true;
   if (isSteerRightCode(code)) steerRight = true;
   if (isErsCode(code)) keyErsHeld = true;
   if (isRearViewCode(code)) keyRearHeld = true;
  }

  let rawSteer = 0;
  if (steerLeft && steerRight) {
   rawSteer = FEEL.switches.newestDirectionWins && lastSteerKeyDir !== 0 ? lastSteerKeyDir : 0;
  } else if (steerLeft) {
   rawSteer = 1;
   lastSteerKeyDir = 1;
  } else if (steerRight) {
   rawSteer = -1;
   lastSteerKeyDir = -1;
  }

  const throttleRate = rawThrottle > keyThrottle ? 11.5 : 15.0;
  keyThrottle += (rawThrottle - keyThrottle) * Math.min(1, step * throttleRate);
  if (Math.abs(keyThrottle - rawThrottle) < 0.01) keyThrottle = rawThrottle;

  const brakeRate = rawBrake > keyBrake ? 12.5 : 16.0;
  keyBrake += (rawBrake - keyBrake) * Math.min(1, step * brakeRate);
  if (Math.abs(keyBrake - rawBrake) < 0.01) keyBrake = rawBrake;

  const steerRate = rawSteer === 0 ? 15.0 : Math.sign(rawSteer) !== Math.sign(keySteer) ? 19.0 : 10.5;
  keySteer += (rawSteer - keySteer) * Math.min(1, step * steerRate);
  if (Math.abs(keySteer - rawSteer) < 0.01) keySteer = rawSteer;

  const autoTouchThrottle = touchAutoGas && touch.brake < 0.05 && rawBrake < 0.05 ? 1 : 0;
  // A button has no intermediate position. Hold 10,400 rpm on the grid,
  // then use the full pedal as soon as the lights go out. Analogue triggers
  // still let the driver balance revs and risk wheelspin.
  const digital = Math.max(keyThrottle, touch.throttle, autoTouchThrottle);
  const throttle = clamp(Math.max(onGrid && FEEL.switches.interactiveLaunch ? Math.min(.72, digital) : digital, padThrottle), 0, 1);
  const brake = clamp(Math.max(keyBrake, padBrake, touch.brake), 0, 1);

  const analogActive = Math.abs(padSteer) > 0.01 || Math.abs(touch.steer) > 0.01;
  const steer =
   Math.abs(padSteer) > 0.01
    ? padSteer
    : Math.abs(touch.steer) > 0.01
      ? touch.steer
      : clamp(keySteer, -1, 1);

  const ersOvertake =
   (ersToggleMode ? ersToggled : keyErsHeld) ||
   padOvertake ||
   touch.ersOvertake;

  const lookBack = (rearViewToggleMode ? rearViewToggled : keyRearHeld) || padLookBack || touch.lookBack;

  const inputs: PlayerInputs = {
   throttle,
   brake,
   steer,
   ersOvertake,
   drsToggle: drsPulse || padDrs || touch.drsPulse,
   shiftUp: shiftUpPulse || padShiftUp || touch.shiftUpPulse,
   shiftDown: shiftDownPulse || padShiftDown || touch.shiftDownPulse,
   analogSteer: analogActive,
  };

  drsPulse = false;
  shiftUpPulse = false;
  shiftDownPulse = false;
  touch.drsPulse = false;
  touch.shiftUpPulse = false;
  touch.shiftDownPulse = false;

  return {
   inputs,
   lookBack,
   gamepadName: activeGamepadName,
  };
 }

 function rumble(strong: number, weak: number, durationMs = 70, priority = 1) {
  if (!FEEL.switches.haptics) return;
  const now = performance.now();
  // Higher-priority events (e.g., impacts) can preempt ongoing lower-priority rumble.
  if (now < lastRumbleUntil && priority <= lastRumblePriority && now - lastRumbleAt < 45) return;
  if (priority < lastRumblePriority && now < lastRumbleUntil) return;
  const pad = findGamepad() as (Gamepad & {
   vibrationActuator?: {
    playEffect?: (
     type: string,
     params: {
      startDelay: number;
      duration: number;
      weakMagnitude: number;
      strongMagnitude: number;
     },
    ) => Promise<void>;
   };
  }) | null;
  if (!pad?.vibrationActuator?.playEffect) return;
  const s = clamp(strong, 0, 1);
  const w = clamp(weak, 0, 1);
  if (s < 0.04 && w < 0.04) return;
  lastRumbleAt = now;
  lastRumblePriority = priority;
  lastRumbleUntil = now + durationMs;
  pad.vibrationActuator
   .playEffect('dual-rumble', {
    startDelay: 0,
    duration: durationMs,
    weakMagnitude: w,
    strongMagnitude: s,
   })
   .catch(() => {});
 }

 function haptic(kind: HapticEventKind, intensity = 1) {
  if (!FEEL.switches.haptics) return;
  const recipe = HAPTIC_RECIPES[kind];
  const scale = clamp(intensity, 0.2, 1);
  const duration = kind === 'impact' ? Math.round(recipe.durationMs * Math.max(.23, scale)) : recipe.durationMs;
  rumble(recipe.strong * scale, recipe.weak * scale, duration, recipe.priority);
 }

 function setOptions(opts: Partial<DriveControlOptions>) {
  if (opts.bindings) bindings = {...DEFAULT_KEY_BINDINGS, ...opts.bindings};
  if (typeof opts.ersToggle === 'boolean') {
   ersToggleMode = opts.ersToggle;
   if (!ersToggleMode) ersToggled = false;
  }
  if (typeof opts.rearViewToggle === 'boolean') {
   rearViewToggleMode = opts.rearViewToggle;
   if (!rearViewToggleMode) rearViewToggled = false;
  }
  if (typeof opts.touchAutoGas === 'boolean') {
   touchAutoGas = opts.touchAutoGas;
  }
 }

 function setCapturingBind(capturing: boolean) {
  capturingBind = capturing;
  if (capturing) releaseInputs();
 }

 function clearPulses() {
  drsPulse = false;
  shiftUpPulse = false;
  shiftDownPulse = false;
  touch.drsPulse = false;
  touch.shiftUpPulse = false;
  touch.shiftDownPulse = false;
 }

 function dispose() {
  ac.abort();
  releaseInputs();
  prevButtons.clear();
 }

 return {poll, rumble, haptic, setOptions, setCapturingBind, touch, clearPulses, dispose};
}
