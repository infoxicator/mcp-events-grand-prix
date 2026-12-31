import type {FieldCar, GridEntry} from './grid';
import {paints} from './grid';
import type {Race} from './types';

// Retain just over one Spa lap of virtual timing loops. Using absolute race
// distance keeps opposite sides of the start line and lapped cars distinct.
const spacing = 4;
const slots = 2048;
const mask = slots - 1;

export class TimingTrace {
 private readonly crossings = new Float32Array(slots);
 private circuit?: Race['circuit'];
 private first = 0;
 private distance = 0;
 private time = 0;
 private length = 0;
 private running = false;

 update(r: Pick<Race, 'time' | 'circuit' | 'phase'>, distance: number, length: number) {
  const now = r.time;
  const running = r.phase === 'racing';
  // Seek, flashback, race reset or a long suspension. Do not interpolate
  // across a missing part of the race or carry crossings into a new race.
  if (!running || !this.running || this.circuit !== r.circuit || now < this.time ||
      distance < this.distance || now - this.time > 8 || distance - this.distance >= length) {
   this.first = Math.ceil(distance / spacing);
   if (this.first * spacing === distance) this.crossings[this.first & mask] = now;
  } else if (distance > this.distance) {
   const rate = (now - this.time) / (distance - this.distance);
   const end = Math.floor(distance / spacing);
   for (let i = Math.floor(this.distance / spacing) + 1; i <= end; i++) {
    this.crossings[i & mask] = this.time + (spacing * i - this.distance) * rate;
   }
   this.first = Math.max(this.first, end - mask);
  }
  this.circuit = r.circuit;
  this.running = running;
  this.distance = distance;
  this.time = now;
  this.length = length;
 }

 secondsBack(distance: number) {
  if (distance >= this.distance) return 0;
  const i = Math.floor(distance / spacing);
  if (i < this.first) return undefined;
  const passed = this.crossings[i & mask];
  const next = (i + 1) * spacing;
  const after = next <= this.distance ? this.crossings[(i + 1) & mask] : this.time;
  const fraction = (distance - i * spacing) / (Math.min(next, this.distance) - i * spacing);
  return Math.max(0, this.time - (passed + fraction * (after - passed)));
 }

 label(car: Pick<FieldCar, 'distance' | 'pit' | 'finishTime'>, leader?: string) {
  if (car.finishTime !== null) return 'FIN';
  if (!this.running) return 'GRID';
  if (car.pit && car.pit !== 'none') return 'PIT';
  if (leader) return leader;
  const laps = Math.floor((this.distance - car.distance) / this.length);
  if (laps > 0) return laps === 1 ? '+1 LAP' : '+' + laps + ' LAPS';
  const gap = this.secondsBack(car.distance);
  // A late join, standing start or replay seek can leave a driver behind
  // the first recorded crossing. Give the measured distance until we have
  // enough history to express it in seconds.
  if (gap === undefined) return '+' + Math.round(this.distance - car.distance) + 'm';
  return '+' + gap.toFixed(1) + 's';
 }
}

/** The podium, then a continuous five-car fight with the player in view. */
export function towerIndex(slot: number, place: number, count: number, compact = false) {
 if (compact) return slot >= 3 ? count : slot + Math.max(0, Math.min(count - 3, place - 2));
 if (slot < 3 || count <= 8) return slot;
 return Math.max(3, Math.min(count - 5, place - 3)) + slot - 3;
}

export function timingColour(entry: GridEntry) {
 const id = entry.constructorId;
 return paints(entry)[id === 'Mercedes' || id === 'Red Bull Racing' || id === 'Williams' || id === 'Cadillac' ? 1 : 0];
}
