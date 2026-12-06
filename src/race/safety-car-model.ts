import {MeshResources} from './mesh-resources';
import * as T from 'three';
import gtURL from './assets/safety-gt.glb.gz?url';
import {embeddedGLB} from './embedded-glb';

export const safetyWheelStations=[{x:-.91,z:1.49},{x:.91,z:1.49},{x:-.91,z:-1.49},{x:.91,z:-1.49}] as const;

export function createSafetyCar(night=false,beaconLight=night){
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
 const strobe=beaconLight?new T.PointLight('#ffad24',0,.64,2):null;
 if(strobe){strobe.position.set(0,1.45,-.19);car.add(strobe);}
 void embeddedGLB(gtURL,true,loading.signal).then(g=>{
  if(disposed){new MeshResources().collect(g.scene).dispose();return;}
  g.scene.traverse(o=>{
   if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}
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
  strobe?.dispose();new MeshResources().collect(car).dispose();car.clear();wheels.length=0;banks.length=0;signal=undefined;
 },flash(time:number,distance:number,green=false,highQuality=true){
  if(disposed)return;
  const pulse=Math.floor(time*12);
  if(signal){signal.emissive.setRGB(green?.02:1,green?1:.38,.014);signal.color.copy(signal.emissive);}
  if(strobe){
   // Confine the flash to the lightbar and roof. The ground is 1.45 m below it.
   strobe.position.x=pulse%4<2?-.24:.24;
   strobe.visible=highQuality;strobe.color.setHex(green?0x37ff52:0xffad24);strobe.intensity=pulse%2?0:.30;
  }
  if(banks.length===2){banks[0].visible=pulse%4<2;banks[1].visible=!banks[0].visible;}
  for(const wheel of wheels)wheel.rotation.x=distance/.35;
 }};
}
