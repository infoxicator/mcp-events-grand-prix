import {spawn,type ChildProcess} from 'node:child_process';
import {request} from 'node:http';
import {afterAll,beforeAll,expect,it} from 'vitest';

const port=5397;
let server:ChildProcess;

/** With a chosen Host header, which `fetch` does not allow. */
function send(path:string,{host=`localhost:${port}`,method='GET',body}:{host?:string;method?:string;body?:unknown}={}){
 return new Promise<{status:number;text:string}>((resolve,reject)=>{
  const req=request({host:'127.0.0.1',port,path,method,headers:{Host:host,Accept:'application/json, text/event-stream','Content-Type':'application/json'}},res=>{
   let text='';
   res.on('data',chunk=>{text+=chunk;});
   res.on('end',()=>resolve({status:res.statusCode!,text}));
  });
  req.on('error',reject);
  req.end(body===undefined?undefined:JSON.stringify(body));
 });
}
async function rpc(method:string,params:unknown){
 const {text}=await send('/mcp/realtime',{method:'POST',body:{jsonrpc:'2.0',id:1,method,params}});
 return JSON.parse(text.match(/^data: (.*)$/m)?.[1]??text);
}

beforeAll(async()=>{
 server=spawn(process.execPath,['--import','tsx','server/index.ts','--production'],{
  env:{...process.env,PORT:String(port),JEV_MOCK:'1'},stdio:'ignore',
 });
 for(let attempt=0;attempt<100;attempt++){
  if(await send('/health').then(({status})=>status===200,()=>false))return;
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 throw new Error('The server did not start.');
},15_000);
afterAll(()=>{server.kill('SIGTERM');});

it('lists the race to clients without the modern protocol, such as the ChatGPT polyfill',async()=>{
 const {result:{sources}}=await rpc('realtime/list',{});
 expect(sources).toEqual([expect.objectContaining({
  id:'grand-prix-race',profiles:['webrtc'],media:[{kind:'video',direction:'server-to-host'}],data:['observations','app'],stateResource:'grand-prix://telemetry',
 })]);
 const {result:{contents}}=await rpc('resources/read',{uri:'grand-prix://telemetry'});
 expect(contents[0].text).toContain('Nobody is driving yet');
});

it('says what to do when nobody drives, and refuses a wrong seat',async()=>{
 const open=(params?:unknown)=>rpc('realtime/open',{sourceId:'grand-prix-race',profile:'webrtc',offer:'v=0',...(params?{params}:{})});
 expect((await open()).error.message).toContain('Open the race first');
 expect((await open({room:'nope',key:'x'})).error.message).toContain('Invalid race seat');
});

it('opens a race for the user to drive, and tells the model it is the engineer',async()=>{
 const {result}=await rpc('tools/call',{name:'open_grand_prix',arguments:{}});
 expect(result.structuredContent.driver).toBe('human');
 expect(result._meta['io.modelcontextprotocol/realtime']).toEqual({
  sourceId:'grand-prix-race',params:{room:result._meta.liveInvitation.room,key:result._meta.strategyKey},
 });
 expect(result.content.at(-1).text).toContain('race engineer');
});

it('refuses other hosts',async()=>{
 expect((await send('/mcp/realtime',{host:'other.example',method:'POST',body:{}})).status).toBe(403);
});
