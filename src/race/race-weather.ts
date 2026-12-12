import * as T from 'three';
import type {RainLevel} from './race-control';
import type {RenderRace} from './scene';
import {safetyWheelStations} from './safety-car-model';
import {wheelStations} from './suspension';
import type {Track} from './track';

export const rainLayer=5;
const precipitation:Record<RainLevel,number>={dry:0,light:.16,moderate:.48,heavy:1};
const clamp=T.MathUtils.clamp;
const quad=new Float32Array([-1,-1,0, 1,-1,0, -1,1,0, 1,1,0]);

function billboards(){
 const g=new T.InstancedBufferGeometry();
 g.setAttribute('position',new T.BufferAttribute(quad,3));
 g.setIndex([0,1,2,2,1,3]);g.instanceCount=0;
 return g;
}

function randomSequence(){
 let state=0x6d2b79f5;
 return ()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
}

// A dense near field resolves individual drops against the road. The wider
// field carries the same rainfall through the background and across camera cuts.
function rainfall(scene:T.Scene,budget:number,night:boolean){
 const g=billboards(),random=randomSequence(),drops=new Float32Array(budget*4);
 for(let i=0;i<drops.length;i++)drops[i]=random();
 g.setAttribute('drop',new T.InstancedBufferAttribute(drops,4));
 const uniforms={clock:{value:0},strength:{value:0},travel:{value:new T.Vector3()},pixelsHigh:{value:600},
  lamps:{value:Array.from({length:6},()=>new T.Vector4())},tint:{value:new T.Color(night?'#d4e1f0':'#dce6ec')}};
 const m=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
  vertexShader:`
   attribute vec4 drop;
   uniform float clock,strength,pixelsHigh;
   uniform vec4 lamps[6];
   uniform vec3 travel;
   varying float opacity;
   varying vec2 shape;
   void main(){
    bool nearField=drop.w<.27;
    float size=nearField?drop.w/.27:(drop.w-.27)/.73;
    vec3 box=nearField?vec3(13.,11.,13.):vec3(38.,23.,38.);
    float gust=sin(clock*1.6+drop.x*6.28);
    vec3 velocity=vec3(1.5+size*.8,-(6.8+3.8*size),-.8);
    vec3 offset=mod(drop.xyz*box+velocity*clock+vec3(.42*gust,0.,0.)-cameraPosition+.5*box,box)-.5*box;
    velocity.x+=.672*cos(clock*1.6+drop.x*6.28);
    vec4 head=viewMatrix*vec4(cameraPosition+offset,1.);
    float shutter=mix(.014,.023,size)/(1.+.75*smoothstep(12.,70.,length(travel)));
    vec3 streak=mat3(viewMatrix)*(velocity-travel)*shutter;
    vec3 middle=head.xyz-streak*.5;
    vec2 axis=streak.xy*max(.05,-middle.z)+middle.xy*streak.z;
    vec2 normal=normalize(vec2(-axis.y,axis.x)+vec2(1.e-6));
    // Keep the integrated exposure legible even in a small embedded viewport.
    float pixel=2.*max(.05,-middle.z)/(projectionMatrix[1][1]*pixelsHigh);
    float radius=mix(.0016,.0040,size);
    // A fast close pass spreads the same light over a longer exposure.
    // Taper its faint extremities and defocus it close to the glass.
    float depth=max(.1,-middle.z);
    float apparent=length(axis)*projectionMatrix[1][1]/(depth*depth);
    float brightFraction=inversesqrt(1.+pow(apparent/.085,2.));
    vec3 vertex=middle+position.y*streak*(.5*brightFraction);
    float defocus=1.-smoothstep(.6,2.8,depth);
    vertex.xy+=position.x*normal*(radius+pixel*(mix(.68,1.12,size)+1.8*defocus));
    gl_Position=projectionMatrix*vec4(vertex,1.);
    shape=position.xy;
    float boundary=max(max(abs(offset.x)/box.x,abs(offset.y)/box.y),abs(offset.z)/box.z);
    opacity=brightFraction*mix(.36,.77,size)*mix(.82,1.,strength)*smoothstep(.52,1.1,-head.z)
      *(1.-smoothstep(.39,.50,boundary))*(1.-.69*defocus)*(.74+.38*drop.z);
    ${night?`float lit=0.;
     for(int i=0;i<6;i++){
      vec2 delta=lamps[i].xz-(cameraPosition+offset).xz;
      lit+=lamps[i].w*exp(-dot(delta,delta)/310.);
     }
     opacity*=.48+.60*min(1.,lit);`:''}
   }`,
  fragmentShader:`
   uniform vec3 tint;
   varying vec2 shape;
   varying float opacity;
   void main(){
    // A drop catches skylight on one edge and bends darker surroundings
    // through the other, so rain remains visible over a light sky as well.
    float width=exp(-2.8*shape.x*shape.x);
    float cap=(1.-smoothstep(.38,1.,abs(shape.y)))*(.85+.15*shape.y);
    float shine=smoothstep(-.53,.22,shape.x);
    gl_FragColor=vec4(mix(tint*.18,tint*${night?'1.72':'.83'},shine),opacity*width*cap);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`});
 const mesh=new T.Mesh(g,m);mesh.layers.set(rainLayer);mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=5;scene.add(mesh);
 return {mesh,uniforms,geometry:g,dispose(){mesh.removeFromParent();g.dispose();m.dispose();}};
}

// Keep attached water on the camera glass as the world moves underneath it.
// Positions and radii are expressed in half-heights of the visor image.
function onboardBeads(){
 const limit=96,geometry=billboards(),random=randomSequence();
 const shapes=new T.InstancedBufferAttribute(new Float32Array(limit*3),3).setUsage(T.DynamicDrawUsage);
 const runs=new T.InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(T.DynamicDrawUsage);
 geometry.setAttribute('bead',shapes);geometry.setAttribute('run',runs);
 const size=new T.Vector2();
 const uniforms={background:{value:null as T.FramebufferTexture|null},resolution:{value:size}};
 const material=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,depthTest:false,toneMapped:false,
  vertexShader:`
   attribute vec3 bead;
   attribute vec4 run;
   uniform vec2 resolution;
   varying vec2 lensUV,flow;
   varying float radius,tail,alpha;
   void main(){
    flow=run.xy;tail=run.z;alpha=run.w;radius=bead.z;
    lensUV=vec2(position.x,position.y*(1.+.5*tail)-.5*tail);
    vec2 offset=vec2(flow.y,-flow.x)*lensUV.x+flow*lensUV.y;
    vec2 coord=bead.xy+radius*offset;
    gl_Position=vec4(coord.x*resolution.y/resolution.x,coord.y,0.,1.);
   }`,
  fragmentShader:`
   uniform sampler2D background;
   uniform vec2 resolution;
   varying vec2 lensUV,flow;
   varying float radius,tail,alpha;
   void main(){
    vec2 p=lensUV;
    float behind=max(0.,-p.y);
    float neck=1.-smoothstep(.22,1.+tail,behind);
    vec2 bulb=vec2(p.x*(1.+.20*behind),p.y);
    float r=length(bulb);
    float aa=max(.035,fwidth(r));
    float face=1.-smoothstep(.89-aa,.95+aa,r);
    float film=(1.-smoothstep(.03,.23*neck+.04,abs(p.x)))*neck*step(p.y,0.);
    float cover=max(face,.36*film)*alpha;
    if(cover<.012)discard;
    vec2 across=vec2(flow.y,-flow.x);
    vec2 normal=across*p.x+flow*clamp(p.y,-1.,1.);
    vec2 uv=gl_FragCoord.xy/resolution;
    vec2 bend=normal*radius*vec2(resolution.y/resolution.x,1.)*(.52+1.75*r*r)*face;
    vec3 refracted=texture2D(background,clamp(uv-bend,vec2(.001),vec2(.999))).rgb;
    float rim=smoothstep(.5,.92,r)*face;
    float glint=exp(-16.*dot(normal-vec2(-.28,.53),normal-vec2(-.28,.53)))*face;
    vec3 colour=refracted*(1.-rim*.34)+vec3(.87,.93,1.)*(glint*.43+rim*.13*max(0.,normal.y));
    gl_FragColor=vec4(colour,cover);
   }`});
 const mesh=new T.Mesh(geometry,material);mesh.frustumCulled=false;
 const overlay=new T.Scene(),eye=new T.Camera();overlay.add(mesh);
 const beads:{x:number;y:number;radius:number;age:number;release:number;life:number;vx:number;vy:number}[]=[];
 const pinned=Array.from({length:24},()=>({x:2*random()-1,y:2*random()-1,r:.004+.012*random()**2}));
 let incoming=0;
 function update(active:boolean,cut:boolean,supply:number,speed:number,dt:number,aspect:number,stillRain:number|null){
  if(!active||cut){beads.length=0;incoming=0;}
  if(!active){geometry.instanceCount=0;return;}
  if(stillRain!==null){
   beads.length=0;incoming=0;
   geometry.instanceCount=Math.round(pinned.length*stillRain);
   for(let i=0;i<geometry.instanceCount;i++){
    const b=pinned[i];shapes.setXYZ(i,b.x*aspect,b.y,b.r);runs.setXYZW(i,0,-1,0,.85);
   }
   shapes.needsUpdate=true;runs.needsUpdate=true;return;
  }
  const wind=clamp(speed/70,0,1.4);
  incoming+=Math.min(1,supply)*(36+20*wind)*dt;
  for(;incoming>=1;incoming--){
   if(beads.length===limit)continue;
   const radius=.0034+.019*random()**2;
   beads.push({x:(2*random()-1)*aspect,y:2*random()-1,radius,age:0,
    release:.28+1.7*random(),life:2.8+3*random(),vx:0,vy:0});
  }
  let slot=0;
  for(let i=beads.length-1;i>=0;i--){
   const b=beads[i];b.age+=dt;
   const life=b.life/(1+.45*wind);
   if(b.age>=life||Math.abs(b.x)>aspect+.08||Math.abs(b.y)>1.08){beads.splice(i,1);continue;}
   // Surface tension pins small drops longer. Gravity draws released drops
   // down at rest; airflow carries them up and toward the sides at speed.
   const mobile=T.MathUtils.smoothstep(b.age,b.release/(1+wind),b.release/(1+wind)+.42);
   const mobility=mobile*(.23+42*b.radius),blend=-Math.expm1(-dt*7);
   b.vx+=((b.x/aspect+.10)*wind*.92*mobility-b.vx)*blend;
   b.vy+=((wind*(.49+.19*b.y)-.24)*mobility-b.vy)*blend;
   b.x+=b.vx*dt;b.y+=b.vy*dt;
   const rate=Math.hypot(b.vx,b.vy),grow=Math.min(1,.35+b.age*11);
   shapes.setXYZ(slot,b.x,b.y,b.radius*grow);
   runs.setXYZW(slot,rate>.001?b.vx/rate:0,rate>.001?b.vy/rate:-1,Math.min(3.8,rate*4.5),
    Math.min(1,b.age*14,(life-b.age)*3.5));
   slot++;
  }
  geometry.instanceCount=slot;
  if(slot){shapes.needsUpdate=true;runs.needsUpdate=true;}
 }
 function render(renderer:T.WebGLRenderer){
  if(!geometry.instanceCount)return;
  renderer.getDrawingBufferSize(size);
  let frame=uniforms.background.value;
  if(!frame||frame.image.width!==size.x||frame.image.height!==size.y){
   frame?.dispose();frame=new T.FramebufferTexture(size.x,size.y);
   // The opaque standalone canvas exposes RGB8. WebGL forbids copying it
   // into an RGBA8 texture because the source has no alpha channel.
   if(!renderer.getContext().getContextAttributes()?.alpha){
    frame.format=T.RGBFormat;frame.internalFormat='RGB8';
   }
   frame.minFilter=frame.magFilter=T.LinearFilter;uniforms.background.value=frame;
  }
  // Sample the finished view (including night bloom) before drawing the
  // droplets. The GPU copy and lens pass run only on an exposed wet camera.
  renderer.copyFramebufferToTexture(frame);
  const autoClear=renderer.autoClear;renderer.autoClear=false;
  try{renderer.render(overlay,eye);}finally{renderer.autoClear=autoClear;}
 }
 return {update,render,get count(){return geometry.instanceCount;},
  dispose(){uniforms.background.value?.dispose();geometry.dispose();material.dispose();}};
}

// The coherent sheet lasts only the first metre or two behind the contact
// patch. Beyond that the droplets are carried independently in the wake.
function treadSheets(scene:T.Scene,night:boolean){
 const limit=4*24;
 const geometry=new T.InstancedBufferGeometry(),vertices:number[]=[],indices:number[]=[];
 for(let row=0;row<=10;row++){
  vertices.push(-1,row/10,0,1,row/10,0);
  if(row<10){const a=row*2;indices.push(a,a+1,a+2,a+2,a+1,a+3);}
 }
 geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geometry.setIndex(indices);
 const origins=new T.InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(T.DynamicDrawUsage);
 const motion=new T.InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(T.DynamicDrawUsage);
 geometry.setAttribute('wheel',origins);geometry.setAttribute('motion',motion);
 const uniforms={clock:{value:0},wetness:{value:0},tint:{value:new T.Color(night?'#a0adc2':'#c5cbd0')}};
 const material=new T.ShaderMaterial({uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,
  vertexShader:`
   attribute vec4 wheel,motion;
   uniform float wetness,clock;
   varying vec2 sheetUV;
   varying float flow;
   void main(){
    float u=position.y,v=position.x,side=motion.z,speed=motion.w;
    float strand=wheel.w,pressure=clamp(speed/65.,0.,1.3);
    float flutter=sin(u*15.-clock*14.+strand)*.015*u;
    // Follow the rising rear quadrant, then spread aft and outboard.
    float back=.34*sin(min(u*4.4,1.45))+u*u*(.78+.86*pressure);
    float height=.075+.62*(1.-exp(-u*3.4))+u*(.12+.48*pressure)+flutter;
    float lateral=side*(.035+u*u*(.12+.23*pressure))+v*(.105+u*.24);
    vec3 point=wheel.xyz+vec3(motion.y*lateral-motion.x*back,height+.045*v*side*u,-motion.x*lateral-motion.y*back);
    gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
    sheetUV=vec2(v,u);flow=pressure*wetness;
   }`,
  fragmentShader:`
   varying vec2 sheetUV;
   varying float flow;
   uniform float clock;
   uniform vec3 tint;
   void main(){
    float v=sheetUV.x,u=sheetUV.y;
    float drift=(.14*sin(10.*u-clock*7.)+.07*sin(16.*u+clock*3.))*u;
    float fibres=.5+.5*sin((v+drift)*36.+cos(v*13.+u*7.-clock*6.));
    float lines=mix(.56,fibres,1.-smoothstep(.25,1.4,fwidth(v)*36.));
    float alpha=flow*(1.-v*v)*smoothstep(0.,.18,u)*(1.-smoothstep(.38,1.,u))*(.14+.21*lines)*(.8+.2*sin(v*8.+u*11.-clock*4.));
    gl_FragColor=vec4(tint,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`});
 const mesh=new T.Mesh(geometry,material);mesh.frustumCulled=false;mesh.visible=false;mesh.renderOrder=3;scene.add(mesh);
 let count=0;
 return {begin(time:number,water:number){count=0;geometry.instanceCount=0;mesh.visible=false;uniforms.clock.value=time;uniforms.wetness.value=water;},
  wheel(x:number,y:number,z:number,sn:number,cs:number,side:number,speed:number,seed:number){
   if(count>=limit)return;
   origins.setXYZW(count,x,y,z,seed);motion.setXYZW(count,sn,cs,side,speed);count++;
  },finish(){geometry.instanceCount=count;mesh.visible=count>0;if(count){origins.needsUpdate=true;motion.needsUpdate=true;}},
  dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();}};
}


interface Packet {
 x:number;y:number;z:number;forwardX:number;forwardZ:number;kick:number;out:number;lift:number;
 born:number;life:number;width:number;spread:number;alpha:number;seed:number;
}
interface Source {x:number;y:number;z:number;yaw:number;remainder:number[]}

// Each flashing rain lamp paints one elongated additive footprint on the wet film.
function rainLightReflections(scene:T.Scene){
 const geometry=new T.PlaneGeometry(1,1);
 geometry.rotateX(-Math.PI/2);
 const material=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  uniforms:{water:{value:0}},
  vertexShader:'varying vec2 glowUV;void main(){glowUV=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec2 glowUV;uniform float water;void main(){
   float width=.12+.32*glowUV.y;
   float channel=(glowUV.x-.5)/width;
   float core=exp(-5.*channel*channel)+.16*exp(-.8*channel*channel);
   float fade=smoothstep(0.,.14,glowUV.y)*(1.-smoothstep(.2,1.,glowUV.y));
   float ripple=sin(glowUV.y*133.+sin(glowUV.x*24.));
   gl_FragColor=vec4(1.,.014,.006,core*fade*water*(1.06+.14*ripple));
  }`});
 const mesh=new T.InstancedMesh(geometry,material,24),pose=new T.Object3D();
 mesh.frustumCulled=false;mesh.visible=false;mesh.count=0;scene.add(mesh);
 return {begin(water:number){mesh.count=0;mesh.visible=false;material.uniforms.water.value=water;},
  add(x:number,y:number,z:number,yaw:number){
   if(mesh.count>=24)return;
   pose.position.set(x,y+.064,z);pose.rotation.y=yaw;pose.scale.set(.96,1,3.5);
   pose.updateMatrix();mesh.setMatrixAt(mesh.count++,pose.matrix);
   mesh.visible=true;mesh.instanceMatrix.needsUpdate=true;
  },dispose(){mesh.dispose();mesh.removeFromParent();material.dispose();geometry.dispose();}};
}

// Bake four scales into one repeating density map. The large eddies give
// each wake its shape and the fine ones break up the edge in close-ups.
function sprayNoise(){
 const random=randomSequence(),size=256;
 const values=new Uint8Array(size*size);
 const lattice=Uint8Array.from({length:size*size},()=>random()*256);
 const smooth=(v:number)=>v*v*(3-2*v);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  let density=0;
  for(let step=16;step>=2;step/=2){
   const left=x-x%step,right=(left+step)%size;
   const top=(y-y%step)*size,bottom=(top+step*size)%values.length;
   const u=smooth(x%step/step),v=smooth(y%step/step);
   const a=lattice[top+left]*(1-u)+lattice[top+right]*u;
   const b=lattice[bottom+left]*(1-u)+lattice[bottom+right]*u;
   density+=(a*(1-v)+b*v)*step/30;
  }
  values[y*size+x]=clamp((density-128)*1.35+128,0,255);
 }
 const map=new T.DataTexture(values,size,size,T.RedFormat);
 map.wrapS=map.wrapT=T.RepeatWrapping;
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
 map.generateMipmaps=true;map.needsUpdate=true;
 return map;
}

function tyreSpray(scene:T.Scene,track:Track,heightAt:(station:number)=>number,night:boolean,budget:number,lights:readonly T.SpotLight[]){
 const sheets=treadSheets(scene,night),glows=rainLightReflections(scene);
 const diffuser={x:0,z:-2.38};
 const geometry=billboards();
 const centers=new T.InstancedBufferAttribute(new Float32Array(budget*4),4).setUsage(T.DynamicDrawUsage);
 const profiles=new T.InstancedBufferAttribute(new Float32Array(budget*4),4).setUsage(T.DynamicDrawUsage);
 geometry.setAttribute('centreRadius',centers);geometry.setAttribute('profile',profiles);
 const turbulence=sprayNoise();
 const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{turbulence:{value:turbulence},crowded:{value:false},mist:{value:new T.Color(night?'#a4b3c6':'#d0d4d5')},lamp:{value:lights[0]?.position??new T.Vector3()}},
  vertexShader:`
   attribute vec4 centreRadius,profile;
   varying float scatter;uniform vec3 lamp;uniform bool crowded;
   varying vec2 patchUV;
   varying vec2 density,eddy;
   void main(){
    vec4 eye=viewMatrix*vec4(centreRadius.xyz,1.);
    // Fade oversized billboards as the camera enters a wake. Lens beads
    // still use the physical immersion at the camera position.
    float radius=centreRadius.w/max(.1,-eye.z);
    float fade=smoothstep(.85,3.1,-eye.z)*(1.-smoothstep(.28,.88,radius));
    if(crowded){
     // A nearby wake can cover the lens many times. Thin only large
     // overlapping splats, fading each by its stable seed as it grows.
     // A lens-sized cloud can cover the same pixels dozens of times.
     // Preserve small droplets and reduce only overlapping foreground
     // layers, compensating their opacity by the retained fraction.
     float keep=1.-.82*smoothstep(.052,.204,radius*projectionMatrix[1][1]);
     float rank=fract(abs(profile.z)*7.13);
     fade*=smoothstep(rank-.07,rank+.07,keep)/keep;
    }
    vec3 lightDir=${night?'normalize(lamp-centreRadius.xyz)':'normalize(vec3(-80.,89.,-50.))'};
    scatter=pow(max(0.,dot(normalize(centreRadius.xyz-cameraPosition),lightDir)),3.);
    eye.xy+=position.xy*centreRadius.w*vec2(1.,profile.x)*step(.001,fade*profile.y);
    gl_Position=projectionMatrix*eye;
    patchUV=position.xy;
    eddy=patchUV*vec2(.16,.12)+fract(profile.z*vec2(.31,.73))+profile.w*vec2(.11,-.075);
    density=vec2(profile.y*fade,max(0.,-profile.w));
   }`,
  fragmentShader:`
   uniform vec3 mist;varying float scatter;
   varying vec2 patchUV;
   varying vec2 density,eddy;
   uniform sampler2D turbulence;
   void main(){
    float billow=texture2D(turbulence,eddy).r;
    float falloff=max(0.,1.-dot(patchUV,patchUV));
    float alpha=density.x*falloff*falloff*(.13+.87*smoothstep(.24,.84,billow+falloff*.12));
    vec3 veil=mist*(.42+.37*billow)+vec3(.28,.27,.25)*scatter;
    gl_FragColor=vec4(veil+vec3(.52,.018,.006)*density.y,alpha*smoothstep(-1.,-.24,patchUV.y));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`});
 const mesh=new T.Mesh(geometry,material);mesh.renderOrder=4;mesh.frustumCulled=false;mesh.visible=false;scene.add(mesh);
 const live:Packet[]=[],free:Packet[]=[],sources=new Map<number,Source>(),random=randomSequence();
 let lastTime:number|undefined;
 let immersion=0;
 function clear(){immersion=0;sheets.begin(0,0);glows.begin(0);while(live.length)free.push(live.pop()!);sources.clear();geometry.instanceCount=0;mesh.visible=false;}
 function update(race:RenderRace,camera:T.Vector3,water:number,seconds:number,inTraffic:boolean){
  material.uniforms.crowded.value=inTraffic;
  const time=race.time;
  const delta=time-(lastTime??time);
  const dt=delta>0&&delta<=2?delta:0;
  lastTime=time;
  if(!Number.isFinite(delta)||delta<0||delta>2||race.phase!=='racing'||water<=0){
   clear();
   if(race.phase!=='racing'||water<=0)return;
  }
  // Keep airborne water behind its emitter even if a car brakes or changes lanes.
  for(let i=live.length-1;i>=0;i--){
   if(time-live[i].born<live[i].life)continue;
   const expired=live[i],last=live.pop()!;if(i<live.length)live[i]=last;free.push(expired);
  }
  sheets.begin(time,water);glows.begin(water);
  function emit(id:number,car:{distance:number;speed:number;offset:number;finishTime?:number|null;pit?:string;steering?:number},heading:number,stations:readonly {x:number;z:number}[]=wheelStations){
   const p=track.pointAt(car.distance,car.offset),y=heightAt(car.distance);
   if(car.finishTime!=null||Math.hypot(camera.x-p.x,camera.z-p.z)>235){sources.delete(id);return;}
   const tangent=track.tangentAt(car.distance),yaw=Math.atan2(tangent.x,tangent.z)+heading;
   const flashing=id<0?seconds%.25<.115:(time*4+id*.373)%1<.46;
   if(stations===wheelStations&&water>.08&&flashing){
    glows.add(p.x-4.14*Math.sin(yaw),heightAt(car.distance-4.14),p.z-4.14*Math.cos(yaw),yaw);
   }
   if(car.speed<2||car.pit==='stopped'){sources.delete(id);return;}
   if(stations===wheelStations&&Math.hypot(camera.x-p.x,camera.z-p.z)<55){
    const sn=Math.sin(yaw),cs=Math.cos(yaw);
    for(const [index,w] of wheelStations.entries()){
     const steering=yaw+(index<2?car.steering??0:0);
     sheets.wheel(p.x+cs*w.x+sn*w.z,heightAt(car.distance+w.z),p.z-sn*w.x+cs*w.z,
      Math.sin(steering),Math.cos(steering),Math.sign(w.x),car.speed,id*7+index);
    }
   }
   let prev=sources.get(id);
   if(!prev){prev={x:p.x,y,z:p.z,yaw,remainder:[random(),random(),random(),random(),random()]};sources.set(id,prev);return;}
   const drive=clamp((car.speed-2)/68,0,1.35);
   // Group droplets where several wakes overlap. Keep the close pair's
   // optical depth and leave the water sheets at each wheel untouched.
   const fraction=id<0?(inTraffic?.55:1):clamp(8/Math.max(1,Math.hypot(camera.x-p.x,camera.z-p.z)),.16,.46);
   const turn=Math.atan2(Math.sin(yaw-prev.yaw),Math.cos(yaw-prev.yaw));
   const teleport=Math.hypot(p.x-prev.x,p.z-prev.z)>Math.max(8,dt*125);
   for(let i=0;i<(stations===wheelStations?5:4)&&!teleport&&dt>0;i++){
    const central=i===4,w=central?diffuser:stations[i],rear=w.z<0;
    const rate=(central?70:rear?48:40)*Math.sqrt(water)*drive*fraction;
    const amount=rate*dt+prev.remainder[i],count=Math.floor(amount);
    for(let j=0;j<count&&live.length<budget;j++){
     const age=(amount-1-j)/rate;
     const life=(rear?.78:.37)*(1+.75*water)*(.72+.6*random());
     if(age>=life)continue;
     const f=1-age/dt,h=prev.yaw+turn*f,sn=Math.sin(h),cs=Math.cos(h);
     const side=Math.sign(w.x),x=w.x+side*(random()-.42)*.21,z=w.z-.10-random()*.10;
     const packet=free.pop()??{} as Packet;
     packet.x=prev.x+(p.x-prev.x)*f+cs*x+sn*z;
     packet.z=prev.z+(p.z-prev.z)*f-sn*x+cs*z;
     packet.y=prev.y+(y-prev.y)*f+.055+random()*.055;
     packet.forwardX=sn;packet.forwardZ=cs;
     packet.kick=car.speed*(.36+.30*random());
     packet.out=side*(rear?.55:1.15)*(1+drive)*(random()+.65);
     packet.lift=(central?2.55:rear?1.85:1.15)*(.65+drive)*(.52+random())*(.65+.65*water);
     packet.born=time-age;packet.life=life;packet.width=(central?.42:.17)+.12*random();
     packet.spread=(rear?2.15:.88)*(.62+random())*(.65+water)*(.6+.5*drive);
     packet.alpha=(central?.08:rear?.17:.19)*(.38+.62*water)*(.65+random()*.5);
     if(fraction<1)packet.alpha=1-Math.pow(1-packet.alpha,1/(id<0?fraction:Math.sqrt(fraction)));
     packet.seed=random()*94;
     if(central&&flashing)packet.seed=-packet.seed;
     live.push(packet);
    }
    prev.remainder[i]=amount-count;
   }
   prev.x=p.x;prev.z=p.z;prev.y=y;prev.yaw=yaw;
  }
  emit(-1,race.cars.a,race.cars.a.heading??0);emit(-2,race.cars.b,race.cars.b.heading??0);
  race.field?.forEach((car,i)=>emit(i,car,car.pitHeading??0));
  const safety=race.control?.safetyCar;
  if(safety)emit(-3,safety,0,safetyWheelStations);else sources.delete(-3);
  sheets.finish();immersion=0;
  for(let i=0;i<live.length;i++){
   const q=live[i],age=time-q.born,phase=age/q.life;
   const entrained=-Math.expm1(-3.4*age)/3.4;
   const travel=q.kick*entrained,side=q.out*age;
   const radius=q.width+q.spread*age;
   const x=q.x+q.forwardX*travel+q.forwardZ*side+.70*age*age;
   const y=q.y+q.lift*entrained*2.1+.13*age,z=q.z+q.forwardZ*travel-q.forwardX*side;
   centers.setXYZW(i,x,y,z,radius);
   const distanceSq=(x-camera.x)**2+(y-camera.y)**2+(z-camera.z)**2;
   if(distanceSq<radius*radius)immersion+=q.alpha*(1-phase)*(1-distanceSq/(radius*radius));
   profiles.setXYZW(i,.68+.28*phase,q.alpha*Math.min(1,age/.018)*(1-phase)**1.2,q.seed,q.seed<0?-(1.-phase)*(1.-phase):phase*.6);
  }
  geometry.instanceCount=live.length;mesh.visible=live.length>0;
  if(mesh.visible){
   for(const a of [centers,profiles]){a.clearUpdateRanges();a.addUpdateRange(0,live.length*4);a.needsUpdate=true;}
  }
 }
 return {update,clear,get immersion(){return immersion;},get count(){return geometry.instanceCount;},dispose(){glows.dispose();sheets.dispose();mesh.removeFromParent();geometry.dispose();material.dispose();turbulence.dispose();}};
}

export function createRaceWeather(scene:T.Scene,track:Track,heightAt:(d:number)=>number,embedded:boolean,lights:readonly T.SpotLight[]){
 const rainBudget=embedded?4200:8000;
 const beads=onboardBeads();
 const drops=rainfall(scene,rainBudget,track.night);
 const spray=tyreSpray(scene,track,heightAt,track.night,embedded?3600:6200,lights);
 const previous=new T.Vector3(),velocity=new T.Vector3();
 let lastWall=-1,previousShot='',rainTime=0,lastRaceTime=-Infinity;
 return {update(race:RenderRace,camera:T.PerspectiveCamera,mode:string,seconds:number,reducedMotion:boolean,pixelsHigh:number,water=race.control?.wetness??0,inTraffic=false){
  const rain=precipitation[race.control?.rain??'dry']*(track.id==='spa-francorchamps'?T.MathUtils.smoothstep(water,.06,.55):1);
  const dt=seconds-lastWall;
  const onboard=mode.startsWith('cockpit')||mode.startsWith('tcam');
  const timeJump=!Number.isFinite(dt)||dt<0||dt>1||race.time<lastRaceTime;
  const cut=mode!==previousShot||timeJump;
  const car=race.cars[mode.endsWith('-b')?'b':'a'];
  if(onboard){
   const dir=track.tangentAt(car.distance);
   velocity.set(dir.x*car.speed,0,dir.z*car.speed);
  }else if(mode===previousShot&&dt>0&&dt<.35){
   velocity.subVectors(camera.position,previous).multiplyScalar(1/dt);
   // A fixed trackside mount jumps at the end of its shot.
   if(velocity.lengthSq()>140*140)velocity.set(0,0,0);
  }else velocity.set(0,0,0);
  previous.copy(camera.position);lastWall=seconds;previousShot=mode;lastRaceTime=race.time;
  if(dt>0&&dt<1)rainTime+=dt;
  drops.uniforms.pixelsHigh.value=pixelsHigh;drops.uniforms.clock.value=rainTime;drops.uniforms.strength.value=rain;
  drops.uniforms.travel.value.copy(velocity);
  drops.geometry.instanceCount=reducedMotion||mode==='showroom'?0:Math.round(rainBudget*rain);
  drops.mesh.visible=drops.geometry.instanceCount>0;
  if(drops.mesh.visible)lights.forEach((lamp,i)=>{
   drops.uniforms.lamps.value[i].set(lamp.position.x,lamp.position.y,lamp.position.z,lamp.intensity/1050);
  });
  if(mode==='showroom')spray.clear();else spray.update(race,camera.position,water,seconds,inTraffic);
  beads.update(onboard,cut,rain*.72+spray.immersion*.8,car.speed,timeJump?0:clamp(dt,0,.2),camera.aspect,reducedMotion?rain:null);
  return rain;
 },renderLens:beads.render,get beads(){return beads.count;},get drops(){return drops.geometry.instanceCount;},get spray(){return spray.count;},dispose(){beads.dispose();drops.dispose();spray.dispose();}};
}
