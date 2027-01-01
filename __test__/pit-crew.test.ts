import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {expect,it,vi} from 'vitest';
import {Group,InstancedMesh,Matrix4,Mesh,Scene,SkinnedMesh,Texture,Vector3} from 'three';
import {OBB} from 'three/addons/math/OBB.js';
import {pitCrew} from '../src/race/pit-crew';
import {pitBox,pitBoxOffset} from '../src/race/pit-service';
import {getTrack} from '../src/race/track';
import {loadCar} from './load-car';

vi.mock('../src/race/embedded-glb',()=>({
 embeddedGLB:(url:string)=>loadCar(gunzipSync(readFileSync(new URL('..'+url,import.meta.url)))),
}));

it('uses the warmed full-detail suit batch for the first embedded stop and updates its poses',async()=>{
 vi.stubEnv('MCP_APP','true');
 const ctx={setTransform(){},fillRect(){},fillText(){},beginPath(){},arc(){},fill(){}};
 vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
 const scene=new Scene(),track=getTrack('silverstone'),ink=new Texture(),camera=new Vector3();
 const crew=pitCrew(scene,track,ink);
 try{
  await crew.loaded;expect(crew.error).toBeUndefined();
  const meshes=crew.warmMeshes(true);
  expect(meshes.map(m=>m.name)).toEqual(expect.arrayContaining(['Garage fascia signs','Garage service clocks','Service suits']));
  const suits=meshes.find(m=>m.name==='Service suits') as InstancedMesh;
  expect(suits.visible).toBe(false);
  expect(suits.customDepthMaterial).toBeDefined();
  const source=await loadCar(gunzipSync(readFileSync(new URL('../src/race/assets/service-suit.glb.gz',import.meta.url))));
  const full=source.scene.getObjectByName('ServiceSuit') as SkinnedMesh;
  expect(suits.geometry.attributes.position.count).toBe(full.geometry.attributes.position.count);
  const box=pitBox(track,'Ferrari');
  const car={pit:'stopped',pitTime:.1,totalStop:2.6,distance:box,offset:pitBoxOffset(track)};
  crew.update('Ferrari',car,10,camera,'HAM');
  expect(suits).toMatchObject({visible:true,castShadow:true,receiveShadow:true});
  expect(suits.count).toBeGreaterThan(10);
  const boots=meshes.find(m=>m.name.endsWith(' pit Boot')) as InstancedMesh;
  expect(boots.count).toBe(suits.count*2);
  const poses=Array.from(suits.morphTexture!.image.data as Float32Array);
  car.pitTime=1.5;crew.update('Ferrari',car,11.4,camera,'HAM');
  expect(Array.from(suits.morphTexture!.image.data as Float32Array)).not.toEqual(poses);
  crew.update('Ferrari',undefined,12,camera);
  expect(suits.parent?.visible).toBe(false);
 }finally{crew.dispose();ink.dispose();vi.unstubAllGlobals();vi.unstubAllEnvs();}
});

it.each([
 ['monza',2.6,false],['silverstone',5.1,false],['spa-francorchamps',5.1,false],['las-vegas',2.6,false],
 ['monza',5.1,true],['spa-francorchamps',5.1,true],
] as const)('keeps the %s crew separate during %ss service and after release (rear repair %s)',async(circuit,totalStop,rear)=>{
 const ctx={setTransform(){},fillRect(){},fillText(){},beginPath(){},arc(){},fill(){}};
 vi.stubGlobal('document',{createElement:()=>({getContext:()=>ctx})});
 const scene=new Scene(),track=getTrack(circuit),camera=new Vector3(),ink=new Texture();
 const crew=pitCrew(scene,track,ink);
 try{
  await crew.loaded;
  expect(crew.error).toBeUndefined();
  const box=pitBox(track,'Ferrari');
  const car={pit:'stopped',pitTime:1.2,totalStop,distance:box,offset:pitBoxOffset(track),damage:rear?[0,0,.32,0] as [number,number,number,number]:undefined};
  crew.update('Ferrari',car,10,camera,'HAM');
  const boot=scene.getObjectsByProperty('type','Mesh').find(o=>o instanceof InstancedMesh&&o.name.endsWith(' pit Boot')&&o.count>0) as InstancedMesh;
  const group=boot.parent as Group;
  const people=group.children.filter((o):o is SkinnedMesh=>o instanceof SkinnedMesh&&o.skeleton.getBoneByName('Core')!.matrix.elements[13]>0);
  expect(people.length).toBeGreaterThan(0);
  expect(boot.count).toBe(people.length*2);
  const places=()=>people.map(p=>new Vector3().setFromMatrixPosition(p.skeleton.getBoneByName('Core')!.matrix));
  const gearBounds=(name:string,index:number)=>{
   const mesh=group.children.find(o=>o.name.endsWith(' pit '+name)) as InstancedMesh;
   if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
   const box=mesh.geometry.boundingBox!,matrix=new Matrix4();mesh.getMatrixAt(index,matrix);
   const result=new OBB().fromBox3(box).applyMatrix4(matrix);
   box.getCenter(result.center).applyMatrix4(matrix);
   return result;
  };
  function checkClearance(){
   const kit=people.map((_,i)=>({head:gearBounds('Helmet',i),gloves:[gearBounds('GloveLeft',i),gearBounds('Glove',i)],
    boots:[gearBounds('Boot',2*i),gearBounds('Boot',2*i+1)]}));
   const contacts:string[]=[];
   for(let i=0;i<kit.length;i++)for(let j=0;j<i;j++){
    const a=kit[i],b=kit[j];
    if(a.gloves.some(g=>b.head.intersectsOBB(g))||b.gloves.some(g=>a.head.intersectsOBB(g)))contacts.push('helmet/glove '+i+'/'+j);
    if(a.boots.some(x=>b.boots.some(y=>x.intersectsOBB(y))))contacts.push('boots '+i+'/'+j);
   }
   expect(contacts,`crew clearance at ${car.pit} ${car.pitTime}`).toEqual([]);
  }
  function checkBoots(){
   checkClearance();
   const matrix=new Matrix4();
   for(const i of [14,15]){
    boot.getMatrixAt(i*2,matrix);const left=new Vector3().setFromMatrixPosition(matrix);
    boot.getMatrixAt(i*2+1,matrix);const right=new Vector3().setFromMatrixPosition(matrix);
    expect(left.distanceTo(right)).toBeLessThan(.60);
   }
   for(const [i,actor] of people.entries())for(const [j,side] of [-1,1].entries()){
    const tip=new Vector3(side*.16,-.987,.02).normalize().multiplyScalar(.86);
    tip.x+=side*.097;
    tip.applyMatrix4(actor.skeleton.getBoneByName(side<0?'ShinL':'ShinR')!.matrix);
    boot.getMatrixAt(i*2+j,matrix);
    const ankle=new Vector3(0,.070,-.012).applyMatrix4(matrix);
    expect(ankle.distanceTo(tip),`boot ${i}/${j} at ${car.pitTime}`).toBeLessThan(.008);
   }
  }
  // Sample mid-transfer as the carrier passes the gun operator.
  for(let t=0;t<totalStop;t+=.025){
   car.pitTime=t;crew.update('Ferrari',car,10+t,camera,'HAM');
   checkBoots();
   const hips=places();
   for(let i=0;i<hips.length;i++)for(let j=0;j<i;j++){
    expect(hips[i].distanceTo(hips[j])).toBeGreaterThan(.50);
   }
  }
  {
   crew.update('Ferrari',car,16,camera,'HAM',20);
   expect(people.every(actor=>!actor.visible)).toBe(true);
   const gear=group.getObjectByName('Distant pit equipment') as Mesh;
   expect(gear.visible).toBe(true);
   const indices=gear.geometry.index!,slots=gear.geometry.getAttribute('toolSlot');
   function submittedSlots(){
    const result=new Set<number>();
    for(let i=0;i<gear.geometry.drawRange.count;i++)result.add(slots.getX(indices.getX(i)));
    return result;
   }
   const full=submittedSlots();
   expect(full.size).toBeGreaterThan(0);
   expect(gear.geometry.drawRange.count).toBeLessThan(indices.count);
   // The intermediate rig draws helmets and wheels individually. Returning
   // to the distant rig must restore the exact same occupied tool slots.
   crew.update('Ferrari',car,16.1,camera,'HAM',80);
   expect(submittedSlots().size).toBeLessThan(full.size);
   crew.update('Ferrari',car,16.2,camera,'HAM',20);
   expect(submittedSlots()).toEqual(full);
   expect(group.getObjectByName('Distant pit suits')).toMatchObject({visible:true,count:people.length});
  }
  car.pitTime=totalStop-.10;crew.update('Ferrari',car,16.5,camera,'HAM');
  car.pit='exit';car.distance=box+1;
  crew.update('Ferrari',car,17,camera,'HAM');
  expect(group.getObjectByName('Service suits')).toMatchObject({visible:true,count:people.length});
  checkClearance();
  const released=places();
  car.distance=box+36;
  crew.update('Ferrari',car,17.25,camera,'HAM');
  checkClearance();
  const rising=places();
  crew.update('Ferrari',undefined,18,camera,undefined,Infinity,undefined,undefined,true);
  expect(group.visible).toBe(true);
  expect(boot.count).toBe(people.length*2);
  checkBoots();
  const rearJack=group.children.find(o=>o.name.endsWith(' pit RearJackFoot')) as InstancedMesh;
  const jackMatrix=new Matrix4();rearJack.getMatrixAt(0,jackMatrix);
  expect(jackMatrix.elements[12]).toBeGreaterThan(1.3);
  const settled=places();
  for(const gunner of [0,3,6,9]){
   expect(rising[gunner].y).toBeGreaterThan(released[gunner].y);
   expect(settled[gunner].y).toBeGreaterThan(rising[gunner].y+.08);
  }
  settled.forEach((p,i)=>{
   expect(Math.hypot(p.x-released[i].x,p.z-released[i].z)).toBeLessThan(.52);
   for(let j=0;j<i;j++)expect(p.distanceTo(settled[j]),`standby ${i} and ${j}`).toBeGreaterThan(.50);
  });
  const neck=people[0].skeleton.getBoneByName('Neck')!;
  const before=neck.matrix.clone();
  crew.update('Ferrari',undefined,18.5,camera,undefined,Infinity,undefined,undefined,true);
  expect(neck.matrix.equals(before)).toBe(false);
  crew.update('Ferrari',undefined,21,camera);
  expect(group.visible).toBe(false);
 }finally{crew.dispose();ink.dispose();vi.unstubAllGlobals();}
});
