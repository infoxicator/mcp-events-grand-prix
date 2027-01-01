import {clamp, type MusicCue} from './mix';
import type {RadioClip} from './radio-clips';

export type LoopSample = 'engine-idle' | 'engine-low' | 'engine-mid' | 'engine-high' | 'engine-overrun' | 'engine-body'
 | 'gearbox' | 'turbo' | 'inverter' | 'tyre' | 'tyre-roll' | 'gravel' | 'grass' | 'brakes' | 'skid'
 | 'safety-v8' | 'rotor' | 'wind' | 'rain' | 'spray' | 'crowd' | 'radio-static';
export type EffectSample = 'kerb' | 'impact' | 'carbon' | 'guardrail' | 'pit-gun' | 'pit-jack' | 'pit-release'
 | 'pit-socket' | 'pit-seat' | 'pit-torque' | 'contact' | 'sideswipe' | 'shift-up' | 'shift-down'
 | 'radio-on' | 'radio-off' | 'red-light' | 'lights-out' | 'drs' | 'tyre-pickup' | 'rewind';
export type Sample = LoopSample | EffectSample | RadioClip | MusicCue;

const urls = import.meta.glob<string>(['../assets/audio/*.mp3', '../assets/audio/radio/*.mp3'],
 {eager: true, import: 'default', query: '?url&no-inline'});

export function audioDevice() {
 if (typeof window === 'undefined') return undefined;
 return window.AudioContext ?? (window as Window & {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
}

export function createSampleBank(context: AudioContext) {
 const buffers = new Map<Sample, AudioBuffer>();
 const requests = new Map<Sample, Promise<AudioBuffer | undefined>>();
 const abort = new AbortController();
 function load(id: Sample) {
  const existing = requests.get(id);
  if (existing) return existing;
  const url = urls[`../assets/audio/${id}.mp3`];
  if (!url || abort.signal.aborted) return Promise.resolve(undefined);
  const request = Promise.resolve().then(async () => {
   const response = await fetch(url, {signal: abort.signal});
   if (!response.ok) return;
   const data = await response.arrayBuffer();
   if (abort.signal.aborted) return;
   const buffer = await context.decodeAudioData(data);
   if (abort.signal.aborted) return;
   buffers.set(id, buffer);
   return buffer;
  }).catch(() => undefined);
  requests.set(id, request);
  return request;
 }
 return {
  get: (id: Sample) => buffers.get(id), load,
  dispose() { abort.abort(); buffers.clear(); requests.clear(); },
 };
}
export type SampleBank = ReturnType<typeof createSampleBank>;

const parameterTargets = new WeakMap<AudioParam, number>();
export function target(parameter: AudioParam, value: number, when: number, smooth = .045) {
 if (!Number.isFinite(value)) return;
 if (Math.abs((parameterTargets.get(parameter) ?? Infinity) - value) < .0005) return;
 parameterTargets.set(parameter, value);
 parameter.cancelScheduledValues(when);
 parameter.setTargetAtTime(value, when, smooth);
}

export function gain(context: AudioContext, level = 0) {
 const node = context.createGain();
 node.gain.value = level;
 return node;
}

export function source(context: AudioContext, buffer: AudioBuffer, output: AudioNode, loop: boolean, at: number, rate = 1, offset = 0) {
 const node = context.createBufferSource();
 node.buffer = buffer;
 node.loop = loop;
 node.playbackRate.value = rate;
 node.connect(output);
 node.onended = () => node.disconnect();
 node.start(at, offset);
 return node;
}

export function retireSource(node: AudioBufferSourceNode, level: GainNode, now: number, fade = .012) {
 level.gain.cancelScheduledValues(now);
 level.gain.setTargetAtTime(0, now, fade);
 node.stop(now + fade * 7);
}

export function closeAudioDevice(context: AudioContext) {
 const close = () => { if (context.state !== 'closed') void context.close().catch(() => {}); };
 if (context.state === 'running') setTimeout(close, 120);
 else close();
}

export function loopLayer(context: AudioContext, bank: SampleBank, id: LoopSample, output: AudioNode, seed = 0) {
 let voice: {node: AudioBufferSourceNode; level: GainNode} | undefined;
 let requested = false;
 function update(amount: number, rate = 1, smooth = .05, pitchSmooth = .029) {
  const now = context.currentTime;
  if (!voice && amount > .0005) {
   const buffer = bank.get(id);
   if (buffer) {
    const level = gain(context);
    level.connect(output);
    const node = source(context, buffer, level, true, now, rate, (seed * .618034 % 1) * buffer.duration);
    node.onended = () => { node.disconnect(); level.disconnect(); };
    voice = {node, level};
   } else if (!requested) { requested = true; void bank.load(id); }
  }
  if (voice) {
   target(voice.node.playbackRate, rate, now, pitchSmooth);
   target(voice.level.gain, amount, now, smooth);
  }
  return Boolean(voice);
 }
 update.stop = () => {
  if (!voice) return;
  retireSource(voice.node, voice.level, context.currentTime);
  voice = undefined;
 };
 return update;
}

/** A temporary pressure-pulse bed for unavailable or still-decoding recordings. */
export function fallbackMotor(context: AudioContext) {
 const rate = context.sampleRate;
 const pulses = 72, period = rate / 300;
 const buffer = context.createBuffer(1, Math.round(pulses * period), rate);
 const data = buffer.getChannelData(0);
 let random = 417;
 for (let i = 0; i < pulses; i++) {
  random = (random * 16807) % 2147483647;
  const center = Math.round(i * period + (random % 13) - 6);
  const level = [.82, .58, .69, .66, .76, .52][i % 6] * (.87 + random % 30 / 100);
  for (let j = 0; j < period * 2; j++) {
   const t = j / rate;
   const blowdown = (1 - Math.exp(-t * 6800)) * Math.exp(-t * 1300);
   const resonance = .23 * Math.sin(t * 2 * Math.PI * 680) * Math.exp(-t * 540);
   data[(center + j + data.length) % data.length] += level * (blowdown + resonance);
  }
 }
 const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
 for (let i = 0; i < data.length; i++) data[i] = Math.tanh((data[i] - mean) * 2.4);
 return buffer;
}

export const sampleRateRatio = (rpm: number, doppler: number) => clamp(rpm / 6000 * doppler, .31, 2.7);
