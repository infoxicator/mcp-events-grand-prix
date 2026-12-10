import {readFileSync} from 'node:fs';
import {describe,expect,it,vi} from 'vitest';
import {WebStandardStreamableHTTPServerTransport} from '@modelcontextprotocol/server';
import {isReplayId,replayCatalog,replayCarTelemetry,replayDecisions,replayDriverAt,replayHistoricalCall,replayObservation,replayPoint,type ReplayPositions,type ReplayRace,type ReplayTiming} from '../src/race/replay';
import {ReplayBenchmark} from '../server/replay-benchmark';
import {createRaceMcp,RACE_RESOURCE} from '../server/race-mcp';
import {STRATEGY_EVENT} from '../src/race/strategy-events';
import {relayCatalog} from '../src/race/relay-scenarios';

const load=<T>(file:string)=>JSON.parse(readFileSync(new URL('../public/replays/'+file+'.json',import.meta.url),'utf8')) as T;
const monza=load<ReplayTiming>('9590');
const silverstone=load<ReplayTiming>('9558');
const catalog=replayCatalog(load<ReplayRace[]>('index'),load<ReplayRace[]>('archive'));

describe('historical replay MCP tools',()=>{
 async function withMcp(check:(rpc:(method:string,params?:object)=>Promise<any>,startReplay:ReturnType<typeof vi.fn>)=>Promise<void>,directoryRelease=false){
  const origin='https://grand-prix.example';
  const startReplay=vi.fn();
  await check(async(method,params)=>{
   const server=createRaceMcp(origin,{directoryRelease,html:async()=>'<html lang="en"></html>',replayCatalog:async()=>catalog,startReplay});
   const transport=new WebStandardStreamableHTTPServerTransport({enableJsonResponse:true});
   await server.connect(transport);
   try{
    const response=await transport.handleRequest(new Request(origin+'/mcp',{
     method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},
     body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
    }));
    const responseBody=await response.json();
    expect(responseBody.error).toBeUndefined();
    return responseBody.result;
   }finally{await server.close();}
  },startReplay);
 }
 const open=(args:object={})=>({name:'open_grand_prix_replay',arguments:args});
 const list=(args:object={})=>({name:'list_grand_prix_replays',arguments:args});

 it('resolves exact IDs and name or circuit searches without creating a benchmark',()=>withMcp(async(rpc,startReplay)=>{
  for(const [race,id] of [['9590','9590'],['9558','9558'],['2021-ABU-DHABI-RACE','2021-abu-dhabi-race'],['2024 Italian Grand Prix','9590'],['Silverstone 2024','9558']]){
   const result=await rpc('tools/call',open({race,driver:4,lap:16,view:'telemetry'}));
   expect(result.structuredContent).toEqual({
    mode:'historical-replay',benchmark:false,race:expect.objectContaining({id}),driver:4,lap:16,view:'telemetry',
    url:`https://grand-prix.example/?replay=${id}&view=telemetry&driver=4&lap=16`,
   });
   expect(result._meta.replay).toMatchObject({race:id,driver:4,lap:16,view:'telemetry',url:result.structuredContent.url});
  }
  expect(startReplay).not.toHaveBeenCalled();
 }));

 it('opens the first catalog entry by default and suggests IDs for ambiguous searches',()=>withMcp(async rpc=>{
  const latest=await rpc('tools/call',open());
  expect(latest.structuredContent).toMatchObject({race:catalog[0],driver:null,lap:1,view:'3d'});
  const ambiguous=await rpc('tools/call',open({race:'Monza'}));
  expect(ambiguous).toMatchObject({isError:true,content:[{text:expect.stringMatching(/matches several races.*9590.*list_grand_prix_replays/s)}]});
  const missing=await rpc('tools/call',open({race:'Atlantis'}));
  expect(missing).toMatchObject({isError:true,content:[{text:expect.stringMatching(/No historical race.*list_grand_prix_replays/)}]});
 }));

 it('filters the catalog by season and case-insensitive search',()=>withMcp(async rpc=>{
  const all=await rpc('tools/call',list());
  expect(all.content[0].text).toMatch(/2018–2026.*Recent races.*Filter by year or query/);
  expect((await rpc('tools/call',list({year:2024,query:'sILVeRsToNe'}))).structuredContent.races)
   .toMatchObject([{id:'9558'}]);
  expect((await rpc('tools/call',list({year:2024,query:'Italian GP'}))).structuredContent.races)
   .toMatchObject([{id:'9590'}]);
  expect((await rpc('tools/call',list({query:'2021-ABU-DHABI'}))).structuredContent.races)
   .toMatchObject([{id:'2021-abu-dhabi-race'}]);
  expect(await rpc('tools/call',list({query:'Atlantis'}))).toMatchObject({
   content:[{text:expect.stringContaining('No historical races match')}],structuredContent:{races:[]},
  });
 }));

 it('limits the directory replay tools to fictional practice races',()=>withMcp(async(rpc,startReplay)=>{
  const {tools}=await rpc('tools/list');
  const live=tools.find((tool:{name:string})=>tool.name==='open_grand_prix');
  expect(live.title).toBe('Open MCP GP');
  expect(live.description).toContain('Spa-Francorchamps');
  expect(live.description).not.toMatch(/Grand Prix|Formula 1|\bF1\b|\bFIA\b/i);
  expect(live.inputSchema.properties.circuit.enum).toContain('spa-francorchamps');
  const resource=await rpc('resources/read',{uri:live._meta.ui.resourceUri});
  expect(resource.contents[0]._meta['openai/widgetCSP'].redirect_domains).toEqual(['https://grand-prix.example']);
  expect((await rpc('tools/call',list())).structuredContent.races).toEqual(relayCatalog);
  expect((await rpc('tools/call',open({race:'Monza'}))).structuredContent.race.id).toBe(relayCatalog[0].id);
  expect((await rpc('tools/call',open())).structuredContent.race.id).toBe(relayCatalog[0].id);
  expect(await rpc('tools/call',open({race:'2021-abu-dhabi-race',mode:'benchmark'}))).toMatchObject({isError:true});
  expect(startReplay).not.toHaveBeenCalled();
 },true));

 it('registers replay as an app tool with a readable UI resource and legacy alias',()=>withMcp(async rpc=>{
  const {tools}=await rpc('tools/list');
  expect(tools.find((tool:{name:string})=>tool.name==='open_grand_prix_replay')).toMatchObject({
   _meta:{ui:{resourceUri:RACE_RESOURCE},'openai/outputTemplate':RACE_RESOURCE},
  });
  for(const uri of [RACE_RESOURCE,'ui://jev-grand-prix/pit-wall-v46.html']){
   expect(await rpc('resources/read',{uri})).toMatchObject({contents:[{uri,text:expect.stringContaining('<html')}]});
  }
 }));
});

describe('historical race replay',()=>{
 it('combines archived seasons and bundled races with valid unique IDs',()=>{
  expect(catalog.length).toBeGreaterThanOrEqual(193);
  expect(new Set(catalog.map(race=>race.id)).size).toBe(catalog.length);
  expect(catalog.every(race=>isReplayId(race.id))).toBe(true);
  expect(catalog).toContainEqual(expect.objectContaining({id:'2018-australian-race'}));
  expect(catalog).toContainEqual(expect.objectContaining({id:'2021-abu-dhabi-race'}));
  expect(catalog.filter(race=>race.year===2024&&race.name==='British Grand Prix')).toMatchObject([{id:'9558'}]);
 });
 it('preserves recorded driver movement, telemetry and the finishing classification',()=>{
  const positions=load<ReplayPositions>('9590-positions');
  const driver=monza.drivers.find(d=>d.number===16)!;
  expect(monza).toMatchObject({laps:53,year:2024});
  expect(monza.drivers).toHaveLength(20);
  expect(positions.track.length).toBeGreaterThan(100);
  expect(replayPoint(positions,16,10_000)).not.toEqual(replayPoint(positions,16,0));
  expect(replayCarTelemetry(positions,16,20_000)?.speed).toBeGreaterThan(0);
  expect(replayDriverAt(driver,monza.duration)).toMatchObject({lap:53,position:1,compound:'hard',status:'finished'});
 });

 it('issues actionable checkpoints before the recorded box and wet-to-dry calls',()=>{
  for(const [race,number,lap,tyre] of [[monza,16,15,'hard'],[silverstone,44,27,'intermediate'],[silverstone,44,38,'soft']] as const){
   const driver=race.drivers.find(d=>d.number===number)!;
   const decision=replayDecisions(race,driver).find(checkpoint=>checkpoint.lap===lap&&replayHistoricalCall(driver,checkpoint).action==='box')!;
   expect(decision).toBeDefined();
   const observation=replayObservation(race,driver,decision);
   expect(observation.driver.compound).not.toBe(tyre);
   expect(observation.driver.inPit).toBe(false);
   expect(observation.recentLaps.every(entry=>entry.lap<lap)).toBe(true);
   expect(observation.raceControl.every(entry=>entry.ms<=decision.time)).toBe(true);
   expect(observation).not.toHaveProperty('historical');
   expect(replayHistoricalCall(driver,decision)).toEqual({action:'box',compound:tyre});
  }
 });

 it('expires an unanswered checkpoint and resumes at the next one after restore',async()=>{
  const room=crypto.randomUUID();
  const sent:{data?:{event_id:string}}[]=[];
  let saved:typeof replay.state|undefined;
  const transport:ConstructorParameters<typeof ReplayBenchmark>[2]={
   save:async state=>{saved=structuredClone(state);},
   defer:()=>{},
   outbound:async(_,init)=>{
    const event=JSON.parse(String(init?.body));
    if(event.type==='verification')return Response.json({challenge:event.challenge});
    sent.push(event);
    return Response.json({});
   },
  };
  const replay=ReplayBenchmark.create(room,{race:'9590',driver:16},monza,false,transport);
  const request=(path:string,body?:unknown)=>new Request('http://localhost/internal-'+path,{
   method:'POST',headers:{Authorization:'Bearer '+replay.state.key},...(body?{body:JSON.stringify(body)}:{}),
  });
  const subscription={name:STRATEGY_EVENT,arguments:replay.access('http://localhost').event_filter,
   delivery:{mode:'webhook',url:'https://connectors.api.openai.com/webhook/mcp-events/replay-test',secret:'whsec_'+Buffer.alloc(32,7).toString('base64')}};
  expect((await (await replay.handle(request('strategy-subscribe',subscription))).json()).result.id).toMatch(/^sub_/);
  const starts=await Promise.all([replay.handle(request('replay-next')),replay.handle(request('replay-next'))]);
  expect(await starts[0].json()).toMatchObject({window:{lap:3},results:[]});
  expect(await starts[1].json()).toMatchObject({window:{lap:3},results:[]});
  expect(saved?.window?.index).toBe(0);
  const id=saved!.window!.id;
  saved!.window!.expiresAt=Date.now()-1;
  const restored=new ReplayBenchmark(saved!,monza,transport);
  expect((await restored.handle(request('strategy-radio',{room,event_id:id,action:'extend',radio:'Stay out.'}))).status).toBe(409);
  expect(await (await restored.handle(request('replay-status'))).json()).toMatchObject({
   results:[{lap:3,responseMs:null,timingMatch:null,historical:{action:'stay-out'}}],
  });
  expect(await (await restored.handle(request('replay-next'))).json()).toMatchObject({window:{lap:7}});
 });
});
