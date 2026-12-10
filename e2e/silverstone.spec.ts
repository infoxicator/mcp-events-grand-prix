import {test,expect,type Page,type WebSocketRoute,type APIRequestContext} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import sharp from 'sharp';
import survey from '../src/race/assets/circuits/silverstone-manifest.json' with {type:'json'};
import type {RaceState} from '../src/race/types';

function monitor(page:Page){
 const errors:string[]=[];
 page.on('console',msg=>{if(msg.type()==='error'||/GL_INVALID|WebGL: INVALID/.test(msg.text()))errors.push(msg.text());});
 page.on('pageerror',e=>errors.push(e.message));
 page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
 return errors;
}
async function setup(page:Page,request:APIRequestContext){
 const links=await request.get('/api/default').then(r=>r.json());
 const state:RaceState=await request.get('/api/rooms/'+links.room+'/status').then(r=>r.json());
 const race=state.race;
 Object.assign(state,{speed:1,connected:{a:true,b:true}});
 Object.assign(race,{circuit:'silverstone',phase:'racing',tick:120,time:1,events:[],field:[],control:{rain:'dry',wetness:0,revision:0,change:''}});
 let feed:WebSocketRoute;
 function pose(d:number){
  Object.assign(race.cars.a,{distance:d,offset:0,speed:62,pit:'none',gear:7});
  Object.assign(race.cars.b,{distance:d-28,offset:1,speed:60,pit:'none',gear:7});
 }
 pose(1300);
 await page.routeWebSocket('**/api/rooms/*/ws',ws=>ws.onMessage(raw=>{
  const m=JSON.parse(String(raw));
  if(m.type==='join'){feed=ws;ws.send(JSON.stringify({type:'joined',team:null,canReset:true}));ws.send(JSON.stringify(state));}
  if(m.type==='ping')ws.send(JSON.stringify({type:'pong',sent:m.sent}));
 }));
 await page.goto('/?spectate&camera=wing&cameraDebug');
 await page.waitForFunction(()=>(window as any).__renderStats?.modelsReady);
 await page.keyboard.press('b');await expect(page.locator('body')).toHaveClass(/clean-feed/);
 return {race,pose,send(){race.time+=3;race.tick=Math.round(race.time*120);feed.send(JSON.stringify(state));}};
}
const unobstructed='#viewport > :not(canvas){visibility:hidden!important}';
test('Eight British GP broadcast views render with the live Wing, heritage apron and wet circuit',async({page,request})=>{
 const errors=monitor(page);
 await mkdir('artifacts',{recursive:true});
 const {race,pose,send}=await setup(page,request);
 for(const [name,mode,label,d] of [
  ['wing','wing','◉ The Wing',31],['maggotts','maggotts','↗ Maggotts',3450],
  ['aerial','helicopter','Aerial',3760],['cockpit','cockpit-a','Onboard',63],
  ['pits','pits','Pit lane',5680],['hangar','chase','Chase',3940],['fanzone','fanzone','Fan zone',155],['rain','wing','◉ The Wing',40]
 ] as const){
  pose(d);
  if(name==='cockpit')race.cars.a.offset=-4.7;
  if(name==='rain')Object.assign(race.control!,{rain:'light',wetness:.59});
  send();await page.keyboard.press('c');
  if(!['helicopter','cockpit-a','chase'].includes(mode))await page.getByText('More cameras',{exact:true}).click();
  await page.getByRole('button',{name:label,exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__renderStats.cameraMode)).toBe(mode);
  if(name==='wing'||name==='maggotts'){
   const start=name==='wing'?3.25:14.45;
   await page.waitForFunction(start=>{const t=(window as any).__renderStats.flypastSeconds;return t>=start&&t<start+.65;},start,{timeout:45000});
  }else await page.waitForTimeout(720);
  await page.locator('#viewport').screenshot({path:`artifacts/silverstone-${name}.png`,style:unobstructed});
 }
 expect(errors).toEqual([]);
});

test('Britannia LEDs change from Union Jack to Winston, weather watch and the finish flag',async({page,request},info)=>{
 const errors=monitor(page),{race,pose,send}=await setup(page,request);
 async function panel(name:string){
  const shot=await page.locator('#viewport').screenshot({style:unobstructed});
  // Project a patch of the actual curved panel into the fixed Wing lens.
  const patch=await page.evaluate(()=>{
   const v=document.querySelector('#viewport canvas')!.getBoundingClientRect(),s=(window as any).__renderStats;
   return {w:v.width,h:v.height,pos:s.cameraPosition as number[],rot:s.cameraQuaternion as number[],fov:s.cameraFov as number};
  });
  const T=await import('three');
  const cam=new T.PerspectiveCamera(patch.fov,patch.w/patch.h,.06,5000);cam.position.fromArray(patch.pos);cam.quaternion.fromArray(patch.rot);cam.updateMatrixWorld();
  const [x,y,z]=survey.britanniaCenter,bytes=await sharp(shot).removeAlpha().raw().toBuffer();
  const samples=Buffer.alloc(100*30*3);
  for(let j=0;j<30;j++)for(let i=0;i<100;i++){
   const a=survey.britanniaBearing+((i+.5)/100-.5)*2.12;
   const q=new T.Vector3(x+53*Math.sin(a),y+((j+.5)/30-.5)*27,z+53*Math.cos(a)).project(cam);
   const ix=Math.round((1+q.x)*patch.w/2),iy=Math.round((1-q.y)*patch.h/2);
   if(ix<0||ix>=patch.w||iy<0||iy>=patch.h)throw new Error('Britannia camera cropped the display');
   bytes.copy(samples,(j*100+i)*3,3*(iy*patch.w+ix),3*(iy*patch.w+ix+1));
  }
  await info.attach(name,{body:await sharp(samples,{raw:{width:100,height:30,channels:3}}).png().toBuffer(),contentType:'image/png'});
  return samples;
 }
 const programme=(name:string)=>expect.poll(()=>page.evaluate(()=>(window as any).__renderStats.britishProgramme)).toBe(name);
 await programme('BRITISH GRAND PRIX');const logo=await panel('British Grand Prix');
 pose(-95);send();await programme('WINSTON');await page.waitForTimeout(750);
 const left=await page.evaluate(()=>(window as any).__renderStats.bulldogGaze);
 pose(135);send();await expect.poll(()=>page.evaluate(()=>(window as any).__renderStats.bulldogGaze)).toBeGreaterThan(left+.6);
 const dog=await panel('Winston');
 pose(1400);race.cars.b.distance=race.cars.a.distance-6;send();await programme('MIND THE GAP');
 await page.waitForTimeout(700);const gap=await panel('Mind the gap');
 pose(5690);race.cars.a.pit='entry';send();await programme('BOX THIS LAP');
 await page.waitForTimeout(700);const tea=await panel('Tea break');
 pose(40);
 Object.assign(race.control!,{rain:'light',wetness:.30});send();await programme('TYPICAL BRITISH SUMMER');await page.waitForTimeout(1100);const wet=await panel('Union Jack umbrella');
 race.control!.rain='dry';race.control!.wetness=0;race.cars.a.distance=4*5884;send();await programme('CHEQUERED FLAG');await page.waitForTimeout(1050);const finish=await panel('Finish');
 function changed(a:Buffer,b:Buffer){
  let count=0;
  for(let i=0;i<a.length;i+=3)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>82)count++;
  return count;
 }
 expect(changed(gap,tea)).toBeGreaterThan(430);
 expect(changed(logo,dog)).toBeGreaterThan(400);expect(changed(dog,wet)).toBeGreaterThan(400);expect(changed(logo,finish)).toBeGreaterThan(330);
 expect(errors).toEqual([]);
});

test('Only the owner changes circuit and each venue exposes its own cameras in the shared room',async({page,browser,request})=>{
 const links=await request.get('/api/default').then(r=>r.json()),guest=await browser.newContext(),other=await guest.newPage();
 const errors=[monitor(page),monitor(other)];
 try{
  await page.goto(links.owner.replace('#','&team=a#'));await other.goto(links.spectator);
  await other.getByRole('button',{name:'Race menu'}).click();
  await expect(other.getByLabel('Circuit',{exact:true})).toBeHidden();
  await other.keyboard.press('Escape');
  for(const id of ['silverstone','las-vegas','silverstone','monza']){
   await page.getByRole('button',{name:'Race menu'}).click();
   await page.getByLabel('Circuit',{exact:true}).selectOption(id);
   await page.keyboard.press('Escape');
   for(const p of [page,other]){
    await expect(p.locator('body')).toHaveAttribute('data-room',links.room);
    await expect(p.locator('body')).toHaveAttribute('data-circuit',id);
    await expect(p.locator('#viewport canvas')).toHaveCount(1);
    await expect.poll(()=>p.evaluate(()=>(window as any).__renderStats?.modelsReady)).toBe(true);
    const more=p.getByText('More cameras',{exact:true});
    await more.click();
    for(const lens of ['wing','maggotts','fanzone','sphere','strip']){
     const available=(lens==='wing'||lens==='maggotts'||lens==='fanzone')?id==='silverstone':id==='las-vegas';
     await expect(p.locator('#'+lens+'-camera')).toBeVisible({visible:available});
    }
    if(p!==page||id!=='silverstone')await more.click();
   }
   if(id==='silverstone')await page.locator('#wing-camera').click();
   else await expect(page.locator('#viewport')).toHaveAttribute('data-camera','broadcast');
  }
  expect(errors.flat()).toEqual([]);
 }finally{await guest.close();}
});

test('Drive selects Silverstone and the MCP host renders its decoder-free model',async({page,baseURL})=>{
 const errors=monitor(page);
 await page.goto('/?drive');
 await page.locator('#lobby-circuit-seg button[data-circuit="silverstone"]').click();
 await expect(page.locator('body')).toHaveAttribute('data-circuit','silverstone');
 await page.getByRole('navigation',{name:'Setup steps'}).getByRole('button',{name:'Race',exact:true}).click();
 await page.locator('#drive-start-btn').click();
 await expect(page.locator('#drive-hud')).toBeVisible();
 await expect(page.locator('canvas[aria-label="Live 3D Silverstone circuit"]')).toBeVisible();
 const host=new URL(baseURL!);host.port=String(Number(host.port)+1);
 host.searchParams.set('multiplayer','1');host.searchParams.set('circuit','silverstone');
 const asset=page.waitForResponse(r=>r.url().includes('/mcp/assets/silverstone-mcp.glb-')&&r.ok());
 await page.goto(host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.locator('body')).toHaveAttribute('data-circuit','silverstone');
 await asset;
 await expect(app.locator('#viewport')).toHaveAttribute('data-feed-view','3d',{timeout:30000});
 await expect(app.locator('canvas[aria-label="Live 3D Silverstone circuit"]')).toBeVisible();
 expect(errors).toEqual([]);
});
