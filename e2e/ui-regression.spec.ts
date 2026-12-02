import {expect,test,type Locator} from '@playwright/test';
import {getTrack} from '../src/race/track';
import {createRace} from '../src/race/physics';
import type {RaceState} from '../src/race/types';

async function separated(a:Locator,b:Locator){
 const first=await a.boundingBox(),second=await b.boundingBox();
 return Boolean(first&&second&&(first.x+first.width<=second.x||second.x+second.width<=first.x||
  first.y+first.height<=second.y||second.y+second.height<=first.y));
}

test('the narrow landing shows every mode and a modal keeps fullscreen shortcuts out',async({page,request})=>{
 await page.setViewportSize({width:390,height:700});
 const links=await request.get('/api/default').then(response=>response.json());
 const state=await request.get('/api/rooms/'+links.room+'/status').then(response=>response.json()) as RaceState;
 state.race=createRace(3,'monza');
 state.replayAvailable=false;
 await page.routeWebSocket('**/api/rooms/*/ws',socket=>socket.onMessage(raw=>{
  if(JSON.parse(String(raw)).type==='join'){
   socket.send(JSON.stringify({type:'joined',team:null,canReset:true}));
   socket.send(JSON.stringify(state));
  }
 }));
 await page.goto('/');
 const nav=page.getByRole('navigation');
 for(const name of ['Watch','Drive','Historical races','Strategy lab'])await expect(nav.getByRole('link',{name,exact:true})).toBeVisible();
 await expect(page.locator('#replay-tools')).toBeHidden();
 await expect(page.locator('#replay-button')).toBeDisabled();
 await page.getByRole('button',{name:'Title sequence'}).click();
 const title=page.getByRole('dialog',{name:/MCP GRAND PRIX/});
 await expect(title).toBeVisible();
 await expect(title.getByRole('button')).toBeFocused();
 await page.keyboard.press('b');
 await expect(page.locator('body')).not.toHaveClass(/clean-feed/);
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Share race'}).click();
 const share=page.getByRole('dialog',{name:'Share race'});
 await share.evaluate(()=>{
  document.execCommand=()=>false;
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard unavailable');}}});
 });
 await share.getByRole('button',{name:'Copy A invitation'}).click();
 await expect(share.getByRole('textbox',{name:'Team A invitation'})).toBeFocused();
 await expect(share.getByRole('button',{name:/Invitation selected/})).toBeVisible();
 await share.getByRole('button',{name:'Close',exact:true}).click();
 await nav.getByRole('link',{name:'Watch',exact:true}).click();
 await expect(page.getByRole('button',{name:'Exit fullscreen'})).toBeInViewport();
 await page.getByRole('button',{name:'Exit fullscreen'}).click();
 await expect(nav.getByRole('link',{name:'Drive'})).toBeVisible();
});

test('classic pit wall promotes a private drive to a valid online room',async({page,context})=>{
 await page.setViewportSize({width:390,height:700});
 await page.goto('/?drive&circuit=silverstone&laps=5');
 await expect(page.locator('#drive-start-btn')).toBeEnabled();
 await expect(page.locator('#drive-start-btn')).toBeInViewport();
 const [pitWall]=await Promise.all([context.waitForEvent('page'),page.getByRole('link',{name:'Classic Pit Wall',exact:false}).click()]);
 await expect(pitWall.locator('#viewport')).toBeVisible();
 await expect(pitWall.locator('body')).toHaveAttribute('data-circuit','silverstone');
 await expect(pitWall.locator('body')).toHaveAttribute('data-view','spectator');
 await expect(page.locator('#drive-start-btn')).toBeEnabled();
 expect(new URL(pitWall.url()).searchParams.get('room')).toBe(new URL(page.url()).searchParams.get('room'));
 expect(new URL(pitWall.url()).searchParams.has('team')).toBe(false);
 expect(new URL(pitWall.url()).hash).toBe('');
});

test('an unpinned online cockpit waits for the room circuit before attaching a 3D canvas',async({page,request})=>{
 const links=await request.get('/api/default').then(response=>response.json());
 const state=await request.get('/api/rooms/'+links.room+'/status').then(response=>response.json()) as RaceState;
 state.race=createRace(3,'las-vegas');
 let sendSnapshot!:()=>void;
 await page.routeWebSocket('**/api/rooms/*/ws',socket=>socket.onMessage(raw=>{
  if(JSON.parse(String(raw)).type!=='join')return;
  socket.send(JSON.stringify({type:'joined',team:'a',role:'driver',canReset:false}));
  sendSnapshot=()=>socket.send(JSON.stringify(state));
 }));
 const drive=new URL(links.a);drive.searchParams.set('drive','');
 await page.goto(drive.href);
 const canvas=page.locator('#drive-viewport > canvas[aria-label]');
 await expect.poll(()=>Boolean(sendSnapshot)).toBe(true);
 await expect(page.locator('#drive-lobby')).toBeVisible();
 expect(await canvas.count()).toBe(0);
 sendSnapshot();
 await expect(canvas).toHaveAttribute('aria-label',/Las Vegas/);
});

test('invalid rooms offer recovery and a circuit tour exits to its own cameras',async({page})=>{
 await page.goto('/?room=00000000-0000-4000-8000-000000000000');
 await expect(page.getByRole('heading',{name:'Race unavailable'})).toBeVisible();
 await expect(page.getByRole('link',{name:'Back to the pit wall'})).toHaveAttribute('href',new URL('/',page.url()).href);
 await page.goto('/?track&circuit=las-vegas&solo');
 await expect(page.getByRole('heading',{name:getTrack('las-vegas').name})).toBeVisible();
 await page.getByRole('link',{name:'Back to cameras'}).click();
 await expect(page.locator('#viewport')).toBeVisible();
 await expect(page.locator('body')).toHaveAttribute('data-circuit','las-vegas');
});

test('narrow race and cockpit instruments have separate space and cockpit reset respects the seat',async({page,request})=>{
 await page.setViewportSize({width:390,height:700});
 const links=await request.get('/api/default').then(r=>r.json());
 const state=await request.get('/api/rooms/'+links.room+'/status').then(r=>r.json()) as RaceState;
 state.race=createRace(3,'monza');
 state.connected={a:true,b:true};
 state.drive=true;
 state.driverMode={a:'human',b:'autopilot'};
 Object.assign(state.race,{phase:'racing',time:30,tick:3600});
 Object.assign(state.race.cars.a,{distance:1100,speed:60});
 Object.assign(state.race.cars.b,{distance:1120,speed:60});
 const messages:string[]=[],drsRequests:boolean[]=[];
 await page.routeWebSocket('**/api/rooms/*/ws',socket=>socket.onMessage(raw=>{
  const message=JSON.parse(String(raw));
  messages.push(message.type);
  if(message.type==='control')drsRequests.push(message.input.drs);
  if(message.type==='join'){
   socket.send(JSON.stringify({type:'joined',team:message.team,role:'driver',canReset:false}));
   socket.send(JSON.stringify(state));
  }
 }));
 await page.goto('/?spectate&camera=maggotts');
 const stage=page.locator('#viewport');
 await expect(stage).toHaveAttribute('data-camera','broadcast');
 await expect(page.locator('#battle')).toBeVisible();
 await expect.poll(()=>separated(page.locator('.timing-tower'),page.locator('#battle'))).toBe(true);
 await expect.poll(()=>separated(page.locator('.timing-tower'),page.locator('.broadcast-bug'))).toBe(true);
 const zone=getTrack(state.race.circuit).DRS_ZONES[0];
 Object.assign(state.race.cars.a,{distance:zone.start+20,eligible:[true,true,true],brake:0});
 const drive=new URL(links.a);drive.searchParams.set('drive','');
 await page.goto(drive.href);
 const decrement=page.getByRole('button',{name:'Decrease brake bias'});
 for(let i=0;i<6;i++)await decrement.click();
 await expect(decrement).toBeDisabled();
 await page.keyboard.press('f');
 await expect.poll(()=>drsRequests.includes(true)).toBe(true);
 await page.getByRole('button',{name:'PIT WALL',exact:true}).click();
 await expect.poll(()=>separated(page.locator('#drive-mfd'),page.locator('#drive-tacho'))).toBe(true);
 await page.keyboard.press('Backspace');
 await expect(page.locator('#drive-pause')).toBeHidden();
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Reset lobby'}).click();
 await expect(page.getByRole('dialog',{name:'Cockpit menu'}).getByRole('status')).toContainText('Only the race owner');
 await expect(page.getByRole('button',{name:'Close menu'})).toBeVisible();
 expect(messages).not.toContain('reset');
});
