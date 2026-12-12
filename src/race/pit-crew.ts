import {unbranded,teamName} from './branding';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {MeshResources} from './mesh-resources';
import {pitHoses} from './pit-hoses';
import {pitDisplay} from './pit-display';
import * as T from 'three';
import {embeddedGLB} from './embedded-glb';
import {batchedServiceSuits,serviceSuit,suitFabric} from './service-suit';
import suitURL from './assets/service-suit.glb.gz?url';
import farSuitURL from './assets/service-suit-far.glb.gz?url';
import library from './assets/pit-equipment.glb.gz?url';
import type {Track} from './track';
import {circuitHeight} from './elevation';
import {pavementHeight} from './pavement';
import {cornerLocked,cornerService,frontJackPose,jackLift,pitBox,canRelease,serviceClock,ramp,type PitTelemetry} from './pit-service';
import {pitBoxOffset,garageBay,type Constructor} from './pit-service';
import {compoundColors,constructors,grid} from './grid';
import {wheelStations} from './suspension';

const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const up=V(0,1),identity=new T.Quaternion(),unit=V(1,1,1);
const colour=(compound='medium')=>compoundColors[compound]??compoundColors.medium;
const playerDrivers=new Set(grid.filter(entry=>entry.seat).map(entry=>entry.code));
const socketLength=.312;
const jackPivotY=.09,jackReach=.475,jackArmRise=.015,jackPadRadius=.022;
const jackRestAngle=Math.atan2(jackArmRise,jackReach),jackArmLength=Math.hypot(jackArmRise,jackReach);

/** One instance batch per Blender part. All service poses are calculated in box-local metres. */
export function pitCrew(scene:T.Scene,track:Track,sidewallInk:T.Texture){
 const loadingAssets=new AbortController();
 const boxOffset=pitBoxOffset(track);
 const root=new T.Group();scene.add(root);
 const resources=new MeshResources();
 const groups=new Map<Constructor,T.Group>(),kits=new Map<T.Group,Map<string,T.InstancedMesh>>();
 let disposed=false,ready=false,error:string|undefined;
 const bays=new Map(Object.keys(garageBay).map(key=>{
  const team=key as Constructor,box=pitBox(track,team);
  return [team,{box,point:track.pointAt(box),forward:track.tangentAt(box),height:circuitHeight(track.id,box),
   grade:Math.atan2(circuitHeight(track.id,box-3)-circuitHeight(track.id,box+3),6),
   outlets:wheelStations.map(w=>{
    const p=track.pointAt(box+w.z,boxOffset-Math.sign(w.x)*.9);
    return V(p.x,circuitHeight(track.id,box+w.z)+2.97,p.z);
   })}];
 }));
 const hoses=new Map<T.Group,ReturnType<typeof pitHoses>>();
 const displays=new Map<Constructor,ReturnType<typeof pitDisplay>>();
 const freeGroups:T.Group[]=[];
 const fabrics=new Map<Constructor,T.MeshStandardMaterial>();
 const fabricUploads:T.Texture[]=[];

 const crews=new Map<T.Group,ReturnType<typeof serviceSuit>[]>();
 const distantGear=new Map<T.Group,ReturnType<typeof batchDistantGear>>();
 const suitBatches=new Map<T.Group,ReturnType<typeof batchedServiceSuits>>();
 const releases=new Map<Constructor,{start:number;car:PitTelemetry;driver?:string;idleSlot:number}>();
 const compactTools=new WeakSet<T.Group>();
 const heldPoses=new WeakMap<T.Group,{slot:number;time:number;team:Constructor;phase:PitTelemetry['pit'];driver:string|undefined}>();
 let farSuit:T.BufferGeometry|undefined;
 const gearLods=new Map<string,{far:T.BufferGeometry;full:T.BufferGeometry}>();
 let build:((team:Constructor)=>T.Group)|undefined;
 const suitLod=import.meta.env.MCP_APP!=='true';
 const loaded=Promise.allSettled([embeddedGLB(library,true,loadingAssets.signal),embeddedGLB(suitURL,true,loadingAssets.signal),
  ...(suitLod?[embeddedGLB(farSuitURL,true,loadingAssets.signal)]:[]),
 ]).then(results=>{
  for(const result of results)if(result.status==='fulfilled')resources.collect(result.value.scene);
  const [kitResult,suitResult]=results;
  if(disposed||kitResult.status==='rejected'||suitResult.status==='rejected'){
   resources.dispose();
   if(!disposed)throw (kitResult.status==='rejected'?kitResult.reason:suitResult.status==='rejected'?suitResult.reason:undefined);
   return;
  }
  const gltf=kitResult.value,source=suitResult.value.scene.getObjectByName('ServiceSuit') as T.SkinnedMesh;
  if(import.meta.env.MCP_APP!=='true'){
   const far=results[2];
   if(far?.status==='fulfilled'){
    farSuit=(far.value.scene.getObjectByName('ServiceSuit') as T.SkinnedMesh).geometry;
    for(const name of ['SpareWheel','Boot','Glove','GloveLeft','Helmet','SocketGun','JackFoot','RearJackFoot','ReleaseHousing']){
     const mesh=far.value.scene.getObjectByName(name+'Far'),source=gltf.scene.getObjectByName(name);
     if(mesh instanceof T.Mesh&&source instanceof T.Mesh)gearLods.set(name,{far:mesh.geometry,full:source.geometry});
    }
   }
  }
  const signs=[...[unbranded?'RACE CONTROL':'FIA RACE CONTROL','MEDICAL CENTRE',unbranded?'TYRE SERVICE':'PIRELLI'].map((name,bay)=>({name,box:track.PIT_STOP-200+28*bay,stripe:'#849099'})),
   ...(Object.keys(garageBay) as Constructor[]).map(name=>({name:teamName(name),box:pitBox(track,name),stripe:constructors[name][0]}))];
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=64*signs.length;
  const ctx=canvas.getContext('2d')!,panels:T.BufferGeometry[]=[];
  for(const [row,{name,box,stripe}] of signs.entries()){
   ctx.setTransform(1,0,0,1,0,64*row);ctx.fillStyle='#181a1c';ctx.fillRect(0,0,1024,64);
   ctx.fillStyle=stripe;ctx.fillRect(0,0,1024,9);ctx.fillRect(0,55,1024,9);
   ctx.textAlign='center';ctx.fillStyle='#ffffff';ctx.font='bold 41px Arial';ctx.fillText(name.toUpperCase(),512,48);
   const drivers=grid.filter(entry=>entry.team===name);ctx.font='bold 29px Arial';
   drivers.forEach((driver,i)=>ctx.fillText(driver.number+'  '+driver.code,i===0?100:924,46));

   // Adjacent boards share an edge on the surveyed grade and curvature of the pit lane.
   const panel=new T.PlaneGeometry(28,.75,4,1),positions=panel.getAttribute('position');
   const uv=panel.getAttribute('uv');
   for(let i=0;i<uv.count;i++)uv.setY(i,(signs.length-row-1+uv.getY(i))/signs.length);
   for(let i=0;i<positions.count;i++){
    const station=box-positions.getX(i)*track.PIT_SIDE,point=track.pointAt(station,24.10*track.PIT_SIDE);
    positions.setXYZ(i,point.x,circuitHeight(track.id,station)+4.31+positions.getY(i),point.z);
   }
   panel.computeVertexNormals();
   panels.push(panel);
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const sign=new T.Mesh(mergeGeometries(panels),new T.MeshStandardMaterial({map,emissiveMap:map,emissive:'#ffffff',emissiveIntensity:track.night?.54:.16,roughness:.48}));
  sign.name='Garage fascia signs';root.add(sign);
  for(const panel of panels)panel.dispose();
  for(const name of Object.keys(garageBay) as Constructor[]){
   const d=pitBox(track,name),t=track.tangentAt(d);
   displays.set(name,pitDisplay(scene,track.pointAt(d,20.84*track.PIT_SIDE),circuitHeight(track.id,d)+2.9,Math.atan2(t.x,t.z)+track.PIT_SIDE*Math.PI/2,teamName(name)));
  }
  for(const team of Object.keys(garageBay) as Constructor[]){
   const {fabric,patch}=suitFabric(source.material as T.MeshStandardMaterial,team);
   fabrics.set(team,fabric);resources.material(fabric);fabricUploads.push(patch);
  }
  build=team=>{
   const group=new T.Group(),kit=new Map<string,T.InstancedMesh>();
   group.visible=false;root.add(group);
   // Three also traverses invisible groups when updating world matrices.
   // A pooled rig only needs its bones and equipment placed during service.
   const updatePose=group.updateMatrixWorld;
   group.updateMatrixWorld=function(force){if(this.visible)updatePose.call(this,force);};
   gltf.scene.traverse(o=>{if(!(o instanceof T.Mesh))return;
    if(['Torso','Arm','Leg','AirHose'].includes(o.name))return;
    const material:T.MeshStandardMaterial=['Helmet','PitVisor'].includes(o.name)?
     new T.MeshPhysicalMaterial({clearcoat:1,clearcoatRoughness:.12}):o.material.clone();
    if(o.name==='Helmet'){
     material.vertexColors=false;material.color.set(constructors[team][0]);material.metalness=.22;
     const stripe={value:new T.Color(constructors[team][1])};material.userData.stripe=stripe;
     material.onBeforeCompile=shader=>{
      shader.uniforms.crewStripe=stripe;
      shader.vertexShader='varying vec3 shell;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nshell=position;');
      shader.fragmentShader='uniform vec3 crewStripe;varying vec3 shell;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       // Visor seal continues behind the ear cups into the rear exhaust.
       float sweep=shell.y+.17*shell.z;
       float trim=abs(sweep-.125);
       float crown=smoothstep(.18,.19,shell.y);
       vec3 graphite=vec3(.008,.011,.016);
       diffuseColor.rgb=mix(diffuseColor.rgb,graphite,1.-smoothstep(.019,.023,trim));
       diffuseColor.rgb=mix(diffuseColor.rgb,crewStripe,.8*(1.-smoothstep(.002,.005,abs(trim-.026))));
       if(shell.z<-.065){
        vec2 vent=abs(vec2(abs(shell.x)-.036,shell.y-.192));
        float slot=length(vec2(max(0.,vent.x-.012),abs(vent.y-.007)));
        diffuseColor.rgb=mix(diffuseColor.rgb,graphite,1.-smoothstep(.003,.005,slot));
       }
       float band=abs(abs(shell.x)-.047);
       float width=max(.0005,fwidth(shell.x));
       float stripe=1.-smoothstep(.010,.012+width,band);
       float keyline=1.-smoothstep(.001,.002+width,abs(band-.016));
       diffuseColor.rgb=mix(diffuseColor.rgb,crewStripe,crown*stripe);
       diffuseColor.rgb*=1.-.78*crown*keyline;
       diffuseColor.rgb=mix(vec3(.008,.009,.012),diffuseColor.rgb,smoothstep(.054,.065,shell.y));`)
       .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(.82,.31,smoothstep(.054,.065,shell.y));`);
     };material.customProgramCacheKey=()=>'constructor-helmet-stripe';
    }
    material.roughness=o.name==='Helmet'?.24:.85;
    if(/Jack|SocketGun|HoseBoom/.test(o.name)){material.metalness=.72;material.roughness=.35;}
    if(o.name==='Boot'||o.name.startsWith('Glove')){
     const boot=o.name==='Boot';
     material.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 gear;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngear=position;');
      shader.fragmentShader='varying vec3 gear;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       vec3 leather=vec3(.012,.015,.019);
       ${boot?`
        float welt=gear.y-.013-.18*max(0.,gear.z-.12);
        float ankle=max(.067-gear.y,gear.z-.063);
        float heel=smoothstep(.002,.007,abs(gear.z+.027-.33*gear.y));
        vec3 upper=mix(leather*2.2,leather,heel);
        upper=mix(upper,diffuseColor.rgb,.72*(1.-smoothstep(.0,.004,ankle)));
        upper=mix(upper,vec3(.37,.39,.38),1.-smoothstep(.001,.004,abs(welt-.007)));
        diffuseColor.rgb=mix(leather*.34,upper,smoothstep(-.002,.002,welt));`:`
        float grip=smoothstep(.028,.041,gear.z);
        float cuff=1.-smoothstep(-.012,-.007,gear.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,leather,max(grip,cuff));
        diffuseColor.rgb*=.76+.24*smoothstep(.001,.006,abs(gear.y-.006));`}
      `);
     };
     material.customProgramCacheKey=()=>boot?'service-boot':'service-glove';
    }
    if(o.name==='SpareWheel'){
     material.roughness=.66;material.metalness=.13;
     material.onBeforeCompile=shader=>{
      shader.uniforms.sidewallInk={value:sidewallInk};
      shader.vertexShader='varying vec3 wheelLocal;varying float tread;\n'+shader.vertexShader
       .replace('#include <begin_vertex>','#include <begin_vertex>\nwheelLocal=position;tread=0.;\n#ifdef USE_INSTANCING_COLOR\ntread=instanceColor.b;\n#endif')
       .replace('#include <color_vertex>','#include <color_vertex>\nvColor.rgb=color.rgb;');
      shader.fragmentShader='uniform sampler2D sidewallInk;varying vec3 wheelLocal;varying float tread;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       float r=length(wheelLocal.yz);
       if(r>.235&&abs(wheelLocal.x)>.125){
        vec2 coord=.5+vec2(-sign(wheelLocal.x)*wheelLocal.z,wheelLocal.y)/.729;
        float ink=texture2D(sidewallInk,coord).r;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.9),clamp((ink-.018)/.879,0.,1.));
       }
       if(tread>.1&&r>.343){
        float cuts=sin(atan(wheelLocal.y,wheelLocal.z)*(tread>.7?42.:28.)+abs(wheelLocal.x)*52.);
        diffuseColor.rgb*=.4+.6*smoothstep(-.50,-.13,cuts);
       }`);
     };
    }
    if(o.name==='SocketGun'){
     material.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
       vColor.rgb=color.rgb;
       #ifdef USE_INSTANCING_COLOR
       if(position.z>.208&&position.z<.223&&color.r>.90)vColor.rgb=instanceColor*3.;
       #endif`);
     };
    }
    if(o.name==='JackHandle'){
     material.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>','#include <color_vertex>\nvColor.rgb=color.rgb;')
       .replace('#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING_COLOR
         if(color.r>color.g*3.){
          float angle=-.66*instanceColor.r;
          vec2 hinge=vec2(.82,-.69);
          transformed.yz=hinge+mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*(transformed.yz-hinge);
         }
        #endif`);
     };
    }
    if(o.name==='PitVisor'&&material instanceof T.MeshPhysicalMaterial){
     material.vertexColors=true;material.color.set('#b7c9d4');material.metalness=.73;material.roughness=.09;
     material.iridescence=.36;material.iridescenceIOR=1.38;material.iridescenceThicknessRange=[270,360];
     material.envMapIntensity=1.32;
    }
    const batch=new T.InstancedMesh(o.geometry,o.name==='ReleaseLens'?new T.MeshBasicMaterial({toneMapped:false}):material,o.name==='SoleContact'?88:48);batch.name=team+' pit '+o.name;
    batch.setColorAt(0,new T.Color(0xffffff));batch.count=0;batch.boundingSphere=new T.Sphere(V(2,1,0),10);
    batch.matrixAutoUpdate=false;batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batch.castShadow=['Helmet','Boot','JackFoot','JackHandle','SpareWheel','ServiceNose'].includes(o.name);
    if(batch.castShadow&&!material.alphaTest&&!material.alphaToCoverage){
     // WebGLShadowMap inherits the beauty colour map before each caster draw.
     // Opaque tools use only their geometry for depth, even on painted parts.
     batch.onBeforeShadow=(_renderer,_object,_camera,_shadowCamera,_geometry,depth)=>{
      if(depth instanceof T.MeshDepthMaterial)depth.map=null;
     };
    }
    batch.receiveShadow=true;
    if(o.name==='ReleaseLens')material.dispose();
    if(o.name==='SoleContact'){
     batch.castShadow=false;batch.receiveShadow=false;material.transparent=true;
     material.depthWrite=false;material.polygonOffset=true;material.polygonOffsetFactor=-2;
     material.onBeforeCompile=shader=>{
      shader.vertexShader='varying float contactWeight;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncontactWeight=instanceColor.r;');
      shader.fragmentShader='varying float contactWeight;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
       outgoingLight=vec3(.002,.003,.004);
       diffuseColor.a=min(.84,1.38*diffuseColor.a)*contactWeight;
       #include <opaque_fragment>`);
     };
    }
    kit.set(o.name,batch);group.add(batch);
   });
   for(const name of ['Helmet','Boot','Glove','SocketGun','JackFoot','JackHandle','SpareWheel','CompoundBand','SoleContact'])
    if(!kit.has(name))throw Error('Missing Blender service part '+name);
   const people=Array.from({length:20},(_,i)=>serviceSuit(source,fabrics.get(team)!,.96+.08*((i*13)%20)/19,suitLod));
   crews.set(group,people);for(const actor of people)group.add(actor.mesh);
   if(farSuit){
    const distant=batchedServiceSuits(farSuit,people,fabrics.get(team)!);
    suitBatches.set(group,distant);group.add(distant.mesh);
    const gear=batchDistantGear(kit);group.add(gear.mesh);distantGear.set(group,gear);
   }
   const lines=pitHoses();group.add(lines.mesh);hoses.set(group,lines);
   kits.set(group,kit);return group;
  }
  // Adjacent stops often enter view together. Allocate their skeletons and
  // instance buffers while the loading overlay is up.
  const reserve:Constructor[]=farSuit?['Ferrari','Mercedes','McLaren','Williams','Alpine','Haas']:['Ferrari','Mercedes'];
  for(const team of reserve)freeGroups.push(build(team));
  ready=true;
 }).catch(e=>{error=String(e);console.error('Blender pit equipment failed',e)});
 const m=new T.Matrix4(),boxInverse=new T.Matrix4(),tint=new T.Color(),oldTyre:Partial<Record<Constructor,string>>={};
 const lastStop:Partial<Record<Constructor,{offset:number;yaw:number;repair:boolean}>>={};
 const vectors=Array.from({length:176},()=>new T.Vector3());
 const rotations=Array.from({length:32},()=>new T.Quaternion());
 const valveTint=new T.Color();
 const lampColours=['#ff3127','#ffb432','#52ff79','#427bff'];
 const lift={front:0,rear:0,dropBounce:0};
 const corner=cornerService(0,0),jackPose=frontJackPose(0);
 let vectorIndex=0,rotationIndex=0;
 function scratch(x=0,y=0,z=0){const v=vectors[vectorIndex]??=new T.Vector3();vectorIndex++;return v.set(x,y,z);}
 function rotation(){const q=rotations[rotationIndex]??=new T.Quaternion();rotationIndex++;return q;}
 const euler=new T.Euler(),sides=[-1,1],reserveStations=[.78,-3.13];
 // Bone matrices copy their inputs. Release each actor's temporary span before posing the next.
 const gripPoints=[new T.Vector3(),new T.Vector3()];
 function handsAt(left:T.Vector3,right:T.Vector3){gripPoints[0]=left;gripPoints[1]=right;return gripPoints;}
 const roleGear={
  gun:{glove:'#647783',boot:'#687783'},
  carrier:{glove:'#f0d7af',boot:'#aa8d71'},
  jack:{glove:'#e8b25d',boot:'#d3c8ad'},
  steady:{glove:'#929ca1',boot:'#929ca1'},
 };
 const poseFrame={entry:false,gap:0,time:0,standby:0};
 const actorBounds=new T.Sphere();
 let actorFrustum:T.Frustum|undefined,actorMatrix:T.Matrix4,batchedActors:ReturnType<typeof batchedServiceSuits>|undefined;
 function mount(hips:T.Vector3,torso:T.Quaternion,x:number,y:number,z:number){return scratch(x,y,z).applyQuaternion(torso).add(hips);}
 // The gear shares one indexed surface across bays. Its vertex slot selects
 // a rigid pose and role colour, so a glove costs no separate driver draw.
 let toolSurface:T.BufferGeometry|undefined;
 function gearPrototype(name:string,source:T.BufferGeometry){
  // The near and far libraries use different glTF normal encodings. Give
  // the shared vertex buffer one layout, dropping the unused kit UVs.
  const result=new T.BufferGeometry(),normal=source.getAttribute('normal'),color=source.getAttribute('color');
  const normals=new T.Int8BufferAttribute(normal.count*3,3,true),colors=new T.Uint8BufferAttribute(normal.count*3,3,true);
  for(let i=0;i<normal.count;i++){
   normals.setXYZ(i,normal.getX(i),normal.getY(i),normal.getZ(i));
   if(name==='Helmet'||!color)colors.setXYZ(i,1,1,1);
   else colors.setXYZ(i,color.getX(i),color.getY(i),color.getZ(i));
  }
  result.setAttribute('position',source.getAttribute('position'));result.setAttribute('normal',normals);
  result.setAttribute('color',colors);result.setIndex(source.index);
  return result;
 }
 function batchDistantGear(kit:Map<string,T.InstancedMesh>){
  const counts:Record<string,number>={Boot:40,Glove:20,GloveLeft:20,Helmet:20,JackCradle:3,JackFoot:2,JackHandle:3,
   JackLiftArm:3,RearJackFoot:1,ReleaseController:1,ReleaseHousing:1,ServiceNose:1,SocketGun:4,SpareWheel:8,CompoundBand:8};
  const ranges=new Map<string,{start:number;used:number;last:number;firstIndex:number;indicesPerSlot:number}>();
  const pieces:T.BufferGeometry[]=[];let slots=0,firstIndex=0;
  for(const [name,count] of Object.entries(counts)){
   const source=gearLods.get(name)?.far??kit.get(name)!.geometry;
   const indicesPerSlot=source.index!.count;
   ranges.set(name,{start:slots,used:0,last:0,firstIndex,indicesPerSlot});
   firstIndex+=indicesPerSlot*count;
   if(!toolSurface){
    const shape=gearPrototype(name,source);
    for(let i=0;i<count;i++){
     const piece=new T.BufferGeometry();piece.setIndex(shape.index);
     for(const [attr,value] of Object.entries(shape.attributes))piece.setAttribute(attr,value);
     piece.setAttribute('toolSlot',new T.Uint8BufferAttribute(new Uint8Array(shape.getAttribute('position').count).fill(slots+i),1));
     pieces.push(piece);
    }
   }
   slots+=count;
  }
  toolSurface??=mergeGeometries(pieces);
  const data=new Float32Array(slots*20),poses=new T.DataTexture(data,5,slots,T.RGBAFormat,T.FloatType);
  poses.needsUpdate=true;
  const material=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
  material.onBeforeCompile=shader=>{
   shader.uniforms.toolPoses={value:poses};
   shader.vertexShader='uniform highp sampler2D toolPoses; attribute float toolSlot;\n'+shader.vertexShader
    .replace('#include <color_vertex>',`#include <color_vertex>
     int slot=int(toolSlot);
     mat4 pose=mat4(texelFetch(toolPoses,ivec2(0,slot),0),texelFetch(toolPoses,ivec2(1,slot),0),
      texelFetch(toolPoses,ivec2(2,slot),0),texelFetch(toolPoses,ivec2(3,slot),0));
     vColor.rgb*=texelFetch(toolPoses,ivec2(4,slot),0).rgb;`)
    .replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\nobjectNormal=mat3(pose)*objectNormal;')
    .replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed=(pose*vec4(transformed,1.)).xyz;');
  };
  // The vertex attributes and authored triangles are common to every bay.
  // Each crew submits just its occupied slots, in the original part order.
  const surface=new T.BufferGeometry(),allIndices=toolSurface.index!.array;
  for(const [name,attribute] of Object.entries(toolSurface.attributes))surface.setAttribute(name,attribute);
  const indices=new T.BufferAttribute(allIndices.slice(),1).setUsage(T.DynamicDrawUsage);
  surface.setIndex(indices);surface.setDrawRange(0,0);
  const mesh=new T.Mesh(surface,material);mesh.name='Distant pit equipment';
  mesh.frustumCulled=false;mesh.receiveShadow=true;mesh.visible=false;
  return {mesh,dispose(){poses.dispose();},put(name:string,matrix:T.Matrix4,color:T.Color){
   const range=ranges.get(name);if(!range)return false;
   const offset=(range.start+range.used++)*20;
   matrix.toArray(data,offset);color.toArray(data,offset+16);
   return true;
  },finish(){
   let offset=0,dirtyFrom=-1;
   for(const range of ranges.values()){
    if(range.used!==range.last&&dirtyFrom<0)dirtyFrom=offset;
    const count=range.used*range.indicesPerSlot;
    if(dirtyFrom>=0&&count)indices.array.set(allIndices.subarray(range.firstIndex,range.firstIndex+count),offset);
    offset+=count;range.last=range.used;range.used=0;
   }
   if(dirtyFrom>=0){
    surface.setDrawRange(0,offset);
    if(offset>dirtyFrom){
     indices.addUpdateRange(dirtyFrom,offset-dirtyFrom);indices.needsUpdate=true;
    }
   }
   poses.needsUpdate=true;
  }};
 }

 const fineGear=new Set(['HelmetHardware','PitVisor','SoleContact','KneePad']);
 let compactHardware=false;
 let gearBatch:ReturnType<typeof batchDistantGear>|undefined;
 function put(kit:Map<string,T.InstancedMesh>,name:string,p:T.Vector3,q=identity,scale=unit,color:string|T.Color='#ffffff'){
  const b=kit.get(name)!;
  if(batchedActors?.active&&fineGear.has(name))return;
  if(compactHardware&&(name==='HelmetHardware'||name==='KneePad'))return;
  m.compose(p,q,scale);tint.set(color);
  if(gearBatch&&(batchedActors?.active||name!=='Helmet'&&name!=='SocketGun'&&name!=='JackHandle'&&name!=='SpareWheel'&&name!=='CompoundBand')){
   if(name==='Helmet')tint.copy((b.material as T.MeshStandardMaterial).color);
   if(name==='JackHandle'||name==='SocketGun'||name==='SpareWheel')tint.setRGB(1,1,1);
   if(gearBatch.put(name,m,tint))return;
  }
  const i=b.count++,matrix=b.instanceMatrix.array,offset=i*16;
  // A wheel can be fixed at the hub for many poses. Updating unchanged
  // buffers still makes the GL driver synchronise with the preceding frame.
  for(let k=0;k<16;k++)if(matrix[offset+k]!==Math.fround(m.elements[k])){
   b.setMatrixAt(i,m);b.userData.poseDirty=true;break;
  }
  const colors=b.instanceColor!.array,j=i*3;
  if(colors[j]!==Math.fround(tint.r)||colors[j+1]!==Math.fround(tint.g)||colors[j+2]!==Math.fround(tint.b)){
   b.setColorAt(i,tint);b.userData.tintDirty=true;
  }
 }
 // Resolve a two-bone chain, then orient the entire fabric skin in that
 // bend plane. Bone lengths stay fixed even when the hand target is distant.
 const solvedJoint=V(),solvedLower=V();
 function chain(actor:ReturnType<typeof serviceSuit>,side:number,base:T.Vector3,end:T.Vector3,pole:T.Vector3,name:'Arm'|'Leg',a:number,b:number,minJointY=-Infinity){
  const ray=scratch().copy(end).sub(base),distance=Math.max(.001,ray.length());ray.divideScalar(distance);
  const d=T.MathUtils.clamp(distance,Math.abs(a-b)+.001,a+b-.001);
  const h=(a*a-b*b+d*d)/(2*d),normal=pole.addScaledVector(ray,-pole.dot(ray)).normalize();
  const radius=Math.sqrt(Math.max(0,a*a-h*h));
  const joint=scratch().copy(base).addScaledVector(ray,h);
  if(joint.y+radius*normal.y<minJointY&&radius>.001){
   // Rotate the bend plane about the hip-to-ankle axis until the knee pad
   // touches the floor. Both bone lengths and the planted ankle stay fixed.
   const rise=scratch().copy(up).addScaledVector(ray,-ray.y).normalize();
   const across=scratch().crossVectors(ray,rise);
   const c=T.MathUtils.clamp((minJointY-joint.y)/(radius*Math.max(.001,rise.y)),-1,1);
   const sign=across.dot(normal)<0?-1:1;
   normal.copy(rise).multiplyScalar(c).addScaledVector(across,sign*Math.sqrt(1-c*c));
  }
  joint.addScaledVector(normal,radius);
  const tip=scratch().copy(base).addScaledVector(ray,d),upper=scratch().copy(joint).sub(base).normalize(),lower=scratch().copy(tip).sub(joint).normalize();
  const angle=Math.acos(T.MathUtils.clamp(upper.dot(lower),-1,1));
  actor.limb(name,side,base,joint,upper,lower,angle);solvedJoint.copy(joint);solvedLower.copy(lower);return tip;
 }
 function person(actor:ReturnType<typeof serviceSuit>,kit:Map<string,T.InstancedMesh>,hips:T.Vector3,yaw:number,lean:number,hands:T.Vector3[],role:'gun'|'carrier'|'jack'|'steady',phase:number,step:number,stride:number,stance:T.Vector3,handRotations?:T.Quaternion[],strideZ=0,stanceYaw=yaw){
  if(actorFrustum){
   actorBounds.center.copy(hips).applyMatrix4(actorMatrix);
   // The box-local hips bound the 0.86 m leg, helmet and two working hands.
   actorBounds.radius=Math.max(1.13,hips.distanceTo(hands[0])+.14,hips.distanceTo(hands[1])+.14);
   if(!actorFrustum.intersectsSphere(actorBounds)){actor.mesh.visible=false;return;}
  }
  actor.mesh.visible=!batchedActors;
  const vectorStart=vectorIndex,rotationStart=rotationIndex;
  const {entry,gap,time,standby}=poseFrame;
  const dir=rotation().setFromAxisAngle(up,yaw);
  const footDir=stanceYaw===yaw?dir:rotation().setFromAxisAngle(up,stanceYaw);
  const breath=Math.sin(time*2.8+phase);
  const twist=.055*Math.sin(phase)+.10*stride*Math.sin(Math.PI*step);
  const size=actor.size;hips.y*=size;
  const pelvis=rotation().setFromEuler(euler.set(lean*.58,yaw,.018*stride,'YXZ'));
  const torso=rotation().setFromEuler(euler.set(lean+.011*breath,yaw+twist,.035*stride,'YXZ'));
  // Follow a two-handed grip with the shoulders and pelvis. Knees take
  // the load while the boots stay at their independent support positions.
  const chestOffset=scratch(0,.22*size,0).applyQuaternion(pelvis).sub(scratch(0,.22*size,0).applyQuaternion(torso));
  for(let pass=0;pass<3;pass++)for(let i=0;i<2;i++){
   const side=sides[i];
   const delta=scratch().copy(hands[i]).sub(mount(hips,torso,side*.166*size,.425*size,0).add(chestOffset)),length=delta.length();
   if(length>.557*size)hips.addScaledVector(delta,(length-.557*size)/length);
  }
  const chest=scratch().copy(hips).add(chestOffset),neck=mount(chest,torso,0,.49*size,0);
  const eye=scratch().copy(neck),aim=scratch().copy(hands[0]).lerp(hands[1],.5);
  if(role==='gun')aim.add(scratch(0,.04,.34).applyQuaternion(dir));
  if(role==='carrier')aim.y+=.12;
  if(role==='jack')aim.add(scratch(0,-.30,.85).applyQuaternion(dir));
  aim.sub(eye);
  if(standby)aim.lerp(scratch(-hips.x*.18,.03,1),standby);
  if(entry)aim.lerp(scratch(-hips.x,-.7,gap-hips.z).normalize(),1-ramp(gap,-8,-1));
  const targetYaw=Math.atan2(aim.x,aim.z)-yaw;
  const headYaw=yaw+T.MathUtils.clamp(Math.atan2(Math.sin(targetYaw),Math.cos(targetYaw)),-1.05,1.05),headPitch=Math.atan2(-aim.y,Math.hypot(aim.x,aim.z));
  const head=rotation().setFromEuler(euler.set(T.MathUtils.clamp(headPitch*.65,.10,.79),headYaw+.023*breath,.035*Math.sin(phase),'YXZ'));
  if(phase===25)head.copy(dir);
  actor.core(hips,pelvis,chest,torso,neck,head);
  if(!compactHardware){
   const floor=Math.abs(hips.x)>1.89||Math.abs(hips.z)>3.5?-.019:0;
   put(kit,'SoleContact',scratch(hips.x,.007+floor,hips.z),dir,scratch(3.6,1,2.6),'#929292');
  }
  eye.add(scratch(0,.025*size,.012*size).applyQuaternion(head));
  put(kit,'Helmet',eye,head,actor.scale);put(kit,'PitVisor',eye,head,actor.scale);put(kit,'HelmetHardware',eye,head,actor.scale);
  for(let i=0;i<2;i++){
   const side=sides[i];
   const kneeling=role==='gun',trail=side<0;
   const forward=kneeling?(trail?-.41:.37)*(1-.80*standby):role==='jack'?.09*side:.16*side;
   const width=role==='carrier'?.25:role==='jack'?.19:kneeling?.19:.17;
   const foot=scratch(side*width,0,forward).applyQuaternion(footDir).add(stance);
   // On the transfer step one foot accepts the load before the other moves.
   const lead=Math.sin(phase*4.7)>0?0:1;
   const stagger=.035*Math.sin(phase*2.9);
   const stepping=i===lead?ramp(step,.045+stagger,.52+stagger):ramp(step,.53+stagger,.96+stagger);
   foot.x+=stride*stepping;foot.z+=strideZ*stepping;
   if(standby){
    const resting=scratch(side*width,0,side*.045).applyQuaternion(dir).add(hips);
    foot.lerp(resting,standby);
   }
   if(stance.x>0&&Math.abs(stance.z)<3.45){
    if(role==='gun'||role==='carrier')foot.x=Math.max(2.04,foot.x);
    else if(role==='steady'&&Math.abs(stance.z)<1)foot.x=Math.min(1.25,foot.x);
   }
   foot.y=.060+.075*Math.sin(Math.PI*stepping);
   // A long withdrawal step must still land under the pelvis. Shorten its
   // horizontal reach while keeping the sole on the apron.
   const hip=mount(hips,torso,side*.097*size,0,0),dx=foot.x-hip.x,dz=foot.z-hip.z;
   const reach=Math.sqrt(Math.max(0,(.858*size)**2-(foot.y-hip.y)**2));
   const planar=Math.hypot(dx,dz);
   if(planar>reach){foot.x=hip.x+dx*reach/planar;foot.z=hip.z+dz*reach/planar;}
   // The shutter threshold is raised above the apron. Roll the ankle with
   // the boot about the planted toe before solving the shin.
   const apron=Math.abs(foot.x)>1.89||Math.abs(foot.z)>3.5?-.019:0;
   const floor=apron+(.145-apron)*ramp(foot.x,1.37,1.43)-.093*ramp(foot.x,1.87,1.95);
   foot.y+=floor;
   const toe=kneeling&&trail?.57*(1-standby):0;
   const boot=rotation().copy(footDir).multiply(rotation().setFromAxisAngle(scratch(1,0,0),toe));
   const toePivot=scratch(0,-.005,.183).multiplyScalar(size);
   const sole=scratch().copy(foot).add(scratch(0,-.055,0)).add(scratch().copy(toePivot).applyQuaternion(footDir)).sub(toePivot.applyQuaternion(boot));
   const ankle=scratch(0,.070,-.012).multiplyScalar(size).applyQuaternion(boot).add(sole);
   const knee=kneeling&&trail?scratch(side*.22,-.22,.95):scratch(side*.21,.04,1);
   chain(actor,side,hip,ankle,knee.applyQuaternion(dir),'Leg',.43*size,.43*size,floor+.080*size);
   if(kneeling&&trail&&solvedJoint.y<.21+floor)put(kit,'SoleContact',scratch(solvedJoint.x,.007+floor,solvedJoint.z),dir,scratch(.74,1,.66));
   if(kneeling||role==='carrier')put(kit,'KneePad',solvedJoint,dir,actor.scale);
   put(kit,'Boot',sole,boot,actor.scale,roleGear[role].boot);
   const contact=Math.max(.12,1-(foot.y-floor-.060)*9);
   const patch=scratch(0,0,.135*Math.sin(toe)).applyQuaternion(dir).add(foot);
   patch.y=.006+floor;
   put(kit,'SoleContact',patch,dir,scratch(.90*contact,1,contact*(1-.76*Math.sin(toe))));
   const wrist=chain(actor,side,mount(hips,torso,side*.166*size,.425*size,0).add(chestOffset),hands[i],scratch(side*.80,-.85,-.23).applyQuaternion(dir),'Arm',.31*size,.27*size);
   const grip=handRotations?.[i]??rotation().setFromUnitVectors(up,solvedLower).multiply(dir);
   put(kit,side<0?'GloveLeft':'Glove',wrist,grip,actor.scale,roleGear[role].glove);
  }
  batchedActors?.add(actor);
  vectorIndex=vectorStart;rotationIndex=rotationStart;
 }
 function tyre(kit:Map<string,T.InstancedMesh>,p:T.Vector3,q:T.Quaternion,width:number,compound:string|undefined){
  if(actorFrustum){
   actorBounds.center.copy(p).applyMatrix4(actorMatrix);actorBounds.radius=.45;
   if(!actorFrustum.intersectsSphere(actorBounds))return;
  }
  const scale=scratch(width/.332,1,1);put(kit,'SpareWheel',p,q,scale,compound==='wet'?'#0000ff':compound==='intermediate'?'#0000a0':'#000000');put(kit,'CompoundBand',p,q,scale,colour(compound));
 }
 const palmRotations=[new T.Quaternion(),new T.Quaternion()];
 function tyreGrip(side:number,width:number,centre:T.Vector3,wheel:T.Quaternion,radialY:number,radialZ:number,glove:T.Quaternion,size:number){
  const radial=scratch(0,radialY,radialZ).normalize().applyQuaternion(wheel);
  const inward=scratch(-side,0,0).applyQuaternion(wheel);
  glove.setFromRotationMatrix(m.makeBasis(scratch().crossVectors(radial,inward),radial,inward));
  return scratch(side*(width*.5-.03),0,0).applyQuaternion(wheel).add(centre).addScaledVector(radial,.347)
   .sub(scratch(0,.018*size,.050*size).applyQuaternion(glove));
 }
 function update(team:Constructor,car:(PitTelemetry&{steering?:number})|undefined,time:number,camera:T.Vector3,driver?:string,actorPixels=Infinity,frustum?:T.Frustum,poseTime?:number,holdInView=false){
  if(disposed||!ready)return;
  vectorIndex=0;rotationIndex=0;
  displays.get(team)?.setCameraRange(camera);
  if(!car&&!groups.has(team))return;
  displays.get(team)?.update(car,driver);
  let release=releases.get(team);
  const idle=!car;
  if(!car){
   const group=groups.get(team)!;
   if(!holdInView||!release||time<release.start){
    group.visible=false;heldPoses.delete(group);groups.delete(team);freeGroups.push(group);
    releases.delete(team);delete oldTyre[team];delete lastStop[team];return;
   }
   car=release.car;driver=release.driver;
  }
  if(canRelease(car)){
   if(!release||time<release.start||release.driver!==driver){
    release={start:time,car:{...car,pit:'exit'},driver,idleSlot:-1};
    releases.set(team,release);
   }
   if(idle){
    // Settle at animation rate, then sample only the breathing and gaze.
    const slot=Math.floor((poseTime===undefined?time:poseTime/1000)*(time-release.start<1?30:8));
    if(slot===release.idleSlot)return;
    release.idleSlot=slot;
   }
  }else{releases.delete(team);release=undefined;}
  const standby=release?ramp(time-release.start,0,.94):0;
  let group=groups.get(team);
  if(!group){
   group=freeGroups.pop()??build?.(team);if(!group)return;
   groups.set(team,group);
   hoses.get(group)?.reset();
   const helmet=kits.get(group)!.get('Helmet')!.material as T.MeshPhysicalMaterial;
   helmet.color.set(constructors[team][0]);helmet.userData.stripe.value.set(constructors[team][1]);
   for(const actor of crews.get(group)!)actor.mesh.material=fabrics.get(team)!;
   suitBatches.get(group)?.setFabric(fabrics.get(team)!);
  }
  const stopped=car.pit==='stopped',entry=car.pit==='entry',exit=car.pit==='exit';
  if(!stopped&&!exit)delete lastStop[team];
  if(!stopped&&!entry&&!exit){group.visible=false;return;}
  if(stopped){
   const pose=lastStop[team]??={offset:boxOffset,yaw:0,repair:false};
   pose.offset=Math.abs((car.offset??boxOffset)-boxOffset)<1?(car.offset??boxOffset):boxOffset;
   pose.yaw=car.heading??0;pose.repair=(car.totalStop??2.6)>2.7;
  }
  const parked=lastStop[team],bay=bays.get(team)!,box=bay.box,wasVisible=group.visible;
  const gap=track.wrap(car.distance-box+track.LENGTH/2)-track.LENGTH/2;
  // garageVisits already clips the approach and departure to the active bay.
  group.visible=(entry&&gap<=2)||stopped||(exit&&gap>=-2);
  if(!group.visible)return;
  if(entry||(!oldTyre[team]&&stopped))oldTyre[team]=(stopped?car.previousCompound:undefined)??car.compound??oldTyre[team];
  const kit=kits.get(group)!,people=crews.get(group)!;
  batchedActors=undefined;compactHardware=false;
  const distantCrew=suitBatches.get(group);
  if(distantCrew){
   const previous=distantCrew.active;
   const distant=actorPixels<(previous?78:68);
   // Keep the featured fabric and IK while smaller tools fall below the
   // pixel size at which their bevels, tread and visor fittings resolve.
   const wasCompact=compactTools.has(group);
   compactHardware=actorPixels<(wasCompact?120:105);
   if(compactHardware!==wasCompact){
    if(compactHardware)compactTools.add(group);else compactTools.delete(group);
    for(const [name,geometry] of gearLods)kit.get(name)!.geometry=compactHardware?geometry.far:geometry.full;
   }
   distantCrew.active=distant;
   if(poseTime!==undefined){
    // Alternate the pose slots of neighbouring 28 m bays. Keep the tools,
    // wheel and bones on the same sample and refresh state transitions immediately.
    const slot=Math.floor((poseTime+Math.round(box/28)*1000/60)*(distant?(actorPixels<18?12:24):60)/1000);
    const held=heldPoses.get(group);
    if(wasVisible&&previous===distant&&wasCompact===compactHardware&&held?.slot===slot&&held.team===team&&held.driver===driver&&held.phase===car.pit&&time>=held.time)return;
    if(held)Object.assign(held,{slot,time,team,phase:car.pit,driver});
    else heldPoses.set(group,{slot,time,team,phase:car.pit,driver});
   }else heldPoses.delete(group);
   distantCrew.reset(distant);batchedActors=distantCrew;
  }
  const farGear=distantGear.get(group);
  gearBatch=compactHardware?farGear:undefined;
  if(farGear)farGear.mesh.visible=!!gearBatch;
  const seconds=stopped?serviceClock(car):entry?-1:3;
  const {point,forward,grade}=bay,lateral=parked?.offset??boxOffset;
  group.position.set(point.x-forward.z*lateral,bay.height+.050,point.z+forward.x*lateral);
  group.rotation.set(grade,Math.atan2(forward.x,forward.z)+(parked?.yaw??0),0,'YXZ');
  for(const b of kit.values())b.count=0;
  poseFrame.standby=standby;poseFrame.entry=entry;poseFrame.gap=gap;poseFrame.time=time;
  put(kit,'SoleContact',scratch(0,.007,-.35),identity,scratch(6.6,1,10.6));
  let personIndex=0;
  jackLift(car,lift);
  const hero=driver!==undefined&&playerDrivers.has(driver);
  const bodyPitch=(lift.rear-lift.front)/3.6;
  const bodyHeight=(lift.front+lift.rear)*.5+lift.dropBounce-.005;
  const body=rotation().setFromAxisAngle(scratch(1,0,0),bodyPitch);
  const wheelBase=hero?identity:body;
  group.updateWorldMatrix(true,false);
  actorFrustum=frustum;actorMatrix=group.matrixWorld;boxInverse.copy(actorMatrix).invert();
  const lines=hoses.get(group)!;
  lines.mesh.visible=actorPixels>=24;
  // Both clamps stay on the surveyed boom when the stopped car is off-centre.
  const lamp=scratch().copy(bay.outlets[0]).lerp(bay.outlets[1],.5).applyMatrix4(boxInverse);
  lamp.y-=.33;
  const pod=rotation().setFromAxisAngle(up,-(parked?.yaw??0));
  put(kit,'ReleaseHousing',lamp,pod);
  const go=canRelease(car);
  const reversePod=rotation().copy(pod).multiply(rotation().setFromAxisAngle(up,Math.PI));
  for(let i=0;!idle&&i<4;i++){
   const lit=i===0?stopped&&!go:i===1?entry:i===2?go:exit;
   put(kit,'ReleaseLens',scratch(-.24+i*.16,.033,0).applyQuaternion(pod).add(lamp),pod,unit,lit?lampColours[i]:'#282c30');
   put(kit,'ReleaseLens',scratch(-.24+i*.16,.033,0).applyQuaternion(pod).add(lamp),reversePod,unit,lit?lampColours[i]:'#282c30');
   const locked=stopped&&cornerLocked(seconds,i)||go;
   put(kit,'ReleaseLens',scratch(-.24+i*.16,-.068,-.055).applyQuaternion(pod).add(lamp),pod,scratch(.52,.52,.52),locked?'#65ff83':'#4d2d21');
   put(kit,'ReleaseLens',scratch(-.24+i*.16,-.068,.055).applyQuaternion(pod).add(lamp),reversePod,scratch(.52,.52,.52),locked?'#65ff83':'#4d2d21');
  }
  for(let i=0;i<wheelStations.length;i++){
   const w=wheelStations[i];
   const vectorStart=vectorIndex,rotationStart=rotationIndex;
   const side=Math.sign(w.x),stage=cornerService(seconds,i,corner),front=w.z>0;
   const tyreY=hero?.353+pavementHeight(track,box+w.z,lateral-w.x):.36;
   const hub=scratch(w.x,tyreY,w.z).applyQuaternion(wheelBase);hub.y+=bodyHeight;
   const {x,y,z}=hub;
   const steer=hero&&stopped&&front?(car.steering??0):0;
   const wheelQ=rotation().copy(wheelBase).multiply(rotation().setFromAxisAngle(up,steer));
   const clear=exit?1:ramp(seconds,2.0,2.42);
   const yaw=-side*Math.PI/2,gunDir=rotation().copy(wheelQ).multiply(rotation().setFromAxisAngle(up,yaw));
   const back=1-stage.gun,ready=entry?ramp(gap,-38,-3):1;
   // Align the socket with the centrelock and lift it clear of the tyre transfer.
   const lockDepth=hero?(front?.144:.194):(front?.160:.210);
   const gun=scratch(side*(lockDepth+.23*back+.27*back*(1-clear)+.29*clear),0,0).applyQuaternion(wheelQ).add(hub);
   gun.y+=.50*back+.095*clear-.13*standby;gun.z-=.10*back;
   gun.x+=side*.11*standby;
   const gunQ=rotation().copy(gunDir).multiply(rotation().setFromEuler(euler.set(.18*back+.76*standby,0,.045*stage.gun*Math.sin(seconds*79+i),'XYZ')));
   gun.addScaledVector(scratch(0,0,1).applyQuaternion(gunQ),-socketLength);
   put(kit,'SocketGun',gun,gunQ,unit,cornerLocked(seconds,i)?'#53ff70':'#f92b18');
   const outlet=scratch().copy(bay.outlets[i]).applyMatrix4(boxInverse);
   if(lines.mesh.visible)lines.connect(i,outlet,scratch(0,-.145,.018).applyQuaternion(gunQ).add(gun),side,time);
   const gunHome=scratch(side*1.92,0,z-.10);
   const gunHands=handsAt(scratch(-.039,-.078,.018).applyQuaternion(gunQ).add(gun),scratch(.040,-.013,.109).applyQuaternion(gunQ).add(gun));
   // A short free-hand signal follows the final torque pulse at each corner.
   const signal=ramp(seconds,1.99+i*.039,2.19+i*.043);
   gunHands[1].lerp(scratch(gunHome.x+side*.24,1.10,z+.12),signal*(1-standby));
   person(people[personIndex++],kit,scratch(gunHome.x+side*(.18*back+.24*clear),.56+.13*clear-.050*ready+.245*standby,z-.12),
    yaw,.77+.12*stage.gun-.22*clear-.47*standby,gunHands,'gun',i+1,clear,side*.19,gunHome);

   // Pull straight off the stub axle before turning away; the replacement
   // swings into alignment first and is then pushed squarely onto the hub.
   const pull=ramp(stage.remove,0,.54),carry=ramp(stage.remove,.26,1);
   const align=ramp(stage.fit,0,.68),seat=ramp(stage.fit,.57,1);
   const old=scratch(side*(.46*pull+.48*carry),0,0).applyQuaternion(wheelQ).add(hub);
   old.y+=.27*carry+.04*Math.sin(carry*Math.PI)-.075*standby;old.z-=.74*carry+.44*standby;
   old.x+=side*(side>0?.01:-.15)*standby;
   const fresh=scratch(side*(.48*(1-seat)+.47*(1-align)),0,0).applyQuaternion(wheelQ).add(hub);
   fresh.y+=.31*(1-align);fresh.z+=.83*(1-align);
   const oldQ=rotation().setFromEuler(euler.set(.16*carry*(1-standby),side*.31*carry*(1-standby),.09*side*carry*(1-standby),'XYZ')).premultiply(wheelQ);
   const newQ=rotation().setFromEuler(euler.set(-.14*(1-align),-side*.29*(1-align),-.09*side*(1-align),'XYZ')).premultiply(wheelQ);
   const tyreWidth=front?.305:.405;
   if(stage.off||stage.remove>=1)tyre(kit,old,oldQ,tyreWidth,oldTyre[team]);
   if(stage.fit<1)tyre(kit,fresh,newQ,tyreWidth,car.instruction?.tyre??car.compound);
   for(const k of sides){
    const removing=k<0,held=removing?old:fresh,q=removing?oldQ:newQ;
    const shift=removing?carry:1-align,transfer=removing?carry:align;
    const handFree=removing?0:ramp(seconds,1.73+i*.015,2.16);
    const spread=.34;
    const home=scratch(side*(1.38+.28*(removing?0:1)),0,z+k*(.86+(removing?0:spread)));
    const brace=removing?ramp(seconds,.17+i*.021,.47+i*.021)*(1-carry):align*(1-seat);
    const hips=scratch(side*(1.38+.40*shift+.31*handFree-.075*brace),.61+.25*shift+.18*handFree-.065*brace,z+k*(.78+(spread+.11)*shift+.20*handFree));
    hips.y=T.MathUtils.lerp(hips.y,.90+(side>0?.05:0),standby);
    if(side>0)hips.x=T.MathUtils.lerp(hips.x,2.08,standby);
    hips.z+=k*(.058*Math.sin(transfer*Math.PI)+(removing?0:.14*align*(1-seat)));
    const look=Math.atan2(held.x-hips.x,held.z-hips.z);
    const right=scratch(Math.cos(look),0,-Math.sin(look));
    const actor=people[personIndex++];
    const contacts=handsAt(tyreGrip(side,tyreWidth,held,q,.32,-1,palmRotations[0],actor.size),tyreGrip(side,tyreWidth,held,q,.68,1,palmRotations[1],actor.size));
    if(scratch().copy(contacts[1]).sub(contacts[0]).dot(right)<0){contacts.reverse();palmRotations.reverse();}
    for(let n=0;n<2;n++){
     const h=contacts[n];
     const rest=scratch().copy(hips).addScaledVector(right,n===0?-.19:.19).add(scratch(-side*.21,.15,-k*.19));
     h.lerp(rest,handFree);
     palmRotations[n].slerp(rotation().setFromAxisAngle(up,look),handFree);
    }
    if(removing&&standby){
     // One hand supports the top shoulder of the upright take-off. Free the
     // opposite arm rather than reaching across the diameter at thigh height.
     const near=right.x*side>0?0:1;
     const support=tyreGrip(side,tyreWidth,held,q,1,-.16,palmRotations[near],actor.size);
     contacts[near].lerp(support,standby);
     contacts[1-near].lerp(scratch().copy(hips).addScaledVector(right,near===0?.20:-.20).add(scratch(0,-.065,0)),standby);
    }
    // The feet face the working lane while the upper body follows the tyre.
    // Advance each boot on its own transfer step, including the fore-aft travel.
    person(actor,kit,hips,look,T.MathUtils.lerp(.84-.22*shift-.46*handFree,.08,standby),contacts,'carrier',i*1.9+k,transfer,
     side*(removing?.38:-.32),home,palmRotations,k*(removing?spread:-spread),Math.atan2(-side*.4,-k*.9));
   }
   vectorIndex=vectorStart;rotationIndex=rotationStart;
  }
  // Stabilisers steady the chassis beside the cockpit during the lift.
  for(const side of sides){
   const hold=ramp(seconds,-.06,.22)*(1-ramp(seconds,2.08,2.38));
   const t=car.pitTime??0;
   const repair=stopped&&(car.totalStop??2.6)>2.6?ramp(t,.4,1.6)*(1-ramp(t,(car.totalStop??2.6)-.9,(car.totalStop??2.6)-.55)):0;
   const home=scratch(side*1.20,0,-.25);
   const hips=scratch().copy(home).add(scratch(-side*.10*hold,.80-.085*hold+.10*standby,0));
   const x=side*(1.04-.50*hold),y=.87+.025*hold-.48*repair+.035*repair*Math.sin(t*7+side);
   const hands=handsAt(scratch(x+side*.15*standby,y-.08*standby,home.z-.20),scratch(x+side*.15*standby,y-.08*standby,home.z+.12));
   person(people[personIndex++],kit,hips,-side*Math.PI/2,.34+.72*hold-.29*standby,hands,'steady',side+7,0,0,home);
  }
  for(const side of sides){
   const sweep=frontJackPose(seconds,jackPose);
   const front=side>0,rearClear=ramp(seconds,2.33,2.55);
   const pull=front?sweep.withdraw:(entry?1:Math.max(rearClear,1-ramp(seconds,-.1,.20)));
   const x=front?-sweep.x:pull*1.48,yaw=front?Math.PI:0;
   const station=2.885+(front?sweep.z:pull*.20+.42*rearClear);
   const origin=scratch(x,0,side*station),face=rotation().setFromAxisAngle(up,yaw);
   const angle=stopped?.24*ramp(seconds,.02,.27)*(1-ramp(seconds,2.12,2.37)):0;
   const handleFace=rotation().copy(face).multiply(rotation().setFromAxisAngle(up,front?-sweep.handleYaw:0));
   const jack=rotation().copy(handleFace).multiply(rotation().setFromAxisAngle(scratch(1,0,0),-angle+.48*standby));
   const axle=scratch(0,jackPivotY,-.13).applyQuaternion(face).add(origin);
   put(kit,'SoleContact',scratch(origin.x,.006,origin.z),face,scratch(1.76,1,1.95));
   put(kit,front?'JackFoot':'RearJackFoot',origin,face);
   // The arm and pad share a pivot. Follow the wing or rear impact casing
   // through pitch and lift, then lower the pad as the jack clears the car.
   const underbody=front?.134:hero?.174:.194;
   const contactY=scratch(0,underbody,side*2.54).applyQuaternion(body).y+bodyHeight;
   const padY=T.MathUtils.lerp(contactY-jackPadRadius,jackPivotY+jackArmRise,front?pull:Math.max(pull,rearClear));
   const armPitch=jackRestAngle-Math.asin((padY-jackPivotY)/jackArmLength);
   const arm=rotation().copy(face).multiply(rotation().setFromAxisAngle(scratch(1,0,0),armPitch));
   put(kit,'JackLiftArm',axle,arm);
   put(kit,'JackCradle',scratch(0,jackArmRise,jackReach).applyQuaternion(arm).add(axle),arm);
   const valve=front?ramp(seconds,2.07,2.19)*(1-ramp(seconds,2.39,2.52)):0;
   put(kit,'JackHandle',axle,jack,unit,valveTint.setRGB(valve,1,1));
   const valveAngle=-.66*valve;
   const valveGrip=scratch(.12,.82-.06*Math.cos(valveAngle)-.05*Math.sin(valveAngle),-.69-.06*Math.sin(valveAngle)+.05*Math.cos(valveAngle));
   const hands=handsAt(scratch(-.17,.794,-.67).applyQuaternion(jack).add(axle),scratch(.17,.794,-.67).lerp(valveGrip,valve).applyQuaternion(jack).add(axle));
   // Follow the turning handle with both boots underneath the operator.
   const stance=scratch(0,0,-.32).applyQuaternion(handleFace).add(hands[0]).lerp(
    scratch(0,0,-.32).applyQuaternion(handleFace).add(hands[1]),.5);
   stance.y=0;
   person(people[personIndex++],kit,scratch(stance.x,.78+.10*standby,stance.z),yaw+(front?-sweep.handleYaw:0),
    .39+.14*ramp(seconds,.04,.27)-.12*pull-.32*standby,hands,'jack',side,0,0,stance);
  }
  // Two adjusters follow the front-wing repair, with a spotter and reserve jack behind the box.
  const repair=parked?.repair??false;
  const repairTime=car.pitTime??0;
  const reach=stopped&&repair?ramp(repairTime,.45,1.25)*(1-ramp(repairTime,(car.totalStop??2.6)-.85,(car.totalStop??2.6)-.42)):0;
  const fit=ramp(repairTime,.60,Math.max(1.4,(car.totalStop??2.6)-1));
  const noseZ=3.42-.49*fit;
  if(stopped&&repair&&fit>0&&fit<1)put(kit,'ServiceNose',scratch(0,.23*(1-fit),noseZ),identity,unit,constructors[team][0]);
  for(const side of sides){
   const actor=people[personIndex++];
   if(!repair){actor.mesh.visible=false;continue;}
   const clear=exit?1:ramp(repairTime,(car.totalStop??2.6)-.90,(car.totalStop??2.6)-.43);
   const home=scratch(side*(1.09+.28*clear),0,3.11+.15*clear);
   const hip=scratch().copy(home).add(scratch(side*(.55*clear-.08*reach),.68-.13*reach+.21*standby,0));
   person(actor,kit,hip,-side*Math.PI/2,.54+.28*reach-.45*standby,handsAt(scratch(hip.x-side*(.38+.22*reach),.53-.19*reach+.29*standby,home.z-.14),scratch(hip.x-side*(.38+.22*reach),.53-.19*reach+.29*standby,home.z+.14)),'steady',side+21,clear,side*.55,home);
  }
  for(let j=0;j<reserveStations.length;j++){
   const z=reserveStations[j];
   const home=scratch(j===0?2.66:2.83,0,z),hip=scratch().copy(home).add(scratch(0,.91,0));
   if(j===0){
    const controller=scratch(home.x+.13,.99,z+.28);
    put(kit,'ReleaseController',controller);
    person(people[personIndex++],kit,hip,0,.045,handsAt(scratch(home.x-.19,1.03,z+.22),controller),'steady',25,0,0,home);
   }else{
    const origin=scratch(home.x,0,z-.88),face=rotation().setFromAxisAngle(up,Math.PI);
    const axle=scratch(0,jackPivotY,-.13).applyQuaternion(face).add(origin);
    put(kit,'SoleContact',scratch(origin.x,.006,origin.z),face,scratch(1.76,1,1.95));
    put(kit,'JackFoot',origin,face);put(kit,'JackHandle',axle,face,unit,valveTint.setRGB(0,1,1));
    put(kit,'JackLiftArm',axle,face);put(kit,'JackCradle',scratch(0,jackArmRise,jackReach).applyQuaternion(face).add(axle),face);
    person(people[personIndex++],kit,hip,Math.PI,.07,handsAt(scratch(-.17,.8,-.67).applyQuaternion(face).add(axle),scratch(.17,.8,-.67).applyQuaternion(face).add(axle)),'steady',26,0,0,home);
   }
  }
  for(const batch of kit.values()){
   batch.visible=batch.count>0;
   if(!batch.visible)continue;
   if(batch.userData.poseDirty){
    batch.instanceMatrix.clearUpdateRanges();batch.instanceMatrix.addUpdateRange(0,batch.count*16);
    batch.instanceMatrix.needsUpdate=true;batch.userData.poseDirty=false;
   }
   if(batch.userData.tintDirty){
    batch.instanceColor!.clearUpdateRanges();batch.instanceColor!.addUpdateRange(0,batch.count*3);
    batch.instanceColor!.needsUpdate=true;batch.userData.tintDirty=false;
   }
  }
  batchedActors?.finish();gearBatch?.finish();
 }
 return {update,loaded,warmMeshes(){
  const meshes:T.Mesh[]=[];
  for(const [i,group] of freeGroups.entries()){
   const batch=suitBatches.get(group);
   if(batch){batch.reset(i!==0);meshes.push(batch.mesh);}
   if(i===0)meshes.push(...kits.get(group)!.values());
   else{const gear=distantGear.get(group);if(gear)meshes.push(gear.mesh);}
  }
  return meshes;
 },warmNextFabric(renderer:T.WebGLRenderer){
  const texture=fabricUploads.pop();if(texture)renderer.initTexture(texture);
  return fabricUploads.length>0;
 },setMirrorHidden(hidden:boolean){root.visible=!hidden;},get distantSuit(){return suitBatches.values().next().value?.mesh;},get ready(){return ready},get error(){return error},dispose(){
  if(disposed)return;
  disposed=true;ready=false;loadingAssets.abort();build=undefined;batchedActors=undefined;freeGroups.length=0;fabricUploads.length=0;fabrics.clear();
  for(const display of displays.values())display.dispose();
  root.removeFromParent();resources.collect(root).dispose();root.clear();
  for(const batch of suitBatches.values())batch.dispose();
  for(const gear of distantGear.values())gear.dispose();
  distantGear.clear();toolSurface=undefined;gearBatch=undefined;
  groups.clear();releases.clear();kits.clear();crews.clear();suitBatches.clear();gearLods.clear();hoses.clear();displays.clear();
 }};
}
