import './load-env';
import {practiceAsset,isRelayScenario} from '../src/race/relay-scenarios';
import {brandHtml,brandingMode,seriesTitle,unbranded} from '../src/race/branding';
import {RaceServiceError} from './service-error';
import {BodyTooLarge,readNodeJson} from './http-body';
import {asClientMessage,canJoinLive,parseDriverKey,sameCredential,ROOM_PEER_LIMIT,VOICE_ANSWER_LIMIT,withinMessageLimit,SOCKET_MESSAGES_PER_SECOND,
 SOCKET_JOIN_TIMEOUT_MS,SOCKET_HEARTBEAT_MS,SOCKET_HEARTBEAT_CLOSE_CODE,MCP_BODY_LIMIT,DRIVER_KEY_BODY_LIMIT} from './room-protocol';
import {benchmarkNames,runLiveStrategy,strategyModels,type BenchmarkName} from './strategy-benchmarks';
import {isCircuit,type CircuitId} from '../src/race/track';
import {CHAT_STRATEGY_LAPS,CHAT_STRATEGY_MAX_LAPS,newLiveKey,ROOM_EXPIRED_CLOSE_CODE,FINISHED_GRACE_MS,strategyTimeBudgetMs} from '../src/race/live';
import {createServer} from 'node:http';
import {ReplayBenchmark,isReplayAuthorization,replayControlHeaders,type ReplayStrategyEvent,type StartReplayInput} from './replay-benchmark';
import {isArchiveReplay,replayCatalog,type ReplayRace,type ReplayTiming} from '../src/race/replay';
import {archivedTiming,archiveRequest,serveArchive} from './replay-archive';
import {strategyEventDefinition} from './strategy-events';
import {postStrategyEvent,subscribeInput,unsubscribeInput,verifyStrategyWebhook,webhookId,type StrategyWebhook} from '../worker/strategy-webhook';
import {WEBHOOK_STRATEGY_RESPONSE_MS} from '../src/race/strategy-events';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {performance} from 'node:perf_hooks';
import {WebSocketServer,WebSocket} from 'ws';
import {NodeStreamableHTTPServerTransport,toNodeHandler,toWebRequest} from '@modelcontextprotocol/node';
import {createMcpHandler,isLegacyRequest} from '@modelcontextprotocol/server';
import {isMatchup,type Matchup} from '../src/race/matchup';
import {NO_DRIVER,RaceRoom} from './race-room';
import {MCP_REALTIME_PATH} from './voice-engineer';
import {createRaceMcp,MCP_APP_PATH,strategySeatResult,type RaceGateway,type StrategyDriver} from './race-mcp';
import {roomControlHeaders,STRATEGY_CONTROL_BODY_LIMIT,parseStrategyControl} from './strategy-room-http';
if(Number(process.versions.node.split('.')[0])<22)throw new Error('Node.js 22+ is required.');
const configuredSpeed=Number(process.env.RACE_SPEED??4);
const port=Number(process.env.PORT??5277),origin=`http://127.0.0.1:${port}`,speed=Number.isFinite(configuredSpeed)?Math.max(.25,Math.min(24,configuredSpeed)):4,production=process.argv.includes('--production');
const directoryRelease=process.env.CHATGPT_DIRECTORY==='1';
const initialMatchup=process.env.RACE_MATCHUP??'jev-vs-jev';if(!isMatchup(initialMatchup))throw new Error('RACE_MATCHUP must be jev-vs-jev or jev-vs-luna');
const initialCircuit=process.env.RACE_CIRCUIT??'monza';if(!isCircuit(initialCircuit))throw new Error('RACE_CIRCUIT must be monza, las-vegas, silverstone or spa-francorchamps');
const rooms=new Map<string,RaceRoom>();
const ROOM_LIMIT=100;
const ROOM_IDLE_MS=15*60_000;
const roomActivity=new Map<string,number>();
function requireRoomCapacity(){
 if(rooms.size>=ROOM_LIMIT)throw new RaceServiceError('Room limit reached. Try again after an idle room expires.');
}
type LocalSeat={key:string;subscriptionKey?:string;subscription?:StrategyWebhook;disconnect?:()=>void;verification?:{url:string}};
type LocalStrategyRoom={room:RaceRoom;guestInviteKey:string;seats:Partial<Record<'a'|'b',LocalSeat>>;driverAbort?:AbortController};
const strategyRooms=new Map<string,LocalStrategyRoom>();
async function changeLiveSubscription(input:ReturnType<typeof subscribeInput.parse>|ReturnType<typeof unsubscribeInput.parse>){
 const entry=strategyRooms.get(input.arguments.room);
 const team=(['a','b'] as const).find(team=>sameCredential(input.arguments.subscription_key,entry?.seats[team]?.subscriptionKey));
 const seat=team&&entry?.seats[team];
 if(!entry||!team||!seat||entry.room.live!=='running'||entry.room.expiresAt<=Date.now())return {error:{code:-32024,message:'This strategy seat is invalid or expired.'}};
 const room=entry.room;
 const url=new URL(input.delivery.url).href;
 const statusKey=team==='a'?'strategyWebhook':'guestStrategyWebhook';
 if(!('secret' in input.delivery)){
  if(seat.subscription?.url===url){
   clearStrategySeat(seat);
   if(team==='b')room.releaseGuestStrategy();
   else room[statusKey]='waiting';
   room.broadcast();
  }
  if(seat.verification?.url===url)delete seat.verification;
  return {result:{}};
 }
 const ttlMs='ttlMs' in input?input.ttlMs:undefined;
 const expiresAt=Math.min(room.expiresAt,Date.now()+(ttlMs??strategyTimeBudgetMs(room.race.laps)));
 const current=seat.subscription;
 const active=current&&current.expiresAt>Date.now();
 if(seat.verification||(active&&current.url!==url))return {error:{code:-32025,message:'This seat already has a subscription.'}};
 if(active&&sameCredential(input.delivery.secret,current.secret))current.expiresAt=expiresAt;
 else{
  const verifying=seat.verification={url};
  try{
   const subscription={id:await webhookId(room.id,url,team),url,secret:input.delivery.secret,expiresAt};
   if(await verifyStrategyWebhook(fetch,subscription))return {error:{code:-32015,message:'The callback endpoint did not verify.'}};
   if(seat.verification!==verifying||room.live!=='running'||Date.now()>=expiresAt)return {error:{code:-32024,message:'This subscription has ended.'}};
   seat.disconnect?.();
   seat.subscription=subscription;
   const events=room.enableChatStrategy(WEBHOOK_STRATEGY_RESPONSE_MS,team);
   const abort=new AbortController();
   let latestOrder:string|undefined,latestQuestion:string|undefined;
   const stop=events.subscribe(event=>{
    if(event.driverQuestion)latestQuestion=event.event_id;
    else latestOrder=event.event_id;
    void postStrategyEvent(fetch,subscription,event,abort.signal).then(status=>{
     if(abort.signal.aborted||room.live!=='running'||event.event_id!==(event.driverQuestion?latestQuestion:latestOrder))return;
     room[statusKey]=status==='delivered'?'delivered':'failed';
     room.logStrategyDelivery(event,status==='delivered');
     room.broadcast();
    });
   });
   seat.disconnect=()=>{stop();abort.abort();};
   room[statusKey]='connected';
   room.broadcast();
  }finally{if(seat.verification===verifying)delete seat.verification;}
 }
 return {result:{id:seat.subscription!.id,refreshBefore:new Date(expiresAt).toISOString(),cursor:null,truncated:false}};
}
function create(mock=false,matchup:Matchup=initialMatchup as Matchup,circuit:CircuitId=initialCircuit as CircuitId,clock=speed,solo=false,laps=3,drive=false,watchMode=false){requireRoomCapacity();const r=new RaceRoom(crypto.randomUUID(),origin,mock?{JEV_MOCK:'1'}:process.env,clock,solo?'jev-vs-jev':matchup,{},circuit,solo,laps,drive,watchMode);rooms.set(r.id,r);roomActivity.set(r.id,Date.now());return r;}
const defaultRoom=create();
defaultRoom.expiresAt=8_640_000_000_000_000;
const replays=new Map<string,ReplayBenchmark>();
const assetRoot=directoryRelease?'dist-directory':'dist';
const replayAsset=async <T>(name:string)=>unbranded?practiceAsset(name) as T:JSON.parse(await readFile(resolve(production?assetRoot:'public','replays',name+'.json'),'utf8')) as T;
const replayRequest=(id:string,path:string,body:unknown,headers?:HeadersInit)=>replays.get(id)?.handle(
 new Request(origin+'/internal-'+path,{method:'POST',headers,body:JSON.stringify(body)}),
);
async function startReplay(input:StartReplayInput){
 if(replays.size>=ROOM_LIMIT)throw new RaceServiceError('Replay benchmark limit reached.');
 if(unbranded&&!isRelayScenario(input.race))throw new RaceServiceError('Choose a practice race from the catalog.');
 const race=await (isArchiveReplay(input.race)?archivedTiming(input.race):replayAsset<ReplayTiming>(input.race)).catch(()=>null);
 if(replays.size>=ROOM_LIMIT)throw new RaceServiceError('Replay benchmark limit reached.');
 if(!race)throw new RaceServiceError('This historical race is unavailable.');
 const room=crypto.randomUUID();
 const replay=ReplayBenchmark.create(room,input,race,false,{save:async()=>{},defer:promise=>void promise.catch(()=>{}),outbound:fetch});
 replays.set(room,replay);
 return replay.access(origin);
}
const raceGateway=(eventsDisabled=false):RaceGateway=>({
 directoryRelease,eventsDisabled,
 replayCatalog:async()=>replayCatalog(await replayAsset<ReplayRace[]>('index'),directoryRelease?[]:await replayAsset<ReplayRace[]>('archive').catch(()=>[])),
 startReplay,
 watchLive:async invite=>{const r=rooms.get(invite.room);return r&&r.live&&sameCredential(invite.key,r.viewerKey)&&r.expiresAt>Date.now()?r.state():null;},
 startChatPractice:async (circuit,lapsInput=CHAT_STRATEGY_LAPS,driver:StrategyDriver='autopilot')=>{
  requireRoomCapacity();
  const laps=Number.isFinite(lapsInput)&&lapsInput>=3&&lapsInput<=CHAT_STRATEGY_MAX_LAPS?Math.round(lapsInput):CHAT_STRATEGY_LAPS;
  const id=crypto.randomUUID();
  const r=new RaceRoom(id,origin,{JEV_MOCK:'1'},1,'jev-vs-jev',{},circuit,true,laps);
  const seatA={key:newLiveKey(),subscriptionKey:eventsDisabled?undefined:newLiveKey()};
  const guestInviteKey=newLiveKey();
  r.strategyPractice=true;
  if(eventsDisabled)r.strategyOnDemand=true;
  r.live='running';
  r.viewerKey=newLiveKey();
  r.driverMode.b='autopilot';
  r.setStrategyDriverMode('a',driver);
  r.strategyDriverKeys={a:seatA.key};
  r.enableChatStrategy(eventsDisabled?undefined:WEBHOOK_STRATEGY_RESPONSE_MS,'a');
  if(!eventsDisabled)r.strategyWebhook='waiting';
  r.expiresAt=Date.now()+strategyTimeBudgetMs(laps);
  rooms.set(id,r);
  strategyRooms.set(id,{room:r,guestInviteKey,seats:{a:seatA}});
  return {room:id,key:r.viewerKey,phase:'running',strategyKey:seatA.key,subscriptionKey:seatA.subscriptionKey,guestInviteKey,laps,driver};
 },
 joinChatPractice:async (invite,driver:StrategyDriver='autopilot')=>{
  const entry=strategyRooms.get(invite.room);
  if(!entry||Boolean(entry.room.strategyOnDemand)!==eventsDisabled||entry.room.expiresAt<=Date.now()||entry.room.live!=='running'||!sameCredential(invite.key,entry.guestInviteKey))return null;
  const r=entry.room;
  entry.seats.b??={key:newLiveKey(),subscriptionKey:eventsDisabled?undefined:newLiveKey()};
  if(!eventsDisabled)r.guestStrategyWebhook??='waiting';
  r.enableChatStrategy(eventsDisabled?undefined:WEBHOOK_STRATEGY_RESPONSE_MS,'b');
  r.setStrategyDriverMode('b',driver);
  r.strategyDriverKeys={...r.strategyDriverKeys,b:entry.seats.b.key};
  r.broadcast();
  return {room:r.id,key:r.viewerKey!,phase:'running',strategyKey:entry.seats.b.key,subscriptionKey:entry.seats.b.subscriptionKey,circuit:r.race.circuit,laps:r.race.laps,driver};
 },
 strategyEvent:async (room,eventId,team)=>{
  const replay=eventsDisabled?undefined:await replayRequest(room,'strategy-event',{room,event_id:eventId,team});
  if(replay)return replay.ok?await replay.json() as ReplayStrategyEvent:null;
  const r=rooms.get(room);
  return r&&r.live&&Boolean(r.strategyOnDemand)===eventsDisabled&&r.expiresAt>Date.now()?r.readLiveStrategyEvent(eventId,team)??null:null;
 },
 submitStrategy:async input=>{
  const replay=eventsDisabled?undefined:await replayRequest(input.room,'strategy-radio',input);
  if(replay)return replay.json();
  const r=rooms.get(input.room);
  if(!r||!r.live||Boolean(r.strategyOnDemand)!==eventsDisabled||r.expiresAt<=Date.now())return {error:'Race not found or expired.'};
  return r.submitStrategyEvent(input);
 },
 html:()=>readFile(resolve(assetRoot,'mcp/mcp-app.html'),'utf8'),
});
const gateway=raceGateway(),appGateway=raceGateway(true);
const modernMcp=createMcpHandler(()=>createRaceMcp(origin,gateway),{legacy:'reject'});
const handleModernMcpApp=toNodeHandler(createMcpHandler(()=>createRaceMcp(origin,appGateway),{legacy:'reject'}));
/** Without a seat, the newest race with a driver. This server is for people on one computer. */
const drivenRoom=()=>[...rooms.values()].filter(room=>room.expiresAt>Date.now()&&room.voiceDriver()).at(-1);
const handleRealtimeMcp=toNodeHandler(createMcpHandler(()=>createRaceMcp(origin,{...appGateway,realtime:{
 call:async(offer,seat)=>{
  const room=seat?rooms.get(seat.room):drivenRoom();
  if(!room)throw new Error(NO_DRIVER);
  return room.callDriver(offer,seat?.key);
 },
 describe:async()=>drivenRoom()?.describeDrive()??null,
}}),{legacy:'stateless'}));
const handleModernMcp=toNodeHandler({
 async fetch(request,options){
  const response=await modernMcp.fetch(request,options);
  const body=options?.parsedBody as {method?:string}|undefined;
  if(!response.ok||body?.method!=='server/discover')return response;
  const discovery=await response.json() as {result?:{capabilities?:Record<string,unknown>}};
  if(discovery.result?.capabilities)discovery.result.capabilities.events={};
  const headers=new Headers(response.headers);
  headers.delete('Content-Length');
  return Response.json(discovery,{status:response.status,headers});
 },
});
const vite=production?null:await(await import('vite')).createServer({server:{middlewareMode:true,hmr:{port:port+1000,host:'127.0.0.1'}},appType:'spa'});
let benchmarkRunning=false;
function sameOrigin(req:{headers:{host?:string;origin?:string}}){
 const host=req.headers.host;
 return validHost(host)&&req.headers.origin===`http://${host}`;
}
function validHost(host:string|undefined){
 return host===new URL(origin).host||host===`localhost:${port}`;
}
async function handleHttp(req:import('node:http').IncomingMessage,res:import('node:http').ServerResponse){
 const url=URL.parse(req.url??'/',origin),path=url?.pathname;const json=(v:unknown,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(v));};
 if(!url||!path){json({error:'Invalid request URL'},400);return;}
 if(!validHost(req.headers.host)){json({error:'Invalid Host'},403);return;}
 if(path===MCP_REALTIME_PATH){
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Headers','Content-Type, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name');
  res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  if(req.method!=='POST'){json({error:'Use POST'},405);return;}
  let body;
  try{body=await readNodeJson(req,MCP_BODY_LIMIT);}
  catch(error){json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid MCP request body.'}},error instanceof BodyTooLarge?413:400);return;}
  await handleRealtimeMcp(req,res,body);
  return;
 }
 if(path==='/mcp'||path===MCP_APP_PATH){
  const eventsDisabled=path===MCP_APP_PATH;
  if(eventsDisabled){
   res.setHeader('Access-Control-Allow-Origin','*');
   res.setHeader('Access-Control-Allow-Headers','Content-Type, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name');
   res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
  }else{
   const o=req.headers.origin;if(o){try{const u=new URL(o);if(u.protocol!=='http:'||!['localhost','127.0.0.1'].includes(u.hostname))throw new Error();}catch{json({error:'Invalid MCP origin'},403);return;}res.setHeader('Access-Control-Allow-Origin',o);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID');res.setHeader('Access-Control-Allow-Methods','POST, GET, DELETE, OPTIONS');}
  }
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  if(eventsDisabled&&req.method!=='POST'){json({error:'Use POST'},405);return;}
  let body;
  if(req.method==='POST'){
   try{body=await readNodeJson(req,MCP_BODY_LIMIT) as {jsonrpc?:string;id?:unknown;method?:string;params?:unknown};}
   catch(error){
    const oversized=error instanceof BodyTooLarge;
    json({jsonrpc:'2.0',id:null,error:{code:-32700,message:oversized?'MCP request body is too large.':'Invalid MCP request body.'}},oversized?413:400);
    return;
   }
   if(!eventsDisabled&&body?.jsonrpc==='2.0'&&['events/list','events/subscribe','events/unsubscribe'].includes(body.method??'')){
    const id=body.id;
    if(typeof id!=='string'&&typeof id!=='number'){
     json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'An event request needs an ID.'}},400);return;
    }
    if(body.method==='events/list'){
     json({jsonrpc:'2.0',id,result:{events:[strategyEventDefinition]}});return;
    }
    const subscribing=body.method==='events/subscribe';
    const input=(subscribing?subscribeInput:unsubscribeInput).safeParse(body.params);
    if(!input.success){
     json({jsonrpc:'2.0',id,error:{code:-32602,message:'Use the strategy event filter and a ChatGPT MCP Events webhook.'}});return;
    }
    const result=await replayRequest(input.data.arguments.room,subscribing?'strategy-subscribe':'strategy-unsubscribe',input.data);
    json({jsonrpc:'2.0',id,...(result?.ok?await result.json():await changeLiveSubscription(input.data))});
    return;
   }
   const probe=await toWebRequest(req,body);
   if(!await isLegacyRequest(probe,body)){await (eventsDisabled?handleModernMcpApp:handleModernMcp)(req,res,body);return;}
  }
  const mcp=createRaceMcp(origin,eventsDisabled?appGateway:gateway);
  if(!eventsDisabled){
   const capabilities={tools:{},events:{}};
   mcp.server.registerCapabilities(capabilities);
  }
  const transport=new NodeStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
  res.on('close',()=>{void transport.close();void mcp.close();});
  try{await mcp.connect(transport);await transport.handleRequest(req,res,body);}
  catch{if(!res.headersSent)json({error:'MCP request failed'},500);}
  return;
 }
 if(path==='/health'){json({ok:true,game:seriesTitle,mode:defaultRoom.mode,matchup:defaultRoom.matchup,circuit:defaultRoom.race.circuit,players:defaultRoom.players,physicsHz:120,snapshotHz:30,speed,rooms:rooms.size,tick:defaultRoom.race.tick,connected:defaultRoom.connected(),drivers:Object.fromEntries(['a','b'].map(t=>{const team=t as 'a'|'b',d=defaultRoom.decisions[team];return [t,{...defaultRoom.driverStats[team],source:d?.source??null,api:d?.api,warning:d?.warning}];})),paidCalls:[...rooms.values()].reduce((n,r)=>n+r.paidCalls,0)});return;}
 if(path==='/api/config'){json({hosted:true,game:unbranded?'mcp-gp':'grand-prix'});return;}
 if(path==='/api/strategy/models'&&req.method==='GET'){json(strategyModels(process.env));return;}
 if(path==='/api/strategy/live'&&req.method==='POST'){
  if(!sameOrigin(req)){
   json({error:'Live benchmarks require a same-origin local game.'},403);return;
  }
  const name=url.searchParams.get('benchmark') as BenchmarkName;
  if(!benchmarkNames.includes(name)){json({error:'Unknown benchmark.'},400);return;}
  const models=strategyModels(process.env);
  if(!(name==='corner'?models.jev:models.chatgpt)){json({error:'Configure a live provider for this benchmark.'},503);return;}
  if(benchmarkRunning){json({error:'A live benchmark is already in progress.'},409);return;}
  const abort=new AbortController();
  res.once('close',()=>abort.abort());
  benchmarkRunning=true;
  try{
   const result=await runLiveStrategy(name,process.env,abort.signal);
   if(!abort.signal.aborted)json(result);
  }catch{
   if(!abort.signal.aborted)json({error:'The model request failed or did not return a valid benchmark decision.'},502);
  }finally{benchmarkRunning=false;}
  return;
 }
 const archived=archiveRequest(path);
 if(archived&&req.method==='GET'){
  if(unbranded){res.setHeader('Access-Control-Allow-Origin','*');json({error:'Replay unavailable'},404);return;}
  const response=await serveArchive(url,archived);
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
  return;
 }
 const replayMatch=path.match(/^\/api\/replay-benchmarks\/([a-f0-9-]{36})\/(status|next)$/);
 if(replayMatch){
  const [,id,action]=replayMatch,authorization=req.headers.authorization??null;
  for(const [k,v] of Object.entries(replayControlHeaders))res.setHeader(k,v);
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  if(!isReplayAuthorization(authorization)||(action==='next'?req.method!=='POST':req.method!=='GET')){
   json({error:'Replay controller required.'},403);return;
  }
  const response=await replayRequest(id,'replay-'+action,undefined,{Authorization:authorization!});
  if(!response){json({error:'Replay benchmark expired.'},404);return;}
  json(await response.json(),response.status);
  return;
 }
 if(path==='/api/default'){json(defaultRoom.links());return;}
 if(path==='/api/rooms'&&req.method==='POST'){if(!sameOrigin(req)){json({error:'Same-origin requests required'},403);return;}if(rooms.size>=ROOM_LIMIT){json({error:'Room limit reached'},429);return;}const circuit=url.searchParams.get('circuit')??initialCircuit;if(!isCircuit(circuit)){json({error:'Invalid circuit'},400);return;}const matchup=url.searchParams.get('matchup')??initialMatchup;if(!isMatchup(matchup)){json({error:'Invalid matchup'},400);return;}const isDrive=url.searchParams.has('drive');const lapsParam=Number(url.searchParams.get('laps'));const laps=Number.isFinite(lapsParam)&&lapsParam>=1&&lapsParam<=20?Math.round(lapsParam):3;const isWatch=url.searchParams.has('watch');json(create(!isDrive,matchup,circuit,isWatch||isDrive?1:speed,url.searchParams.has('solo')||(isDrive&&!url.searchParams.has('multiplayer')),laps,isDrive,isWatch&&!isDrive).links());return;}
 const controlMatch=path.match(/^\/api\/rooms\/([a-f0-9-]{36})\/(driver-key|strategy-configure|strategy-stop)$/);
 if(controlMatch){
  const [,id,endpoint]=controlMatch;
  for(const [k,v] of Object.entries(roomControlHeaders))res.setHeader(k,v);
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  if(req.method!=='POST'){json({error:'Use POST'},405);return;}
  if(endpoint!=='driver-key'){
   let payload:unknown;
   try{payload=await readNodeJson(req,STRATEGY_CONTROL_BODY_LIMIT);}
   catch(error){
    if(error instanceof BodyTooLarge){json({error:'Request too large.'},413);return;}
    json({error:'Invalid JSON body.'},400);return;
   }
   const input=parseStrategyControl(payload,endpoint==='strategy-configure');
   if(!input){json({error:'Invalid strategy request.'},400);return;}
   const entry=strategyRooms.get(id),seat=entry?.seats.a;
   const r=entry?.room;
   if(!entry||!r||!r.strategyPractice||r.live!=='running'||r.race.phase==='finished'||r.expiresAt<=Date.now()){
    json({error:'Strategy race is not active.'},404);return;
   }
   if(!seat||!sameCredential(input.key,seat.key)){json({error:'Strategy controller required.'},403);return;}
   if(input.action==='stop'){
    finishStrategyRoom(entry,'stopped');
    json({ok:true});
    return;
   }
   const {circuit,laps,driver,multiplayer}=input;
   if(!r.configureStrategyLobby(circuit,laps,driver)){json({error:'Strategy lobby unavailable.'},409);return;}
   r.expiresAt=Math.max(r.expiresAt,Date.now()+strategyTimeBudgetMs(laps));
   json(strategySeatResult(origin,{
    room:id,key:r.viewerKey!,phase:'running',strategyKey:seat.key,subscriptionKey:seat.subscriptionKey,
    guestInviteKey:entry.guestInviteKey,circuit,laps,driver,
   },'a',multiplayer,false,brandingMode,r.strategyOnDemand));
   return;
  }
  const entry=strategyRooms.get(id);
  const r=rooms.get(id);
  if(!r||r.expiresAt<=Date.now()){json({error:'Race expired'},404);return;}
  const active=()=>r.expiresAt>Date.now()&&(entry
   ?r.strategyPractice&&r.live==='running'&&r.race.phase!=='finished'
   :!r.live&&r.driveLobby&&r.race.phase==='lobby');
  if(!active()){json({error:'Driver setup is unavailable for this race.'},409);return;}
  let payload:unknown;
  try{payload=await readNodeJson(req,DRIVER_KEY_BODY_LIMIT);}
  catch(error){
   if(error instanceof BodyTooLarge){json({error:'Request too large.'},413);return;}
   json({error:'Invalid JSON body.'},400);return;
  }
  if(!active()){json({error:'Driver setup is unavailable for this race.'},409);return;}
  const input=parseDriverKey(payload);
  if(!input.settings){json({error:input.error},400);return;}
  const {team,controlStyle}=input.settings;
  const authorization=req.headers.authorization;
  const seatKey=entry?entry.seats[team]?.key:r.tokens[team];
  if((!entry&&r.solo&&team==='b')||!(seatKey&&sameCredential(authorization,`Bearer ${seatKey}`)||
    !entry&&sameCredential(authorization,`Bearer ${r.tokens.owner}`))){
   json({error:'Seat authorization required.'},403);
   return;
  }
  const abort=entry?(entry.driverAbort??=new AbortController()):undefined;
  let calls=0;
  const guardedFetch:typeof fetch=async(input,init)=>{
   if((r.live&&r.live!=='running')||abort?.signal.aborted||Date.now()>=r.expiresAt||++calls>1500)throw new Error('Race request limit');
   const signal=init?.signal??(input instanceof Request?input.signal:null);
   return fetch(input,{...init,redirect:'manual',signal:abort?(signal?AbortSignal.any([signal,abort.signal]):abort.signal):signal});
  };
  const configured=r.setCustomDriver(team,input.settings,guardedFetch);
  json({ok:true,...configured,controlStyle});
  return;
 }
 const match=path.match(/^\/api\/rooms\/([a-f0-9-]{36})\/(status|info|links)$/);
 if(match){const r=rooms.get(match[1]);if(!r||r.live||r.expiresAt<=Date.now()){json({error:'Race expired'},404);return;}if(match[2]==='links'){if(!sameCredential(req.headers.authorization,`Bearer ${r.tokens.owner}`)){json({error:'Owner credential required'},403);return;}json(r.links());}else json(match[2]==='status'?r.state():r.info(req.headers.authorization));return;}
 if(path.startsWith('/api/')){json({error:'Not found'},404);return;}
 const mcpAsset=path.startsWith('/mcp/assets/');
 if(mcpAsset||path.startsWith('/replays/')){
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Cross-Origin-Resource-Policy','cross-origin');
 }
 if(unbranded&&path.startsWith('/replays/')){
  const match=/^\/replays\/([a-z0-9-]+)\.json$/.exec(path),asset=match&&practiceAsset(match[1]);
  json(asset??{error:'Practice replay unavailable'},asset?200:404);return;
 }
 if(vite&&!mcpAsset){vite.middlewares(req,res,()=>{res.writeHead(404);res.end();});return;}
 try{const file=resolve(assetRoot,'.'+decodeURIComponent(path)),root=resolve(assetRoot);if(file!==root&&!file.startsWith(root+'/'))throw new Error();const p=extname(file)?file:resolve(root,'index.html');res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp','.woff':'font/woff','.wasm':'application/wasm','.json':'application/json','.mp3':'audio/mpeg'} as Record<string,string>)[extname(p)]??'application/octet-stream');res.end(unbranded&&extname(p)==='.html'?brandHtml(await readFile(p,'utf8'),directoryRelease,brandingMode):await readFile(p));}catch{res.writeHead(404);res.end('Not found');}
}
const server=createServer({requestTimeout:15_000,headersTimeout:10_000},(req,res)=>{
 void handleHttp(req,res).catch(()=>{
  if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json','Cache-Control':'no-store'});
  if(!res.writableEnded)res.end(JSON.stringify({error:'Request failed.'}));
 });
});
const wss=new WebSocketServer({noServer:true,maxPayload:VOICE_ANSWER_LIMIT});
const sockets=new Map<WebSocket,{room:RaceRoom;peer:ReturnType<RaceRoom['add']>;connectedAt:number}>();
server.on('upgrade',(req,socket,head)=>{
 const url=URL.parse(req.url??'/',origin);
 const match=url?.pathname.match(/^\/api\/rooms\/([a-f0-9-]{36})\/ws$/);
 const room=match?rooms.get(match[1]):undefined;
 if(!validHost(req.headers.host)||!room||room.expiresAt<=Date.now()||room.peers.size>=ROOM_PEER_LIMIT||
  (!room.live&&!sameOrigin(req)&&!sameCredential(url?.searchParams.get('mcp_token'),room.mcpToken))){
  socket.destroy();
  return;
 }
 wss.handleUpgrade(req,socket,head,ws=>{
  const peer=room.add((message,raw)=>{
   if(ws.readyState!==WebSocket.OPEN)return;
   if(ws.bufferedAmount>1024*1024){ws.terminate();return;}
   ws.send(raw??JSON.stringify(message));
  },()=>ws.close(1000,'Seat replaced'));
  sockets.set(ws,{room,peer,connectedAt:Date.now()});
  let windowStart=Date.now(),messages=0;
  ws.on('message',(raw,binary)=>{
   if(binary){ws.close(1008,'Invalid payload');return;}
   // The same code that `maxPayload` gives.
   if(!withinMessageLimit(raw.toString())){ws.close(1009,'Message too large');return;}
   if(Date.now()-windowStart>=1000){windowStart=Date.now();messages=0;}
   if(++messages>SOCKET_MESSAGES_PER_SECOND){ws.close(1008,'Message limit');return;}
   try{
    const message=asClientMessage(JSON.parse(raw.toString()));
    if(!message){peer.send({type:'error',message:'Invalid message'});return;}
    if(room.live&&!peer.joined&&!canJoinLive(room,message)){ws.close(1008,'Invalid live invitation');return;}
    void room.message(peer,message).catch(()=>peer.send({type:'error',message:'Invalid request'}));
   }catch{peer.send({type:'error',message:'Invalid message'});}
  });
  ws.on('close',()=>{
   sockets.delete(ws);
   room.remove(peer);
   if(rooms.has(room.id))roomActivity.set(room.id,Date.now());
  });
  ws.on('error',()=>ws.terminate());
 });
});

function clearStrategySeat(seat:LocalSeat){
 seat.disconnect?.();
 delete seat.disconnect;
 delete seat.subscription;
 delete seat.verification;
}
function finishStrategyRoom(entry:LocalStrategyRoom,phase:Parameters<RaceRoom['finishLive']>[0]){
 entry.driverAbort?.abort();
 for(const seat of Object.values(entry.seats))clearStrategySeat(seat);
 entry.room.finishLive(phase);
 entry.room.expiresAt=Math.min(entry.room.expiresAt,Date.now()+FINISHED_GRACE_MS);
}
const housekeeping=setInterval(()=>{
 const now=Date.now();
 for(const [ws,{room,peer,connectedAt}] of sockets){
  if(ws.readyState!==WebSocket.OPEN)continue;
  if(now>=room.expiresAt)ws.close(ROOM_EXPIRED_CLOSE_CODE,'Room expired');
  else if(peer.joined?now-peer.lastSeen>SOCKET_HEARTBEAT_MS:now-connectedAt>SOCKET_JOIN_TIMEOUT_MS){
   room.remove(peer);
   ws.close(SOCKET_HEARTBEAT_CLOSE_CODE,'Heartbeat lost');
  }
 }
 for(const [id,room] of rooms){
  if(id===defaultRoom.id)continue;
  const entry=strategyRooms.get(id);
  if(now>=room.expiresAt||(!room.live&&!room.peers.size&&now-(roomActivity.get(id)??now)>=ROOM_IDLE_MS)){
   if(entry)finishStrategyRoom(entry,'time-limit');
   room.dispose();
   rooms.delete(id);
   strategyRooms.delete(id);
   roomActivity.delete(id);
  }else if(entry&&room.live==='running'){
   if(room.race.phase==='finished')finishStrategyRoom(entry,'finished');
   else for(const team of ['a','b'] as const){
    const seat=entry.seats[team];
    if(!seat?.subscription||seat.subscription.expiresAt>now)continue;
    clearStrategySeat(seat);
    if(team==='b')room.releaseGuestStrategy();
    else room.strategyWebhook='waiting';
    room.broadcast();
   }
  }
 }
 for(const [id,replay] of replays)if(replay.expired){replay.dispose();replays.delete(id);}
},1000);
const snapshotInterval=1000/30;
let previous=performance.now(),accumulator=0,realAccumulator=0,lastBroadcast=previous;
const timer=setInterval(()=>{
 const now=performance.now(),dt=Math.min((now-previous)/1000,.25);
 accumulator+=dt*speed;
 realAccumulator+=dt;
 const realSteps=Math.floor(realAccumulator*120),steps=Math.min(120,Math.floor(accumulator*120));
 realAccumulator-=realSteps/120;
 accumulator-=Math.floor(accumulator*120)/120;
 previous=now;
 const wall=Date.now();
 for(const room of rooms.values()){
  if(wall<room.expiresAt&&(room.live==='running'||(!room.live&&room.peers.size>0)))room.tick(room.speed===speed?steps:realSteps,wall);
 }
 if(now-lastBroadcast>=snapshotInterval){
  lastBroadcast=now-(now-lastBroadcast)%snapshotInterval;
  for(const room of rooms.values()){
   if(!room.peers.size||(room.race.phase!=='lights'&&room.race.phase!=='racing'))continue;
   const seats=room.connected();
   if(seats.a&&seats.b)room.broadcast();
  }
 }
},8);
server.listen(port,'127.0.0.1',()=>console.log(`${seriesTitle.toUpperCase()} · ${defaultRoom.race.circuit.toUpperCase()} · ${defaultRoom.matchup.toUpperCase()} · ${defaultRoom.mode.toUpperCase()} · ${speed}× race clock\n${origin}/?team=a\n${origin}/?spectate\n${origin}/?team=b\nMCP: ${origin}/mcp`));
async function shutdown(){
 clearInterval(timer);
 clearInterval(housekeeping);
 for(const room of rooms.values())room.dispose();
 for(const ws of wss.clients)ws.terminate();
 wss.close();
 server.close();
 await vite?.close();
 process.exit(0);
}
process.on('SIGINT',shutdown);
process.on('SIGTERM',shutdown);
