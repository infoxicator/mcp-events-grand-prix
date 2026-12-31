import {expect,test,type Locator} from '@playwright/test';
import {getTrack} from '../src/race/track';
import {createRace} from '../src/race/physics';
import type {RaceState} from '../src/race/types';

async function separated(a:Locator,b:Locator){
 const first=await a.boundingBox(),second=await b.boundingBox();
 return Boolean(first&&second&&(first.x+first.width<=second.x||second.x+second.width<=first.x||
  first.y+first.height<=second.y||second.y+second.height<=first.y));
}

for(const width of [1440,480,390,360]){
 test(`the timing tower header fits both broadcast layouts at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.goto('/?watch&view=telemetry&laps=20');
  const body=page.locator('body');
  const header=page.locator('.tower-header');
  const toggle=header.locator('#grid-toggle');
  const lap=header.locator('#lap-counter');
  await expect(lap).toHaveText('LAP 1 / 20');
  await page.evaluate(()=>document.fonts.ready);
  await page.keyboard.press('Escape');
  await expect(body).not.toHaveClass(/clean-feed/);

  for(const clean of [false,true]){
   if(clean){
    await page.getByRole('button',{name:'Clean broadcast'}).click();
    await expect(body).toHaveClass(/clean-feed/);
   }
   for(const expanded of [false,true]){
    await expect(toggle).toHaveText(expanded?'Show key cars':'Show full grid');
    expect(await separated(toggle,lap)).toBe(true);
    const bounds=(await header.boundingBox())!;
    for(const label of [toggle,lap]){
     const box=(await label.boundingBox())!;
     expect(box.x).toBeGreaterThan(bounds.x);
     expect(box.x+box.width).toBeLessThan(bounds.x+bounds.width);
     const lines=await label.evaluate(element=>{
      const range=document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length;
     });
     expect(lines).toBe(1);
    }
    await toggle.click();
   }
  }
 });
}

test('home keeps Watch in the topbar and opens an instant local AI broadcast',async({page})=>{
 const api:string[]=[];
 page.on('request',request=>{
  if(new URL(request.url()).pathname.startsWith('/api/'))api.push(request.url());
 });
 await page.goto('/');
 await expect(page.getByRole('heading',{name:'Race setup'})).toBeVisible();
 await expect(page.locator('.drive-card:visible')).toHaveCount(1);
 await expect(page.locator('#lobby-driver-seg [data-dmode="watch"]')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Watch AI',exact:true})).toHaveCount(0);
 await expect(page.getByRole('link',{name:'Race',exact:true})).toHaveAttribute('aria-current','page');
 const watch=page.getByRole('link',{name:'Watch',exact:true});
 await expect(watch).toHaveAttribute('href','/?watch');
 await watch.click();
 await expect(page).toHaveURL(/\/\?watch$/);
 await expect(page.locator('body')).toHaveAttribute('data-phase',/lights|racing/);
 await expect(page.locator('#waiting')).toBeHidden();
 expect(api).toEqual([]);
});

for(const viewport of [{width:1280,height:900},{width:320,height:570}]){
 test(`Race setup panels stay aligned at ${viewport.width}px`,async({page})=>{
  await page.setViewportSize(viewport);
  await page.goto('/');
  const lobby=page.locator('#drive-lobby');
  const fields=lobby.locator('.drive-setup-fields');
  const start=lobby.locator('#drive-start-btn');
  const circuit=lobby.getByRole('group',{name:'Circuit'});
  const next=lobby.getByRole('button',{name:'Next',exact:true});
  await expect(next).toBeInViewport({ratio:1});
  await expect(start).toBeHidden();
  await expect(lobby.getByRole('heading',{name:'Choose your circuit'})).toBeVisible();
  const frame=(await lobby.boundingBox())!;
  expect(frame.width).toBe(viewport.width);
  expect(frame.y+frame.height).toBe(viewport.height);
  if(viewport.width===1280){
   await lobby.getByRole('button',{name:'Fullscreen',exact:true}).click();
   await expect.poll(()=>page.evaluate(()=>Boolean(document.fullscreenElement))).toBe(true);
   await lobby.getByRole('button',{name:'Exit fullscreen',exact:true}).click();
   await expect.poll(()=>page.evaluate(()=>Boolean(document.fullscreenElement))).toBe(false);
  }
  await expect(circuit.locator('small')).toHaveText(['Day','Day','Day','Night']);
  await page.evaluate(()=>document.fonts.ready);

  const maps=circuit.locator('svg.drive-circuit-outline');
  await expect(maps).toHaveCount(4);
  const paths=await maps.locator('path').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));
  expect(new Set(paths).size).toBe(4);
  for(const [i,path] of paths.entries()){
   expect(path).toMatch(/^M.+Z$/);
   await expect(maps.nth(i)).toBeVisible();
  }

  const circuitLabels=await circuit.getByRole('button').evaluateAll(buttons=>buttons.map(button=>{
   const name=button.firstChild!;
   const range=document.createRange();
   range.selectNodeContents(name);
   return {id:button.getAttribute('data-circuit'),lines:range.getClientRects().length};
  }));
  expect(circuitLabels).toEqual(['monza','spa-francorchamps','silverstone','las-vegas'].map(id=>({id,lines:1})));

  const edges=()=>lobby.evaluate(el=>['.drive-card-head','.race-setup-nav','.drive-cta-row'].map(selector=>{
   const {left,right}=el.querySelector(selector)!.getBoundingClientRect();
   return [Math.round(left*devicePixelRatio),Math.round(right*devicePixelRatio)];
  }));
  const [header,...rows]=await edges();
  for(const row of rows)expect(row).toEqual(header);
  expect(await fields.evaluate(el=>el.scrollHeight-el.clientHeight)).toBe(0);
  for(const card of await circuit.locator('button').all()){
   await expect.poll(()=>card.evaluate(el=>getComputedStyle(el,'::before').backgroundImage)).toContain('card');
  }
  await next.click();
  await expect(lobby.getByRole('heading',{name:'Choose your driver'})).toBeFocused();

  for(const label of ['Driving assists','Keyboard controls']){
   const summary=lobby.locator('summary').filter({hasText:label});
   await summary.click();
   await expect(summary).toHaveCSS('outline-style','none');
   await page.keyboard.press('Tab');
   await page.keyboard.press('Shift+Tab');
   await expect(summary).toBeFocused();
   await expect(summary).toHaveCSS('outline-style','solid');
   const ring=await summary.evaluate(el=>{
    const style=getComputedStyle(el);
    const inset=-parseFloat(style.outlineOffset);
    const marker=getComputedStyle(el,'::after');
    return {
     inset,
     radius:parseFloat(style.borderBottomRightRadius),
     markerClearance:parseFloat(style.paddingRight)+parseFloat(marker.marginRight)-inset,
     textClearance:parseFloat(style.paddingLeft)-inset,
    };
   });
   expect(ring.inset).toBeGreaterThanOrEqual(3);
   expect(ring.radius).toBeGreaterThan(ring.inset);
   expect(ring.markerClearance).toBeGreaterThanOrEqual(6);
   expect(ring.textClearance).toBeGreaterThanOrEqual(6);
  }

  const assistRows=await lobby.locator('.drive-assist-row').evaluateAll(rows=>rows.map(row=>{
   const bounds=row.getBoundingClientRect();
   const group=row.querySelector('.drive-seg')!.getBoundingClientRect();
   return {
    rightInset:bounds.right-group.right,
    leftInset:group.left-bounds.left,
    pills:[...row.querySelectorAll('button')].map(button=>{
     const range=document.createRange();
     range.selectNodeContents(button);
     const text=range.getBoundingClientRect();
     const pill=button.getBoundingClientRect();
     return {label:button.textContent,clearance:Math.min(text.left-pill.left,pill.right-text.right)};
    }),
   };
  }));
  expect(assistRows.map(row=>row.pills.length)).toEqual([3,3,2,3,2,3,2]);
  for(const row of assistRows){
   expect(row.rightInset).toBeCloseTo(0);
   expect(row.leftInset).toBeGreaterThanOrEqual(0);
   for(const pill of row.pills)expect(pill.clearance,`${pill.label} pill text clearance`).toBeGreaterThanOrEqual(7);
  }

  const shortcuts=await lobby.locator('.drive-shortcut').evaluateAll(items=>items.map(item=>({
   y:item.getBoundingClientRect().top,
   overflow:item.scrollWidth-item.clientWidth,
  })));
  expect(shortcuts).toHaveLength(11);
  expect(shortcuts.every(item=>item.overflow===0)).toBe(true);
  if(viewport.width===320)expect(new Set(shortcuts.map(item=>item.y)).size).toBeGreaterThan(1);

  await next.click();
  await expect(lobby.getByRole('heading',{name:'Ready to race'})).toBeFocused();
  const tyres=lobby.getByRole('group',{name:'Starting tyres'});
  await tyres.getByRole('button',{name:'Hard'}).click();
  await expect(tyres.getByRole('button',{name:'Hard'})).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>tyres.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await expect(lobby.getByText('Join by invitation',{exact:true})).toBeVisible();
  const share=lobby.getByRole('button',{name:'Add Multiplayer · Share race'});
  await share.click();
  await expect(lobby.getByRole('button',{name:'Share race',exact:true})).toHaveAttribute('aria-expanded','true');
  await expect(lobby.locator('#drive-share-panel #drive-share-links')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>(window as any).__raceState?.race.cars.a.compound)).toBe('hard');
  await expect(start).toHaveText('Waiting for the invited driver…');
  await expect(start).toBeInViewport({ratio:1});
  const cta=await start.boundingBox();
  await fields.evaluate(el=>{el.scrollTop=0;});
  await fields.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  expect(await start.boundingBox()).toEqual(cta);
  expect(await edges()).toEqual([header,header,header]);
 });
}

test('Race setup keeps Next in view while driver settings scroll',async({page})=>{
 await page.setViewportSize({width:390,height:420});
 await page.goto('/');
 const next=page.getByRole('button',{name:'Next',exact:true});
 await next.click();
 await page.getByRole('button',{name:'Jev System 1'}).click();
 await expect(page.getByLabel('Provider',{exact:true})).toBeInViewport();
 await expect(page.locator('#lobby-title')).toBeInViewport();
 await expect(next).toBeInViewport();
 const fields=page.locator('.drive-setup-fields');
 await expect.poll(()=>fields.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true);
 const cta=await next.boundingBox();
 await fields.evaluate(el=>{el.scrollTop=el.scrollHeight;});
 expect(await next.boundingBox()).toEqual(cta);
});

for(const [driver,mode] of [['Manual','human'],['Autopilot','autopilot']])test(`home launches ${driver} in the cockpit with controls in the menu`,async({page})=>{
 await page.setViewportSize({width:1280,height:800});
 await page.goto('/');
 const next=page.getByRole('button',{name:'Next',exact:true});
 await next.click();
 await page.getByRole('button',{name:driver,exact:true}).click();
 await next.click();
 await page.getByRole('button',{name:'Start race · 3 laps'}).click();
 await expect(page.locator('body')).toHaveAttribute('data-driver-mode',mode);
 await expect(page.locator('#drive-lobby')).toBeHidden();
 await expect(page.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
 const hud=page.locator('#drive-hud');
 await expect(hud.locator('#drive-mfd')).toBeVisible();
 await expect(page.locator('.tcam-timing')).toBeHidden();
 const actions=hud.locator('.drive-quick-actions');
 const names=[...(mode==='human'?[/^Rewind$/,/^Pit /]:[]),/^Cam /,/^Menu/,/^Sound/,/^Music/];
 await expect(actions.getByRole('button')).toHaveCount(names.length);
 for(const name of names)await expect(actions.getByRole('button',{name})).toBeVisible();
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
 await expect(page.locator('#replay-tools')).toHaveCount(0);
 const replay=page.locator('.camera-dock').getByRole('button',{name:'Instant replay'});
 await expect(replay).toBeVisible();
 await expect(replay).toBeDisabled();
 await expect(page.locator('#replay-status')).toBeHidden();
 const feed=page.locator('.feed-top');
 await expect(feed.getByRole('button')).toHaveText(['Clean broadcast','Enable sound','Race menu']);
 await expect(page.locator('#race-event-log,#solo-race,.lobby-seats')).toHaveCount(0);
 await expect(page.getByText(/Launch (Ferrari|Mercedes)|Solo lobby/)).toHaveCount(0);
 await expect(page.locator('#waiting').getByRole('link',{name:'Watch a new race',exact:true})).toBeVisible();
 const toggle=feed.getByRole('button',{name:'Race menu'});
 await toggle.click();
 const menu=page.getByRole('dialog',{name:'Race menu'});
 await expect(menu.getByLabel('Circuit',{exact:true})).toBeEnabled();
 await expect(menu.locator('#matchup-select')).toHaveCount(0);
 await expect(menu.getByText('Driver matchup',{exact:true})).toHaveCount(0);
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
 const steps=page.getByRole('navigation',{name:'Setup steps'});
 const laps=page.getByRole('group',{name:'Number of laps'});
 await expect(laps.getByRole('button')).toHaveText(['3 laps','5 laps','10 laps']);
 await laps.getByRole('button',{name:'10 laps'}).click();
 await page.getByRole('button',{name:'Silverstone Day'}).click();
 await steps.getByRole('button',{name:'Race',exact:true}).click();
 await expect(start).toHaveText('Start race · 10 laps');
 await expect(start).toBeInViewport();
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
  await guest.getByRole('navigation',{name:'Setup steps'}).getByRole('button',{name:'Race',exact:true}).click();
  await guest.getByText('Join by invitation',{exact:true}).click();
  await guest.getByRole('textbox',{name:'Race invitation'}).fill(await invitation.inputValue());
  await guest.getByRole('button',{name:'Join race',exact:true}).click();
  await expect(guest.locator('#drive-root')).toHaveAttribute('data-seat','b');
  await expect.poll(async()=>(await status()).connected).toEqual({a:true,b:true});
  await page.bringToFront();
  await expect(start).toBeEnabled();
  await steps.getByRole('button',{name:'Circuit',exact:true}).click();
  await laps.getByRole('button',{name:'5 laps'}).click();
  await expect.poll(async()=>(await status()).race.laps).toBe(5);
  await steps.getByRole('button',{name:'Race',exact:true}).click();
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

for (const width of [320,375]) test(`compact cockpit keeps the driver, timing and controls visible at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:width===320?568:667});
 await page.goto('/?drive&circuit=spa-francorchamps');
 await page.getByRole('button',{name:'Quick race'}).click();
 await expect(page.locator('#drive-hud')).toBeVisible();
 await page.evaluate(()=>document.fonts.ready);
 const rows=page.locator('#drive-standings .drive-st-row:visible');
 await expect(rows).toHaveCount(3);
 await expect(page.locator('#drive-standings .is-player:visible')).toHaveCount(1);
 for(const selector of ['#drive-standings','.drive-mfd-body']){
  const panel=page.locator(selector);
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
 }
 await expect.poll(()=>separated(page.locator('.drive-corner-pill'),page.locator('.drive-quick-actions'))).toBe(true);
 await expect.poll(()=>separated(page.locator('#drive-mfd'),page.locator('#drive-tacho'))).toBe(true);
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
 await expect(page.locator('#battle-gap')).toHaveText('20 m');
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
