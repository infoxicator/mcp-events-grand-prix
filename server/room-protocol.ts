import {timingSafeEqual} from 'node:crypto';
import type {ClientMessage} from '../src/race/types';

export const ROOM_PEER_LIMIT=32;
export const SOCKET_MESSAGE_LIMIT=4096;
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
   return msg.startKey===undefined||(typeof msg.startKey==='string'&&msg.startKey.length<=128)?value as ClientMessage:null;
  case 'intent':
   return Number.isSafeInteger(msg.sequence)?value as ClientMessage:null;
  case 'event-log':
   return typeof msg.subscribe==='boolean'?value as ClientMessage:null;
  case 'audio':
   return typeof msg.claim==='boolean'?value as ClientMessage:null;
  case 'strategy-question':
   return msg.delivery===undefined||msg.delivery==='chat'?value as ClientMessage:null;
  case 'control':case 'driver-mode':case 'engineer-mode':case 'race-control':
  case 'decide':case 'reset':case 'matchup':case 'circuit':case 'replay':case 'radio':
   // These commands validate their action-specific fields before use.
   return value as ClientMessage;
  default:return null;
 }
}

export function canJoinLive(room:{viewerKey?:string;strategyPractice?:boolean;strategyDriverKeys?:Partial<Record<'a'|'b',string>>},message:ClientMessage){
 return message.type==='join'&&(sameCredential(message.token,room.viewerKey)||
  (room.strategyPractice===true&&message.team!==null&&sameCredential(message.token,room.strategyDriverKeys?.[message.team])));
}
