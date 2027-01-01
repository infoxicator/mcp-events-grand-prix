import '@fontsource/space-grotesk/400.css';
import './web.css';
import {prepareRoom} from './race/network';
import {isMatchup} from './race/matchup';
import {isCircuit} from './race/track';
import type {HostedRoom} from './race/types';
import {createWebRoom,httpLink,webURL} from './race/web-links';

function parseRoute(params:URLSearchParams){
 const explicit=(['replay','drive','strategy','track','solo','watch'] as const).find(flag=>params.has(flag));
 const legacy=['room','live','events','spectate','team','broadcast','intro'].some(flag=>params.has(flag));
 const view=explicit??(legacy?'race':'home');
 const requested=params.get('circuit');
 const circuit=isCircuit(requested)?requested:'monza';
 const laps=Number(params.get('laps'));
 return {view,circuit,laps:Number.isFinite(laps)&&laps>=1&&laps<=20?Math.round(laps):3,
  existing:params.has('room')||params.has('live'),
  online:params.has('online')||params.has('multiplayer')||params.get('engineer')==='joined'};
}

async function acquireRoom(route:ReturnType<typeof parseRoute>,params:URLSearchParams,signal:AbortSignal):Promise<HostedRoom>{
 const {view,circuit,laps,existing,online}=route;
 const requestedMatchup=params.get('matchup');
 if(existing||view==='race')return prepareRoom();
 const drive=view==='drive'||view==='home';
 const local=view==='home'||(drive?!online:view==='solo'?params.has('local'):!online);
 if(local)return {room:crypto.randomUUID(),token:'',links:null,local:{
  circuit,laps,speed:view==='solo'?4:1,solo:view!=='watch',drive,watch:view==='watch',...(isMatchup(requestedMatchup)?{matchup:requestedMatchup}:{}),
 }};
 const flags:Record<string,string>={[view]:'',circuit,laps:String(laps)};
 if(isMatchup(requestedMatchup))flags.matchup=requestedMatchup;
 if(params.has('multiplayer'))flags.multiplayer='';
 const links=await createWebRoom(location.origin,flags,signal);
 signal.throwIfAborted();
 const url=httpLink(links.owner,location.origin);
 if(!url)throw new Error('Invalid race room link.');
 if(view==='drive'||view==='watch')url.searchParams.set(view,'');
 if(view!=='watch')url.searchParams.set('team',view==='drive'&&params.get('team')==='b'?'b':'a');
 for(const key of ['driver','engineer','autostart','camera','view','broadcast','intro','quality']){
  if(params.has(key))url.searchParams.set(key,params.get(key)??'');
 }
 history.replaceState(null,'',url.pathname+url.search+url.hash);
 return prepareRoom();
}

async function mount(signal:AbortSignal){
 const params=new URLSearchParams(location.search),route=parseRoute(params);
 switch(route.view){
  case 'replay':{
   const {mountReplay}=await import('./race/replay-view');
   signal.throwIfAborted();return mountReplay(params);
  }
  case 'strategy':{
   const {mountStrategy}=await import('./race/strategy-view');
   signal.throwIfAborted();return mountStrategy(route.circuit);
  }
  case 'track':{
   const {mountTrackTour}=await import('./race/flythrough');
   signal.throwIfAborted();return mountTrackTour(document.getElementById('app')!,route.circuit);
  }
  case 'home':
  case 'drive':{
   const [{mountDrive}]=await Promise.all([import('./race/drive-view'),import('./race/circuit-cards.css')]);
   const room=await acquireRoom(route,params,signal);
   signal.throwIfAborted();return mountDrive(room,{launchPad:route.view==='home'}).dispose;
  }
  default:{
   const {mountRace}=await import('./race/ui');
   const room=await acquireRoom(route,params,signal);
   signal.throwIfAborted();return mountRace(room).dispose;
  }
 }
}

let disposeView:(()=>void)|undefined;
const lifetime=new AbortController(),{signal}=lifetime;
window.addEventListener('pagehide',()=>{
 lifetime.abort();
 disposeView?.();
 disposeView=undefined;
},{once:true});
window.addEventListener('pageshow',event=>{
 // A restored document still contains the disposed view and its closed connection.
 if(event.persisted)location.reload();
});
mount(signal).then(dispose=>{
 if(signal.aborted)dispose();
 else disposeView=dispose;
}).catch(()=>{
 if(signal.aborted)return;
 const app=document.getElementById('app')!;
 app.innerHTML='<main class="web-recovery"><h1>Race unavailable</h1><p>This race may have expired or the link may be incomplete.</p><a>Back to Race setup</a></main>';
 app.querySelector('a')!.href=webURL(location.origin,{}).href;
});
