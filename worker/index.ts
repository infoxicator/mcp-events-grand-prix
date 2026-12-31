import {isRelayScenario,relayCatalog,practiceAsset} from '../src/race/relay-scenarios';
import {resolveBranding,teamName,brandHtml} from '../src/race/branding';
import {RaceServiceError} from '../server/service-error';
import {asClientMessage,canJoinLive,parseDriverKey,sameCredential,ROOM_PEER_LIMIT,withinMessageLimit,SOCKET_MESSAGES_PER_SECOND,
 SOCKET_JOIN_TIMEOUT_MS,SOCKET_HEARTBEAT_MS,SOCKET_HEARTBEAT_CLOSE_CODE,MCP_BODY_LIMIT,DRIVER_KEY_BODY_LIMIT} from '../server/room-protocol';
import {strategyEventDefinition,eventInput,radioInput,type LiveStrategyRead} from '../server/strategy-events';
import {STRATEGY_EVENT,WEBHOOK_STRATEGY_RESPONSE_MS,type LiveStrategist,type StrategyEventNotice} from '../src/race/strategy-events';
import {postStrategyEvent,postSepStrategyEvent,postSepTermination,subscribeInput,unsubscribeInput,verifyStrategyWebhook,webhookId,subscriptionId,type CallbackFailure,type SepStrategyWebhook,type StrategyWebhook} from './strategy-webhook';
import {registerSepEvents,sepRequestAuthorized,sepEventHeaderError,sepEventsEnabled,SEP_AUTH_REQUIRED,SEP_EVENTS_PATH,SEP_EVENTS_PRINCIPAL,type SepEventsBindings,type SepSubscribe,type SepUnsubscribe} from './sep-events';
import {resolveSepCallback,sepCallbackTransport} from './sep-webhook';
import {DurableObject} from 'cloudflare:workers';
import {createMcpHandler,isLegacyRequest,WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/server';
import {ReplayBenchmark,isReplayAuthorization,replayControlHeaders,startReplayInput,type ReplayBenchmarkAccess,type ReplayStrategyEvent,type SavedReplay} from '../server/replay-benchmark';
import {isArchiveReplay,isReplayId,replayCatalog,type ReplayRace,type ReplayTiming} from '../src/race/replay';
import {archiveRequest,archivedTiming,serveArchive} from '../server/replay-archive';
import {NO_DRIVER,RaceRoom,type Peer} from '../server/race-room';
import {MCP_REALTIME_PATH,type VoiceSeat} from '../server/voice-engineer';
import {turnServers,voiceCaller,voiceEnabled,VOICE_LINE_TTL_MS,type VoiceBindings} from './voice-line';
import {createRaceMcp,MCP_APP_PATH,strategySeatResult,type StrategySeatAccess} from '../server/race-mcp';
import {isCircuit,type CircuitId} from '../src/race/track';
import {isMatchup,type Matchup} from '../src/race/matchup';
import {TEAMS,isStrategyDriver,type Team,type Race,type RaceState,type RoomLinks} from '../src/race/types';
import {isLiveKey,isRoomId,newLiveKey,LIVE_CALL_LIMIT,LIVE_DRIVER_INTERVAL_MS,LIVE_PAIR_PATH,LIVE_TIME_MS,OWNER_LIVE_PATH,
 CHAT_STRATEGY_LAPS,CHAT_STRATEGY_MAX_LAPS,CHAT_STRATEGY_TIME_MS,strategyTimeBudgetMs,PAIR_TTL_MS,ROOM_EXPIRED_CLOSE_CODE,FINISHED_GRACE_MS,STRATEGY_LOBBY_TTL_MS,STRATEGY_IDLE_STOP_MS,STRATEGY_MAX_CONSECUTIVE_FAILURES,type LivePhase} from '../src/race/live';
import {handleOwnerLive,handlePairing,roomStub,type LiveControls} from './owner-live';
import {liveAvailable,livePairingAvailable,raceProviders,type LiveBindings} from './live-providers';
import {roomControlHeaders,STRATEGY_CONTROL_BODY_LIMIT,parseStrategyControl} from '../server/strategy-room-http';
import {json,privateHeaders,readSmallBody} from './http';
import {isAiDriver} from '../src/race/driver-key';

const EXPIRED_ROOM_CACHE_TTL_MS=10*60_000;
const EXPIRED_ROOM_CACHE_MAX=2000;
const expiredResponse=()=>Response.json({error:'Race expired'},{status:404,headers:{...privateHeaders,'X-Race-Expired':'1'}});

export interface Env extends LiveBindings, SepEventsBindings, VoiceBindings {
 ASSETS: Fetcher;
 ROOMS: DurableObjectNamespace<GameRoom>;
 ROOM_CREATION: RateLimit;
 MCP_ROOM_CREATION?: RateLimit;
 CHATGPT_DIRECTORY?: string;
 BRANDING_MODE?: string;
}

async function create(env:Env,origin:string,matchup:Matchup='jev-vs-jev',circuit:CircuitId='monza',clock=4,solo=false,drive=false,laps=3,watchMode=false):Promise<{links:RoomLinks}>{
 const id=crypto.randomUUID();
 const response=await roomStub(env,id).fetch(new Request(`${origin}/internal-create?room=${id}&matchup=${matchup}&circuit=${circuit}&clock=${clock}&solo=${solo}&drive=${drive}&laps=${laps}&watch=${watchMode}`,{method:'POST'}));
 if(!response.ok)throw new Error('Unable to create race');
 return response.json();
}

export function createWorker(fetchKeys:typeof fetch=fetch): ExportedHandler<Env>{
 const expiredRooms=new Map<string,number>();
 const mcpIpRate=new Map<string,{count:number;until:number}>();
 function allowSessionCreate(ip:string){
  const now=Date.now();
  const current=mcpIpRate.get(ip);
  if(current&&current.until>now)return ++current.count<=60;
  if(mcpIpRate.size>=2000){
   for(const [key,entry] of mcpIpRate)if(entry.until<=now)mcpIpRate.delete(key);
   if(mcpIpRate.size>=2000)return false;
  }
  mcpIpRate.set(ip,{count:1,until:now+60_000});
  return true;
 }
 const isCachedExpired=(id:string)=>{
  const until=expiredRooms.get(id);
  if(until===undefined)return false;
  if(Date.now()>=until){expiredRooms.delete(id);return false;}
  return true;
 };
 const markExpired=(id:string)=>{
  if(expiredRooms.size>=EXPIRED_ROOM_CACHE_MAX){
   const oldest=expiredRooms.keys().next().value;
   if(oldest!==undefined)expiredRooms.delete(oldest);
  }
  expiredRooms.set(id,Date.now()+EXPIRED_ROOM_CACHE_TTL_MS);
 };
 return {async fetch(req,env){
  const url=new URL(req.url), {pathname:path,origin,searchParams}=url;
  const directoryRelease=env.CHATGPT_DIRECTORY==='1';
  const branding=resolveBranding(env.CHATGPT_DIRECTORY,env.BRANDING_MODE),clean=branding==='unbranded';
  if(path==='/health')return json({ok:true,game:clean?'MCP GP':'MCP Grand Prix',runtime:'cloudflare-workers',mode:'mock',physicsHz:120,snapshotHz:30,paidCalls:0});
  if(path==='/api/config')return json({hosted:true});
  if(directoryRelease&&(path===OWNER_LIVE_PATH||path===LIVE_PAIR_PATH||path===`${LIVE_PAIR_PATH}/claim`))return json({error:'Not found'},404);
  if(path===OWNER_LIVE_PATH)return handleOwnerLive(req,env,fetchKeys);
  if(path===LIVE_PAIR_PATH||path===`${LIVE_PAIR_PATH}/claim`)return handlePairing(req,env,id=>expiredRooms.delete(id));

  const allowCreate=()=>env.ROOM_CREATION.limit({key:req.headers.get('CF-Connecting-IP')??'local'});
  const allowMcpCreate=()=>{
   const limiter=env.MCP_ROOM_CREATION??env.ROOM_CREATION;
   const connectingIP=req.headers.get('CF-Connecting-IP')||'local';
   const session=path===SEP_EVENTS_PATH?null:req.headers.get('Mcp-Session-Id');
   if(session&&!allowSessionCreate(connectingIP))return Promise.resolve({success:false});
   const key=path===SEP_EVENTS_PATH?'sep-create:'+connectingIP:session||connectingIP;
   return limiter.limit({key});
  };
  if(path==='/api/default'&&req.method==='GET'||path==='/api/rooms'&&req.method==='POST'){
   if(path==='/api/rooms'&&req.headers.get('Origin')!==origin)return json({error:'Same-origin required'},403);
   if(!(await allowCreate()).success)return json({error:'Room creation limit'},429);
   const circuit=searchParams.get('circuit')??'monza';
   if(!isCircuit(circuit))return json({error:'Invalid circuit'},400);
   const matchup=searchParams.get('matchup')??'jev-vs-jev';
   if(!isMatchup(matchup))return json({error:'Invalid matchup'},400);
   const isDrive=path==='/api/rooms'&&searchParams.has('drive');const isWatch=path==='/api/rooms'&&searchParams.has('watch')&&!isDrive;const lapsParam=Number(searchParams.get('laps'));const laps=Number.isFinite(lapsParam)&&lapsParam>=1&&lapsParam<=20?Math.round(lapsParam):3;const created=await create(env,origin,matchup,circuit,isWatch||isDrive?1:4,path==='/api/rooms'&&(searchParams.has('solo')||(isDrive&&!searchParams.has('multiplayer'))),isDrive,laps,isWatch);expiredRooms.delete(created.links.room);return json(created.links);
  }

  if(path===MCP_REALTIME_PATH&&!voiceEnabled(env))return json({error:'Not found'},404);
  if(path==='/mcp'||path===MCP_APP_PATH||path===SEP_EVENTS_PATH||path===MCP_REALTIME_PATH){
   const sep=path===SEP_EVENTS_PATH,realtime=path===MCP_REALTIME_PATH;
   const eventsDisabled=path===MCP_APP_PATH||realtime;
   if(sep&&!sepEventsEnabled(env))return json({error:'Not found'},404);
   const requestOrigin=req.headers.get('Origin');
   if(sep&&requestOrigin&&requestOrigin!==origin)return json({error:'Invalid MCP origin'},403);
   const cors={'Access-Control-Allow-Origin':sep?origin:'*','Access-Control-Allow-Headers':`Content-Type, MCP-Protocol-Version, MCP-Session-Id, Mcp-Method, Mcp-Name${sep?', Authorization':''}`,'Access-Control-Allow-Methods':'POST, OPTIONS'};
   if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
   if(req.method!=='POST')return new Response('Use POST',{status:405,headers:cors});
   let raw:string|null;
   try{raw=await readSmallBody(req,MCP_BODY_LIMIT);}
   catch{return json({error:'Invalid MCP request body.'},400);}
   if(raw===null)return Response.json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'MCP request body is too large.'}},
    {status:413,headers:{...cors,...privateHeaders}});
   const mcpRequest=new Request(req.url,{method:req.method,headers:req.headers,body:raw,signal:req.signal});
   const rpc=parseJson(raw) as {
    jsonrpc?:unknown;id?:string|number;method?:string;params?:{name?:unknown;arguments?:{room?:unknown};_meta?:Record<string,unknown>};
   }|null;
   if(sep&&Array.isArray(rpc))return Response.json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Use one request per message.'}},{status:400,headers:cors});
   if(sep&&rpc?.jsonrpc==='2.0'){
    const headerError=sepEventHeaderError(req,rpc);
    if(headerError)return new Response(headerError.body,{status:400,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
   }
   if(path==='/mcp'&&rpc?.jsonrpc==='2.0'&&['events/list','events/subscribe','events/unsubscribe','events/stream'].includes(rpc.method??'')){
    const id=rpc.id;
    if(typeof id!=='string'&&typeof id!=='number')return Response.json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'An event request needs an ID.'}},{headers:cors,status:400});
    if(rpc.method==='events/list')return Response.json({jsonrpc:'2.0',id,result:{events:[strategyEventDefinition]}},{headers:cors});
    if(rpc.method==='events/subscribe'||rpc.method==='events/unsubscribe'){
     const subscribing=rpc.method==='events/subscribe';
     const parsed=(subscribing?subscribeInput:unsubscribeInput).safeParse(rpc.params);
     if(!parsed.success)return Response.json({jsonrpc:'2.0',id,error:{code:-32602,message:'Use the race event filter and a ChatGPT MCP Events webhook.'}},{headers:cors});
     const result=await roomStub(env,parsed.data.arguments.room).fetch(new Request(`${origin}/internal-strategy-${subscribing?'subscribe':'unsubscribe'}`,{
      method:'POST',body:JSON.stringify(parsed.data),
     }));
     return Response.json({jsonrpc:'2.0',id,...await result.json<object>()},{headers:{...cors,'Cache-Control':'no-store'}});
    }
    // Older open widgets stop polling when their former stream returns 403.
    return Response.json({jsonrpc:'2.0',id,error:{code:-32024,message:'Subscribe through native MCP Events in ChatGPT Work.'}},{headers:cors,status:403});
   }
   const authenticated=sep&&sepRequestAuthorized(req,env);
   if(sep&&!authenticated&&rpc?.jsonrpc==='2.0'&&rpc.method==='tools/call'){
    return Response.json({jsonrpc:'2.0',id:rpc.id??null,error:{code:-32024,message:SEP_AUTH_REQUIRED}},
     {status:401,headers:{...cors,'WWW-Authenticate':'Bearer','Cache-Control':'no-store'}});
   }
   const credentialHeaders=authenticated?{Authorization:`Bearer ${env.SEP_EVENTS_AUTH_TOKEN}`}:undefined;
   const strategyQuery=sep?'?sep=1':eventsDisabled?'?app=1':'';
   const drivenRoom=async()=>{
    const response=await roomStub(env,await voiceCaller(req.headers)).fetch(new Request(`${origin}/internal-voice-line`));
    return response.ok?(await response.json<{room:string}>()).room:null;
   };
   const factory=()=>createRaceMcp(origin,{
    realtime:realtime?{
     call:async(offer:string,seat?:VoiceSeat)=>{
      const room=seat?.room??await drivenRoom();
      if(!room)throw new Error(NO_DRIVER);
      const response=await roomStub(env,room).fetch(new Request(`${origin}/internal-voice-call`,{method:'POST',body:JSON.stringify({offer,key:seat?.key})}));
      const {answer,error}=await response.json<{answer?:string;error?:string}>();
      if(!answer)throw new Error(response.status===404?NO_DRIVER:error);
      return answer;
     },
     describe:async()=>{
      const room=await drivenRoom();
      if(!room)return null;
      const response=await roomStub(env,room).fetch(new Request(`${origin}/internal-voice-telemetry`));
      return response.ok?(await response.json<{text:string|null}>()).text:null;
     },
     // Relays cost money, so only for somebody who drives.
     iceServers:async()=>env.CF_TURN_KEY_ID&&await drivenRoom()?turnServers(env):undefined,
    }:undefined,
    sepEvents:sep,eventsDisabled,
    directoryRelease,branding,
    replayCatalog:async()=>{
     if(clean)return relayCatalog;
     const asset=async(name:string)=>{
      const response=await env.ASSETS.fetch(new Request(origin+'/replays/'+name+'.json'));
      return response.ok?response.json<ReplayRace[]>():[];
     };
     const [bundled,archive]=await Promise.all([asset('index'),asset('archive')]);
     return replayCatalog(bundled,archive);
    },
    startReplay:async input=>{
     if(clean&&!isRelayScenario(input.race))throw new RaceServiceError('Choose a race from the available replay catalog.');
     if(!(await allowMcpCreate()).success)throw new RaceServiceError('Room creation limit reached. Try again shortly.');
     const room=crypto.randomUUID();
     const created=await roomStub(env,room).fetch(new Request(`${origin}/internal-replay-create?room=${room}${sep?'&sep=1':''}`,{
      method:'POST',body:JSON.stringify(input),
     }));
     if(!created.ok)throw new RaceServiceError(created.status===404?'This historical race is unavailable.':'Could not open the historical replay.');
     return created.json<ReplayBenchmarkAccess>();
    },
    liveAvailable:!directoryRelease&&livePairingAvailable(env),
    liveOptions:directoryRelease?undefined:{provider:liveAvailable(env),chatgpt:liveAvailable(env,'jev-vs-jev','chatgpt'),luna:liveAvailable(env,'jev-vs-luna')},
    startChatPractice:async (circuit,laps,driver='autopilot')=>{
     if(!(await allowMcpCreate()).success)throw new RaceServiceError('Room creation limit reached. Try again shortly.');
     const room=crypto.randomUUID();
     expiredRooms.delete(room);
     const lapQuery=laps!==undefined?`&laps=${laps}`:'';
     const driverQuery=`&driver=${driver}`;
     const started=await roomStub(env,room).fetch(new Request(`${origin}/internal-chat-practice?room=${room}&circuit=${circuit}${lapQuery}${driverQuery}${strategyQuery.replace('?','&')}`,{method:'POST'}));
     if(!started.ok)throw new RaceServiceError(eventsDisabled?'Unable to create a strategy practice race.':'Unable to create a ChatGPT strategy race.');
     return started.json<StrategySeatAccess>();
    },
    joinChatPractice:async({room,key},driver='autopilot')=>{
     const joined=await roomStub(env,room).fetch(new Request(`${origin}/internal-chat-seat${strategyQuery}`,{method:'POST',body:JSON.stringify({key,driver})}));
     return joined.ok?joined.json<StrategySeatAccess&{circuit:CircuitId}>():null;
    },
    strategyEvent:async(room,eventId,team)=>{
     const result=await roomStub(env,room).fetch(new Request(`${origin}/internal-strategy-event${strategyQuery}`,{
      method:'POST',headers:credentialHeaders,body:JSON.stringify({room,...(eventId?{event_id:eventId}:{}),...(team?{team}:{})}),
     }));
     return result.ok?result.json<LiveStrategyRead|ReplayStrategyEvent>():null;
    },
    submitStrategy:async input=>{
     const result=await roomStub(env,input.room).fetch(new Request(`${origin}/internal-strategy-radio${strategyQuery}`,{
      method:'POST',headers:credentialHeaders,body:JSON.stringify(input),
     }));
     return result.json<{team:'a'|'b';line:string}|{error:string}>();
    },
    watchLive:async ({room,key})=>{
     const response=await roomStub(env,room).fetch(new Request(`${origin}/internal-watch`,{method:'POST',body:key}));
     return response.ok?response.json<RaceState>():null;
    },
    html:async()=>{
     const response=await env.ASSETS.fetch(new Request(`${origin}/mcp/mcp-app.html`));
     if(!response.ok)throw new Error('Build MCP resource first');
     return response.text();
    },
   });
   let response:Response;
   if(sep){
    response=await createMcpHandler(()=>{
     const server=factory();
     registerSepEvents(server,authenticated,async(input,method)=>{
      const result=await roomStub(env,input.arguments.room).fetch(new Request(`${origin}/internal-sep-${method}`,{
       method:'POST',headers:credentialHeaders,body:JSON.stringify(input),
      }));
      return result.json();
     });
     return server;
    // Default legacy fallback: 2025-era clients (e.g. MCP Apps hosts that still send initialize) negotiate down instead of getting -32022.
    }).fetch(mcpRequest);
   }else if(await isLegacyRequest(mcpRequest,rpc)){
    const server=factory(),transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    try{
     await server.connect(transport);
     response=await transport.handleRequest(mcpRequest);
    }finally {await server.close();}
   }else{
    response=await createMcpHandler(factory,{legacy:'reject'}).fetch(mcpRequest);
   }
   const headers=new Headers(response.headers);
   for(const [key,value] of Object.entries(cors))headers.set(key,value);
   headers.set('Cache-Control','no-store');
   // MCP Events is a draft capability and isn't in the SDK's handshake schema yet.
   if(path==='/mcp'&&response.ok&&(rpc?.method==='initialize'||rpc?.method==='server/discover')){
    const body=await response.json() as {result?:{capabilities?:Record<string,unknown>}};
    if(body.result?.capabilities)body.result.capabilities.events={};
    headers.delete('Content-Length');
    return Response.json(body,{status:response.status,headers});
   }
   return new Response(response.body,{status:response.status,headers});
  }

  const replayAssetHeaders={'Access-Control-Allow-Origin':'*','Cross-Origin-Resource-Policy':'cross-origin'};
  if(clean&&path==='/replays/archive.json')return Response.json([],{headers:{...privateHeaders,...replayAssetHeaders}});
  if(clean&&path.startsWith('/replays/')){
   if(path==='/replays/index.json')return Response.json(relayCatalog,{headers:replayAssetHeaders});
   const match=/^\/replays\/(\d+)(?:-positions)?\.json$/.exec(path);
   if(!match||!isRelayScenario(match[1]))return Response.json({error:'Practice replay unavailable'},{status:404,headers:replayAssetHeaders});
  }
  const archived=archiveRequest(path);
  if(archived&&req.method==='GET')return clean?Response.json({error:'Replay unavailable'},{status:404,headers:{...privateHeaders,'Access-Control-Allow-Origin':'*'}}):serveArchive(url,archived);
  const replayMatch=path.match(/^\/api\/replay-benchmarks\/([^/]+)\/(status|next)$/);
  if(replayMatch&&isRoomId(replayMatch[1])){
   const [,room,action]=replayMatch;
   if(req.method==='OPTIONS')return new Response(null,{status:204,headers:replayControlHeaders});
   const authorization=req.headers.get('Authorization');
   if(!isReplayAuthorization(authorization)||(action==='next'?req.method!=='POST':req.method!=='GET')){
    return Response.json({error:'Replay controller required.'},{status:403,headers:{...privateHeaders,...replayControlHeaders}});
   }
   const response=await roomStub(env,room).fetch(new Request(`${origin}/internal-replay-${action}`,{method:req.method,headers:{Authorization:authorization!}}));
   const headers=new Headers(response.headers);
   for(const [k,v] of Object.entries(replayControlHeaders))headers.set(k,v);
   return new Response(response.body,{status:response.status,headers});
  }

  const match=path.match(/^\/api\/rooms\/([^/]+)\/(info|links|status|ws|driver-key|strategy-configure|strategy-stop)$/);
  if(match&&isRoomId(match[1])){
   const [,roomId,endpoint]=match;
   if(directoryRelease&&endpoint==='driver-key')return Response.json({error:'Custom drivers are unavailable.'},{status:404,headers:roomControlHeaders});
   if(endpoint==='driver-key'||endpoint==='strategy-configure'||endpoint==='strategy-stop'){
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:roomControlHeaders});
    if(req.method!=='POST')return Response.json({error:'Use POST'},{status:405,headers:roomControlHeaders});
    if(isCachedExpired(roomId))return Response.json({error:'Race expired'},{status:404,headers:{...roomControlHeaders,...privateHeaders,'X-Race-Expired':'1'}});
    const response=await roomStub(env,roomId).fetch(req);
    if(response.headers.get('X-Race-Expired')==='1')markExpired(roomId);
    const headers=new Headers(response.headers);
    for(const [k,v] of Object.entries(roomControlHeaders))headers.set(k,v);
    return new Response(response.body,{status:response.status,headers});
   }
   if(endpoint!=='ws'&&req.method!=='GET')return json({error:'Use GET'},405);
   if(endpoint==='ws'&&req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'WebSocket upgrade required'},426);
   if(isCachedExpired(roomId))return expiredResponse();
   const response=await roomStub(env,roomId).fetch(req);
   if(response.headers.get('X-Race-Expired')==='1')markExpired(roomId);
   return response;
  }
  if(path.startsWith('/api/')||path.startsWith('/internal')||path.startsWith('/owner/'))return json({error:'Not found'},404);
  if(path.startsWith('/mcp/assets/')){
   let response=await env.ASSETS.fetch(req),stale=false;
   // MCP Apps hosts cache the ui:// page, which can outlive a deploy's hashed entry files: serve the current ones.
   const entry=!response.ok&&path.match(/^\/mcp\/assets\/(mcp-app|event-log-view)-[\w-]{8}\.(js|css)$/);
   if(entry){
    const page=await env.ASSETS.fetch(new Request(`${origin}/mcp/mcp-app.html`));
    const current=page.ok?(await page.text()).match(new RegExp(`\\./assets/(${entry[1]}-[\\w-]{8}\\.${entry[2]})"`))?.[1]:undefined;
    if(current){response=await env.ASSETS.fetch(new Request(`${origin}/mcp/assets/${current}`));stale=response.ok;}
   }
   const headers=new Headers(response.headers);
   headers.set('Access-Control-Allow-Origin','*');
   headers.set('Cross-Origin-Resource-Policy','cross-origin');
   if(response.ok)headers.set('Cache-Control',stale?'public, max-age=300':'public, max-age=31536000, immutable');
   return new Response(response.body,{status:response.status,headers});
  }
  if(path.startsWith('/replays/')){
   const response=await env.ASSETS.fetch(req);
   if(clean&&(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))){
    return Response.json(practiceAsset(path.slice('/replays/'.length,-5)),{headers:replayAssetHeaders});
   }
   const headers=new Headers(response.headers);
   for(const [k,v] of Object.entries(replayAssetHeaders))headers.set(k,v);
   return new Response(response.body,{status:response.status,headers});
  }
  const asset=await env.ASSETS.fetch(req);
  if(clean&&asset.headers.get('Content-Type')?.includes('text/html')){
   const headers=new Headers(asset.headers);headers.delete('Content-Length');
   return new Response(brandHtml(await asset.text(),directoryRelease,branding),{status:asset.status,headers});
  }
  return asset;
 }};
}

export default createWorker();

function parseJson(text:string):unknown{
 try{return JSON.parse(text);}catch{return null;}
}

interface SavedStrategySeat {key:string;subscriptionKey?:string;webhook?:StrategyWebhook;sep?:true;sepWebhook?:SepStrategyWebhook}
type PeerAttachment=Pick<Peer,'team'|'role'|'owner'|'joined'|'eventLog'|'voice'> & {connectedAt?:number;lastSeen?:number;caller?:string};
type RoomSocket={peer:Peer;caller?:string;connectedAt:number;windowStart:number;messages:number};
interface StrategySeat extends SavedStrategySeat {
 webhookVerification?:{url:string};
 webhookAbort?:AbortController;
 sepQueue?:Promise<void>;
}

const strategyWebhook=(seat:SavedStrategySeat|undefined)=>seat?.sep?seat.sepWebhook:seat?.webhook;
type SepVerificationReply={failure:CallbackFailure|null}|{error:{code:number;message:string;data?:object}};

interface Saved {
 speed?:number;solo?:boolean;drive?:boolean;driveLobby?:boolean;watchMode?:boolean;driverMode?:RaceRoom['driverMode'];engineerMode?:RaceRoom['engineerMode'];matchup?:Matchup;id:string;origin:string;race:Race;tokens:RaceRoom['tokens'];mcpToken:string;expiresAt:number;
 intents:RaceState['intents'];engineerCalls:RaceState['engineerCalls'];
 live?:{phase:LivePhase;key:string;deadline:number;lobbyDeadline?:number;strategyPractice?:boolean;strategyOnDemand?:boolean;guestInviteKey?:string;subscriptionKey?:string;webhook?:StrategyWebhook;strategySeats?:Partial<Record<Team,SavedStrategySeat>>;
  state:Pick<RaceState,'players'|'mode'|'paidCalls'|'driverStats'|'decisions'|'latestChatRadio'|'driverConsultRadio'|'guestChatStrategy'>};
}

export class GameRoom extends DurableObject<Env> {
 private room:RaceRoom|null=null;
 private replay?:ReplayBenchmark;
 private peers=new Map<WebSocket,RoomSocket>();
 private peerSweepAt=0;
 private timer:ReturnType<typeof setInterval>|null=null;
 private prev=Date.now();
 private accumulator=0;
 private broadcastAt=0;
 private checkpointAt=0;
 private pairing?:{challenge:string;expiresAt:number;chat:boolean};
 private strategySeats:Partial<Record<Team,StrategySeat>>={};
 private sepVerifiedUntil=0;
 private sepVerification?:Promise<SepVerificationReply>;
 private strategyDeliveries:{orders:Partial<Record<Team,string>>;questions:Partial<Record<Team,string>>}={orders:{},questions:{}};
 private guestInviteKey?:string;
 private liveDeadline=0;
 private lobbyDeadline=0;
 private emptyViewersSince:number|null=null;
 private lastStrategyRadioAt=0;
 private consecutiveWebhookFailures:Partial<Record<Team,number>>={};
 private liveAbort?:AbortController;

 constructor(ctx:DurableObjectState,env:Env){
  super(ctx,env);
  if(typeof ctx.setWebSocketAutoResponse==='function'&&typeof WebSocketRequestResponsePair==='function'){
   ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}','{"type":"pong"}'));
  }
  void ctx.blockConcurrencyWhile(async()=>{
   const replay=await ctx.storage.get<SavedReplay>('replay');
   if(replay){
    if(replay.expiresAt>Date.now()&&(resolveBranding(this.env.CHATGPT_DIRECTORY,this.env.BRANDING_MODE)==='branded'||isRelayScenario(replay.race))){
     const timing=await ctx.storage.get<ReplayTiming>('replay-timing')??await this.loadReplay(replay.race,replay.origin??'https://replay-assets.local');
     if(timing)this.replay=new ReplayBenchmark(replay,timing,this.replayTransport());
    }
    return;
   }
   this.pairing=await ctx.storage.get<typeof this.pairing>('pairing');
   const saved=await ctx.storage.get<Saved>('race');
   if(!saved)return;
   const waiting=saved.live?.phase==='running'&&saved.race.phase==='lobby'&&Date.now()<saved.live.deadline;
   const paidLobby=waiting&&!saved.live?.strategyPractice&&saved.solo===true&&saved.live?.strategySeats?.a?.subscriptionKey&&
    liveAvailable(this.env,'jev-vs-jev','chatgpt');
   const room=this.room=paidLobby?this.createPaidRace(saved.id,saved.origin,'jev-vs-jev',saved.race.circuit,true)
    :new RaceRoom(saved.id,saved.origin,{JEV_MOCK:'1'},saved.speed??4,saved.matchup??'jev-vs-jev',{},saved.race.circuit??'monza',saved.solo??false,saved.race.laps??3,saved.drive??false,saved.watchMode??false,saved.driveLobby??saved.drive??false);
   Object.assign(room.tokens,saved.tokens);
   room.mcpToken=saved.mcpToken;
   room.race={...saved.race,field:saved.race.field??(saved.race.phase==='lobby'?room.race.field:[]),circuit:saved.race.circuit??'monza'};
   room.expiresAt=saved.expiresAt;
   if(saved.driverMode)room.driverMode={...saved.driverMode};
   if(saved.engineerMode)room.engineerMode={...saved.engineerMode};
   room.intents=saved.intents;
   room.engineerCalls=saved.engineerCalls;
   let interrupted=false;
   if(saved.live){
    const {phase,key,deadline,state}=saved.live;
    // Restore unstarted lobbies so the host can still choose when to start.
    const restoreLobby=waiting&&(saved.live.strategyPractice||paidLobby);
    interrupted=phase==='running'&&!restoreLobby;
    room.live=interrupted?'interrupted':phase;
    room.viewerKey=key;
    room.strategyPractice=saved.live.strategyPractice;
    room.strategyOnDemand=saved.live.strategyOnDemand;
    this.guestInviteKey=saved.live.guestInviteKey;
    this.strategySeats=saved.live.strategySeats??(saved.live.subscriptionKey?{
     a:{key:newLiveKey(),subscriptionKey:saved.live.subscriptionKey,webhook:saved.live.webhook},
    }:{});
    room.strategyDriverKeys={
     ...(this.strategySeats.a?{a:this.strategySeats.a.key}:{}),
     ...(this.strategySeats.b?{b:this.strategySeats.b.key}:{}),
    };
    room.guestChatStrategy=state.guestChatStrategy;
    room.players=saved.live.strategyPractice
     ?{a:{...state.players.a,mock:true,provider:'mock'},b:{...state.players.b,mock:true,provider:'mock'}}
     :state.players;
    room.mode=saved.live.strategyPractice?'mock':state.mode;
    room.paidCalls=state.paidCalls;
    room.driverStats=state.driverStats;
    room.decisions=state.decisions;
    room.latestChatRadio=state.latestChatRadio;
    room.driverConsultRadio=state.driverConsultRadio;
    this.liveDeadline=deadline;
    this.lobbyDeadline=saved.live.lobbyDeadline??0;
    if(restoreLobby)for(const team of TEAMS){
     const seat=this.strategySeats[team];
     if(!seat||(team==='b'&&!room.strategyOnDemand&&!strategyWebhook(seat)))continue;
     this.activateStrategySeat(team,seat);
     if((strategyWebhook(seat)?.expiresAt??0)>Date.now()){
      seat.webhookAbort=new AbortController();
      this.setWebhookStatus(team,'connected');
     }
    }
   }
   for(const ws of ctx.getWebSockets()){
    if(ws.readyState!==undefined&&ws.readyState!==1)continue;
    const meta=ws.deserializeAttachment() as PeerAttachment|null;
    this.attach(ws,meta);
   }
   if(interrupted){
    this.lobbyDeadline=0;
    this.closeStrategyWebhooks();
    this.tightenFinishedExpiry();
    await this.save();
   }
   if(room.live)room.broadcast();
   else this.activate();
  });
 }

 protected outbound(input:Parameters<typeof fetch>[0],init?:RequestInit){
  return fetch(input,init);
 }

 protected resolveCallback(hostname:string){
  return resolveSepCallback(hostname);
 }

 private readonly outboundSep=sepCallbackTransport(this.outbound.bind(this),this.resolveCallback.bind(this));

 private attach(ws:WebSocket,meta?:PeerAttachment|null){
  const peer=this.room!.add((message,raw)=>{
   try{ws.send(raw??JSON.stringify(message));}catch{/* The close event releases disconnected peers. */}
  },()=>this.disconnect(ws,1000,'Seat replaced'));
  if(meta){
   peer.team=meta.team;
   peer.role=meta.role;
   peer.owner=meta.owner;
   peer.joined=meta.joined;
   peer.eventLog=meta.eventLog;
   peer.voice=meta.voice;
   if(peer.team&&peer.voice==='connected')this.room!.setVoiceEngineer(peer.team,true);
   peer.lastSeen=meta.lastSeen??meta.connectedAt??Date.now();
  }
  const now=Date.now();
  const socket:RoomSocket={peer,caller:meta?.caller,connectedAt:meta?.connectedAt??now,windowStart:now,messages:0};
  this.peers.set(ws,socket);
  const sweep=meta?now:now+SOCKET_JOIN_TIMEOUT_MS;
  this.peerSweepAt=Math.min(this.peerSweepAt||Infinity,sweep);
  if(peer.joined)this.emptyViewersSince=null;
  return socket;
 }

 private savePeer(ws:WebSocket,{peer:{team,role,owner,joined,eventLog,voice,lastSeen},caller,connectedAt}:RoomSocket){
  const attachment:PeerAttachment={team,role,owner,joined,eventLog,voice,caller,connectedAt,lastSeen};
  ws.serializeAttachment(attachment);
 }

 private disconnect(ws:WebSocket,code:number,reason:string){
  this.webSocketClose(ws);
  try{ws.close(code,reason);}catch{/* Socket already closed. */}
 }

 private async scheduleAlarm(){
  const deadlines=[this.room?.expiresAt,this.lobbyDeadline,this.room?.live==='running'?this.liveDeadline:0,this.peerSweepAt,this.pairing?.expiresAt];
  const deadline=Math.min(...deadlines.filter((value):value is number=>Boolean(value)));
  if(Number.isFinite(deadline))await this.ctx.storage.setAlarm(deadline);
 }

 private sweepPeers(now:number){
  let next=Infinity;
  for(const [ws,{peer,connectedAt}] of this.peers){
   const lastAutoPing=this.ctx.getWebSocketAutoResponseTimestamp?.(ws)?.getTime()??0;
   const deadline=peer.joined?Math.max(peer.lastSeen,lastAutoPing)+SOCKET_HEARTBEAT_MS:connectedAt+SOCKET_JOIN_TIMEOUT_MS;
   if(now>=deadline)this.disconnect(ws,SOCKET_HEARTBEAT_CLOSE_CODE,'Heartbeat lost');
   else next=Math.min(next,deadline);
  }
  this.peerSweepAt=Number.isFinite(next)?next:0;
 }

 private save(){
  const room=this.room!;
  const strategySeats:Partial<Record<Team,SavedStrategySeat>>={};
  for(const team of TEAMS){
   const seat=this.strategySeats[team];
   if(seat)strategySeats[team]={key:seat.key,subscriptionKey:seat.sep?undefined:seat.subscriptionKey,webhook:seat.webhook,sep:seat.sep,sepWebhook:seat.sepWebhook};
  }
  const driverMode={...room.driverMode};
  if(!room.live)for(const team of TEAMS)if(room.hasCustomDriver(team))driverMode[team]='autopilot';
  const saved:Saved={
   speed:room.speed,solo:room.solo,drive:room.drive,driveLobby:room.driveLobby,watchMode:room.watchMode,driverMode,engineerMode:room.engineerMode,matchup:room.matchup,id:room.id,origin:room.origin,race:room.race,tokens:room.tokens,
   mcpToken:room.mcpToken,expiresAt:room.expiresAt,intents:room.intents,engineerCalls:room.engineerCalls,
   live:room.live?{phase:room.live,key:room.viewerKey!,deadline:this.liveDeadline,lobbyDeadline:this.lobbyDeadline||undefined,strategyPractice:room.strategyPractice,strategyOnDemand:room.strategyOnDemand,guestInviteKey:this.guestInviteKey,
    strategySeats,state:{
    players:room.players,mode:room.mode,paidCalls:room.paidCalls,driverStats:room.driverStats,decisions:room.decisions,
    latestChatRadio:room.latestChatRadio,driverConsultRadio:room.driverConsultRadio,guestChatStrategy:room.guestChatStrategy,
   }}:undefined,
  };
  return this.ctx.storage.put('race',saved);
 }

 private stopClock(){
  if(this.timer)clearInterval(this.timer);
  this.timer=null;
 }

 private tightenFinishedExpiry(){
  const room=this.room;
  if(!room)return;
  const nextExpiry=Math.min(room.expiresAt,Date.now()+FINISHED_GRACE_MS);
  if(nextExpiry<room.expiresAt){
   room.expiresAt=nextExpiry;
   this.ctx.waitUntil(this.scheduleAlarm().catch(()=>{}));
  }
 }

 private async expireNow(){
  this.stopClock();
  this.liveAbort?.abort();
  this.room?.dispose();
  this.closeStrategyWebhooks();
  this.room=null;
  for(const ws of this.peers.keys())this.disconnect(ws,ROOM_EXPIRED_CLOSE_CODE,'Room expired');
  this.peerSweepAt=0;
  this.replay?.dispose();
  this.replay=undefined;
  this.pairing=undefined;
  await this.ctx.storage.deleteAlarm();
  await this.ctx.storage.deleteAll();
 }

 private finishLive(phase:Exclude<LivePhase,'running'>){
  const room=this.room!;
  if(room.live!=='running')return;
  this.stopClock();
  this.lobbyDeadline=0;
  this.liveAbort?.abort();
  this.closeStrategyWebhooks();
  room.finishLive(phase);
  this.tightenFinishedExpiry();
 }

 private closeStrategyWebhooks(){
  for(const seat of Object.values(this.strategySeats)){
   seat.webhookAbort?.abort();
   seat.webhookVerification=undefined;
   if(seat.sepWebhook&&seat.sepWebhook.expiresAt>Date.now()){
    this.ctx.waitUntil(postSepTermination(this.outboundSep,seat.sepWebhook));
   }
   seat.webhook=undefined;
   seat.sepWebhook=undefined;
  }
 }

 private activate(confirmed=false){
  const room=this.room;
  if(this.timer||!room||room.race.phase==='lobby'||room.race.phase==='finished'||(room.live&&(!confirmed||room.live!=='running')))return;
  const seats=room.connected();
  if(!seats.a||!seats.b||(!room.live&&this.peers.size===0))return;
  this.prev=Date.now();
  this.timer=setInterval(()=>{
   const now=Date.now();
   if(room.live&&(now>=this.liveDeadline||room.paidCalls>=LIVE_CALL_LIMIT)){
    this.finishLive(now>=this.liveDeadline?'time-limit':'call-limit');
    this.ctx.waitUntil(this.save());
    return;
   }
   const guest=this.strategySeats.b;
   const guestWebhook=strategyWebhook(guest);
   if(guest&&guestWebhook&&guestWebhook.expiresAt<=now){
    guest.webhookAbort?.abort();
    guest.webhook=undefined;
    guest.sepWebhook=undefined;
    room.releaseGuestStrategy();
   }
   if(room.strategyPractice&&room.live==='running'){
    const hasActiveWebhook=TEAMS.some(t=>(strategyWebhook(this.strategySeats[t])?.expiresAt??0)>now);
    if(![...this.peers.values()].some(socket=>socket.peer.joined)){
     if(this.emptyViewersSince===null)this.emptyViewersSince=now;
     if(!hasActiveWebhook||(now-this.emptyViewersSince>=STRATEGY_IDLE_STOP_MS&&now-this.lastStrategyRadioAt>=STRATEGY_IDLE_STOP_MS)){
      this.finishLive('stopped');
      this.ctx.waitUntil(this.save());
      return;
     }
    }else{
     this.emptyViewersSince=null;
    }
   }
   this.accumulator+=Math.min(.25,(now-this.prev)/1000)*room.speed;
   this.prev=now;
   const steps=Math.min(120,Math.floor(this.accumulator*120));
   this.accumulator%=1/120;
   room.tick(steps,now);
   if(now-this.broadcastAt>=30){
    room.broadcast();
    this.broadcastAt=now;
   }
   const connected=room.connected();
   if(!connected.a||!connected.b||(!room.live&&this.peers.size===0)||room.race.phase==='lobby'||room.race.phase==='finished'){
    this.stopClock();
    if(room.live)this.finishLive('finished');
    else if(room.race.phase==='finished')this.tightenFinishedExpiry();
    this.ctx.waitUntil(this.save());
   }else if(now-this.checkpointAt>15_000){
    this.ctx.waitUntil(this.save().catch(()=>{}));
    this.checkpointAt=now;
   }
  },33);
 }

 private controls():LiveControls{
  const room=this.room!;
  return {room:room.id,key:room.viewerKey!,phase:room.live!};
 }

 private paired(challenge?:string){
  return this.pairing&&this.pairing.expiresAt>Date.now() &&
   (challenge===undefined||sameCredential(challenge,this.pairing.challenge));
 }

 private async startLive(req:Request,url:URL){
  const id=url.searchParams.get('room');
  const {challenge,circuit,matchup,strategist='provider'}=await req.json() as {challenge:unknown;circuit:unknown;matchup:unknown;strategist?:LiveStrategist};
  if(this.room?.live)return this.paired(typeof challenge==='string'?challenge:'')?json(this.controls()):json({error:'Pairing expired'},410);
  if(this.room||!isRoomId(id)||!isLiveKey(challenge)||!this.paired(challenge))return json({error:'Pairing expired'},410);
  if(!isCircuit(circuit)||!isMatchup(matchup))return json({error:'Invalid race options'},400);
  if(strategist!=='provider'&&(strategist!=='chatgpt'||!this.pairing?.chat))return json({error:'Strategist not available for this pairing'},400);
  const solo=strategist==='chatgpt',driverMatchup=solo?'jev-vs-jev':matchup;
  if(!liveAvailable(this.env,driverMatchup,strategist))return json({error:'Live racing is unavailable'},503);

  const room=this.room=this.createPaidRace(id,url.origin,driverMatchup,circuit,solo);
  if(strategist==='chatgpt'){
   this.strategySeats.a=this.newStrategySeat();
   this.activateStrategySeat('a',this.strategySeats.a);
  }
  return this.prepareLiveRace(room,{start:strategist==='provider'});
 }

 private createPaidRace(id:string,origin:string,matchup:Matchup,circuit:CircuitId,solo:boolean){
  const abort=this.liveAbort=new AbortController();
  const guardedFetch:typeof fetch=async(input,init)=>{
   if(room.live!=='running'||abort.signal.aborted||Date.now()>=this.liveDeadline||room.paidCalls>=LIVE_CALL_LIMIT){
    throw new Error('Live race request limit');
   }
   room.paidCalls++;
   const signal=init?.signal??(input instanceof Request?input.signal:null);
   return this.outbound(input,{...init,redirect:'manual',signal:signal?AbortSignal.any([signal,abort.signal]):abort.signal});
  };
  const room=new RaceRoom(id,origin,raceProviders(this.env),solo?2:4,matchup,
   {jev:guardedFetch,luna:guardedFetch,engineer:guardedFetch},circuit,solo);
  const minimum=LIVE_DRIVER_INTERVAL_MS;
  for(const driver of Object.values(room.players))driver.intervalMs=Math.max(minimum,driver.intervalMs);
  return room;
 }

 private async prepareLiveRace(room:RaceRoom,{start=false}={}){
  room.live='running';
  room.viewerKey=newLiveKey();
  const now=Date.now();
  this.liveDeadline=now+(room.strategyPractice?strategyTimeBudgetMs(room.race.laps):LIVE_TIME_MS);
  this.lobbyDeadline=!start&&room.strategyPractice?now+STRATEGY_LOBBY_TTL_MS:0;
  room.expiresAt=this.liveDeadline+FINISHED_GRACE_MS;
  if(start)room.start();
  try{
   await this.scheduleAlarm();
   await this.save();
  }catch{
   this.finishLive('interrupted');
   return json({error:'Unable to prepare race'},503);
  }
  if(start)this.activate(true);
  return json({...this.controls(),...(room.strategyPractice?this.strategySeatAccess('a'):{})});
 }

 private startChatPractice(url:URL){
  const id=url.searchParams.get('room'),circuit=url.searchParams.get('circuit');
  if(this.room||this.paired()||!isRoomId(id)||!isCircuit(circuit))return json({error:'Invalid strategy race'},400);
  // This path never reads provider bindings or installs server-billed transports.
  const lapsParam=Number(url.searchParams.get('laps'));
  const laps=Number.isFinite(lapsParam)&&lapsParam>=3&&lapsParam<=CHAT_STRATEGY_MAX_LAPS?Math.round(lapsParam):CHAT_STRATEGY_LAPS;
  const rawDriver=url.searchParams.get('driver');
  const driver=isStrategyDriver(rawDriver)?rawDriver:'autopilot';
  const room=this.room=new RaceRoom(id,url.origin,{JEV_MOCK:'1'},1,'jev-vs-jev',{},circuit,true,laps);
  room.strategyPractice=true;
  if(url.searchParams.get('app')==='1')room.strategyOnDemand=true;
  room.driverMode.b='autopilot';
  room.setStrategyDriverMode('a',driver);
  this.guestInviteKey=newLiveKey();
  this.strategySeats.a=room.strategyOnDemand?{key:newLiveKey()}:this.newStrategySeat(url.searchParams.get('sep')==='1');
  room.strategyDriverKeys={a:this.strategySeats.a.key};
  this.activateStrategySeat('a',this.strategySeats.a);
  return this.prepareLiveRace(room);
 }

 private newStrategySeat(sep=false):StrategySeat{
  return {key:newLiveKey(),...(sep?{sep:true}:{subscriptionKey:newLiveKey()})};
 }

 private strategySeatAccess(team:Team){
  const seat=this.strategySeats[team]!;
  const mode=this.room!.driverMode[team];
  return {
   strategyKey:seat.key,
   subscriptionKey:seat.sep?undefined:seat.subscriptionKey,
   laps:this.room!.race.laps,
   driver:isStrategyDriver(mode)?mode:'autopilot',
   ...(team==='a'?{guestInviteKey:this.guestInviteKey}:{}),
  };
 }

 private setWebhookStatus(team:Team,status:RaceState['strategyWebhook']){
  if(team==='a')this.room!.strategyWebhook=status;
  else this.room!.guestStrategyWebhook=status;
 }

 private activateStrategySeat(team:Team,seat:StrategySeat){
  const room=this.room!,existing=room.strategyFor(team);
  if(existing)return existing;
  const usesWebhook=seat.sep||seat.subscriptionKey;
  const events=room.enableChatStrategy(usesWebhook?WEBHOOK_STRATEGY_RESPONSE_MS:undefined,team);
  if(usesWebhook){
   this.setWebhookStatus(team,'waiting');
   events.subscribe((event,issuedAt)=>{
    const subscription=strategyWebhook(seat);
    if(subscription&&subscription.expiresAt>Date.now()){
     this.strategyDeliveries[event.driverQuestion?'questions':'orders'][team]=event.event_id;
     this.setWebhookStatus(team,'connected');
     this.ctx.waitUntil(seat.sepWebhook===subscription
      ?this.deliverSepStrategy(team,seat,subscription,event,issuedAt)
      :this.deliverStrategy(team,seat,subscription,event));
    }else this.setWebhookStatus(team,'waiting');
   });
  }
  return events;
 }

 private async deliverSepStrategy(team:Team,seat:StrategySeat,subscription:SepStrategyWebhook,event:StrategyEventNotice&{event_id:string},issuedAt:number){
  const signal=seat.webhookAbort!.signal;
  const delivered=await postSepStrategyEvent(this.outboundSep,subscription,event,issuedAt,signal);
  const room=this.room!;
  if(signal.aborted||seat.sepWebhook!==subscription||room.live!=='running'||this.strategyDeliveries[event.driverQuestion?'questions':'orders'][team]!==event.event_id)return;
  this.setWebhookStatus(team,delivered?'delivered':'failed');
  room.logStrategyDelivery(event,delivered);
  room.broadcast();
 }

 private async deliverStrategy(team:Team,seat:StrategySeat,subscription:StrategyWebhook,event:StrategyEventNotice&{event_id:string}){
  const room=this.room!,signal=seat.webhookAbort!.signal;
  const status=await postStrategyEvent(this.outbound.bind(this),subscription,event,signal);
  if(signal.aborted||seat.webhook!==subscription||room.live!=='running'||this.strategyDeliveries[event.driverQuestion?'questions':'orders'][team]!==event.event_id)return;
  this.setWebhookStatus(team,status==='delivered'?'delivered':'failed');
  room.logStrategyDelivery(event,status==='delivered');
  if(status==='delivered'){
   this.consecutiveWebhookFailures[team]=0;
  }else if(status==='gone'){
   seat.webhook=undefined;
   if(team==='b')room.releaseGuestStrategy();
   if(room.strategyPractice&&team==='a'&&this.peers.size===0&&!(this.strategySeats.b?.webhook&&this.strategySeats.b.webhook.expiresAt>Date.now())){
    this.finishLive('stopped');
   }
   await this.save();
  }else{
   const fails=(this.consecutiveWebhookFailures[team]??0)+1;
   this.consecutiveWebhookFailures[team]=fails;
   if(room.strategyPractice&&team==='a'&&this.peers.size===0&&fails>=STRATEGY_MAX_CONSECUTIVE_FAILURES){
    this.finishLive('stopped');
    await this.save();
   }
  }
  room.broadcast();
 }

 private async changeStrategySubscription(req:Request,subscribing:boolean){
  const parsed=(subscribing?subscribeInput:unsubscribeInput).safeParse(await req.json());
  const room=this.room,filter=parsed.data?.arguments;
  const team=filter&&TEAMS.find(team=>!this.strategySeats[team]?.sep&&sameCredential(filter.subscription_key,this.strategySeats[team]?.subscriptionKey));
  const seat=team&&this.strategySeats[team];
  if(!parsed.success||!room?.live||!team||!seat||filter?.room!==room.id){
   return json({error:{code:-32024,message:'This race event filter is invalid or expired.'}});
  }
  const url=new URL(parsed.data.delivery.url).href;
  if(!subscribing){
   if(seat.webhookVerification?.url===url)seat.webhookVerification=undefined;
   if(seat.webhook?.url===url){
    seat.webhookAbort?.abort();
    seat.webhook=undefined;
    if(team==='b')room.releaseGuestStrategy();
    else this.setWebhookStatus(team,'waiting');
    await this.save();
    room.broadcast();
   }
   return json({result:{}});
  }
  const input=subscribeInput.parse(parsed.data);
  if(room.live!=='running'||Date.now()>=this.liveDeadline)return json({error:{code:-32024,message:'This race has ended.'}});
  const current=seat.webhook;
  if(seat.webhookVerification||(current&&current.expiresAt>Date.now()&&current.url!==url)){
   return json({error:{code:-32025,message:'This race already has a strategy subscription.'}});
  }
  const verification=seat.webhookVerification={url};
  try{
   const expiresAt=Math.min(this.liveDeadline,Date.now()+(input.ttlMs??strategyTimeBudgetMs(room.race.laps)));
   const refreshing=current?.url===url&&sameCredential(input.delivery.secret,current.secret)&&current.expiresAt>Date.now();
   const subscription=refreshing?current:{id:await webhookId(room.id,url,team),url,secret:input.delivery.secret,expiresAt};
   if(!refreshing){
    const failure=await verifyStrategyWebhook(this.outbound.bind(this),subscription);
    if(failure)return json({error:{code:-32015,message:'The ChatGPT webhook did not verify.',data:{reason:failure}}});
   }
   if(room.live!=='running'||Date.now()>=expiresAt||seat.webhookVerification!==verification){
    return json({error:{code:-32024,message:'This subscription has ended.'}});
   }
   if(!refreshing){
    seat.webhookAbort?.abort();
    seat.webhookAbort=new AbortController();
   }
   subscription.expiresAt=expiresAt;
   seat.webhook=subscription;
   this.activateStrategySeat(team,seat);
   await this.save();
   if(room.live==='running'&&seat.webhook===subscription){
    if(!refreshing)this.setWebhookStatus(team,'connected');
    room.broadcast();
   }
   return json({result:{id:subscription.id,refreshBefore:new Date(expiresAt).toISOString(),cursor:null,truncated:false}});
  }finally{
   if(seat.webhookVerification===verification)seat.webhookVerification=undefined;
  }
 }

 private scopeStrategyInput<T extends {team?:Team;event_id?:string}>(req:Request,url:URL,input:T):T|null{
  if(Boolean(this.room?.strategyOnDemand)!==(url.searchParams.get('app')==='1'))return null;
  const sep=Boolean(this.strategySeats.a?.sep);
  if(sep!==(url.searchParams.get('sep')==='1'))return null;
  if(!sep)return input;
  if(!sepRequestAuthorized(req,this.env)||(input.team&&!this.strategySeats[input.team]?.sep))return null;
  const eventId=input.event_id;
  if(!eventId)return input;
  const team=TEAMS.find(team=>this.strategySeats[team]?.sep&&
   (this.room?.strategyFor(team)?.has(eventId)||this.room?.readDriverQuestion(eventId,team)));
  if(!team||(input.team&&input.team!==team))return null;
  return {...input,team};
 }

 private async changeSepSubscription(req:Request,subscribing:boolean){
  const input=await req.json<SepSubscribe|SepUnsubscribe>();
  if(!sepRequestAuthorized(req,this.env))return json({error:{code:-32024,message:SEP_AUTH_REQUIRED}});
  const room=this.room,team=input.arguments.team;
  const seat=this.strategySeats[team];
  const forbidden=()=>json({error:{code:-32024,message:'This SEP race seat is unavailable.'}});
  if(!room||!seat?.sep||input.arguments.room!==room.id)return forbidden();
  const url=new URL(input.delivery.url).href;
  const previous=seat.sepQueue??Promise.resolve();
  let release!:()=>void;
  const currentLock=new Promise<void>(resolve=>{release=resolve;});
  seat.sepQueue=currentLock;
  await previous;
  try{
   if(this.room!==room)return forbidden();
   const current=seat.sepWebhook;
   const active=current&&current.expiresAt>Date.now()?current:undefined;
   if(!subscribing){
    if(active?.url!==url)return json({error:{code:-32023,message:'Subscription not found.',data:{kind:'subscription'}}});
    seat.webhookAbort?.abort();
    seat.sepWebhook=undefined;
    if(team==='b')room.releaseGuestStrategy();
    else this.setWebhookStatus(team,'waiting');
    await this.save();
    room.broadcast();
    return json({result:{}});
   }
   if(room.live!=='running'||Date.now()>=this.liveDeadline)return forbidden();
   if(active&&active.url!==url)return json({error:{code:-32025,message:'This seat already has a subscription.',data:{limit:'subscriptions',max:1}}});
   const {delivery:{secret},ttlMs}=input as SepSubscribe;
   const id=active?.id??await subscriptionId([SEP_EVENTS_PRINCIPAL,url,STRATEGY_EVENT,{room:room.id,team}]);
   const subscription={id,url,secret,expiresAt:this.liveDeadline};
   const verificationKey=await subscriptionId([SEP_EVENTS_PRINCIPAL,url]);
   const verified=await roomStub(this.env,`sep-verification:${verificationKey}`).fetch(new Request(new URL('/internal-sep-verify',req.url),{
    method:'POST',headers:{Authorization:req.headers.get('Authorization')!},body:JSON.stringify(subscription),
   }));
   const verification=await verified.json<SepVerificationReply>();
   if('error' in verification)return json(verification);
   if(verification.failure)return json({error:{code:-32027,message:'The callback endpoint did not verify.',data:{reason:verification.failure}}});
   const now=Date.now();
   if(this.room!==room||room.live!=='running'||now>=this.liveDeadline||this.strategySeats[team]!==seat)return forbidden();
   const expiresAt=subscription.expiresAt=Math.min(this.liveDeadline,now+(ttlMs??strategyTimeBudgetMs(room.race.laps)));
   if(active&&seat.sepWebhook===active&&active.expiresAt>Date.now()){
    if(!sameCredential(secret,active.secret))active.previousSecret={value:active.secret,expiresAt:Date.now()+60_000};
    else if(active.previousSecret&&active.previousSecret.expiresAt<=Date.now())delete active.previousSecret;
    active.secret=secret;
    active.expiresAt=expiresAt;
   }else{
    seat.webhookAbort?.abort();
    seat.webhookAbort=new AbortController();
    seat.sepWebhook=subscription;
   }
   this.activateStrategySeat(team,seat);
   await this.save();
   if(room.live==='running'&&seat.sepWebhook){
    if(!active)this.setWebhookStatus(team,'connected');
    room.broadcast();
   }
   return json({result:{id,refreshBefore:new Date(expiresAt).toISOString(),cursor:null,truncated:false}});
  }finally{
   if(seat.sepQueue===currentLock)delete seat.sepQueue;
   release();
  }
 }

 private async verifySepCallback(req:Request){
  if(!sepRequestAuthorized(req,this.env))return json({error:{code:-32024,message:SEP_AUTH_REQUIRED}});
  const subscription=await req.json<SepStrategyWebhook>();
  if(this.sepVerifiedUntil>Date.now())return json({failure:null});
  // This object is addressed by principal and callback URL, so rooms share verification.
  this.sepVerification??=this.checkSepCallback(subscription);
  const checking=this.sepVerification;
  try{return json(await checking);}
  finally{if(this.sepVerification===checking)this.sepVerification=undefined;}
 }

 private async checkSepCallback(subscription:SepStrategyWebhook):Promise<SepVerificationReply>{
  const limiter=this.env.MCP_ROOM_CREATION??this.env.ROOM_CREATION;
  const hostname=new URL(subscription.url).hostname.replace(/\.$/,'');
  if(!(await limiter.limit({key:`sep-verify:${hostname}`})).success){
   return {error:{code:-32025,message:'The callback verification limit was reached.',data:{limit:'callback_verifications'}}};
  }
  const failure=await verifyStrategyWebhook(this.outboundSep,subscription,true);
  if(!failure)this.sepVerifiedUntil=Date.now()+5*60_000;
  return {failure};
 }

 private async loadReplay(id:string,origin:string){
  if(!isReplayId(id))return null;
  const clean=resolveBranding(this.env.CHATGPT_DIRECTORY,this.env.BRANDING_MODE)==='unbranded';
  if(clean&&!isRelayScenario(id))return null;
  if(isArchiveReplay(id))return archivedTiming(id).catch(()=>null);
  const response=await this.env.ASSETS.fetch(new Request(`${origin}/replays/${id}.json`));
  return response.ok&&response.headers.get('Content-Type')?.includes('application/json')?response.json<ReplayTiming>():clean?practiceAsset(id) as ReplayTiming:null;
 }

 private replayTransport(){
  return {
   save:(state:SavedReplay)=>this.ctx.storage.put('replay',state),
   defer:(promise:Promise<unknown>)=>this.ctx.waitUntil(promise),
   outbound:this.outbound.bind(this),
   outboundSep:this.outboundSep,
   authorizeSep:(request:Request)=>sepRequestAuthorized(request,this.env),
   verifySep:async(request:Request,subscription:StrategyWebhook)=>{
    const verificationKey=await subscriptionId([SEP_EVENTS_PRINCIPAL,subscription.url]);
    const verified=await roomStub(this.env,`sep-verification:${verificationKey}`).fetch(new Request(new URL('/internal-sep-verify',request.url),{
     method:'POST',headers:{Authorization:request.headers.get('Authorization')!},body:JSON.stringify(subscription),
    }));
    return verified.json<SepVerificationReply>();
   },
  };
 }

 private async createReplay(req:Request,url:URL){
  const room=url.searchParams.get('room');
  const input=startReplayInput.safeParse(await req.json());
  if(!input.success||!isRoomId(room)||this.room||this.replay)return json({error:'Invalid replay benchmark request.'},400);
  const timing=await this.loadReplay(input.data.race,url.origin);
  if(!timing)return json({error:'This historical race is unavailable.'},404);
  // Creating a benchmark is the first operation on a newly allocated Durable Object.
  if(this.replay||this.room)return json({error:'Race already exists.'},409);
  try{
   this.replay=ReplayBenchmark.create(room,input.data,timing,url.searchParams.has('sep'),this.replayTransport());
  }catch(error){
   return json({error:(error as Error).message},400);
  }
  this.replay.state.origin=url.origin;
  await this.ctx.storage.setAlarm(this.replay.state.expiresAt);
  await this.ctx.storage.put({replay:this.replay.state,'replay-timing':timing});
  return json(this.replay.access(url.origin));
 }

 private async internal(req:Request,url:URL){
  const path=url.pathname;
  if(path==='/internal-sep-verify'&&req.method==='POST')return this.verifySepCallback(req);
  if(path==='/internal-voice-line'){
   // This object is addressed by network, and holds no race of its own.
   if(req.method==='POST'){
    await this.ctx.storage.put('voice-room',(await req.json<{room:string}>()).room);
    await this.ctx.storage.setAlarm(Date.now()+VOICE_LINE_TTL_MS);
    return json({ok:true});
   }
   const driven=await this.ctx.storage.get<string>('voice-room');
   return driven?json({room:driven}):json({error:'Nobody is driving'},404);
  }
  if(this.replay)return url.searchParams.get('app')==='1'?json({error:'This strategy race is unavailable.'},404):this.replay.handle(req);
  if(path==='/internal-replay-create'&&req.method==='POST')return this.createReplay(req,url);
  if(path==='/internal-chat-practice'&&req.method==='POST')return this.startChatPractice(url);
  if(path==='/internal-start'&&req.method==='POST')return this.startLive(req,url);
  if(path==='/internal-pair'&&req.method==='POST'){
   const {challenge,chat}=await req.json() as {challenge:unknown;chat?:boolean};
   if(this.room||!isLiveKey(challenge))return json({error:'Pairing unavailable'},409);
   if(this.paired())return this.paired(challenge)?json({paired:true}):json({error:'Pairing unavailable'},409);
   this.pairing={challenge,chat:chat===true,expiresAt:Date.now()+PAIR_TTL_MS};
   await this.ctx.storage.put('pairing',this.pairing);
   await this.scheduleAlarm();
   return json({paired:true});
  }
  if(path==='/internal-claim'&&req.method==='POST'){
   if(!this.paired(await req.text()))return json({error:'Pairing expired'},410);
   if(!this.room?.live)return json({pending:true},202);
   const seat=this.strategySeats.a;
   return json({...this.controls(),...(this.room.live==='running'&&!seat?.sep&&seat?.subscriptionKey?{
    strategyKey:seat.key,eventFilter:{room:this.room.id,subscription_key:seat.subscriptionKey},
   }:{})});
  }
  const room=this.room;
  if(path==='/internal-strategy-subscribe'||path==='/internal-strategy-unsubscribe'){
   return this.changeStrategySubscription(req,path.endsWith('-subscribe'));
  }
  if(req.method==='POST'&&(path==='/internal-sep-subscribe'||path==='/internal-sep-unsubscribe')){
   return this.changeSepSubscription(req,path.endsWith('-subscribe'));
  }
  if(path==='/internal-live'){
   if(room?.live&&room.expiresAt>Date.now())return json(this.controls());
   return this.paired()?json({challenge:this.pairing!.challenge,chat:this.pairing!.chat}):json({error:'Pairing expired'},410);
  }
  if(!room&&path==='/internal-create'&&req.method==='POST'){
   const id=url.searchParams.get('room'),matchup=url.searchParams.get('matchup'),circuit=url.searchParams.get('circuit');
   if(this.paired()||!isRoomId(id)||!isCircuit(circuit)||!isMatchup(matchup))return json({error:'Invalid room'},400);
   const lapsParam=Number(url.searchParams.get('laps'));const laps=Number.isFinite(lapsParam)&&lapsParam>=1&&lapsParam<=20?Math.round(lapsParam):3;this.room=new RaceRoom(id,url.origin,{JEV_MOCK:'1'},url.searchParams.get('clock')==='1'?1:4,matchup,{},circuit,url.searchParams.get('solo')==='true',laps,url.searchParams.get('drive')==='true',url.searchParams.get('watch')==='true');
   this.room.expiresAt=Date.now()+15*60_000;
   await this.ctx.storage.setAlarm(this.room.expiresAt);
   await this.save();
  }
  const current=this.room;
  if(!current||current.expiresAt<=Date.now())return json({error:'Race expired'},404);
  if(path==='/internal-voice-telemetry')return json({text:current.describeDrive()});
  if(path==='/internal-voice-call'&&req.method==='POST'){
   const {offer,key}=await req.json<{offer:string;key?:string}>();
   if(!current.voiceDriver(key))return json({error:NO_DRIVER},409);
   try{return json({answer:await current.callDriver(offer,key,await turnServers(this.env))});}
   catch(error){return json({error:(error as Error).message},409);}
  }
  if(current.live){
   const matchingStrategyEndpoint=Boolean(this.strategySeats.a?.sep)===(url.searchParams.get('sep')==='1')&&
    Boolean(current.strategyOnDemand)===(url.searchParams.get('app')==='1');
   if(path==='/internal-chat-seat'&&req.method==='POST'){
    const {key,driver}=await req.json() as {key:unknown;driver?:unknown};
    if(!matchingStrategyEndpoint||!current.strategyPractice||current.live!=='running'||!this.guestInviteKey||!sameCredential(key,this.guestInviteKey))return json({error:'Invalid strategy invitation'},403);
    const seat=this.strategySeats.b;
    if(!(seat&&(current.strategyOnDemand||seat.sep||seat.subscriptionKey))){
     if(current.strategyFor('b')||seat?.webhookVerification)return json({error:teamName('Mercedes')+' already uses a different connection'},409);
     this.strategySeats.b=current.strategyOnDemand?{key:newLiveKey()}:this.newStrategySeat(this.strategySeats.a?.sep);
     if(current.strategyOnDemand)this.activateStrategySeat('b',this.strategySeats.b);
    }
    const nextDriver=isStrategyDriver(driver)?driver:'autopilot';
    current.setStrategyDriverMode('b',nextDriver);
    current.strategyDriverKeys={...current.strategyDriverKeys,b:this.strategySeats.b!.key};
    await this.save();
    current.broadcast();
    return json({...this.controls(),...this.strategySeatAccess('b'),circuit:current.race.circuit});
   }
   if(path==='/internal-strategy-event'&&req.method==='POST'){
    const parsed=eventInput.safeParse(await req.json());
    const input=parsed.success&&parsed.data.room===current.id?this.scopeStrategyInput(req,url,parsed.data):null;
    const event=input?current.readLiveStrategyEvent(input.event_id,input.team):null;
    return event?json(event):json({error:'This race is no longer active.'},410);
   }
   if(path==='/internal-strategy-radio'&&req.method==='POST'){
    const parsed=radioInput.safeParse(await req.json());
    if(!parsed.success)return json({error:'Invalid strategy order.'},400);
    const input=this.scopeStrategyInput(req,url,parsed.data);
    if(!input)return json({error:'This credential does not authorize the race seat.'},403);
    const result=current.submitStrategyEvent(input);
    if('line' in result&&result.team){this.lastStrategyRadioAt=Date.now();this.consecutiveWebhookFailures[result.team]=0;await this.save();}
    return json(result);
   }
   if(path==='/internal-watch'&&req.method==='POST'&&sameCredential(await req.text(),current.viewerKey))return json(current.state());
   if(path==='/internal-stop'&&req.method==='POST'){
    this.finishLive('stopped');
    await this.save();
    return json(this.controls());
   }
  }else if(path==='/internal-create'){
   return json({links:current.links()});
  }
  return json({error:'Not found'},404);
 }

 async fetch(req:Request){
  const url=new URL(req.url);
  if(url.pathname.startsWith('/internal-'))return this.internal(req,url);
  const room=this.room;
  if(!room||Date.now()>=room.expiresAt){
   if(room)await this.expireNow();
   return expiredResponse();
  }
  if(url.pathname.endsWith('/ws')&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'){
   // Private viewers authenticate in the first frame. The capability never enters the upgrade URL.
   if(this.peers.size>=ROOM_PEER_LIMIT)return json({error:'Room connection limit'},429);
   if(!room.live&&req.headers.get('Origin')!==url.origin&&!sameCredential(url.searchParams.get('mcp_token'),room.mcpToken))return json({error:'Invalid origin capability'},403);
   const caller=voiceEnabled(this.env)?await voiceCaller(req.headers):undefined;
   const pair=new WebSocketPair();
   this.ctx.acceptWebSocket(pair[1]);
   const previousSweep=this.peerSweepAt;
   const socket=this.attach(pair[1]);
   socket.caller=caller;
   this.savePeer(pair[1],socket);
   if(this.peerSweepAt!==previousSweep)this.ctx.waitUntil(this.scheduleAlarm());
   return new Response(null,{status:101,webSocket:pair[0]});
  }
  const configuring=url.pathname.endsWith('/strategy-configure');
  if(req.method==='POST'&&(configuring||url.pathname.endsWith('/strategy-stop'))){
   let rawBody:string|null;
   try{rawBody=await readSmallBody(req,STRATEGY_CONTROL_BODY_LIMIT);}catch{return json({error:'Invalid JSON body.'},400);}
   if(rawBody===null)return json({error:'Request too large.'},413);
   const input=parseStrategyControl(parseJson(rawBody),configuring);
   if(!input)return json({error:'Invalid strategy request.'},400);
   const seat=this.strategySeats.a;
   if(this.room!==room||!room.strategyPractice||room.live!=='running'||room.race.phase==='finished'||Date.now()>=this.liveDeadline){
    return json({error:'Strategy race is not active.'},404);
   }
   if(!seat||!sameCredential(input.key,seat.key))return json({error:'Strategy controller required.'},403);
   if(input.action==='stop'){
    this.finishLive('stopped');
    await this.save();
    return json({ok:true});
   }
   const {circuit,laps,driver,multiplayer}=input;
   if(this.env.CHATGPT_DIRECTORY==='1'&&isAiDriver(driver))return json({error:'Choose autopilot or manual driving.'},400);
   if(!room.configureStrategyLobby(circuit,laps,driver))return json({error:'Strategy lobby unavailable.'},409);
   this.liveDeadline=Math.max(this.liveDeadline,Date.now()+strategyTimeBudgetMs(laps));
   room.expiresAt=this.liveDeadline+FINISHED_GRACE_MS;
   const result=strategySeatResult(url.origin,{
    ...this.controls(),...this.strategySeatAccess('a'),circuit,
   },'a',multiplayer,seat.sep,resolveBranding(this.env.CHATGPT_DIRECTORY,this.env.BRANDING_MODE),room.strategyOnDemand);
   await this.scheduleAlarm();
   await this.save();
   return json(result);
  }
  if(url.pathname.endsWith('/driver-key')&&req.method==='POST'){
   const live=Boolean(room.live);
   const active=()=>this.room===room&&Date.now()<room.expiresAt&&(live
    ?room.strategyPractice&&room.live==='running'&&Date.now()<this.liveDeadline&&room.race.phase!=='finished'
    :room.driveLobby&&room.race.phase==='lobby');
   if(!active())return json({error:'Driver setup is unavailable for this race.'},409);
   let rawBody:string|null;
   try{rawBody=await readSmallBody(req,DRIVER_KEY_BODY_LIMIT);}catch{return json({error:'Invalid JSON body.'},400);}
   if(rawBody===null)return json({error:'Request too large.'},413);
   let payload:unknown;
   try{payload=JSON.parse(rawBody);}catch{return json({error:'Invalid JSON body.'},400);}
   if(!active())return json({error:'Driver setup is unavailable for this race.'},409);
   const input=parseDriverKey(payload);
   if(!input.settings)return json({error:input.error},400);
   const {team,controlStyle}=input.settings;
   const authorization=req.headers.get('Authorization');
   const seatKey=live?this.strategySeats[team]?.key:room.tokens[team];
   if((!live&&room.solo&&team==='b')||!(seatKey&&sameCredential(authorization,`Bearer ${seatKey}`)||
     !live&&sameCredential(authorization,`Bearer ${room.tokens.owner}`))){
    return json({error:'Seat authorization required.'},403);
   }
   const abort=live?(this.liveAbort??=new AbortController()):undefined;
   let calls=0;
   const guardedFetch:typeof fetch=async(input,init)=>{
    if(this.room!==room||Date.now()>=room.expiresAt||++calls>1500||
       (live&&(room.live!=='running'||abort?.signal.aborted||Date.now()>=this.liveDeadline))){
     throw new Error('Race request limit');
    }
    const signal=init?.signal??(input instanceof Request?input.signal:null);
    return this.outbound(input,{...init,redirect:'manual',signal:abort?(signal?AbortSignal.any([signal,abort.signal]):abort.signal):signal});
   };
   const configured=room.setCustomDriver(team,input.settings,guardedFetch);
   await this.save();
   return json({ok:true,...configured,controlStyle});
  }
  if(room.live)return json({error:'Not found'},404);
  if(url.pathname.endsWith('/info'))return json(room.info(req.headers.get('Authorization')));
  if(url.pathname.endsWith('/status'))return json(room.state());
  if(url.pathname.endsWith('/links'))return sameCredential(req.headers.get('Authorization'),`Bearer ${room.tokens.owner}`)?json(room.links()):json({error:'Owner required'},403);
  return json({error:'Not found'},404);
 }

 async webSocketMessage(ws:WebSocket,raw:string|ArrayBuffer){
  const socket=this.peers.get(ws),room=this.room;
  if(!socket||!room||Date.now()>=room.expiresAt){this.disconnect(ws,ROOM_EXPIRED_CLOSE_CODE,'Room expired');return;}
  if(typeof raw!=='string'||!withinMessageLimit(raw)){
   this.disconnect(ws,1008,'Invalid payload');return;
  }
  const now=Date.now(),{peer}=socket;
  if(now-socket.windowStart>=1000){socket.windowStart=now;socket.messages=0;}
  if(++socket.messages>SOCKET_MESSAGES_PER_SECOND){this.disconnect(ws,1008,'Message limit');return;}
  try{
   const message=asClientMessage(JSON.parse(raw));
   if(!message){peer.send({type:'error',message:'Invalid message'});return;}
   if(room.live&&!peer.joined&&!canJoinLive(room,message)){
    this.disconnect(ws,1008,'Invalid live invitation');return;
   }
   if(room.live&&message.type==='start'){
    const host=this.strategySeats.a;
    const engineerReady=room.strategyWebhook==='connected'&&(strategyWebhook(host)?.expiresAt??0)>now;
    const withoutEngineer=room.strategyPractice&&message.withoutEngineer===true;
    if(peer.joined&&host&&sameCredential(message.startKey,host.key)&&now<this.liveDeadline&&(room.strategyOnDemand||engineerReady||withoutEngineer)&&room.start()){
     const now=Date.now();
     this.lobbyDeadline=0;
     this.lastStrategyRadioAt=now;
     this.emptyViewersSince=null;
     this.liveDeadline=now+(room.strategyPractice?strategyTimeBudgetMs(room.race.laps):LIVE_TIME_MS);
     room.expiresAt=this.liveDeadline+FINISHED_GRACE_MS;
     await this.scheduleAlarm();
     await this.save();
     this.activate(true);
    }
    return;
   }
   const beforeRace=room.race,beforePhase=beforeRace.phase;
   const team=peer.team??'a',beforeDriver=room.driverMode[team],beforeEngineer=room.engineerMode[team];
   const beforeTyre=beforeRace.cars[team].compound;
   await room.message(peer,message);
   if(this.room!==room||!this.peers.has(ws))return;
   if(message.type==='join'||message.type==='event-log'||message.type==='voice-line')this.savePeer(ws,socket);
   if(message.type==='voice-line'&&peer.voice&&socket.caller){
    await roomStub(this.env,socket.caller).fetch(new Request(`${room.origin}/internal-voice-line`,{method:'POST',body:JSON.stringify({room:room.id})}));
   }
   const configChanged=beforeRace!==room.race||(message.type==='start'&&beforePhase!==room.race.phase)||
    (message.type==='grid-tyre'&&beforeTyre!==room.race.cars[team].compound)||
    (message.type==='driver-mode'&&beforeDriver!==room.driverMode[team])||
    (message.type==='engineer-mode'&&beforeEngineer!==room.engineerMode[team])||
    (message.type==='join'&&peer.role==='engineer');
   if(configChanged)await this.save();
   this.activate();
  }catch{peer.send({type:'error',message:'Invalid request'});}
 }

 webSocketClose(ws:WebSocket){
  const socket=this.peers.get(ws);
  if(!socket)return;
  this.peers.delete(ws);
  this.room?.remove(socket.peer);
  const room=this.room;
  if(!room)return;
  const wasRunning=Boolean(this.timer);
  if(!room.live&&this.peers.size===0)this.stopClock();
  if(socket.peer.role==='engineer'||wasRunning||(room.race.phase!=='lobby'&&room.race.phase!=='finished'))this.ctx.waitUntil(this.save());
 }
 webSocketError(ws:WebSocket){this.disconnect(ws,1011,'Connection error');}

 async alarm(){
  const now=Date.now(),room=this.room;
  if(this.replay){
   if(this.replay.expired)await this.expireNow();
   else await this.ctx.storage.setAlarm(this.replay.state.expiresAt);
   return;
  }
  if(this.pairing&&now>=this.pairing.expiresAt){
   this.pairing=undefined;
   await this.ctx.storage.delete('pairing');
  }
  if(!room||now>=room.expiresAt||(room.race.phase==='lobby'&&this.lobbyDeadline&&now>=this.lobbyDeadline)){
   if(room||!this.pairing)await this.expireNow();
   else await this.scheduleAlarm();
   return;
  }
  if(this.peerSweepAt&&now>=this.peerSweepAt)this.sweepPeers(now);
  if(room.live==='running'&&now>=this.liveDeadline){
   this.finishLive('time-limit');
   await this.save();
  }
  await this.scheduleAlarm();
 }
}
