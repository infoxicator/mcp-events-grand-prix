/** Local headed Mac GPU measurement. No provider requests; isolated mock server. */
import {chromium} from '@playwright/test';import {spawn} from 'node:child_process';import {mkdir,writeFile} from 'node:fs/promises';
const uncapped=process.env.PERF_UNCAPPED==='1',independent=process.env.PERF_DEMO_PROCESSES==='1',browsers=[];
const single=process.env.PERF_SINGLE==='1',controllers=[];
import {installFrameProbe,finishTrace} from './standalone-frame-profile.mjs';
const profileDir=process.env.PERF_PROFILE_DIR,traceDir=process.env.PERF_FRAME_TRACE_DIR;
const captureChromiumTrace=process.env.PERF_FRAME_TRACE!=='0';
const traceView=Number(process.env.PERF_TRACE_VIEW??0);
const freezeShadows=process.env.PERF_FREEZE_SHADOWS==='1';
const skipShaderCheck=process.env.PERF_SKIP_SHADER_CHECK==='1';
const disableMSAA=process.env.PERF_DISABLE_MSAA==='1';
let traceStart;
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
 const launchOptions={headless:false,args:[...(uncapped?['--disable-frame-rate-limit','--disable-gpu-vsync']:[]),'--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']};
 browser=await chromium.launch(launchOptions);browsers.push(browser);
 if(independent)for(let i=1;i<views.length;i++)browsers.push(await chromium.launch(launchOptions));
 const cdp=await browser.newBrowserCDPSession(),gpu=await cdp.send('SystemInfo.getInfo');
 const contexts=await Promise.all(views.map((_,i)=>(browsers[i]??browser).newContext({viewport:{width:1100,height:850}})));
 const pages=await Promise.all(contexts.map(c=>c.newPage()));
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
  // Warm each window before opening the next. Measure all three concurrently
  // after the same race start, with no startup asset traffic in the sample.
  for(const [i,page] of pages.entries()){
   await page.goto(origin+'/'+views[i]+(tracePage===page?'&cameraDebug':''));
   await page.bringToFront();
   await page.waitForFunction(()=>window.__renderStats?.modelsReady||window.__renderStats?.modelError,null,{timeout:65000});
   const modelError=await page.evaluate(()=>window.__renderStats?.modelError);
   if(modelError)throw Error('View '+i+' asset startup failed: '+modelError);
  }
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
 const samples=[];for(let i=0;i<50;i++){samples.push(await Promise.all(pages.map(p=>p.evaluate(()=>window.__renderStats))));await pages.at(-1).waitForTimeout(500);}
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
 const report={date:new Date().toISOString(),topology:single?'one broadcast window':independent?'three independent browser processes (demo topology)':'three contexts in one browser',framePacing:uncapped?'uncapped GPU capacity':'display-synchronised',gpu:gpu.gpu.devices.map(d=>d.deviceString),viewport:{width:1100,height:850},mode:'mock',circuit:process.env.RACE_CIRCUIT??'monza',samples,health:await fetch(origin+'/health').then(r=>r.json())};await writeFile(`artifacts/performance${single?'-single':''}${process.env.RACE_CIRCUIT==='las-vegas'?'-vegas':''}.json`,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));const averages=views.map((_,i)=>samples.reduce((sum,row)=>sum+row[i].fps,0)/samples.length);console.log(single?'Average FPS, Broadcast:':'Average FPS, Vector / Chaos / Broadcast:',averages.map(x=>x.toFixed(1)).join(' / '));const minimum=samples.reduce((min,row)=>Math.min(min,...row.map(view=>view.fps)),Infinity);console.log('Minimum sampled smoothed FPS:',minimum.toFixed(1));if(averages.some(f=>f<60)||minimum<60)throw new Error('Rendering below 60 FPS');
}finally{for(const controller of controllers)controller.close();await Promise.allSettled(browsers.map(b=>b.close()));server?.kill('SIGTERM');}
