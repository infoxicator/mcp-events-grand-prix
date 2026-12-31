import {test,expect,type Page} from '@playwright/test';import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client';import {RESOURCE_MIME_TYPE,getToolUiResourceUri} from '@modelcontextprotocol/ext-apps/app-bridge';
import type {RaceState} from '../src/race/types';
import {parseStrategySeatInvitation} from '../src/race/live';
import {invitationCode} from '../src/race/invitation';

async function openWithEngineer(page:Page,url:string){
 const result=page.waitForResponse(response=>{
  const request=response.request();
  if(request.method()!=='POST'||new URL(response.url()).pathname!=='/mcp')return false;
  const rpc=request.postDataJSON();
  return rpc.method==='tools/call'&&rpc.params?.name==='open_grand_prix';
 });
 await page.goto(url);
 const payload=await (await result).text();
 const opened=JSON.parse(payload.split('\n').find(line=>line.startsWith('data: '))?.slice(6)??payload);
 const endpoint=new URL(url);
 endpoint.port=String(Number(endpoint.port)-1);
 const subscribed=await page.request.post(new URL('/mcp',endpoint).href,{
  data:{jsonrpc:'2.0',id:'subscribe',method:'events/subscribe',params:{
   name:'grand_prix.strategy_required',arguments:opened.result.structuredContent.event_filter,
   delivery:{mode:'webhook',url:'https://connectors.api.openai.com/webhook/mcp-events/playwright-node',secret:'whsec_'+Buffer.alloc(32,7).toString('base64')},
  }},
 });
 expect(await subscribed.json()).toMatchObject({result:{id:expect.any(String)}});
}

async function openRadioTestHost(page:Page,baseURL:string,rejectFirst=false){
 const host=new URL(baseURL);
 host.port=String(Number(host.port)+1);
 host.searchParams.set('test-messages','1');
 if(rejectFirst)host.searchParams.set('reject-first','1');
 await page.route(host.origin+'/config',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,json:{...await response.json(),testStrategy:true}});
 });
 await page.goto(host.href);
 return page.frameLocator('#app-frame').frameLocator('iframe');
}

test('MCP embeds the historical replay with playback, telemetry, and content-sized resizing',async({page,baseURL})=>{
 const errors:string[]=[],circuitLoads:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{if(/\/mcp\/assets\/[^/]+-mcp\.glb-/.test(request.url()))circuitLoads.push(request.url());});
 await page.setViewportSize({width:980,height:1100});
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 host.search=new URLSearchParams({tool:'open_grand_prix_replay',race:'2024 Italian Grand Prix',view:'telemetry',driver:'4',lap:'16'}).toString();
 const frame=page.locator('#app-frame');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await page.goto(host.href);
 await expect(app.getByRole('heading',{name:'2024 Italian Grand Prix'})).toBeVisible();
 await expect(app.locator('#mcp-status')).toHaveText('Historical replay');
 await expect(app.locator('#mcp-menu')).not.toHaveAttribute('open','');
 await expect(app.locator('.mode-topbar')).toHaveCount(0);
 await expect(app.getByRole('heading',{name:'Timing tower'})).toBeVisible();
 await expect(app.locator('#replay-standings tr')).toHaveCount(20);
 await expect(app.getByRole('combobox',{name:'Driver telemetry'})).toHaveValue('4');
 await expect(app.locator('#replay-lap')).toHaveText('Lap 16 / 53');
 await expect(app.locator('#replay-driver-speed')).toHaveText(/\d+ km\/h/);
 const resized=()=>expect.poll(async()=>{
  const height=(await frame.boundingBox())!.height;
  const content=(await app.locator('.mcp-shell').boundingBox())!.height;
  return Math.abs(height-content);
 }).toBeLessThanOrEqual(2);
 await resized();
 expect((await frame.boundingBox())!.height).toBeLessThan(850);
 await app.getByLabel('Lap',{exact:true}).selectOption('22');
 await expect(app.locator('#replay-lap')).toHaveText('Lap 22 / 53');
 await app.getByLabel('Playback speed').selectOption('64');
 await app.getByRole('button',{name:'Play',exact:true}).click();
 const elapsed=await app.locator('#replay-elapsed').textContent();
 await expect(app.locator('#replay-elapsed')).not.toHaveText(elapsed!);
 await app.getByRole('button',{name:'Pause',exact:true}).click();
 await app.getByRole('button',{name:'3D track'}).click();
 const scene=app.getByRole('img',{name:'3D view of recorded race positions'});
 await expect.poll(()=>scene.evaluate(canvas=>(canvas as HTMLCanvasElement).width)).toBeGreaterThan(300);
 await expect(scene).toHaveAttribute('data-model','ready');
 const cameras=app.getByRole('group',{name:'3D replay camera'});
 await cameras.getByRole('button',{name:'Follow'}).click();
 await expect(app.locator('.history-marker')).toHaveText('NOR');
 await cameras.getByRole('button',{name:'Chase'}).click();
 await expect(app.locator('.history-marker')).toBeHidden();
 const gl=await scene.evaluateHandle(canvas=>(canvas as HTMLCanvasElement).getContext('webgl2')!);
 try{
  await app.getByRole('button',{name:'2D telemetry'}).click();
  await expect.poll(()=>gl.evaluate(context=>context.isContextLost())).toBe(true);
 }finally{await gl.dispose();}
 await expect(app.getByRole('img',{name:'2D track map of recorded race positions'})).toBeVisible();
 await page.setViewportSize({width:480,height:1100});
 await resized();
 await app.getByLabel('Race',{exact:true}).selectOption('9558');
 await expect(app.getByRole('heading',{name:'2024 British Grand Prix'})).toBeVisible();
 await expect(app.getByRole('combobox',{name:'Driver telemetry'})).toHaveValue('44');
 await app.locator('#mcp-menu-toggle').click();
 const menu=app.getByRole('dialog',{name:'Replay menu'});
 await expect(menu.getByRole('button',{name:'Open in browser ↗'})).toBeVisible();
 await expect(menu.getByRole('button',{name:'Expand'})).toBeVisible();
 await expect(menu.getByRole('button',{name:/Invite a rival|Stop race/})).toHaveCount(0);
 await menu.getByRole('button',{name:'Expand'}).click();
 await expect(page.locator('body')).toHaveClass('fullscreen');
 await menu.getByRole('button',{name:'Exit fullscreen'}).click();
 await expect(page.locator('body')).not.toHaveClass('fullscreen');
 const popup=page.waitForEvent('popup');
 await menu.getByRole('button',{name:'Open in browser ↗'}).click();
 const browserReplay=await popup;
 await expect(browserReplay).toHaveURL(new RegExp(baseURL+'/\\?replay=9558&view=telemetry$'));
 await browserReplay.close();
 expect(circuitLoads).toEqual([]);
 expect(errors).toEqual([]);
});

test('MCP shares the benchmark subscription and starts a decision from the sandbox',async({page,baseURL})=>{
 const errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 host.search=new URLSearchParams({tool:'open_grand_prix_replay',race:'9590',mode:'benchmark','test-messages':'1'}).toString();
 await page.route(new URL('/config',host).href,async route=>{
  const response=await route.fetch();
  await route.fulfill({response,json:{...await response.json(),testStrategy:true}});
 });
 await page.goto(host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await expect(app.locator('#mcp-status')).toHaveText('Strategy benchmark · Charles Leclerc');
 await expect(app.getByText('Connect a model',{exact:true})).toHaveCount(0);
 const benchmark=app.getByRole('region',{name:'Model benchmark'});
 const start=benchmark.getByRole('button',{name:'Start benchmark'});
 await expect(start).toBeDisabled();
 const readContext=()=>page.locator('body').getAttribute('data-strategy-context');
 await expect.poll(readContext).not.toBeNull();
 const {event_filter}=JSON.parse((await readContext())!);
 const rpc=async(method:string,params:object)=>(await page.request.post(new URL('/mcp',baseURL!).href,{
  headers:{Accept:'application/json, text/event-stream'},
  data:{jsonrpc:'2.0',id:crypto.randomUUID(),method,params},
 })).json();
 const url='https://connectors.api.openai.com/webhook/mcp-events/playwright-node';
 const subscribed=await rpc('events/subscribe',{name:'grand_prix.strategy_required',arguments:event_filter,
  delivery:{mode:'webhook',url,secret:'whsec_'+Buffer.alloc(32,7).toString('base64')}});
 expect(subscribed).toMatchObject({result:{id:expect.any(String)}});
 await start.click();
 await expect(benchmark.getByRole('status')).toContainText('Decision 1 of');
 expect(errors).toEqual([]);
});

for(const driver of ['autopilot','human']){
 test(`MCP reports a usable height from setup through the ${driver} race`,async({page,baseURL})=>{
  const host=new URL(baseURL!);
  host.port=String(Number(host.port)+1);
  host.searchParams.set('driver',driver);
  await page.setViewportSize({width:driver==='human'?420:917,height:1100});
  await page.addInitScript(()=>{
   if(window!==window.top)return;
   const heights:number[]=[];
   Object.assign(window,{appHeights:heights});
   document.addEventListener('DOMContentLoaded',()=>{
    const frame=document.querySelector<HTMLIFrameElement>('#app-frame')!;
    frame.style.flex='none';
    frame.style.height='58px';
   });
   window.addEventListener('message',event=>{
    const frame=document.querySelector<HTMLIFrameElement>('#app-frame');
    if(!frame||event.source!==frame.contentWindow||event.data?.method!=='ui/notifications/size-changed')return;
    const height=event.data.params.height;
    heights.push(height);
    frame.style.height=`${height}px`;
   });
  });
  const heights=()=>page.evaluate(()=>(window as Window&{appHeights?:number[]}).appHeights??[]);
  const height=async()=>(await heights()).at(-1)??0;
  let releaseResult!:()=>void;
  const resultGate=new Promise<void>(resolve=>{releaseResult=resolve;});
  await page.route(baseURL+'/mcp',async route=>{
   if(route.request().method()==='POST'&&route.request().postDataJSON().method==='tools/call')await resultGate;
   await route.continue();
  });
  await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
  try{
   await page.goto(host.href);
   const app=page.frameLocator('#app-frame').frameLocator('iframe');
   const menu=app.getByRole('dialog',{name:'Race setup'});
   const join=menu.getByText('Use a race invitation');
   await expect.poll(async()=>(await heights()).length).toBeGreaterThan(0);
   expect((await heights())[0]).toBeGreaterThanOrEqual(400);
   await expect(menu).toHaveAttribute('data-inline','true');
   await expect(app.locator('#app')).toBeEmpty();
   await menu.getByRole('button',{name:'Pit wall',exact:true}).click();
   await join.click();
   await expect(menu.getByRole('textbox',{name:'Race invitation'})).toBeVisible();
   await expect(join).toBeFocused();

   releaseResult();
   await expect(menu).toHaveCSS('position','fixed');
   await expect(join).toBeFocused();
   const accept=menu.getByRole('button',{name:'Set up race',exact:true});
   await expect(accept).toBeEnabled();
   await expect(accept).toBeInViewport();
   await menu.getByRole('button',{name:'Driver',exact:true}).click();
   const collapsedHeight=await menu.locator('.mcp-setup-fields').evaluate(fields=>fields.scrollHeight);
   await menu.getByRole('radio',{name:'Jev System 1'}).check();
   const key=menu.getByLabel('TypeSafe API key');
   await expect(key).toBeInViewport();
   const expandedHeight=await menu.locator('.mcp-setup-fields').evaluate(fields=>fields.scrollHeight);
   expect(expandedHeight).toBeGreaterThan(collapsedHeight);
   await menu.getByRole('radio',{name:driver==='human'?'Manual':'Autopilot'}).check();
   await expect(key).toBeHidden();
   const help=menu.getByRole('group',{name:'Driving help'});
   if(driver==='human'){
    await expect(help.getByRole('radio',{name:'Easy'})).toBeChecked();
    await help.getByRole('radio',{name:'Some help'}).check();
   }else await expect(help).toBeHidden();
   await expect.poll(()=>menu.locator('.mcp-setup-fields').evaluate(fields=>fields.scrollHeight)).toBeLessThan(expandedHeight);
   await menu.getByRole('button',{name:'Next',exact:true}).click();
   await accept.click();
   await expect(menu).toBeHidden();
   await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
   await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:30_000});
   const race=app.locator(driver==='human'?'#drive-root':'#viewport');
   await expect(race).toBeVisible();
   const beforeResize=(await heights()).length;
   await page.setViewportSize({width:driver==='human'?450:850,height:1100});
   await expect.poll(async()=>(await heights()).length).toBeGreaterThan(beforeResize);
   await expect.poll(height).toBeGreaterThanOrEqual(Math.ceil((await race.boundingBox())!.height));
   const reported=await heights();
   expect(reported.length).toBeGreaterThanOrEqual(4);
   expect(Math.min(...reported),`Received heights: ${reported.join(', ')}`).toBeGreaterThanOrEqual(400);
   if(driver==='human'){
    await expect(race).toHaveAttribute('data-embedded','true');
    const menuButton=race.locator('#drive-menu-btn');
    await menuButton.click();
    const cockpitMenu=app.getByRole('dialog',{name:'Cockpit menu'});
    await expect(cockpitMenu).toBeVisible();
    const choice=(row:string,name:string)=>cockpitMenu.getByRole('group',{name:row,exact:true}).getByRole('button',{name,exact:true});
    await expect(choice('Driving','Some help')).toHaveAttribute('aria-pressed','true');
    await choice('Driving','Easy').click();
    await expect(choice('Steering & braking help','High')).toHaveAttribute('aria-pressed','true');
    await choice('Traction Control','Off').click();
    await expect(choice('Driving','Easy')).toHaveAttribute('aria-pressed','false');
    await cockpitMenu.getByRole('button',{name:'Close menu'}).click();
    await expect(cockpitMenu).toBeHidden();
   }
  }finally{releaseResult();}
 });
}

test('MCP autopilot sends a driver question to chat and airs the strategist reply',async({page,baseURL})=>{
 await page.setViewportSize({width:420,height:840});
 const app=await openRadioTestHost(page,baseURL!,true);
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
 const talk=app.getByRole('button',{name:'Team radio',exact:true});
 const field=app.getByRole('textbox',{name:'Ask the strategist'});
 await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:30_000});
 await expect(talk).toBeVisible();
 await expect(field).toBeHidden();
 await talk.click();
 await expect(field).toBeFocused();
 const composer=await field.boundingBox(),map=await app.locator('#feed-map-track').boundingBox();
 const corner=await app.locator('.corner-chip').boundingBox();
 expect(composer).not.toBeNull();
 for(const hud of [map,corner]){
  expect(hud).not.toBeNull();
  expect(hud!.y+hud!.height).toBeLessThanOrEqual(composer!.y);
 }
 const question='Where would we rejoin if we boxed now?';
 await field.fill(question);
 await field.press('Escape');
 await expect(talk).toBeFocused();
 await talk.click();
 await expect(field).toHaveValue(question);
 await field.press('Enter');
 const driverRadio=app.getByRole('region',{name:'Driver radio'});
 await expect(driverRadio.getByRole('status')).toContainText('The host declined');
 await expect(field).toHaveValue(question);
 const hostBody=page.locator('body');
 await expect(hostBody).toHaveAttribute('data-strategy-message-count','1');
 const received=JSON.parse((await hostBody.getAttribute('data-last-strategy-message'))!);
 expect(received.role).toBe('user');
 expect(received.content).toEqual([{type:'text',text:expect.stringContaining(question)}]);
 const prompt=received.content[0].text as string;
 expect(prompt).toContain('submit_grand_prix_radio');
 const target=JSON.parse(prompt.split('\n').at(-1)!);
 expect(target).toEqual({room:expect.any(String),team:'a',event_id:expect.any(String)});
 await driverRadio.getByRole('button',{name:'Send',exact:true}).click();
 await expect(hostBody).toHaveAttribute('data-strategy-message-count','2');
 expect(JSON.parse((await hostBody.getAttribute('data-last-strategy-message'))!)).toEqual(received);
 await expect(talk).toHaveAttribute('aria-expanded','false');
 const line=app.getByRole('region',{name:'ChatGPT radio'}).locator('.radio-transcript');
 await expect(line).toHaveText(`"${question}"`);
 const state=await app.locator('body').evaluate(()=> (window as Window&{__raceState?:RaceState}).__raceState);
 expect(state?.driverMode?.a).toBe('autopilot');
 expect(state?.driverConsultRadio?.a?.filter(r=>r.text===question)).toHaveLength(1);
 expect(target.room).toBe(state?.room);
 const client=new Client({name:'Test strategist',version:'1'});
 try{
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',baseURL)));
  const telemetry=await client.callTool({name:'get_grand_prix_strategy_event',arguments:target});
  expect(telemetry.structuredContent).toMatchObject({driverQuestion:{text:question}});
  const radio='You would rejoin in traffic. Stay out this lap.';
  const result=await client.callTool({name:'submit_grand_prix_radio',arguments:{...target,action:'hold',radio}});
  expect(result.isError).toBeFalsy();
  await expect(line).toHaveText(`"${radio}"`,{timeout:12_000});
 }finally{await client.close();}
});

test('MCP manual cockpit sends the typed driver question to chat',async({page,baseURL})=>{
 const app=await openRadioTestHost(page,baseURL!);
 await app.getByRole('button',{name:'Driver',exact:true}).click();
 await app.locator('input[name="driver"][value="human"]').check();
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
 const radio=app.getByRole('region',{name:'Team radio'});
 const field=radio.getByRole('textbox',{name:'Ask the strategist'});
 await expect(field).toBeEnabled({timeout:30_000});
 const question='Is the pit lane clear?';
 await field.fill(question);
 await radio.getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('body')).toHaveAttribute('data-strategy-message-count','1');
 await expect(page.locator('body')).toHaveAttribute('data-last-strategy-message',/Is the pit lane clear\?/);
 await expect(radio.getByRole('log')).toContainText(question);
 await expect(field).toHaveValue('');
});

for(const driver of ['autopilot','human'] as const)test(`MCP ${driver} uses the race connection when the host lacks chat messaging`,async({page,baseURL})=>{
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 host.searchParams.set('driver',driver);
 const sent:unknown[]=[];
 page.on('websocket',socket=>socket.on('framesent',({payload})=>{
  const message=JSON.parse(String(payload));
  if(message.type==='strategy-question')sent.push(message);
 }));
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 await openWithEngineer(page,host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:30_000});
 const radio=app.locator(driver==='human'?'#drive-team-radio':'#autopilot-radio');
 const talk=radio.getByRole('button',{name:'Team radio',exact:true});
 if(driver==='autopilot'){
  await app.getByRole('button',{name:'Clean broadcast'}).click();
  await talk.click();
 }
 const question='How much energy can I deploy?';
 const field=radio.getByRole('textbox',{name:'Ask the strategist'});
 await expect(field).toBeEnabled();
 await field.fill(question);
 await field.press('Enter');
 await expect.poll(()=>sent).toEqual([{type:'strategy-question',text:question}]);
 if(driver==='human')await expect(radio.getByRole('log')).toContainText(question);
 else{
  await expect(talk).toHaveAttribute('aria-expanded','false');
  await talk.press('Escape');
  await expect(app.locator('html')).toHaveAttribute('data-mcp-display-mode','inline');
 }
 await expect(page.locator('body')).not.toHaveAttribute('data-strategy-message-count',/\d/);
});

test('MCP aligns the compact broadcast and camera controls with the app header',async({page})=>{
 await page.setViewportSize({width:1720,height:1020});
 await page.goto('http://127.0.0.1:5388/?circuit=las-vegas&multiplayer=1');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 const feed=app.locator('.feed-top');
 const menu=app.getByRole('button',{name:'Race menu',exact:true});
 await expect(menu).toHaveAttribute('aria-label','Race menu');
 await expect(menu.locator('svg')).toBeVisible();
 await expect(feed.getByRole('heading',{name:/LAS VEGAS GRAND PRIX/})).toBeVisible();
 await expect(feed.locator('#circuit-details')).toHaveText('6.201 KM • 17 CORNERS • 5 LAPS');
 await expect(feed.getByRole('button',{name:'Clean broadcast'})).toBeVisible();
 await expect(app.locator('.race-heading,#title-button,#title-card,#replay-tools')).toHaveCount(0);
 const [bar,mark,brand,status,burger]=await Promise.all([
  feed.boundingBox(),app.locator('.brand-mark').boundingBox(),app.locator('.mcp-brand strong').boundingBox(),
  app.locator('#mcp-status').boundingBox(),menu.boundingBox(),
 ]);
 expect(bar!.height).toBeLessThanOrEqual(44);
 expect(mark!.x).toBeCloseTo(bar!.x,0);
 expect(burger!.x+burger!.width).toBeCloseTo(bar!.x+bar!.width,0);
 for(const box of [brand!,status!,burger!])expect(box.y+box.height/2).toBeCloseTo(mark!.y+mark!.height/2,0);
 const dock=app.locator('.camera-dock');
 await expect(dock.getByRole('group',{name:'Track cameras'})).toBeVisible({timeout:25_000});
 await expect(dock.getByRole('button',{name:'Instant replay'})).toBeVisible();
 await expect(app.locator('#replay-status')).toBeHidden();
});

for(const fullscreen of [true,false])test(`MCP clean broadcast exits with the button and Escape ${fullscreen?'with':'without'} host fullscreen`,async({page})=>{
 if(!fullscreen)await page.addInitScript(()=>{
  if(window===window.top){
   addEventListener('message',event=>{
    const frame=document.querySelector<HTMLIFrameElement>('#app-frame');
    if(!frame||event.source!==frame.contentWindow||event.data?.method!=='ui/notifications/size-changed')return;
    frame.style.flex='none';
    frame.style.height=`${event.data.params.height}px`;
    frame.dataset.sizeNotifications=String(Number(frame.dataset.sizeNotifications??0)+1);
   });
   return;
  }
  if(location.pathname!=='/mcp-sandbox.html')return;
  addEventListener('message',event=>{
   const context=event.data?.result?.hostContext;
   if(context)context.availableDisplayModes=['inline'];
  },{capture:true});
 });
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 await page.goto('http://127.0.0.1:5388/?multiplayer=1');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 const enter=app.locator('.feed-top').getByRole('button',{name:'Clean broadcast'});
 const exit=app.getByRole('button',{name:'Exit fullscreen',exact:true});
 const body=app.locator('body'),root=app.locator('html');
 const frame=page.locator('#app-frame');
 const notifications=async()=>Number(await frame.getAttribute('data-size-notifications'));
 await expect(app.locator('#viewport')).toHaveAttribute('data-feed-view','map');
 for(const escape of [false,true]){
  const before=await notifications();
  await enter.click();
  await expect(body).toHaveClass(/\bclean-feed\b/);
  await expect(root).toHaveAttribute('data-mcp-display-mode',fullscreen?'fullscreen':'inline');
  await expect(exit).toBeFocused();
  if(!fullscreen){
   await expect.poll(notifications).toBeGreaterThan(before);
   expect((await frame.boundingBox())!.height).toBeGreaterThanOrEqual(560);
  }
  if(escape)await exit.press('Escape');else await exit.click();
  await expect(body).not.toHaveClass(/\bclean-feed\b/);
  await expect(root).toHaveAttribute('data-mcp-display-mode','inline');
  await expect(enter).toBeFocused();
 }
});

test('MCP Pit Wall Race menu keeps sound and music controls across Clean Broadcast',async({page})=>{
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 await page.goto('http://127.0.0.1:5388/?multiplayer=1');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const body=app.locator('body');
 const savedMusic=()=>body.evaluate(()=>localStorage.getItem('jev-music'));
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
 await expect(body).toHaveAttribute('data-phase','racing',{timeout:15_000});

 const menuButton=app.getByRole('button',{name:'Race menu',exact:true});
 const menu=app.locator('#mcp-running-menu');
 const music=menu.getByRole('button',{name:'Music',exact:true});
 const sound=menu.locator('.audio-toggle');
 await menuButton.click();
 await expect(music).toBeVisible();
 await expect(music).toHaveAttribute('aria-pressed','true');
 await expect(sound).toHaveText('Enable sound');
 await sound.click();
 await expect(sound).toHaveText('Mute sound');
 await music.click();
 await expect(music).toHaveAttribute('aria-pressed','false');
 expect(await savedMusic()).toBe('0');
 await menu.getByRole('button',{name:'Close race menu'}).click();

 await app.getByRole('button',{name:'Clean broadcast',exact:true}).click();
 const broadcast=app.locator('.broadcast-menu');
 await broadcast.getByText('Broadcast controls',{exact:true}).click();
 const broadcastMusic=broadcast.getByRole('button',{name:'Music',exact:true});
 await expect(menu.locator('.music-toggle,.audio-toggle')).toHaveCount(0);
 await expect(broadcast.locator('.audio-toggle')).toHaveText('Mute sound');
 await expect(broadcastMusic).toHaveAttribute('aria-pressed','false');
 await broadcastMusic.click();
 await expect(broadcastMusic).toHaveAttribute('aria-pressed','true');
 expect(await savedMusic()).toBe('1');
 await app.getByRole('button',{name:'Exit fullscreen',exact:true}).click();
 await expect(app.locator('html')).toHaveAttribute('data-mcp-display-mode','inline');

 await menuButton.click();
 await expect(music).toHaveAttribute('aria-pressed','true');
 await expect(sound).toHaveText('Mute sound');
 await expect(app.locator('.music-toggle')).toHaveCount(1);
 await expect(app.locator('.audio-toggle')).toHaveCount(1);
 await music.click();
 expect(await savedMusic()).toBe('0');
 await menu.getByRole('button',{name:'Stop race',exact:true}).click();
 await expect(app.locator('#mcp-status')).toContainText('stopped');
 await menu.getByRole('button',{name:'Close race menu'}).click();

 await menuButton.click();
 const setup=app.getByRole('dialog',{name:'Race setup'});
 await setup.getByRole('button',{name:'Driver',exact:true}).click();
 await setup.getByRole('radio',{name:'Manual',exact:true}).check();
 await setup.getByRole('button',{name:'Next',exact:true}).click();
 await setup.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.locator('#drive-music-btn')).toHaveAttribute('aria-pressed','false');
 await expect(app.locator('#drive-audio-btn')).toHaveCount(1);
 await expect(menu.locator('.music-toggle,.audio-toggle')).toHaveCount(0);
});

test('MCP shows a live map and waits at the grid until a delayed 3D frame is visible',async({page})=>{
 let releaseCircuit!:()=>void,releasePit!:()=>void;
 const circuit=new Promise<void>(resolve=>{releaseCircuit=resolve;});
 const pit=new Promise<void>(resolve=>{releasePit=resolve;});
 await page.setViewportSize({width:820,height:850});
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',async route=>{await circuit;await route.continue();});
 await page.route('**/mcp/assets/pit-equipment.glb-*.gz',async route=>{await pit;await route.continue();});
 try{
  await openWithEngineer(page,'http://127.0.0.1:5388/?multiplayer=1');
  const app=page.frameLocator('#app-frame').frameLocator('iframe');
  await expect(app.locator('#mcp-mode-pill')).toHaveText('ChatGPT race engineer ready');
  await app.getByRole('button',{name:'Pit wall',exact:true}).click();
  await app.getByRole('button',{name:'Set up race',exact:true}).click();
  const feed=app.locator('#viewport'),start=app.getByRole('button',{name:'Start this race',exact:true});
  const map=app.getByRole('img',{name:'Live circuit map'}),canvas=feed.locator('canvas[aria-label]');
  await expect(app.locator('body')).toHaveAttribute('data-connected','true',{timeout:15_000});
  await expect(feed).toHaveAttribute('data-feed-view','loading');
  await expect(map).toBeVisible();
  expect(await map.evaluate(svg=>(svg as unknown as SVGSVGElement).getBBox().width)).toBeGreaterThan(0);
  await expect(start).toBeDisabled();
  await expect(app.locator('body')).toHaveAttribute('data-tick','0');
  releaseCircuit();
  await expect(feed).toHaveAttribute('data-feed-view','3d',{timeout:15_000});
  await expect(canvas).toBeVisible();
  await expect.poll(()=>feed.evaluate(()=>(window as Window&{__renderStats?:{calls:number}}).__renderStats?.calls??0)).toBeGreaterThan(0);
  await expect(app.getByRole('img',{name:'Live circuit map'})).toBeHidden();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
  await expect(feed).toHaveAttribute('data-feed-view','3d',{timeout:15_000});
  releasePit();
  await canvas.evaluate(element=>{
   const gl=(element as HTMLCanvasElement).getContext('webgl2');
   const extension=gl?.getExtension('WEBGL_lose_context');
   if(!extension)throw new Error('Expected WEBGL_lose_context in Chromium');
   extension.loseContext();
   element.addEventListener('test-restore-webgl',()=>extension.restoreContext(),{once:true});
  });
  await expect(feed).toHaveAttribute('data-feed-view','map');
  await expect(map).toBeVisible();
  await canvas.dispatchEvent('test-restore-webgl');
  await expect(feed).toHaveAttribute('data-feed-view','3d');
 }finally{releaseCircuit();releasePit();}
});

test('MCP can start from a live map when the circuit model is unavailable',async({page})=>{
 await page.setViewportSize({width:420,height:900});
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 await page.goto('http://127.0.0.1:5388/?multiplayer=1');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.locator('#viewport')).toHaveAttribute('data-feed-view','map',{timeout:15_000});
 await expect(app.getByText('3D unavailable · Live map')).toBeVisible();
 await expect(app.getByRole('img',{name:'Live circuit map'})).toBeVisible();
 const start=app.getByRole('button',{name:'Start without engineer',exact:true});
 await expect(start).toBeEnabled();
 await start.click();
 await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
 await expect(app.getByRole('img',{name:'Live circuit map'})).toBeVisible();
 const header=app.locator('.embedded-feed .tower-header');
 const toggle=header.locator('#grid-toggle'),lap=header.locator('#lap-counter');
 await expect(toggle).toBeVisible();
 await expect(lap).toBeVisible();
 const toggleBox=(await toggle.boundingBox())!,lapBox=(await lap.boundingBox())!;
 expect(toggleBox.x+toggleBox.width).toBeLessThan(lapBox.x);
});

test('MCP upgrades the live map to 3D when a slow circuit download finishes',async({page})=>{
 let release!:()=>void;
 const download=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/mcp/assets/silverstone-mcp.glb-*.gz',async route=>{
  await download;
  await route.continue();
 });
 try{
  await page.goto('http://127.0.0.1:5388/?multiplayer=1&circuit=silverstone');
  const app=page.frameLocator('#app-frame').frameLocator('iframe'),feed=app.locator('#viewport');
  await app.getByRole('button',{name:'Pit wall',exact:true}).click();
  await app.getByRole('button',{name:'Set up race',exact:true}).click();
  await expect(app.locator('body')).toHaveAttribute('data-connected','true',{timeout:15_000});
  await expect(feed).toHaveAttribute('data-feed-view','map',{timeout:17_000});
  await expect(app.getByRole('status').filter({hasText:'Live map · Loading 3D…'})).toBeVisible();
  await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
  await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
  release();
  await expect(feed).toHaveAttribute('data-feed-view','3d',{timeout:15_000});
  await expect(feed.locator('canvas[aria-label="Live 3D Silverstone circuit"]')).toBeVisible();
  await expect.poll(()=>feed.evaluate(()=>(window as Window&{__renderStats?:{calls:number}}).__renderStats?.calls??0)).toBeGreaterThan(0);
 }finally{release();}
});

for(const driver of ['autopilot','human'] as const)test(`Node MCP ${driver} can copy the subscription prompt and start without an engineer`,async({page,baseURL})=>{
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 host.searchParams.set('driver',driver);
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 await page.goto(host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const menu=app.getByRole('dialog',{name:'Race setup'});
 const body=app.locator('body');
 await expect(body).toHaveAttribute('data-room',/^[a-f0-9-]{36}$/);
 const room=await body.getAttribute('data-room');
 await body.evaluate(()=>{
  document.execCommand=command=>{
   if(command!=='copy'||!(document.activeElement instanceof HTMLInputElement))return false;
   document.body.dataset.copied=document.activeElement.value;
   return true;
  };
 });
 const pill=menu.locator('#mcp-mode-pill');
 await menu.getByRole('button',{name:'Pit wall',exact:true}).click();
 await expect(pill).toHaveText('Engineer not ready');
 await pill.press('Enter');
 await menu.getByRole('button',{name:'Copy prompt',exact:true}).click();
 const expectedPrompt=new RegExp(`grand_prix.strategy_required.*Team A.*${room}`);
 await expect(body).toHaveAttribute('data-copied',expectedPrompt);
 await menu.getByRole('button',{name:'Set up race',exact:true}).click();
 const lobby=app.locator(driver==='human'?'#drive-lobby':'#waiting');
 const start=lobby.getByRole('button',{name:'Start this race',exact:true});
 await expect(start).toBeDisabled();
 await lobby.getByText('Connect ChatGPT',{exact:true}).click();
 await lobby.getByRole('button',{name:'Copy prompt',exact:true}).click();
 await expect(lobby.getByRole('button',{name:'Copied',exact:true})).toBeVisible();
 await expect(body).toHaveAttribute('data-copied',expectedPrompt);
 await lobby.getByRole('button',{name:'Start without engineer',exact:true}).click();
 await expect(body).toHaveAttribute('data-phase','racing',{timeout:15_000});
 await expect.poll(()=>body.evaluate(()=> (window as Window&{__raceState?:RaceState}).__raceState)).toMatchObject({
  room,strategyWebhook:'waiting',paidCalls:0,engineerCalls:{a:expect.any(Number)},
 });
 await expect.poll(()=>body.evaluate(()=> (window as Window&{__raceState?:RaceState}).__raceState?.engineerCalls.a??0)).toBeGreaterThan(0);
});

test('MCP lists the current resource and resolves older widget URIs',async({request,baseURL})=>{
 const client=new Client({name:'Grand Prix verification',version:'1.0.0'});
 await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',baseURL!)));
 try{
  const {tools}=await client.listTools();
  const open=tools.find(tool=>tool.name==='open_grand_prix')!;
  const uri=getToolUiResourceUri(open)!;
  expect(uri).toBe('ui://jev-grand-prix/pit-wall-v47.html');
  expect(open._meta?.['openai/outputTemplate']).toBe(uri);
  const {contents:[content]}=await client.readResource({uri});
  expect(content.mimeType).toBe(RESOURCE_MIME_TYPE);
  const html='text' in content?content.text:'';
  expect(html).toContain('MCP Grand Prix');
  expect(Buffer.byteLength(html)).toBeLessThan(64*1024);
  const script=html.match(/<script[^>]+src="([^"]+)"/)?.[1];
  expect(script).toMatch(new RegExp('^'+baseURL+'/mcp/assets/'));
  const module=await request.get(script!,{headers:{Origin:'http://127.0.0.1:5389'}});
  expect(module.headers()['access-control-allow-origin']).toBe('*');
  expect(module.headers()['content-type']).toContain('javascript');
  for(const alias of ['pit-wall.html','pit-wall-v2.html','pit-wall-v40.html','pit-wall-v41.html','pit-wall-v42.html','pit-wall-v43.html','pit-wall-v44.html','pit-wall-v45.html','pit-wall-v46.html']){
   const cached=await client.readResource({uri:'ui://jev-grand-prix/'+alias});
   expect(cached.contents[0]).toMatchObject({text:html});
  }
  expect(html).not.toContain('TypeSafeClient');
  expect(html).not.toContain('fixture-only');
 }finally{await client.close();}
});

for(const circuit of ['monza','las-vegas','spa-francorchamps'])test(`two MCP strategy seats and a browser spectator share one race (${circuit})`,async({browser,baseURL})=>{
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 const contexts=await Promise.all([0,1].map(()=>browser.newContext({viewport:{width:1440,height:1100}})));
 const [hostA,hostB]=await Promise.all(contexts.map(context=>context.newPage()));
 const errors:string[]=[];
 for(const page of [hostA,hostB])page.on('pageerror',error=>errors.push(error.message));
 const a=hostA.frameLocator('#app-frame').frameLocator('iframe');
 const b=hostB.frameLocator('#app-frame').frameLocator('iframe');
 const state=(app:typeof a)=>app.locator('body').evaluate(()=>(window as Window&{__raceState?:RaceState}).__raceState);
 try{
  await hostA.goto(new URL('/?multiplayer=1&circuit='+circuit,host).href);
  const menu=a.getByRole('dialog',{name:'Race setup'});
  await menu.getByRole('button',{name:'Pit wall',exact:true}).click();
  const field=menu.getByRole('textbox',{name:'Team B invitation',exact:true});
  const toggle=menu.getByRole('checkbox',{name:'Invite a rival (Team B)'});
  const panel=menu.getByRole('region',{name:'Team B invitation'});
  await expect(panel).toContainText('Waiting for Team B');
  await toggle.uncheck();
  await expect(panel).toBeHidden();
  await toggle.check();
  await expect(field).toBeVisible();
  const [toggleRow,inviteRow,engineerRow]=await Promise.all([
   menu.locator('label[for=mcp-multiplayer]').boundingBox(),
   panel.boundingBox(),
   menu.getByRole('region',{name:'ChatGPT Race Engineer'}).boundingBox(),
  ]);
  expect(inviteRow!.x).toBe(toggleRow!.x);
  expect(inviteRow!.width).toBe(toggleRow!.width);
  expect(inviteRow!.y).toBeCloseTo(toggleRow!.y+toggleRow!.height);
  expect(engineerRow!.y).toBeGreaterThanOrEqual(inviteRow!.y+inviteRow!.height);
  await expect(a.locator('#mcp-multiplayer-bar')).toHaveCount(0);
  const invite=await field.inputValue();
  expect(invite).toMatch(/^gp-invite:/);
  await expect(menu.getByRole('textbox',{name:'Team B ChatGPT prompt'})).toHaveValue(
   `Join this MCP Grand Prix race as Team B with invite ${invite}`);
  const {room}=parseStrategySeatInvitation(invite)!;
  expect(room).toBeTruthy();
  await field.evaluate(()=>{
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Clipboard blocked by sandbox');}}});
   document.execCommand=()=>false;
  });
  const copy=menu.getByRole('button',{name:'Copy invite',exact:true});
  await copy.click();
  await expect(a.locator('#mcp-guest-copy')).toHaveText('Selected — press ⌘C / Ctrl+C');
  expect(await field.evaluate(e=>(e as HTMLInputElement).selectionStart)).toBe(0);

  await hostB.goto(new URL('/?invite='+encodeURIComponent(invite),host).href);
  await expect(b.locator('#mcp-status')).toContainText('Team B (Mercedes)');
  await expect(menu.locator('#mcp-multiplayer-status')).toHaveText('Team B joined');
  await hostA.bringToFront();
  await menu.getByRole('button',{name:'Set up race',exact:true}).click();
  await expect.poll(()=>state(a)).toMatchObject({room,race:{circuit,phase:'lobby',tick:0}});
  const start=a.getByRole('button',{name:'Start without engineer',exact:true});
  await start.click();
  await expect(a.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
  await a.getByRole('button',{name:'Race menu',exact:true}).click();
  const spectatorPopup=hostA.context().waitForEvent('page');
  await a.getByRole('button',{name:/Open spectator/}).click();
  const spectator=await spectatorPopup;
  spectator.on('pageerror',error=>errors.push(error.message));
  await spectator.waitForURL(url=>url.origin===baseURL&&url.searchParams.get('live')===room);
  for(const view of [a,b,spectator]){
   await expect(view.locator('body')).toHaveAttribute('data-room',room);
   await expect(view.locator('body')).toHaveAttribute('data-circuit',circuit);
   await expect(view.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
  }
  await expect(spectator.getByRole('button',{name:'Start this race',exact:true})).toBeHidden();
  await expect.poll(()=>state(b)).toMatchObject({paidCalls:0,driverMode:{a:'autopilot',b:'autopilot'}});
  const raceControl=spectator.locator('#race-control-menu');
  await raceControl.locator('summary').click();
  await raceControl.getByRole('button',{name:'Heavy rain',exact:true}).click();
  await raceControl.getByRole('button',{name:'Deploy now',exact:true}).click();
  await expect(spectator.locator('#viewport')).toHaveAttribute('data-flag','safety-car');
  await expect(spectator.locator('#race-conditions')).toContainText('Heavy rain');
  await expect.poll(()=>state(b)).toMatchObject({race:{control:{rain:'heavy',safetyCar:{distance:expect.any(Number)}}}});

  await hostB.bringToFront();
  await b.getByRole('button',{name:'Race menu',exact:true}).click();
  await b.getByRole('button',{name:'Expand',exact:true}).click();
  await expect(hostB.locator('body')).toHaveClass(/fullscreen/);
  const tick=(await state(b))!.race.tick;
  await hostA.getByRole('button',{name:'Close app',exact:true}).click();
  await expect.poll(async()=>(await state(b))!.race.tick).toBeGreaterThan(tick);
  expect(errors).toEqual([]);
 }finally{await Promise.all(contexts.map(context=>context.close()));}
});

test('the browser Pit Wall joins a web room by team invitation',async({page,request,baseURL})=>{
 const links=await request.post('/api/rooms',{headers:{Origin:baseURL!}}).then(response=>response.json());
 const credential=new URLSearchParams(new URL(links.b).hash.slice(1)).get('token')!;
 const invite=invitationCode(links.room,'b',credential);
 await page.goto('/?spectate&view=telemetry');
 await page.getByRole('button',{name:'Race menu'}).click();
 const menu=page.getByRole('dialog',{name:'Race menu'});
 await menu.getByText('Join by invitation',{exact:true}).click();
 await menu.getByLabel('Race invitation').fill(invite);
 await menu.getByRole('button',{name:'Join race',exact:true}).click();
 await page.waitForURL(url=>url.searchParams.get('room')===links.room);
 await expect(page.locator('body')).toHaveAttribute('data-room',links.room);
 await expect.poll(async()=>{
  const state=await request.get(`/api/rooms/${links.room}/status`).then(response=>response.json()) as RaceState;
  return state.connected;
 }).toEqual({a:false,b:true});
});

test('MCP pit wall keeps its dark palette on a light host',async({page})=>{
 await page.goto('http://127.0.0.1:5388/');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const body=app.locator('body');
 await expect(body).toHaveAttribute('data-circuit','monza');
 // Reproduce a host painting a light background on the widget document.
 await body.evaluate(element=>{
  document.documentElement.dataset.theme='light';
  document.documentElement.style.background='#fff';
  element.style.background='#fff';
  element.style.color='#141414';
 });
 await expect(body).toHaveCSS('background-color','rgb(255, 255, 255)');
 await expect(app.locator('#app')).toHaveCSS('background-color','rgb(10, 13, 18)');
 await expect(app.locator('#app')).toHaveCSS('color-scheme','dark');
 await expect(app.locator('.mcp-brand strong')).toHaveCSS('color','rgb(245, 247, 250)');
 await expect(app.locator('.broadcast-identity > h1')).toHaveCSS('color','rgb(246, 248, 251)');
 await expect(app.locator('#circuit-details')).toHaveCSS('color','rgb(169, 179, 194)');
});

test('MCP setup supports Jev System 1 and Luna with an in-memory API key',async({page,baseURL})=>{
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 await page.setViewportSize({width:420,height:760});
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 const mcpBodies:string[]=[];
 let keyRequest:{url:string;auth:string|null;body:string}|null=null;
 page.on('request',req=>{
  if(req.url().endsWith('/mcp')&&req.method()==='POST')mcpBodies.push(req.postData()??'');
  if(req.url().includes('/driver-key')&&req.method()==='POST'){
   keyRequest={url:req.url(),auth:req.headers()['authorization']??null,body:req.postData()??''};
  }
 });
 await page.goto(host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const keyPanel=app.locator('#mcp-driver-key-panel');
 const keyInput=app.locator('#mcp-driver-key');
 const providerSelect=app.locator('#mcp-jev-provider');
 const drivingMode=keyPanel.getByLabel('Driving mode');
 const accept=app.getByRole('button',{name:'Set up race',exact:true});
 const next=app.getByRole('button',{name:'Next',exact:true});
 await next.click();
 await expect(keyPanel).toBeHidden();

 // Select Jev System 1: provider selector appears, OpenRouter prefix auto-detects, empty key blocked.
 await app.locator('input[name="driver"][value="jev"]').check();
 await expect(keyPanel).toBeVisible();
 await expect(providerSelect).toBeVisible();
 await expect(drivingMode).toHaveValue('tactical');
 await expect(drivingMode.locator('option')).toHaveText([
  'Tactical','Raw controls','Step-locked raw','Hybrid without traffic assist',
 ]);
 const modeHelp=app.locator('#mcp-driving-mode-help');
 await expect(modeHelp).toContainText('handles steering and traffic');
 await drivingMode.selectOption('raw');
 await expect(modeHelp).toContainText('controls steering and pedals directly');
 await drivingMode.selectOption('no-assist');
 await expect(modeHelp).toContainText('without automatic traffic avoidance');
 await drivingMode.selectOption('tactical');
 await expect(next).toBeInViewport();
 const setupFields=await app.locator('.mcp-setup-fields').boundingBox();
 const setupAction=await next.boundingBox();
 expect(setupFields!.y+setupFields!.height).toBeLessThanOrEqual(setupAction!.y);
 await next.click();
 await accept.click();
 const keyError=app.locator('#mcp-driver-key-error');
 await expect(keyError).toContainText('Jev System 1');
 await expect(keyError).toBeInViewport();
 await expect(keyInput).toBeFocused();
 await expect(keyInput).toHaveAttribute('aria-invalid','true');
 await keyInput.fill('sk-or-test-key');
 await expect(providerSelect).toHaveValue('openrouter');

 // Switch to Luna: provider selector hides and prior input is cleared.
 await app.locator('input[name="driver"][value="luna"]').check();
 await expect(providerSelect).toBeHidden();
 await expect(keyInput).toHaveValue('');
 const secret='sk-luna-ephemeral-test-key-42';
 await keyInput.fill(secret);
 await drivingMode.selectOption('step-locked');
 await next.click();
 await accept.click();
 await app.getByRole('button',{name:'Start without engineer',exact:true}).click();

 await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:30_000});
 await expect(app.locator('#mcp-status')).toContainText('EXP B · STEP-LOCK');
 await expect(app.locator('#mode')).toHaveText('EXP B · STEP-LOCK');
 expect(keyRequest).not.toBeNull();
 expect(keyRequest!.auth).toMatch(/^Bearer [a-f0-9]{64}$/);
 expect(JSON.parse(keyRequest!.body)).toMatchObject({team:'a',engine:'luna',apiKey:secret,controlStyle:'step-locked'});
 // Never sent through MCP tool calls.
 for(const body of mcpBodies){
  expect(body).not.toContain(secret);
  expect(body).not.toContain('step-locked');
 }
 // Cleared from input and never persisted in browser storage.
 await expect(keyInput).toHaveValue('');
 const storage=await app.locator('body').evaluate(()=>({
  local:Object.keys(localStorage).map(k=>`${k}=${localStorage.getItem(k)}`).join(';'),
  session:Object.keys(sessionStorage).map(k=>`${k}=${sessionStorage.getItem(k)}`).join(';'),
 }));
 expect(storage.local).not.toContain(secret);
 expect(storage.session).not.toContain(secret);

 const state=await app.locator('body').evaluate(()=>(window as Window&{__raceState?:RaceState}).__raceState);
 expect(state?.driverMode?.a).toBe('luna');
 expect(state?.players?.a?.engine).toBe('luna');
 expect(state?.players?.a?.provider).toBe('openai');
 expect(state?.players?.a?.mock).toBe(false);
 expect(state?.aiControlStyle?.a).toBe('step-locked');
 expect(JSON.stringify(state)).not.toContain(secret);
});

test('MCP driver-key endpoint accepts each driving mode and defaults to tactical',async({request,baseURL})=>{
 const client=new Client({name:'Driver key test',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',baseURL!)));
 let seat:{room:string;key:string}|undefined;
 try{
  const race=await client.callTool({name:'open_grand_prix',arguments:{driver:'jev'}});
  expect(race.isError).toBeFalsy();
  const {room}=race._meta!.liveInvitation as {room:string};
  seat={room,key:race._meta!.strategyKey as string};
  const send=(controlStyle?:unknown)=>request.post(`/api/rooms/${room}/driver-key`,{
   headers:{Authorization:`Bearer ${seat!.key}`},
   data:{team:'a',engine:'jev',apiKey:'driver-key-fixture-only',controlStyle},
  });
  for(const controlStyle of ['raw','step-locked','no-assist','tactical',undefined]){
   const response=await send(controlStyle);
   expect(response.status()).toBe(200);
   expect(await response.json()).toMatchObject({controlStyle:controlStyle??'tactical'});
  }
  for(const invalid of ['assisted',null]){
   const response=await send(invalid);
   expect(response.status()).toBe(400);
   expect(await response.json()).toEqual({error:'Invalid AI control style.'});
  }
 }finally{
  if(seat)await request.post(`/api/rooms/${seat.room}/strategy-stop`,{data:{key:seat.key}});
  await client.close();
 }
});

test('Node strategy room controls validate widget requests and preserve the seat on configure',async({request,baseURL})=>{
 const client=new Client({name:'Strategy room control test',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',baseURL!)));
 let room:string|undefined,key:string|undefined;
 try{
  const {tools}=await client.listTools();
  expect(tools.map(tool=>tool.name).sort()).toEqual([
   'get_grand_prix_strategy_event','list_grand_prix_replays','open_grand_prix',
   'open_grand_prix_replay','submit_grand_prix_radio',
  ]);
  const race=await client.callTool({name:'open_grand_prix',arguments:{}});
  expect(race.isError).toBeFalsy();
  room=(race._meta!.liveInvitation as {room:string}).room;
  key=race._meta!.strategyKey as string;
  const path=`/api/rooms/${room}`,configure=`${path}/strategy-configure`,stop=`${path}/strategy-stop`;
  const headers={Origin:'null','Content-Type':'application/json'};
  const cors={
   'access-control-allow-origin':'*',
   'access-control-allow-methods':'POST, OPTIONS',
   'access-control-allow-headers':'Content-Type, Authorization',
   'cache-control':'no-store',
  };
  for(const endpoint of [configure,stop]){
   const preflight=await request.fetch(endpoint,{method:'OPTIONS',headers});
   expect(preflight.status()).toBe(204);
   expect(preflight.headers()).toMatchObject(cors);
  }
  const settings={key,circuit:'las-vegas',laps:10,driver:'human',multiplayer:true};
  expect((await request.post(configure,{headers,data:{...settings,laps:2}})).status()).toBe(400);
  const denied=await request.post(configure,{headers,data:{...settings,key:'0'.repeat(64)}});
  expect(denied.status()).toBe(403);
  expect(denied.headers()).toMatchObject(cors);
  expect((await request.post(stop,{headers,data:{key,padding:'x'.repeat(1024)}})).status()).toBe(413);
  expect((await request.post(stop,{headers,data:{key:'0'.repeat(64)}})).status()).toBe(403);
  const result=await request.post(configure,{headers:{...headers,Origin:'https://widget.example.test'},data:settings});
  expect(result.status()).toBe(200);
  expect(result.headers()).toMatchObject(cors);
  expect(await result.json()).toMatchObject({
   structuredContent:{room,circuit:'las-vegas',laps:10,driver:'human',multiplayer:true,event_filter:(race.structuredContent as {event_filter:object}).event_filter},
   _meta:{strategyKey:key,liveInvitation:race._meta!.liveInvitation,guestInvitation:race._meta!.guestInvitation},
  });
  const stopped=await request.post(stop,{headers,data:{key}});
  expect(stopped.headers()).toMatchObject(cors);
  expect(await stopped.json()).toEqual({ok:true});
  expect((await request.post(stop,{headers,data:{key}})).status()).toBe(404);
 }finally{
  if(room&&key)await request.post(`/api/rooms/${room}/strategy-stop`,{data:{key}});
  await client.close();
 }
});

test('MCP Race setup opens on the circuit picker and shows the matching briefing for every choice',async({page,baseURL})=>{
 const host=new URL(baseURL!);host.port=String(Number(host.port)+1);
 await page.setViewportSize({width:1280,height:800});
 await page.goto(host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const picker=app.getByRole('group',{name:'Circuit',exact:true});
 const fullscreen=app.getByRole('button',{name:'Fullscreen',exact:true});
 const cases=[
  ['monza','ITALIAN','5.793','11','Day'],
  ['spa-francorchamps','BELGIAN','7.004','19','Day'],
  ['silverstone','BRITISH','5.891','18','Day'],
  ['las-vegas','LAS VEGAS','6.201','17','Night'],
 ];
 await expect(app.locator('#mcp-menu')).toBeVisible();
 await expect(picker.getByRole('radio').first()).toBeEnabled();
 await expect(picker.getByRole('radio').first()).toBeInViewport();
 await fullscreen.click();
 await expect(page.locator('body')).toHaveClass(/fullscreen/);
 const bounds=(await app.locator('#mcp-menu').boundingBox())!;
 expect(bounds).toEqual({x:0,y:0,width:1280,height:800});
 expect(await picker.getByRole('radio').evaluateAll(inputs=>inputs.map(input=>input.getAttribute('value')))).toEqual(cases.map(([id])=>id));
 const suffix=await app.locator('html').getAttribute('data-branding')==='unbranded'?' GP':' GRAND PRIX';
 const series=suffix===' GP'?'MCP GP':'MCP Grand Prix';
 await expect(page.locator('header b')).toHaveText(series);
 await expect(page).toHaveTitle(series+' · Local preview');
 for(const [id,title,length,corners,light] of cases){
  const card=picker.locator('[data-circuit="'+id+'"]');
  const choice=card.getByRole('radio');
  await choice.check();
  await expect(choice).toBeChecked();
  await expect(app.locator('#mcp-grand-prix')).toHaveText(title+suffix);
  await expect(app.locator('#mcp-track-length')).toHaveText(length+' km');
  await expect(app.locator('#mcp-track-corners')).toHaveText(corners);
  await expect(card.locator('small')).toHaveText(corners+' corners · '+length+' km · '+light);
  const outline=await card.locator('svg path').getAttribute('d');
  expect(outline).toMatch(/^M.+Z$/);
  await expect(app.locator('#mcp-brief-outline path').first()).toHaveAttribute('d',outline!);
 }
 await picker.getByRole('radio',{name:'Spa-Francorchamps · Day'}).check();
 const next=app.getByRole('button',{name:'Next',exact:true});
 await expect(app.getByRole('heading',{name:'Choose your circuit'})).toBeVisible();
 await expect(app.getByRole('button',{name:'Set up race',exact:true})).toBeHidden();
 await next.click();
 await expect(app.getByRole('heading',{name:'Choose your driver'})).toBeFocused();
 await app.getByRole('button',{name:'Back',exact:true}).click();
 await expect(picker.getByRole('radio',{name:'Spa-Francorchamps · Day'})).toBeChecked();
 await next.click();
 await next.click();
 await expect(app.getByRole('heading',{name:'Set up your pit wall'})).toBeFocused();
 await app.getByRole('button',{name:'Exit fullscreen',exact:true}).click();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.locator('#grand-prix-name')).toHaveText('BELGIAN'+suffix);
 await expect(app.locator('#circuit-details')).toHaveText('7.004 KM • 19 CORNERS • 5 LAPS');
});
