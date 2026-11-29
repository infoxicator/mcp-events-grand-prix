import * as T from 'three';

/** Periodic azimuth noise scatters cloud banks across the summer horizon. */
export function britishSky(){
 const w=768,h=256,data=new Uint8Array(w*h*4);
 function noise(x:number,y:number,period:number){
  const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j;
  const sample=(a:number,b:number)=>{const f=Math.sin((a%period)*127.1+b*311.7)*43758.5453;return f-Math.floor(f);};
  return T.MathUtils.lerp(T.MathUtils.lerp(sample(i,j),sample(i+1,j),u*u*(3-2*u)),T.MathUtils.lerp(sample(i,j+1),sample(i+1,j+1),u*u*(3-2*u)),v*v*(3-2*v));
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const altitude=(y/h-.5)*Math.PI,up=Math.max(0,Math.sin(altitude)),az=x/w;
  const field=noise(az*12,up*6,12)*.48+noise(az*36,up*17,36)*.27+noise(az*108,up*48,108)*.17+noise(az*324,up*144,324)*.08;
  const cloud=T.MathUtils.smoothstep(field+.10*Math.cos(az*2*Math.PI),.37,.67)*(1-.53*up)*T.MathUtils.smoothstep(altitude,-.04,.16);
  const horizon=Math.exp(-up*5.5),k=4*(y*w+x);
  data[k]=T.MathUtils.lerp(102+91*horizon,190+64*field,cloud);
  data[k+1]=T.MathUtils.lerp(151+56*horizon,198+59*field,cloud);
  data[k+2]=T.MathUtils.lerp(191+27*horizon,205+54*field,cloud);data[k+3]=255;
 }
 const map=new T.DataTexture(data,w,h);map.colorSpace=T.SRGBColorSpace;map.mapping=T.EquirectangularReflectionMapping;
 map.minFilter=map.magFilter=T.LinearFilter;map.needsUpdate=true;return map;
}
