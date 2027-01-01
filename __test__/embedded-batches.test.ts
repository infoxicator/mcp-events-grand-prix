import {expect,it} from 'vitest';
import * as T from 'three';
import {batchCarHardware,batchCircuit,batchDistantInstances,rigidCarParts} from '../src/race/embedded-batches';

it('keeps close cockpit parts out of mirrors and retains compatible packed attributes',()=>{
 const model=new T.Group(),paint=new T.MeshPhysicalMaterial();
 const parts=[0,0,1,1].map((layer,i)=>{
  const g=new T.BoxGeometry();g.clearGroups();
  if(i!==0){
   const uv=g.getAttribute('uv');
   g.setAttribute('uv',new T.Uint16BufferAttribute(uv.array.map(n=>n*65535),2,true));
  }
  const mesh=new T.Mesh(g,paint);mesh.layers.set(layer);model.add(mesh);
  return mesh;
 });
 model.updateMatrixWorld(true);
 const hardware=batchCarHardware(model,new Set([paint]));
 hardware.setActive(true);
 const batches=model.children.filter((o):o is T.Mesh=>o.name==='Race hardware');
 const camera=new T.OrthographicCamera(-2,2,2,-2,.1,10);camera.position.z=5;camera.updateMatrixWorld();
 expect(batches).toHaveLength(2);
 const cockpit=batches.find(o=>!camera.layers.test(o.layers))!,body=batches.find(o=>camera.layers.test(o.layers))!;
 expect(parts.map(o=>o.layers.mask)).toEqual([4,4,4,4]);
 expect(body.geometry.getAttribute('uv').array).toBeInstanceOf(Float32Array);
 const uv=cockpit.geometry.getAttribute('uv');
 expect(uv.array).toBeInstanceOf(Uint16Array);expect(uv.normalized).toBe(true);
 expect(uv.getY(0)).toBe(parts[2].geometry.getAttribute('uv').getY(0));
 camera.layers.enable(1);
 const draw=()=>cockpit.onBeforeRender({} as T.WebGLRenderer,new T.Scene(),camera,cockpit.geometry,paint,model);
 draw();expect(cockpit.geometry.drawRange.count).toBe(72);
 parts[2].visible=false;draw();expect(cockpit.geometry.drawRange.count).toBe(36);
 hardware.setActive(false);
 expect(parts.map(o=>o.layers.mask)).toEqual([1,1,2,2]);
 expect(batches.every(o=>!o.visible)).toBe(true);
 hardware.dispose();for(const part of parts)part.geometry.dispose();paint.dispose();
});

it('submits only intersecting authored index ranges and keeps independent caster visibility',()=>{
 const root=new T.Group(),material=new T.MeshStandardMaterial();material.name='Steel';
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute([-.6,0,0,-.4,0,0,-.5,.2,0,.4,0,0,.6,0,0,.5,.2,0],3));
 geo.setIndex([0,1,2,3,4,5]);
 geo.userData.clusterStep=3;
 geo.userData.clusterBounds=[-.6,0,0,-.4,.2,0,.4,0,0,.6,.2,0].map(v=>Math.round(v*32767));
 for(const x of [0,-100,100]){
  const mesh=new T.Mesh(geo,material);mesh.position.x=x;root.add(mesh);
 }
 root.updateMatrixWorld(true);
 const [batch]=batchCircuit(root),cam=new T.OrthographicCamera(-.2,.2,.5,-.5,.1,10);
 cam.position.set(-.5,0,2);cam.updateMatrixWorld();
 const renderer={} as T.WebGLRenderer,scene=new T.Scene(),group={} as T.Group;
 batch.onBeforeRender(renderer,scene,cam,batch.geometry,material,group);
 expect([0,1,2].map(id=>batch.getVisibleAt(id))).toEqual([true,false,false]);
 const ranges=[{index:0,start:12,count:6,z:0}];
 batch.customSort!.call(batch,ranges,cam);
 expect(ranges.map(({start,count})=>[start,count])).toEqual([[12,3]]);
 cam.position.x=.5;cam.updateMatrixWorld();
 batch.onBeforeRender(renderer,scene,cam,batch.geometry,material,group);
 const right=[{index:0,start:12,count:6,z:0}];batch.customSort!.call(batch,right,cam);
 expect(right.map(({start,count})=>[start,count])).toEqual([[15,3]]);
 batch.onBeforeShadow(renderer,scene,cam,cam,batch.geometry,material,group);
 expect(batch.getVisibleAt(0)).toBe(false);
 batch.dispose();geo.dispose();material.dispose();
});

it('culls decoded web geometry in metres and includes the partial last cluster',()=>{
 const root=new T.Group(),material=new T.MeshStandardMaterial(),geo=new T.BufferGeometry();
 material.name='Cabinet';
 const vertices:number[]=[],indices:number[]=[];
 for(let cluster=0;cluster<5;cluster++){
  const x=cluster*10,vertex=vertices.length/3;
  vertices.push(x-.2,0,0,x+.2,0,0,x,.2,0);
  for(let triangle=0;triangle<(cluster===4?1:128);triangle++)indices.push(vertex,vertex+1,vertex+2);
 }
 geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setIndex(indices);
 for(const x of [3,103,203]){
  const source=new T.Mesh(geo,material);source.position.x=x;root.add(source);
 }
 root.updateMatrixWorld(true);
 const [batch]=batchCircuit(root,new Set()),cam=new T.OrthographicCamera(-1,1,1,-1,.1,10);
 cam.position.set(43,0,2);cam.updateMatrixWorld();
 batch.onBeforeRender({} as T.WebGLRenderer,new T.Scene(),cam,batch.geometry,material,root);
 const ranges=[{index:0,start:0,count:indices.length,z:0}];batch.customSort!.call(batch,ranges,cam);
 expect(ranges.map(({start,count})=>[start,count])).toEqual([[1536,3]]);
 batch.dispose();geo.dispose();material.dispose();
});

it('batches visible far instances in world space and restores tiles receiving shadows',()=>{
 const root=new T.Group(),geometry=new T.BoxGeometry(1,3,1),material=new T.MeshStandardMaterial();material.name='Trunk';
 const sources:T.InstancedMesh[]=[];
 for(const x of [10,200,400]){
  const tile=new T.InstancedMesh(geometry,material,2);tile.position.x=x;tile.layers.set(1);
  tile.setMatrixAt(0,new T.Matrix4());tile.setMatrixAt(1,new T.Matrix4().makeTranslation(100,0,0));
  sources.push(tile);root.add(tile);
 }
 root.updateMatrixWorld(true);
 const update=batchDistantInstances(root),batch=root.getObjectByName('Distant Trunk') as T.InstancedMesh;
 const cam=new T.OrthographicCamera(-4,4,4,-4,.1,30);cam.position.set(10,0,10);cam.layers.enable(1);cam.updateMatrixWorld();
 update(cam);
 expect(batch.count).toBe(1);
 const pose=new T.Matrix4();batch.getMatrixAt(0,pose);expect(pose.elements[12]).toBe(10);
 const firstUpload=batch.instanceMatrix.version;update(cam);expect(batch.instanceMatrix.version).toBe(firstUpload);
 sources[0].receiveShadow=true;update(cam);expect(batch.visible).toBe(false);expect(sources[0].layers.mask).toBe(2);
 update(null);expect(sources.every(tile=>tile.layers.mask===2)).toBe(true);
 for(const tile of [...sources,batch])tile.dispose();geometry.dispose();material.dispose();
});

it('prunes only a manually selected, fully batched level and restores its original for shadows',()=>{
 const root=new T.Group(),geometry=new T.BoxGeometry(),paint=new T.MeshStandardMaterial();paint.name='Spectator0';
 const rows=[-1,0,1].map(x=>{
  const lod=new T.LOD(),near=new T.Group(),far=new T.InstancedMesh(geometry,paint,1);
  const fan=new T.InstancedMesh(geometry,paint,1);
  near.add(fan,new T.Mesh(geometry,paint));near.visible=false;
  lod.position.x=x;lod.addLevel(near,0);lod.addLevel(far,5,.1);lod.autoUpdate=false;root.add(lod);
  return {lod,near,fan,far};
 });
 root.updateMatrixWorld(true);
 const update=batchDistantInstances(root,true),batch=root.getObjectByName('Distant Spectator0') as T.InstancedMesh;
 const camera=new T.OrthographicCamera(-4,4,4,-4,.1,30);camera.position.z=10;camera.updateMatrixWorld();
 const {lod,near,far}=rows[0];
 update(camera);
 expect(batch.count).toBe(3);expect(lod.visible).toBe(false);expect(far.visible).toBe(true);
 far.castShadow=true;update(camera);
 expect(lod.visible).toBe(true);expect(far.layers.mask).toBe(1);expect(batch.count).toBe(2);
 far.castShadow=false;far.visible=false;near.visible=true;update(camera);
 expect(lod.visible).toBe(true);expect(batch.count).toBe(3);
 rows[1].lod.autoUpdate=true;rows[1].lod.visible=true;update(camera);
 expect(rows[1].lod.visible).toBe(true);
 update(null);
 expect(rows.every(r=>r.lod.visible&&r.far.layers.mask===1&&r.fan.layers.mask===1)).toBe(true);
 for(const row of rows){row.fan.dispose();row.far.dispose();}
 batch.dispose();geometry.dispose();paint.dispose();
});

it('merges rigid body sections only when their UV storage agrees',()=>{
 const root=new T.Group(),chassis=new T.Group(),material=new T.MeshStandardMaterial();
 chassis.name='Chassis';root.add(chassis);
 const parts=[0,1,2,3].map(i=>{
  const geometry=new T.BoxGeometry(),uv=geometry.getAttribute('uv');
  if(i<2)geometry.setAttribute('uv',new T.Uint16BufferAttribute(uv.array.map(x=>x*65535),2,true));
  const mesh=new T.Mesh(geometry,material);chassis.add(mesh);return mesh;
 });
 root.updateMatrixWorld(true);
 const switchPose=rigidCarParts(root,new Set());switchPose(false);
 expect(parts.every(part=>!part.visible)).toBe(true);
 const batches=root.children.filter((node):node is T.Mesh=>node instanceof T.Mesh);
 expect(batches).toHaveLength(2);
 expect(new Set(batches.map(o=>o.geometry.getAttribute('uv').array.constructor))).toEqual(new Set([Float32Array,Uint16Array]));
 switchPose(true);expect(parts.every(part=>part.visible)).toBe(true);
 batches.forEach(o=>o.geometry.dispose());parts.forEach(o=>o.geometry.dispose());material.dispose();
});


it.each([false,true])('uses the compact chassis depth mesh and restores its topology after damage (reduced %s)',reduced=>{
 const root=new T.Group(),chassis=new T.Group(),owned=new Set<T.BufferGeometry>();
 chassis.name='Chassis';root.add(chassis);
 const material=new T.MeshBasicMaterial(),geometry=new T.SphereGeometry(.45,96,64);
 const panel=new T.Mesh(geometry,material);panel.castShadow=true;chassis.add(panel);root.updateMatrixWorld(true);
 const select=rigidCarParts(root,new Set([panel]),owned,reduced?index=>index.slice(0,12):undefined);
 const shadow=root.getObjectByName('Rigid car shadow') as T.Mesh;
 select(false);const original=shadow.geometry;
 select(false,true);
 if(reduced)expect(shadow.geometry.drawRange.count).toBe(12);
 expect(shadow.geometry.index!.count).toBeLessThan(original.index!.count);
 expect(shadow.geometry.boundingSphere!.radius).toBeCloseTo(.45,2);
 const compact=shadow.geometry,position=geometry.getAttribute('position');
 const before=compact.getAttribute('position').getY(0);
 for(let i=0;i<position.count;i++)position.setY(i,position.getY(i)+.12);
 position.needsUpdate=true;
 const sourceIndex=geometry.index!,restIndex=sourceIndex.array.slice(),restCompact=compact.index!.array.slice();
 for(let i=0;i<sourceIndex.count;i+=3)sourceIndex.setX(i+1,sourceIndex.getX(i));
 sourceIndex.needsUpdate=true;root.updateMatrixWorld(true);
 expect(compact.getAttribute('position').getY(0)).toBeCloseTo(before+.12);
 if(reduced)expect(compact.drawRange.count).toBe(compact.index!.count);
 expect(compact.index!.getX(1)).toBe(compact.index!.getX(0));
 sourceIndex.array.set(restIndex);sourceIndex.needsUpdate=true;root.updateMatrixWorld(true);
 expect(compact.index!.array).toEqual(restCompact);
 select(false);expect(shadow.geometry).toBe(original);
 for(const g of owned)g.dispose();geometry.dispose();material.dispose();(shadow.material as T.Material).dispose();
});

it('updates the combined shadow when pit repairs restore a panel or a detached triangle',()=>{
 const root=new T.Group(),chassis=new T.Group();
 chassis.name='Chassis';root.add(chassis);
 const panel=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());
 panel.castShadow=true;chassis.add(panel);root.updateMatrixWorld(true);
 const select=rigidCarParts(root,new Set([panel]));select(false);
 const shadow=root.getObjectByName('Rigid car shadow') as T.Mesh;
 const source=panel.geometry.getAttribute('position');
 source.setY(0,.31);source.needsUpdate=true;
 panel.geometry.index!.setX(1,0);panel.geometry.index!.needsUpdate=true;
 root.updateMatrixWorld(true);
 expect(shadow.visible).toBe(true);
 expect(panel.castShadow).toBe(false);
 expect(shadow.geometry.getAttribute('position').getY(0)).toBeCloseTo(.31);
 expect(shadow.geometry.index!.getX(1)).toBe(0);
 panel.geometry.dispose();panel.material.dispose();shadow.geometry.dispose();(shadow.material as T.Material).dispose();
});

it('keeps each distant engineer’s team colour when the visible stations change',()=>{
 const root=new T.Group(),geometry=new T.BoxGeometry(),material=new T.MeshStandardMaterial();
 material.name='PitWallEngineer';
 const kits=[0xaf1828,0x008781,0x144abb].map(rgb=>new T.Color(rgb));
 kits.forEach((color,index)=>{
  const station=new T.InstancedMesh(geometry,material,1);
  station.name='operator_far';station.position.x=index*20;
  station.setMatrixAt(0,new T.Matrix4());station.setColorAt(0,color);root.add(station);
 });
 root.updateMatrixWorld(true);
 const update=batchDistantInstances(root),batch=root.getObjectByName('Distant PitWallEngineer') as T.InstancedMesh;
 const camera=new T.OrthographicCamera(-3,3,3,-3,.1,30),actual=new T.Color();
 for(const index of [0,2,1]){
  camera.position.set(20*index,0,10);camera.updateMatrixWorld();update(camera);
  expect(batch.count).toBe(1);batch.getColorAt(0,actual);
  expect(actual.getHex()).toBe(kits[index].getHex());
 }
 root.traverse(o=>{if(o instanceof T.InstancedMesh)o.dispose();});
 geometry.dispose();material.dispose();
});
