import {rainWetness, sectorWetnessOf} from '../race-control';
import {sparkContact} from '../sparks';
import {kerbHeight, wheelStations} from '../suspension';
import type {Track} from '../track';
import type {Car, Race} from '../types';
import {clamp} from './mix';

export type DriveAudioSample = Pick<Car, 'rpm' | 'speed' | 'throttle' | 'brake' | 'gear' | 'pit' | 'pitTime' | 'drs'> & {
 wheelspin: number;
 lockup: number;
 lateralSlip: number;
 runoff: 'gravel' | 'grass' | 'asphalt' | undefined;
 runoffSide: -1 | 0 | 1;
 kerbLeft: number;
 kerbRight: number;
 ersPower: number;
 onRevLimiter: boolean;
 pitLimit: boolean;
 sparks: number;
 rain: number;
 wetness: number;
};

export function raceWeather(race: Race, sector: number) {
 return {
  rain: rainWetness[race.control?.rain ?? 'dry'],
  wetness: Math.max(sectorWetnessOf(race.control, sector) ?? 0, race.wetRace ? (race.control ? .10 : .42) : 0),
 };
}

export function carAudioSample(car: Car, race: Race, track: Track): DriveAudioSample {
 const {speed, distance, offset, pit, throttle, brake, rpm, gear, pitTime, drs} = car;
 const angle = car.heading || 0;
 const cos = Math.cos(angle), sin = Math.sin(angle);
 const heights = pit === 'none' && speed > 1 ? wheelStations.map(({x, z}) =>
  // The wheel stations are model coordinates. A positive model X points toward the negative track offset.
  kerbHeight(track, distance + z * cos - x * sin, offset - x * cos - z * sin)) : [0, 0, 0, 0];
 const kerbLeft = Math.max(heights[1], heights[3]), kerbRight = Math.max(heights[0], heights[2]);
 const verge = Math.abs(offset) - track.trackHalfWidth(distance);
 const offTrack = pit === 'none' && verge > .9 && Math.max(kerbLeft, kerbRight) < .012;
 const runoff = offTrack
  ? track.night ? 'asphalt' : track.cornerName(distance) === 'Rettifilo' && verge > 3.5 ? 'gravel' : 'grass'
  : undefined;
 const lateralSlip = clamp(Math.abs(Math.atan2(car.lateralVelocity ?? 0, Math.max(6, speed))) * 3.8
  + Math.max(0, Math.abs(car.lateralG ?? 0) - 2.25) * .19);
 return {
  rpm, speed, throttle, brake, gear, pit, pitTime, drs, lateralSlip, runoff, kerbLeft, kerbRight,
  runoffSide: offTrack ? (offset < 0 ? -1 : 1) : 0,
  wheelspin: car.wheelspin ?? 0, lockup: car.lockup ?? 0, ersPower: car.ersPowerKw ?? 0,
  onRevLimiter: throttle > .82 && rpm >= 12900,
  pitLimit: (pit === 'entry' || pit === 'exit') && speed >= track.PIT_LIMIT * .94 && throttle > .12,
  sparks: offTrack ? 0 : Math.max(sparkContact(speed, distance, pit, track), clamp((Math.max(kerbLeft, kerbRight) - .025) * speed * .065)),
  ...raceWeather(race, car.sector),
 };
}
