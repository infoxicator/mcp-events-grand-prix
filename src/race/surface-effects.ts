import * as T from 'three';
import {cornerService,serviceClock} from './pit-service';
import type {RenderRace} from './scene';
import type {Track} from './track';
import {pavementHeight} from './pavement';
import {surfaceAt} from './physics';
import {wheelStations} from './suspension';

type Puff={d:number;x:number;time:number;vx:number;vz:number;size:number;dust:number;seed:number};
const sides=[-1,1];
export function surfaceEffects(scene:T.Scene,track:Track,heightAt:(d:number)=>number){
 const capacity=320,puffs:Puff[]=Array.from({length:capacity},(_,i)=>({d:0,x:0,time:-Infinity,vx:0,vz:0,size:0,dust:0,seed:(i*17.73)%91}));
 // One billboard batch, stretched along the view projection of the tyre path.
 // Looking down the trail foreshortens it naturally; no point-size clamp.
 const geo=new T.InstancedBufferGeometry();
 const quad=new T.PlaneGeometry(1,1);geo.index=quad.index;geo.attributes=quad.attributes;
 const attribute=(name:string,width:number)=>{
  const buffer=new T.InstancedBufferAttribute(new Float32Array(capacity*width),width).setUsage(T.DynamicDrawUsage);
  geo.setAttribute(name,buffer);return buffer;
 };
 const pos=attribute('centre',3),attrib=attribute('puff',4),axis=attribute('trailAxis',3);
 const material=new T.ShaderMaterial({transparent:true,depthWrite:false,vertexShader:`
 attribute vec3 centre,trailAxis; attribute vec4 puff;varying vec3 vPuff;varying vec2 st;
 void main(){
  vec4 mv=modelViewMatrix*vec4(centre,1.);
  vec2 direction=(mat3(viewMatrix)*trailAxis).xy;
  mv.xy+=position.xy*puff.x*2.+direction*position.x*2.6*puff.x*sign(direction.x);
  gl_Position=projectionMatrix*mv;st=uv*2.-1.;vPuff=puff.yzw;
 }`,
 fragmentShader:`varying vec3 vPuff;varying vec2 st;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float noise(vec2 p){
  vec2 cell=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(cell),hash(cell+vec2(1,0)),f.x),mix(hash(cell+vec2(0,1)),hash(cell+1.),f.x),f.y);
 }
 void main(){
  vec2 q=st*vec2(2.4,1.9)+vPuff.z;
  q.y+=1.3*noise(q*.8);q.x+=.6*noise(q.yx-.4);
  float billow=.54*noise(q)+.30*noise(q*2.16)+.16*noise(q*4.32);
  float density=1.-smoothstep(.06,1.,length(st)+(.52-billow)*.89);
  if(density<.008)discard;
  vec3 smoke=mix(vec3(.32,.35,.40),vec3(.83,.80,.72),smoothstep(-.76,.8,st.y+.28*billow));
  vec3 tint=mix(mix(smoke,vec3(.37,.285,.19),clamp(vPuff.y,0.,1.)),vec3(.115,.112,.106),step(1.5,vPuff.y));
  if(vPuff.y>2.5)tint=vec3(.85,.93,1.);
  gl_FragColor=vec4(tint,density*(.28+.72*billow)*vPuff.x);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`});
 const mesh=new T.Mesh(geo,material);mesh.name='Tyre smoke';mesh.frustumCulled=false;mesh.renderOrder=2;geo.instanceCount=0;mesh.visible=false;scene.add(mesh);
 const marks=new T.InstancedMesh(new T.PlaneGeometry(.305,1),new T.MeshStandardMaterial({color:'#232426',roughness:.72,metalness:0,transparent:true,opacity:.76,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}),384);
 const markTime={value:0},laid=new T.InstancedBufferAttribute(new Float32Array(384),1).setUsage(T.DynamicDrawUsage);
 const pressure=new T.InstancedBufferAttribute(new Float32Array(384),1).setUsage(T.DynamicDrawUsage);
 marks.geometry.setAttribute('laid',laid);marks.geometry.setAttribute('pressure',pressure);
 marks.material.onBeforeCompile=shader=>{
  shader.uniforms.markTime=markTime;
  shader.vertexShader='attribute float laid,pressure; varying float load; uniform float markTime; varying float markFade; varying vec2 markUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nmarkUV=uv;load=pressure;markFade=1.-smoothstep(3.,16.,markTime-laid);');
  shader.fragmentShader='varying float load; varying float markFade; varying vec2 markUV;\n'+shader.fragmentShader.replace('#include <alphamap_fragment>','#include <alphamap_fragment>\nfloat edge=min(markUV.x,1.-markUV.x);float grain=fract(sin(dot(floor(markUV*vec2(31.,87.)),vec2(17.1,39.7)))*437.13);float centre=smoothstep(.04,.40,edge);diffuseColor.a*=markFade*(.49+.51*load)*(.58+.42*centre)*smoothstep(.095*grain,.14,edge);');
 };
 marks.name='Rubber skids';marks.count=0;marks.frustumCulled=false;marks.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(marks);
 const pose=new T.Object3D(),trail=new Float64Array(22).fill(NaN);const lastOffset=new Float64Array(22),lastYaw=new Float64Array(22),lastAxle=new Float64Array(22);let markIndex=0,lastMark=-Infinity;
 const fromPoint={x:0,z:0},toPoint={x:0,z:0},direction={x:0,z:0};
 const impactTime=new Float64Array(22).fill(-1);
 const position={x:0,z:0},tangent={x:0,z:0};
 const ribbons=new T.InstancedMesh(new T.PlaneGeometry(1,1,1,6),new T.MeshBasicMaterial({color:'#dce7ef',transparent:true,opacity:.15,depthWrite:false,side:T.DoubleSide}),44);
 ribbons.count=0;ribbons.frustumCulled=false;scene.add(ribbons);
 ribbons.material.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec2 st;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nst=uv;transformed.x+=.32*sin(uv.y*5.);transformed.z=.15*uv.y*uv.y;');
  shader.fragmentShader='varying vec2 st;\n'+shader.fragmentShader.replace('#include <alphamap_fragment>','#include <alphamap_fragment>\ndiffuseColor.a*=sin(st.y*3.14159)*smoothstep(0.,.5,min(st.x,1.-st.x));');
 };
 const launchStation=new Float64Array(22).fill(NaN),corner=cornerService(0,0);
 const previous:string[]=[],last=new Float64Array(22).fill(-100);let before=-Infinity,phase='',index=0,used=0;
 function emit(d:number,x:number,time:number,vx:number,vz:number,size:number,dust:number){
  used=Math.min(capacity,used+1);const puff=puffs[index];puff.d=d;puff.x=x;puff.time=time;puff.vx=vx;puff.vz=vz;puff.size=size;puff.dust=dust;index=(index+1)%capacity;
 }
 return {pools:[mesh,marks,ribbons],update(r:RenderRace,_height:number,highQuality=true){
  ribbons.count=0;
  const reset=before>r.time||phase!==r.phase&&(r.phase==='lobby'||r.phase==='lights');
  if(reset||r.time-lastMark>16){marks.count=0;markIndex=0;lastMark=-Infinity;}
  if(reset)impactTime.fill(-1);
  if(reset||r.phase!=='racing'||r.time-before>2){
   used=0;index=0;launchStation.fill(NaN);last.fill(-100);previous.length=0;trail.fill(NaN);
  }
  before=r.time;phase=r.phase;markTime.value=r.time;
  const carCount=phase==='racing'?Math.min(last.length,2+(r.field?.length??0)):0;
  for(let i=0;i<carCount;i++){
   const car=i===0?r.cars.a:i===1?r.cars.b:r.field![i-2];
   const pit=car.pit??'none',exit=pit==='exit'&&previous[i]==='stopped';previous[i]=pit;
   if(pit==='stopped')launchStation[i]=car.distance;
   const launch=pit==='exit'&&Math.abs(car.distance-launchStation[i])<3;
   const velocity=car.speed,lateral='lateralVelocity' in car?car.lateralVelocity??0:0;
   const locked=pit==='none'&&'lockup' in car&&(car.lockup??0)>.12;
   const wheelspin=pit==='none'&&'throttle' in car&&(car.throttle??0)>.85&&velocity>3&&velocity<14;
   const ground=pit==='none'&&Math.abs(car.offset)>track.trackHalfWidth(car.distance)+.6
    ?surfaceAt(track,car.distance,car.offset):'track';
   const dirt=ground==='gravel'||ground==='grass';
   const hit=car.lastImpact;
   const strength=hit?.strength??.55;
   const sliding=hit&&pit==='none'&&(hit.strength??0)>.18&&r.time>hit.time&&r.time-hit.time<.13+.38*strength;
   if(hit&&hit.time<=r.time&&r.time-hit.time<.75&&impactTime[i]!==hit.time&&strength>=.09){
    impactTime[i]=hit.time;
    const power=Math.sqrt(strength),rail=hit.source==='BARRIER';
    const total=Math.round((highQuality?(rail?14:8):4)*power);
    for(let j=0;j<total;j++){
     const lateral=rail&&hit.side?-hit.side*(.22+.18*j):Math.sin(j*2.4)*1.7;
     emit((hit.station??car.distance)-j*.09,hit.offset??car.offset,hit.time,lateral,
      (hit.speed??velocity)*(.08+.014*j),(.17+.035*j)*power,dirt?1:0);
    }
   }
   if(highQuality&&velocity>48&&(r.control?.wetness??0)>.32){
    for(const side of sides){
     const d=car.distance-3.8,p=track.pointAt(d,car.offset+side*.77,position),t=track.tangentAt(d,tangent);
     pose.position.set(p.x,heightAt(d)+.89,p.z);pose.rotation.set(-Math.PI/2,Math.atan2(t.x,t.z),0,'YXZ');
     pose.scale.set(.065,2.6,1);pose.updateMatrix();ribbons.setMatrixAt(ribbons.count++,pose.matrix);
    }
   }
   if((locked||wheelspin||dirt||launch||sliding)&&velocity>(launch?.1:2)){
    const front=locked||(sliding&&!hit.rear);
    const axle=wheelStations[front?0:2].z;
    const halfTrack=Math.abs(wheelStations[front?0:2].x);
    const yaw='heading' in car?car.heading??0:'impactYaw' in car?car.impactYaw??0:0;
    if(lastAxle[i]!==axle){trail[i]=NaN;lastAxle[i]=axle;}
    if(!launch&&r.time>last[i]){
     const dt=Math.min(.09,r.time-last[i]),spacing=dirt?1.05:.65;
     if(dt*velocity>=spacing||dt>=.06){
      const samples=Math.min(8,Math.max(1,Math.ceil(dt*velocity/spacing)));
      for(let j=0;j<samples;j++)for(const side of sides){
       const age=dt*j/samples,time=r.time-age,wobble=Math.sin(time*17+i);
       emit(car.distance+axle*Math.cos(yaw)+side*halfTrack*Math.sin(yaw)-velocity*age,car.offset+side*halfTrack*Math.cos(yaw)-axle*Math.sin(yaw),time,
        side*.34+wobble*.14,velocity*.48,.30+Math.abs(lateral)*.035,dirt?1:0);
      }
      last[i]=r.time;
     }
    }
    const travel=Number.isFinite(trail[i])?car.distance-trail[i]:.24;
    if(!dirt&&travel>.035&&travel<10){
     const continuing=Number.isFinite(trail[i]),priorYaw=continuing?lastYaw[i]:yaw;
     const priorOffset=continuing?lastOffset[i]:car.offset;
     for(const side of sides){
      const wheel=side*halfTrack;
      const start=car.distance-travel+axle*Math.cos(priorYaw)+wheel*Math.sin(priorYaw);
      const end=car.distance+axle*Math.cos(yaw)+wheel*Math.sin(yaw);
      const x0=priorOffset+wheel*Math.cos(priorYaw)-axle*Math.sin(priorYaw);
      const x1=car.offset+wheel*Math.cos(yaw)-axle*Math.sin(yaw);
      const a=track.pointAt(start,x0,fromPoint),b=track.pointAt(end,x1,toPoint);
      const h0=heightAt(start)+pavementHeight(track,start,x0),h1=heightAt(end)+pavementHeight(track,end,x1);
      const length=Math.hypot(b.x-a.x,b.z-a.z);
      // The road mesh is two centimetres above the survey. Position both
      // ends on that surface and follow camber through a lateral slide.
      pose.position.set((a.x+b.x)*.5,(h0+h1)*.5+.032,(a.z+b.z)*.5);
      pose.rotation.set(-Math.PI/2-Math.atan2(h1-h0,length),Math.atan2(b.x-a.x,b.z-a.z),0,'YXZ');
      pose.scale.set(1,Math.hypot(length,h1-h0)+.013,1);pose.updateMatrix();
      pressure.setX(markIndex,T.MathUtils.clamp(sliding?strength:'brake' in car?car.brake??.6:.6,0,1));pressure.needsUpdate=true;laid.setX(markIndex,r.time);laid.needsUpdate=true;lastMark=r.time;
      marks.setMatrixAt(markIndex,pose.matrix);markIndex=(markIndex+1)%384;marks.count=Math.min(384,marks.count+1);
     }marks.instanceMatrix.needsUpdate=true;trail[i]=car.distance;lastOffset[i]=car.offset;lastYaw[i]=yaw;
    }else if(!Number.isFinite(travel)||travel<0||travel>=10){trail[i]=car.distance;lastOffset[i]=car.offset;lastYaw[i]=yaw;}
   }else trail[i]=NaN;
   if(exit)for(let n=0;n<8;n++)emit(car.distance-2,car.offset+(n%2?-.83:.83),r.time,Math.sin(n)*.6,-1.6-n*.1,.27,0);
   if(r.time-last[i]<.09||pit!=='stopped')continue;
   const seconds='pitTime' in car?(car.pitTime??0):2.6-('service' in car?car.service??0:0);
   const clock=serviceClock({distance:car.distance,pitTime:seconds,totalStop:'totalStop' in car?car.totalStop:2.6});
   for(const [j,w] of wheelStations.entries()){
    const stage=cornerService(clock,j,corner);
    if(stage.gun>.62&&((clock>.2&&clock<.67)||(clock>1.62&&clock<2.04))){
     emit(car.distance+w.z,car.offset-w.x,r.time,-Math.sign(w.x)*2.1,.18,.12,3);
     emit(car.distance+w.z,car.offset-w.x,r.time,-Math.sign(w.x)*.66,.07,.085,2);last[i]=r.time;
    }
   }
  }
  let n=0;
  for(let i=0;i<used;i++){const puff=puffs[i],age=r.time-puff.time;const life=puff.dust===3?.23:puff.dust===2?.58:1.25;if(age<0||age>life)continue;
   const d=puff.d+puff.vz*(-Math.expm1(-age*2.4)/2.4),p=track.pointAt(d,puff.x+puff.vx*age,toPoint);
   pos.setXYZ(n,p.x,heightAt(d)+(puff.dust>=2?.36:.16)+age*(.58+.46*Math.sin(puff.d*.53+age*2.7)+.22*Math.cos(puff.seed*1.71)),p.z);
   const t=track.tangentAt(d,direction);axis.setXYZ(n,t.x,.20*Math.sin(puff.d*.37)*Math.min(1,age*3.),t.z);
   attrib.setXYZW(n++,puff.size+age*(.71+.20*Math.sin(puff.d*.47)),.44*(.25+.75*Math.min(1,age/.044))*(1-age/life)**1.4,puff.dust,puff.seed+age*.29);
  }
  ribbons.visible=ribbons.count>0;if(ribbons.count)ribbons.instanceMatrix.needsUpdate=true;
  geo.instanceCount=n;mesh.visible=n>0;if(n){pos.needsUpdate=true;attrib.needsUpdate=true;axis.needsUpdate=true;}
 },dispose(){ribbons.removeFromParent();ribbons.geometry.dispose();ribbons.material.dispose();ribbons.dispose();marks.removeFromParent();marks.material.dispose();marks.geometry.dispose();marks.dispose();mesh.removeFromParent();geo.dispose();material.dispose();}};
}
