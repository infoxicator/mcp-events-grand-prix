// Flatten Bloodshot's part transforms once, offline. One indexed primitive per
// casting keeps repeated buildings and their many finishes to one instanced draw.
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Box3,Matrix3,Vector3} from 'three';
import assert from 'node:assert/strict';

const byte=x=>Math.round(Math.max(0,Math.min(1,x))*255);
function surface(name,material,count){
  if((name==='portal'||name==='tribuna')&&count===6)return 1; // printed panel
  if(name==='beacon'&&count===6)return 2;
  if(name==='flag'&&count===192)return 3;
  if(name==='blade'&&count===192)return 4;
  if(material.metalness>.74&&material.roughness<.2)return 5; // curtain wall
  if((name==='hauler'||name==='estate')&&Math.abs(material.metalness-.36)<.002)return 6; // vehicle paint
  return 0;
}

export async function pack(parts,revision){
  const chunks=[];
  const doc={asset:{version:'2.0',generator:'Bloodshot',extras:{revision}},
    scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],buffers:[{byteLength:0}],bufferViews:[],accessors:[]};
  function stream(array,type,componentType,options={}){
    const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength);
    const byteOffset=doc.buffers[0].byteLength,padding=(4-bytes.length%4)%4;
    chunks.push(bytes,Buffer.alloc(padding));
    doc.buffers[0].byteLength+=bytes.length+padding;
    const bufferView=doc.bufferViews.push({buffer:0,byteLength:bytes.length,byteOffset,target:type==='SCALAR'?34963:34962})-1;
    const count=array.length/(type==='SCALAR'?1:Number(type.at(-1)));
    return doc.accessors.push({bufferView,type,componentType,count,...options})-1;
  }
  for(const [name,bytes] of parts){
    const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
    assert.equal(gltf.asset.generator,'bloodshot');
    const position=[],normal=[],uv=[],color=[],finish=[],indices=[];
    const p=new Vector3(),n=new Vector3(),bounds=new Box3(),nm=new Matrix3();
    gltf.scene.updateMatrixWorld();
    gltf.scene.traverse(mesh=>{
      if(!mesh.isMesh)return;
      const {geometry:g,material:m,matrixWorld:world}=mesh;
      const {position:pos,normal:norm,uv:tex}=g.attributes;
      const offset=position.length/3;
      const kind=surface(name,m,g.index.count);
      assert.ok(world.determinant()>0,'Mirrored or collapsed casting in '+name);
      nm.getNormalMatrix(world);
      const gain=m.emissive.r+m.emissive.g+m.emissive.b>0?m.emissiveIntensity:0;
      for(let i=0;i<pos.count;i++){
        p.fromBufferAttribute(pos,i).applyMatrix4(world);
        n.fromBufferAttribute(norm,i).applyNormalMatrix(nm);
        assert.ok(Number.isFinite(p.lengthSq())&&n.lengthSq()>.99);
        bounds.expandByPoint(p);
        position.push(p.x,p.y,p.z);
        normal.push(n.x,n.y,n.z);
        uv.push(tex.getX(i),tex.getY(i));
        color.push(m.color.r,m.color.g,m.color.b);
        finish.push(byte(m.roughness),byte(m.metalness),byte(gain/8),kind);
      }
      for(let i=0;i<g.index.count;i++)indices.push(offset+g.index.getX(i));
    });
    assert.ok(indices.length&&position.length<65536*3);
    const expectedKind={portal:1,tribuna:1,beacon:2,flag:3,blade:4,hauler:6,estate:6}[name];
    if(expectedKind)assert.ok(finish.some((n,i)=>i%4===3&&n===expectedKind),'Missing surface in '+name);
    const attributes={
      POSITION:stream(new Float32Array(position),'VEC3',5126,{min:bounds.min.toArray().map(Math.fround),max:bounds.max.toArray().map(Math.fround)}),
      NORMAL:stream(new Float32Array(normal),'VEC3',5126),
      TEXCOORD_0:stream(new Float32Array(uv),'VEC2',5126),
      COLOR_0:stream(new Float32Array(color),'VEC3',5126),
      _SURFACE:stream(new Uint8Array(finish),'VEC4',5121,{normalized:true}),
    };
    const mesh=doc.meshes.push({name,primitives:[{attributes,indices:stream(new Uint16Array(indices),'SCALAR',5123)}]})-1;
    doc.scenes[0].nodes.push(doc.nodes.push({name,mesh})-1);
  }
  const json=Buffer.from(JSON.stringify(doc)),padded=(json.length+3)&~3,bin=Buffer.concat(chunks);
  const header=Buffer.alloc(28+padded,32);
  header.write('glTF');
  header.writeUInt32LE(2,4);
  header.writeUInt32LE(header.length+bin.length,8);
  header.writeUInt32LE(padded,12);
  header.write('JSON',16);
  json.copy(header,20);
  header.writeUInt32LE(bin.length,20+padded);
  header.write('BIN\0',24+padded);
  return Buffer.concat([header,bin]);
}
