import {Box3,BufferAttribute,BufferGeometry,Frustum,InstancedBufferAttribute,Matrix4,Mesh,PerspectiveCamera,Vector3,type Group} from 'three';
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
 const [indices]=MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index.array),xyz,3,attributes,weights.length,
  weights,null,Math.floor(index.count*.18/3)*3,error,lockBorder?['ErrorAbsolute','Permissive','LockBorder']:['ErrorAbsolute','Permissive','Prune']);
 if(!indices.length||indices.length>index.count*.85)return;
 return indices;
}
export function simplifyDistantGeometry(geometry:BufferGeometry,error:number,lockBorder=false){
 const indices=simplifiedIndices(geometry,error,lockBorder);
 if(!indices)return;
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
 return compact;
}

export async function distanceGeometry(){
 if(!MeshoptSimplifier.supported)return;
 await MeshoptSimplifier.ready;
 return simplifyDistantGeometry;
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
export function shellDetail(model:Group,owned:Set<BufferGeometry>){
 const sections:{mesh:Mesh;full:BufferGeometry;front:BufferGeometry|null;fine:BufferGeometry|null;far:BufferGeometry|null;indexVersion:number}[]=[];
 const rear=new Box3(),local=new Matrix4(),inverse=model.matrixWorld.clone().invert(),p=new Vector3();
 const frustum=new Frustum(),projection=new Matrix4();
 const tolerance=.006;
 model.traverse(mesh=>{
  if(!(mesh instanceof Mesh)||!mesh.geometry.index||mesh.geometry.index.count<6000||Array.isArray(mesh.material)||
   !mesh.layers.isEnabled(0)||mesh.name==='Race hardware'||mesh.geometry.groups.length||Object.keys(mesh.geometry.morphAttributes).length)return;
  let body=false;
  for(let part=mesh.parent;part&&part!==model;part=part.parent){
   if(part.name==='Chassis'||part.name==='Floor'){body=true;break;}
  }
  if(!body||mesh.userData.hinge)return;
  const full:BufferGeometry=mesh.geometry,index=full.index!,position=full.getAttribute('position');
  local.multiplyMatrices(inverse,mesh.matrixWorld);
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
  const reduced=simplifiedIndices(full,tolerance/local.getMaxScaleOnAxis(),true,true);
  const far=reduced?withIndices(reduced):null;
  const nearby=simplifiedIndices(full,.0007/local.getMaxScaleOnAxis(),true,true);
  const fine=nearby?withIndices(nearby):null;
  if(front||fine||far){owned.add(full);sections.push({mesh,full,front,fine,far,indexVersion:index.version});}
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
  for(const {mesh,full,front,fine,far,indexVersion} of sections){
   // Detached faces change the topology. The source index remains authoritative.
   mesh.geometry=full.index!.version!==indexVersion?full:distant&&far?far:forward&&front&&!mesh.castShadow?front:resolved&&fine?fine:full;
  }
 };
}
