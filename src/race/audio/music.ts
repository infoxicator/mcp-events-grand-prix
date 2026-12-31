import {musicMix, type MusicCue, type MusicState} from './mix';
import {gain, retireSource, source, target, type SampleBank} from './samples';

export function createMusic(context: AudioContext, bank: SampleBank, output: AudioNode) {
 let state: MusicState = {phase: 'lobby', visible: false, finalLap: false, replay: false};
 let enabled = true, duck = 0;
 let current: MusicCue | undefined, playing: AudioBufferSourceNode | undefined, level: GainNode | undefined;
 let generation = 0, disposed = false, startedAt = 0, replayOffset = 0;

 function refresh() {
  if (disposed) return;
  const mix = musicMix(state, enabled, duck);
  const next = mix?.cue;
  const now = context.currentTime;
  if (next === current) {
   if (level && mix) target(level.gain, mix.gain, now, duck > 0 ? .027 : .20);
   return;
  }
  if (state.visible && state.replay && state.paused && playing && current === 'music-race') {
   replayOffset = Math.max(0, now - startedAt);
  } else if (!state.replay || !enabled || !state.visible) replayOffset = 0;
  const fade = !next ? .015 : current === 'music-lights' ? .045 : .16;
  if (playing && level) {
   retireSource(playing, level, now, fade);
  }
  playing = level = undefined;
  current = next;
  const request = ++generation;
  if (!mix) return;
  const start = (buffer?: AudioBuffer) => {
   if (!buffer || request !== generation || disposed) return;
   const latest = musicMix(state, enabled, duck);
   if (!latest) return;
   const audioTime = context.currentTime;
   const node = level = gain(context);
   node.connect(output);
   const offset = latest.loop && state.replay && buffer.duration ? replayOffset % buffer.duration : 0;
   startedAt = audioTime - offset;
   playing = source(context, buffer, node, latest.loop, audioTime, 1, offset);
   const track = playing;
   track.onended = () => {
    track.disconnect();
    node.disconnect();
    if (playing === track) playing = level = undefined;
   };
   target(node.gain, latest.gain, audioTime, mix.cue === 'music-lights' ? .055 : .18);
  };
  const buffer = bank.get(mix.cue);
  if (buffer) start(buffer);
  else void bank.load(mix.cue).then(start);
 }

 return {
  update(next: MusicState) { state = next; refresh(); },
  enable(value: boolean) { enabled = value; refresh(); },
  duck(amount: number) { duck = amount; refresh(); },
  dispose() {
   enabled = false;
   refresh();
   disposed = true;
  },
 };
}
