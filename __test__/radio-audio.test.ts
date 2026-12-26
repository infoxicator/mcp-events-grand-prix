import {afterEach, describe, expect, it, vi} from 'vitest';
import {createRadioVoice} from '../src/race/audio/radio';
import {findRadioClip} from '../src/race/audio/radio-clips';
import {keepDriverCall, pitOrder} from '../src/race/pit-call';
import {createRace, defaultInstruction} from '../src/race/physics';
import type {Compound} from '../src/race/types';

const assets = import.meta.glob('../src/race/assets/audio/radio/*.mp3', {import: 'default', query: '?url&no-inline'});
const warmUp = defaultInstruction().line;
const clearAir = 'You have clear air. Keep the pressure on.';

describe('engineer radio clips', () => {
 it('matches stock lines after normalizing case, whitespace and final punctuation', () => {
  expect(findRadioClip(warmUp)).toBe('radio/warm-up');
  expect(findRadioClip('  DRS  ZONE. Use it if the dash is green. attack  ')).toBe('radio/drs');
  expect(findRadioClip('Past pit commitment. Box next lap.')).toBe('radio/late-box');
  expect(findRadioClip('Box for full wets. Manage the grip until pit entry.')).toBe('radio/box-full-wets');
  expect(findRadioClip(`${clearAir} Copy, understood?`)).toBeUndefined();
  expect(findRadioClip('Box this lap for super soft tyres.')).toBeUndefined();
 });

 it('ships separate recordings for each pit order, fuel sector and branding variant', () => {
  const car = createRace().cars.a;
  const tyres: Compound[] = ['soft', 'medium', 'hard', 'intermediate', 'wet'];
  const stockLines = tyres.flatMap(tyre => {
   const call = {lap: car.lap, stops: car.stops, tyre, box: true};
   const nextLap = {...call, lap: car.lap + 1};
   return [
    pitOrder(car, true, tyre).line,
    keepDriverCall(defaultInstruction(), car, call).line,
    keepDriverCall(pitOrder(car, true, tyre), car, nextLap).line,
   ];
  });
  for (const reason of ['Fuel tight to the flag.', 'Fuel tight for the FIA sample.', 'Fuel tight for the sample.']) {
   for (const sector of [2, 3]) stockLines.push(`${reason} Lift and coast in sector ${sector}.`);
  }
  const clips = stockLines.map(findRadioClip);
  expect(new Set(clips).size).toBe(stockLines.length);
  for (const clip of clips) expect(assets[`../src/race/assets/audio/${clip}.mp3`]).toBeDefined();
 });

 it('matches both engineer console presets and generated form orders', () => {
  expect(findRadioClip('Box, box. Hard tyres. Going for the undercut.')).toBe('radio/preset-box-hard');
  expect(findRadioClip('Box this lap for wet tyres.')).toBe('radio/box-this-wet');
  expect(findRadioClip('Pace push, ERS deploy, attack when ready.')).toBeUndefined();
  for (const pace of ['push', 'balanced', 'manage']) {
   for (const ers of ['balanced', 'deploy', 'harvest']) {
    for (const tactic of ['hold', 'defend', 'attack']) {
     const clip = findRadioClip(`Pace ${pace}, ERS ${ers}, ${tactic}.`);
     expect(clip).toBe(`radio/order-${pace}-${ers}-${tactic}`);
     expect(assets[`../src/race/assets/audio/${clip}.mp3`]).toBeDefined();
    }
   }
  }
 });
});

function player() {
 const output = {} as AudioNode;
 const clip = {} as AudioBuffer;
 const level = {gain: {value: 0, cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn()},
  connect: vi.fn(), disconnect: vi.fn()};
 const makeNode = () => ({
  onended: () => {}, buffer: undefined as AudioBuffer | undefined, loop: false,
  playbackRate: {value: 1}, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(),
 });
 const nodes: ReturnType<typeof makeNode>[] = [];
 const context = {
  currentTime: 3, createGain: () => level,
  createBufferSource() { const node = makeNode(); nodes.push(node); return node; },
 } as unknown as AudioContext;
 const samples = {
  get: vi.fn<() => AudioBuffer | undefined>(() => clip),
  load: vi.fn<() => Promise<AudioBuffer | undefined>>(),
 };
 const gate = vi.fn();
 const callbacks = {start: vi.fn(), end: vi.fn()};
 return {voice: createRadioVoice(context, output, samples, gate), samples, clip, output, level, nodes, gate, callbacks};
}

function pendingClip() {
 let resolve!: (clip: AudioBuffer) => void;
 const promise = new Promise<AudioBuffer>(done => { resolve = done; });
 return {promise, resolve};
}

describe('engineer radio playback', () => {
 afterEach(() => vi.useRealTimers());

 it('routes a decoded clip to the mixer and closes the gate when the buffer ends', () => {
  const {voice, gate, callbacks, nodes, output, level, clip} = player();
  voice.speak(warmUp, callbacks);
  expect(nodes[0].buffer).toBe(clip);
  expect(nodes[0].start).toHaveBeenCalledWith(3, 0);
  expect(level.connect).toHaveBeenCalledWith(output);
  expect(gate.mock.calls).toEqual([[true]]);
  expect(callbacks.start).toHaveBeenCalledOnce();
  expect(callbacks.end).not.toHaveBeenCalled();

  nodes[0].onended();
  expect(nodes[0].disconnect).toHaveBeenCalledOnce();
  expect(gate.mock.calls).toEqual([[true], [false]]);
  expect(callbacks.end).toHaveBeenCalledOnce();
 });

 it('interrupts active speech and ignores stale cancellation and end events', () => {
  const {voice, gate, callbacks, nodes} = player();
  const cancel = voice.speak(warmUp, callbacks);
  const second = {start: vi.fn(), end: vi.fn()};
  const cancelSecond = voice.speak(clearAir, second);
  expect(callbacks.end).toHaveBeenCalledOnce();
  expect(nodes[0].stop).toHaveBeenCalledOnce();
  expect(second.start).toHaveBeenCalledOnce();
  cancel();
  nodes[0].onended();
  expect(gate.mock.calls).toEqual([[true], [false], [true]]);
  expect(second.end).not.toHaveBeenCalled();

  cancelSecond();
  nodes[1].onended();
  expect(nodes[1].stop).toHaveBeenCalledOnce();
  expect(gate.mock.calls).toEqual([[true], [false], [true], [false]]);
  expect(second.end).not.toHaveBeenCalled();
 });

 it('cancels a pending clip without reopening the gate when decoding finishes', async () => {
  const {voice, samples, clip, gate, callbacks, nodes} = player();
  const pending = pendingClip();
  samples.get.mockReturnValue(undefined);
  samples.load.mockReturnValue(pending.promise);
  voice.speak(warmUp, callbacks);
  expect(samples.load).toHaveBeenCalledWith('radio/warm-up');
  expect(callbacks.start).not.toHaveBeenCalled();

  voice.stop();
  pending.resolve(clip);
  await pending.promise;
  expect(nodes).toHaveLength(0);
  expect(gate).not.toHaveBeenCalled();
  expect(callbacks.end).toHaveBeenCalledOnce();
 });

 it('opens the gate when an uncached recording is ready', async () => {
  const {voice, samples, clip, gate, callbacks, nodes} = player();
  const ready = Promise.resolve(clip);
  samples.get.mockReturnValue(undefined);
  samples.load.mockReturnValue(ready);
  voice.speak(warmUp, callbacks);
  expect(gate).not.toHaveBeenCalled();
  await ready;
  expect(nodes[0].buffer).toBe(clip);
  expect(gate.mock.calls).toEqual([[true]]);
  nodes[0].onended();
  expect(gate.mock.calls).toEqual([[true], [false]]);
 });

 it.each(['custom', 'slow', 'missing'])('uses a bounded carrier burst for a %s call', async variant => {
  vi.useFakeTimers();
  const {voice, samples, clip, callbacks, gate, nodes} = player();
  const pending = pendingClip();
  samples.get.mockReturnValue(undefined);
  samples.load.mockReturnValue(variant === 'slow' ? pending.promise : Promise.resolve(undefined));
  voice.speak(variant === 'custom' ? 'Live strategy. Mind the traffic.' : warmUp, callbacks);
  if (variant === 'slow') expect(gate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(850);
  pending.resolve(clip);
  await vi.runAllTimersAsync();
  expect(gate.mock.calls).toEqual([[true], [false]]);
  expect(nodes).toHaveLength(0);
  expect(callbacks.start).toHaveBeenCalledOnce();
  expect(callbacks.end).toHaveBeenCalledOnce();
 });
});
