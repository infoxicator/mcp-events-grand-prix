import * as T from 'three';
import type {RenderRace} from './scene';
import {wheelStations} from './suspension';
import type {Track} from './track';

type Axle={station:number;offset:number;heading:number};
type Car={speed:number;distance:number;offset:number;finishTime?:number|null};
const width=192,height=3072,pixelsPerMetre=width/18;
const rearAxle=wheelStations[2].z,halfTrack=wheelStations[3].x;

// A single-channel water deficit, registered to the surveyed road UVs. Each
// row is visited once by an axle so tyre width stays independent of frame rate.
export function wetWheelPaths(track:Track){
 const data=new Uint8Array(width*height);
 const texture=new T.DataTexture(data,width,height,T.RedFormat);
 texture.name='Displaced surface water';texture.wrapT=T.RepeatWrapping;
 texture.minFilter=texture.magFilter=T.LinearFilter;texture.needsUpdate=true;
 const rows=height/track.LENGTH;
 const axles:Axle[]=[];
 // The active wheel tracks cover a small fraction of the lap. Store each
 // nonzero texel once, even when several drivers follow the same line.
 const active:number[]=[];
 let last=-Infinity;
 function reset(){
  if(last===-Infinity)return;
  last=-Infinity;axles.length=0;
  if(active.length){
   for(const i of active)data[i]=0;
   active.length=0;texture.needsUpdate=true;
  }
 }
 function mark(row:number,lane:number,strength:number){
  const y=((row%height+height)%height)*width;
  const x=(lane+9)*pixelsPerMetre-.5;
  for(let i=Math.max(0,Math.ceil(x-3));i<=Math.min(width-1,x+3);i++){
   const coverage=1-T.MathUtils.smoothstep(Math.abs(i-x),1.12,2.94);
   const slot=y+i,level=Math.round(strength*coverage);
   if(level<=data[slot])continue;
   if(!data[slot])active.push(slot);
   data[slot]=level;
  }
 }
 function follow(index:number,car:Car,heading:number){
  const station=(car.distance+rearAxle*Math.cos(heading))*rows;
  const offset=car.offset-rearAxle*Math.sin(heading);
  const previous=axles[index]??={station,offset,heading};
  const advance=station-previous.station;
  // Skip service teleports, snapshot jumps and cars parked outside the road.
  if(car.speed>2&&car.finishTime==null&&advance>0&&advance<65*rows&&Math.abs(offset-previous.offset)<4){
   const strength=255*T.MathUtils.smoothstep(car.speed,1,24);
   for(let j=Math.floor(previous.station)+1;j<=station;j++){
    const t=(j-previous.station)/advance;
    const centre=T.MathUtils.lerp(previous.offset,offset,t);
    const span=halfTrack*Math.cos(T.MathUtils.lerp(previous.heading,heading,t));
    mark(j,centre-span,strength);mark(j,centre+span,strength);
   }
  }
  previous.station=station;previous.offset=offset;previous.heading=heading;
 }
 function update(race:RenderRace){
  const control=race.control;
  const sectors=track.id==='spa-francorchamps'?control?.sectorWetness:undefined;
  const wet=sectors?Math.max(sectors[0],sectors[1],sectors[2]):control?.wetness??0;
  if(wet<.035){reset();return;}
  const dt=race.time-last,previous=active.length;
  if(dt<0||dt>.65)reset();
  else if(dt<1/36)return;
  else{
   const refill=Math.round(dt*(control?.rain==='heavy'?103:62));
   let next=0;
   for(let i=0;i<previous;i++){
    const slot=active[i];
    data[slot]=Math.max(0,data[slot]-refill);
    if(data[slot])active[next++]=slot;
   }
   active.length=next;
  }
  last=race.time;
  follow(0,race.cars.a,race.cars.a.heading??0);
  follow(1,race.cars.b,race.cars.b.heading??0);
  race.field?.forEach((car,i)=>follow(i+2,car,(car.pitHeading??0)+(car.impactYaw??0)));
  axles.length=2+(race.field?.length??0);
  if(active.length||previous)texture.needsUpdate=true;
 }
 return {texture,update,dispose:()=>texture.dispose()};
}
