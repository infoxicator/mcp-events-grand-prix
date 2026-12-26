import {findRadioClip} from './radio-clips';
import {gain, retireSource, source, type SampleBank} from './samples';

export interface RadioSpeech {
 start: () => void;
 end: () => void;
}

interface Transmission {
 callbacks: RadioSpeech;
 open: boolean;
 timer?: ReturnType<typeof setTimeout>;
 stopClip?: () => void;
}

const loadDeadlineMs = 850;
const squelchMs = 260;

export function createRadioVoice(context: AudioContext, output: AudioNode,
 samples: Pick<SampleBank, 'get' | 'load'>, gate: (open: boolean) => void) {
 let current: Transmission | undefined;

 function stop(notify = true) {
  const call = current;
  if (!call) return;
  current = undefined;
  clearTimeout(call.timer);
  call.stopClip?.();
  if (call.open) gate(false);
  if (notify) call.callbacks.end();
 }

 function begin(call: Transmission) {
  call.open = true;
  gate(true);
  call.callbacks.start();
 }

 function squelch(call: Transmission) {
  if (current !== call || call.open) return;
  clearTimeout(call.timer);
  call.timer = setTimeout(() => { if (current === call) stop(); }, squelchMs);
  begin(call);
 }

 function play(call: Transmission, buffer: AudioBuffer) {
  if (current !== call || call.open) return;
  clearTimeout(call.timer);
  const level = gain(context, .9);
  level.connect(output);
  const node = source(context, buffer, level, false, context.currentTime);
  node.onended = () => {
   node.disconnect();
   level.disconnect();
   if (current !== call) return;
   call.stopClip = undefined;
   stop();
  };
  call.stopClip = () => retireSource(node, level, context.currentTime, .008);
  begin(call);
 }

 function speak(line: string, callbacks: RadioSpeech) {
  stop();
  const call: Transmission = current = {callbacks, open: false};
  const clip = findRadioClip(line);
  const buffer = clip && samples.get(clip);
  if (buffer) play(call, buffer);
  else if (clip) {
   call.timer = setTimeout(() => squelch(call), loadDeadlineMs);
   void samples.load(clip).then(ready => ready ? play(call, ready) : squelch(call));
  } else squelch(call);
  return () => { if (current === call) stop(false); };
 }

 return {speak, stop};
}
