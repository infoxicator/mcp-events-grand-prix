import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from 'three';

// Both mixed-format GLB UV accessors and their normalized flags must survive a merge.
function attributeLayout(geometry:T.BufferGeometry){
 return Object.entries(geometry.attributes)
  .map(([name,a])=>[name,a.array.constructor.name,a.itemSize,a.normalized].join(':')).sort().join('/');
}

// Keep individual survey transforms and geometry bounds. Multi-draw submits the
// visible chunks of each opaque material together without joining distant bounds.
export function batchCircuit(root:T.Group,potentialCasters?:ReadonlySet<T.Mesh>,compactVenue=false){
 const buckets=new Map<string,T.Mesh[]>();
 const minimumBatchSize=compactVenue?2:potentialCasters?4:8;
 // These untextured paints differ only in their tint within each finish.
 // BatchedMesh can retain that tint per draw, even across survey tiles.
 const paintFamily=/^(Canvas(?:Navy|Olive|Pine|Sand|Slate|Teal|Wine)|Crimson|Marigold|OxfordSlate|Portland|RoyalBlue|RAFKhaki)$/;
 const spatialFinish=/^(White|Asphalt|KerbBlock|Grass|RoofSheet|GarageFinish|WingFinish|ServiceFinishes|CanvasSlate|RAFKhaki)$/;
 const localClusters=new Map<T.BufferGeometry,Float32Array>();
 const localClusterStep=192;
 root.traverse(o=>{
  if(!(o instanceof T.Mesh)||o instanceof T.SkinnedMesh||Array.isArray(o.material)||o.material.transparent||!o.visible||o.children.length)return;
  for(let p=o.parent;p&&p!==root;p=p.parent)if(p instanceof T.LOD)return;
  const m=o.material;
  if(!/^(Crimson|RoyalBlue|Marigold|Canvas(?:Teal|Pine|Sand|Slate|Wine|Navy|Olive)|PlazaStone|CourtyardPavers|Balustrade|AccessPath|OakTimber|RAFKhaki|GarageFascia|GarageFinish|GarageFloor|LoungeLeather|LoungeWall|PaddockBanner|WingFascia|WingFinish|WingGlazing|WorkshopBack|Hospitality|RescueOrange|ObservationSteel|Brake(?:50|100|150|200|300)|GridNumber|DistrictStone|StreetLamp|Pink|LoungeLight|OxfordSlate|Portland|WingAluminium|CrownZinc|GarageInterior|GarageJamb|GarageShutter|BayAccent|PitTarget|ServiceRed|StandApron|StandPlinth|StandCheek|StandPrint|StandDrape|ServiceFinishes|Cabinet|GantryCarbon|Armco|Asphalt|RepairCourse|Concrete|Steel|White|Red|Green|Dark|Glass|Windows|WarmWindows|RoofSheet|DistantRidge|FarDownland|Grass|Gravel|Sign|Gold|Ice|Barrier|Stage|Roof|ParkHorizon|CityGround|Kerb|KerbBlock|ApronStripe|Bracken|TowerIron|RunoffPaint|LeafLitter|RoughMeadow|BarrierPrint|Astroturf|UpperCurtain|UpperStone|UpperRibbon|TarSeam|Fence|UnionJack|ItalianFlagGreen|ItalianFlagWhite|ItalianFlagRed|CopperRoof|Travertine|RecessGlass|StoreGlass|ImpactIvory|ImpactRed)$/.test(m.name))return;
  if(o instanceof T.InstancedMesh&&(!o.count||o.instanceColor||o.morphTexture))return;
  // Draco venue chunks also span hundreds of metres. Compute bounds on the
  // decoded, indexed strips once so pit-wall steel, cabinets and barriers outside
  // the view can be skipped in both the camera and shadow passes.
  const geometry=o.geometry,index=geometry.index,position=geometry.attributes.position;
  if(potentialCasters&&!(o instanceof T.InstancedMesh)&&!geometry.userData.clusterBounds&&
     index&&index.count>=1536&&!geometry.groups.length&&geometry.drawRange.start===0&&geometry.drawRange.count>=index.count&&!localClusters.has(geometry)&&(/^(Steel|Armco|Concrete|Cabinet|GantryCarbon)$/.test(m.name)||compactVenue&&spatialFinish.test(m.name))){
   // Draco's index order follows the compressor. Group nearby triangles
   // before building frustum ranges, so an invisible stretch of barrier
   // doesn't share a draw range with steelwork on the next straight.
   const tiles=new Map<string,number[]>();
   for(let j=0;j<index.count;j+=3){
    const a=index.getX(j),b=index.getX(j+1),c=index.getX(j+2);
    const x=Math.floor((position.getX(a)+position.getX(b)+position.getX(c))/48);
    const z=Math.floor((position.getZ(a)+position.getZ(b)+position.getZ(c))/48);
    const key=x+'/'+z;
    let tile=tiles.get(key);
    if(!tile){tile=[];tiles.set(key,tile);}
    tile.push(a,b,c);
   }
   let cursor=0;
   for(const tile of tiles.values()){
    index.array.set(tile,cursor);cursor+=tile.length;
   }
   index.needsUpdate=true;
   const bounds=new Float32Array(Math.ceil(index.count/localClusterStep)*6),box=new T.Box3(),point=new T.Vector3();
   for(let first=0,offset=0;first<index.count;first+=localClusterStep,offset+=6){
    box.makeEmpty();
    for(let j=first,end=Math.min(first+localClusterStep,index.count);j<end;j++){
     box.expandByPoint(point.fromBufferAttribute(position,index.getX(j)));
    }
    box.min.toArray(bounds,offset);box.max.toArray(bounds,offset+3);
   }
   localClusters.set(geometry,bounds);
  }
  const layout=attributeLayout(o.geometry);
  const sharedPaint=compactVenue&&paintFamily.test(m.name)&&m instanceof T.MeshStandardMaterial&&!m.map&&
   m.onBeforeCompile===T.Material.prototype.onBeforeCompile;
  const finish=sharedPaint?['paint',m.side,m.roughness,m.metalness,m.envMapIntensity,m.emissive.getHex(),m.vertexColors].join(':'):m.uuid;
  const key=[finish,layout,Boolean(o.geometry.index),o.renderOrder,o.layers.mask,o.receiveShadow].join('/');
  const meshes=buckets.get(key)??[];meshes.push(o);buckets.set(key,meshes);
 });
 const batchMaterials=new Set<T.Material>(),matrix=new T.Matrix4(),inverse=root.matrixWorld.clone().invert();
 // Web venue tiles usually contain absolute survey coordinates. In that
 // case all draw IDs select the same identity transform. Keep draw ranges
 // for culling, and avoid fetching a matrix texture per trackside vertex.
 const transformedMaterials=new Set<T.Material>();
 for(const sources of buckets.values()){
  if(sources.some(o=>o instanceof T.InstancedMesh||!o.matrixWorld.equals(root.matrixWorld)))
   transformedMaterials.add(sources[0].material as T.Material);
 }
 const batches:T.BatchedMesh[]=[];
 const frustum=new T.Frustum(),projection=new T.Matrix4(),lastView=new T.Matrix4(),lastProjection=new T.Matrix4();
 const positiveX=new Uint8Array(6),positiveY=new Uint8Array(6),positiveZ=new Uint8Array(6);
 let lastCamera:T.Camera|null=null;
 function updateFrustum(camera:T.Camera){
  if(camera===lastCamera&&lastView.equals(camera.matrixWorldInverse)&&lastProjection.equals(camera.projectionMatrix))return;
  lastCamera=camera;lastView.copy(camera.matrixWorldInverse);lastProjection.copy(camera.projectionMatrix);
  frustum.setFromProjectionMatrix(projection.multiplyMatrices(lastProjection,lastView),camera.coordinateSystem,camera.reversedDepth);
  for(let j=0;j<6;j++){
   const n=frustum.planes[j].normal;positiveX[j]=Number(n.x>=0);positiveY[j]=Number(n.y>=0);positiveZ[j]=Number(n.z>=0);
  }
 }
 for(const sources of buckets.values()){
  // Clustered ranges also save vertex work when just part of a tile is visible.
  const clustered=sources.some(mesh=>mesh.geometry.userData.clusterBounds||localClusters.has(mesh.geometry));
  if(sources.length<(clustered?Math.min(3,minimumBatchSize):minimumBatchSize))continue;
  const shapes=new Set(sources.map(o=>o.geometry));
  let vertices=0,indices=0,instances=0;
  for(const g of shapes){vertices+=g.attributes.position.count;indices+=g.index?.count??0;}
  for(const o of sources)instances+=(o instanceof T.InstancedMesh?o.count:1)*((o.geometry.userData.clusterBounds??localClusters.get(o.geometry))?.length/6||1);
  const first=sources[0].material as T.MeshStandardMaterial;
  const perDrawTint=compactVenue&&sources.some(source=>source.material!==first);
  const m=perDrawTint?first.clone():first;
  if(perDrawTint)m.color.setRGB(1,1,1);
  // The venue shaders explicitly look up world-space survey coordinates.
  if(!batchMaterials.has(m)){
   const previous=m.onBeforeCompile,key=m.customProgramCacheKey();
   const identity=!sources.some(o=>transformedMaterials.has(o.material as T.Material));
   m.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.vertexShader='#ifdef USE_BATCHING\n#define venueModel (modelMatrix * batchingMatrix)\n#else\n#define venueModel modelMatrix\n#endif\n'+shader.vertexShader.replace(/\bmodelMatrix\b/g,'venueModel');
    if(identity)shader.vertexShader=shader.vertexShader.replace('#include <batching_vertex>',
     '#ifdef USE_BATCHING\nmat4 batchingMatrix=mat4(1.);\n#endif');
   };
   m.customProgramCacheKey=()=>key+(identity?'-survey-space':'-venue-batches');batchMaterials.add(m);
  }
  const batch=new T.BatchedMesh(instances,vertices,indices,m),shapeIDs=new Map<T.BufferGeometry,number>();
  batch.layers.mask=sources[0].layers.mask;batch.name='Circuit '+m.name;batch.sortObjects=false;batch.renderOrder=sources[0].renderOrder;
  const ranges:{mesh:T.Mesh;first:number;end:number;bounds:T.Box3|null;mask:number}[]=[];
  const clusters:{bounds:Float32Array;blocks:Float32Array;step:number}[]=[],boxes:T.Box3[]=[];
  const masks=new Int8Array(instances);
  // A child box only needs the planes that actually intersect its parent.
  function planeMask(box:T.Box3,mask:number){
   const lo=box.min,hi=box.max;
   for(let j=0;j<6;j++){
    const bit=1<<j;if(!(mask&bit))continue;
    const {normal:n,constant:d}=frustum.planes[j];
    if(n.x*(positiveX[j]?hi.x:lo.x)+n.y*(positiveY[j]?hi.y:lo.y)+n.z*(positiveZ[j]?hi.z:lo.z)+d<0)return -1;
    if(n.x*(positiveX[j]?lo.x:hi.x)+n.y*(positiveY[j]?lo.y:hi.y)+n.z*(positiveZ[j]?lo.z:hi.z)+d>=0)mask^=bit;
   }
   return mask;
  }
  // Keep cluster bounds contiguous. A venue has thousands of small ranges,
  // and the main, mirror and shadow frusta read them several times per frame.
  const scratch=new T.Box3(),blockBox=new T.Box3(),emptyBounds=new Float32Array(0);
  function packedMask(bounds:Float32Array,offset:number,mask:number){
   for(let j=0;j<6;j++){
    const bit=1<<j;if(!(mask&bit))continue;
    const {normal:n,constant:d}=frustum.planes[j];
    const x=positiveX[j]*3,y=positiveY[j]*3,z=positiveZ[j]*3;
    if(n.x*bounds[offset+x]+n.y*bounds[offset+1+y]+n.z*bounds[offset+2+z]+d<0)return -1;
    if(n.x*bounds[offset+3-x]+n.y*bounds[offset+4-y]+n.z*bounds[offset+5-z]+d>=0)mask^=bit;
   }
   return mask;
  }
  let slot=0;
  for(const o of sources){
   let id=shapeIDs.get(o.geometry);if(id===undefined){id=batch.addGeometry(o.geometry);shapeIDs.set(o.geometry,id);}
   const first=slot,count=o instanceof T.InstancedMesh?o.count:1;
   for(let i=0;i<count;i++){
    if(o instanceof T.InstancedMesh){o.getMatrixAt(i,matrix);matrix.premultiply(o.matrixWorld);}
    else matrix.copy(o.matrixWorld);
    if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
    boxes.push(o.geometry.boundingBox!.clone().applyMatrix4(matrix));
    const local=localClusters.get(o.geometry);
    const coords=local??(o.geometry.userData.clusterBounds as number[]|undefined);
    const unit=local?1:1/32767;
    const bounds=coords?new Float32Array(coords.length):emptyBounds;
    const blocks=coords?new Float32Array(Math.ceil(bounds.length/96)*6):emptyBounds;
    if(coords)for(let j=0;j<coords.length;j+=6){
     scratch.min.fromArray(coords,j).multiplyScalar(unit);
     scratch.max.fromArray(coords,j+3).multiplyScalar(unit);
     scratch.applyMatrix4(matrix).expandByScalar(.025);
     scratch.min.toArray(bounds,j);scratch.max.toArray(bounds,j+3);
     if(j%96===0)blockBox.makeEmpty();
     blockBox.union(scratch);
     if(j%96===90||j+6===coords.length){
      const offset=Math.floor(j/96)*6;blockBox.min.toArray(blocks,offset);blockBox.max.toArray(blocks,offset+3);
     }
    }
    clusters.push({bounds,blocks,step:local?localClusterStep:o.geometry.userData.clusterStep??0});
    const instance=batch.addInstance(id);
    batch.setMatrixAt(instance,matrix.premultiply(inverse));
    if(perDrawTint)batch.setColorAt(instance,(o.material as T.MeshStandardMaterial).color);
    slot++;
   }
   const bounds=count>1?boxes[first].clone():null;
   if(bounds)for(let i=first+1;i<slot;i++)bounds.union(boxes[i]);
   ranges.push({mesh:o,first,end:slot,bounds,mask:63});o.removeFromParent();
  }
  // Source nodes still carry the venue's distance/receiver decisions. Set the
  // batch's instance visibility independently for the shadow and beauty passes.
  batch.perObjectFrustumCulled=false;
  batch.castShadow=potentialCasters?sources.some(o=>potentialCasters.has(o)):m.name==='Armco';
  batch.receiveShadow=sources[0].receiveShadow;
  const main=batch.onBeforeRender,shadow=batch.onBeforeShadow;
  function visibility(camera:T.Camera,depth:boolean){
   updateFrustum(camera);
   for(const range of ranges){
    const {mesh,first,end,bounds}=range;
    const visible=mesh.visible&&(!depth||mesh.castShadow);
    const parentMask=visible?(bounds?planeMask(bounds,63):63):-1;
    if(parentMask<=0&&range.mask===parentMask)continue;
    range.mask=parentMask;
    for(let i=first;i<end;i++){
     const mask=parentMask>0?planeMask(boxes[i],parentMask):parentMask;
     if((masks[i]>=0)!==(mask>=0))batch.setVisibleAt(i,mask>=0);
     masks[i]=mask;
    }
   }
  }
  batch.onBeforeRender=function(...args){visibility(args[2],false);main.apply(this,args);};
  batch.onBeforeShadow=function(...args){visibility(args[3],true);shadow.apply(this,args);};
  // Batch multi-draw accepts separate index ranges for one instance. Adjacent
  // visible clusters stay contiguous and continue to share one model matrix.
  if(clusters.some(c=>c.bounds.length)){
   type Draw={start:number;count:number;index:number;z:number};
   const visible:Draw[]=[],pool:Draw[]=[];
   // Each word describes the 16 adjacent survey clusters in a block.
   // Keep the draw-ID texture and multi-draw ranges when the visible
   // triangles are identical across frames, even if the camera moved.
   const words=clusters.map(c=>new Uint16Array(c.blocks.length/6));
   const previousMask=new Int8Array(slot).fill(-2);
   let lastWireframe:boolean|undefined;
   function changed(camera:T.Camera,depth:boolean,material:T.Material){
    visibility(camera,depth);
    const wireframe=(material as T.MeshBasicMaterial).wireframe===true;
    let dirty=lastWireframe!==wireframe;
    lastWireframe=wireframe;
    for(let i=0;i<slot;i++){
     const mask=masks[i],previous=previousMask[i];
     if(mask<=0&&mask===previous)continue;
     if((mask<0)!==(previous<0))dirty=true;
     previousMask[i]=mask;
     if(mask<0)continue;
     const {bounds,blocks}=clusters[i],bits=words[i];
     for(let block=0;block<bits.length;block++){
      const planes=mask?packedMask(blocks,block*6,mask):0;
      let word=planes<0?0:0xffff;
      if(planes>0){
       word=0;
       const start=block*96,end=Math.min(start+96,bounds.length);
       for(let j=start,bit=1;j<end;j+=6,bit*=2)if(packedMask(bounds,j,planes)>=0)word|=bit;
      }
      if(bits[block]!==word){bits[block]=word;dirty=true;}
     }
    }
    return dirty;
   }
   batch.onBeforeRender=function(...args){if(changed(args[2],false,args[4]))main.apply(this,args);};
   batch.onBeforeShadow=function(...args){if(changed(args[3],true,args[5]))shadow.apply(this,args);};
   const sharedFrame=!perDrawTint&&sources.every(o=>!(o instanceof T.InstancedMesh)&&o.matrixWorld.equals(root.matrixWorld));
   batch.sortObjects=true;
   batch.setCustomSort(list=>{
    visible.length=0;
    for(const item of list as Draw[]){
     const {bounds,step}=clusters[item.index],mask=masks[item.index];
     if(!bounds.length||mask===0){visible.push(item);continue;}
     let run:Draw|undefined;
     const bits=words[item.index];
     for(let i=0,countClusters=bounds.length/6;i<countClusters;i++){
      const word=bits[i>>4];
      if(!word){run=undefined;i+=15;continue;}
      const length=word===0xffff?Math.min(16,countClusters-i):1;
      if(!(word&(1<<(i%16)))){run=undefined;continue;}
      const count=Math.min(step*length,item.count-i*step);
      if(run)run.count+=count;
      else{
       const slot=visible.length;run=pool[slot]??=( {start:0,count:0,index:0,z:0} );
       run.start=item.start+i*step;run.count=count;run.index=item.index;visible.push(run);
      }
      i+=length-1;
     }
    }
    // Untransformed survey tiles use the same matrix and tint. Neighbouring
    // spans in the shared index buffer can be submitted as one native draw.
    let count=0;
    for(const range of visible){
     const last=list[count-1];
     if(sharedFrame&&last&&last.start+last.count===range.start)last.count+=range.count;
     else list[count++]=range;
    }
    list.length=count;
   });
  }
  batch.computeBoundingSphere();
  if(compactVenue){
   // A circuit-wide sphere can contain the eye while every survey tile of
   // this finish is behind it. Reject empty batches before Three binds PBR.
   batch.intersectsFrustum=view=>{
    if(!view.intersectsObject(batch))return false;
    for(const range of ranges){
     if(!range.mesh.visible||range.bounds&&!view.intersectsBox(range.bounds))continue;
     for(let i=range.first;i<range.end;i++)if(view.intersectsBox(boxes[i]))return true;
    }
    return false;
   };
  }
  root.add(batch);batches.push(batch);
 }
 const empty=new T.BufferGeometry();
 for(const items of buckets.values())for(const mesh of items)if(!mesh.parent)mesh.geometry=empty;
 return batches;
}

// The rigid shadow contains no UVs, textures or normal seams. Under the
// automatic shadow budget, collapse coincident and sub-texel chassis details.
type ShadowReduction=(index:Uint32Array,position:Float32Array)=>Uint32Array;
function compactDepthGeometry(source:T.BufferGeometry,reduce?:ShadowReduction){
 const point=source.getAttribute('position'),index=source.index;
 if(!index||index.count<6000)return null;
 const remap=new Uint32Array(point.count),cells=new Map<number,number>();
 const vertices:number[]=[],triangles:number[]=[],representatives:number[]=[],faces:number[]=[];
 for(let i=0;i<point.count;i++){
  const x=point.getX(i),y=point.getY(i),z=point.getZ(i);
  // A race chassis fits within ±12 m on each axis. Store a 2.5 cm grid
  // coordinate in each 10-bit field, with the original vertex as its sample.
  const key=(Math.round(x*40)+512)*1048576+(Math.round(y*40)+512)*1024+Math.round(z*40)+512;
  let slot=cells.get(key);
  if(slot===undefined){slot=vertices.length/3;cells.set(key,slot);vertices.push(x,y,z);representatives.push(i);}
  remap[i]=slot;
 }
 for(let i=0;i<index.count;i+=3){
  const a=remap[index.getX(i)],b=remap[index.getX(i+1)],c=remap[index.getX(i+2)];
  if(a!==b&&b!==c&&a!==c){triangles.push(a,b,c);faces.push(i);}
 }
 const compact=new T.BufferGeometry();
 compact.setAttribute('position',new T.Float32BufferAttribute(vertices,3));compact.setIndex(triangles);
 compact.computeBoundingSphere();
 const compactPosition=compact.getAttribute('position'),compactIndex=compact.index!;
 const reduced=reduce?.(new Uint32Array(compactIndex.array),compactPosition.array as Float32Array);
 let originalIndices:typeof compactIndex.array|undefined;
 if(reduced&&reduced.length<compactIndex.count){
  originalIndices=compactIndex.array.slice();
  compactIndex.array.set(reduced);compact.setDrawRange(0,reduced.length);
 }
 return {geometry:compact,refresh(moved:boolean,detached:boolean){
  // Contact and repairs need the original face-to-panel mapping.
  if(originalIndices){
   compactIndex.array.set(originalIndices);compactIndex.needsUpdate=true;
   originalIndices=undefined;compact.setDrawRange(0,compactIndex.count);
  }
  if(moved){
   for(let i=0;i<representatives.length;i++){
    const vertex=representatives[i];compactPosition.setXYZ(i,point.getX(vertex),point.getY(vertex),point.getZ(vertex));
   }
   compactPosition.needsUpdate=true;compact.boundingSphere=null;
  }
  if(detached){
   for(let i=0;i<faces.length;i++)for(let k=0;k<3;k++)compactIndex.setX(i*3+k,remap[index.getX(faces[i]+k)]);
   compactIndex.needsUpdate=true;
  }
 }};
}

// Rigid shell parts share a chassis transform. Preserve independent parts and
// propagate panel deformation to the race shadow proxy.
export function rigidCarParts(model:T.Group,changing:Set<T.Mesh>,ownedGeometry?:Set<T.BufferGeometry>,reduceShadow?:ShadowReduction){
 const candidates:T.Mesh[]=[],opaque=new Map<string,T.Mesh[]>();
 const inverse=model.matrixWorld.clone().invert();
 model.traverse(o=>{
  if(!(o instanceof T.Mesh)||o instanceof T.SkinnedMesh||o.children.length||Array.isArray(o.material)||!o.visible||o.material.transparent||o.material.alphaTest||Object.keys(o.geometry.morphAttributes).length)return;
  let rigid=false;
  for(let p:T.Object3D|null=o;p&&p!==model;p=p.parent){
   if(!p.visible||/Wheel|Knuckle|Hand|Finger|Steering|Helmet|Suit|DRS|Actuator|MovingFlap|Mirror|Paddle|Suspension|Forearm|UpperArm|Front[LR]|Rear[LR]/.test(p.name))return;
   if(/^(Chassis|Floor|ConformalDecals|Number[AB])$/.test(p.name))rigid=true;
  }
  if(!rigid)return;
  if(o.castShadow)candidates.push(o);
  if(changing.has(o))return;
  // Same local frame keeps custom normal, UV and livery-point shaders exact.
  const k=[o.material.uuid,o.matrixWorld.elements.join(','),o.castShadow,o.receiveShadow,o.layers.mask,o.renderOrder,Boolean(o.geometry.index),attributeLayout(o.geometry)].join('/');
  const list=opaque.get(k)??[];list.push(o);opaque.set(k,list);
 });
 const merged:{sources:T.Mesh[];mesh:T.Mesh}[]=[];
 for(const sources of opaque.values()){
  if(sources.length<2)continue;
  const geometry=mergeGeometries(sources.map(m=>m.geometry));
  if(!geometry)continue;
  const ref=sources[0],mesh=new T.Mesh(geometry,ref.material);
  mesh.name='Rigid '+(ref.material as T.Material).name;mesh.matrix.copy(ref.matrixWorld).premultiply(inverse);mesh.matrixAutoUpdate=false;
  mesh.castShadow=ref.castShadow;mesh.receiveShadow=ref.receiveShadow;mesh.layers.mask=ref.layers.mask;mesh.renderOrder=ref.renderOrder;model.add(mesh);
  for(const m of sources)m.visible=false;
  merged.push({sources,mesh});
 }
 const shadowGeometry:T.BufferGeometry[]=[],point=new T.Vector3();
 const deformations:{geometry:T.BufferGeometry;transform:T.Matrix4;vertex:number;index:number;positionVersion:number;indexVersion:number}[]=[];
 let vertices=0,indices=0;
 for(const mesh of candidates){
  const g=mesh.geometry,position=g.attributes.position,xyz=new Float32Array(position.count*3);
  const transform=new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld);
  for(let i=0;i<position.count;i++)point.fromBufferAttribute(position,i).applyMatrix4(transform).toArray(xyz,3*i);
  const part=new T.BufferGeometry();part.setAttribute('position',new T.BufferAttribute(xyz,3));
  if(g.index)part.setIndex(g.index);
  if(changing.has(mesh))deformations.push({geometry:g,transform,vertex:vertices,index:indices,positionVersion:0,indexVersion:0});
  vertices+=position.count;indices+=g.index?.count??0;
  shadowGeometry.push(part);
 }
 const combined=shadowGeometry.length?mergeGeometries(shadowGeometry):null;
 for(const g of shadowGeometry)g.dispose();
 const compact=combined&&ownedGeometry?compactDepthGeometry(combined,reduceShadow):null;
 if(compact&&combined){ownedGeometry!.add(combined);ownedGeometry!.add(compact.geometry);}
 const shadow=combined?new T.Mesh(combined,new T.MeshBasicMaterial({side:T.DoubleSide})):null;
 if(shadow&&combined){
  shadow.name='Rigid car shadow';shadow.castShadow=true;shadow.layers.set(2);model.add(shadow);
  // Wing repair and contact deform the source vertices and may collapse
  // detached triangles. Copy just the edited ranges into the depth mesh.
  const pose=shadow.updateMatrixWorld,destination=combined.getAttribute('position') as T.BufferAttribute;
  shadow.updateMatrixWorld=function(force){
   pose.call(this,force);
   if(!this.visible)return;
   let moved=false,detached=false;
   for(const part of deformations){
    const position=part.geometry.getAttribute('position'),index=part.geometry.index;
    const version=position instanceof T.InterleavedBufferAttribute?position.data.version:position.version;
    if(part.positionVersion!==version){
     for(let i=0;i<position.count;i++){
      point.fromBufferAttribute(position,i).applyMatrix4(part.transform);
      destination.setXYZ(part.vertex+i,point.x,point.y,point.z);
     }
     destination.addUpdateRange(part.vertex*3,position.count*3);destination.needsUpdate=true;
     combined.boundingSphere=null;part.positionVersion=version;moved=true;
    }
    if(index&&combined.index&&index.version!==part.indexVersion){
     for(let i=0;i<index.count;i++)combined.index.setX(part.index+i,part.vertex+index.getX(i));
     combined.index.addUpdateRange(part.index,index.count);combined.index.needsUpdate=true;part.indexVersion=index.version;detached=true;
    }
   }
   if(moved||detached)compact?.refresh(moved,detached);
  };
 }
 let previous='';
 return (studio:boolean,compactDepth=false)=>{
  if(shadow&&combined)shadow.geometry=compactDepth&&compact?compact.geometry:combined;
  const key=studio?'studio':'race';if(previous===key)return;previous=key;
  for(const {sources,mesh} of merged){mesh.visible=!studio;for(const s of sources)s.visible=studio;}
  const proxy=!!shadow&&!studio;
  if(shadow)shadow.visible=proxy;
  for(const mesh of candidates)mesh.castShadow=!proxy;
  for(const {sources,mesh} of merged)mesh.castShadow=!proxy&&sources[0].castShadow;
 };
}

// Steering controls, wheel nuts and brake hardware use different paints but
// the same opaque finish shader. Bake the three varying material properties
// into the vertices and keep each moving part's transform independent.
export function batchCarHardware(model:T.Group,plainFinishes:ReadonlySet<T.Material>){
 type Part=T.Mesh<T.BufferGeometry,T.MeshPhysicalMaterial>;
 const groups=new Map<string,Part[]>();
 model.traverse(o=>{
  if(!(o instanceof T.Mesh)||o instanceof T.SkinnedMesh||o instanceof T.InstancedMesh||
    o.children.length||!o.visible||!o.geometry.index||Object.keys(o.geometry.morphAttributes).length||o.geometry.groups.length)return;
  const m=o.material;
  if(!(m instanceof T.MeshPhysicalMaterial)||m.transparent||m.alphaTest||!m.depthWrite||
    m.emissive.getHex()||o.geometry.hasAttribute('scrape')||o.matrixWorld.determinant()<=0||!(o.layers.mask&3))return;
  const paint=plainFinishes.has(m)&&!m.map&&!m.roughnessMap&&!m.bumpMap&&!m.normalMap&&!m.clearcoatNormalMap&&!m.sheen&&m.name!=='Mirror';
  const shared=/^(Carbon|Sleeve|GlovePanel|GloveStitch|GloveSuede|Upper flap laminate)$/.test(m.name);
  if(!paint&&!shared)return;
  const finish=paint?[m.aoMap?.uuid,m.aoMapIntensity,m.side,m.clearcoat>0,m.ior,m.envMap?.uuid,m.envMap?m.envMapIntensity:0].join('/'):m.uuid;
  const key=[finish,o.receiveShadow,o.layers.mask,o.renderOrder].join('/');
  const group=groups.get(key)??[];group.push(o as Part);groups.set(key,group);
 });
 const batches:T.Mesh<T.BufferGeometry,T.MeshPhysicalMaterial>[]=[],originals:{mesh:Part;layers:number}[]=[];
 const frustum=new T.Frustum(),projection=new T.Matrix4(),matrix=new T.Matrix4();
 // Leave uniform space for the camera, lights and material on WebGL2's
 // minimum 256-vector vertex stage. All groups share this shader variant.
 const capacity=24;
 const chunks=[...groups.values()].flatMap(parts=>Array.from({length:Math.ceil(parts.length/capacity)},
  (_,i)=>parts.slice(i*capacity,(i+1)*capacity)));
 for(const pieces of chunks){
  if(pieces.length<2)continue;
  const ref=pieces[0],material=ref.material.clone();
  const mixed=pieces.some(p=>p.material!==ref.material);
  if(mixed){
   material.color.setRGB(1,1,1);material.vertexColors=true;material.roughness=material.metalness=1;
   const physical=T.ShaderChunk.lights_physical_fragment
    .replace('= specularIntensity;','= coatFactors.z;')
    .replace('= clearcoat;','= coatFactors.x;')
    .replace('= clearcoatRoughness;','= coatFactors.y;');
   material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec2 partFinish;attribute vec3 partCoat;varying vec2 finishFactors;varying vec3 coatFactors;\n'+shader.vertexShader
     .replace('#include <begin_vertex>','#include <begin_vertex>\nfinishFactors=partFinish;coatFactors=partCoat;');
    shader.fragmentShader='varying vec2 finishFactors;varying vec3 coatFactors;\n'+shader.fragmentShader
     .replace('#include <lights_physical_fragment>',physical)
     .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor*=finishFactors.x;')
     .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor*=finishFactors.y;');
   };
   material.customProgramCacheKey=()=>'rigid-hardware-finish';
  }else{
   material.onBeforeCompile=ref.material.onBeforeCompile;
   const key=ref.material.customProgramCacheKey();material.customProgramCacheKey=()=>key;
  }
  // WebGL accepts a prefix of a uniform array. Only upload the matrices
  // that a vertex in this batch can actually index.
  const palette=new Float32Array(pieces.length*16);
  const compile=material.onBeforeCompile,program=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
   compile.call(this,shader,renderer);
   shader.uniforms.rigidPose={value:palette};
   shader.vertexShader='attribute float rigidSlot;uniform mat4 rigidPose['+capacity+'];\n'+shader.vertexShader
    .replace('#include <defaultnormal_vertex>',`mat4 partPose=rigidPose[int(rigidSlot)];
     mat3 basis=mat3(partPose);
     objectNormal=basis*(objectNormal*vec3(partPose[0].w,partPose[1].w,partPose[2].w));
     #ifdef USE_TANGENT
      objectTangent=basis*objectTangent;
     #endif
     #include <defaultnormal_vertex>`)
    .replace('#include <project_vertex>','transformed=(partPose*vec4(transformed,1.)).xyz;\n#include <project_vertex>');
  };
  material.customProgramCacheKey=()=>program+'-rigid-palette';
  const shapes:T.BufferGeometry[]=[];
  let cursor=0;
  // Keep native packed normals and UVs when the parts agree. Rebuilding
  // every attribute as floats on both cars made loading slower in the iframe.
  const attributes:[string,number][]=[['position',3],['normal',3],['uv',2],['uv1',2]];
  if(!mixed){
   for(const name of ['liveryPoint','liveryNormal','tangent','scrape','color']){
    const template=pieces.find(p=>p.geometry.hasAttribute(name))?.geometry.getAttribute(name);
    if(template)attributes.push([name,template.itemSize]);
   }
  }
  const native=new Set<string>();
  for(const [name,size] of attributes){
   const first=ref.geometry.getAttribute(name);
   if(first&&first.itemSize===size&&pieces.every(p=>{
    const a=p.geometry.getAttribute(name);
    return a?.constructor===first.constructor&&a.array.constructor===first.array.constructor&&
     a.itemSize===size&&a.normalized===first.normalized;
   }))native.add(name);
  }
  const slots=pieces.map((piece,id)=>{
   const src=piece.geometry,m=piece.material,count=src.attributes.position.count;
   const shape=new T.BufferGeometry();
   for(const [name,size] of attributes){
    const attr=src.getAttribute(name);
    if(native.has(name)){shape.setAttribute(name,attr);continue;}
    const values=new Float32Array(count*size);
    if(attr)for(let i=0;i<count;i++)for(let k=0;k<size;k++)values[i*size+k]=attr.getComponent(i,k);
    else if(name==='color')values.fill(1);
    shape.setAttribute(name,new T.BufferAttribute(values,size));
   }
   if(mixed){
    const colors=new Float32Array(count*3),finish=new Float32Array(count*2),coat=new Float32Array(count*3),color=src.getAttribute('color');
    for(let i=0;i<count;i++){
     colors[i*3]=m.color.r*(m.vertexColors&&color?color.getX(i):1);
     colors[i*3+1]=m.color.g*(m.vertexColors&&color?color.getY(i):1);
     colors[i*3+2]=m.color.b*(m.vertexColors&&color?color.getZ(i):1);
     finish[i*2]=m.roughness;finish[i*2+1]=m.metalness;
     coat[i*3]=m.clearcoat;coat[i*3+1]=m.clearcoatRoughness;coat[i*3+2]=m.specularIntensity;
    }
    shape.setAttribute('color',new T.BufferAttribute(colors,3));
    shape.setAttribute('partFinish',new T.BufferAttribute(finish,2));
    shape.setAttribute('partCoat',new T.BufferAttribute(coat,3));
   }
   shape.setIndex(src.index);
   shape.setAttribute('rigidSlot',new T.BufferAttribute(new Uint8Array(count).fill(id),1));
   shapes.push(shape);
   const parents:T.Object3D[]=[];
   for(let node:T.Object3D|null=piece;node&&node!==model;node=node.parent)parents.push(node);
   originals.push({mesh:piece,layers:piece.layers.mask});
   const start=cursor;cursor+=src.index!.count;
   return {piece,id,parents,start,end:cursor,visible:false};
  });
  const geometry=mergeGeometries(shapes)!;
  for(const shape of shapes)shape.dispose();
  const indices=geometry.index!,source=indices.array.slice();
  indices.setUsage(T.DynamicDrawUsage);
  const batch=new T.Mesh(geometry,material);
  batch.name='Race hardware';batch.receiveShadow=ref.receiveShadow;batch.layers.mask=ref.layers.mask;
  batch.renderOrder=ref.renderOrder;
  batch.intersectsFrustum=view=>slots.some(({piece,parents})=>parents.every(node=>node.visible)&&piece.intersectsFrustum(view));
  geometry.setDrawRange(0,0);
  batch.onBeforeRender=function(_renderer,_scene,camera){
   frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
   let count=0,changed=-1;
   for(const slot of slots){
    const {piece,id,parents,start,end}=slot;
    const visible=parents.every(node=>node.visible)&&piece.intersectsFrustum(frustum);
    if(visible!==slot.visible){slot.visible=visible;if(changed<0)changed=count;}
    if(!visible)continue;
    matrix.identity();
    for(let i=parents.length-1;i>=0;i--)matrix.multiply(parents[i].matrix);
    const offset=id*16,e=matrix.elements;
    matrix.toArray(palette,offset);
    // xyz uses the affine transform. Its spare row holds the three normal
    // scale factors, shared by all vertices of this rigid part.
    for(let column=0;column<12;column+=4){
     palette[offset+column+3]=1/(e[column]**2+e[column+1]**2+e[column+2]**2);
    }
    if(changed>=0)indices.array.set(source.subarray(start,end),count);
    count+=end-start;
   }
   geometry.setDrawRange(0,count);
   if(changed>=0&&count>changed){indices.addUpdateRange(changed,count-changed);indices.needsUpdate=true;}
  };
  batch.visible=false;model.add(batch);batches.push(batch);
 }
 let active=false;
 return {setActive(next:boolean){
  if(active===next)return;
  active=next;
  for(const batch of batches)batch.visible=active;
  // The original geometry still supplies the live wheel/steering shadows.
  for(const {mesh,layers} of originals)mesh.layers.mask=active?4:layers;
 },dispose(){for(const batch of batches){batch.removeFromParent();batch.geometry.dispose();batch.material.dispose();}}};
}

// Far trees and spectators share their authored geometry across survey tiles.
// Keep the original tile whenever its shadows matter. Otherwise submit the
// visible instance ranges together, using the original world transforms.
export function batchDistantInstances(root:T.Group,batchCrowds=false,crowdShadow=false,packFan?:(matrix:T.Matrix4,out:Float32Array,offset:number)=>void){
 type Chunk={bounds:T.Box3;matrices:Float32Array;colors:Float32Array|null;fans:Float32Array|null};
 type Tile={source:T.InstancedMesh;level:T.Object3D;single?:T.LOD;layers:number;chunks:Chunk[];bounds:T.Box3};
 const groups=new Map<string,T.InstancedMesh[]>();
 root.traverse(o=>{
  if(!(o instanceof T.InstancedMesh)||o.morphTexture||Array.isArray(o.material))return;
  const crowd=batchCrowds&&o.material.name==='Spectator0';
  const stand=batchCrowds&&o.material.name.startsWith('StandFinish');
  const teamKit=o.material.name==='PitWallEngineer'||o.material.name==='GarageUniform';
  if(o.instanceColor&&!teamKit)return;
  const tree=batchCrowds&&(o.material.name==='Trunk'||o.material.name.startsWith('Canopy'));
  if(!crowd&&!stand&&!tree&&((o.count<2&&!teamKit)||(o.material.name!=='Trunk'&&!/_(far|horizon)$/.test(o.name))))return;
  if(!/^(Trunk|Canopy|Spectator|ServiceFinishes|StandFinish|PitWallEngineer|.*Uniform)/.test(o.material.name))return;
  const key=o.geometry.uuid+o.material.uuid+o.layers.mask+Boolean(o.instanceColor);
  const group=groups.get(key)??[];group.push(o);groups.set(key,group);
 });
 const frustum=new T.Frustum(),projection=new T.Matrix4(),matrix=new T.Matrix4(),point=new T.Vector3(),worldToRoot=root.matrixWorld.clone().invert();
 const fanMaterials=new Map<T.Material,T.Material>();
 const sets:{batch:T.InstancedMesh;fanData?:T.InstancedBufferAttribute;cells:[T.Object3D,Tile[]][];last:Chunk[];next:Chunk[]}[]=[];
 for(const sources of groups.values()){
  if(sources.length<3)continue;
  const ref=sources[0],batch=new T.InstancedMesh(ref.geometry,ref.material,sources.reduce((n,o)=>n+o.count,0));
  const crowd=batchCrowds&&(ref.material as T.Material).name==='Spectator0';
  const stand=(ref.material as T.Material).name.startsWith('StandFinish');
  let fanData:T.InstancedBufferAttribute|undefined;
  if(crowd&&packFan){
   const source=ref.material as T.MeshStandardMaterial;
   let material=fanMaterials.get(source);
   if(!material){
    const copy=source.clone();copy.onBeforeCompile=source.onBeforeCompile;
    copy.defines={...source.defines,PACKED_FAN:1};const key=source.customProgramCacheKey();
    copy.customProgramCacheKey=()=>key+'-packed-fan';material=copy;fanMaterials.set(source,copy);
   }
   const shape=new T.BufferGeometry();shape.setIndex(ref.geometry.index);
   for(const [name,attr] of Object.entries(ref.geometry.attributes))shape.setAttribute(name,attr);
   fanData=new T.InstancedBufferAttribute(new Float32Array(batch.count*4),4).setUsage(T.DynamicDrawUsage);
   shape.setAttribute('fanData',fanData);batch.geometry=shape;batch.material=material;
  }
  batch.receiveShadow=crowd&&crowdShadow;
  batch.name='Distant '+(ref.material as T.Material).name;batch.layers.mask=ref.layers.mask;batch.frustumCulled=false;
  if(ref.instanceColor){
   batch.instanceColor=new T.InstancedBufferAttribute(new Float32Array(batch.count*3),3).setUsage(T.DynamicDrawUsage);
  }
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage);batch.count=0;batch.visible=false;root.add(batch);
  const cells=new Map<T.Object3D,Tile[]>();
  // A 60 m tree chunk can contain an entire seating block. Tighter crowd
  // bounds keep off-camera rows out of close-camera vertex submissions.
  const chunkSize=crowd?8:stand?16:32;
  for(const source of sources){
   if(!source.geometry.boundingSphere)source.geometry.computeBoundingSphere();
   const sphere=source.geometry.boundingSphere!,chunkCells=new Map<string,{indices:number[];bounds:T.Box3;radius:number}>();
   for(let i=0;i<source.count;i++){
    source.getMatrixAt(i,matrix);matrix.premultiply(source.matrixWorld);point.copy(sphere.center).applyMatrix4(matrix);
    const key=Math.floor(point.x/chunkSize)+'/'+Math.floor(point.z/chunkSize);
    let cell=chunkCells.get(key);if(!cell){cell={indices:[],bounds:new T.Box3(),radius:0};chunkCells.set(key,cell);}
    cell.indices.push(i);cell.bounds.expandByPoint(point);cell.radius=Math.max(cell.radius,sphere.radius*matrix.getMaxScaleOnAxis());
   }
   const bounds=new T.Box3(),chunks:Chunk[]=[];
   for(const cell of chunkCells.values()){
    const values=new Float32Array(cell.indices.length*16);
    const colors=source.instanceColor?new Float32Array(cell.indices.length*3):null;
    const tint=new T.Color(),fans=fanData?new Float32Array(cell.indices.length*4):null;
    for(let j=0;j<cell.indices.length;j++){
     if(colors){source.getColorAt(cell.indices[j],tint);tint.toArray(colors,j*3);}
     source.getMatrixAt(cell.indices[j],matrix);matrix.premultiply(source.matrixWorld);
     if(fans)packFan!(matrix,fans,j*4);
     matrix.premultiply(worldToRoot).toArray(values,j*16);
    }
    cell.bounds.expandByScalar(cell.radius+.1);bounds.union(cell.bounds);chunks.push({bounds:cell.bounds,matrices:values,colors,fans});
   }
   // A near level can contain several instanced mesh primitives. Keep the
   // visibility of its enclosing LOD level when packing those primitives.
   let level:T.Object3D=source;
   if(crowd||stand||(ref.material as T.Material).name.startsWith('Canopy')){
    while(level.parent&&level.parent!==root&&!(level.parent instanceof T.LOD))level=level.parent;
   }
   const cell=level.parent?.parent??root;
   let tiles=cells.get(cell);
   if(!tiles){tiles=[];cells.set(cell,tiles);}
   // Only a level made of this one mesh can delegate the entire draw.
   // Groups may also contain unbatched siblings or separate shadow casters.
   const single=!source.children.length&&source.parent instanceof T.LOD?source.parent:undefined;
   tiles.push({source,level,single,layers:source.layers.mask,bounds,chunks});
  }
  sets.push({batch,fanData,cells:[...cells],last:[],next:[]});
 }
 return (camera:T.Camera|null)=>{
  if(camera)frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
  for(const set of sets){
   const {batch,fanData,cells,last,next}=set;
   if(camera&&!camera.layers.test(batch.layers))continue;
   next.length=0;
   for(const [cell,tiles] of cells){
    if(camera&&!cell.visible)continue;
    for(const {source,level,single,layers,bounds,chunks} of tiles){
     if(camera&&!level.visible)continue;
     const useBatch=camera&&!source.castShadow&&(!source.receiveShadow||batch.receiveShadow);
     // viewDetail selects levels independently of Three's object traversal.
     // Keep their selection intact for hysteresis, but skip walking all the
     // other levels again on each colour and shadow pass.
     if(single&&!single.autoUpdate)single.visible=!useBatch;
     source.layers.mask=useBatch?8:layers;
     if(!useBatch||!source.visible||!frustum.intersectsBox(bounds))continue;
     // A single chunk already passed the same bounds test at tile level.
     if(chunks.length===1)next.push(chunks[0]);
     else for(const chunk of chunks)if(frustum.intersectsBox(chunk.bounds))next.push(chunk);
    }
   }
   batch.visible=next.length>0;
   // Moving through a tile frequently changes just the tail of the same
   // instance list. Keep the matching prefix in both CPU and GPU storage.
   let first=0,offset=0;
   while(first<next.length&&next[first]===last[first]){
    offset+=next[first].matrices.length;first++;
   }
   if(first===next.length&&first===last.length)continue;
   const start=offset;
   for(let i=first;i<next.length;i++){
    const {matrices,colors,fans}=next[i];
    if(fans)fanData!.array.set(fans,offset/4);
    if(colors)batch.instanceColor!.array.set(colors,(offset/16)*3);
    batch.instanceMatrix.array.set(matrices,offset);offset+=matrices.length;
   }
   batch.count=offset/16;
   if(offset>start){
    // Several passes may repack a batch before the renderer uploads it.
    // Three merges overlapping ranges when it consumes the attribute.
    if(batch.instanceColor){
     batch.instanceColor.addUpdateRange(start/16*3,(offset-start)/16*3);batch.instanceColor.needsUpdate=true;
    }
    if(fanData){fanData.addUpdateRange(start/4,(offset-start)/4);fanData.needsUpdate=true;}
    batch.instanceMatrix.addUpdateRange(start,offset-start);batch.instanceMatrix.needsUpdate=true;
   }
   set.last=next;set.next=last;
  }
 };
}
