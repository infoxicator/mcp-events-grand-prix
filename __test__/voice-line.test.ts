import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {NO_DRIVER,RaceRoom,type Peer} from '../server/race-room';
import {asClientMessage,SOCKET_MESSAGE_LIMIT,VOICE_ANSWER_LIMIT,withinMessageLimit} from '../server/room-protocol';
import {turnServers,voiceCaller} from '../worker/voice-line';
import type {ServerMessage} from '../src/race/types';

async function race(){
 const room=new RaceRoom('voice','http://127.0.0.1:5277',{JEV_MOCK:'1'},1,'jev-vs-jev',{},'monza',true,5,true);
 const inbox:ServerMessage[]=[],driver=room.add(message=>inbox.push(message));
 await room.message(driver,{type:'join',team:'a',token:room.tokens.owner,role:'driver'});
 const offers=()=>inbox.filter(message=>message.type==='voice-offer');
 return {room,driver,offers,ready:()=>room.message(driver,{type:'voice-line',connected:false})};
}
/** Runs the race, and counts how often the automatic engineer made a call. */
async function automaticCalls(room:RaceRoom,seconds:number){
 const before=room.engineerCalls.a;
 for(let second=0;second<seconds;second++){room.advance(120);await vi.advanceTimersByTimeAsync(20);}
 return room.engineerCalls.a-before;
}

describe('the line between a voice host and the driver',()=>{
 beforeEach(()=>{vi.useFakeTimers();});
 afterEach(()=>{vi.useRealTimers();});

 it('passes the offer to the driver’s page and gives back its answer',async()=>{
  const {room,driver,offers,ready}=await race();
  await ready();
  const call=room.callDriver('offer',undefined,[{urls:'turn:relay.example'}]);
  const [offer]=offers();
  expect(offer).toMatchObject({sdp:'offer',iceServers:[{urls:'turn:relay.example'}]});
  await room.message(driver,{type:'voice-answer',id:offer.id,sdp:'answer'});
  await expect(call).resolves.toBe('answer');
 });

 it('calls nobody before a driver’s page is ready, and gives up without an answer',async()=>{
  const {room,ready}=await race();
  await expect(room.callDriver('offer')).rejects.toThrow(NO_DRIVER);
  await ready();
  const call=expect(room.callDriver('offer')).rejects.toThrow('did not answer');
  await vi.advanceTimersByTimeAsync(8000);
  await call;
 });

 it('ends a call when the driver leaves',async()=>{
  const {room,driver,ready}=await race();
  await ready();
  const call=expect(room.callDriver('offer')).rejects.toThrow('left the race');
  room.remove(driver);
  await call;
 });

 it('needs the key of the seat, and takes answers only from the page it called',async()=>{
  const {room,driver,offers,ready}=await race();
  await ready();
  await expect(room.callDriver('offer','wrong')).rejects.toThrow(NO_DRIVER);
  const call=room.callDriver('offer',room.tokens.a);
  const spectator=room.add(()=>{});
  await room.message(spectator,{type:'join',team:null,token:''});
  await room.message(spectator,{type:'voice-answer',id:offers()[0].id,sdp:'false answer'});
  await room.message(driver,{type:'voice-answer',id:offers()[0].id,sdp:'answer'});
  await expect(call).resolves.toBe('answer');
 });

 it('does not let spectators or engineers take the driver’s calls',async()=>{
  const {room}=await race();
  const spectator=room.add(()=>{}),engineer=room.add(()=>{});
  await room.message(spectator,{type:'join',team:null,token:''});
  await room.message(engineer,{type:'join',team:'a',token:room.tokens.a,role:'engineer'});
  for(const peer of [spectator,engineer] as Peer[])await room.message(peer,{type:'voice-line',connected:false});
  expect(room.voiceDriver()).toBeUndefined();
 });

 it('silences the automatic engineer only while the voice host is connected',async()=>{
  const {room,driver,ready}=await race();
  await ready();
  expect(room.state().engineerConnected?.a).toBe(false);
  await room.message(driver,{type:'voice-line',connected:true});
  expect(room.state().engineerConnected?.a).toBe(true);
  expect(room.engineerMode.a).toBe('joined');
  await room.message(driver,{type:'start'});
  expect(await automaticCalls(room,20)).toBe(0);
  await room.message(driver,{type:'voice-line',connected:false});
  expect(room.state().engineerConnected?.a).toBe(false);
  expect(room.engineerMode.a).toBe('mock');
  expect(await automaticCalls(room,20)).toBeGreaterThan(0);
 });

 it('keeps the automatic engineer working on autopilot, also after a switch during the race',async()=>{
  const {room,driver}=await race();
  await room.message(driver,{type:'driver-mode',mode:'autopilot'});
  await room.message(driver,{type:'voice-line',connected:true});
  expect(room.state().engineerConnected?.a).toBe(true);
  expect(room.engineerMode.a).toBe('mock');
  await room.message(driver,{type:'start'});
  expect(await automaticCalls(room,20)).toBeGreaterThan(0);
  await room.message(driver,{type:'voice-line',connected:true});
  await room.message(driver,{type:'driver-mode',mode:'human'});
  expect(room.engineerMode.a).toBe('joined');
  await room.message(driver,{type:'driver-mode',mode:'autopilot'});
  expect(room.engineerMode.a).toBe('mock');
  expect(room.describeDrive()).toContain('Driver: autopilot. The user watches.');
  // Races that open in a chat change the driver this way.
  room.setStrategyDriverMode('a','human');
  expect(room.engineerMode.a).toBe('joined');
  room.setStrategyDriverMode('a','autopilot');
  expect(room.engineerMode.a).toBe('mock');
 });

 it('frees the seat when a connected driver disappears',async()=>{
  const {room,driver}=await race();
  await room.message(driver,{type:'voice-line',connected:true});
  room.remove(driver);
  expect(room.state().engineerConnected?.a).toBe(false);
 });

 it('checks the messages from the page',()=>{
  expect(asClientMessage({type:'voice-line',connected:'yes'})).toBeNull();
  expect(asClientMessage({type:'voice-answer',id:'1'})).toBeNull();
  expect(asClientMessage({type:'voice-answer',id:'1',sdp:'v=0'})).not.toBeNull();
 });

 it('gives only an answer the room for a long list of relays',()=>{
  const message=(type:string,size:number)=>JSON.stringify({type,id:'1',sdp:'a'.repeat(size)});
  expect(withinMessageLimit(message('radio',SOCKET_MESSAGE_LIMIT-100))).toBe(true);
  expect(withinMessageLimit(message('radio',SOCKET_MESSAGE_LIMIT))).toBe(false);
  expect(withinMessageLimit(message('voice-answer',SOCKET_MESSAGE_LIMIT*2))).toBe(true);
  expect(withinMessageLimit(message('voice-answer',VOICE_ANSWER_LIMIT))).toBe(false);
  expect(withinMessageLimit('x'.repeat(SOCKET_MESSAGE_LIMIT+1))).toBe(false);
 });
});

it('knows one network by its IPv4 address or its IPv6 /64, and does not store the address',async()=>{
 const caller=(ip:string)=>voiceCaller(new Headers({'CF-Connecting-IP':ip}));
 expect(await caller('2001:db8:0:7::1')).toBe(await caller('2001:0db8:0000:0007:aaaa:bbbb:cccc:dddd'));
 expect(await caller('2001:db8:0:7::1')).not.toBe(await caller('2001:db8:0:8::1'));
 expect(await caller('192.0.2.1')).not.toBe(await caller('192.0.2.2'));
 expect(await caller('192.0.2.1')).toMatch(/^voice-line:[0-9a-f]{64}$/);
});

it('asks Cloudflare for relays only with a key, drops the port that browsers block, and works without them',async()=>{
 const outbound=vi.fn<typeof fetch>(async()=>Response.json({iceServers:[
  {urls:['stun:stun.cloudflare.com:3478','stun:stun.cloudflare.com:53']},
  {urls:['turn:turn.cloudflare.com:3478?transport=udp','turn:turn.cloudflare.com:53?transport=udp'],username:'u',credential:'c'},
 ]}));
 expect(await turnServers({},outbound)).toBeUndefined();
 expect(outbound).not.toHaveBeenCalled();
 const key={CF_TURN_KEY_ID:'id',CF_TURN_API_TOKEN:'token'};
 expect(await turnServers(key,outbound)).toEqual([
  {urls:['stun:stun.cloudflare.com:3478']},
  {urls:['turn:turn.cloudflare.com:3478?transport=udp'],username:'u',credential:'c'},
 ]);
 const quiet=vi.spyOn(console,'error').mockImplementation(()=>{});
 expect(await turnServers(key,async()=>new Response(null,{status:403}))).toBeUndefined();
 quiet.mockRestore();
});
