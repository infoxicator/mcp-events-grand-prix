import * as T from 'three';
import type {ReplayMotion} from './replay-motion';
import type {ReplayPoint} from './replay';

/** Race-time traces are rebuilt at 6.25 Hz, independently of display rate.
 * Every ribbon shares one draw. Never connect points over a gap in the feed. */
export function replayTrails(count:number,positions:ReplayMotion,project:(point:ReplayPoint,out:T.Vector3)=>T.Vector3){
 const steps=9,tick=160,capacity=count*steps*4;
 const geometry=new T.BufferGeometry();
 const xyz=new T.BufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
 const rgba=new T.BufferAttribute(new Float32Array(capacity*4),4).setUsage(T.DynamicDrawUsage);
 const index=[];
 for(let i=0;i<capacity;i+=4)index.push(i,i+1,i+2,i+2,i+1,i+3);
 geometry.setAttribute('position',xyz);geometry.setAttribute('color',rgba);geometry.setIndex(index);
 const material=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,depthWrite:false,transparent:true});
 material.forceSinglePass=true;
 const mesh=new T.Mesh(geometry,material);mesh.name='Timing traces';mesh.frustumCulled=false;
 const cache=new Map<number,{stamp:number;path:T.Vector3[];length:number}>();
 const a=new T.Vector3(),cross=new T.Vector3();
 let used=0;
 function refresh(number:number,stamp:number){
  let entry=cache.get(number);
  if(!entry){entry={stamp:-1,path:Array.from({length:steps},()=>new T.Vector3()),length:0};cache.set(number,entry);}
  if(stamp===entry.stamp)return entry;
  entry.stamp=stamp;entry.length=0;
  for(let i=0;i<steps;i++){
   const t=stamp-i*tick;
   if(t<0)break;
   const sample=positions.point(number,t);
   if(!sample||!Number.isFinite(sample[0]+sample[1]+sample[2]))break;
   project(sample,entry.path[i]);entry.length++;
  }
  return entry;
 }
 return {mesh,begin(){used=0;},add(number:number,time:number,head:T.Vector3,colour:T.Color,width:number){
  const entry=refresh(number,Math.floor(time/tick)*tick);
  a.copy(head);
  for(let i=0;i<entry.length;i++){
   const b=entry.path[i],dx=b.x-a.x,dz=b.z-a.z,d2=dx*dx+dz*dz;
   if(d2>.65*.65)break;
   if(d2<1e-8)continue;
   const start=1-i/steps,end=1-(i+1)/steps;
   cross.set(-dz,0,dx).multiplyScalar(width/Math.sqrt(d2));
   for(let j=0;j<4;j++){
    const p=j<2?a:b,t=j<2?start:end,s=(j%2?1:-1)*(.32+.68*t);
    xyz.setXYZ(used,p.x+s*cross.x,p.y+.006,p.z+s*cross.z);
    rgba.setXYZW(used++,colour.r,colour.g,colour.b,t*t*.9);
   }
   a.copy(b);
  }
 },finish(){
  mesh.visible=used>0;geometry.setDrawRange(0,used/4*6);
  if(!used)return;
  xyz.needsUpdate=true;rgba.needsUpdate=true;
 }};
}
