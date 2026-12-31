import {expect, it} from 'vitest';
import {Matrix4, PerspectiveCamera, Scene} from 'three';
import {applyImpact, damagedTurnIn, resolveTraffic} from '../src/race/crashes';
import {fragmentHeight, impactEffects} from '../src/race/impact-effects';
import {createRace} from '../src/race/physics';
import {getTrack} from '../src/race/track';

it('records the same patch on either side of the finish line without changing momentum',()=>{
 const race=createRace(),{a,b}=race.cars,track=getTrack('monza');
 Object.assign(a,{distance:track.LENGTH-2,offset:.15,speed:66});
 Object.assign(b,{distance:3.59,offset:.4,speed:29});
 resolveTraffic([a,b],['HAM','RUS'],track,44,1/120);
 expect(a.speed+b.speed).toBeCloseTo(95);
 expect(a.lastImpact!.station! - b.lastImpact!.station!).toBeCloseTo(track.LENGTH,1);
 expect(a.lastImpact!.offset).toBe(b.lastImpact!.offset);
 expect(a.lastImpact!.strength).toBeGreaterThan(.45);
 expect(a.lastImpact!.strength).toBe(b.lastImpact!.strength);
});

it('distinguishes damaged axle balance from ordinary low speed steering',()=>{
 const car=createRace().cars.a;
 car.speed=72;car.damage=[.8,0,0,0];
 expect(damagedTurnIn(car)).toBeLessThan(.9);
 car.damage=[0,0,0,.8];expect(damagedTurnIn(car)).toBeGreaterThan(1);
 car.speed=13;expect(damagedTurnIn(car)).toBe(1);
 car.speed=70;car.pit='entry';expect(damagedTurnIn(car)).toBe(1);
});

it('can seek straight into debris flight after the car has driven away and reproduce the live pose',()=>{
 const race=createRace(),car=race.cars.a,scene=new Scene(),camera=new PerspectiveCamera();
 const track=getTrack('spa-francorchamps'),fx=impactEffects(scene,track,d=>d*.001);
 Object.assign(car,{distance:712,offset:8,speed:62});
 applyImpact(car,{source:'BARRIER',closing:22,side:1,rear:false},5,true);
 expect(car.lastImpact).toMatchObject({station:714.48,offset:8.92,speed:62});
 expect(car.lateralVelocity).toBeLessThan(0);
 const [chips,sparks]=fx.pools,first=new Matrix4(),again=new Matrix4();
 race.time=5.15;fx.update(race,camera);chips.getMatrixAt(0,first);
 expect(chips.count).toBeGreaterThan(14);expect(sparks.count).toBeGreaterThan(0);
 car.distance+=60;car.offset=0;car.speed=25;
 race.time=11;fx.update(race,camera);expect(chips.visible||sparks.visible).toBe(false);
 race.time=5.15;fx.update(race,camera);chips.getMatrixAt(0,again);expect(again).toEqual(first);
 race.time=4.9;fx.update(race,camera);expect(chips.count).toBe(0);
 fx.dispose();expect(scene.children).toHaveLength(0);
});

it('keeps a light tyre brush intact and grounds heavy debris on the surveyed pavement',()=>{
 const scene=new Scene(),camera=new PerspectiveCamera(),track=getTrack('las-vegas');
 const fx=impactEffects(scene,track,()=>2),r=createRace(3,track.id);
 const [chips,sparks]=fx.pools;
 try{
  r.time=6.03;
  const hit=r.cars.a.lastImpact={time:6,strength:.025,lateral:true,source:'RUS',speed:57,station:216,offset:1.2};
  fx.update(r,camera);
  expect(chips.count).toBe(0);expect(sparks.count).toBe(0);
  hit.strength=.97;
  fx.update(r,camera);
  expect(chips.count).toBeGreaterThan(15);expect(sparks.count).toBeGreaterThan(0);
  r.time=9;fx.update(r,camera);
  expect(sparks.count).toBe(0);
  const matrix=new Matrix4();
  for(let i=0;i<chips.count;i++){
   chips.getMatrixAt(i,matrix);
   expect(matrix.elements[13]).toBeGreaterThan(2);
   expect(matrix.elements[13]).toBeLessThan(2.09);
  }
 }finally{fx.dispose();}
});

it('keeps debris above the road, with decreasing bounce heights',()=>{
 const peaks:number[]=[];
 let height=0,peak=0;
 for(let i=0;i<=3000;i++){
  const next=fragmentHeight(i/1000,2.2);
  expect(next).toBeGreaterThanOrEqual(0);
  if(next<height&&peak){peaks.push(peak);peak=0;}
  if(next>height)peak=next;
  height=next;
 }
 expect(peaks).toHaveLength(3);
 expect(peaks[0]).toBeGreaterThan(peaks[1]);
 expect(peaks[1]).toBeGreaterThan(peaks[2]);
 expect(height).toBe(0);
});
