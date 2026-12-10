import {describe,it,expect} from 'vitest';
import {readFileSync,statSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {packCircuitAtlases} from '../scripts/circuit-atlases';
import {getTrack} from '../src/race/track';
import {circuitHeight} from '../src/race/elevation';
for(const id of ['monza','las-vegas','silverstone','spa-francorchamps'] as const)describe(id+' Blender circuit',()=>{
 it('preserves GPU instances in the decoder-free MCP asset with millimetre-scale quantization',()=>{
  const bytes=gunzipSync(readFileSync(new URL(`../src/race/assets/circuits/${id}-mcp.glb.gz`,import.meta.url))),g=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);expect(g.extensionsRequired??[]).not.toContain('KHR_draco_mesh_compression');expect(g.extensionsUsed).toContain('EXT_mesh_gpu_instancing');
  const poses=g.meshes.filter((m:any,i:number)=>m.name.startsWith('Grandstand pose')&&g.nodes.some((n:any)=>n.mesh===i&&n.extensions?.EXT_mesh_gpu_instancing));
  expect(poses).toHaveLength(12);
  if(id!=='las-vegas'){
   const bays=g.nodes.filter((n:any)=>n.mesh!==undefined&&g.meshes[n.mesh].name.startsWith('Grandstand bay'));
   expect(bays.length).toBeGreaterThan(3);
   let bayCount=0;
   for(const bay of bays){
    const material=g.materials[g.meshes[bay.mesh].primitives[0].material].name;
    expect(g.nodes.some((n:any)=>n.name==='LOD_'+material)).toBe(true);
    bayCount+=g.accessors[bay.extensions.EXT_mesh_gpu_instancing.attributes.TRANSLATION].count;
   }
   expect(bayCount).toBeGreaterThan(100);
  }
  const operatorTriangles=(name:string)=>{
   const node=g.nodes.find((n:{name:string})=>n.name===name);
   return g.meshes[node.mesh].primitives.reduce((n:number,p:{indices:number})=>n+g.accessors[p.indices].count/3,0);
  };
  expect(operatorTriangles('LOD_DistantPitWallEngineer')).toBeLessThan(operatorTriangles('LOD_PitWallEngineer')*.35);
  const stands=g.nodes.filter((n:any)=>n.mesh!==undefined&&g.meshes[n.mesh].name.startsWith('Pit wall engineer'));
  expect(stands).toHaveLength(4);
  for(const stand of stands){
   const translation=stand.extensions.EXT_mesh_gpu_instancing.attributes.TRANSLATION;
   expect(g.accessors[translation].count).toBe(11);
  }
  for(const name of ['FinishUniform','MarshalUniform','PitCrewUniform']){
   const parts=g.meshes.flatMap((mesh:any)=>mesh.primitives.filter((p:any)=>g.materials[p.material].name===name));
   expect(parts.length).toBeGreaterThan(0);
   for(const part of parts){
    expect(part.attributes.TEXCOORD_0).toBeDefined();
    expect(part.attributes.COLOR_0).toBeDefined();
    expect(part.attributes.TEXCOORD_1).toBeDefined();
    expect(g.materials[part.material].pbrMetallicRoughness.baseColorTexture.texCoord).toBe(1);
    const a=g.accessors[part.attributes.COLOR_0],v=g.bufferViews[a.bufferView];
    const bin=28+bytes.readUInt32LE(12);
    expect(new Set(bytes.subarray(bin+v.byteOffset,bin+v.byteOffset+v.byteLength)).size).toBeGreaterThan(8);
    // Arm and head pivots operate on local positions in metres.
    expect(g.accessors[part.attributes.POSITION].componentType).toBe(5126);
   }
  }
  const instances=g.nodes.filter((n:any)=>n.extensions?.EXT_mesh_gpu_instancing);expect(instances.length).toBeGreaterThan(4);
  expect(instances.reduce((sum:number,n:any)=>sum+g.accessors[Object.values(n.extensions.EXT_mesh_gpu_instancing.attributes)[0] as number].count,0)).toBeGreaterThan(1000);
  for(const n of g.nodes.filter((n:any)=>n.mesh!==undefined&&n.scale&&n.name?.includes('_')&&!n.extensions?.EXT_mesh_gpu_instancing)){if(n.scale[0]===n.scale[1]&&n.scale[1]===n.scale[2])expect(2*n.scale[0]/65534).toBeLessThan(.02);}
  for(const a of g.accessors){if(a.bufferView===undefined)continue;const v=g.bufferViews[a.bufferView];expect(v.byteOffset+v.byteLength).toBeLessThanOrEqual(g.buffers[0].byteLength);if(a.componentType===5120||a.componentType===5122)expect(a.normalized).toBe(true);}
 });
 it('packs distinct board and canopy tiles without modifying geometry or other images',async()=>{
  const file=new URL(`../src/race/assets/circuits/${id}-mcp.glb.gz`,import.meta.url);
  const glb=gunzipSync(readFileSync(file)),size=glb.readUInt32LE(12);
  const doc=JSON.parse(glb.toString('utf8',20,20+size)),binary=glb.subarray(28+size);
  const original=structuredClone(doc),packed=await packCircuitAtlases(doc,binary);
  const atlasViews=new Set<number>();
  for(const pattern of [/^Brake\d+$/,...(id!=='las-vegas'?[/^Canopy\d$/]:[])]){
   const indices=doc.materials.flatMap((m:{name:string},i:number)=>pattern.test(m.name)?[i]:[]);
   const textures=indices.map((i:number)=>doc.materials[i].pbrMetallicRoughness.baseColorTexture);
   expect(textures.length).toBeGreaterThan(1);
   expect(new Set(textures.map((t:{index:number})=>t.index)).size).toBe(1);
   const offsets=textures.map((t:{extensions:{KHR_texture_transform:{offset:number[]}}})=>t.extensions.KHR_texture_transform.offset.join(','));
   expect(new Set(offsets).size).toBe(indices.length);
   for(const i of indices){
    const texture=original.materials[i].pbrMetallicRoughness.baseColorTexture.index;
    atlasViews.add(original.images[original.textures[texture].source].bufferView);
   }
  }
  expect(packed.length).toBe(doc.buffers[0].byteLength);
  for(let i=0;i<doc.bufferViews.length;i++){
   const a=original.bufferViews[i],b=doc.bufferViews[i];
   expect(b.byteOffset%4).toBe(0);
   expect(b.byteOffset+b.byteLength).toBeLessThanOrEqual(packed.length);
   if(!atlasViews.has(i))expect(packed.subarray(b.byteOffset,b.byteOffset+b.byteLength)
    .equals(binary.subarray(a.byteOffset,a.byteOffset+a.byteLength))).toBe(true);
  }
 });
 it('keeps the authoritative real path and a continuous gentle terrain profile',()=>{
  const path=JSON.parse(readFileSync(new URL(`../data/${id}-render-path.json`,import.meta.url),'utf8')),track=getTrack(id);
  expect(path.length).toBeCloseTo(track.LENGTH,5);
  for(const p of path.samples.filter((_:unknown,i:number)=>i%73===0)){const actual=track.pointAt(p.d);expect(Math.hypot(actual.x-p.x,actual.z-p.z)).toBeLessThan(.001);}
  expect(circuitHeight(id,0)).toBeCloseTo(circuitHeight(id,track.LENGTH),8);
  expect(Math.abs(circuitHeight(id,-.01)-circuitHeight(id,.01))).toBeLessThan(.002);
  for(let d=0;d<track.LENGTH;d+=10){expect(Number.isFinite(circuitHeight(id,d))).toBe(true);expect(Math.abs(circuitHeight(id,d+1)-circuitHeight(id,d))).toBeLessThan(id==='spa-francorchamps'?.16:.035);}
 });
 it('ships embedded Blender geometry with compressed chunks and key trackside materials',()=>{
  const url=new URL(`../src/race/assets/circuits/${id}.glb`,import.meta.url),b=readFileSync(url),g=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
  expect(b.toString('ascii',0,4)).toBe('glTF');expect(g.asset.generator).toContain('Blender');expect(g.extensionsRequired).toContain('KHR_draco_mesh_compression');
  expect(g.buffers.every((v:any)=>!v.uri)).toBe(true);expect(g.images.every((v:any)=>v.bufferView!==undefined)).toBe(true);
  const materials=g.materials.map((m:any)=>m.name);for(const m of ['Asphalt','Fence','Spectator0','Sign','Glass','Brake150','Brake200','GridNumber','BarrierPrint'])expect(materials).toContain(m);
  if(id==='spa-francorchamps'){
   for(const name of ['ArdennesRadar','ChaletPrint','Larch','BelgianFlagBlack','BelgianFlagYellow','BelgianFlagRed'])expect(materials).toContain(name);
   for(let i=0;i<4;i++){
    const canopy=g.materials.find((m:{name:string})=>m.name==='Canopy'+i);
    expect(canopy.alphaMode).toBe('BLEND');
    expect(canopy.pbrMetallicRoughness.baseColorTexture).toBeDefined();
    for(const level of ['LOD_Canopy','LOD_DistantCanopy'])expect(g.nodes.some((n:{name:string})=>n.name===level+i)).toBe(true);
   }
  }
  if(id==='silverstone'){
   for(const name of ['BritanniaScreen','UnionJack','Windsock','WingFascia','HeritageSign','TavernSign','BusLivery','RollerRim','RollerSpoke','RollerCabin'])expect(materials).toContain(name);
   for(let i=0;i<4;i++)expect(g.nodes.some((n:any)=>n.name==='LOD_DistantCanopy'+i)).toBe(true);
  }
  expect(materials).toContain(id!=='las-vegas'?'Canopy0':'Sphere');expect(statSync(new URL(`../src/race/assets/circuits/${id}.glb.gz`,import.meta.url)).size).toBeLessThan(7_500_000);expect(g.extensionsUsed).toContain('EXT_mesh_gpu_instancing');if(id!=='las-vegas')expect(g.nodes.some((n:any)=>n.name==='LOD_Canopy0')).toBe(true);expect(g.nodes.filter((n:any)=>n.extensions?.EXT_mesh_gpu_instancing).length).toBeGreaterThan(4);
 });
});

it('authors Monza as perforated branchlet layers with a cheaper open distant LOD',()=>{
 const b=readFileSync(new URL('../src/race/assets/circuits/monza-mcp.glb.gz',import.meta.url)),raw=gunzipSync(b),g=JSON.parse(raw.toString('utf8',20,20+raw.readUInt32LE(12)));
 const canopies=g.materials.filter((m:any)=>m.name.startsWith('Canopy'));expect(canopies).toHaveLength(4);
 expect(new Set(canopies.map((m:any)=>m.pbrMetallicRoughness.baseColorTexture.index)).size).toBe(4);
 for(const m of canopies){expect(m.alphaMode).toBe('BLEND');expect(m.pbrMetallicRoughness.baseColorTexture).toBeTruthy();}
 const near=g.nodes.find((n:any)=>n.extensions?.EXT_mesh_gpu_instancing&&n.mesh!==undefined&&g.meshes[n.mesh].primitives.some((p:any)=>g.materials[p.material].name==='Canopy0')),far=g.nodes.find((n:any)=>n.name==='LOD_Canopy0');expect(near).toBeTruthy();expect(far).toBeTruthy();
 const count=(n:any)=>g.meshes[n.mesh].primitives.reduce((sum:number,p:any)=>sum+g.accessors[p.indices].count/3,0);
 expect(count(near)).toBe(96);expect(count(far)).toBe(64);
});
