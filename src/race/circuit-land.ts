import * as T from 'three';
import {barrierFace} from './crashes';
import type {Track} from './track';

type Triangle={x:number;y:number;z:number;ux:number;uz:number;uy:number;vx:number;vz:number;vy:number};
type Footprint={x:number;z:number;r:number};
const cell=(n:number)=>Math.floor(n/64);
// Road and kerb triangles are much smaller and more numerous than terrain
// triangles. A tighter bin avoids retesting a whole straight for every tuft.
const surfaceCell=(n:number)=>Math.floor(n/12);
const key=(x:number,z:number)=>x*65536+z;

function insert<A>(bins:Map<number,A[]>,item:A,x0:number,z0:number,x1:number,z1:number,bin=cell){
 for(let i=bin(x0);i<=bin(x1);i++)for(let j=bin(z0);j<=bin(z1);j++){
  const k=key(i,j),list=bins.get(k);
  if(list)list.push(item);else bins.set(k,[item]);
 }
}

/** Sample the actual triangulated terrain, including valleys between neighbouring
 * parts of the lap. Only needed while the venue scenery is being assembled. */
export function surveyLand(root:T.Object3D,track:Track,includeVerge=true){
 const terrain=new Map<number,Triangle[]>(),surface=new Map<number,Triangle[]>(),occupied=new Map<number,Footprint[]>();
 const facilities=new Map<number,Footprint[]>();
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),seat=new T.Matrix4();
 root.traverse(mesh=>{
  if(!(mesh instanceof T.Mesh))return;
  if(mesh instanceof T.InstancedMesh){
   if(/^StandFinish/.test(mesh.material.name)){
    for(let i=0;i<mesh.count;i++){
     mesh.getMatrixAt(i,seat);seat.premultiply(mesh.matrixWorld);
     reserve(seat.elements[12],seat.elements[14],9.5);
    }
   }
   return;
  }
  const base=['Grass','CityGround'].includes(mesh.material.name);
  if(!base&&(!includeVerge||track.night||!/^(Asphalt|RepairCourse|KerbBlock|Gravel|RunoffPaint|Astroturf|ApronStripe|PitTarget|Concrete)$/.test(mesh.material.name)))return;
  const {index,attributes:{position}}=mesh.geometry;
  const read=(p:T.Vector3,i:number)=>p.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
  for(let i=0;i<(index?.count??position.count);i+=3){
   read(a,i);read(b,i+1);read(c,i+2);
   const ux=b.x-a.x,uz=b.z-a.z,vx=c.x-a.x,vz=c.z-a.z,det=ux*vz-uz*vx;
   if(Math.abs(det)<1e-5)continue;
   // Inverse of the projected edge matrix gives the barycentric coordinates.
   const tri={x:a.x,y:a.y,z:a.z,ux:vz/det,uz:-vx/det,uy:b.y-a.y,vx:-uz/det,vz:ux/det,vy:c.y-a.y};
   insert(base?terrain:surface,tri,Math.min(a.x,b.x,c.x),Math.min(a.z,b.z,c.z),Math.max(a.x,b.x,c.x),Math.max(a.z,b.z,c.z),base?cell:surfaceCell);
  }
 });
 function height(bins:Map<number,Triangle[]>,x:number,z:number,bin=cell){
  const tris=bins.get(key(bin(x),bin(z)));
  if(!tris)return;
  let top=-Infinity;
  for(const t of tris){
   const dx=x-t.x,dz=z-t.z,u=dx*t.ux+dz*t.uz,v=dx*t.vx+dz*t.vz;
   if(u>=-1e-5&&v>=-1e-5&&u+v<=1.00001)top=Math.max(top,t.y+u*t.uy+v*t.vy);
  }
  if(top!==-Infinity)return top;
 }
 const ground=(x:number,z:number)=>height(terrain,x,z);
 // The verge continues below the sealed road, painted runoff and gravel.
 // Test the top layer before growing foliage so no blades pierce those faces.
 function grass(x:number,z:number){
  const y=ground(x,z);
  if(y===undefined)return;
  const floor=height(surface,x,z,surfaceCell);
  return floor===undefined||floor<y-.026?y:undefined;
 }
 function reserve(x:number,z:number,r:number){
  // Include room for a query up to 12 m across the cell boundary.
  const pad=r+12;
  insert(occupied,{x,z,r},x-pad,z-pad,x+pad,z+pad);
 }
 // Keep a separate footprint for the new facilities. Original survey trees
 // may grow along the wider protected corridor, but not through a building.
 function develop(x:number,z:number,r:number){
  reserve(x,z,r);
  const pad=r+6;
  insert(facilities,{x,z,r},x-pad,z-pad,x+pad,z+pad);
 }
 function developed(x:number,z:number,margin:number){
  const list=facilities.get(key(cell(x),cell(z)));
  if(list)for(const p of list)if((x-p.x)**2+(z-p.z)**2<(p.r+margin)**2)return true;
  return false;
 }
 function clear(x:number,z:number,r:number){
  const extra=Math.max(0,r-12);
  for(let i=cell(x-extra);i<=cell(x+extra);i++)for(let j=cell(z-extra);j<=cell(z+extra);j++){
   const list=occupied.get(key(i,j));
   if(list)for(const p of list)if((x-p.x)**2+(z-p.z)**2<(r+p.r)**2)return false;
  }
  return true;
 }
 const bounds=new T.Box2();
 for(let d=0;d<track.LENGTH;d+=6){
  const p=track.pointAt(d);
  bounds.expandByPoint(new T.Vector2(p.x,p.z));
  reserve(p.x,p.z,Math.max(barrierFace(track,d,-1),barrierFace(track,d,1))+1.5);
  if(track.inZone(d,track.PIT_WALL_START-80,track.PIT_EXIT)){
   const paddock=track.pointAt(d,track.PIT_SIDE*48);
   reserve(paddock.x,paddock.z,36);
  }
 }
 return {ground,grass,reserve,develop,developed,clear,bounds};
}
export type CircuitLand=ReturnType<typeof surveyLand>;
