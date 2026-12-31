import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {FloatType} from 'three';
import {EXRLoader} from 'three/addons/loaders/EXRLoader.js';
import sharp from 'sharp';

// Reconstruct four canopy envelopes from Bloodshot's overhead depth passes.
// Each vertex uses the upper fifth of the visible branches in its footprint.
// This rejects both background samples and holes between individual leaves.
export async function packCrowns(dir){
 const divisions=10,stride=divisions+1;
 const cut=[.54,.74,.81,.32],heights=Array.from({length:stride*stride},()=>[]);
 for(let species=0;species<4;species++){
  const bytes=await readFile(join(dir,'f'+(species+8)+'_depth.exr'));
  const {data,width,height}=new EXRLoader().setDataType(FloatType)
   .parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const groups=heights.map(()=>[]);
  const grid=t=>Math.round(((t-.5)/cut[species]+.5)*divisions);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const d=data[((height-1-y)*width+x)*4];
   // The tree cameras stand 160 m above a 10.7 m aim point.
   if(d<146||d>170.7)continue;
   const i=grid((x+.5)/width),j=grid((y+.5)/height);
   if(i<0||i>divisions||j<0||j>divisions)continue;
   groups[j*stride+i].push(d);
  }
  const levels=groups.map(values=>{
   if(values.length<7)return null;
   values.sort((a,b)=>a-b);
   return Math.round(Math.min(1.09,(170.7-values[Math.floor(values.length*.20)])/20.85)*1000);
  });
  const occupied=levels.flatMap((h,i)=>h===null?[]:[i]);
  assert.ok(occupied.length>32,'No canopy in depth pass '+species);
  // Extend the neighbouring height to transparent outer texels, preventing
  // an artificial vertical edge where the tree silhouette crosses a cell.
  const distance=(a,b)=>(a%stride-b%stride)**2+(Math.floor(a/stride)-Math.floor(b/stride))**2;
  levels.forEach((h,i)=>{
   const nearest=h===null?occupied.reduce((a,b)=>distance(i,a)<distance(i,b)?a:b):i;
   heights[i].push(levels[nearest]);
  });
 }
 return JSON.stringify({divisions,cut,heights})+'\n';
}

// Match Bloodshot's antialiased EXR coverage to the beauty pass, including
// subpixel twigs. The three projections share a fixed, metre-scaled frame.
export async function packWoodland(dir){
 const size=512,atlas=Buffer.alloc(4*size*3*size*4);
 for(let index=0;index<12;index++){
  const base=join(dir,'f'+index);
  const bytes=await readFile(base+'_matte.exr');
  const {data,width,height}=new EXRLoader().setDataType(FloatType)
   .parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const pixels=await sharp(base+'.png').ensureAlpha().raw().toBuffer();
  assert.equal(pixels.length,width*height*4);
  assert.equal(data.length,pixels.length);
  let coverage=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const i=(y*width+x)*4,alpha=data[((height-1-y)*width+x)*4];
   coverage+=alpha;
   pixels[i+3]=Math.round(255*alpha);
   if(alpha>0&&alpha<1)for(let c=0;c<3;c++)pixels[i+c]=Math.min(255,pixels[i+c]*alpha**(-.45));
  }
  assert.ok(coverage>.015*width*height,'Empty matte for frame '+index);
  const tile=await sharp(pixels,{raw:{width,height,channels:4}}).resize(size,size).raw().toBuffer();
  for(let y=0;y<size;y++){
   const offset=((Math.floor(index/4)*size+y)*4*size+index%4*size)*4;
   tile.copy(atlas,offset,y*size*4,(y+1)*size*4);
  }
 }
 return sharp(atlas,{raw:{width:size*4,height:size*3,channels:4}})
  .webp({quality:92,alphaQuality:80,effort:5}).toBuffer();
}
