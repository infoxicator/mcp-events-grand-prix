import {expect,test,type Locator} from '@playwright/test';
import {getTrack} from '../src/race/track';
import {createRace} from '../src/race/physics';
import type {RaceState} from '../src/race/types';

async function separated(a:Locator,b:Locator){
 const first=await a.boundingBox(),second=await b.boundingBox();
 return Boolean(first&&second&&(first.x+first.width<=second.x||second.x+second.width<=first.x||
  first.y+first.height<=second.y||second.y+second.height<=first.y));
}

test('home launches the selected local AI broadcast without the default lobby',async({page})=>{
 const api:string[]=[];
 page.on('request',request=>{
  if(new URL(request.url()).pathname.startsWith('/api/'))api.push(request.url());
 });
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'Race setup'})).toBeVisible();
 await expect(page.locator('.drive-card:visible')).toHaveCount(1);
 await expect(page.getByRole('button',{name:'Start this race'})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'Race',exact:true})).toHaveAttribute('aria-current','page');
 const canvas=page.locator('#drive-viewport > canvas[aria-label]');
 await expect(canvas).toHaveAttribute('aria-label',/Monza/);
 const laps=page.getByRole('group',{name:'Number of laps'});
 for(const option of await laps.getByRole('button').all())expect(await option.getAttribute('disabled')).toBeNull();
 await laps.getByRole('button',{name:'5 laps'}).click();
 await page.getByRole('button',{name:'Silverstone · Day'}).click();
 await expect(canvas).toHaveAttribute('aria-label',/Silverstone/);
 await page.getByText('Driving assists',{exact:true}).click();
 await expect(page.getByText(/Room:.*Connecting/)).toHaveCount(0);
 await page.getByRole('button',{name:'Watch AI',exact:true}).click();
 await expect(page.getByText('Driving assists',{exact:true})).toBeHidden();
 await expect(page.getByText('Keyboard controls',{exact:true})).toBeHidden();
 await page.getByRole('button',{name:'Watch race · 5 laps'}).click();
 await expect(page.getByRole('link',{name:'Watch',exact:true})).toHaveAttribute('aria-current','page');
 await expect(page.locator('body')).toHaveAttribute('data-phase',/lights|racing/);
 await expect(page.locator('body')).toHaveAttribute('data-circuit','silverstone');
 await expect(page.locator('#lap-counter')).toContainText('/ 5');
 await expect(page.locator('#waiting')).toBeHidden();
 expect(api).toEqual([]);
});

test('shared Watch AI keeps the setup CTA in view and sends both links to the same live room',async({page,context,request})=>{
 await page.setViewportSize({width:390,height:420});
 await page.goto('/');
 const start=page.locator('#drive-start-btn');
 await page.getByRole('button',{name:'Jev System 1'}).click();
 await expect(page.getByLabel('Provider',{exact:true})).toBeInViewport();
 await expect(page.locator('#lobby-title')).toBeInViewport();
 await expect(start).toBeInViewport();
 const fields=page.locator('.drive-setup-fields');
 await expect.poll(()=>fields.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
 const cta=await start.boundingBox();
 await fields.evaluate(el=>{el.scrollTop=el.scrollHeight;});
 expect(await start.boundingBox()).toEqual(cta);
 await page.getByRole('button',{name:'Watch AI'}).click();
 await page.getByRole('button',{name:'10 laps'}).click();
 await page.getByRole('button',{name:'Las Vegas · Night'}).click();
 await page.getByRole('button',{name:'Add Multiplayer · Share race'}).click();
 const team=new URL(await page.getByRole('textbox',{name:'Team B invitation'}).inputValue());
 const spectator=new URL(await page.getByRole('textbox',{name:'Spectator link'}).inputValue());
 expect(spectator.searchParams.get('room')).toBe(team.searchParams.get('room'));
 expect(spectator.hash).toBe('');
 await expect(start).toBeInViewport();
 await expect(start).toHaveText('Watch race · 10 laps');
 await start.click();
 const room=team.searchParams.get('room');
 await expect.poll(async()=>{
  const state:RaceState=await request.get('/api/rooms/'+room+'/status').then(response=>response.json());
  return {phase:state.race.phase,laps:state.race.laps,circuit:state.race.circuit};
 }).toEqual({phase:expect.stringMatching(/lights|racing/),laps:10,circuit:'las-vegas'});
 const guest=await context.newPage();
 try{
  await guest.goto('/');
  await guest.getByText('Join by invitation',{exact:true}).click();
  await guest.getByRole('textbox',{name:'Race invitation'}).fill(team.href);
  await guest.getByRole('button',{name:'Join race',exact:true}).click();
  await expect(guest.locator('#viewport')).toBeVisible();
  await expect(guest.locator('body')).toHaveAttribute('data-room',room!);
  await expect(guest.locator('body')).toHaveAttribute('data-phase',/lights|racing/);
 }finally{await guest.close();}
});

for(const [driver,mode] of [['Manual','human'],['Autopilot','autopilot']])test(`home launches ${driver} in the cockpit with controls in the menu`,async({page})=>{
 await page.setViewportSize({width:390,height:700});
 await page.goto('/');
 await page.getByRole('button',{name:driver,exact:true}).click();
 await page.getByRole('button',{name:'Start race · 3 laps'}).click();
 await expect(page.locator('body')).toHaveAttribute('data-driver-mode',mode);
 await expect(page.locator('#drive-lobby')).toBeHidden();
 const hud=page.locator('#drive-hud');
 await expect(hud.locator('.drive-quick-actions > button')).toHaveCount(3);
 await expect(hud.locator('#drive-mode-switcher,.dst-tag:visible')).toHaveCount(0);
 await expect(page.locator('#drive-conn-pill')).toBeHidden();
 await hud.locator('#drive-menu-btn').click();
 const menu=page.getByRole('dialog',{name:'Cockpit menu'});
 await expect(menu.getByRole('group',{name:'Driver control mode'}).getByRole('button')).toHaveText(['YOU','JEV','AUTOPILOT']);
 await expect(menu.getByRole('button',{name:mode==='human'?'YOU':'AUTOPILOT',exact:true})).toHaveAttribute('aria-pressed','true');
});

test('standalone broadcast puts cameras and live race control in compact disclosures',async({page,request})=>{
 const links=await request.get('/api/default').then(response=>response.json());
 const fixture=await request.get('/api/rooms/'+links.room+'/status').then(response=>response.json()) as RaceState;
 fixture.race=createRace(3,'silverstone');
 fixture.drive=true;
 fixture.connected={a:true,b:true};
 let update:()=>void=()=>{};
 await page.routeWebSocket('**/api/rooms/*/ws',socket=>socket.onMessage(raw=>{
  if(JSON.parse(String(raw)).type!=='join')return;
  socket.send(JSON.stringify({type:'joined',team:null,canReset:true}));
  update=()=>socket.send(JSON.stringify(fixture));
  update();
 }));
 await page.goto(links.owner);
 const feed=page.locator('.feed-top');
 const viewport=page.locator('#viewport');
 await expect(feed).toContainText('BRITISH GRAND PRIX');
 expect((await feed.boundingBox())?.height).toBeLessThanOrEqual(48);
 await expect(page.locator('.race-heading,#camera-name')).toHaveCount(0);
 await expect(page.locator('.mode-topbar [role="status"]')).toBeHidden();
 await expect(page.locator('.mode-topbar .mock-badge')).toHaveCount(0);
 await expect(page.locator('.telemetry-strip')).toBeHidden();
 await expect(page.getByRole('group',{name:'Primary cameras'}).getByRole('button')).toHaveText(['Broadcast','Onboard','Chase','Aerial','Showroom']);
 await expect(page.getByRole('button',{name:'Pit lane'})).toBeHidden();
 const cameras=page.getByText('More cameras',{exact:true});
 await cameras.click();
 await expect(page.getByRole('button',{name:'The Wing'})).toBeVisible();
 await page.getByRole('button',{name:'Pit lane'}).click();
 await expect(viewport).toHaveAttribute('data-camera','pits');
 await expect(page.getByRole('button',{name:'Pit lane'})).toBeHidden();
 const control=page.locator('#race-control-menu > summary');
 await expect(control).toBeHidden();
 Object.assign(fixture.race,{phase:'lights',tick:1});
 update();
 await expect(page.locator('.telemetry-strip')).toBeVisible();
 Object.assign(fixture.race,{phase:'racing',tick:2});
 update();
 await expect(control).toBeVisible();
 const flags=page.getByRole('button',{name:'Yellow flags'});
 await expect(flags).toBeHidden();
 await control.click();
 await expect(flags).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(flags).toBeHidden();
});

test('the narrow Pit Wall keeps legacy invitations and the explicit intro',async({page,request})=>{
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
 await page.goto('/?spectate');
 const nav=page.getByRole('navigation');
 for(const name of ['Race','Watch','Historical races','Strategy lab'])await expect(nav.getByRole('link',{name,exact:true})).toBeVisible();
 await expect(page.locator('#replay-tools')).toBeHidden();
 await expect(page.locator('#replay-button')).toBeDisabled();
 const feed=page.locator('.feed-top');
 await expect(feed.getByRole('button')).toHaveText(['Clean broadcast','Enable sound','Race menu']);
 await expect(page.locator('#race-event-log,#solo-race,.lobby-seats')).toHaveCount(0);
 await expect(page.getByText(/Launch (Ferrari|Mercedes)|Solo lobby/)).toHaveCount(0);
 await expect(page.locator('#waiting').getByRole('link',{name:'Watch a new race',exact:true})).toBeVisible();
 const toggle=feed.getByRole('button',{name:'Race menu'});
 await toggle.click();
 const menu=page.getByRole('dialog',{name:'Race menu'});
 await expect(menu.getByLabel('Circuit',{exact:true})).toBeEnabled();
 await expect(menu.getByLabel('Driver matchup')).toBeEnabled();
 await expect(menu.getByText('Join by invitation',{exact:true})).toBeVisible();
 await expect(menu.getByRole('button',{name:'Title sequence'})).toHaveCount(0);
 await page.goto('/?spectate&intro');
 const title=page.getByRole('dialog',{name:/MCP GRAND PRIX/});
 await expect(title).toBeVisible();
 await expect(title.getByRole('button')).toBeFocused();
 await page.keyboard.press('b');
 await expect(page.locator('body')).not.toHaveClass(/clean-feed/);
 await page.keyboard.press('Escape');
 await toggle.click();
 const share=menu.locator('#share-toggle');
 await share.getByText('Share race',{exact:true}).click();
 await share.evaluate(()=>{
  document.execCommand=()=>false;
  Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('Clipboard unavailable');}}});
 });
 await share.getByRole('button',{name:'Copy A invitation'}).click();
 await expect(share.getByRole('textbox',{name:'Team A invitation'})).toBeFocused();
 await expect(share.getByRole('button',{name:/Link selected/})).toBeVisible();
 await menu.getByRole('button',{name:'Close',exact:true}).click();
 await nav.getByRole('link',{name:'Watch',exact:true}).click();
 await expect(page.getByRole('button',{name:'Exit fullscreen'})).toBeInViewport();
 await page.getByRole('button',{name:'Exit fullscreen'}).click();
 await expect(nav.getByRole('link',{name:'Race',exact:true})).toBeVisible();
 await expect(page.locator('#race-event-log')).toHaveCount(0);
});

test('Drive shares the web navigation and promotes the chosen setup with a Team B invitation',async({page,context,request})=>{
 await page.setViewportSize({width:390,height:700});
 await page.goto('/?drive');
 const navigation=page.getByRole('navigation',{name:'Race modes'});
 await expect(navigation.getByRole('link')).toHaveText(['Race','Watch','Strategy lab','Historical races']);
 await expect(navigation.getByRole('link',{name:'Race',exact:true})).toHaveAttribute('aria-current','page');
 await expect(page.getByRole('link',{name:/Classic Pit Wall/})).toHaveCount(0);
 await expect(page.locator('#lobby-eng-seg,#pause-eng-seg,#race-event-log')).toHaveCount(0);
 const start=page.locator('#drive-start-btn');
 await expect(start).toBeEnabled();
 await expect(start).toBeInViewport();
 const laps=page.getByRole('group',{name:'Number of laps'});
 await expect(laps.getByRole('button')).toHaveText(['3 laps','5 laps','10 laps']);
 await laps.getByRole('button',{name:'10 laps'}).click();
 await expect(start).toHaveText('Start race · 10 laps');
 await page.getByRole('button',{name:'Silverstone · Day'}).click();
 await page.getByRole('button',{name:'Add Multiplayer · Share race'}).click();
 const invitation=page.getByRole('textbox',{name:'Team B invitation'});
 await expect(invitation).toBeVisible();
 const spectatorLink=await page.getByRole('link',{name:'Spectator link'}).getAttribute('href');
 const watch=new URL(spectatorLink!);
 const room=new URL(page.url()).searchParams.get('room');
 expect(watch.searchParams.get('room')).toBe(room);
 expect(watch.searchParams.has('spectate')).toBe(true);
 expect(watch.hash).toBe('');
 const status=async()=>request.get('/api/rooms/'+room+'/status').then(response=>response.json()) as Promise<RaceState>;
 expect((await status()).race).toMatchObject({laps:10,circuit:'silverstone'});
 await expect(start).toBeDisabled();
 const guest=await context.newPage();
 try{
  await guest.goto('/?drive');
  await guest.getByText('Join by invitation',{exact:true}).click();
  await guest.getByRole('textbox',{name:'Race invitation'}).fill(await invitation.inputValue());
  await guest.getByRole('button',{name:'Join race',exact:true}).click();
  await expect(guest.locator('#drive-root')).toHaveAttribute('data-seat','b');
  await expect.poll(async()=>(await status()).connected).toEqual({a:true,b:true});
  await page.bringToFront();
  await expect(start).toBeEnabled();
  await laps.getByRole('button',{name:'5 laps'}).click();
  await expect.poll(async()=>(await status()).race.laps).toBe(5);
  await start.click();
  await expect.poll(async()=>(await status()).race.phase).toMatch(/lights|racing/);
 }finally{await guest.close();}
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
 await expect(page.getByRole('link',{name:'Back to Race setup'})).toHaveAttribute('href',new URL('/',page.url()).href);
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
