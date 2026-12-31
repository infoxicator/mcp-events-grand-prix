import {test,expect,type APIRequestContext,type FrameLocator} from '@playwright/test';
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client';
import {WebSocket} from 'ws';
import {liveInvitation,liveSpectatorURL,newLiveKey,pairingChallenge,parseLiveInvitation,parseStrategySeatInvitation} from '../src/race/live';
import type {RaceState,ServerMessage} from '../src/race/types';
import {sepCallbackTransport} from '../worker/sep-webhook';
import {host} from './host';

const fixture='http://127.0.0.1:8798';
const accessPath='/owner/live';
const pairPath='/api/live-pair';

function setupStep(app:FrameLocator,name:'Circuit'|'Driver'|'Pit wall'){
 return app.getByRole('navigation',{name:'Setup steps'}).getByRole('button',{name,exact:true}).click();
}

async function signedToken(request:APIRequestContext,query=''){
 return (await request.get(fixture+'/token'+query).then(r=>r.json())).token as string;
}

async function pair(request:APIRequestContext,chat=false){
 const room=crypto.randomUUID(),key=newLiveKey(),challenge=await pairingChallenge(key);
 const registration=await request.post(pairPath,{data:{room,key:challenge,chat}});
 expect(registration.ok()).toBe(true);
 return {room,key,challenge,url:`${accessPath}?pair=${room}`};
}

const readCalls=(request:APIRequestContext)=>request.get(fixture+'/fixture').then(r=>r.json()) as Promise<{jev:number;luna:number;engineer:number;keys:number}>;
const counts=({jev,luna,engineer}:Awaited<ReturnType<typeof readCalls>>)=>({jev,luna,engineer});

const stopStrategy=(request:APIRequestContext,{room,key}:{room:string;key:string})=>
 request.post(`/api/rooms/${room}/strategy-stop`,{headers:{Origin:'null'},data:{key}});

test('SEP-3415 reuses server authentication across races and signs and retries webhook deliveries',async({request,baseURL})=>{
 const origin=baseURL!, incoming='grand_prix.strategy_required',version='2026-07-28';
 const extension='io.modelcontextprotocol/events';
 const token='e'.repeat(64),wrongToken='d'.repeat(64);
 const rpc=async(method:string,params:Record<string,unknown>={},token?:string,nameHeader?:string|null,path='/mcp/sep-events')=>{
  const name=nameHeader===undefined&&typeof params.name==='string'?params.name:nameHeader;
  const response=await request.post(path,{
   headers:{Accept:'application/json, text/event-stream','Mcp-Protocol-Version':version,'Mcp-Method':method,
    ...(name?{'Mcp-Name':name}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},
   data:{jsonrpc:'2.0',id:crypto.randomUUID(),method,params:{...params,_meta:{
    'io.modelcontextprotocol/protocolVersion':version,
    'io.modelcontextprotocol/clientInfo':{name:'SEP regression client',version:'1'},
    'io.modelcontextprotocol/clientCapabilities':{},
   }}},
  });
  return {status:response.status(),...await response.json()};
 };
 const discovery=await rpc('server/discover');
 expect(discovery.result.capabilities.extensions[extension]).toEqual({});
 const legacyDiscovery=await rpc('server/discover',{},undefined,undefined,'/mcp');
 expect(legacyDiscovery.result.capabilities.events).toEqual({});
 expect(legacyDiscovery.result.capabilities.extensions?.[extension]).toBeUndefined();
 for(const path of ['/mcp','/mcp/sep-events']){
  const listing=await rpc('tools/list',{},undefined,undefined,path);
  expect(listing.result.tools.map((tool:{name:string})=>tool.name).sort()).toEqual([
   'get_grand_prix_strategy_event','list_grand_prix_replays','open_grand_prix',
   'open_grand_prix_replay','submit_grand_prix_radio',
  ]);
  const {inputSchema}=listing.result.tools.find((tool:{name:string})=>tool.name==='open_grand_prix');
  expect(inputSchema.additionalProperties).toBe(false);
  expect(Object.keys(inputSchema.properties).sort()).toEqual(['circuit','driver','invite','laps','multiplayer']);
 }
 const listed=await rpc('events/list');
 expect(listed.result).toMatchObject({resultType:'complete',events:[{name:incoming,delivery:['webhook'],inputSchema:{required:['room','team']}}]});

 const open={name:'open_grand_prix',arguments:{multiplayer:true}};
 expect(await rpc('tools/call',open)).toMatchObject({status:401,error:{code:-32024}});
 const opening=await rpc('tools/call',open,token);
 expect(opening).toHaveProperty('result');
 const opened=opening.result;
 expect(opened.isError).toBeFalsy();
 const {room,key}=opened._meta.liveInvitation;
 const {strategyKey,guestInvitation}=opened._meta;
 const filter=opened.structuredContent.event_filter;
 expect(filter).toEqual({room,team:'a'});
 expect(opened._meta).not.toHaveProperty('eventBearerToken');
 expect(JSON.stringify(opened)).not.toContain(token);
 const localPath='/sep-callback/'+crypto.randomUUID();
 const url='https://callback.example.test'+localPath;
 const secret=(byte:number)=>'whsec_'+Buffer.alloc(32,byte).toString('base64');
 const subscription={name:incoming,arguments:filter,delivery:{mode:'webhook',url,secret:secret(7)},cursor:null,ttlMs:null};
 const probe=watch(origin,room,key);
 const received=(path=localPath)=>request.get(fixture+path).then(response=>response.json());
 try{
  expect((await rpc('events/subscribe',subscription)).error.code).toBe(-32024);
  expect((await rpc('events/subscribe',subscription,wrongToken)).error.code).toBe(-32024);
  expect(await rpc('events/subscribe',subscription,token,null)).toMatchObject({status:400,error:{code:-32020}});
  expect(await rpc('events/subscribe',subscription,token,'wrong')).toMatchObject({status:400,error:{code:-32020}});
  expect((await rpc('events/subscribe',{...subscription,name:'unknown.event'},token)).error).toMatchObject({code:-32023,data:{kind:'event'}});
  expect((await rpc('events/poll',{name:incoming,arguments:filter},token)).error).toMatchObject({code:-32026,data:{value:'poll'}});
  expect((await rpc('events/stream',{name:incoming,arguments:filter},token)).error).toMatchObject({code:-32026,data:{value:'push'}});
  expect((await rpc('events/subscribe',{...subscription,delivery:{...subscription.delivery,url:url+'-reject'}},token)).error).toMatchObject({code:-32027,data:{reason:'challenge_failed'}});
  expect((await rpc('events/subscribe',{...subscription,delivery:{...subscription.delivery,url:url+'-oversize'}},token)).error).toMatchObject({code:-32027,data:{reason:'challenge_failed'}});
  expect((await rpc('events/subscribe',{...subscription,delivery:{...subscription.delivery,url:'https://private-callback.example.test'+localPath+'-private'}},token)).error).toMatchObject({code:-32027,data:{reason:'challenge_failed'}});
  expect((await received(localPath+'-private')).verifications).toBe(0);
  expect((await rpc('events/subscribe',{...subscription,delivery:{...subscription.delivery,url:'http://callback.example.test'+localPath}},token)).error.code).toBe(-32602);
  const competing=await Promise.all([rpc('events/subscribe',subscription,token),rpc('events/subscribe',subscription,token)]);
  const subscribed=competing[0].result;
  expect(subscribed).toMatchObject({resultType:'complete',id:expect.stringMatching(/^sub_/),refreshBefore:expect.any(String),cursor:null,truncated:false});
  expect(competing[1].result.id).toBe(subscribed.id);
  const rotated=await rpc('events/subscribe',{...subscription,delivery:{...subscription.delivery,secret:secret(9)}},token);
  expect(rotated.result.id).toBe(subscribed.id);
  expect((await received()).verifications).toBe(1);

  const configureURL=`/api/rooms/${room}/strategy-configure`;
  const configure={key:strategyKey,circuit:'silverstone',laps:10,driver:'autopilot',multiplayer:true};
  const wrongKey=await request.post(configureURL,{headers:{Origin:'null'},data:{...configure,key:newLiveKey()}});
  expect(wrongKey.status()).toBe(403);
  const configured=await request.post(configureURL,{headers:{Origin:'null'},data:configure});
  expect(configured.status()).toBe(200);
  expect(configured.headers()).toMatchObject({'access-control-allow-origin':'*','cache-control':'no-store'});
  expect(await configured.json()).toMatchObject({
   structuredContent:{room,circuit:'silverstone',laps:10,driver:'autopilot',multiplayer:true,event_filter:filter},
   _meta:{strategyKey,guestInvitation},
  });
  await expect.poll(()=>probe.state()?.race).toMatchObject({circuit:'silverstone',laps:10,phase:'lobby'});
  expect(probe.state()?.strategyWebhook).toBe('connected');

  const otherRace=(await rpc('tools/call',open,token)).result;
  const otherFilter=otherRace.structuredContent.event_filter;
  try{
   expect(otherFilter).toEqual({room:expect.any(String),team:'a'});
   expect(otherFilter.room).not.toBe(room);
   const otherSubscription={...subscription,arguments:otherFilter};
   const other=(await rpc('events/subscribe',otherSubscription,token)).result;
   expect(other).toMatchObject({resultType:'complete',id:expect.stringMatching(/^sub_/)});
   expect(other.id).not.toBe(subscribed.id);
   expect((await received()).verifications).toBe(1);
   expect((await rpc('events/unsubscribe',{...otherSubscription,delivery:{url}},token)).result).toMatchObject({resultType:'complete'});
  }finally{
   await stopStrategy(request,{room:otherFilter.room,key:otherRace._meta.strategyKey});
  }

  const joined=(await rpc('tools/call',{name:'open_grand_prix',arguments:{invite:guestInvitation}},token)).result;
  const guestPath=localPath+'-gone';
  const guest={name:incoming,arguments:joined.structuredContent.event_filter,delivery:{...subscription.delivery,url:'https://another-callback.example.test'+guestPath}};
  expect((await rpc('events/subscribe',guest,token)).result.id).not.toBe(subscribed.id);
  await expect.poll(()=>probe.state()?.strategyWebhook).toBe('connected');
  probe.ws.send(JSON.stringify({type:'start',startKey:strategyKey}));
  await expect.poll(async()=>(await received()).attempts.length,{timeout:15_000}).toBeGreaterThanOrEqual(2);
  const {attempts:[first,retry]}=await received();
  expect(first).toMatchObject({id:expect.stringMatching(/^msg_/),signatures:2,status:503,value:{name:incoming,cursor:null,data:{room,team:'a'}}});
  expect(first.id).not.toBe(first.value.eventId);
  expect(retry).toEqual({...first,status:200});
  await expect.poll(async()=>(await received(guestPath)).attempts[0]?.status).toBe(410);
  const rejectedDelivery=(await received(guestPath)).attempts[0].id;
  const guestUnsubscribe={...guest,delivery:{url:guest.delivery.url}};
  expect((await rpc('events/unsubscribe',guestUnsubscribe,wrongToken)).error.code).toBe(-32024);
  expect((await rpc('events/unsubscribe',guestUnsubscribe,token)).result).toMatchObject({resultType:'complete'});
  expect((await rpc('events/unsubscribe',guestUnsubscribe,token)).error).toMatchObject({code:-32023,data:{kind:'subscription'}});
  const short=(await rpc('events/subscribe',{...guest,ttlMs:1000},token)).result;
  await expect.poll(()=>Date.now()).toBeGreaterThan(Date.parse(short.refreshBefore));
  expect((await rpc('events/unsubscribe',guestUnsubscribe,token)).error.code).toBe(-32023);
  expect((await received(guestPath)).attempts.filter((attempt:{id:string})=>attempt.id===rejectedDelivery)).toHaveLength(1);
  const eventId=first.value.eventId;
  const radio={name:'submit_grand_prix_radio',arguments:{room,event_id:eventId,action:'manage',radio:'Manage the tyres on the opening stint.'}};
  expect(await rpc('tools/call',radio,wrongToken)).toMatchObject({status:401,error:{code:-32024}});
  expect((await rpc('tools/call',{...radio,arguments:{...radio.arguments,team:'b'}},token)).result.isError).toBe(true);
  expect((await rpc('tools/call',radio,token,undefined,'/mcp')).result.isError).toBe(true);
  expect((await rpc('tools/call',radio,token)).result.isError).toBeFalsy();
  await expect.poll(()=>probe.state()?.race.radio.some(r=>r.text===radio.arguments.radio)).toBe(true);
  const stopped=await stopStrategy(request,{room,key:strategyKey});
  expect(stopped.headers()['access-control-allow-origin']).toBe('*');
  expect(await stopped.json()).toEqual({ok:true});
  await expect.poll(async()=>(await received()).attempts.some((a:{value:{type?:string}})=>a.value.type==='terminated')).toBe(true);
 }finally{
  probe.ws.close();
  await stopStrategy(request,{room,key:strategyKey});
 }
});

test('SEP callback transport checks DNS before each POST and preserves the signed request',async()=>{
 const requests:{url:string;redirect?:RequestRedirect;body?:BodyInit|null}[]=[];
 let addresses=['8.8.8.8','2606:4700:4700::1111'];
 const deliver=sepCallbackTransport(async(input,init)=>{
  requests.push({url:String(input),redirect:init?.redirect,body:init?.body});
  return new Response(null,{status:204});
 },async()=>addresses);
 const url='https://callback.example.test/receive';
 await deliver(url,{method:'POST',redirect:'follow',body:'{}'});
 for(const address of ['127.0.0.1','169.254.169.254','100.64.0.1','::1','::ffff:127.0.0.1','fd00::1','2001:db8::1']){
  addresses=['8.8.8.8',address];
  await expect(deliver(url)).rejects.toMatchObject({reason:'challenge_failed'});
 }
 expect(requests).toEqual([{url,redirect:'manual',body:'{}'}]);
});

async function mcp(origin:string){
 const client=new Client({name:'Grand Prix Worker verification',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',origin)));
 return client;
}

for(const sep of [false,true])test(`driver radio questions receive a spoken reply via ${sep?'SEP':'Work'} events`,async({request,baseURL})=>{
 const path=sep?'/mcp/sep-events':'/mcp';
 const auth:Record<string,string>=sep?{Authorization:'Bearer '+'e'.repeat(64)}:{};
 const client=new Client({name:'Test pit wall',version:'1'},{versionNegotiation:{mode:'auto'}});
 const question='How much tyre life do I have left?';
 const reply='Tyre wear is low. Stay on this set.';
 await client.connect(new StreamableHTTPClientTransport(new URL(path,baseURL),{requestInit:{headers:auth}}));
 let probe:ReturnType<typeof watch>|undefined;
 let stop:{room:string;key:string}|undefined;
 try{
  const race=await client.callTool({name:'open_grand_prix',arguments:{driver:'human'}});
  const {room}=race._meta!.liveInvitation as {room:string};
  stop={room,key:race._meta!.strategyKey as string};
  const name='grand_prix.strategy_required';
  const endpoint=(sep?'/sep-callback/':'/webhook/mcp-events/')+crypto.randomUUID();
  const url=(sep?'https://callback.example.test':'https://connectors.api.openai.com')+endpoint;
  const version='2026-07-28';
  const subscribe=await request.post(path,{
   headers:{...auth,Accept:'application/json, text/event-stream','Mcp-Protocol-Version':version,'Mcp-Method':'events/subscribe','Mcp-Name':name},
   data:{jsonrpc:'2.0',id:1,method:'events/subscribe',params:{
    _meta:{'io.modelcontextprotocol/protocolVersion':version,'io.modelcontextprotocol/clientCapabilities':{}},
    name,arguments:(race.structuredContent as {event_filter:object}).event_filter,delivery:{mode:'webhook',url,secret:'whsec_'+Buffer.alloc(32,7).toString('base64')},
   }},
  });
  expect(await subscribe.json()).toHaveProperty('result.id');
  probe=watch(baseURL!,room,stop.key);
  await expect.poll(()=>probe?.state()?.strategyWebhook).toBe('connected');
  probe.ws.send(JSON.stringify({type:'start',startKey:stop.key}));
  await expect.poll(()=>probe?.state()?.race.phase,{timeout:15_000}).toBe('racing');
  probe.ws.send(JSON.stringify({type:'strategy-question',text:question}));
  await expect.poll(()=>probe?.state()?.race.radio.some(r=>r.team==='a'&&r.text===question)).toBe(true);
  type Notice={eventId:string;data:{driverQuestion?:{text:string}}};
  const receivedQuestion=async()=>{
   const deliveries=await request.get(fixture+endpoint).then(r=>r.json());
   const notices:Notice[]=sep?deliveries.attempts.map((a:{value:Notice})=>a.value):deliveries.events;
   return notices.find(event=>event.data?.driverQuestion?.text===question);
  };
  await expect.poll(receivedQuestion).toBeTruthy();
  const args={room,event_id:(await receivedQuestion())!.eventId,team:'a',action:'hold',radio:reply};
  const radio={name:'submit_grand_prix_radio',arguments:args};
  expect((await client.callTool({...radio,arguments:{...args,team:'b'}})).isError).toBe(true);
  expect((await client.callTool({...radio,arguments:{...args,action:'push'}})).isError).toBe(true);
  const accepted=await client.callTool(radio);
  expect(accepted.isError,JSON.stringify(accepted.content)).toBeFalsy();
  expect(accepted.structuredContent).toEqual({team:'a',line:reply});
  await expect.poll(()=>probe?.state()?.race.radio.filter(r=>r.team==='a'&&[question,reply].includes(r.text)).map(r=>r.text)).toEqual([question,reply]);
  expect((await client.callTool(radio)).isError).toBe(true);
 }finally{
  probe?.ws.close();
  if(stop)await stopStrategy(request,stop);
  await client.close();
 }
});

for(const driver of ['autopilot','human'] as const)test(`MCP ${driver} sends typed radio to the Work webhook without chat messaging`,async({page,request,baseURL})=>{
 const endpoint='/webhook/mcp-events/'+crypto.randomUUID();
 const callback='https://connectors.api.openai.com'+endpoint;
 const question='How much tyre life do I have left?';
 let seat:{room:string;key:string;filter:object}|undefined;
 await page.route(baseURL+'/mcp',async route=>{
  const rpc=route.request().method()==='POST'&&route.request().postDataJSON();
  if(rpc?.method!=='tools/call'||rpc.params?.name!=='open_grand_prix'){await route.continue();return;}
  const response=await route.fetch(),body=await response.text();
  const {result}=JSON.parse(body.split('\n').find(line=>line.startsWith('data: '))?.slice(6)??body);
  if(result?._meta?.strategyKey)seat={room:result._meta.liveInvitation.room,key:result._meta.strategyKey,filter:result.structuredContent.event_filter};
  await route.fulfill({response,body});
 });
 await page.route('**/mcp/assets/monza-mcp.glb-*.gz',route=>route.abort());
 try{
  await page.goto(host+'/?driver='+driver);
  const app=page.frameLocator('#app-frame').frameLocator('iframe');
  await setupStep(app,'Pit wall');
  const setup=app.getByRole('button',{name:'Set up race',exact:true});
  await expect(setup).toBeEnabled();
  expect(seat).toBeDefined();
  const subscribe=await request.post('/mcp',{
   headers:{Accept:'application/json, text/event-stream'},
   data:{jsonrpc:'2.0',id:'radio',method:'events/subscribe',params:{
    name:'grand_prix.strategy_required',arguments:seat!.filter,
    delivery:{mode:'webhook',url:callback,secret:'whsec_'+Buffer.alloc(32,7).toString('base64')},
   }},
  });
  expect(await subscribe.json()).toHaveProperty('result.id');
  await setup.click();
  await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:25_000});
  const panel=app.locator(driver==='human'?'#drive-team-radio':'#autopilot-radio');
  if(driver==='autopilot')await panel.getByRole('button',{name:'Team radio',exact:true}).click();
  const input=panel.getByRole('textbox',{name:'Ask the strategist'});
  await input.fill(question);
  await input.press('Enter');
  await expect.poll(async()=>{
   const {events}=await request.get(fixture+endpoint).then(r=>r.json()) as {
    events:{data:{room:string;team:string;driverQuestion?:{text:string;source:string}}}[];
   };
   return events.filter(event=>event.data.driverQuestion).map(event=>event.data);
  }).toEqual([expect.objectContaining({room:seat!.room,team:'a',driverQuestion:{text:question,source:'driver'}})]);
 }finally{if(seat)await stopStrategy(request,seat);}
});

function watch(origin:string,room:string,token:string){
 const ws=new WebSocket(origin.replace('http','ws')+`/api/rooms/${room}/ws`,{origin:'https://independent.example'});
 const messages:ServerMessage[]=[];
 ws.on('open',()=>ws.send(JSON.stringify({type:'join',team:'a',token})));
 ws.on('message',data=>messages.push(JSON.parse(data.toString())));
 const state=()=>messages.findLast((m):m is RaceState=>m.type==='state');
 return {ws,messages,state};
}

test('Worker validates driver-key modes and holds the race between live decisions',async({request,baseURL})=>{
 const client=new Client({name:'Step-lock test',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',baseURL)));
 let seat:{room:string;key:string}|undefined;
 let probe:ReturnType<typeof watch>|undefined;
 try{
  const race=await client.callTool({name:'open_grand_prix',arguments:{driver:'luna'}});
  expect(race.isError).toBeFalsy();
  const {room}=race._meta!.liveInvitation as {room:string};
  seat={room,key:race._meta!.strategyKey as string};
  const configure=(controlStyle?:unknown)=>request.post(`/api/rooms/${room}/driver-key`,{
   headers:{Authorization:`Bearer ${seat!.key}`},
   data:{team:'a',engine:'luna',apiKey:'fixture-only',controlStyle},
  });
  for(const controlStyle of [undefined,'raw','no-assist','step-locked']){
   const response=await configure(controlStyle);
   expect(response.status()).toBe(200);
   expect(await response.json()).toMatchObject({controlStyle:controlStyle??'tactical'});
  }
  expect((await configure('invalid')).status()).toBe(400);
  const version='2026-07-28',name='grand_prix.strategy_required';
  const subscription=await request.post('/mcp',{
   headers:{Accept:'application/json, text/event-stream','Mcp-Protocol-Version':version,'Mcp-Method':'events/subscribe','Mcp-Name':name},
   data:{jsonrpc:'2.0',id:1,method:'events/subscribe',params:{
    _meta:{'io.modelcontextprotocol/protocolVersion':version,'io.modelcontextprotocol/clientCapabilities':{}},
    name,arguments:(race.structuredContent as {event_filter:object}).event_filter,
    delivery:{mode:'webhook',url:'https://connectors.api.openai.com/webhook/mcp-events/'+crypto.randomUUID(),secret:'whsec_'+Buffer.alloc(32,7).toString('base64')},
   }},
  });
  expect(await subscription.json()).toHaveProperty('result.id');
  probe=watch(baseURL!,room,seat.key);
  await expect.poll(()=>probe?.state()?.strategyWebhook).toBe('connected');
  probe.ws.send(JSON.stringify({type:'start',startKey:seat.key}));
  const held=(sequence:number)=>probe!.messages.filter((m):m is RaceState=>
   m.type==='state'&&m.stepLockWaiting===true&&m.decisions.a?.source==='luna'&&m.decisions.a.sequence===sequence);
  await expect.poll(()=>held(2).length,{timeout:15_000}).toBeGreaterThan(1);
  expect(held(1).length).toBeGreaterThan(1);
  const firstTick=held(1)[0].race.tick;
  expect(new Set(held(1).map(s=>s.race.tick))).toEqual(new Set([firstTick]));
  expect(new Set(held(2).map(s=>s.race.tick))).toEqual(new Set([firstTick+12]));
  expect(held(1)[0]).toMatchObject({aiControlStyle:{a:'step-locked'},decisions:{a:{control:{style:'step-locked',throttle:'full'}}}});
 }finally{
  probe?.ws.close();
  if(seat)await stopStrategy(request,seat);
  await client.close();
 }
});

test('workerd accepts signed header and cookie only, and rejects signing-key redirects',async({request,baseURL})=>{
 const {url,room,key,challenge}=await pair(request);
 const token=await signedToken(request);
 const header={'Cf-Access-Jwt-Assertion':token}, cookie={Cookie:`other=1; CF_Authorization=${token}`};
 const before=counts(await readCalls(request));
 for(const headers of [header,cookie]){
  const res=await request.get(url,{headers});
  expect(res.status()).toBe(200);
  expect(await res.text()).toContain('Confirm and start live race');
 }
 for(const query of ['?aud=pong','?iss=https://other.cloudflareaccess.com','?email=owner+other@example.test','?expired','?future','?tampered']){
  const denied=await request.get(url,{headers:{Cookie:`CF_Authorization=${await signedToken(request,query)}`}});
  expect(denied.status()).toBe(403);
 }
 expect((await request.get(url,{headers:{'Cf-Access-Authenticated-User-Email':'owner@example.test'}})).status()).toBe(403);
 expect((await request.get(url,{headers:{...cookie,'Cf-Access-Jwt-Assertion':'invalid'}})).status()).toBe(403);
 await request.post(fixture+'/fixture?keys=redirect');
 try{expect((await request.get(url,{headers:header})).status()).toBe(403);}finally{await request.post(fixture+'/fixture');}
 const form={confirm:'start',challenge,circuit:'monza',matchup:'jev-vs-jev'};
 expect((await request.post(url,{headers:header,form})).status()).toBe(403);
 expect((await request.post(url,{headers:{Origin:baseURL!},form})).status()).toBe(403);
 expect((await request.post(url,{headers:{Origin:baseURL!,...header},form:{...form,challenge:newLiveKey()}})).status()).toBe(410);
 expect((await request.post(pairPath+'/claim',{data:{room,key:challenge}})).status()).toBe(410);
 expect((await request.post(pairPath+'/claim',{data:{room,key}})).status()).toBe(202);
 expect((await request.post('/internal-start',{data:form})).status()).toBe(404);
 expect(counts(await readCalls(request))).toEqual(before);
});

test('one confirmed room plays through two MCP hosts and a separate browser, then stops for all',async({browser,request,baseURL})=>{
 const origin=baseURL!;
 const [contextA,contextB,spectatorContext,ownerContext]=await Promise.all(Array.from({length:4},()=>browser.newContext()));
 const [pageA,pageB,browserView,ownerPage]=await Promise.all([contextA,contextB,spectatorContext,ownerContext].map(c=>c.newPage()));
 const client=await mcp(origin);
 const before=counts(await readCalls(request));
 let probe:ReturnType<typeof watch>|undefined;
 let second:ReturnType<typeof watch>|undefined;
 try{
  const paired=await pair(request);
  const ownerUrl=`${origin}${paired.url}&matchup=jev-vs-luna`;
  const room=paired.room;
  expect(counts(await readCalls(request))).toEqual(before);
  await ownerPage.goto(ownerUrl);
  await expect(ownerPage.getByRole('heading',{name:'Owner sign-in required'})).toBeVisible();
  const token=await signedToken(request);
  await ownerContext.addCookies([{name:'CF_Authorization',value:token,url:origin}]);
  await ownerPage.reload();
  await expect(ownerPage.getByRole('heading',{name:'Confirm live race'})).toBeVisible();
  expect(counts(await readCalls(request))).toEqual(before);
  const challenge=await ownerPage.locator('input[name=challenge]').inputValue();
  await expect(ownerPage.getByLabel('Matchup')).toHaveValue('jev-vs-luna');
  await ownerPage.getByRole('button',{name:'Confirm and start live race'}).click();
  await expect(ownerPage.getByRole('heading',{name:'Manage live race'})).toBeVisible();
  const invitationField=ownerPage.getByLabel('Spectator invitation');
  await expect(invitationField).toBeVisible();
  const code=await invitationField.inputValue();
  const invite=parseLiveInvitation(code,origin)!;
  expect(invite.room).toBe(room);
  const headers={Origin:origin,'Cf-Access-Jwt-Assertion':token};
  const form={confirm:'start',challenge,matchup:'jev-vs-luna',circuit:'monza'};
  const retries=await Promise.all(Array.from({length:3},()=>request.post(ownerUrl,{headers,form})));
  for(const retry of retries){
   expect(retry.ok()).toBe(true);
   expect(await retry.text()).toContain(code);
  }

  probe=watch(origin,room,invite.key);
  await expect.poll(()=>probe?.state()?.intents.a??0).toBeGreaterThan(0);
  await expect.poll(()=>probe?.state()?.intents.b??0).toBeGreaterThan(0);
  await expect.poll(()=>probe?.state()?.race.radio.some(r=>r.speaker==='ENGINEER'&&r.source==='live')).toBe(true);
  expect(probe.messages.find(m=>m.type==='joined')).toEqual({type:'joined',team:null,canReset:false});
  await expect.poll(()=>probe?.state()?.driverStats.a.successes??0).toBeGreaterThan(0);
  await expect.poll(()=>probe?.state()?.driverStats.b.successes??0).toBeGreaterThan(0);
  expect((await readCalls(request)).jev).toBeGreaterThan(before.jev);
  expect((await readCalls(request)).luna).toBeGreaterThan(before.luna);
  expect((await readCalls(request)).engineer).toBeGreaterThan(before.engineer);
  const deniedSocket=watch(origin,room,newLiveKey());
  const deniedCode=await new Promise<number>(resolve=>deniedSocket.ws.once('close',resolve));
  expect(deniedCode).toBe(1008);
  expect(deniedSocket.state()).toBeUndefined();
  expect((await request.get(`/api/rooms/${room}/status`)).status()).toBe(404);
  expect((await client.callTool({name:'open_grand_prix',arguments:{invite:liveInvitation({room,key:newLiveKey()})}})).isError).toBe(true);

  await pageA.goto(host+'/?invite='+encodeURIComponent(code));
  const appA=pageA.frameLocator('#app-frame').frameLocator('iframe');
  await pageB.goto(host+'/');
  const appB=pageB.frameLocator('#app-frame').frameLocator('iframe');
  await setupStep(appB,'Pit wall');
  await appB.locator('#mcp-join-panel summary').click();
  await appB.locator('#mcp-join').fill(code);
  await appB.getByRole('button',{name:'Watch race',exact:true}).click({timeout:10_000});
  for(const app of [appA,appB]){
   const menu=app.getByRole('button',{name:'Race menu',exact:true});
   await expect(menu).toHaveAttribute('aria-expanded','false');
   await menu.click();
  }
  await pageA.bringToFront();
  const spectatorPopup=contextA.waitForEvent('page',{timeout:10_000});
  await appA.getByRole('button',{name:'Open spectator',exact:false}).click();
  const linkPage=await spectatorPopup;
  await linkPage.waitForURL(url=>url.searchParams.get('live')===room,{timeout:10_000});
  const browserLink=new URL(linkPage.url());
  await linkPage.close();
  browserLink.searchParams.set('view','telemetry');
  await browserView.goto(browserLink.toString());
  for(const view of [appA,appB,browserView]){
   await expect(view.locator('body')).toHaveAttribute('data-room',room);
   await expect(view.locator('#connection')).toContainText(/PRIVATE LIVE RACE/);
  }
  await expect(appA.getByRole('button',{name:'Owner controls',exact:false})).toBeVisible();
  for(const app of [appA,appB])await app.getByRole('button',{name:'Close race menu'}).click();

  // An independent paired room can still run when the first room stops.
  await request.post(fixture+'/fixture?engineer=fail');
  const comparison=await pair(request);
  await request.post(comparison.url,{headers,form:{...form,challenge:comparison.challenge}});
  const comparisonLive=await request.post(pairPath+'/claim',{data:{room:comparison.room,key:comparison.key}}).then(r=>r.json());
  second=watch(origin,comparison.room,comparisonLive.key);
  await ownerPage.getByRole('button',{name:'Stop live race',exact:true}).click();
  await expect(ownerPage.getByRole('heading',{name:'Live race stopped by owner'})).toBeVisible();
  await expect.poll(()=>probe?.state()?.live).toBe('stopped');
  await expect.poll(()=>second?.state()?.live).toBe('running');
  await expect.poll(()=>second?.state()?.race.radio.some(r=>r.speaker==='ENGINEER'&&r.source==='fallback')).toBe(true);
  const comparisonStop=await request.post(comparison.url,{headers,form:{confirm:'stop'}});
  expect(comparisonStop.ok()).toBe(true);
  const stopped=counts(await readCalls(request));

  for(const view of [appA,appB,browserView]){
   await expect(view.locator('#connection')).toContainText(/STOPPED BY OWNER/);
  }
  await expect(ownerPage.getByRole('link',{name:'Open race archive',exact:false})).toHaveAttribute('href',liveSpectatorURL(origin,invite));
  await browserView.reload();
  await expect(browserView.locator('#connection')).toContainText(/STOPPED BY OWNER/);
  await pageB.goto(host+'/?invite='+encodeURIComponent(code));
  await expect(appB.locator('#mcp-status')).toContainText('stopped by owner');
  const retry=await request.post(ownerUrl,{headers,form});
  expect(await retry.text()).toContain('Live race stopped by owner');
  expect(counts(await readCalls(request))).toEqual(stopped);
 }finally{
  probe?.ws.close();
  second?.ws.close();
  await client.close();
  await request.post(fixture+'/fixture');
  await Promise.all([contextA,contextB,spectatorContext,ownerContext].map(c=>c.close()));
 }
});

test('Worker strategy seats share one race with a browser spectator and Team B can reopen',async({browser,request,baseURL})=>{
 const origin=baseURL!;
 const before=counts(await readCalls(request));
 const [aContext,bContext,viewerContext]=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
 const [aPage,bPage,viewer]=await Promise.all([aContext,bContext,viewerContext].map(context=>context.newPage()));
 const a=aPage.frameLocator('#app-frame').frameLocator('iframe'),b=bPage.frameLocator('#app-frame').frameLocator('iframe');
 let stop:{room:string;key:string}|undefined;
 try{
  await aPage.goto(host+'/?multiplayer=1&test-messages=1');
  await setupStep(a,'Pit wall');
  const [configured]=await Promise.all([
   aPage.waitForResponse(response=>response.url().endsWith('/strategy-configure')&&response.request().method()==='POST'),
   a.getByRole('button',{name:'Set up race',exact:true}).click(),
  ]);
  expect(configured.ok()).toBe(true);
  const {_meta:{strategyKey,liveInvitation:live}}=await configured.json();
  stop={room:live.room,key:strategyKey};
  await a.getByRole('button',{name:'Race menu',exact:true}).click();
  const menu=a.getByRole('dialog',{name:'Race setup'});
  const field=menu.getByRole('textbox',{name:'Team B invitation',exact:true});
  await expect(field).toBeVisible();
  const invitation=await field.inputValue();
  const {room}=parseStrategySeatInvitation(invitation)!;
  expect(room).toBe(live.room);
  await bPage.goto(host+'/?test-messages=1&invite='+encodeURIComponent(invitation));
  await expect(b.locator('#mcp-status')).toContainText('Team B (Mercedes)');
  const subscribe=async(page:typeof aPage)=>{
   const body=page.locator('body');
   await expect(body).toHaveAttribute('data-initial-event-filter',/subscription_key/);
   const filter=JSON.parse((await body.getAttribute('data-initial-event-filter'))!);
   const response=await request.post('/mcp',{
    headers:{Accept:'application/json, text/event-stream'},
    data:{jsonrpc:'2.0',id:1,method:'events/subscribe',params:{
     name:'grand_prix.strategy_required',arguments:filter,delivery:{
      mode:'webhook',url:'https://connectors.api.openai.com/webhook/mcp-events/'+crypto.randomUUID(),
      secret:'whsec_'+Buffer.alloc(32,7).toString('base64'),
     },
    }},
   });
   expect(await response.json()).toHaveProperty('result.id');
  };
  await Promise.all([subscribe(aPage),subscribe(bPage)]);
  await expect(menu.locator('#mcp-multiplayer-status')).toHaveText('Team B joined');
  await aPage.bringToFront();
  await menu.getByRole('button',{name:'Close race setup'}).click();

  const link=new URL(liveSpectatorURL(origin,live));
  link.searchParams.set('view','telemetry');
  await viewer.goto(link.href);
  await expect(viewer.locator('#race-phase')).toHaveText('LOBBY');
  await expect(viewer.getByRole('button',{name:'Start this race',exact:true})).toBeHidden();
  await aPage.bringToFront();
  await a.getByRole('button',{name:'Start this race',exact:true}).click();
  for(const view of [a,b,viewer]){
   await expect(view.locator('body')).toHaveAttribute('data-room',room);
   await expect(view.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
  }
  const state=()=>viewer.evaluate(()=>(window as Window&{__raceState?:RaceState}).__raceState);
  const tick=(await state())!.race.tick;
  await bPage.getByRole('button',{name:'Close app',exact:true}).click();
  await expect.poll(async()=>(await state())!.race.tick).toBeGreaterThan(tick);
  await bPage.reload();
  await expect(b.locator('body')).toHaveAttribute('data-room',room);
  await expect(b.locator('#mcp-status')).toContainText('Team B (Mercedes)');
  expect((await state())?.paidCalls).toBe(0);
  expect(counts(await readCalls(request))).toEqual(before);
  await a.getByRole('button',{name:'Race menu',exact:true}).click();
  await a.getByRole('button',{name:'Stop race',exact:true}).click();
  await expect(viewer.locator('#connection')).toHaveText('CHATGPT STRATEGY RACE STOPPED');
 }finally{
  if(stop)await stopStrategy(request,stop);
  await Promise.all([aContext,bContext,viewerContext].map(context=>context.close()));
 }
});

test('owner-paired strategy waits for subscription and Start race before paid driving',async({browser,request,baseURL})=>{
 const origin=baseURL!,ownerHeaders={Origin:origin,'Cf-Access-Jwt-Assertion':await signedToken(request)};
 const callsBefore=counts(await readCalls(request));
 const client=await mcp(origin),context=await browser.newContext();
 const endpoint='/webhook/mcp-events/'+crypto.randomUUID();
 const incoming='grand_prix.strategy_required';
 let ownerUrl:string|undefined,probe:ReturnType<typeof watch>|undefined;
 try{
  const paired=await pair(request,true);
  ownerUrl=`${origin}${paired.url}&strategist=chatgpt`;
  const room=paired.room;
  const html=await request.get(ownerUrl,{headers:ownerHeaders}).then(r=>r.text());
  expect(html).toContain('<option value="chatgpt" selected>ChatGPT Work');
  const challenge=html.match(/name="challenge" value="([a-f0-9]+)"/)?.[1];
  expect(challenge).toBeTruthy();
  const confirmed=await request.post(ownerUrl,{headers:ownerHeaders,form:{
   confirm:'start',challenge:challenge!,circuit:'monza',matchup:'jev-vs-jev',strategist:'chatgpt',
  }});
  expect(confirmed.ok()).toBe(true);
  const invitation=(await confirmed.text()).match(/value="(gp-live:[a-f0-9:-]+)"/)?.[1];
  const invite=parseLiveInvitation(invitation!,origin)!;
  const claimed=await request.post(pairPath+'/claim',{data:{room,key:paired.key}}).then(r=>r.json()) as {
   room:string;key:string;strategyKey:string;eventFilter:{room:string;subscription_key:string};
  };
  expect(claimed).toMatchObject({room,key:invite.key,eventFilter:{room,subscription_key:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  probe=watch(origin,room,invite.key);
  await expect.poll(()=>probe?.state()?.strategyWebhook).toBe('waiting');
  expect(probe.state()?.race.phase).toBe('lobby');
  expect(counts(await readCalls(request))).toEqual(callsBefore);
  const requestRpc=(method:string,params:object)=>request.post('/mcp',{data:{jsonrpc:'2.0',id:method,method,params}});
  const stream=await requestRpc('events/stream',{name:incoming,arguments:{room}});
  expect(stream.status()).toBe(403);
  const subscription=await requestRpc('events/subscribe',{
   name:incoming,arguments:claimed.eventFilter,
   delivery:{mode:'webhook',url:'https://connectors.api.openai.com'+endpoint,secret:'whsec_'+Buffer.alloc(32,7).toString('base64')},
  }).then(r=>r.json());
  expect(subscription.result.id).toMatch(/^sub_/);
  const received=()=>request.get(fixture+endpoint).then(r=>r.json());
  await expect.poll(()=>probe?.state()?.strategyWebhook).toBe('connected');
  probe.ws.send(JSON.stringify({type:'start',startKey:invite.key}));
  const sent=Date.now();
  probe.ws.send(JSON.stringify({type:'ping',sent}));
  await expect.poll(()=>probe?.messages.some(message=>message.type==='pong'&&message.sent===sent)).toBe(true);
  expect(probe.state()?.race).toMatchObject({phase:'lobby',tick:0,time:0});
  expect((await received()).events).toEqual([]);
  expect(counts(await readCalls(request))).toEqual(callsBefore);
  probe.ws.send(JSON.stringify({type:'start',startKey:claimed.strategyKey}));
  await expect.poll(async()=>(await received()).events.length,{timeout:15000}).toBeGreaterThan(0);
  const {events:[event]}=await received();
  expect(event.data).toMatchObject({room,team:'a',lap:1});
  const args={room,event_id:event.eventId};
  expect((await client.callTool({name:'get_grand_prix_strategy_event',arguments:args})).isError).toBeFalsy();
  const order={...args,action:'manage',radio:'Manage the tyres through this stint.'};
  expect((await client.callTool({name:'submit_grand_prix_radio',arguments:order})).isError).toBeFalsy();
  expect((await client.callTool({name:'submit_grand_prix_radio',arguments:order})).isError).toBe(true);
  const page=await context.newPage();
  await page.goto(host+'/?test-messages=1&invite='+encodeURIComponent(invitation!));
  const app=page.frameLocator('#app-frame').frameLocator('iframe');
  await expect(app.getByRole('region',{name:'ChatGPT radio'})).toContainText(order.radio);
  expect(await page.locator('body').getAttribute('data-strategy-message')).toBeNull();
  await expect.poll(async()=>(await readCalls(request)).jev).toBeGreaterThan(callsBefore.jev);
  expect((await readCalls(request)).engineer).toBe(callsBefore.engineer);
 }finally{
  if(ownerUrl)await request.post(ownerUrl,{headers:ownerHeaders,form:{confirm:'stop'}});
  probe?.ws.close();
  await client.close();
  await context.close();
 }
});

test('the simplified MCP race menu fits a narrow host and launches ChatGPT strategy with chosen options',async({page})=>{
 await page.setViewportSize({width:390,height:850});
 await page.goto(host+'/?test-messages=1');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const menu=app.getByRole('dialog',{name:'Race setup'});
 const accept=menu.getByRole('button',{name:'Set up race',exact:true});
 await expect(accept).toBeHidden();
 await expect(menu.locator('input[name="driver"][value="jev"]')).toBeHidden();
 await expect(menu.getByText(/Mock mode|Mock race/i)).toHaveCount(0);
 expect(await menu.evaluate(element=>getComputedStyle(element).position==='fixed'&&
  document.documentElement.scrollWidth===document.documentElement.clientWidth&&
  element.getBoundingClientRect().right<=document.documentElement.clientWidth)).toBe(true);
 // Defaults: Monza, 5 laps, Autopilot, Multiplayer unchecked
 await expect(menu.locator('input[name="circuit"][value="monza"]')).toBeChecked();
 await expect(menu.locator('input[name="laps"][value="5"]')).toBeChecked();
 await expect(menu.locator('input[name="driver"][value="autopilot"]')).toBeChecked();
 await expect(menu.locator('#mcp-multiplayer')).not.toBeChecked();
 // Select Las Vegas, 10 laps, Manual, Add Multiplayer -> Accept
 await menu.locator('input[name="circuit"][value="las-vegas"]').check();
 await menu.locator('input[name="laps"][value="10"]').check();
 await setupStep(app,'Driver');
 await expect(menu.getByRole('radio',{name:'Jev System 1'})).toBeVisible();
 await menu.locator('input[name="driver"][value="human"]').check();
 await setupStep(app,'Pit wall');
 await expect(menu.locator('#mcp-mode-pill')).toHaveText('Engineer not ready');
 await expect(accept).toBeEnabled();
 await menu.locator('#mcp-multiplayer').check();
 await accept.click();
 await expect(app.getByRole('button',{name:'Race menu',exact:true})).toHaveAttribute('aria-expanded','false');
 await expect(app.locator('#mcp-multiplayer-bar')).toHaveCount(0);
 await expect(app.locator('#drive-root')).toHaveAttribute('data-embedded','true');
 await expect(app.locator('#drive-mode-switcher [data-dmode="jev"]')).toBeHidden();
 await expect(app.locator('#race-event-log')).toBeVisible();
 await expect(app.locator('#mcp-status')).toContainText('ChatGPT strategy · Las Vegas · 10 laps · Manual');
 await expect(page.locator('body')).toHaveAttribute('data-strategy-context',/event_filter/);
 // Opening Race menu as a modal overlay must not push #app down
 const appTopClosed=await app.locator('#app').evaluate(el=>Math.round(el.getBoundingClientRect().top));
 await app.getByRole('button',{name:'Race menu',exact:true}).click();
 await expect(menu).toBeVisible();
 await expect(menu.locator('#mcp-guest-invite')).toHaveValue(/^gp-invite:/);
 const appTopOpen=await app.locator('#app').evaluate(el=>Math.round(el.getBoundingClientRect().top));
 expect(appTopOpen).toBe(appTopClosed);
 // Switch back via Race menu to Monza, 5 laps, Autopilot, solo
 await setupStep(app,'Circuit');
 await menu.locator('input[name="circuit"][value="monza"]').check();
 await menu.locator('input[name="laps"][value="5"]').check();
 await setupStep(app,'Driver');
 await menu.locator('input[name="driver"][value="autopilot"]').check();
 await setupStep(app,'Pit wall');
 await menu.locator('#mcp-multiplayer').uncheck();
 await accept.click();
 await expect(menu.locator('#mcp-rival-invite')).toBeHidden();
 await expect(app.locator('#mcp-status')).toContainText('ChatGPT strategy · Monza · 5 laps · Autopilot');
 await expect(app.locator('#race-phase')).toHaveText('LOBBY');
 await expect(app.getByRole('button',{name:'Start this race',exact:true})).toBeDisabled();
});

for(const driver of ['autopilot','human'] as const)test(`Worker MCP ${driver} starts with local strategy before ChatGPT subscribes`,async({page})=>{
 await page.goto(host+`/?test-messages=1&driver=${driver}`);
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const menu=app.getByRole('dialog',{name:'Race setup'});
 const body=app.locator('body');
 await setupStep(app,'Pit wall');
 await expect(menu.locator('#mcp-mode-pill')).toHaveText('Engineer not ready');
 await menu.getByRole('button',{name:'Set up race',exact:true}).click();
 const lobby=app.locator(driver==='human'?'#drive-lobby':'#waiting');
 await expect(lobby.getByRole('button',{name:'Start this race',exact:true})).toBeDisabled();
 const room=await body.getAttribute('data-room');
 await lobby.getByText('Connect ChatGPT',{exact:true}).click();
 const prompt=lobby.getByRole('textbox',{name:'Engineer subscription prompt'});
 await expect(prompt).toHaveValue(new RegExp(`grand_prix.strategy_required.*Team A.*${room}`));
 await prompt.evaluate(()=>{
  document.execCommand=command=>{
   if(command!=='copy'||!(document.activeElement instanceof HTMLInputElement))return false;
   document.body.dataset.copied=document.activeElement.value;
   return true;
  };
 });
 await lobby.getByRole('button',{name:'Copy prompt',exact:true}).click();
 await expect(body).toHaveAttribute('data-copied',await prompt.inputValue());
 await lobby.getByRole('button',{name:'Start without engineer',exact:true}).click();
 await expect(body).toHaveAttribute('data-phase','racing',{timeout:15_000});
 await expect.poll(()=>body.evaluate(()=> (window as Window&{__raceState?:RaceState}).__raceState)).toMatchObject({
  room,strategyWebhook:'waiting',paidCalls:0,
 });
 await expect.poll(()=>body.evaluate(()=> (window as Window&{__raceState?:RaceState}).__raceState?.engineerCalls.a??0)).toBeGreaterThan(0);

 if(driver==='autopilot'){
  await app.getByRole('button',{name:'Race menu',exact:true}).click();
  await app.getByRole('button',{name:'Invite a rival',exact:true}).click();
  await menu.getByRole('checkbox',{name:'Invite a rival (Team B)'}).check();
  await expect(menu.locator('#mcp-guest-invite')).toHaveValue(/^gp-invite:/);
 }
});

test('setting up the race keeps an active ChatGPT subscription without resetting the room',async({page,request})=>{
 const incoming='grand_prix.strategy_required';
 const endpoint='/webhook/mcp-events/'+crypto.randomUUID();
 const callback='https://connectors.api.openai.com'+endpoint;
 const secret='whsec_'+Buffer.alloc(32,7).toString('base64');
 const rpc=(method:string,params:object)=>request.post('/mcp',{
  headers:{Accept:'application/json, text/event-stream'},
  data:{jsonrpc:'2.0',id:method,method,params},
 }).then(r=>r.json());
 await page.goto(host+'/?test-messages=1');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const menu=app.getByRole('dialog',{name:'Race setup'});
 await expect(menu).toBeVisible();
 await expect(page.locator('body')).toHaveAttribute('data-initial-event-filter',/subscription_key/);
 const initialFilter=JSON.parse((await page.locator('body').getAttribute('data-initial-event-filter'))!) as {room:string;subscription_key:string};
 await expect(app.locator('body')).toHaveAttribute('data-room',initialFilter.room);

 // ChatGPT subscribes while the Race menu is open.
 const subscribed=await rpc('events/subscribe',{
  name:incoming,arguments:initialFilter,delivery:{mode:'webhook',url:callback,secret},
 });
 expect(subscribed.error).toBeUndefined();
 await expect(menu.locator('#mcp-mode-pill')).toHaveText('ChatGPT race engineer ready');

 // Change circuit, laps, and enable multiplayer, then click Accept: must keep the same room and subscription.
 await menu.locator('input[name="circuit"][value="las-vegas"]').check();
 await menu.locator('input[name="laps"][value="10"]').check();
 await setupStep(app,'Pit wall');
 await menu.locator('#mcp-multiplayer').check();
 await menu.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.getByRole('button',{name:'Race menu',exact:true})).toHaveAttribute('aria-expanded','false');
 await expect(app.locator('body')).toHaveAttribute('data-room',initialFilter.room);
 await expect(app.locator('body')).toHaveAttribute('data-circuit','las-vegas');
 await expect(app.locator('#mcp-status')).toContainText('ChatGPT strategy · Las Vegas · 10 laps · Autopilot');
 await expect(app.locator('#waiting > [role=status]')).not.toContainText('Waiting for ChatGPT to subscribe');
 await expect(app.getByRole('button',{name:'Start this race',exact:true})).toBeEnabled();

 // Switch to Manual driving with multiplayer via Race menu: still the same room and subscription.
 await app.getByRole('button',{name:'Race menu',exact:true}).click();
 await expect(menu.locator('#mcp-mode-pill')).toHaveText('ChatGPT race engineer ready');
 await setupStep(app,'Driver');
 await menu.locator('input[name="driver"][value="human"]').check();
 await setupStep(app,'Pit wall');
 await menu.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.locator('body')).toHaveAttribute('data-room',initialFilter.room);
 await expect(app.locator('#drive-start-btn')).toBeEnabled();
 await expect(app.locator('#drive-start-btn')).not.toContainText('Waiting for ChatGPT to subscribe');

 // Switch back to Monza, 5 laps, Autopilot, solo and click Accept: keeps subscription, auto-starts, and delivers telemetry.
 await app.getByRole('button',{name:'Race menu',exact:true}).click();
 await expect(menu.locator('#mcp-mode-pill')).toHaveText('ChatGPT race engineer ready');
 await setupStep(app,'Circuit');
 await menu.locator('input[name="circuit"][value="monza"]').check();
 await menu.locator('input[name="laps"][value="5"]').check();
 await setupStep(app,'Driver');
 await menu.locator('input[name="driver"][value="autopilot"]').check();
 await setupStep(app,'Pit wall');
 await menu.locator('#mcp-multiplayer').uncheck();
 await menu.getByRole('button',{name:'Set up race',exact:true}).click();
 await expect(app.locator('body')).toHaveAttribute('data-room',initialFilter.room);
 await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:20_000});
 const received=()=>request.get(fixture+endpoint).then(r=>r.json());
 await expect.poll(async()=>(await received()).events.length,{timeout:15_000}).toBeGreaterThan(0);
 const {events:[event]}=await received();
 expect(event.data).toMatchObject({room:initialFilter.room,team:'a',lap:1});

 // A running race exposes only actions that apply to the live feed.
 await app.getByRole('button',{name:'Race menu',exact:true}).click();
 const running=app.getByRole('dialog',{name:'Race menu'});
 await expect(running).toBeVisible();
 await expect(menu).toBeHidden();
 await expect(running.getByRole('button',{name:'Invite a rival'})).toBeVisible();
 const stopRace=running.getByRole('button',{name:'Stop race',exact:true});
 await expect(stopRace).toBeEnabled();
 await stopRace.click();
 await expect(app.locator('#mcp-status')).toContainText('stopped');
 await expect(stopRace).toBeHidden();
 await running.getByRole('button',{name:'Close race menu'}).click();
 await app.getByRole('button',{name:'Race menu',exact:true}).click();
 await expect(menu.getByRole('button',{name:'Set up race',exact:true})).toBeEnabled();

});

test('multiplayer Team B joins with their own ChatGPT strategist and solo browser play still works',async({browser,request,baseURL})=>{
 const context=await browser.newContext();
 try{
  const hostA=await context.newPage();
  await hostA.goto(host+'/?test-messages=1');
  const appA=hostA.frameLocator('#app-frame').frameLocator('iframe');
  await setupStep(appA,'Pit wall');
  await appA.locator('#mcp-multiplayer').check();
  const panel=appA.locator('#mcp-menu #mcp-rival-invite');
  await expect(panel).toBeVisible();
  await expect(panel.locator('#mcp-multiplayer-status')).toHaveText('Waiting for Team B');
  const teamBInvite=await panel.locator('#mcp-guest-invite').inputValue();
  expect(teamBInvite).toMatch(/^gp-invite:/);
  const prompt=panel.getByRole('textbox',{name:'Team B ChatGPT prompt'});
  await expect(prompt).toHaveValue(`Join this MCP Grand Prix race as Team B with invite ${teamBInvite}`);
  await prompt.evaluate(()=>{
   document.execCommand=command=>{
    if(command!=='copy'||!(document.activeElement instanceof HTMLInputElement))return false;
    document.body.dataset.copied=document.activeElement.value;
    return true;
   };
  });
  await panel.getByRole('button',{name:'Copy prompt',exact:true}).click();
  await expect(appA.locator('body')).toHaveAttribute('data-copied',await prompt.inputValue());
  await appA.getByRole('button',{name:'Set up race',exact:true}).click();
  await appA.getByRole('button',{name:'Race menu',exact:true}).click();
  await expect(panel.locator('#mcp-guest-invite')).toHaveValue(teamBInvite);

  const hostB=await context.newPage();
  await hostB.goto(host+'/?test-messages=1');
  const appB=hostB.frameLocator('#app-frame').frameLocator('iframe');
  await setupStep(appB,'Pit wall');
  await appB.locator('#mcp-join-panel summary').click();
  await appB.locator('#mcp-join').fill(teamBInvite);
  await appB.getByRole('button',{name:'Join Team B',exact:true}).click();
  await expect(appB.locator('#mcp-status')).toContainText('Team B (Mercedes)');
  await expect(hostB.locator('body')).toHaveAttribute('data-strategy-context',/event_filter/);
  const roomA=await appA.locator('body').getAttribute('data-room');
  await expect(appB.locator('body')).toHaveAttribute('data-room',roomA!);
  await expect(panel.locator('#mcp-multiplayer-status')).toHaveText('Team B joined');

  const web=await context.newPage();
  await web.goto(baseURL+'/?solo&view=telemetry&circuit=las-vegas');
  await expect(web.locator('body')).toHaveAttribute('data-circuit','las-vegas');
  await expect(web.locator('#race-phase')).toHaveText('LOBBY');
  await web.getByRole('button',{name:'Start this race',exact:true}).click();
  await expect(web.locator('#race-phase')).toHaveText('GREEN FLAG');
  const browserRoom=new URL(web.url()).searchParams.get('room');
  expect(browserRoom).not.toBe(roomA);
  const result=await request.get('/api/rooms/'+browserRoom+'/status').then(r=>r.json()) as RaceState;
  expect(result.solo).toBe(true);
  expect(result.race.field).toHaveLength(20);
  expect(result.paidCalls).toBe(0);
 }finally{await context.close();}
});

test('native MCP Events verifies the subscription, starts a race and delivers signed telemetry for radio',async({baseURL,request,page})=>{
 const origin=baseURL!,client=await mcp(origin),before=counts(await readCalls(request));
 const incoming='grand_prix.strategy_required';
 const endpoint='/webhook/mcp-events/'+crypto.randomUUID();
 const callback='https://connectors.api.openai.com'+endpoint;
 const secret='whsec_'+Buffer.alloc(32,7).toString('base64');
 const rpc=(method:string,params:object={})=>request.post('/mcp',{
  headers:{Accept:'application/json, text/event-stream'},
  data:{jsonrpc:'2.0',id:method,method,params},
 }).then(r=>r.json());
 const delivery={mode:'webhook',url:callback,secret};
 let filter:object|undefined,probe:ReturnType<typeof watch>|undefined,stop:{room:string;key:string}|undefined;
 try{
  const init=await rpc('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'Work test',version:'1'}});
  expect(init.result.capabilities.events).toEqual({});
  const protocol='2026-07-28';
  const modern=await request.post('/mcp',{
   headers:{Accept:'application/json','Mcp-Protocol-Version':protocol,'Mcp-Method':'server/discover'},
   data:{jsonrpc:'2.0',id:'discover',method:'server/discover',params:{_meta:{
    'io.modelcontextprotocol/protocolVersion':protocol,'io.modelcontextprotocol/clientCapabilities':{},
   }}},
  }).then(r=>r.json());
  expect(modern.result.capabilities.events).toEqual({});
  const catalog=await rpc('events/list');
  expect(catalog.result.events[0]).toMatchObject({
   name:incoming,delivery:['webhook'],inputSchema:{required:['room','subscription_key']},
  });
  const race=await client.callTool({name:'open_grand_prix',arguments:{circuit:'monza',multiplayer:true}});
  expect(race.structuredContent).toMatchObject({strategist:'chatgpt',solo:true,strategy_team:'Ferrari',event:incoming,delivery:'webhook'});
  const invite=race._meta?.liveInvitation as {room:string;key:string};
  stop={room:invite.room,key:race._meta!.strategyKey as string};
  filter=(race.structuredContent as {event_filter:object}).event_filter;
  const subscription={name:incoming,arguments:filter,delivery};
  probe=watch(origin,invite.room,invite.key);
  await expect.poll(()=>probe?.state()?.strategyWebhook).toBe('waiting');
  expect(probe.state()?.race.phase).toBe('lobby');
  expect((await rpc('events/subscribe',{...subscription,arguments:{room:invite.room,subscription_key:invite.key}})).error.code).toBe(-32024);
  expect((await rpc('events/subscribe',{...subscription,delivery:{...delivery,url:'https://other.example'+endpoint}})).error.code).toBe(-32602);
  probe.ws.send(JSON.stringify({type:'start',startKey:race._meta?.strategyKey}));
  probe.ws.send(JSON.stringify({type:'start',startKey:invite.key,withoutEngineer:true}));
  expect((await rpc('events/subscribe',{...subscription,delivery:{...delivery,url:callback+'-reject'}})).error.code).toBe(-32015);
  expect(probe.state()?.race.phase).toBe('lobby');
  const subscribed=await rpc('events/subscribe',subscription);
  expect(subscribed.error).toBeUndefined();
  const {result}=subscribed;
  expect(result).toMatchObject({id:expect.stringMatching(/^sub_/),refreshBefore:expect.any(String),cursor:null,truncated:false});
  const refresh=await rpc('events/subscribe',subscription);
  expect(refresh.result.id).toBe(result.id);
  const received=()=>request.get(fixture+endpoint).then(r=>r.json());
  expect((await received()).verifications).toBe(1);
  await expect.poll(()=>probe?.state()?.strategyWebhook).toBe('connected');
  expect(probe.state()?.race).toMatchObject({phase:'lobby',tick:0,time:0});
  expect((await received()).events).toEqual([]);
  const spectator=new URL(liveSpectatorURL(origin,invite));
  spectator.searchParams.set('view','telemetry');
  await page.goto(spectator.href);
  const log=page.locator('#race-event-log');
  await expect(log.getByText('No events yet',{exact:true})).toBeVisible();
  await expect(page.locator('body')).toHaveAttribute('data-phase','lobby');
  probe.ws.send(JSON.stringify({type:'start',startKey:race._meta?.strategyKey}));
  await expect.poll(async()=>(await received()).events.length,{timeout:15_000}).toBeGreaterThan(0);
  await expect(log.getByText('Opening strategy',{exact:true}).first()).toBeVisible();
  const {events:[event]}=await received();
  expect(event).toMatchObject({name:incoming,cursor:null,data:{room:invite.room,team:'a',lap:1,event_id:expect.any(String)}});
  expect(event.eventId).toBe(event.data.event_id);
  const args={room:invite.room,event_id:event.eventId};
  const telemetry=await client.callTool({name:'get_grand_prix_strategy_event',arguments:args});
  expect(telemetry.structuredContent).toMatchObject({observation:{lapsRemaining:5,tyres:expect.any(Object)}});
  const order={...args,action:'manage',radio:'Manage the tyres on the opening stint.'};
  expect((await client.callTool({name:'submit_grand_prix_radio',arguments:order})).isError).toBeFalsy();
  expect((await client.callTool({name:'submit_grand_prix_radio',arguments:order})).isError).toBe(true);
  await expect.poll(()=>probe?.state()?.race.radio.some(r=>r.strategist==='chatgpt'&&r.text===order.radio)).toBe(true);
  const pinned=page.getByRole('region',{name:'ChatGPT radio'});
  const caption=pinned.getByText(`"${order.radio}"`,{exact:true});
  await expect(caption).toBeVisible();
  await expect.poll(()=>probe?.state()?.latestChatRadio?.a?.reply?.team).toBe('a');
  await expect(log.locator('ol')).toBeVisible();
  await expect(log.getByRole('button',{name:'Driver',exact:true})).toHaveCount(0);
  await expect(log.locator('li[data-kind="driver"]')).toHaveCount(0);
  await log.getByRole('button',{name:'Strategist',exact:true}).click();
  const telemetryRow=log.locator('li').filter({hasText:'Strategy requested'}).filter({hasText:'Opening strategy'});
  await telemetryRow.locator('summary').click();
  await expect(telemetryRow.locator('pre')).toContainText('"lapsRemaining": 5');
  await expect(telemetryRow.locator('pre')).toContainText('"projectedFuelKg"');
  await expect(log).toContainText('Telemetry read');
  await expect(log).toContainText('Event delivered');
  await expect(log).not.toContainText(event.eventId);
  await log.getByRole('button',{name:'Radio',exact:true}).click();
  await expect(log.getByText(order.radio,{exact:true})).toBeVisible();
  await expect(log.getByText(/JEV radio/)).toHaveCount(0);
  await page.reload();
  await expect(caption).toBeVisible();
  await expect(pinned.locator('.radio-transcript')).toHaveCount(1);
  await expect(log.locator('ol')).toBeVisible();
  await log.getByRole('button',{name:'Radio',exact:true}).click();
  await expect(log.getByText(order.radio,{exact:true})).toBeVisible();
  await expect(log.getByText(/JEV radio/)).toHaveCount(0);
  await expect(page.getByRole('group',{name:'Race control'})).toBeHidden();
  const hazard=(value:object)=>probe!.ws.send(JSON.stringify({type:'race-control',hazard:value}));
  const conditions=page.locator('#race-conditions');
  const incident=async(reason:string)=>{
   const find=async()=>(await received()).events.find(({data}:{data:{reasons:string[]}})=>data.reasons.includes(reason));
   await expect.poll(find).toBeTruthy();
   return find();
  };
  hazard({kind:'yellow',active:true});
  const yellow=await incident('Full-course yellow');
  expect(yellow.data.summary).toMatchObject({flag:'yellow',speedLimitKph:160});
  await expect(page.locator('#race-phase')).toHaveText('YELLOW FLAGS');
  hazard({kind:'yellow',active:false});
  expect((await incident('Yellow flags cleared')).data.summary.flag).toBe('green');
  hazard({kind:'safety-car',when:'now'});
  const safety=await incident('Safety car deployed');
  expect(safety.data.summary).toMatchObject({flag:'safety-car',speedLimitKph:145});
  const safetyRadio='Safety car out. Slow down and hold position.';
  expect((await client.callTool({name:'submit_grand_prix_radio',arguments:{room:invite.room,event_id:safety.eventId,action:'manage',radio:safetyRadio}})).isError).toBeFalsy();
  await expect(pinned.getByText(`"${safetyRadio}"`,{exact:true})).toBeVisible();
  await expect(page.locator('#map-safety-car')).toHaveAttribute('visibility','visible');
  hazard({kind:'safety-car',when:'next-lap'});
  expect((await incident('Safety car scheduled for lap 2')).data.summary.safetyCarScheduledLap).toBe(2);
  await expect(conditions).toContainText('Safety car scheduled for lap 2');
  hazard({kind:'safety-car-in'});
  const returning=await incident('Safety car in at start of lap 2');
  expect(returning.data.summary).toMatchObject({flag:'safety-car',safetyCarInLap:2,safetyCarScheduledLap:null});
  await expect(conditions).toContainText('Safety car in at start of lap 2');
  await expect(page.locator('#map-safety-car')).toHaveAttribute('visibility','visible');
  for(const level of ['Light','Moderate','Heavy']){
   hazard({kind:'rain',level:level.toLowerCase()});
   const weather=await incident(`${level} rain started`);
   expect(weather.data.summary).toMatchObject({rain:level.toLowerCase()});
   expect(weather.data.summary.wetGripByCompound).toBeDefined();
   await expect(conditions).toContainText(`${level} rain`);
  }
  const heavy=await incident('Heavy rain started');
  const weatherArgs={room:invite.room,event_id:heavy.eventId};
  const wetTelemetry=await client.callTool({name:'get_grand_prix_strategy_event',arguments:weatherArgs});
  expect(wetTelemetry.structuredContent).toMatchObject({observation:{raceControl:{flag:'safety-car'},weather:{outlook:'heavy'}}});
  const wetRadio='Box for full wets. Stay in the safety car queue until pit entry.';
  expect((await client.callTool({name:'submit_grand_prix_radio',arguments:{...weatherArgs,action:'box',tyre:'wet',radio:wetRadio}})).isError).toBeFalsy();
  await expect(pinned.getByText(`"${wetRadio}"`,{exact:true})).toBeVisible();
  await expect.poll(()=>probe?.state()?.race.cars.a.instruction).toMatchObject({box:true,tyre:'wet'});
  spectator.searchParams.delete('view');
  spectator.searchParams.set('camera','helicopter');
  await page.goto(spectator.href);
  await expect(page.locator('.minimap svg')).toBeVisible();
  await expect(page.locator('canvas[aria-label="Live 3D Monza circuit"]')).toBeVisible({timeout:25_000});
  await expect.poll(()=>page.evaluate(()=>(window as Window&{__renderStats?:{safetyCarOnTrack:boolean}}).__renderStats?.safetyCarOnTrack)).toBe(true);
  await expect(page.locator('#viewport')).toHaveAttribute('data-rain','heavy');
  const joined=await client.callTool({name:'open_grand_prix',arguments:{invite:race._meta?.guestInvitation}});
  expect(joined.structuredContent).toMatchObject({room:invite.room,player:'b',strategy_team:'Mercedes'});
  const guestFilter=(joined.structuredContent as {event_filter:object}).event_filter;
  const guestEndpoint=endpoint+'-mercedes',guestURL='https://connectors.api.openai.com'+guestEndpoint;
  const guestSubscription={name:incoming,arguments:guestFilter,delivery:{...delivery,url:guestURL}};
  const guestSubscribed=await rpc('events/subscribe',guestSubscription);
  expect(guestSubscribed.result.id).not.toBe(result.id);
  const guestReceived=()=>request.get(fixture+guestEndpoint).then(r=>r.json());
  await expect.poll(async()=>(await guestReceived()).events.length).toBeGreaterThan(0);
  const {events:[guestEvent]}=await guestReceived();
  expect(guestEvent.data).toMatchObject({room:invite.room,team:'b'});
  expect((await received()).events.every((event:{data:{team:string}})=>event.data.team==='a')).toBe(true);
  expect((await rpc('events/unsubscribe',{name:incoming,arguments:guestFilter,delivery:{url:guestURL}})).result).toEqual({});
  await expect.poll(()=>probe?.state()?.guestChatStrategy).toBeUndefined();
  expect((await rpc('events/unsubscribe',{name:incoming,arguments:filter,delivery:{url:callback}})).result).toEqual({});
  await expect.poll(()=>probe?.state()?.strategyWebhook).toBe('waiting');
  expect(probe?.state()?.paidCalls).toBe(0);
  expect(counts(await readCalls(request))).toEqual(before);
 }finally{
  if(stop)await stopStrategy(request,stop);
  probe?.ws.close();
  await client.close();
 }
});

test('standalone Drive uses a seat-authorized key and makes decisions without MCP',async({page,request,baseURL})=>{
 const created=await request.post('/api/rooms?drive&laps=5&circuit=silverstone',{headers:{Origin:baseURL!}});
 expect(created.ok()).toBe(true);
 const links=await created.json();
 const seat=new URL(links.a);
 seat.searchParams.set('drive','');
 const token=new URLSearchParams(seat.hash.slice(1)).get('token');
 const endpoint=`/api/rooms/${links.room}/driver-key`;
 const settings={team:'a',engine:'luna',apiKey:'fixture-only',controlStyle:'step-locked'};
 expect((await request.post(endpoint,{data:settings})).status()).toBe(403);
 expect((await request.post(endpoint,{headers:{Authorization:`Bearer ${token}`},data:{...settings,team:'b'}})).status()).toBe(403);
 const before=await readCalls(request);
 await page.goto(seat.href);
 const next=page.getByRole('button',{name:'Next',exact:true});
 await next.click();
 await page.getByRole('button',{name:'Luna',exact:true}).click();
 await page.locator('#lobby-driver-key').fill(settings.apiKey);
 await page.getByRole('combobox',{name:'Driving mode'}).selectOption(settings.controlStyle);
 await next.click();
 await page.locator('#drive-start-btn').click();
 await expect(page.locator('#drive-lobby')).toBeHidden();
 await expect(page.locator('#race-event-log')).toHaveCount(0);
 await expect.poll(async()=>(await readCalls(request)).luna,{timeout:15000}).toBeGreaterThan(before.luna);
 const status=async()=>await request.get(`/api/rooms/${links.room}/status`).then(r=>r.json()) as RaceState;
 await expect.poll(async()=>(await status()).decisions.a?.source).toBe('luna');
 const state=await status();
 expect(state.race).toMatchObject({laps:5,circuit:'silverstone'});
 expect(state.aiControlStyle?.a).toBe('step-locked');
 expect(JSON.stringify(state)).not.toContain(settings.apiKey);
 expect((await request.post(endpoint,{headers:{Authorization:`Bearer ${token}`},data:settings})).status()).toBe(409);
});
