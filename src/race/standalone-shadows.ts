import {DoubleSide,InstancedMesh,Light,Mesh,MeshStandardMaterial,ShaderChunk,type Object3D,Matrix4,Quaternion,SkinnedMesh,Vector3,type Group,type PerspectiveCamera,
 type Scene,type Vector4,type WebGLRenderer,type WebGLRenderTarget} from 'three';
import type {DirectionalLight} from 'three';
import type {SunLight} from 'three/addons/lights/SunLight.js';
import {SunLightShadow} from 'three/addons/lights/SunLightShadow.js';
import type {CameraMode,RenderRace} from './scene';

const SHADOW_MAP_SIZE=[2048,1280,1024,768,512];

type ArrayUniform<T>={setValue:(gl:WebGLRenderingContext,values:T[])=>void};
const cachedArrays=new WeakSet<object>();

function cacheUniformArray<T extends {equals(other:T):boolean;copy(other:T):T;clone():T}>(entry:ArrayUniform<T>|undefined){
 if(!entry||cachedArrays.has(entry))return;
 const upload=entry.setValue,previous:T[]=[];
 cachedArrays.add(entry);
 entry.setValue=function(gl,values){
  if(previous.length===values.length&&values.every((v,i)=>v.equals(previous[i])))return;
  upload.call(this,gl,values);
  previous.length=values.length;
  for(let i=0;i<values.length;i++){
   const v=values[i];
   if(previous[i])previous[i].copy(v);
   else previous[i]=v.clone();
  }
 };
}

// A linked program retains both the cascade transforms and their split/fade
// vectors across material changes. Three uploads both arrays for each finish.
export function cacheCascadeUniforms(uniforms:unknown){
 const map=(uniforms as {map?:{sunShadowMatrix?:ArrayUniform<Matrix4>;sunShadowCascade?:ArrayUniform<Vector4>}}).map;
 cacheUniformArray(map?.sunShadowMatrix);
 cacheUniformArray(map?.sunShadowCascade);
}

// Back-facing paint and garage surfaces receive zero direct sunlight. Three
// still evaluates the shadow kernel and both BRDF lobes there. Preserve the
// independent clearcoat normal, which can face the sun on a grazing surface.
export function prepareSunLighting(scene:Scene,localLights=false){
 const begin=ShaderChunk.lights_fragment_begin;
 const start=begin.indexOf('#if ( NUM_SUN_LIGHTS > 0 )'),end=begin.indexOf('#if ( NUM_DIR_LIGHTS > 0 )',start);
 const sunlight=begin.slice(start,end)
  .replace('getSunLightInfo( sunLight, directLight );',`getSunLightInfo( sunLight, directLight );
   if (dot(geometryNormal,directLight.direction)>0. || dot(geometryClearcoatNormal,directLight.direction)>0.) {`)
  .replace('#pragma unroll_loop_end','}\n #pragma unroll_loop_end');
 // Venue surfaces already skip lights with zero attenuation. On the
 // night feeds apply the same test to the moving cars and garages. Avoid
 // evaluating two specular lobes for every distant resort or floodlight.
 const lights=localLights
  ?begin.replaceAll('RE_Direct( directLight,','if ( directLight.visible ) RE_Direct( directLight,')
  :begin.slice(0,start)+sunlight+begin.slice(end);
 // All five PCF taps rotate by the same noise angle. Rotate constant disk
 // offsets once using the same radius and golden angle as Three's kernel.
 const kernel=ShaderChunk.shadowmap_pars_fragment
  .replace('float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;',`float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
   float c=cos(phi),s=sin(phi);mat2 diskRotation=mat2(c,s,-s,c);`)
  .replace(/vogelDiskSample\( (\d), 5, phi \)/g,(_,number:string)=>{
   const i=Number(number),angle=i*2.399963229728653,r=Math.sqrt((i+.5)/5);
   return '(diskRotation*vec2('+(r*Math.cos(angle)).toFixed(9)+','+(r*Math.sin(angle)).toFixed(9)+'))';
  });
 const seen=new Set<MeshStandardMaterial>();
 scene.traverse(o=>{
  if(!(o instanceof Mesh))return;
  for(const m of Array.isArray(o.material)?o.material:[o.material]){
   if(!(m instanceof MeshStandardMaterial)||seen.has(m))continue;
   seen.add(m);
   const compile=m.onBeforeCompile,key=m.customProgramCacheKey();
   m.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',lights)
     .replace('#include <shadowmap_pars_fragment>',kernel);
   };
   m.customProgramCacheKey=()=>key+(localLights?'-floodlights':'-daylight');m.needsUpdate=true;
  }
 });
}

export class StandaloneSunShadow extends SunLightShadow {
 declare private readonly _cascadeData:Vector4[];
 cascades:1|2=2;
 rendering=false;

 override getViewportCount(){
  // WebGL allocates two uniform slots per sun even when we submit one tile.
  return this.rendering?this.cascades:super.getViewportCount();
 }

 override updateMatrices(light:Light,camera?:PerspectiveCamera){
  super.updateMatrices(light,camera);
  if(this.cascades===1){
   // Leave the far slot outside the sampled depth range. The existing fade
   // on the near cascade now blends to the baked lighting at its boundary.
   this._cascadeData[1].set(0,0,0,0);
  }
 }
}

export function standaloneShadowQuality(tier:number,mode:CameraMode,onboard:boolean){
 const aerial=mode==='helicopter'||mode==='flythrough';
 const wide=aerial||mode==='maggotts'||mode==='wing'||mode==='fanzone';
 const cascades:1|2=tier>=3&&!wide?1:2;
 const range=tier<2?(aerial?390:onboard?120:215):cascades===2?(wide?360:100):onboard?(tier===2?76:60):mode==='pits'?65:190;
 return {cascades,size:SHADOW_MAP_SIZE[tier],range};
}

export function warmStandalonePitShadows(renderer:WebGLRenderer,scene:Scene,camera:PerspectiveCamera,
 sun:DirectionalLight|SunLight,target:WebGLRenderTarget,distantSuit?:InstancedMesh,fieldRoot?:Group,rigid?:Object3D){
 const isBoot=(mesh:Scene['children'][number]):mesh is InstancedMesh=>
  mesh instanceof InstancedMesh&&mesh.name.endsWith(' pit Boot');
 const rig=scene.children.flatMap(object=>object.children).find(group=>group.children.some(isBoot));
 const boot=rig?.children.find(isBoot),suit=rig?.children.find(mesh=>mesh instanceof SkinnedMesh);
 if(!boot||!suit)return;
 // A close field car can introduce a double-sided instanced depth variant
 // late in the race, when the first stopped car enters the pit camera.
 const field=fieldRoot?.children.find((mesh):mesh is InstancedMesh=>
  mesh instanceof InstancedMesh&&mesh.name==='Field HelmetTint'&&!Array.isArray(mesh.material)&&mesh.material.side===DoubleSide);

 // Use the actual depth pass while the loading overlay is still up. The first
 // service otherwise blocks on distinct instanced and skinned shader links.
 const children=scene.children,previousTarget=renderer.getRenderTarget(),count=boot.count;
 const fieldState=field&&{count:field.count,before:field.onBeforeShadow,after:field.onAfterShadow};
 const shadowUpdate=renderer.shadowMap.autoUpdate,sunUpdate=sun.shadow.autoUpdate;
 const meshes=field?[boot,suit,field]:[boot,suit];
 const casters=[...meshes,...(rigid instanceof Mesh?[rigid]:[])].map(mesh=>({mesh,layers:mesh.layers.mask,culled:mesh.frustumCulled,visible:mesh.visible,castShadow:mesh.castShadow}));
 try{
  boot.count=1;
  if(field){field.count=1;field.onBeforeShadow=field.onAfterShadow=()=>{};}
  for(const {mesh} of casters){mesh.layers.set(2);mesh.frustumCulled=false;mesh.visible=mesh.castShadow=true;}
  scene.children=[...children.filter(object=>object instanceof Light),...casters.map(({mesh})=>mesh)];
  renderer.setRenderTarget(target);renderer.shadowMap.autoUpdate=true;sun.shadow.autoUpdate=true;
  renderer.render(scene,camera);
  if(distantSuit){
   // Warm the standalone instanced beauty variant with the same HDR target
   // and light uniforms it will use when the pit lane enters view.
   const {count,visible}=distantSuit;
   distantSuit.count=1;distantSuit.visible=true;
   scene.children=[...children.filter(object=>object instanceof Light),distantSuit];
   renderer.shadowMap.autoUpdate=false;
   try{renderer.render(scene,camera);}
   finally{distantSuit.count=count;distantSuit.visible=visible;}
  }
 }finally{
  scene.children=children;boot.count=count;
  if(field&&fieldState){field.count=fieldState.count;field.onBeforeShadow=fieldState.before;field.onAfterShadow=fieldState.after;}
  for(const {mesh,layers,culled,visible,castShadow} of casters){mesh.layers.mask=layers;mesh.frustumCulled=culled;mesh.visible=visible;mesh.castShadow=castShadow;}
  sun.shadow.autoUpdate=sunUpdate;renderer.shadowMap.autoUpdate=shadowUpdate;renderer.setRenderTarget(previousTarget);
 }
}

interface CasterPose {
 distance:number;
 offset:number;
 heading?:number;
 pitHeading?:number;
 impactYaw?:number;
 steering?:number;
 drs?:boolean;
 pit?:string;
 pitTime?:number;
 service?:number;
 finishTime?:number|null;
}

export function standaloneShadowMotion(){
 const eye=new Vector3(),focus=new Vector3(),orientation=new Quaternion(),sun=new Vector3();
 let fov=0,aspect=0,near=0,raceTime=-Infinity,safetyVisible=false;
 const casters:CasterPose[]=[];

 function changed(index:number,pose:CasterPose|undefined,travel:number){
  const saved=casters[index];
  if(!pose)return !!saved;
  return !saved||Math.abs(pose.distance-saved.distance)>=travel||Math.abs(pose.offset-saved.offset)>=travel||
   Math.abs((pose.heading??0)-(saved.heading??0))>=.02||Math.abs((pose.steering??0)-(saved.steering??0))>=.02||
   Math.abs((pose.pitHeading??0)-(saved.pitHeading??0))>=.02||Math.abs((pose.impactYaw??0)-(saved.impactYaw??0))>=.02||
   pose.drs!==saved.drs||pose.pit!==saved.pit||pose.finishTime!==saved.finishTime||
   (pose.pit==='stopped'&&(Math.abs((pose.pitTime??0)-(saved.pitTime??0))>=.05||Math.abs((pose.service??0)-(saved.service??0))>=.05));
 }

 function capture(index:number,pose:CasterPose|undefined){
  if(!pose)return;
  const saved=casters[index]??={distance:0,offset:0};
  const {distance,offset,heading,pitHeading,impactYaw,steering,drs,pit,pitTime,service,finishTime}=pose;
  Object.assign(saved,{distance,offset,heading,pitHeading,impactYaw,steering,drs,pit,pitTime,service,finishTime});
 }

 return {
  cut(camera:PerspectiveCamera){
   return camera.aspect!==aspect||camera.near!==near||eye.distanceToSquared(camera.position)>=30**2||
    Math.abs(orientation.dot(camera.quaternion))<Math.cos(24*Math.PI/360);
  },
  changed(race:RenderRace,camera:PerspectiveCamera,centre:Vector3,direction:Vector3,close:boolean,pitCrewActive:boolean,safetyOnTrack:boolean){
   const travel=close?.14:.60;
   const angle=close?.35:.65;
   const field=race.field;
   const safety=race.control?.safetyCar;
   return eye.distanceToSquared(camera.position)>=travel**2||focus.distanceToSquared(centre)>=travel**2||
    Math.abs(orientation.dot(camera.quaternion))<Math.cos(angle*Math.PI/360)||
    Math.abs(camera.fov-fov)>=.25||camera.aspect!==aspect||camera.near!==near||
    sun.distanceToSquared(direction)>=.001**2||race.time<raceTime||safetyOnTrack!==safetyVisible||
    (pitCrewActive&&race.time!==raceTime)||changed(0,race.cars.a,travel)||changed(1,race.cars.b,travel)||
    (safety?changed(2,safety,travel):Boolean(casters[2]))||
    (field?.length??0)!==casters.length-3||!!field?.some((car,i)=>changed(i+3,car,travel));
  },
  capture(race:RenderRace,camera:PerspectiveCamera,centre:Vector3,direction:Vector3,safetyOnTrack:boolean){
   eye.copy(camera.position);focus.copy(centre);orientation.copy(camera.quaternion);sun.copy(direction);
   fov=camera.fov;aspect=camera.aspect;near=camera.near;raceTime=race.time;safetyVisible=safetyOnTrack;
   capture(0,race.cars.a);capture(1,race.cars.b);
   const safety=race.control?.safetyCar;
   if(safety)capture(2,safety);
   else delete casters[2];
   casters.length=3+(race.field?.length??0);
   race.field?.forEach((car,i)=>capture(i+3,car));
  },
 };
}
