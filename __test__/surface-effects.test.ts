import {expect,it} from 'vitest';
import {InstancedBufferGeometry,Mesh,Scene} from 'three';
import {createRace} from '../src/race/physics';
import {surfaceEffects} from '../src/race/surface-effects';
import {getTrack} from '../src/race/track';

it('shows tyre smoke for lockups and clears it after release, with clean braking and cornering',()=>{
 const track=getTrack('silverstone'),scene=new Scene();
 const effects=surfaceEffects(scene,track,()=>0);
 const race=createRace(5,track.id);
 race.phase='racing';
 race.field=[];
 race.cars.b.offset=0;
 const car=race.cars.a;
 Object.assign(car,{distance:500,offset:0,speed:70,brake:.95,acceleration:-35});
 const smoke=scene.getObjectByName('Tyre smoke') as Mesh<InstancedBufferGeometry>;
 try{
  effects.update(race,720);
  expect(smoke.geometry.instanceCount).toBe(0);
  race.time+=.1;
  car.lateralVelocity=4;
  effects.update(race,720);
  expect(smoke.geometry.instanceCount).toBe(0);
  race.time+=.1;
  car.lockup=.6;
  effects.update(race,720);
  expect(smoke.geometry.instanceCount).toBeGreaterThan(0);
  race.time+=1.3;
  car.lockup=0;
  effects.update(race,720);
  expect(smoke.geometry.instanceCount).toBe(0);
 }finally{effects.dispose();}
});
