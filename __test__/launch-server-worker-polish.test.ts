import {readFileSync} from 'node:fs';
import {ReplayBenchmark} from '../server/replay-benchmark';
import type {ReplayTiming} from '../src/race/replay';
import {PassThrough} from 'node:stream';
import type {IncomingMessage} from 'node:http';
import {afterEach,expect,it,vi} from 'vitest';
import {BodyTooLarge,readNodeJson} from '../server/http-body';
import {RaceRoom} from '../server/race-room';
import {SOCKET_HEARTBEAT_CLOSE_CODE,SOCKET_HEARTBEAT_MS,SOCKET_JOIN_TIMEOUT_MS} from '../server/room-protocol';
import {StrategyEvents} from '../server/strategy-events';
import {connect,RECONNECT_BASE_MS} from '../src/race/network';
import {observeStrategy} from '../src/race/strategy-observation';
import type {HostedRoom,ServerMessage} from '../src/race/types';
import {readSmallBody} from '../worker/http';
import {sepCallbackTransport} from '../worker/sep-webhook';
import {postStrategyEvent,verifyStrategyWebhook,type StrategyWebhook} from '../worker/strategy-webhook';

vi.mock('cloudflare:workers',()=>({
 DurableObject:class {
  constructor(protected ctx:unknown,protected env:unknown){}
 },
}));

afterEach(()=>{
 vi.useRealTimers();
 vi.unstubAllGlobals();
});

const origin='https://race.example.test';
const makeRoom=()=>new RaceRoom(crypto.randomUUID(),origin,{JEV_MOCK:'1'},1);
const workerPath='../worker/'+'index';
const {createWorker,GameRoom}=await import(/* @vite-ignore */ workerPath) as {
 createWorker:()=>{fetch:(request:Request,env:unknown,ctx:unknown)=>Promise<Response>};
 GameRoom:new(ctx:unknown,env:unknown)=>{fetch:(request:Request)=>Promise<Response>;alarm:()=>Promise<void>};
};
const connRoom=(room:string):HostedRoom=>({room,origin,token:'',links:null});

it('bounds chunked request bodies by bytes and lets Node return a 413 before closing',async()=>{
 const input=Object.assign(new PassThrough(),{headers:{}});
 const pending=readNodeJson(input as unknown as IncomingMessage,8);
 input.write('12345');
 input.write('67890');
 await expect(pending).rejects.toBeInstanceOf(BodyTooLarge);
 expect(input.destroyed).toBe(false);
 input.end();

 const stream=new ReadableStream<Uint8Array>({
  start(controller){
   controller.enqueue(new TextEncoder().encode('🔥🔥🔥'));
   controller.close();
  },
 });
 expect(await readSmallBody(new Response(stream),10)).toBeNull();
});

it('rejects invalid MCP requests before dispatching and hides backend errors from tool results',async()=>{
 const stub={fetch:vi.fn(async()=>{throw new Error('private upstream details');})};
 const env={
  ROOMS:{idFromName:(id:string)=>id,get:()=>stub},
  ROOM_CREATION:{limit:async()=>({success:true})},
 };
 const worker=createWorker();
 const send=(body:string)=>worker.fetch(new Request(origin+'/mcp',{
  method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body,
 }),env,{});
 const large=await send('a'.repeat(1024*1024+1));
 expect(large.status).toBe(413);
 expect(stub.fetch).not.toHaveBeenCalled();
 const obsolete=await send(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{
  name:'open_grand_prix',arguments:{autoplay:true,solo:true,player:'a',matchup:'jev-vs-jev',chat_strategy:true},
 }}));
 expect(await obsolete.json()).toMatchObject({result:{isError:true}});
 expect(stub.fetch).not.toHaveBeenCalled();
 const reply=await send(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{
  name:'open_grand_prix',arguments:{},
 }}));
 const body=await reply.text();
 expect(body).toContain('Unable to open a strategy seat.');
 expect(body).not.toContain('private upstream details');
});

it('rejects event methods and rate-limits room creation on the public MCP Apps route',async()=>{
 const limit=vi.fn(async()=>({success:false}));
 const getRoom=vi.fn();
 const worker=createWorker();
 const send=async(method:string,params?:object)=>{
  const response=await worker.fetch(new Request(origin+'/mcp/app',{
   method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream','CF-Connecting-IP':'203.0.113.20'},
   body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
  }),{ROOMS:{get:getRoom},MCP_ROOM_CREATION:{limit}},{});
  return response.json();
 };
 for(const method of ['list','subscribe','unsubscribe','poll','stream']){
  expect(await send('events/'+method)).toMatchObject({error:{code:-32601}});
 }
 expect(limit).not.toHaveBeenCalled();
 expect(await send('tools/call',{name:'open_grand_prix',arguments:{}})).toMatchObject({
  result:{isError:true,content:[{text:'Room creation limit reached. Try again shortly.'}]},
 });
 expect(limit).toHaveBeenCalledExactlyOnceWith({key:'203.0.113.20'});
 expect(getRoom).not.toHaveBeenCalled();
});

it('keeps the previous seat from steering after a live driver reconnects',async()=>{
 const room=makeRoom();
 room.live='running';
 room.strategyPractice=true;
 room.viewerKey='viewer';
 room.strategyDriverKeys={a:'seat'};
 const disconnect=vi.fn();
 const old=room.add(()=>{},disconnect),next=room.add(()=>{});
 await room.message(old,{type:'join',team:'a',token:'seat'});
 await room.message(next,{type:'join',team:'a',token:'seat'});
 expect(next.team).toBe('a');
 expect(disconnect).toHaveBeenCalledOnce();
 await room.message(old,{type:'driver-mode',mode:'human'});
 expect(room.driverMode.a).toBe('jev');
 room.dispose();
});

it('releases the engineer and ignores malformed or stale peer messages',async()=>{
 const room=makeRoom();
 const messages:ServerMessage[]=[];
 const engineer=room.add(message=>messages.push(message));
 await room.message(engineer,null);
 await room.message(engineer,{type:'join',team:'constructor',token:room.tokens.owner});
 expect(messages).toEqual([
  {type:'error',message:'Invalid message'},
  {type:'error',message:'Invalid message'},
 ]);
 await room.message(engineer,{type:'join',team:'a',token:room.tokens.a,role:'engineer'});
 expect(room.engineerMode.a).toBe('joined');
 room.remove(engineer);
 await room.message(engineer,{type:'engineer-mode',mode:'joined'});
 expect(room.engineerMode.a).toBe('mock');
 expect(room.engineerConnected().a).toBe(false);
});

it('lets the browser claim a released Team B while the widget retains Team A',()=>{
 const room=makeRoom();
 try{
  const a=room.add(()=>{}),b=room.add(()=>{}),messages:ServerMessage[]=[];
  room.join(a,'a',room.tokens.a);
  room.join(b,'b',room.tokens.b);
  expect(room.connected()).toEqual({a:true,b:true});
  room.remove(b);
  expect(room.connected()).toEqual({a:true,b:false});
  const browser=room.add(message=>messages.push(message));
  room.join(browser,'b',room.tokens.b);
  expect(messages[0]).toMatchObject({type:'joined',team:'b'});
  expect(room.connected()).toEqual({a:true,b:true});
 }finally{room.dispose();}
});

it('keeps driver decision acknowledgements scoped to the current seat and race',async()=>{
 const room=makeRoom(),owner=room.add(()=>{}),old=room.add(()=>{});
 room.join(owner,null,room.tokens.owner);
 room.join(old,'a',room.tokens.a);
 room.race.phase='racing';
 await room.message(old,{type:'decide'});
 const oldSequence=room.decisions.a!.sequence;
 room.remove(old);
 const replacement=room.add(()=>{});
 room.join(replacement,'a',room.tokens.a);
 await room.message(replacement,{type:'intent',sequence:oldSequence});
 expect(room.intents.a).toBe(0);
 await room.message(replacement,{type:'decide'});
 const nextSequence=room.decisions.a!.sequence;
 expect(nextSequence).toBeGreaterThan(oldSequence);
 await room.message(replacement,{type:'intent',sequence:nextSequence});
 expect(room.intents.a).toBe(1);
 await room.message(owner,{type:'reset'});
 expect(room.decisions.a).toBeNull();
 expect(room.intents.a).toBe(0);
});

it('keeps a failed strategy listener from interrupting other subscriptions',()=>{
 const room=makeRoom();
 const events=new StrategyEvents();
 const deliver=vi.fn();
 events.subscribe(()=>{throw new Error('listener failure');});
 events.subscribe(deliver);
 const event=events.offer(room.id,{lap:0,change:'weather',revision:1},['Rain'],observeStrategy(room.race,'a'));
 expect(deliver).toHaveBeenCalledWith(expect.objectContaining({event_id:event.event_id}),event.issuedAt);
});

function durableFixture(){
 const values=new Map<string,unknown>(),sockets:WebSocket[]=[],tasks:Promise<unknown>[]=[];
 const autoPings=new Map<WebSocket,Date>();
 const setAlarm=vi.fn(async(_deadline:number)=>{});
 let restoration:Promise<unknown>;
 const ctx={
  storage:{
   async get(key:string){return values.get(key);},
   async put(key:string,value:unknown){values.set(key,structuredClone(value));},
   async delete(key:string){values.delete(key);},
   async deleteAlarm(){},
   async deleteAll(){values.clear();},
   setAlarm,
  },
  getWebSockets:()=>sockets,
  getWebSocketAutoResponseTimestamp:(ws:WebSocket)=>autoPings.get(ws)??null,
  blockConcurrencyWhile:(restore:()=>Promise<unknown>)=>restoration=restore(),
  waitUntil:(task:Promise<unknown>)=>{tasks.push(task);},
 };
 return {
  setAlarm,autoPings,tasks,values,
  async open(){
   const room=new GameRoom(ctx,{});
   await restoration;
   return room;
  },
  restoreSocket(attachment:object){
   const close=vi.fn();
   const ws={readyState:1,send:vi.fn(),close,deserializeAttachment:()=>attachment} as unknown as WebSocket;
   sockets.push(ws);
   return {ws,close};
  },
 };
}

it('restores a pending pairing after eviction and compares its original challenge',async()=>{
 const fixture=durableFixture();
 const first=await fixture.open(),room=crypto.randomUUID(),challenge='a'.repeat(64);
 const pair=new Request(origin+'/internal-pair?room='+room,{method:'POST',body:JSON.stringify({challenge,chat:true})});
 expect((await first.fetch(pair)).status).toBe(200);
 expect(fixture.setAlarm).toHaveBeenCalledOnce();
 const restored=await fixture.open();
 const read=await restored.fetch(new Request(origin+'/internal-live'));
 expect(await read.json()).toEqual({challenge,chat:true});
 const wrong=await restored.fetch(new Request(origin+'/internal-claim',{method:'POST',body:'b'.repeat(64)}));
 expect(wrong.status).toBe(410);
});

it('sweeps hibernated zombie sockets while retaining a viewer with an automatic pong',async()=>{
 const fixture=durableFixture();
 const first=await fixture.open(),room=crypto.randomUUID();
 const created=await first.fetch(new Request(origin+'/internal-create?room='+room+'&matchup=jev-vs-jev&circuit=monza',{method:'POST'}));
 expect(created.status).toBe(200);
 const oldTime=Date.now()-SOCKET_HEARTBEAT_MS-1000;
 const attached={team:null,owner:false,joined:true,lastSeen:oldTime};
 const stale=fixture.restoreSocket(attached),alive=fixture.restoreSocket(attached);
 const unjoined=fixture.restoreSocket({team:null,owner:false,joined:false,connectedAt:Date.now()-SOCKET_JOIN_TIMEOUT_MS-1});
 fixture.autoPings.set(alive.ws,new Date());
 const resumed=await fixture.open();
 await resumed.alarm();
 expect(stale.close).toHaveBeenCalledWith(SOCKET_HEARTBEAT_CLOSE_CODE,'Heartbeat lost');
 expect(unjoined.close).toHaveBeenCalledWith(SOCKET_HEARTBEAT_CLOSE_CODE,'Heartbeat lost');
 expect(alive.close).not.toHaveBeenCalled();
});

it('drops volatile AI keys when the guest changes engines',()=>{
 const room=makeRoom();
 room.live='running';
 room.strategyPractice=true;
 room.setCustomDriver('b',{engine:'jev',apiKey:'private-fixture-key'});
 room.setStrategyDriverMode('b','luna');
 expect(room.hasCustomDriver('b')).toBe(false);
 expect(room.state().players.b).toMatchObject({engine:'luna',mock:true});
 expect(JSON.stringify(room.state())).not.toContain('private-fixture-key');
});

class FakeSocket {
 static CONNECTING=0;
 static OPEN=1;
 static instances:FakeSocket[]=[];
 readyState=FakeSocket.CONNECTING;
 send=vi.fn();
 onopen?:()=>void;
 onclose?:(ev:{code:number;reason:string})=>void;
 onmessage?:(ev:{data:string})=>void;
 constructor(){FakeSocket.instances.push(this);}
 open(){this.readyState=FakeSocket.OPEN;this.onopen?.();}
 close(code=1000,reason=''){this.readyState=3;this.onclose?.({code,reason});}
 receive(message:unknown){this.onmessage?.({data:JSON.stringify(message)});}
}

it('reconnects after a heartbeat loss and shares concurrent audio claims',async()=>{
 vi.useFakeTimers();
 FakeSocket.instances=[];
 vi.stubGlobal('WebSocket',FakeSocket);
 const connection=connect(null,connRoom(crypto.randomUUID()));
 const first=FakeSocket.instances[0];
 first.open();
 first.receive({type:'joined',team:null,canReset:false});
 const claim=connection.claimAudio();
 expect(connection.claimAudio()).toBe(claim);
 expect(first.send.mock.calls.filter(([raw])=>JSON.parse(raw).type==='audio')).toHaveLength(1);
 first.close(SOCKET_HEARTBEAT_CLOSE_CODE,'Heartbeat lost');
 await expect(claim).resolves.toBe(false);
 vi.advanceTimersByTime(RECONNECT_BASE_MS*2);
 expect(FakeSocket.instances).toHaveLength(2);
 connection.close();
});

const webhook:StrategyWebhook={
 id:'sub_fixture',url:'https://connectors.api.openai.com/webhook/mcp-events/fixture',
 secret:'whsec_'+Buffer.alloc(32,7).toString('base64'),expiresAt:Infinity,
};

it('bounds legacy webhook verification replies and cancels retries when a subscription ends',async()=>{
 const large=await verifyStrategyWebhook(async()=>new Response('x'.repeat(8193)),webhook);
 expect(large).toBe('challenge_failed');

 vi.useFakeTimers();
 const room=makeRoom();
 const events=new StrategyEvents();
 const {observation,issuedAt,...notice}=events.offer(room.id,{lap:0,change:'rain',revision:1},['Rain'],observeStrategy(room.race,'a'));
 const abort=new AbortController();
 let attempted!:()=>void;
 const started=new Promise<void>(resolve=>{attempted=resolve;});
 const fetcher=vi.fn(async()=>{attempted();return new Response(null,{status:503});});
 const delivering=postStrategyEvent(fetcher,webhook,notice,abort.signal);
 await started;
 abort.abort();
 await expect(delivering).resolves.toBe('failed');
 expect(fetcher).toHaveBeenCalledOnce();
});

it('cancels a pending callback DNS lookup without opening an outbound connection',async()=>{
 const abort=new AbortController(),outbound=vi.fn<typeof fetch>();
 const resolve=vi.fn(()=>new Promise<string[]>(()=>{}));
 const guarded=sepCallbackTransport(outbound,resolve);
 const request=guarded('https://callbacks.example.test/webhook',{signal:abort.signal});
 abort.abort();
 await expect(request).rejects.toMatchObject({name:'AbortError'});
 expect(resolve).toHaveBeenCalledWith('callbacks.example.test');
 expect(outbound).not.toHaveBeenCalled();
});

it('mirrors engineer and teardown capabilities for browser-only rooms',async()=>{
 const room=connRoom(crypto.randomUUID());
 room.local={circuit:'monza',laps:3,speed:1,solo:true,drive:true,watch:false};
 const local=connect('a',room,{role:'engineer'});
 const loseAudio=vi.fn();
 local.onAudioLost=loseAudio;
 await Promise.resolve();
 expect(local.state?.engineerConnected).toEqual({a:true,b:false});
 local.send({type:'driver-mode',mode:'autopilot'});
 expect(local.state?.driverMode?.a).toBe('human');
 local.close();
 expect(loseAudio).toHaveBeenCalledOnce();
 expect(local).toMatchObject({team:null,canReset:false,status:'DISCONNECTED'});
 await expect(local.claimAudio()).resolves.toBe(false);
});

it('bounds MCP room creation even when callers rotate claimed session IDs',async()=>{
 const limit=vi.fn(async()=>({success:false}));
 const env={ROOM_CREATION:{limit}};
 const worker=createWorker();
 const body=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{
  name:'open_grand_prix',arguments:{},
 }});
 for(let i=0;i<61;i++){
  const response=await worker.fetch(new Request(origin+'/mcp',{
   method:'POST',
   headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream','CF-Connecting-IP':'203.0.113.1','Mcp-Session-Id':'session-'+i},
   body,
  }),env,{});
  const payload=await response.json() as {result:{isError:boolean}};
  expect(payload.result.isError).toBe(true);
 }
 expect(limit).toHaveBeenCalledTimes(60);
});

it('reclaims the engineer seat when the engineer leaves while the driver remains connected',()=>{
 vi.useFakeTimers();
 FakeSocket.instances=[];
 vi.stubGlobal('WebSocket',FakeSocket);
 const room=makeRoom();
 const connection=connect('a',connRoom(room.id),{role:'engineer'});
 const first=FakeSocket.instances[0];
 first.open();
 first.receive({type:'joined',team:null,canReset:false,reason:'ENGINEER SEAT TAKEN · SPECTATING'});
 const state={...room.state(),connected:{a:true,b:true},engineerConnected:{a:true,b:false}};
 first.receive(state);
 expect(FakeSocket.instances).toHaveLength(1);
 first.receive({...state,engineerConnected:{a:false,b:false}});
 expect(FakeSocket.instances).toHaveLength(2);
 connection.close();
});

it('retries if a socket opens but never acknowledges the join',async()=>{
 vi.useFakeTimers();
 FakeSocket.instances=[];
 vi.stubGlobal('WebSocket',FakeSocket);
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({})));
 const connection=connect(null,connRoom(crypto.randomUUID()));
 FakeSocket.instances[0].open();
 await vi.advanceTimersByTimeAsync(14_000);
 expect(FakeSocket.instances).toHaveLength(2);
 connection.close();
});

it('aborts an in-flight engineer turn on reset',async()=>{
 const outbound=vi.fn<typeof fetch>();
 let observedSignal:AbortSignal|null|undefined;
 outbound.mockImplementation(async(_input,init)=>{
  observedSignal=init?.signal;
  return new Promise<Response>((_,reject)=>{
   observedSignal?.addEventListener('abort',()=>reject(observedSignal?.reason),{once:true});
  });
 });
 const room=new RaceRoom(crypto.randomUUID(),origin,{OPENROUTER_API_KEY:'engineer-fixture'},1,'jev-vs-jev',{engineer:outbound},'monza',true);
 const driver=room.add(()=>{});
 room.join(driver,'a',room.tokens.owner);
 room.race.phase='racing';
 room.advance(32);
 expect(outbound).toHaveBeenCalledOnce();
 await room.message(driver,{type:'reset'});
 expect(observedSignal?.aborted).toBe(true);
 expect(room.race.phase).toBe('lobby');
 expect(room.race.radio).toEqual([]);
});

it('bounds concurrent replay requests without queuing an invalid controller',async()=>{
 const timing=JSON.parse(readFileSync(new URL('../public/replays/9590.json',import.meta.url),'utf8')) as ReplayTiming;
 const replay=ReplayBenchmark.create(crypto.randomUUID(),{race:'9590'},timing,false,{
  save:async()=>{},defer:()=>{},outbound:vi.fn<typeof fetch>(),
 });
 const status=(key:string)=>replay.handle(new Request(origin+'/internal-replay-status',{headers:{Authorization:'Bearer '+key}}));
 const pending=Array.from({length:32},()=>status(replay.state.key));
 expect((await status('wrong-controller')).status).toBe(403);
 expect((await status(replay.state.key)).status).toBe(429);
 expect((await Promise.all(pending)).every(response=>response.ok)).toBe(true);
 expect((await status(replay.state.key)).status).toBe(200);
});
