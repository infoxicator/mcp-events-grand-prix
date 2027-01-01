import * as T from 'three';
import type {CircuitId,Track} from './track';

// Printed areas share one sRGB atlas. A gutter around each island prevents
// distant mip levels from borrowing a neighbouring panel's colours.
export const printAreas={
 bridge:[16,16,2016,144],beacon:[16,192,256,816],flag:[520,192,1504,816],blade:[304,192,176,816]
} as const;
const palette={
 monza:['MONZA','#af0723','#ef1731','#00805b','#ffffff'],
 silverstone:['SILVERSTONE','#072855','#e9183c','#287cca','#ffffff'],
 'spa-francorchamps':['SPA-FRANCORCHAMPS','#102432','#e32231','#070e12','#ffce22'],
 'las-vegas':['LAS VEGAS','#260b4a','#ff237e','#0ce6ff','#ffffff']
} as const;

function nationalFlag(c:CanvasRenderingContext2D,id:CircuitId){
 const rect=(colour:string,x=0,y=0,w=1,h=1)=>{c.fillStyle=colour;c.fillRect(x,y,w,h);};
 if(id==='silverstone'){
  rect('#0a2960');
  const diagonal=(colour:string,width:number,d:number,s:number)=>{
   c.strokeStyle=colour;c.lineWidth=width;c.beginPath();
   c.moveTo(0,.5-.5*d+s);c.lineTo(1,.5+.5*d+s);c.stroke();
  };
  for(const d of [-1,1]){
   diagonal('white',.165,d,0);diagonal('#d51032',.065,d,.04*d);
  }
  rect('white',.395,0,.21,1);rect('white',0,.32,1,.36);
  rect('#d51032',.44,0,.12,1);rect('#d51032',0,.395,1,.21);
 }else if(id==='las-vegas'){
  rect('white');
  for(let i=0;i<13;i+=2)rect('#bb113a',0,i/13,1,1/13);
  rect('#1a2d5d',0,0,.4,7/13);
  c.fillStyle='white';
  for(let i=0;i<9;i++)for(let j=0;j<6-i%2;j++){
   const x=(j+.5+.5*(i%2))/15,y=(i+1)*.7/13;
   c.beginPath();
   for(let k=0;k<10;k++){
    const a=k*Math.PI/5,r=k%2?.009:.021;
    c.lineTo(x+Math.sin(a)*r*.55,y-Math.cos(a)*r);
   }
   c.fill();
  }
 }else{
  const belgian=id==='spa-francorchamps';
  rect(belgian?'#ffd329':'#ffffff');rect(belgian?'#15181d':'#008555',0,0,.334,1);rect('#e11930',.666,0,.334,1);
 }
}

export function venuePrint(id:CircuitId,anisotropy:number){
 const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1024;
 const c=canvas.getContext('2d')!;
 const [title,base,accent,secondary,ink]=palette[id];
 const night=id==='las-vegas',italian=id==='monza';
 c.fillStyle=base;c.fillRect(0,0,canvas.width,canvas.height);
 const label=(x:number,y:number,w:number,h:number)=>{
  c.save();c.font='italic 900 120px "Arial Black", Arial, sans-serif';c.textAlign='center';c.textBaseline='alphabetic';
  const metric=c.measureText(title),height=metric.actualBoundingBoxAscent||89;
  c.translate(x,y);c.scale(w/metric.width,h/height);
  c.fillStyle=ink;c.strokeStyle=ink;c.lineWidth=1.8;
  if(night){c.shadowBlur=16;c.shadowColor=accent;}
  c.strokeText(title,0,height/2);c.fillText(title,0,height/2);c.restore();
 };
 function stripes(x:number,y:number,w:number,h:number){
  c.save();c.translate(x,y);c.transform(1,0,-.38,1,0,0);
  for(let i=0;i<3;i++){
   c.fillStyle=[secondary,ink,accent][i];c.fillRect(i*w/3,0,w/3+.5,h);
  }
  c.restore();
 }
 function checker(x:number,y:number,side:number,count:number){
  c.save();c.translate(x,y);c.transform(1,0,-.32,1,0,0);
  c.fillStyle='#fff';
  for(let i=0;i<count;i++)for(let j=0;j<4;j++)if((i+j)%2===0)c.fillRect(i*side,j*side,side+.6,side+.6);
  c.restore();
 }
 const [bx,by,bw,bh]=printAreas.bridge;
 c.save();c.translate(bx,by);c.beginPath();c.rect(-8,-8,bw+16,bh+16);c.clip();
 const grad=c.createLinearGradient(0,0,bw,0);
 grad.addColorStop(0,secondary);grad.addColorStop(.25,base);grad.addColorStop(.75,base);grad.addColorStop(1,accent);
 c.fillStyle=grad;c.fillRect(-8,-8,bw+16,bh+16);
 for(const x of [0,bw]){
  c.save();c.translate(x,0);if(x)c.scale(-1,1);
  c.fillStyle='#060d21';c.globalAlpha=.44;
  for(let i=-1;i<6;i++){
   c.beginPath();c.moveTo(i*77,0);c.lineTo(i*77+47,0);c.lineTo(i*77-28,bh);c.lineTo(i*77-75,bh);c.fill();
  }
  c.globalAlpha=.86;checker(130,24,24,8);
  c.restore();
 }
 const wordWidth=italian?545:night?694:id==='silverstone'?920:1120;
 label(bw/2,bh*.5,wordWidth,94);
 for(const s of [-1,1])stripes(bw/2+s*(wordWidth*.5+116)-36,25,113,94);
 c.restore();
 for(const [x,y,w,h] of [printAreas.beacon,printAreas.blade]){
  c.save();c.translate(x,y);
  const bg=c.createLinearGradient(0,0,0,h);
  bg.addColorStop(0,accent);bg.addColorStop(.23,base);bg.addColorStop(.76,base);bg.addColorStop(1,secondary);
  c.fillStyle=bg;c.fillRect(-8,-8,w+16,h+16);
  checker(w*.21,30,w*.09,8);stripes(w*.13,h-90,w*.86,62);
  c.translate(w*.5,h*.515);c.rotate(-Math.PI*.5);
  label(0,0,h*.68,italian?w*.51:id==='spa-francorchamps'?w*.29:w*.41);
  c.restore();
 }
 const [fx,fy,fw,fh]=printAreas.flag;
 c.save();c.translate(fx,fy);c.beginPath();c.rect(-8,-8,fw+16,fh+16);c.clip();
 c.scale(fw,fh);nationalFlag(c,id);c.restore();
 const map=new T.CanvasTexture(canvas);
 map.name='Venue print • '+id;map.colorSpace=T.SRGBColorSpace;map.flipY=false;map.anisotropy=anisotropy;
 return map;
}

export function timingBridgePrint(print:T.CanvasTexture){
 const map=print.clone(),[x,y,w,h]=printAreas.bridge;
 map.offset.set(x/2048,y/1024);map.repeat.set(w/2048,h/1024);
 return map;
}

// The wall face and the bridge share the venue artwork. Project it along
// the straight so the print crosses four-metre joints without UV breaks.
export function pitWallPrint(m:T.MeshStandardMaterial,track:Track,print:T.Texture){
 const before=m.onBeforeCompile,key=m.customProgramCacheKey();
 const start=track.pointAt(-100,track.PIT_SIDE*12),t=track.tangentAt(-100);
 const axis=new T.Vector4(start.x,start.z,-track.PIT_SIDE*t.x,-track.PIT_SIDE*t.z);
 const [,base,accent,secondary,light]=palette[track.id];
 const [x,y,w,h]=printAreas.bridge;
 const side=track.night?`vMapUv.x>${(track.PIT_WALL_START/3-.1).toFixed(3)}&&vMapUv.y>=0.&&vMapUv.y<=1.`:
  'vMapUv.x> -8.05&&vMapUv.x< -6.95&&vMapUv.y>7.95&&vMapUv.y<9.05';
 m.onBeforeCompile=function(shader,renderer){
  before.call(this,shader,renderer);
  Object.assign(shader.uniforms,{
   wallPrint:{value:print},wallAxis:{value:axis},wallBase:{value:new T.Color(base)},wallStripe:{value:new T.Color(accent)},
   wallSecond:{value:new T.Color(secondary)},wallLight:{value:new T.Color(light)}
  });
  shader.fragmentShader=`
   uniform sampler2D wallPrint;
   uniform vec4 wallAxis;
   uniform vec3 wallBase,wallStripe,wallSecond,wallLight;
  `+shader.fragmentShader.replace('#include <lights_physical_fragment>',`
   #ifdef USE_MAP
    vec3 wallPoint=cameraPosition-vViewPosition*mat3(viewMatrix);
    float stationOnWall=dot(wallPoint.xz-wallAxis.xy,wallAxis.zw);
    float alongWall=fract((stationOnWall+4.7)/36.);
    // Each side is a separate sheet. The Strip's vertical UV also
    // reverses on the track face of the divider.
    vec3 wallNormal=normal*mat3(viewMatrix);
    float trackFace=step(0.,dot(wallNormal.xz,vec2(-wallAxis.w,wallAxis.z)));
    float wallV=${track.night?'abs(trackFace-vMapUv.y)':'vMapUv.y-8.'};
    vec2 wallPrintScale=vec2(${w}.,${h}.)/vec2(2048.,1024.);
    vec2 wallFlow=vec2(stationOnWall/14.65,wallV*1.25)*wallPrintScale;
    vec2 gradX=dFdx(wallFlow),gradY=dFdy(wallFlow);
    if(${side}){
     float vertical=smoothstep(.058,.073,wallV)*(1.-smoothstep(.88,.90,wallV));
     float coat=1.-smoothstep(.18,.32,abs(wallNormal.y));
     float bannerU=alongWall*2.4573;
     float banner=smoothstep(.0,.002,bannerU)*(1.-smoothstep(.998,1.,bannerU));
     vec2 sheet=vec2(mix(1.-bannerU,bannerU,trackFace),(wallV-.07)*1.227);
     vec2 wallUV=vec2(${x}.,${y}.)/vec2(2048.,1024.)+clamp(sheet,0.,1.)*wallPrintScale;
     vec3 wallInk=textureGrad(wallPrint,wallUV,gradX,gradY).rgb;
     float dye=.59+.44*clamp(dot(diffuseColor.rgb,vec3(.73)),.0,1.);
     float band=1.-smoothstep(.032,.044,abs(wallV-.135));
     float flash=fract(alongWall*2.43+.016*wallV);
     vec3 stripe=flash<.33?wallSecond:flash<.66?wallLight:wallStripe;
     vec3 finishInk=mix(mix(wallBase,stripe,.83),wallInk,banner);
     float amount=coat*vertical*mix(band,banner,step(.01,banner))*(1.-smoothstep(115.,245.,vViewPosition.z));
     diffuseColor.rgb=mix(diffuseColor.rgb,finishInk*dye,amount*.92);
     roughnessFactor=mix(roughnessFactor,.53,amount);
     ${track.night?'totalEmissiveRadiance+=finishInk*amount*.24;':''}
    }
   #endif
   #include <lights_physical_fragment>`);
 };
 m.customProgramCacheKey=()=>key+'-pit-print-'+track.id;
}
