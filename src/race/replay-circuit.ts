import * as T from 'three';
import type {ReplayPoint} from './replay';
import {replayBounds} from './replay-map';

/** Keep north and the start marker consistent with the 2D timing map. */
export function replayProjection(track:ReplayPoint[]){
 const bounds=replayBounds(track);
 if(!bounds)throw new Error('Recorded circuit outline is unavailable.');
 const {left,right,bottom,top,base}=bounds;
 const width=right-left,height=top-bottom;
 const scale=24/Math.max(width,height),centreX=(left+right)/2,centreY=(bottom+top)/2;
 const rotate=height>width;
 const project=([x,y,z]:ReplayPoint,out:T.Vector3)=>{
  const dx=(x-centreX)*scale,dy=(y-centreY)*scale;
  return out.set(rotate?dy:dx,(z-base)*scale,rotate?dx:-dy);
 };
 return {project,points:track.map(p=>project(p,new T.Vector3()))};
}

/** One raised relief mesh. The deck follows the recorded horizontal route
 * and elevation. Cross sections stay level through bridges and hairpins. */
export function replayCircuit(points:T.Vector3[]){
 const path=new T.CatmullRomCurve3(points,true);
 const segments=T.MathUtils.clamp(points.length*5,280,1400);
 const centres=path.getPoints(segments);
 const normals:T.Vector3[]=[],turn:number[]=[],distance=[0];
 const previous=new T.Vector3(),next=new T.Vector3();
 for(let i=0;i<segments;i++){
  previous.subVectors(centres[i],centres[(i+segments-1)%segments]).setY(0).normalize();
  next.subVectors(centres[i+1],centres[i]).setY(0).normalize();
  turn.push(previous.x*next.z-previous.z*next.x);
  const across=new T.Vector3(-previous.z-next.z,0,previous.x+next.x);
  normals.push(across.lengthSq()<1e-8?new T.Vector3(1,0,0):across.normalize());
  distance.push(distance[i]+centres[i].distanceTo(centres[i+1]));
 }
 normals.push(normals[0]);
 const xyz:number[]=[],rgb:number[]=[],index:number[]=[],uv:number[]=[];
 const dark=new T.Color('#101b25'),wall=new T.Color('#324552'),edge=new T.Color('#b3c7ca');
 const rail=new T.Color('#608696'),shoulder=new T.Color('#46606a'),paint=new T.Color('#d25356');
 const asphalt=new T.Color('#536270'),rubber=new T.Color('#394755'),white=new T.Color('#ebf2ee');
 const glow=new T.Color('#6fbdbd'),grid=new T.Color('#9dacba');
 const a=new T.Vector3(),b=new T.Vector3();
 function vertex(i:number,x:number,y:number,colour:T.Color){
  a.copy(centres[i]).addScaledVector(normals[i],x);
  xyz.push(a.x,a.y+y,a.z);rgb.push(colour.r,colour.g,colour.b);uv.push(a.x*2.7,a.z*2.7);
 }
 function strip(i:number,x0:number,y0:number,x1:number,y1:number,c0:T.Color,c1=c0){
  const j=xyz.length/3;
  vertex(i,x0,y0,c0);vertex(i,x1,y1,c1);vertex(i+1,x1,y1,c1);vertex(i+1,x0,y0,c0);
  index.push(j,j+1,j+2,j,j+2,j+3);
 }
 for(let i=0;i<segments;i++){
  const bend=turn[(i+segments-1)%segments]+turn[i]+turn[(i+1)%segments];
  for(let side=-1;side<=1;side+=2){
   const apex=side*bend>.049;
   const kerb=apex?(Math.floor(distance[i]/.112)%2===0?paint:white):shoulder;
   strip(i,side*.207,-.155,side*.207,-.056,dark,wall);
   strip(i,side*.207,-.056,side*.207,-.048,glow);
   strip(i,side*.207,-.048,side*.207,-.027,wall);
   strip(i,side*.207,-.027,side*.182,-.004,rail,shoulder);
   strip(i,side*.182,-.004,side*.145,0,kerb);
   strip(i,side*.145,0,side*.136,0,edge);
   strip(i,side*.136,0,side*.068,0,asphalt,rubber);
   // Stagger grid paint at the beginning of the recorded lap.
   const slot=distance[i]/.136;
   const stripe=slot<20&&slot%1<.34&&(Math.floor(slot)%2?1:-1)===side;
   strip(i,side*.068,0,side*.035,0,stripe?grid:rubber,stripe?grid:asphalt);
   strip(i,side*.035,0,0,0,asphalt);
  }
 }
 // Chequered start stripe. Build it into the same vertex buffer as the deck.
 b.subVectors(centres[1],centres[0]).setY(0).normalize();
 for(let row=0;row<3;row++)for(let col=0;col<10;col++){
  const k=xyz.length/3,c=(row+col)%2?white:dark;
  for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
   a.copy(centres[0]).addScaledVector(normals[0],(col+u-5)*.0288).addScaledVector(b,(row+v-1.5)*.0288);
   xyz.push(a.x,a.y+.004,a.z);rgb.push(c.r,c.g,c.b);uv.push(0,0);
  }
  index.push(k,k+1,k+2,k,k+2,k+3);
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
 geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 geometry.setIndex(index);geometry.computeBoundingSphere();
 const grain=new Uint8Array(128*128*4);
 let state=12345;
 for(let i=0;i<grain.length;i+=4){
  state=(Math.imul(1664525,state)+1013904223)>>>0;
  grain[i]=grain[i+1]=grain[i+2]=170+(state>>>8)%86;grain[i+3]=255;
 }
 const aggregate=new T.DataTexture(grain,128,128);
 aggregate.wrapS=aggregate.wrapT=T.RepeatWrapping;
 aggregate.magFilter=T.LinearFilter;aggregate.minFilter=T.LinearMipmapLinearFilter;
 aggregate.generateMipmaps=true;aggregate.needsUpdate=true;
 const deck=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,map:aggregate}));
 deck.name='Recorded circuit';
 return deck;
}

/** Fit the surveyed path inside a perspective view, including the nearest
 * edge. A fixed zoom can crop a rotated course on a portrait display. */
export function replayOverview(camera:T.PerspectiveCamera,points:T.Vector3[]){
 const oblique=T.MathUtils.smoothstep(camera.aspect,1.3,2.9);
 const eye=new T.Vector3(-.24,.86-.36*oblique,.72).normalize(),right=new T.Vector3().crossVectors(camera.up,eye).normalize();
 const vertical=new T.Vector3().crossVectors(eye,right);
 const tan=Math.tan(camera.fov*Math.PI/360);
 let depth=1;
 for(const p of points){
  const x=(Math.abs(p.dot(right))+.78)/(camera.aspect*tan);
  const y=(Math.abs(p.dot(vertical))+.8)/tan;
  depth=Math.max(depth,p.dot(eye)+Math.max(x,y));
 }
 return eye.multiplyScalar(depth*1.05);
}
