import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {batchCircuit,batchDistantInstances} from './embedded-batches';
import {MeshResources} from './mesh-resources';
import {pavementTexture} from './pavement-texture';
import {plantWoodland} from './woodland';
import {kerbContacts,kerbFinish,mapStreetKerbs} from './kerb';
import {impactFinish,printedPanel,unwrapImpactFaces} from './trackside-finish';
import {constructors} from './grid';
import {pitBox,type Constructor} from './pit-service';
import {wetRoad} from './wet-road';
import {circuitSignals} from './circuit-signals';
import {createArdennesShow} from './ardennes-show';
import {createBritishShow} from './british-show';
import fanURL from './assets/circuits/fans.glb.gz?url';
import spaMcp from './assets/circuits/spa-francorchamps-mcp.glb.gz?url';
import spaURL from './assets/circuits/spa-francorchamps.glb.gz?url';
import spaLight from './assets/circuits/spa-francorchamps-canopy-light.png?url';
import britishMcp from './assets/circuits/silverstone-mcp.glb.gz?url';
import britishURL from './assets/circuits/silverstone.glb.gz?url';
import britishLight from './assets/circuits/silverstone-canopy-light.png?url';
import rakedURL from './assets/circuits/raked-normal.jpg?url';
import waterURL from './assets/circuits/water-normal.jpg?url';
import * as T from 'three';
import {createSphereShow} from './sphere-show';
import {tracksideMotion} from './trackside-motion';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import decoderJS from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url&inline';
import decoderWasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url&inline';
import {embeddedGLB,gzipBytes,modelLoader} from './embedded-glb';
import monzaMcp from './assets/circuits/monza-mcp.glb.gz?url';
import vegasMcp from './assets/circuits/las-vegas-mcp.glb.gz?url';
import monzaURL from './assets/circuits/monza.glb.gz?url';
import vegasURL from './assets/circuits/las-vegas.glb.gz?url';
import {circuitHeight,spaSurvey,britishSurvey,vegasSurvey,monzaSurvey} from './elevation';
import canopyLightURL from './assets/circuits/monza-canopy-light.png?url';
import gritURL from './assets/circuits/paint-grit.jpg?url';
import litterURL from './assets/circuits/woodland-litter.jpg?url';
import limestoneURL from './assets/circuits/limestone.jpg?url';
import asphaltNormal from './assets/asphalt-normal.webp?url';
import type {CircuitId,Track} from './track';
// Layer 3 parks source tiles while the distant-instance batch draws them.
export const understoreyLayer=4;
const venueFiles={
 'spa-francorchamps':{web:spaURL,mcp:spaMcp,canopy:spaLight,bounds:spaSurvey.canopyBounds,hub:null,radius:0},
 monza:{web:monzaURL,mcp:monzaMcp,canopy:canopyLightURL,bounds:[-128,-1536,1536,2560],hub:null,radius:0},
 'las-vegas':{web:vegasURL,mcp:vegasMcp,canopy:null,bounds:null,hub:vegasSurvey.rollerCenter,radius:70},
 silverstone:{web:britishURL,mcp:britishMcp,canopy:britishLight,bounds:britishSurvey.canopyBounds,hub:britishSurvey.rollerCenter,radius:britishSurvey.rollerRadius}
};
// Transfer the selected venue to its first scene. An abandoned invitation
// releases the parsed buffers and decoded bitmaps even if parsing is in flight.
type PreparedCircuit={circuit:CircuitId;controller:AbortController;loaded:ReturnType<typeof embeddedGLB>;timer:number};
let prepared:PreparedCircuit|undefined;
export function cancelPreparedCircuit(){
 const entry=prepared;if(!entry)return;
 prepared=undefined;clearTimeout(entry.timer);entry.controller.abort();
 void entry.loaded.then(asset=>new MeshResources().collect(asset.scene).dispose(),()=>{});
}
export function prepareRaceCircuit(circuit:CircuitId){
 if(prepared?.circuit===circuit)return;
 cancelPreparedCircuit();
 const controller=new AbortController(),loaded=embeddedGLB(venueFiles[circuit].mcp,true,controller.signal);
 const entry={circuit,controller,loaded,timer:window.setTimeout(cancelPreparedCircuit,10000)};
 prepared=entry;void loaded.catch(()=>{if(prepared===entry)cancelPreparedCircuit();});
}
function takeCircuit(circuit:CircuitId,signal:AbortSignal){
 const entry=prepared;
 if(!entry||entry.circuit!==circuit){cancelPreparedCircuit();return embeddedGLB(venueFiles[circuit].mcp,true,signal);}
 prepared=undefined;clearTimeout(entry.timer);
 const abort=()=>entry.controller.abort();
 signal.addEventListener('abort',abort,{once:true});
 return entry.loaded.finally(()=>signal.removeEventListener('abort',abort));
}
/** Reflect the actual resort and jets on the surface of the Blender lake. */
function lakeReflection(bounds:T.Box3,cadence:()=>number){
 const size=bounds.getSize(new T.Vector3()),centre=bounds.getCenter(new T.Vector3());
 const water=new Reflector(new T.CircleGeometry(1,96),{textureWidth:import.meta.env.MCP_APP==='true'?320:512,textureHeight:import.meta.env.MCP_APP==='true'?240:384,clipBias:.002,multisample:0});
 water.position.set(centre.x,centre.y+.018,centre.z);water.rotation.x=-Math.PI/2;water.scale.set(size.x/2,size.z/2,1);
 const reflected=water.getRenderTarget().texture;reflected.generateMipmaps=true;reflected.minFilter=T.LinearMipmapLinearFilter;
 const m=water.material as T.ShaderMaterial;m.transparent=true;m.depthWrite=false;
 m.uniforms.waterTime={value:0};
 m.vertexShader='varying vec2 pond;\n'+m.vertexShader.replace('vUv = textureMatrix','pond=position.xy; vUv = textureMatrix');
 m.fragmentShader='uniform float waterTime; varying vec2 pond;\n'+m.fragmentShader
  .replace('vec4 base = texture2DProj( tDiffuse, vUv );',`vec4 projected=vUv;
   vec2 ripple=vec2(sin(pond.y*215.+waterTime*1.8)+.45*sin(pond.x*63.+pond.y*107.),
                    sin(pond.x*142.-pond.y*91.-waterTime*.9));
   projected.xy+=ripple*vec2(.0016,.0028)*projected.w;
   vec4 base=textureLod(tDiffuse,projected.xy/projected.w,1.05+.6*length(pond));`)
  .replace('gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );',
    `float r=length(pond*vec2(95.,135./1.4));
    float jets=exp(-.19*abs(r-35.))+exp(-.21*abs(r-65.));
    float glint=smoothstep(.5,1.28,ripple.x+.35*ripple.y);
    gl_FragColor=vec4(base.rgb*vec3(.58,.66,.72)+vec3(.002,.007,.009)+jets*(.04+.45*glint)*vec3(.92,.67,.34),.69);`);
 // Refresh only when visible from a main camera. The depth-correct projected
 // reflection is reused by intervening frames and distant environment probes.
 const reflect=water.onBeforeRender;let last=-Infinity;
 water.onBeforeRender=function(renderer,scene,camera,...rest){
  if(camera.name!=='Race camera'||camera.position.distanceTo(centre)>900||camera.parent instanceof T.CubeCamera)return;
  const now=performance.now();if(now-last<cadence())return;last=now;
  reflect.call(this,renderer,scene,camera,...rest);
 };
 return water;
}
/** All geometry is authored/exported by Blender. This loader only configures PBR and culling. */
export function loadCircuit(scene:T.Scene,track:Track,pmrem:T.PMREMGenerator,anisotropy:number,surfaceWater={value:0},multiDraw=false,printAnisotropy=anisotropy,batchCrowds=false,planarRoad=false){
 const embedded=import.meta.env.MCP_APP==='true';
 const silverstone=track.id==='silverstone';
 const compactDaylight=!embedded&&batchCrowds&&!track.night;
 let ready=false,error:string|undefined,disposed=false;
 const loadingAssets=new AbortController();
 const heightAt=(d:number)=>circuitHeight(track.id,d);
 const people=tracksideMotion(!!track.night,track.id,track.id==='silverstone'?britishSurvey.fanZones:track.id==='monza'?monzaSurvey.fanZones:track.id==='spa-francorchamps'?spaSurvey.fanZones:[]);
 const sp=track.project(-115.1621,36.1207),spherePosition=new T.Vector3(sp.x,32.9184,sp.z);
 let sphereShow:ReturnType<typeof createSphereShow>|undefined;
 const normal=new T.TextureLoader().load(asphaltNormal);normal.colorSpace=T.NoColorSpace;normal.flipY=false;normal.wrapS=normal.wrapT=T.RepeatWrapping;normal.anisotropy=anisotropy;
 const tile=(url:string,colourSpace:T.ColorSpace)=>{
  const map=new T.TextureLoader().load(url);map.colorSpace=colourSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=anisotropy;return map;
 };
 const grit=track.night&&embedded?null:tile(gritURL,T.NoColorSpace);
 const pavementMap=embedded?null:pavementTexture(anisotropy);
 const litter=track.id==='monza'?tile(litterURL,T.SRGBColorSpace):null;
 const limestone=track.night?tile(limestoneURL,T.SRGBColorSpace):null;
 const venue=venueFiles[track.id];
 const canopyLight=venue.canopy?new T.TextureLoader().load(venue.canopy):null;
 const bounds=new T.Vector4().fromArray(venue.bounds??[0,0,1,1]);
 const radarCentre=new T.Vector3();
 const chaletFloor=spaSurvey.chaletFloor;
 const britanniaCentre=new T.Vector3().fromArray(britishSurvey.britanniaCenter);
 const spa=track.id==='spa-francorchamps',sectorWater={value:new T.Vector3()};
 let ardennesShow:ReturnType<typeof createArdennesShow>|undefined;
 let britishShow:ReturnType<typeof createBritishShow>|undefined;
 if(canopyLight){canopyLight.flipY=false;canopyLight.colorSpace=T.NoColorSpace;}
 const shadowPatch={value:new T.Vector3()},puddles=wetRoad(),signals=circuitSignals(scene,track,heightAt),animation={value:0};
 const terrainNormal=new T.TextureLoader().load(track.night?waterURL:rakedURL);
 terrainNormal.wrapS=terrainNormal.wrapT=T.RepeatWrapping;terrainNormal.anisotropy=anisotropy;
 // Radiance seen from just inside a pit bay. Its aperture faces the lane,
 // with the fascia above it and dark workshop walls on three sides.
 const bayPixels=new Uint8Array(64*32*4);
 for(let y=0;y<32;y++)for(let x=0;x<64;x++){
  const elevation=(y+.5)/32-.5,azimuth=(x+.5)/64*2*Math.PI-Math.PI;
  const opening=Math.cos(azimuth)>.26&&elevation>-.16&&elevation<.21;
  const fascia=opening&&elevation>.14;
  const strip=elevation>.245&&elevation<.32&&Math.abs(Math.sin(azimuth*2.))<.32;
  const jamb=opening&&Math.abs(Math.sin(azimuth*7.))<.12;
  const level=strip?228:jamb?61:opening?201:32+24*Math.max(0,elevation);
  const i=(y*64+x)*4;
  bayPixels[i]=fascia?170:level;bayPixels[i+1]=fascia?54:level;bayPixels[i+2]=fascia?49:level+(opening?13:5);bayPixels[i+3]=255;
 }
 const bayProbe=new T.DataTexture(bayPixels,64,32);bayProbe.colorSpace=T.SRGBColorSpace;
 bayProbe.mapping=T.EquirectangularReflectionMapping;bayProbe.magFilter=bayProbe.minFilter=T.LinearFilter;bayProbe.needsUpdate=true;
 let garageEnvironment:T.WebGLRenderTarget|undefined;
 const garageMaterials=new Set<T.MeshStandardMaterial>();
 const data=new Uint8Array(1024*4);
 for(let i=0;i<1024;i++){
  const d=track.LENGTH*i/1024;data[4*i]=Math.round((track.racingLineOffset(d)+16)*255/32);
  data[4*i+1]=255*Math.max(0,...track.CORNERS.map(c=>1-track.wrap(c.d-d)/Math.max(35,165-c.speed)));data[4*i+3]=255;
  if(silverstone){
   // Bake the drainage boundary on either side of the crown into the course lookup.
   const phase=i*2*Math.PI/1024,edge=track.trackHalfWidth(d);
   data[4*i+2]=Math.round((edge-2.15+.39*Math.sin(phase*17)+.27*Math.cos(phase*41))*255/8);
   data[4*i+3]=Math.round((edge-2.30+.45*Math.cos(phase*13)+.25*Math.sin(phase*37))*255/8);
  }
 }
 const lineMap=new T.DataTexture(data,1024,1);lineMap.wrapS=T.RepeatWrapping;lineMap.minFilter=lineMap.magFilter=T.LinearFilter;lineMap.needsUpdate=true;
 const waterUniform=spa?'uniform vec3 sectorWater;':'uniform float surfaceWater;';
 const localFilm=spa?`float station=mod(3.-stationMetres,${track.LENGTH.toFixed(3)});
  float surfaceWater=station<${track.SECTORS[1].toFixed(3)}?sectorWater.x:
   station<${track.SECTORS[2].toFixed(3)}?sectorWater.y:sectorWater.z;`:'';
 const courseStation=silverstone||spa?`(3.-stationMetres)/${track.LENGTH.toFixed(3)}+.5/1024.`:`-stationMetres/${track.LENGTH.toFixed(3)}`;
 const silverstoneFilm=`
  float film=0.,edgeWater=0.;
  if(surfaceWater>0.){
   float crownEdge=mix(course.b,course.a,step(0.,lateralMetres))*8.;
   edgeWater=smoothstep(crownEdge-.75,crownEdge+1.1,abs(lateralMetres));
   float dryingLine=1.-smoothstep(.45,1.85,lineDistance);
   film=min(1.,surfaceWater*mix(.68,1.18,edgeWater)*(1.-dryingLine*mix(.78,.56,surfaceWater)));
   diffuseColor.rgb*=1.-.57*film;
   roughnessFactor=mix(roughnessFactor,.15,clamp(film*1.19,0.,1.));
  }
 `;
 let reflectionMs=embedded?50:batchCrowds?80:33.33;
 let circuitRoot:T.Group|undefined;
 let sourceResources:MeshResources|undefined;
 const mirrorObjects:T.Mesh[]=[];
 const metalPairs=new Map<string,{near?:T.Mesh;far?:T.Mesh;distant:boolean;errorMetres?:number}>();
 const mirrorSurface=/^(Asphalt|RepairCourse|White|Red|Concrete|Armco|Grass|CityGround|UpperRibbon|Sphere)$/;
 let batches:T.BatchedMesh[]=[];
 let distantInstances:ReturnType<typeof batchDistantInstances>|undefined;
 const wetMaterials:{material:T.MeshStandardMaterial;dry:number}[]=[];let lastWet=-1;
 const lakeBounds=new T.Box3();let reflection:Reflector|undefined;
 const distant:T.Mesh[]=[],casters:T.Mesh[]=[],highCasters:T.Mesh[]=[];
 let receivers:T.Mesh[]=[];
 type SurveyRange={mesh:T.Mesh;center:T.Vector3;radius:number;caster:boolean;highCaster:boolean;receiver:boolean;distant:boolean};
 const surveyRanges:SurveyRange[]=[];
 const detailProps:{mesh:T.InstancedMesh;stations:readonly {matrix:T.Matrix4}[];colors:T.Color[]|null;bounds:T.Sphere[];indices:Int32Array;range:number}[]=[];
 const lastPropCamera=new T.Vector3(Infinity,0,0);

 const circuitLods:T.LOD[]=[],otherLods:T.LOD[]=[];
 const crowdCells=new Map<string,{group:T.Group;bounds:T.Sphere;lods:T.LOD[]}>();
 const visibleLods:T.LOD[]=[];
 const crowdFrustum=new T.Frustum(),crowdProjection=new T.Matrix4(),cellBounds=new T.Sphere();
 const previousAim=new T.Quaternion();let previousFov=-1,previousAspect=-1;
 let manualDetail=false;
 const previousCullCamera=new T.Vector3(Infinity,0,0),previousFocus=new T.Vector3();
 let previousExtent=-1,previousBalanced=false,previousHigh=false,cullRevision=0;
 const previousEye=new T.Vector3(Infinity,0,0);
 let previousCamera:T.PerspectiveCamera|null=null,previousDetail=-1,previousRange=-1,previousCrowdLimit=-1,detailRevision=-1;
 const draco=import.meta.env.MCP_APP==='true'?null:new DRACOLoader().setDecoderPath({js:decoderJS,wasm:decoderWasm}).setWorkerLimit(2);
 const source=embedded?takeCircuit(track.id,loadingAssets.signal):gzipBytes(venue.web,loadingAssets.signal).then(bytes=>{
  loadingAssets.signal.throwIfAborted();
  return modelLoader().setDRACOLoader(draco!).parseAsync(bytes,'');
 });
 function disposeCircuitRoot(){
  if(!circuitRoot)return;
  circuitRoot.removeFromParent();
  const assets=(sourceResources??new MeshResources()).collect(circuitRoot);
  for(const batch of batches){assets.geometries.delete(batch.geometry);batch.dispose();}
  for(const texture of [lineMap,terrainNormal,normal,grit,pavementMap,litter,limestone,canopyLight,...signals.textures])if(texture)assets.textures.delete(texture);
  assets.dispose();circuitRoot.clear();circuitRoot=undefined;sourceResources=undefined;
  batches=[];distantInstances=undefined;britishShow=undefined;sphereShow=undefined;
  distant.length=casters.length=highCasters.length=receivers.length=detailProps.length=surveyRanges.length=0;
  circuitLods.length=otherLods.length=visibleLods.length=wetMaterials.length=mirrorObjects.length=0;
  crowdCells.clear();metalPairs.clear();previousCamera=null;
 }
 function updateProps(eye:T.Vector3,frustum?:T.Frustum){
  for(const {mesh,stations,colors,bounds,indices,range} of detailProps){
   let count=0,firstChanged=Infinity;
   for(let i=0;i<stations.length;i++){
    const sphere=bounds[i];
    if(sphere.center.distanceToSquared(eye)>(range+sphere.radius)**2)continue;
    if(frustum){
     // The manual survey update reuses its frustum between small camera
     // movements. Include that angular and positional guard at the screen edge.
     cellBounds.copy(sphere);cellBounds.radius+=.5+.01*Math.sqrt(sphere.center.distanceToSquared(eye));
     if(!frustum.intersectsSphere(cellBounds))continue;
    }
    if(indices[count]!==i){
     indices[count]=i;firstChanged=Math.min(firstChanged,count);
     mesh.setMatrixAt(count,stations[i].matrix);
     if(colors)mesh.setColorAt(count,colors[i]);
    }
    count++;
   }
   mesh.visible=count>0;mesh.count=count;
   if(firstChanged<count){
    mesh.instanceMatrix.addUpdateRange(firstChanged*16,(count-firstChanged)*16);mesh.instanceMatrix.needsUpdate=true;
    if(mesh.instanceColor){
     mesh.instanceColor.addUpdateRange(firstChanged*3,(count-firstChanged)*3);mesh.instanceColor.needsUpdate=true;
    }
   }
  }
 }
 const geometryReduction=compactDaylight?import('./distant-geometry').then(async m=>({reduce:await m.distanceGeometry(),sections:m.surveySections})).catch(()=>undefined):undefined;
 // All four venues share the same twelve close castings and artwork UVs.
 // The circuit's own poses remain usable if the optional detail asset is unavailable.
 const closeCrowd=embedded?undefined:gzipBytes(fanURL,loadingAssets.signal)
  .then(bytes=>modelLoader().parseAsync(bytes,'')).catch(()=>undefined);
 const loaded=Promise.all([source,geometryReduction,closeCrowd]).then(([gltf,reduction,crowd])=>{
  const reduceGeometry=reduction?.reduce;
  const original=new MeshResources().collect(gltf.scene);
  const fanPoses=new Map<string,T.BufferGeometry>();
  if(crowd){
   original.collect(crowd.scene);
   crowd.scene.traverse(o=>{
    if(o instanceof T.Mesh)fanPoses.set('LOD_GrandstandPose'+o.name.slice(-2),o.geometry);
   });
  }
  if(disposed){original.dispose();return;}
  sourceResources=original;
  circuitRoot=gltf.scene;
  // Partition Blender EXT_mesh_gpu_instancing by spatial tile for culling and shadows.
  gltf.scene.updateMatrixWorld(true);
  const joints=!embedded&&unwrapImpactFaces(gltf.scene);
  const woodland=new T.Group();
  if(!embedded&&!track.night)plantWoodland(gltf.scene,track,woodland);
  if(reduceGeometry){
   const metal:T.Mesh[]=[];
   gltf.scene.traverse(o=>{
    if(o instanceof T.Mesh&&!(o instanceof T.InstancedMesh)&&!Array.isArray(o.material)&&
     /^(Steel|Armco)$/.test(o.material.name)&&!/^Metal(Near|Far)_|^Instance_/.test(o.name))metal.push(o);
   });
   for(const source of metal){
    const scale=source.matrixWorld.getMaxScaleOnAxis();
    const sections=reduction!.sections(source.geometry,64/scale);
    const parent=source.parent!;
    for(const geometry of sections){
     const near=geometry===source.geometry?source:new T.Mesh(geometry,source.material);
     if(near!==source){
      near.name=source.name;near.matrix.copy(source.matrix);near.matrixAutoUpdate=false;
      parent.add(near);near.updateMatrixWorld(true);original.geometries.add(geometry);
     }
     const coarse=reduceGeometry(geometry,.085/scale,sections.length>1);
     if(!coarse)continue;
     const far=new T.Mesh(coarse.geometry,near.material);far.name='Distant '+near.name;
     far.matrix.copy(near.matrix);far.matrixAutoUpdate=false;
     parent.add(far);far.updateMatrixWorld(true);original.geometries.add(coarse.geometry);
     metalPairs.set(near.uuid,{near,far,distant:false,errorMetres:coarse.absoluteError*scale});
    }
    if(sections.length>1)source.removeFromParent();
   }
  }
  const drySurfaces=new Set<T.MeshStandardMaterial>();
  const farCrowns=new Map<string,T.BufferGeometry>(),lodSources:T.Mesh[]=[];
  gltf.scene.traverse(o=>{
   if(!(o instanceof T.Mesh)||!(o.name.startsWith('LOD_Canopy')||o.name.startsWith('LOD_DistantCanopy')||o.name==='LOD_PitWallEngineer'||o.name==='LOD_DistantPitWallEngineer'||o.name.startsWith('LOD_DistantGarageUniform')||o.name.startsWith('LOD_DistantStandFinish')||o.name.startsWith('LOD_StandFinish')||o.name.startsWith('LOD_Grandstand')||o.name.startsWith('LOD_Staff')||/^LOD_(TecPro|MarshalPost|Motorhome)/.test(o.name)))return;
   const geometry=o.geometry.clone(),position=geometry.getAttribute('position');original.geometries.add(geometry);
   if(position.normalized){
    // Apply the MCP export's placement in metres without clipping it back to [-1,1].
    const floats=new T.Float32BufferAttribute(new Float32Array(position.count*3),3);
    for(let i=0;i<position.count;i++)floats.setXYZ(i,position.getX(i),position.getY(i),position.getZ(i));
    geometry.setAttribute('position',floats);
   }
   const key=/^LOD_(Canopy|StandFinish)/.test(o.name)?(o.material as T.Material).name:o.name;
   geometry.applyMatrix4(o.matrixWorld);
   // The horizon level starts beyond the individual-seat transition. A four
   // centimetre tolerance retains the seat colours, rails and roof outline.
   const horizon=key.startsWith('LOD_DistantStandFinish')?reduceGeometry?.(geometry,.04)?.geometry:undefined;
   if(horizon)original.geometries.add(horizon);
   farCrowns.set(key,horizon??geometry);lodSources.push(o);
  });
  lodSources.forEach(o=>{o.removeFromParent();});
  function spectatorLevel(mesh:T.Mesh){
   const index=gltf.parser.associations.get(mesh)?.nodes;
   const node=index===undefined?undefined:gltf.parser.json.nodes[index];
   const pose=node&&/^Grandstand pose (\d+)/.exec(gltf.parser.json.meshes[node.mesh].name);
   return pose?'LOD_GrandstandPose'+pose[1]:'';
  }
  const serviceLevels=new Map<T.BufferGeometry,string>(),garageLevels=new Map<T.BufferGeometry,string>();
  const buckets=new Map<string,{mesh:T.Mesh;matrix:T.Matrix4}[]>(),sources:T.Mesh[]=[];
  gltf.scene.traverse(o=>{if(o instanceof T.Mesh&&(o instanceof T.InstancedMesh||o.name.startsWith('Instance_'))){sources.push(o);const count=o instanceof T.InstancedMesh?o.count:1;
   const name=(o.material as T.Material).name,tile=name==='Spectator0'?24:name==='GarageUniform'||name==='PitCrewUniform'||name==='PitWallEngineer'?56:name.startsWith('StandFinish')?27:name==='Bracken'?36:180;
   if(name==='ServiceFinishes'||name==='GarageUniform'){
    // EXT_mesh_gpu_instancing names the node after its Blender parent.
    // The glTF mesh definition retains the authored casting name.
    const node=gltf.parser.associations.get(o)?.nodes;
    const mesh=node===undefined?undefined:gltf.parser.json.nodes[node]?.mesh;
    const casting=mesh===undefined?'':gltf.parser.json.meshes[mesh].name.split('.')[0];
    const level='LOD_'+casting;
    if(name==='GarageUniform')garageLevels.set(o.geometry,'LOD_StaffGarageUniform'+(casting==='Garage headset'?'Headset':''));
    else if(farCrowns.has(level))serviceLevels.set(o.geometry,level);
   }
   const singleBatch=/^(SpareNoseRack|TyreBlanketRack|ConsoleFittings|BenchTrim|ServiceGlass|Photographer|GrandstandFlag|SafetyBoard)$/.test(name);
   // The distant mesh follows this exact pose, including its hands and knees.
   const sharedLevel=name==='Spectator0'?spectatorLevel(o):name==='PitWallEngineer'?'LOD_PitWallEngineer':'';
   const geometryKey=farCrowns.has(sharedLevel)?sharedLevel:o.geometry.uuid;
   const prefix=geometryKey+':'+(o.material as T.Material).uuid+':';
   for(let i=0;i<count;i++){
    const matrix=new T.Matrix4();
    if(o instanceof T.InstancedMesh)o.getMatrixAt(i,matrix);
    matrix.premultiply(o.matrixWorld);
    const x=matrix.elements[12],z=matrix.elements[14];
    const key=singleBatch?prefix:prefix+Math.floor(x/tile)+':'+Math.floor(z/tile);
    let group=buckets.get(key);
    if(!group){group=[];buckets.set(key,group);}
    group.push({mesh:o,matrix});
   }
  }});
  for(const o of sources){let parent=o.parent;o.removeFromParent();while(parent&&parent!==gltf.scene&&parent.children.length===0){const next=parent.parent;parent.removeFromParent();parent=next;}}
  const garages=(Object.keys(constructors) as Constructor[]).map(team=>({
   position:track.pointAt(pitBox(track,team),26.3*track.PIT_SIDE),color:new T.Color(constructors[team][0]),
  }));
  const serviceNavy=new T.Color(.031,.09,.14);
  function garageColor(matrix:T.Matrix4){
   const x=matrix.elements[12],z=matrix.elements[14];
   let nearest=garages[0],best=Infinity;
   for(const garage of garages){
    const distance=(garage.position.x-x)**2+(garage.position.z-z)**2;
    if(distance<best){nearest=garage;best=distance;}
   }
   return best>22*22?serviceNavy:nearest.color;
  }
  for(const objects of buckets.values()){
   const first=objects[0].mesh,materialName=(first.material as T.Material).name,spectator=materialName==='Spectator0';
   const staff=materialName.endsWith('Uniform'),engineer=materialName==='PitWallEngineer';
   const service=serviceLevels.get(first.geometry);
   const key=service??garageLevels.get(first.geometry)??(staff?'LOD_Staff'+materialName:spectator?spectatorLevel(first):engineer?'LOD_PitWallEngineer':materialName);
   const farGeometry=farCrowns.get(key);
   if(farGeometry){
    const centre=new T.Vector3();
    for(const {matrix} of objects){
     centre.x+=matrix.elements[12];centre.y+=matrix.elements[13];centre.z+=matrix.elements[14];
    }
    centre.divideScalar(objects.length);
    const offset=new T.Matrix4().makeTranslation(-centre.x,-centre.y,-centre.z);
    const far=new T.InstancedMesh(farGeometry,first.material,objects.length),lod=new T.LOD();
    const horizonGeometry=farCrowns.get(spectator?key.replace('Pose','Horizon'):staff?key.replace('LOD_Staff','LOD_Distant'):'LOD_Distant'+materialName);
    const horizon=horizonGeometry?new T.InstancedMesh(horizonGeometry,first.material,objects.length):null;
    const smallGeometry=batchCrowds&&spectator?farCrowns.get(key.replace('Pose','Small')):null;
    const small=smallGeometry?new T.InstancedMesh(smallGeometry,first.material,objects.length):null;
    const farSeatGeometry=batchCrowds&&spectator?farCrowns.get(key.replace('Pose','Far')):null;
    const farSeats=farSeatGeometry?new T.InstancedMesh(farSeatGeometry,first.material,objects.length):null;
    const distantPose=silverstone&&!embedded&&farSeats?farCrowns.get(key.replace('Pose','Distant')):undefined;
    const distantSeats=distantPose?new T.InstancedMesh(distantPose,first.material,objects.length):null;
    far.name=first.name+'_far';
    const nearLevel=new T.Group();
    const poses=new Map<T.Mesh,number[]>();
    objects.forEach((o,i)=>{
     if(materialName==='GarageUniform'||engineer){const color=garageColor(o.matrix);far.setColorAt(i,color);horizon?.setColorAt(i,color);}
     const matrix=o.matrix.premultiply(offset);
     far.setMatrixAt(i,matrix);horizon?.setMatrixAt(i,matrix);small?.setMatrixAt(i,matrix);farSeats?.setMatrixAt(i,matrix);distantSeats?.setMatrixAt(i,matrix);
     const pose=poses.get(o.mesh);
     if(pose)pose.push(i);else poses.set(o.mesh,[i]);
    });
    const tint=new T.Color();
    for(const [pose,seats] of poses){
     const near=new T.InstancedMesh(fanPoses.get(key)??pose.geometry,pose.material,seats.length);
     near.name=pose.name;
     for(let i=0;i<seats.length;i++){
      const index=seats[i];
      near.setMatrixAt(i,objects[index].matrix);
      if(far.instanceColor){far.getColorAt(index,tint);near.setColorAt(i,tint);}
     }
     near.computeBoundingSphere();nearLevel.add(near);
    }
    far.computeBoundingSphere();lod.position.copy(centre);
    lod.addLevel(nearLevel.children.length===1?nearLevel.children[0]:nearLevel,0);
    const stand=materialName.startsWith('StandFinish');
    lod.userData.stand=stand;
    lod.userData.engineer=engineer;
    lod.userData.pitStaff=engineer||materialName==='GarageUniform';
    const tileStagger=Math.sin(centre.x*.87+centre.z*.43)*9;
    const stagger=spectator?Math.sin(centre.x*.37+centre.z*.71+Number(key.slice(-2))*2.4)*12:tileStagger;
    lod.addLevel(far,service?95:staff||engineer?40:spectator?(embedded?45:75)+stagger:stand?125+stagger:100,.15);
    lod.userData.spectator=spectator;
    if(horizon){horizon.name=first.name+'_horizon';horizon.computeBoundingSphere();lod.addLevel(horizon,spectator?154+tileStagger:engineer?90:290,.12);}
    if(small){small.name=first.name+'_small';small.computeBoundingSphere();lod.addLevel(small,195+tileStagger,.12);}
    if(farSeats){farSeats.name=first.name+'_far_seats';farSeats.computeBoundingSphere();lod.addLevel(farSeats,280+tileStagger,.12);}
    if(distantSeats&&farSeatGeometry){
     // Seated fans are about a metre high. Measure each pose and its largest
     // placement so that long lenses and taller, standing fans keep their detail.
     if(!farSeatGeometry.boundingBox)farSeatGeometry.computeBoundingBox();
     const box=farSeatGeometry.boundingBox!;
     lod.userData.poseHeight=(box.max.y-box.min.y)*Math.max(...objects.map(o=>o.matrix.getMaxScaleOnAxis()));
     distantSeats.name=first.name+'_distant_seats';distantSeats.computeBoundingSphere();
     lod.addLevel(distantSeats,350+tileStagger,.12);
    }
    lod.addLevel(new T.Group(),engineer?165:staff?360:spectator?550:stand?6500:950,.1);lod.autoUpdate=!manualDetail;circuitLods.push(lod);
    if(spectator){
     const x=Math.floor(centre.x/96),z=Math.floor(centre.z/96),key=x+'/'+z;
     let cell=crowdCells.get(key);
     if(!cell){
      cell={group:new T.Group(),bounds:new T.Sphere(),lods:[]};
      crowdCells.set(key,cell);gltf.scene.add(cell.group);
     }
     cell.bounds.expandByPoint(centre);cell.lods.push(lod);cell.group.add(lod);
    }else{otherLods.push(lod);gltf.scene.add(lod);}
   }else if(silverstone&&!embedded&&batchCrowds&&objects.length>1&&
      /^(Canvas(?:Navy|Olive|Pine|Sand|Slate|Teal|Wine)|Crimson|Marigold|OxfordSlate|Portland|RoyalBlue|RAFKhaki|Glass)$/.test(materialName)&&
      !first.geometry.getAttribute('position').normalized&&objects.every(o=>o.matrix.determinant()>0)){
    // These fixed, unanimated castings already share a survey tile. A multi-draw
    // of hundreds of tiny window frames still gives Metal one range per frame.
    const parts=objects.map(({mesh,matrix})=>mesh.geometry.clone().applyMatrix4(matrix));
    const geometry=mergeGeometries(parts)!;
    const tile=new T.Mesh(geometry,first.material);tile.name=first.name;
    gltf.scene.add(tile);original.geometries.add(geometry);
    for(const part of parts)part.dispose();
   }else{
    const batch=new T.InstancedMesh(first.geometry,first.material,objects.length);batch.name=first.name;
    objects.forEach((o,i)=>{
     batch.setMatrixAt(i,o.matrix);
     if(materialName==='GrandstandFlag'&&track.night)batch.setColorAt(i,new T.Color(constructors[(Object.keys(constructors) as Constructor[])[i%11]][0]));
     if(materialName==='PitWallEngineer')batch.setColorAt(i,garageColor(o.matrix));
    });
    batch.computeBoundingSphere();gltf.scene.add(batch);
    if(materialName==='ServiceGlass'||materialName==='ConsoleFittings'||materialName==='BenchTrim'||materialName==='Photographer'||materialName.endsWith('Rack')||materialName==='GrandstandFlag'){
     const colors=batch.instanceColor?objects.map((_,i)=>{const color=new T.Color();batch.getColorAt(i,color);return color;}):null;
     if(!batch.geometry.boundingSphere)batch.geometry.computeBoundingSphere();
     const bounds=objects.map(({matrix})=>batch.geometry.boundingSphere!.clone().applyMatrix4(matrix));
     detailProps.push({mesh:batch,stations:objects,colors,bounds,indices:new Int32Array(objects.length).fill(-1),
      range:materialName==='GrandstandFlag'&&!embedded?Infinity:materialName==='Photographer'?150:105});
    }
   }
  }
  gltf.scene.updateMatrixWorld(true);
  // The authored circuit has fixed world transforms. Crowd, flags and LEDs
  // animate in shaders, and LOD changes only toggle visibility.
  gltf.scene.traverse(o=>{o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false;});
  const configured=new Set<T.Material>();
  gltf.scene.traverse(o=>{if(!(o instanceof T.Mesh))return;o.receiveShadow=false;o.castShadow=false;if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();o.userData.cullCenter=(o instanceof T.InstancedMesh?o.boundingSphere!:o.geometry.boundingSphere!).center.clone().applyMatrix4(o.matrixWorld);
   const materials=Array.isArray(o.material)?o.material:[o.material];for(const material of materials){const m=material as T.MeshStandardMaterial;
    if(!/^(FarDownland|DistantRidge|CityGround|ParkHorizon|Upper|WarmWindows|Windows|Sphere|StreetLamp)/.test(m.name)&&!((embedded||batchCrowds)&&m.name==='Spectator0'))o.receiveShadow=true;
    if(m.name.startsWith('Canopy')||m.name==='Trunk'||m.name==='Foliage')o.userData.foliageCaster=true;
    if(embedded?m.name==='Armco':['Concrete','White','Steel','Armco'].includes(m.name)||o.userData.foliageCaster)casters.push(o);
    if(import.meta.env.MCP_APP!=='true'&&/^(RoofSheet|GarageFascia|WorkshopBack|GantryCarbon|ServiceFinishes|Sponsor[0-3]|ImpactRed|ImpactIvory)$/.test(m.name))highCasters.push(o);
    // Fans already have a terminal, screen-size-aware LOD for each
    // tile. A second distance pass over each of its twelve poses is redundant.
    if(m.name==='Bracken'||m.name==='RootBark'){o.userData.understorey=true;distant.push(o);}
    if(['Fence','Crowd','Foliage','Trunk','Skin','FoldingStool'].includes(m.name)||m.name.startsWith('Seated'))distant.push(o);
    if(m.name==='Sphere'){
     const bounds=new T.Box3().setFromObject(o),centre=bounds.getCenter(new T.Vector3());
     centre.y=bounds.max.y-(bounds.max.x-bounds.min.x)*.5;
     sphereShow??=createSphereShow(centre);o.material=sphereShow.material;
    }
    if(m.name==='ArdennesRadar'){
     new T.Box3().setFromObject(o).getCenter(radarCentre);
     ardennesShow??=createArdennesShow();o.material=ardennesShow.material;
    }
    if(m.name==='BritanniaScreen'){
     britishShow??=createBritishShow(britanniaCentre,britishSurvey.britanniaBearing);o.material=britishShow.material;
    }
    if(m.name==='Water')lakeBounds.expandByObject(o);
    if(track.night&&!embedded&&/^(Red|White|Dark)$/.test(m.name))mapStreetKerbs(o.geometry,track);
    if(configured.has(m))continue;
    configured.add(m);
    m.side=/^(VegasRail|VegasStandGlass|RoofSheet|Canopy|Fence|BarrierPrint|Brake[0-9]|ParkHorizon|Marquee|GarageFascia|WorkshopBack|DistantRidge|Impact|Balustrade|Armco$)/.test(m.name)?T.DoubleSide:T.FrontSide;
    people.bind(m);signals.bind(m);
    if(silverstone&&m.name==='WorkshopBack')m.color.multiplyScalar(.81);
    if(m.name==='AccessPath'){
     m.depthWrite=false;
     const gravel=[...original.materials].find(material=>material.name==='PathGravel') as T.MeshStandardMaterial|undefined;
     if(gravel?.map){
      // The atlas controls the soft grass edge. Keep the stones in world
      // metres so the inside and outside of a bend have the same grain.
      m.color.set('#afa68f');
      m.onBeforeCompile=shader=>{
       shader.uniforms.pathGravel={value:gravel.map};
       shader.vertexShader='varying vec2 pathMetres;\n'+shader.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\npathMetres=(modelMatrix*vec4(transformed,1.)).xz;');
       shader.fragmentShader='varying vec2 pathMetres; uniform sampler2D pathGravel;\n'+shader.fragmentShader.replace('#include <map_fragment>',
        'diffuseColor.a*=texture2D(map,vMapUv).a; diffuseColor.rgb*=texture2D(pathGravel,pathMetres/2.5).rgb;');
      };
     }
    }
    if(m.name==='PitHatch'){
     m.transparent=true;m.alphaTest=0;m.depthWrite=false;
     m.polygonOffset=true;m.polygonOffsetFactor=-1;m.polygonOffsetUnits=-1;
    }
    if(track.night&&m.name==='GarageFloor')m.emissive.setRGB(.032,.034,.038);
    if(m.name==='GarageFloor'){
     m.roughness=.57;m.envMapIntensity=.83;
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 slab;\n'+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\nslab=uv;');
      shader.fragmentShader='varying vec2 slab;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
       vec2 bay=vec2(slab.x,fract(slab.y*3.));
       float noise=sin(slab.x*27.+slab.y*49.)*cos(slab.y*31.);
       float rubber=1.-smoothstep(.025,.11,abs(abs(bay.y-.5)-.12)+.016*noise);
       float oil=1.-smoothstep(.04,.31,length((bay-.5)*vec2(.83,1.3))+.05*noise);
       diffuseColor.rgb*=.91-.17*rubber-.23*oil;
       float jamb=abs(bay.y-.5)*2.;
       float recess=smoothstep(.03,.93,slab.x);
       vec2 stripOffset=vec2(slab.x-.47,bay.y-.5);
       float led=exp(-dot(stripOffset*stripOffset,vec2(16.,55.)));
       diffuseColor.rgb*=1.-.44*recess-.19*pow(jamb,4.);
       diffuseColor.rgb+=vec3(.024,.031,.041)*led;
       roughnessFactor-=.18*oil+.24*led;`);
     };
    }
    if(m.name==='GantryCarbon'){
     // The service mat uses track metres. The truss shares its material,
     // with ordinary unit UVs, so this sheen is confined to the floor.
     const box=pitBox(track,'a');
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 matMetres;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nmatMetres=vec2(uv.x,1.-uv.y)*3.;');
      shader.fragmentShader='varying vec2 matMetres;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
       float lane=step(10.,abs(matMetres.x)),along=mod(matMetres.y-${box.toFixed(3)}+14.,28.)-14.;
       float across=abs(matMetres.x)-23.;
       float led=exp(-.51*along*along-.25*across*across)*lane;
       float trackWear=abs(abs(across)-.82);
       float scuff=(1.-smoothstep(.08,.24,trackWear))*(.75+.25*sin(along*16.+across*23.));
       float grip=sin(matMetres.x*226.)*cos(along*219.)*(1.-smoothstep(.005,.018,fwidth(along)));
       diffuseColor.rgb*=1.+lane*(.06*grip-.30*scuff);
       diffuseColor.rgb+=led*vec3(.018,.022,.028);
       roughnessFactor=mix(roughnessFactor,.66-.12*scuff-.06*led,lane);`)
       .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
        metalnessFactor=mix(metalnessFactor,.04,lane);`);
     };
    }
    if(m.name.startsWith('PitExit')){
     m.side=T.DoubleSide;
     // Feather the perimeter of each authored lens using its projected normal.
     m.roughness=.53;
     m.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      float facing=abs(dot(normalize(vNormal),normalize(vViewPosition)));
      totalEmissiveRadiance*=mix(.37,1.,smoothstep(.09,.70,facing));`);};
    }
    if(['GarageInterior','GarageShutter','GarageJamb'].includes(m.name)){
     const tangent=track.tangentAt(track.PIT_STOP);
     // Filter the local probe with the scene-owned generator so its programs
     // share the same lifetime as the daylight and wet-weather environments.
     garageEnvironment??=pmrem.fromEquirectangular(bayProbe);
     garageMaterials.add(m);
     m.envMap=garageEnvironment.texture;m.envMapIntensity=track.night?1.72:1.35;m.envMapRotation.y=Math.atan2(tangent.x,tangent.z);
    }
    if(['WorkshopBack','GarageInterior','GarageShutter','GarageJamb'].includes(m.name)){
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 bayUv;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbayUv=uv;');
      if(m.name!=='WorkshopBack'){
       shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        vec2 rim=min(bayUv,1.-bayUv);
        float bevel=1.-smoothstep(.001,.018,min(rim.x,rim.y));
        float brush=.5+.31*sin(bayUv.y*251.+.72*sin(bayUv.x*19.))+.18*cos(bayUv.x*53.-bayUv.y*138.);
        float oxide=smoothstep(.70,1.,brush)*smoothstep(.72,1.,1.-bayUv.y);
        roughnessFactor=clamp(roughnessFactor+.032*(brush-.5)+.07*oxide-.14*bevel,.22,.71);
        diffuseColor.rgb*=1.+.18*bevel-.065*(1.-smoothstep(.03,.20,bayUv.y))-.03*oxide;`);
      }
      if(m.name==='GarageJamb'||m.name==='GarageShutter'){
       shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        float shoulder=.0045*smoothstep(.0,.038,min(rim.x,rim.y));
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
        vec3 du=cross(dy,normal),dv=cross(normal,dx);
        float area=dot(du,dx);
        normal=normalize(normal*max(abs(area),1e-8)-sign(area)*(du*dFdx(shoulder)+dv*dFdy(shoulder)));`);
      }
      shader.fragmentShader='varying vec2 bayUv;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
       vec2 edge=min(bayUv,1.-bayUv);
       float occlusion=.42+.58*smoothstep(.0,.17,min(edge.x,.7*edge.y));
       outgoingLight*=occlusion;
       ${track.night?'outgoingLight+=diffuseColor.rgb*vec3(.21,.23,.26)*occlusion;':''}
       #include <opaque_fragment>`);
     };
     m.customProgramCacheKey=()=>'bay-finish-'+m.name;
    }
    if(m.name==='GarageContact'){
     m.color.set('#11141a');m.transparent=true;m.depthWrite=false;m.roughness=1;
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 pad;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\npad=uv*2.-1.;');
      shader.fragmentShader='varying vec2 pad;\n'+shader.fragmentShader.replace('#include <alphamap_fragment>','#include <alphamap_fragment>\ndiffuseColor.a*=.68*(1.-smoothstep(.38,1.,length(pad)));');
     };
    }
    if(m.name.startsWith('StandFinish')||m.name==='TimingScreen'||m.name==='GrandstandFlag'||m.name==='SafetyBoard')m.side=T.DoubleSide;
    if(m.name.startsWith('BelgianFlag')||m.name.startsWith('ItalianFlag')||m.name.startsWith('Canvas')||m.name==='InteriorOak'||m.name==='PubRender')m.side=T.DoubleSide;
    if(['PaddockBanner','UnionJack','WingFascia','HeritageSign','TavernSign','BusLivery','RAFKhaki','TelephoneSign','BridgeFascia','WingClerestory','DarkEarth','WingAluminium','WingFinish','WingGlazing','GarageFinish','CrownZinc','HaloBlue','HaloCrimson','Portland','CanvasTeal','Marigold','RoyalBlue','Crimson','OxfordSlate'].includes(m.name))m.side=T.DoubleSide;
    if(['StandApron','StandPlinth','StandCheek','StandPrint','StandDrape','StandCanvas'].includes(m.name)){
     m.side=T.DoubleSide;
     if(m.name==='StandCheek'){
      m.onBeforeCompile=shader=>{
       shader.vertexShader='varying float claddingMetres;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ncladdingMetres=uv.x*3.;');
       shader.fragmentShader='varying float claddingMetres;\n'+shader.fragmentShader.replace('#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb*=1.+.14*cos(39.*claddingMetres)*(1.-smoothstep(.03,.13,fwidth(claddingMetres)));');
      };
      m.customProgramCacheKey=()=>'stand-cladding';
     }
     if(m.name==='StandPlinth')m.color.setRGB(.37,.35,.32);
     if(m.name==='StandApron'){
      m.color.setRGB(.235,.232,.215);m.normalMap=normal;m.normalScale.set(.22,.22);
      // Only the worn shoulder fades. Blend over the actual terrain so the
      // lighting, mowing stripes and woodland shadows continue across its toe.
      m.side=T.FrontSide;m.transparent=true;m.depthWrite=false;
      m.onBeforeCompile=shader=>{
       shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        #if defined(USE_MAP) && (defined(USE_COLOR) || defined(USE_COLOR_ALPHA))
         float verge=smoothstep(.15,.216,vColor.g-vColor.b);
         if(verge>0.){
          float chips=texture2D(map,vMapUv*1.7).g;
          vec3 soil=vec3(.057,.048,.032)*(.79+1.6*chips);
          diffuseColor.rgb=mix(diffuseColor.rgb,soil,verge);
          diffuseColor.a*=1.-smoothstep(.05,.93,verge+.10*clamp(chips*6.-.65,-1.,1.));
         }
        #endif`);
      };
      m.customProgramCacheKey=()=>'stand-apron-verge';
     }
    }
    if(m.name==='VegasStandGlass'){
     m.roughness=.105;m.metalness=.34;m.envMapIntensity=1.24;
    }
    if(m.name==='RoofSheet'){
     m.roughness=.48;m.metalness=.51;
    }
    if(m.name.startsWith('StandFinish')){
     // UV strip IDs select the finish within a single instanced draw. Blender
     // supplies face-projected metres and the baked directional/canopy shading.
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 standSurface;\n'+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\nstandSurface=uv;');
      shader.fragmentShader='varying vec2 standSurface;\n'+shader.fragmentShader
       .replace('#include <color_fragment>',`#include <color_fragment>
        float finishID=floor(standSurface.x/32.);
        vec2 st=vec2(mod(standSurface.x,32.)-8.,standSurface.y);
        vec2 footprint=fwidth(st);
        float resolution=1.-smoothstep(.012,.10,max(footprint.x,footprint.y));
        float rib=cos(st.x*40.)*(1.-smoothstep(.026,.11,footprint.x));
        if(finishID<.5){
         float aggregate=fract(52.9829*fract(dot(floor(st*118.),vec2(.06711,.00584))));
         float joint=1.-smoothstep(.005,.024,abs(fract(st.y/.62+.5)-.5));
         diffuseColor.rgb*=.995+.14*(aggregate-.5)*resolution-.095*joint*resolution+.024*sin(st.x*2.7+sin(st.y*4.));
        }else if(finishID<2.5){
         float lap=abs(fract(st.x*.68+.5)-.5);
         float seam=(1.-smoothstep(.004,.023+footprint.x,lap))*resolution;
         float rivet=1.-smoothstep(.012,.036+footprint.y,length(vec2(lap,fract(st.y*1.6+.5)-.5)));
         diffuseColor.rgb*=1.+(finishID>1.5?.22:.038)*rib-.27*seam+.22*rivet*resolution;
        }else if(finishID<3.5){
         float pane=floor((st.x+2.7)/1.35);
         float reveal=abs(fract((st.x+2.7)/1.35)-.5);
         float gasket=smoothstep(.475-footprint.x,.49,reveal)*resolution;
         diffuseColor.rgb=mix(diffuseColor.rgb*(.71+.14*sin(pane*17.)),vec3(.007,.009,.011),gasket);
        }`)
       .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        float sheet=step(1.5,finishID)*(1.-step(2.5,finishID));
        float relief=.004*sheet*rib;
        vec3 standDx=dFdx(-vViewPosition),standDy=dFdy(-vViewPosition);
        vec3 standU=cross(standDy,normal),standV=cross(normal,standDx);
        float standArea=dot(standDx,standU);
        normal=normalize(normal-sign(standArea)*(standU*dFdx(relief)+standV*dFdy(relief))/max(abs(standArea),1.e-8));`)
       .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=finishID<.5?.91:finishID<1.5?.48:finishID<2.5?.46+.08*sin(floor(st.x*.68)*2.7):finishID<3.5?.105:.84;`)
       .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
        metalnessFactor=finishID>.5&&finishID<2.5?.59:finishID>2.5&&finishID<3.5?.23:0.;`)
       .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
        float overhead=dot(normal,viewMatrix[1].xyz);
        float soffit=1.-smoothstep(-.84,.14,overhead);
        reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(.55,.60,.64),soffit);
        reflectedLight.indirectSpecular*=1.-.48*soffit;`);
     };
     m.customProgramCacheKey=()=>'stand-surface-metres';
    }
    if(m.name==='Bracken'){
     m.side=T.DoubleSide;m.transparent=false;m.alphaTest=.31;m.alphaToCoverage=true;m.roughness=1;
     m.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
       #ifdef USE_INSTANCING
        float fernDistance=length((modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz);
        transformed*=1.-smoothstep(74.,94.,fernDistance);
       #endif`);
     };
    }
    if(m.name==='Trunk'){
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 bark;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nbark=position;transformed.xz*=1.+.62*pow(clamp(-2.*position.y,0.,1.),8.);');
      shader.fragmentShader='varying vec3 bark;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       diffuseColor.rgb*=mix(.33,.86,smoothstep(-.5,-.06,bark.y));
       float arc=atan(bark.z,bark.x),ridge=sin(arc*21.+.94*sin(bark.y*7.+arc*2.));
       diffuseColor.rgb*=1.+.32*ridge*(1.-smoothstep(.07,.18,fwidth(arc))); `);
     };
    }
    if(m.name==='WingAluminium'){
     m.emissive.set('#444e58');m.emissiveIntensity=.13;
    }
    if(['PlazaStone','CourtyardPavers'].includes(m.name)){
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 pavingMetres;\n'+shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\npavingMetres=(modelMatrix*vec4(transformed,1.)).xz;');
      shader.fragmentShader='varying vec2 pavingMetres;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       vec2 tile=pavingMetres*vec2(1.42,2.9);tile.x+=mod(floor(tile.y),2.)*.5;
       vec2 seam=abs(fract(tile)-.5);
       float resolved=1.-smoothstep(.18,1.,max(fwidth(tile.x),fwidth(tile.y)));
       diffuseColor.rgb*=.84+resolved*(.08*sin(dot(floor(tile),vec2(17.1,63.3)))-.27*smoothstep(.44,.49,max(seam.x,seam.y)));`);
     };
    }
    if(m.name==='PathGravel'||m.name==='FairgroundAsphalt'){
     m.color.set(m.name==='PathGravel'?'#aca48e':'#838587');
     m.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvMapUv=(modelMatrix*vec4(transformed,1.)).xz/3.;');
     };
    }
    if(m.name==='RollerCabinGlazing'||m.name==='Casement'){
     m.transparent=true;m.opacity=m.name==='Casement'?.72:.58;
     m.depthWrite=false;m.envMapIntensity=1.25;
    }
    if(m.name==='ServiceFinishes'){
     // Use the baked patina to vary the lobe within a metal or paint tile.
     m.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',
       '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+.032*(1.-2.*diffuseColor.g),.09,1.);');
     };
    }
    if(m.name==='ServiceGlass'){m.side=T.DoubleSide;m.forceSinglePass=true;m.depthWrite=false;}
    if(m.name==='PalmFrond')m.side=T.DoubleSide;
    if(m.name==='Gravel'){m.normalMap=terrainNormal;m.normalScale.set(.24,.24);m.roughness=.96;m.metalness=0;}
    if(m.name==='Armco'){
     // Height is encoded in the second UV coordinate on the rolled W-beams.
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 rail;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrail=vec2(uv.x,1.-uv.y);');
      shader.fragmentShader='varying vec2 rail;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       float dirt=1.-smoothstep(.13,.74,rail.y+.043*sin(rail.x*6.28));
       float joint=1.-smoothstep(.003,.018+fwidth(rail.x),abs(fract(rail.x+.5)-.5));
       vec2 bolt=vec2(4.*(fract(rail.x+.48)-.5),mod(rail.y-.17,.155)-.0775);
       float head=1.-smoothstep(.019,.028+fwidth(rail.y),length(bolt));
       float zinc=.047*sin(rail.x*4.2+sin(rail.y*9.));
       diffuseColor.rgb*=mix(vec3(1.),vec3(.69,.65,.53),dirt)*(1.+zinc-.22*joint+.34*head);
       ${embedded?'':`float lip=1.-smoothstep(.001,.008+fwidth(rail.y),abs(length(bolt)-.032));
       float drain=exp(-17.*abs(bolt.x))*(1.-smoothstep(-.06,.02,bolt.y));
       float resolved=1.-smoothstep(.012,.068,fwidth(rail.x));
       diffuseColor.rgb*=1.-resolved*(.29*lip+.17*drain+.15*joint);
       diffuseColor.rgb*=.84+.11*smoothstep(.07,.82,rail.y);`}`);
     };
    }
    if(m.name==='Water'){m.normalMap=terrainNormal;m.normalScale.set(.23,.23);}
    if(/^(Armco|Impact|Concrete)$/.test(m.name)){m.normalMap=normal;m.normalScale.set(.12,.12);if(m.map)m.roughnessMap=m.map;}
    if(/^(Canopy|PalmFrond|BelgianFlag|ItalianFlag|UnionJack|Windsock|FlagCloth|Fountain|Roller)/.test(m.name)){
     const prior=m.onBeforeCompile,program=m.customProgramCacheKey(),name=m.name;
     m.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer);shader.uniforms.venueTime=animation;
      const hub=venue.hub??[0,0,0];
      const deform=name.startsWith('Roller')?`vec2 p=w.xy-vec2(${hub[0].toFixed(3)},${hub[1].toFixed(3)});
       vec2 spoke=${name.startsWith('RollerCabin')?`${venue.radius.toFixed(1)}*vec2(cos(floor(atan(p.y,p.x)*25./6.283185+.5)*6.283185/25.),sin(floor(atan(p.y,p.x)*25./6.283185+.5)*6.283185/25.))`:'p'};
       float a=venueTime*.006;w.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*spoke-spoke;`:
       name==='UnionJack'||name.startsWith('Windsock')?'w.x+=uv.x*.31*sin(venueTime*3.4+uv.x*7.+w.z*.21);w.y+=uv.x*.18*cos(venueTime*2.8+uv.x*8.);':
       name==='Fountain'?'w.y+=sin(uv.y*3.14159)*.16*sin(w.x*.21+venueTime*2.);':
       'w.x+=.055*sin(1.8*venueTime+.12*w.z+.28*w.y);w.z+=.034*sin(venueTime+.22*w.x+.30*w.y);';
      shader.vertexShader='uniform float venueTime;\n'+shader.vertexShader.replace('#include <project_vertex>',`
       vec4 local=vec4(transformed,1.);
       #ifdef USE_INSTANCING
        local=instanceMatrix*local;
       #endif
       vec4 w=modelMatrix*local;vec3 wp=w.xyz;${deform}
       #include <project_vertex>
       mvPosition.xyz+=mat3(viewMatrix)*(w.xyz-wp);gl_Position=projectionMatrix*mvPosition;`);
     };m.customProgramCacheKey=()=>program+'-venue-'+(name.startsWith('Canopy')?'canopy':name);
    }
    if(m.map){m.map.anisotropy=anisotropy;m.map.wrapS=m.map.wrapT=T.RepeatWrapping;}
    if(m.map&&/^(Brake\d+|BarrierPrint|StripBridge|Sign$|StandPrint|StandFinish|GarageFascia|TavernSign|InnBoard)/.test(m.name)){
     m.map.anisotropy=printAnisotropy;
     const prior=m.onBeforeCompile,key=m.customProgramCacheKey();
     m.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',T.ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )','texture2D( map, vMapUv, -.42 )'));
     };m.customProgramCacheKey=()=>key+'-printed-mips';
    }
    if(!embedded&&grit&&/^Impact(Red|Ivory)$/.test(m.name))impactFinish(m,grit,surfaceWater);
    if(!embedded&&m.map&&/^(BarrierPrint|Sponsor[0-3]|BridgeFascia|StripBridge)$/.test(m.name)){
     m.map.anisotropy=printAnisotropy;
     printedPanel(m,surfaceWater);
    }
    // The fixed marshal screens face the opposite way to the portable
    // boards sharing their canvas. Flip only this material's two samplers.
    if(m.name==='MarshalLED')m.onBeforeCompile=shader=>{
     shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\nvMapUv.x=1.-vMapUv.x;vEmissiveMapUv.x=1.-vEmissiveMapUv.x;');
    };
    if(track.night&&m.name==='Steel'){m.envMapIntensity=.92;m.roughness=.48;m.metalness=.55;}
    if(['KerbBlock','ApronStripe','White','Concrete','RunoffPaint','Red','Green','PitTarget','Armco'].includes(m.name))drySurfaces.add(m);
    if(m.name==='GarageFascia'){
     // Constructor numbers and names sit on the live bay board above this backing.
     m.map=null;m.emissiveMap=null;m.color.set('#24272a');m.emissive.set('#090a0b');
    }
    if(m.name==='Concrete'){
     m.color.set(track.night?'#aaa8a1':'#b8b8b0');m.bumpMap=m.map;m.bumpScale=.003;m.roughness=.89;m.metalness=0;m.envMapIntensity=.55;
     if(m.map&&!embedded){
      m.onBeforeCompile=shader=>{
       shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec3 pores=texture2D(map,mat2(.74,.67,-.67,.74)*vMapUv*3.8).rgb;
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuse*pores,.45);
        vec2 jointUV=abs(fract(vMapUv+.5)-.5);
        float reveal=1.-smoothstep(.001,.006+fwidth(vMapUv.x),jointUV.x);
        float resolved=1.-smoothstep(.006,.035,fwidth(vMapUv.x));
        diffuseColor.rgb*=1.-.28*reveal*resolved;`);
      };
     }
    }
    if(m.name==='Asphalt'||m.name==='RepairCourse'){
     m.color.set(m.name==='RepairCourse'?(track.night?'#62676b':'#5f6263'):(track.night?'#7f8081':'#777b7c'));m.normalMap=normal;m.normalScale.setScalar(track.night?.26:.42);
     m.roughness=m.name==='RepairCourse'?.68:track.night?.445:.88;m.metalness=.015;m.envMapIntensity=track.night?1.15:.74;
     // Physical aggregate at the original survey UV scale, plus broad,
     // non-repeating binder variation between the racing line and the verge.
     if(embedded||((silverstone||spa)&&batchCrowds&&!planarRoad)){
      // The albedo and normal tiles resolve the chip bed in the adaptive
      // framebuffer. Keep a second aggregate footprint on the pit apron.
      m.onBeforeCompile=shader=>{
       if(spa)shader.uniforms.sectorWater=sectorWater;else shader.uniforms.surfaceWater=surfaceWater;
       shader.uniforms.courseLine={value:lineMap};
       shader.vertexShader='varying vec2 roadMetres;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nroadMetres=uv*3.;');
       shader.fragmentShader='varying vec2 roadMetres;uniform sampler2D courseLine;'+waterUniform+'\n'+shader.fragmentShader
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
         float stationMetres=roadMetres.y,lateralMetres=roadMetres.x;
         ${localFilm}
        vec4 course=texture2D(courseLine,vec2(fract(${courseStation}),.5));
         float lineDistance=abs(lateralMetres-(course.r*32.-16.));
         float lateral=lineDistance-.77;
         float rubber=exp(-6.*lateral*lateral)*(.46+.62*course.g);
         ${!embedded?`float chip=texture2D(map,mat2(.82,.57,-.57,.82)*vMapUv*2.37).g;
         diffuseColor.rgb*=.66+3.4*chip;
         if(lateralMetres < -13.){
          float tracks=abs(abs(lateralMetres+18.)-.83);
          float deposit=1.-smoothstep(.09,.40,tracks);
          diffuseColor.rgb*=1.-.17*deposit;roughnessFactor-=.06*deposit;
         }`:''}
         diffuseColor.rgb*=1.-.43*rubber;
         roughnessFactor-=.135*rubber;
         ${silverstone?silverstoneFilm:`
         float pool=texture2D(map,roadMetres*vec2(.093,.037)).g;
         float film=surfaceWater*(1.-.52*rubber)*mix(.52,1.,smoothstep(.055,.145,pool));
         diffuseColor.rgb*=1.-.51*film;
         roughnessFactor=mix(roughnessFactor,.14,film);`}
        `);
       shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(surfaceWater>0.){
         float grazing=1.-saturate(dot(normal,normalize(vViewPosition)));
         outgoingLight+=reflectedLight.indirectSpecular*(film*1.1*grazing*grazing);
        }
        #include <opaque_fragment>
       `);
      };
     }else m.onBeforeCompile=shader=>{
      const planar=import.meta.env.MCP_APP!=='true';
      if(planar)Object.assign(shader.uniforms,{puddleMatrix:puddles.matrix,puddleMap:puddles.image,puddleVisible:puddles.visible,puddleTime:puddles.clock,puddleRain:puddles.rain});
      shader.uniforms.pavementMap={value:pavementMap};
      if(spa)shader.uniforms.sectorWater=sectorWater;else shader.uniforms.surfaceWater=surfaceWater;
      shader.uniforms.courseLine={value:lineMap};
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform mat4 puddleMatrix;varying vec4 puddleClip;varying vec2 pavementUV;')
       .replace('#include <begin_vertex>','#include <begin_vertex>\npavementUV=uv;puddleClip=puddleMatrix*modelMatrix*vec4(transformed,1.);');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
       varying vec4 puddleClip;uniform float puddleVisible,puddleTime,puddleRain;${waterUniform}uniform sampler2D puddleMap,courseLine;
       varying vec2 pavementUV;uniform sampler2D pavementMap;
       float pavementHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
       // Pixel coverage of a narrow joint, including oblique views.
       float pavementJoint(float d,float halfWidth,float footprint){
        float w=max(footprint,.001);
        return clamp((min(d+.5*w,halfWidth)-max(d-.5*w,-halfWidth))/w,0.,1.);
       }`).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        vec2 metres=pavementUV*3.;
        vec4 bed=texture2D(pavementMap,metres*vec2(.0625,${(Math.round(track.LENGTH/96)/track.LENGTH).toFixed(9)}));
        float binder=bed.r,grit=bed.g;
        // A rotated second footprint breaks the axial repetition of the chip bed.
        float chip=texture2D(map,mat2(.82,.57,-.57,.82)*vMapUv*2.37).g;
        diffuseColor.rgb*=.66+3.4*chip;
        float seamDistance=abs(metres.x-2.9+.058*sin(metres.y*.089)+.018*sin(metres.y*.81));
        float px=max(fwidth(metres.x),.004);
        float joint=pavementJoint(seamDistance,.020,px);
        float aged=smoothstep(.18,.57,binder);
        float resurfaced=smoothstep(.57,.64,binder+.14*(grit-.5));
        diffuseColor.rgb*=(.91+.21*binder+.26*(grit-.5)-.16*resurfaced)*(1.-joint*aged*.57);
        roughnessFactor-=joint*aged*.10;
        roughnessFactor=clamp(roughnessFactor+.09*(binder-.5)+.48*(chip-.1),.40,1.);
        // Water settles unevenly across the existing course and binder texture.
        if(metres.x< -13.){
         // Two wheel paths and the darker service-side apron follow the pit lane.
         float tracks=abs(abs(metres.x+18.)-.83);
         float deposit=(1.-smoothstep(.09,.40,tracks))*(.44+.56*binder);
         diffuseColor.rgb*=1.-.24*deposit;
         roughnessFactor-=.09*deposit;
        }
        float stationMetres=metres.y,lateralMetres=metres.x;
        ${localFilm}
        ${track.night?`// Dark fines and broken wet streaks collect below the street barriers.
        float gutter=abs(metres.x)-6.;
        float silt=smoothstep(.52,1.78,gutter+.44*(grit-.5))*(1.-smoothstep(1.93,2.4,gutter));
        diffuseColor.rgb*=1.-silt*(.26+.42*bed.a);
        roughnessFactor+=silt*.08;`:''}
        vec4 course=texture2D(courseLine,vec2(fract(${courseStation}),.5));
        float lineDistance=abs(lateralMetres-(course.r*32.-16.));
        vec2 clagUV=metres*vec2(17.,13.);
        float grain=pavementHash(floor(clagUV));
        // Irregular off-line rubber fragments, biased toward rough patches.
        vec2 scatter=fract(clagUV)-.5-.36*(fract(grain*vec2(13.,37.))-.5);
        scatter.y+=scatter.x*(grain-.8)*2.;
        float clag=(1.-smoothstep(.09,.33,length(scatter*vec2(1.,1.7))))*step(.83-.25*bed.a,grain)
          *smoothstep(2.6,5.6,lineDistance)*(1.-smoothstep(.22,1.1,max(fwidth(clagUV.x),fwidth(clagUV.y))));
        float pickup=smoothstep(2.1,4.8,lineDistance)*smoothstep(.44,.82,bed.a+.28*(grit-.5));
        diffuseColor.rgb*=1.-.70*clag-.20*pickup;
        // The two polished paths wander within the wider rubber deposit.
        float belt=lineDistance-.83+.17*(binder-.5);
        float scrub=exp(-12.*belt*belt)*(.55+.9*bed.a);
        float rubber=(.29*exp(-.20*lineDistance*lineDistance)+.64*exp(-4.*belt*belt)+.38*scrub)*(.46+.62*course.g);
        diffuseColor.rgb*=1.-.48*rubber-.12*scrub;
        roughnessFactor=clamp(roughnessFactor-.12*rubber-.07*scrub-.065*resurfaced,.24,1.);
        ${silverstone?silverstoneFilm:`
        float basin=bed.b*.72+.28*binder;
        float film=(1.-.58*rubber)*surfaceWater*(.46+.54*smoothstep(.60-surfaceWater*.38,.81-surfaceWater*.38,basin));
        roughnessFactor=mix(roughnessFactor,.12+.15*(1.-basin),film);`}
       `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
       float grazing=pow(1.-saturate(abs(dot(normal,normalize(vViewPosition)))),3.);
       outgoingLight+=reflectedLight.indirectSpecular*(film*.95*grazing);
       ${planar?`if(puddleVisible>.5 && film>.035 && puddleClip.w>0.){
        vec2 cell=floor(metres*3.7),drop=fract(metres*3.7)-.5;
        float seed=pavementHash(cell);
        drop-=.29*(vec2(seed,pavementHash(cell+7.))-.5);
        float cycle=fract(puddleTime*(1.6+seed)+seed*37.);
        float radius=length(drop),wave=radius-cycle*.34;
        float ring=sin(72.*wave)*exp(-24.*abs(wave))*(1.-cycle)*puddleRain;
        float pool=${silverstone?'edgeWater':'basin'};
        vec2 ripple=drop/max(.02,radius)*ring*.009+vec2(binder-.5,grit-.5)*.002;
        vec2 projected=puddleClip.xy/puddleClip.w+ripple+(normal.xy-nonPerturbedNormal.xy)*vec2(.035,.085);
        float lod=.38+1.85*(1.-pool)+1.4*smoothstep(8.,120.,vViewPosition.z);
        vec2 bounds=min(projected,1.-projected);
        float coverage=smoothstep(0.,.035,min(bounds.x,bounds.y))*smoothstep(.25,.76,pool+.32*surfaceWater);
        float fresnel=.09+.83*grazing;
        vec3 reflected=textureLod(puddleMap,projected,lod).rgb;
        vec2 smear=vec2(0.,.006+.014*(1.-pool)+.008*puddleRain);
        vec3 streak=(textureLod(puddleMap,projected+smear,lod+.7).rgb+textureLod(puddleMap,projected-smear,lod+.7).rgb)*.5;
        reflected=mix(reflected,streak,.46);
        outgoingLight=mix(outgoingLight,reflected,film*coverage*fresnel);
       }`:''}
       #include <opaque_fragment>`);
      if(track.id==='monza')shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
       // Blender's glTF export flips the survey V coordinate.
       float station=3.-metres.y;
       float braking=smoothstep(600.,755.,station)*(1.-smoothstep(945.,1020.,station));
       // A recently surfaced braking zone. Preserve fine aggregate but omit the
       // long fissure photographed in the source tile.
       float aggregate=clamp(texture2D(map,vMapUv*1.83+vec2(.35,.71)).g,.076,.139);
       vec3 wearingCourse=diffuse*vec3(1.,.986,.94)*(.016+aggregate*.55+chip*.35)*(.88+.2*binder);
       float stripe=abs(abs(metres.x+2.4+1.2*smoothstep(830.,930.,station))-.85);
       float brakingLoad=smoothstep(760.,892.,station);
       float shoulderWear=exp(-stripe*stripe/1.75)*(.07+.10*brakingLoad);
       float brakingRubber=shoulderWear+exp(-stripe*stripe/.36)*(.17+.13*grit);
       float edge=smoothstep(4.7,7.3,abs(metres.x));
       float flecks=smoothstep(.73,.92,texture2D(pavementMap,pavementUV*vec2(9.7,14.5)).r)*edge;
       float jointDistance=min(abs(station-801.+metres.x*.06),abs(station-903.-metres.x*.045));
       float transverse=pavementJoint(jointDistance,.036,fwidth(station));
       diffuseColor.rgb=mix(diffuseColor.rgb,wearingCourse*(1.-brakingRubber-.22*rubber-.26*transverse+.13*flecks-.50*clag),braking);
      `);
      if(track.night)shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
       float station=3.-metres.y;
       float pool=(station-45.*floor(station/45.+.5))/15.;
       float lane=pool*pool;
       float axial=exp(-lane);
       float crossLane=(abs(metres.x)-7.5)/10.;
       float lateral=exp(-crossLane*crossLane);
       float streak=exp(-.15*abs(abs(metres.x)-5.9))*exp(-.23*lane);
       float glancing=pow(1.-abs(dot(normalize(vViewPosition),normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))))),3.);
       vec3 signSpill=mix(vec3(.11,.018,.062),vec3(.013,.083,.12),.5+.5*sin(station*.024));
       totalEmissiveRadiance+=signSpill*glancing*film*lateral*(.36+.64*axial);
       totalEmissiveRadiance+=vec3(.048,.043,.039)*streak*glancing*(.38+film);
       totalEmissiveRadiance+=diffuseColor.rgb*vec3(.52,.55,.59)*(.12+.88*axial)*lateral;
      `);
      if(!silverstone)shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_fragment>',`
       diffuseColor.rgb*=1.-film*.51;
       #include <lights_physical_fragment>
      `);
     };
     const pavement=m.onBeforeCompile;
     m.onBeforeCompile=function(shader,renderer){
      pavement.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
       normal=normalize(mix(normal,nonPerturbedNormal,.84*film*film));`);
     };
     m.customProgramCacheKey=()=>`pavement-${track.id}-${embedded?'embedded':'planar'}`;
    }
    if(m.name.startsWith('Canopy')){
     const wind=m.onBeforeCompile;
     if(!embedded)m.onBeforeCompile=function(shader,renderer){
      wind.call(this,shader,renderer);
      shader.vertexShader='varying float crownLight;\n'+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\ncrownLight=smoothstep(-.70,.96,position.y*.75+length(position.xz)*.44);');
      shader.fragmentShader='varying float crownLight;\n'+shader.fragmentShader.replace('#include <color_fragment>',
       '#include <color_fragment>\ndiffuseColor.rgb*=mix(vec3(.56,.63,.54),vec3(1.02,1.04,.95),crownLight);');
      shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
       #if NUM_DIR_LIGHTS > 0
        float wrap=clamp(.42-.58*dot(normal,directionalLights[0].direction),0.,1.);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.57,.44,.16)*wrap*(.42+.58*crownLight);
       #endif`);
     };
     m.color.set(['#a7ad94','#98ab8a','#96a49a','#b1ac8b'][Number(m.name.slice(-1))%4]);
     if(!embedded){m.bumpMap=m.map;m.map?.repeat.set(1,1);}
     m.bumpScale=.009;m.roughness=1;m.transparent=false;m.alphaTest=.33;m.alphaToCoverage=true;m.depthWrite=true;}
    if(m.name==='Windows'&&m.map){m.color.set('#acb3c2');m.emissiveIntensity=.88;}
    if(m.name==='Balustrade'){m.transparent=true;m.opacity=.23;m.depthWrite=false;}
    if(!embedded&&track.night&&/^(Upper|Windows|WarmWindows|StoreGlass)/.test(m.name)&&m.map){
     m.customProgramCacheKey=()=>'strip-facade-'+(m.name==='StoreGlass'?'store':'tower');
     const strip=track.pointAt(3841,0),elevation=heightAt(3841),store=m.name==='StoreGlass';
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 facadeWorld;\n'+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\nfacadeWorld=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader='varying vec3 facadeWorld;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
       vec3 eye=normalize(cameraPosition-facadeWorld);
       vec2 facing=vec2(dot(eye.xz,vec2(.834,.552)),eye.y);
       vec2 pane=fract(vMapUv*vec2(11.,8.))-.5;
       vec2 recess=abs(pane+facing*.075);
       float jamb=1.-smoothstep(.40,.47,max(recess.x,recess.y));
       float sill=smoothstep(.12,.32,pane.y+facing.y*.09)*jamb;
       totalEmissiveRadiance*=.54+.43*jamb+.12*sill;
       vec2 bay=floor(vec2(vMapUv.x*3.1,facadeWorld.y/10.5));
       float block=fract(sin(dot(bay,vec2(17.21,63.07)))*3178.94);
       float groupLight=mix(.23,1.12,smoothstep(.22,.79,block));
       ${store?'':`totalEmissiveRadiance*=groupLight*mix(vec3(.69,.87,1.13),vec3(1.09,.92,.75),block);
       diffuseColor.rgb*=.43+.37*groupLight;`}
       // Alternate occupied rooms, recessed entrances and unlit sections in
       // the street-level Strip frontage.
       vec2 local=facadeWorld.xz-vec2(${strip.x.toFixed(3)},${strip.z.toFixed(3)});
       // Broad service cores and mechanical storeys interrupt the window
       // texture at building scale. World-space derivatives soften distant rows.
       float frontage=dot(local,vec2(.834,.552));
       float tower=floor(frontage/62.);
       float phase=fract(sin(tower*12.78)*4375.);
       float vertical=abs(fract(frontage/(26.+13.*phase)+phase)-.5);
       float floorBand=abs(fract((facadeWorld.y+phase*43.)/(22.+17.*phase))-.5);
       float shaft=smoothstep(.05,.15+min(.16,fwidth(frontage)*.035),vertical);
       float floors=smoothstep(.025,.095+min(.12,fwidth(facadeWorld.y)*.028),floorBand);

       totalEmissiveRadiance*=mix(vec3(.71,.82,.94),vec3(1.,.96,.85),phase)*(.57+.43*shaft*floors);
       float reveal=(1.-smoothstep(.005,.042+min(.025,fwidth(frontage)*.004),floorBand))*shaft;
       vec3 neon=mix(vec3(.006,.17,.24),vec3(.25,.012,.095),step(.58,phase));
       totalEmissiveRadiance+=neon*reveal*smoothstep(.18,.67,phase)*(.28+.26*jamb);
       float low=(1.-smoothstep(105.,295.,length(local)))*(1.-smoothstep(13.,45.,facadeWorld.y-${elevation.toFixed(3)}));
       vec2 rooms=floor(vec2((local.x*.83+local.y*.56)/5.3,(facadeWorld.y-${elevation.toFixed(3)})/4.3));
       float suite=fract(sin(dot(rooms,vec2(12.71,39.46)))*4358.67);
       float lit=mix(.09,.79,smoothstep(.40,.79,suite));
       totalEmissiveRadiance*=mix(1.,lit,low);
       diffuseColor.rgb*=mix(1.,.35+.61*lit,low);
      `);
     };
    }
    if(m.name==='Marquee'){
     m.onBeforeCompile=shader=>{
      shader.uniforms.venueTime=animation;
      shader.fragmentShader='uniform float venueTime;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
       float sweep=smoothstep(.65,1.,cos(vMapUv.x*5.-venueTime*.64));
       float strip=fract(vMapUv.y*8.);
       float edge=1.-smoothstep(.008,.066+min(.04,fwidth(strip)),min(strip,1.-strip));
       vec3 tubing=mix(vec3(.04,1.3,1.9),vec3(1.9,.05,.53),step(.5,fract(floor(vMapUv.y*8.)*.61)));
       totalEmissiveRadiance=totalEmissiveRadiance*vec3(1.+.14*sweep,.93+.08*sweep,.85+.19*sweep)+edge*tubing;`);
     };
    }
    if(!embedded&&track.night&&/^(Upper|Marquee|StoreGlass|Ice$|Gold$|Pink$)/.test(m.name)){
     const base=m.onBeforeCompile,key=m.customProgramCacheKey();
     m.onBeforeCompile=function(shader,renderer){
      base.call(this,shader,renderer);
      shader.uniforms.surfaceWater=surfaceWater;
      shader.fragmentShader='uniform float surfaceWater;\n'+shader.fragmentShader.replace('#include <lights_physical_fragment>',
       'totalEmissiveRadiance*=1.+surfaceWater*1.85;\n#include <lights_physical_fragment>').replace('#include <fog_fragment>',
       T.ShaderChunk.fog_fragment.replace('gl_FragColor.rgb = mix', 'fogFactor*=1.-.88*smoothstep(.009,.22,max(max(totalEmissiveRadiance.r,totalEmissiveRadiance.g),totalEmissiveRadiance.b));\n gl_FragColor.rgb = mix'));
     };
     m.customProgramCacheKey=()=>key+'-luminous-fog';
    }
    if(m.name.startsWith('Brake')&&track.night){m.emissive.set('#faf0d6');m.emissiveMap=m.map;m.emissiveIntensity=.45;m.roughness=.57;}
    if(m.name.startsWith('Brake')&&!track.night){m.color.set('#ffffff');m.roughness=.92;m.metalness=0;}
    if(m.name==='Hospitality'){m.transparent=true;m.opacity=.67;m.depthWrite=false;m.roughness=.12;m.metalness=.48;m.envMapIntensity=1.16;}
    if(m.name==='WarmWindows'&&m.map){m.map.repeat.set(1,1);m.color.set('#eadbc5');m.emissiveIntensity=.83;}
    if(m.name==='Travertine'&&limestone){
     m.color.set('#baa995');m.map=m.bumpMap=limestone;m.bumpScale=.011;m.roughness=.87;m.metalness=.025;
     m.emissive.set('#987f69');m.emissiveIntensity=.045;m.envMapIntensity=.32;
     m.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      vec2 course=vMapUv*vec2(1.65,4.);course.x+=.5*mod(floor(course.y),2.);
      vec2 edge=abs(fract(course+.5)-.5);
      vec2 grout=1.-smoothstep(vec2(.003),vec2(.011)+min(fwidth(course),vec2(.04)),edge);
      diffuseColor.rgb*=1.-.26*max(grout.x,grout.y);`);};
    }
    if(m.name==='TowerIron'){
     m.roughness=.57;m.metalness=.73;m.color.set('#584b3d');m.emissive.set('#be8944');m.emissiveIntensity=.32;
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying float ironHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\nironHeight=(modelMatrix*vec4(transformed,1.)).y;');
      shader.fragmentShader='varying float ironHeight;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
       float beam=exp(-fract((ironHeight+2.)/34.)*2.7);
       float down=clamp(dot(normal,viewMatrix[1].xyz),-1.,1.);
       totalEmissiveRadiance*=(.19+1.86*beam)*(.26+.74*(1.-abs(down)));
       diffuseColor.rgb*=1.-.73*smoothstep(.42,.91,abs(down));`);
     };
    }
    if(m.name==='RecessGlass'){m.color.set('#243138');m.metalness=.4;m.roughness=.23;m.envMapIntensity=1.2;}
    if(m.name==='StoreGlass'){m.color.set('#777f83');m.roughness=.43;m.metalness=.16;m.emissiveIntensity=.76;}
    if(track.night&&['StoreGlass','Travertine','Gold','CopperRoof','TowerIron'].includes(m.name)){
     const prior=m.onBeforeCompile,key=m.customProgramCacheKey();
     m.onBeforeCompile=function(shader,renderer){
      prior.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
       float peak=max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b));
       float excess=max(0.,peak-.54);
       outgoingLight*=(min(peak,.54)+excess/(1.+excess/.69))/max(.0001,peak);
       #include <opaque_fragment>`);
     };
     m.customProgramCacheKey=()=>key+'-facade-shoulder';
    }
    if(m.name==='CityGround'){m.color.set('#828897');m.emissive.set('#9ba4b1');m.emissiveIntensity=.072;m.envMapIntensity=.28;}
    if(m.name==='Fountain'){
     m.side=T.DoubleSide;m.forceSinglePass=true;m.transparent=true;m.depthWrite=false;m.blending=T.AdditiveBlending;
     m.color.set('#8796a1');m.emissive.set('#b9c9d4');m.emissiveIntensity=.95;
     const motion=m.onBeforeCompile;
     m.onBeforeCompile=function(shader,renderer){
      motion.call(this,shader,renderer);
      shader.vertexShader='varying vec2 jet;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\njet=vec2(uv.x,1.-uv.y);');
      shader.fragmentShader='varying vec2 jet;uniform float venueTime;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       float spread=abs(2.*jet.x-1.);
       float pulse=sin(jet.y*134.-venueTime*9.1+jet.x*17.)*sin(jet.y*55.-venueTime*5.);
       float core=exp(-spread*spread*19.)*(1.-.71*jet.y);
       float mist=(1.-smoothstep(.08,1.,spread))*(.15+.16*jet.y);
       diffuseColor.a=(core*.58+mist)*(.63+.37*pulse);
       totalEmissiveRadiance*=mix(vec3(1.8,.96,.46),vec3(.81,.95,1.07),smoothstep(.02,.49,jet.y));`);
     };
    }
    // Coplanar road markings, contact patches and fence sheets have no
    // enclosing back surface. Keep both orientations in a single submission.
    if(!embedded&&batchCrowds&&/^(AccessPath|BootContact|GarageContact|Fence|GridNumber|GravelMargin|PitHatch|Rubber)$/.test(m.name))m.forceSinglePass=true;
    if(m.name==='BootContact'){m.transparent=true;m.depthWrite=false;m.polygonOffset=true;m.polygonOffsetFactor=-2;}
    if(m.name==='Water'){m.envMapIntensity=.55;m.roughness=.24;m.metalness=.37;}
    if(m.name==='FarDownland')m.color.set('#86978d');
    if(m.name==='DistantRidge'){
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 ridgePoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\nridgePoint=(modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader='varying vec3 ridgePoint;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
       float foothills=1.-smoothstep(3150.,3500.,length(ridgePoint.xz));
       float valley=exp(-max(0.,ridgePoint.y)/56.);
       float folds=sin(dot(ridgePoint.xz,vec2(.041,.019))+ridgePoint.y*.024);
       outgoingLight=mix(vec3(.022,.024,.047),vec3(.008,.011,.024),foothills)
        +vec3(.079,.037,.016)*valley*(.8+.2*folds);
       #include <opaque_fragment>`);
     };
    }
    if(m.name==='ParkHorizon'){m.color.set('#a5af9e');m.roughness=1;
     // Keep the distant tree line at eye level. From a helicopter the real
     // instanced crowns below already provide the overhead canopy.
     m.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',
      'diffuseColor.a*=1.-smoothstep(.12,.29,dot(normalize(vViewPosition),viewMatrix[1].xyz));\n#include <alphatest_fragment>');};
     m.transparent=false;m.alphaTest=.40;m.alphaToCoverage=true;m.depthWrite=true;}
    if(!embedded&&m.name==='Concrete'&&m.map){
     // The daylight exports reserve a UV tile per mould. Vegas encodes
     // station in three-metre units and divides the wall into equal spans.
     const start=track.PIT_WALL_START,length=track.LENGTH+track.PIT_EXIT-90-start;
     const panel=track.night?
      `vec2((vMapUv.x*3.-${start.toFixed(4)})*${(Math.ceil(length/4)/length).toFixed(8)},vMapUv.y)`:
      'vec2(vMapUv.x+8.,9.-vMapUv.y)';
     const isWall=track.night?
      `vMapUv.x*3.>=${start.toFixed(4)} && vMapUv.x*3.<=${(start+length).toFixed(4)} && abs((vNormal*mat3(viewMatrix)).y)<.3`:
      'vMapUv.x< -6.95 && vMapUv.x> -8.05 && vMapUv.y>7.95 && vMapUv.y<9.05';
     const base=m.onBeforeCompile;
     m.onBeforeCompile=function(shader,renderer){
      if(track.night)base.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
       vec2 mould=${panel};
       vec2 footprint=fwidth(mould)*vec2(4.,1.3);
       if(${isWall}){
        vec2 p=vec2(fract(mould.x)*4.,mould.y*1.3);
        vec3 world=cameraPosition-vViewPosition*mat3(viewMatrix);
        float station=dot(world.xz,vec2(.83,.57));
        // Runoff and rubber continue across seams. The high-frequency
        // aggregate stays attached to the casting instead of the camera.
        vec2 stone=vec2(station,p.y);
        float grain=texture2D(map,stone*vec2(.93,1.64)).r;
        float streak=texture2D(map,stone*vec2(.52,.07)).r;
        float bed=texture2D(map,stone*vec2(.054,.38)).r;
        float joint=min(p.x,4.-p.x);
        float aa=clamp(footprint.x,.001,.075);
        float edge=1.-smoothstep(.005,.016+aa,joint);
        float reveal=1.-smoothstep(.004,.014+aa,abs(joint-.026));
        vec2 socket=abs(p-vec2(2.,.65))-vec2(1.43,.38);
        float hole=length(socket);
        float tie=1.-smoothstep(.016,.024+aa,hole);
        float rim=1.-smoothstep(.002,.008+aa,abs(hole-.029));
        float resolved=1.-smoothstep(.025,.14,aa+footprint.y);
        float runoff=exp(-19.*abs(socket.x))*(1.-smoothstep(.0,.37,abs(p.y-.88)));
        float toe=1.-smoothstep(.02,.52,p.y+.12*(grain-.4));
        float crown=smoothstep(1.14,1.3,p.y);
        float abrasion=abs(p.y-.39-.045*sin(station*1.8)-.047*(grain-.4));
        float rubber=(1.-smoothstep(.012,.115,abrasion))*smoothstep(.28,.59,bed)*smoothstep(.16,.49,grain);
        float value=${track.night?'.31':'.35'}+.19*(grain-.4)+.14*(bed-.4)+(.14+.26*crown)*(streak-.4);
        value*=1.-.42*toe-.16*crown-.12*runoff-.57*rubber;
        value*=1.+resolved*(.16*reveal-.74*edge-.65*tie+.19*rim);
        diffuseColor.rgb=vec3(max(.038,value))*mix(vec3(1.02,1.,.96),vec3(.82,.76,.64),toe);
        roughnessFactor=clamp(.86+.14*grain-.23*rubber-.08*runoff,.5,1.);
       }`);
     };
    }
    if(m.name==='CobaltGlass'||m.name==='RubyGlass'){
     m.roughness=.81;m.metalness=.04;m.emissiveIntensity=.26;
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 gore;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngore=uv;');
      shader.fragmentShader='varying vec2 gore;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
       float height=1.-gore.y;
       float seam=.5+.5*cos(gore.x*24.*6.2831853);
       float fabric=.72+.28*seam;
       diffuseColor.rgb*=fabric;
       totalEmissiveRadiance=totalEmissiveRadiance*fabric
         +vec3(1.5,.59,.12)*exp(-5.4*abs(height-.11))*(.69+.31*seam);`);
     };
    }
    if(!track.night&&['Grass','Gravel','GravelMargin'].includes(m.name)){
     m.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec2 terrainMetres; varying vec2 vergeMetres;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
       terrainMetres=(modelMatrix*vec4(transformed,1.)).xz;
       vergeMetres=vec2(uv.x-512.,1.-uv.y);
       ${m.name==='Grass'?(track.id==='silverstone'?'vMapUv=terrainMetres/20.;':'if(uv.x>470.)vMapUv=terrainMetres/20.;'):''}`);
      shader.fragmentShader='varying vec2 terrainMetres; varying vec2 vergeMetres;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
       vec2 ground=terrainMetres;
       ${spa?`float hill=smoothstep(95.,430.,vViewPosition.z);
       float fold=.5+.24*sin(ground.x*.022+ground.y*.013)+.26*cos(ground.y*.038+.7*sin(ground.x*.05));
       diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.39,.57,.53),vec3(.84,.89,.73),fold),hill);`:''}
       float broad=sin(ground.x*.034+ground.y*.013)*sin(ground.y*.047-ground.x*.019);
       ${m.name==='Grass'?`float shoulder=abs(vergeMetres.x)-vergeMetres.y-3.5-1.3*broad;
       float wear=1.-smoothstep(.5,4.6,abs(shoulder));
       float dry=smoothstep(.10,.82,broad+.24*sin(ground.x*.19+ground.y*.082));
       diffuseColor.rgb*=mix(vec3(.94,1.01,.92),vec3(1.24,1.05,.74),dry);
       diffuseColor.rgb*=mix(vec3(1.),vec3(.80,.68,.52),wear);
       ${!embedded?`// Survey verge coordinates encode the rail setback at each station.
       float setback=vergeMetres.y-abs(vergeMetres.x);
       float cut=abs(vergeMetres.x)-6.7;
       float fibre=texture2D(map,ground*.63).g;
       float dusty=1.-smoothstep(.04,.92,abs(cut+.46*(fibre-.45)+.17*broad));
       float toe=1.-smoothstep(.18,1.67,abs(setback-.68+.21*(fibre-.4)));
       diffuseColor.rgb*=mix(vec3(1.),vec3(1.19,.81,.48),dusty);
       diffuseColor.rgb*=(.88+.38*fibre)*(1.-.45*toe);`:''}
       float blade=dot(ground,vec2(67.,31.))+2.7*sin(ground.y*29.+ground.x*13.);
       diffuseColor.rgb*=1.+.11*sin(blade)*sin(ground.y*47.)*(1.-smoothstep(.2,2.,fwidth(blade)));
       float pass=dot(ground,vec2(.89,.456))*.56+.29*sin(ground.y*.017);
       float mow=smoothstep(-.28,.28,sin(pass))-.5;
       diffuseColor.rgb*=1.+.205*mow*(1.-smoothstep(.35,2.,fwidth(pass)))+.048*broad;
       ${track.id==='silverstone'?`vec2 pasture=mat2(.92,-.39,.39,.92)*ground;
        pasture+=vec2(20.*sin(pasture.y*.005),14.*sin(pasture.x*.007));
        vec2 parcel=pasture/vec2(190.,136.);
        vec2 boundaries=abs(fract(parcel+.5)-.5)*vec2(190.,136.);
        float verge=1.-smoothstep(3.,14.,min(boundaries.x,boundaries.y));
        float field=sin(.009*ground.x+.004*ground.y)*.53+.31*cos(.015*ground.x-.008*ground.y);
        diffuseColor.rgb*=mix(vec3(.87,.95,.87),vec3(1.19,1.07,.89),smoothstep(-.75,.8,field));
        diffuseColor.rgb*=1.-verge*vec3(.078,.039,.065);
        // Feather the mown field behind the Wing and the open Hangar pasture.
        vec2 wingField=(mat2(.62,.78,-.78,.62)*(ground-vec2(-623.,960.)))/vec2(158.,48.);
        vec2 hangarField=(mat2(-.47,-.88,.88,-.47)*(ground-vec2(315.,1175.)))/vec2(130.,40.);
        float wingMown=1.-smoothstep(.43,1.,dot(wingField,wingField));
        float hangarPasture=1.-smoothstep(.40,1.,dot(hangarField,hangarField));
        diffuseColor.rgb*=1.+wingMown*vec3(.18,.12,-.035)+hangarPasture*vec3(.145,.105,-.06);`:''}`:`float sweep=dot(ground,vec2(.79,-.61))+.016*pow(19.*sin(ground.y*.026),2.);
       float tracks=abs(fract(sweep/19.+.05*broad)-.5)*19.;
       float rut=(1.-smoothstep(.11,.42,abs(tracks-.81)))*smoothstep(-.35,.7,broad);
       float moisture=.55*sin(ground.x*.16+ground.y*.07+.81*sin(ground.y*.11))
          +.45*cos(ground.y*.23-ground.x*.06);
       diffuseColor.rgb*=1.+.095*moisture+.045*broad-.13*rut;
       ${embedded?'':`float fines=texture2D(map,ground*.79).r;
       float settled=smoothstep(.26,.66,fines+.10*moisture);
       diffuseColor.rgb*=(.76+.50*fines)*mix(vec3(.86,.82,.76),vec3(1.),settled);`}`}
      `);
      if(litter&&m.name==='Grass'){
       shader.uniforms.litterMap={value:litter};
       shader.fragmentShader='uniform sampler2D litterMap;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
        vec2 woodlandCover=texture2D(canopyLight,canopyUV).rg;
        float shade=max(1.-woodlandCover.r,1.-woodlandCover.g);
        float verge=vergeMetres.x> -42.?smoothstep(17.,34.,abs(vergeMetres.x)):1.;
        float woodland=verge*smoothstep(.045,.59,shade+.12*broad);
        vec3 loam=texture2D(litterMap,ground*.42).rgb;
        diffuseColor.rgb=mix(diffuseColor.rgb,loam*vec3(.12,.15,.14)*(1.+.32*broad),woodland);
        #include <roughnessmap_fragment>`);
      }
      if(m.name==='Grass'&&track.id==='silverstone')shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
       float nap=.0031*sin(blade)*cos(32.*ground.y)*(1.-smoothstep(.28,2.2,fwidth(blade)));
       vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition),du=cross(dy,normal),dv=cross(normal,dx);
       float area=dot(du,dx);
       normal=normalize(max(abs(area),1e-8)*normal-sign(area)*(du*dFdx(nap)+dv*dFdy(nap)));`);
      if(m.name==='Grass')shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',
       '#include <roughnessmap_fragment>\nroughnessFactor=clamp(.89+.06*dry+.025*broad,.85,.98);');
     };
     m.customProgramCacheKey=()=>'landscape-'+m.name;
    }
    if(silverstone&&m.name==='RoofSheet'){
     m.side=T.DoubleSide;m.color.multiplyScalar(.82);m.roughness=.64;
    }
    if(m.name==='Grass')m.color.set(track.id==='silverstone'?'#699252':'#708554');
    // The woodland floor uses the gravel scan for grain. Its neutral source
    // albedo needs the leaf-litter tint when it meets the grass in wide shots.
    if(m.name==='LeafLitter')m.color.set('#514a35');
    if(m.name==='RoughMeadow')m.color.set('#81774d');
    // The scanned gravel normal already carries pebble relief at the raked UV scale.
    if(!embedded&&m.name==='KerbBlock'){
     m.roughness=.88;m.envMapIntensity=.56;m.normalMap=normal;m.normalScale.setScalar(.36);
    }else if(grit&&['KerbBlock','ApronStripe','RunoffPaint'].includes(m.name)){
     const block=m.name==='KerbBlock';
     m.roughness=.90;m.envMapIntensity=.52;m.normalMap=normal;m.normalScale.setScalar(.32);
     m.onBeforeCompile=shader=>{
      shader.uniforms.paintGrain={value:grit};
      shader.vertexShader='varying vec2 pour;\n'+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\npour='+ (block?'vec2(uv.x,1.-uv.y);':'uv*3.;'));
      shader.fragmentShader='varying vec2 pour;uniform sampler2D paintGrain;\n'+shader.fragmentShader
       .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        vec2 surface=pour*vec2(1.,${block?'1.8':'1.'});
        vec3 aggregate=texture2D(paintGrain,surface*.77).rgb;
        float wheel=.5+.5*cos(surface.x*9.+.61*sin(surface.y*1.1));
        float skid=smoothstep(.57,.89,aggregate.b)*(.28+.72*wheel);
        float edge=${block?'1.-smoothstep(.0,.11,min(abs(pour.x),abs(pour.x-1.10)))':'0.'};
        float chips=aggregate.g*(.28+edge*.72);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.205,.194,.166),chips);
        diffuseColor.rgb*=(.64+.47*aggregate.r)*(1.-.46*skid);
        ${block?`float gap=abs(fract(pour.y+.5)-.5)*1.8;
        float width=max(.001,fwidth(pour.y)*1.8);
        float mortar=1.-smoothstep(.003,.011+min(width,.024),gap+.002*(aggregate.r-.5));
        diffuseColor.rgb*=1.-.67*mortar-.27*edge*(1.-aggregate.g);`:''}
        roughnessFactor-=.09*skid;
       `);
     };
     m.customProgramCacheKey=()=>block?'poured-kerb':'painted-asphalt';
    }
    if(m.name==='Ice'&&track.night)m.emissiveIntensity=2.3;
    if(m.name==='Gold'&&track.night){m.emissiveIntensity=.37;m.roughness=.49;}
    if(m.name==='Dark'&&track.night)m.color.set('#080b12');
    if(['Foliage','Fence','Crowd'].includes(m.name)){m.transparent=false;m.alphaTest=m.name==='Fence'?.34:.4;m.alphaToCoverage=true;m.depthWrite=true;}
    if(m.name==='Fence'){
     // Filter wire area as transmittance. A binary mip cutoff intermittently
     // drops the whole diamond wherever its projected width falls below a pixel.
     m.alphaTest=0;m.alphaToCoverage=false;m.transparent=true;m.depthWrite=false;
     m.forceSinglePass=true;m.roughness=.58;m.metalness=.34;
     if(m.map)m.map.anisotropy=printAnisotropy;
     m.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <alphamap_fragment>',`#include <alphamap_fragment>
      vec3 plane=cross(dFdx(vViewPosition),dFdy(vViewPosition));
      float angle=abs(dot(plane,normalize(vViewPosition)))/max(length(plane),.000001);
      float close=1.-smoothstep(12.,80.,vViewPosition.z);
      diffuseColor.a*=mix(.62,.95,smoothstep(.025,.38,angle))*mix(1.,smoothstep(.12,.83,diffuseColor.a),close*.62);
      ${embedded?'':`// Galvanised binding strips alongside the eight-metre posts.
      float post=abs(fract(vMapUv.x*.125+.5)-.5)*8.;
      float clampBand=close*(1.-smoothstep(.027,.046+min(.015,fwidth(vMapUv.x)),post));
      diffuseColor.a=max(diffuseColor.a,.86*clampBand);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.15,.16),clampBand);`}`);};
    }
    if(m.name==='Astroturf'){
     m.color.set('#416e50');
     if(!embedded&&m.map)m.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
       vec3 nap=texture2D(map,vMapUv*vec2(8.,2.)).rgb;
       float edge=abs(abs(vMapUv.x)*3.-7.40);
       diffuseColor.rgb*=(.77+nap.g*.69)*(1.-.31*smoothstep(.16,.29,edge));`);
     };
    }
    if(m.name==='GridNumber'){m.transparent=false;m.alphaTest=.45;m.depthWrite=true;}
    if(m.name==='GravelMargin'){
     if(m.map)m.map.wrapS=T.ClampToEdgeWrapping;
     m.polygonOffset=true;m.polygonOffsetFactor=-2;m.polygonOffsetUnits=-2;m.transparent=true;m.depthWrite=false;m.roughness=.96;
    }
    if(m.name==='Rubber'){m.transparent=true;m.depthWrite=false;m.polygonOffset=true;m.polygonOffsetFactor=-1;}
    if(canopyLight&&['Asphalt','RepairCourse','Grass','LeafLitter','RoughMeadow','White','Red','Green','RunoffPaint','Gravel','Rubber'].includes(m.name)){
     if(m.name==='Asphalt'||m.name==='RepairCourse'||!m.userData.canopyBaked){
      const original=m.onBeforeCompile,program=m.customProgramCacheKey();
      m.onBeforeCompile=function(shader,renderer){
       original.call(this,shader,renderer);shader.uniforms.canopyBounds={value:bounds};shader.uniforms.canopyLight={value:canopyLight};shader.uniforms.shadowPatch=shadowPatch;
       shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nuniform vec4 canopyBounds;varying vec2 canopyUV;')
        .replace('#include <project_vertex>','#include <project_vertex>\ncanopyUV=((modelMatrix*vec4(transformed,1.)).xz-canopyBounds.xy)/canopyBounds.zw;');
       shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nuniform vec3 shadowPatch;uniform sampler2D canopyLight;uniform vec4 canopyBounds;varying vec2 canopyUV;')
        .replace('#include <lights_fragment_end>','#include <lights_fragment_end>\nfloat radius=distance(canopyUV*canopyBounds.zw+canopyBounds.xy,shadowPatch.xy);vec2 canopyEdge=min(canopyUV,1.-canopyUV)*canopyBounds.zw;float edgeFade=smoothstep(0.,32.,min(canopyEdge.x,canopyEdge.y));float sunlight=mix(1.,texture2D(canopyLight,canopyUV).r,edgeFade*smoothstep(.60,1.,radius/max(1.,shadowPatch.z))); reflectedLight.directDiffuse*=sunlight;reflectedLight.directSpecular*=sunlight;');
      };
      m.customProgramCacheKey=()=>embedded?program+'-park-canopy':'park-canopy-'+m.name;
      m.userData.canopyBaked=true;
     }
    }

   }
   // Rear mirrors resolve the roadway, barriers and skyline. All survey LODs
   // belong to the main view, so a rear render can reuse its selection.
   if(embedded&&!materials.some(m=>mirrorSurface.test(m.name)))o.layers.set(1);
   if(o.userData.understorey){o.layers.set(understoreyLayer);o.castShadow=false;o.receiveShadow=false;}
   if(o.receiveShadow)receivers.push(o);
   o.userData.cullRadius=(o instanceof T.InstancedMesh?o.boundingSphere:o.geometry.boundingSphere)!.radius*o.matrixWorld.getMaxScaleOnAxis();
   // The venue matrices are frozen. Reuse these world bounds for the main
   // camera, rear mirrors and shadow cameras in both delivery formats.
   const worldBounds=new T.Sphere(o.userData.cullCenter,o.userData.cullRadius);
   if(!track.night&&!embedded&&!(o instanceof T.InstancedMesh)&&materials.every(m=>!/^(Roller|UnionJack|FlagCloth|Windsock)/.test(m.name))){
    // A material tile may contain a long, narrow piece of the pit frontage.
    // Its sphere also reaches many cameras on the far side of the straight.
    if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
    const box=o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld);
    o.intersectsFrustum=frustum=>frustum.intersectsBox(box);
   }else o.intersectsFrustum=frustum=>frustum.intersectsSphere(worldBounds);
   const profile=/^Metal(Near|Far)_(.+)$/.exec(o.name);
   if(profile){
    const key=profile[2],pair=metalPairs.get(key)??{distant:false};
    if(profile[1]==='Near')pair.near=o;else pair.far=o;
    metalPairs.set(key,pair);
   }
  });
  for(const material of drySurfaces){
   const concrete=material.name==='Concrete';
   const nightMatte=track.night&&material.name!=='Armco';
   if(nightMatte&&material.name==='White')material.color.set('#bcbeb9');
   if(nightMatte){material.roughness=Math.max(.91,material.roughness);material.metalness=0;material.envMapIntensity=.52;}
   const paint=!concrete&&material.name!=='Armco';
   if(silverstone&&paint){
    const previous=material.onBeforeCompile,program=material.customProgramCacheKey();
    const runoff=material.name==='RunoffPaint';
    material.onBeforeCompile=function(shader,renderer){
     previous.call(this,shader,renderer);
     shader.uniforms.surfaceWater=surfaceWater;
     shader.vertexShader='varying vec2 markingUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nmarkingUV=uv;');
     shader.fragmentShader='uniform float surfaceWater;varying vec2 markingUV;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
       // Painted road strips carry survey UVs. The white building trim uses a unit tile.
       float marking=${material.name==='White'?'step(1.01,max(abs(markingUV.x),abs(markingUV.y)))':'1.'};
       float markingWater=marking*surfaceWater;
       diffuseColor.rgb*=1.-${runoff?'.27':'.12'}*markingWater;
       roughnessFactor=mix(roughnessFactor,${runoff?'.32':'.43'},markingWater);
      `);
    };
    material.customProgramCacheKey=()=>program+'-silverstone-marking-'+material.name;
    continue;
   }
   if(embedded){wetMaterials.push({material,dry:material.roughness});continue;}
   const previous=material.onBeforeCompile;
   material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer);
    shader.uniforms.surfaceWater=surfaceWater;
    shader.fragmentShader='uniform float surfaceWater;\n'+shader.fragmentShader
     .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,.21,surfaceWater*.86);
      diffuseColor.rgb*=1.-.28*surfaceWater;`);
    if(['Red','Green','White'].includes(material.name)){
     shader.vertexShader='varying vec2 paintUV;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\npaintUV=uv;');
     shader.fragmentShader='varying vec2 paintUV;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float wear=sin(paintUV.y*4.1+.42*sin(paintUV.x*14.))*sin(12.4*paintUV.x+3.5*paintUV.y);
      diffuseColor.rgb*=1.-.21*smoothstep(.24,.9,wear);
      ${material.name==='White'&&!track.night?'if(abs(paintUV.y)>3.)diffuseColor.rgb*=.57;':''}`);
    }
    if(!nightMatte)return;
    // Compress only intense reflected light on matte paint and concrete.
    // The venue's authored luminaires and signs use their own HDR materials.
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
     float luma=dot(outgoingLight,vec3(.2126,.7152,.0722));
     float excess=max(0.,luma-.24);
     float shoulder=${concrete?'.38':'.60'};
     outgoingLight*=(min(luma,.24)+excess/(1.+excess/shoulder))/max(luma,.00001);
     #include <opaque_fragment>
    `);
   };
   const kerb=['Red','White','Green'].includes(material.name);
   material.customProgramCacheKey=()=>`wet-${kerb?'kerb':material.name}`;
  }
  if(!embedded&&grit)for(const material of configured){
   if(material instanceof T.MeshStandardMaterial&&(track.night?/^(Red|White|Dark)$/.test(material.name):material.name==='KerbBlock'))
    kerbFinish(material,grit,track.night,surfaceWater);
  }
  if(track.night&&!embedded){
   // Each local floodlight has finite reach. Outside it Three returns zero
   // radiance, so the GGX evaluation contributes nothing to either lobe.
   const lighting=T.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,','if ( directLight.visible ) RE_Direct( directLight,');
   for(const material of configured){
    if(!(material instanceof T.MeshStandardMaterial))continue;
    const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.onBeforeCompile=function(shader,renderer){
     compile.call(this,shader,renderer);
     shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',lighting);
    };
    material.customProgramCacheKey=()=>key+'-local-light-range';
   }
  }
  if(multiDraw&&(embedded||batchCrowds||silverstone)){
   // Two or three survey tiles share most finishes along the Wing. A single
   // material submission still lets each tile pass its own frustum test.
   batches=batchCircuit(gltf.scene,embedded?undefined:new Set([...casters,...highCasters]),compactDaylight&&!spa);
   // Detached source receivers have no draw of their own. Their caster flags
   // still determine which ranges enter a shadow pass.
   receivers=receivers.filter(mesh=>mesh.parent!==null);
  }
  if(embedded||!track.night||batchCrowds)distantInstances=batchDistantInstances(gltf.scene,batchCrowds,!embedded,compactDaylight&&!spa?people.packFan:undefined);
  // A tile may be a caster, receiver and distance-limited prop. Evaluate its
  // survey distance once, irrespective of how many flags need updating.
  const casting=new Set(casters),highCasting=new Set(highCasters),receiving=new Set(receivers),limited=new Set(distant);
  for(const mesh of new Set([...casters,...highCasters,...receivers,...distant])){
   surveyRanges.push({mesh,center:mesh.userData.cullCenter,radius:mesh.userData.cullRadius,
    caster:casting.has(mesh),highCaster:highCasting.has(mesh),receiver:receiving.has(mesh),distant:limited.has(mesh)});
  }
  gltf.scene.traverse(o=>{
   if(!(o instanceof T.Mesh)||!o.layers.isEnabled(0)||o.parent instanceof T.LOD||'isReflector' in o)return;
   if(embedded||(!Array.isArray(o.material)&&mirrorSurface.test(o.material.name)))mirrorObjects.push(o);
  });
  for(const pair of metalPairs.values())if(pair.far&&pair.near)pair.far.visible=false;
  if(woodland.children.length)gltf.scene.add(woodland);
  if(joints)gltf.scene.add(joints);
  const contacts=!embedded&&kerbContacts(track,heightAt);
  if(contacts)gltf.scene.add(contacts);
  const active=new MeshResources().collect(gltf.scene);
  original.dispose(active);
  sourceResources=undefined;
  scene.add(gltf.scene);
  // Finalize the appended batches as well. The venue stays in survey space for
  // its entire lifetime. Main, mirror and shadow renders can reuse these matrices.
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.updateMatrixWorld=()=>{};
  if(!lakeBounds.isEmpty()){reflection=lakeReflection(lakeBounds,()=>reflectionMs);scene.add(reflection);}
  previousCullCamera.x=Infinity;previousCamera=null;ready=true;
 }).catch(e=>{
  if(disposed)return;
  disposeCircuitRoot();error=String(e);console.error('Blender circuit asset failed',e);
 }).finally(()=>draco?.dispose());
 return {get root(){return circuitRoot;},mirrorObjects,setReflectionCadence(ms:number){reflectionMs=ms;},loaded,heightAt,spherePosition,people,signals,puddles,britanniaCentre,sectorWater,chaletFloor,radarCentre,get ardennesShow(){return ardennesShow;},get britishShow(){return britishShow;},get sphereShow(){return sphereShow;},get ready(){return ready;},get error(){return error;},
 warmLake(renderer:T.WebGLRenderer,main:T.PerspectiveCamera,target:T.WebGLRenderTarget){
  if(!reflection)return;
  // Exercise the lake's half-float framebuffer, mip chain and reflected skyline
  // before its first live appearance on the Strip.
  const lakeTexture=reflection.getRenderTarget().texture;
  lakeTexture.format=target.texture.format;lakeTexture.type=target.texture.type;
  const eye=main.clone();eye.name='Race camera';
  eye.position.copy(reflection.position).add(new T.Vector3(0,7,140));
  eye.lookAt(reflection.position);eye.updateMatrixWorld();
  const previous=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate;
  try{
   renderer.shadowMap.autoUpdate=false;renderer.setRenderTarget(target);renderer.render(scene,eye);
  }finally{renderer.setRenderTarget(previous);renderer.shadowMap.autoUpdate=shadows;}
 },
 restoreEnvironment(generator:T.PMREMGenerator){
  pmrem=generator;
  if(!garageEnvironment)return;
  garageEnvironment.dispose();
  garageEnvironment=pmrem.fromEquirectangular(bayProbe);
  for(const material of garageMaterials)material.envMap=garageEnvironment.texture;
 },
 viewDetail(camera:T.PerspectiveCamera|null,detail=1,drawDistance=1,viewHeight=0,cullCrowds=false){
  if(!camera&&!manualDetail)return;
  if(manualDetail!==!!camera){
   manualDetail=!!camera;
   for(const lod of circuitLods)lod.autoUpdate=!manualDetail;
   if(!camera){
    for(const {group} of crowdCells.values())group.visible=true;
    for(const pair of metalPairs.values())if(pair.near&&pair.far){pair.near.visible=true;pair.far.visible=false;pair.distant=false;}
   }
  }
  if(camera){
   // Survey LODs are fixed. Use the camera origin once for the whole venue.
   // Apply the same transition hysteresis without modifying authored ranges.
   const view=camera.matrixWorld.elements,main=camera.name==='Race camera';
   const projectionScale=viewHeight?viewHeight*camera.zoom/(2*Math.tan(camera.fov*Math.PI/360)):Infinity;
   // In a spray-filled pack the main eye already requests a reduced detail
   // range. Apply it to the pixel thresholds too, without shortening the
   // stand's visibility range or changing the reflection camera's choices.
   const crowdScale=projectionScale*(main&&cullCrowds&&!embedded&&silverstone?detail:1);
   const crowdLimit=1.7*projectionScale/3;
   // At the nominal near switch a seated body is 0.85 m high. Below about
   // twenty-four pixels the articulated mid mesh preserves the silhouette.
   const poseScale=cullCrowds?T.MathUtils.clamp(projectionScale*.85/(75*24),.30,1):1;
   const moved=previousEye.distanceToSquared(camera.position)>.09;
   const turned=cullCrowds&&(Math.abs(previousAim.dot(camera.quaternion))<.99999||previousFov!==camera.fov||previousAspect!==camera.aspect);
   if(camera!==previousCamera||moved||turned||previousDetail!==detail||previousRange!==drawDistance||previousCrowdLimit!==crowdLimit||detailRevision!==cullRevision){
    previousCamera=camera;previousEye.copy(camera.position);previousDetail=detail;previousRange=drawDistance;
    previousCrowdLimit=crowdLimit;detailRevision=cullRevision;
    visibleLods.length=0;visibleLods.push(...otherLods);
    const outerRange=Math.min(550*drawDistance,crowdLimit+42);
    if(cullCrowds){
     previousAim.copy(camera.quaternion);previousFov=camera.fov;previousAspect=camera.aspect;
     crowdFrustum.setFromProjectionMatrix(crowdProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth);
    }
    for(const pair of metalPairs.values()){
     if(!pair.near||!pair.far)continue;
     // The folded beam and tube profiles differ by at most 9 cm. Preserve
     // the close model until that difference falls below half a pixel.
     const radius=pair.near.userData.cullRadius;
     // A straight beam may reach the target triangle count with much less
     // error than the allowed 8.5 cm. Use the error for this section.
     const tolerance=pair.errorMetres===undefined?.20:Math.max(.02,pair.errorMetres*(.20/.085));
     const range=projectionScale*tolerance*(pair.distant?.92:1)+radius;
     pair.distant=pair.near.userData.cullCenter.distanceToSquared(camera.position)>range*range;
     pair.far.visible=pair.distant;pair.near.visible=!pair.distant;
    }
    if(batchCrowds)updateProps(camera.position,cullCrowds?crowdFrustum:undefined);
    for(const {group,bounds,lods} of crowdCells.values()){
     group.visible=bounds.center.distanceToSquared(camera.position)<(outerRange+bounds.radius+2)**2;
     if(group.visible&&cullCrowds){
      // A tile spans at most 24 m along either survey axis. Include its
      // complete diagonal and the leaning spectator before rejecting the cell.
      cellBounds.copy(bounds);cellBounds.radius+=36;
      group.visible=crowdFrustum.intersectsSphere(cellBounds);
     }
     if(group.visible)visibleLods.push(...lods);
    }
    for(const lod of visibleLods){
     const m=lod.matrixWorld.elements,dx=view[12]-m[12],dy=view[13]-m[13],dz=view[14]-m[14];
     const distanceSq=dx*dx+dy*dy+dz*dz,levels=lod.levels,end=levels.length-1;
     let selected=0;
     for(let i=1;i<=end;i++){
      const level=levels[i],scale=i===end?(lod.userData.engineer?1:drawDistance):i===1&&main&&(lod.userData.spectator||lod.userData.stand)?1:detail;
      const rangeScale=lod.userData.spectator&&i<end?scale*poseScale:scale;
      let cutoff=i===end&&lod.userData.spectator?Math.min(level.distance*scale,crowdLimit+42):level.distance*rangeScale;
      // A distant seated operator occupies about a metre above the desk.
      // Protect the close head and hand detail as soon as the lens resolves it.
      if(lod.userData.pitStaff&&i===1&&cullCrowds)cutoff=Math.min(cutoff,projectionScale/32);
      // The compact rig differs by at most 0.375 screen pixels in 192
      // silhouette comparisons at a twelve-pixel adult height. Use projected
      // height here so a long lens keeps its detail at any camera distance.
      if(i===2&&i<end&&lod.userData.spectator&&crowdScale<projectionScale)
       cutoff=Math.min(cutoff,crowdScale*(lod.userData.poseHeight??1.7)*1.125/20);
      if(i===3&&i<end&&lod.userData.spectator)cutoff=crowdScale*1.7*1.125/15;
      // Keep all twelve poses for the most distant rows. The simpler mesh
      // takes over when even a standing fan occupies twelve pixels or less.
      if(i===4&&i<end&&lod.userData.spectator)cutoff=crowdScale*(lod.userData.poseHeight??1.7)*1.125/12;
      if(i===5&&i<end&&lod.userData.poseHeight)cutoff=crowdScale*lod.userData.poseHeight*1.125/8;
      // The distant stand keeps each seat, the canopy and all exterior rails.
      // Switch when the 10 cm deck thickness projects to one pixel.
      if(i===1&&cullCrowds&&lod.userData.stand)cutoff=Math.min(cutoff,projectionScale*.10);
      if(i===2&&i<end&&lod.userData.stand){
       // The horizon mesh combines seat backs across each row. The gap
       // between moulded shells is 15 cm, including the widest placement.
       cutoff=projectionScale*(silverstone&&!embedded&&batchCrowds?.23:.44)*1.125;
      }
      const range=cutoff*(level.object.visible?1-level.hysteresis:1);
      if(distanceSq<range*range)break;
      selected=i;
     }
     for(let i=0;i<=end;i++)levels[i].object.visible=i===selected;
    }
   }
  }else previousCamera=null;
  distantInstances?.(embedded||surfaceWater.value===0?camera:null);
 },update(time:number,focus:T.Vector3,camera:T.Vector3,shadowExtent:number,balanced:boolean,highQuality:boolean){
  if(!batchCrowds&&lastPropCamera.distanceToSquared(camera)>36){
   lastPropCamera.copy(camera);updateProps(camera);
  }
  if(embedded&&lastWet!==surfaceWater.value){
   lastWet=surfaceWater.value;
   for(const {material,dry} of wetMaterials)material.roughness=T.MathUtils.lerp(dry,.21,lastWet*.86);
  }
  animation.value=time;shadowPatch.value.set(focus.x,focus.z,balanced?0:shadowExtent);
  if(reflection)(reflection.material as T.ShaderMaterial).uniforms.waterTime.value=time;
  // Distance-controlled flags are independent of viewing direction. Keep a
  // guard band around both eyes so small movements reuse the same survey flags.
  const guard=balanced?3:2;
  if(guard&&previousCullCamera.distanceToSquared(camera)<guard*guard&&previousFocus.distanceToSquared(focus)<guard*guard
    &&previousExtent===shadowExtent&&previousBalanced===balanced&&previousHigh===highQuality)return;
  previousCullCamera.copy(camera);previousFocus.copy(focus);previousExtent=shadowExtent;
  previousBalanced=balanced;previousHigh=highQuality;cullRevision++;
  const castRange=balanced?48:105,receiveRange=balanced?shadowExtent+8:shadowExtent*1.5+15,visibleRange=balanced?640:950;
  for(const tile of surveyRanges){
   const {mesh,center}=tile,radius=tile.radius+guard;
   const distance=Math.min(center.distanceToSquared(camera),center.distanceToSquared(focus));
   if(tile.highCaster)mesh.castShadow=highQuality&&distance<(85+radius)**2;
   else if(tile.caster)mesh.castShadow=(!balanced||!canopyLight||!mesh.userData.foliageCaster)&&distance<(castRange+radius)**2;
   if(tile.receiver)mesh.receiveShadow=distance<(receiveRange+radius)**2;
   if(tile.distant){
    mesh.visible=mesh.userData.understorey
     ?center.distanceToSquared(camera)<(92+radius)**2&&camera.y-focus.y<50
     :distance<(visibleRange+radius)**2;
   }
  }
 },dispose:()=>{if(disposed)return;disposed=true;loadingAssets.abort();
  ready=false;disposeCircuitRoot();
  pavementMap?.dispose();
  garageEnvironment?.dispose();garageMaterials.clear();bayProbe.dispose();people.dispose();puddles.dispose();signals.dispose();lineMap.dispose();terrainNormal.dispose();normal.dispose();grit?.dispose();litter?.dispose();limestone?.dispose();canopyLight?.dispose();if(reflection){reflection.removeFromParent();reflection.geometry.dispose();reflection.dispose();reflection=undefined;}}};
}
