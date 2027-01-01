import {expect,test,type WebSocketRoute} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {getTrack} from '../src/race/track';
import {brandHtml} from '../src/race/branding';
import {pitBox,pitBoxOffset} from '../src/race/pit-service';
import type {RaceState} from '../src/race/types';

const output=process.env.CIRCUIT_REVIEW_DIR
 ?`artifacts/${process.env.CIRCUIT_REVIEW_DIR}/spa-francorchamps`
 :'artifacts/circuits-v2/spa-francorchamps';
const shots=[
 ['eau-rouge','eau-rouge',810],['pouhon','pouhon',3610],
 ['main-straight','chase',6820],['pits','pits',6810],['aerial','helicopter',1000],
 ['cockpit','cockpit-a',760],['fan-zone','fanzone',1200],
 ['endurance','chase',525],['bus-stop','helicopter',6565],['pit-service','pits',6810],
 ['radar-clear','radar',858],['wet-eau-rouge','eau-rouge',810],
 ['dry-blanchimont','chase',5820],['radar','radar',858],['chequered','radar',889],
] as const;
for(const variant of ['including the Ardennes shower','with locked branding','with high-quality wet reflections'] as const)test('Spa broadcast captures '+variant,async({page,request})=>{
 const clean=variant==='with locked branding',high=variant==='with high-quality wet reflections';
 test.setTimeout(240000);
 const {room}=await request.get('/api/default').then(r=>r.json());
 const state:RaceState=await request.get('/api/rooms/'+room+'/status').then(r=>r.json());
 const race=state.race;
 Object.assign(state,{connected:{a:true,b:true},speed:1});
 Object.assign(race,{circuit:'spa-francorchamps',phase:'racing',field:[],time:40,tick:4800});
 let feed:WebSocketRoute|undefined;
 await page.routeWebSocket('**/api/rooms/*/ws',ws=>ws.onMessage(raw=>{
  const m=JSON.parse(String(raw));
  if(m.type==='join'){feed=ws;ws.send(JSON.stringify({type:'joined',team:null,canReset:true}));ws.send(JSON.stringify(state));}
  if(m.type==='ping')ws.send(JSON.stringify({type:'pong',sent:m.sent}));
 }));
 const directory=process.env.CHATGPT_DIRECTORY==='1',unbrandedBuild=process.env.VITE_BRANDING_MODE==='unbranded';
 if(clean&&!directory&&!unbrandedBuild)await page.route('**/?spectate*',async route=>{
  const res=await route.fetch();await route.fulfill({response:res,body:brandHtml(await res.text(),true,'branded')});
 });
 const errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
 await mkdir(output,{recursive:true});
 const views=clean?(directory?[
  ['directory-pits','pits',6810],['directory-pit-service','pits',6810],['directory-fan-zone','fanzone',1200],
 ] as const:[['unbranded','pits',6810] as const]):
  high?[['wet-reflections','eau-rouge',810] as const,['dry-reflections','chase',5820] as const]:shots;
 for(const [name,mode,station] of views){
  const spa=getTrack('spa-francorchamps'),service=name.endsWith('pit-service');
  for(const team of ['a','b'] as const)Object.assign(race.cars[team],{
   distance:service&&team==='a'?pitBox(spa,team):station-(team==='b'?24:0),
   offset:service&&team==='a'?pitBoxOffset(spa):0,
   speed:service&&team==='a'?0:56,gear:service&&team==='a'?1:7,
   pit:service&&team==='a'?'stopped':'none',pitTime:service&&team==='a'?1.4:0,
  });
  if(name==='wet-eau-rouge'||name==='wet-reflections')race.control={revision:1,change:'Valley shower',rain:'heavy',wetness:.42,sectorWetness:[.93,.29,.04]};
  if(name==='chequered')race.cars.a.distance+=race.laps*spa.LENGTH;
  race.time+=1;race.tick+=120;
  if(!feed){
   await page.goto('/?spectate&camera='+mode+'&cameraDebug'+(high?'&quality=high':''));
  }else{
   feed.send(JSON.stringify(state));
   await page.locator('[data-camera="'+mode+'"]').first().evaluate(el=>(el as HTMLButtonElement).click());
  }
  await page.waitForFunction(mode=>(window as any).__renderStats?.modelsReady&&(window as any).__renderStats.cameraMode===mode,mode);
  if(name==='wet-eau-rouge')await page.waitForFunction(()=>(window as any).__renderStats.rainDrops>0);
  if(name==='dry-blanchimont')await page.waitForFunction(()=>(window as any).__renderStats.rainDrops===0);
  if(high)await expect.poll(()=>page.evaluate(()=>(window as any).__renderStats.reflectionWidth)).toBe(name==='wet-reflections'?512:0);
  if(clean){
   await expect(page.locator('html')).toHaveAttribute('data-branding','unbranded');
   if(directory)await expect(page.locator('html')).toHaveAttribute('data-chatgpt-directory','');
   await expect(page.locator('#grand-prix-name')).toHaveText('BELGIAN GP');
   if(directory||unbrandedBuild)await expect(page.locator('#viewport')).not.toContainText(/Ferrari|Mercedes|Grand Prix/i);
  }
  await page.waitForTimeout(500);
  await page.locator('#viewport').screenshot({path:output+'/'+name+'.png',style:clean?'':'#viewport > :not(canvas){visibility:hidden!important}'});
 }
 expect(errors).toEqual([]);
});
