export interface RadioSpeech {
 start: () => void;
 word: (charIndex: number) => void;
 end: () => void;
}

export function createRadioVoice(gate: (open: boolean) => void) {
 let current: {utterance: SpeechSynthesisUtterance; end: () => void} | undefined;
 let burst: ReturnType<typeof setTimeout> | undefined;

 function stop(notify = true) {
  if (burst !== undefined) {
   clearTimeout(burst);
   burst = undefined;
   gate(false);
  }
  if (!current) return;
  const {end} = current;
  current = undefined;
  window.speechSynthesis?.cancel();
  gate(false);
  if (notify) end();
 }

 function speak(line: string, callbacks: RadioSpeech, volume: number) {
  if (volume <= 0) return;
  const synthesis = window.speechSynthesis;
  const voice = synthesis?.getVoices().find(entry => entry.localService && entry.lang.startsWith('en'));
  stop();
  if (!synthesis || !voice || !window.SpeechSynthesisUtterance) {
   gate(true);
   burst = setTimeout(() => { burst = undefined; gate(false); }, 260);
   return;
  }
  const utterance = new SpeechSynthesisUtterance(line);
  utterance.voice = voice;
  utterance.volume = volume;
  utterance.rate = 1.14;
  const reply = current = {utterance, end: callbacks.end};
  const finish = () => {
   if (current !== reply) return;
   current = undefined;
   gate(false);
   callbacks.end();
  };
  utterance.onstart = () => {
   if (current !== reply) return;
   gate(true);
   callbacks.start();
  };
  utterance.onboundary = event => {
   if (current === reply && event.name === 'word') callbacks.word(event.charIndex);
  };
  utterance.onend = finish;
  utterance.onerror = finish;
  try { synthesis.speak(utterance); } catch { current = undefined; return; }
  return () => { if (current === reply) stop(false); };
 }

 return {speak, stop};
}
