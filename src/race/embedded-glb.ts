import {cleanModel,rubberImage,neutralImage} from './clean-model';
import {unbranded} from './branding';
import {MeshResources} from './mesh-resources';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DataTexture,Texture,TextureLoader} from 'three';
/** Decode data URIs without fetch(data:), which may be blocked by the host CSP. */
export async function assetBytes(url:string,signal?:AbortSignal):Promise<ArrayBuffer>{
 signal?.throwIfAborted();
 if(!url.startsWith('data:'))return fetch(url,{signal}).then(r=>{if(!r.ok)throw new Error(`Asset ${r.status}`);return r.arrayBuffer();});
 const raw=atob(url.slice(url.indexOf(',')+1)),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes.buffer;
}
// Normal web servers may serve a precompressed asset with Content-Encoding.
export async function gzipBytes(url:string,signal?:AbortSignal){
 const bytes=await assetBytes(url,signal);
 signal?.throwIfAborted();
 const signature=new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
 if(signature[0]!==0x1f||signature[1]!==0x8b)return bytes;
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'),{signal})).arrayBuffer();
}
function base64(bytes:Uint8Array){const parts:string[]=[];for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));return btoa(parts.join(''));}
async function decodeBufferImage(bufferView:ArrayBuffer,mime:string,fallbackLoader:TextureLoader):Promise<Texture>{
 // Decode directly from the in-memory Blob on a worker thread via createImageBitmap,
 // avoiding both blob: URL fetches (blocked by strict MCP CSP) and 25 MB GLB duplication.
 if(typeof createImageBitmap==='function'){
  try{
   const bitmap=await createImageBitmap(new Blob([bufferView],{type:mime}),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
   const texture=new Texture(bitmap);
   texture.needsUpdate=true;
   return texture;
  }catch{/* fall back to data: URI Image below */}
 }
 const uri=`data:${mime};base64,${base64(new Uint8Array(bufferView))}`;
 return new Promise<Texture>((resolve,reject)=>fallbackLoader.load(uri,resolve,undefined,reject));
}
export function modelLoader(){
 const loader=new GLTFLoader();
 if(unbranded)loader.register(parser=>{
  cleanModel(parser.json);
  return {name:'CleanRaceSurfaces',loadTexture(index){
   const image=parser.json.images?.[parser.json.textures[index].source];
   if(image?.uri!==neutralImage&&image?.uri!==rubberImage)return null;
   // Avoid fetching even a data URI inside a CSP-restricted widget.
   const rgba=image.uri===rubberImage?[28,29,32,255]:[135,148,155,255];
   const texture=new DataTexture(new Uint8Array(rgba),1,1);
   texture.needsUpdate=true;
   return Promise.resolve(texture);
  }};
 });
 return loader;
}
export async function embeddedGLB(url:string,gzip=false,signal?:AbortSignal){
 const bytes=await (gzip?gzipBytes(url,signal):assetBytes(url,signal));
 signal?.throwIfAborted();
 const decoded=new MeshResources();
 const embedded=import.meta.env.MCP_APP==='true';
 let failed=false;
 const loader=modelLoader();
 if(embedded)loader.register(parser=>{
  const fallbackLoader=new TextureLoader(parser.options.manager);
  const p=parser as unknown as {
   json:{images?:Array<{bufferView?:number;mimeType?:string;uri?:string;extras?:Record<string,unknown>}>};
   sourceCache:Record<number,Promise<Texture>|undefined>;
   getDependency:(type:string,index:number)=>Promise<ArrayBuffer>;
   loadImageSource:(sourceIndex:number,texLoader:unknown)=>Promise<Texture>;
  };
  const originalLoad=p.loadImageSource.bind(parser);
  p.loadImageSource=(sourceIndex:number,texLoader:unknown)=>{
   const sourceDef=p.json.images?.[sourceIndex];
   if(sourceDef?.bufferView===undefined)return originalLoad(sourceIndex,texLoader);
   const cached=p.sourceCache[sourceIndex];
   if(cached!==undefined)return cached.then(t=>t.clone());
   const mime=sourceDef.mimeType||'image/png';
   const promise=p.getDependency('bufferView',sourceDef.bufferView).then(async bufferView=>{
    const texture=await decodeBufferImage(bufferView,mime,fallbackLoader);
    decoded.textures.add(texture);
    if(failed){decoded.dispose();throw Error('GLB parse failed');}
    if(sourceDef.extras)Object.assign(texture.userData,sourceDef.extras);
    texture.userData.mimeType=mime;
    return texture;
   });
   p.sourceCache[sourceIndex]=promise;
   return promise;
  };
  return {name:'EmbeddedImages'};
 });
 try{
  const gltf=await loader.parseAsync(bytes,'');
  if(!embedded&&!signal?.aborted)return gltf;
  // Texture clones can share one bitmap. Keep every source used by any scene.
  const retained=new MeshResources();
  for(const scene of gltf.scenes)retained.collect(scene);
  decoded.dispose(retained);
  if(signal?.aborted){retained.dispose();signal.throwIfAborted();}
  return gltf;
 }catch(error){failed=true;decoded.dispose();throw error;}
}
