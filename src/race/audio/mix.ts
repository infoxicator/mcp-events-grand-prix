import type {Race} from '../types';
import {gearboxRatioTenths, VEHICLE} from '../vehicle';

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
// Each rendered loop carries a shared firing-order harmonic at rpm / 20 Hz.
export const engineBands = [
 {id: 'engine-idle', rpm: 3600},
 {id: 'engine-low', rpm: 5500},
 {id: 'engine-mid', rpm: 9000},
 {id: 'engine-high', rpm: 12500},
 {id: 'engine-overrun', rpm: 8100},
] as const;

// The detailed engines and the nearby field all update on every audio tick.
// Each voice reuses its faders instead of allocating new objects per frame.
export function engineBlend(rpm: number, throttle: number, doppler = 1,
 layers = engineBands.map(() => ({gain: 0, rate: 1}))) {
 const speed = clamp(rpm, 2700, 14100);
 const high = speed < engineBands[1].rpm ? 1 : speed < engineBands[2].rpm ? 2 : 3;
 const low = high - 1;
 const fraction = clamp((speed - engineBands[low].rpm) / (engineBands[high].rpm - engineBands[low].rpm));
 // Keep the upper harmonics as the driver lifts near the redline. As the
 // revs fall the open exhaust gives way to the deeper engine-braking loop.
 const coast = (1 - clamp(throttle / .48)) * clamp((speed - 3900) / 2200)
  * (1 - .24 * clamp((speed - 9000) / 3400));
 const load = Math.cos(coast * Math.PI / 2);
 for (let index = 0; index < engineBands.length; index++) {
  layers[index].rate = clamp(speed / engineBands[index].rpm * doppler, .31, 2.45);
  layers[index].gain = 0;
 }
 layers[low].gain = Math.cos(fraction * Math.PI / 2) * load;
 layers[high].gain = Math.sin(fraction * Math.PI / 2) * load;
 layers[4].gain = Math.sin(coast * Math.PI / 2);
 return layers;
}

const profiles = {
 cockpit: {cutoff: 3150, exhaust: .77, drivetrain: 1.24, wind: .58, cabin: .24, world: .035, spatial: false},
 tcam: {cutoff: 6500, exhaust: .94, drivetrain: .94, wind: 1, cabin: .10, world: .09, spatial: false},
 nose: {cutoff: 4600, exhaust: .66, drivetrain: .81, wind: 1.25, cabin: .05, world: .12, spatial: false},
 chase: {cutoff: 8100, exhaust: 1, drivetrain: .65, wind: .55, cabin: .0, world: .15, spatial: false},
 trackside: {cutoff: 9700, exhaust: 1, drivetrain: .48, wind: .20, cabin: 0, world: .39, spatial: true},
 aerial: {cutoff: 4100, exhaust: .86, drivetrain: .23, wind: .17, cabin: 0, world: .25, spatial: true},
 broadcast: {cutoff: 7400, exhaust: 1, drivetrain: .51, wind: .28, cabin: 0, world: .30, spatial: true},
};

export function cameraProfile(camera: string) {
 const mode = camera.split('-')[0];
 switch (mode) {
 case 'cockpit': case 'tcam': case 'nose': case 'chase': return profiles[mode];
 case 'side': case 'trackside': case 'pits': case 'maggotts': case 'fanzone': case 'eau': case 'pouhon': return profiles.trackside;
 case 'cable': case 'helicopter': case 'flythrough': case 'sphere': case 'strip': case 'wing': case 'radar': return profiles.aerial;
 default: return profiles.broadcast;
 }
}

export interface Vector {x: number; y: number; z: number}
export interface ListenerPose {position: Vector; right: Vector}
export const still = {x: 0, y: 0, z: 0};
const dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y + a.z * b.z;
export function spatialMix(listener: ListenerPose, source: Vector, velocity: Vector, listenerVelocity = still) {
 const x = source.x - listener.position.x, y = source.y - listener.position.y, z = source.z - listener.position.z;
 const distance = Math.hypot(x, y, z);
 const scale = 1 / Math.max(distance, .01);
 const radial = {x: x * scale, y: y * scale, z: z * scale};
 const soundSpeed = 343;
 const emitterSpeed = clamp(dot(velocity, radial), -130, 130);
 const receiverSpeed = clamp(dot(listenerVelocity, radial), -130, 130);
 return {
  distance,
  pitch: (soundSpeed + receiverSpeed) / (soundSpeed + emitterSpeed),
  gain: 1 / (1 + (distance / 23)**1.39),
  cutoff: Math.max(480, 15500 / (1 + (distance / 43)**1.27)),
  pan: clamp(dot(radial, listener.right), -.94, .94),
 };
}

export const kerbFrequency = (speed: number) => Math.max(0, speed) / .6;
export function gearboxPitch(speed: number, gear: number) {
 const wheelHz = Math.max(0, speed) / (2 * Math.PI * VEHICLE.tyreRadius);
 const ratio = (gearboxRatioTenths[gear] ?? gearboxRatioTenths[1]) / 10;
 return clamp(wheelHz * ratio * 6 / 900, .24, 2.3);
}

export const startLights = (countdown: number) => clamp(Math.ceil(5 - countdown), 0, 5);

export type MusicCue = 'music-grid' | 'music-lights' | 'music-race' | 'music-last-lap' | 'music-finish';
export interface MusicState {
 phase: Race['phase'];
 finalLap: boolean;
 replay: boolean;
 visible: boolean;
 paused?: boolean;
}

export function musicMix(state: MusicState, enabled: boolean, duck: number): {cue: MusicCue; gain: number; loop: boolean} | null {
 if (!state.visible || !enabled || state.replay && state.paused) return null;
 const cue = state.replay ? 'music-race' : state.phase === 'lights' ? 'music-lights'
  : state.phase === 'finished' ? 'music-finish' : state.phase !== 'racing' || state.paused ? 'music-grid'
  : state.finalLap ? 'music-last-lap' : 'music-race';
 const gain = cue === 'music-grid' ? .43 : cue === 'music-lights' ? .31 : cue === 'music-finish' ? .44
  : state.replay ? .30 : state.finalLap ? .265 : .12;
 return {cue, gain: gain * (1 - .84 * clamp(duck)), loop: cue === 'music-grid' || cue === 'music-race' || cue === 'music-last-lap'};
}
