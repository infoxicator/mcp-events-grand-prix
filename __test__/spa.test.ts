import {expect,it} from 'vitest';
import {getTrack} from '../src/race/track';
import {circuitHeight} from '../src/race/elevation';
import {createRace} from '../src/race/physics';
import {applyHazard,stepRaceControl,weatherTyre,wetGrip} from '../src/race/race-control';
import {strategySummary} from '../server/strategy-events';
import {observeStrategy} from '../src/race/strategy-observation';
import source from '../data/spa-francorchamps-dem-source.json';
const track=getTrack('spa-francorchamps');

it('preserves the surveyed valley, crest, lap seam and pit straight',()=>{
 expect(source.response.results).toHaveLength(70);
 expect(track.centreline).toHaveLength(153);
 expect(track.CORNERS).toHaveLength(19);
 expect(track.OFFICIAL_LENGTH).toBe(7004);
 expect(track.LENGTH).toBeCloseTo(6985.717,3);
 const h=(station:number)=>circuitHeight(track.id,station);
 expect(h(1040)-h(806)).toBeGreaterThan(21);
 expect(h(2390)-h(4890)).toBeGreaterThan(95);
 expect(h(-.1)-h(-.2)).toBeCloseTo(h(.2)-h(.1),4);
 for(let bay=0;bay<14;bay++){
  const station=track.PIT_STOP-200+28*bay;
  expect(Math.abs(track.signedCurvatureAt(station))).toBeLessThan(.002);
 }
 expect(track.isDrsZone(0)).toBe(true);
 expect(track.isDrsZone(1700)).toBe(true);
 expect(track.isDrsZone(3600)).toBe(false);
});

it('reports a wet valley and dry return, followed by a spreading shower and asymmetric drying',()=>{
 const race=createRace(5,track.id);race.phase='racing';
 const advance=(seconds:number)=>{for(let i=0;i<seconds;i++){race.time++;stepRaceControl(race,track,1);}};
 applyHazard(race,track,{kind:'rain',level:'heavy'});advance(35);
 const observation=observeStrategy(race,'a');
 const [valley,middle,returnLeg]=observation.weather.sectorWetness;
 expect(strategySummary(observation)).toMatchObject({rain:'heavy',sectorWetness:[valley,middle,returnLeg]});
 expect(weatherTyre(race.control,'medium')).toBe('intermediate');
 expect(valley).toBeGreaterThan(.9);expect(returnLeg).toBeLessThan(.1);
 expect(wetGrip('wet',valley)).toBeGreaterThan(wetGrip('intermediate',valley));
 expect(wetGrip('intermediate',middle)).toBeGreaterThan(wetGrip('soft',middle));
 expect(wetGrip('soft',returnLeg)).toBeGreaterThan(wetGrip('intermediate',returnLeg));
 advance(190);expect(race.control!.sectorWetness![2]).toBeGreaterThan(.90);
 expect(weatherTyre(race.control,'intermediate')).toBe('wet');
 applyHazard(race,track,{kind:'rain',level:'dry'});advance(28);
 expect(race.control!.sectorWetness![0]).toBeGreaterThan(.5);
 expect(race.control!.sectorWetness![2]).toBeLessThan(.15);
});

it('brings the front through a standard Spa race and honours a manual weather change',()=>{
 const race=createRace(3,track.id);race.phase='racing';race.time=55;
 expect(race.control?.forecast?.nextRain).toBe('heavy');
 stepRaceControl(race,track,1);
 expect(race.control?.rain).toBe('heavy');
 race.time=205;stepRaceControl(race,track,1);
 expect(race.control?.rain).toBe('dry');
 const manual=createRace(3,track.id);manual.phase='racing';
 expect(applyHazard(manual,track,{kind:'rain',level:'dry'})).toBe(true);
 expect(manual.control?.forecast?.nextRain).toBe('dry');
 expect(applyHazard(manual,track,{kind:'rain',level:'dry'})).toBe(false);
 applyHazard(manual,track,{kind:'rain',level:'light'});
 manual.time=56;stepRaceControl(manual,track,1);
 expect(manual.control?.rain).toBe('light');
 const held=createRace(3,track.id);held.phase='racing';held.time=90;
 stepRaceControl(held,track,35);
 const age=held.control!.showerAge;
 expect(applyHazard(held,track,{kind:'rain',level:'heavy'})).toBe(true);
 expect(held.control!.showerAge).toBe(age);
 held.time=205;stepRaceControl(held,track,1);
 expect(held.control?.rain).toBe('heavy');
});
