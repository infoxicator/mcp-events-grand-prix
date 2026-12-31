import {teamName,unbranded} from './branding';
import type {InstantReplay,ReplayShot} from './instant-replay';
import {createRedArrows} from './red-arrows';
import {circuitSky,climateFor} from './circuit-sky';
import {graphicsQuality,racePixelRatio,type GraphicsQuality} from './render-resolution';
import {raceOptics} from './circuit-optics';
import {MeshResources} from './mesh-resources';
import {surfaceEffects} from './surface-effects';
import {impactEffects} from './impact-effects';
import {liveryAtlas} from './liveries';
import {createField} from './field-model';
import {opponents,playerEntry,type FieldCar} from './grid';
import {lineCoverage,sinceLine} from './finish-line';
import * as T from 'three';
import {gzipBytes} from './embedded-glb';
import {circuitReflections} from './circuit-reflections';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import stripReflectionURL from './assets/strip-reflection.hdr.gz?url';
import daylightURL from './assets/daylight.hdr.gz?url';
import {helicopterOrbit} from './trackside-scenery';
import {getTrack,type Track} from './track';
import {loadCircuit,understoreyLayer} from './circuit-model';
import {createRaceWeather} from './race-weather';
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
import {FEEL} from './feel-tuning';
import {surfaceAt} from './physics';
import {createRacingLine,type RacingLineMode} from './racing-line';
import {PitCameraRig} from './pit-camera';
import {TrackingCameraRig,tourStation,TOUR_OPENING,CABLE_CAMERA,AERIAL_CAMERA,SIDE_CAMERA,CHASE_CAMERA} from './tracking-camera';
import {createSafetyCar} from './safety-car-model';
import {prepareStreamedModel} from './streamed-programs';
import {incidentGap,safetyReleaseSignal,type RaceControl} from './race-control';
import {cacheCascadeUniforms,prepareSunLighting,StandaloneSunShadow,standaloneShadowMotion,standaloneShadowQuality,warmStandalonePitShadows} from './standalone-shadows';

export type CameraMode='broadcast'|'safety'|'side'|'cockpit-a'|'cockpit-b'|'helicopter'|'cable'|'flythrough'|'detail'|'sphere'|'strip'|'wing'|'fanzone'|'eau-rouge'|'radar'|'pouhon'|'maggotts'|'showroom'|'tcam-a'|'tcam-b'|'chase'|'pits'|'trackside'|'chase-a'|'chase-b'|'nose-a'|'nose-b';
export function circuitCamera(mode:CameraMode,circuit:Track['id']):CameraMode{
 if(mode==='sphere'||mode==='strip')return circuit==='las-vegas'?mode:'side';
 if(mode==='eau-rouge'||mode==='radar'||mode==='pouhon')return circuit==='spa-francorchamps'?mode:'side';
 if(mode==='fanzone'&&circuit==='spa-francorchamps')return mode;
 if(mode==='wing'||mode==='fanzone'||mode==='maggotts')return circuit==='silverstone'?mode:'side';
 return mode;
}
export interface RenderCar{finishTime?:number|null;penalty?:number;brake?:number;throttle?:number;lockup?:number;wheelspin?:number;damage?:[number,number,number,number];ersPowerKw?:number;lastImpact?:import('./types').ImpactStamp;distance:number;offset:number;speed:number;steering?:number;pit?:string;pitTime?:number;totalStop?:number;releaseDelay?:number;instruction?:{tyre?:string};heading?:number;acceleration?:number;lateralG?:number;compound?:string;drs?:boolean;gear?:number;rpm?:number;ers?:number;lastLap?:number;bestLap?:number}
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
export function createScene(container:HTMLElement,track:Track=getTrack(),quality?:GraphicsQuality){
 const params=new URLSearchParams(location.search);
 // Driver windows and the broadcast share a GPU at a live event. Space their
 // secondary views across the same display clock, including separate tabs.
 const displaySlot=params.get('team')==='a'?0:params.get('team')==='b'?2:4;
 const loadingAssets=new AbortController();
 const {pointAt,tangentAt}=track,night=track.night,embedded=import.meta.env.MCP_APP==='true';
 const highQuality=!embedded&&(quality??graphicsQuality(params))==='high';
 // A live setup shares one GPU between two team windows and a broadcast.
 // Leave room for the Strip’s dynamic lighting and long sightlines on
 // the larger daytime surveys without reallocating mid-race.
 const eventFeed=!embedded&&!highQuality&&(displaySlot!==4||params.has('spectate'))&&!params.has('drive')&&!params.has('watch');
 const feed=eventFeed?(track.id==='monza'?'standard':'dense'):undefined;
 let standaloneTier=embedded||highQuality?0:eventFeed?3:1;
 const renderRatio=()=>embedded?Math.min(devicePixelRatio,1):
  racePixelRatio(container.clientWidth,container.clientHeight,devicePixelRatio,standaloneTier,highQuality,feed);
 const british=track.id==='silverstone',spa=track.id==='spa-francorchamps';
 const valley=spa?track.pointAt(805):undefined;
 const climate=climateFor(track.id),sky=circuitSky(track.id);
 const scene=new T.Scene();scene.background=new T.Color(climate.haze);scene.add(sky.mesh);
 scene.fog=new T.FogExp2(climate.haze,climate.density);
 // The standalone output is opaque and gets its depth from the HDR target.
 // Present it directly on browsers that support a low-latency canvas.
 const canvas=document.createElement('canvas');
 const context=!embedded?canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,
  desynchronized:true,powerPreference:'high-performance'}):undefined;
 const renderer=new T.WebGLRenderer({canvas,context:context??undefined,antialias:false,powerPreference:'high-performance',depth:embedded});renderer.setPixelRatio(renderRatio());renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=night?1.03:.96;renderer.info.autoReset=false;renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
 if(!highQuality){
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
 const {colour:sunTint,power:sunPower,fill:fillPower,sun:[sunX,sunHeight,sunZ]}=climate;
 const camera=new T.PerspectiveCamera(45,1,.06,night?7500:5000),sun=night||embedded?new T.DirectionalLight(sunTint,sunPower):new SunLight(sunTint,sunPower);
 const standaloneSunShadow=!embedded&&sun instanceof SunLight?new StandaloneSunShadow():undefined;
 if(standaloneSunShadow&&sun instanceof SunLight)sun.shadow=standaloneSunShadow;
 let releaseShadowMaterials=trackShadowMaterials(renderer,standaloneSunShadow,!embedded&&!highQuality);
 sun.position.set(sunX,sunHeight,sunZ);sun.castShadow=true;sun.shadow.mapSize.setScalar(embedded?768:2048);sun.shadow.camera.left=-65;sun.shadow.camera.right=65;sun.shadow.camera.top=65;sun.shadow.camera.bottom=-65;sun.shadow.camera.near=1;sun.shadow.camera.far=350;sun.shadow.normalBias=.025;sun.shadow.bias=-.00005;
 camera.name='Race camera';camera.layers.enable(understoreyLayer);
 sun.shadow.camera.layers.enable(2);
 if(embedded){camera.layers.enable(1);sun.shadow.camera.layers.enable(1);}
 const hemisphere=new T.HemisphereLight(night?'#879cec':'#b7d2fb',night?'#291333':'#504e43',fillPower);scene.add(sun,hemisphere);if(sun instanceof T.DirectionalLight)scene.add(sun.target);else{sun.position.set(sunX,sunHeight,sunZ);sun.shadow.camera.far=200;sun.shadow.mapSize.setScalar(1024);}
 let pmrem=new T.PMREMGenerator(renderer),environment:T.WebGLRenderTarget|undefined,disposed=false;
 let reflectionHDR:ReturnType<HDRLoader['parse']>|undefined;
 let stormSky:T.DataTexture|undefined,stormEnvironment:T.WebGLRenderTarget|undefined;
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
  const map=new T.DataTexture(hdr.data,hdr.width,hdr.height,T.RGBAFormat,hdr.type);
  map.mapping=T.EquirectangularReflectionMapping;map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;map.flipY=true;map.needsUpdate=true;
  // Only the reflection panorama carries the low apron, roof and tree belt.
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
   if(!night)scene.environmentRotation.y=british?0:spa?1.3:1.01;
  }finally{
   if(surround!==map)surround.dispose();
   map.dispose();
  }
 }
 const loadReflections=()=>reflectionData(night?stripReflectionURL:daylightURL,loadingAssets.signal,embedded).then(hdr=>{
  if(disposed)return;
  reflectionHDR=hdr;
  if(!contextLost&&!gl.isContextLost())uploadReflections(hdr);
 }).catch(error=>{if(!disposed)reflectionError=String(error);});
 const printAnisotropy=Math.min(eventFeed?8:Infinity,renderer.capabilities.getMaxAnisotropy());
 const anisotropy=Math.min(embedded||eventFeed?4:8,printAnisotropy);
 const darkBlue=new T.Color(0x7b9bea),flagWhite=new T.Color(0xd9e1ff);
 const surfaceWater={value:0};
 const reflections=embedded?undefined:circuitReflections(track);
 const circuit=loadCircuit(scene,track,pmrem,anisotropy,surfaceWater,renderer.extensions.has('WEBGL_multi_draw'),printAnisotropy,!highQuality,reflections,eventFeed),vegas=night?circuit:null;
 const redArrows=british?createRedArrows(scene):null;
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
 const dryFog=scene.fog.color.clone(),rainFog=new T.Color(night?'#343449':'#89949e');
 const dryDensity=scene.fog.density,drySun=sun.intensity;
 const surfaceFx=surfaceEffects(scene,track,circuit.heightAt);
 const impacts=impactEffects(scene,track,circuit.heightAt);
 const sparks=createSparks(scene,track,circuit.heightAt);
 // Warm architectural spill is fixed to the two resort facades, independent of the car.
 if(night)for(const [lon,lat,colour] of [[-115.1757,36.1127,'#ffb875'],[-115.1693,36.1212,'#fd56a9']] as const){const q=track.project(lon,lat);const light=new T.PointLight(colour,8300,230,2);light.position.set(q.x,24,q.z);scene.add(light);}
 const sphereSpill=vegas?new T.PointLight('#ffab5f',21800,380,2):null;
 if(sphereSpill&&vegas){sphereSpill.position.copy(vegas.spherePosition);scene.add(sphereSpill);}
 const floodlightCandela=750;
 const lights=night?Array.from({length:embedded||eventFeed?4:6},()=>{const l=new T.SpotLight('#f1f0e9',floodlightCandela,76,1.22,.76,2);scene.add(l,l.target);return l;}):[];
 const spot=lights[0];if(spot&&!embedded){spot.castShadow=true;spot.shadow.camera.layers.enable(2);spot.shadow.mapSize.set(384,384);spot.shadow.camera.near=.7;spot.shadow.camera.far=52;spot.shadow.normalBias=.021;spot.shadow.autoUpdate=false;spot.shadow.needsUpdate=true;}
 let lastSpot=-Infinity;
 const fixtureStations=lights.map(()=>NaN),fixtureBoxes=lights.map(()=>NaN),fixtureGains=lights.map(()=>1);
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
 // Resolve the main view once. Depth is shared by contact shading, wet
 // reflections and solar occlusion in the existing output pass.
 // Keep the sample count stable for the life of the scene. Switching it
 // during a race forces Metal to compile a second set of render pipelines.
 const maxRaceSamples=embedded||eventFeed?0:Math.min(4,renderer.capabilities.maxSamples);
 const gl=renderer.getContext() as WebGL2RenderingContext;
 const packedHDR=!embedded&&renderer.extensions.has('EXT_color_buffer_float')&&
  (!maxRaceSamples||Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,gl.R11F_G11F_B10F,gl.SAMPLES) as Int32Array).includes(maxRaceSamples));
 const composer=embedded?null:new EffectComposer(renderer,new T.WebGLRenderTarget(1,1,{
  type:packedHDR?T.UnsignedInt101111Type:T.HalfFloatType,format:packedHDR?T.RGBFormat:T.RGBAFormat,samples:maxRaceSamples,resolveDepthBuffer:false,storeMultisampledDepthBuffer:false
 }));
 const edgePixel={value:new T.Vector2(1,1)},panStep={value:new T.Vector2()},protectedCars={value:[new T.Vector4(),new T.Vector4()]};
 let optics:ReturnType<typeof raceOptics>|undefined,exposeMotion=false;
 let panSpeed=0,panSubject:'a'|'b'='a';
 const panPoint=new T.Vector3(),panOrigin=new T.Vector3();
 const bloom=highQuality?new UnrealBloomPass(new T.Vector2(1,1),.30,.21,1.20):null;
 if(bloom){
  // Bound the energy of tiny specular glints before downsampling. A single
  // hot sample in the HDR buffer should not obscure the entire pack.
  const highPass=bloom.materialHighPassFilter;
  highPass.fragmentShader=highPass.fragmentShader.replace('float v = luminance( texel.xyz );',`
   texel.rgb=clamp(texel.rgb,0.,64.);
   float v=luminance(texel.rgb);
   float peak=max(max(texel.r,texel.g),texel.b);
   texel.rgb*=1./(1.+max(0.,peak-1.2)*.29);`);
 }
 if(composer){
  if(eventFeed){
   // Tile GPUs can retire opaque depth on chip when only colour is sampled.
   const renderBeauty=beauty.render;
   beauty.render=function(...args){
    renderBeauty.apply(this,args);
    if(!this.renderToScreen)gl.invalidateFramebuffer?.(gl.FRAMEBUFFER,[gl.DEPTH_ATTACHMENT]);
   };
  }
  composer.addPass(beauty);
  if(bloom)composer.addPass(bloom);
  const output=new OutputPass();
  output.material.fragmentShader=output.material.fragmentShader.replace('// color space','gl_FragColor.rgb*=1.-.048*smoothstep(.10,.52,dot(vUv-.5,vUv-.5));\n// color space');
  if(!maxRaceSamples){
   // Edge-directed antialiasing in the existing output pass avoids resolving
   // a multisample HDR target for every automatic-quality race window.
   output.uniforms.edgePixel=edgePixel;
   output.material.fragmentShader=output.material.fragmentShader.replace('void main()',`
    uniform vec2 edgePixel;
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
     'gl_FragColor = texture2D( tDiffuse, vUv ); gl_FragColor.rgb=smoothEdges(gl_FragColor.rgb);');
  }
  output.uniforms.panStep=panStep;output.uniforms.protectedCars=protectedCars;
  output.material.fragmentShader=output.material.fragmentShader.replace('varying vec2 vUv;',
   `varying vec2 vUv; uniform vec2 panStep; uniform vec4 protectedCars[2];
    float clearance(vec4 box){
     vec2 outside=max(box.xy-vUv,vUv-box.zw);
     return smoothstep(.003,.031,max(outside.x,outside.y));
    }`)
   .replace('// tone mapping',`if(dot(panStep,panStep)>0.){
    vec2 d=panStep*clearance(protectedCars[0])*clearance(protectedCars[1]);
    if(dot(d,d)>0.)gl_FragColor.rgb=.24*gl_FragColor.rgb+.19*(texture2D(tDiffuse,vUv+d).rgb+texture2D(tDiffuse,vUv-d).rgb+texture2D(tDiffuse,vUv+d*.46).rgb+texture2D(tDiffuse,vUv-d*.46).rgb);
   }
   // tone mapping`);
  scene.onBeforeRender=(_renderer,_scene,eye)=>{
   if(eye!==camera||(!panSpeed&&!exposeMotion))return;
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
   if(!panSpeed)return;
   const root=cars[panSubject].root.matrixWorld;
   panOrigin.set(0,.5,0).applyMatrix4(root).project(camera);
   panPoint.set(0,.5,1).applyMatrix4(root).project(camera).sub(panOrigin);
   panStep.value.set(panPoint.x*camera.aspect,panPoint.y).normalize().multiplyScalar(panSpeed*.000085);
   panStep.value.x/=camera.aspect;
  };
  // Race feeds use the physical scene lighting and local reflection probes.
  // Present without storing a depth texture or tracing rays on each seat.
  if(eventFeed)output.needsSwap=false;
  else optics=raceOptics(output,composer.readBuffer,camera,track,highQuality);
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
 const batchHardware=!highQuality;
 const carViewHeight=()=>renderer.domElement.height*(eventFeed?.67:1);
 const cars={a:createCar('a',track,paintSheet,sceneMorph,surfaceWater,reviewPose??undefined,reviewProgress,batchHardware,carViewHeight,reflections?.car(surfaceWater),eventFeed),b:createCar('b',track,paintSheet,sceneMorph,surfaceWater,undefined,1,batchHardware,carViewHeight,reflections?.car(surfaceWater),eventFeed)};scene.add(cars.a.root,cars.b.root);
 let safetyCar:ReturnType<typeof createSafetyCar>|undefined;
 let crewPrepared=false,safetyPrepared=false;
 let preparingCrew:(()=>boolean)|undefined,preparingSafety:(()=>boolean)|undefined;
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
 const field=createField(track,circuit.heightAt,paintSheet,surfaceWater,eventFeed||!embedded&&!highQuality&&british);scene.add(field.root,field.signage);
 const crew=pitCrew(scene,track,field.inkMap,eventFeed);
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
  preparingCrew=preparingSafety=undefined;crewPrepared=safetyPrepared=false;
  crew.setVisible(true);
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
  if(!highQuality&&british||eventFeed&&night){
   reuseWorldPosition(scene);
   prepareSunLighting(scene,night);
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
 let cameraTrauma=0,lastCameraNow:number|null=null,smoothBoostFov=0,smoothChaseSteer=0,smoothChasePull=5.6;
 const flight=helicopterOrbit(track),flightPose=new T.Matrix4(),towardsPits=new T.Vector3();
 const pitCamera=new PitCameraRig(),cable=new TrackingCameraRig(CABLE_CAMERA);
 let pitVisit:GarageVisit|undefined,incidentSeat:'a'|'b'|undefined,incidentStamp=-Infinity;
 const aerial=new TrackingCameraRig(AERIAL_CAMERA),side=new TrackingCameraRig(SIDE_CAMERA),chase=new TrackingCameraRig(CHASE_CAMERA),target=new T.Vector3(),desired=new T.Vector3();
 const carPosA=new T.Vector3(),carPosB=new T.Vector3(),focusPos=new T.Vector3(),rearPos=new T.Vector3(),upAxis=new T.Vector3(0,1,0),detailPos=new T.Vector3(),detailOffset=new T.Vector3(0,.45,0);
 const visitMap=new Map<Constructor,GarageVisit>();
 const locationOnTrack={x:0,z:0},carTangent={x:0,z:0},roadHere={x:0,z:0},roadAhead={x:0,z:0};
 const carPosition=(c:Pick<RenderCar,'distance'|'offset'>,out=new T.Vector3())=>{const q=pointAt(c.distance,c.offset,locationOnTrack);return out.set(q.x,circuit.heightAt(c.distance),q.z);};
 let covering:Constructor|undefined,pitSeat:'a'|'b'|undefined;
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
  // The first scan can queue the temporary video boards. The circuit kit
  // removes and disposes them before this scan. Never upload those buffers
  // again, and keep the boundary of the already compiled prefix in sync.
  for(let i=submittedMeshes-1;i>=0;i--){
   if(mirrorQueue[i].parent)continue;
   mirrorQueue.splice(i,1);submittedMeshes--;
  }
  mirrorLights.children=scene.children.filter(o=>o instanceof T.Light);
  mirrorLights.environment=scene.environment;mirrorLights.fog=scene.fog;
  scene.traverse(o=>{
   if(!(o instanceof T.Mesh)||Array.isArray(o.material)||o instanceof T.LOD||!o.layers.test(camera.layers))return;
   // The lake skips its reflection pass for the named warmup camera.
   // Compile the water surface now to avoid a synchronous link on the Strip.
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
 // The embedded rear scene only contains the sky, cars, field and survey.
 // Never link rear variants of the pit rigs, clock displays or particles.
 function inRearScene(mesh:T.Object3D){
  if(!mesh.layers.test(rearCamera.layers))return false;
  if(mesh===sky.mesh)return true;
  let root=mesh;
  while(root.parent&&root.parent!==scene)root=root.parent;
  return root===cars.a.root||root===cars.b.root||root===field.root||root===circuit.root;
 }
 function compileFramebuffers(){
  const target=renderer.getRenderTarget(),main=new T.Group(),rear=new T.Group();
  main.children=mirrorQueue.slice(submittedMeshes);rear.children=main.children.filter(inRearScene);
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
  const shadowSamples=new Set<T.Mesh|T.Points>([...impacts.pools,...surfaceFx.pools,...sparks.pools]);
  const objects=[...shadowSamples];
  for(const car of [cars.a,cars.b])car.root.traverse(o=>{
   // A rival coming alongside can expose previously hidden non-casters,
   // including the moving front-wing decals, in either render target.
   if(o instanceof T.Mesh&&(!embedded||o.castShadow||/haloink|glove|wheeldish|wheel exposure/i.test(o.name)))objects.push(o);
  });
  field.root.traverse(o=>{if(o instanceof T.InstancedMesh)objects.push(o);});
  // Signage loads with the field, sometimes after the first circuit scan.
  // Submit the DRS boards with the other field instances before a TV cut.
  field.signage.traverse(o=>{if(o instanceof T.InstancedMesh)objects.push(o);});
  objects.push(...crew.warmMeshes(embedded));
  crewPrepared=crew.ready;
  if(!embedded){
   // compile() links the survey shaders but does not upload their meshes
   // or textures. Submit one primitive from each static geometry before
   // the first camera cut can reveal an entire district in one frame.
   const seen=new Set<T.BufferGeometry>();
   for(const mesh of circuit.shadowSamples(highQuality)){
    seen.add(mesh.geometry);objects.push(mesh);shadowSamples.add(mesh);
   }
   circuit.root?.traverse(mesh=>{
    if(!(mesh instanceof T.Mesh)||mesh instanceof T.BatchedMesh||seen.has(mesh.geometry))return;
    seen.add(mesh.geometry);objects.push(mesh);
   });
  }
  submitWarmup(objects,shadowSamples);
 }
 function submitWarmup(objects:(T.Mesh|T.Points)[],shadowSamples?:ReadonlySet<T.Mesh|T.Points>){
  const view=new T.Scene();
  view.environment=scene.environment;view.fog=scene.fog;
  view.children.push(...scene.children.filter(o=>o instanceof T.Light));
  view.matrixWorldAutoUpdate=false;
  const restoreRanges=warmGeometry(objects);
  const restore=objects.map(o=>{
   const visible=o.visible,culled=o.frustumCulled,cast=o.castShadow;
   const before=o.onBeforeShadow,after=o.onAfterShadow;
   const count=o instanceof T.InstancedMesh?o.count:0,range=o.geometry.drawRange.count;
   const instanced=o.geometry instanceof T.InstancedBufferGeometry?o.geometry:null;
   const instances=instanced?.instanceCount??0;if(instanced)instanced.instanceCount=1;
   o.visible=true;o.frustumCulled=false;
   if(shadowSamples?.has(o))o.castShadow=true;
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
   if(!shadowSamples){
    // Streamed kit only needs its colour buffers and the suit morph texture.
    // Keep the current shadow map and let the main view cover this pixel.
    renderer.shadowMap.autoUpdate=false;renderer.render(view,warmCamera);
    return;
   }
   // Three submits shadow depth before refreshing its per-scene light state.
   // Prime that state so the depth program uses the live light-count key.
   renderer.compile(new T.Group(),warmCamera,view);
   renderer.shadowMap.autoUpdate=true;
   renderer.render(view,warmCamera);
   renderer.shadowMap.autoUpdate=false;
   renderer.setRenderTarget(mirrorTarget());
   renderer.setScissor(0,0,1,1);renderer.setScissorTest(true);
   warmCamera.layers.mask=rearCamera.layers.mask;
   if(embedded)view.children=view.children.filter(o=>o instanceof T.Light||inRearScene(o));
   renderer.render(view,warmCamera);
  }finally{
   for(const reset of restore)reset();restoreRanges();
   renderer.setRenderTarget(target);renderer.setScissor(scissor);renderer.setScissorTest(test);
   renderer.shadowMap.autoUpdate=shadows;
   if(shadowSamples)lastShadow=-Infinity;
  }
 }
 function prepareLateCrew(){
  const rig=crew.warmMeshes(true);
  const queue:{parts:T.Mesh[];ready:()=>boolean}[]=[];
  // Each batch gets a frame for compilation and at least one for upload.
  // The skinned suit creates a morph texture on its very first draw.
  let first=0;
  return ()=>{
   if(first<rig.length){
    const parts=rig.slice(first,first+6);
    queue.push({parts,ready:prepareStreamedModel(renderer,scene,camera,parts,null,mirrorTarget())});
    first+=parts.length;
    return false;
   }
   if(queue[0]?.ready())submitWarmup(queue.shift()!.parts);
   return queue.length===0;
  };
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
   for(const map of [sky.dry,sky.rain])if(map.image)maps.add(map);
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
     mirrorLights.children=lights.concat(rear?mirrorQueue.filter(inRearScene):mainMeshes);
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
 // The second warmup pass adds programs for the actual camera cuts. Avoid
 // repeating synchronous driver queries for the already linked grid.
 const primedPrograms=new WeakSet<object>();
 async function warmPrograms(generation:number){
  const parallel=gl.getExtension('KHR_parallel_shader_compile');
  let slice=performance.now();
  for(const entry of renderer.info.programs?.slice()??[]){
   if(!entry.program||primedPrograms.has(entry))continue;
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
    primedPrograms.add(entry);
   }finally{renderer.debug.checkShaderErrors=check;}
   if(performance.now()-slice>5){await nextWarmFrame();slice=performance.now();}
  }
 }
 // Reduce secondary-view work under sustained frame pressure. Hysteresis
 // avoids reallocating targets on camera cuts or isolated shader compiles.
 const shadowCentre=new T.Vector3(),puddleNormal=new T.Vector3();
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
  if(highQuality)return;
  // A 14 ms CPU submission still fits a 60 Hz frame. Resize only when
  // the presented frames themselves miss budget over a sustained interval.
  pressure=T.MathUtils.clamp(pressure+(frameMs>17.1?Math.min(dt,40):-dt),0,2400);
  recovery=frameMs<16.85&&submitMs<11?recovery+dt:0;
  // Resolution and depth-target reallocations can block a busy GPU process.
  // Require sustained headroom before rebuilding larger targets.
  // A resize stalls all connected windows on a shared GPU. Allow short
  // peaks at pit entry to pass and offset allocation by display slot.
  const delay=eventFeed?1500+displaySlot*160:850;
  const tier=pressure>delay?Math.min(4,standaloneTier+1):recovery>(eventFeed?30000:8000)?Math.max(eventFeed?3:0,standaloneTier-1):standaloneTier;
  if(tier!==standaloneTier){
   standaloneTier=tier;
   balanced=tier>0;pressure=0;recovery=0;
   standaloneShadowDirty=true;
   const ratio=renderRatio();
   if(ratio!==renderer.getPixelRatio()){renderer.setPixelRatio(ratio);composer?.setPixelRatio(ratio);}
   sizeBloom(lastWidth,lastHeight);
  }
 }
 let stillFrame:RenderRace|undefined;
 // Playback can pause, scrub and run at a different rate. Only animate the
 // picture on that clock. Loading deadlines and quality use real RAF times.
 function render(race:RenderRace,now:number,playback?:InstantReplay){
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
  // A paused frame stays on the compositor until the camera, dimensions
  // or picture changes. Do not redraw the grid or run the quality governor.
  if(playback?.paused&&presentationReady){
   const pending=selectedMode!=='showroom'&&(
    embedded&&crew.ready&&!crewPrepared||
    race.phase==='racing'&&race.control?.safetyCar&&safetyCar?.ready&&!safetyPrepared);
   if(race===stillFrame&&!pending){lastPresented=now;return;}
   stillFrame=race;
  }else stillFrame=undefined;
  const pictureTime=playback?.pictureTime??now;
  dispatchDelay=performance.now()-now;
  if(playback?.paused)lastPresented=now;else updateQuality(now);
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
   drawFrame(race,pictureTime,undefined,false,playback?.shot);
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
   drawFrame(race,pictureTime,undefined,false,playback?.shot);
   if(gl.isContextLost())return;
   warmSubmitted=true;
   warmFence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
   gl.flush();
  }else if(presentationReady){
   const start=performance.now();
   drawFrame(race,pictureTime,undefined,false,playback?.shot);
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
 const recentImpact=(car:RenderCar,time:number)=>car.lastImpact&&(car.lastImpact.strength??1)>=.10&&time>=car.lastImpact.time&&time-car.lastImpact.time<.45;
 function drawShowroom(race:RenderRace,now:number,prepare:boolean){
  if(activeMode!=='showroom'&&safetyCar)safetyCar.car.visible=false;
  activeMode='showroom';
  mirrorDeferred=false;mirrorMs=0;surfaceWater.value=0;
  renderer.info.reset();container.classList.toggle('visor-edge',false);
  if(camera.view?.enabled)camera.clearViewOffset();
  if(!studio){
   studio=createShowroom(renderer,reviewPose?-.34*stageProgress:0,reviewView);
   studio.setStageFinish(finish);
  }
  const featuredCar=cars[studioSeat];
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
  optics?.(-1);
  renderer.shadowMap.autoUpdate=true;
  try{
   if(embedded)renderer.render(beauty.scene,camera);
   else composer!.render();
  }finally{renderer.shadowMap.autoUpdate=false;}
  if(cameraDebug)mainMs=performance.now()-mainStart;
 }
 function drawFrame(race:RenderRace,now:number,warmMode?:CameraMode,prepare=false,review?:ReplayShot){
  const safety=race.phase==='racing'?race.control?.safetyCar:undefined;
  if(safety){
   // The camera can also be selected from the showroom. Keep the current
   // shot until the GT can be drawn, including on its first deployment.
   if(!safetyCar){safetyCar=createSafetyCar(!!night,!embedded,reflections?.car(surfaceWater));scene.add(safetyCar.car);}
   if(safetyCar.ready&&!safetyPrepared){
    preparingSafety??=prepareStreamedModel(renderer,scene,camera,[safetyCar.car],composer?.readBuffer??null);
    if(preparingSafety()){safetyPrepared=true;preparingSafety=undefined;}
   }
  }
  if((warmMode??selectedMode)==='showroom'){
   drawShowroom(race,now,prepare);
   return;
  }
  if(embedded&&programsWarmed&&!crewPrepared&&crew.ready){
   // A slow equipment download must not hold the grid on the loading map.
   // Stage the missed programs now, before a camera sees a working garage.
   preparingCrew??=prepareLateCrew();
   if(preparingCrew()){crewPrepared=true;preparingCrew=undefined;}
   crew.setVisible(crewPrepared);
  }
  if(embedded&&presentationReady)crew?.warmNextFabric(renderer);
  if(safety&&safetyCar){
   const point=pointAt(safety.distance,safety.offset),tangent=tangentAt(safety.distance);
   safetyCar.car.visible=safetyPrepared;
   const front=safety.distance+1.49,rear=safety.distance-1.49,offset=safety.offset??0;
   const frontY=circuit.heightAt(front)+pavementHeight(track,front,offset);
   const rearY=circuit.heightAt(rear)+pavementHeight(track,rear,offset);
   safetyCar.car.position.set(point.x,.020+(frontY+rearY)*.5,point.z);
   const bend=track.signedCurvatureAt(safety.distance);
   const roll=T.MathUtils.clamp(-bend*safety.speed*safety.speed*.0023,-.05,.05);
   safetyCar.car.rotation.set(Math.atan2(rearY-frontY,2.98),Math.atan2(tangent.x,tangent.z)+(safety.heading??0),roll,'YXZ');
   safetyCar.flash(race.time,safety.distance,safetyReleaseSignal(safety),!balanced,offset,-Math.atan(2.98*bend),reducedMotion.matches);
  }else if(safetyCar)safetyCar.car.visible=false;
  const visits=garageVisits(track,race.cars,race.field,visitMap);
  // A driving cutaway and a replay marker both belong to a specific car.
  // The world feed can still frame two adjacent stops together.
  const subject=pitSeat??(selectedMode==='broadcast'&&review?.mode==='pits'?review.subject:undefined);
  let featured=subject?visits.get(playerEntry(subject).constructorId):covering?visits.get(covering):undefined;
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
  const impactA=recentImpact(race.cars.a,race.time),impactB=recentImpact(race.cars.b,race.time);
  const incident=impactA||impactB;
  if(incident){
   incidentSeat=impactA&&(!impactB||(race.cars.a.lastImpact!.strength??0)>=(race.cars.b.lastImpact!.strength??0))?'a':'b';
   incidentStamp=race.cars[incidentSeat].lastImpact!.time;
  }else if(race.time<incidentStamp||race.time-incidentStamp>2.1)incidentSeat=undefined;
  const directed=selectedMode==='broadcast'?review??(!warmMode?lineCoverage(race,track):undefined):undefined;
  const automaticEscort=director.safetyShot(now,selectedMode==='broadcast'&&!warmMode&&!review&&!!safetyCar?.car.visible);
  const followSafety=selectedMode==='safety'&&!warmMode&&!!safetyCar?.car.visible;
  const escort=safety&&(followSafety||automaticEscort&&!directed&&!featured&&!incident&&Math.abs(safety.offset)<8)?safety:undefined;
  // A direct camera request can precede the model. Avoid two consecutive
  // cuts (and two forced shadow refreshes) through a temporary side view.
  const waitingView=safety&&activeMode!=='showroom'&&activeMode!=='safety'?activeMode:'side';
  const mode=warmMode??directed?.mode??(escort?'safety':selectedMode==='safety'?waitingView:
   selectedMode==='broadcast'?(featured?'pits':director.update(now,!!incident)):selectedMode);
  const coverage=directed??(review?.finish||review?.mode===mode?review:undefined);
  const reverseAngle=mode==='trackside'?coverage:undefined;
  pitVisit=mode==='pits'?featured:undefined;
  const previousMode=activeMode,cameraCut=mode!==previousMode;
  if(cameraCut){aerial.reset();cable.reset();side.reset();chase.reset();driverHead.reset();activeMode=mode;}
  if(previousMode==='showroom'&&cars[studioSeat].root.parent===studio?.scene)scene.add(cars[studioSeat].root);
  surfaceWater.value=race.control?.wetness??0;
  renderer.info.reset();container.classList.toggle('visor-edge',params.has('visor')&&mode.startsWith('cockpit'));
  for(const id of seats){const c=race.cars[id],p=carPosition(c,id==='a'?carPosA:carPosB),t=tangentAt(c.distance,carTangent);cars[id].root.position.copy(p);cars[id].root.position.y=p.y+.026;cars[id].root.rotation.set(Math.atan2(circuit.heightAt(c.distance-3)-circuit.heightAt(c.distance+3),6),Math.atan2(t.x,t.z)+(c.heading??0),0,'YXZ');const flag=race.control?.safetyCar||(race.control?.yellowUntil??0)>race.time||Number.isFinite(incidentGap(race.control,race.time,track,c))?'yellow':(race.cars[id==='a'?'b':'a'].distance-c.distance>track.LENGTH?'blue':'green');
   const cockpit=mode===`cockpit-${id}`;
   // The elevated T-cam has a separate telemetry overlay. Under iframe
   // pressure, skip the small dashboard and fittings behind the helmet.
   const dash=cockpit||(mode===`tcam-${id}`&&(embedded?embeddedTier===0:!balanced))||mode==='detail';
   cars[id].update(c,cockpit,false,now,dash,flag,!embedded&&!balanced);}
  const onboard=mode.startsWith('cockpit')||mode.startsWith('tcam');
  const playerCam=onboard||mode.startsWith('chase-')||mode.startsWith('nose-');
  const leader=race.cars.a.distance>=race.cars.b.distance?'a':'b';
  const focus=playerCam?(mode.endsWith('-b')?'b':'a'):mode==='detail'?(params.get('subject')==='b'?'b':'a'):mode==='pits'&&featured?.entry.seat?featured.entry.seat:coverage?.subject??(mode==='trackside'&&incidentSeat?incidentSeat:leader);
  for(const id of seats)cars[id].root.visible=hiddenCar!==id&&(playerCam&&id===focus||sinceLine(race.cars[id],race.time)<=3.5);
  const fieldFocus=!playerCam&&mode!=='pits'&&coverage?.field!==undefined?race.field?.[coverage.field]:undefined;
  const c:RenderCar=escort??fieldFocus??race.cars[focus];
  const p=escort||fieldFocus?carPosition(c,focusPos):mode==='pits'&&featured?carPosition({distance:pitBox(track,featured.entry.constructorId),offset:boxOffset},focusPos):(focus==='a'?carPosA:carPosB),elapsed=now/1000;
  // Resolve the shadow of fingers wrapped around the rim. Keep the larger
  // shadow footprint for external views of the field and trackside scenery.
  const extent=mode.startsWith('cockpit')?8:mode==='pits'?10:onboard||mode==='detail'?(embedded?17:22):embedded?45:65;
  if(sun instanceof T.DirectionalLight&&sun.shadow.camera.right!==extent){
   Object.assign(sun.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent});
   sun.shadow.camera.updateProjectionMatrix();
   sun.shadow.normalBias=extent<=10?.0009:extent<=22?.003:.025;
   sun.shadow.radius=extent===8?2:1;
  }
  const chequered=race.phase==='finished'||(race.phase==='racing'&&race.laps!==undefined&&(Math.max(race.cars.a.distance,race.cars.b.distance)>=race.laps*track.LENGTH||!!race.field?.some(car=>car.finishTime!=null)));
  if(spa){
   const sectors=race.control?.sectorWetness;
   if(sectors)circuit.sectorWater.value.fromArray(sectors);else circuit.sectorWater.value.setScalar(surfaceWater.value);
   circuit.ardennesShow?.update(race,track,elapsed,chequered,reducedMotion.matches);
  }
  circuit.wheelPaths?.update(race);
  circuit.britishShow?.update(race,track,elapsed,chequered,reducedMotion.matches);
  redArrows?.update(race,elapsed,chequered,reducedMotion.matches);
  circuit.sphereShow?.update(race,track,elapsed,chequered);
  if(sphereSpill&&circuit.sphereShow){const u=circuit.sphereShow.material.uniforms;sphereSpill.color.set('#ffbd62').lerp(darkBlue,u.helmetMix.value).lerp(flagWhite,u.flagMix.value);}
  sparks.update(race,p);surfaceFx.update(race,renderer.domElement.height,!embedded&&!balanced);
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
   lights.forEach((light,i)=>{
    const d=i<2?row:i<4?track.wrap(next):track.wrap(next+45),side=i%2?1:-1;
    const box=i===2?firstBox:i===3?secondBox:null;
    // Fixed luminaires only move when the selected row or occupied bay changes.
    if(fixtureStations[i]!==d||fixtureBoxes[i]!== (box??-1)){
     fixtureStations[i]=d;fixtureBoxes[i]=box??-1;
     const stripPool=T.MathUtils.smoothstep(d,3150,3420)*(1-T.MathUtils.smoothstep(d,4180,4410));
     fixtureGains[i]=1+stripPool*(.17*Math.cos(d*.026+side*1.6)-.24);
     const housing=box!==null?pointAt(box+(i===2?-4.2:4.2),-26.4):pointAt(d,side*7.5);
     const aim=box!==null?pointAt(box,boxOffset):pointAt(d,side*1.9),h=circuit.heightAt(box??d);
     light.position.set(housing.x,h+(box!==null?5.78:12.47),housing.z);
     light.target.position.set(aim.x,h+(box!==null?.65:0),aim.z);
     light.color.set(box!==null?'#fff3e6':side<0?'#f6ebff':'#d7f1ff');
    }
    light.angle=box!==null?1.34:1.22;
    light.intensity=box!==null?(firstBox===secondBox?168:236):i>=4?floodlightCandela*.46:floodlightCandela*fixtureGains[i]*(1-T.MathUtils.smoothstep(i<2?travel:1-travel,.59,1));
   });
   if(probe&&vegas&&sphereSpill){const mix=1-T.MathUtils.smoothstep(vegas.spherePosition.distanceTo(p),90,450);
    zoneProbe(sphereProbe,sphereSpill.color,-.61,.79);probe.sh.copy(hospitalityProbe).lerp(sphereProbe,mix);probe.intensity=.13+mix*.26;}
  }
  if(sun instanceof T.DirectionalLight){sun.position.set(p.x+sunX,p.y+sunHeight,p.z+sunZ);sun.target.position.copy(p);}
  if(camera.view?.enabled)camera.clearViewOffset();
  const camDt=lastCameraNow===null?0:T.MathUtils.clamp((now-lastCameraNow)/1000,0,.1);
  lastCameraNow=now;
  const motionScale=reducedMotion.matches?0:T.MathUtils.clamp(FEEL.motionIntensity,0,1);
  function sampleCameraFeel(v:RenderCar){
   const speedNorm=T.MathUtils.clamp(v.speed/35,0,1);
   const boosting=Boolean(v.drs||(v.ersPowerKw??0)>25);
   const targetBoost=FEEL.switches.speedFov&&boosting?FEEL.fov.boostPunch*motionScale:0;
   smoothBoostFov+=(targetBoost-smoothBoostFov)*(camDt>0?-Math.expm1(-camDt/.18):1);
   if(FEEL.switches.cameraShake&&motionScale>0&&race.phase==='racing'){
    const kerb=Math.max(kerbHeight(track,v.distance,v.offset-.82),kerbHeight(track,v.distance,v.offset+.82));
    if(kerb>.012&&v.speed>8)cameraTrauma=Math.max(cameraTrauma,Math.min(.42,kerb*4.5*speedNorm*FEEL.shake.kerbGain/.24));
    const surf=surfaceAt(track,v.distance,v.offset,(v.pit as 'none'|'entry'|'stopped'|'exit'|undefined)??'none');
    if((surf==='gravel'||surf==='grass')&&v.speed>8){
     cameraTrauma=Math.max(cameraTrauma,(surf==='gravel'?.44:.28)*speedNorm*FEEL.shake.offTrackGain/.30);
    }
    if((v.lockup??0)>.1&&v.speed>12)cameraTrauma=Math.max(cameraTrauma,(v.lockup??0)*FEEL.shake.lockupGain*1.4);
    cameraTrauma=Math.max(0,cameraTrauma-FEEL.shake.drainPerSec*camDt);
   }else{
    cameraTrauma=0;
   }
   // Use just this hit, independent of earlier damage. A scrubbed replay
   // retains the direction and damping of the original chassis impulse.
   const hit=v.lastImpact,age=hit?race.time-hit.time:-1;
   const impulse=hit&&age>=0&&age<.54&&FEEL.switches.cameraShake
    ?Math.sqrt(hit.strength??.32)*Math.exp(-age*7.3)*motionScale:0;
   const kick=impulse*(hit?.side??0)*Math.cos(age*22);
   const mag=cameraTrauma*cameraTrauma*motionScale+impulse*FEEL.shake.impactScale;
   const t=race.time;
   return {
    boostFov:smoothBoostFov,
    shakeX:kick*.029+mag*FEEL.shake.maxPosM*(Math.sin(t*53.1)*.65+Math.sin(t*89.7)*.35),
    shakeY:mag*FEEL.shake.maxPosM*(Math.cos(t*47.3)*.65+Math.sin(t*97.1)*.35),
    shakeRoll:kick*.018+mag*FEEL.shake.maxRollRad*Math.sin(t*41.9),
    shakePitch:impulse*(hit?.headOn ? .032 : .010)*Math.cos(age*18)+mag*FEEL.shake.maxPitchRad*Math.cos(t*59.3),
   };
  }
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
    const feel=sampleCameraFeel(v);
    // Read the line the driver will see in half a second, in the car's frame.
    const here=pointAt(v.distance,0,roadHere),ahead=pointAt(v.distance+Math.max(7,v.speed*.55),0,roadAhead);
    const tangent=tangentAt(v.distance,carTangent),dx=ahead.x-here.x,dz=ahead.z-here.z;
    const roadAngle=Math.atan2(dx*tangent.z-dz*tangent.x,dx*tangent.x+dz*tangent.z)-(v.heading??0);
    if(!tc)driverHead.update(now,roadAngle,v.steering??0,v.speed,v.acceleration??0,v.lateralG??0);
    const eyeX=offset+(tc?0:driverHead.lateral)+feel.shakeX,eyeZ=-back+(tc?0:driverHead.forward);
    const yaw=tc?0:driverHead.yaw;
    const kerb=Math.max(kerbHeight(track,v.distance,v.offset-.82),kerbHeight(track,v.distance,v.offset+.82));
    const bump=motionScale===0?0:Math.min(.0045,kerb*.11)*Math.min(1,v.speed/35)*Math.sin(now*.136)*motionScale;
    camera.position.copy(mount.localToWorld(desired.set(eyeX,height+bump+feel.shakeY,eyeZ)));
    mount.localToWorld(target.set(eyeX+12*Math.sin(yaw),height-12*Math.tan(T.MathUtils.degToRad(pitch))+12*feel.shakePitch,eyeZ+12*Math.cos(yaw)));
    camera.up.set(0,1,0).applyQuaternion(mount.getWorldQuaternion(mountRotation));camera.lookAt(target);
    camera.up.set(0,1,0);
    const roll=(tc?0:driverHead.roll)+feel.shakeRoll;
    if(roll)camera.rotateZ(roll);
    const speedSpan=FEEL.switches.speedFov?(tc?FEEL.fov.tcamMaxBoost:FEEL.fov.cockpitMaxBoost):3.2;
    camera.fov=fov+motionScale*speedSpan*T.MathUtils.smoothstep(v.speed,18,92)+feel.boostFov;
    cameraLabel=`${tc?'T-CAM':'ONBOARD'} / ${teamName(id==='a'?'Ferrari':'Mercedes').toUpperCase()}`;
   }
  }else if(mode.startsWith('chase-')||mode.startsWith('nose-')){
   const id=mode.endsWith('-a')?'a':'b',v=race.cars[id],nose=mode.startsWith('nose-');
   const mount=cars[id].chassis;
   mount.updateWorldMatrix(true,false);
   if(lookBack){
    camera.position.copy(mount.localToWorld(desired.set(0,nose?1.18:1.85,nose?-.82:5.6)));
    mount.localToWorld(target.set(0,.85,-14));
    camera.up.set(0,1,0);camera.lookAt(target);
    camera.fov=68;
   }else if(nose){
    const feel=sampleCameraFeel(v);
    camera.position.copy(mount.localToWorld(desired.set(feel.shakeX,.74+feel.shakeY,1.15)));
    mount.localToWorld(target.set(feel.shakeX*.6,.62+16*feel.shakePitch,18));
    camera.up.set(0,1,0);camera.lookAt(target);
    if(feel.shakeRoll)camera.rotateZ(feel.shakeRoll);
    camera.fov=FEEL.switches.speedFov
     ?FEEL.fov.noseBase+motionScale*FEEL.fov.noseMaxBoost*T.MathUtils.smoothstep(v.speed,18,92)+feel.boostFov
     :68;
   }else{
    const feel=sampleCameraFeel(v);
    const speedRatio=T.MathUtils.clamp(v.speed/100,0,1);
    const targetPull=5.6+speedRatio*.82+(feel.boostFov>0?.22:0);
    const targetSteer=-(v.steering??0)*1.35;
    const blend=camDt>0&&FEEL.switches.speedFov?-Math.expm1(-camDt/FEEL.fov.chaseSmoothTau):1;
    smoothChaseSteer+=(targetSteer-smoothChaseSteer)*blend;
    smoothChasePull+=(targetPull-smoothChasePull)*blend;
    camera.position.copy(mount.localToWorld(desired.set(smoothChaseSteer*.35+feel.shakeX*1.5,1.98+feel.shakeY*1.3,-smoothChasePull)));
    mount.localToWorld(target.set(smoothChaseSteer*.85,.82+14*feel.shakePitch,16));
    camera.up.set(0,1,0);camera.lookAt(target);
    if(feel.shakeRoll)camera.rotateZ(feel.shakeRoll*.85);
    camera.fov=FEEL.switches.speedFov
     ?FEEL.fov.chaseBase+motionScale*FEEL.fov.chaseMaxBoost*speedRatio+feel.boostFov
     :56+speedRatio*13;
   }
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
  }else if(followSafety&&escort){
   // A rear three-quarter tracking shot follows the GT into the slow
   // lane. Slide the lens inside the pit wall as the car crosses over.
   const station=escort.distance-7.4;
   const turnIn=T.MathUtils.smoothstep(Math.abs(escort.offset),5,15);
   const boom=escort.offset-track.PIT_SIDE*2.75;
   const lateral=T.MathUtils.lerp(T.MathUtils.clamp(boom,-5.1,5.1),boom,turnIn);
   const pos=pointAt(station,lateral);
   const entryLift=turnIn*(1-turnIn)*6;
   camera.position.set(pos.x,circuit.heightAt(station)+2.13+entryLift,pos.z);
   target.copy(p);target.y+=.83;camera.lookAt(target);
   camera.fov=30+Math.max(0,1.45-camera.aspect)*23;
   cameraLabel=turnIn>.5?'SAFETY CAR / PIT ENTRY':'SAFETY CAR / TRACKING';
  }else if(escort){
   // A forward boom looks back at the safety car and the field behind.
   // Stay inside the road envelope on either side of tight city corners.
   const ahead=escort.distance+8.6;
   const pos=pointAt(ahead,T.MathUtils.clamp(escort.offset+3.65,-5.2,5.2));
   camera.position.set(pos.x,circuit.heightAt(ahead)+1.63,pos.z);
   target.copy(p);target.y+=.78;camera.lookAt(target);
   camera.fov=29+Math.max(0,1.48-camera.aspect)*23;
   cameraLabel='SAFETY CAR / LEAD PACK';
  }else if(mode==='trackside'){
   // Hold a single reverse angle on the actual contact, even if the driver
   // struck the wall behind the leader or crossed a normal camera boundary.
   const finishLine=reverseAngle?.finish;
   const hit=finishLine?undefined:reverseAngle?.hit??(incidentSeat===focus?c.lastImpact:undefined);
   const station=track.wrap(c.distance),anchor=finishLine?26:track.wrap(hit?.station!==undefined?hit.station+20:Math.floor(station/85)*85+55);
   const lens=pointAt(anchor,(finishLine?-track.PIT_SIDE:hit?.side?-hit.side:1)*(track.trackHalfWidth(anchor)+(finishLine?2.35:1.15)));
   camera.position.set(lens.x,circuit.heightAt(anchor)+(finishLine?3.85:hit?3.15:1.38),lens.z);
   target.copy(p);target.y+=.55;
   if(cameraCut||finishLine||panAnchor!==anchor||now<=panTime||reducedMotion.matches)pan.copy(target);else pan.lerp(target,-Math.expm1(-(now-panTime)/36));
   panTime=now;panAnchor=anchor;camera.lookAt(pan);
   if(!reducedMotion.matches)camera.rotateZ(.0009*Math.sin(now*.063)*(1-T.MathUtils.smoothstep(camera.position.distanceTo(target),5,21)));
   camera.fov=T.MathUtils.clamp(T.MathUtils.radToDeg(2*Math.atan((finishLine?6.25:4.9)/camera.position.distanceTo(target))),finishLine?10:17,finishLine?69:55);
   cameraLabel=finishLine?'FINISH / '+(fieldFocus?opponents[coverage!.field!]:playerEntry(focus)).code:hit?'TRACKSIDE / CONTACT':'TRACKSIDE / FIXED';
  }else if(mode==='pits'){
   if(featured){
    const car=featured.car,box=pitBox(track,featured.entry.constructorId);
    const rig=pitCamera.update(track,featured,circuit.heightAt,camera.aspect,reducedMotion.matches);
    camera.position.copy(rig.position);camera.lookAt(target.copy(rig.target));
    camera.fov=rig.fov;cameraLabel='PIT BOX / '+featured.entry.team.toUpperCase();
    let neighbour:GarageVisit|undefined;
    if(!subject&&car.pit==='stopped')for(const v of visits.values())if(v.entry.constructorId!==featured.entry.constructorId&&v.car.pit==='stopped'&&Math.abs(pitBox(track,v.entry.constructorId)-box)<=28.01){neighbour=v;break;}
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
  }else if(mode==='flythrough'&&race.phase==='tour'&&!reducedMotion.matches&&race.time<TOUR_OPENING){
   // Establish the paddock behind the moving broadcast aircraft. Aim down
   // the sightline between the cockpit and pit roof, then cut to the lap.
   const t=race.time/TOUR_OPENING,straight=pointAt(-133-125*t,track.PIT_SIDE*17);
   target.setFromMatrixPosition(flight(race.time,flightPose));
   towardsPits.set(straight.x,circuit.heightAt(-133-125*t)+3,straight.z);
   camera.position.subVectors(target,towardsPits).normalize().multiplyScalar(17+9*t).add(target);
   // Drift past the nose to reveal the pit straight over the tail.
   const forward=towardsPits.setFromMatrixColumn(flightPose,2);
   camera.position.addScaledVector(forward,9.6-16*t);
   camera.position.y+=2.9+1.4*t;
   target.addScaledVector(forward,-.88);
   // Protect the rotor tips in portrait without stretching the lens past 66°.
   const tangent=Math.tan(T.MathUtils.degToRad((31+4*t)*.5))*Math.max(1,1.45/camera.aspect);
   const limit=Math.tan(T.MathUtils.degToRad(33));
   if(tangent>limit)camera.position.sub(target).multiplyScalar(tangent/limit).add(target);
   camera.lookAt(target);camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.min(tangent,limit)));
   cameraLabel='FLIGHT / PADDOCK';
  }else if(mode==='flythrough'){
   // Keep the tour over the track in Vegas and follow the height of the
   // terrain through Eau Rouge. Smooth the heading across short chicanes.
   const d=race.phase==='tour'?tourStation(race.time,reducedMotion.matches):race.time*57,phase=d*Math.PI*2/track.LENGTH,look=d+69;
   const fp=pointAt(d,Math.sin(phase*3)*(night?5:13)),ahead=pointAt(look),beyond=pointAt(look+57);
   const altitude=(night?69:44)+11*Math.cos(phase*5);
   camera.position.set(fp.x,circuit.heightAt(d)+altitude,fp.z);
   camera.lookAt(target.set(.72*ahead.x+.28*beyond.x,circuit.heightAt(look)+3,.72*ahead.z+.28*beyond.z));camera.fov=54;cameraLabel=`${track.name.toUpperCase()} / CIRCUIT TOUR`;
  }else{
   // Each external shot follows continuously for its entire hold: no moving
   // trackside anchors, leader-swap jumps or gap-triggered zoom changes.
   const rig=mode==='helicopter'?aerial:mode==='cable'?cable:mode==='chase'?chase:side;
   const follow=fieldFocus||coverage?.subject||coverage?.finish;
   const pose=rig.update(track,follow?c:race.cars.a,follow?c:race.cars.b,circuit.heightAt,now);
   camera.position.copy(pose.position);target.copy(pose.target);camera.lookAt(target);camera.fov=rig.lens.fov;
   if(mode==='helicopter'||mode==='cable')camera.fov+=Math.max(0,1.36-camera.aspect)*27;
   cameraLabel=mode==='helicopter'?'AERIAL / HELICAM':mode==='cable'?'CABLE CAM / FOLLOW':mode==='chase'?'CHASE / STABILISED':'SIDE / STABILISED';
  }
  // The cockpit lens resolves the wheel centimetres away. From the aircraft
  // that same near plane aliases centimetre-separated road, paint and verge
  // layers into the same depth value. Set the range for the actual shot.
  camera.near=mode==='helicopter'?8:mode==='cable'?2:mode==='strip'||mode==='sphere'||mode==='maggotts'?3:mode==='flythrough'?1:mode==='side'?.5:.06;
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  impacts.update(race,camera);
  const signal=circuit.signals.update(race,camera.position,now,chequered);
  circuit.people.update(elapsed,cars.a.root.position,cars.b.root.position,race.phase==='racing'&&race.cars.a.distance<track.LENGTH,race.phase==='racing'&&race.cars.b.distance<track.LENGTH,chequered,signal);
  crewFrustum.setFromProjectionMatrix(crewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const crewProjectionHeight=!embedded
   ?1.7*renderer.domElement.height/(2*Math.tan(camera.fov*Math.PI/360)):0;
  const featuredBox=crewProjectionHeight&&mode==='pits'&&featured?pitBox(track,featured.entry.constructorId):undefined;
  if(!preparingCrew)for(const team of garages){
   const visit=visits.get(team),bounds=crewBounds.get(team)!;
   const distanceSquared=camera.position.distanceToSquared(bounds.center);
   const closeToBox=distanceSquared<14**2;
   const useDistantRig=crewProjectionHeight>0&&!closeToBox&&pitBox(track,team)!==featuredBox;
   const projected=crewProjectionHeight/Math.max(1,Math.sqrt(distanceSquared)-3);
   const actorPixels=useDistantRig?projected:!embedded&&!highQuality?Math.max(56,projected):Infinity;
   const visible=visit&&distanceSquared<300**2&&actorPixels>=4&&crewFrustum.intersectsSphere(bounds);
   crew.update(team,visible?visit.car:undefined,race.time,camera.position,visible?visit.entry.code:undefined,
    actorPixels,!embedded?crewFrustum:undefined,!cameraCut&&!stillFrame?now:undefined,
    !visit&&race.phase==='racing'&&closeToBox&&crewFrustum.intersectsSphere(bounds));
  }
  // Estimate detail from the actual framebuffer. Under sustained iframe
  // pressure, keep fine fittings on cars that still occupy enough pixels.
  // The anti-aliased event feed tolerates a 0.75 px silhouette error
  // instead of 0.5 px. Keep the driver and the featured pit car at full LOD.
  const detailHeight=embedded?renderer.domElement.height/(1+embeddedTier*.32):highQuality?0:carViewHeight();
  if(!highQuality)for(const id of seats){
   const protectedView=id===focus&&(onboard||mode==='detail'||mode==='pits');
   const range=protectedView?Infinity:Math.min(30/(1+(embedded?embeddedTier:standaloneTier)*.23),Math.max(10,detailHeight/(2*Math.tan(camera.fov*Math.PI/360))*2/64));
   cars[id].setLodRange(range);
  }
  const weatherStation=mode==='eau-rouge'||mode==='radar'?805:mode==='pouhon'?3580:mode==='fanzone'&&spa?1225:mode==='pits'?0:track.wrap(c.distance);
  const localWater=spa?circuit.sectorWater.value.getComponent(weatherStation<track.SECTORS[1]?0:weatherStation<track.SECTORS[2]?1:2):surfaceWater.value;
  const rainfall=weather.update(race,camera,mode,elapsed,reducedMotion.matches,renderer.domElement.height,localWater);
  hemisphere.intensity=fillPower*(1+rainfall*.56);scene.environmentIntensity=(night?.94:.69)*(1-rainfall*.09);
  sun.intensity=drySun*(1-rainfall*(night?.16:.78));
  scene.fog!.color.copy(dryFog).lerp(rainFog,rainfall);
  const mist=valley?Math.max(0,1-Math.hypot(camera.position.x-valley.x,camera.position.z-valley.z)/320)*circuit.sectorWater.value.x:0;
  (scene.fog as T.FogExp2).density=dryDensity+rainfall*(night?.0026:.0036)+mist*.0013;
  sky.coverage.value=rainfall;
  if(environment){
   if(rainfall>=.9&&!night){overcast();scene.environment=stormEnvironment!.texture;}
   else scene.environment=environment.texture;
  }
  const limitDetail=balanced;
  circuit.update(british?(reducedMotion.matches?0:elapsed):race.time,p,camera.position,extent,limitDetail,highQuality,camera,
   mode==='helicopter'||reducedMotion.matches?undefined:race.time);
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
   // Heavy rain diffuses the directional shadow. Leave time for the
   // planar reflection and keep cuts immediate at every quality setting.
   const cadence=eventFeed?(close?90:106):highQuality&&rainfall>.64?30:
    highQuality||standaloneTier<=1?0:(close?32:48)+(standaloneTier-2)*16;
   sunDirection!.copy(sun.position);
   if(sun instanceof T.DirectionalLight)sunDirection!.sub(sun.target.position);
   sunDirection!.normalize();
   refreshSun=forced||now-lastShadow>=cadence&&shadowMotion!.changed(race,camera,p,sunDirection!,close,mode==='pits'&&visits.size>0,safetyOnTrack);
   if(schedulePasses&&!forced&&refreshSun){
    // The two seats and the broadcast use separate shadow update slots.
    if(standaloneTier>=3&&frameSlot!==displaySlot&&now-lastShadow<(eventFeed?135:98))refreshSun=false;
   }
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
    if(hideMirrorCrew)crew.setVisible(false);
    const rival=cars[id==='a'?'b':'a'].root,rivalVisible=rival.visible;
    try{
     if(!highQuality){
      // A rival in a 256 px mirror resolves its high rig only alongside.
      if(!embedded)cars[id==='a'?'b':'a'].setLodRange(6);
      if(!rearScene.children.length){
       rearScene.children.push(...scene.children.filter(o=>o instanceof T.Light),sky.mesh,cars.a.root,cars.b.root,field.root,...circuit.mirrorObjects);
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
     if(hideMirrorCrew)crew.setVisible(!preparingCrew);
     renderer.setRenderTarget(oldTarget);renderer.shadowMap.autoUpdate=oldShadow;
     cars[id].root.visible=id!==hiddenCar;cars.a.setMirrorVisible(true);cars.b.setMirrorVisible(true);
    }
   }
   if(onboard||mirrorSeed===2)mirrorSeat=id;
   cars[id].setMirror(rearTarget!.texture);
   if(cameraDebug)mirrorMs=performance.now()-mirrorStart;
  }
  // Restore the main view after the mirror. In the rain, the projected
  // puddle can choose its own detail first and the main view follows it.
  const wetView=highQuality&&localWater>=.075&&!prepare;
  // Daytime stands resolve the full-size spectator poses only when the
  // lens can distinguish them. Night has a second frustum for the lake.
  const detailView=night&&highQuality?null:camera;
  const pixels=embedded||eventFeed?detailHeight:renderer.domElement.height;
  if(!wetView)circuit.viewDetail(detailView,limitDetail?.54/(1+(embedded?embeddedTier:Math.max(0,standaloneTier-1))*.20):1,
   limitDetail?.8:1,pixels,true);
  field.update(race.field,camera,p,extent,false,limitDetail,embedded?renderer.shadowMap.autoUpdate:refreshSun||refreshSpot,detailHeight,race.time);
  if(prepare){lastShadow=-Infinity;return;}
  const mainStart=cameraDebug?performance.now():0;
  if(racingLine){if(racingLineMode!=='off')racingLine.update(race.cars[racingLineSeat] as any,racingLineMode,race.control?.wetness??0);else racingLine.mesh.visible=false;}
  if(highQuality){
   if(localWater>=.075){
    const d=mode==='pits'&&featured?pitBox(track,featured.entry.constructorId):c.distance;
    const forward=tangentAt(d,carTangent),grade=(circuit.heightAt(d+3)-circuit.heightAt(d-3))/6;
    puddleNormal.set(-forward.x*grade,1,-forward.z*grade).normalize();
   }
   circuit.puddles.update(renderer,scene,camera,p,now,localWater,cameraCut,puddleNormal,()=>{
    // A 512 px projection is softened further by the road normal and water.
    circuit.viewDetail(camera,.47,.78,384,true);
   });
   if(wetView)circuit.viewDetail(detailView,1,1,pixels,true);
  }else circuit.puddles.visible.value=0;
  panStep.value.set(0,0);panSubject=focus;
  panSpeed=composer&&!reducedMotion.matches&&(mode==='side'||mode==='trackside')?Math.max(0,c.speed-14):0;
  beauty.scene=scene;
  if(bloom)bloom.strength=night?.265:.068;
  exposeMotion=!!optics&&playerCam&&!reducedMotion.matches&&c.speed>32;
  optics?.(standaloneTier,localWater,rainfall,exposeMotion?c.speed:0,reducedMotion.matches?0:race.time);
  const rival=cars[focus==='a'?'b':'a'].root,rivalVisible=rival.visible;
  if(!highQuality&&rivalVisible){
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
     const {cascades,size,range}=standaloneShadowQuality(eventFeed?4:standaloneTier,mode,onboard);
     if(standaloneSunShadow){
      standaloneSunShadow.cascades=cascades;
      // Keep both atlas tiles allocated across cuts. The inactive tile costs
      // no draw and avoids replacing a texture still in use by the driver.
      standaloneSunShadow.camera.far=range;
      standaloneSunShadow.mapSize.setScalar(size);
     }else sun.shadow.mapSize.setScalar(eventFeed?512:[2048,1536,1024,768,512][standaloneTier]);
    }
    sun.shadow.autoUpdate=refreshSun;
    if(spot)spot.shadow.needsUpdate=refreshSpot;
    renderer.shadowMap.autoUpdate=refreshSun||refreshSpot;
    try{composer!.render();}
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
  const scale=Math.min(renderer.getPixelRatio()*.5,768/Math.max(1,width),432/Math.max(1,height));
  bloom?.setSize(2*Math.max(1,Math.round(width*scale)),2*Math.max(1,Math.round(height*scale)));
 }
 function sizeScene(){
  if(disposed)return;
  const w=container.clientWidth,h=container.clientHeight;
  hasSize=w>0&&h>0;
  if(!hasSize||(w===lastWidth&&h===lastHeight))return;
  lastWidth=w;lastHeight=h;stillFrame=undefined;
  if(!embedded){
   const ratio=renderRatio();
   if(ratio!==renderer.getPixelRatio()){renderer.setPixelRatio(ratio);composer?.setPixelRatio(ratio);}
  }
  renderer.setSize(w,h,false);composer?.setSize(w,h);sizeBloom(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();
 }
 const resize=new ResizeObserver(sizeScene);resize.observe(container);sizeScene();
 return {render,canvas,get activeCamera(){return activeMode;},get selectedCamera(){return selectedMode;},get pitVisit(){return pitVisit;},get audioPose(){
  const right=camera.matrixWorld.elements;
  return {position:camera.position,right:{x:right[0],y:right[1],z:right[2]}};
 },audioElevation:(distance:number)=>circuit.heightAt(distance),get ready(){return presentationReady;},get contextLost(){return contextLost||gl.isContextLost();},get startupError(){return warmupError??cars.a.error??cars.b.error??circuit.error??(!embedded?(crew?.error??field.error):undefined)??(contextLost||gl.isContextLost()?'WebGL context lost':null);},setMode:(next:CameraMode,subject?:'a'|'b')=>{
  pitSeat=next==='pits'?subject:undefined;
  selectedMode=circuitCamera(next,track.id);stillFrame=undefined;
  if(selectedMode!=='showroom'){releaseOrbit();turntable.pauseClock();}
  director.reset();aerial.reset();cable.reset();side.reset();chase.reset();
  cars[studioSeat].setFinish(selectedMode==='showroom'?finish:'colour');
 },setStudioSeat:(seat:'a'|'b')=>{
  if(seat===studioSeat)return;
  const previousCar=cars[studioSeat];
  if(previousCar.root.parent!==scene)scene.add(previousCar.root);
  previousCar.setFinish('colour');
  studioSeat=seat;
  cars[seat].setFinish(selectedMode==='showroom'?finish:'colour');
 },setFinish:(next:Finish)=>{finish=next;if(selectedMode==='showroom')cars[studioSeat].setFinish(next);studio?.setStageFinish(next);},setTurntable:(on:boolean)=>{turntable.setRunning(on);},setLookBack:(on:boolean)=>{lookBack=on;},setHideCar:(team:'a'|'b'|null)=>{hiddenCar=team;if(!team){cars.a.root.visible=true;cars.b.root.visible=true;}},setRacingLine:(m:RacingLineMode,seat:'a'|'b'='a')=>{racingLineMode=m;racingLineSeat=seat;if(m!=='off'&&!racingLine){racingLine=createRacingLine(track,circuit.heightAt);scene.add(racingLine.mesh);}if(racingLine&&m==='off')racingLine.mesh.visible=false;},get label(){return cameraLabel;},get info(){return {...renderer.info.render,...(cameraDebug?{mirrorMs,mainMs,flypastSeconds:redArrows?.flightSeconds,britishProgramme:circuit.britishShow?.programme,bulldogGaze:circuit.britishShow?.gaze,reflectionWidth:circuit.puddles.width,bloomWidth:bloom?.enabled?bloom.renderTargetBright.width:0,stormSkyActive:sky.coverage.value>=.9,lensBeads:weather.beads,rainDrops:weather.drops,sprayPackets:weather.spray,cameraMode:activeMode,selectedCamera:selectedMode,cameraLabel,cameraFov:camera.fov,cameraPosition:camera.position.toArray(),cameraQuaternion:camera.quaternion.toArray(),cameraTarget:target.toArray()}:{}),sparks:sparks?.active??0,safetyCarReady:safetyPrepared,safetyCarOnTrack:safetyCar?.car.visible??false,circuit:track.id,modelsReady:presentationReady,modelError:warmupError??reflectionError??cars.a.error??cars.b.error??circuit.error??crew?.error??safetyCar?.error??field.error,finish};},dispose:()=>{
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
  paintSheet.dispose();reflections?.dispose();rearTarget?.dispose();studio?.dispose();sparks.dispose();impacts.dispose();surfaceFx.dispose();racingLine?.dispose();weather.dispose();
  composer?.passes.forEach(p=>p.dispose());composer?.dispose();environment?.dispose();pmrem.dispose();surveyDepth?.dispose();
  scene.traverse(o=>{if(o instanceof SunLight||o instanceof T.DirectionalLight||o instanceof T.PointLight||o instanceof T.SpotLight)o.shadow.dispose();});
  new MeshResources().collect(scene).dispose();
  stormSky?.dispose();stormEnvironment?.dispose();
  stormSky=stormEnvironment=environment=rearTarget=undefined;
  scene.background=null;scene.environment=null;scene.clear();reflectionHDR=undefined;
  container.classList.remove('visor-edge');
  releaseShadowMaterials();
  renderer.dispose();
  if(!gl.isContextLost())renderer.forceContextLoss();
  element.remove();loading.remove();
 }};
}
