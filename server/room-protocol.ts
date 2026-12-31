import {timingSafeEqual} from 'node:crypto';
import {isJevProvider,type ClientMessage} from '../src/race/types';
import {isAiControlStyle} from '../src/race/ai-controls';

export const ROOM_PEER_LIMIT=32;
export const SOCKET_MESSAGE_LIMIT=4096;
/** An answer lists every network route, and TURN relays add many. */
export const VOICE_ANSWER_LIMIT=16*1024;
export const SOCKET_MESSAGES_PER_SECOND=120;
export const SOCKET_JOIN_TIMEOUT_MS=10_000;
export const SOCKET_HEARTBEAT_MS=55_000;
export const SOCKET_HEARTBEAT_CLOSE_CODE=4000;
export const MCP_BODY_LIMIT=1024*1024;
export const DRIVER_KEY_BODY_LIMIT=2048;

export function sameCredential(value:unknown,expected:string|undefined){
 if(typeof value!=='string'||!expected||value.length!==expected.length)return false;
 const encoder=new TextEncoder();
 const left=encoder.encode(value),right=encoder.encode(expected);
 return left.length===right.length&&timingSafeEqual(left,right);
}

export function withinMessageLimit(raw:string){
 if(raw.length>VOICE_ANSWER_LIMIT)return false;
 const bytes=new TextEncoder().encode(raw).length;
 if(bytes<=SOCKET_MESSAGE_LIMIT)return true;
 if(bytes>VOICE_ANSWER_LIMIT)return false;
 try{return JSON.parse(raw)?.type==='voice-answer';}catch{return false;}
}

export function asClientMessage(value:unknown):ClientMessage|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const msg=value as Record<string,unknown>;
 switch(msg.type){
  case 'join':
   return (msg.team===null||msg.team==='a'||msg.team==='b')&&typeof msg.token==='string'&&msg.token.length<=128
    &&(msg.role===undefined||msg.role==='driver'||msg.role==='engineer')?value as ClientMessage:null;
  case 'ping':
   return msg.sent===undefined||(typeof msg.sent==='number'&&Number.isFinite(msg.sent))?value as ClientMessage:null;
  case 'start':
   return (msg.startKey===undefined||(typeof msg.startKey==='string'&&msg.startKey.length<=128))
    &&(msg.withoutEngineer===undefined||typeof msg.withoutEngineer==='boolean')?value as ClientMessage:null;
  case 'intent':
   return Number.isSafeInteger(msg.sequence)?value as ClientMessage:null;
  case 'event-log':
   return typeof msg.subscribe==='boolean'?value as ClientMessage:null;
  case 'audio':
   return typeof msg.claim==='boolean'?value as ClientMessage:null;
  case 'strategy-question':
   return msg.delivery===undefined||msg.delivery==='chat'?value as ClientMessage:null;
  case 'pit-call':
   return typeof msg.box==='boolean'&&typeof msg.tyre==='string'?value as ClientMessage:null;
  case 'voice-line':
   return typeof msg.connected==='boolean'?value as ClientMessage:null;
  case 'voice-answer':
   return typeof msg.id==='string'&&(typeof msg.sdp==='string'||typeof msg.error==='string')?value as ClientMessage:null;
  case 'replay':
   return msg.clip===undefined||msg.clip==='recent'||msg.clip==='highlight'||msg.clip==='finish'?value as ClientMessage:null;
  case 'grid-tyre':
   return msg.tyre==='soft'||msg.tyre==='medium'||msg.tyre==='hard'?value as ClientMessage:null;
  case 'laps':
   return msg.laps===3||msg.laps===5||msg.laps===10?value as ClientMessage:null;
  case 'control':case 'driver-mode':case 'engineer-mode':case 'race-control':
  case 'decide':case 'reset':case 'matchup':case 'circuit':case 'radio':
   // These commands validate their action-specific fields before use.
   return value as ClientMessage;
  default:return null;
 }
}

export function canJoinLive(room:{viewerKey?:string;strategyPractice?:boolean;strategyDriverKeys?:Partial<Record<'a'|'b',string>>},message:ClientMessage){
 return message.type==='join'&&(sameCredential(message.token,room.viewerKey)||
  (room.strategyPractice===true&&message.team!==null&&sameCredential(message.token,room.strategyDriverKeys?.[message.team])));
}

export function parseDriverKey(payload:unknown){
 if(!payload||typeof payload!=='object'||Array.isArray(payload))return {error:'Invalid JSON body.'};
 const body=payload as Record<string,unknown>;
 const team=body.team==='a'||body.team==='b'?body.team:null;
 if(!team)return {error:'Invalid seat.'};
 const engine=body.engine==='jev'||body.engine==='luna'?body.engine:null;
 if(!engine)return {error:'Driver engine must be jev or luna.'};
 const provider=isJevProvider(body.provider)?body.provider:undefined;
 if(engine==='jev'&&body.provider!==undefined&&!provider)return {error:'Invalid Jev provider.'};
 const controlStyle=body.controlStyle===undefined?'tactical':body.controlStyle;
 if(!isAiControlStyle(controlStyle))return {error:'Invalid AI control style.'};
 const apiKey=typeof body.apiKey==='string'?body.apiKey.trim():'';
 if(!apiKey||apiKey.length>512||/[\x00-\x1f\x7f]/.test(apiKey))return {error:'Provide a valid API key.'};
 return {settings:{team,engine,apiKey,provider:engine==='jev'?provider??'typesafe':undefined,controlStyle,
  intervalMs:controlStyle==='tactical'?(engine==='luna'?600:800):undefined} as const};
}
