import {musicMix, type MusicCue, type MusicState} from './mix';
import {gain, retireSource, source, target, type SampleBank} from './samples';

interface Track {
 cue: MusicCue;
 voice: AudioBufferSourceNode;
 level: GainNode;
 startedAt: number;
}

// Both race cues are mastered in 4/4 at 140 BPM. Match the playhead within
// the bar when crossing the stripe, even if fetching the cue took a few beats.
const bar = 4 * 60 / 140;

export function createMusic(context: AudioContext, bank: SampleBank, output: AudioNode) {
 let state: MusicState = {phase: 'lobby', visible: false, finalLap: false, replay: false};
 let enabled = true, duck = 0;
 let requested: MusicCue | undefined, active: Track | undefined;
 let generation = 0, disposed = false, replayOffset = 0;

 function stop(fade: number) {
  if (!active) return;
  retireSource(active.voice, active.level, context.currentTime, fade);
  active = undefined;
 }

 function refresh() {
  if (disposed) return;
  const mix = musicMix(state, enabled, duck);
  const now = context.currentTime;
  if (active && mix) target(active.level.gain, mix.gain, now, duck > 0 ? .027 : .20);
  if (requested === mix?.cue) return;
  requested = mix?.cue;
  const request = ++generation;
  if (state.visible && state.replay && state.paused && active?.cue === 'music-race') {
   replayOffset = Math.max(0, now - active.startedAt);
  } else if (!state.replay || !enabled || !state.visible) replayOffset = 0;
  if (!mix) { stop(.015); return; }
  if (active?.cue === requested) return;

  // Keep the old loop playing while the next one decodes. A muted tab, a
  // flashback or another transition can supersede the request in flight.
  const start = (buffer?: AudioBuffer) => {
   if (request !== generation || disposed) return;
   const latest = musicMix(state, enabled, duck);
   if (!latest) return;
   if (!buffer) {
    if (!(latest.cue === 'music-last-lap' && active?.cue === 'music-race')) stop(.10);
    return;
   }
   const time = context.currentTime;
   let offset = 0;
   if (latest.loop && state.replay && buffer.duration) offset = replayOffset % buffer.duration;
   else if (latest.cue === 'music-last-lap' && active?.cue === 'music-race') {
    offset = Math.max(0, time - active.startedAt) % bar;
   }
   stop(active?.cue === 'music-lights' ? .045 : latest.cue === 'music-last-lap' ? .27 : .16);
   const level = gain(context);
   level.connect(output);
   const voice = source(context, buffer, level, latest.loop, time, 1, offset);
   active = {cue: latest.cue, voice, level, startedAt: time - offset};
   voice.onended = () => {
    voice.disconnect();
    level.disconnect();
    if (active?.voice === voice) active = undefined;
   };
   target(level.gain, latest.gain, time, latest.cue === 'music-lights' ? .055 : .18);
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
