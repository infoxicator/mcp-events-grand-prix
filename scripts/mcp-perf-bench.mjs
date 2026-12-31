// Build first. Run with node --import tsx scripts/mcp-perf-bench.mjs before|after.
// BENCH_CASE selects comma-separated cases. Each case uses a fresh browser context.
// BENCH_CONTROL=1 runs lifecycle cases without scene or renderer profiling.
// BENCH_MOTION=1 records separate inline and expanded Silverstone review reels.
// BENCH_AUDIT_STILLS=1 uses the original audit's positions and HUD timing.
// BENCH_VISUAL_CHECKS=1 captures fixed audit checks with the live pit lens.
// BENCH_DRAW_ATTRIBUTION=0 keeps frame and pass totals without per-draw timing.
// BENCH_CASE=silverstone-late-pit holds back the pit kit and checks live draws
// for shader creation from safety car deployment through garage approach.
import {profileHost,installProfile} from './mcp-render-profile.mjs';
import {chromium} from '@playwright/test';
import {spawn} from 'node:child_process';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {finished} from 'node:stream/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {createRace,stepRace} from '../src/race/physics.ts';
import {applyHazard} from '../src/race/race-control.ts';
import {getTrack} from '../src/race/track.ts';
import {pitBoxOffset,pitBox} from '../src/race/pit-service.ts';
import {circuitHeight} from '../src/race/elevation.ts';

const folder='artifacts/perf-check/'+(process.argv[2]??'local');
const port=Number(process.env.PORT??5747),origin='http://127.0.0.1:'+port;
const duration=Number(process.env.BENCH_SECONDS??22)*1000;
const control=process.env.BENCH_CONTROL==='1';
function observe(shortSuspend,startupDiagnostics,tracePrograms){
 if(shortSuspend){const timeout=window.setTimeout.bind(window);window.setTimeout=(fn,ms,...args)=>timeout(fn,ms===20000?350:ms,...args);}
 // Three's devtools event gives access to counters without changing the bundle.
 const frames=[],pending=new Set(),contexts=[];
 const probe={frames,contexts,rafRuns:0,pending:()=>pending.size,generation:0,visibleAt:null};
 window.bench=probe;
 if(startupDiagnostics&&window.AudioContext){
  const events=probe.audio=[],clock=()=>performance.now(),Context=window.AudioContext;
  const route=Context.prototype.setSinkId;
  if(route)Context.prototype.setSinkId=function(id){
   const start=clock();
   return route.call(this,id).then(()=>{events.push({route:id,start,end:clock()});},err=>{
    events.push({route:id,start,end:clock(),error:err.name});throw err;
   });
  };
  window.AudioContext=new Proxy(Context,{construct(ctor,args){
   const start=clock();
   try{return Reflect.construct(ctor,args);}finally{events.push({open:args,start,end:clock()});}
  }});
 }
 const raf=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window);
 window.requestAnimationFrame=cb=>{
  const id=raf(t=>{pending.delete(id);probe.rafRuns++;cb(t);});
  pending.add(id);return id;
 };
 window.cancelAnimationFrame=id=>{pending.delete(id);cancel(id);};
 function stats(renderer){
  return {...renderer.info.memory,programs:renderer.info.programs?.length??0,calls:renderer.info.render.calls,
   triangles:renderer.info.render.triangles,
   drawingBuffer:[renderer.getContext().drawingBufferWidth,renderer.getContext().drawingBufferHeight],
   pixelRatio:renderer.getPixelRatio(),lost:renderer.getContext().isContextLost()};
 }
 let ref,disposedStats,releasedRenderer,sceneRef;
 probe.rendererRetained=()=>Boolean(releasedRenderer?.deref());
 probe.sceneResources=()=>{
  const scene=sceneRef?.deref();
  if(!scene)return {sceneRetained:false,boneTextures:0};
  const textures=new Set();
  scene.traverse(object=>{
   if(object.isSkinnedMesh&&object.skeleton.boneTexture)textures.add(object.skeleton.boneTexture);
  });
  return {sceneRetained:true,boneTextures:textures.size};
 };
 probe.gpu=()=>{
  if(disposedStats)return disposedStats;
  const renderer=ref?.deref();
  return renderer?stats(renderer):null;
 };
 window.__THREE_DEVTOOLS__=new EventTarget();
 window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:r})=>{
  if(!r.isWebGLRenderer)return;
  contexts.push(performance.now());ref=new WeakRef(r);disposedStats=null;frames.length=0;probe.generation++;probe.visibleAt=null;
  const visibility=new MutationObserver(()=>{
   if(r.domElement.isConnected&&r.domElement.style.visibility===''){
    probe.visibleAt=performance.now();visibility.disconnect();
   }
  });
  visibility.observe(r.domElement,{attributes:true,attributeFilter:['style']});
  const dispose=r.dispose;
  const owners=new WeakMap();
  if(tracePrograms){
   const direct=r.renderBufferDirect;
   const late=probe.latePrograms=[],keys=new WeakMap();
   const draws=probe.trackedDraws={safety:0,crew:0,suits:0};
   r.renderBufferDirect=function(camera,scene,geometry,material,...rest){
    const before=this.info.programs.length,calls=this.info.render.calls;
    const result=direct.call(this,camera,scene,geometry,material,...rest);
    if(camera.name==='Race camera'&&!this.getRenderTarget()&&this.info.render.calls>calls){
     if(rest[0]?.name==='Podium_green')draws.safety++;
     if(rest[0]?.name?.endsWith(' pit SpareWheel'))draws.crew++;
     if(rest[0]?.name==='Service suits'||rest[0]?.isSkinnedMesh&&material.name.startsWith('Crew kit'))draws.suits++;
    }
    const program=this.properties.get(material).currentProgram;
    if(program){
     if(!owners.has(program))owners.set(program,new Map());
     const uses=owners.get(program);
     if(!uses.has(material.id))uses.set(material.id,{type:material.type,name:material.name,ref:new WeakRef(material)});
     const destination=this.getRenderTarget()?'texture':'screen';
     const seen=keys.get(material)??{};
     if(this.info.programs.length>before&&probe.visibleAt!==null){
      const prior=seen[destination]?.split(','),key=program.cacheKey.split(',');
      const changes=prior?.flatMap((old,i)=>old!==key[i]?[i+':'+old+'>'+key[i]]:[]);
      late.push({at:performance.now(),camera:camera.name,mesh:rest[0]?.name,parent:rest[0]?.parent?.name,
       type:material.type,name:material.name,program:program.name,pass:destination,changes,
       geometry:geometry.type,instances:rest[0]?.count,attributes:Object.keys(geometry.attributes)});
     }
     seen[destination]=program.cacheKey;keys.set(material,seen);
    }
    return result;
   };
  }
  r.dispose=function(){
   visibility.disconnect();
   releasedRenderer=new WeakRef(this);
   dispose.call(this);
   queueMicrotask(()=>{
    disposedStats={...stats(this),programNames:this.info.programs?.map(p=>p.name)};
    if(tracePrograms)disposedStats.programDetails=this.info.programs?.map(p=>({
     type:p.type,name:p.name,uses:p.usedTimes,materials:[...(owners.get(p)?.values()??[])].map(({type,name,ref})=>({type,name,reachable:!!ref.deref()})),
    }));
   });
  };
  const render=r.render;
  let observedScene=false;
  r.render=function(scene,camera){
   const main=camera.name==='Race camera'&&this.getRenderTarget()===null;
   if(main&&probe.fixedCamera){
    const {eye,target,fov}=probe.fixedCamera;
    camera.position.set(...eye);
    camera.lookAt(...target);
    camera.fov=fov;
    camera.updateProjectionMatrix();
   }
   const result=render.call(this,scene,camera);
   if(main){
    if(!observedScene){sceneRef=new WeakRef(scene);observedScene=true;}
    frames.push(performance.now());
   }
   return result;
  };
 });
}
function counters({metrics}){
 return Object.fromEntries(metrics.filter(m=>['JSHeapUsedSize','Nodes','JSEventListeners'].includes(m.name)).map(m=>[m.name,m.value]));
}
function recordPresentation(){
 const wrap=window.bench.wrap;
 window.bench.wrap=fn=>wrap(function(race,...args){
  if(this.ready&&window.motionFrames)window.motionFrames.push({
   at:performance.now(),time:race.time,a:race.cars.a.distance,b:race.cars.b.distance,field:race.field[0].distance,
  });
  return fn.call(this,race,...args);
 });
}
function pacing(times){
 const dt=times.slice(1).map((v,i)=>v-times[i]).sort((a,b)=>a-b);
 if(dt.length<2)throw Error('Missing presented 3D frames');
 const p=q=>dt[Math.ceil(dt.length*q)-1];
 return {avgFps:1000*dt.length/(times.at(-1)-times[0]),minFps:1000/p(1),p95FrameMs:p(.95),p99FrameMs:p(.99),maxFrameMs:p(1),
  over25Ms:dt.filter(ms=>ms>25).length};
}
async function saveHeap(cdp,path){
 const stream=createWriteStream(path);
 const append=({chunk})=>stream.write(chunk);
 cdp.on('HeapProfiler.addHeapSnapshotChunk',append);
 try{await cdp.send('HeapProfiler.takeHeapSnapshot');}
 finally{
  cdp.off('HeapProfiler.addHeapSnapshotChunk',append);
  stream.end();
  await finished(stream);
 }
}
let browser,host,profileDir,closing;
function close(){
 return closing??=(async()=>{
  try{await browser?.close();}
  finally{host?.kill('SIGTERM');if(profileDir)await rm(profileDir,{recursive:true,force:true});}
 })();
}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{void close().finally(()=>process.exit(signal==='SIGINT'?130:143));});
try{
 await mkdir(folder,{recursive:true});
 if(await fetch(origin+'/health').then(()=>true).catch(()=>false))throw Error('Benchmark port occupied');
 const env={...process.env,PORT:String(port),MCP_HOST_PORT:String(port+1),RACE_SPEED:'4',JEV_MOCK:'1',ENGINEER_MOCK:'1',MCP_TEST_STRATEGY:'0'};
 delete env.MCP_SERVER_URL;
 profileDir=await profileHost(process.env.BENCH_HOST_CWD??process.cwd(),process.env.BENCH_DIST,!control);
 host=spawn(process.execPath,['--import','tsx','scripts/mcp-host.ts','--start-game'],{cwd:profileDir,env,stdio:'inherit'});
 let online=false;
 for(let i=0;i<100&&!online;i++){
  if(host.exitCode!==null)throw Error('Local MCP host exited with code '+host.exitCode);
  online=await fetch(origin+'/health').then(r=>r.ok).catch(()=>false);
  if(!online)await delay(100);
 }
 if(!online)throw Error('Local game did not start at '+origin);
 browser=await chromium.launch({channel:'chromium',args:['--disable-renderer-backgrounding','--disable-background-timer-throttling']});
 const hardware=(await (await browser.newBrowserCDPSession()).send('SystemInfo.getInfo')).gpu.devices;
 for(const [name,circuit,width,height,drive,cycles,stress,scenario] of [
  ['monza-inline','monza',420,840,false,0],['monza-expanded','monza',1100,850,false,0],
  ['spa-inline','spa-francorchamps',420,840,false,0],['spa-expanded','spa-francorchamps',1100,850,false,0],
  ['vegas-inline','las-vegas',420,840,false,0],['vegas-expanded','las-vegas',1100,850,false,0],
  ['drive','monza',1100,850,true,1],['lifecycle','monza',420,840,false,5],
  ['monza-inline-stress','monza',420,840,false,0,true],['vegas-expanded-stress','las-vegas',1100,850,false,0,true],
  ['drive-stress','monza',1100,850,true,0,true],
  ['silverstone-inline','silverstone',420,840,false,0],
  ['silverstone-expanded','silverstone',1100,850,false,0],
  ['silverstone-manual','silverstone',1100,850,true,0],
  ['silverstone-wet','silverstone',1100,850,false,0,false,'wet'],
  ['silverstone-pit','silverstone',1100,850,false,0,false,'pit'],
  ['silverstone-drive-pit','silverstone',1100,850,true,0,false,'pit'],
  ['silverstone-cuts','silverstone',1100,850,false,0,false,'cuts'],
  ['silverstone-motion-gap','silverstone',1100,850,false,0,false,'motion-gap'],
  ['silverstone-lifecycle','silverstone',420,840,false,20,false,'frozen'],
  ['silverstone-lifecycle-40','silverstone',420,840,false,40,false,'frozen'],
  ['silverstone-lifecycle-real','silverstone',420,840,false,1,false,'frozen'],
  ['silverstone-inline-stress','silverstone',420,840,false,0,true],
  ['silverstone-safety','silverstone',1100,850,false,0,false,'safety'],
  ['silverstone-late-pit','silverstone',1100,850,false,0,false,'safety'],
  ['vegas-safety-inline','las-vegas',420,840,false,0,false,'safety']]){
  // The tracking shot is absent from earlier bundles used for comparison.
  if(scenario==='safety'&&!process.env.BENCH_CASE)continue;
  if(control&&!cycles)continue;
  const shortSuspend=cycles>1;
  if(cycles===40&&!process.env.BENCH_CASE)continue;
  if(process.env.BENCH_CASE&&!process.env.BENCH_CASE.split(',').includes(name))continue;
  const motion=process.env.BENCH_MOTION==='1'&&['silverstone-inline','silverstone-expanded'].includes(name);
  const ctx=await browser.newContext({
   viewport:{width,height},deviceScaleFactor:stress?2:1,
   ...(motion?{recordVideo:{dir:folder,size:{width,height}}}:{}),
  });
  const latePit=name==='silverstone-late-pit',tracePrograms=latePit||process.env.BENCH_PROGRAM_TRACE==='1';
  let video,releaseKit;
  try{
   // Init script order across registrations is unspecified.
   if(control&&shortSuspend)await ctx.addInitScript(()=>{
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=(fn,ms,...args)=>timeout(fn,ms===20000?350:ms,...args);
   });
   if(!control){
    const flags=[shortSuspend,process.env.BENCH_STARTUP_PROFILE==='1',tracePrograms];
    const drawAttribution=process.env.BENCH_DRAW_ATTRIBUTION!=='0';
    const content='('+observe.toString()+')('+flags.join(',')+');('+installProfile.toString()+')('+drawAttribution+');';
    await ctx.addInitScript({content:content+(scenario==='motion-gap'?'('+recordPresentation.toString()+')();':'')});
   }
   const page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
   let kitRequested=false,deployment;
   if(latePit){
    const held=new Promise(resolve=>{releaseKit=resolve;});
    await page.route('**/mcp/assets/pit-equipment.glb-*.gz',async route=>{
     kitRequested=true;await held;await route.continue();
    });
   }
   if(motion)video=page.video();
   const errors=[];
   page.on('pageerror',error=>{errors.push(String(error));console.error(error);});
   page.on('console',msg=>{if(msg.type()==='error'&&/shader|WebGL|asset failed/i.test(msg.text())){errors.push(msg.text());console.error(msg.text());}});
   await cdp.send('Performance.enable');
   const startupProfile=!control&&process.env.BENCH_STARTUP_PROFILE==='1';
   if(startupProfile){await cdp.send('Profiler.enable');await cdp.send('Profiler.start');}
   if(stress)await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
   let frozen=null,lastSocket;
   await page.routeWebSocket('**/api/rooms/*/ws',socket=>{
    const upstream=socket.connectToServer();
    upstream.onMessage(raw=>{if(!frozen)socket.send(raw);lastSocket=socket;});
   });
   await page.goto('http://127.0.0.1:'+(port+1)+'/?circuit='+circuit+'&driver='+(drive?'human':'autopilot'));
   const app=page.frameLocator('#app-frame').frameLocator('iframe');
   // Select each item in its visible setup step, as a player would.
   await app.locator('#mcp-accept:enabled').waitFor({state:'attached'});
   await app.locator('input[name=circuit][value="'+circuit+'"]').evaluate(input=>input.click());
   await app.getByRole('button',{name:'Driver',exact:true}).click();
   await app.locator('input[name=driver][value="'+(drive?'human':'autopilot')+'"]').evaluate(input=>input.click());
   await app.getByRole('button',{name:'Pit wall',exact:true}).click();
   await app.locator('#mcp-accept').click();
   await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
   if(width===1100)await app.locator('#mcp-fullscreen').evaluate(b=>b.click());
   const frame=page.frames().find(f=>f.parentFrame()?.parentFrame());
   const ready=()=>frame.waitForFunction(()=>document.querySelector('canvas[aria-label]')?.style.visibility===''&&(!window.bench||window.bench.frames.length>=2),null,{timeout:45000});
   await ready();
   if(latePit&&!kitRequested)throw Error('Pit kit was not intercepted');
   if(startupProfile){
    await frame.waitForFunction(()=>bench.frames.length>=30);
    const {profile}=await cdp.send('Profiler.stop');
    await writeFile(folder+'/'+name+'.cpuprofile',JSON.stringify(profile));
    const startup=await frame.evaluate(()=>({
     contexts:bench.contexts,audio:bench.audio,firstFrames:bench.frames.slice(0,30),visible:bench.visibleAt,origin:performance.timeOrigin,
     resources:performance.getEntriesByType('resource').filter(r=>r.name.includes('/assets/')).map(r=>({file:new URL(r.name).pathname.split('/').at(-1),start:r.startTime,end:r.responseEnd})),
    }));
    await writeFile(folder+'/'+name+'-startup.json',JSON.stringify(startup,null,2));
   }
   await frame.waitForFunction(()=>window.__raceState?.race.phase==='racing');
   if(await frame.evaluate(()=>Boolean(window.__driveDebug))!==drive)throw Error('Wrong view');
   const selectCamera=camera=>app.locator('button[data-camera="'+camera+'"]').first().evaluate(button=>button.click());
   const freeze=async()=>{
    frozen=await frame.evaluate(()=>window.__raceState);
    const race=frozen.race=createRace(5,circuit);
    Object.assign(race,{time:85,tick:10200,phase:'racing',leader:'a',events:[]});
    for(const [i,car] of [race.cars.a,race.cars.b,...race.field].entries()){
     Object.assign(car,{distance:900-12*i,offset:0,speed:0,pit:'none'});
    }
    return race;
   };
   const sendFrozen=()=>{
    frozen.race.tick++;
    lastSocket.send(JSON.stringify(frozen));
   };
   const setWetness=(race,wetness)=>Object.assign(race.control??={},{
    rain:wetness?'light':'dry',wetness,sectorWetness:[wetness,wetness,wetness],
   });
   const stopAtBox=race=>Object.assign(race.cars.a,{
    distance:pitBox(getTrack(circuit),'a'),offset:pitBoxOffset(getTrack(circuit)),pit:'stopped',pitTime:1.2,totalStop:2.6,
   });
   if(scenario==='motion-gap'){
    const race=await freeze(),cars=[race.cars.a,race.cars.b,...race.field];
    frozen.speed=1;
    await selectCamera('side');
    await frame.evaluate(()=>{window.motionFrames=[];});
    const started=performance.now(),gap=[null,null];
    for(let i=0;i<105;i++){
     await delay(Math.max(0,started+i*1000/30-performance.now()));
     if(i===45||i===54)gap[i===45?0:1]=await frame.evaluate(()=>performance.now());
     if(i>45&&i<54)continue;
     race.time=85+i/30;
     race.tick=10200+i*4;
     for(const [slot,car] of cars.entries()){
      Object.assign(car,{distance:740+2*i-slot*12,offset:slot%2?1.6:-1.6,speed:60,gear:6});
     }
     lastSocket.send(JSON.stringify(frozen));
    }
    const frames=await frame.evaluate(()=>window.motionFrames);
    const intervals=frames.flatMap((frame,index)=>index&&frame.at>=gap[0]&&frame.at<=gap[1]+200?[{
     ms:frame.at-frames[index-1].at,
     advances:['a','b','field'].map(key=>frame[key]-frames[index-1][key]),
    }]:[]);
    const freezes=intervals.filter(row=>row.advances.every(step=>Math.abs(step)<1e-5)).length;
    await writeFile(folder+'/'+name+'.json',JSON.stringify({gap,intervals,freezes,frames},null,2)+'\n');
    if(errors.length||intervals.length<20)throw Error(errors.join('\n')||'Insufficient presented motion samples');
    console.log(name,Math.round(gap[1]-gap[0])+' ms dropout',freezes+'/'+intervals.length+' frozen intervals');
    continue;
   }
   if(scenario&&scenario!=='cuts'){
    const race=await freeze();
    if(scenario==='safety'){
     if(latePit)deployment=await frame.evaluate(()=>{
      bench.trackedDraws.safety=bench.trackedDraws.crew=bench.trackedDraws.suits=0;
      return performance.now();
     });
     // Give the lead pack a rolling start. Reserve the last six seconds for
     // the turn-in, so a timed pass covers both signals and both camera heights.
     frozen.speed=1;
     const track=getTrack(circuit),pace=110/3.6;
     const leader=track.PIT_ENTRY-65-Math.max(7,duration/1000-6)*pace;
     for(const [slot,car] of [race.cars.a,race.cars.b,...race.field].entries()){
      const distance=leader-11*slot;
      Object.assign(car,{distance,offset:track.racingLineOffset(distance),speed:pace,gear:2});
     }
     applyHazard(race,track,{kind:'safety-car',when:'now'});
     applyHazard(race,track,{kind:'safety-car-in'});
    }
    if(scenario==='wet'){setWetness(race,.6);await selectCamera('wing');}
    if(scenario==='pit'){frozen.speed=1;stopAtBox(race);if(!drive)await selectCamera('pits');}
    sendFrozen();
    await frame.waitForFunction(()=>window.__raceState.race.tick===10201);
    if(scenario==='safety'){
     await frame.waitForFunction(()=>document.querySelector('button[data-camera=safety]')?.hidden===false);
     await selectCamera('safety');
     await frame.waitForFunction(()=>document.querySelector('.telemetry-strip')?.dataset.escort==='amber');
    }
    if(drive&&scenario==='pit'){
     await app.getByRole('region',{name:'Pit service'}).waitFor({state:'visible'});
     await frame.waitForFunction(()=>window.__driveDebug.getMode().activeCamera==='pits');
    }
   }
   const animateSafety=async()=>{
    const start=performance.now();
    for(let packet=1;packet<=Math.floor(duration*30/1000);packet++){
     await delay(Math.max(0,start+packet*1000/30-performance.now()));
     // Finish the equipment request with the camera already tracking the GT.
     if(packet===30)releaseKit?.();
     for(let i=0;i<4;i++)stepRace(frozen.race);
     lastSocket.send(JSON.stringify(frozen));
    }
   };
   const animatePit=async()=>{
    const race=frozen.race;
    const start=performance.now();
    while(performance.now()-start<duration){
     const elapsed=(performance.now()-start)/1000;
     race.time=85+elapsed;
     race.cars.a.pitTime=elapsed%race.cars.a.totalStop;
     sendFrozen();
     await delay(1000/30);
    }
   };
   const cutCameras=['wing','cockpit-a','maggotts','pits','helicopter','broadcast'];
   let cutIndex=0;
   const replayStress=stress&&circuit==='silverstone'&&process.env.BENCH_STRESS_REPLAY==='1';
   let replayMotion;
   if(replayStress){
    const race=await freeze(),cars=[race.cars.a,race.cars.b,...race.field];
    frozen.speed=4;
    await selectCamera('side');
    const started=performance.now(),warmup=1000;
    replayMotion=(async()=>{
     for(let i=0;i<Math.ceil((duration+warmup)*30/1000);i++){
      await delay(Math.max(0,started+i*1000/30-performance.now()));
      race.time=85+i*4/30;
      race.tick=10200+i*16;
      for(const [slot,car] of cars.entries()){
       Object.assign(car,{distance:650+i*6.8-slot*11,offset:slot%2?1.2:-1.2,speed:51,gear:6});
      }
      lastSocket.send(JSON.stringify(frozen));
     }
    })();
    await delay(warmup);
   }
   const start=await frame.evaluate(()=>{window.bench?.begin();return performance.now();});
   const runtimeProfile=process.env.BENCH_RUNTIME_PROFILE==='1';
   if(runtimeProfile){await cdp.send('Profiler.enable');await cdp.send('Profiler.start');}
   const pitMotion=scenario==='pit'?animatePit():scenario==='safety'?animateSafety():null;
   const samples=[];
   const deadline=Date.now()+duration;
   do{
    await delay(Math.min(1000,Math.max(1,deadline-Date.now())));
    if(scenario==='cuts')await selectCamera(cutCameras[cutIndex++%cutCameras.length]);
    const perf=await cdp.send('Performance.getMetrics');
    samples.push({gpu:await frame.evaluate(()=>window.bench?.gpu()??null),...counters(perf)});
   }while(Date.now()<deadline);
   await Promise.all([pitMotion,replayMotion]);
   if(runtimeProfile){
    const {profile}=await cdp.send('Profiler.stop');
    await writeFile(folder+'/'+name+'-runtime.cpuprofile',JSON.stringify(profile));
   }
   const times=await frame.evaluate(()=>{
    window.bench?.end();
    return window.bench?.frames??[];
   });
   if(scenario==='safety'&&duration>=12000){
    await frame.waitForFunction(()=>document.querySelector('.telemetry-strip')?.dataset.escort==='green'
     &&document.getElementById('sc-speed')?.textContent==='80'&&document.getElementById('corner')?.textContent==='Pit lane');
   }
   const rendered=times.filter(t=>t>=start);
   const metrics=async(inspectDOM=false)=>{
    await cdp.send('HeapProfiler.collectGarbage');
    const perf=await cdp.send('Performance.getMetrics');
    return {...counters(perf),gpu:await frame.evaluate(()=>window.bench?.gpu()??null),
     ...(inspectDOM?{
      dom:await cdp.send('Memory.getDOMCounters'),
      scene:await frame.evaluate(()=>window.bench?.sceneResources()),
      rendererRetained:await frame.evaluate(()=>window.bench?.rendererRetained()),
     }:{}),
    };
   };
   const profile=await frame.evaluate(()=>window.bench?.profile()??null);
   if(!control&&!profile?.frameCount)throw Error('Race scene profiling failed');
   const timing=control?{}:{
    timeTo3DMs:await frame.evaluate(()=>bench.visibleAt),frame2Ms:times[1]-times[0],
    startupMaxFrameMs:pacing(times.slice(0,30)).maxFrameMs,...pacing(rendered),
   };
   const latePrograms=tracePrograms?await frame.evaluate(()=>bench.latePrograms):undefined;
   const trackedDraws=latePit?await frame.evaluate(()=>bench.trackedDraws):undefined;
   let deploymentPacing;
   if(latePit){
    // Include the last frame before the request. A hitch while the GT loads
    // would be missed by the timed run, which starts on the amber shot.
    deploymentPacing=pacing(times.slice(times.findLastIndex(t=>t<=deployment)));
    if(!trackedDraws.safety||!trackedDraws.crew||!trackedDraws.suits)errors.push('Expected the safety GT, mechanics and spare wheels in the shot');
    const linked=latePrograms.filter(event=>event.at>=deployment);
    if(linked.length)errors.push('Programs created during the safety shot: '+linked.map(p=>p.mesh||p.name||p.type).join(', '));
   }
   const result={name,control,profile,latePrograms,trackedDraws,deployment,deploymentPacing,replayStress,deviceScaleFactor:stress?2:1,cpuRate:stress?4:1,
    circuit,width,height,duration,chromium:browser.version(),hardware,samples,...timing,...await metrics(),cycles:[]};
   for(let i=0;i<cycles;i++){
    await page.locator('#app-frame').evaluate(f=>f.style.transform='translateY(200vh)');
    await frame.waitForFunction(()=>document.documentElement.dataset.mcpHidden==='true',null,{polling:100});
    await delay(shortSuspend?1500:20900);
    const hidden=await frame.evaluate(()=>({runs:window.bench?.rafRuns,pendingRaf:window.bench?.pending(),lost:window.bench?.gpu()?.lost,canvases:document.querySelectorAll('canvas[aria-label]').length}));
    await delay(500);
    if(!control)hidden.rafDelta=await frame.evaluate(n=>bench.rafRuns-n,hidden.runs);
    const suspended=await metrics(true);
    if(process.env.BENCH_HEAP_SNAPSHOTS==='1'&&(i===4||i===19||i===cycles-1)){
     await saveHeap(cdp,folder+'/'+name+'-suspended-'+(i+1)+'.heapsnapshot');
    }
    await page.locator('#app-frame').evaluate(f=>f.style.transform='');
    await ready();
    await delay(3000);
    const canvases=await app.locator('canvas[aria-label]').count();
    result.cycles.push({cycle:i+1,hidden,suspended,resumed:{...await metrics(true),canvases}});
   }
   if(process.env.BENCH_STILLS!=='0'&&!scenario&&!cycles&&!stress&&!drive){
    // Freeze the same race positions, radio line and pit-service clock for image review.
    const auditStills=circuit==='silverstone'&&process.env.BENCH_AUDIT_STILLS==='1';
    if(circuit==='silverstone'&&!auditStills)await page.emulateMedia({reducedMotion:'reduce'});
    const race=await freeze();
    frozen.latestChatRadio={a:{team:'a',id:981,time:85,lap:1,speaker:'ENGINEER',source:'live',strategist:'chatgpt',text:'Hold position. The pit window is open.',responseMs:0}};
    const visualChecks=circuit==='silverstone'&&process.env.BENCH_VISUAL_CHECKS==='1';
    const shots=visualChecks?width===420?[
     ['pass','side',0,900],['pit-stop','pits',0,900,1.2],
    ]:[
     ['aerial','helicopter',0,60],['loop-verge','helicopter',0,700],['chase','chase',0,3940],['fan-zone','fanzone',0,155],
     ['abbey-runoff','helicopter',0,100],['becketts-runoff','helicopter',0,3650],['stowe-runoff','helicopter',0,4740],
     ['wing','wing',0],['wing-damp','wing',.3],['wing-wet','wing',.6],
     ['pit-breakaway','pits',0,900,.62],['pit-hub','pits',0,900,1.15],['pit-fit','pits',0,900,1.64],
    ]:[['broadcast','broadcast']];
    if(name==='monza-expanded')shots.push(['tower-radio','side'],['cockpit','cockpit-a'],['pit-stop','pits']);
    if(auditStills&&width===1100){
     shots.push(['wing','wing'],['maggotts','maggotts',0,3450],['aerial','helicopter'],
      ['chase','chase',0,3940],['cockpit','cockpit-a'],['pit-stop','pits'],['rain','wing',.59]);
    }else if(circuit==='silverstone'&&!auditStills&&!visualChecks){
     if(width===1100)shots.push(['wing','wing',0],['wing-damp','wing',.3],['wing-wet','wing',.6],
      ['maggotts','maggotts',0,3450],['aerial','helicopter'],['chase','chase',0,3940],
      ['abbey-runoff','helicopter',0,100],['becketts-runoff','helicopter',0,3650],['stowe-runoff','helicopter',0,4740],
      ['cockpit','cockpit-a'],['mercedes-tcam','tcam-b']);
     shots.push(['pit-stop','pits']);
    }
    for(const [label,camera,wetness=0,distance=auditStills&&width===1100?60:900,pitTime] of shots){
     if(name==='monza-expanded'&&(label==='tower-radio'||label==='cockpit'))await app.locator('#grid-toggle').evaluate(b=>b.click());
     if(auditStills){
      if(wetness)Object.assign(race.control??={}, {rain:'light',wetness});
     }else setWetness(race,wetness);
     Object.assign(race.cars.a,{distance,offset:0,pit:'none'});
     if(!auditStills)race.cars.b.distance=distance-12;
     if(visualChecks&&camera==='side'){
      race.cars.a.offset=-1.6;
      Object.assign(race.cars.b,{distance:distance-4,offset:1.6});
     }
     if(camera==='pits'){
      stopAtBox(race);
      if(pitTime!==undefined)race.cars.a.pitTime=pitTime;
     }
     if(auditStills){
      let fixedCamera=null;
      if(camera==='pits'){
       const track=getTrack(circuit),box=pitBox(track,'a'),floor=circuitHeight(circuit,box);
       const eye=track.pointAt(box+5.9,pitBoxOffset(track)-track.PIT_SIDE*4.4),target=track.pointAt(box,pitBoxOffset(track));
       fixedCamera={eye:[eye.x,floor+2.75,eye.z],target:[target.x,floor+.65,target.z],fov:52};
      }
      await frame.evaluate(pose=>{window.bench.fixedCamera=pose;},fixedCamera);
     }
     if(circuit==='silverstone'&&!auditStills)race.events=[{
      id:race.tick*100,time:race.time,team:'a',kind:camera==='pits'?'pit':'overtake',
      message:camera==='pits'?'HAM · TYRE CHANGE':'HAM PASSES RUS FOR THE LEAD',
     }];
     const radio=frozen.latestChatRadio.a;
     if(!auditStills)radio.id++;
     if(name==='silverstone-inline'&&!auditStills)radio.text='Hold position. The pit window is open. Leave room at the apex, then confirm the tyre choice before entering the pit lane.';
     race.radio=[radio];
     sendFrozen();
     await selectCamera(camera);
     await delay(850);
     if(visualChecks&&width===420)await frame.locator('#chatgpt-radio:visible').waitFor();
     await page.screenshot({path:folder+'/'+name+'-'+label+'.png'});
     if(circuit==='silverstone')await frame.locator('#viewport').screenshot({
      path:folder+'/'+name+'-'+label+'-scene.png',
      style:'#viewport > :not(canvas){visibility:hidden!important}',
     });
     if(name==='silverstone-inline'&&!auditStills){
      await frame.locator('#clean-broadcast').evaluate(button=>button.click());
      await delay(350);
      if(visualChecks)await frame.locator('#chatgpt-radio:visible').waitFor();
      await page.screenshot({path:folder+'/'+name+'-'+label+'-clean.png'});
      await frame.locator('#exit-fullscreen').evaluate(button=>button.click());
     }
    }
   }
   if(motion){
    await page.emulateMedia({reducedMotion:'no-preference'});
    const race=await freeze(),track=getTrack(circuit);
    frozen.speed=1;
    const phases=[];
    const announce=(kind,message,text)=>{
     race.events=[{id:990000+race.tick,time:85,team:'a',kind,message}];
     const radio={team:'a',id:990000+race.tick,time:85,lap:1,speaker:'ENGINEER',source:'live',strategist:'chatgpt',text,responseMs:0};
     frozen.latestChatRadio={a:radio};
     race.radio=[radio];
    };
    const started=performance.now();
    const replay=async(camera,seconds,pose)=>{
     await selectCamera(camera);
     phases.push({camera,startMs:performance.now()-started});
     for(let i=0;i<seconds*30;i++){
      const t=i/30;
      race.time=85+t;
      pose(t);
      sendFrozen();
      await delay(1000/30);
     }
    };
    const pit=async()=>{
     announce('pit','HAM · TYRE CHANGE','Box now. Confirm the tyre choice before releasing from the garage. Watch for traffic in the fast lane.');
     stopAtBox(race);
     const car=race.cars.a,box=car.distance;
     await replay('pits',5,t=>{
      car.pit=t<1?'entry':t<3.6?'stopped':'exit';
      car.distance=t<1?box-(1-t)*12:t<3.6?box:box+(t-3.6)*12;
      car.pitTime=Math.max(0,t-1);
      car.totalStop=2.6;
      car.speed=car.pit==='stopped'?0:12;
     });
    };
    if(name==='silverstone-inline'){
     for(const clean of [false,true]){
      if(clean)await frame.locator('#clean-broadcast').evaluate(button=>button.click());
      announce('overtake','HAM VS RUS · FIGHT FOR THE LEAD','Hold the outside line. Leave room at the apex, then confirm the tyre choice before entering the pit lane.');
      await replay('side',5,t=>{
       Object.assign(race.cars.a,{distance:740+t*62,offset:-1.6,speed:62,gear:6,pit:'none'});
       Object.assign(race.cars.b,{distance:750+t*57,offset:1.6,speed:57,gear:6});
      });
      await pit();
     }
    }else{
     announce('overtake','HAM VS RUS · FIGHT FOR THE LEAD','Hold position. The pit window is open.');
     for(const camera of ['maggotts','cockpit-a','tcam-b']){
      await replay(camera,5,t=>{
       for(const [i,car] of [race.cars.a,race.cars.b,...race.field].entries()){
        const distance=3300+t*70-i*13;
        Object.assign(car,{distance,offset:track.racingLineOffset(distance),speed:70,gear:7,
         steering:Math.max(-1,Math.min(1,track.signedCurvatureAt(distance)*90))});
       }
      });
     }
     await pit();
    }
    await writeFile(folder+'/'+name+'-motion.json',JSON.stringify({phases,durationMs:performance.now()-started},null,2)+'\n');
   }
   await writeFile(folder+'/'+name+'.json',JSON.stringify(result,null,2)+'\n');
   for(const {cycle,hidden,suspended,resumed} of result.cycles){
    if(hidden.pendingRaf||hidden.rafDelta||hidden.canvases||(!control&&hidden.lost!==true)||
       suspended.gpu?.geometries||suspended.gpu?.textures||suspended.scene?.sceneRetained||
       resumed.canvases!==1||resumed.gpu?.lost){
     errors.push('Renderer lifecycle invariant failed at cycle '+cycle);
    }
   }
   if(errors.length)throw Error(errors.join('\n'));
   console.log(name,result.avgFps,result.cycles.length);
  }finally{
   releaseKit?.();
   await ctx.close();
   if(video){await video.saveAs(folder+'/'+name+'-motion.webm');await video.delete();}
  }
 }
}finally{await close();}
