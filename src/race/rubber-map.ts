import * as T from 'three';
import type {Track} from './track';

// A pair of channels in track space. Red accumulates many passes with small
// steering differences. Green retains the thin, occasionally crossed marks
// left when a driver locks up on entry. One texel is 4.7 cm across the road.
export function rubberMap(track:Track){
 const w=384,h=3072,data=new Uint8Array(w*h*2),scale=w/18;
 const row=new Float32Array(w*2);
 const braking=track.CORNERS.map(({d,speed},i)=>({
  d,load:Math.min(1.1,(95-speed)/61),span:Math.max(48,188-speed*1.38),i
 }));
 for(let j=0;j<h;j++){
  row.fill(0);
  const d=j*track.LENGTH/h,line=track.racingLineOffset(d),phase=j*Math.PI*2/h;
  const bend=Math.min(1,track.curvatureAt(d)*64);
  const width=.13+.09*bend;
  let brake=0;
  function stamp(x:number,r:number,level:number,component:number){
   const centre=(x+9)*scale-.5,radius=r*scale;
   const start=Math.max(0,Math.floor(centre-radius)),end=Math.min(w-1,Math.ceil(centre+radius));
   for(let k=start;k<=end;k++){
    const t=(k-centre)/radius;
    if(t*t>=1)continue;
    const v=(1-t*t);
    row[2*k+component]+=v*v*level;
   }
  }
  for(const b of braking){
   const left=track.wrap(b.d-d+26)-26;
   if(left>b.span+24)continue;
   const load=b.load*T.MathUtils.smoothstep(b.span-left,0,b.span*.6)*T.MathUtils.smoothstep(left,-26,22);
   brake=Math.max(brake,load);
   if(b.load<.56)continue;
   for(let k=0;k<4;k++){
    const seed=b.i*13.4+k*8.23;
    const fraction=(b.span*(.73+.16*Math.sin(seed))-left)/(b.span*(.35+.26*Math.cos(seed*.63)));
    if(fraction<=0||fraction>=1)continue;
    const offset=(Math.sin(seed*3.71)*1.55+fraction*(.23+.66*Math.cos(seed*1.9)))*(1-bend*.52);
    const axle=line+offset+.014*Math.sin(d*.53+seed);
    const pressure=Math.sin(fraction*Math.PI)**.6*(.56+.44*Math.sin(seed*9.11)**2);
    for(const tyre of [-1,1]){
     const x=axle+tyre*.82;
     const opacity=pressure*(tyre===(k%2?1:-1)?.94:.36);
     stamp(x,.23,opacity*.66,1);stamp(x+tyre*.09,.058,opacity*.36,1);
    }
   }
  }
  // One wide scuffed band and several offset passes for each compound.
  stamp(line,2.8+.85*bend,.23+.21*bend+.23*brake,0);
  for(let k=0;k<13;k++){
   const seed=k*3.14159265*.77;
   const offset=(k-6)*.174+Math.sin(phase*(7+k)+seed)*.21+.062*Math.sin(phase*(52+k)+seed*4);
   const strength=(.095+.25*brake+.083*bend)*(1.27-Math.abs(k-6)*.13);
   const drift=line+offset*(1-bend*.18);
   for(const tyre of [-1,1]){
    const x=drift+tyre*(.795+.039*Math.cos(seed));
    stamp(x,.22+width,strength,0);stamp(x+tyre*.084,.077,strength*.36,0);
   }
  }
  // Fan-out from each grid slot merges into the rubbered-in racing line.
  const before=track.wrap(-d);
  if(before<210||d<164){
   const distance=before<210?-before:d;
   for(const side of [-1,1]){
    const rowNumber=Math.max(0,Math.ceil((-distance-(side>0?8:0))/16));
    const fromBox=distance+rowNumber*16+(side>0?8:0);
    const lane=side*(2.84+.063*Math.sin(phase*11))+Math.min(distance,0)*.0005;
    const fade=1-T.MathUtils.smoothstep(Math.abs(distance),110,175);
    if(fromBox>=0&&rowNumber<11)for(const tyre of [-1,1]){
     const x=lane+tyre*.83;
     stamp(x,.39,fade*.27,0);
     stamp(x,.19,fade*.44*Math.exp(-fromBox*.16),1);
    }
   }
  }
  for(let k=0;k<2*w;k++)data[j*w*2+k]=Math.min(255,Math.round(255*row[k]));
 }
 const texture=new T.DataTexture(data,w,h,T.RGFormat);
 texture.name='Lap tyre deposits • '+track.id;
 texture.wrapT=T.RepeatWrapping;texture.generateMipmaps=true;
 texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
 texture.anisotropy=4;texture.needsUpdate=true;
 return texture;
}

// Evaluate after the existing dry/wet binder model. The same markings stay
// registered through a weather change and across detail levels and repair tiles.
export function roadFinish(m:T.MeshStandardMaterial,track:Track,traces:T.DataTexture,sharedDisplay=false){
 const prior=m.onBeforeCompile,key=m.customProgramCacheKey();
 const night=track.night;
 m.onBeforeCompile=function(shader,renderer){
  prior.call(this,shader,renderer);
  shader.uniforms.trackWear={value:traces};
  shader.fragmentShader='uniform sampler2D trackWear;\n'+shader.fragmentShader;
  if(sharedDisplay){
   // The track wear texture already contains the braking and grid marks.
   // Skip the subpixel grit and hairline seam lookups on small live feeds.
   shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',`
    float along=3.-stationMetres;
    vec2 wear=texture2D(trackWear,vec2(lateralMetres/18.+.5,along/${track.LENGTH.toFixed(4)}+.5/3072.)).rg;
    float variability=clamp((chip-.10)*2.4,-.16,.15);
    float compound=min(1.,wear.r+.64*wear.g);
    float damp=surfaceWater*(1.-.36*wear.r);
    diffuseColor.rgb*=mix(vec3(1.),vec3(.46,.50,.56),compound);
    roughnessFactor=mix(max(.13,roughnessFactor-.12*compound+.22*variability),.13,damp*.82);
    #include <lights_physical_fragment>`)
    .replace('#include <opaque_fragment>',`
     float sheen=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
     sheen*=sheen;
     outgoingLight+=vec3(${night?'.046,.065,.103':'.20,.25,.315'})*damp*(.17+.83*sheen);
     #include <opaque_fragment>`);
   return;
  }
  shader.fragmentShader=shader.fragmentShader
   .replace('#include <lights_physical_fragment>',`
    float along=3.-stationMetres;
    vec2 laneUV=vec2(lateralMetres/18.+.5,along/${track.LENGTH.toFixed(4)}+.5/3072.);
    vec2 wear=texture2D(trackWear,laneUV).rg;
    vec2 asphalt=vec2(lateralMetres,along);
    vec2 grainAA=texture2D(normalMap,vNormalMapUv*1.53+vec2(.51,.27)).xy-.5;
    vec2 streaks=texture2D(normalMap,asphalt*vec2(.177,.0079)).xy-.5;
    float patchBed=texture2D(map,asphalt*vec2(.042,.011)+vec2(.53,.23)).g;
    float scar=texture2D(map,asphalt*vec2(.33,.018)).r;
    float variability=clamp((patchBed-.10)*2.5+(scar-.10)*1.6+dot(streaks,vec2(.23,.18)),-.16,.15);
    float compound=clamp(wear.r*(1.+variability)+wear.g*.64,0.,1.);
    float laneEdge=smoothstep(4.4,6.72,abs(lateralMetres))*(1.-smoothstep(7.1,8.3,abs(lateralMetres)));
    float damp=clamp(surfaceWater*(.84+variability*.68+.32*laneEdge-.39*wear.r),0.,1.);
    float seam=abs(abs(lateralMetres+.09*sin(along*.051))-(2.94+.022*sin(along*.319)+.012*streaks.x));
    float covered=1.-smoothstep(.008,.024+fwidth(lateralMetres)*.5,seam);
    covered*=1.-smoothstep(.029,.22,fwidth(lateralMetres));
    float groove=covered*smoothstep(-.62,.78,cos(along*.083)+.42*sin(along*.25));
    float dryGrain=clamp(1.+variability*.69+dot(grainAA,vec2(.36,.18)),.74,1.25);
    diffuseColor.rgb*=dryGrain*(1.-.24*compound-.33*groove);
    diffuseColor.rgb*=mix(vec3(1.),vec3(.69,.76,.87),compound);
    roughnessFactor=clamp(roughnessFactor+.235*variability-.12*compound-.061*groove,.12,.93);
    roughnessFactor=mix(roughnessFactor,.10+abs(.38*variability),damp*.88);
    #include <lights_physical_fragment>`)
   .replace('#include <opaque_fragment>',`
    // Glancing highlights are broken by the polished wheel paths. Aggregate
    // and the expansion seams read in shadow as well as in direct light.
    float cosine=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
    float sheen=(1.-cosine)*(1.-cosine);
    vec3 tint=vec3(${night?'.046,.065,.103':'.20,.25,.315'});
    float hydrosheen=damp*(.48+.52*sheen);
    outgoingLight=outgoingLight*(1.-.24*wear.r-.31*wear.g-.21*groove+.34*variability);
    outgoingLight+=tint*hydrosheen*(.28+.72*sheen)*(.83+.74*variability);
    outgoingLight+=vec3(.014,.015,.016)*sheen*laneEdge*(1.+variability);
    #include <opaque_fragment>`);
 };
 m.customProgramCacheKey=()=>key+(sharedDisplay?'-feed-wear':'-track-wear');
}
