import {seriesTitle,unbranded} from './race/branding';
import {isAiDriver,JEV_PROVIDER_COPY,submitDriverKey} from './race/driver-key';
import {normalizeStrategyFilter} from './race/strategy-filter';
import {STRATEGY_EVENT} from './race/strategy-events';
import {App,applyDocumentTheme,applyHostStyleVariables,applyHostFonts,type McpUiHostContext} from '@modelcontextprotocol/ext-apps';
import {prepareRaceCircuit,cancelPreparedCircuit} from './race/circuit-model';
import {prepareEmbeddedRace} from './race/scene';
import {mountRace} from './race/ui';
import type {SendDriverQuestion} from './race/driver-radio';
import type {Connection} from './race/network';
import {PERSONAS,isJevProvider,isStrategyDriver,type JevProvider,type Race,type RaceState,type StrategyDriver,type Team} from './race/types';
import {AI_CONTROL_LABELS,isAiControlStyle,type AiControlStyle} from './race/ai-controls';
import {CIRCUITS,getTrack,isCircuit,type CircuitId,type Track} from './race/track';
import {copyField} from './clipboard';
import {ASSIST_PRESETS,PRESET_COPY,changeAssists,driverAssists,isAssistPreset,onAssists,presetOf,setFirstPreset} from './race/driver-assists';
import {bindEngineerHelp,engineerHelp,engineerPrompt} from './race/engineer-invite';
import {httpLink,pendingRaceCommand} from './race/web-links';
import type {mountReplay} from './race/replay-view';
import {bindSetupSteps,setupStepNavigation} from './race/setup-steps';
import {circuitOutline,drawCircuit} from './race/circuit-outline';
import {isLiveKey,isRoomId,raceSessionLabel,liveSpectatorURL,ownerRaceURL,
 CHAT_STRATEGY_LAPS,type LiveInvitation,type LivePhase} from './race/live';
import './mcp.css';

type MountedView={connection:Connection;suspend3D:()=>void;dispose:()=>void;exitCleanBroadcast?:()=>void};
type DisplayMode='inline'|'fullscreen';
type Result=Parameters<NonNullable<App['ontoolresult']>>[0];
type ReplayMeta={race:string;driver:number|null;lap:number|null;view:'3d'|'telemetry';url:string;benchmarkRoom?:string;benchmarkKey?:string;driverName?:string};
const driverLabel=(driver:string|undefined)=>driver==='human'?'Manual':driver==='jev'?'Jev System 1':driver==='luna'?'Luna':'Autopilot';

const app=new App({name:seriesTitle,version:'1.0.0'},{},{autoResize:false});
const element=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id)! as T;
const raceApp=element('app');
const status=element('mcp-status'),menu=element<HTMLDialogElement>('mcp-menu'),runningMenu=element<HTMLDialogElement>('mcp-running-menu'),menuToggle=element<HTMLButtonElement>('mcp-menu-toggle'),
 menuClose=element<HTMLButtonElement>('mcp-menu-close'),
 crew=element('mcp-crew'),
 setup=element<HTMLFormElement>('mcp-setup'),acceptButton=element<HTMLButtonElement>('mcp-accept'),
 driverKeyPanel=element('mcp-driver-key-panel'),driverKeyLabel=element('mcp-driver-key-label'),
 jevProviderSelect=element<HTMLSelectElement>('mcp-jev-provider'),
 driverKeyInput=element<HTMLInputElement>('mcp-driver-key'),
 driverKeyError=element('mcp-driver-key-error'),
 driverControlSelect=element<HTMLSelectElement>('mcp-driver-control-style'),
 driverControlDesc=element('mcp-driving-mode-desc'),
 driverKeyToggle=element<HTMLButtonElement>('mcp-driver-key-toggle'),
 multiplayerToggle=element<HTMLInputElement>('mcp-multiplayer'),rivalControls=element('mcp-rival-controls'),
 rivalInvite=element('mcp-rival-invite'),rivalMenu=element<HTMLButtonElement>('mcp-rival-menu'),
 multiplayerStatus=element('mcp-multiplayer-status'),
 guestInvite=element<HTMLInputElement>('mcp-guest-invite'),guestCopy=element<HTMLButtonElement>('mcp-guest-copy'),
 guestPrompt=element<HTMLInputElement>('mcp-guest-prompt'),guestPromptCopy=element<HTMLButtonElement>('mcp-guest-prompt-copy'),
 joinPanel=element<HTMLDetailsElement>('mcp-join-panel'),
 joinForm=element<HTMLFormElement>('mcp-join-form'),joinField=element<HTMLInputElement>('mcp-join'),
 joinSubmit=joinForm.querySelector<HTMLButtonElement>('button[type=submit]')!,
 backToFeed=element<HTMLButtonElement>('mcp-back-feed'),web=element<HTMLButtonElement>('mcp-web'),
 expand=element<HTMLButtonElement>('mcp-fullscreen'),expandSetup=element<HTMLButtonElement>('mcp-expand-setup'),ownerControl=element<HTMLButtonElement>('mcp-owner');
const engineer=element('mcp-engineer');
engineer.innerHTML=engineerHelp('mcp-mode-pill');
const updateEngineerHelp=bindEngineerHelp(engineer)!;
const shell=raceApp.parentElement!;
const setupFields=menu.querySelector<HTMLElement>('.mcp-setup-fields')!;
const setupCard=menu.querySelector<HTMLElement>('.mcp-menu-dialog')!;
const setupFooter=menu.querySelector<HTMLElement>('.mcp-setup-actions')!;
const runningCard=runningMenu.querySelector<HTMLElement>('.mcp-menu-dialog')!;
element('mcp-setup-nav').innerHTML=setupStepNavigation(['Circuit','Driver','Pit wall']);
const setupSteps=bindSetupSteps(menu,setupFields);

let disposed=false;
let view:MountedView|null=null,mode:DisplayMode='inline';
let replayView:ReturnType<typeof mountReplay>|undefined,replayUrl:URL|undefined,replayPending=false;
const isReplay=()=>replayPending||Boolean(replayView);
let broadcastDisplayQueue=Promise.resolve(),pendingBroadcastDisplayChanges=0;
let live:LiveInvitation|null=null,knownLive:LivePhase='running',origin='';
let strategyPractice=false,practiceKey:string|undefined,strategySeat:Team|undefined;
let strategyDriver:StrategyDriver='autopilot',pendingAutoStart=false;
let expectedLobby:{circuit:CircuitId;laps:number;driver:StrategyDriver;controlStyle?:AiControlStyle}|null=null;
let lastAiDriver:'jev'|'luna'|null=null;
let telemetry=false,setupBusy=false,stopBusy=false,joinBusy=false,menuAutoCollapsed=false;
let mountSequence=0;
let setupComplete=false,resultRevision=0,linkBusy=false,expandBusy=false;
let stopSizeNotifications:(()=>void)|undefined;
const lifetime=new AbortController(),startCommand=pendingRaceCommand();
const currentResult=(revision:number)=>!disposed&&revision===resultRevision;
document.documentElement.dataset.mcpApp='true';
if(document.documentElement.hasAttribute('data-chatgpt-directory')){
 for(const option of setup.querySelectorAll<HTMLInputElement>('[name="driver"]')){
  if(option.value==='jev'||option.value==='luna')option.closest('label')?.remove();
 }
}

const selectedCircuit=()=>setup.querySelector<HTMLInputElement>('[name="circuit"]:checked')?.value as CircuitId??'monza';
const selectedLaps=()=>{
 const value=Number(setup.querySelector<HTMLInputElement>('[name="laps"]:checked')?.value);
 return value===10?10:CHAT_STRATEGY_LAPS;
};
const selectedDriver=():StrategyDriver=>{
 const value=setup.querySelector<HTMLInputElement>('[name="driver"]:checked')?.value;
 return isStrategyDriver(value)?value:'autopilot';
};

const lengthLabel=(track:Track)=>`${(track.OFFICIAL_LENGTH/1000).toFixed(3)} km`;
const lightingLabel=(track:Track)=>track.night?'Night':'Day';
const circuitOutlines=new Map<CircuitId,ReturnType<typeof circuitOutline>>();
for(const card of setup.querySelectorAll<HTMLElement>('.mcp-track-choice')){
 const id=card.dataset.circuit;
 if(!isCircuit(id))continue;
 const track=getTrack(id),outline=circuitOutline(track);
 circuitOutlines.set(id,outline);
 drawCircuit(card.querySelector('svg')!,outline);
 card.querySelector('.mcp-track-spec')!.textContent=`${track.corners} corners · ${lengthLabel(track)} · ${lightingLabel(track)}`;
}

const circuitBrief=element('mcp-circuit-brief');
const briefOutline=circuitBrief.querySelector<SVGSVGElement>('#mcp-brief-outline')!;
function syncSetupReadout(){
 const circuit=selectedCircuit();
 const track=getTrack(circuit);
 if(circuitBrief.dataset.circuit!==circuit){
  circuitBrief.dataset.circuit=circuit;
  const outline=circuitOutlines.get(circuit)!;
  drawCircuit(briefOutline,outline);
  briefOutline.querySelector('.mcp-track-pulse')!.setAttribute('d',outline.path);
  briefOutline.querySelector('.mcp-track-start')!.setAttribute('d',outline.startLine);
  briefOutline.querySelector('.mcp-track-sectors')!.setAttribute('d',outline.sectors);
  element('mcp-grand-prix').textContent=track.grandPrix;
  element('mcp-track-country').textContent=track.country;
  element('mcp-track-coordinates').textContent=track.coordinates;
  element('mcp-track-weather').textContent=`${lightingLabel(track)} · ${track.temperature}°C`;
  element('mcp-track-length').textContent=lengthLabel(track);
  element('mcp-track-corners').textContent=String(track.corners);
 }
 const team=strategySeat??'a';
 const {name,number}=PERSONAS[team];
 const entry=`${selectedLaps()} laps · ${driverLabel(selectedDriver())}`;
 setText(element('mcp-track-entry'),entry);
 setText(element('mcp-team-readout'),`Team ${team.toUpperCase()} · ${name} #${number}`);
 setText(element('mcp-selection-readout'),`${track.name} · ${entry}`);
}

const selectedJevProvider=():JevProvider=>isJevProvider(jevProviderSelect.value)?jevProviderSelect.value:'typesafe';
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
// ChatGPT opens a race for somebody who may never have driven it.
setFirstPreset('easy');
const helpPanel=element('mcp-help');
function syncDrivingHelp(){
 const preset=presetOf(driverAssists());
 for(const input of helpPanel.querySelectorAll<HTMLInputElement>('input'))input.checked=input.value===preset;
 setText(element('mcp-help-note'),preset?PRESET_COPY[preset]:'Your own mix from the cockpit menu.');
}
const stopDrivingHelp=onAssists(syncDrivingHelp);
syncDrivingHelp();
function syncDriverKeyPanel(locked=false){
 const driver=selectedDriver();
 helpPanel.hidden=driver!=='human';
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
function isRaceStarted(){
 const phase=view?.connection.state?.race.phase;
 if(phase!=='lights'&&phase!=='racing')return false;
 return knownLive==='running';
}

function setRadio(name:string,value:string){
 const input=setup.querySelector<HTMLInputElement>(`[name="${name}"][value="${value}"]`);
 if(input)input.checked=true;
}

function syncMenuHeight(){
 const setupModal=menu.matches(':modal');
 const dialog=setupModal?menu:runningMenu;
 if(!dialog.open)return;
 const card=setupModal?setupCard:runningCard;
 const padding=getComputedStyle(dialog);
 const verticalPadding=parseFloat(padding.paddingTop)+parseFloat(padding.paddingBottom);
 // Account for overflow from the fixed controls and the scrollable setup fields.
 let height=card.getBoundingClientRect().height+card.scrollHeight-card.clientHeight;
 if(setupModal){
  const freeSpace=parseFloat(getComputedStyle(setupFooter).marginTop);
  height+=setupFields.scrollHeight-setupFields.clientHeight-freeSpace;
 }
 shell.style.setProperty('--mcp-modal-height',`${Math.max(setupModal?420:0,Math.ceil(height+verticalPadding))}px`);
}

const menuResize=new ResizeObserver(syncMenuHeight);
for(const node of [menu,runningMenu,setupCard,runningCard,...setupFields.querySelectorAll('[data-setup-panel]')])menuResize.observe(node,{box:'border-box'});

function setMenuOpen(open:boolean,screen:'setup'|'race'='setup'){
 const target=screen==='setup'?menu:runningMenu;
 const inline=target===menu&&!view;
 const wasOpen=menu.open||runningMenu.open;
 const changingPresentation=open&&target.open&&target.hasAttribute('data-inline')!==inline;
 const focused=changingPresentation&&document.activeElement instanceof HTMLElement&&target.contains(document.activeElement)
  ?document.activeElement:null;
 const scrollTop=changingPresentation?(inline?setupFields.scrollTop:window.scrollY):0;
 for(const dialog of [menu,runningMenu])if(dialog.open&&(!open||dialog!==target))dialog.close();
 if(changingPresentation)target.close();
 if(open&&!target.open){
  if(inline){target.dataset.inline='true';target.show();}
  else{delete target.dataset.inline;target.showModal();}
 }
 refreshSetup();
 syncMenuHeight();
 if(changingPresentation){
  focused?.focus({preventScroll:true});
  if(inline)window.scrollTo(0,scrollTop);
  else setupFields.scrollTop=scrollTop;
 }
 if(!open&&wasOpen&&document.activeElement===document.body)menuToggle.focus();
}

const fieldsets=setup.querySelectorAll<HTMLFieldSetElement>('fieldset');
const canDismissSetup=()=>Boolean(view&&setupComplete&&!setupBusy&&!joinBusy);
function refreshSetup(){
 const replay=isReplay();
 setText(web,replay?'Open in browser ↗':'Open spectator ↗');
 setText(element('mcp-menu-heading'),replay?'Replay menu':'Race menu');
 menuToggle.title=replay?'Replay menu':'Race menu';
 menuToggle.setAttribute('aria-label',menuToggle.title);
 menuToggle.setAttribute('aria-expanded',String(menu.open||runningMenu.open));
 expand.disabled=expandBusy;
 expandSetup.disabled=expandBusy;
 if(replay){
  rivalMenu.hidden=ownerControl.hidden=true;
  web.disabled=!replayUrl||linkBusy;
  menuToggle.disabled=!replayUrl;
  menuToggle.setAttribute('aria-controls','mcp-running-menu');
  return;
 }
 const running=isRaceStarted();
 const locked=!origin||setupBusy||joinBusy||stopBusy||running;
 for(const group of fieldsets)group.disabled=locked;
 syncDriverKeyPanel(locked);
 syncSetupReadout();
 const canInvite=Boolean(strategySeat==='a'&&guestInvite.value&&knownLive==='running');
 multiplayerToggle.disabled=!canInvite||setupBusy||joinBusy||stopBusy;
 rivalControls.hidden=!canInvite&&Boolean(live);
 rivalMenu.hidden=!canInvite;
 updateRivalInvite(view?.connection.state);
 acceptButton.disabled=locked;
 acceptButton.textContent=setupBusy?'Setting up race…':'Set up race';
 joinField.disabled=locked;
 joinSubmit.disabled=locked;
 joinSubmit.textContent=joinBusy?'Joining race…':watchInvitation(joinInvitation())?'Watch race':'Join Team B';
 backToFeed.hidden=backToFeed.disabled=!canDismissSetup();
 menuToggle.disabled=!view||menu.open&&!setupComplete;
 menuToggle.setAttribute('aria-controls',running||view?.connection.state?.race.phase==='finished'?'mcp-running-menu':'mcp-menu');
 const canStopStrategy=Boolean(live&&strategyPractice&&practiceKey&&strategySeat!=='b'&&knownLive==='running');
 const ownerLink=Boolean(live&&!strategyPractice);
 ownerControl.hidden=!(canStopStrategy||ownerLink);
 ownerControl.disabled=stopBusy||ownerLink&&linkBusy;
 ownerControl.textContent=stopBusy?'Stopping…':ownerLink?'Owner controls ↗':'Stop race';
 web.disabled=!view||linkBusy;
}

function syncFormFromStructuredContent(data:unknown){
 const choices=data as {circuit?:unknown;laps?:unknown;driver?:unknown;multiplayer?:unknown}|undefined;
 if(isCircuit(choices?.circuit))setRadio('circuit',choices.circuit);
 if(choices?.laps===5||choices?.laps===10)setRadio('laps',String(choices.laps));
 if(isStrategyDriver(choices?.driver))setRadio('driver',choices.driver);
 if(typeof choices?.multiplayer==='boolean')multiplayerToggle.checked=choices.multiplayer;
 syncDriverKeyPanel();
 syncSetupReadout();
}

let suspendTimer:ReturnType<typeof setTimeout>|undefined;
function clearSuspend(){if(suspendTimer!==undefined){clearTimeout(suspendTimer);suspendTimer=undefined;}}
function clearRaceView(){
 clearSuspend();
 if(!disposed&&document.body.classList.contains('clean-feed'))syncBroadcastDisplay(false);
 view?.dispose();
 view=null;
 startCommand.reset();
}
function clearReplayView(){
 replayView?.dispose();
 replayView=undefined;replayUrl=undefined;replayPending=false;
}

function prepareReplay(){
 if(replayPending)return;
 clearReplayView();
 clearRaceView();
 cancelPreparedCircuit();
 live=null;
 raceApp.classList.remove('showroom-view','team-view');
 raceApp.removeAttribute('data-strategy-practice');
 raceApp.replaceChildren();
 replayPending=true;
 setMenuOpen(false);
 setText(status,unbranded?'Loading practice replay…':'Loading historical replay…');
}

async function showReplay(revision:number,meta:ReplayMeta){
 prepareReplay();
 const url=httpLink(meta.url,origin);
 if(!url||url.origin!==origin||!meta.race||
    (meta.benchmarkRoom&&(!isRoomId(meta.benchmarkRoom)||!isLiveKey(meta.benchmarkKey)))){
  throw new Error(unbranded?'Could not open the practice replay.':'Could not open the historical replay.');
 }
 const {mountReplay}=await import('./race/replay-view');
 if(!currentResult(revision))return;
 const params=new URLSearchParams({replay:meta.race,view:meta.view});
 if(meta.benchmarkRoom)params.set('benchmark',meta.benchmarkRoom);
 replayUrl=url;
 replayView=mountReplay(params,{
  embedded:true,origin,openLink,benchmarkKey:meta.benchmarkKey,
  initialDriver:meta.driver??undefined,initialLap:meta.lap??undefined,
  onRaceChange:race=>{
   if(race.id===url.searchParams.get('replay'))return;
   url.searchParams.set('replay',race.id);
   url.searchParams.delete('driver');
   url.searchParams.delete('lap');
  },
  onViewChange:nextView=>{url.searchParams.set('view',nextView);},
 });
 replayView.setSuspended(document.hidden||document.documentElement.dataset.mcpHidden==='true');
 replayPending=false;
 setText(status,meta.benchmarkRoom?`Strategy benchmark${meta.driverName?' · '+meta.driverName:''}`:unbranded?'Practice replay':'Historical replay');
 refreshSetup();
 document.documentElement.dataset.mcpReady='true';
}

function updateRivalInvite(snapshot:Connection['state']|undefined){
 rivalInvite.hidden=!(strategySeat==='a'&&multiplayerToggle.checked&&guestInvite.value&&knownLive==='running');
 const joined=snapshot?.guestJoined===true;
 rivalInvite.toggleAttribute('data-joined',joined);
 setText(multiplayerStatus,joined?'Team B joined':'Waiting for Team B');
}

function setText(node:HTMLElement,text:string){if(node.textContent!==text)node.textContent=text;}
let setupPhase:string|undefined,setupLivePhase:LivePhase|undefined;
function updateStatus(){
 if(!live||document.documentElement.dataset.mcpHidden==='true')return;
 const connection=view?.connection,snapshot=connection?.state;
 if(snapshot){
  const race=snapshot.race;
  if(race.phase!=='lobby'&&!menuAutoCollapsed&&!setupBusy&&!joinBusy){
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
    void briefEngineer(race);
   }
  }
 }
 let message:string;
 if(snapshot?.live&&(knownLive==='running'||snapshot.live!=='running'))knownLive=snapshot.live;
 const strategy=strategySeat==='b'?snapshot?.guestChatStrategy:snapshot?.chatStrategy;
 const webhook=strategySeat==='b'?snapshot?.guestStrategyWebhook:snapshot?.strategyWebhook;
 const strategyDriverName=PERSONAS[strategySeat??strategy?.team??'a'].name;
 const connected=knownLive==='running'&&webhook==='connected';
 updateEngineerHelp(strategySeat&&knownLive==='running'?engineerPrompt(live.room,strategySeat):'',connected);
 crew.toggleAttribute('data-compact',connected&&strategy?.state!=='applied'&&strategy?.state!=='fallback');
 if(strategySeat){
  if(knownLive!=='running')setText(crew,'Strategy session ended.');
  else if(strategy?.state==='applied')setText(crew,`ChatGPT radio delivered to ${strategyDriverName}`);
  else if(strategy?.state==='fallback')setText(crew,`Pit wall covered ${strategyDriverName}’s strategy window`);
  else if(webhook==='failed')setText(crew,'No ChatGPT acknowledgement · Pit wall available');
  else if(webhook==='delivered')setText(crew,'Telemetry received · Waiting for radio');
  else setText(crew,'');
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
  if(strategySeat==='b')message+=` · Team B (${PERSONAS.b.name})`;
  else if(snapshot?.guestJoined)message+=' · Multiplayer';
  if(snapshot?.stepLockWaiting)message+=' · Waiting on AI';
 }else{
  message=raceSessionLabel(knownLive,strategyPractice,snapshot?.guestJoined);
 }
 if(connection?.status==='RECONNECTING')message+=' · Reconnecting…';
 else if(connection?.status==='INVALID LIVE INVITATION')message='Invitation is invalid or expired';
 else if(!snapshot)message+=' · Connecting…';
 updateRivalInvite(snapshot);
 setText(status,message);
 const phase=snapshot?.race.phase;
 if(phase&&phase!=='lobby')startCommand.reset();
 if(phase!==setupPhase||knownLive!==setupLivePhase){
  setupPhase=phase;setupLivePhase=knownLive;
  refreshSetup();
 }
}

function context(c:McpUiHostContext){
 if(c.theme)applyDocumentTheme(c.theme);
 if(c.styles?.variables)applyHostStyleVariables(c.styles.variables);
 if(c.styles?.css?.fonts)applyHostFonts(c.styles.css.fonts);
 if(c.safeAreaInsets){
  const {top,right,bottom,left}=c.safeAreaInsets;
  document.body.style.padding=`${top}px ${right}px ${bottom}px ${left}px`;
 }
 if(c.availableDisplayModes)expandSetup.hidden=expand.hidden=!c.availableDisplayModes.includes('fullscreen');
 if(c.displayMode==='inline'||c.displayMode==='fullscreen'){
  setDisplayMode(c.displayMode);
 }
 refreshSetup();
}

function setDisplayMode(next:DisplayMode){
 if(mode==='fullscreen'&&next==='inline'&&!pendingBroadcastDisplayChanges)view?.exitCleanBroadcast?.();
 mode=next;
 document.documentElement.dataset.mcpDisplayMode=mode;
 expand.textContent=mode==='fullscreen'?'Exit fullscreen':'Expand';
 expandSetup.textContent=mode==='fullscreen'?'Exit fullscreen':'Fullscreen';
}

async function requestDisplayMode(next:DisplayMode){
 const {mode:actual}=await app.requestDisplayMode({mode:next});
 if(!disposed&&(actual==='inline'||actual==='fullscreen'))setDisplayMode(actual);
}

function syncBroadcastDisplay(clean:boolean){
 if(!app.getHostContext()?.availableDisplayModes?.includes('fullscreen'))return;
 const next=clean?'fullscreen':'inline';
 pendingBroadcastDisplayChanges++;
 broadcastDisplayQueue=broadcastDisplayQueue.then(async()=>{
  if(!disposed&&mode!==next)await requestDisplayMode(next);
 }).catch(()=>{/* Keep the clean feed usable inside the host's current display mode. */})
  .finally(()=>{pendingBroadcastDisplayChanges--;});
}

function raceOrigin(value:string){
 const url=new URL(value);
 if(url.origin!==value||url.username||url.password||(url.protocol!=='https:'&&(url.protocol!=='http:'||!['localhost','127.0.0.1'].includes(url.hostname)))){
  throw new Error('Could not open this race server.');
 }
 return url.origin;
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

/** From the tool result that opened the app. Later results, such as a new setup, do not repeat it. */
let realtimeSource:string|undefined;
/**
 * ChatGPT has no `realtime` support. A Chrome extension adds it, and offers to connect Voice to this race.
 * The key opens the driver's seat, so only ChatGPT's own page may read the message.
 */
function offerVoiceEngineer(channelId:string,room:string,key:string){
 window.top?.postMessage({__mcpRealtime:true,type:'realtime/request-open',relay:false,serverUrl:origin+'/mcp/realtime',channelId,params:{room,key}},'https://chatgpt.com');
}

let briefing:{room:string;status:'waiting'|'sending'|'sent'|'failed'}={room:'',status:'waiting'};
/** Asks ChatGPT to be the race engineer, with a message in the chat. It also counts for Voice in that chat. */
async function briefEngineer(race:Race){
 if(!realtimeSource||!strategySeat||briefing.status!=='waiting'||!app.getHostCapabilities()?.message)return;
 // A slow answer must not count for a race that opened later.
 const current=briefing;
 current.status='sending';
 try{
  const {engineerBrief}=await import('./race/engineer-prompts');
  const result=await app.sendMessage({role:'user',content:[{type:'text',text:engineerBrief(race,strategySeat,strategyDriver)}]});
  current.status=result.isError?'failed':'sent';
 }catch{current.status='failed';}
}
/** Without the message in the chat, the Chrome extension can still give it to Voice. */
function engineerBriefed(){
 const {status}=briefing;
 if(status==='sent')return true;
 const starting=view?.connection.state?.race.phase==='lobby'&&Boolean(app.getHostCapabilities()?.message);
 return status==='sending'||(status==='waiting'&&starting)?undefined:false;
}

// Its message to Voice can move the keyboard to ChatGPT's message box, while the driver holds the throttle.
window.addEventListener('message',({source,origin:sender,data})=>{
 if(source===window.top&&sender==='https://chatgpt.com'&&data?.__mcpRealtime===true&&data.type==='realtime/focus'&&strategySeat&&view?.connection.state?.driverMode?.[strategySeat]==='human')window.focus();
});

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
 // Keep the current content measurable while the cockpit chunk loads.
 const driverView=!reuseView&&nextDriveView?await import('./race/drive-view'):null;
 if(!currentResult(revision)||seq!==mountSequence)return;
 clearReplayView();
 if(!reuseView)clearRaceView();
 live=invite;
 knownLive=phase;
 strategyPractice=nextPractice;
 raceApp.toggleAttribute('data-strategy-practice',strategyPractice);
 strategySeat=nextSeat;
 practiceKey=nextKey;
 strategyDriver=nextDriver;
 multiplayerToggle.checked=settings?.multiplayer===true;
 pendingAutoStart=Boolean(settings?.autoStart&&strategyPractice&&strategyKey&&strategySeat==='a'&&!multiplayerToggle.checked);
 expectedLobby=pendingAutoStart&&settings?.circuit&&settings?.laps
  ?{circuit:settings.circuit,laps:settings.laps,driver:nextDriver}
  :null;
 const invitation=settings?.guestInvitation??'';
 if(guestInvite.value!==invitation){
  guestInvite.value=invitation;
  guestPrompt.value=invitation?`Join this ${seriesTitle} race as Team B with invite ${invitation}`:'';
  guestCopy.textContent='Copy invite';
  guestPromptCopy.textContent='Copy prompt';
 }
 const subscribePrompt=nextPractice&&nextSeat?engineerPrompt(invite.room,nextSeat):undefined;
 const collapseMenu=settings?.collapseMenu??(!nextPractice||nextSeat!=='a'||phase!=='running');
 setupComplete=collapseMenu||reuseView&&setupComplete;
 menuAutoCollapsed=collapseMenu;
 crew.hidden=!strategySeat;

 if(!reuseView){
  const chatRadio=app.getHostCapabilities()?.message?.text?sendDriverQuestion:undefined;
  const canStart=()=>Boolean(strategyKey&&strategySeat==='a');
  const startReady=(state:RaceState)=>(nextSeat==='b'?state.guestStrategyWebhook:state.strategyWebhook)==='connected';
  const onStart=(withoutEngineer?:boolean)=>{
   if(seq!==mountSequence)return;
   pendingAutoStart=false;expectedLobby=null;
   startCommand.run(()=>view?.connection.send({type:'start',startKey:strategyKey,withoutEngineer}));
   const race=view?.connection.state?.race;
   if(race)void briefEngineer(race);
  };

  const source=realtimeSource;
  if(briefing.room!==invite.room)briefing={room:invite.room,status:'waiting'};
  const onVoiceLine=source&&strategyKey?()=>offerVoiceEngineer(source,invite.room,strategyKey):undefined;
  if(driverView&&strategySeat&&strategyKey){
   const driverRoom={room:invite.room,token:strategyKey,links:null,origin,live:true};
   view=driverView.mountDrive(driverRoom,{team:strategySeat,circuit:settings?.circuit,embedded:true,openLink,spectatorURL:liveSpectatorURL(origin,invite),sendDriverQuestion:chatRadio,canStart,startReady,onStart,engineerPrompt:subscribePrompt,
    onVoiceLine,engineerBriefed});
  }else{
   const radioSeat=nextKey?strategySeat:undefined;
   const broadcastRoom={room:invite.room,token:radioSeat&&nextKey?nextKey:invite.key,links:null,origin,live:true};
   view=mountRace(broadcastRoom,{team:null,controller:false,openLink,telemetry,strategySeat:radioSeat,sendDriverQuestion:chatRadio,onCleanBroadcastChange:syncBroadcastDisplay,canStart,startReady,onStart,engineerPrompt:subscribePrompt,onVoiceLine,engineerBriefed});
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

async function openFromWidget(revision:number,args:Record<string,unknown>,options:{collapseMenu?:boolean;autoStart?:boolean}={}){
 const result=await app.callServerTool({name:'open_grand_prix',arguments:args});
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
 const replay=result._meta?.replay as ReplayMeta|undefined;
 if(replay){
  origin=raceOrigin(String(result._meta?.origin));
  await showReplay(revision,replay);
  if(currentResult(revision)&&replay.benchmarkRoom)void shareResultFilter(result);
  return;
 }
 syncFormFromStructuredContent(result.structuredContent);
 const liveInvite=result._meta?.liveInvitation as LiveInvitation|undefined;
 if(!liveInvite)throw new Error('Could not connect to the race. Reopen the app and try again.');
 origin=raceOrigin(String(result._meta?.origin));
 const meta=result._meta!;
 realtimeSource=(meta['io.modelcontextprotocol/realtime'] as {sourceId?:string}|undefined)?.sourceId??realtimeSource;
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
}

async function openLink(url:string){
 if(linkBusy||disposed)return;
 linkBusy=true;
 refreshSetup();
 const revision=resultRevision;
 const error=runningMenu.open?element('mcp-action-error'):element('mcp-link-error');
 error.hidden=true;
 try{
  const target=httpLink(url,origin);
  if(!target||(target.origin!==origin&&!(!unbranded&&isReplay()&&['https://f1archive.org','https://openf1.org'].includes(target.origin))))throw new Error('Unexpected race origin');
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
const hostTool=()=>app.getHostContext()?.toolInfo?.tool.name;
app.ontoolinput=input=>{
 const args=input.arguments??{};
 const liveInput=['circuit','laps','invite','multiplayer'].some(key=>key in args)||typeof args.driver==='string';
 if('race' in args||'mode' in args||'lap' in args||'view' in args||typeof args.driver==='number'||!liveInput&&hostTool()==='open_grand_prix_replay'){
  resultRevision++;
  prepareReplay();
  return;
 }
 if(!live&&!isReplay()&&(liveInput||hostTool()==='open_grand_prix'))setMenuOpen(true);
 if(!live)status.textContent='MCP connected · Preparing race setup…';
 if(!live&&(input.arguments?.driver==='human'||input.arguments?.driver==='autopilot')&&!document.hidden){
  const circuit=isCircuit(input.arguments.circuit)?input.arguments.circuit:'monza';prepareEmbeddedRace(circuit==='las-vegas');prepareRaceCircuit(circuit);
 }
};
function showSetupNote(text:string){
 const note=element('mcp-setup-note');
 note.textContent=text;
 note.hidden=!text;
}
// No result at all within a few seconds means the host never delivered one.
const setupNoteTimer=setTimeout(()=>{
 if(origin||isReplay())return;
 setMenuOpen(true);
 if(element('mcp-setup-note').hidden)showSetupNote('Waiting for the host to open the race.');
},6000);
app.ontoolresult=result=>{
 if(live&&!result._meta?.liveInvitation&&!result._meta?.replay)return;
 if(result._meta?.replay||hostTool()==='open_grand_prix_replay'&&!result._meta?.liveInvitation&&!isReplay())prepareReplay();
 const revision=++resultRevision;
 void applyResult(revision,result).then(()=>{if(currentResult(revision))showSetupNote('');}).catch(error=>{
  if(!currentResult(revision))return;
  const message=error instanceof Error?error.message:'Unable to open race';
  status.textContent=message;
  if(!isReplay()){setMenuOpen(true);showSetupNote(message);}
 });
};
function syncReplayVisibility(){
 replayView?.setSuspended(document.hidden||document.documentElement.dataset.mcpHidden==='true');
}
document.addEventListener('visibilitychange',syncReplayVisibility,{signal:lifetime.signal});
const observer=new IntersectionObserver(([entry])=>{
 const hidden=!entry.isIntersecting;
 document.documentElement.dataset.mcpHidden=String(hidden);
 document.dispatchEvent(new Event('mcp-visibility'));
 syncReplayVisibility();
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
 clearRaceView();
 clearReplayView();
 cancelPreparedCircuit();observer.disconnect();
 menuResize.disconnect();
 stopSizeNotifications?.();
 clearInterval(statusTimer);clearTimeout(setupNoteTimer);
 app.onhostcontextchanged=undefined;app.ontoolinput=undefined;app.ontoolresult=undefined;app.onerror=undefined;
 clearDriverKeyInput();
 for(const node of [guestCopy,guestPromptCopy,rivalMenu,expand,web,menuToggle,menuClose,backToFeed,ownerControl,driverKeyToggle,element('mcp-change-join-driver')])node.onclick=null;
 stopDrivingHelp();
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
app.onerror=()=>{if(!view&&!isReplay())showSetupNote('Could not connect to the host. Reopen the app to retry.');};

function copyInvite(button:HTMLButtonElement,input:HTMLInputElement){
 const revision=resultRevision;
 return copyField(button,input,'Copied','Selected — press ⌘C / Ctrl+C',()=>currentResult(revision));
}
guestCopy.onclick=()=>void copyInvite(guestCopy,guestInvite);
guestPromptCopy.onclick=()=>void copyInvite(guestPromptCopy,guestPrompt);
rivalMenu.onclick=()=>{setMenuOpen(true);setupSteps.show(2,false);multiplayerToggle.focus();};
const toggleFullscreen=async()=>{
 if(expandBusy||disposed)return;
 expandBusy=true;refreshSetup();
 const error=element(menu.open?'mcp-setup-note':'mcp-action-error');
 error.hidden=true;
 try{await requestDisplayMode(mode==='inline'?'fullscreen':'inline');}
 catch{if(!disposed){error.textContent='The host could not change the app size.';error.hidden=false;}}
 finally{expandBusy=false;if(!disposed)refreshSetup();}
};
expand.onclick=expandSetup.onclick=toggleFullscreen;
web.onclick=()=>{if(replayUrl)void openLink(replayUrl.href);else if(live)void openLink(liveSpectatorURL(origin,live));};
menuToggle.onclick=()=>{
 const phase=view?.connection.state?.race.phase;
 setMenuOpen(true,(isRaceStarted()||phase==='finished'||!strategySeat)?'race':'setup');
};
menuClose.onclick=()=>setMenuOpen(false);
backToFeed.onclick=()=>{if(canDismissSetup())setMenuOpen(false);};
element('mcp-change-join-driver').onclick=()=>{
 setupSteps.show(1,false);
 setup.querySelector<HTMLInputElement>('[name="driver"]:checked')?.focus();
};
setupFields.onchange=event=>{
 const input=event.target;
 if(!(input instanceof HTMLInputElement||input instanceof HTMLSelectElement)||input.form!==setup)return;
 if(input===multiplayerToggle&&multiplayerToggle.checked){
  pendingAutoStart=false;
  expectedLobby=null;
 }
 if(input.name==='help'&&isAssistPreset(input.value))changeAssists(ASSIST_PRESETS[input.value]);
 setKeyError('');
 refreshSetup();
 if(input.name==='driver'&&!driverKeyPanel.hidden){
  // Keep the revealed input in view without moving focus off the driver radio.
  const overflow=driverKeyInput.getBoundingClientRect().bottom-setupFields.getBoundingClientRect().bottom;
  setupFields.scrollTop+=Math.max(0,overflow+8);
 }
};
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
 if(acceptButton.disabled||acceptButton.hidden)return;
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
  setupSteps.show(1,false);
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
   const response=await fetch(`${origin}/api/rooms/${live.room}/strategy-configure`,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({key:practiceKey,circuit,laps,driver,multiplayer}),
   });
   if(!currentResult(revision))return;
   if(response.ok){
    const result=await response.json() as Result;
    await applyResult(revision,result,{collapseMenu:!needsKey,autoStart:immediateAutoStart});
    if(!currentResult(revision))return;
    void shareResultFilter(result);
    configured=true;
   }else if(response.status!==404&&response.status!==409){
    throw new Error('Could not update the strategy lobby.');
   }
  }
  if(!configured){
   await openFromWidget(revision,{circuit,laps,driver,multiplayer},{collapseMenu:!needsKey,autoStart:immediateAutoStart});
  }
  if(!currentResult(revision))return;
  if(needsKey){
   if(!live||!practiceKey||!strategySeat)throw new Error('Could not bind driver API key to this race seat.');
   await submitDriverKey(origin,live.room,practiceKey,{team:strategySeat,engine:driver,provider:jevProvider,apiKey,controlStyle},lifetime.signal);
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
  if(needsKey){setMenuOpen(true);setupSteps.show(1,false);setKeyError(e instanceof Error?e.message:'Could not configure the driver key.');driverKeyInput.focus();}
  else error.textContent=e instanceof Error?e.message:'Could not set up race.';
 }
 finally{setupBusy=false;if(!disposed)refreshSetup();}
};
async function stopActiveRace(){
 if(ownerControl.disabled||ownerControl.hidden||disposed)return;
 const error=element('mcp-action-error');
 error.hidden=true;
 if(live&&!strategyPractice){
  await openLink(ownerRaceURL(origin,live.room));
  return;
 }
 if(!live||!practiceKey||strategySeat==='b'||knownLive!=='running')return;
 const revision=resultRevision;
 stopBusy=true;
 refreshSetup();
 try{
  const response=await fetch(`${origin}/api/rooms/${live.room}/strategy-stop`,{
   method:'POST',
   headers:{'Content-Type':'application/json'},
   body:JSON.stringify({key:practiceKey}),
  });
  if(!response.ok)throw new Error('Could not stop the race.');
  if(currentResult(revision))knownLive='stopped';
 }catch{if(currentResult(revision)){error.textContent='Could not stop the race.';error.hidden=false;}}
 finally{stopBusy=false;if(!disposed){refreshSetup();updateStatus();}}
}
ownerControl.onclick=()=>{void stopActiveRace();};
function watchInvitation(text:string){
 return text.startsWith('gp-live:')||text.startsWith('jev-live:')||(URL.canParse(text)&&new URL(text).searchParams.has('live'));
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
  setupSteps.show(1,false);
  setKeyError(driver==='luna'?'Paste your OpenAI API key to drive with Luna.':'Paste your API key to drive with Jev System 1.');
  driverKeyInput.focus();
  return;
 }
 joinBusy=true;
 const revision=++resultRevision;
 refreshSetup();
 try{
  await openFromWidget(revision,{invite,driver},{collapseMenu:!needsKey,autoStart:false});
  if(!currentResult(revision))return;
  if(needsKey){
   if(!live||!practiceKey||!strategySeat)throw new Error('Could not bind driver API key to Team B.');
   await submitDriverKey(origin,live.room,practiceKey,{team:strategySeat,engine:driver,provider:jevProvider,apiKey,controlStyle},lifetime.signal);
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
  if(needsKey&&live&&strategySeat==='b'){setMenuOpen(true);setupSteps.show(1,false);setKeyError(e instanceof Error?e.message:'Could not configure the driver key.');driverKeyInput.focus();}
  else error.textContent=e instanceof Error?e.message:'Unable to join race';
 }
 finally{joinBusy=false;if(!disposed)refreshSetup();}
};

await app.connect().then(()=>{
 if(disposed)return;
 if(!view&&!isReplay()){
  if(hostTool()==='open_grand_prix_replay')prepareReplay();
  else if(hostTool()==='open_grand_prix')setMenuOpen(true);
 }
 stopSizeNotifications=app.setupSizeChangedNotifications();
}).catch(()=>{
 if(disposed)return;
 setMenuOpen(true);
 showSetupNote('Could not connect to the host. Reopen the app to retry.');
});
const ctx=app.getHostContext();
if(ctx)context(ctx);
