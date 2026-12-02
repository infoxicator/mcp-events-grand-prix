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
 let release: (() => void) | undefined, active = false, pending = false, disposed = false;
 const closing = new WeakSet<AudioContext>();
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

 async function close(device: AudioContext) {
  if (closing.has(device)) return;
  closing.add(device);
  if (device.state !== 'closed') await device.close().catch(() => {});
 }

 function stop() {
  if (opening) { void close(opening); opening = undefined; }
  if (active) connection.releaseAudio();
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
  if (pending) return;
  const Device = audioDevice();
  if (!navigator.locks || !Device) { button.textContent = 'Audio unavailable'; return; }
  let device: AudioContext;
  try { device = new Device(); } catch { button.textContent = 'Audio unavailable'; return; }
  opening = device;
  pending = true;
  window.speechSynthesis?.getVoices();
  // Resume on the trusted click, then wait for both ownership grants before creating the audible mix.
  const resumed = device.resume().catch(() => {});
  try {
   await navigator.locks.request('jev-broadcast-audio', {ifAvailable: true}, async lock => {
    if (!lock || disposed || opening !== device) {
     await close(device);
     if (!disposed && !lock) button.textContent = 'Sound in another tab';
     return;
    }
    if (!await connection.claimAudio()) {
     await close(device);
     if (!disposed && opening === device) button.textContent = 'Sound in another window';
     return;
    }
    await resumed;
    if (disposed || opening !== device) { connection.releaseAudio(); await close(device); return; }
    try {
     mixer = createRaceMixer(device, hidden() ? 0 : volume * .83, music, false);
    } catch {
     connection.releaseAudio();
     button.textContent = 'Audio unavailable';
     return;
    }
    opening = undefined;
    context = device;
    active = true;
    saveAudioPreference('jev-muted', '0');
    label();
    await new Promise<void>(resolve => { release = resolve; });
   });
  } catch {
   if (!disposed) button.textContent = 'Audio unavailable';
  } finally {
   if (opening === device) { opening = undefined; void close(device); }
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
  mixer?.setVolume(visible ? volume * .83 : 0);
  mixer?.setVisible(visible);
  if (!visible) voice.stop();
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
   disposed = true;
   document.removeEventListener('visibilitychange', visibility);
   document.removeEventListener('mcp-visibility', visibility);
   button.onclick = level.oninput = null;
   connection.onAudioLost = undefined;
   stop();
  },
 };
}
