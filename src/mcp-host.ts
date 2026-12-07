import {seriesTitle} from './race/branding';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AppBridge, PostMessageTransport, getToolUiResourceUri, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/app-bridge';
import {httpLink} from './race/web-links';
const status=document.getElementById('host-status')!,diagnostic=document.getElementById('diagnostic')!,frame=document.getElementById('app-frame') as HTMLIFrameElement,close=document.getElementById('host-close') as HTMLButtonElement;
const params=new URLSearchParams(location.search);
const client=new Client({name:seriesTitle+' local MCP host',version:'1.0.0'});
let bridge:AppBridge|undefined;
let resize:ResizeObserver|undefined;
const lifetime=new AbortController(),{signal}=lifetime;
const dimensions=()=>({height:frame.clientHeight,width:frame.clientWidth});
function showDiagnostic(error:unknown){
 diagnostic.querySelector('p')!.textContent=error instanceof Error?error.message:String(error);
 diagnostic.hidden=false;
}
const reload=()=>location.reload();
async function closeConnection(){
 lifetime.abort();
 resize?.disconnect();
 await bridge?.close().catch(()=>{});
 await client.close().catch(()=>{});
}
addEventListener('pagehide',()=>{void closeConnection();},{once:true});
addEventListener('pageshow',event=>{if(event.persisted)reload();});
try{
  const config=await fetch('/config',{signal}).then(r=>{
   if(!r.ok)throw Error('Local host configuration is unavailable.');
   return r.json() as Promise<{endpoint:string;sandboxOrigin:string;testStrategy?:boolean}>;
  });
  const testMessages=config.testStrategy&&params.get('test-messages')==='1';
  await client.connect(new StreamableHTTPClientTransport(new URL(config.endpoint)));
  signal.throwIfAborted();
  const {tools}=await client.listTools();
  const replay=params.get('tool')==='open_grand_prix_replay';
  const tool=tools.find(t=>t.name===(replay?'open_grand_prix_replay':'open_grand_prix'));
  if(!tool)throw new Error('No race tool is available.');
  const uri=getToolUiResourceUri(tool);if(!uri)throw new Error('Missing MCP UI resource link');
  const resource=await client.readResource({uri}),content=resource.contents[0];
  signal.throwIfAborted();
  if(content.mimeType!==RESOURCE_MIME_TYPE||!('text' in content))throw new Error('Expected MCP App HTML resource');
  const ui=content._meta?.ui as {csp?:Record<string,unknown>}|undefined;
  const sandboxURL=new URL('/mcp-sandbox.html',config.sandboxOrigin);sandboxURL.searchParams.set('csp',JSON.stringify(ui?.csp??{}));
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');
  const ready=new Promise<void>((resolve,reject)=>{
   const finish=(error?:Error)=>{
    clearTimeout(timeout);removeEventListener('message',listener);signal.removeEventListener('abort',cancel);
    if(error)reject(error);
    else resolve();
   };
   const cancel=()=>finish(Error('The app was closed.'));
   const listener=(e:MessageEvent)=>{
    if(e.source!==frame.contentWindow||e.origin!==config.sandboxOrigin||e.data?.method!=='ui/notifications/sandbox-proxy-ready')return;
    finish();
   };
   const timeout=setTimeout(()=>finish(Error('The app took too long to open.')),12000);
   signal.addEventListener('abort',cancel,{once:true});
   addEventListener('message',listener);
  });
  frame.hidden=false;frame.src=sandboxURL.href;await ready;
  bridge=new AppBridge(client,{name:seriesTitle+' MCP host',version:'1.0.0'},{openLinks:{},...(testMessages?{message:{text:{}}}:{}),serverTools:client.getServerCapabilities()?.tools,serverResources:client.getServerCapabilities()?.resources,updateModelContext:{text:{}}},{hostContext:{toolInfo:{tool},theme:'dark',platform:'web',displayMode:'inline',availableDisplayModes:['inline','fullscreen'],containerDimensions:dimensions(),safeAreaInsets:{top:0,right:0,bottom:0,left:0}}});
  await bridge.connect(new PostMessageTransport(frame.contentWindow!,frame.contentWindow!));
  let initTimeout:ReturnType<typeof setTimeout>;
  const initialized=new Promise<void>((resolve,reject)=>{
   bridge!.oninitialized=()=>resolve();
   initTimeout=setTimeout(()=>reject(Error('The app did not respond.')),12000);
  });
  bridge.onopenlink=async({url})=>{
   const target=httpLink(url,location.origin);
   if(!target)return {isError:true};
   window.open(target.href,'_blank','noopener,noreferrer');return {};
  };
  bridge.onupdatemodelcontext=async({structuredContent})=>{
   if(testMessages)document.body.dataset.strategyContext=JSON.stringify(structuredContent);
   return {};
  };
  if(testMessages)bridge.onmessage=async(message)=>{
   const count=Number(document.body.dataset.strategyMessageCount??0)+1;
   document.body.dataset.strategyMessage='true';
   document.body.dataset.strategyMessageCount=String(count);
   document.body.dataset.lastStrategyMessage=JSON.stringify(message);
   return {isError:count===1&&params.get('reject-first')==='1'};
  };
  let replayHeight:number|undefined;
  const sizeReplay=()=>{
   const inline=replay&&!document.body.classList.contains('fullscreen')&&replayHeight!==undefined;
   frame.style.flex=inline?'none':'';
   frame.style.height=inline?`${replayHeight}px`:'';
  };
  if(replay)bridge.onsizechange=({height})=>{
   if(height!==undefined){replayHeight=height;sizeReplay();}
  };
  bridge.onrequestdisplaymode=async({mode})=>{
   const display=mode==='fullscreen'?'fullscreen':'inline';
   document.body.classList.toggle('fullscreen',display==='fullscreen');
   if(replay)sizeReplay();
   bridge!.sendHostContextChange({displayMode:display});
   return {mode:display};
  };
  bridge.onerror=error=>{status.textContent='App connection interrupted';showDiagnostic(error);};
  await Promise.all([bridge.sendSandboxResourceReady({html:content.text,csp:ui?.csp}),initialized]).finally(()=>clearTimeout(initTimeout));
  signal.throwIfAborted();
  resize=new ResizeObserver(()=>bridge?.sendHostContextChange({containerDimensions:dimensions()}));
  resize.observe(frame);
  const args=replay?{
   ...(params.has('race')?{race:params.get('race')}:{}),
   ...(params.has('mode')?{mode:params.get('mode')}:{}),
   ...(params.has('driver')?{driver:Number(params.get('driver'))}:{}),
   ...(params.has('lap')?{lap:Number(params.get('lap'))}:{}),
   ...(params.has('view')?{view:params.get('view')}:{}),
  }:{
   ...(params.has('circuit')?{circuit:params.get('circuit')}:{}),
   ...(params.has('laps')?{laps:Number(params.get('laps'))}:{}),
   ...(params.has('driver')?{driver:params.get('driver')}:{}),
   ...(params.has('multiplayer')?{multiplayer:params.get('multiplayer')==='1'}:{}),
   ...(params.has('invite')?{invite:params.get('invite')}:{}),
  };
  bridge.sendToolInput({arguments:args});
  const result=await client.callTool({name:tool.name,arguments:args});
  signal.throwIfAborted();
  if(config.testStrategy)result._meta={...result._meta,'jev-grand-prix/telemetry':true};
  const initialFilter=(result.structuredContent as {event_filter?:unknown}|undefined)?.event_filter;
  if(testMessages&&initialFilter)document.body.dataset.initialEventFilter=JSON.stringify(initialFilter);
  await bridge.sendToolResult(result);
  signal.throwIfAborted();
  status.textContent='App connected';diagnostic.hidden=true;close.disabled=false;document.body.dataset.mcpConnected='true';
  close.onclick=async()=>{
   if(close.disabled)return;
   close.disabled=true;
   try{await bridge?.teardownResource({});}catch{/* The app may already have disconnected. */}
   await closeConnection();
   document.body.classList.remove('fullscreen');
   frame.hidden=true;frame.removeAttribute('src');
   status.textContent='App closed';document.body.dataset.mcpConnected='false';
   close.textContent='Reopen app';close.onclick=reload;close.disabled=false;
  };
}catch(error){
 if(!signal.aborted){
  status.textContent='Could not connect';frame.hidden=true;
  showDiagnostic(error);
  close.textContent='Retry connection';close.disabled=false;close.onclick=reload;
 }
 void closeConnection();
}
