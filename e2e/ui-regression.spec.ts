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
 await menu.getByRole('button',{name:'Title sequence'}).click();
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
 await expect(nav.getByRole('link',{name:'Drive'})).toBeVisible();
 await expect(page.locator('#race-event-log')).toHaveCount(0);
});

test('Drive shares the web navigation and promotes the chosen setup with a Team B invitation',async({page,context,request})=>{
 await page.setViewportSize({width:390,height:700});
 await page.goto('/?drive');
 const navigation=page.getByRole('navigation',{name:'Race modes'});
 await expect(navigation.getByRole('link')).toHaveText(['Watch','Strategy lab','Historical races','Drive']);
 await expect(navigation.getByRole('link',{name:'Drive'})).toHaveAttribute('aria-current','page');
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
