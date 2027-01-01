import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import * as T from 'three';
import {GLTFLoader,type GLTF} from 'three/addons/loaders/GLTFLoader.js';
import {RectAreaLightUniformsLib} from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {BroadcastDirector} from '../src/race/broadcast-camera';
import {ShowroomTurntable,createShowroom} from '../src/race/showroom';
import {SIDE_CAMERA,TrackingCameraRig} from '../src/race/tracking-camera';
import {tracksideMotion} from '../src/race/trackside-motion';
import {createInterpolator} from '../src/race/presentation-motion';
import {createRace} from '../src/race/physics';
import {applyHazard} from '../src/race/race-control';
import {InstantReplay} from '../src/race/instant-replay';
import {getTrack} from '../src/race/track';
import type {RaceState} from '../src/race/types';
import {batchCircuit} from '../src/race/embedded-batches';
import {surfaceEffects} from '../src/race/surface-effects';
import {createSparks,sparkContact} from '../src/race/sparks';
import {pitHoses} from '../src/race/pit-hoses';
import {pitDisplays} from '../src/race/pit-display';
import {pitCrew} from '../src/race/pit-crew';
import {MeshResources} from '../src/race/mesh-resources';
import {wetRoad} from '../src/race/wet-road';
import {wheelStations} from '../src/race/suspension';
import {createRedArrows} from '../src/race/red-arrows';
import {createBritishShow} from '../src/race/british-show';
import {circuitSignals} from '../src/race/circuit-signals';
import {circuitCamera,createScene} from '../src/race/scene';
import {createCar,prepareRaceCars} from '../src/race/car-model';
import {loadCircuit} from '../src/race/circuit-model';
import {constructorKit} from '../src/race/constructor-trim';
import {createSafetyCar} from '../src/race/safety-car-model';
import {embeddedGLB,gzipBytes} from '../src/race/embedded-glb';
import {createReplayMap,replayBounds,visitReplayCars} from '../src/race/replay-map';
import {createReplayScene} from '../src/race/replay-three';
import {archiveMotion,type ReplayMotion} from '../src/race/replay-motion';
import {ARCHIVE_WINDOW_NS,type ReplayDriver,type ReplayPoint,type ReplayTiming} from '../src/race/replay';

const gpu=vi.hoisted(()=>({
 uploads:vi.fn(),renderers:[] as FakeRenderer[],fieldUpdates:vi.fn(),crewUpdates:vi.fn(),weatherUpdates:vi.fn(()=>0),lensDraws:vi.fn(),
}));
vi.mock('three',async importOriginal=>{
 const three=await importOriginal<typeof T>();
 class PMREM {
  fromScene(){gpu.uploads();return new three.WebGLRenderTarget();}
  fromEquirectangular(){return this.fromScene();}
  dispose(){}
 }
 return {...three,WebGLRenderer:function(options:ConstructorParameters<typeof FakeRenderer>[0]){return new FakeRenderer(options);},PMREMGenerator:PMREM};
});
vi.mock('three/addons/loaders/HDRLoader.js',()=>({
 HDRLoader:class {parse(){return {data:new Uint16Array(4),width:1,height:1,type:1016};}},
}));
vi.mock('../src/race/embedded-glb',async importOriginal=>{
 const actual=await importOriginal<typeof import('../src/race/embedded-glb')>();
 return {...actual,embeddedGLB:vi.fn(actual.embeddedGLB),gzipBytes:vi.fn(actual.gzipBytes)};
});
vi.mock('../src/race/car-model',async importOriginal=>{
 const actual=await importOriginal<typeof import('../src/race/car-model')>();
 return {...actual,createCar:vi.fn(actual.createCar)};
});
vi.mock('../src/race/circuit-model',async importOriginal=>{
 const actual=await importOriginal<typeof import('../src/race/circuit-model')>();
 return {...actual,loadCircuit:vi.fn(actual.loadCircuit)};
});
vi.mock('../src/race/constructor-trim',async importOriginal=>{
 const actual=await importOriginal<typeof import('../src/race/constructor-trim')>();
 return {...actual,constructorKit:vi.fn(actual.constructorKit)};
});
vi.mock('../src/race/field-model',()=>({createField:()=>({
 root:new T.Group(),signage:new T.Group(),inkMap:new T.Texture(),loaded:Promise.resolve(),ready:true,update:gpu.fieldUpdates,dispose(){},
})}));
vi.mock('../src/race/pit-crew',()=>({pitCrew:vi.fn(()=>({ready:true,loaded:Promise.resolve(),update:gpu.crewUpdates,dispose(){},warmMeshes(){return [];},warmNextFabric(){},setVisible(){}}))}));
vi.mock('../src/race/liveries',async importOriginal=>{
 const actual=await importOriginal<typeof import('../src/race/liveries')>();
 return {...actual,liveryAtlas:()=>new T.Texture(),helmetLivery:()=>new T.Texture()};
});
vi.mock('../src/race/race-weather',()=>({createRaceWeather:()=>({update:gpu.weatherUpdates,renderLens:gpu.lensDraws,dispose(){}})}));

class FakePath {
 static created=0;
 constructor(){FakePath.created++;}
 moveTo(){}
 lineTo(){}
 closePath(){}
}
class FakeCanvas extends EventTarget {
 clientWidth=800;clientHeight=450;width=0;height=0;
 style={visibility:''};
 setAttribute(){}
 remove(){}
 hasPointerCapture(){return false;}
 context=new Proxy({canvas:this,createRadialGradient:()=>({addColorStop(){}}),createLinearGradient:()=>({addColorStop(){}}),
  createImageData:(w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)}),
  getImageData:(_x:number,_y:number,w:number,h:number)=>({data:new Uint8ClampedArray(w*h*4)})},
  {get(target,key){return Reflect.get(target,key)??(()=>{});}});
 getContext(){return this.context;}
}
class FakeRenderer {
 domElement:FakeCanvas;
 private ratio=1;
 private target:T.WebGLRenderTarget|null=null;
 private lost=false;
 shadowMap={enabled:false,autoUpdate:true,type:T.PCFShadowMap,render(){}};
 capabilities={getMaxAnisotropy:()=>1,maxSamples:4};
 extensions={has:()=>false};
 outputColorSpace=T.SRGBColorSpace;toneMapping=T.NoToneMapping;
 autoClear=true;
 xr={enabled:false};
 debug={checkShaderErrors:true};
 state={buffers:{depth:{setMask(){}}}};
 info={reset(){},render:{},programs:[] as unknown[]};
 renderLists={dispose:vi.fn()};
 context={
  isContextLost:()=>this.lost,getExtension:():{COMPLETION_STATUS_KHR:number}|null=>null,getProgramParameter:()=>true,
  fenceSync:()=>({}),flush(){},deleteSync:vi.fn(),clientWaitSync:()=>0,
  SYNC_GPU_COMMANDS_COMPLETE:1,TIMEOUT_EXPIRED:2,
 };
 constructor({canvas=new FakeCanvas()}={}){this.domElement=canvas;gpu.renderers.push(this);}
 compile=vi.fn();
 render=vi.fn((_scene:T.Object3D,_camera:T.Camera)=>{});
 dispose=vi.fn();
 forceContextLoss=vi.fn();
 getContext(){return this.context;}
 getRenderTarget(){return this.target;}
 setRenderTarget(target:T.WebGLRenderTarget|null){this.target=target;}
 setPixelRatio(ratio:number){this.ratio=ratio;}
 getPixelRatio(){return this.ratio;}
 setSize(w:number,h:number){this.domElement.width=w;this.domElement.height=h;}
 getScissor(rect:T.Vector4){return rect.set(0,0,this.domElement.width,this.domElement.height);}
 getScissorTest(){return false;}
 setScissor(){}
 setScissorTest(){}
 initTexture(){}
 clear(){}
 lose(){this.lost=true;const e=new Event('webglcontextlost',{cancelable:true});this.domElement.dispatchEvent(e);return e;}
 restore(){this.lost=false;this.domElement.dispatchEvent(new Event('webglcontextrestored'));}
}

function setDocument(){
 vi.stubGlobal('Path2D',FakePath);
 vi.stubGlobal('document',{createElement:()=>new FakeCanvas(),createElementNS:()=>new EventTarget()});
}
function drivers(){
 return [1,2].map(number=>({number,code:'D'+number,name:'Driver '+number,team:'Team',color:'#ff0000',
  laps:[],stints:[],pits:[],positions:[],gaps:[],end:2000,out:false,finish:number} satisfies ReplayDriver));
}
function timing():ReplayTiming{
 return {id:'2026-monza-race',circuit:'Monza',name:'Monza',year:2026,date:'2026-09-10',laps:1,duration:1_100_000,
  archiveStartNs:0,drivers:drivers(),control:[],weather:[]};
}
const outline:ReplayPoint[]=[[0,0,0],[40,0,0],[40,20,0],[0,20,0]];
function motion(point:ReplayMotion['point']):ReplayMotion{
 return {track:outline,point,loading:()=>'',prepare(){},dispose(){},telemetry:()=>null};
}
function snapshot(time:number,field=true){
 const race=createRace(2);
 race.phase='racing';race.time=time;race.tick=Math.round(time*120);
 if(!field)race.field=[];
 return {race,speed:1,physicsHz:120} as RaceState;
}
function gltf(scene:T.Group){return {scene,scenes:[scene]} as GLTF;}
const settle=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

beforeEach(()=>{gpu.renderers.length=0;gpu.uploads.mockClear();});
afterEach(()=>{
 vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();
 for(const fn of [createCar,loadCircuit,constructorKit,embeddedGLB,gzipBytes])vi.mocked(fn).mockReset();
});

describe('camera cuts and presentation',()=>{
 it('ends a stale incident cut after a clock rewind',()=>{
  const director=new BroadcastDirector();
  expect(director.update(20_000,true)).toBe('trackside');
  expect(director.update(100)).toBe('side');
  expect(director.update(200,true)).toBe('trackside');
 });

 it('keeps the previous angle on pause and resumes without integrating a tab gap',()=>{
  const turntable=new ShowroomTurntable();
  expect(turntable.update(4000)).toBe(0);
  expect(turntable.update(4100)).toBeCloseTo(.01);
  turntable.setRunning(false);
  expect(turntable.update(5000)).toBeCloseTo(.01);
  turntable.setRunning(true);
  expect(turntable.update(5100)).toBeCloseTo(.01);
  expect(turntable.update(10_000)).toBeCloseTo(.01);
  expect(turntable.update(10_100,false)).toBeCloseTo(.01);
  expect(turntable.update(10_200)).toBeCloseTo(.02);
 });

 it('only uses authored shots on their circuits',()=>{
  expect(circuitCamera('maggotts','monza')).toBe('side');
  expect(circuitCamera('strip','silverstone')).toBe('side');
  expect(circuitCamera('wing','silverstone')).toBe('wing');
  expect(circuitCamera('sphere','las-vegas')).toBe('sphere');
  expect(circuitCamera('cockpit-a','monza')).toBe('cockpit-a');
 });

 it('keeps a full lens offset when the look-ahead chord collapses',()=>{
  const track={...getTrack('monza'),pointAt:()=>({x:1,z:2}),tangentAt:()=>({x:1,z:0})};
  const rig=new TrackingCameraRig(SIDE_CAMERA);
  const a={distance:0,offset:0};
  rig.update(track,a,a,()=>0,20);
  expect(rig.position.toArray()).toEqual([-9,14.5,28]);
  rig.update(track,{...a,distance:Infinity},a,()=>0,40);
  expect(rig.position.toArray()).toEqual([-9,14.5,28]);
 });

 it('keeps exact packet cars read-only when the field appears and disappears across frames',()=>{
  const sample=createInterpolator(.05);
  const a=snapshot(1),missing=snapshot(1.1,false),b=snapshot(1.2),c=snapshot(1.3);
  const previous=a.race.field[0];
  Object.freeze(previous);
  sample.push(a,1000);sample.push(missing,1100);
  expect(sample(missing,1100,1100).field[0]).toBe(previous);
  sample.push(b,1200);sample.push(c,1300);
  expect(sample(c,1300,1300).field[0]).not.toBe(previous);
 });

 it('separates pit wall and spectator shaders and distinguishes garage clothing variants',()=>{
  const {bind}=tracksideMotion(true,'las-vegas',[]);
  const key=(name:string)=>{const m=new T.MeshStandardMaterial();m.name=name;bind(m);return m.customProgramCacheKey();};
  expect(key('PitWallEngineer')).not.toBe(key('SpectatorCoat'));
  expect(key('GarageUniform')).not.toBe(key('PitCrewUniform'));
  expect(key('SpectatorHat')).not.toBe(key('SpectatorCoat'));
 });
});

describe('rendering lifecycles',()=>{
 function raceScene(mode:string){
  vi.stubEnv('MCP_APP',mode==='embedded'?'true':'false');
  setDocument();
  vi.stubGlobal('devicePixelRatio',1);vi.stubGlobal('location',{search:''});vi.stubGlobal('matchMedia',()=>({matches:false}));
  const disconnect=vi.fn();
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect=disconnect;});
  let rafId=0;
  const frames=new Map<number,FrameRequestCallback>(),cancel=vi.fn((id:number)=>frames.delete(id));
  vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>{frames.set(++rafId,callback);return rafId;});
  vi.stubGlobal('cancelAnimationFrame',cancel);
  vi.mocked(gzipBytes).mockResolvedValue(new ArrayBuffer(8));
  vi.mocked(createCar).mockImplementation(()=>{
   const root=new T.Group(),chassis=new T.Group();root.add(chassis);
   return {root,chassis,ready:true,loaded:Promise.resolve(),error:null,setFinish(){},setMirror(){},setMirrorVisible(){},setLodRange(){},update(){},dispose(){}} as ReturnType<typeof createCar>;
  });
  const reset=vi.fn(),dispose=vi.fn(),restoreEnvironment=vi.fn();
  vi.mocked(loadCircuit).mockReturnValue({ready:true,loaded:Promise.resolve(),heightAt:()=>0,update(){},viewDetail(){},shadowSamples(){return [];},dispose,restoreEnvironment,mirrorObjects:[],
   puddles:{visible:{value:0},reset},people:{update(){}},signals:{update:()=>'GREEN'},
  } as unknown as ReturnType<typeof loadCircuit>);
  const container={clientWidth:800,clientHeight:450,append(){},classList:{toggle(){},remove(){}}} as unknown as HTMLElement;
  const view=createScene(container,getTrack('monza'));
  const renderer=gpu.renderers[0],race=snapshot(4,false).race;
  async function present(start:number){
   for(let i=1;i<12&&!view.ready;i++){
    const now=start+16*i;
    const pending=[...frames.values()];frames.clear();
    for(const frame of pending)frame(now);
    await settle();
    view.render(race,now);
   }
  }
  return {view,renderer,race,frames,cancel,reset,restoreEnvironment,disconnect,dispose,present};
 }
 it.each(['standalone','embedded'])('rebuilds the %s venue after context loss and disposes its observers and renderer once',async mode=>{
  const {view,renderer,race,frames,cancel,reset,restoreEnvironment,disconnect,dispose,present}=raceScene(mode);
  await settle();
  renderer.info.programs=[{program:{},getUniforms(){},getAttributes(){}}];
  renderer.context.getExtension=vi.fn(()=>({COMPLETION_STATUS_KHR:1}));
  renderer.context.getProgramParameter=()=>false;
  view.render(race,1000);
  expect(frames.size).toBe(1);
  expect(renderer.lose().defaultPrevented).toBe(true);
  expect(cancel).toHaveBeenCalledOnce();
  renderer.info.programs=[];
  renderer.restore();
  await settle();
  expect(gpu.uploads).toHaveBeenCalledTimes(2);
  expect(reset).toHaveBeenCalledOnce();
  expect(restoreEnvironment).toHaveBeenCalledOnce();
  const before=renderer.render.mock.calls.length;
  view.render(race,1016);
  expect(view.ready).toBe(false);
  await settle();
  await present(1016);
  expect(view.ready).toBe(true);
  expect(renderer.render.mock.calls.length).toBeGreaterThan(before);
  const validFrames=renderer.render.mock.calls.length;
  view.render({...race,cars:{...race.cars,a:{...race.cars.a,heading:NaN}}},1140);
  expect(renderer.render.mock.calls).toHaveLength(validFrames);
  renderer.lose();
  view.render(race,1200);
  expect(view.ready).toBe(false);
  renderer.restore();
  await settle();
  view.render(race,1216);
  expect(view.ready).toBe(false);
  await settle();
  await present(1216);
  expect(view.ready).toBe(true);
  view.dispose();view.dispose();
  const after=renderer.render.mock.calls.length;
  view.render(race,1500);renderer.restore();
  expect(renderer.render.mock.calls).toHaveLength(after);
  expect(gpu.uploads).toHaveBeenCalledTimes(3);
  expect(disconnect).toHaveBeenCalledOnce();expect(dispose).toHaveBeenCalledOnce();
  expect(renderer.dispose).toHaveBeenCalledOnce();expect(renderer.forceContextLoss).toHaveBeenCalledOnce();
 });

 it('never uploads a temporary circuit board after the real kit has replaced it',async()=>{
  vi.spyOn(FakeRenderer.prototype,'getContext').mockImplementation(function(this:FakeRenderer){
   this.context.getExtension=()=>({COMPLETION_STATUS_KHR:1});return this.context;
  });
  const {view,renderer,race,present}=raceScene('embedded');
  const circuit=vi.mocked(loadCircuit),scene=circuit.mock.calls.at(-1)![0];
  let ready=false;
  Object.defineProperty(circuit.mock.results.at(-1)!.value,'ready',{get:()=>ready});
  const fallback=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial());
  scene.add(fallback);
  await settle();view.render(race,1000);
  expect(renderer.compile.mock.calls.some(([frame])=>frame.children.includes(fallback))).toBe(true);
  fallback.removeFromParent();fallback.geometry.dispose();fallback.material.dispose();
  const wall=new T.Mesh(new T.PlaneGeometry(),new T.MeshBasicMaterial());
  scene.add(wall);ready=true;
  const submitted=new Set<T.Object3D>();
  renderer.render.mockImplementation((frame,camera)=>{
   if(camera.name==='Shader warmup')for(const mesh of frame.children)submitted.add(mesh);
  });
  await present(1000);expect(view.ready).toBe(true);
  expect(submitted.has(wall)).toBe(true);
  expect(submitted.has(fallback)).toBe(false);
  view.dispose();
 });

 it('stages a late pit rig across frames before displaying it, including during a pause',async()=>{
  const parts=Array.from({length:18},(_,i)=>new T.InstancedMesh(
   i===0?new T.BoxGeometry():new T.PlaneGeometry(),new T.MeshStandardMaterial(),2));
  const kit={ready:false,loaded:Promise.resolve(),update:vi.fn(),dispose(){},setVisible:vi.fn(),
   warmMeshes(){return this.ready?parts:[];},warmNextFabric(){}};
  vi.mocked(pitCrew).mockReturnValueOnce(kit as unknown as ReturnType<typeof pitCrew>);
  const {view,renderer,race,present}=raceScene('embedded');
  await settle();await present(1000);expect(view.ready).toBe(true);
  const replay=new InstantReplay([race],1300);replay.paused=true;
  view.render(race,1300,replay);
  const uploaded=new Set<T.Object3D>(),compiled=new Set<T.Object3D>();
  renderer.compile.mockImplementation((group:T.Group)=>{
   for(const part of parts)if(group.children.includes(part))compiled.add(part);
  });
  renderer.render.mockImplementation((group,camera)=>{
   for(const part of parts)if(group.children.includes(part)){
    expect(camera.name).toBe('Shader warmup');
    expect(compiled.has(part)).toBe(true);
    expect(part.count).toBe(1);
    // A multi-group mesh keeps its original ranges for every material.
    expect(part.geometry.drawRange.count).toBe(part===parts[0]?Infinity:3);
    uploaded.add(part);
   }
  });
  kit.ready=true;kit.update.mockClear();
  for(let step=1;step<=24;step++){
   view.render(race,1300+step*16,replay);
   if(step===1)expect(compiled.size).toBeLessThan(parts.length);
   if(kit.setVisible.mock.lastCall?.[0]===true)break;
   expect(kit.setVisible).toHaveBeenLastCalledWith(false);
   expect(kit.update).not.toHaveBeenCalled();
  }
  expect(uploaded.size).toBe(parts.length);
  expect(kit.setVisible).toHaveBeenLastCalledWith(true);
  expect(kit.update).toHaveBeenCalled();
  const calls=renderer.render.mock.calls.length;
  view.render(race,1800,replay);expect(renderer.render.mock.calls).toHaveLength(calls);
  for(const part of parts){
   expect(part.count).toBe(2);expect(part.geometry.drawRange.count).toBe(Infinity);
   part.dispose();part.geometry.dispose();part.material.dispose();
  }
  view.dispose();
 });

 it.each(['standalone','embedded'])('finishes loading a safety car in a paused %s shot and then stops redrawing',async mode=>{
  const {view,renderer,race,present}=raceScene(mode);
  view.setMode('chase-a');
  await settle();await present(1000);expect(view.ready).toBe(true);
  vi.mocked(embeddedGLB).mockResolvedValueOnce(gltf(new T.Group()));
  applyHazard(race,getTrack('monza'),{kind:'safety-car',when:'now'});
  const replay=new InstantReplay([race],1300);replay.paused=true;
  view.setMode('safety');view.render(race,1300,replay);
  expect(view.activeCamera).toBe('chase-a');
  expect(view.info.safetyCarOnTrack).toBe(false);
  await settle();
  const shader={program:{},getUniforms:vi.fn(),getAttributes:vi.fn()};
  renderer.context.getExtension=()=>({COMPLETION_STATUS_KHR:1});
  renderer.context.getProgramParameter=()=>false;
  renderer.compile.mockImplementationOnce(()=>renderer.info.programs.push(shader));
  view.render(race,1316,replay);
  expect(view.activeCamera).toBe('chase-a');
  expect(shader.getUniforms).not.toHaveBeenCalled();
  expect(view.info.safetyCarReady).toBe(false);
  expect(view.info.safetyCarOnTrack).toBe(false);
  renderer.context.getProgramParameter=()=>true;
  view.render(race,1332,replay);
  expect(shader.getUniforms).toHaveBeenCalledOnce();
  expect(view.info.safetyCarReady).toBe(true);
  expect(view.info.safetyCarOnTrack).toBe(true);expect(view.activeCamera).toBe('safety');
  const calls=renderer.render.mock.calls.length;
  view.render(race,1348,replay);
  expect(renderer.render.mock.calls).toHaveLength(calls);
  view.dispose();
 });

 it('never draws unbound showroom contact shadows and disposes the reflector geometry',async()=>{
  let complete:Parameters<T.TextureLoader['load']>[1];
  const initUniforms=vi.spyOn(RectAreaLightUniformsLib,'init');
  const load=vi.spyOn(T.TextureLoader.prototype,'load').mockImplementation((_url,callback)=>{complete=callback;return new T.Texture();});
  const studio=createShowroom(new T.WebGLRenderer());
  const shadow=studio.scene.children.find(o=>o instanceof T.Mesh&&o.material instanceof T.ShaderMaterial&&'ao' in o.material.uniforms)!;
  const mirror=studio.scene.children.find(o=>o instanceof T.Mesh&&o.type==='Reflector') as T.Mesh;
  const release=vi.spyOn(mirror.geometry,'dispose');
  expect(shadow.visible).toBe(false);
  studio.dispose();studio.dispose();
  expect(release).toHaveBeenCalledOnce();
  const late=new T.Texture(),dispose=vi.spyOn(late,'dispose');
  complete!(late as T.Texture<HTMLImageElement>);
  expect(await studio.contactReady).toBe(false);
  expect(dispose).toHaveBeenCalledOnce();
  const recessed=createShowroom(new T.WebGLRenderer(),-.1);
  expect(await recessed.contactReady).toBe(false);
  expect(load).toHaveBeenCalledOnce();
  expect(initUniforms).toHaveBeenCalledOnce();
  recessed.dispose();
 });

 it('renders only the selected showroom car and pauses track effects until leaving',async()=>{
  vi.stubEnv('MCP_APP','false');
  setDocument();
  vi.stubGlobal('devicePixelRatio',1);vi.stubGlobal('location',{search:''});vi.stubGlobal('matchMedia',()=>({matches:false}));
  vi.stubGlobal('ResizeObserver',class {observe(){} disconnect(){}});
  vi.spyOn(T.TextureLoader.prototype,'load').mockReturnValue(new T.Texture());
  vi.mocked(gzipBytes).mockResolvedValue(new ArrayBuffer(8));
  const cars=['a','b'].map(()=>{
   const root=new T.Group(),chassis=new T.Group();root.add(chassis);
   return {root,chassis,ready:true,loaded:Promise.resolve(),error:null,setFinish(){},setMirror(){},setMirrorVisible(){},setLodRange(){},update:vi.fn(),dispose(){}};
  });
  vi.mocked(createCar).mockImplementation(team=>cars[team==='a'?0:1] as ReturnType<typeof createCar>);
  const venue=vi.fn(),crowd=vi.fn(),puddles=vi.fn();
  vi.mocked(loadCircuit).mockReturnValue({ready:true,loaded:Promise.resolve(),heightAt:()=>0,update:venue,viewDetail(){},shadowSamples(){return [];},dispose(){},
   puddles:{visible:{value:0},update:puddles},people:{update:crowd},signals:{update:()=>'GREEN'},
  } as unknown as ReturnType<typeof loadCircuit>);
  const container={clientWidth:800,clientHeight:450,append(){},classList:{toggle(){},remove(){}}} as unknown as HTMLElement;
  const view=createScene(container,getTrack('monza'));
  try{
   const [carA,carB]=cars,trackScene=carA.root.parent;
   const addedA=vi.fn(),addedB=vi.fn();
   carA.root.addEventListener('added',addedA);
   carB.root.addEventListener('added',addedB);
   const race=snapshot(4,false).race;
   view.setMode('showroom');
   await settle();
   view.render(race,1000);
   await settle();
   const updates=[venue,crowd,puddles,gpu.fieldUpdates,gpu.crewUpdates,gpu.weatherUpdates,gpu.lensDraws];
   for(const update of updates)update.mockClear();
   view.render(race,1016);
   view.render(race,1032);
   expect(view.ready).toBe(true);
   expect(addedA).toHaveBeenCalledOnce();
   expect(carA.update).toHaveBeenCalledTimes(2);
   expect(carB.update).not.toHaveBeenCalled();
   const studio=carA.root.parent;
   expect(studio).not.toBe(trackScene);
   view.setStudioSeat('b');
   view.render(race,1048);
   view.render(race,1064);
   expect(addedB).toHaveBeenCalledOnce();
   expect(carB.root.parent).toBe(studio);
   expect(carA.root.parent).toBe(trackScene);
   for(const update of updates)expect(update).not.toHaveBeenCalled();
   view.setMode('side');
   view.render(race,1080);
   expect(carB.root.parent).toBe(trackScene);
   for(const update of [venue,crowd,gpu.fieldUpdates,gpu.crewUpdates,gpu.weatherUpdates,gpu.lensDraws])expect(update).toHaveBeenCalled();
  }finally{view.dispose();}
 });

 it('releases venue source geometry detached before a loader failure',async()=>{
  setDocument();
  vi.spyOn(console,'error').mockImplementation(()=>{});
  vi.spyOn(T.TextureLoader.prototype,'load').mockReturnValue(new T.Texture());
  vi.mocked(gzipBytes).mockResolvedValue(new ArrayBuffer(8));
  const root=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());
  root.add(mesh);
  const dispose=vi.spyOn(mesh.geometry,'dispose');
  root.updateMatrixWorld=()=>{mesh.removeFromParent();throw Error('damaged asset');};
  vi.spyOn(GLTFLoader.prototype,'parseAsync').mockResolvedValue(gltf(root));
  const scene=new T.Scene(),circuit=loadCircuit(scene,getTrack('monza'),new T.PMREMGenerator(new T.WebGLRenderer()),1);
  await circuit.loaded;
  expect(circuit.ready).toBe(false);expect(circuit.error).toContain('damaged asset');
  expect(dispose).toHaveBeenCalledOnce();
  circuit.dispose();expect(scene.children).toHaveLength(0);
 });

 it('retries a failed car template and updates the newly selected model before the same draw',async()=>{
  setDocument();
  const template=()=>{
   const root=new T.Group(),chassis=new T.Group();chassis.name='Chassis';
   const panel=new T.Mesh(new T.BoxGeometry(1,.2,1),new T.MeshStandardMaterial());panel.name='Chassis_TwoToneCover';chassis.add(panel);
   for(const wheel of wheelStations){const hub=new T.Group();hub.name=wheel.name;root.add(hub);}
   const floor=new T.Group(),floorPanel=new T.Mesh(new T.BoxGeometry(1,.2,1),new T.MeshStandardMaterial());
   floor.name='Floor';floorPanel.name='Floor_Carbon';floor.add(floorPanel);
   root.add(chassis,floor);
   return root;
  };
  const kit=new T.Group(),contact=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());contact.name='Contact';kit.add(contact);
  vi.mocked(constructorKit).mockResolvedValue(kit);
  vi.mocked(embeddedGLB).mockRejectedValueOnce(Error('temporary')).mockResolvedValue(gltf(template()));
  await expect(prepareRaceCars()).rejects.toThrow('temporary');
  await prepareRaceCars();
  expect(embeddedGLB).toHaveBeenCalledTimes(3);
  vi.spyOn(T.TextureLoader.prototype,'load').mockImplementation(()=>new T.Texture());
  const track=getTrack('monza'),car=createCar('a',track,new T.Texture(),geometry=>geometry.clone());
  await car.loaded;expect(car.ready).toBe(true);
  const lod=car.chassis.children.find(o=>o instanceof T.LOD)!;
  const camera=new T.PerspectiveCamera();camera.position.set(0,0,100);camera.updateMatrixWorld();
  const telemetry=snapshot(5,false).race.cars.a;
  telemetry.distance=500;telemetry.steering=.2;
  car.update(telemetry,false,false,125);
  car.root.updateMatrixWorld(true);lod.update(camera);
  const hub=lod.levels[1].object.getObjectByName('FrontL')!;
  expect(hub.position.length()).toBeGreaterThan(1);
  expect(Math.abs(hub.quaternion.w)).toBeLessThan(.999);
  const parsedShell=new TextEncoder().encode(JSON.stringify({points:[[0,0,0],[1,0,0],[1,1,0]],faces:[[0,1,2]]}));
  vi.mocked(gzipBytes).mockResolvedValueOnce(parsedShell.buffer);
  car.setFinish('wireframe');
  await settle();
  const rig=lod.levels[0].object,body=rig.getObjectByName('Chassis_TwoToneCover')!;
  expect(body.children.filter(o=>o instanceof T.LineSegments)).toHaveLength(0);
  expect(rig.getObjectByName('Floor_Carbon')!.children.some(o=>o instanceof T.LineSegments)).toBe(true);
  car.dispose();expect(car.ready).toBe(false);
 });

 it('aborts and disposes the safety car without attaching a late asset',async()=>{
  let complete:((asset:GLTF)=>void)|undefined;
  vi.mocked(embeddedGLB).mockReturnValueOnce(new Promise(resolve=>{complete=resolve;}));
  const scene=new T.Scene(),safety=createSafetyCar();scene.add(safety.car);
  expect(safety.car.visible).toBe(false);
  const part=safety.car.children.find(o=>o instanceof T.Mesh)!;
  const released=vi.spyOn(part.geometry,'dispose');
  const late=new T.Group(),part2=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());late.add(part2);
  const dropped=vi.spyOn(part2.geometry,'dispose');
  safety.dispose();safety.dispose();complete!(gltf(late));
  await settle();
  expect(vi.mocked(embeddedGLB).mock.calls[0][2]?.aborted).toBe(true);
  expect(released).toHaveBeenCalledOnce();expect(dropped).toHaveBeenCalledOnce();
  expect(safety.car.children).toHaveLength(0);expect(scene.children).toHaveLength(0);
 });

 it('drops parsed GLB resources on late abort and accepts short uncompressed payloads',async()=>{
  expect((await gzipBytes('data:application/octet-stream;base64,QQ==')).byteLength).toBe(1);
  const abort=new AbortController(),root=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());
  root.add(mesh);
  const released=vi.spyOn(mesh.geometry,'dispose');
  vi.spyOn(GLTFLoader.prototype,'parseAsync').mockImplementation(async()=>{abort.abort();return gltf(root);});
  await expect(embeddedGLB('data:application/octet-stream;base64,QQ==',false,abort.signal)).rejects.toMatchObject({name:'AbortError'});
  expect(released).toHaveBeenCalledOnce();
 });
});

describe('circuits and effects',()=>{
 it('keeps separated layer masks when batching a venue material',()=>{
  const root=new T.Group(),material=new T.MeshStandardMaterial(),geometry=new T.BoxGeometry();
  material.name='Asphalt';
  for(let i=0;i<16;i++){
   const mesh=new T.Mesh(geometry,material);
   mesh.layers.set(i%2+1);mesh.position.x=i;root.add(mesh);
  }
  root.updateMatrixWorld(true);
  const batches=batchCircuit(root);
  expect(batches.map(batch=>batch.layers.mask)).toEqual([2,4]);
  for(const batch of batches)batch.dispose();
  geometry.dispose();material.dispose();
 });

 it('suppresses reflections below the wet plane and drops the stale texture on reset',()=>{
  const map=wetRoad(),world=new T.Scene(),camera=new T.PerspectiveCamera(),centre=new T.Vector3(0,1,0);
  const renderer=new T.WebGLRenderer(),fake=gpu.renderers[0];
  camera.position.set(1,2,6);camera.lookAt(centre);camera.updateMatrixWorld();
  map.update(renderer,world,camera,centre,0,1,true);
  expect(fake.render).toHaveBeenCalledOnce();expect(map.width).toBe(512);
  camera.position.y=.5;camera.updateMatrixWorld();
  map.update(renderer,world,camera,centre,16,1,false);
  expect(map.width).toBe(0);expect(map.image.value).toBeNull();
  map.dispose();map.dispose();
  camera.position.y=2;camera.updateMatrixWorld();
  map.update(renderer,world,camera,centre,32,1,true);
  expect(fake.render).toHaveBeenCalledOnce();
 });

 it('keeps projected puddles on the visible side of an uphill road',()=>{
  const map=wetRoad(),world=new T.Scene(),camera=new T.PerspectiveCamera();
  const renderer=new T.WebGLRenderer(),centre=new T.Vector3(0,1,0),normal=new T.Vector3(0,1,-.15).normalize();
  // A following camera is lower than the car on an uphill, but above the road.
  camera.position.set(0,.7,-7);camera.lookAt(centre);camera.updateMatrixWorld();
  map.update(renderer,world,camera,centre,0,1,true,normal);
  expect(map.width).toBe(512);
  expect(map.matrix.value.elements.every(Number.isFinite)).toBe(true);
  camera.position.set(0,1.4,7);camera.lookAt(centre);camera.updateMatrixWorld();
  map.update(renderer,world,camera,centre,16,1,false,normal);
  expect(map.width).toBe(0);
  map.dispose();
 });

 it('preserves skid marks through a clock gap and replays barrier dust after a restart',()=>{
  const scene=new T.Scene(),track=getTrack('monza'),effects=surfaceEffects(scene,track,()=>0);
  const race=snapshot(1,false).race,car=race.cars.a;
  const [smoke,marks]=scene.children as [T.Mesh,T.InstancedMesh];
  expect(smoke.visible).toBe(false);
  Object.assign(car,{offset:0,distance:200,speed:45,lockup:.8});
  effects.update(race,720);
  race.time=1.1;car.distance+=3;effects.update(race,720);
  expect(marks.count).toBe(4);
  race.time=15;car.lockup=0;effects.update(race,720);
  expect(marks.count).toBe(4);expect(smoke.visible).toBe(false);
  race.time=1.2;car.lastImpact={source:'BARRIER',time:1.2};
  effects.update(race,720);expect(marks.count).toBe(0);expect(smoke.visible).toBe(true);
  race.time=1;effects.update(race,720);expect(smoke.visible).toBe(false);
  race.time=1.2;effects.update(race,720);expect(smoke.visible).toBe(true);
  race.phase='finished';effects.update(race,720);expect(smoke.visible).toBe(false);
  effects.dispose();
 });

 it('keeps sparks within their GPU mesh capacities and hides them after racing',()=>{
  const scene=new T.Scene(),track=getTrack('monza'),sparks=createSparks(scene,track,()=>0);
  const race=snapshot(1).race;
  let station=0;
  while(station<track.LENGTH&&sparkContact(110,station,'none',track)<=.06)station++;
  expect(station).toBeLessThan(track.LENGTH);
  for(const car of [race.cars.a,race.cars.b,...race.field])Object.assign(car,{distance:station,speed:110,offset:0,pit:'none'});
  race.field.push({...race.field[0]});
  sparks.update(race);
  const [streaks,glow]=scene.children as T.InstancedMesh[];
  expect(streaks.count).toBeGreaterThan(0);
  expect(glow.count).toBe(glow.instanceMatrix.count);
  expect(sparkContact(70,Infinity)).toBe(0);
  race.phase='lobby';sparks.update(race);
  expect(streaks.count).toBe(0);expect(glow.count).toBe(0);
  sparks.dispose();
 });

 it('forms a hose ring on a straight tangent and resets motion when moving to another bay',()=>{
  const hoses=pitHoses();
  const outlet=new T.Vector3(),gun=new T.Vector3(0,-.44,2);
  hoses.connect(0,outlet,gun,0,1);
  const position=hoses.mesh.geometry.getAttribute('position');
  const first=new T.Vector3().fromBufferAttribute(position,12*8),opposite=new T.Vector3().fromBufferAttribute(position,12*8+4);
  expect(first.distanceTo(opposite)).toBeCloseTo(.032,5);
  hoses.reset();
  hoses.connect(0,outlet,new T.Vector3(3,-.44,2),1,1.05);
  const fresh=pitHoses();
  fresh.connect(0,outlet,new T.Vector3(3,-.44,2),1,1.05);
  expect(position.array).toEqual(fresh.mesh.geometry.getAttribute('position').array);
  hoses.dispose();fresh.dispose();
 });

 it('pauses Silverstone artwork on reduced motion and time gaps while retaining race updates',()=>{
  setDocument();
  const race=snapshot(0,false).race,track=getTrack('silverstone');
  const show=createBritishShow(new T.Vector3(),0);
  show.update(race,track,30,false);
  show.update(race,track,30.125,false);
  expect(show.material.uniforms.seconds.value).toBe(.125);
  show.update(race,track,630,false,true);
  expect(show.material.uniforms.seconds.value).toBe(.125);
  show.update(race,track,630.125,true,true);
  expect(show.programme).toBe('CHEQUERED FLAG');
  expect(show.material.uniforms.transition.value).toBe(1);
  show.update(race,track,635,true);
  expect(show.material.uniforms.seconds.value).toBe(.125);
  show.material.dispose();
 });

 it('starts the flypast hidden and resets its clock on a rewind',()=>{
  const scene=new T.Scene(),jets=createRedArrows(scene),race=snapshot(1,false).race;
  expect(scene.children[0].visible).toBe(false);
  jets.update(race,100,false,false);
  jets.update(race,107,false,false);
  expect(jets.flightSeconds).toBe(7);
  jets.update(race,10,false,false);
  expect(jets.flightSeconds).toBe(0);
  jets.dispose();
 });

 it('shares one clock texture across the eleven teams through holds, release and replay',()=>{
  setDocument();
  const root=new T.Group(),clocks=pitDisplays(root,getTrack('spa-francorchamps'));
  const {mesh}=clocks,cam=new T.Vector3(),map=mesh.material.map!;
  const state=mesh.geometry.getAttribute('pitState') as T.InstancedBufferAttribute;
  expect(mesh.count).toBe(11);
  const version=map.version,car=snapshot(1,false).race.cars.a;
  Object.assign(car,{pit:'stopped',pitTime:2.95,releaseDelay:.35});
  clocks.update('Ferrari',cam,car,'HAM');
  const i=Array.from({length:mesh.count},(_,j)=>j).find(j=>state.getX(j)===295)!;
  expect(state.getZ(i)).toBe(15);
  const held=state.getY(i),upload=state.version;
  clocks.update('Ferrari',cam,car,'HAM');
  expect(state.version).toBe(upload);
  car.pit='exit';delete car.releaseDelay;clocks.update('Ferrari',cam,car,'HAM');
  expect(state.getY(i)).not.toBe(held);
  expect(state.getX(i)).toBe(295);
  car.pit='stopped';car.pitTime=.54;clocks.update('Ferrari',cam,car,'HAM');
  expect(state.getX(i)).toBe(54);expect(state.getZ(i)).toBe(0);
  clocks.update('Ferrari',cam);
  expect(state.getX(i)).toBe(-1);
  expect(map.version).toBe(version);
  new MeshResources().collect(root).dispose();
 });

 it('keeps the timing bridge cached and awards a corrected finish inside a single second',()=>{
  setDocument();
  const scene=new T.Scene(),kit=new T.Group(),root=new T.Group(),track=getTrack('monza');
  const signals=circuitSignals(scene,track,()=>0);
  for(const name of ['timing','video-wall']){
   const mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial());
   mesh.name=name;kit.add(mesh);
  }
  signals.install(root,kit,{ground:()=>0,develop(){}} as unknown as Parameters<typeof signals.install>[2]);
  const race=snapshot(100,false).race,cam=new T.Vector3(),finish=race.laps*track.LENGTH;
  const [,live,tower,,bridge]=signals.textures;
  const write=vi.fn();
  Object.assign(bridge.image.getContext('2d')!,{fillText:write});
  race.cars.a.distance=finish-100;race.cars.b.distance=finish-104;
  signals.update(race,cam,0);
  expect(write).toHaveBeenCalledWith('LAST LAP',384,48,232);
  const version=bridge.version;
  race.time=100.15;signals.update(race,cam,160);
  expect(bridge.version).toBe(version);
  Object.assign(race.cars.a,{distance:finish+5,finishTime:105,penalty:5});
  signals.update(race,cam,200,true);
  expect(write).toHaveBeenLastCalledWith('P1 HAM',384,48,230);
  const placed=tower.version;
  Object.assign(race.cars.b,{distance:finish,finishTime:100.25});
  race.time=100.25;signals.update(race,cam,250,true);
  expect(write).toHaveBeenLastCalledWith('P1 RUS',384,48,230);
  expect(tower.version).toBe(placed+1);
  const final=bridge.version,screen=live.version;
  race.time=101;signals.update(race,new T.Vector3(50_000,0,0),1000,true);
  expect(bridge.version).toBe(final);
  expect(live.version).toBe(screen);
  expect(root.children.every(o=>!o.visible)).toBe(true);
  signals.dispose();
 });

 it('refreshes the pit exit signal on a same-second phase change and a missed television on approach',()=>{
  setDocument();vi.stubEnv('MCP_APP','true');
  const scene=new T.Scene(),track=getTrack('monza'),signals=circuitSignals(scene,track,()=>0);
  const stop=new T.MeshStandardMaterial(),go=new T.MeshStandardMaterial();
  stop.name='PitExitStop';go.name='PitExitGo';signals.bind(stop);signals.bind(go);
  const race=snapshot(0,false).race,far=new T.Vector3(20_000,20_000,20_000);
  race.phase='lights';signals.update(race,far,0);expect(stop.emissiveIntensity).toBe(2.1);
  race.phase='racing';signals.update(race,far,16);expect(go.emissiveIntensity).toBe(2.1);
  const live=signals.textures[1],version=live.version;
  race.time=1;signals.update(race,far,1000);expect(live.version).toBe(version);
  const site=track.pointAt(1010,-40);
  signals.update(race,new T.Vector3(site.x,5,site.z),1020);expect(live.version).toBe(version+1);
  signals.dispose();stop.dispose();go.dispose();
 });
});

describe('historical replay rendering',()=>{
 it('skips invalid positions and draws the selected car last',()=>{
  const race=timing(),visited:number[]=[];
  visitReplayCars(race,motion(n=>[n,0,0]),100,1,driver=>visited.push(driver.number));
  expect(visited).toEqual([2,1]);
  visited.length=0;
  visitReplayCars(race,motion(n=>n===1?[NaN,0,0]:[n,0,0]),100,1,driver=>visited.push(driver.number));
  expect(visited).toEqual([2]);
 });

 it('handles invalid outlines and caches the 2D screen path until resize',()=>{
  expect(replayBounds([[1,2,0],[1,2,1]])).toBeNull();
  expect(replayBounds([[0,0,0],[1,NaN,0]])).toBeNull();
  setDocument();FakePath.created=0;
  const race=timing(),data=motion(()=>[2,3,0]),canvas=new FakeCanvas();
  expect(()=>createReplayScene(canvas as unknown as HTMLCanvasElement,race,{...data,track:[]})).toThrow('outline');
  expect(gpu.renderers).toHaveLength(0);
  const map=createReplayMap(canvas as unknown as HTMLCanvasElement,race,data);
  map.draw(0,1);map.draw(60,1);
  expect(FakePath.created).toBe(1);
  canvas.clientWidth=1000;map.draw(120,1);expect(FakePath.created).toBe(2);
  map.dispose();canvas.clientWidth=900;map.draw(180,1);expect(FakePath.created).toBe(2);
 });

 it('preserves a stopped car heading, reorients on seek, and releases replay WebGL once',()=>{
  const canvas=new FakeCanvas();
  const map=createReplayScene(canvas as unknown as HTMLCanvasElement,timing(),motion((_n,time)=>{
   if(time<600)return [0,Math.min(time,450)/20,0];
   return [time/40,15,0];
  }));
  const renderer=gpu.renderers[0];
  map.draw(400,1);
  const [world,camera]=renderer.render.mock.calls[0];
  const car=world.getObjectByName('Historical field') as T.InstancedMesh;
  expect(car.count).toBe(2);
  const heading=()=>{
   const transform=new T.Matrix4();car.getMatrixAt(car.count-1,transform);
   return new T.Vector3(0,0,1).transformDirection(transform);
  };
  expect(heading().z).toBeCloseTo(-1);
  map.draw(500,1);map.draw(560,1);
  expect(heading().z).toBeCloseTo(-1);
  map.draw(2400,1);expect(heading().x).toBeCloseTo(1);
  map.draw(420,1);expect(heading().z).toBeCloseTo(-1);
  canvas.clientWidth=8;map.draw(430,1);
  expect((camera as T.PerspectiveCamera).far).toBeGreaterThan(camera.position.length());
  const geometry=(car as T.Mesh).geometry,release=vi.spyOn(geometry,'dispose');
  const count=renderer.render.mock.calls.length;
  expect(renderer.lose().defaultPrevented).toBe(true);map.draw(440,1);
  expect(renderer.render.mock.calls).toHaveLength(count);
  renderer.restore();expect(renderer.render.mock.calls).toHaveLength(count+1);
  map.draw(440,1);expect(renderer.render.mock.calls).toHaveLength(count+2);
  map.dispose();map.dispose();map.draw(460,1);
  expect(renderer.render.mock.calls).toHaveLength(count+2);
  expect(release).toHaveBeenCalledOnce();
  expect(renderer.dispose).toHaveBeenCalledOnce();expect(renderer.forceContextLoss).toHaveBeenCalledOnce();
 });

 it('holds a valid archive point until the next complete pair of coordinates',async()=>{
  const fetcher=vi.fn(async (url:string)=>{
   if(url.endsWith('/track'))return Response.json(outline);
   if(url.includes('positions?'))return Response.json({drivers:{
    1:{ts_ns:[0,1e9,2e9],x:[10,0,50],y:[20,0,null]},
    2:{ts_ns:[0,1e9],x:[10,20],y:[20,40]},
   }});
   return Response.json({drivers:{}});
  });
  vi.stubGlobal('fetch',fetcher);
  const origin='https://grand-prix.example';
  const replay=await archiveMotion(timing(),new AbortController().signal,()=>{},origin);
  replay.prepare(500,1);await settle();
  expect(fetcher.mock.calls.map(([url])=>new URL(url).origin)).toEqual([origin,origin,origin]);
  expect(replay.point(1,500)).toEqual([10,20,0]);
  expect(replay.point(2,500)).toEqual([15,30,0]);
  replay.dispose();expect(replay.point(1,500)).toBeNull();
 });

 it('cancels evicted archive fetches and avoids stale redraws after disposal',async()=>{
  const requests:AbortSignal[]=[];
  const fetcher=vi.fn((url:string,options:RequestInit)=>{
   if(url.endsWith('/track'))return Promise.resolve(Response.json(outline));
   const signal=options.signal!;requests.push(signal);
   return new Promise<Response>((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  vi.stubGlobal('fetch',fetcher);
  const redraw=vi.fn(),replay=await archiveMotion(timing(),new AbortController().signal,redraw);
  for(let i=0;i<7;i++)replay.prepare(i*ARCHIVE_WINDOW_NS/1e6,1);
  expect(requests.slice(0,2).every(signal=>signal.aborted)).toBe(true);
  expect(requests.filter(signal=>!signal.aborted)).toHaveLength(12);
  await settle();expect(redraw).not.toHaveBeenCalled();
  replay.dispose();replay.prepare(0,1);await settle();
  expect(requests.every(signal=>signal.aborted)).toBe(true);
  expect(requests).toHaveLength(14);expect(redraw).not.toHaveBeenCalled();
 });
});
