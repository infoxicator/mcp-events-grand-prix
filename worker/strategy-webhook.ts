import {readSmallBody} from './http';
import {z} from 'zod';
import type {ReplayStrategyNotice} from '../server/replay-benchmark';
import {strategyFilter} from '../server/strategy-events';
import {STRATEGY_EVENT,type StrategyEventNotice} from '../src/race/strategy-events';

const callbackURL=z.string().max(1024).refine(value=>{
 const url=URL.parse(value);
 // Use the ChatGPT connector's callback service. It is the only outbound
 // destination for this public endpoint. Never follow callback redirects.
 return url?.origin==='https://connectors.api.openai.com'&&!url.username&&!url.password&&!url.hash&&
  !url.search&&/^\/webhook\/mcp-events\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname);
});
function signingBytes(secret:string){
 if(!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret))return null;
 try{
  const bytes=Uint8Array.from(atob(secret.slice(6)),character=>character.charCodeAt(0));
  return bytes.length>=24&&bytes.length<=64?bytes:null;
 }catch{return null;}
}
const requestInput=z.object({name:z.literal(STRATEGY_EVENT),arguments:strategyFilter});
const destination=z.object({mode:z.literal('webhook').optional(),url:callbackURL});
export const webhookSecret=z.string().max(96).refine(value=>signingBytes(value)!==null);
export const subscribeInput=requestInput.extend({
 delivery:destination.extend({mode:z.literal('webhook'),secret:webhookSecret}),
 ttlMs:z.number().int().positive().safe().nullable().optional(),
});
export const unsubscribeInput=requestInput.extend({delivery:destination});
type PublishedStrategyNotice=(StrategyEventNotice&{event_id:string})|ReplayStrategyNotice;

export interface StrategyWebhook {
 id:string;
 url:string;
 secret:string;
 expiresAt:number;
}

export interface SepStrategyWebhook extends StrategyWebhook {
 previousSecret?:{value:string;expiresAt:number};
}

export type CallbackFailure='connection_refused'|'timeout'|'tls_error'|'http_4xx'|'http_5xx'|'challenge_failed';
export class CallbackTransportError extends Error {
 constructor(readonly reason:CallbackFailure){super(reason);}
}

export async function subscriptionId(key:unknown[]){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(key)));
 return 'sub_'+Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('');
}

export function webhookId(room:string,url:string,team:string){
 return subscriptionId([room,STRATEGY_EVENT,url,team]);
}

async function signedPost(fetcher:typeof fetch,subscription:SepStrategyWebhook,id:string,value:object,signal:AbortSignal,sep=false){
 const body=JSON.stringify(value),timestamp=Math.floor(Date.now()/1000).toString();
 if(!sep&&!callbackURL.safeParse(subscription.url).success)throw new Error('Invalid webhook');
 const secrets=[subscription.secret];
 if(subscription.previousSecret&&subscription.previousSecret.expiresAt>Date.now())secrets.push(subscription.previousSecret.value);
 const message=new TextEncoder().encode(`${id}.${timestamp}.${body}`);
 const signatures=await Promise.all(secrets.map(async secret=>{
  const bytes=signingBytes(secret);
  if(!bytes)throw new Error('Invalid webhook secret');
  const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=new Uint8Array(await crypto.subtle.sign('HMAC',key,message));
  return 'v1,'+btoa(String.fromCharCode(...signature));
 }));
 signal.throwIfAborted();
 return fetcher(subscription.url,{
  method:'POST',redirect:'manual',signal,body,headers:{
   'Content-Type':'application/json','webhook-id':id,'webhook-timestamp':timestamp,
   'webhook-signature':signatures.join(' '),'X-MCP-Subscription-Id':subscription.id,
  },
 });
}

function retryDelay(ms:number,signal:AbortSignal){
 if(signal.aborted||ms<=0)return Promise.resolve();
 return new Promise<void>(resolve=>{
  const done=()=>{
   clearTimeout(timer);
   signal.removeEventListener('abort',done);
   resolve();
  };
  const timer=setTimeout(done,ms);
  signal.addEventListener('abort',done,{once:true});
 });
}

function requestSignal(expiresAt:number,parent:AbortSignal){
 return AbortSignal.any([parent,AbortSignal.timeout(Math.max(1,Math.min(6000,expiresAt-Date.now())))]);
}

export async function verifyStrategyWebhook(fetcher:typeof fetch,subscription:StrategyWebhook,sep=false):Promise<CallbackFailure|null>{
 const challenge=crypto.randomUUID(),signal=AbortSignal.timeout(6000);
 try{
  const id=(sep?'msg_verification_':'msg_')+crypto.randomUUID();
  const response=await signedPost(fetcher,subscription,id,{type:'verification',challenge},signal,sep);
  if(!response.ok){void response.body?.cancel().catch(()=>{});return sep?(response.status>=500?'http_5xx':'http_4xx'):'challenge_failed';}
  const raw=await readSmallBody(response,8192);
  const reply=raw?JSON.parse(raw) as {challenge?:unknown}|null:null;
  const echo=reply?.challenge;
  if(typeof echo!=='string'||echo.length!==challenge.length)return 'challenge_failed';
  let difference=0;
  for(let i=0;i<challenge.length;i++)difference|=echo.charCodeAt(i)^challenge.charCodeAt(i);
  return difference===0?null:'challenge_failed';
 }catch(error){return signal.aborted?'timeout':sep&&error instanceof CallbackTransportError?error.reason:'challenge_failed';}
}

export async function postStrategyEvent(fetcher:typeof fetch,subscription:StrategyWebhook,event:PublishedStrategyNotice,signal:AbortSignal){
 const value={
  eventId:event.event_id,name:STRATEGY_EVENT,timestamp:new Date().toISOString(),data:event,cursor:null,
 };
 const expiresAt=()=>Math.min(event.expiresAt,subscription.expiresAt);
 for(let attempt=0;attempt<3&&!signal.aborted&&Date.now()<expiresAt();attempt++){
  let status:number|undefined;
  try{
   const response=await signedPost(fetcher,subscription,event.event_id,value,requestSignal(expiresAt(),signal));
   status=response.status;
   void response.body?.cancel().catch(()=>{});
   if(response.ok)return 'delivered';
  }catch{/* Retry transient connection failures while the event remains useful. */}
  if(status===410)return 'gone';
  if(status!==undefined&&status!==429&&status<500)break;
  if(attempt<2)await retryDelay(Math.min(1000*2**attempt,expiresAt()-Date.now()),signal);
 }
 return 'failed';
}

export async function postSepStrategyEvent(fetcher:typeof fetch,subscription:SepStrategyWebhook,event:PublishedStrategyNotice,issuedAt:number,signal:AbortSignal){
 const id='msg_'+crypto.randomUUID();
 const value={eventId:event.event_id,name:STRATEGY_EVENT,timestamp:new Date(issuedAt).toISOString(),data:event,cursor:null};
 const expiresAt=()=>Math.min(event.expiresAt,subscription.expiresAt);
 for(let attempt=0;attempt<3&&!signal.aborted&&Date.now()<expiresAt();attempt++){
  try{
   const response=await signedPost(fetcher,subscription,id,value,requestSignal(expiresAt(),signal),true);
   void response.body?.cancel().catch(()=>{});
   if(response.ok)return true;
   if(response.status!==429&&response.status<500)return false;
  }catch{/* Retry bounded delivery failures while the strategy call is still relevant. */}
  if(attempt<2)await retryDelay(Math.min(1000*2**attempt,expiresAt()-Date.now()),signal);
 }
 return false;
}

export async function postSepTermination(fetcher:typeof fetch,subscription:SepStrategyWebhook){
 try{
  const response=await signedPost(fetcher,subscription,'msg_terminated_'+crypto.randomUUID(),
   {type:'terminated',error:{code:-32024,message:'This race seat is no longer active.'}},AbortSignal.timeout(6000),true);
  void response.body?.cancel().catch(()=>{});
 }catch{/* The subscription has ended even when the callback is unavailable. */}
}
