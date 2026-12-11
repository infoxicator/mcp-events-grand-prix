import {expect,test,type APIRequestContext,type Page} from '@playwright/test';
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client';
import {liveInvitation,type LiveInvitation} from '../src/race/live';

const path='/mcp/app';
const host='http://127.0.0.1:8799';
const hostOrigin='https://independent.example';
const protocol2026='2026-07-28';
const methods=['events/list','events/subscribe','events/unsubscribe','events/poll','events/stream'];
const subscriptionCopy=/subscribe|webhook|grand_prix\.strategy_required|chatgpt|bearer|event_filter|subscription_key/i;

async function connectHost(page:Page,endpoint:string){
 await page.route(host+'/config',async route=>{
  const response=await route.fetch();
  await route.fulfill({response,json:{...await response.json(),endpoint,testStrategy:false}});
 });
 return page.frameLocator('#app-frame').frameLocator('iframe');
}

function rpcFor(request:APIRequestContext,version:string){
 return async(method:string,params:Record<string,unknown>={})=>{
  const modern=version===protocol2026;
  const headers:Record<string,string>={Accept:'application/json, text/event-stream',Origin:hostOrigin};
  if(method!=='initialize')headers['Mcp-Protocol-Version']=version;
  if(modern){
   headers['Mcp-Method']=method;
   if(typeof params.name==='string')headers['Mcp-Name']=params.name;
   if(typeof params.uri==='string')headers['Mcp-Name']=params.uri;
   params={...params,_meta:{
    'io.modelcontextprotocol/protocolVersion':version,
    'io.modelcontextprotocol/clientInfo':{name:'Independent Apps host',version:'1'},
    'io.modelcontextprotocol/clientCapabilities':{},
   }};
  }
  const response=await request.post(path,{headers,data:{jsonrpc:'2.0',id:crypto.randomUUID(),method,params}});
  expect(response.headers()['access-control-allow-origin']).toBe('*');
  return response.json();
 };
}

for(const version of ['2025-03-26','2025-06-18',protocol2026]){
 test(`public MCP Apps negotiates ${version} and serves tools and resources without events`,async({request})=>{
  const rpc=rpcFor(request,version);
  const init=version===protocol2026?await rpc('server/discover'):
   await rpc('initialize',{protocolVersion:version,clientInfo:{name:'Legacy Apps host',version:'1'},capabilities:{}});
  if(version!==protocol2026)expect(init.result.protocolVersion).toBe(version);
  expect(init.result.capabilities).toMatchObject({tools:{},resources:{}});
  expect(init.result.capabilities).not.toHaveProperty('events');
  expect(init.result.capabilities.extensions?.['io.modelcontextprotocol/events']).toBeUndefined();
  expect(init.result.instructions).toBeTruthy();
  expect(init.result.instructions).not.toMatch(subscriptionCopy);

  for(const method of methods){
   const params=method==='events/list'?{}:{name:'grand_prix.strategy_required',delivery:{mode:'webhook',url:'https://callback.example.test/unused'}};
   expect(await rpc(method,params)).toMatchObject({error:{code:-32601}});
  }
  const {result:{tools}}=await rpc('tools/list');
  expect(tools.map((tool:{name:string})=>tool.name).sort()).toEqual([
   'get_grand_prix_strategy_event','list_grand_prix_replays','open_grand_prix','open_grand_prix_replay','submit_grand_prix_radio',
  ]);
  expect(JSON.stringify(tools)).not.toMatch(subscriptionCopy);
  const replay=tools.find((tool:{name:string})=>tool.name==='open_grand_prix_replay');
  expect(replay.inputSchema.properties.mode).toMatchObject({const:'replay'});
  const uri=replay._meta.ui.resourceUri;
  expect(await rpc('resources/read',{uri})).toMatchObject({
   result:{contents:[{uri,mimeType:'text/html;profile=mcp-app',text:expect.stringContaining('data-strategy-on-demand')}]},
  });
 });
}

test('the public MCP Apps pit wall starts a race and accepts on-demand radio',async({page,request,baseURL})=>{
 const preflight=await request.fetch(path,{method:'OPTIONS',headers:{
  Origin:hostOrigin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type, mcp-protocol-version, mcp-method, mcp-name',
 }});
 expect(preflight.status()).toBe(204);
 expect(preflight.headers()).toMatchObject({
  'access-control-allow-origin':'*','access-control-allow-methods':'POST, OPTIONS',
  'access-control-allow-headers':expect.stringMatching(/mcp-protocol-version/i),
 });
 const app=await connectHost(page,baseURL+path);
 const client=new Client({name:'Independent Apps host',version:'1'});
 await client.connect(new StreamableHTTPClientTransport(new URL(path,baseURL)));
 let seat:{room:string;key:string}|undefined;
 try{
  const call=(name:string,args:Record<string,unknown>={})=>client.callTool({name,arguments:args});
  const catalog=await call('list_grand_prix_replays',{year:2024,query:'Silverstone'});
  expect(catalog.structuredContent).toMatchObject({races:[{id:'9558'}]});
  const replay=await call('open_grand_prix_replay',{race:'9558',mode:'replay'});
  expect(replay._meta).toMatchObject({origin:baseURL,replay:{race:'9558',view:'3d'}});
  expect((await call('open_grand_prix_replay',{race:'9558',mode:'benchmark'})).isError).toBe(true);

  const opened=page.waitForResponse(response=>response.url()===baseURL+path&&
   response.request().postDataJSON()?.params?.name==='open_grand_prix');
  await page.goto(host+'/?circuit=silverstone&multiplayer=1');
  const response=await opened;
  const body=await response.text();
  const {result}=JSON.parse(body.split('\n').find(line=>line.startsWith('data: '))?.slice(6)??body);
  const invite=result._meta.liveInvitation as LiveInvitation;
  seat={room:invite.room,key:result._meta.strategyKey};
  expect(result._meta).toMatchObject({origin:baseURL,liveInvitation:invite,phase:'running',strategyKey:expect.any(String),strategyPractice:true,strategySeat:'a'});
  expect(result.structuredContent).toMatchObject({room:invite.room,player:'a',multiplayer:true});
  for(const key of ['delivery','event','event_filter'])expect(result.structuredContent).not.toHaveProperty(key);
  expect(JSON.stringify(result)).not.toMatch(subscriptionCopy);

  const feed=app.locator('#viewport');
  await expect(feed.locator('canvas[aria-label="Live 3D Silverstone circuit"]')).toBeVisible({timeout:35_000});
  await expect(app.locator('.mcp-engineer-console')).toBeHidden();
  await app.getByRole('navigation',{name:'Setup steps'}).getByRole('button',{name:'Pit wall',exact:true}).click();
  const [configured]=await Promise.all([
   page.waitForResponse(response=>response.url().endsWith('/strategy-configure')&&response.request().method()==='POST',{timeout:15_000}),
   app.getByRole('button',{name:'Set up race',exact:true}).click({timeout:10_000}),
  ]);
  expect(configured.ok()).toBe(true);
  const configuredResult=await configured.json();
  expect(configuredResult._meta).toMatchObject({liveInvitation:invite,strategyKey:seat.key});
  expect(JSON.stringify(configuredResult)).not.toMatch(subscriptionCopy);
  const watched=await call('open_grand_prix',{invite:liveInvitation(invite)});
  expect(watched.structuredContent).toMatchObject({room:invite.room,player:'spectator'});
  const guest=await call('open_grand_prix',{invite:result._meta.guestInvitation});
  expect(guest._meta).toMatchObject({strategySeat:'b',liveInvitation:invite});
  expect(JSON.stringify(guest)).not.toMatch(subscriptionCopy);

  const start=app.getByRole('button',{name:'Start this race',exact:true});
  await expect(start).toBeEnabled();
  await start.click();
  await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:15_000});
  const scope={room:invite.room,team:'a'};
  expect(await call('get_grand_prix_strategy_event',scope)).toMatchObject({
   structuredContent:{...scope,summary:expect.any(Object)},
  });
  const order={action:'manage',radio:'Look after the tyres through this stint.'};
  expect((await call('submit_grand_prix_radio',{...scope,...order})).structuredContent).toMatchObject({team:'a',line:order.radio});
 }finally{
  if(seat)await request.post(`/api/rooms/${seat.room}/strategy-stop`,{data:{key:seat.key}});
  await client.close();
 }
});

test('the public MCP Apps widget renders a historical replay',async({page,baseURL})=>{
 const app=await connectHost(page,baseURL+path);
 await page.goto(host+'/?tool=open_grand_prix_replay&race=9590&view=telemetry&lap=16');
 await expect(app.getByRole('heading',{name:'2024 Italian Grand Prix'})).toBeVisible();
 await expect(app.locator('#mcp-status')).toHaveText('Historical replay');
 await expect(app.locator('#replay-lap')).toHaveText('Lap 16 / 53');
});
