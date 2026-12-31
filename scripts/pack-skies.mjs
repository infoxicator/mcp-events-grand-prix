// Pack the upper hemisphere of each local Poly Haven RGBE into a small GPU
// texture. Using a cubic transfer, 0.5 represents unit linear radiance and 1
// represents 8. The shader decodes before lighting and display tone mapping.
// Usage: node scripts/pack-skies.mjs path/to/4k/hdrs (see ATTRIBUTION.md).
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {FloatType} from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import sharp from 'sharp';

const path=process.argv[2];
if(!path)throw Error('Pass the directory containing the 4K HDR panoramas');
for(const [source,target,size] of [
 ['evening_road_01','monza-afternoon',4096],
 ['kloppenheim_03','spa-clouds',4096],
 ['kloppenheim_07','strip-night',3072],
 ['overcast_soil','storm-front',3072],
]){
 const bytes=await readFile(join(path,source+'_puresky_4k.hdr'));
 const {width,height,data}=new HDRLoader().setDataType(FloatType)
  .parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
 if(width!==4096||height!==2048)throw Error('Expected 4K equirectangular HDR');
 const pixels=Buffer.alloc(width*height/2*3);
 for(let i=0;i<width*height/2;i++)for(let c=0;c<3;c++)
  pixels[i*3+c]=Math.round(Math.min(255,127.5*Math.cbrt(data[i*4+c])));
 const texture=await sharp(pixels,{raw:{width,height:height/2,channels:3}}).resize(size).webp({quality:91,effort:5}).toBuffer();
 await writeFile(new URL('../src/race/assets/circuits/'+target+'.webp',import.meta.url),texture);
 console.log(target,texture.length,'bytes');
}
