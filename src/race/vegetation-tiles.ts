import * as T from 'three';

export type VegetationCell={bounds:T.Sphere;offset:number};

// The trees and the near-field grass each occupy one draw. Cull whole cells,
// then upload only the changed suffix of the visible instance stream.
export function vegetationTiles(geometry:T.InstancedBufferGeometry,tiles:VegetationCell[],
 packed:Float32Array,names:[string,string],capacity=packed.length/8){
 const stream=new T.InstancedInterleavedBuffer(new Float32Array(capacity*8),8).setUsage(T.DynamicDrawUsage);
 geometry.setAttribute(names[0],new T.InterleavedBufferAttribute(stream,4,0));
 geometry.setAttribute(names[1],new T.InterleavedBufferAttribute(stream,4,4));
 geometry.instanceCount=0;
 const eye=new T.Vector3(Infinity,0,0),aim=new T.Quaternion();
 const cone=new T.Frustum(),guard=new T.Sphere(),matrix=new T.Matrix4();
 const previousTiles=new Int32Array(tiles.length).fill(-1);
 let zoom=0,width=0,range=0;
 return (camera:T.PerspectiveCamera,distance:number)=>{
  const projection=camera.projectionMatrix.elements[5],aspect=camera.projectionMatrix.elements[0];
  if(range===distance&&zoom===projection&&width===aspect&&eye.distanceToSquared(camera.position)<16&&Math.abs(aim.dot(camera.quaternion))>.9999)return;
  aim.copy(camera.quaternion);eye.copy(camera.position);zoom=projection;width=aspect;range=distance;
  cone.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  let size=0,visible=0,dirty=-1;
  for(let n=0;n<tiles.length;n++){
   const {offset,bounds}=tiles[n];
   const distanceSq=eye.distanceToSquared(bounds.center);
   if(distanceSq>(distance+bounds.radius+4)**2)continue;
   const d=Math.sqrt(distanceSq);
   guard.copy(bounds);guard.radius+=6+d*.038;
   if(d>Math.min(205,distance*.38)&&!cone.intersectsSphere(guard))continue;
   const end=tiles[n+1]?.offset??packed.length;
   if(size+end-offset>stream.array.length)break;
   if(dirty<0&&previousTiles[visible]!==n)dirty=size;
   previousTiles[visible++]=n;
   if(dirty>=0)stream.array.set(packed.subarray(offset,end),size);
   size+=end-offset;
  }
  if(visible<tiles.length)previousTiles[visible]=-1;
  geometry.instanceCount=size/8;
  if(dirty>=0){stream.clearUpdateRanges();stream.addUpdateRange(dirty,size-dirty);stream.needsUpdate=true;}
 };
}
