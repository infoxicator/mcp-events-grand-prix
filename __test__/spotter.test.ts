import {describe,expect,it} from 'vitest';
import {createRace} from '../src/race/physics';
import {getTrack} from '../src/race/track';
import {proximity} from '../src/race/spotter';

function setup(){
 const t=getTrack('monza'),r=createRace(3,t.id),a=r.cars.a,b=r.cars.b;
 r.phase='racing';r.field=[];
 Object.assign(a,{distance:t.LENGTH+3,speed:65,offset:0});
 Object.assign(b,{distance:t.LENGTH-12,speed:80,offset:-2.3});
 return {r,t,a,b,calls:()=>proximity(r,'a',t)};
}
describe('driver proximity cues',()=>{
 it('distinguishes closing from overlap, even across the line or a lap apart',()=>{
  const {r,t,b,calls}=setup();
  expect(calls()).toEqual({left:'closing',right:'clear',brake:false});
  b.distance=t.LENGTH-1;
  r.field.push({...b,offset:2.5,distance:2,service:0});
  expect(calls()).toEqual({left:'alongside',right:'alongside',brake:false});
  b.finishTime=40;r.field[0].offset=7;
  expect(calls()).toEqual({left:'clear',right:'clear',brake:false});
 });
 it('warns only for a closing car on a collision course',()=>{
  const {a,b,calls}=setup();
  b.distance=a.distance+16;b.offset=.1;b.speed=42;
  expect(calls().brake).toBe(true);
  b.lateralVelocity=6;
  expect(calls().brake).toBe(false);
  b.lateralVelocity=0;b.speed=63;
  expect(calls().brake).toBe(false);
 });
 it('respects the concrete divider, pit release and stationary grid',()=>{
  const {r,a,b,calls,t}=setup();
  b.pit='exit';a.offset=-10;b.offset=-14;
  a.distance=b.distance=t.PIT_WALL_START+20;
  expect(calls().left).toBe('clear');
  a.distance=b.distance=t.PIT_EXIT-30;
  expect(calls().left).toBe('alongside');
  a.pit='entry';expect(calls().left).toBe('clear');
  a.pit='none';r.phase='lights';expect(calls().left).toBe('clear');
 });
});
