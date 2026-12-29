import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createRace,DT,humanInputToControls,stepRace} from '../src/race/physics';
import {getTrack,type CircuitId} from '../src/race/track';
import type {DrivingHelp} from '../src/race/types';

/** One lap with the throttle held down, by somebody who never brakes. */
function lap(circuit:CircuitId,help:DrivingHelp,wheel:(time:number)=>number){
 const race=createRace(3,circuit),track=getTrack(circuit),car=race.cars.a;
 race.phase='racing';
 let off=0,ticks=0;
 while(car.lapTimes.length<1&&race.time<240){
  stepRace(race,{a:humanInputToControls(car,{throttle:1,brake:0,steer:wheel(race.time),tc:'full',abs:true,pitAssist:true,help})});
  ticks++;
  if(Math.abs(car.offset)>track.trackHalfWidth(car.distance)+.5)off++;
 }
 return {time:car.lapTimes[0]??Infinity,off:off/ticks,warnings:car.warnings};
}
const weave=(time:number)=>[1,0,-1,0][Math.floor(time/1.5)%4];

describe.each(['monza','spa-francorchamps','silverstone','las-vegas'] as const)('driving help at %s',circuit=>{
 it('gets round on the throttle alone with high help, also when the driver swerves',()=>{
  for(const wheel of [()=>0,weave,()=>1,()=>-1]){
   const {time,off,warnings}=lap(circuit,'high',wheel);
   expect(time).toBeLessThan(180);
   expect(off).toBeLessThan(.01);
   expect(warnings).toBeLessThanOrEqual(1);
  }
 });
 it('leaves the car to the driver without help',()=>{
  expect(lap(circuit,'off',()=>0).off).toBeGreaterThan(.2);
 });
});

it('lets the wheel choose the lane, on both sides, with high help',()=>{
 const offsetAfter=(steer:number)=>{
  const race=createRace(3,'monza'),car=race.cars.a;race.phase='racing';
  for(let i=0;i<5/DT;i++)stepRace(race,{a:humanInputToControls(car,{throttle:1,brake:0,steer,help:'high'})});
  return car.offset;
 };
 expect(offsetAfter(1)).toBeLessThan(offsetAfter(0)-1);
 expect(offsetAfter(-1)).toBeGreaterThan(offsetAfter(0)+1);
});

it('leaves the wheel to the driver in the pit lane when pit assist is off',()=>{
 const offsetAfter=(steer:number)=>{
  const race=createRace(3,'monza'),car=race.cars.a;race.phase='racing';
  Object.assign(car,{pit:'exit',speed:15,distance:getTrack('monza').PIT_STOP+20});
  for(let i=0;i<.5/DT;i++)stepRace(race,{a:humanInputToControls(car,{throttle:.5,brake:0,steer,pitAssist:false,help:'high'})});
  return car.offset;
 };
 expect(offsetAfter(1)).toBeLessThan(offsetAfter(-1)-.2);
});

it('does not press the throttle for the driver',()=>{
 const race=createRace(3,'monza'),car=race.cars.a;race.phase='racing';
 for(let i=0;i<5/DT;i++)stepRace(race,{a:humanInputToControls(car,{throttle:0,brake:0,steer:0,help:'high'})});
 expect(car.throttle).toBe(0);
});

describe('assist settings',()=>{
 const stored=new Map<string,string>();
 const load=()=>import('../src/race/driver-assists');
 beforeEach(()=>{
  vi.resetModules();stored.clear();
  vi.stubGlobal('localStorage',{getItem:(key:string)=>stored.get(key)??null,setItem:(key:string,value:string)=>{stored.set(key,value);}});
 });
 afterEach(()=>{vi.unstubAllGlobals();});

 it('starts with full control on the website and easy in a chat, and remembers a change',async()=>{
  let store=await load();
  expect(store.presetOf(store.driverAssists())).toBe('full');
  vi.resetModules();store=await load();
  store.setFirstPreset('easy');
  expect(store.presetOf(store.driverAssists())).toBe('easy');
  store.changeAssists({line:'corners'});
  expect(store.presetOf(store.driverAssists())).toBeUndefined();
  vi.resetModules();store=await load();
  expect(store.driverAssists()).toMatchObject({help:'high',line:'corners'});
 });
 it('tells every menu, works without storage, and ignores broken values',async()=>{
  vi.stubGlobal('localStorage',{getItem(){throw new Error('blocked');},setItem(){throw new Error('blocked');}});
  const store=await load(),heard=vi.fn(),stop=store.onAssists(heard);
  store.changeAssists({help:'low',tc:'broken' as never});
  expect(heard).toHaveBeenCalledWith(expect.objectContaining({help:'low',tc:'medium'}));
  expect(store.driverAssists().help).toBe('low');
  stop();store.changeAssists({help:'off'});
  expect(heard).toHaveBeenCalledTimes(1);
 });
});
