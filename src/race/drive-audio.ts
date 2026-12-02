import {clamp} from './audio/mix';
import {readAudioPreference} from './audio/preferences';
import {createRadioVoice, type RadioSpeech} from './audio/radio';
import {createRaceMixer, type AudioFrame, type RaceMixer} from './audio/race-mixer';
import {audioDevice, closeAudioDevice, type EffectSample} from './audio/samples';
import type {Track} from './track';
import type {Race, Team} from './types';

export type {DriveAudioSample} from './audio/telemetry';

export function createDriveAudio(prepared: AudioContext | null = null) {
 let context: AudioContext | undefined, mixer: RaceMixer | undefined;
 let enabled = true, visible = true, disposed = false, volume = .46;
 let music = readAudioPreference('jev-music') !== '0';
 const voice = createRadioVoice(on => mixer?.radioGate(on));

 function unlock() {
  if (!enabled || !visible || disposed) return;
  if (!context) {
   const Device = audioDevice();
   try {
    const device = prepared ?? (Device ? new Device() : undefined);
    if (!device) return;
    context = device;
    prepared = null;
    mixer = createRaceMixer(context, volume, music, true);
   } catch {
    if (context) void context.close().catch(() => {});
    context = undefined;
    return;
   }
  }
  if (context.state === 'suspended' || (context.state as string) === 'interrupted') void context.resume().catch(() => {});
 }

 function refresh() {
  const audible = enabled && visible;
  mixer?.setVolume(audible ? volume : 0);
  mixer?.setVisible(audible);
  if (!audible || volume === 0) voice.stop();
 }

 function play(id: EffectSample, amount: number, bus: 'fx' | 'radioUi' = 'radioUi') {
  if (!enabled || !visible || disposed) return;
  if (!context) unlock();
  mixer?.cue(id, amount, bus);
 }

 return {
  unlock,
  setEnabled(on: boolean) { enabled = on; refresh(); },
  setVisible(on: boolean) { visible = on; refresh(); },
  isEnabled: () => enabled,
  setVolume(value: number) { volume = clamp(value); refresh(); },
  setMusic(on: boolean) { music = on; mixer?.setMusic(on); },
  update(race: Race, team: Team, track: Track, frame: AudioFrame) {
   mixer?.update(race, team, track, {...frame, visible: frame.visible && visible && enabled});
  },
  speakRadio(line: string, speech: RadioSpeech) {
   if (mixer && enabled && visible) return voice.speak(line, speech, volume);
  },
  playStartBeep(lightsOut: boolean) { play(lightsOut ? 'lights-out' : 'red-light', .29); },
  playDrsBeep() { play('drs', .18); },
  playImpact(severity: number) { play('impact', clamp(severity, .2, 1), 'fx'); },
  playFlashback() { play('rewind', .30); },
  dispose() {
   if (disposed) return;
   disposed = true;
   mixer?.dispose();
   voice.stop();
   mixer = undefined;
   const device = context ?? prepared;
   if (device) closeAudioDevice(device);
   context = undefined;
   prepared = null;
  },
 };
}

export type DriveAudio = ReturnType<typeof createDriveAudio>;
