import {MeshResources} from './mesh-resources';
import * as T from 'three';
import gtURL from './assets/safety-gt.glb.gz?url';
import {embeddedGLB} from './embedded-glb';
import type {CarReflections} from './circuit-reflections';

export const safetyWheelStations=[{x:-.91,z:1.49},{x:.91,z:1.49},{x:-.91,z:-1.49},{x:.91,z:-1.49}] as const;

export function signalBank(time:number,green=false,steady=false){
 // Keep one bank lit through each changeover. Both illuminate together
 // for the release signal and for drivers who prefer reduced motion.
 return steady||green?0:Math.floor(time*4)%2===0?-1:1;
}

// Tiny lens halos stay readable at a distance. The body occludes the
// far emitters and no additional scene lights need to be compiled.
function signalLenses(){
 const geometry=new T.BufferGeometry();
 const emitters:number[]=[];
 for(const side of [-1,1])emitters.push(
  side*.29,1.45,-.329,side*.29,1.45,-.051,
  side*.303,1.018,-2.30,side*.445,.427,2.33,
  side*.571,1.448,-.19,side*.29,1.515,-.19,
 );
 geometry.setAttribute('position',new T.Float32BufferAttribute(emitters,3));
 const material=new T.ShaderMaterial({
  uniforms:{bank:{value:0},pixelHeight:{value:1},tint:{value:new T.Color()}},
  transparent:true,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false,
  vertexShader:`uniform float bank,pixelHeight;
   varying float strength;
   void main(){
    vec4 clip=projectionMatrix*modelViewMatrix*vec4(position,1.);
    float pixels=.36*pixelHeight*projectionMatrix[1][1]/max(.5,clip.w);
    strength=bank*position.x<0.?0.:smoothstep(.7,5.,pixels);
    gl_PointSize=clamp(pixels,6.,190.);
    gl_Position=clip;
   }`,
  fragmentShader:`uniform vec3 tint;
   varying float strength;
   void main(){
    vec2 q=gl_PointCoord*2.-1.;
    float r2=dot(q,q);
    float halo=.24*exp(-5.2*r2)+.38*exp(-28.*r2);
    gl_FragColor=vec4(tint,strength*halo);
   }`,
 });
 const lamps=new T.Points(geometry,material),viewport=new T.Vector4();
 lamps.name='Safety light optics';
 lamps.onBeforeRender=renderer=>{material.uniforms.pixelHeight.value=renderer.getCurrentViewport(viewport).w;};
 return lamps;
}

export function createSafetyCar(night=false,withLenses=true,reflections?:CarReflections){
 const car=new T.Group();
 car.name='Safety car';car.visible=false;
 const loading=new AbortController(),wheels:T.Object3D[]=[];
 let disposed=false,ready=false,error:string|undefined;
 const banks:T.Object3D[]=[];
 let signal:T.MeshStandardMaterial|undefined;
 // A soft contact patch anchors the tyres in camera modes with cached sun shadows.
 const contact=new T.Mesh(new T.PlaneGeometry(2.5,4.9),new T.ShaderMaterial({
  transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,
  vertexShader:'varying vec2 st;void main(){st=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:'varying vec2 st;void main(){gl_FragColor=vec4(0.,0.,0.,.49*(1.-smoothstep(.65,1.,max(abs(st.x),abs(st.y)))));}',
 }));
 contact.rotation.x=-Math.PI/2;contact.position.y=.012;car.add(contact);
 if(night){
  // Both dipped beams share one ground patch. Its near edge clears the nose.
  const beams=new T.Mesh(new T.PlaneGeometry(8,12),new T.ShaderMaterial({
   transparent:true,depthWrite:false,blending:T.AdditiveBlending,
   polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
   vertexShader:'varying vec2 road;void main(){road=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:`varying vec2 road;
    void main(){
     float metres=(1.-road.y)*12., lateral=abs((road.x-.5)*8.);
     float width=.23+.16*metres, offset=(lateral-.76-.035*metres)/width;
     float beam=exp(-1.8*offset*offset)*smoothstep(0.,1.1,metres)*(1.-smoothstep(2.,11.8,metres));
     gl_FragColor=vec4(.70,.83,1.,.14*beam);
    }`,
  }));
  beams.name='Dipped headlight pools';beams.rotation.x=-Math.PI/2;beams.position.set(0,.037,8.4);
  car.add(beams);
 }
 const lenses=withLenses?signalLenses():undefined;
 if(lenses)car.add(lenses);
 void embeddedGLB(gtURL,true,loading.signal).then(g=>{
  if(disposed){new MeshResources().collect(g.scene).dispose();return;}
  g.scene.traverse(o=>{
   if(o instanceof T.Mesh){
    o.castShadow=!o.material.transparent&&!o.name.startsWith('Beacon');
    o.receiveShadow=true;
    if(o.name==='Podium_green')reflections?.bind(o.material);
   }
   if(/^Wheel[FR][LR]$/.test(o.name))wheels.push(o);
   if(o instanceof T.Mesh&&(o.name==='BeaconL'||o.name==='BeaconR')){
    banks[o.name==='BeaconL'?0:1]=o;signal=o.material as T.MeshStandardMaterial;
   }
  });
  car.add(g.scene);ready=true;
 }).catch(reason=>{if(!disposed)error=String(reason);});
 return {car,get ready(){return ready;},get error(){return error;},dispose(){
  if(disposed)return;
  disposed=true;ready=false;loading.abort();car.removeFromParent();
  new MeshResources().collect(car).dispose();car.clear();wheels.length=0;banks.length=0;signal=undefined;
 },flash(time:number,distance:number,green=false,highQuality=true,offset=0,steering=0,steady=false){
  if(disposed)return;
  const bank=signalBank(time,green,steady);
  reflections?.update(distance,offset,false);
  if(signal){
   signal.emissive.setRGB(green?.025:1,green?1:.235,green?.064:.005);
   signal.emissiveIntensity=(night?3.25:5.1)*(bank===0?.72:1);
   signal.color.copy(signal.emissive);
  }
  if(lenses&&signal){
   lenses.visible=highQuality;
   lenses.material.uniforms.bank.value=bank;
   lenses.material.uniforms.tint.value.copy(signal.emissive).multiplyScalar(night?.64:.45);
  }
  if(banks.length===2){banks[0].visible=bank<=0;banks[1].visible=bank>=0;}
  for(const wheel of wheels)wheel.rotation.set(distance/.35,wheel.position.z>0?steering:0,0,'YXZ');
 }};
}
