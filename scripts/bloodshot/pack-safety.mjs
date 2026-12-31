// Assemble the Bloodshot conversion with the game's existing road car.
// Print the wrap against the actual paint surface once, not in a runtime pass.
import assert from 'node:assert/strict';
import {Box3,Matrix3,Raycaster,Vector3} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptSimplifier} from 'meshoptimizer';
import {glbWriter} from './pack.mjs';

function parse(bytes){
 return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}
const scaleUnit=(x,unit)=>Math.round(Math.min(1,Math.max(-1,x))*unit);
const byte=x=>scaleUnit(x,255);
const signed=x=>scaleUnit(x,127);
function batch(material,coloured=false){
 return {material,coloured,position:[],normal:[],ink:[],indices:[]};
}
function vertex(group,p,n,c){
 assert.ok(Number.isFinite(p.lengthSq())&&n.lengthSq()>.98);
 const index=group.position.length/3;
 group.position.push(p.x,p.y,p.z);
 group.normal.push(signed(n.x),signed(n.y),signed(n.z),0);
 if(group.coloured)group.ink.push(byte(c.r),byte(c.g),byte(c.b),0);
 return index;
}
function append(group,mesh,wheel=false){
 const {geometry:g,matrixWorld:m,material}=mesh;
 const normalMatrix=new Matrix3().getNormalMatrix(m),p=new Vector3(),n=new Vector3(),remap=new Map();
 const {position,normal}=g.attributes;
 function index(i){
  if(remap.has(i))return remap.get(i);
  p.fromBufferAttribute(position,i).applyMatrix4(m);
  if(wheel)p.sub(wheel);
  n.fromBufferAttribute(normal,i).applyNormalMatrix(normalMatrix);
  const slot=vertex(group,p,n,material.color);
  remap.set(i,slot);return slot;
 }
 const oldBar=material.name==='Optical covers'||material.name==='Satin carbon';
 const bonnet=mesh.name==='Machined_alloy';
 let removed=0;
 for(let i=0;i<g.index.count;i+=3){
  const a=g.index.getX(i),b=g.index.getX(i+1),c=g.index.getX(i+2);
  // The original lightbar and its dome sit on a separate island.
  if(oldBar&&p.fromBufferAttribute(position,a).applyMatrix4(m).y>1.30)continue;
  // De-badge the road shell before batching it with the new GT trim.
  // The racing and unbranded cars can now keep all the mirrors and bezels.
  if(bonnet){
   p.fromBufferAttribute(position,a).applyMatrix4(m);
   if(Math.abs(p.x)<.125&&p.z>2.20&&p.y>.608&&p.y<.635){removed++;continue;}
  }
  group.indices.push(index(a),index(b),index(c));
 }
 if(bonnet)assert.equal(removed,32,'Expected the two halves of the original bonnet badge');
}

function wrap(group,panel,body){
 const pose=panel.matrixWorld,origin=new Vector3().setFromMatrixPosition(pose);
 const u=new Vector3().setFromMatrixColumn(pose,0),v=new Vector3().setFromMatrixColumn(pose,1);
 const normal=new Vector3().crossVectors(u,v).normalize();
 if(normal.dot(origin)<0)normal.negate();
 const caster=new Raycaster(),ink=panel.material.color;
 caster.ray.direction.copy(normal).negate();
 // Follow the sharply curved nose more closely than the long straight sills.
 const granularity=Math.abs(normal.z)>.5?.018:.043;
 const forward=new Vector3().crossVectors(u,v).dot(normal)>0;
 const nx=Math.max(1,Math.ceil(u.length()/granularity)),ny=Math.max(1,Math.ceil(v.length()/granularity));
 const lift=.0034+.003*Math.round((panel.material.roughness-.22)/.05);
 for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++){
  caster.ray.origin.copy(origin).addScaledVector(u,i/nx-.5).addScaledVector(v,j/ny-.5);
  const hit=caster.intersectObject(body,false)[0];
  assert.ok(hit,'Vinyl misses body at '+caster.ray.origin.toArray().join(', '));
  const n=hit.normal.normalize();
  const a=vertex(group,hit.point.addScaledVector(n,lift),n,ink);
  if(i&&j){
   const b=a-1,c=a-nx-2,d=a-nx-1;
   if(forward)group.indices.push(c,d,a,c,a,b);
   else group.indices.push(c,a,d,c,b,a);
  }
 }
}

// Remove submillimetre tessellation while retaining panel seams, hard
// edges, rim centres and changes of vinyl colour. No runtime decoder.
function simplify(group,limit){
 const {position,normal,ink,indices,material}=group;
 if(indices.length<2500)return group;
 const n=position.length/3,attributes=new Float32Array(n*6);
 for(let i=0;i<n;i++)for(let k=0;k<3;k++){
  attributes[6*i+k]=normal[4*i+k]/127;
  attributes[6*i+3+k]=ink.length?ink[4*i+k]/255:0;
 }
 const [faces]=MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(indices),new Float32Array(position),3,
  attributes,6,[.005,.005,.005,.025,.025,.025],null,Math.floor(indices.length*.17)*3,limit,['ErrorAbsolute','LockBorder']);
 const [map,count]=MeshoptSimplifier.compactMesh(faces);
 const compact=(array,stride)=>{
  if(!array.length)return array;
  const out=new Array(count*stride);
  for(let i=0;i<n;i++)if(map[i]!==0xffffffff)for(let k=0;k<stride;k++)out[map[i]*stride+k]=array[i*stride+k];
  return out;
 };
 return {material,position:compact(position,3),normal:compact(normal,4),ink:compact(ink,4),indices:faces};
}
function primitive(stream,part,scale){
 const {position,normal,indices,ink,material}=simplify(part,scale<1?.00044:.00078);
 assert.ok(position.length>0&&position.length/3<65536);
 const bounds=new Box3(),p=new Vector3(),positions=new Int16Array(position.length/3*4);
 for(let i=0;i<position.length/3;i++){
  p.fromArray(position,i*3).divideScalar(scale);
  assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<=1.00001);
  p.set(scaleUnit(p.x,32767),scaleUnit(p.y,32767),scaleUnit(p.z,32767));
  p.toArray(positions,i*4);bounds.expandByPoint(p);
 }
 const attributes={
  POSITION:stream(positions,'VEC3',5122,{normalized:true,min:bounds.min.toArray(),max:bounds.max.toArray()},8),
  NORMAL:stream(new Int8Array(normal),'VEC3',5120,{normalized:true},4),
 };
 if(ink.length)attributes.COLOR_0=stream(new Uint8Array(ink),'VEC3',5121,{normalized:true},4);
 return {attributes,material,indices:stream(new Uint16Array(indices),'SCALAR',5123)};
}

export async function packSafety(shell,parts,revision){
 await MeshoptSimplifier.ready;
 const [base,hardware,vinyl,rim]=await Promise.all([shell,...parts].map(parse));
 for(const file of [hardware,vinyl,rim])assert.equal(file.asset.generator,'bloodshot');
 for(const file of [base,hardware,vinyl,rim])file.scene.updateMatrixWorld(true);
 const {doc,stream,finish}=glbWriter(revision);
 const source=base.parser.json;
 doc.extensionsUsed=source.extensionsUsed;
 doc.materials=[];
 function material(name,tinted=false){
  const mat=structuredClone(source.materials.find(m=>m.name===name));
  if(tinted)mat.pbrMetallicRoughness.baseColorFactor=[1,1,1,1];
  if(name==='Podium green'){
   mat.pbrMetallicRoughness.baseColorFactor=[.005,.17,.113,1];
   mat.pbrMetallicRoughness.roughnessFactor=.205;
  }
  if(name==='Amber signal'){
   mat.emissiveFactor=[1,.27,.009];
   mat.extensions.KHR_materials_emissive_strength.emissiveStrength=5.1;
  }
  return doc.materials.push(mat)-1;
 }
 const metal=material('Machined alloy',true),trim=material('Satin carbon',true),flash=material('Amber signal');
 const sets={
  Podium_green:batch(material('Podium green')),
  Satin_carbon:batch(trim,true),
  Machined_alloy:batch(metal,true),
  Safety_livery:batch(material('Fleet white',true),true),
  Smoked_glass:batch(material('Smoked glass')),
  Optical_covers:batch(material('Optical covers')),
  Daylight_signatures:batch(material('Daylight signatures')),
  Tail_ribbon:batch(material('Tail ribbon')),
  BeaconL:batch(flash),BeaconR:batch(flash),
 };
 const tyre=batch(material('Road tyre')),wheel=batch(metal,true);
 const hub=base.scene.getObjectByName('WheelFR').getWorldPosition(new Vector3());
 base.scene.traverse(mesh=>{
  if(!mesh.isMesh||mesh.name.startsWith('Beacon'))return;
  if(mesh.name.startsWith('Tyre')){
   if(mesh.parent.name==='WheelFR')append(mesh.material.name==='Road tyre'?tyre:wheel,mesh,hub);
   return;
  }
  const group=sets[mesh.name]??(mesh.material.metalness>.6?sets.Machined_alloy:sets.Safety_livery);
  append(group,mesh);
 });
 rim.scene.traverse(mesh=>{if(mesh.isMesh)append(wheel,mesh);});
 hardware.scene.traverse(mesh=>{
  if(!mesh.isMesh)return;
  const m=mesh.material;
  const lit=m.emissive.r>0;
  const part=lit&&m.emissiveIntensity>4?(mesh.matrixWorld.elements[12]<0?sets.BeaconL:sets.BeaconR):
   lit?(m.emissive.b>.8?sets.Daylight_signatures:sets.Tail_ribbon):
   m.metalness>.6?sets.Machined_alloy:sets.Satin_carbon;
  append(part,mesh);
 });
 const body=base.scene.getObjectByName('Podium_green');
 // GLTFLoader decomposes transforms into translation, rotation and scale.
 // Keep Bloodshot's original shear for italic and diagonal cuts.
 vinyl.scene.traverse(mesh=>{
  if(!mesh.isMesh)return;
  const index=vinyl.parser.associations.get(mesh).nodes;
  mesh.matrixWorld.fromArray(vinyl.parser.json.nodes[index].matrix);
  wrap(sets.Safety_livery,mesh,body);
 });
 function addNode(name,mesh,scale,translation=[0,0,0]){
  doc.scenes[0].nodes.push(doc.nodes.push({name,mesh,scale,translation})-1);
 }
 const size=2.5;
 for(const [name,group] of Object.entries(sets)){
  const mesh=doc.meshes.push({name,primitives:[primitive(stream,group,size)]})-1;
  addNode(name,mesh,[size,size,size]);
 }
 const hubRadius=.35;
 const mesh=doc.meshes.push({name:'Rolling assembly',primitives:[tyre,wheel].map(part=>primitive(stream,part,hubRadius))})-1;
 for(const name of ['WheelFL','WheelFR','WheelRL','WheelRR']){
  const station=base.scene.getObjectByName(name).getWorldPosition(new Vector3());
  addNode(name,mesh,[Math.sign(station.x)*hubRadius,hubRadius,hubRadius],station.toArray());
 }
 return finish();
}
