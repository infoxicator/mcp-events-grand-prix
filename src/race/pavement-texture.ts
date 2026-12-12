import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping} from 'three';

// One tile spans 16 m across the road and about 96 m along it. All four
// channels share a mip footprint, including at grazing camera angles.
export function pavementTexture(anisotropy:number){
 const size=512,pixels=new Uint8Array(size*size*4);
 let seed=0x71b3d;
 const smooth=(t:number)=>t*t*(3-2*t);
 function layer(channel:number,columns:number,rows:number,weight:number){
  const grid=Uint8Array.from({length:columns*rows},()=>{
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;
   return seed>>>24;
  });
  for(let y=0;y<size;y++){
   const v=y*rows/size,j=Math.floor(v),a=j*columns,b=((j+1)%rows)*columns;
   const fy=smooth(v-j);
   for(let x=0;x<size;x++){
    const u=x*columns/size,i=Math.floor(u),next=(i+1)%columns,fx=smooth(u-i);
    const top=grid[a+i]*(1-fx)+grid[a+next]*fx;
    const bottom=grid[b+i]*(1-fx)+grid[b+next]*fx;
    pixels[(y*size+x)*4+channel]+=weight*(top*(1-fy)+bottom*fy);
   }
  }
 }
 layer(0,6,4,1); // binder
 layer(1,41,20,.65);layer(1,119,76,.35); // aggregate
 layer(2,7,12,1); // low spots holding water
 layer(3,240,19,.64);layer(3,82,8,.36); // longitudinal scrub
 const texture=new DataTexture(pixels,size,size);
 texture.wrapS=texture.wrapT=RepeatWrapping;
 texture.minFilter=LinearMipmapLinearFilter;texture.magFilter=LinearFilter;
 texture.generateMipmaps=true;texture.anisotropy=Math.min(4,anisotropy);
 texture.needsUpdate=true;
 return texture;
}
