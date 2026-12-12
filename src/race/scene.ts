import {teamName,unbranded} from './branding';
import {createRedArrows} from './red-arrows';
import {britishSky} from './british-sky';
import {MeshResources} from './mesh-resources';
import {surfaceEffects} from './surface-effects';
import {impactEffects} from './impact-effects';
import {liveryAtlas} from './liveries';
import {createField} from './field-model';
import type {FieldCar} from './grid';
import * as T from 'three';
import {gzipBytes} from './embedded-glb';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import stripReflectionURL from './assets/strip-reflection.hdr.gz?url';
import daylightURL from './assets/daylight.hdr.gz?url';
import {getTrack,type Track} from './track';
import {loadCircuit,understoreyLayer} from './circuit-model';
import {createRaceWeather,rainLayer} from './race-weather';
import {createSparks} from './sparks';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {SunLight} from 'three/addons/lights/SunLight.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {createCar,prepareRaceCars,type Finish} from './car-model';
import {pavementHeight} from './pavement';
import {pitCrew} from './pit-crew';
import {pitBoxOffset,garageVisits,garageBay,pitBox,type Constructor,type GarageVisit} from './pit-service';
import {createShowroom,ShowroomTurntable} from './showroom';
import reviewViews from './assets/review-views.json';
import referenceCameras from './assets/reference-cameras.json';
import {BroadcastDirector} from './broadcast-camera';
import {kerbHeight} from './suspension';
import {DriverHead,onboardLens} from './onboard-camera';
import {createRacingLine,type RacingLineMode} from './racing-line';
import {TrackingCameraRig,AERIAL_CAMERA,SIDE_CAMERA,CHASE_CAMERA} from './tracking-camera';
import {createSafetyCar} from './safety-car-model';
import type {RaceControl} from './race-control';
import {cacheCascadeUniforms,prepareSunLighting,StandaloneSunShadow,standaloneShadowMotion,standaloneShadowQuality,warmStandalonePitShadows} from './standalone-shadows';

export type CameraMode='broadcast'|'side'|'cockpit-a'|'cockpit-b'|'helicopter'|'flythrough'|'detail'|'sphere'|'strip'|'wing'|'fanzone'|'eau-rouge'|'radar'|'pouhon'|'maggotts'|'showroom'|'tcam-a'|'tcam-b'|'chase'|'pits'|'trackside'|'chase-a'|'chase-b'|'nose-a'|'nose-b';
export function circuitCamera(mode:CameraMode,circuit:Track['id']):CameraMode{
 if(mode==='sphere'||mode==='strip')return circuit==='las-vegas'?mode:'side';
 if(mode==='eau-rouge'||mode==='radar'||mode==='pouhon')return circuit==='spa-francorchamps'?mode:'side';
 if(mode==='fanzone'&&circuit==='spa-francorchamps')return mode;
 if(mode==='wing'||mode==='fanzone'||mode==='maggotts')return circuit==='silverstone'?mode:'side';
 return mode;
}
export interface RenderCar{brake?:number;throttle?:number;lockup?:number;lastImpact?:{time:number;source:string};distance:number;offset:number;speed:number;steering?:number;pit?:string;pitTime?:number;totalStop?:number;instruction?:{tyre?:string};heading?:number;acceleration?:number;lateralG?:number;compound?:string;drs?:boolean;gear?:number;rpm?:number;ers?:number;lastLap?:number;bestLap?:number}
export interface RenderRace{countdown?:number;field?:FieldCar[];control?:RaceControl;laps?:number;cars:Record<'a'|'b',RenderCar>;time:number;phase:string}
const embeddedHDR=new Map<string,Promise<ReturnType<HDRLoader['parse']>>>();
function reflectionData(url:string,signal:AbortSignal|undefined,embedded:boolean){
 if(!embedded)return gzipBytes(url,signal).then(bytes=>new HDRLoader().parse(bytes));
 let data=embeddedHDR.get(url);
 if(!data){
  data=gzipBytes(url).then(bytes=>new HDRLoader().parse(bytes)).catch(error=>{embeddedHDR.delete(url);throw error;});
  embeddedHDR.set(url,data);
 }
 return data;
}
export function prepareEmbeddedRace(night:boolean){
 // Start shared downloads while the selected race session connects.
 void Promise.allSettled([prepareRaceCars(),reflectionData(night?stripReflectionURL:daylightURL,undefined,true)]);
}
// Light and project the venue and cars from the same world-space vertex. The
// normal matrix handles nonuniform scales on suspension and driver rigs.
function reuseWorldPosition(root:T.Object3D){
 const seen=new Set<T.Material>();
 const project=T.ShaderChunk.project_vertex.replace('mvPosition = modelViewMatrix * mvPosition;',
  'vec4 raceWorldPosition = modelMatrix * mvPosition;\nmvPosition = viewMatrix * raceWorldPosition;');
 root.traverse(object=>{
  if(!(object instanceof T.Mesh))return;
  for(const material of Array.isArray(object.material)?object.material:[object.material]){
   if(!(material instanceof T.MeshStandardMaterial)||seen.has(material))continue;
   seen.add(material);
   const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
   material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    if(shader.vertexShader.includes('#include <project_vertex>')&&shader.vertexShader.includes('#include <worldpos_vertex>')){
     shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',project)
      .replace('#include <worldpos_vertex>','vec4 worldPosition = raceWorldPosition;');
    }
   };
   material.customProgramCacheKey=()=>key+'-world-projection';
   material.needsUpdate=true;
  }
 });
}
function trackShadowMaterials(renderer:T.WebGLRenderer,standaloneSunShadow?:StandaloneSunShadow,cullSmall=false){
 // Three owns the default depth materials outside the scene graph. Release their
 // programs before renderer.dispose() clears the material-to-program bindings.
 const shadowMaterials=new Set<WeakRef<T.Material>>(),seenShadowMaterials=new WeakSet<T.Material>();
 const shadowMap=renderer.shadowMap,renderShadows=shadowMap.render;
 let drawShadow=renderer.renderBufferDirect;
 const trackShadowDraw:typeof drawShadow=function(camera,scene,geometry,material,object,group){
  if(cullSmall&&standaloneSunShadow&&camera instanceof T.OrthographicCamera&&geometry.boundingSphere&&
   !(object instanceof T.InstancedMesh||object instanceof T.BatchedMesh||object instanceof T.SkinnedMesh)){
   const texel=(camera.right-camera.left)/standaloneSunShadow.mapSize.x;
   if(geometry.boundingSphere.radius*2*object.matrixWorld.getMaxScaleOnAxis()<texel)return;
  }
  if(!seenShadowMaterials.has(material)){
   seenShadowMaterials.add(material);
   shadowMaterials.add(new WeakRef(material));
  }
  drawShadow.call(renderer,camera,scene,geometry,material,object,group);
 };
 shadowMap.render=function(lights,scene,camera){
  if(!this.enabled||(!this.autoUpdate&&!this.needsUpdate)||!lights.length){
   renderShadows.call(this,lights,scene,camera);
   return;
  }
  drawShadow=renderer.renderBufferDirect;
  renderer.renderBufferDirect=trackShadowDraw;
  if(standaloneSunShadow)standaloneSunShadow.rendering=true;
  try{renderShadows.call(this,lights,scene,camera);}
  finally{
   if(standaloneSunShadow)standaloneSunShadow.rendering=false;
   renderer.renderBufferDirect=drawShadow;
  }
 };
 return ()=>{
  shadowMap.render=renderShadows;
  for(const material of shadowMaterials)material.deref()?.dispose();
  shadowMaterials.clear();
 };
}
export function createScene(container:HTMLElement,track:Track=getTrack(),quality:'auto'|'high'='auto'){
 const params=new URLSearchParams(location.search);
 // Driver windows and the broadcast share a GPU at a live event. Space their
 // secondary views across the same display clock, including separate tabs.
 const displaySlot=params.get('team')==='a'?0:params.get('team')==='b'?2:4;
 const loadingAssets=new AbortController();
 const {pointAt,tangentAt}=track,night=track.night,embedded=import.meta.env.MCP_APP==='true';
 const highQuality=!embedded&&quality==='high';
 // Warm automatic quality at the same resolution and shadow budget it uses under
 // load. Reallocating both targets during a crowded first pit window drops frames.
 // The Wing and its occupied garages share the Silverstone pit approach.
 // Allocate its sustained-load tier before warming the HDR and depth targets.
 let standaloneTier=embedded||highQuality?0:(track.id==='silverstone'||track.id==='spa-francorchamps')?3:2;
 const renderRatio=()=>standaloneTier>0?Math.min(devicePixelRatio,1)*(.83**(standaloneTier-1)):Math.min(devicePixelRatio,embedded?1:1.5);
 const british=track.id==='silverstone',spa=track.id==='spa-francorchamps';
 const valley=spa?track.pointAt(805):undefined;
 const hazeColour=night?'#02040d':british?'#bcc9d0':spa?'#819892':'#c6c6bd';
 const scene=new T.Scene();scene.background=new T.Color(hazeColour);
 scene.fog=new T.FogExp2(hazeColour,night?.00024:british?.00035:spa?.00029:.00069);
 // The standalone output is opaque and gets its depth from the HDR target.
 // Present it directly on browsers that support a low-latency canvas.
 const canvas=document.createElement('canvas');
 const context=!embedded?canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,
  desynchronized:true,powerPreference:'high-performance'}):undefined;
 const renderer=new T.WebGLRenderer({canvas,context:context??undefined,antialias:false,powerPreference:'high-performance',depth:embedded});renderer.setPixelRatio(renderRatio());renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=night?.96:.92;renderer.info.autoReset=false;renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
 if(!embedded&&!highQuality){
  // The camera and shadow callbacks have now selected their instance ranges.
  // An empty draw still binds a program and uploads uniforms inside Three.
  const submit=renderer.renderBufferDirect;
  renderer.renderBufferDirect=function(camera,scene,geometry,material,object,group){
   if(object instanceof T.InstancedMesh&&object.count===0)return;
   if(object instanceof T.BatchedMesh&&(object as T.BatchedMesh&{_multiDrawCount?:number})._multiDrawCount===0)return;
   submit.call(this,camera,scene,geometry,material,object,group);
  };
 }
 renderer.debug.checkShaderErrors=import.meta.env.DEV||params.has('shaderDebug');
 renderer.domElement.style.visibility='hidden';container.append(renderer.domElement);renderer.domElement.setAttribute('aria-label',`Live 3D ${track.name} ${night?'night ':''}circuit`);
 const sunTint=night?'#c9dfff':british?'#fff5e8':'#ffe6c7';
 const sunPower=night?1.06:british?3.13:3.26;
 const sunHeight=night?120:british?89:69;
 const fillPower=night?.56:british?.59:.52;
 const camera=new T.PerspectiveCamera(45,1,.06,night?7500:5000),sun=night||embedded?new T.DirectionalLight(sunTint,sunPower):new SunLight(sunTint,sunPower);
 const standaloneSunShadow=!embedded&&sun instanceof SunLight?new StandaloneSunShadow():undefined;
 if(standaloneSunShadow&&sun instanceof SunLight)sun.shadow=standaloneSunShadow;
 let releaseShadowMaterials=trackShadowMaterials(renderer,standaloneSunShadow,!embedded&&!highQuality);
 sun.position.set(-80,sunHeight,-50);sun.castShadow=true;sun.shadow.mapSize.setScalar(embedded?768:2048);sun.shadow.camera.left=-65;sun.shadow.camera.right=65;sun.shadow.camera.top=65;sun.shadow.camera.bottom=-65;sun.shadow.camera.near=1;sun.shadow.camera.far=350;sun.shadow.normalBias=.025;sun.shadow.bias=-.00005;
 camera.name='Race camera';camera.layers.enable(understoreyLayer);camera.layers.enable(rainLayer);
 sun.shadow.camera.layers.enable(2);
 if(embedded){camera.layers.enable(1);sun.shadow.camera.layers.enable(1);}
 const hemisphere=new T.HemisphereLight(night?'#93a8cb':'#cfdef0',night?'#101323':'#504c3e',fillPower);scene.add(sun,hemisphere);if(sun instanceof T.DirectionalLight)scene.add(sun.target);else{sun.position.set(-80,sunHeight,-50);sun.shadow.camera.far=200;sun.shadow.mapSize.setScalar(1024);}
 let pmrem=new T.PMREMGenerator(renderer),environment:T.WebGLRenderTarget|undefined,disposed=false;
 let reflectionHDR:ReturnType<HDRLoader['parse']>|undefined;
 let drySky:T.Texture|null=null,stormSky:T.DataTexture|undefined,stormEnvironment:T.WebGLRenderTarget|undefined;
 function overcast(){
  if(stormSky)return;
  // Overcast radiance has a broad grey zenith and a cool, darker horizon.
  const w=64,h=32,data=new Uint8Array(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const az=x*Math.PI*2/w,alt=Math.PI*((y+.5)/h-.5);
   const cloud=.5+.5*Math.sin(az*3+alt*7)*Math.cos(az-alt*12);
   const level=night?19+7*cloud:85+28*Math.max(0,Math.sin(alt))+23*cloud;
   const i=4*(y*w+x);data[i]=level*.95;data[i+1]=level;data[i+2]=level*1.05;data[i+3]=255;
  }
  stormSky=new T.DataTexture(data,w,h);stormSky.colorSpace=T.SRGBColorSpace;
  stormSky.mapping=T.EquirectangularReflectionMapping;stormSky.magFilter=stormSky.minFilter=T.LinearFilter;stormSky.needsUpdate=true;
  if(!night)stormEnvironment=pmrem.fromEquirectangular(stormSky);
 }
 let reflectionError:string|null=null;
 function uploadReflections(hdr:ReturnType<HDRLoader['parse']>){
  const map=drySky&&!night&&!british?drySky:new T.DataTexture(hdr.data,hdr.width,hdr.height,T.RGBAFormat,hdr.type);
  const keepSky=!night&&!british;
  map.mapping=T.EquirectangularReflectionMapping;map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;map.flipY=true;map.needsUpdate=true;
  // Only the reflection panorama carries the low apron, roof and tree belt.
  // Keep the unfiltered sky resource available for the visible background.
  let surround=map;
  if(!night&&hdr.width&&hdr.height&&hdr.data){
   const data=hdr.data.slice(),half=hdr.type===T.HalfFloatType;
   const low=Math.floor(hdr.height*.42),high=Math.ceil(hdr.height*.57);
   for(let x=0;x<hdr.width;x++){
    const az=x*2*Math.PI/hdr.width,stands=Math.cos(az-(british?.57:2.1))>.18;
    const grandstand=stands&&Math.cos(az*3.1+.4)>-.47;
    const crest=grandstand?.096+.012*Math.sin(az*3):.045+.023*Math.sin(az*(british?7:13))+.014*Math.sin(az*31);
    for(let y=low;y<high;y++){
     const alt=(.5-y/hdr.height)*Math.PI;
     if(alt>crest)continue;
     const band=grandstand&&alt>crest-.017;
     const opening=grandstand&&alt>.004&&alt<.043&&Math.sin(az*26)>.44;
     const gain=band?1.42:opening?.77:alt>-.026?(grandstand?.17:.31):.63;
     for(let c=0;c<3;c++){
      const i=(y*hdr.width+x)*4+c;
      const light=(half?T.DataUtils.fromHalfFloat(data[i]):data[i])*gain+(band?.19:0);
      data[i]=half?T.DataUtils.toHalfFloat(light):light;
     }
    }
   }
   surround=new T.DataTexture(data,hdr.width,hdr.height,T.RGBAFormat,hdr.type);
   surround.mapping=map.mapping;surround.flipY=true;surround.needsUpdate=true;
  }
  try{
   environment=pmrem.fromEquirectangular(surround);scene.environment=environment.texture;
   scene.environmentIntensity=night?.82:.65;
   if(keepSky){drySky=map;scene.background=map;scene.backgroundIntensity=.8;scene.backgroundRotation.y=1.3;scene.environmentRotation.y=1.3;}
  }finally{
   if(surround!==map)surround.dispose();
   if(drySky!==map)map.dispose();
  }
 }
 const loadReflections=()=>reflectionData(night?stripReflectionURL:daylightURL,loadingAssets.signal,embedded).then(hdr=>{
  if(disposed)return;
  reflectionHDR=hdr;
  if(!contextLost&&!gl.isContextLost())uploadReflections(hdr);
 }).catch(error=>{if(!disposed)reflectionError=String(error);});
 if(night){
  // Equirectangular city sky. Warm scattered light stays near the skyline.
  const sky=document.createElement('canvas');sky.width=1024;sky.height=256;
  const ctx=sky.getContext('2d')!;const pixels=ctx.createImageData(sky.width,sky.height);
  for(let y=0;y<sky.height;y++)for(let x=0;x<sky.width;x++){
   const elev=(.5-y/sky.height)*Math.PI,az=x/sky.width*Math.PI*2;
   const haze=Math.exp(-Math.max(0,elev)*5.6),stripGlow=.46+.54*Math.cos(az-1.4)**6;
   const skyglow=Math.exp(-Math.abs(elev-.045)*11)*(.72+.16*Math.sin(az*7)+.12*Math.cos(az*13));
   const index=(y*sky.width+x)*4;
   const star=elev>.22&&((Math.imul((x+1)*(y+73),2654435761)>>>0)%1601===0)?44:0;
   pixels.data[index]=8+80*haze*stripGlow+star+52*skyglow;pixels.data[index+1]=12+50*haze*stripGlow+star+31*skyglow;
   pixels.data[index+2]=24+29*haze+star+19*skyglow;pixels.data[index+3]=255;
  }
  ctx.putImageData(pixels,0,0);const skyMap=new T.CanvasTexture(sky);
  skyMap.colorSpace=T.SRGBColorSpace;skyMap.mapping=T.EquirectangularReflectionMapping;
  drySky=skyMap;scene.background=skyMap;scene.fog=new T.FogExp2('#363741',.00034);
 }
 if(british){drySky=britishSky();scene.background=drySky;}
 const printAnisotropy=renderer.capabilities.getMaxAnisotropy();
 const anisotropy=Math.min(embedded?4:8,renderer.capabilities.getMaxAnisotropy());
 const darkBlue=new T.Color(0x7b9bea),flagWhite=new T.Color(0xd9e1ff);
 const surfaceWater={value:0};
 const batchCrowds=!highQuality||!night;
 const circuit=loadCircuit(scene,track,pmrem,anisotropy,surfaceWater,renderer.extensions.has('WEBGL_multi_draw'),printAnisotropy,batchCrowds,highQuality),vegas=night?circuit:null;
 const redArrows=british?createRedArrows(scene):null;
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 const dryFog=scene.fog.color.clone(),rainFog=new T.Color(night?'#232936':'#565d64');
 const dryDensity=scene.fog.density,drySun=sun.intensity;
 const surfaceFx=surfaceEffects(scene,track,circuit.heightAt);
 const impacts=impactEffects(scene,track,circuit.heightAt);
 const sparks=createSparks(scene,track,circuit.heightAt);
 // Warm architectural spill is fixed to the two resort facades, independent of the car.
 if(night)for(const [lon,lat,colour] of [[-115.1757,36.1127,'#ffb875'],[-115.1693,36.1212,'#fd56a9']] as const){const q=track.project(lon,lat);const light=new T.PointLight(colour,8300,230,2);light.position.set(q.x,24,q.z);scene.add(light);}
 const sphereSpill=vegas?new T.PointLight('#ffab5f',21800,380,2):null;
 if(sphereSpill&&vegas){sphereSpill.position.copy(vegas.spherePosition);scene.add(sphereSpill);}
 const floodlightCandela=1140;
 const lights=night?Array.from({length:embedded?4:6},()=>{const l=new T.SpotLight('#f1f0e9',floodlightCandela,76,1.22,.76,2);scene.add(l,l.target);return l;}):[];
 const spot=lights[0];if(spot&&!embedded){spot.castShadow=true;spot.shadow.camera.layers.enable(2);spot.shadow.mapSize.set(384,384);spot.shadow.camera.near=.7;spot.shadow.camera.far=52;spot.shadow.normalBias=.021;spot.shadow.autoUpdate=false;spot.shadow.needsUpdate=true;}
 let lastSpot=-Infinity;
 // A camera-facing halo and a wide, feathered downlight occupy one fixture quad.
 const haze=night?new T.InstancedMesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  uniforms:{fogAmount:{value:.13}},
  vertexShader:`varying vec2 lampUV;void main(){
   vec4 eye=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
   eye.xy+=position.xy*vec2(6.,8.);gl_Position=projectionMatrix*eye;lampUV=uv-vec2(.5,.79);
  }`,
  fragmentShader:`uniform float fogAmount;varying vec2 lampUV;void main(){
   float depth=-lampUV.y;float spread=.035+.34*max(0.,depth);
   float cone=exp(-3.*lampUV.x*lampUV.x/(spread*spread))*smoothstep(0.,.12,depth)*(1.-smoothstep(.08,.79,depth));
   float halo=exp(-24.*length(lampUV*vec2(1.,1.33)));
   gl_FragColor=vec4(1.,.91,.77,.31*halo+fogAmount*cone);
  }`}),lights.length):null;
 const lampPose=new T.Object3D(),fixtureStations=lights.map(()=>NaN),fixtureBoxes=lights.map(()=>NaN),fixtureGains=lights.map(()=>1);
 if(haze)scene.add(haze);
 const probe=night&&!embedded?new T.LightProbe():null;
 const hospitalityProbe=new T.SphericalHarmonics3(),sphereProbe=new T.SphericalHarmonics3(),probeDirection=new T.Vector3(),basis=new Array<number>(9);
 if(probe){scene.add(probe);probe.intensity=.32;}
 function zoneProbe(sh:T.SphericalHarmonics3,colour:T.Color,dx:number,dz:number){
  T.SphericalHarmonics3.getBasisAt(probeDirection.set(dx,.35,dz).normalize(),basis);
  for(let i=0;i<9;i++)sh.coefficients[i].copy(probeDirection.set(colour.r,colour.g,colour.b)).multiplyScalar(basis[i]);
 }
 zoneProbe(hospitalityProbe,new T.Color('#f1cb93'),.68,-.73);
 const weather=createRaceWeather(scene,track,circuit.heightAt,embedded,lights);
 const beauty=new RenderPass(scene,camera);
 // Postprocessing samples only colour. Keep multisampled depth for the
 // beauty pass and skip copying it to the single-sample framebuffer.
 const maxRaceSamples=embedded?0:Math.min(4,renderer.capabilities.maxSamples);
 const gl=renderer.getContext() as WebGL2RenderingContext;
 const packedHDR=!embedded&&renderer.extensions.has('EXT_color_buffer_float')&&
  Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.R11F_G11F_B10F,gl.SAMPLES) as Int32Array).includes(maxRaceSamples);
 const composer=embedded?null:new EffectComposer(renderer,new T.WebGLRenderTarget(1,1,{
  type:packedHDR?T.UnsignedInt101111Type:T.HalfFloatType,format:packedHDR?T.RGBFormat:T.RGBAFormat,samples:standaloneTier>=2?0:maxRaceSamples,resolveDepthBuffer:false,storeMultisampledDepthBuffer:false
 }));
 const edgeAA={value:standaloneTier>=2},edgePixel={value:new T.Vector2(1,1)},panStep={value:new T.Vector2()},protectedCars={value:[new T.Vector4(),new T.Vector4()]};
 let panSpeed=0,panSubject:'a'|'b'='a';
 const panPoint=new T.Vector3(),panOrigin=new T.Vector3();
 const bloom=highQuality?new UnrealBloomPass(new T.Vector2(1,1),.30,.21,1.20):null;
 if(composer){
  const renderBeauty=beauty.render;
  beauty.render=function(...args){
   renderBeauty.apply(this,args);
   // Only the HDR colour is consumed by the output pass. Let tile GPUs
   // retire the depth attachment without storing it in device memory.
   if(!this.renderToScreen&&!args[2].samples)gl.invalidateFramebuffer?.(gl.FRAMEBUFFER,[gl.DEPTH_ATTACHMENT]);
  };
  composer.addPass(beauty);
  if(bloom)composer.addPass(bloom);
  const output=new OutputPass();
  output.material.fragmentShader=output.material.fragmentShader.replace('// color space','gl_FragColor.rgb*=1.-.048*smoothstep(.10,.52,dot(vUv-.5,vUv-.5));\n// color space');
  if(highQuality)composer.renderTarget1.samples=0;
  {
   // Edge-directed antialiasing in the existing output pass avoids resolving
   // a multisample HDR target for every automatic-quality race window.
   output.uniforms.edgeAA=edgeAA;output.uniforms.edgePixel=edgePixel;
   output.material.fragmentShader=output.material.fragmentShader.replace('void main()',`
    uniform bool edgeAA;uniform vec2 edgePixel;
    float luminanceForAA(vec3 c){float y=dot(c,vec3(.299,.587,.114));return y/(1.+y);}
    vec3 smoothEdges(vec3 centre){
     vec2 pixel=edgePixel;
     float nw=luminanceForAA(texture2D(tDiffuse,vUv+pixel*vec2(-1.,1.)).rgb);
     float ne=luminanceForAA(texture2D(tDiffuse,vUv+pixel).rgb);
     float sw=luminanceForAA(texture2D(tDiffuse,vUv-pixel).rgb);
     float se=luminanceForAA(texture2D(tDiffuse,vUv+pixel*vec2(1.,-1.)).rgb);
     float mid=luminanceForAA(centre),lo=min(mid,min(min(nw,ne),min(sw,se))),hi=max(mid,max(max(nw,ne),max(sw,se)));
     if(hi-lo<max(.025,hi*.12))return centre;
     vec2 edge=vec2(sw+se-nw-ne,nw+sw-ne-se);
     edge=clamp(edge/(min(abs(edge.x),abs(edge.y))+max((nw+ne+sw+se)*.03125,.008)),-6.,6.)*pixel;
     vec3 inner=.5*(texture2D(tDiffuse,vUv-edge/6.).rgb+texture2D(tDiffuse,vUv+edge/6.).rgb);
     vec3 outer=.5*inner+.25*(texture2D(tDiffuse,vUv-edge*.5).rgb+texture2D(tDiffuse,vUv+edge*.5).rgb);
     float y=luminanceForAA(outer);return y<lo||y>hi?inner:outer;
    }
    void main()`).replace('gl_FragColor = texture2D( tDiffuse, vUv );',
     'gl_FragColor = texture2D( tDiffuse, vUv ); if(edgeAA)gl_FragColor.rgb=smoothEdges(gl_FragColor.rgb);');
  }
  const pursuit={value:0};
  output.uniforms.pursuit=pursuit;output.uniforms.panStep=panStep;output.uniforms.protectedCars=protectedCars;
  output.material.fragmentShader=output.material.fragmentShader.replace('varying vec2 vUv;',
   `varying vec2 vUv; uniform vec2 panStep; uniform vec4 protectedCars[2]; uniform float pursuit;
    float clearance(vec4 box){
     vec2 outside=max(box.xy-vUv,vUv-box.zw);
     return smoothstep(.003,.031,max(outside.x,outside.y));
    }`)
   .replace('// tone mapping',`if(dot(panStep,panStep)>0.){
    vec2 radial=vUv-vec2(.5,.60);
    vec2 motion=pursuit>0.?radial*length(radial)*pursuit:panStep;
    vec2 d=motion*clearance(protectedCars[0])*clearance(protectedCars[1]);
    if(dot(d,d)>0.)gl_FragColor.rgb=.24*gl_FragColor.rgb+.19*(texture2D(tDiffuse,vUv+d).rgb+texture2D(tDiffuse,vUv-d).rgb+texture2D(tDiffuse,vUv+d*.46).rgb+texture2D(tDiffuse,vUv-d*.46).rgb);
   }
   // tone mapping`);
  scene.onBeforeRender=(_renderer,_scene,eye)=>{
   // Reflector computes the oblique projection immediately before drawing.
   // Use that frustum, not the main lens, to select reflected stands.
   if(eye.name==='Wet pavement'&&eye instanceof T.PerspectiveCamera&&camera.zoom===1){
    const height=_renderer.getRenderTarget()!.height;
    circuit.viewDetail(eye,eye.zoom,1,height/eye.zoom,true);
   }
   if(eye!==camera||!panSpeed)return;
   pursuit.value=activeMode==='chase'?panSpeed*.00045:0;
   for(const [i,id] of (['a','b'] as const).entries()){
    const root=cars[id].root,box=protectedCars.value[i];box.set(2,2,-1,-1);
    if(!root.visible)continue;
    for(const x of [-1.04,1.04])for(const y of [-.04,1.27])for(const z of [-2.84,2.95]){
     const v=panPoint.set(x,y,z).applyMatrix4(root.matrixWorld).project(camera);
     if(v.z< -1||v.z>1)continue;
     const u=v.x*.5+.5,w=v.y*.5+.5;
     box.x=Math.min(box.x,u);box.y=Math.min(box.y,w);box.z=Math.max(box.z,u);box.w=Math.max(box.w,w);
    }
   }
   const root=cars[panSubject].root.matrixWorld;
   panOrigin.set(0,.5,0).applyMatrix4(root).project(camera);
   panPoint.set(0,.5,1).applyMatrix4(root).project(camera).sub(panOrigin);
   panStep.value.set(panPoint.x*camera.aspect,panPoint.y).normalize().multiplyScalar(panSpeed*.000085);
   panStep.value.x/=camera.aspect;
  };
  composer.addPass(output);
 }
 const paintSheet=liveryAtlas();
 const reviewKey=params.get('review');
 const reviewView=reviewKey&&Object.hasOwn(reviewViews,reviewKey)?reviewKey as keyof typeof reviewViews:null;
 const reviewPose=reviewView?reviewViews[reviewView].pose:undefined;
 const reviewProgress=reviewView?reviewViews[reviewView].progress:1;
 const stageProgress=reviewPose==='overhead'?.08:reviewPose==='lift'?.10:reviewPose==='breakdown'?.63:reviewProgress;
 // Three installs a renderer-specific dispose listener on each morphed geometry.
 // A cached template outlives the context, so both cars use a scene-owned copy.
 const morphGeometry=new Map<T.BufferGeometry,T.BufferGeometry>();
 function sceneMorph(source:T.BufferGeometry){
  let geometry=morphGeometry.get(source);
  if(!geometry){geometry=source.clone();geometry.userData.shared=true;morphGeometry.set(source,geometry);}
  return geometry;
 }
 const batchHardware=!embedded;
 const carViewHeight=()=>renderer.domElement.height;
 const carWater={a:{value:0},b:{value:0}};
 const cars={a:createCar('a',track,paintSheet,sceneMorph,carWater.a,reviewPose??undefined,reviewProgress,batchHardware,carViewHeight),b:createCar('b',track,paintSheet,sceneMorph,carWater.b,undefined,1,batchHardware,carViewHeight)};scene.add(cars.a.root,cars.b.root);
 let safetyCar:ReturnType<typeof createSafetyCar>|undefined;
 let rearTarget:T.WebGLRenderTarget|undefined;
 function mirrorTarget(){
  if(!rearTarget){
   rearTarget=new T.WebGLRenderTarget(embedded?320:highQuality?512:384,embedded?80:highQuality?128:96);
  }
  return rearTarget;
 }
 const rearScene=new T.Scene();rearScene.matrixWorldAutoUpdate=false;
 const rearFrustum=new T.Frustum(),rearProjection=new T.Matrix4(),carBounds=new T.Sphere(new T.Vector3(),4.2);
 const rearCamera=new T.PerspectiveCamera(55,2,.1,embedded?125:highQuality?500:175);let mirrorFrame=0,mirrorSide=0,mirrorSeed=0,mirrorSeat:'a'|'b'|undefined;
 let lastRearRefresh=-Infinity;
 let mirrorDeferred=false;
 let standaloneShadowDirty=true;
 let studioSeat:'a'|'b'=params.get('subject')==='b'?'b':'a';
 let studio:ReturnType<typeof createShowroom>|undefined;let finish:Finish='colour';
 const turntable=new ShowroomTurntable();
 const field=createField(track,circuit.heightAt,paintSheet,surfaceWater,!embedded&&(highQuality||british));scene.add(field.root,field.signage);
 const crew=pitCrew(scene,track,field.inkMap);
 const loading=document.createElement('div');loading.className='model-loading';loading.setAttribute('elementtiming','race-loading');loading.textContent='LOADING MCP GP';if(!embedded)container.append(loading);
 let assetsLoaded=false,presentationReady=false,mirrorMs=0,mainMs=0,contextLost=false;
 let warmStep=0,warmSubmitted=false,warmFence:WebGLSync|null=null;
 let programsWarming=false,programsWarmed=false,atlasUploaded=false,reflectionReady=!embedded;
 const reflectionDeadline=performance.now()+600;
 let warmupError:string|null=null;
 // Compile the final lit materials once. Adding the environment after the first
 // visible draw used to invalidate the PBR variants on the following frames.
 if(embedded)void loadReflections().finally(()=>{reflectionReady=true;});
 // Unblock async shader warmup when a hidden iframe is disposed before its next rAF.
 let warmFrame=0,resumeWarm:(()=>void)|undefined,warmGeneration=0;
 function cancelWarmFrame(){
  warmGeneration++;
  if(warmFrame)cancelAnimationFrame(warmFrame);
  warmFrame=0;resumeWarm?.();resumeWarm=undefined;
 }
 function nextWarmFrame(){
  return new Promise<void>(resolve=>{
   resumeWarm=resolve;
   warmFrame=requestAnimationFrame(()=>{warmFrame=0;resumeWarm=undefined;resolve();});
  });
 }
 const onContextLost=(e:Event)=>{
  e.preventDefault();cancelWarmFrame();
  contextLost=true;presentationReady=false;warmSubmitted=false;warmFence=null;
  renderer.domElement.style.visibility='hidden';
  loading.hidden=false;
 };
 const onContextRestored=()=>{
  mirrorQueue.length=submittedMeshes=0;queuedEarly=false;mirrorSeen.clear();mirrorReady=false;mirrorSeed=0;
  onboardQueue.length=startingVenueQueue.length=0;
  surveyDepth?.dispose();surveyDepth=undefined;warmupError=null;atlasUploaded=false;contextLost=false;programsWarming=false;programsWarmed=false;
  warmStep=mirrorFrame=mirrorSide=0;lastShadow=lastSpot=lastRearRefresh=-Infinity;
  // Three replaces the shadow renderer and discards framebuffer contents.
  releaseShadowMaterials();releaseShadowMaterials=trackShadowMaterials(renderer,standaloneSunShadow,!embedded&&!highQuality);
  standaloneShadowDirty=true;mirrorSeat=undefined;mirrorDeferred=false;
  for(const id of seats){
   cars[id].setMirror(null);
   if(cars[id].root.parent===studio?.scene)scene.add(cars[id].root);
  }
  studio?.dispose();studio=undefined;
  circuit.puddles.reset();
  environment?.dispose();environment=undefined;scene.environment=null;
  stormEnvironment?.dispose();stormEnvironment=undefined;
  if(scene.background===stormSky)scene.background=drySky;
  stormSky?.dispose();stormSky=undefined;
  pmrem.dispose();pmrem=new T.PMREMGenerator(renderer);
  try{
   circuit.restoreEnvironment(pmrem);
   if(reflectionHDR)uploadReflections(reflectionHDR);
  }catch(error){reflectionError=String(error);}
 };
 renderer.domElement.addEventListener('webglcontextlost',onContextLost);
 renderer.domElement.addEventListener('webglcontextrestored',onContextRestored);
 const cameraDebug=params.has('cameraDebug');
 if(!embedded)void Promise.all([cars.a.loaded,cars.b.loaded,circuit.loaded,crew.loaded,field.loaded,loadReflections()]).then(()=>{
  if(disposed)return;
  if(!cars.a.ready||!cars.b.ready||!circuit.ready||!crew.ready||!field.ready){
   loading.textContent='3D ASSET UNAVAILABLE';return;
  }
  if(!highQuality&&british){
   reuseWorldPosition(scene);
   prepareSunLighting(scene);
  }
  assetsLoaded=true;
 }).catch(err=>{if(!disposed){reflectionError=String(err);loading.textContent='3D ASSET UNAVAILABLE';}});
 function warmStandalone(){
  const generation=warmGeneration;
  programsWarming=true;
  // WebGL variants differ between the scene and the LDR mirror. Queue both
  // before querying any uniforms, then spread driver reflection over frames.
  const previousTarget=renderer.getRenderTarget();
  try{
   renderer.setRenderTarget(composer?.readBuffer??null);
   renderer.compile(scene,camera);
   renderer.setRenderTarget(mirrorTarget());
   // Scenery also enters the actual mirror on the first onboard frame.
   renderer.compile(scene,rearCamera);
  }finally{renderer.setRenderTarget(previousTarget);}
  void warmPrograms(generation).then(()=>{
   if(warmIsCurrent(generation))programsWarmed=true;
  }).catch(error=>{
   if(warmIsCurrent(generation)){warmupError=String(error);loading.textContent='3D ASSET UNAVAILABLE';}
  });
 }
 const pan=new T.Vector3(),orbit=new T.Spherical();let panAnchor=-1,panTime=0,orbitYaw=0,orbitPitch=0,zoom=1,pointer:number|null=null;
 const element=renderer.domElement;
 const orbitStart=(e:PointerEvent)=>{if(selectedMode!=='showroom'||reviewView||e.button!==0||pointer!==null)return;pointer=e.pointerId;element.setPointerCapture(pointer);if(turntable.isRunning){turntable.setRunning(false);element.dispatchEvent(new CustomEvent('turntablechange',{bubbles:true,detail:{running:false}}));}};
 const orbitMove=(e:PointerEvent)=>{if(e.pointerId!==pointer)return;orbitYaw-=e.movementX*.007;orbitPitch=T.MathUtils.clamp(orbitPitch+e.movementY*.005,-.8,1.2);};
 const orbitEnd=()=>{pointer=null;};
 function releaseOrbit(){
  if(pointer!==null&&element.hasPointerCapture(pointer))element.releasePointerCapture(pointer);
  pointer=null;
 }
 const orbitZoom=(e:WheelEvent)=>{if(selectedMode!=='showroom'||reviewView)return;e.preventDefault();zoom=T.MathUtils.clamp(zoom*Math.exp(.001*e.deltaY),.42,2.8);};
 element.addEventListener('pointerdown',orbitStart);element.addEventListener('pointermove',orbitMove);element.addEventListener('lostpointercapture',orbitEnd);element.addEventListener('wheel',orbitZoom,{passive:false});
 let selectedMode:CameraMode='broadcast',activeMode:CameraMode='side',cameraLabel='SIDE / STABILISED';
 let lookBack=false,racingLineMode:RacingLineMode='off',racingLineSeat:'a'|'b'='a',hiddenCar:'a'|'b'|null=null;
 let racingLine:ReturnType<typeof createRacingLine>|undefined;
 const director=new BroadcastDirector(),driverHead=new DriverHead(),mountRotation=new T.Quaternion();
 const aerial=new TrackingCameraRig(AERIAL_CAMERA),side=new TrackingCameraRig(SIDE_CAMERA),chase=new TrackingCameraRig(CHASE_CAMERA),target=new T.Vector3(),desired=new T.Vector3();
 const carPosA=new T.Vector3(),carPosB=new T.Vector3(),focusPos=new T.Vector3(),rearPos=new T.Vector3(),upAxis=new T.Vector3(0,1,0),detailPos=new T.Vector3(),detailOffset=new T.Vector3(0,.45,0);
 const visitMap=new Map<Constructor,GarageVisit>();
 const locationOnTrack={x:0,z:0},carTangent={x:0,z:0},roadHere={x:0,z:0},roadAhead={x:0,z:0};
 const carPosition=(c:Pick<RenderCar,'distance'|'offset'>,out=new T.Vector3())=>{const q=pointAt(c.distance,c.offset,locationOnTrack);return out.set(q.x,circuit.heightAt(c.distance),q.z);};
 let covering:Constructor|undefined;
 const garages=Object.keys(garageBay) as Constructor[];
 const boxOffset=pitBoxOffset(track);
 const crewFrustum=new T.Frustum(),crewProjection=new T.Matrix4();
 const crewBounds=new Map(garages.map(team=>{
  const box=pitBox(track,team),pos=carPosition({distance:box,offset:boxOffset});
  pos.y+=1.0;
  return [team,new T.Sphere(pos,5.7)] as const;
 }));
 function warmRivalMirror(root:T.Group){
  // The first close rival in a mirror uses an LDR target. A main HDR draw
  // or compile() alone doesn't exercise the Metal pipeline for that target.
  const previousTarget=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate;
  const visible=root.visible;
  const scenery=scene.children.filter(o=>o.visible&&o!==root&&!(o instanceof T.Light));
  for(const o of scenery)o.visible=false;
  cars.a.setMirrorVisible(false);cars.b.setMirrorVisible(false);
  try{
   renderer.shadowMap.autoUpdate=false;
   renderer.setRenderTarget(mirrorTarget());
   root.visible=true;
   rearCamera.position.copy(root.localToWorld(new T.Vector3(1.7,1.05,5.2)));
   rearCamera.lookAt(root.localToWorld(new T.Vector3(0,.53,0)));
   renderer.render(scene,rearCamera);
  }finally{
   renderer.setRenderTarget(previousTarget);renderer.shadowMap.autoUpdate=shadows;
   for(const o of scenery)o.visible=true;
   root.visible=visible;
   cars.a.setMirrorVisible(true);cars.b.setMirrorVisible(true);
  }
 }
 // Queue distinct material/geometry variants over several presented frames.
 // The lighting scene contains the same lights, fog and environment, without
 // traversing both cars and the venue for every compile() invocation.
 const mirrorLights=new T.Scene(),mirrorQueue:T.Mesh[]=[],mirrorSeen=new Set<string>();
 const onboardQueue:T.Mesh[]=[],startingVenueQueue:T.Mesh[]=[];
 let mirrorReady=false,queuedEarly=false,submittedMeshes=0;
 const parallelCompile=gl.getExtension('KHR_parallel_shader_compile');
 const warmCamera=new T.PerspectiveCamera();
 warmCamera.name='Shader warmup';mirrorLights.matrixWorldAutoUpdate=false;
 function gatherMirrorMeshes(){
  mirrorLights.children=scene.children.filter(o=>o instanceof T.Light);
  mirrorLights.environment=scene.environment;mirrorLights.fog=scene.fog;
  scene.traverse(o=>{
   if(!(o instanceof T.Mesh)||Array.isArray(o.material)||o instanceof T.LOD||!o.layers.test(camera.layers))return;
   // Water reflectors launch a nested scene pass and must only draw in the live venue.
   if('isReflector' in o)return;
   // InstancedMesh and BatchedMesh both inherit the public type "Mesh".
   // Their program keys differ even without per-instance colours.
   const kind=o instanceof T.BatchedMesh?'batch':o instanceof T.InstancedMesh?'instances':o.type;
   const key=o.material.uuid+'/'+kind+'/'+(o.geometry.morphAttributes.position?.length??0)+'/'+Boolean(o.geometry.attributes.color)+'/'+Boolean(o instanceof T.InstancedMesh&&o.instanceColor);
   if(mirrorSeen.has(key))return;
   mirrorSeen.add(key);mirrorQueue.push(o);
  });
 }
 function gatherOpeningGeometry(){
  if(!british)return;
  const geometries=new Set(mirrorQueue.map(mesh=>mesh.geometry));
  for(const car of [cars.a,cars.b]){
   const lod=car.chassis.children.find(child=>child instanceof T.LOD);
   lod?.levels[0]?.object.traverse(object=>{
    if(!(object instanceof T.Mesh)||Array.isArray(object.material)||!object.layers.test(camera.layers)||geometries.has(object.geometry))return;
    geometries.add(object.geometry);onboardQueue.push(object);
   });
  }
  // The opening onboard reveals survey tiles and instance batches behind the
  // side camera. Stage the local venue as well as the car before this cut.
  if(selectedMode==='broadcast'&&embeddedTier===0){
   const mount=cars.a.chassis,{height,offset,back,pitch,fov}=onboardLens(true);
   // Allow for the car rolling forward and turning during the opening hold.
   const openingLens=new T.PerspectiveCamera(fov+24,camera.aspect,.06,790);
   openingLens.position.copy(mount.localToWorld(new T.Vector3(offset,height,-back-12)));
   openingLens.lookAt(mount.localToWorld(new T.Vector3(offset,height-12*Math.tan(T.MathUtils.degToRad(pitch)),12)));
   openingLens.updateMatrixWorld();
   const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(openingLens.projectionMatrix,openingLens.matrixWorldInverse));
   const bounds=new T.Sphere();
   const nearby:{mesh:T.Mesh;distance:number}[]=[];
   scene.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh)||Array.isArray(mesh.material)||!mesh.layers.test(camera.layers))return;
    if(mesh instanceof T.InstancedMesh&&mesh.name.startsWith('Distant ')){
     startingVenueQueue.push(mesh);return;
    }
    const centre=mesh.userData.cullCenter as T.Vector3|undefined;
    if(!centre||geometries.has(mesh.geometry))return;
    bounds.center.copy(centre);bounds.radius=mesh.userData.cullRadius;
    if(frustum.intersectsSphere(bounds))nearby.push({mesh,distance:centre.distanceToSquared(openingLens.position)});
   });
   let bytes=0;
   for(const {mesh} of nearby.sort((a,b)=>a.distance-b.distance)){
    const geometry=mesh.geometry;
    if(geometries.has(geometry))continue;
    const size=(geometry.index?.array.byteLength??0)+Object.values(geometry.attributes).reduce((bytes,attribute)=>
     bytes+(attribute instanceof T.InterleavedBufferAttribute?attribute.data.array:attribute.array).byteLength,0);
    if(startingVenueQueue.length>=120)break;
    if(size>128*1024||bytes+size>2*1024*1024)continue;
    bytes+=size;geometries.add(geometry);startingVenueQueue.push(mesh);
   }
  }
 }
 function compileFramebuffers(){
  const target=renderer.getRenderTarget(),main=new T.Group(),rear=new T.Group();
  main.children=mirrorQueue.slice(submittedMeshes);rear.children=main.children.filter(mesh=>mesh.layers.test(rearCamera.layers));
  try{
   renderer.setRenderTarget(null);
   // Submit both target formats before asking the driver about completion.
   // compileAsync immediately polls the main programs, delaying mirror work
   // and texture uploads on drivers that synchronise on that first query.
   renderer.compile(main,camera,mirrorLights);
   renderer.setRenderTarget(mirrorTarget());
   renderer.compile(rear,rearCamera,mirrorLights);
   submittedMeshes=mirrorQueue.length;
  }finally{renderer.setRenderTarget(target);gl.flush();}
 }
 // The survey barrier uses a batched depth program. Submit it while the
 // colour programs link, before the first camera cut needs its uniforms.
 let surveyDepth:T.MeshDepthMaterial|undefined;
 function compileSurveyShadow(){
  const batch=mirrorQueue.find(mesh=>mesh instanceof T.BatchedMesh&&mesh.castShadow);
  if(!batch||Array.isArray(batch.material))return;
  const source=batch.material as T.MeshStandardMaterial;
  const material=new T.MeshDepthMaterial({map:source.map,alphaTest:source.alphaTest,
   side:source.shadowSide??(source.side===T.DoubleSide?T.DoubleSide:source.side===T.FrontSide?T.BackSide:T.FrontSide)});
  const target=renderer.getRenderTarget();
  try{
   batch.material=material;
   renderer.setRenderTarget(mirrorTarget());
   renderer.compile(batch,sun.shadow.camera,mirrorLights);
  }finally{batch.material=source;renderer.setRenderTarget(target);}
  return material;
 }
 // A real primitive exercises the vertex streams, depth program and framebuffer
 // format. Preserve grouped draw ranges and restore shared geometries together.
 function warmGeometry(meshes:readonly (T.Mesh|T.Points)[]){
  const ranges=new Map<T.BufferGeometry,number>();
  for(const mesh of meshes){
   const g=mesh.geometry;
   if(mesh instanceof T.BatchedMesh||g.groups.length||ranges.has(g))continue;
   ranges.set(g,g.drawRange.count);
   // Empty dynamic ranges already have their index storage. Submit the first
   // primitive now so entering a garage never allocates a new VAO mid-frame.
   const available=(g.index??g.attributes.position).count-g.drawRange.start;
   g.setDrawRange(g.drawRange.start,Math.max(0,Math.min(mesh instanceof T.Points?1:3,g.drawRange.count||available)));
  }
  return ()=>{for(const [g,count] of ranges)g.setDrawRange(g.drawRange.start,count);};
 }
 // Force an actual submission on each framebuffer. Compiling a material does
 // not allocate its VAO, or select the field's custom shadow-depth program.
 function warmRacePasses(){
  const view=new T.Scene();
  view.environment=scene.environment;view.fog=scene.fog;
  view.children.push(...scene.children.filter(o=>o instanceof T.Light));
  view.matrixWorldAutoUpdate=false;
  const pools=new Set<T.Mesh|T.Points>([...impacts.pools,...surfaceFx.pools,...sparks.pools]);
  const objects=[...pools];
  for(const car of [cars.a,cars.b])car.root.traverse(o=>{
   // A rival coming alongside can expose previously hidden non-casters,
   // including the moving front-wing decals, in either render target.
   if(o instanceof T.Mesh&&(!embedded||o.castShadow||/haloink|glove|wheeldish|wheel exposure/i.test(o.name)))objects.push(o);
  });
  field.root.traverse(o=>{if(o instanceof T.InstancedMesh)objects.push(o);});
  if(!embedded){
   objects.push(...crew.warmMeshes());
   // compile() links the survey shaders but does not upload their meshes
   // or textures. Submit one primitive from each static geometry before
   // the first camera cut can reveal an entire district in one frame.
   const seen=new Set<T.BufferGeometry>();
   circuit.root?.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh)||mesh instanceof T.BatchedMesh||seen.has(mesh.geometry))return;
    seen.add(mesh.geometry);objects.push(mesh);
   });
  }
  const restoreRanges=warmGeometry(objects);
  const restore=objects.map(o=>{
   const visible=o.visible,culled=o.frustumCulled,cast=o.castShadow;
   const before=o.onBeforeShadow,after=o.onAfterShadow;
   const count=o instanceof T.InstancedMesh?o.count:0,range=o.geometry.drawRange.count;
   const instanced=o.geometry instanceof T.InstancedBufferGeometry?o.geometry:null;
   const instances=instanced?.instanceCount??0;if(instanced)instanced.instanceCount=1;
   o.visible=true;o.frustumCulled=false;
   if(pools.has(o))o.castShadow=true;
   if(o instanceof T.InstancedMesh){
    o.count=1;
    if(o.name.startsWith('Field ')&&o.name!=='Field UndertrayShadow'){
     o.castShadow=true;o.onBeforeShadow=()=>{};o.onAfterShadow=()=>{};
    }
   }else if(o instanceof T.Points)o.geometry.setDrawRange(0,1);
   return ()=>{
    o.visible=visible;o.frustumCulled=culled;o.castShadow=cast;
    o.onBeforeShadow=before;o.onAfterShadow=after;
    if(o instanceof T.InstancedMesh)o.count=count;
    if(o instanceof T.Points)o.geometry.setDrawRange(0,range);
    if(instanced)instanced.instanceCount=instances;
   };
  });
  view.children.push(...objects);
  const target=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate;
  const scissor=new T.Vector4(),test=renderer.getScissorTest();renderer.getScissor(scissor);
  warmCamera.copy(camera,false);warmCamera.name='Shader warmup';
  try{
   renderer.setRenderTarget(composer?.readBuffer??null);
   renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
   // Three submits shadow depth before refreshing its per-scene light state.
   // Prime that state so the depth program uses the live light-count key.
   renderer.compile(new T.Group(),warmCamera,view);
   renderer.shadowMap.autoUpdate=true;
   renderer.render(view,warmCamera);
   renderer.shadowMap.autoUpdate=false;
   renderer.setRenderTarget(mirrorTarget());
   renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
   warmCamera.layers.mask=rearCamera.layers.mask;
   renderer.render(view,warmCamera);
  }finally{
   for(const reset of restore)reset();restoreRanges();
   renderer.setRenderTarget(target);renderer.setScissor(scissor);renderer.setScissorTest(test);
   renderer.shadowMap.autoUpdate=shadows;lastShadow=-Infinity;
  }
 }
 async function warmEmbedded(race:RenderRace,now:number){
  const generation=warmGeneration;
  programsWarming=true;
  const previousTarget=renderer.getRenderTarget();
  try{
   renderer.setRenderTarget(null);
   drawFrame(race,now,undefined,true);
   const renderScene=activeMode==='showroom'?studio!.scene:scene;
   renderScene.updateMatrixWorld();
   const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
   const view=new T.Group();
   renderScene.traverseVisible(o=>{
    if(o instanceof T.LOD&&o.autoUpdate)o.update(camera);
    if(o instanceof T.Mesh&&o.layers.test(camera.layers)&&(!o.frustumCulled||o.intersectsFrustum(frustum)))view.children.push(o);
   });
   renderer.compile(view,camera,renderScene);
   if(activeMode!=='showroom'){
    gatherMirrorMeshes();
    surveyDepth=compileSurveyShadow();
    compileFramebuffers();
    gatherOpeningGeometry();
   }
   // Upload each visible material's maps while its programs link. The first
   // broadcast frame uses the same circuit and livery textures as the cockpit.
   const maps=new Set<T.Texture>(),materials=new Set<T.Material>();
   if(drySky)maps.add(drySky);
   for(const item of [...view.children,...mirrorQueue]){
    const material=(item as T.Mesh).material;
    for(const m of Array.isArray(material)?material:[material]){
     if(materials.has(m))continue;
     materials.add(m);
     for(const value of Object.values(m)){
      if(value instanceof T.Texture&&!value.isRenderTargetTexture&&value.image&&value.image.complete!==false)maps.add(value);
     }
    }
   }
   for(const map of maps)renderer.initTexture(map);
   gl.flush();
  }finally{renderer.setRenderTarget(previousTarget);}
  // Let the main and mirror programs link before the first GPU submission.
  await warmPrograms(generation);
  if(!warmIsCurrent(generation))return;
  if(activeMode!=='showroom'){
   warmRacePasses();
   // The onboard transition also changes dashboard textures, fittings and
   // survey LODs. Exercise that code while the loading cover is still up.
   function warmCut(mode:CameraMode){
    const test=renderer.getScissorTest(),scissor=renderer.getScissor(new T.Vector4());
    renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
    try{drawFrame(race,now,mode);}
    finally{renderer.setScissor(scissor);renderer.setScissorTest(test);}
   }
   for(const mode of ['tcam-a','tcam-b'] as const){
    await nextWarmFrame();
    if(!warmIsCurrent(generation))return;
    warmCut(mode);
   }
   director.reset();
   // Prepare the actual vertex bindings in two scissored submissions. All
   // objects keep their live materials, instance attributes and world matrices.
   const target=renderer.getRenderTarget(),shadow=renderer.shadowMap.autoUpdate;
   const scissor=new T.Vector4(),test=renderer.getScissorTest(),clear=renderer.autoClear;
   renderer.getScissor(scissor);
   const mainMeshes=[...new Set([...mirrorQueue,...onboardQueue,...startingVenueQueue])];
   const flags=mainMeshes.map(mesh=>[mesh.visible,mesh.frustumCulled]);
   const restoreRanges=warmGeometry(mainMeshes);
   const lights=mirrorLights.children;
   try{
    renderer.shadowMap.autoUpdate=false;renderer.autoClear=false;
    for(const mesh of mainMeshes){mesh.visible=true;mesh.frustumCulled=false;}
    for(const rear of [false,true]){
     mirrorLights.children=lights.concat(rear?mirrorQueue.filter(mesh=>mesh.layers.test(rearCamera.layers)):mainMeshes);
     warmCamera.copy(rear?rearCamera:camera,false);warmCamera.name='Shader warmup';
     renderer.setRenderTarget(rear?mirrorTarget():null);renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
     renderer.render(mirrorLights,warmCamera);
    }
   }finally{
    restoreRanges();
    mainMeshes.forEach((mesh,i)=>{[mesh.visible,mesh.frustumCulled]=flags[i];});
    mirrorLights.children=lights;renderer.setRenderTarget(target);renderer.setScissor(scissor);renderer.setScissorTest(test);
    renderer.shadowMap.autoUpdate=shadow;renderer.autoClear=clear;
   }
   mirrorQueue.length=onboardQueue.length=startingVenueQueue.length=0;mirrorReady=true;
   while(crew.warmNextFabric(renderer)){/* Upload the remaining fabric textures before the real onboard cut. */}
   // Run the two halves through the live mirror path, then draw the chassis
   // with its assigned texture before exposing the canvas.
   for(let i=0;i<4&&mirrorSeed<2;i++)warmCut('side');
   surveyDepth?.dispose();surveyDepth=undefined;
   director.reset();
  }
  await warmPrograms(generation);
  if(warmIsCurrent(generation)){
   warmFence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
   programsWarmed=true;
  }
 }
 function warmIsCurrent(generation:number){
  return generation===warmGeneration&&!disposed&&!contextLost&&!gl.isContextLost();
 }
 async function warmPrograms(generation:number){
  const parallel=gl.getExtension('KHR_parallel_shader_compile');
  let slice=performance.now();
  for(const entry of renderer.info.programs?.slice()??[]){
   if(!entry.program)continue;
   while(parallel&&warmIsCurrent(generation)&&!gl.getProgramParameter(entry.program as WebGLProgram,parallel.COMPLETION_STATUS_KHR)){
    await nextWarmFrame();
    slice=performance.now();
   }
   if(!warmIsCurrent(generation))return;
   // After a successful link, skip the three synchronous compiler-log
   // queries Three otherwise issues per program. Failed links keep full diagnostics.
   const check=renderer.debug.checkShaderErrors;
   if(!gl.getProgramParameter(entry.program as WebGLProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(entry.program as WebGLProgram)??"Shader link failed");
   if(check&&embedded&&!cameraDebug)renderer.debug.checkShaderErrors=false;
   try{
    const uniforms=entry.getUniforms();
    if(standaloneSunShadow)cacheCascadeUniforms(uniforms);
    entry.getAttributes();
   }finally{renderer.debug.checkShaderErrors=check;}
   if(performance.now()-slice>5){await nextWarmFrame();slice=performance.now();}
  }
 }
 // Reduce secondary-view work under sustained frame pressure. Hysteresis
 // avoids reallocating targets on camera cuts or isolated shader compiles.
 const shadowCentre=new T.Vector3();
 const shadowMotion=embedded?undefined:standaloneShadowMotion(),sunDirection=embedded?undefined:new T.Vector3();
 let shadowExtent=0,embeddedTier=0,dispatchDelay=0;
 let balanced=embedded||standaloneTier>0,lastPresented=0,submitMs=0,frameMs=16.7,pressure=0,recovery=0,lastShadow=-Infinity;
 function updateQuality(now:number){
  const dt=now-lastPresented;lastPresented=now;
  if(!presentationReady||dt<=0||dt>(embedded?500:160))return;
  frameMs+=.08*(Math.min(dt,embedded?80:40)-frameMs);
  if(embedded){
   pressure=frameMs>18.5?pressure+dt:Math.max(0,pressure-dt);
   recovery=frameMs<17.4?recovery+dt:0;
   const tier=pressure>900?Math.min(2,embeddedTier+1):recovery>6500?Math.max(0,embeddedTier-1):embeddedTier;
   if(tier!==embeddedTier){
    embeddedTier=tier;pressure=recovery=0;
    renderer.setPixelRatio(Math.min(devicePixelRatio,1)*(1-.1*tier));
    circuit.setReflectionCadence(50+tier*8);
   }
   return;
  }
  if(quality==='high')return;
  // A 14 ms CPU submission still fits a 60 Hz frame. Resize only when
  // the presented frames themselves miss budget over a sustained interval.
  pressure=T.MathUtils.clamp(pressure+(frameMs>17.1?Math.min(dt,40):-dt),0,1000);
  recovery=frameMs<16.85&&submitMs<11?recovery+dt:0;
  // Resolution and depth-target reallocations can block a busy GPU process.
  // Require sustained headroom before rebuilding larger targets.
  const tier=pressure>850?Math.min(3,standaloneTier+1):recovery>45000?Math.max(0,standaloneTier-1):standaloneTier;
  if(tier!==standaloneTier){
   standaloneTier=tier;edgeAA.value=tier>=2;
   balanced=tier>0;pressure=0;recovery=0;
   standaloneShadowDirty=true;
   const ratio=renderRatio();
   if(composer){
    // Reduce multisample resolve cost under sustained frame pressure.
    const samples=tier>=2?0:maxRaceSamples;
    composer.renderTarget1.samples=composer.renderTarget2.samples=samples;
   }
   if(ratio!==renderer.getPixelRatio()){renderer.setPixelRatio(ratio);composer?.setPixelRatio(ratio);}
   sizeBloom(lastWidth,lastHeight);
  }
 }
 function render(race:RenderRace,now:number){
  if(disposed||!hasSize)return;
  if(contextLost||gl.isContextLost()){
   presentationReady=false;
   element.style.visibility='hidden';
   return;
  }
  for(const id of seats){
   const {distance,offset,speed,heading=0,steering=0,acceleration=0,lateralG=0}=race.cars[id];
   if(!Number.isFinite(distance)||!Number.isFinite(offset)||!Number.isFinite(speed)||!Number.isFinite(heading)
     ||!Number.isFinite(steering)||!Number.isFinite(acceleration)||!Number.isFinite(lateralG))return;
  }
  dispatchDelay=performance.now()-now;
  updateQuality(now);
  if(embedded){
   const waitForLighting=!reflectionReady&&now<reflectionDeadline;
   // The field and pit equipment load in parallel and can join after the
   // opening frame. A slow optional asset must not hold the grid on the map.
   if(waitForLighting||!circuit.ready||!cars.a.ready||!cars.b.ready){
    // The grid and both cars use this sheet. Transfer it while the selected
    // venue is loading, before the first race frame needs the sampler.
    if(parallelCompile&&reflectionReady&&!queuedEarly&&(cars.a.ready||field.ready||crew.ready)){
     queuedEarly=true;
     gatherMirrorMeshes();
     try{compileFramebuffers();}catch(error){if(!disposed&&!contextLost)reflectionError=String(error);}
    }
    if(!atlasUploaded){
     atlasUploaded=true;renderer.initTexture(paintSheet);
    }
    return;
   }
   if(!programsWarmed){
    if(!programsWarming){
     const generation=warmGeneration;
     void warmEmbedded(race,now).catch(error=>{if(warmIsCurrent(generation))warmupError=String(error);});
    }
    return;
   }
   if(warmFence){
    if(gl.clientWaitSync(warmFence,0,0)===gl.TIMEOUT_EXPIRED)return;
    gl.deleteSync(warmFence);warmFence=null;
   }
   const hadFrame=presentationReady;
   drawFrame(race,now);
   if(!hadFrame){
    if(contextLost||gl.isContextLost())return;
    presentationReady=true;
    renderer.domElement.style.visibility='';
   }
   return;
  }
  if(!assetsLoaded)return;
  if(!programsWarmed){
   if(!programsWarming)warmStandalone();
   return;
  }
  if(!warmSubmitted){
   if(warmStep===0&&selectedMode!=='showroom')warmRacePasses();
   if(warmStep<2&&selectedMode!=='showroom'){
    warmRivalMirror(warmStep++===0?cars.a.root:cars.b.root);return;
   }
   if(warmStep===2){
    warmStep++;
    if(selectedMode!=='showroom'&&composer){
     warmStandalonePitShadows(renderer,scene,camera,sun,composer.readBuffer,crew?.distantSuit,field.root,cars.a.root.getObjectByName('Rigid car shadow'));
     while(crew.warmNextFabric(renderer)){/* Upload each team's suit patch during loading. */}
     vegas?.warmLake(renderer,camera,composer.readBuffer);
     return;
    }
   }
   mirrorFrame=0;
   // A real onboard draw links both the close LOD and the offscreen mirror
   // programs while the loading overlay is still visible.
   if(selectedMode==='broadcast'&&warmStep++===3){drawFrame(race,now,'tcam-a');return;}
   director.reset();
   drawFrame(race,now);
   if(gl.isContextLost())return;
   warmSubmitted=true;
   warmFence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
   gl.flush();
  }else if(presentationReady){
   const start=performance.now();
   drawFrame(race,now);
   submitMs+=.10*(performance.now()-start-submitMs);
  }
  if(warmSubmitted&&!presentationReady){
   // Poll on subsequent frames. Race time remains server-owned throughout.
   if(warmFence&&gl.clientWaitSync(warmFence,0,0)===gl.TIMEOUT_EXPIRED)return;
   if(warmFence){gl.deleteSync(warmFence);warmFence=null;}
   presentationReady=true;renderer.domElement.style.visibility='';loading.hidden=true;
  }
 }
 const inBox=(v:GarageVisit|undefined)=>v&&(v.car.pit==='stopped'||(v.car.pit==='entry'&&v.gap>=-20&&v.gap<1)||(v.car.pit==='exit'&&v.gap>=0&&v.gap<14));
 const seats=['a','b'] as const;
 const recentImpact=(car:RenderCar,time:number)=>car.lastImpact&&time>=car.lastImpact.time&&time-car.lastImpact.time<.45;
 // Output goes directly to screen, so use the spare full-size HDR target
 // for wet frames. Edge AA avoids resolving overlapping mist and bloom
 // at 4x MSAA. The composer swaps buffers after every output pass.
 function renderComposed(wet:boolean){
  if(!composer)return;
  if(highQuality){
   edgeAA.value=wet;
   composer.readBuffer=wet?composer.renderTarget1:composer.renderTarget2;
   composer.writeBuffer=wet?composer.renderTarget2:composer.renderTarget1;
  }
  composer.render();
 }
 function drawShowroom(race:RenderRace,now:number,prepare:boolean){
  if(activeMode!=='showroom'&&safetyCar)safetyCar.car.visible=false;
  activeMode='showroom';
  mirrorDeferred=false;mirrorMs=0;surfaceWater.value=carWater.a.value=carWater.b.value=0;
  renderer.info.reset();container.classList.toggle('visor-edge',false);
  if(camera.view?.enabled)camera.clearViewOffset();
  if(!studio){
   studio=createShowroom(renderer,reviewPose?-.34*stageProgress:0,reviewView);
   studio.setStageFinish(finish);
  }
  const featuredCar=cars[studioSeat];
  if(highQuality)featuredCar.setLodRange(32);
  if(featuredCar.root.parent!==studio.scene){
   studio.scene.add(featuredCar.root);
   featuredCar.root.visible=true;
   featuredCar.root.position.set(0,0,0);featuredCar.root.rotation.set(0,0,0);
   featuredCar.setMirror(null);
  }
  featuredCar.update({...race.cars[studioSeat],steering:0,drs:false},true,true,now);
  const angle=params.get('angle')??'front';
  const key=reviewView?(reviewView==='hero'?finish:reviewView):angle==='front'?finish:angle==='wheel'?'front-corner':angle==='diffuser'?'diffuser-wire':angle==='steering'?'steering':null;
  let roll=0;
  if(key){
   const shot=referenceCameras[key];
   target.fromArray(shot.target);
   desired.fromArray(shot.direction).normalize().multiplyScalar(shot.distance);
   if(!reviewView&&!params.has('angle'))desired.applyAxisAngle(upAxis,turntable.update(now,!reducedMotion.matches));
   camera.position.copy(target).add(desired);
   roll=T.MathUtils.degToRad(shot.roll);
   camera.fov=2*T.MathUtils.radToDeg(Math.atan(shot.width/(2*shot.distance*camera.aspect)));
   const width=1000*camera.aspect;
   camera.setViewOffset(width,1000,shot.shift[0]*width,-shot.shift[1]*width,width,1000);
  }else{
   const pos=angle==='halo'?[-1,1.08,-1.1]:angle==='airbox'?[-.6,1.2,.65]:angle==='sidepod'?[-1.8,.85,1.9]:angle==='rear'?[-2.7,3.4,-6.6]:angle==='side'?[-8.6,1.2,0]:[-6,3.88,4.47];
   const aim=angle==='halo'?[-.25,.70,-.48]:angle==='airbox'?[0,.94,-.6]:angle==='sidepod'?[-.55,.54,.35]:[0,.42,0];
   camera.position.fromArray(pos);target.fromArray(aim);
   camera.fov=['rear','side'].includes(angle)?T.MathUtils.clamp(2*T.MathUtils.radToDeg(Math.atan(Math.tan(Math.PI/10)*4/(3*camera.aspect))),23,66):36;
  }
  if((orbitPitch||orbitYaw||zoom!==1)&&!reviewView){orbit.setFromVector3(desired.copy(camera.position).sub(target));orbit.theta+=orbitYaw;orbit.phi=T.MathUtils.clamp(orbit.phi-orbitPitch,.09,Math.PI*.496);orbit.radius*=zoom;camera.position.copy(desired.setFromSpherical(orbit)).add(target);}
  camera.lookAt(target);camera.rotateZ(roll);
  cameraLabel=`MCP GP / STUDIO / ${finish.toUpperCase()}`;
  camera.near=reviewView==='steering'||angle==='steering'?referenceCameras.steering.near:.06;
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  if(prepare)return;
  const mainStart=cameraDebug?performance.now():0;
  beauty.scene=studio.scene;
  if(bloom)bloom.strength=.042;
  renderer.shadowMap.autoUpdate=true;
  try{
   if(embedded)renderer.render(beauty.scene,camera);
   else renderComposed(false);
  }finally{renderer.shadowMap.autoUpdate=false;}
  if(cameraDebug)mainMs=performance.now()-mainStart;
 }
 function drawFrame(race:RenderRace,now:number,warmMode?:CameraMode,prepare=false){
  if((warmMode??selectedMode)==='showroom'){
   drawShowroom(race,now,prepare);
   return;
  }
  if(embedded&&presentationReady)crew?.warmNextFabric(renderer);
  const safety=race.phase==='racing'?race.control?.safetyCar:undefined;
  if(safety){
   if(!safetyCar){safetyCar=createSafetyCar(!!night,!embedded&&!!night);scene.add(safetyCar.car);}
   const point=pointAt(safety.distance,safety.offset),tangent=tangentAt(safety.distance);
   safetyCar.car.visible=safetyCar.ready;
   const front=safety.distance+1.49,rear=safety.distance-1.49,offset=safety.offset??0;
   const frontY=circuit.heightAt(front)+pavementHeight(track,front,offset);
   const rearY=circuit.heightAt(rear)+pavementHeight(track,rear,offset);
   safetyCar.car.position.set(point.x,.020+(frontY+rearY)*.5,point.z);
   safetyCar.car.rotation.set(Math.atan2(rearY-frontY,2.98),Math.atan2(tangent.x,tangent.z),0,'YXZ');
   safetyCar.flash(race.time,safety.distance,safety.releaseDistance-safety.distance<150,!balanced);
  }else if(safetyCar)safetyCar.car.visible=false;
  const visits=garageVisits(track,race.cars,race.field,visitMap);
  let featured=covering?visits.get(covering):undefined;
  if(!inBox(featured)){
   featured=undefined;
   let stoppedFallback:GarageVisit|undefined;
   for(const v of visits.values()){
    if(v.entry.seat&&inBox(v)){featured=v;break;}
    if(!stoppedFallback&&v.car.pit==='stopped')stoppedFallback=v;
   }
   featured??=stoppedFallback;
   covering=featured?.entry.constructorId;
  }
  const mode=warmMode??(selectedMode==='broadcast'?(featured?'pits':director.update(now,!!(recentImpact(race.cars.a,race.time)||recentImpact(race.cars.b,race.time)))):selectedMode);
  const previousMode=activeMode,cameraCut=mode!==previousMode;
  if(cameraCut){aerial.reset();side.reset();chase.reset();driverHead.reset();activeMode=mode;}
  if(previousMode==='showroom'&&cars[studioSeat].root.parent===studio?.scene)scene.add(cars[studioSeat].root);
  surfaceWater.value=race.control?.wetness??0;
  let nearby=0;
  if(highQuality&&(mode==='chase'||mode==='detail')&&race.field){
   const subject=mode==='detail'?race.cars[params.get('subject')==='b'?'b':'a'].distance:Math.max(race.cars.a.distance,race.cars.b.distance);
   for(const car of race.field){
    const gap=track.wrap(car.distance-subject);
    if(Math.min(gap,track.LENGTH-gap)<75&&++nearby>=4)break;
   }
  }
  const inTraffic=nearby>=4;
  renderer.info.reset();container.classList.toggle('visor-edge',params.has('visor')&&mode.startsWith('cockpit'));
  for(const id of seats){const c=race.cars[id],p=carPosition(c,id==='a'?carPosA:carPosB),t=tangentAt(c.distance,carTangent);cars[id].root.position.copy(p);cars[id].root.position.y=p.y+.026;cars[id].root.rotation.set(Math.atan2(circuit.heightAt(c.distance-3)-circuit.heightAt(c.distance+3),6),Math.atan2(t.x,t.z)+(c.heading??0),0,'YXZ');const flag=race.control?.safetyCar||(race.control?.yellowUntil??0)>race.time?'yellow':(race.cars[id==='a'?'b':'a'].distance-c.distance>track.LENGTH?'blue':'green');
   const cockpit=mode===`cockpit-${id}`;
   const station=track.wrap(c.distance);
   carWater[id].value=spa?race.control?.sectorWetness?.[station<track.SECTORS[1]?0:station<track.SECTORS[2]?1:2]??surfaceWater.value:surfaceWater.value;
   // The elevated T-cam has a separate telemetry overlay. Under iframe
   // pressure, skip the small dashboard and fittings behind the helmet.
   const dash=cockpit||(mode===`tcam-${id}`&&(embedded?embeddedTier===0:!balanced))||mode==='detail';
   const batchInRain=inTraffic&&carWater[id].value>.7;
   cars[id].update(c,cockpit,false,now,dash,flag,!embedded&&!balanced&&!batchInRain);}
  const onboard=mode.startsWith('cockpit')||mode.startsWith('tcam');
  const playerCam=onboard||mode.startsWith('chase-')||mode.startsWith('nose-');
  const leader=race.cars.a.distance>=race.cars.b.distance?'a':'b';
  const focus=playerCam?(mode.endsWith('-b')?'b':'a'):mode==='detail'?(params.get('subject')==='b'?'b':'a'):mode==='pits'&&featured?.entry.seat?featured.entry.seat:leader;
  if(hiddenCar){cars[hiddenCar].root.visible=false;cars[hiddenCar==='a'?'b':'a'].root.visible=true;}
  const c=race.cars[focus],p=mode==='pits'&&featured?carPosition({distance:pitBox(track,featured.entry.constructorId),offset:boxOffset},focusPos):(focus==='a'?carPosA:carPosB),elapsed=now/1000;
  // Resolve the shadow of fingers wrapped around the rim. Keep the larger
  // shadow footprint for external views of the field and trackside scenery.
  const extent=mode.startsWith('cockpit')?8:mode==='pits'?10:onboard||mode==='detail'?(embedded?17:22):embedded?45:65;
  if(sun instanceof T.DirectionalLight&&sun.shadow.camera.right!==extent){
   Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent});
   sun.shadow.camera.updateProjectionMatrix();
   sun.shadow.normalBias=extent<=10?.0009:extent<=22?.003:.025;
   sun.shadow.radius=extent===8?2:1;
  }
  const chequered=race.phase==='finished'||(race.phase==='racing'&&race.laps!==undefined&&(Math.max(race.cars.a.distance,race.cars.b.distance)>=race.laps*track.LENGTH||!!race.field?.some(car=>car.finishTime!==null)));
  if(spa){
   const sectors=race.control?.sectorWetness;
   if(sectors)circuit.sectorWater.value.fromArray(sectors);else circuit.sectorWater.value.setScalar(surfaceWater.value);
   circuit.ardennesShow?.update(race,track,elapsed,chequered,reducedMotion.matches);
  }
  circuit.britishShow?.update(race,track,elapsed,chequered,reducedMotion.matches);
  redArrows?.update(race,elapsed,chequered,reducedMotion.matches);
  circuit.sphereShow?.update(race,track,elapsed,chequered);
  if(sphereSpill&&circuit.sphereShow){const u=circuit.sphereShow.material.uniforms;sphereSpill.color.set('#ffbd62').lerp(darkBlue,u.helmetMix.value).lerp(flagWhite,u.flagMix.value);}
  sparks.update(race,p);impacts.update(race,camera);surfaceFx.update(race,renderer.domElement.height,!embedded&&!balanced);
  if(night){
   // The exported fixtures are 45 m apart with a shorter span at the timing line.
   const station=track.wrap(c.distance),row=Math.floor(station/45)*45,next=Math.min(row+45,track.LENGTH);
   const travel=(station-row)/(next-row);
   let first=mode==='pits'?featured:undefined;
   if(!first)for(const v of visits.values())if(v.gap>=-32&&v.gap<=20){first=v;break;}
   const firstBox=first?pitBox(track,first.entry.constructorId):null;
   let secondBox=firstBox,nearest=Infinity;
   for(const candidate of visits.values())if(candidate.gap>=-32&&candidate.gap<=20&&candidate!==first&&firstBox!==null){
    const box=pitBox(track,candidate.entry.constructorId),gap=Math.abs(box-firstBox);
    if(gap<nearest){nearest=gap;secondBox=box;}
   }
   let moved=false;
   lights.forEach((light,i)=>{
    const d=i<2?row:i<4?track.wrap(next):track.wrap(next+45),side=i%2?1:-1;
    const box=i===2?firstBox:i===3?secondBox:null;
    // Fixed luminaires only move when the selected row or occupied bay changes.
    if(fixtureStations[i]!==d||fixtureBoxes[i]!== (box??-1)){
     fixtureStations[i]=d;fixtureBoxes[i]=box??-1;moved=true;
     const stripPool=T.MathUtils.smoothstep(d,3150,3420)*(1-T.MathUtils.smoothstep(d,4180,4410));
     fixtureGains[i]=1+stripPool*(.17*Math.cos(d*.026+side*1.6)-.24);
     const housing=box!==null?pointAt(box+(i===2?-4.2:4.2),-26.4):pointAt(d,side*7.5);
     const aim=box!==null?pointAt(box,boxOffset):pointAt(d,side*1.9),h=circuit.heightAt(box??d);
     light.position.set(housing.x,h+(box!==null?5.78:12.47),housing.z);
     light.target.position.set(aim.x,h+(box!==null?.65:0),aim.z);
     if(haze){lampPose.position.copy(light.position);lampPose.position.y-=2.45;lampPose.updateMatrix();haze.setMatrixAt(i,lampPose.matrix);}
    }
    light.angle=box!==null?1.34:1.22;
    light.intensity=box!==null?185:i>=4?floodlightCandela*.46:floodlightCandela*fixtureGains[i]*(1-T.MathUtils.smoothstep(i<2?travel:1-travel,.59,1));
   });
   if(haze){
    if(moved){haze.instanceMatrix.needsUpdate=true;haze.computeBoundingSphere();}
    haze.material.uniforms.fogAmount.value=.018+.065*surfaceWater.value;
   }
   if(probe&&vegas&&sphereSpill){const mix=1-T.MathUtils.smoothstep(vegas.spherePosition.distanceTo(p),90,450);
    zoneProbe(sphereProbe,sphereSpill.color,-.61,.79);probe.sh.copy(hospitalityProbe).lerp(sphereProbe,mix);probe.intensity=.13+mix*.26;}
  }
  if(sun instanceof T.DirectionalLight){sun.position.set(p.x-80,p.y+sunHeight,p.z-50);sun.target.position.copy(p);}
  if(camera.view?.enabled)camera.clearViewOffset();
  if(mode.startsWith('cockpit')||mode.startsWith('tcam')){
   const id=mode.endsWith('-a')?'a':'b',v=race.cars[id];
   const tc=mode.startsWith('tcam'),{height,back,pitch,fov,offset}=onboardLens(tc);
   const mount=cars[id].chassis;
   mount.updateWorldMatrix(true,false);
   if(lookBack){
    camera.position.copy(mount.localToWorld(desired.set(0,1.18,-.82)));
    mount.localToWorld(target.set(0,.88,-16));
    camera.up.set(0,1,0).applyQuaternion(mount.getWorldQuaternion(mountRotation));camera.lookAt(target);
    camera.up.set(0,1,0);
    camera.fov=68;cameraLabel=`REAR VIEW / ${teamName(id==='a'?'Ferrari':'Mercedes').toUpperCase()}`;
   }else{
    // Read the line the driver will see in half a second, in the car's frame.
    const here=pointAt(v.distance,0,roadHere),ahead=pointAt(v.distance+Math.max(7,v.speed*.55),0,roadAhead);
    const tangent=tangentAt(v.distance,carTangent),dx=ahead.x-here.x,dz=ahead.z-here.z;
    const roadAngle=Math.atan2(dx*tangent.z-dz*tangent.x,dx*tangent.x+dz*tangent.z)-(v.heading??0);
    if(!tc)driverHead.update(now,roadAngle,v.steering??0,v.speed,v.acceleration??0,v.lateralG??0);
    const eyeX=offset+(tc?0:driverHead.lateral),eyeZ=-back+(tc?0:driverHead.forward);
    const yaw=tc?0:driverHead.yaw;
    const bump=reducedMotion.matches?0:Math.min(.003,kerbHeight(track,v.distance,v.offset+.82)*.09)*Math.min(1,v.speed/35)*Math.sin(now*.136);
    camera.position.copy(mount.localToWorld(desired.set(eyeX,height+bump,eyeZ)));
    mount.localToWorld(target.set(eyeX+12*Math.sin(yaw),height-12*Math.tan(T.MathUtils.degToRad(pitch)),eyeZ+12*Math.cos(yaw)));
    camera.up.set(0,1,0).applyQuaternion(mount.getWorldQuaternion(mountRotation));camera.lookAt(target);
    camera.up.set(0,1,0);
    if(!tc)camera.rotateZ(driverHead.roll);
    camera.fov=fov+(reducedMotion.matches?0:3.2*T.MathUtils.smoothstep(v.speed,18,92));cameraLabel=`${tc?'T-CAM':'ONBOARD'} / ${teamName(id==='a'?'Ferrari':'Mercedes').toUpperCase()}`;
   }
  }else if(mode.startsWith('chase-')||mode.startsWith('nose-')){
   const id=mode.endsWith('-a')?'a':'b',v=race.cars[id],nose=mode.startsWith('nose-');
   const mount=cars[id].chassis;
   mount.updateWorldMatrix(true,false);
   if(lookBack){
    camera.position.copy(mount.localToWorld(desired.set(0,nose?1.18:1.85,nose?-.82:5.6)));
    mount.localToWorld(target.set(0,.85,-14));
   }else if(nose){
    camera.position.copy(mount.localToWorld(desired.set(0,.74,1.15)));
    mount.localToWorld(target.set(0,.62,18));
   }else{
    const speedFovBoost=T.MathUtils.clamp(v.speed/100,0,1);
    const pullBack=5.6+speedFovBoost*.75;
    const steerLead=-(v.steering??0)*1.35;
    camera.position.copy(mount.localToWorld(desired.set(steerLead*.35,1.98,-pullBack)));
    mount.localToWorld(target.set(steerLead*.8,.82,16));
   }
   camera.up.set(0,1,0);camera.lookAt(target);
   camera.fov=nose?68:56+T.MathUtils.clamp(v.speed/100,0,1)*13;
   cameraLabel=`${nose?'NOSE CAM':'CHASE CAM'} / ${teamName(id==='a'?'Ferrari':'Mercedes').toUpperCase()}`;
  }else if(spa&&mode==='radar'){
   const centre=circuit.radarCentre,dir=tangentAt(889);
   camera.position.set(centre.x-dir.z*29-dir.x*5,centre.y-1.4,centre.z+dir.x*29-dir.z*5);
   camera.lookAt(target.copy(centre));camera.fov=37;cameraLabel='ARDENNES / SECTOR RADAR';
  }else if(track.id==='spa-francorchamps'&&(mode==='eau-rouge'||mode==='pouhon'||mode==='fanzone')){
   const [station,offset,eye,look,side,level]=mode==='eau-rouge'?[690,18,5,965,0,3]:
    mode==='pouhon'?[3800,38,13,3540,0,1]:[1217,-55,4.2,1225,-76,2.6];
   const q=pointAt(station,offset),aim=pointAt(look,side);
   camera.position.set(q.x,(mode==='fanzone'?circuit.chaletFloor:circuit.heightAt(station))+eye,q.z);
   camera.lookAt(target.set(aim.x,(mode==='fanzone'?circuit.chaletFloor:circuit.heightAt(look))+level,aim.z));camera.fov=mode==='fanzone'?60:44;
   cameraLabel=mode==='eau-rouge'?'EAU ROUGE / RAIDILLON':mode==='pouhon'?'POUHON / DOUBLE GAUCHE':'ARDENNES / FAN ZONE';
  }else if(mode==='wing'&&british){
   const q=pointAt(-136,58),sp=circuit.britanniaCentre;
   camera.position.set(q.x,29,q.z);camera.lookAt(target.set(sp.x-12,18,sp.z+116));camera.fov=49;cameraLabel=unbranded?'THE WING / PIT STRAIGHT':'THE WING / HAMILTON STRAIGHT';
  }else if(mode==='fanzone'&&british){
   const q=pointAt(160,-37),aim=pointAt(155,-70);
   camera.position.set(q.x,circuit.heightAt(160)+5.50,q.z);camera.lookAt(target.set(aim.x,circuit.heightAt(155)+2.7,aim.z));camera.fov=54;cameraLabel='PADDOCK / THE CHEQUERED FLAG ARMS';
  }else if(mode==='maggotts'&&british){
   const q=pointAt(3210,-126),aim=pointAt(3695,-12);
   camera.position.set(q.x,98,q.z);camera.lookAt(target.set(aim.x,12,aim.z));camera.fov=51;cameraLabel='MAGGOTTS / BECKETTS / CHAPEL';
  }else if(mode==='sphere'&&vegas){const sp=vegas.spherePosition;const direction=params.get('angle')==='reverse'?-1:1;camera.position.set(sp.x+direction*190,88,sp.z+direction*200);camera.lookAt(target.set(sp.x,42,sp.z));camera.fov=52;cameraLabel='SPHERE / NIGHT SESSION';
  }else if(mode==='strip'&&vegas){const q=track.project(-115.1719,36.1093),aim=track.project(-115.1730,36.1145);camera.position.set(q.x,117,q.z);camera.lookAt(target.set(aim.x,30,aim.z));camera.fov=59;cameraLabel='THE STRIP / NIGHT AERIAL';
  }else if(mode==='trackside'){
   const station=track.wrap(c.distance),anchor=track.wrap(Math.floor(station/85)*85+55);
   const lens=pointAt(anchor,track.trackHalfWidth(anchor)+1.15);
   camera.position.set(lens.x,circuit.heightAt(anchor)+1.38,lens.z);
   target.copy(p);target.y+=.55;
   if(cameraCut||panAnchor!==anchor||now<=panTime||reducedMotion.matches)pan.copy(target);else pan.lerp(target,-Math.expm1(-(now-panTime)/36));
   panTime=now;panAnchor=anchor;camera.lookAt(pan);
   if(!reducedMotion.matches)camera.rotateZ(.0009*Math.sin(now*.063)*(1-T.MathUtils.smoothstep(camera.position.distanceTo(target),5,21)));
   camera.fov=T.MathUtils.clamp(T.MathUtils.radToDeg(2*Math.atan(4.9/camera.position.distanceTo(target))),17,55);
   cameraLabel='TRACKSIDE / FIXED';
  }else if(mode==='pits'){
   if(featured){
    const car=featured.car,box=pitBox(track,featured.entry.constructorId);
    const q=pointAt(box+(british?3.8:5.9),boxOffset-track.PIT_SIDE*(british?5.4:4.4));
    const a=pointAt(box,car.pit==='stopped'?(car.offset??boxOffset):boxOffset),floor=circuit.heightAt(box);
    camera.position.set(q.x,floor+(british?3.05:2.75),q.z);
    camera.lookAt(target.set(a.x,floor+(british?.75:.65),a.z));
    camera.fov=british?49:52;cameraLabel='PIT BOX / '+featured.entry.team.toUpperCase();
    let neighbour:GarageVisit|undefined;
    if(car.pit==='stopped')for(const v of visits.values())if(v.entry.constructorId!==featured.entry.constructorId&&v.car.pit==='stopped'&&Math.abs(pitBox(track,v.entry.constructorId)-box)<=28.01){neighbour=v;break;}
    if(car.pit==='stopped'&&neighbour){
     // Look over Silverstone's pit-wall stands into both working areas.
     const middle=(box+pitBox(track,neighbour.entry.constructorId))*.5;
     const distance=Math.max(24,22/(Math.tan(camera.fov*Math.PI/360)*camera.aspect));
     const lens=pointAt(middle+3,boxOffset-track.PIT_SIDE*distance),aim=pointAt(middle,boxOffset);
     camera.position.set(lens.x,circuit.heightAt(middle)+distance*(british?.48:.31),lens.z);
     camera.lookAt(target.set(aim.x,circuit.heightAt(middle)+1,aim.z));
    }
   }else{
    const q=pointAt(track.LENGTH-126,-track.PIT_SIDE*(night?20.0:30.5)),a=pointAt(track.LENGTH-178,26*track.PIT_SIDE);camera.position.set(q.x,circuit.heightAt(track.LENGTH-126)+8.8,q.z);camera.lookAt(target.set(a.x,circuit.heightAt(track.LENGTH-178)+4.1,a.z));camera.fov=46;cameraLabel='PIT LANE / GRANDSTANDS';
   }
  }else if(mode==='detail'){
   const root=cars[focus].root;const angle=params.get('angle')??'front';if(angle==='rear')detailPos.set(-4.4,1.75,-6.1);else if(angle==='side')detailPos.set(-7,1.1,0);else if(angle==='top')detailPos.set(.01,10,.01);else detailPos.set(-4.1,1.65,6.1);desired.copy(root.localToWorld(detailPos));camera.position.copy(desired);target.copy(root.position).add(detailOffset);camera.lookAt(target);camera.fov=35;cameraLabel='CAR DETAIL / MCP GP';
  }else if(mode==='flythrough'){
   const fp=pointAt(elapsed*90,45),ahead=pointAt(elapsed*90+90);camera.position.set(fp.x,55,fp.z);camera.lookAt(target.set(ahead.x,0,ahead.z));camera.fov=48;cameraLabel=`${track.name.toUpperCase()} / CIRCUIT TOUR`;
  }else{
   // Each external shot follows continuously for its entire hold: no moving
   // trackside anchors, leader-swap jumps or gap-triggered zoom changes.
   const rig=mode==='helicopter'?aerial:mode==='chase'?chase:side;
   const pose=rig.update(track,race.cars.a,race.cars.b,circuit.heightAt,now);
   camera.position.copy(pose.position);target.copy(pose.target);camera.fov=rig.lens.fov;
   if(mode==='chase'){
    const isolation=T.MathUtils.smoothstep(Math.abs(race.cars.a.distance-race.cars.b.distance),42,92);
    if(isolation>0){
     const behind=pointAt(c.distance-6.25,c.offset);
     const ahead=pointAt(c.distance+3,c.offset);
     camera.position.lerp(desired.set(behind.x,circuit.heightAt(c.distance-6.25)+1.34,behind.z),isolation);
     target.lerp(desired.set(ahead.x,circuit.heightAt(c.distance+3)+.34,ahead.z),isolation);
     camera.fov-=9*isolation;
    }
   }
   camera.lookAt(target);
   cameraLabel=mode==='helicopter'?'AERIAL / HELICAM':mode==='chase'?'CHASE / STABILISED':'SIDE / STABILISED';
  }
  // The cockpit lens resolves the wheel centimetres away. From the aircraft
  // that same near plane aliases centimetre-separated road, paint and verge
  // layers into the same depth value. Set the range for the actual shot.
  camera.near=mode==='helicopter'?8:mode==='strip'||mode==='sphere'||mode==='maggotts'?3:mode==='flythrough'?1:mode==='side'?.5:.06;
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  const signal=circuit.signals.update(race,camera.position,now);
  circuit.people.update(elapsed,cars.a.root.position,cars.b.root.position,race.phase==='racing'&&race.cars.a.distance<track.LENGTH,race.phase==='racing'&&race.cars.b.distance<track.LENGTH,chequered,signal);
  crewFrustum.setFromProjectionMatrix(crewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const crewProjectionHeight=!embedded
   ?1.7*renderer.domElement.height/(2*Math.tan(camera.fov*Math.PI/360)):0;
  const featuredBox=crewProjectionHeight&&mode==='pits'&&featured?pitBox(track,featured.entry.constructorId):undefined;
  if(crew)for(const team of garages){
   const visit=visits.get(team),bounds=crewBounds.get(team)!;
   const distanceSquared=camera.position.distanceToSquared(bounds.center);
   const closeToBox=distanceSquared<14**2;
   const useDistantRig=crewProjectionHeight>0&&!closeToBox&&pitBox(track,team)!==featuredBox;
   const projected=crewProjectionHeight/Math.max(1,Math.sqrt(distanceSquared)-3);
   const actorPixels=useDistantRig?projected:!embedded&&!highQuality?Math.max(56,projected):Infinity;
   const visible=visit&&distanceSquared<300**2&&actorPixels>=4&&crewFrustum.intersectsSphere(bounds);
   crew.update(team,visible?visit.car:undefined,race.time,camera.position,visible?visit.entry.code:undefined,
    actorPixels,!embedded?crewFrustum:undefined,!cameraCut?now:undefined,
    !visit&&race.phase==='racing'&&closeToBox&&crewFrustum.intersectsSphere(bounds));
  }
  // Estimate detail from the actual framebuffer. Under sustained iframe
  // pressure, keep fine fittings on cars that still occupy enough pixels.
  const detailHeight=embedded?renderer.domElement.height/(1+embeddedTier*.32):highQuality?0:renderer.domElement.height;
  if(!highQuality)for(const id of seats){
   const protectedView=id===focus&&(onboard||mode==='detail'||mode==='pits');
   const range=protectedView?Infinity:Math.min(30/(1+(embedded?embeddedTier:standaloneTier)*.23),Math.max(10,detailHeight/(2*Math.tan(camera.fov*Math.PI/360))*2/64));
   cars[id].setLodRange(range);
  }
  const weatherStation=mode==='eau-rouge'||mode==='radar'?805:mode==='pouhon'?3580:mode==='fanzone'&&spa?1225:mode==='pits'?0:track.wrap(c.distance);
  const localWater=spa?circuit.sectorWater.value.getComponent(weatherStation<track.SECTORS[1]?0:weatherStation<track.SECTORS[2]?1:2):surfaceWater.value;
  const rainfall=weather.update(race,camera,mode,elapsed,reducedMotion.matches,renderer.domElement.height,localWater,inTraffic);
  hemisphere.intensity=fillPower*(1+rainfall*.38);scene.environmentIntensity=(night?.82:.65)*(1-rainfall*.12);
  sun.intensity=drySun*(1-rainfall*(night?.16:.78));
  scene.fog!.color.copy(dryFog).lerp(rainFog,rainfall);
  const mist=valley?Math.max(0,1-Math.hypot(camera.position.x-valley.x,camera.position.z-valley.z)/320)*circuit.sectorWater.value.x:0;
  (scene.fog as T.FogExp2).density=dryDensity+rainfall*(night?.0026:.0036)+mist*.0013;
  if(drySky&&environment){
   if(rainfall>=.9){overcast();scene.background=stormSky!;scene.environment=night?environment.texture:stormEnvironment!.texture;}
   else{scene.background=drySky;scene.environment=environment!.texture;}
   scene.backgroundBlurriness=rainfall*.54;
   scene.backgroundIntensity=night?1:rainfall>=.9?.94:.8-rainfall*.19;
  }
  const limitDetail=balanced;
  // In a wet pack the distant cascade is behind several layers of spray.
  // Keep the full resolution near tile and the baked contact shadows.
  const wetTraffic=inTraffic&&rainfall>.75;
  if(highQuality){
   // LOD distances are multiplied by each eye's zoom. In heavy traffic
   // the 288px reflection can use the distant rig while the close-up
   // camera still resolves the full model, including the wheel hardware.
   const nearRange=wetTraffic?T.MathUtils.clamp(renderer.domElement.height*camera.projectionMatrix.elements[5]/96,12,18):32;
   for(const id of seats)cars[id].setLodRange(nearRange);
  }
  circuit.update(british?(reducedMotion.matches?0:elapsed):race.time,p,camera.position,extent,limitDetail||wetTraffic,highQuality);
  // Prefer callbacks that arrived early for periodic work. Both deadlines
  // have a bounded adjustment so the mirror and moving shadows keep updating.
  const cadenceOffset=embedded&&presentationReady?(dispatchDelay<1.2?-16:dispatchDelay>2.1?16:0):0;
  if(embedded){
   renderer.shadowMap.autoUpdate=!balanced||cameraCut||now<lastShadow||now-lastShadow>=64+embeddedTier*12+cadenceOffset;
   // The previous map covers the car during a close cut, or a nearby
   // incident cut from the aerial lens. Refresh on the next presented frame.
   if(cameraCut&&sun.shadow.map&&(
    (presentationReady&&now>=lastShadow&&now-lastShadow<40)||
    (extent<shadowExtent&&shadowCentre.distanceTo(p)+extent<shadowExtent)||
    (mode==='trackside'&&previousMode==='helicopter'&&extent===shadowExtent&&
     shadowCentre.distanceToSquared(p)<25&&now>=lastShadow&&now-lastShadow<=80))){
    renderer.shadowMap.autoUpdate=false;lastShadow=-Infinity;
   }else if(renderer.shadowMap.autoUpdate){
    lastShadow=now;shadowCentre.copy(p);shadowExtent=extent;
   }
  }else{
   // Offscreen draws can sample the last map. The beauty pass owns updates.
   renderer.shadowMap.autoUpdate=false;
  }
  mirrorMs=0;
  // Fill both rear views before the director cuts onboard. On the cut itself
  // keep mirror work off the transition and the next shadow refresh.
  const seedMirror=embedded&&mirrorReady&&mirrorSeed<2&&(selectedMode==='broadcast'||warmMode==='side')&&!onboard&&!cameraCut&&!renderer.shadowMap.autoUpdate;
  let refreshMirror=onboard&&(embedded
   ?mirrorReady&&!cameraCut&&!renderer.shadowMap.autoUpdate&&(now<lastRearRefresh||now-lastRearRefresh>=94+cadenceOffset)
   :!!warmMode||mirrorFrame++%(balanced?2+standaloneTier:1)===0);
  const schedulePasses=!embedded&&!highQuality&&balanced&&presentationReady&&!warmMode;
  const frameSlot=Math.floor((performance.timeOrigin+now)*.06)%6;
  if(schedulePasses)refreshMirror=onboard&&(now<lastRearRefresh||now-lastRearRefresh>=74&&
   (frameSlot===(displaySlot+3)%6||now-lastRearRefresh>=125));
  let refreshSun=false,refreshSpot=false;
  const safetyOnTrack=!embedded&&!!safetyCar?.car.visible;
  if(!embedded){
   const forced=standaloneShadowDirty||cameraCut||now<lastShadow||!sun.shadow.map||shadowMotion!.cut(camera);
   const close=onboard||mode==='detail'||mode==='pits';
   // Heavy cloud attenuates the direct sun. Reuse its shadow atlas for a
   // second display frame, keeping camera cuts and spotlights independent.
   const cadence=highQuality?(rainfall>.75?28:0):standaloneTier===0?32:(close?48:64)+(standaloneTier-1)*21;
   sunDirection!.copy(sun.position);
   if(sun instanceof T.DirectionalLight)sunDirection!.sub(sun.target.position);
   sunDirection!.normalize();
   refreshSun=forced||now-lastShadow>=cadence&&shadowMotion!.changed(race,camera,p,sunDirection!,close,mode==='pits'&&visits.size>0,safetyOnTrack);
   if(schedulePasses&&!forced&&frameSlot!==displaySlot&&now-lastShadow<135)refreshSun=false;
   refreshSpot=!!spot&&(forced||!spot.shadow.map||now<lastSpot||now-lastSpot>=(balanced?250:75));
   if(onboard){
    if(forced){
     mirrorDeferred=mirrorDeferred||refreshMirror||cameraCut;
     refreshMirror=false;
    }else if(mirrorDeferred){
     refreshMirror=true;mirrorDeferred=false;
     refreshSun=refreshSpot=false;
    }else if(refreshMirror&&(refreshSun||refreshSpot)){
     refreshMirror=false;mirrorDeferred=true;
    }
   }else mirrorDeferred=false;
  }
  if(!embedded&&!highQuality&&presentationReady&&dispatchDelay>3&&!cameraCut&&!warmMode){
   // A late callback has less than a full refresh interval left. The driver
   // still gets a new race view. Move optional mirror and shadow work to an
   // earlier callback, with deadlines for both if the renderer stays busy.
   if(now-lastRearRefresh<155)refreshMirror=false;
   if(now-lastShadow<145)refreshSun=false;
   if(now-lastSpot<320)refreshSpot=false;
  }
  if(seedMirror||refreshMirror){
   lastRearRefresh=now;
   const hideMirrorCrew=embedded||crewProjectionHeight>0;
   const mirrorStart=cameraDebug?performance.now():0;
   const id=seedMirror?focus:mode.endsWith('-a')?'a':'b',chassis=cars[id].chassis;
   chassis.updateWorldMatrix(true,false);
   const passes=onboard&&mirrorSeat!==id?2:1;
   for(let pass=0;pass<passes;pass++){
    const sign=mirrorSide===0?1:-1;
    rearCamera.position.set(sign*.70,.72,.29).applyMatrix4(chassis.matrixWorld);
    rearCamera.up.set(0,1,0).transformDirection(chassis.matrixWorld);
    rearCamera.lookAt(rearPos.set(sign*2.8,-1.1,-22).applyMatrix4(chassis.matrixWorld));
    const rearTarget=mirrorTarget();
    rearTarget.viewport.set(mirrorSide*rearTarget.width/2,0,rearTarget.width/2,rearTarget.height);rearTarget.scissor.copy(rearTarget.viewport);rearTarget.scissorTest=true;
    if(seedMirror)mirrorSeed++;
    mirrorSide=1-mirrorSide;cars[id].root.visible=false;
    // Both cockpits can retain the shared rear texture after a broadcast cut.
    // Exclude both sets of reflecting faces while writing into that texture.
    cars.a.setMirrorVisible(false);cars.b.setMirrorVisible(false);
    rearCamera.updateMatrixWorld();
    field.update(race.field,rearCamera,p,0,true,balanced,false,0,race.time);if(highQuality)circuit.viewDetail(rearCamera,.18,1,balanced?128:0);
    const oldTarget=renderer.getRenderTarget(),oldShadow=renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate=false;renderer.setRenderTarget(rearTarget);
    if(hideMirrorCrew)crew?.setMirrorHidden(true);
    const rival=cars[id==='a'?'b':'a'].root,rivalVisible=rival.visible;
    try{
     if(!highQuality){
      // A rival in a 256 px mirror resolves its high rig only alongside.
      if(!embedded)cars[id==='a'?'b':'a'].setLodRange(6);
      if(!rearScene.children.length){
       rearScene.children.push(...scene.children.filter(o=>o instanceof T.Light),cars.a.root,cars.b.root,field.root,...circuit.mirrorObjects);
      }
      for(const light of lights)light.target.updateMatrixWorld();
      if(sun instanceof T.DirectionalLight)sun.target.updateMatrixWorld();
      // The rear framebuffer has no shadow update. Test the complete rival
      // once before traversing hundreds of wheel, body and cockpit pieces.
      rearFrustum.setFromProjectionMatrix(rearProjection.multiplyMatrices(rearCamera.projectionMatrix,rearCamera.matrixWorldInverse));
      carBounds.center.copy(rival.position);carBounds.center.y+=.55;
      rival.visible=rivalVisible&&rearFrustum.intersectsSphere(carBounds);
      if(rival.visible)rival.updateMatrixWorld();
      field.root.updateMatrixWorld();
      for(const light of lights)light.updateMatrixWorld();
      sun.updateMatrixWorld();
      rearScene.background=scene.background;rearScene.fog=scene.fog;rearScene.environment=scene.environment;
      rearScene.backgroundRotation.copy(scene.backgroundRotation);rearScene.environmentRotation.copy(scene.environmentRotation);
      rearScene.backgroundIntensity=scene.backgroundIntensity;rearScene.backgroundBlurriness=scene.backgroundBlurriness;
      rearScene.environmentIntensity=scene.environmentIntensity;
      renderer.render(rearScene,rearCamera);
     }else renderer.render(scene,rearCamera);
    }finally{
     rival.visible=rivalVisible;
     if(!highQuality&&!embedded)cars[id==='a'?'b':'a'].setLodRange(Math.min(30/(1+standaloneTier*.23),
      Math.max(10,detailHeight/(2*Math.tan(camera.fov*Math.PI/360))*2/64)));
     if(hideMirrorCrew)crew?.setMirrorHidden(false);
     renderer.setRenderTarget(oldTarget);renderer.shadowMap.autoUpdate=oldShadow;
     cars[id].root.visible=id!==hiddenCar;cars.a.setMirrorVisible(true);cars.b.setMirrorVisible(true);
    }
   }
   if(onboard||mirrorSeed===2)mirrorSeat=id;
   cars[id].setMirror(rearTarget!.texture);
   if(cameraDebug)mirrorMs=performance.now()-mirrorStart;
  }
  // Each unzoomed eye selects its own scenery using its render target size.
  const projectedDetail=highQuality&&!limitDetail&&camera.zoom===1;
  if(!projectedDetail)
   circuit.viewDetail(limitDetail||!highQuality?camera:null,limitDetail?.54/(1+(embedded?embeddedTier:Math.max(0,standaloneTier-1))*.20):1,
    limitDetail?.8:1,embedded?detailHeight:highQuality?0:renderer.domElement.height,!highQuality);
  field.update(race.field,camera,p,extent,false,limitDetail||wetTraffic,embedded?renderer.shadowMap.autoUpdate:refreshSun||refreshSpot,highQuality?renderer.domElement.height:detailHeight,race.time);
  if(prepare){lastShadow=-Infinity;return;}
  const mainStart=cameraDebug?performance.now():0;
  if(racingLine){if(racingLineMode!=='off')racingLine.update(race.cars[racingLineSeat] as any,racingLineMode,race.control?.wetness??0);else racingLine.mesh.visible=false;}
  if(highQuality)circuit.puddles.update(renderer,scene,camera,p,now,localWater,cameraCut,reducedMotion.matches?0:rainfall,refreshSun&&rainfall>.75);
  else circuit.puddles.visible.value=0;
  // Once the reflected eye has drawn, the main eye can reject off-screen
  // grandstand cells and select spectator poses by their actual pixel height.
  if(projectedDetail)
   circuit.viewDetail(camera,wetTraffic?.72:1,wetTraffic?.7:1,renderer.domElement.height,true);
  panStep.value.set(0,0);panSubject=focus;
  panSpeed=composer&&!reducedMotion.matches&&(mode==='side'||mode==='trackside'||mode==='chase'&&highQuality)?Math.max(0,c.speed-14):0;
  if(mode==='chase'&&inTraffic)panSpeed*=.45;
  beauty.scene=scene;
  if(bloom)bloom.strength=night?(mode==='pits'?.13:.23+.06*rainfall):.08;
  const rival=cars[focus==='a'?'b':'a'].root,rivalVisible=rival.visible;
  if((!highQuality||wetTraffic)&&rivalVisible){
   carBounds.center.copy(rival.position);carBounds.center.y+=.55;
   // Keep the off-screen caster only if its shadow can reach the live view.
   const casting=embedded?renderer.shadowMap.autoUpdate:refreshSun||refreshSpot;
   carBounds.radius=casting?(night?14:8):4.2;
   rival.visible=crewFrustum.intersectsSphere(carBounds);
   carBounds.radius=4.2;
  }
  try{
   if(embedded)renderer.render(beauty.scene,camera);
   else{
    if(refreshSun){
     const {cascades,size,range}=standaloneShadowQuality(standaloneTier,mode,onboard);
     if(standaloneSunShadow){
      standaloneSunShadow.cascades=wetTraffic?1:cascades;
      // Keep both atlas tiles allocated across cuts. The inactive tile costs
      // no draw and avoids replacing a texture still in use by the driver.
      standaloneSunShadow.camera.far=range;
      standaloneSunShadow.mapSize.setScalar(size);
     }else sun.shadow.mapSize.setScalar(standaloneTier===0?2048:standaloneTier===1?1024:512);
    }
    sun.shadow.autoUpdate=refreshSun;
    if(spot)spot.shadow.needsUpdate=refreshSpot;
    renderer.shadowMap.autoUpdate=refreshSun||refreshSpot;
    try{renderComposed(localWater>=.075);}
    finally{renderer.shadowMap.autoUpdate=false;}
    if(refreshSun){
     lastShadow=now;standaloneShadowDirty=false;
     shadowMotion!.capture(race,camera,p,sunDirection!,safetyOnTrack);
    }
    if(refreshSpot)lastSpot=now;
   }
  }finally{rival.visible=rivalVisible;}
  weather.renderLens(renderer);
  if(cameraDebug)mainMs=performance.now()-mainStart;
 }
 let hasSize=false,lastWidth=0,lastHeight=0;
 function sizeBloom(width:number,height:number){
  edgePixel.value.set(1/Math.max(1,renderer.domElement.width),1/Math.max(1,renderer.domElement.height));
  const scale=Math.min(renderer.getPixelRatio()*.5,960/Math.max(1,width),540/Math.max(1,height));
  bloom?.setSize(2*Math.max(1,Math.round(width*scale)),2*Math.max(1,Math.round(height*scale)));
 }
 function sizeScene(){
  if(disposed)return;
  const w=container.clientWidth,h=container.clientHeight;
  hasSize=w>0&&h>0;
  if(!hasSize||(w===lastWidth&&h===lastHeight))return;
  lastWidth=w;lastHeight=h;
  renderer.setSize(w,h,false);composer?.setSize(w,h);sizeBloom(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();
 }
 const resize=new ResizeObserver(sizeScene);resize.observe(container);sizeScene();
 return {render,get activeCamera(){return activeMode;},get audioPose(){
  const right=camera.matrixWorld.elements;
  return {position:camera.position,right:{x:right[0],y:right[1],z:right[2]}};
 },audioElevation:(distance:number)=>circuit.heightAt(distance),get ready(){return presentationReady;},get contextLost(){return contextLost||gl.isContextLost();},get startupError(){return warmupError??cars.a.error??cars.b.error??circuit.error??(!embedded?(crew?.error??field.error):undefined)??(contextLost||gl.isContextLost()?'WebGL context lost':null);},setMode:(next:CameraMode)=>{
  selectedMode=circuitCamera(next,track.id);
  if(selectedMode!=='showroom'){releaseOrbit();turntable.pauseClock();}
  director.reset();aerial.reset();side.reset();chase.reset();
  cars[studioSeat].setFinish(selectedMode==='showroom'?finish:'colour');
 },setStudioSeat:(seat:'a'|'b')=>{
  if(seat===studioSeat)return;
  const previousCar=cars[studioSeat];
  if(previousCar.root.parent!==scene)scene.add(previousCar.root);
  previousCar.setFinish('colour');
  studioSeat=seat;
  cars[seat].setFinish(selectedMode==='showroom'?finish:'colour');
 },setFinish:(next:Finish)=>{finish=next;if(selectedMode==='showroom')cars[studioSeat].setFinish(next);studio?.setStageFinish(next);},setTurntable:(on:boolean)=>{turntable.setRunning(on);},setLookBack:(on:boolean)=>{lookBack=on;},setHideCar:(team:'a'|'b'|null)=>{hiddenCar=team;if(!team){cars.a.root.visible=true;cars.b.root.visible=true;}},setRacingLine:(m:RacingLineMode,seat:'a'|'b'='a')=>{racingLineMode=m;racingLineSeat=seat;if(m!=='off'&&!racingLine){racingLine=createRacingLine(track,circuit.heightAt);scene.add(racingLine.mesh);}if(racingLine&&m==='off')racingLine.mesh.visible=false;},get label(){return cameraLabel;},get info(){return {...renderer.info.render,...(cameraDebug?{mirrorMs,mainMs,flypastSeconds:redArrows?.flightSeconds,britishProgramme:circuit.britishShow?.programme,bulldogGaze:circuit.britishShow?.gaze,reflectionWidth:circuit.puddles.width,bloomWidth:bloom?.enabled?bloom.renderTargetBright.width:0,stormSkyActive:!!stormSky&&scene.background===stormSky,lensBeads:weather.beads,rainDrops:weather.drops,sprayPackets:weather.spray,cameraMode:activeMode,selectedCamera:selectedMode,cameraLabel,cameraFov:camera.fov,cameraPosition:camera.position.toArray(),cameraQuaternion:camera.quaternion.toArray(),cameraTarget:target.toArray()}:{}),sparks:sparks?.active??0,safetyCarReady:safetyCar?.ready??false,safetyCarOnTrack:safetyCar?.car.visible??false,circuit:track.id,modelsReady:presentationReady,modelError:warmupError??reflectionError??cars.a.error??cars.b.error??circuit.error??crew?.error??safetyCar?.error??field.error,finish};},dispose:()=>{
  if(disposed)return;
  disposed=true;presentationReady=false;loadingAssets.abort();cancelWarmFrame();resize.disconnect();
  mirrorQueue.length=0;mirrorSeen.clear();mirrorLights.children.length=0;
  mirrorLights.environment=null;mirrorLights.fog=null;
  onboardQueue.length=0;
  startingVenueQueue.length=0;
  element.removeEventListener('pointerdown',orbitStart);element.removeEventListener('pointermove',orbitMove);
  element.removeEventListener('lostpointercapture',orbitEnd);element.removeEventListener('wheel',orbitZoom);
  releaseOrbit();
  element.removeEventListener('webglcontextlost',onContextLost);element.removeEventListener('webglcontextrestored',onContextRestored);
  if(warmFence&&!gl.isContextLost())gl.deleteSync(warmFence);
  redArrows?.dispose();safetyCar?.dispose();crew?.dispose();field.dispose();circuit.dispose();cars.a.dispose();cars.b.dispose();
  for(const geometry of morphGeometry.values())geometry.dispose();
  morphGeometry.clear();
  paintSheet.dispose();rearTarget?.dispose();studio?.dispose();sparks.dispose();impacts.dispose();surfaceFx.dispose();racingLine?.dispose();weather.dispose();
  composer?.passes.forEach(p=>p.dispose());composer?.dispose();environment?.dispose();pmrem.dispose();surveyDepth?.dispose();
  scene.traverse(o=>{if(o instanceof SunLight||o instanceof T.DirectionalLight||o instanceof T.PointLight||o instanceof T.SpotLight)o.shadow.dispose();});
  new MeshResources().collect(scene).dispose();
  drySky?.dispose();stormSky?.dispose();stormEnvironment?.dispose();
  drySky=null;stormSky=stormEnvironment=environment=rearTarget=undefined;
  scene.background=null;scene.environment=null;scene.clear();reflectionHDR=undefined;
  container.classList.remove('visor-edge');
  releaseShadowMaterials();
  renderer.dispose();
  if(!gl.isContextLost())renderer.forceContextLoss();
  element.remove();loading.remove();
 }};
}
