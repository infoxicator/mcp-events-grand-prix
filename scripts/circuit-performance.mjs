// Exercise the live WebGL renderer in a repeatable 22-car train. The existing
// production performance test measures three networked windows in real time.
// This one keeps station, time, weather and traffic identical across builds.
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

// PERF_SAFETY=1 exercises a moving deployment and pit entry in a fresh scene.
// Keep this trace separate from the timed three-camera comparisons.
const safety=process.env.PERF_SAFETY==='1';
const circuits=safety?['monza','silverstone']:['monza','silverstone','spa-francorchamps','las-vegas'];
const [quality='auto',weather='dry']=process.argv.slice(2);
if(!['auto','high'].includes(quality)||!['dry','wet'].includes(weather))throw Error('Expected [auto|high] [dry|wet]');
const frames=safety?900:Number(process.env.PERF_FRAMES??240);
if(!Number.isInteger(frames)||frames<60||frames>3600)throw Error('PERF_FRAMES must be between 60 and 3600');
const root=resolve(process.env.PERF_SOURCE??'.');
const output=resolve(process.env.PERF_OUTPUT??'artifacts/circuit-performance');
const viewport={width:1920,height:1080};
const server=await createServer({
 root,configFile:false,envFile:false,appType:'custom',logLevel:'error',
 cacheDir:resolve(root,'node_modules/.vite/circuit-performance'),
 optimizeDeps:{entries:['src/race/scene.ts','src/race/physics.ts']},
 server:{host:'127.0.0.1',port:0,hmr:false},
});
const results=[];
let browser;
try{
 await server.listen();
 const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true,channel:process.platform==='darwin'?'chromium':undefined,
  args:['--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
 for(const id of circuits){
  const page=await browser.newPage({viewport,deviceScaleFactor:1});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{
   if(msg.type()==='error'||/GL_INVALID|INVALID_OPERATION|shader error|WebGL: INVALID/i.test(msg.text()))errors.push(msg.text());
  });
  await page.route('**/*',route=>{
   const url=route.request().url();
   if(url===origin+'/camera?shaderDebug')return route.fulfill({contentType:'text/html',
    body:'<!doctype html><style>*{margin:0}main,canvas{width:100vw;height:100vh}</style><main></main>'});
   return url.startsWith(origin+'/')||/^(blob|data):/.test(url)?route.continue():route.abort();
  });
  await page.goto(origin+'/camera?shaderDebug');
  const result=await page.evaluate(async ({id,quality,weather,frames,safety})=>{
   const links=[],angles=new Set();
   let deployed=false,observed=false;
   if(safety){
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:renderer})=>{
     if(!renderer.isWebGLRenderer)return;
     observed=true;
     const draw=renderer.renderBufferDirect;
     renderer.renderBufferDirect=function(camera,scene,geometry,material,object,group){
      const count=this.info.programs.length;
      draw.call(this,camera,scene,geometry,material,object,group);
      if(deployed&&this.info.programs.length>count)links.push([object.name,material.type]);
     };
    });
   }
   const [{createScene},{getTrack},{createRace,stepRace},{applyHazard}]=await Promise.all(
    ['scene','track','physics','race-control'].map(name=>import('/src/race/'+name+'.ts')));
   const track=getTrack(id),scene=createScene(document.querySelector('main'),track,quality);
   const gl=scene.canvas.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info');
   const renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
   const state=createRace(3,id),cars=[state.cars.a,state.cars.b,...state.field];
   const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
   state.phase='racing';state.time=32;
   const start=performance.now();
   try{
    scene.setMode('chase-a');
    while(!scene.ready){
     scene.render(state,await next());
     if(scene.startupError||performance.now()-start>60000)throw Error(scene.startupError??'Model load timed out');
    }
    const startupMs=Math.round(performance.now()-start);
    if(weather==='wet'){
     applyHazard(state,track,{kind:'rain',level:'heavy'});
     Object.assign(state.control,{wetness:.94,sectorWetness:[.94,.94,.94]});
    }
    const cameras=safety?[['safety',0]]:[['chase-a',-210],['tcam-a',id==='las-vegas'?3310:id==='silverstone'?3170:650],
     ['cockpit-a',id==='las-vegas'?1320:id==='silverstone'?3950:1900]];
    const samples=[];
    for(const [camera,station] of cameras){
     const warmup=safety?45:30;
     if(safety){
      // The simulation runs at 120 Hz. Leave six seconds to follow the GT
      // across the white line after the rolling approach to the pit lane.
      const pace=110/3.6,leader=track.PIT_ENTRY-65-((frames+warmup)/60-6)*pace;
      for(const [index,car] of cars.entries()){
       const distance=leader-index*11;
       Object.assign(car,{distance,offset:track.racingLineOffset(distance),speed:pace,gear:2});
      }
     }else scene.setMode(camera);
     let previous=0;
     const intervals=[],costs=[];
     for(let i=-warmup;i<frames;i++){
      const time=await next();
      if(safety){
       if(i===0){
        applyHazard(state,track,{kind:'safety-car',when:'now'});
        applyHazard(state,track,{kind:'safety-car-in'});
        scene.setMode(camera);deployed=true;
       }
       stepRace(state);stepRace(state);
      }else{
       const distance=track.wrap(station+i*65/60);
       for(const [index,c] of cars.entries()){
        Object.assign(c,{distance:distance+index*14,offset:index===0?0:index%2?2.05:-2.05,speed:65,gear:6,rpm:11000});
       }
       state.time+=1/60;
      }
      const begin=performance.now();
      scene.render(state,time);
      const end=performance.now(),stamp=safety?end:time;
      if(i>=0){intervals.push(stamp-previous);costs.push(end-begin);}
      if(deployed&&scene.activeCamera==='safety')angles.add(scene.label);
      previous=stamp;
     }
     if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error(id+' '+camera+' WebGL error');
     intervals.sort((a,b)=>a-b);
     const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
     const round=n=>Math.round(n*100)/100;
     const percentile=q=>round(intervals[Math.ceil(q*frames)-1]);
     samples.push({camera,fps:round(1000/mean(intervals)),p95Ms:percentile(.95),p99Ms:percentile(.99),
      worstMs:percentile(1),over25Ms:intervals.filter(ms=>ms>25).length,submissionMs:round(mean(costs)),
      width:gl.drawingBufferWidth,height:gl.drawingBufferHeight});
    }
    return {id,renderer,startupMs,cars:cars.length,samples,...(safety?{observed,angles:[...angles],links}:{})};
   }finally{scene.dispose();}
  },{id,quality,weather,frames,safety});
  await page.close();
  if(errors.length)throw Error(errors.join('\n'));
  console.log(id,result.renderer);console.table(result.samples);
  results.push(result);
 }
 await mkdir(output,{recursive:true});
 await writeFile(resolve(output,(safety?'safety-':'')+quality+'-'+weather+'.json'),JSON.stringify({quality,weather,viewport,frames,results},null,2)+'\n');
 if(safety)for(const {id,observed,angles,links} of results){
  if(!observed||!angles.includes('SAFETY CAR / TRACKING')||!angles.includes('SAFETY CAR / PIT ENTRY'))
   throw Error(id+' did not trace both safety car shots');
  if(links.length)throw Error(id+' created shaders on live draws: '+JSON.stringify(links));
 }
}finally{
 await browser?.close();
 await server.close();
}
