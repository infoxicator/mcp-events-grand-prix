import {expect,test,type WebSocketRoute} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {getTrack} from '../src/race/track';
import {pitBox,pitBoxOffset} from '../src/race/pit-service';
import type {RaceState} from '../src/race/types';

const pass=process.env.REALISM_PASS;
test.skip(!pass,'Set REALISM_PASS to save a matched render and timing run');
for(const circuit of ['las-vegas','monza','silverstone','spa-francorchamps'] as const){
 test('race lighting proof '+circuit,async({page,request})=>{
  const directory=`artifacts/realism/${pass}/${circuit}`;
  await mkdir(directory,{recursive:true});
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  const {room}=await request.get('/api/default').then(response=>response.json());
  const state:RaceState=await request.get('/api/rooms/'+room+'/status').then(response=>response.json());
  const {race}=state,track=getTrack(circuit);
  Object.assign(state,{connected:{a:true,b:true},speed:1});
  Object.assign(race,{circuit,phase:'racing',field:[],time:40,tick:4800});
  let feed:WebSocketRoute|undefined;
  await page.routeWebSocket('**/api/rooms/*/ws',socket=>socket.onMessage(raw=>{
   const message=JSON.parse(String(raw));
   if(message.type==='join'){
    feed=socket;
    socket.send(JSON.stringify({type:'joined',team:null,canReset:true}));
    socket.send(JSON.stringify(state));
   }
   if(message.type==='ping')socket.send(JSON.stringify({type:'pong',sent:message.sent}));
  }));
  await page.setViewportSize({width:1280,height:800});
  await page.addInitScript(()=>{
   const probe=(window as any).__THREE_DEVTOOLS__=new EventTarget();
   const frames:number[]=[];
   (window as any).__raceFrames=frames;
   probe.addEventListener('observe',(event:Event)=>{
    const renderer=(event as CustomEvent).detail;
    if(!renderer.isWebGLRenderer)return;
    const render=renderer.render;
    let lastFrame:CSSNumberish|null=null;
    renderer.render=function(scene:unknown,camera:{name:string}){
     if(camera.name==='Race camera'&&renderer.getRenderTarget()?.width===renderer.domElement.width&&document.timeline.currentTime!==lastFrame){
      lastFrame=document.timeline.currentTime;frames.push(performance.now());
     }
     return render.call(this,scene,camera);
    };
   });
  });
  const timing=[];
  const seats={monza:310,silverstone:565,'spa-francorchamps':565,'las-vegas':track.LENGTH-250};
  for(const [view,mode] of [['car','detail'],['stands','pits'],['crew','pits'],['rain','chase'],['wet','detail'],['terrace',track.night?'chase':'trackside']] as const){
   const wet=view==='rain'||view==='wet',service=view==='crew';
   const station=service?pitBox(track,'a'):view==='terrace'?seats[circuit]:track.LENGTH-140;
   Object.assign(race.cars.a,{distance:station,offset:service?pitBoxOffset(track):0,speed:service?0:58,
    gear:service?1:7,pit:service?'stopped':'none',pitTime:service?1.4:0});
   Object.assign(race.cars.b,{distance:station-(view==='terrace'&&track.night?9:125),offset:0,speed:58,gear:7,pit:'none'});
   race.control={revision:1,change:'',rain:wet?'heavy':'dry',wetness:wet?.94:0};
   race.time+=3;race.tick=Math.round(race.time*state.physicsHz);
   if(!feed)await page.goto('/?spectate&quality=high&cameraDebug&shaderDebug&camera='+mode);
   else{
    feed.send(JSON.stringify(state));
    await page.locator('[data-camera="'+mode+'"]').first().evaluate(element=>(element as HTMLButtonElement).click());
   }
   await page.waitForFunction(mode=>{
    const stats=(window as any).__renderStats;
    return stats?.modelsReady&&stats.cameraMode===mode;
   },mode);
   if(wet){
    const start=race.time;
    for(let frame=1;frame<=36;frame++){
     race.time=start+frame/30;race.tick=Math.round(race.time*state.physicsHz);
     race.cars.a.distance=station+58*frame/30;
     feed!.send(JSON.stringify(state));
     await page.waitForTimeout(33);
    }
    await expect.poll(()=>page.evaluate(()=>(window as any).__renderStats.sprayPackets)).toBeGreaterThan(0);
   }
   await page.waitForTimeout(650);
   const sample=await page.evaluate(async()=>{
    const frames:number[]=(window as any).__raceFrames;
    frames.length=0;
    const deadline=performance.now()+12000;
    while(frames.length<91&&performance.now()<deadline)await new Promise(resolve=>requestAnimationFrame(resolve));
    if(frames.length<91)throw Error('Not enough race frames: '+frames.length);
    const intervals=frames.slice(1,91).map((time,index)=>time-frames[index]);
    const mean=intervals.reduce((sum,value)=>sum+value,0)/intervals.length;
    const {calls,triangles,modelError,cameraLabel}= (window as any).__renderStats;
    return {mean,fps:1000/mean,p95:intervals.sort((left,right)=>left-right)[85],calls,triangles,modelError,cameraLabel};
   });
   expect(sample.modelError).toBeFalsy();
   if(service)expect(sample.cameraLabel).toContain('PIT BOX');
   timing.push({view,...sample});
   await page.locator('#viewport').screenshot({path:directory+'/'+view+'.png',style:'#viewport > :not(canvas){visibility:hidden!important}'});
  }
  console.log(circuit,timing);
  await writeFile(directory+'/frames.json',JSON.stringify(timing,null,2));
  expect(errors).toEqual([]);
 });
}
