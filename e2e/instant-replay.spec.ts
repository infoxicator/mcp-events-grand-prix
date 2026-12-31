import {test,expect,type Locator} from '@playwright/test';
import {createRace} from '../src/race/physics';
import {pitBox,pitBoxOffset} from '../src/race/pit-service';
import {getTrack} from '../src/race/track';
import type {RaceState} from '../src/race/types';

async function fits(panel:Locator){
 return panel.evaluate(el=>{
  const bounds=el.getBoundingClientRect();
  return el.scrollWidth<=el.clientWidth+1&&bounds.left>=0&&bounds.right<=innerWidth+1&&
   [...el.querySelectorAll('button:not([hidden]),select')].every(node=>{
    const {left,top,right,bottom,width,height}=node.getBoundingClientRect();
    return left>=bounds.left&&top>=bounds.top&&right<=bounds.right+1&&bottom<=bounds.bottom&&
     !!node.contains(document.elementFromPoint(left+width/2,top+height/2));
   });
 });
}

for(const view of ['watch','drive'])test(view+' controls recorded pit stops, camera cuts and contacts without moving the live race',async({page,request})=>{
 const links=await request.get('/api/default').then(r=>r.json());
 const state=await request.get('/api/rooms/'+links.room+'/status').then(r=>r.json()) as RaceState;
 const drive=view==='drive';
 state.connected={a:true,b:true};state.drive=drive;state.replayAvailable=true;
 state.driverMode={a:'human',b:'autopilot'};
 const track=getTrack('monza'),box=pitBox(track,'a');
 const frames=Array.from({length:121},(_,i)=>{
  const r=createRace(3,track.id),t=i/15,service=(i-30)/15;
  Object.assign(r,{phase:'racing',time:180+t,tick:21600+8*i});
  Object.assign(r.cars.a,{distance:box+(service<0?service*10:service<2.6?0:(service-2.6)*10),
   offset:pitBoxOffset(track),pit:service<0?'entry':service<2.6?'stopped':'exit',
   speed:service<0||service>=2.6?10:0,pitTime:Math.min(2.6,Math.max(0,service))});
  Object.assign(r.cars.b,{distance:1100+t*43,speed:43});
  if(t>=6)r.cars.b.lastImpact={time:186,source:'BARRIER',strength:.82,station:1358,speed:43,side:1};
  return r;
 });
 const result=state.race=createRace(3,track.id);
 Object.assign(result,{phase:'finished',time:341,tick:40920,winner:'VER'});
 for(const [i,car] of [result.cars.a,result.cars.b,...result.field].entries())car.finishTime=308+i;
 result.field[2].finishTime=300;
 const finish=frames.slice(0,115).map((frame,i)=>{
  const r=structuredClone(frame),gap=(i-87)/15;
  r.time=300+gap;r.tick=36000+(i-87)*8;
  Object.assign(r.field[2],{distance:3*track.LENGTH+Math.min(gap,0)*74,offset:1.1,
   finishTime:gap>=0?300:null,speed:gap>=0?0:74,lineSpeed:gap>=0?74:undefined});
  return r;
 });
 const requests:string[]=[],errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.routeWebSocket('**/api/rooms/*/ws',socket=>socket.onMessage(raw=>{
  const message=JSON.parse(String(raw));
  if(message.type==='join'){
   socket.send(JSON.stringify({type:'joined',team:drive?'a':null,role:drive?'driver':'spectator',canReset:false}));
   socket.send(JSON.stringify(state));
  }
  if(message.type==='ping')socket.send(JSON.stringify({type:'pong',sent:message.sent}));
  if(message.type==='replay'){
   requests.push(message.clip);
   socket.send(JSON.stringify({type:'replay',frames:message.clip==='finish'?finish:frames}));
  }
  if(message.type==='control')errors.push('Control sent during replay');
 }));
 const url=new URL(links.a);
 url.searchParams.set('drive','');
 await page.goto(drive?url.href:'/?spectate');
 const results=page.locator(drive?'#drive-results':'#results');
 await expect(results).toBeVisible({timeout:20000});
 await results.locator(drive?'#res-replay-btn':'#results-replay').click();
 const panel=page.getByRole('region',{name:'Instant replay controls'});
 const slider=panel.getByRole('slider',{name:'Replay position'});
 await panel.getByRole('button',{name:'Pause replay'}).click();
 await panel.getByRole('button',{name:/Jump to pit stop/}).click();
 await expect(slider).toHaveValue('2000');
 await slider.fill('3100');
 const strip=page.getByRole('region',{name:'Pit service'});
 await expect(strip).toContainText('New tyres',{timeout:30000});
 await expect(strip.locator('time')).toHaveText('1.10');
 await expect.poll(()=>fits(panel)).toBe(true);
 const capture=async(name:string)=>{
  if(process.env.CAPTURE_REPLAY_SHOTS)await page.screenshot({path:process.env.CAPTURE_REPLAY_SHOTS+'/'+view+'-'+name+'.png'});
 };
 await capture('pit');
 await panel.getByRole('button',{name:'Next frame'}).click();
 await expect(slider).toHaveValue('3133');
 await slider.press('ArrowLeft');
 await expect(slider).toHaveValue('3067');
 await slider.fill('4601');await expect(strip).toHaveAttribute('data-signal','green');
 await expect(strip.locator('[data-stage="locked"]')).toHaveCount(4);
 await panel.getByRole('button',{name:/Jump to impact/}).click();
 const camera=panel.getByLabel('Replay camera');
 await expect(camera).toHaveValue('trackside');
 await expect(slider).toHaveValue('6000');
 await expect(strip).toBeHidden();
 await slider.fill('6150');await capture('impact');
 await camera.selectOption('helicopter');
 await panel.getByLabel('Replay speed').selectOption('0.25');
 await page.setViewportSize({width:375,height:760});
 await panel.scrollIntoViewIfNeeded();
 await expect.poll(()=>fits(panel)).toBe(true);
 await expect(slider).toHaveValue('6150');
 await capture('narrow');
 await slider.fill('3100');await camera.selectOption('pits');
 await expect(strip).toBeVisible();
 await expect.poll(async()=>await strip.evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('.instant-controls')!.getBoundingClientRect().top)).toBe(true);
 await capture('narrow-pit');
 await panel.getByRole('button',{name:'Play replay'}).click();
 await expect(slider).not.toHaveValue('3100');
 await panel.getByRole('button',{name:'Latest'}).click();
 await expect(panel.getByRole('button',{name:'Highlight'})).toBeEnabled();
 await expect(panel.getByLabel('Replay speed')).toHaveValue('0.25');
 await panel.getByRole('button',{name:'Race finish'}).click();
 await panel.getByRole('button',{name:'Pause replay'}).click();
 await panel.getByRole('button',{name:/Jump to finish/}).click();
 await expect(slider).toHaveValue('5800');
 await expect(camera).toHaveValue('trackside');
 await expect.poll(()=>fits(panel)).toBe(true);
 await page.setViewportSize({width:1280,height:800});
 await expect(panel.locator('.instant-badge')).toHaveText('P1 · VER');
 await capture('chequered');
 await panel.getByRole('button',{name:'Back to live'}).click();
 await expect(panel).toHaveCount(0);await expect(results).toBeVisible();
 expect(requests).toEqual(['highlight','recent','finish']);
 expect(errors).toEqual([]);
});
