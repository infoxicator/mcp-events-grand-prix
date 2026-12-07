import {expect,test} from '@playwright/test';

test('Worker discovers and opens an interactive historical replay without a room',async({request,baseURL})=>{
 const rpc=async(method:string,params?:object)=>(await request.post('/mcp',{
  headers:{Accept:'application/json, text/event-stream'},
  data:{jsonrpc:'2.0',id:crypto.randomUUID(),method,params},
 })).json();
 const call=(name:string,args:object={})=>rpc('tools/call',{name,arguments:args});
 const filtered=await call('list_grand_prix_replays',{year:2024,query:'Silverstone'});
 expect(filtered.result.structuredContent.races).toMatchObject([{id:'9558',name:'British Grand Prix'}]);
 const {result:{tools}}=await rpc('tools/list');
 const {ui:{resourceUri}}=tools.find((tool:{name:string})=>tool.name==='open_grand_prix_replay')._meta;
 expect(resourceUri).toBe('ui://jev-grand-prix/pit-wall-v47.html');
 const resource=await rpc('resources/read',{uri:resourceUri});
 expect(resource.result.contents).toMatchObject([{uri:resourceUri,text:expect.stringContaining('/mcp/assets/')}]);
 const {result:opened}=await call('open_grand_prix_replay',{race:'Silverstone 2024',lap:30,driver:44});
 const url=baseURL+'/?replay=9558&view=3d&driver=44&lap=30';
 expect(opened.structuredContent).toEqual({mode:'historical-replay',benchmark:false,race:expect.objectContaining({id:'9558'}),view:'3d',driver:44,lap:30,url});
 expect(opened._meta).toMatchObject({origin:baseURL,replay:{race:'9558',view:'3d',driver:44,lap:30,url}});
 for(const path of ['/replays/index.json','/replays/9558.json','/replays/9558-positions.json']){
  const response=await request.get(path,{headers:{Origin:'http://127.0.0.1:8800'}});
  expect(response.ok()).toBe(true);
  expect(response.headers()).toMatchObject({'access-control-allow-origin':'*','cross-origin-resource-policy':'cross-origin'});
 }
 const archive=await request.get('/api/replays/2021-abu-dhabi-race/positions',{headers:{Origin:'http://127.0.0.1:8800'}});
 expect(archive.status()).toBe(400);
 expect(archive.headers()['access-control-allow-origin']).toBe('*');
});

for(const sep of [false,true]){
 test(`historical benchmark delivers and scores a ${sep?'SEP':'ChatGPT'} strategy event`,async({request,page})=>{
  const token='e'.repeat(64),version='2026-07-28',eventName='grand_prix.strategy_required';
  const rpc=async(method:string,params:Record<string,unknown>)=>{
   const response=await request.post(sep?'/mcp/sep-events':'/mcp',{
    headers:{Accept:'application/json, text/event-stream',...(sep?{
     Authorization:'Bearer '+token,'Mcp-Protocol-Version':version,'Mcp-Method':method,...(params.name?{'Mcp-Name':String(params.name)}:{}),
    }:{})},
    data:{jsonrpc:'2.0',id:crypto.randomUUID(),method,params:sep?{...params,_meta:{
     'io.modelcontextprotocol/protocolVersion':version,
     'io.modelcontextprotocol/clientInfo':{name:'Replay fixture',version:'1'},
     'io.modelcontextprotocol/clientCapabilities':{},
    }}:params},
   });
   return response.json();
  };
  const call=(name:string,args:object={})=>rpc('tools/call',{name,arguments:args});
  const catalog=await call('list_grand_prix_replays');
  expect(catalog.result.structuredContent.races).toEqual(expect.arrayContaining([
   expect.objectContaining({id:'9590',year:2024,name:'Italian Grand Prix'}),
   expect.objectContaining({id:'9558',year:2024,name:'British Grand Prix'}),
  ]));
  const opening=await call('open_grand_prix_replay',{race:'9590',driver:16,mode:'benchmark'});
  const access=opening.result.structuredContent;
  expect(access).toMatchObject({driver:{number:16,code:'LEC'},mode:'historical-replay',benchmark:true,view:'telemetry',checkpoints:expect.any(Number)});
  const replay=opening.result._meta.replay;
  expect(replay).toMatchObject({race:'9590',benchmarkRoom:access.room,benchmarkKey:expect.stringMatching(/^[a-f0-9]{64}$/)});
  expect(new URL(access.url).hash).toBe('');
  expect(JSON.stringify(opening.result.content)).not.toContain(replay.benchmarkKey);
  const api='/api/replay-benchmarks/'+access.room;
  const Origin='http://127.0.0.1:8800';
  const viewerHeaders={Authorization:'Bearer '+replay.benchmarkKey,Origin};
  for(const [action,method] of [['status','GET'],['next','POST']]){
   const preflight=await request.fetch(api+'/'+action,{method:'OPTIONS',headers:{Origin,'Access-Control-Request-Method':method,'Access-Control-Request-Headers':'authorization'}});
   expect(preflight.status()).toBe(204);
   expect(preflight.headers()).toMatchObject({'access-control-allow-origin':'*','access-control-allow-headers':'Content-Type, Authorization','access-control-allow-methods':'GET, POST, OPTIONS'});
  }
  expect((await request.get(api+'/status')).status()).toBe(403);
  expect((await request.post(api+'/next',{headers:viewerHeaders})).status()).toBe(409);
  const endpoint=(sep?'/sep-callback/':'/webhook/mcp-events/')+crypto.randomUUID();
  const url=(sep?'https://callback.example.test':'https://connectors.api.openai.com')+endpoint;
  const secret='whsec_'+Buffer.alloc(32,7).toString('base64');
  const subscription={name:eventName,arguments:access.event_filter,delivery:{mode:'webhook',url,secret}};
  const subscribed=await rpc('events/subscribe',subscription);
  expect(subscribed.result.id).toMatch(/^sub_/);

  await page.goto(replay.url);
  await page.getByRole('button',{name:'Start benchmark'}).click();
  await expect(page.locator('#replay-benchmark-status')).toContainText('Decision 1');
  const deliveries=async()=>{
   const response=await request.get('http://127.0.0.1:8798'+endpoint);
   const value=await response.json();
   return sep?value.attempts.filter((a:{status:number})=>a.status===200).map((a:{value:unknown})=>a.value):value.events;
  };
  await expect.poll(async()=>(await deliveries()).length,{timeout:15_000}).toBe(1);
  const [event]=await deliveries();
  expect(event.data).toMatchObject({room:access.room,mode:'historical-replay',lap:3,summary:{driver:'LEC',compound:'medium'}});
  expect(event.data).not.toHaveProperty('historical');
  expect(await (await request.get(api+'/status',{headers:viewerHeaders})).json()).toMatchObject({results:[],window:{lap:3}});
  const args={room:access.room,event_id:event.data.event_id};
  const telemetry=(await call('get_grand_prix_strategy_event',args)).result.structuredContent;
  expect(telemetry).toMatchObject({mode:'historical-replay',observation:{driver:{name:'Charles Leclerc',lap:3}}});
  expect(telemetry.observation.recentLaps.every(({lap}:{lap:number})=>lap<3)).toBe(true);
  const rejected=await call('submit_grand_prix_radio',{...args,action:'box',radio:'Box.'});
  expect(rejected.result.isError).toBe(true);
  const radio={...args,action:'extend',radio:'Stay out on the mediums.'};
  const submitted=await call('submit_grand_prix_radio',radio);
  expect(submitted.result.structuredContent).toMatchObject({mode:'historical-replay',driver:'Charles Leclerc',line:radio.radio});
  expect((await call('submit_grand_prix_radio',radio)).result.isError).toBe(true);
  await expect(page.getByRole('cell',{name:/Stay out on the mediums/})).toBeVisible();
  await expect(page.getByRole('cell',{name:'Match',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Next decision'})).toBeEnabled();
  await page.reload();
  await expect(page.getByRole('cell',{name:'Match',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Next decision'}).click();
  await expect(page.locator('#replay-benchmark-status')).toContainText('Lap 7');
  const ended=await rpc('events/unsubscribe',{...subscription,delivery:{url}});
  expect(ended.error).toBeUndefined();
 });
}
