import {afterEach,expect,it,vi} from 'vitest';
import {GameRoom} from '../../worker/index';
import {STRATEGY_EVENT} from '../../src/race/strategy-events';
import type {RaceLogUpdate} from '../../src/race/event-log';
import type {ClientMessage,ServerMessage} from '../../src/race/types';

vi.mock('cloudflare:workers',()=>({
 DurableObject:class {
  constructor(protected ctx:unknown,protected env:unknown){}
 },
}));

afterEach(()=>vi.useRealTimers());

it('keeps the existing event-log subscription when a strategy lobby wakes',async()=>{
 vi.useFakeTimers();
 const origin='https://race.example.test';
 const roomId=crypto.randomUUID();
 const storage=new Map<string,unknown>();
 const sockets:WebSocket[]=[];
 const deliveries:string[]=[];
 const tasks:Promise<unknown>[]=[];
 let wake:Promise<unknown>;
 const ctx={
  storage:{
   async get(key:string){return storage.get(key);},
   async put(key:string,value:unknown){storage.set(key,structuredClone(value));},
   async setAlarm(){},
  },
  getWebSockets:()=>sockets,
  blockConcurrencyWhile:(restore:()=>Promise<unknown>)=>wake=restore(),
  waitUntil:(task:Promise<unknown>)=>{tasks.push(task);},
 };
 class TestRoom extends GameRoom{
  protected async outbound(_input:Parameters<typeof fetch>[0],init?:RequestInit){
   const body=JSON.parse(String(init?.body));
   if(body.type==='verification')return Response.json({challenge:body.challenge});
   deliveries.push(body.name);
   return Response.json({});
  }
 }
 async function open(){
  const room=new TestRoom(ctx as unknown as ConstructorParameters<typeof GameRoom>[0],{} as ConstructorParameters<typeof GameRoom>[1]);
  await wake;
  return room;
 }
 const initial=await open();
 const response=await initial.fetch(new Request(`${origin}/internal-chat-practice?room=${roomId}&circuit=silverstone`,{method:'POST'}));
 expect(response.ok).toBe(true);
 const {key,strategyKey,subscriptionKey}=await response.json() as {key:string;strategyKey:string;subscriptionKey:string};
 const subscription=await initial.fetch(new Request(origin+'/internal-strategy-subscribe',{method:'POST',body:JSON.stringify({
  name:STRATEGY_EVENT,arguments:{room:roomId,subscription_key:subscriptionKey},
  delivery:{mode:'webhook',url:'https://connectors.api.openai.com/webhook/mcp-events/test',secret:'whsec_'+Buffer.alloc(32,7).toString('base64')},
 })}));
 expect(await subscription.json()).toMatchObject({result:{id:expect.any(String)}});
 function socket(){
  let attachment:unknown={team:null,owner:false,joined:false};
  const messages:RaceLogUpdate[]=[];
  const ws={
   send:(message:string)=>{
    const packet=JSON.parse(message) as ServerMessage;
    if(packet.type==='event-log')messages.push(packet);
   },
   serializeAttachment:(value:unknown)=>{attachment=structuredClone(value);},
   deserializeAttachment:()=>attachment,
  } as unknown as WebSocket;
  sockets.push(ws);
  return {ws,messages};
 }
 const subscribed=socket(),unsubscribed=socket();
 const lobby=await open();
 const send=(room:GameRoom,ws:WebSocket,message:ClientMessage)=>room.webSocketMessage(ws,JSON.stringify(message));
 for(const {ws} of [subscribed,unsubscribed]){
  await send(lobby,ws,{type:'join',team:null,token:key});
  await send(lobby,ws,{type:'event-log',subscribe:true});
 }
 await send(lobby,unsubscribed.ws,{type:'event-log',subscribe:false});
 expect(subscribed.messages).toContainEqual({type:'event-log',reset:true,entries:[]});
 subscribed.messages.length=unsubscribed.messages.length=0;

 const resumed=await open();
 await send(resumed,subscribed.ws,{type:'start',startKey:strategyKey});
 await vi.advanceTimersByTimeAsync(6_000);
 await Promise.all(tasks);
 expect(deliveries).toContain(STRATEGY_EVENT);
 const stages=subscribed.messages.flatMap(update=>update.entries)
  .flatMap(entry=>entry.data.kind==='strategy'?[entry.data.stage]:[]);
 expect(stages).toEqual(expect.arrayContaining(['requested','delivered']));
 expect(unsubscribed.messages).toEqual([]);
});
