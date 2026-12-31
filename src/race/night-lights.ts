import * as T from 'three';
import type {Track} from './track';
import type {ScenerySite} from './trackside-scenery';
import {circuitHeight} from './elevation';

// The finite set of spotlights affects BRDFs close to the cars. Keep the
// visible light sources fixed to the physical fixtures for the entire lap.
// Only one draw is needed, including the LED panels and resort beacons.
export function nightLights(track:Track,sites:ScenerySite[],water:{value:number}){
 const geometry=new T.InstancedBufferGeometry();
 const quad=new T.PlaneGeometry(2,2);
 geometry.index=quad.index;
 geometry.setAttribute('position',quad.getAttribute('position'));
 const sources:number[]=[];
 function source(p:T.Vector3,radius:number,r:number,g:number,b:number,shaft=0){
  sources.push(p.x,p.y,p.z,radius,r,g,b,shaft);
 }
 for(let d=0;d<Math.floor(track.LENGTH);d+=45){
  for(const side of [-1,1]){
   if(side<0&&(d>track.LENGTH-422||d<30))continue;
   const p=track.pointAt(d,side*7.5);
   const pos=new T.Vector3(p.x,circuitHeight(track.id,d)+12.58,p.z);
   if(side<0)source(pos,6.9,.82,.86,1,1);
   else source(pos,6.9,.72,.86,1,1);
  }
 }
 for(const {matrix,name} of sites){
  const pos=(x:number,y:number,z:number)=>new T.Vector3(x,y,z).applyMatrix4(matrix);
  if(name==='mast'){
   source(pos(0,25.46,.46),11,.94,.93,1,1);
   source(pos(0,27.28,-.73),2.6,1,.012,.02);
  }else if(name==='beacon'){
   source(pos(0,11,.44),8,.75,.014,.32);
   source(pos(0,5.8,.44),7,.012,.36,.79);
  }else if(name==='spire'){
   source(pos(0,16,.3),8,.92,.34,.055);
   source(pos(0,10,.3),7,.01,.31,.63);
  }else if(name==='cabaret'){
   for(const x of [-11.58,0,11.58])source(pos(x,5.67,13.53),7,1,.21,.06);
   for(const x of [-5,5])source(pos(x,29.88,8.73),11,.045,.33,.88);
  }else if(name==='boulevard'){
   // Lamps follow the curved canopy and the stepped crown.
   for(const t of [-.82,-.41,0,.41,.82]){
    const x=20.9*Math.sin(t),z=20.9*Math.cos(t)-11.24;
    source(pos(x,8.9+.81*Math.cos(t*3.32),z+.5),6.2,1,.13,.23);
   }
   source(pos(0,20,1.88),11,.21,.35,1);
  }else if(name==='resort'){
   source(pos(0,141.7,0),8,1,.019,.008);
   for(const x of [-39,39])source(pos(x,93,-7),13,.95,.44,.09);
  }
 }
 const stream=new T.InstancedInterleavedBuffer(new Float32Array(sources),8);
 geometry.setAttribute('lamp',new T.InterleavedBufferAttribute(stream,4,0));
 geometry.setAttribute('emission',new T.InterleavedBufferAttribute(stream,4,4));
 geometry.instanceCount=sources.length/8;
 const material=new T.ShaderMaterial({
  uniforms:{moisture:water},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  vertexShader:`
   attribute vec4 lamp,emission;
   varying vec2 local;
   varying vec4 radiance;
   void main(){
    vec4 p=modelViewMatrix*vec4(lamp.xyz,1.);
    float distance=-p.z;
    // Fully faded quads next to the lens can otherwise cover the screen.
    if(distance<=1.1||distance>=570.){
     gl_Position=vec4(0.,0.,2.,1.);
     return;
    }
    // Hold the core above the subpixel threshold, fading its energy instead.
    float radius=max(lamp.w,distance*.026);
    float fade=(1.-smoothstep(110.,570.,distance))*smoothstep(1.1,7.8,distance);
    radiance=vec4(emission.rgb*fade,emission.w);
    local=position.xy;
    local.y-=max(0.,-local.y)*emission.w;
    p.xy+=local*radius;
    // Sit just in front of the corresponding bulb, still depth tested.
    p.xyz*=1.-min(.09,.67/max(distance,1.));
    gl_Position=projectionMatrix*p;
   }`,
  fragmentShader:`
   varying vec2 local;
   varying vec4 radiance;
   uniform float moisture;
   void main(){
    vec2 q=abs(local);
    float r=length(q);
    float halo=exp(-6.7*r)*(1.-smoothstep(.6,1.,r));
    float streak=exp(-q.x*5.8-q.y*144.)+.33*exp(-q.y*10.-q.x*135.);
    float spot=exp(-38.*length(q*vec2(.67,1.8)));
    float core=radiance.w*(.49*spot+.18*streak);
    float depth=-local.y;
    float spread=.089+.41*max(0.,depth);
    float cone=exp(-2.55*q.x*q.x/(spread*spread))*smoothstep(0.,.16,depth)*(1.-smoothstep(.12,2.,depth));
    float haze=(.015+.048*moisture)*cone*radiance.w;
    float energy=core+halo*(.115+.16*moisture)+haze;
    gl_FragColor=vec4(energy*radiance.rgb,1.);
   }`
 });
 const mesh=new T.Mesh(geometry,material);
 mesh.name='Fixed floodlights and neon scatter';
 mesh.frustumCulled=false;
 mesh.renderOrder=4;
 return mesh;
}

// Bake broad coloured spill in survey space. A car can pass a whole row of
// signs without adding point lights or recompiling any of the road shaders.
export function neonSpill(bounds:T.Box2,sites:ScenerySite[]){
 const side=1024,texels=new Uint8Array(side*side*4);
 const box=bounds.clone().expandByScalar(120),dx=box.max.x-box.min.x,dz=box.max.y-box.min.y;
 const screen=new T.Vector4(box.min.x,box.min.y,1/dx,1/dz);
 function pool(p:T.Vector3,radius:number,r:number,g:number,b:number){
  const x=(p.x-box.min.x)*side/dx-.5,z=(p.z-box.min.y)*side/dz-.5;
  const rx=radius*side/dx,rz=radius*side/dz;
  for(let j=Math.max(0,Math.ceil(z-rz));j<=Math.min(side-1,z+rz);j++){
   for(let i=Math.max(0,Math.ceil(x-rx));i<=Math.min(side-1,x+rx);i++){
    const f=1-((i-x)/rx)**2-((j-z)/rz)**2;
    if(f<=0)continue;
    const k=(j*side+i)*4,weight=255*f*f*f;
    texels[k]=Math.min(255,texels[k]+r*weight);
    texels[k+1]=Math.min(255,texels[k+1]+g*weight);
    texels[k+2]=Math.min(255,texels[k+2]+b*weight);
   }
  }
 }
 for(const {name,matrix} of sites){
  const pos=(x:number,z:number)=>new T.Vector3(x,0,z).applyMatrix4(matrix);
  if(name==='boulevard'){
   pool(pos(0,12),41,.86,.27,.12);
   for(const x of [-14,14])pool(pos(x,7),32,.36,.086,.55);
  }else if(name==='cabaret'){
   pool(pos(0,17),58,.89,.12,.32);
   for(const x of [-15,15])pool(pos(x,9),44,.011,.41,.79);
  }else if(name==='beacon'){
   pool(pos(0,1),24,.10,.52,.98);
   pool(pos(0,6),19,.87,.015,.23);
  }else if(name==='spire'){
   pool(pos(0,1),31,.052,.37,.86);
   pool(pos(0,7),21,.96,.27,.03);
  }else if(name==='portal'){
   pool(pos(0,0),20,.19,.045,.49);
  }
 }
 const map=new T.DataTexture(texels,side,side);
 map.name='Boulevard illumination';map.magFilter=map.minFilter=T.LinearFilter;map.needsUpdate=true;
 function receive(m:T.MeshStandardMaterial){
  const prev=m.onBeforeCompile,key=m.customProgramCacheKey();
  const road=/^(Asphalt|RepairCourse)$/.test(m.name);
  m.onBeforeCompile=function(shader,renderer){
   prev.call(this,shader,renderer);
   shader.uniforms.stripBounds={value:screen};shader.uniforms.stripLight={value:map};
   shader.fragmentShader='uniform vec4 stripBounds;uniform sampler2D stripLight;\n'+shader.fragmentShader
    .replace('#include <opaque_fragment>',`
     vec3 stripWorld=cameraPosition-vViewPosition*mat3(viewMatrix);
     vec2 stripUV=(stripWorld.xz-stripBounds.xy)*stripBounds.zw;
     vec3 indirectNeon=texture2D(stripLight,stripUV).rgb;
     indirectNeon*=1.-smoothstep(13.,37.,stripWorld.y);
     ${road?`
     float polish=(.018+.048*sheen+.086*damp)*(.91-.24*wear.r+.72*variability);
     outgoingLight+=indirectNeon*polish;`:`
     outgoingLight+=indirectNeon*(.026+.32*diffuseColor.rgb);`}
     #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>key+'-neon-'+road;
 }
 return {map,receive};
}
