import {describe,expect,it} from 'vitest';
import {TimingTrace,towerIndex} from '../src/race/live-timing';

const race={phase:'racing',time:0,circuit:'monza'} as const;
const at=(distance:number)=>({distance,finishTime:null});
describe('live timing',()=>{
 it('uses passage at the same point even when the following car is braking',()=>{
  const trace=new TimingTrace();
  trace.update(race,-12,5800);
  trace.update({...race,time:1},68,5800);
  trace.update({...race,time:2},108,5800);
  expect(trace.secondsBack(13)).toBeCloseTo(2-25/80);
  expect(trace.secondsBack(101)).toBeCloseTo(.175);
  expect(trace.label(at(28))).toBe('+1.5s');
  trace.update({...race,time:4},108,5800);
  expect(trace.label(at(28))).toBe('+3.5s');
  expect(trace.label(at(108),'LEAD')).toBe('LEAD');
  expect(trace.label({...at(52),pit:'entry'})).toBe('PIT');
  expect(trace.label({...at(108),finishTime:2})).toBe('FIN');
 });

 it('keeps a full lap through wraparound and discards gaps across a seek, reset or lost connection',()=>{
  const trace=new TimingTrace();
  for(let t=0;t<=400;t++)trace.update({...race,time:t},t*50,7004);
  expect(trace.secondsBack(13004)).toBeCloseTo(139.92);
  expect(trace.label(at(12996))).toBe('+1 LAP');
  expect(trace.label(at(4200))).toBe('+2 LAPS');
  trace.update({...race,time:42},2100,7004);
  expect(trace.label(at(2010))).toBe('+90m');
  trace.update({...race,time:43},2142,7004);
  expect(trace.secondsBack(2139)).toBeCloseTo(3/42);
  trace.update({...race,time:55},2642,7004);
  expect(trace.secondsBack(2104)).toBeUndefined();
  trace.update({...race,phase:'lights'},-11,7004);
  expect(trace.label(at(-19))).toBe('GRID');
  trace.update(race,-11,7004);
  expect(trace.secondsBack(-12)).toBeUndefined();
 });

 it('always shows the player and both immediate rivals, including at either end of the grid',()=>{
  for(const count of [2,7,22])for(let place=1;place<=count;place++)for(const compact of [false,true]){
   const rows=Array.from({length:8},(_,i)=>towerIndex(i,place,count,compact)+1).filter(row=>row<=count);
   expect([...new Set(rows)]).toEqual(rows);
   expect(rows.length).toBe(Math.min(compact?3:8,count));
   if(!compact)expect(rows.slice(0,3)).toEqual(count===2?[1,2]:[1,2,3]);
   for(const p of [place-1,place,place+1])if(p>0&&p<=count)expect(rows).toContain(p);
  }
 });
});
