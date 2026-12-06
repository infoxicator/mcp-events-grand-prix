import {Box3,BufferAttribute,BufferGeometry,DynamicDrawUsage,Frustum,InstancedBufferAttribute,Matrix4,Mesh,PerspectiveCamera,Vector3,type Group} from 'three';
import {MeshoptSimplifier} from 'meshoptimizer/simplifier';

// Re-index the original vertices. Preserve normals, UV seams and painted
// surfaces when selecting an edge to collapse. The error is in mesh units.
function simplifiedIndices(geometry:BufferGeometry,error:number,lockBorder:boolean,includeAo=false){
 const {index}=geometry,position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
 if(!index||index.count<1200||!normal||position.normalized||geometry.groups.length)return;
 const channels=[{attribute:normal,weight:.035}];
 const color=geometry.getAttribute('color'),uv=geometry.getAttribute('uv');
 if(color)channels.push({attribute:color,weight:1});
 if(uv)channels.push({attribute:uv,weight:.1});
 const ao=geometry.getAttribute('uv1');if(includeAo&&ao)channels.push({attribute:ao,weight:.1});
 const weights=channels.flatMap(({attribute,weight})=>Array<number>(attribute.itemSize).fill(weight));
 const xyz=new Float32Array(position.count*3),attributes=new Float32Array(position.count*weights.length);
 for(let i=0;i<position.count;i++){
  xyz[i*3]=position.getX(i);xyz[i*3+1]=position.getY(i);xyz[i*3+2]=position.getZ(i);
  let offset=i*weights.length;
  for(const {attribute} of channels){
   for(let component=0;component<attribute.itemSize;component++)attributes[offset++]=attribute.getComponent(i,component);
  }
 }
 const [indices,absoluteError]=MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index.array),xyz,3,attributes,weights.length,
  weights,null,Math.floor(index.count*.18/3)*3,error,lockBorder?['ErrorAbsolute','Permissive','LockBorder']:['ErrorAbsolute','Permissive','Prune']);
 if(!indices.length||indices.length>index.count*.85)return;
 return {indices,absoluteError};
}
export function simplifyDistantGeometry(geometry:BufferGeometry,error:number,lockBorder=false){
 const reduced=simplifiedIndices(geometry,error,lockBorder);
 if(!reduced)return;
 const {indices,absoluteError}=reduced;
 const [remap,count]=MeshoptSimplifier.compactMesh(indices);
 const compact=new BufferGeometry();
 for(const [name,attr] of Object.entries(geometry.attributes)){
  if(attr instanceof InstancedBufferAttribute){compact.setAttribute(name,attr);continue;}
  const values=new Float32Array(count*attr.itemSize);
  for(let i=0;i<remap.length;i++){
   const dest=remap[i];if(dest===0xffffffff)continue;
   for(let k=0;k<attr.itemSize;k++)values[dest*attr.itemSize+k]=attr.getComponent(i,k);
  }
  compact.setAttribute(name,new BufferAttribute(values,attr.itemSize));
 }
 compact.setIndex(new BufferAttribute(count<65536?new Uint16Array(indices):indices,1));
 return {geometry:compact,absoluteError};
}

export async function distanceGeometry(){
 if(!MeshoptSimplifier.supported)return;
 await MeshoptSimplifier.ready;
 return simplifyDistantGeometry;
}

// A depth-only mesh has no normal or UV seams. This pass runs on the welded
// Silverstone shadow proxy, whose 256 px atlas spans at least 60 metres.
export function simplifyShadowIndices(index:Uint32Array,position:Float32Array){
 const [indices]=MeshoptSimplifier.simplify(index,position,3,Math.floor(index.length*.22/3)*3,.018,['ErrorAbsolute','LockBorder']);
 return indices;
}

// Survey exports cover up to half a kilometre per material. Keep a nearby
// section of rail detailed without requiring that detail on the far side.
export function surveySections(source:BufferGeometry,metres:number){
 const index=source.index,position=source.getAttribute('position');
 if(!index||position.normalized||source.groups.length)return [source];
 const cells=new Map<string,number[]>();
 for(let i=0;i<index.count;i+=3){
  const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
  const x=Math.floor((position.getX(a)+position.getX(b)+position.getX(c))/(3*metres));
  const z=Math.floor((position.getZ(a)+position.getZ(b)+position.getZ(c))/(3*metres));
  const key=x+'/'+z;
  let cell=cells.get(key);if(!cell){cell=[];cells.set(key,cell);}
  cell.push(a,b,c);
 }
 if(cells.size===1)return [source];
 return Array.from(cells.values(),cell=>{
  const geometry=new BufferGeometry(),indices=new Uint32Array(cell);
  const [remap,count]=MeshoptSimplifier.compactMesh(indices);
  const vertices=new Set(cell);
  for(const [name,attribute] of Object.entries(source.attributes)){
   const data=new Float32Array(count*attribute.itemSize);
   for(const vertex of vertices){
    const offset=remap[vertex]*attribute.itemSize;
    for(let j=0;j<attribute.itemSize;j++)data[offset+j]=attribute.getComponent(vertex,j);
   }
   geometry.setAttribute(name,new BufferAttribute(data,attribute.itemSize));
  }
  geometry.setIndex(new BufferAttribute(count<=65535?new Uint16Array(indices):indices,1));
  return geometry;
 });
}

// The fused shell spans the entire car even when the cockpit camera can
// see only its nose. All index alternatives read the live painted vertices.
export function shellDetail(model:Group,owned:Set<BufferGeometry>,cullCockpitCells:boolean){
 const sections:{mesh:Mesh;full:BufferGeometry;front:BufferGeometry|null;cockpit?:()=>BufferGeometry;fine:BufferGeometry|null;far:BufferGeometry|null;indexVersion:number}[]=[];
 const rear=new Box3(),local=new Matrix4(),inverse=model.matrixWorld.clone().invert(),p=new Vector3();
 const frustum=new Frustum(),projection=new Matrix4();
 const tolerance=.006;
 model.traverse(mesh=>{
  if(!(mesh instanceof Mesh)||!mesh.geometry.index||mesh.geometry.index.count<6000||Array.isArray(mesh.material)||
   !mesh.layers.isEnabled(0)||mesh.name==='Race hardware'||mesh.geometry.groups.length||Object.keys(mesh.geometry.morphAttributes).length)return;
  const merged=cullCockpitCells&&mesh.parent===model&&mesh.name.startsWith('Rigid ');
  let body=merged;
  for(let part=mesh.parent;part&&part!==model;part=part.parent){
   if(part.name==='Chassis'||part.name==='Floor'){body=true;break;}
  }
  if(!body||mesh.userData.hinge)return;
  const full:BufferGeometry=mesh.geometry,index=full.index!,position=full.getAttribute('position');
  if(merged)local.copy(mesh.matrix);else local.multiplyMatrices(inverse,mesh.matrixWorld);
  function withIndices(values:ArrayLike<number>){
   const view=new BufferGeometry();
   for(const [name,attribute] of Object.entries(full.attributes))view.setAttribute(name,attribute);
   view.setIndex(new BufferAttribute(position.count<=65535?new Uint16Array(values):new Uint32Array(values),1));
   view.boundingSphere=full.boundingSphere;owned.add(view);return view;
  }
  const frontIndices:number[]=[],behind=new Uint8Array(position.count);
  for(let i=0;i<position.count;i++){
   p.fromBufferAttribute(position,i).applyMatrix4(local);behind[i]=Number(p.z < -1.05);
   if(behind[i])rear.expandByPoint(p);
  }
  for(let i=0;i<index.count;i+=3){
   const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
   if(!(behind[a]&&behind[b]&&behind[c]))frontIndices.push(a,b,c);
  }
  const front=frontIndices.length<index.count*.85?withIndices(frontIndices):null;
  // The onboard lens can see part of a wheel arch or sidepod while most of
  // its shell is behind the eye. Keep triangles that cross cell boundaries
  // in the bounds, and retain source order when packing the visible cells.
  let cockpit:(()=>BufferGeometry)|undefined;
  if(cullCockpitCells&&!mesh.material.transparent&&(merged||mesh.parent?.name==='Chassis'||mesh.parent?.name==='Floor')){
   const cells=Array.from({length:16},()=>new Box3());
   const runs:{cell:number;start:number;end:number}[]=[];
   const a=new Vector3(),b=new Vector3(),c=new Vector3();
   for(let i=0;i<index.count;i+=3){
    a.fromBufferAttribute(position,index.getX(i)).applyMatrix4(local);
    b.fromBufferAttribute(position,index.getX(i+1)).applyMatrix4(local);
    c.fromBufferAttribute(position,index.getX(i+2)).applyMatrix4(local);
    const slab=Math.max(0,Math.min(7,Math.floor((a.z+b.z+c.z)/2.25+4)));
    const cell=2*slab+Number(a.x+b.x+c.x>0);
    cells[cell].expandByPoint(a).expandByPoint(b).expandByPoint(c);
    const last=runs[runs.length-1];
    if(last?.cell===cell)last.end+=3;else runs.push({cell,start:i,end:i+3});
   }
   const populated=cells.flatMap((box,id)=>box.isEmpty()?[]:[{box:box.expandByScalar(.004),bit:1<<id}]);
   const allCells=populated.reduce((mask,cell)=>mask|cell.bit,0);
   const view=withIndices(index.array),packed=view.index!;
   packed.setUsage(DynamicDrawUsage);
   let lastMask=-1;
   const vertexVersion=()=>position instanceof BufferAttribute?position.version:position.data.version;
   const originalVersion=vertexVersion();
   cockpit=()=>{
    // Damage can move vertices outside their original cells.
    if(vertexVersion()!==originalVersion)return full;
    let mask=0;
    for(const {box,bit} of populated)if(frustum.intersectsBox(box))mask|=bit;
    if(mask===allCells)return full;
    if(mask!==lastMask){
     let count=0;
     for(const {cell,start,end} of runs)if(mask&(1<<cell)){
      packed.array.set(index.array.subarray(start,end),count);count+=end-start;
     }
     view.setDrawRange(0,count);
     if(count){packed.addUpdateRange(0,count);packed.needsUpdate=true;}
     lastMask=mask;
    }
    return view;
   };
  }
  const reduced=simplifiedIndices(full,tolerance/local.getMaxScaleOnAxis(),true,true);
  const far=reduced?withIndices(reduced.indices):null;
  const nearby=simplifiedIndices(full,.0007/local.getMaxScaleOnAxis(),true,true);
  const fine=nearby?withIndices(nearby.indices):null;
  if(front||cockpit||fine||far){owned.add(full);sections.push({mesh,full,front,cockpit,fine,far,indexVersion:index.version});}
 });
 // The damage rig displaces the rear corners towards the centre of the car.
 // Include the full travel envelope when rejecting them from the camera.
 rear.expandByScalar(.4);
 return (camera:PerspectiveCamera,height:number,active:boolean)=>{
  projection.multiplyMatrices(camera.matrixWorldInverse,model.matrixWorld);
  const depth=-projection.elements[14]-3.2;
  const scale=camera.projectionMatrix.elements[5]*height;
  const distant=active&&height>0&&tolerance*scale < .8*depth;
  const resolved=active&&height>0&&.0007*scale < .8*depth;
  frustum.setFromProjectionMatrix(projection.premultiply(camera.projectionMatrix),camera.coordinateSystem,camera.reversedDepth);
  const forward=active&&!frustum.intersectsBox(rear);
  const onboard=cullCockpitCells&&active&&camera.position.distanceToSquared(p.setFromMatrixPosition(model.matrixWorld))<4;
  for(const {mesh,full,front,cockpit,fine,far,indexVersion} of sections){
   // Detached faces change the topology. The source index remains authoritative.
   mesh.geometry=full.index!.version!==indexVersion?full:distant&&far?far:onboard&&cockpit&&!mesh.castShadow?cockpit():forward&&front&&!mesh.castShadow?front:resolved&&fine?fine:full;
  }
 };
}
