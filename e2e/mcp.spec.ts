import {test,expect,type Page} from '@playwright/test';import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client';import {RESOURCE_MIME_TYPE,getToolUiResourceUri} from '@modelcontextprotocol/ext-apps/app-bridge';
import type {RaceState} from '../src/race/types';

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

test('MCP autopilot sends a driver question to chat and airs the strategist reply',async({page,baseURL})=>{
 await page.setViewportSize({width:420,height:840});
 const app=await openRadioTestHost(page,baseURL!,true);
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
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
 await app.locator('input[name="driver"][value="human"]').check();
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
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

test('MCP team radio explains when the host cannot send chat messages',async({page,baseURL})=>{
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 await page.goto(host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await app.getByRole('button',{name:'Set up race',exact:true}).click();
 const radio=app.getByRole('region',{name:'Driver radio'});
 await expect(radio.getByRole('status')).toContainText('support sending team radio questions to chat',{timeout:30_000});
 await expect(radio.getByRole('textbox')).toBeHidden();
});

test('MCP shows a live map and waits at the grid until a delayed 3D frame is visible',async({page})=>{
 let releaseCircuit!:()=>void,releasePit!:()=>void;
 const circuit=new Promise<void>(resolve=>{releaseCircuit=resolve;});
 const pit=new Promise<void>(resolve=>{releasePit=resolve;});
 await page.setViewportSize({width:820,height:850});
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',async route=>{await circuit;await route.continue();});
 await page.route('**/mcp/assets/pit-equipment.glb-*.gz',async route=>{await pit;await route.continue();});
 try{
  await page.goto('http://127.0.0.1:5388/?player=both&autoplay=1');
  const app=page.frameLocator('#app-frame').frameLocator('iframe');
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
  await expect(app.locator('body')).toHaveAttribute('data-phase','racing');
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
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 await page.goto('http://127.0.0.1:5388/?player=both&autoplay=1');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 await expect(app.locator('#viewport')).toHaveAttribute('data-feed-view','map',{timeout:15_000});
 await expect(app.getByText('3D unavailable · Live map')).toBeVisible();
 await expect(app.getByRole('img',{name:'Live circuit map'})).toBeVisible();
 const start=app.getByRole('button',{name:'Start this race',exact:true});
 await expect(start).toBeEnabled();
 await start.click();
 await expect(app.locator('body')).toHaveAttribute('data-phase','racing');
 await expect(app.getByRole('img',{name:'Live circuit map'})).toBeVisible();
});

test('MCP opens the invited seat in a browser and retains only Team A',async({page,request,baseURL})=>{
 const host=new URL(baseURL!);
 host.port=String(Number(host.port)+1);
 host.searchParams.set('player','both');
 host.searchParams.set('autoplay','1');
 await page.goto(host.href);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const invite=app.getByRole('link',{name:/Open invited seat in browser/});
 await expect(app.locator('body')).toHaveAttribute('data-connected','true');
 const room=await app.locator('body').getAttribute('data-room');
 const connected=async()=>((await request.get('/api/rooms/'+room+'/status').then(response=>response.json())) as RaceState).connected;
 const [browser]=await Promise.all([page.context().waitForEvent('page'),invite.click()]);
 try{
  await expect(browser.locator('body')).toHaveAttribute('data-view','b');
  await expect.poll(connected).toEqual({a:true,b:true});
  await expect(app.getByRole('button',{name:'Leave team A'})).toBeVisible();
  await app.getByRole('button',{name:'Leave team A'}).click();
  await expect.poll(connected).toEqual({a:false,b:true});
 }finally{await browser.close();}
});

test('MCP upgrades the live map to 3D when a slow circuit download finishes',async({page})=>{
 let release!:()=>void;
 const download=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/mcp/assets/silverstone-mcp.glb-*.gz',async route=>{
  await download;
  await route.continue();
 });
 try{
  await page.goto('http://127.0.0.1:5388/?player=both&autoplay=1&circuit=silverstone');
  const app=page.frameLocator('#app-frame').frameLocator('iframe'),feed=app.locator('#viewport');
  await expect(app.locator('body')).toHaveAttribute('data-connected','true',{timeout:15_000});
  await expect(feed).toHaveAttribute('data-feed-view','map',{timeout:17_000});
  await expect(app.getByRole('status').filter({hasText:'Live map · Loading 3D…'})).toBeVisible();
  await app.getByRole('button',{name:'Start this race',exact:true}).click();
  await expect(app.locator('body')).toHaveAttribute('data-phase','racing');
  release();
  await expect(feed).toHaveAttribute('data-feed-view','3d',{timeout:15_000});
  await expect(feed.locator('canvas[aria-label="Live 3D Silverstone circuit"]')).toBeVisible();
  await expect.poll(()=>feed.evaluate(()=>(window as Window&{__renderStats?:{calls:number}}).__renderStats?.calls??0)).toBeGreaterThan(0);
 }finally{release();}
});

for(const circuit of ['monza','las-vegas'])test(`two MCP app contexts join by invitation and a browser spectator watches the same race (${circuit})`,async({browser,request,baseURL})=>{
 const client=new Client({name:'Grand Prix verification',version:'1.0.0'});await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',baseURL!)));const tools=await client.listTools();const open=tools.tools.find(t=>t.name==='open_grand_prix')!;expect(open).toBeTruthy();const resource=await client.readResource({uri:getToolUiResourceUri(open)!});expect(open._meta?.['openai/outputTemplate']).toBe(getToolUiResourceUri(open));expect(resource.contents[0].mimeType).toBe(RESOURCE_MIME_TYPE);const html='text' in resource.contents[0]?resource.contents[0].text:'';expect(html).toContain('MCP Grand Prix');expect(Buffer.byteLength(html)).toBeLessThan(64*1024);const script=html.match(/<script[^>]+src="([^"]+)"/)?.[1];expect(script).toMatch(new RegExp('^'+baseURL+'/mcp/assets/'));const module=await request.get(script!,{headers:{Origin:'http://127.0.0.1:5389'}});expect(module.headers()['access-control-allow-origin']).toBe('*');expect(module.headers()['content-type']).toContain('javascript');for(const alias of ['pit-wall.html','pit-wall-v2.html','pit-wall-v40.html','pit-wall-v41.html']){const cached=await client.readResource({uri:'ui://jev-grand-prix/'+alias});expect(cached.contents[0]).toMatchObject({text:html});}expect(html).not.toContain('TypeSafeClient');expect(html).not.toContain('fixture-only');
 const contexts=await Promise.all([0,1,2].map(()=>browser.newContext({viewport:{width:1440,height:1100}}))),pages=await Promise.all(contexts.map(c=>c.newPage())),[hostA,hostB,spectator]=pages,errors:string[]=[];pages.forEach(p=>{p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('clipboard')){if(m.text().includes('403')&&/\/api\/rooms\/[^/]+\/links$/.test(m.location().url))return;errors.push(m.text());}});});
 try{
  await hostA.goto('http://127.0.0.1:5388/?player=a&autoplay=1&matchup=jev-vs-luna&circuit='+circuit);const a=hostA.frameLocator('#app-frame').frameLocator('iframe');await expect(a.locator('html')).toHaveAttribute('data-mcp-ready','true',{timeout:15_000});const invite=await a.locator('#mcp-invite').inputValue();expect(invite).toMatch(/^jev:.*:b:/);const room=invite.split(':')[1];
  await a.locator('#mcp-invite').evaluate(e=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Clipboard blocked by sandbox');}}});document.execCommand=()=>false;});await a.getByRole('button',{name:'Copy invitation',exact:true}).click();await expect(a.locator('#mcp-copy')).toHaveText('Selected — press ⌘C / Ctrl+C');expect(await a.locator('#mcp-invite').evaluate(e=>(e as HTMLInputElement).selectionStart)).toBe(0);
  const joined=await client.callTool({name:'open_grand_prix',arguments:{invite,autoplay:true}});expect(joined.isError).not.toBe(true);expect((joined.structuredContent as {room?:string})?.room).toBe(room);const privateData=joined._meta as {connection:{hosted:{links:{owner:string;a:string;b:string}}};invitation?:string};expect(privateData.connection.hosted.links.owner).toBe('');expect(privateData.connection.hosted.links.a).toBe('');expect(privateData.invitation).toBeUndefined();
  await hostB.goto('http://127.0.0.1:5388/?autoplay=1&invite='+encodeURIComponent(invite));const b=hostB.frameLocator('#app-frame').frameLocator('iframe');await expect(b.locator('html')).toHaveAttribute('data-mcp-ready','true',{timeout:15_000});await spectator.goto(`${baseURL}/?room=${room}&spectate`);
  const read=async()=>request.get(`/api/rooms/${room}/status`).then(r=>r.json()) as Promise<RaceState>;await expect.poll(async()=>(await read()).connected).toEqual({a:true,b:true});
  for(const frame of [a,b])await expect.poll(()=>frame.locator('html').evaluate(()=>(window as any).__renderStats?.modelsReady),{timeout:30000}).toBe(true);
  expect((await read()).race).toMatchObject({phase:'lobby',tick:0});
  await hostA.bringToFront();
  await a.getByRole('button',{name:'Start this race',exact:true}).click();
  await expect.poll(async()=>(await read()).race.phase).toBe('racing');
  await expect.poll(async()=>(await read()).intents.a).toBeGreaterThan(3);await expect.poll(async()=>(await read()).intents.b).toBeGreaterThan(3);await expect(a.locator('body')).toHaveAttribute('data-room',room);await expect(b.locator('body')).toHaveAttribute('data-room',room);await expect(spectator.locator('body')).toHaveAttribute('data-room',room);expect((await read()).paidCalls).toBe(0);expect((await read()).race.circuit).toBe(circuit);await expect(spectator.locator('body')).toHaveAttribute('data-circuit',circuit);await expect(b.locator('body')).toHaveAttribute('data-circuit',circuit);expect((await read()).matchup).toBe('jev-vs-luna');expect((await read()).players.b.engine).toBe('luna');
  await expect.poll(async()=>(await read()).race.cars.a.lap,{timeout:60000}).toBeGreaterThan(0);await hostA.screenshot({path:`artifacts/mcp-team-a${circuit==='las-vegas'?'-vegas':''}.png`});const status=await read();expect(status.room).toBe(room);expect(status.intents.a).toBeGreaterThan(3);
  // A wrong-side code cannot take the opposing seat; owner reset is denied to joiners.
  const before=(await read()).race.tick;const result=await b.locator('#mcp-play').innerText();expect(result).toContain('B');
  const menuToggle=b.getByRole('button',{name:'Race menu',exact:true});
  await expect(menuToggle).toHaveAttribute('aria-expanded','false');
  await menuToggle.click();
  await b.getByRole('button',{name:'Expand',exact:true}).click();
  await expect(hostB.locator('body')).toHaveClass(/fullscreen/);
  await hostA.getByRole('button',{name:'Close app',exact:true}).click();await expect.poll(async()=>(await read()).connected).toEqual({a:false,b:true});const paused=(await read()).race.tick;await spectator.waitForTimeout(300);expect((await read()).race.tick).toBe(paused);expect(paused).toBeGreaterThan(before);expect(errors).toEqual([]);
  // Browser invitation entry joins the same free seat (using A's original credential privately in test).
  const hostData=await client.callTool({name:'open_grand_prix',arguments:{player:'a'}});const meta=hostData._meta as {invitation:string};const freshRoom=String((hostData.structuredContent as {room?:string})?.room);await spectator.goto(`${baseURL}/?spectate`);await spectator.getByRole('button',{name:'Join by invitation'}).click();await spectator.getByLabel('Team invitation').fill(meta.invitation);await spectator.getByRole('button',{name:'Join team',exact:false}).click();await spectator.waitForURL(url=>url.searchParams.get('room')===freshRoom);
  await spectator.waitForFunction(()=>(window as unknown as {__raceState?:RaceState}).__raceState?.connected.b===true,undefined,{timeout:30000});
  await expect(spectator.locator('body')).toHaveAttribute('data-room',freshRoom);
  expect(errors).toEqual([]);console.log(JSON.stringify({mcpResource:getToolUiResourceUri(open),sharedRoom:room,circuit,intents:(await read()).intents,paidCalls:(await read()).paidCalls,clipboardFallback:true,independentTeardown:true,browserInvitation:true,errors}));
 }finally{await Promise.all(contexts.map(c=>c.close()));await client.close();}
});

test('mock watch links use the MCP host to open the selected circuit in a browser',async({page,baseURL})=>{
 const cspErrors:string[]=[];
 page.on('console',message=>{
  if(message.type()==='error'&&message.text().includes('frame-src'))cspErrors.push(message.text());
 });
 await page.goto('http://127.0.0.1:5388/?player=a&circuit=las-vegas');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const body=app.locator('body');
 await expect(body).toHaveAttribute('data-circuit','las-vegas');
 const room=await body.getAttribute('data-room');
 await app.locator('html').evaluate(()=>{
  const policy=document.createElement('meta');
  policy.httpEquiv='Content-Security-Policy';
  policy.content="frame-src 'none'";
  document.head.append(policy);
 });
 await expect(app.getByRole('button',{name:'Clean broadcast'})).toBeHidden();
 {
  const link=app.locator('.watch-entry');
  const target=new URL((await link.getAttribute('href'))!);
  expect(target.origin).toBe(baseURL);
  expect(target.searchParams.has('watch')).toBe(true);
  expect(target.searchParams.get('circuit')).toBe('las-vegas');
  const [popup]=await Promise.all([page.context().waitForEvent('page'),link.click()]);
  try{
   await popup.waitForURL(url=>url.origin===baseURL&&url.searchParams.has('watch'));
   await expect(popup.locator('body')).toHaveAttribute('data-circuit','las-vegas');
   await expect.poll(()=>popup.evaluate(()=>(window as Window&{__raceState?:RaceState}).__raceState?.speed)).toBe(1);
   await expect(body).toHaveAttribute('data-room',room!);
  }finally{await popup.close();}
 }
 expect(cspErrors).toEqual([]);
});

test('MCP pit wall keeps its dark palette on a light host',async({page})=>{
 await page.goto('http://127.0.0.1:5388/?player=b');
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
 for(const selector of ['.brand b','.race-heading > h1']){
  await expect(app.locator(selector)).toHaveCSS('color','rgb(246, 248, 251)');
 }
 await expect(app.locator('#circuit-name')).toHaveCSS('color','rgb(255, 255, 255)');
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
 await expect(accept).toBeEnabled({timeout:15_000});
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
 await expect(accept).toBeInViewport();
 const setupFields=await app.locator('.mcp-setup-fields').boundingBox();
 const setupAction=await accept.boundingBox();
 expect(setupFields!.y+setupFields!.height).toBeLessThan(setupAction!.y);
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
 await accept.click();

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
