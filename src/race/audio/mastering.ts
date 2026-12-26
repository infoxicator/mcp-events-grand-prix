import {gain, target} from './samples';

const names = ['engine', 'drivetrain', 'surface', 'aeroWeather', 'fx', 'radioUi', 'music'] as const;
export type Bus = typeof names[number];
export type Space = 'cockpit' | 'circuit' | 'street';
const busLevels: Record<Bus, number> = {
 engine: .76, drivetrain: .89, surface: 1, aeroWeather: .79, fx: .93, radioUi: .93, music: 1,
};

function impulse(context: AudioContext, space: Space) {
 const duration = space === 'cockpit' ? .16 : space === 'street' ? .81 : 1.07;
 const frames = Math.round(context.sampleRate * duration);
 const buffer = context.createBuffer(2, frames, context.sampleRate);
 const reflections = space === 'cockpit' ? [[.006, .31], [.011, -.23], [.022, .14]]
  : space === 'street' ? [[.053, .33], [.103, .23], [.162, -.17], [.237, .12]]
  : [[.032, .15], [.081, .11], [.137, -.13], [.209, .083]];
 for (let channel = 0; channel < 2; channel++) {
  const output = buffer.getChannelData(channel);
  let seed = 18361 + channel * 1587;
  let previous = 0;
  for (let i = 0; i < frames; i++) {
   const seconds = i / context.sampleRate;
   seed = (seed * 16807) % 2147483647;
   previous = previous * .66 + (seed / 2147483647 - .5) * .34;
   output[i] = previous * .037 * Math.min(1, seconds * 95) * Math.exp(-seconds / (duration * .18));
  }
  for (const [seconds, amplitude] of reflections) {
   const start = Math.round(seconds * context.sampleRate * (channel ? 1.13 : 1));
   for (let i = 0; i < 31; i++) {
    output[start + i] += amplitude * Math.sin(i * .49) * Math.exp(-i * .17);
   }
  }
 }
 return buffer;
}

export function createMastering(context: AudioContext, volume: number) {
 const output = gain(context, volume);
 const compressor = context.createDynamicsCompressor();
 compressor.threshold.value = -13;
 compressor.knee.value = 14;
 compressor.ratio.value = 2.35;
 compressor.attack.value = .016;
 compressor.release.value = .16;
 const warmth = context.createWaveShaper();
 warmth.curve = Float32Array.from({length: 2049}, (_, i) => {
  const x = (i - 1024) / 1024;
  return Math.tanh(x * 1.16) / Math.tanh(1.16) * .93;
 });
 warmth.oversample = '2x';
 const ceiling = context.createDynamicsCompressor();
 ceiling.threshold.value = -2.2;
 ceiling.knee.value = 0;
 ceiling.ratio.value = 20;
 ceiling.attack.value = .001;
 ceiling.release.value = .065;
 const fullScaleGuard = context.createWaveShaper();
 fullScaleGuard.curve = Float32Array.from({length: 2049}, (_, i) =>
  Math.min(.97, Math.max(-.97, (i - 1024) / 1024)));
 compressor.connect(warmth).connect(ceiling).connect(fullScaleGuard).connect(output).connect(context.destination);
 const buses = Object.fromEntries(names.map(name => {
  const input = gain(context, busLevels[name]);
  input.connect(compressor);
  return [name, input];
 })) as Record<Bus, GainNode>;
 const reverbs = Object.fromEntries((['cockpit', 'circuit', 'street'] as const).map(space => {
  const node = context.createConvolver();
  node.normalize = false;
  node.buffer = impulse(context, space);
  // Reflections follow the same impact/radio sidechain as the cars.
  node.connect(buses.engine);
  return [space, node];
 })) as Record<Space, ConvolverNode>;
 return {
  buses, reverbs,
  volume(value: number) { target(output.gain, value, context.currentTime, .027); },
  duck(amount: number) {
   const now = context.currentTime, speed = amount > 0 ? .025 : .16;
   target(buses.engine.gain, busLevels.engine * (1 - .46 * amount), now, speed);
   target(buses.drivetrain.gain, busLevels.drivetrain * (1 - .54 * amount), now, speed);
   target(buses.surface.gain, busLevels.surface * (1 - .27 * amount), now, speed);
   target(buses.aeroWeather.gain, busLevels.aeroWeather * (1 - .24 * amount), now, speed);
  },
 };
}
export type Mastering = ReturnType<typeof createMastering>;
