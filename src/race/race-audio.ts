import {clamp} from './audio/mix';
import {readAudioPreference, saveAudioPreference} from './audio/preferences';
import {createRadioVoice, type RadioSpeech} from './audio/radio';
import {createRaceMixer, type AudioFrame, type RaceMixer} from './audio/race-mixer';
import {audioDevice, closeAudioDevice} from './audio/samples';
import type {Connection} from './network';
import {getTrack} from './track';
import type {Race, Team} from './types';

export type {RadioSpeech} from './audio/radio';

/** One audible feed per origin. Unlock and ownership both require a user gesture. */
export function raceAudio(button: HTMLButtonElement, level: HTMLInputElement, connection: Connection) {
 let context: AudioContext | undefined, opening: AudioContext | undefined, mixer: RaceMixer | undefined;
 let release: (() => void) | undefined, cancelResume: (() => void) | undefined;
 let active = false, pending = false, disposed = false;
 let music = readAudioPreference('jev-music') !== '0';
 let volume = Number(readAudioPreference('jev-volume') ?? .42);
 volume = Number.isFinite(volume) ? clamp(volume) : .42;
 level.value = String(volume);
 const hidden = () => document.hidden || document.documentElement.dataset.mcpHidden === 'true';
 const voice = createRadioVoice(on => mixer?.radioGate(on));

 function label() {
  button.textContent = active ? 'Mute sound' : readAudioPreference('jev-muted') === '0' ? 'Resume sound' : 'Enable sound';
  button.setAttribute('aria-pressed', String(active));
 }

 function stop() {
  opening = undefined;
  cancelResume?.();
  active = false;
  release?.();
  release = undefined;
  mixer?.dispose();
  voice.stop();
  mixer = undefined;
  if (context) { closeAudioDevice(context); context = undefined; }
  label();
 }

 button.onclick = async () => {
  if (active) { saveAudioPreference('jev-muted', '1'); stop(); return; }
  if (pending || disposed || hidden()) return;
  const Device = audioDevice();
  if (!navigator.locks || !Device) { button.textContent = 'Audio unavailable'; return; }
  let device: AudioContext;
  try { device = new Device(); } catch { button.textContent = 'Audio unavailable'; return; }
  opening = device;
  pending = true;
  let started = false;
  const unavailable = () => { if (!disposed) button.textContent = 'Audio unavailable'; };
  const abandoned = () => disposed || opening !== device || hidden();
  try {
   window.speechSynthesis?.getVoices();
   // Resume on the trusted click, with a deadline before claiming either lock.
   let timer: ReturnType<typeof setTimeout> | undefined;
   const resumed = await new Promise<boolean>(resolve => {
    cancelResume = () => resolve(false);
    timer = setTimeout(cancelResume, 1500);
    void device.resume().then(() => resolve(device.state === 'running'), cancelResume);
   }).finally(() => { clearTimeout(timer); cancelResume = undefined; });
   if (abandoned()) return;
   if (!resumed) { unavailable(); return; }
   await navigator.locks.request('jev-broadcast-audio', {ifAvailable: true}, async lock => {
    if (abandoned()) return;
    if (!lock) { button.textContent = 'Sound in another tab'; return; }
    const claimed = await connection.claimAudio();
    try {
     if (abandoned()) return;
     if (!claimed) { button.textContent = 'Sound in another window'; return; }
     mixer = createRaceMixer(device, volume * .83, music, false);
     opening = undefined;
     context = device;
     started = true;
     active = true;
     saveAudioPreference('jev-muted', '0');
     label();
     await new Promise<void>(resolve => { release = resolve; });
    } finally {
     if (claimed) connection.releaseAudio();
    }
   });
  } catch {
   unavailable();
  } finally {
   if (opening === device) opening = undefined;
   if (!started && device.state !== 'closed') await device.close().catch(() => {});
   pending = false;
  }
 };

 level.oninput = () => {
  volume = clamp(Number(level.value));
  saveAudioPreference('jev-volume', String(volume));
  mixer?.setVolume(hidden() ? 0 : volume * .83);
  if (volume === 0) voice.stop();
 };

 function visibility() {
  const visible = !hidden();
  if (!visible && pending && !active) { stop(); return; }
  mixer?.setVolume(visible ? volume * .83 : 0);
  mixer?.setVisible(visible);
  if (!visible) voice.stop();
  else if (context && context.state !== 'running' && context.state !== 'closed') void context.resume().catch(() => {});
 }

 connection.onAudioLost = stop;
 document.addEventListener('visibilitychange', visibility);
 document.addEventListener('mcp-visibility', visibility);
 label();

 return {
  update(race: Race, team: Team, frame: Omit<AudioFrame, 'visible'>) {
   if (mixer) mixer.update(race, team, getTrack(race.circuit), {...frame, visible: !hidden()});
  },
  speakRadio(line: string, speech: RadioSpeech) {
   if (active && !hidden()) return voice.speak(line, speech, volume);
  },
  setMusic(on: boolean) { music = on; mixer?.setMusic(on); },
  dispose() {
   if (disposed) return;
   disposed = true;
   document.removeEventListener('visibilitychange', visibility);
   document.removeEventListener('mcp-visibility', visibility);
   button.onclick = level.oninput = null;
   if (connection.onAudioLost === stop) connection.onAudioLost = undefined;
   stop();
  },
 };
}
