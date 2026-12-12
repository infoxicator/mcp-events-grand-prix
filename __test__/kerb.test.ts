import * as T from 'three';
import {expect,it} from 'vitest';
import {kerbContacts,mapStreetKerbs} from '../src/race/kerb';
import {getTrack} from '../src/race/track';

it('distinguishes street kerbs on both sides from paint, building trim and straights',()=>{
 const track=getTrack('las-vegas');
 const geo=new T.BufferGeometry();
 const start=track.CORNERS[4].d-18;
 const survey=(d:number,x:number)=>[x/3,1-d/3];
 const uv=new T.Float32BufferAttribute([
  ...survey(start,6),...survey(start+1.8,-6.85),...survey(start+3.6,6.187),
  ...survey(start,6.07),...survey(start,5.93),...survey(1100,6),0,1,
 ],2);
 geo.setAttribute('uv',uv);
 const untouched=uv.array.slice(6);
 mapStreetKerbs(geo,track);
 expect(Array.from(uv.array.slice(0,4))).toEqual([32,0,33,1]);
 expect(uv.getX(2)).toBeCloseTo(32.22);
 expect(uv.getY(2)).toBe(2);
 expect(uv.array.slice(6)).toEqual(untouched);
});

it('grounds both rows of raised inserts and leaves flat kerbs alone',()=>{
 for(const id of ['monza','silverstone','las-vegas','spa-francorchamps'] as const){
  const track=getTrack(id);
  const contacts=kerbContacts(track,()=>13);
  if(id==='las-vegas'||id==='spa-francorchamps'){expect(contacts).toBeUndefined();continue;}
  const geometry=contacts!.geometry;
  expect(geometry.attributes.position.count).toBe(track.CORNERS.filter(c=>c.speed<45).length*14*35);
  geometry.computeVertexNormals();
  for(let i=0;i<geometry.attributes.position.count;i++){
   expect(geometry.attributes.normal.getY(i)).toBeGreaterThan(.99);
   expect(geometry.attributes.position.getY(i)).toBeCloseTo(id==='monza'?13.046:13.052);
  }
 }
});
