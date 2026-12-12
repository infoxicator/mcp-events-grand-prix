import {expect,test,type WebSocketRoute} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';
import {getTrack} from '../src/race/track';
import {circuitHeight} from '../src/race/elevation';
import {pitBox,pitBoxOffset} from '../src/race/pit-service';
import type {RaceState} from '../src/race/types';
import {FIELD_STEP_TICKS} from '../src/race/grid';

const pass=process.env.REALISM_PASS;
const grid=process.env.REALISM_GRID==='1';
const backdrop=process.env.REALISM_BACKDROP==='1';
const wall=process.env.REALISM_WALL==='1';
const kerbs=process.env.REALISM_KERBS==='1';
const trackside=process.env.REALISM_TRACKSIDE==='1';
const people=process.env.REALISM_PEOPLE==='1';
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
  Object.assign(race,{circuit,phase:'racing',field:grid?race.field:[],time:40,tick:4800});
  if(grid)expect(race.field).toHaveLength(20);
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
  await page.addInitScript(({checkWoodland,profile,people})=>{
   const probe=(window as any).__THREE_DEVTOOLS__=new EventTarget();
   const frames:number[]=[];
   (window as any).__raceFrames=frames;
   probe.addEventListener('observe',(event:Event)=>{
    const renderer=(event as CustomEvent).detail;
    if(!renderer.isWebGLRenderer)return;
    const render=renderer.render;
    if(profile){
     const totals=(window as any).__cost={passes:{},materials:{}} as Record<string,Record<string,number>>;
     const draw=renderer.renderBufferDirect;
     renderer.renderBufferDirect=function(...args:any[]){
      const start=renderer.info.render.triangles;
      const result=draw.apply(this,args);
      const key=(args[0].name||'other')+'/'+(args[3].name||args[3].type);
      totals.materials[key]=(totals.materials[key]||0)+renderer.info.render.triangles-start;
      return result;
     };
     renderer.render=function(scene:unknown,camera:{name:string}){
      const key=(camera.name||'other')+'/'+renderer.getRenderTarget()?.width;
      const start=performance.now();
      const result=render.call(this,scene,camera);
      totals.passes[key]=(totals.passes[key]||0)+performance.now()-start;
      return result;
     };
    }
    const measured=renderer.render;
    if(checkWoodland){
     const draw=renderer.renderBufferDirect;
     renderer.renderBufferDirect=function(...args:any[]){
      if(args[0].name==='Race camera'&&args[4].name==='Distant woodland'&&args[4].count>0)
       (window as any).__woodlandCount=args[4].count;
      return draw.apply(this,args);
     };
    }
    let lastFrame:CSSNumberish|null=null;
    renderer.render=function(scene:unknown,camera:any){
     if(camera.name==='Race camera'&&renderer.getRenderTarget()?.width===renderer.domElement.width&&document.timeline.currentTime!==lastFrame){
      // Position the inspection lens before crowd culling and pose selection.
      if(people&&!camera.userData.inspection){
       camera.userData.inspection=true;
       const project=camera.updateProjectionMatrix;
       camera.updateProjectionMatrix=function(){
        const view=(window as any).__tracksideLens;
        if(view){
         this.position.set(...view.eye);this.up.set(0,1,0);this.lookAt(...view.target);this.fov=48;
        }
        project.call(this);
       };
      }
      const lens=!people&&(window as any).__tracksideLens;
      if(lens){
       camera.position.set(...lens.eye);camera.up.set(0,1,0);camera.lookAt(...lens.target);
       camera.fov=48;camera.updateProjectionMatrix();camera.updateMatrixWorld();
      }
      lastFrame=document.timeline.currentTime;frames.push(performance.now());
     }
     return measured.call(this,scene,camera);
    };
   });
  },{checkWoodland:backdrop&&!track.night,profile:process.env.REALISM_PROFILE==='1',people});
  const timing=[];
  const apex=track.CORNERS[track.night?4:circuit==='silverstone'?2:0].d;
  const impact=track.CORNERS[track.night||circuit==='spa-francorchamps'?4:circuit==='silverstone'?2:5].d;
  const incoming=track.tangentAt(impact-16),outgoing=track.tangentAt(impact+16);
  const outside=incoming.x*outgoing.z-incoming.z*outgoing.x>0?-1:1;
  const bridge={monza:780,silverstone:1280,'spa-francorchamps':1630,'las-vegas':1340}[circuit];
  const board=track.night?1088:track.id==='monza'?1240:track.id==='silverstone'?1280:1360;
  const at=(d:number,off:number,h:number)=>{
   const point=track.pointAt(d,off);return [point.x,circuitHeight(circuit,d)+h,point.z];
  };
  const seats={monza:310,silverstone:565,'spa-francorchamps':565,'las-vegas':track.LENGTH-250};
  const [stand,front]={monza:[5634,43],silverstone:[5674,43],'spa-francorchamps':[6880,-46],'las-vegas':[track.LENGTH-110,22]}[circuit];
  const views=grid?[['pack','chase'],['rain','chase'],['wet','detail']] as const:
   people?[['fans','chase'],['rows','chase'],['crew','pits'],['mechanics','pits']] as const:
   trackside?[['impact','chase'],['advert','chase'],['bridge','chase'],['verge','chase']] as const:
   kerbs?[['apex','chase'],['shoulder','detail'],['wash','chase']] as const:
   wall?[['panel','cockpit-a'],['wall','chase'],['showers','chase']] as const:
   backdrop?[['straight','chase'],['skyline',track.night?'strip':'helicopter'],['approach','chase']] as const:
   [['car','detail'],['stands','pits'],['crew','pits'],['rain','chase'],['wet','detail'],['terrace',track.night?'chase':'trackside']] as const;
  for(const [view,mode] of views){
   const wet=view==='rain'||view==='wet'||view==='showers'||view==='wash',service=view==='crew'||view==='mechanics';
   const station=people&&!service?stand:view==='impact'?impact:view==='advert'?board:view==='bridge'?bridge-23:view==='verge'?apex-8:
    kerbs?apex-7-(wet?1.2*58:0):view==='straight'?track.LENGTH-8:view==='approach'?seats[circuit]:
    service?pitBox(track,'a'):view==='terrace'?seats[circuit]:track.LENGTH-140;
   const inspect=view==='impact'||view==='advert'||people;
   Object.assign(race.cars.a,{distance:station,offset:view==='verge'?4:kerbs?track.trackHalfWidth(apex)-.7:wall?track.PIT_SIDE*9.8:service?pitBoxOffset(track):0,speed:service||inspect?0:58,
    gear:service?1:7,pit:service?'stopped':'none',pitTime:service?1.4:0});
   Object.assign(race.cars.b,{distance:station-(backdrop||view==='terrace'&&track.night?9:125),offset:0,speed:58,gear:7,pit:'none'});
   race.control={revision:1,change:'',rain:wet?'heavy':'dry',wetness:wet?.94:0};
   race.time+=3;race.tick=Math.round(race.time*state.physicsHz);
   const start=race.time;
   function advance(seconds:number){
    race.time=start+seconds;
    race.tick=Math.round(race.time*state.physicsHz/FIELD_STEP_TICKS)*FIELD_STEP_TICKS;
    const d=station+58*seconds;
    race.cars.a.distance=d;
    race.cars.b.distance=d-11;
    race.field.forEach((car,i)=>Object.assign(car,{distance:d+(i<12?i+1:10-i)*10,offset:i%2?1.55:-1.55,speed:58,pit:'none'}));
   }
   if(grid)advance(0);
   if(!feed)await page.goto('/?spectate&quality=high&cameraDebug&shaderDebug&camera='+mode);
   else{
    feed.send(JSON.stringify(state));
    await page.locator('[data-camera="'+mode+'"]').first().evaluate(element=>(element as HTMLButtonElement).click());
   }
   await page.waitForFunction(mode=>{
    const stats=(window as any).__renderStats;
    if(stats?.modelError)throw Error(stats.modelError);
    return stats?.modelsReady&&stats.cameraMode===mode;
   },mode);
   if(people){
    const side=Math.sign(front),box=pitBoxOffset(track);
    const rise=track.id==='spa-francorchamps'?1.8:0;
    const lens=view==='fans'?{eye:at(stand+1,front-2*side,3.6+rise),target:at(stand,front+2*side,3.3+rise)}:
     view==='rows'?{eye:at(stand+7,front-10*side,4.5),target:at(stand,front+4*side,4.6)}:
     view==='mechanics'?{eye:at(station+4.1,box-track.PIT_SIDE*3.2,1.4),target:at(station+1.6,box-track.PIT_SIDE*1.6,.85)}:null;
    await page.evaluate(value=>{(window as any).__tracksideLens=value;},lens);
   }
   if(trackside){
    // Inspect the moulds and artwork with fixed lenses, then return to
    // the normal gameplay camera for the bridge and verge. Grid timings
    // are always captured through the original moving race camera.
    const edge=track.night?8:32,rail=track.night?8:16;
    const lens=view==='impact'?{eye:at(impact-4,outside*(edge-4.5),1.24),target:at(impact+2,outside*(edge-1),.95)}:
     view==='advert'?{eye:at(board-2,rail-4,1.35),target:at(board+4,rail-.35,1.05)}:null;
    await page.evaluate(value=>{(window as any).__tracksideLens=value;},lens);
   }
   if(wet&&!grid){
    for(let frame=1;frame<=36;frame++){
     race.time=start+frame/30;race.tick=Math.round(race.time*state.physicsHz);
     race.cars.a.distance=station+58*frame/30;
     feed!.send(JSON.stringify(state));
     await page.waitForTimeout(33);
    }
    await expect.poll(()=>page.evaluate(()=>(window as any).__renderStats.sprayPackets)).toBeGreaterThan(0);
   }
   const origin=performance.now();
   const timer=grid?setInterval(()=>{
    advance((performance.now()-origin)/1000);
    feed!.send(JSON.stringify(state));
   },1000/30):undefined;
   try{
   await page.waitForTimeout(grid?1200:650);
   if(backdrop&&!track.night&&view!=='skyline'){
    await page.evaluate(()=>{(window as any).__woodlandCount=0;});
    await expect.poll(()=>page.evaluate(()=>(window as any).__woodlandCount)).toBeGreaterThan(0);
   }
   const sample=await page.evaluate(async()=>{
    const frames:number[]=(window as any).__raceFrames;
    frames.length=0;
    const costs=(window as any).__cost;
    if(costs){costs.passes={};costs.materials={};}
    const deadline=performance.now()+12000;
    while(frames.length<91&&performance.now()<deadline)await new Promise(resolve=>requestAnimationFrame(resolve));
    if(frames.length<91)throw Error('Not enough race frames: '+frames.length);
    const intervals=frames.slice(1,91).map((time,index)=>time-frames[index]);
    const mean=intervals.reduce((sum,value)=>sum+value,0)/intervals.length;
    const {calls,triangles,modelError,cameraLabel,sprayPackets,reflectionWidth}= (window as any).__renderStats;
    return {mean,fps:1000/mean,p95:intervals.sort((left,right)=>left-right)[85],calls,triangles,modelError,cameraLabel,sprayPackets,reflectionWidth,costs};
   });
   expect(sample.modelError).toBeFalsy();
   if(service)expect(sample.cameraLabel).toContain('PIT BOX');
   if(wet){expect(sample.sprayPackets).toBeGreaterThan(0);expect(sample.reflectionWidth).toBeGreaterThan(0);}
   timing.push({view,cars:race.field.length+2,...sample});
   await page.locator('#viewport').screenshot({path:directory+'/'+view+'.png',style:'#viewport > :not(canvas){visibility:hidden!important}'});
   }finally{clearInterval(timer);}
  }
  console.log(circuit,timing);
  await writeFile(directory+'/frames.json',JSON.stringify(timing,null,2));
  expect(errors).toEqual([]);
 });
}
