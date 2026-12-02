import {normalizeStrategyFilter} from './race/strategy-filter';
import {STRATEGY_EVENT} from './race/strategy-events';
import {App,applyDocumentTheme,applyHostStyleVariables,applyHostFonts,type McpUiHostContext} from '@modelcontextprotocol/ext-apps';
import {prepareRaceCircuit,cancelPreparedCircuit} from './race/circuit-model';
import {prepareEmbeddedRace} from './race/scene';
import {mountRace} from './race/ui';
import type {SendDriverQuestion} from './race/driver-radio';
import {connect,type Connection} from './race/network';
import {PERSONAS,isJevProvider,isStrategyDriver,type HostedRoom,type JevProvider,type StrategyDriver,type Team} from './race/types';
import {AI_CONTROL_LABELS,isAiControlStyle,type AiControlStyle} from './race/ai-controls';
import {CIRCUITS,isCircuit,type CircuitId} from './race/track';
import {copyField} from './clipboard';
import {httpLink,pendingRaceCommand} from './race/web-links';
import {isLiveKey,isRoomId,liveInvitation,raceSessionLabel,liveSpectatorURL,ownerRaceURL,
 CHAT_STRATEGY_LAPS,type LiveInvitation,type LivePhase} from './race/live';
import './mcp.css';

type Player=Team|'both'|'spectator';
type MountedView={connection:Connection;suspend3D:()=>void;dispose:()=>void};
type Result=Parameters<NonNullable<App['ontoolresult']>>[0];
const isAiDriver=(driver:StrategyDriver):driver is 'jev'|'luna'=>driver==='jev'||driver==='luna';
const driverLabel=(driver:string|undefined)=>driver==='human'?'Manual':driver==='jev'?'Jev System 1':driver==='luna'?'Luna':'Autopilot';

const app=new App({name:'MCP Grand Prix',version:'1.0.0'},{},{autoResize:false});
const element=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id)! as T;
const raceApp=element('app');
const status=element('mcp-status'),menu=element<HTMLDialogElement>('mcp-menu'),runningMenu=element<HTMLDialogElement>('mcp-running-menu'),menuToggle=element<HTMLButtonElement>('mcp-menu-toggle'),
 menuClose=element<HTMLButtonElement>('mcp-menu-close'),
 crew=element('mcp-crew'),modePill=element('mcp-mode-pill'),
 setup=element<HTMLFormElement>('mcp-setup'),acceptButton=element<HTMLButtonElement>('mcp-accept'),
 driverKeyPanel=element('mcp-driver-key-panel'),driverKeyLabel=element('mcp-driver-key-label'),
 jevProviderSelect=element<HTMLSelectElement>('mcp-jev-provider'),
 driverKeyInput=element<HTMLInputElement>('mcp-driver-key'),
 driverKeyError=element('mcp-driver-key-error'),
 driverControlSelect=element<HTMLSelectElement>('mcp-driver-control-style'),
 driverControlDesc=element('mcp-driving-mode-desc'),
 driverKeyToggle=element<HTMLButtonElement>('mcp-driver-key-toggle'),
 multiplayerToggle=element<HTMLInputElement>('mcp-multiplayer'),
 multiplayerBar=element('mcp-multiplayer-bar'),multiplayerTitle=element('mcp-multiplayer-title'),
 multiplayerStatus=element('mcp-multiplayer-status'),
 guestInvite=element<HTMLInputElement>('mcp-guest-invite'),guestCopy=element<HTMLButtonElement>('mcp-guest-copy'),
 joinPanel=element<HTMLDetailsElement>('mcp-join-panel'),
 joinForm=element<HTMLFormElement>('mcp-join-form'),joinField=element<HTMLInputElement>('mcp-join'),
 joinSubmit=joinForm.querySelector<HTMLButtonElement>('button[type=submit]')!,
 legacyBar=element('mcp-legacy-bar'),play=element<HTMLButtonElement>('mcp-play'),
 field=element<HTMLInputElement>('mcp-invite'),copy=element<HTMLButtonElement>('mcp-copy'),joinWeb=element<HTMLAnchorElement>('mcp-join-web'),
 backToFeed=element<HTMLButtonElement>('mcp-back-feed'),releaseSeat=element<HTMLButtonElement>('mcp-release-seat'),web=element<HTMLButtonElement>('mcp-web'),
 expand=element<HTMLButtonElement>('mcp-fullscreen'),ownerControl=element<HTMLButtonElement>('mcp-owner');

let hosted:HostedRoom|null=null,player:Player='a',controllers:Connection[]=[],ready=false,disposed=false,solo=false;
let view:MountedView|null=null,mode:'inline'|'fullscreen'='inline';
let live:LiveInvitation|null=null,knownLive:LivePhase='running',origin='';
let strategyPractice=false,practiceKey:string|undefined,strategySeat:Team|undefined;
let strategyDriver:StrategyDriver='autopilot',multiplayerActive=false,pendingAutoStart=false;
let expectedLobby:{circuit:CircuitId;laps:number;driver:StrategyDriver;controlStyle?:AiControlStyle}|null=null;
let lastAiDriver:'jev'|'luna'|null=null;
let telemetry=false,setupBusy=false,stopBusy=false,joinBusy=false,menuAutoCollapsed=false;
let mountSequence=0,driveOutput:AudioContext|null=null;
let setupComplete=false,resultRevision=0,linkBusy=false,expandBusy=false;
let stopSizeNotifications:(()=>void)|undefined;
const lifetime=new AbortController(),resetCommand=pendingRaceCommand(),startCommand=pendingRaceCommand();
const currentResult=(revision:number)=>!disposed&&revision===resultRevision;
function prepareDriveOutput(){
 if(driveOutput||telemetry||document.hidden)return;
 try{driveOutput=new AudioContext();}catch{/* Playback can retry on the next user gesture. */}
}
function releaseDriveOutput(){
 if(driveOutput){void driveOutput.close().catch(()=>{});driveOutput=null;}
}
document.documentElement.dataset.mcpApp='true';

const selectedCircuit=()=>setup.querySelector<HTMLInputElement>('[name="circuit"]:checked')?.value as CircuitId??'monza';
const selectedLaps=()=>{
 const value=Number(setup.querySelector<HTMLInputElement>('[name="laps"]:checked')?.value);
 return value===10?10:CHAT_STRATEGY_LAPS;
};
const selectedDriver=():StrategyDriver=>{
 const value=setup.querySelector<HTMLInputElement>('[name="driver"]:checked')?.value;
 return isStrategyDriver(value)?value:'autopilot';
};
const selectedJevProvider=():JevProvider=>isJevProvider(jevProviderSelect.value)?jevProviderSelect.value:'typesafe';
const JEV_PROVIDER_COPY:Record<JevProvider,{label:string;placeholder:string}>={
 typesafe:{label:'TypeSafe API key',placeholder:'Paste TypeSafe API key'},
 openrouter:{label:'OpenRouter API key',placeholder:'Paste OpenRouter API key (sk-or-...)'},
 vercel:{label:'Vercel AI Gateway key',placeholder:'Paste Vercel AI Gateway key (vck_...)'},
};
function setKeyError(message:string){
 driverKeyError.textContent=message;
 driverKeyError.hidden=!message;
 driverKeyInput.setAttribute('aria-invalid',String(!!message));
}
function clearDriverKeyInput(){
 setKeyError('');
 driverKeyInput.value='';
 driverKeyInput.type='password';
 driverKeyToggle.textContent='Show';
 driverKeyToggle.setAttribute('aria-pressed','false');
}
function syncDriverKeyPanel(locked=false){
 const driver=selectedDriver();
 const show=isAiDriver(driver);
 driverKeyPanel.hidden=!show;
 if(show){
  if(lastAiDriver&&lastAiDriver!==driver)clearDriverKeyInput();
  lastAiDriver=driver;
  if(driver==='luna'){
   jevProviderSelect.hidden=true;
   driverKeyLabel.textContent='OpenAI API key';
   driverKeyInput.placeholder='Paste OpenAI API key (sk-...)';
  }else{
   jevProviderSelect.hidden=false;
   const copy=JEV_PROVIDER_COPY[selectedJevProvider()];
   driverKeyLabel.textContent=copy.label;
   driverKeyInput.placeholder=copy.placeholder;
  }
 }
 jevProviderSelect.disabled=locked;
 driverKeyInput.disabled=locked;
 driverKeyToggle.disabled=locked;
 driverControlSelect.disabled=locked;
 const descriptions:Record<AiControlStyle,string>={
  tactical:'AI chooses pace and line while the car handles steering and traffic.',
  raw:'AI controls steering and pedals directly in real time.',
  'step-locked':'AI controls steering and pedals. The race advances one step per reply.',
  'no-assist':'AI chooses lane position and pedal commands without automatic traffic avoidance.',
 };
 driverControlDesc.textContent=descriptions[selectedControlStyle()];
 element('mcp-join-driver').textContent=driverLabel(driver);
}
function selectedControlStyle():AiControlStyle{
 const style=driverControlSelect.value;
 return isAiControlStyle(style)?style:'tactical';
}
async function submitDriverKey(roomId:string,seat:Team,key:string,engine:'jev'|'luna',apiKey:string,controlStyle:AiControlStyle,provider?:JevProvider){
 const response=await fetch(`${origin}/api/rooms/${roomId}/driver-key`,{
  method:'POST',
  headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
  body:JSON.stringify({team:seat,engine,...(engine==='jev'?{provider}:{}),apiKey,controlStyle}),
  signal:lifetime.signal,
 });
 if(!response.ok){
  const body=await response.json().catch(()=>null) as {error?:unknown}|null;
  throw new Error(typeof body?.error==='string'?body.error:'Could not configure driver API key.');
 }
}

function isRaceStarted(){
 const phase=view?.connection.state?.race.phase;
 if(phase!=='lights'&&phase!=='racing')return false;
 return !live||knownLive==='running';
}

function setRadio(name:string,value:string){
 const input=setup.querySelector<HTMLInputElement>(`[name="${name}"][value="${value}"]`);
 if(input)input.checked=true;
}

function setMenuOpen(open:boolean,screen:'setup'|'race'='setup'){
 if(!open&&!view)return;
 const target=screen==='setup'?menu:runningMenu;
 const wasOpen=menu.open||runningMenu.open;
 for(const dialog of [menu,runningMenu])if(dialog.open&&(!open||dialog!==target))dialog.close();
 if(open&&!target.open)target.showModal();
 refreshSetup();
 if(!open&&wasOpen&&document.activeElement===document.body)menuToggle.focus();
}

const fieldsets=setup.querySelectorAll<HTMLFieldSetElement>('fieldset');
const canDismissSetup=()=>Boolean(view&&setupComplete&&!setupBusy&&!joinBusy);
function refreshSetup(){
 const running=isRaceStarted();
 const locked=!origin||setupBusy||joinBusy||stopBusy||running;
 for(const group of fieldsets)group.disabled=locked;
 syncDriverKeyPanel(locked);
 multiplayerToggle.disabled=locked;
 acceptButton.disabled=locked;
 acceptButton.textContent=setupBusy?'Setting up race…':'Set up race';
 joinField.disabled=locked;
 joinSubmit.disabled=locked;
 joinSubmit.textContent=joinBusy?'Joining race…':watchInvitation(joinInvitation())?'Watch race':'Join Team B';
 backToFeed.hidden=backToFeed.disabled=!canDismissSetup();
 menuToggle.disabled=!view||menu.open&&!setupComplete;
 menuToggle.setAttribute('aria-expanded',String(menu.open||runningMenu.open));
 menuToggle.setAttribute('aria-controls',running||view?.connection.state?.race.phase==='finished'?'mcp-running-menu':'mcp-menu');
 const canStopStrategy=Boolean(live&&strategyPractice&&practiceKey&&strategySeat!=='b'&&knownLive==='running');
 const ownerLink=Boolean(live&&!strategyPractice);
 const canResetLegacy=Boolean(!live&&hosted&&(controllers.some(c=>c.canReset)||view?.connection.canReset));
 ownerControl.hidden=!(canStopStrategy||ownerLink||canResetLegacy);
 ownerControl.disabled=stopBusy||resetCommand.pending||ownerLink&&linkBusy;
 ownerControl.textContent=stopBusy?'Stopping…':resetCommand.pending?'Resetting…':ownerLink?'Owner controls ↗':canResetLegacy?'Reset race':'Stop race';
 web.disabled=!view||linkBusy;
 expand.disabled=expandBusy;
}

function syncFormFromStructuredContent(data:unknown){
 const choices=data as {circuit?:unknown;laps?:unknown;driver?:unknown;multiplayer?:unknown}|undefined;
 if(isCircuit(choices?.circuit))setRadio('circuit',choices.circuit);
 if(choices?.laps===5||choices?.laps===10)setRadio('laps',String(choices.laps));
 if(isStrategyDriver(choices?.driver))setRadio('driver',choices.driver);
 if(typeof choices?.multiplayer==='boolean')multiplayerToggle.checked=choices.multiplayer;
 syncDriverKeyPanel();
}

let suspendTimer:ReturnType<typeof setTimeout>|undefined;
function clearSuspend(){if(suspendTimer!==undefined){clearTimeout(suspendTimer);suspendTimer=undefined;}}
function clearRaceView(){
 clearSuspend();
 view?.dispose();
 view=null;
 resetCommand.reset();
 startCommand.reset();
}

function updateMultiplayerBar(snapshot:Connection['state']|undefined){
 const showBar=Boolean(live&&strategyPractice&&multiplayerActive&&guestInvite.value&&knownLive==='running');
 multiplayerBar.toggleAttribute('hidden',!showBar);
 if(!showBar)return;
 const joined=Boolean(snapshot?.guestChatStrategy);
 multiplayerBar.toggleAttribute('data-joined',joined);
 setText(multiplayerTitle,joined?'Team B joined · Mercedes #63':'Team B invitation');
 setText(multiplayerStatus,joined?'Strategist connected':'Share with Team B.');
}

function setText(node:HTMLElement,text:string){if(node.textContent!==text)node.textContent=text;}
let setupPhase:string|undefined,setupLivePhase:LivePhase|undefined,setupCanReset=false;
function updateStatus(){
 if(document.documentElement.dataset.mcpHidden==='true')return;
 const connection=view?.connection,snapshot=connection?.state;
 if(snapshot){
  const race=snapshot.race;
  const needsSeat=race.phase==='racing'&&!live&&!ready&&player!=='spectator';
  if(race.phase!=='lobby'&&!needsSeat&&!menuAutoCollapsed&&!setupBusy&&!joinBusy){
   setupComplete=true;
   menuAutoCollapsed=true;
   setMenuOpen(false);
  }
  if(pendingAutoStart&&live&&strategyPractice&&practiceKey&&strategySeat==='a'&&race.phase==='lobby'&&snapshot.connected.a&&snapshot.connected.b&&snapshot.strategyWebhook==='connected'){
   const configSynced=!expectedLobby||(
    race.circuit===expectedLobby.circuit&&
    race.laps===expectedLobby.laps&&
    (snapshot.driverMode?.a??'autopilot')===expectedLobby.driver&&
    (!expectedLobby.controlStyle||snapshot.aiControlStyle?.a===expectedLobby.controlStyle)&&
    (strategyDriver==='human'||document.body.dataset.circuit===expectedLobby.circuit)
   );
   const feedView=document.getElementById('viewport')?.getAttribute('data-feed-view');
   if(configSynced&&(strategyDriver==='human'||feedView!=='loading')){
    pendingAutoStart=false;
    expectedLobby=null;
    const key=practiceKey;
    startCommand.run(()=>connection?.send({type:'start',startKey:key}));
   }
  }
 }
 let message='Connecting to the race…';
 if(live){
  if(snapshot?.live&&(knownLive==='running'||snapshot.live!=='running'))knownLive=snapshot.live;
  const strategy=strategySeat==='b'?snapshot?.guestChatStrategy:snapshot?.chatStrategy;
  const webhook=strategySeat==='b'?snapshot?.guestStrategyWebhook:snapshot?.strategyWebhook;
  const strategyDriverName=PERSONAS[strategySeat??strategy?.team??'a'].name;
  const connected=knownLive==='running'&&webhook==='connected';
  modePill.toggleAttribute('data-connected',connected||knownLive==='running'&&webhook==='delivered');
  crew.toggleAttribute('data-compact',connected&&strategy?.state!=='applied'&&strategy?.state!=='fallback');
  if(strategySeat){
   if(knownLive!=='running')setText(crew,'Strategy session ended.');
   else if(strategy?.state==='applied')setText(crew,`ChatGPT radio delivered to ${strategyDriverName}`);
   else if(strategy?.state==='fallback')setText(crew,`Pit wall covered ${strategyDriverName}’s strategy window`);
   else if(webhook==='failed')setText(crew,'No ChatGPT acknowledgement · Pit wall available');
   else if(webhook==='delivered')setText(crew,'Telemetry received · Waiting for radio');
   else if(webhook==='connected')setText(crew,'ChatGPT strategy connected');
   else setText(crew,'In this Work chat, ask ChatGPT to subscribe to this race’s strategy events.');
  }
  const circuitName=snapshot?CIRCUITS[snapshot.race.circuit].name:CIRCUITS[selectedCircuit()].name;
  const lapsCount=snapshot?.race.laps??selectedLaps();
  const seatMode=snapshot&&strategySeat?snapshot.driverMode?.[strategySeat]:strategyDriver;
  let activeDriver=driverLabel(seatMode);
  if(snapshot&&strategySeat&&(seatMode==='jev'||seatMode==='luna')){
   const style=snapshot.aiControlStyle?.[strategySeat];
   const stats=snapshot.driverStats?.[strategySeat];
   const dec=snapshot.decisions?.[strategySeat];
   const armed=snapshot.players?.[strategySeat]?.mock===false;
   if(style)activeDriver+=` · ${AI_CONTROL_LABELS[style]}`;
   if(dec?.source==='fallback')activeDriver+=` · Fallback`;
   else if((stats?.successes??0)>0)activeDriver+=' · Live';
   else if(armed)activeDriver+=` · Armed`;
  }
  if(strategyPractice&&knownLive==='running'){
   message=`ChatGPT strategy · ${circuitName} · ${lapsCount} laps · ${activeDriver}`;
   if(strategySeat==='b')message+=' · Team B (Mercedes)';
   else if(snapshot?.guestChatStrategy)message+=' · Multiplayer';
   if(snapshot?.stepLockWaiting)message+=' · Waiting on AI';
  }else{
   message=raceSessionLabel(knownLive,strategyPractice,Boolean(snapshot?.guestChatStrategy));
  }
  if(connection?.status==='RECONNECTING')message+=' · Reconnecting…';
  else if(connection?.status==='INVALID LIVE INVITATION')message='Invitation is invalid or expired';
  else if(!snapshot)message+=' · Connecting…';
  updateMultiplayerBar(snapshot);
 }else if(hosted){
  const label=player==='both'?'Both teams':player==='spectator'?'Spectator':`Team ${player.toUpperCase()}`;
  const remote=player==='a'?'B':'A';
  let detail='Connecting…';
  if(connection?.status==='RECONNECTING'||controllers.some(c=>c.status==='RECONNECTING'))detail='Reconnecting to the same race…';
  else if(controllers.some(c=>c.status.includes('SEAT TAKEN')))detail='Your seat is occupied. Waiting to reconnect…';
  else if(ready&&controllers.some(c=>!c.team))detail='Connecting your seat…';
  else if(snapshot?.race.phase==='finished')detail='Race finished';
  else if(solo)detail=player==='spectator'?'Mercedes is computer-controlled'
   :!ready?'Select Ready to connect your seat':snapshot?.race.phase==='racing'?'Race in progress':'Ferrari ready';
  else if(player!=='spectator'&&!ready)detail='Select Ready to connect your seat';
  else if(snapshot?.connected.a&&snapshot?.connected.b)detail=snapshot.race.phase==='racing'?'Race in progress':'Both teams ready';
  else if(snapshot)detail=ready&&player!=='both'?`Ready · Waiting for team ${remote}`:'Waiting for both teams';
  message=`${label} · ${detail}`;
  multiplayerBar.hidden=true;
 }
 if((view||hosted)&&status.textContent!==message)status.textContent=message;
 const phase=snapshot?.race.phase,canReset=Boolean(connection?.canReset||controllers.some(c=>c.canReset));
 if(phase&&phase!=='lobby')startCommand.reset();
 if(resetCommand.pending&&phase==='lobby')resetCommand.reset();
 if(resetCommand.failed){
  resetCommand.reset();
  const error=element('mcp-action-error');
  error.textContent='The race did not reset. Try again.';
  error.hidden=false;
  refreshSetup();
 }
 if(phase!==setupPhase||knownLive!==setupLivePhase||canReset!==setupCanReset){
  setupPhase=phase;setupLivePhase=knownLive;setupCanReset=canReset;
  refreshSetup();
 }
}

function stopControllers(){
 controllers.forEach(c=>c.close());
 controllers=[];
}

function syncLegacy(){
 stopControllers();
 if(!hosted||live)return;
 const room=hosted;
 const teams:Team[]=player==='both'?['a','b']:player==='spectator'?[]:[player];
 if(ready&&!disposed)controllers=teams.map(team=>{
  const link=room.links?.[team];
  const token=player==='both'&&link?new URLSearchParams(new URL(link).hash.slice(1)).get('token')!:room.token;
  return connect(team,{...room,token});
 });
 play.hidden=player==='spectator';
 play.disabled=false;
 play.textContent=ready?(player==='both'?'Leave both seats':`Leave team ${player.toUpperCase()}`)
  :(player==='both'?'Ready both teams':`Ready team ${player.toUpperCase()}`);
 legacyBar.hidden=play.hidden&&element('mcp-sharing').hidden;
 updateStatus();
}

function context(c:McpUiHostContext){
 if(c.theme)applyDocumentTheme(c.theme);
 if(c.styles?.variables)applyHostStyleVariables(c.styles.variables);
 if(c.styles?.css?.fonts)applyHostFonts(c.styles.css.fonts);
 if(c.safeAreaInsets){
  const {top,right,bottom,left}=c.safeAreaInsets;
  document.body.style.padding=`${top}px ${right}px ${bottom}px ${left}px`;
 }
 if(c.availableDisplayModes)expand.hidden=!c.availableDisplayModes.includes('fullscreen');
 if(c.displayMode==='inline'||c.displayMode==='fullscreen')mode=c.displayMode;
 expand.textContent=mode==='fullscreen'?'Exit fullscreen':'Expand';
 refreshSetup();
}

function raceOrigin(value:string){
 const url=new URL(value);
 if(url.origin!==value||url.username||url.password||(url.protocol!=='https:'&&(url.protocol!=='http:'||!['localhost','127.0.0.1'].includes(url.hostname)))){
  throw new Error('Could not open this race server.');
 }
 return url.origin;
}

function setLegacyInvitation(invite:string,label:string,button:string){
 field.value=invite;
 element('mcp-sharing').hidden=!invite;
 element('mcp-invite-label').textContent=label;
 copy.textContent=button;
 legacyBar.hidden=play.hidden&&element('mcp-sharing').hidden;
}

const sendDriverQuestion:SendDriverQuestion=async({room,team,event_id,text})=>{
 const prompt=[
  `Team radio from the driver: ${text}`,
  'Check telemetry with get_grand_prix_strategy_event, then use submit_grand_prix_radio with action "hold" and your spoken answer in "radio". Use this race reference for both calls.',
  JSON.stringify({room,team,event_id}),
 ].join('\n\n');
 const result=await app.sendMessage({role:'user',content:[{type:'text',text:prompt}]}).catch(()=>{
  throw new Error('The host could not confirm the chat message. Check the chat before retrying.');
 });
 if(result.isError)throw new Error('The host declined the radio message. Press Send to retry.');
};

async function showLive(revision:number,invite:LiveInvitation,phase:LivePhase='running',strategyKey?:string,settings?:{
 practice:boolean;seat?:Team;guestInvitation?:string;circuit?:CircuitId;laps?:number;driver?:StrategyDriver;multiplayer?:boolean;collapseMenu?:boolean;autoStart?:boolean;
}){
 if(!isRoomId(invite.room)||!isLiveKey(invite.key))throw new Error('Invalid race invitation');
 const nextPractice=settings?.practice===true;
 const nextSeat=settings?.seat;
 const nextDriver:StrategyDriver=isStrategyDriver(settings?.driver)?settings.driver:'autopilot';
 const nextKey=nextPractice?strategyKey:undefined;
 const nextDriveView=Boolean(nextPractice&&nextDriver==='human'&&nextSeat&&strategyKey);
 const prevDriveView=Boolean(strategyPractice&&strategyDriver==='human'&&strategySeat&&practiceKey);
 const reuseView=Boolean(view&&live&&live.room===invite.room&&live.key===invite.key&&
  strategyPractice===nextPractice&&strategySeat===nextSeat&&practiceKey===nextKey&&nextDriveView===prevDriveView);
 const seq=reuseView?mountSequence:++mountSequence;
 stopControllers();
 if(!reuseView)clearRaceView();
 live=invite;
 knownLive=phase;
 strategyPractice=nextPractice;
 raceApp.toggleAttribute('data-strategy-practice',strategyPractice);
 strategySeat=nextSeat;
 practiceKey=nextKey;
 strategyDriver=nextDriver;
 multiplayerActive=Boolean(settings?.multiplayer&&settings?.guestInvitation);
 pendingAutoStart=Boolean(settings?.autoStart&&strategyPractice&&strategyKey&&strategySeat==='a'&&!multiplayerActive);
 expectedLobby=pendingAutoStart&&settings?.circuit&&settings?.laps
  ?{circuit:settings.circuit,laps:settings.laps,driver:nextDriver}
  :null;
 releaseSeat.hidden=true;
 guestInvite.value=settings?.guestInvitation??'';
 guestCopy.textContent='Copy Team B invitation';
 player='spectator';
 const collapseMenu=settings?.collapseMenu??(!nextPractice||nextSeat!=='a'||phase!=='running');
 setupComplete=collapseMenu||reuseView&&setupComplete;
 menuAutoCollapsed=collapseMenu;
 play.hidden=true;
 joinWeb.hidden=true;
 setLegacyInvitation(strategyPractice?'':liveInvitation(invite),'Live spectator invitation','Copy live invitation');
 modePill.textContent=strategySeat==='b'?'ChatGPT strategy · Team B':'ChatGPT strategy';
 crew.hidden=!strategySeat;
 web.disabled=false;
 web.textContent='Open spectator ↗';
 hosted={room:invite.room,token:invite.key,links:null,origin,live:true};

 if(!reuseView){
  const chatRadio=app.getHostCapabilities()?.message?.text?sendDriverQuestion:null;
  const canStart=()=>Boolean(strategyKey&&strategySeat==='a');
  const startReady=(state:{strategyWebhook?:string})=>state.strategyWebhook==='connected';
  const onStart=()=>{
   if(seq!==mountSequence)return;
   pendingAutoStart=false;expectedLobby=null;
   startCommand.run(()=>view?.connection.send({type:'start',startKey:strategyKey}));
  };

  if(nextDriveView&&strategySeat&&strategyKey){
   const driverView=import('./race/drive-view');
   prepareDriveOutput();
   const output=driveOutput;driveOutput=null;
   try{
    const {mountDrive}=await driverView;
    if(!currentResult(revision)||seq!==mountSequence){void output?.close().catch(()=>{});return;}
    const driverRoom:HostedRoom={room:invite.room,token:strategyKey,links:null,origin,live:true};
    view=mountDrive(driverRoom,{team:strategySeat,circuit:settings?.circuit,audioOutput:output,embedded:true,openLink,spectatorURL:liveSpectatorURL(origin,invite),sendDriverQuestion:chatRadio,canStart,startReady,onStart});
   }catch(error){void output?.close().catch(()=>{});throw error;}
  }else{
   if(disposed||seq!==mountSequence)return;
   const radioSeat=nextKey?strategySeat:undefined;
   const broadcastRoom=radioSeat&&nextKey?{...hosted,token:nextKey}:hosted;
   view=mountRace(broadcastRoom,{team:null,controller:false,openLink,telemetry,strategySeat:radioSeat,sendDriverQuestion:chatRadio,canStart,startReady,onStart});
  }
 }
 setMenuOpen(!collapseMenu);
 refreshSetup();
 document.documentElement.dataset.mcpReady='true';
 updateStatus();
}


async function shareEventFilter(filter:NonNullable<ReturnType<typeof normalizeStrategyFilter>>){
 try{
  // Share the filter for the next explicit user turn. Events never run through the widget.
  await app.updateModelContext({structuredContent:{event:STRATEGY_EVENT,event_filter:filter}});
  return;
 }catch{/* The tool can return the filter directly when invoked in Work chat. */}
}

async function openFromWidget(revision:number,name:string,args:Record<string,unknown>,options:{collapseMenu?:boolean;autoStart?:boolean}={}){
 const request=app.callServerTool({name,arguments:args});
 if(args.driver==='human'&&name==='open_grand_prix_strategy')prepareDriveOutput();
 const result=await request;
 await applyResult(revision,result,options);
 if(currentResult(revision))void shareResultFilter(result);
}

function structuredFromText(result:Result):Result['structuredContent']{
 for(const block of result.content??[]){
  if(block.type!=='text')continue;
  try{
   const parsed:unknown=JSON.parse(block.text);
   if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return parsed as Result['structuredContent'];
  }catch{/* Plain-text block. */}
 }
 return undefined;
}

async function shareResultFilter(result:Result){
 const data=(result.structuredContent??structuredFromText(result)) as {event_filter?:unknown}|undefined;
 const filter=normalizeStrategyFilter(data?.event_filter);
 if(filter)await shareEventFilter(filter);
}

async function applyResult(revision:number,result:Result,options:{collapseMenu?:boolean;autoStart?:boolean}={}){
 if(!currentResult(revision))return;
 if(result.isError)throw new Error(result.content?.filter(c=>c.type==='text').map(c=>c.text).join(' ')||'Unable to join race');
 if(result._meta?.['jev-grand-prix/telemetry']===true){telemetry=true;cancelPreparedCircuit();}
 // Hosts that drop structuredContent may still pass it as the JSON text block the model saw.
 if(!result.structuredContent)result={...result,structuredContent:structuredFromText(result)};
 syncFormFromStructuredContent(result.structuredContent);
 const liveInvite=result._meta?.liveInvitation as LiveInvitation|undefined;
 if(liveInvite){
  origin=raceOrigin(String(result._meta?.origin));
  const meta=result._meta!;
  const structured=result.structuredContent as {circuit?:unknown;laps?:unknown;driver?:unknown;multiplayer?:unknown}|undefined;
  const circuit=isCircuit(structured?.circuit)?structured.circuit:undefined;
  const laps=typeof meta.laps==='number'?meta.laps:typeof structured?.laps==='number'?structured.laps:undefined;
  const driver:StrategyDriver=isStrategyDriver(meta.driver)?meta.driver:isStrategyDriver(structured?.driver)?structured.driver:'autopilot';
  const multiplayer=Boolean(meta.multiplayer===true||structured?.multiplayer===true);
  await showLive(revision,liveInvite,meta.phase as LivePhase|undefined,isLiveKey(meta.strategyKey)?meta.strategyKey:undefined,{
   practice:meta.strategyPractice===true,
   seat:meta.strategySeat==='a'||meta.strategySeat==='b'?meta.strategySeat:undefined,
   guestInvitation:typeof meta.guestInvitation==='string'?meta.guestInvitation:undefined,
   circuit,
   laps,
   driver,
   multiplayer,
   collapseMenu:options.collapseMenu,
   autoStart:options.autoStart,
  });
  return;
 }
 const connection=result._meta?.connection as {origin:string;token:string;hosted:HostedRoom}|undefined;
 const seatRoom=(result.structuredContent as {room?:unknown;strategyPractice?:unknown}|undefined);
 if(!connection&&seatRoom?.strategyPractice===true&&isRoomId(seatRoom.room)){
  // Some MCP Apps hosts drop _meta from the tool result; claim the unstarted seat once instead.
  const claimed=await app.callServerTool({name:'claim_grand_prix_strategy_seat',arguments:{room:seatRoom.room}});
  const claimedContent=(claimed.structuredContent??structuredFromText(claimed)) as {seat?:Result['_meta']}|undefined;
  const seat=claimed.isError?undefined:(claimed._meta?.liveInvitation?claimed._meta:claimedContent?.seat);
  if(!seat?.liveInvitation)throw new Error('Could not connect to your race seat. Reopen the app and try again.');
  return applyResult(revision,{...result,_meta:seat},options);
 }
 if(!connection?.hosted)throw new Error('Could not connect to the race. Reopen the app and try again.');
 origin=raceOrigin(connection.origin);
 ++mountSequence;
 stopControllers();
 clearRaceView();
 live=null;
 strategyPractice=false;
 raceApp.removeAttribute('data-strategy-practice');
 modePill.removeAttribute('data-connected');
 strategySeat=undefined;
 practiceKey=undefined;
 multiplayerActive=false;
 pendingAutoStart=false;
 expectedLobby=null;
 guestInvite.value='';
 multiplayerBar.hidden=true;
 crew.hidden=true;
 hosted={...connection.hosted,origin,mcpToken:connection.token};
 const data=result.structuredContent as {player?:Player;autoplay?:boolean;solo?:boolean};
 player=data.player??'a';
 solo=data.solo===true;
 ready=data.autoplay===true;
 menuAutoCollapsed=false;
 setupComplete=true;
 view=mountRace(hosted,{team:player==='a'||player==='b'?player:null,controller:false,openLink,telemetry,
  canStart:()=>controllers.some(c=>c.team!==null),
  onStart:()=>controllers.find(c=>c.team!==null)?.send({type:'start'})});
 const team=String(result._meta?.inviteTeam??'other').toUpperCase();
 setLegacyInvitation(typeof result._meta?.invitation==='string'?result._meta.invitation:'',`Invite team ${team}`,'Copy invitation');
 releaseSeat.hidden=player!=='both';
 const joinURL=typeof result._meta?.joinURL==='string'?httpLink(result._meta.joinURL,origin):undefined;
 joinWeb.hidden=joinURL?.origin!==origin;
 if(joinURL&&!joinWeb.hidden)joinWeb.href=joinURL.href;
 else joinWeb.removeAttribute('href');
 web.disabled=false;
 web.textContent='Open spectator ↗';
 ownerControl.hidden=true;
 setMenuOpen(false);
 refreshSetup();
 document.documentElement.dataset.mcpReady='true';
 syncLegacy();
}

async function openLink(url:string){
 if(linkBusy||disposed)return;
 linkBusy=true;
 refreshSetup();
 const revision=resultRevision;
 const error=runningMenu.open?element('mcp-action-error'):element('mcp-link-error');
 error.hidden=true;
 try{
  if(httpLink(url,origin)?.origin!==origin)throw new Error('Unexpected race origin');
  const openai=(window as Window&{openai?:{openExternal?:(params:{href:string;redirectUrl:false})=>void}}).openai;
  if(!app.getHostCapabilities()?.openLinks&&openai?.openExternal){
   openai.openExternal({href:url,redirectUrl:false});
   return;
  }
  const result=await app.openLink({url});
  if(result.isError)throw new Error('Link request was denied');
 }catch{if(currentResult(revision)){error.textContent='The host could not open this link.';error.hidden=false;}}
 finally{linkBusy=false;if(!disposed)refreshSetup();}
}

app.onhostcontextchanged=context;
app.ontoolinput=input=>{
 if(!hosted)status.textContent='MCP connected · Preparing race setup…';
 if(!hosted&&(input.arguments?.driver==='human'||input.arguments?.driver==='autopilot')&&!document.hidden){
  const circuit=isCircuit(input.arguments.circuit)?input.arguments.circuit:'monza';prepareEmbeddedRace(circuit==='las-vegas');prepareRaceCircuit(circuit);
 }
};
function showSetupNote(text:string){
 const note=element('mcp-setup-note');
 note.textContent=text;
 note.hidden=!text;
}
// No result at all within a few seconds means the host never delivered one.
const setupNoteTimer=setTimeout(()=>{if(!origin&&element('mcp-setup-note').hidden)showSetupNote('Waiting for the host to open the race.');},6000);
app.ontoolresult=result=>{
 if(hosted&&!result._meta?.connection&&!result._meta?.liveInvitation)return;
 const revision=++resultRevision;
 void applyResult(revision,result).then(()=>{if(currentResult(revision))showSetupNote('');}).catch(error=>{
  if(!currentResult(revision))return;
  const message=error instanceof Error?error.message:'Unable to open race';
  status.textContent=message;
  showSetupNote(message);
 });
};
const observer=new IntersectionObserver(([entry])=>{
 const hidden=!entry.isIntersecting;
 document.documentElement.dataset.mcpHidden=String(hidden);
 document.dispatchEvent(new Event('mcp-visibility'));
 clearSuspend();
 if(hidden)suspendTimer=setTimeout(()=>view?.suspend3D(),20_000);
 else updateStatus();
});
observer.observe(document.documentElement);
const statusTimer=setInterval(updateStatus,300);
menu.oncancel=event=>{
 if(!canDismissSetup())event.preventDefault();
};
for(const dialog of [menu,runningMenu])dialog.onclose=()=>{
 refreshSetup();
 if(!menu.open&&!runningMenu.open&&document.activeElement===document.body)menuToggle.focus();
};
function teardown(){
 if(disposed)return;
 disposed=true;
 lifetime.abort();
 clearSuspend();
 stopControllers();
 clearRaceView();
 releaseDriveOutput();cancelPreparedCircuit();observer.disconnect();
 stopSizeNotifications?.();
 clearInterval(statusTimer);clearTimeout(setupNoteTimer);
 app.onhostcontextchanged=undefined;app.ontoolinput=undefined;app.ontoolresult=undefined;app.onerror=undefined;
 clearDriverKeyInput();
 for(const node of [copy,guestCopy,play,expand,web,joinWeb,menuToggle,menuClose,backToFeed,ownerControl,releaseSeat,driverKeyToggle,element('mcp-change-join-driver')])node.onclick=null;
 setup.onsubmit=null;setup.onchange=null;jevProviderSelect.onchange=null;driverControlSelect.onchange=null;driverKeyInput.oninput=null;joinField.oninput=null;joinForm.onsubmit=null;
 for(const dialog of [menu,runningMenu]){dialog.onclose=null;dialog.oncancel=null;}
 menu.close();runningMenu.close();
 window.removeEventListener('pagehide',teardown);
 window.removeEventListener('beforeunload',teardown);
}
window.addEventListener('pagehide',teardown,{once:true});
window.addEventListener('beforeunload',teardown,{once:true});
app.onteardown=async()=>{
 teardown();
 return {};
};
app.onerror=()=>{if(!view)showSetupNote('Could not connect to the host. Reopen the app to retry.');};

function releaseOpponent(){
 if(player==='both'){
  player='a';
  const b=controllers.pop();
  b?.close();
  play.textContent=ready?'Leave team A':'Ready team A';
  releaseSeat.hidden=true;
 }
}
function copyInvite(button:HTMLButtonElement,input:HTMLInputElement){
 const revision=resultRevision;
 return copyField(button,input,'Copied','Selected — press ⌘C / Ctrl+C',()=>currentResult(revision));
}
copy.onclick=()=>void copyInvite(copy,field);
guestCopy.onclick=()=>void copyInvite(guestCopy,guestInvite);
play.onclick=()=>{ready=!ready;syncLegacy();};
expand.onclick=async()=>{
 if(expandBusy||disposed)return;
 expandBusy=true;refreshSetup();
 const error=element('mcp-action-error');
 error.hidden=true;
 try{await app.requestDisplayMode({mode:mode==='inline'?'fullscreen':'inline'});}
 catch{if(!disposed){error.textContent='The host could not change the app size.';error.hidden=false;}}
 finally{expandBusy=false;if(!disposed)refreshSetup();}
};
web.onclick=()=>{
 const url=live?liveSpectatorURL(origin,live):hosted?.links?.spectator;
 if(url)void openLink(url);
};
joinWeb.onclick=event=>{
 event.preventDefault();
 if(linkBusy||disposed||joinWeb.hidden)return;
 releaseOpponent();
 void openLink(joinWeb.href);
};
releaseSeat.onclick=releaseOpponent;
menuToggle.onclick=()=>{
 const phase=view?.connection.state?.race.phase;
 setMenuOpen(true,(isRaceStarted()||phase==='finished'||player==='spectator'&&!strategySeat)?'race':'setup');
};
menuClose.onclick=()=>setMenuOpen(false);
backToFeed.onclick=()=>{if(canDismissSetup())setMenuOpen(false);};
element('mcp-change-join-driver').onclick=()=>setup.querySelector<HTMLInputElement>('[name="driver"]:checked')?.focus();
setup.onchange=()=>{setKeyError('');refreshSetup();};
jevProviderSelect.onchange=()=>{refreshSetup();};
driverControlSelect.onchange=()=>{refreshSetup();};
driverKeyInput.oninput=()=>{
 setKeyError('');
 if(selectedDriver()!=='jev')return;
 const trimmed=driverKeyInput.value.trim();
 if(trimmed.startsWith('sk-or-')&&jevProviderSelect.value!=='openrouter'){
  jevProviderSelect.value='openrouter';
  refreshSetup();
 }else if(trimmed.startsWith('vck_')&&jevProviderSelect.value!=='vercel'){
  jevProviderSelect.value='vercel';
  refreshSetup();
 }
};
driverKeyToggle.onclick=()=>{
 const visible=driverKeyInput.type==='text';
 driverKeyInput.type=visible?'password':'text';
 driverKeyToggle.textContent=visible?'Show':'Hide';
 driverKeyToggle.setAttribute('aria-pressed',String(!visible));
};
setup.onsubmit=async event=>{
 event.preventDefault();
 if(acceptButton.disabled)return;
 const error=element('mcp-join-error');
 error.textContent='';
 const circuit=selectedCircuit();
 const laps=selectedLaps();
 const driver=selectedDriver();
 const multiplayer=multiplayerToggle.checked;
 const needsKey=isAiDriver(driver);
 const apiKey=needsKey?driverKeyInput.value.trim():'';
 const jevProvider=driver==='jev'?selectedJevProvider():undefined;
 const controlStyle=selectedControlStyle();
 if(needsKey&&!apiKey){
  setKeyError(driver==='luna'?'Paste your OpenAI API key to drive with Luna.':'Paste your API key to drive with Jev System 1.');
  driverKeyInput.focus();
  return;
 }
 if(!telemetry)prepareEmbeddedRace(circuit==='las-vegas');
 setupBusy=true;
 const revision=++resultRevision;
 refreshSetup();
 try{
  const snapshot=view?.connection.state;
  const canConfigureLobby=Boolean(live&&strategyPractice&&practiceKey&&strategySeat==='a'&&knownLive==='running'&&(!snapshot||snapshot.race.phase==='lobby'));
  const immediateAutoStart=!multiplayer&&!needsKey;
  let configured=false;
  if(canConfigureLobby&&live&&practiceKey){
    const request=app.callServerTool({
     name:'configure_grand_prix_strategy',
     arguments:{room:live.room,key:practiceKey,circuit,laps,driver,multiplayer},
    });
    if(driver==='human'&&strategyDriver!=='human')prepareDriveOutput();
    const result=await request;
    if(!currentResult(revision))return;
    if(!result.isError){
     await applyResult(revision,result,{collapseMenu:!needsKey,autoStart:immediateAutoStart});
     if(!currentResult(revision))return;
     void shareResultFilter(result);
     configured=true;
    }
  }
  if(!configured){
   await openFromWidget(revision,'open_grand_prix_strategy',{circuit,laps,driver,multiplayer},{collapseMenu:!needsKey,autoStart:immediateAutoStart});
  }
  if(!currentResult(revision))return;
  if(needsKey){
   if(!live||!practiceKey||!strategySeat)throw new Error('Could not bind driver API key to this race seat.');
   await submitDriverKey(live.room,strategySeat,practiceKey,driver,apiKey,controlStyle,jevProvider);
   if(!currentResult(revision))return;
   clearDriverKeyInput();
   setupComplete=true;
   setMenuOpen(false);
   if(!multiplayer&&strategySeat==='a'){
    pendingAutoStart=true;
    expectedLobby={circuit,laps,driver,controlStyle};
    updateStatus();
   }
  }
 }catch(e){
  if(!currentResult(revision))return;
  if(needsKey){setMenuOpen(true);setKeyError(e instanceof Error?e.message:'Could not configure the driver key.');}
  else error.textContent=e instanceof Error?e.message:'Could not set up race.';
 }
 finally{releaseDriveOutput();setupBusy=false;if(!disposed)refreshSetup();}
};
async function stopActiveRace(){
 if(ownerControl.disabled||ownerControl.hidden||disposed)return;
 const error=element('mcp-action-error');
 error.hidden=true;
 if(live&&!strategyPractice){
  await openLink(ownerRaceURL(origin,live.room));
  return;
 }
 if(live&&strategyPractice){
  if(!practiceKey||strategySeat==='b'||knownLive!=='running')return;
  const revision=resultRevision;
  stopBusy=true;
  refreshSetup();
  try{
   const result=await app.callServerTool({name:'stop_grand_prix_chat_strategy',arguments:{room:live.room,key:practiceKey}});
   if(result.isError)throw new Error('Could not stop the race.');
   if(currentResult(revision))knownLive='stopped';
  }catch{if(currentResult(revision)){error.textContent='Could not stop the race.';error.hidden=false;}}
  finally{stopBusy=false;if(!disposed){refreshSetup();updateStatus();}}
  return;
 }
 if(!live&&hosted){
  const controller=controllers.find(c=>c.canReset)??(view?.connection.canReset?view.connection:null);
  if(controller&&resetCommand.run(()=>controller.send({type:'reset'})))refreshSetup();
 }
}
ownerControl.onclick=()=>{void stopActiveRace();};
function watchInvitation(text:string){
 return text.startsWith('jev-live:')||(URL.canParse(text)&&new URL(text).searchParams.has('live'));
}
const joinInvitation=()=>joinField.value.trim().replace(/^`([^`]+)`$/,'$1');
function syncJoinAction(){
 const watch=watchInvitation(joinInvitation());
 element('mcp-join-driver').parentElement!.hidden=watch;
 refreshSetup();
}
joinField.oninput=syncJoinAction;

joinForm.onsubmit=async event=>{
 event.preventDefault();
 if(joinSubmit.disabled||disposed)return;
 const error=element('mcp-join-error');
 error.textContent='';
 const invite=joinInvitation();
 const watch=watchInvitation(invite);
 const driver=watch?'autopilot':selectedDriver();
 const needsKey=isAiDriver(driver);
 const apiKey=needsKey?driverKeyInput.value.trim():'';
 const jevProvider=driver==='jev'?selectedJevProvider():undefined;
 const controlStyle=selectedControlStyle();
 if(needsKey&&!apiKey){
  setKeyError(driver==='luna'?'Paste your OpenAI API key to drive with Luna.':'Paste your API key to drive with Jev System 1.');
  driverKeyInput.focus();
  return;
 }
 joinBusy=true;
 const revision=++resultRevision;
 refreshSetup();
 try{
  const legacy=watch||invite.startsWith('jev:')||/^https?:/i.test(invite);
  const name=legacy?'open_grand_prix':'open_grand_prix_strategy';
  await openFromWidget(revision,name,{invite,driver},{collapseMenu:!needsKey,autoStart:false});
  if(!currentResult(revision))return;
  if(needsKey){
   if(!live||!practiceKey||!strategySeat)throw new Error('Could not bind driver API key to Team B.');
   await submitDriverKey(live.room,strategySeat,practiceKey,driver,apiKey,controlStyle,jevProvider);
   if(!currentResult(revision))return;
   clearDriverKeyInput();
   setupComplete=true;
   setMenuOpen(false);
  }
  joinField.value='';
  syncJoinAction();
  joinPanel.open=false;
 }catch(e){
  if(!currentResult(revision))return;
  if(needsKey&&live&&strategySeat==='b'){setMenuOpen(true);setKeyError(e instanceof Error?e.message:'Could not configure the driver key.');}
  else error.textContent=e instanceof Error?e.message:'Unable to join race';
 }
 finally{releaseDriveOutput();joinBusy=false;if(!disposed)refreshSetup();}
};

setMenuOpen(true);
await app.connect().then(()=>{
 if(!disposed)stopSizeNotifications=app.setupSizeChangedNotifications();
}).catch(()=>{if(!disposed)showSetupNote('Could not connect to the host. Reopen the app to retry.');});
const ctx=app.getHostContext();
if(ctx)context(ctx);
