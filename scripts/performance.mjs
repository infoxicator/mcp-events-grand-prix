/** Local Mac GPU measurement. No provider requests; isolated mock server. */
import {chromium} from '@playwright/test';import {spawn} from 'node:child_process';import {mkdir,writeFile} from 'node:fs/promises';
const uncapped=process.env.PERF_UNCAPPED==='1',independent=process.env.PERF_DEMO_PROCESSES==='1',browsers=[];
const headless=process.env.PERF_HEADLESS==='1';
const gpuLockstep=process.env.PERF_GPU_LOCKSTEP==='1';
const single=process.env.PERF_SINGLE==='1',controllers=[];
import {installFrameProbe,finishTrace} from './standalone-frame-profile.mjs';
const profileDir=process.env.PERF_PROFILE_DIR,traceDir=process.env.PERF_FRAME_TRACE_DIR;
const captureChromiumTrace=process.env.PERF_FRAME_TRACE!=='0';
const traceView=Number(process.env.PERF_TRACE_VIEW??0);
const freezeShadows=process.env.PERF_FREEZE_SHADOWS==='1';
const skipShaderCheck=process.env.PERF_SKIP_SHADER_CHECK==='1';
const disableMSAA=process.env.PERF_DISABLE_MSAA==='1';
let traceStart;
// Advance the live race renderers together and wait for their GPU commands to
// finish before issuing another trio. Use real elapsed time for every callback.
function installFrameBarrier(){
 const callbacks=new Map();
 const native=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window);
 let serial=0,nativeId=0,manual=false,gl;
 function dispatch(now){
  nativeId=0;
  for(const id of [...callbacks.keys()]){
   const callback=callbacks.get(id);
   if(callback){callbacks.delete(id);callback(now);}
  }
 }
 window.requestAnimationFrame=callback=>{
  const id=++serial;callbacks.set(id,callback);
  if(!manual&&!nativeId)nativeId=native(dispatch);
  return id;
 };
 window.cancelAnimationFrame=id=>{callbacks.delete(id);};
 window.__THREE_DEVTOOLS__??=new EventTarget();
 window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:renderer})=>{
  if(renderer.isWebGLRenderer)gl=renderer.getContext();
 });
 window.__manualFrame=()=>{
  manual=true;if(nativeId)cancel(nativeId);
  dispatch(performance.now());gl.finish();
 };
}
function observeSubmissions(){
 const samples={},record=(name,ms)=>{
  (samples[name]??=[]).push(ms);
 };
 window.__perfSubmissions=samples;
 window.__THREE_DEVTOOLS__??=new EventTarget();
 window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:renderer})=>{
  if(!renderer.isWebGLRenderer)return;
  const render=renderer.render,shadow=renderer.shadowMap.render;
  let shadowMs=0;
  renderer.shadowMap.render=function(...args){
   const start=performance.now();
   try{return shadow.apply(this,args);}
   finally{shadowMs+=performance.now()-start;}
  };
  renderer.render=function(scene,camera){
   const start=performance.now(),shadowBefore=shadowMs,target=this.getRenderTarget();
   try{return render.call(this,scene,camera);}
   finally{
    if(window.__perfMeasuring){
     const pass=camera.name==='Race camera'?'beauty':target?.width===512&&target?.height===128?'mirror':target?'offscreen':'screen';
     record(pass,performance.now()-start);
     if(shadowMs>shadowBefore)record('shadow',shadowMs-shadowBefore);
    }
   }
  };
 });
}
async function connectSingleWindowDrivers(origin){
 // Both seats run the normal networking/decision loop with no extra WebGL windows.
 const {tsImport}=await import('tsx/esm/api');
 const {connect}=await tsImport('../src/race/network.ts',import.meta.url);
 const {WebSocket}=await import('ws');
 globalThis.WebSocket=class extends WebSocket {constructor(url){super(url,{origin});}};
 const links=await fetch(origin+'/api/default').then(r=>r.json());
 for(const team of ['a','b']){
  const token=new URLSearchParams(new URL(links[team]).hash.slice(1)).get('token');
  controllers.push(connect(team,{origin,room:links.room,token}));
 }
}
const views=single?['?spectate']:['?team=a','?team=b','?spectate'];
const port=Number(process.env.PORT??5577),origin=`http://127.0.0.1:${port}`;let server,browser;
try{if(await fetch(origin+'/health').then(()=>true).catch(()=>false))throw new Error(`Port ${port} is occupied`);server=spawn(process.execPath,['--import','tsx','server/index.ts','--production'],{env:{...process.env,PORT:String(port),JEV_MOCK:'1',ENGINEER_MOCK:'1',RACE_SPEED:'4'},stdio:'inherit'});for(let i=0;i<100;i++){if(await fetch(origin+'/health').then(r=>r.ok).catch(()=>false))break;await new Promise(r=>setTimeout(r,100));}
 if(single)await connectSingleWindowDrivers(origin);
 const launchOptions={headless,args:[...(headless?['--use-gl=angle','--use-angle=metal']:[]),...(uncapped&&!gpuLockstep?['--disable-frame-rate-limit','--disable-gpu-vsync']:[]),'--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']};
 browser=await chromium.launch(launchOptions);browsers.push(browser);
 if(independent)for(let i=1;i<views.length;i++)browsers.push(await chromium.launch(launchOptions));
 const cdp=await browser.newBrowserCDPSession(),gpu=await cdp.send('SystemInfo.getInfo');
 const renderer=gpu.gpu.auxAttributes?.glRenderer??'';
 if(headless&&!/ANGLE Metal Renderer: Apple/i.test(renderer))throw Error('Headless Metal unavailable: '+renderer);
 const contexts=await Promise.all(views.map((_,i)=>(browsers[i]??browser).newContext({viewport:{width:1100,height:850}})));
 const pages=await Promise.all(contexts.map(c=>c.newPage()));
 if(uncapped&&!gpuLockstep)await Promise.all(pages.map(page=>page.addInitScript(()=>{
  // Unbounded lobby draws can queue seconds of work ahead of the next view's
  // shader compilation. All measurement frames use native, uncapped rAF.
  const raf=requestAnimationFrame.bind(window),cancel=cancelAnimationFrame.bind(window);
  const pending=new Map();let serial=0;
  window.requestAnimationFrame=callback=>{
   const id=--serial,entry={timer:0,frame:0};
   entry.timer=setTimeout(()=>{entry.frame=raf(t=>{pending.delete(id);callback(t);});},200);
   pending.set(id,entry);return id;
  };
  window.cancelAnimationFrame=id=>{
   const entry=pending.get(id);if(!entry){cancel(id);return;}
   clearTimeout(entry.timer);cancel(entry.frame);pending.delete(id);
  };
  window.__releaseUncapped=()=>{
   window.requestAnimationFrame=raf;
   // Pending lobby handles can still be cancelled until their callback fires.
   if(!pending.size)window.cancelAnimationFrame=cancel;
  };
 })));
 if(gpuLockstep)await Promise.all(pages.map(page=>page.addInitScript(installFrameBarrier)));
 if(freezeShadows||skipShaderCheck||disableMSAA)await Promise.all(pages.map(page=>page.addInitScript(({freezeShadows,skipShaderCheck,disableMSAA})=>{
  window.__THREE_DEVTOOLS__??=new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:renderer})=>{
   if(!renderer.isWebGLRenderer)return;
   window.__startPerfAblation=()=>{
    if(skipShaderCheck)renderer.debug.checkShaderErrors=false;
    if(freezeShadows)renderer.shadowMap.render=()=>{};
    if(disableMSAA){
     const setTarget=renderer.setRenderTarget;
     renderer.setRenderTarget=function(target,...args){
      if(target?.samples){target.samples=0;target.dispose();}
      setTarget.call(this,target,...args);
     };
    }
   };
  });
 },{freezeShadows,skipShaderCheck,disableMSAA})));
 if(profileDir){
  await mkdir(profileDir,{recursive:true});
  await Promise.all(pages.map(page=>page.addInitScript(observeSubmissions)));
 }
 const tracePage=traceDir?pages[traceView]:null;
 if(traceDir){
  if(!tracePage)throw Error('PERF_TRACE_VIEW is out of range');
  await mkdir(traceDir,{recursive:true});
  await tracePage.addInitScript(installFrameProbe);
 }
 const pageErrors=pages.map(()=>[]);
 pages.forEach((page,i)=>{
  page.on('pageerror',error=>pageErrors[i].push(error.message));
  page.on('requestfailed',request=>pageErrors[i].push(request.failure()?.errorText+' '+request.url()));
  page.on('console',message=>{
   if(message.type()==='error'&&/WebGL|shader|asset failed/i.test(message.text()))pageErrors[i].push(message.text());
  });
 });
 try{
  for(const [i,page] of pages.entries()){
   await page.goto(origin+'/'+views[i]+(tracePage===page?'&cameraDebug':''));
   await page.bringToFront();
   await page.waitForFunction(()=>window.__renderStats?.modelsReady||window.__renderStats?.modelError,null,{timeout:65000,polling:100});
   const modelError=await page.evaluate(()=>window.__renderStats?.modelError);
   if(modelError)throw Error('View '+i+' asset startup failed: '+modelError);
   console.log('Models ready',views[i]);
  }
  if(uncapped&&!gpuLockstep)await Promise.all(pages.map(page=>page.evaluate(()=>window.__releaseUncapped())));
 }catch(error){
  const views=await Promise.all(pages.map(page=>page.evaluate(()=>({
   url:location.href,modelError:window.__renderStats?.modelError,ready:window.__renderStats?.modelsReady,
   loading:document.querySelector('.model-loading')?.textContent,
  }))));
  console.error('Standalone renderer startup',JSON.stringify({views,pageErrors}));
  throw error;
 }
 await pages.at(-1).getByRole('button',{name:'Start this race',exact:true}).click();
 await pages.at(-1).waitForFunction(()=>window.__raceState?.race.phase==='racing');
 if(disableMSAA)await Promise.all(pages.map(page=>page.evaluate(()=>window.__startPerfAblation?.())));
 await pages.at(-1).waitForTimeout(3500);
 const profilers=profileDir?await Promise.all(pages.map((page,i)=>contexts[i].newCDPSession(page))):[];
 await Promise.all(profilers.map(async(session,i)=>{
  await session.send('Profiler.enable');
  await session.send('Profiler.start');
  await pages[i].evaluate(()=>{window.__perfMeasuring=true;});
 }));
 if(tracePage){
  if(captureChromiumTrace)await cdp.send('Tracing.start',{
   categories:'devtools.timeline,blink.console,v8,gpu,viz,disabled-by-default-v8.gc',
   transferMode:'ReturnAsStream',
  });
  traceStart=await tracePage.evaluate(()=>{
   const start=performance.now();
   console.timeStamp('silverstone-measurement-start');
   window.__perfMeasuring=true;
   return start;
  });
 }
 if(!disableMSAA&&(freezeShadows||skipShaderCheck))await Promise.all(pages.map(page=>page.evaluate(()=>window.__startPerfAblation?.())));
 // Count browser frames separately from Three's render-pass counter. A mirror
 // or a postprocessing pass increments the latter within the same video frame.
 await Promise.all(pages.map(page=>page.evaluate(()=>{
  const frames=window.__perfFrames={count:0,time:performance.now(),longestIntervalMs:0,intervalsOver25ms:0};
  requestAnimationFrame(function countFrame(time){
   if(frames.count){
    const interval=time-frames.time;
    frames.longestIntervalMs=Math.max(frames.longestIntervalMs,interval);
    if(interval>25)frames.intervalsOver25ms++;
   }
   frames.count++;frames.time=time;requestAnimationFrame(countFrame);
  });
 })));
 const samples=[];
 const sample=()=>Promise.all(pages.map(p=>p.evaluate(()=>{
  const canvas=document.querySelector('canvas[aria-label^="Live 3D"]');
  return {...window.__renderStats,framebuffer:[canvas.width,canvas.height],
   animationFrame:window.__perfFrames.count,sampleTime:window.__perfFrames.time,
   longestIntervalMs:window.__perfFrames.longestIntervalMs,intervalsOver25ms:window.__perfFrames.intervalsOver25ms};
 })));
 const began=performance.now();let completedFrames=0;
 for(let i=0;i<50;i++){
  if(gpuLockstep){
   const deadline=began+(i+1)*500;
   do{
    await Promise.all(pages.map(page=>page.evaluate(()=>window.__manualFrame())));
    completedFrames++;
   }while(performance.now()<deadline);
  }
  samples.push(await sample());
  if(!gpuLockstep)await pages.at(-1).waitForTimeout(500);
 }
 const gpuCompletedFPS=gpuLockstep?completedFrames*1000/(performance.now()-began):undefined;
 if(tracePage){
  const trace=await tracePage.evaluate(()=>{
   window.__perfMeasuring=false;
   console.timeStamp('silverstone-measurement-end');
   const {frames,gpuReady,timerAvailable}=window.__frameProbe;
   return {frames,gpuReady,timerAvailable,origin:performance.timeOrigin};
  });
  if(captureChromiumTrace)await finishTrace(cdp,traceDir+'/chromium-trace.json');
  await writeFile(traceDir+'/frames.json',JSON.stringify({...trace,traceStart}));
  await Promise.all(pages.map((page,i)=>page.screenshot({path:traceDir+'/view-'+i+'.png'})));
 }
 await Promise.all(profilers.map(async(session,i)=>{
  const {profile}=await session.send('Profiler.stop');
  const submissions=await pages[i].evaluate(()=>{window.__perfMeasuring=false;return window.__perfSubmissions;});
  await writeFile(profileDir+'/view-'+i+'.cpuprofile',JSON.stringify(profile));
  await writeFile(profileDir+'/view-'+i+'-submissions.json',JSON.stringify(submissions));
 }));
 const summary=views.map((view,i)=>{
  const rows=samples.map(row=>row[i]),first=rows[0],last=rows.at(-1);
  return {
   view,framebuffer:last.framebuffer,longestIntervalMs:last.longestIntervalMs,intervalsOver25ms:last.intervalsOver25ms,
   averageFPS:rows.reduce((sum,r)=>sum+r.fps,0)/rows.length,
   minimumFPS:Math.min(...rows.map(r=>r.fps)),peakCalls:Math.max(...rows.map(r=>r.calls)),
   peakTriangles:Math.max(...rows.map(r=>r.triangles)),
   animationFramesPerSecond:(last.animationFrame-first.animationFrame)*1000/(last.sampleTime-first.sampleTime),
  };
 });
 const report={date:new Date().toISOString(),headless,renderer,
  topology:single?'one broadcast window':independent?'three independent browser processes (demo topology)':'three contexts in one browser',
  framePacing:gpuLockstep?'GPU-completed frame trios':uncapped?'uncapped browser compositor':'display-synchronised',gpuCompletedFPS,gpu:gpu.gpu.devices.map(d=>d.deviceString),
  viewport:{width:1100,height:850},mode:'mock',circuit:process.env.RACE_CIRCUIT??'monza',summary,samples,
  health:await fetch(origin+'/health').then(r=>r.json()),
 };
 const suffix=(single?'-single':'')+(report.circuit==='monza'?'':'-'+report.circuit)+(gpuLockstep?'-gpu-lockstep':uncapped?'-uncapped':'');
 await writeFile(`artifacts/performance${suffix}.json`,JSON.stringify(report,null,2)+'\n');
 console.log(renderer);console.table(summary);
 if(gpuLockstep)console.log('GPU-completed frames per second in each view',gpuCompletedFPS);
 if(summary.some(row=>!(row.averageFPS>=60&&row.minimumFPS>=60)))throw new Error('Rendering below 60 FPS');
}finally{for(const controller of controllers)controller.close();await Promise.allSettled(browsers.map(b=>b.close()));server?.kill('SIGTERM');}
