import {unbranded,seriesTitle} from './branding';
import {AI_CONTROL_LABELS} from './ai-controls';
import {moveMapDot,setAttributeIfChanged,setTextIfChanged} from './hud-dom';
import {raceSessionLabel} from './live';
import {damageLevel} from './crashes';
import {mountTcamTelemetry,updateHudGauge} from './tcam-telemetry';
import {broadcastView} from './broadcast-view';
import {mountPitTiming} from './pit-timing';
import {classification, opponents, type GridEntry} from './grid';
import {freshTyresFitted,visibleCompound} from './pit-service';
import {TimingTrace,timingColour as stripe} from './live-timing';
import '@fontsource/space-grotesk/400.css';import '@fontsource/space-grotesk/500.css';import '@fontsource/space-grotesk/600.css';import '@fontsource/space-grotesk/700.css';import '@fontsource/space-mono/400.css';
import './style.css';
import {bindEngineerHelp,engineerHelp,type EngineerRaceStart} from './engineer-invite';
import {createScene,type CameraMode} from './scene';
import {createVoiceLine} from './voice-line';
import {connect,createInterpolator,type Connection} from './network';
import {replayControls} from './replay-controls';
import {finishPicture} from './finish-line';
import type {ReplayClip} from './instant-replay';
import {createWebRoom,escapeHtml,httpLink,pendingRaceCommand,watchURL,webURL} from './web-links';
import {PERSONAS,TEAMS,type ChatStrategyRadio,type Compound,type ErsMode,type HostedRoom,type Instruction,type Radio,type Team,type Race,type RaceState} from './types';
import {pitCommitmentPoint} from './strategy-calls';
import {CIRCUITS,getTrack,type CircuitId} from './track';
import {bindJoinInvitation,joinInvitationDisclosure,renderInvitations} from './web-invitations';
import {connectionNeedsAttention,webTopbar} from './web-topbar';
import {radioOverlay} from './radio-overlay';
import {mountDriverRadio,type SendDriverQuestion} from './driver-radio';
import {mountEventLog} from './event-log-view';
import {activeIncident,incidentGap,nextSafetyCarLap,raceControlTelemetry,safetyReleaseSignal,rainLabel,rainLevels,type Hazard,type RainLevel} from './race-control';
const timing=(seconds:number)=>!seconds?'—:—.———':`${Math.floor(seconds/60)}:${(seconds%60).toFixed(3).padStart(6,'0')}`;
const rcSvg=(body:string)=>`<svg class="rc-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const rcIcons={
 flag:rcSvg('<path d="M5 21V4"/><path d="M5 5h10.5l-1.8 4 1.8 4H5" fill="currentColor" fill-opacity=".2"/>'),
 scNow:rcSvg('<path d="M3 14.5h18v3a1 1 0 0 1-1 1h-1.5M5.5 18.5H4a1 1 0 0 1-1-1v-3l2.2-4.4A2 2 0 0 1 7 9h10a2 2 0 0 1 1.8 1.1L21 14.5"/><circle cx="7.5" cy="18.5" r="1.8"/><circle cx="16.5" cy="18.5" r="1.8"/><path d="M9.5 9V7.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V9" fill="currentColor" fill-opacity=".25"/><path d="M12 3.2v1.3M7.5 4.6l1 1M16.5 4.6l-1 1"/>'),
 scNext:rcSvg('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 4v5h-5"/><path d="M12 7.5v4.8l3.2 1.8"/>'),
 scIn:rcSvg('<path d="M9 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3"/><path d="M15 8l-4 4 4 4"/><path d="M11 12h9"/>'),
 dry:rcSvg('<circle cx="12" cy="12" r="4" fill="currentColor" fill-opacity=".2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.8 4.8l1.6 1.6M17.6 17.6l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.8 19.2l1.6-1.6M17.6 6.4l1.6-1.6"/>'),
 light:rcSvg('<path d="M6.5 15.5h10.8a3.7 3.7 0 0 0 .5-7.35 5.2 5.2 0 0 0-10-1.45A3.8 3.8 0 0 0 6.5 15.5Z" fill="currentColor" fill-opacity=".14"/><path d="M12 18.5v2.5"/>'),
 moderate:rcSvg('<path d="M6.5 14.8h10.8a3.7 3.7 0 0 0 .5-7.35 5.2 5.2 0 0 0-10-1.45A3.8 3.8 0 0 0 6.5 14.8Z" fill="currentColor" fill-opacity=".16"/><path d="M9.5 17.8l-.8 3M14.8 17.8l-.8 3"/>'),
 heavy:rcSvg('<path d="M6.5 14.2h10.8a3.7 3.7 0 0 0 .5-7.35 5.2 5.2 0 0 0-10-1.45A3.8 3.8 0 0 0 6.5 14.2Z" fill="currentColor" fill-opacity=".2"/><path d="M8 17.2l-1 3.3M12.2 17.2l-1 3.3M16.4 17.2l-1 3.3"/>'),
};
export function mountRace(room:HostedRoom,options:EngineerRaceStart&{team?:Team|null;controller?:boolean;telemetry?:boolean;strategySeat?:Team;onVoiceLine?:()=>void;engineerBriefed?:()=>boolean|undefined;openLink?:(url:string)=>void;sendDriverQuestion?:SendDriverQuestion;onCleanBroadcastChange?:(clean:boolean)=>void}={}){
 const nodes=new Map<string,HTMLElement>();
 const el=(id:string)=>{
  const cached=nodes.get(id);if(cached)return cached;
  const node=document.getElementById(id)!;nodes.set(id,node);return node;
 };
 const params=new URLSearchParams(location.search);
 const watchLink=!options.openLink&&params.has('watch');
 const team=room.live||watchLink?null:options.team===undefined?(params.get('team')==='a'?'a':params.get('team')==='b'?'b':null):options.team;
 const strategySeat=options.strategySeat;
 const isEngineer=Boolean(team&&params.has('engineer'));
 const standalone=!options.openLink;
 const webMenu=standalone;
 const showIntro=standalone&&params.has('intro');
 const showEventLog=Boolean(options.openLink||room.live||params.has('events'));
 const c=strategySeat?connect(strategySeat,room,{role:'driver',shouldDecide:()=>false})
  :connect(options.controller===false?null:team,room,isEngineer?{role:'engineer'}:undefined);
 const voiceLine=strategySeat?createVoiceLine({team:strategySeat,state:()=>c.state,status:()=>c.status,send:message=>c.send(message),briefed:options.engineerBriefed}):undefined;
 if(voiceLine){
  c.onJoined=()=>{if(c.team===strategySeat){voiceLine.announce();options.onVoiceLine?.();}};
  c.onVoiceOffer=offer=>void voiceLine.answer(offer);
 }
 const interpolate=createInterpolator();let camera:CameraMode=isEngineer?'broadcast':team?`cockpit-${team}`:'broadcast',disposed=false,frameId=0,lastUi=0,lastEvent='',graph:number[]=[],lastTick=-1,lastFrame=performance.now(),fps=60;
 const requests=new AbortController(),startCommand=pendingRaceCommand(),replayCommand=pendingRaceCommand(),resetCommand=pendingRaceCommand();
 const raceStatus='<div class="top-status"><i></i><span id="connection" role="status">CONNECTING</span><span class="mock-badge" id="mode">AUTOPILOT</span></div>';
 const featuredCameras=`<button data-camera="eau-rouge" id="eau-rouge-camera" hidden>Eau Rouge</button><button data-camera="radar" id="radar-camera" hidden>Weather radar</button><button data-camera="pouhon" id="pouhon-camera" hidden>Pouhon</button><button data-camera="sphere" id="sphere-camera" hidden>◉ Sphere</button><button data-camera="strip" id="strip-camera" hidden>↗ The Strip</button><button data-camera="wing" id="wing-camera" hidden>◉ The Wing</button><button data-camera="maggotts" id="maggotts-camera" hidden>↗ Maggotts</button><button data-camera="fanzone" id="fanzone-camera" hidden>Fan zone</button>`;
 const safetyCamera='<button data-camera="safety" hidden>Safety car</button>';
 const embeddedCameras=`<div class="camera-controls"><div class="camera-group" role="group" aria-label="Track cameras"><button data-camera="broadcast">◉ Broadcast</button><button data-camera="chase">Chase</button><button data-camera="pits">Pit lane</button><button data-camera="trackside">Trackside</button><button data-camera="side">Side</button>${safetyCamera}</div><div class="camera-group" role="group" aria-label="Onboard cameras"><button data-camera="cockpit-a">44 Onboard</button><button data-camera="cockpit-b">63 Onboard</button><button data-camera="tcam-a">44 T-cam</button><button data-camera="tcam-b">63 T-cam</button></div><div class="camera-group" role="group" aria-label="Featured cameras"><button data-camera="detail">Car detail</button><button data-camera="showroom">Showroom</button><button data-camera="helicopter">↗ Aerial</button><button data-camera="cable">Cable cam</button>${featuredCameras}</div></div>`;
 const webCameras=`<div class="camera-controls">
  <div class="camera-group" role="group" aria-label="Primary cameras">
   <button data-camera="broadcast">Broadcast</button><button data-camera="cockpit-a">Onboard</button><button data-camera="chase">Chase</button><button data-camera="helicopter">Aerial</button><button data-camera="showroom">Showroom</button>
  </div>
  <details class="camera-more"><summary>More cameras</summary><div class="camera-panel">
   <div class="camera-group" role="group" aria-label="Track cameras">
    <button data-camera="pits">Pit lane</button><button data-camera="trackside">Trackside</button><button data-camera="side">Side</button><button data-camera="cable">Cable cam</button><button data-camera="detail">Car detail</button>${safetyCamera}
   </div>
   <div class="camera-group" role="group" aria-label="Onboard seats">
    <button data-camera="cockpit-a">44 Onboard</button><button data-camera="cockpit-b">63 Onboard</button><button data-camera="tcam-a">44 T-cam</button><button data-camera="tcam-b">63 T-cam</button>
   </div>
   <div class="camera-group" role="group" aria-label="Circuit cameras">${featuredCameras}</div>
  </div></details>
 </div>`;
 const raceControl=standalone?`<details id="race-control-menu" class="race-control-menu" hidden><summary>Race control</summary>
 <fieldset class="race-control-buttons" id="race-control-buttons" hidden disabled>
  <legend>Race control</legend>
  <div class="rc-shell">
   <div class="rc-bar">
    <span class="rc-status" id="rc-status" data-state="green"><i aria-hidden="true"></i><span>GREEN FLAG · DRY TRACK</span></span>
   </div>
   <div class="rc-groups">
    <div class="rc-group rc-group--flag">
     <span class="rc-group-label">Track</span>
     <div class="rc-group-buttons">
      <button type="button" class="rc-btn rc-btn--flag" id="yellow-flags" aria-pressed="false"><span class="rc-icon" aria-hidden="true">${rcIcons.flag}</span><span class="rc-label">Yellow flags</span></button>
     </div>
    </div>
    <div class="rc-group rc-group--sc">
     <span class="rc-group-label">Safety car</span>
     <div class="rc-group-buttons">
      <button type="button" class="rc-btn rc-btn--sc" id="deploy-safety-car" data-active="false"><span class="rc-icon" aria-hidden="true">${rcIcons.scNow}</span><span class="rc-label">Deploy now</span></button>
      <button type="button" class="rc-btn rc-btn--sc" id="queue-safety-car" data-active="false"><span class="rc-icon" aria-hidden="true">${rcIcons.scNext}</span><span class="rc-label">Deploy next lap</span></button>
      <button type="button" class="rc-btn rc-btn--sc-in" id="return-safety-car" data-active="false"><span class="rc-icon" aria-hidden="true">${rcIcons.scIn}</span><span class="rc-label">Safety car in next lap</span></button>
     </div>
    </div>
    <div class="rc-group rc-group--rain">
     <span class="rc-group-label">Rain</span>
     <div class="rc-group-buttons">${rainLevels.map(level=>`<button type="button" class="rc-btn rc-btn--rain" data-rain="${level}" aria-pressed="false"><span class="rc-icon" aria-hidden="true">${rcIcons[level]}</span><span class="rc-label">${rainLabel(level)}</span></button>`).join('')}</div>
    </div>
   </div>
  </div>
 </fieldset>
 </details>`:'';
 el('app').innerHTML=`
 ${standalone?webTopbar('watch','<span class="mode-topbar-status" id="connection" role="status" hidden></span>'):`<header class="topbar" hidden>${raceStatus}</header>`}
 <main class="${standalone?'standalone-broadcast':'embedded-broadcast'}">
 <section class="race-feed"><div class="feed-top">
  <div class="broadcast-identity"><h1 class="eyebrow"><span id="country-flag" aria-label="Italy">🇮🇹</span> <span id="grand-prix-name">${CIRCUITS.monza.grandPrix}</span></h1><div class="track-meta"><span id="circuit-details">5.793 KM • 11 CORNERS • 3 LAPS</span><small id="circuit-weather">DRY 28°C</small></div></div>
  <div class="feed-actions">
   <div class="feed-primary" role="group" aria-label="Broadcast controls"></div>
   ${webMenu?'<button id="race-menu-toggle" aria-haspopup="dialog" aria-controls="race-menu">Race menu</button>':''}
   ${raceControl}
  </div>
 </div>
 <div id="viewport" class="viewport"><div class="vignette"></div><div class="hud-grid"><div class="hud-side"><div class="broadcast-bug">MCP <span>GP</span><small id="circuit-bug">MONZA / ITALY</small></div>
 <div class="race-conditions" id="race-conditions" role="status" hidden></div>
 <div id="battle" class="battle" hidden><span id="battle-label">Battle</span><b>${PERSONAS.a.name} <i>vs</i> ${PERSONAS.b.name}</b><strong id="battle-gap"></strong></div></div><div class="tower-stack"><div class="timing-tower"><div class="tower-header"><button id="grid-toggle" aria-expanded="false" aria-controls="timing-rows">Show full grid</button><b id="lap-counter">LAP 1 / 3</b></div><div id="timing-rows"></div><div class="tower-footer"><span id="race-phase">WAITING FOR TEAMS</span><span id="clock">00:00</span></div></div><div id="event-flash" class="event-flash" hidden></div></div></div>
 <div class="corner-chip"><span id="position-label">TRACK POSITION</span><b id="corner">Rettifilo</b></div>
 <div class="feed-side">
  <section id="chatgpt-radio" class="radio-overlay" aria-label="ChatGPT radio" hidden></section>
  <div id="radio-announcement" class="radio-announcement" role="status" aria-atomic="true"></div>
  <div class="minimap"><svg viewBox="-90 -1440 1450 2390" aria-label="Race circuit minimap"><path id="map-track"/><path id="map-sector"/><circle id="map-commitment" r="24"><title>Pit commitment point</title></circle><g id="map-field"></g><circle id="map-a" r="44"/><circle id="map-b" r="44"/><circle id="map-incident" r="82" fill="none" stroke="#ffcf26" stroke-width="29" visibility="hidden"><title>Local yellow</title></circle><circle id="map-safety-car" r="55" visibility="hidden"><title>Safety car</title></circle></svg><span><i id="map-name">MONZA</i> <b id="map-lap">01/03</b></span></div>
 </div>
 <div id="feed-map" class="feed-map" hidden>
  <svg id="feed-map-track" role="img" aria-label="Live circuit map">
   <use href="#map-track"/><use href="#map-sector"/><use href="#map-commitment"/><use href="#map-field"/><use href="#map-a"/><use href="#map-b"/><use href="#map-incident"/><use href="#map-safety-car"/>
  </svg>
  <span id="feed-map-status" role="status">Preparing 3D view…</span>
 </div>
 <aside id="connection-recovery" class="connection-recovery" role="status" hidden><span></span> <a href="/">${standalone?'Back to Race setup':'Back to pit wall'}</a> <button type="button">Retry</button></aside>
 <div id="waiting" class="waiting" ${room.live?'hidden':''}><h2>Race lobby</h2><p role="status">Connecting…</p>
  ${options.engineerPrompt?engineerHelp():''}
  <div class="engineer-start-actions">
   <button id="start-race" hidden disabled>Start this race</button>
   ${options.engineerPrompt?'<button id="start-without-engineer" type="button" class="engineer-start-skip" hidden disabled>Start without engineer</button>':''}
  </div>
 </div>
 <div id="lights" class="lights" hidden><div>${'<i></i>'.repeat(5)}</div></div>

 <div class="studio-controls" role="group" aria-label="Showroom controls">
  <button id="studio-seat" aria-label="Switch showroom car">Car ${params.get('subject')==='b'?'63':'44'}</button>
  <div class="studio-finishes" role="group" aria-label="Car finish">
   <button data-finish="colour" aria-pressed="true">Colour</button>
   <button data-finish="clay" aria-pressed="false">Clay</button>
   <button data-finish="wireframe" aria-pressed="false">Wireframe</button>
  </div>
  <button id="turntable">Pause rotation</button>
  <button id="exit-studio">Back to race</button>
 </div>

 <details id="provisional" hidden><summary id="provisional-summary">Provisional standings</summary><div id="provisional-rows"></div></details>
 <dialog id="results" class="results" aria-labelledby="winner"><h2 id="winner">Race results</h2><p id="result-count"></p><div id="result-rows" tabindex="0" role="region" aria-label="Race classification"></div><div class="results-actions"><button id="results-replay">↶ Replay the battle</button><button id="new-race">Race again ↗</button><button id="close-results">Close results</button></div><p id="results-status" role="status" hidden></p></dialog>
 <div class="camera-dock">
  ${standalone?webCameras:embeddedCameras}
  ${standalone?'':'<div class="feed-diagnostics"><span id="camera-name">HELICOPTER</span></div>'}
  <div class="camera-replay"><button id="replay-button" disabled>Instant replay</button><span id="replay-status" role="status" hidden></span></div>
 </div><button id="live-exit" hidden>Back to live</button><button id="results-open" hidden>Race results</button></div>
 ${strategySeat?`<section id="autopilot-radio" class="autopilot-radio" aria-label="Driver radio" style="--team:${PERSONAS[strategySeat].colour}" hidden></section>`:''}
 <div class="telemetry-strip"${standalone?' hidden':''}>
  <div class="sc-stat"><span>SAFETY CAR</span><strong><span id="sc-speed"></span><small>KM/H</small></strong></div>
  <div class="sc-stat"><span>LIGHTS</span><strong id="sc-lamps"></strong></div>
  <div class="sc-stat"><span>FIELD LIMIT</span><strong><span id="sc-limit"></span><small>KM/H</small></strong></div>
  <div class="sc-stat"><span>RACE LEADER</span><strong id="sc-leader"></strong></div>
  <div class="sc-stat"><span id="sc-target"></span><strong><span id="sc-remaining"></span><small>M</small></strong></div>
  <div class="speed-stat"><span>SPEED <small id="speed-trap">TRAP 0</small></span><strong id="speed"><span id="speed-value">000</span><small>KM/H</small></strong><svg id="speed-graph" viewBox="0 0 160 35" preserveAspectRatio="none" aria-hidden="true"><path class="trace-line"/><path class="trace-area"/></svg><div class="rpm-track"><i id="dock-rpm"></i></div></div><div><span>GEAR</span><strong id="gear">N</strong><small id="inputs">THR 0% / BRK 0%</small><div class="pedal-tracks" aria-hidden="true"><i><b id="dock-thr"></b></i><i><b id="dock-brk"></b></i></div></div><div><span>ENERGY <b id="ers-mode">BALANCED</b></span><strong id="ers">90<small>%</small></strong><div class="meter"><i id="ers-bar"></i></div></div><div><span>TYRES <b id="compound">SOFT</b></span><strong id="wear">100<small>%</small></strong><div class="life-track"><i id="dock-life"></i></div><small id="tyre-temp">85°C / 0.0 LAPS</small></div><div><span>LAST LAP <b id="sector-label">S1</b></span><strong class="lap-time" id="last-lap">—:—.———</strong><div class="sector-bars"><i>S1</i><i>S2</i><i>S3</i></div></div></div>
 <p id="driver-warning" class="driver-warning" role="status" hidden></p>
 ${isEngineer?`<section id="engineer-console" class="engineer-console" aria-label="Engineer console">
  <div class="eng-head">
   <div class="eng-title"><span class="eyebrow">ENGINEER CONSOLE</span><strong id="eng-team">${PERSONAS[team!].name.toUpperCase()} · #${PERSONAS[team!].number}</strong></div>
   <div class="eng-badges">
    <span class="eng-pill" id="eng-driver-badge" hidden></span>
    <button type="button" id="eng-mode-toggle" class="eng-toggle">Use automatic engineer</button>
   </div>
  </div>
  <div class="eng-presets" role="group" aria-label="Quick radio calls">
   <button type="button" data-preset="push">Push · Attack</button>
   <button type="button" data-preset="box-hard">Box · Hard</button>
   <button type="button" data-preset="box-soft">Box · Soft</button>
   <button type="button" data-preset="box-inter">Box · Inter</button>
   <button type="button" data-preset="manage">Manage tyres</button>
   <button type="button" data-preset="defend">Defend</button>
   <button type="button" data-preset="stay-out">Stay out</button>
  </div>
  <form id="eng-form" class="eng-form">
   <label>PACE<select id="eng-pace"><option value="push">Push</option><option value="balanced" selected>Balanced</option><option value="manage">Manage</option></select></label>
   <label>ERS<select id="eng-ers"><option value="deploy">Deploy</option><option value="balanced" selected>Balanced</option><option value="harvest">Harvest</option></select></label>
   <label>TACTIC<select id="eng-tactic"><option value="attack">Attack</option><option value="defend">Defend</option><option value="hold" selected>Hold</option></select></label>
   <label>TYRE<select id="eng-tyre"><option value="soft">Soft</option><option value="medium">Medium</option><option value="hard" selected>Hard</option><option value="intermediate">Inter</option><option value="wet">Wet</option></select></label>
   <label class="eng-check"><input type="checkbox" id="eng-box"/><span>Box this lap</span></label>
   <div class="eng-msg-row"><input id="eng-line" type="text" maxlength="180" aria-label="Radio message" placeholder="Optional message"/><button type="submit" id="eng-send">Send radio</button></div>
  </form>
  <div class="eng-log" id="eng-radio-log"><span class="eng-empty">No radio yet</span></div>
 </section>`:``}
 ${showEventLog?'<section id="race-event-log" class="race-event-log" aria-labelledby="event-log-title"></section>':''}</section></main>
 ${webMenu?`<dialog id="race-menu" class="web-setup-card" aria-labelledby="race-menu-title">
  <header class="web-setup-heading"><h2 id="race-menu-title">Race menu</h2><button id="race-menu-close" type="button" autofocus>Close</button></header>
  <div id="owner-setup" class="web-setup-fields" hidden>
   <label>Circuit<select id="circuit-select" aria-label="Circuit" disabled><option value="monza">Monza · Day</option><option value="spa-francorchamps">Spa-Francorchamps · Day</option><option value="silverstone">Silverstone · Day</option><option value="las-vegas">Las Vegas · Night</option></select></label>
  </div>
  <details id="share-toggle" class="web-setup-disclosure" hidden><summary>Share race</summary><div id="share-codes"></div></details>
  ${joinInvitationDisclosure}
  ${isEngineer?'<div class="web-setup-actions"><a href="#engineer-console" id="engineer-menu-link">Engineer controls</a></div>':''}
  <p class="race-provider-status" id="mode" hidden></p>
 </dialog>`:''}
 ${showIntro?`<dialog id="title-card" class="title-card" aria-labelledby="title-heading"><h2 id="title-heading">${unbranded?'MCP <em>GP</em>':'MCP <span>GRAND</span> <em>PRIX</em>'}</h2><div class="title-footer"><button id="start-title">Continue to race</button></div></dialog>`:''}`;

 el('app').classList.toggle('team-view',!!team);document.body.dataset.view=team??'spectator';
 const tcam=mountTcamTelemetry(el('viewport'));
 const waiting=el('waiting'),startRace=el('start-race') as HTMLButtonElement;
 const skipEngineer=document.querySelector<HTMLButtonElement>('#start-without-engineer');
 const updateEngineerHelp=bindEngineerHelp(waiting);
 const recovery=el('connection-recovery');
 const recoveryLink=recovery.querySelector('a')!;
 recoveryLink.href=webURL(room.origin??location.origin,{}).href;
 if(options.openLink)recoveryLink.onclick=event=>{event.preventDefault();options.openLink!(recoveryLink.href);};
 const retry=recovery.querySelector('button')!;
 retry.hidden=!!options.openLink;
 retry.onclick=()=>location.reload();
 const waitingTitle=waiting.querySelector('h2')!,waitingMessage=waiting.querySelector('p')!;
 const base=room.origin??location.origin;
 const recoveryMessage=recovery.querySelector('span')!;
 function sendStart(button:HTMLButtonElement,withoutEngineer?:boolean){
  if(button.disabled||disposed||c.state?.race.phase!=='lobby'||c.status!=='CONNECTED')return;
  if(startCommand.run(()=>options.onStart?options.onStart(withoutEngineer):c.send({type:'start'}))){
   startRace.disabled=true;
   if(skipEngineer)skipEngineer.disabled=true;
   button.textContent='Starting race…';
  }
 }
 startRace.onclick=()=>sendStart(startRace);
 if(skipEngineer)skipEngineer.onclick=()=>sendStart(skipEngineer,true);
 if(room.live||options.openLink)el('new-race').hidden=true;
 let track=getTrack();let {LENGTH,pointAt,cornerName,SECTORS,tangentAt}=track;
 const telemetryStrip=document.querySelector<HTMLElement>('.telemetry-strip')!;
 const raceControlMenu=document.querySelector<HTMLDetailsElement>('#race-control-menu');
 const raceControlButtons=document.querySelector<HTMLFieldSetElement>('#race-control-buttons');
 const rainButtons=Array.from(raceControlButtons?.querySelectorAll<HTMLButtonElement>('[data-rain]')??[]);
 const yellowButton=raceControlButtons?.querySelector<HTMLButtonElement>('#yellow-flags');
 const deployButton=raceControlButtons?.querySelector<HTMLButtonElement>('#deploy-safety-car');
 const queueButton=raceControlButtons?.querySelector<HTMLButtonElement>('#queue-safety-car');
 const returnButton=raceControlButtons?.querySelector<HTMLButtonElement>('#return-safety-car');
 const rcStatusEl=raceControlButtons?.querySelector<HTMLElement>('#rc-status');
 const rcStatusText=rcStatusEl?.querySelector<HTMLElement>('span');
 const canControlRace=()=>{
  const state=c.state;
  return !replay.active&&state?.race.phase==='racing'&&
   (state.live==='running'||c.canReset||(isEngineer&&c.team===team&&c.role==='engineer'));
 };
 const sendHazard=(hazard:Hazard)=>{if(c.status==='CONNECTED'&&canControlRace())c.send({type:'race-control',hazard});};
 if(deployButton)deployButton.onclick=()=>sendHazard({kind:'safety-car',when:'now'});
 if(queueButton)queueButton.onclick=()=>sendHazard({kind:'safety-car',when:'next-lap'});
 if(returnButton)returnButton.onclick=()=>sendHazard({kind:'safety-car-in'});
 if(yellowButton)yellowButton.onclick=()=>sendHazard({kind:'yellow',active:!c.state?.race.control?.yellowUntil});
 for(const button of rainButtons)button.onclick=()=>sendHazard({kind:'rain',level:button.dataset.rain as RainLevel});
 const engLogEl=isEngineer?document.getElementById('eng-radio-log'):null;
 const engDriverBadge=isEngineer?document.getElementById('eng-driver-badge'):null;
 const engModeToggle=isEngineer?document.getElementById('eng-mode-toggle') as HTMLButtonElement|null:null;
 if(isEngineer&&team){
  const sendOrder=(instruction:Instruction)=>c.send({type:'radio',instruction});
  const presets:Record<string,Instruction>={
   push:{pace:'push',ers:'deploy',box:false,tyre:'medium',tactic:'attack',line:'Push now. Full deploy. Attack the car ahead.'},
   'box-hard':{pace:'push',ers:'harvest',box:true,tyre:'hard',tactic:'hold',line:'Box, box. Hard tyres. Going for the undercut.'},
   'box-soft':{pace:'push',ers:'harvest',box:true,tyre:'soft',tactic:'hold',line:'Box this lap. Fresh softs. Attack to the flag.'},
   'box-inter':{pace:'manage',ers:'harvest',box:true,tyre:'intermediate',tactic:'hold',line:'Box for intermediates. Watch the grip on entry.'},
   manage:{pace:'manage',ers:'harvest',box:false,tyre:'medium',tactic:'hold',line:'Manage the tyres. Lift and coast, harvest ERS.'},
   defend:{pace:'balanced',ers:'deploy',box:false,tyre:'medium',tactic:'defend',line:'Car behind is closing. Cover the inside and defend.'},
   'stay-out':{pace:'balanced',ers:'balanced',box:false,tyre:'medium',tactic:'hold',line:'Stay out, stay out. Track position is key.'},
  };
  for(const btn of document.querySelectorAll<HTMLButtonElement>('#engineer-console [data-preset]')){
   btn.onclick=()=>{
    const p=presets[btn.dataset.preset!];
    if(!p)return;
    const cur=c.state?.race.cars[team];
    sendOrder({...p,tyre:p.box?p.tyre:(cur?.compound??p.tyre)});
   };
  }
  const form=document.getElementById('eng-form') as HTMLFormElement|null;
  if(form)form.onsubmit=ev=>{
   ev.preventDefault();
   const pace=(document.getElementById('eng-pace') as HTMLSelectElement).value as Instruction['pace'];
   const ers=(document.getElementById('eng-ers') as HTMLSelectElement).value as ErsMode;
   const tactic=(document.getElementById('eng-tactic') as HTMLSelectElement).value as Instruction['tactic'];
   const tyre=(document.getElementById('eng-tyre') as HTMLSelectElement).value as Compound;
   const box=(document.getElementById('eng-box') as HTMLInputElement).checked;
   const lineInput=document.getElementById('eng-line') as HTMLInputElement;
   const line=lineInput.value.trim()||(box?`Box this lap for ${tyre} tyres.`:`Pace ${pace}, ERS ${ers}, ${tactic}.`);
   sendOrder({pace,ers,box,tyre,tactic,line});
  };
  if(engModeToggle)engModeToggle.onclick=()=>{
   const cur=c.state?.engineerMode?.[team]??'joined';
   c.send({type:'engineer-mode',mode:cur==='joined'?'mock':'joined'});
  };
 }
 // The first authoritative snapshot selects the circuit. Creating a default
 // renderer here would also allocate Monza's models and atlas on every Vegas join.
 const telemetryOnly=options.telemetry||params.get('view')==='telemetry';
 const embeddedFeed=import.meta.env.MCP_APP==='true'&&!telemetryOnly;
 const viewport=el('viewport'),feedMap=el('feed-map');
 const liveExit=el('live-exit');
 let requestedClip:ReplayClip='recent';
 const replay=replayControls(viewport,liveExit,setCamera,requestReplay);
 const pitTiming=mountPitTiming(viewport);
 viewport.classList.toggle('embedded-feed',embeddedFeed);
 let feedView:'loading'|'map'|'3d'=embeddedFeed?'loading':'3d',mapAfter=Infinity;
 let renderFailed=false,preparing3D=false;
 function showFeed(next:typeof feedView,pending=false){
  feedView=next;
  preparing3D=pending;
  viewport.dataset.feedView=next;
  feedMap.hidden=next==='3d';
  if(next!=='3d')text('feed-map-status',telemetryOnly?'Live telemetry':next==='loading'?'Preparing 3D view…':pending?'Live map · Loading 3D…':'3D unavailable · Live map');
 }
 if(embeddedFeed)showFeed('loading');
 if(telemetryOnly){
  viewport.classList.add('telemetry-only');
  if(options.openLink)showFeed('map');
  else{
   const note=document.createElement('span');
   note.className='telemetry-note';
   note.textContent='Live telemetry';
   viewport.prepend(note);
  }
 }
 let presented=false;
 let scene:ReturnType<typeof createScene>|undefined;let speedTrap=0;
 const newWatchURL=(circuit:string)=>watchURL(room.origin??location.origin,circuit).href;
 const presentation=broadcastView(viewport,!team&&window.top===window&&
  (params.has('broadcast')||(params.has('watch')&&params.get('view')!=='pit-wall')),newWatchURL(params.get('circuit')??track.id),c,options.openLink,options.onCleanBroadcastChange);
 function updateCircuit(){presentation.setWatchURL(newWatchURL(track.id));
 const mapPoints=Array.from({length:Math.ceil(LENGTH/25)},(_,i)=>pointAt(i*25));el('map-track').setAttribute('d',mapPoints.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(' ')+'Z');
 el('map-sector').setAttribute('d',SECTORS.slice(1,-1).map(d=>{const p=pointAt(d),t=tangentAt(d);return `M${p.x-t.z*48},${p.z+t.x*48}L${p.x+t.z*48},${p.z-t.x*48}`;}).join(' '));
 const commitment=pointAt(pitCommitmentPoint(track.PIT_ENTRY));
 el('map-commitment').setAttribute('cx',String(commitment.x));
 el('map-commitment').setAttribute('cy',String(commitment.z));
 const xs=mapPoints.map(p=>p.x),zs=mapPoints.map(p=>p.z),pad=140;
 const viewBox=`${Math.min(...xs)-pad} ${Math.min(...zs)-pad} ${Math.max(...xs)-Math.min(...xs)+pad*2} ${Math.max(...zs)-Math.min(...zs)+pad*2}`;
 el('map-track').parentElement!.setAttribute('viewBox',viewBox);
 el('feed-map-track').setAttribute('viewBox',viewBox);
 text('grand-prix-name',track.grandPrix);text('country-flag',track.id==='spa-francorchamps'?'🇧🇪':track.id==='silverstone'?'🇬🇧':track.night?'🇺🇸':'🇮🇹');el('country-flag').setAttribute('aria-label',track.id==='spa-francorchamps'?'Belgium':track.id==='silverstone'?'United Kingdom':track.night?'United States':'Italy');text('circuit-details',`${(track.OFFICIAL_LENGTH/1000).toFixed(3)} KM • ${track.corners} CORNERS • ${c.state?.race.laps??3} LAPS`);text('circuit-weather',`${track.night?'NIGHT':'DRY'} ${track.temperature}°C`);text('circuit-bug',`${track.name.toUpperCase()} / ${track.country}`);text('map-name',track.name.toUpperCase());document.body.dataset.circuit=track.id;for(const lens of ['sphere','strip'])el(lens+'-camera').hidden=track.id!=='las-vegas';for(const lens of ['eau-rouge','radar','pouhon'])el(lens+'-camera').hidden=track.id!=='spa-francorchamps';el('fanzone-camera').hidden=track.id!=='silverstone'&&track.id!=='spa-francorchamps';for(const lens of ['wing','maggotts'])el(lens+'-camera').hidden=track.id!=='silverstone';document.title=`${seriesTitle} · ${track.name}`;}updateCircuit();
 let fullGrid=false;
 el('grid-toggle').onclick=()=>{fullGrid=!fullGrid;el('grid-toggle').setAttribute('aria-expanded',String(fullGrid));text('grid-toggle',fullGrid?'Show key cars':'Show full grid');el('timing-rows').classList.toggle('expanded',fullGrid);};
 const fieldPoint={x:0,z:0};
 const markers=opponents.map(entry=>{
  const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');
  dot.setAttribute('r','30');dot.setAttribute('fill',stripe(entry));el('map-field').append(dot);return dot;
 });
 const moreCameras=viewport.querySelector<HTMLDetailsElement>('.camera-more');
 const cameras=viewport.querySelectorAll<HTMLButtonElement>('button[data-camera]');
 const safetyView=viewport.querySelector<HTMLButtonElement>('button[data-camera="safety"]')!;
 function setCamera(next:CameraMode){
  camera=next;
  replay.setCamera(next);
  viewport.dataset.camera=next;
  scene?.setMode(next);
  for(const button of cameras){
   const onboardPrimary=standalone&&button.dataset.camera==='cockpit-a'&&!moreCameras?.contains(button);
   const selected=onboardPrimary?/^(cockpit|tcam)-/.test(next):button.dataset.camera===next;
   button.classList.toggle('selected',selected);
   button.setAttribute('aria-pressed',String(selected));
  }
  el('app').classList.toggle('showroom-view',next==='showroom');
 }
 for(const button of cameras)button.onclick=()=>{
  setCamera(button.dataset.camera as CameraMode);
  if(moreCameras?.open){
   moreCameras.open=false;
   if(!presentation.clean&&moreCameras.contains(button))moreCameras.querySelector('summary')!.focus();
  }
 };
 for(const disclosure of [moreCameras,raceControlMenu]){
  if(!disclosure)continue;
  document.addEventListener('click',event=>{
   if(disclosure.open&&!disclosure.contains(event.target as Node))disclosure.open=false;
  },{signal:requests.signal});
  disclosure.addEventListener('keydown',event=>{
   if(event.key!=='Escape'||!disclosure.open)return;
   event.stopPropagation();
   disclosure.open=false;
   disclosure.querySelector('summary')!.focus();
  },{signal:requests.signal});
 }
 const requested=params.get('camera');
 setCamera(['broadcast','side','trackside','pits','helicopter','cable','flythrough','sphere','strip','wing','maggotts','eau-rouge','radar','pouhon','fanzone','detail','showroom','chase','cockpit-a','cockpit-b','tcam-a','tcam-b'].includes(requested??'')?requested as CameraMode:camera);
 let studioSeat:'a'|'b'=params.get('subject')==='b'?'b':'a';el('studio-seat').onclick=()=>{studioSeat=studioSeat==='a'?'b':'a';scene?.setStudioSeat(studioSeat);el('studio-seat').textContent=studioSeat==='a'?'Car 44':'Car 63';};
 let studioFinish:Parameters<NonNullable<typeof scene>['setFinish']>[0]='colour';
 const finishes=viewport.querySelectorAll<HTMLButtonElement>('[data-finish]');
 for(const button of finishes)button.onclick=()=>{
  studioFinish=button.dataset.finish as typeof studioFinish;
  scene?.setFinish(studioFinish);
  for(const finish of finishes)finish.setAttribute('aria-pressed',String(finish===button));
 };
 let spinning=true;const syncTurntable=(next:boolean)=>{spinning=next;el('turntable').textContent=spinning?'Pause rotation':'Rotate';};el('turntable').onclick=()=>{syncTurntable(!spinning);scene?.setTurntable(spinning);};viewport.addEventListener('turntablechange',event=>{const running=(event as CustomEvent<{running?:boolean}>).detail?.running;if(typeof running==='boolean')syncTurntable(running);});el('exit-studio').onclick=()=>setCamera('broadcast');
 if(webMenu){
  (el('circuit-select') as HTMLSelectElement).onchange=()=>c.send({type:'circuit',circuit:(el('circuit-select') as HTMLSelectElement).value as CircuitId});
 }
 if(showIntro){
  const titleCard=el('title-card') as HTMLDialogElement;
  el('start-title').onclick=()=>titleCard.close();
  titleCard.showModal();
 }
 const replayButton=el('replay-button') as HTMLButtonElement;
 const results=el('results') as HTMLDialogElement;
 const resultsOpen=el('results-open');
 let resultsDismissed=false;
 const dismissResults=()=>{
  resultsDismissed=true;
  results.close();
  resultsOpen.hidden=false;
  resultsOpen.focus();
 };
 el('close-results').onclick=dismissResults;
 results.oncancel=event=>{event.preventDefault();dismissResults();};
 resultsOpen.onclick=()=>{resultsDismissed=false;resultsOpen.hidden=true;results.showModal();};
 const resultsReplay=el('results-replay') as HTMLButtonElement;
 const feedReplay=viewport.querySelector<HTMLButtonElement>('.feed-replay')!;
 let liveCamera:CameraMode=camera;
 function syncReplayControls(){
  if(replayCommand.failed)replay.failed();
  const ready=(c.status==='CONNECTED'||c.status==='RACE FINISHED')&&Boolean(c.state?.replayAvailable);
  for(const button of [replayButton,feedReplay]){
   button.disabled=!replay.active&&(!ready||replayCommand.pending);
   setTextIfChanged(button,replay.active?'Back to live':replayCommand.pending?'Loading replay…':'Instant replay');
  }
  resultsReplay.disabled=!ready||replayCommand.pending;
  replayButton.hidden=replay.active;
  text('replay-status',replayCommand.failed?'Replay failed. Try again.':'');
  el('replay-status').toggleAttribute('hidden',replay.active||!replayCommand.failed);
  liveExit.toggleAttribute('hidden',!replay.active);
 }
 function endReplay(){
  replayCommand.reset();
  if(replay.active){replay.close();setCamera(liveCamera);}
  syncReplayControls();
 }
 function requestReplay(clip:ReplayClip){
  if(disposed||!c.state?.replayAvailable)return false;
  const sent=replayCommand.run(()=>{requestedClip=clip;c.send({type:'replay',clip});});
  if(sent){
   el('results-status').hidden=true;
   syncReplayControls();
  }
  return sent;
 }
 const showReplay=()=>{
  if(!replay.active&&!replayButton.disabled)requestReplay(c.state?.race.phase==='finished'?'highlight':'recent');
 };
 replayButton.onclick=()=>{if(replay.active)endReplay();else showReplay();};
 liveExit.onclick=endReplay;
 resultsReplay.onclick=showReplay;
 c.onReplay=frames=>{
  if(disposed||!replayCommand.pending)return;
  replayCommand.reset();
  if(!frames.length||frames[0].circuit!==c.state?.race.circuit){
   replay.failed();syncReplayControls();return;
  }
  results.close();
  if(!replay.active)liveCamera=camera;
  replay.open(frames,performance.now(),requestedClip,c.state.race.phase==='finished');
  syncReplayControls();
 };
 const newRace=el('new-race') as HTMLButtonElement;
 newRace.onclick=async()=>{
  if(newRace.disabled||disposed||c.state?.race.phase!=='finished')return;
  el('results-status').hidden=true;
  if(c.canReset){
   if(resetCommand.run(()=>c.send({type:'reset'}))){
    newRace.disabled=true;newRace.textContent='Resetting race…';
   }
   return;
  }
  if(!c.state)return;
  const {race,solo,drive,watch}=c.state;
  newRace.disabled=true;newRace.textContent='Opening race…';
  try{
   if(drive||solo||watch||params.has('watch')){
    const flags:Record<string,string>={[drive?'drive':solo?'solo':'watch']:'',circuit:race.circuit,laps:String(race.laps)};
    if(drive||params.has('online')||!room.local)flags.online='';
    else if(solo)flags.local='';
    location.assign(webURL(location.origin,flags));
   }else{
    const links=await createWebRoom(location.origin,{circuit:race.circuit,laps:String(race.laps)},requests.signal);
    if(disposed)return;
    if(c.state?.race.phase!=='finished'){newRace.disabled=false;newRace.textContent='Race again ↗';return;}
    const owner=httpLink(links.owner,base);if(!owner)throw new Error('Invalid race link');
    location.assign(owner);
   }
  }catch{if(!disposed){
   text('results-status','Could not open a new race. Try again.');el('results-status').hidden=false;
   newRace.disabled=false;newRace.textContent='Race again ↗';
  }}
 };
 if(webMenu){
  const menu=el('race-menu') as HTMLDialogElement;
  el('race-menu-toggle').onclick=()=>menu.showModal();
  el('race-menu-close').onclick=()=>menu.close();
  if(isEngineer)el('engineer-menu-link').onclick=()=>menu.close();
  if(room.links)renderInvitations(el('share-codes'),room.links,base,TEAMS,watchLink?'watch':undefined);
  bindJoinInvitation(menu,base);
 }
 function text(id:string,value:string){if(el(id).textContent!==value)el(id).textContent=value;}
 // Live telemetry is authoritative between renders, including an occluded or reconnecting seat.
 Object.defineProperty(window,'__renderStats',{configurable:true,get:()=>scene?{...scene.info,fps}:undefined});
 Object.defineProperty(window,'__raceState',{configurable:true,get:()=>c.state});
 let displayedCircuit:CircuitId|undefined;
 const radioCard=el('chatgpt-radio');
 const radio=radioOverlay(radioCard,el('radio-announcement'),presentation.audio.speakRadio);
 const driverRadio=strategySeat?mountDriverRadio(el('autopilot-radio'),strategySeat,()=>c,{collapsible:true,sendDriverQuestion:options.sendDriverQuestion}):null;
 if(driverRadio){
  c.onQuestionAccepted=driverRadio.onAccepted;
  c.onQuestionError=driverRadio.onError;
 }
 const eventLog=showEventLog?mountEventLog(el('race-event-log'),c):null;
 const lightBulbs=Array.from(document.querySelectorAll<HTMLElement>('.lights i'));
 const gauges=['dock-rpm','dock-thr','dock-brk','dock-life','ers-bar'].map(id=>el(id));
 const gauge=(index:number,fraction:number)=>updateHudGauge(gauges[index],'X',fraction);
 const trace=el('speed-graph').querySelectorAll('path');
 const sectorBars=Array.from(document.querySelectorAll<HTMLElement>('.sector-bars i'));
 const timingRows=el('timing-rows');
 const timingTrace=new TimingTrace(),duelTrace=new TimingTrace();
 const timingByDriver=new Map<number,ReturnType<typeof createTimingRow>>();
 function createTimingRow(entry:GridEntry){
  const row=document.createElement('div');
  row.style.setProperty('--team',stripe(entry));
  row.innerHTML='<span class="position"></span><i class="team-colour"></i><span class="driver-cell"><b class="driver-name"></b><b class="driver-short"></b><small class="row-detail"></small></span><span class="interval"><span class="gap-val"></span><small></small></span><span class="tyre-icon"><b></b><small></small></span>';
  const find=(selector:string)=>row.querySelector<HTMLElement>(selector)!;
  const short=find('.driver-short');short.textContent=entry.code;short.setAttribute('aria-label',entry.name);
  return {row,pos:find('.position'),name:find('.driver-name'),detail:find('.row-detail'),gap:find('.gap-val'),role:find('.interval small'),tyre:find('.tyre-icon'),compound:find('.tyre-icon b'),age:find('.tyre-icon small')};
 }
 let lastProvisionalHtml='',resultsRendered=false,suspended3D=false;
 c.onSnapshot=(s,received)=>{
  if(disposed)return;
  interpolate.push(s,received);
  let latest:(Radio&Partial<ChatStrategyRadio>)|undefined;
  const soloEngineerRadio=s.solo===true&&!strategySeat&&!s.chatStrategy&&!s.guestChatStrategy;
  const radioLabel=soloEngineerRadio?'Race radio':'ChatGPT radio';
  if(radioCard.ariaLabel!==radioLabel)radioCard.ariaLabel=radioLabel;
  const seats=strategySeat?[strategySeat]:s.solo&&!s.guestChatStrategy?['a'] as const:team?[team]:TEAMS;
  for(const seat of seats){
   const order=s.latestChatRadio?.[seat]??s.race.radio.findLast(x=>x.team===seat&&!x.consultation&&
    (x.strategist==='chatgpt'||(x.speaker==='ENGINEER'&&(soloEngineerRadio||(s.drive&&x.source==='live')))));
   if(order&&(!latest||order.id>latest.id))latest=order;
  }
  const consultations=seats.flatMap(seat=>s.driverConsultRadio?.[seat]??[]).sort((a,b)=>a.id-b.id);
  radio.show(latest,consultations);
 };
 let lastShot:CameraMode|undefined;
 function ui(s:RaceState,r:Race,now:number,shot:CameraMode|undefined){
  driverRadio?.sync(replay.active);
  setAttributeIfChanged(document.body,'data-phase',s.race.phase);setAttributeIfChanged(document.body,'data-room',s.room);setAttributeIfChanged(document.body,'data-tick',String(s.race.tick));setAttributeIfChanged(document.body,'data-connected',String(s.connected.a&&s.connected.b));setAttributeIfChanged(document.body,'data-replay',String(replay.active));
  const view=shot??camera;
  const focus:Team=view==='cockpit-a'||view==='tcam-a'?'a':view==='cockpit-b'||view==='tcam-b'?'b':team??r.leader,car=r.cars[focus],rival=r.cars[focus==='a'?'b':'a'],order=classification(r);speedTrap=car.speedTrap;
  duelTrace.update(r,Math.max(car.distance,rival.distance),LENGTH);
  const gap=duelTrace.secondsBack(Math.min(car.distance,rival.distance));
  const separation=Math.abs(car.distance-rival.distance);
  const inBattle=gap===undefined?separation<Math.max(8,car.speed,rival.speed):gap<1;
  const control=r.control,{flag,speedLimitKph,safetyCarScheduledLap,safetyCarInLap}=raceControlTelemetry(r);
  const incident=r.phase==='racing'?activeIncident(control,r.time):undefined;
  const caution=!!incident&&Number.isFinite(incidentGap(control,r.time,track,car));
  const ring=el('map-incident');
  setAttributeIfChanged(ring,'visibility',incident?'visible':'hidden');
  if(incident)moveMapDot(ring,pointAt(incident.station));
  const flagLabel=caution?'LOCAL YELLOW':flag==='safety-car'?'SAFETY CAR':flag==='yellow'?'YELLOW FLAGS':'GREEN FLAG';
  const rain=control?.rain??'dry',wetness=Math.round((control?.wetness??0)*100);
  setAttributeIfChanged(viewport,'data-rain',rain);
  setAttributeIfChanged(viewport,'data-flag',caution?'yellow':r.phase==='racing'?flag:'green');
  text('circuit-weather',`${rain!=='dry'?rainLabel(rain).toUpperCase():wetness?'TRACK DRYING':track.night?'NIGHT':'DRY'} ${track.temperature}°C`);
  const conditions=[
   incident?'Local yellow · '+cornerName(incident.station):'',
   speedLimitKph!==null?`${speedLimitKph} km/h · Hold position`:'',
   safetyCarScheduledLap?`Safety car scheduled for lap ${safetyCarScheduledLap}`:'',
   safetyCarInLap?`Safety car in at start of lap ${safetyCarInLap}`:'',
   rain!=='dry'||wetness>0?`${rain==='dry'?'Track drying':rainLabel(rain)} · ${wetness}% wet`:'',
  ].filter(Boolean);
  el('race-conditions').hidden=r.phase!=='racing'||!conditions.length;
  text('race-conditions',conditions.join(' / '));
  const safety=r.phase==='racing'?control?.safetyCar:undefined,marker=el('map-safety-car');
  const offerSafety=!!safety&&!replay.active&&feedView==='3d'&&!!scene?.ready&&scene.info.safetyCarReady;
  if(safetyView.hidden===offerSafety)safetyView.hidden=!offerSafety;
  if(camera==='safety'&&!offerSafety)setCamera('broadcast');
  setAttributeIfChanged(marker,'visibility',safety?'visible':'hidden');
  if(safety){
   const position=pointAt(safety.distance,safety.offset);
   setAttributeIfChanged(marker,'style',safetyReleaseSignal(safety)?'fill:#62f59a':'');
   moveMapDot(marker,position);
  }
  if(raceControlButtons){
   const live=s.race.control;
   const hasNextLap=nextSafetyCarLap(s.race,track)<=s.race.laps;
   const raceControlAvailable=canControlRace();
   raceControlMenu!.hidden=!raceControlAvailable;
   if(!raceControlAvailable)raceControlMenu!.open=false;
   raceControlButtons.hidden=!raceControlAvailable;
   raceControlButtons.disabled=!raceControlAvailable||c.status!=='CONNECTED';
   const scOut=Boolean(live?.safetyCar);
   const scQueued=Boolean(live?.queuedSafetyCarLap);
   const scReturning=Boolean(live?.safetyCarInLap);
   deployButton!.disabled=scOut;
   queueButton!.disabled=scQueued||scReturning||!hasNextLap;
   returnButton!.disabled=!scOut||scReturning||!hasNextLap;
   deployButton!.dataset.active=String(scOut);
   queueButton!.dataset.active=String(scQueued);
   returnButton!.dataset.active=String(scReturning);
   yellowButton!.setAttribute('aria-pressed',String(Boolean(live?.yellowUntil)));
   for(const button of rainButtons)button.setAttribute('aria-pressed',String(button.dataset.rain===(live?.rain??'dry')));
   if(rcStatusEl&&rcStatusText){
    const flagText=scReturning?`SC IN LAP ${live!.safetyCarInLap}`:scOut?'SAFETY CAR OUT':scQueued?`SC LAP ${live!.queuedSafetyCarLap}`:live?.yellowUntil?'YELLOW FLAGS':'GREEN FLAG';
    const weatherText=rain!=='dry'?`${rainLabel(rain).toUpperCase()} · ${wetness}%`:wetness>0?`DRYING · ${wetness}%`:'DRY TRACK';
    const nextText=`${flagText} · ${weatherText}`;
    if(rcStatusText.textContent!==nextText)rcStatusText.textContent=nextText;
    rcStatusEl.dataset.state=scOut||scQueued||scReturning?'sc':live?.yellowUntil?'yellow':rain!=='dry'?'rain':'green';
   }
  }
  if(isEngineer&&team){
   const dMode=s.driverMode?.[team]??'jev';
   const eMode=s.engineerMode?.[team]??'joined';
   if(engDriverBadge){
    const lbl=dMode==='human'?'DRIVER: MANUAL':dMode==='autopilot'?'DRIVER: AUTOPILOT':dMode==='luna'?'DRIVER: LUNA (AI)':'DRIVER: JEV (AI)';
    if(engDriverBadge.textContent!==lbl)engDriverBadge.textContent=lbl;
    engDriverBadge.dataset.mode=dMode;
    engDriverBadge.hidden=false;
   }
   if(engModeToggle){
    const lbl=eMode==='joined'?'Use automatic engineer':'Take over from automatic engineer';
    if(engModeToggle.textContent!==lbl)engModeToggle.textContent=lbl;
    engModeToggle.dataset.mode=eMode;
   }
   if(engLogEl){
    const calls=s.race.radio.filter(x=>x.team===team).slice(-6).reverse();
    const radioId=String(calls[0]?.id??'');
    if(engLogEl.dataset.latest!==radioId){
     engLogEl.dataset.latest=radioId;
     engLogEl.innerHTML=calls.length?calls.map(x=>`<div class="eng-radio-row" data-src="${escapeHtml(x.source)}"><b>${escapeHtml(x.speaker)}</b><small>${escapeHtml(x.source.toUpperCase())}</small><span>${escapeHtml(x.text)}</span></div>`).join(''):'<span class="eng-empty">No radio yet</span>';
    }
   }
  }
  const solo=s.solo&&!s.guestChatStrategy;
  if(webMenu){
   el('owner-setup').hidden=!c.canReset;
   el('share-toggle').hidden=!room.links?.owner;
   const circuitSelector=el('circuit-select') as HTMLSelectElement;
   if(displayedCircuit!==r.circuit){displayedCircuit=r.circuit;circuitSelector.value=r.circuit;}
   circuitSelector.disabled=!c.canReset;
  }
  syncReplayControls();
  if(standalone){
   el('connection').hidden=!connectionNeedsAttention(c.status)&&(!s.live||s.live==='running'||s.live==='finished');
   telemetryStrip.hidden=r.phase==='lobby';
  }
  text('connection',room.local&&c.status==='CONNECTED'?'LOCAL':s.live&&c.status==='CONNECTED'?raceSessionLabel(s.live,s.strategyPractice,Boolean(s.guestChatStrategy)).toUpperCase():c.status);
  text('circuit-details',`${(track.OFFICIAL_LENGTH/1000).toFixed(3)} KM • ${track.corners} CORNERS • ${r.laps} LAPS`);
  const observed=Object.values(s.decisions).filter(Boolean),hasFallback=observed.some(d=>d!.source==='fallback'),liveSeats=Object.values(s.players??{a:{mock:false},b:{mock:false}}).filter(p=>!p.mock),hasLive=liveSeats.length>0&&observed.filter(d=>(d!.source==='jev'||d!.source==='luna')).length>=liveSeats.length;const seatDriver=s.driverMode?.[strategySeat??'a'];const seatPlayer=s.players?.[strategySeat??'a'];const modeLabel=s.mode==='mock'?(seatDriver==='human'?'MANUAL':seatDriver==='luna'?'LUNA':seatDriver==='jev'?'JEV':'AUTOPILOT'):hasFallback?'API FALLBACK':!hasLive?(s.strategyPractice&&seatPlayer&&!seatPlayer.mock?`${seatPlayer.name} READY`:'APIS CONFIGURED'):s.strategyPractice&&seatPlayer&&!seatPlayer.mock?`${seatPlayer.name} LIVE`:s.mode==='mixed'?'LIVE + AUTOPILOT':s.players?.b.engine==='luna'?'JEV + LUNA LIVE':'JEV LIVE';const controlStyle=s.aiControlStyle?.[strategySeat??focus];
  text('mode',controlStyle&&controlStyle!=='tactical'?AI_CONTROL_LABELS[controlStyle]:modeLabel);
  if(standalone)el('mode').hidden=s.mode==='mock'&&!controlStyle;
  el('mode').classList.toggle('api-fallback',hasFallback);text('lap-counter',`LAP ${Math.min(r.laps,Math.max(0,Math.floor(order[0].car.distance/LENGTH))+1)} / ${r.laps}`);text('clock',`${Math.floor(r.time/60).toString().padStart(2,'0')}:${Math.floor(r.time%60).toString().padStart(2,'0')}`);text('race-phase',replay.active?'INSTANT REPLAY':s.stepLockWaiting?'WAITING ON AI':r.phase==='racing'?(order.some(x=>x.car.finishTime!==null)?'CHEQUERED · '+order.filter(x=>x.car.finishTime!==null).length+'/'+order.length:flagLabel):r.phase.toUpperCase());
  timingTrace.update(r,order[0].car.distance,LENGTH);
  let visibleRows=0;
  for(const [i,{entry,car:x}] of order.entries()){
   if(!fullGrid&&(!entry.seat||solo&&entry.seat==='b')&&(!presentation.clean||i>=3))continue;
   const status=timingTrace.label(x,i===0?'LEADER':undefined);
   const player=entry.seat?r.cars[entry.seat]:undefined;
   const compound=visibleCompound(x);
   const damage=damageLevel(x.damage);
   const inPit=Boolean(x.pit&&x.pit!=='none');
   const isYourCar=(strategySeat&&strategySeat===entry.seat)||(solo&&entry.seat==='a');
   const isPlayer=Boolean(isYourCar||(!solo&&entry.seat));
   const isAlert=Boolean(damage||inPit);
   const detail=damage?(x.pit==='stopped'?'REPAIRING':Math.round(damage*100)+'% DAMAGE'):inPit?'PIT LANE':player?.drs?'AERO / OVERTAKE':entry.team+' · #'+entry.number;
   const roleTag=isYourCar?'YOUR CAR':solo&&entry.seat?(entry.seat==='a'?'YOUR CAR':'AI'):entry.seat?'PLAYER '+entry.seat.toUpperCase():entry.code;
   const rowClass=`timing-row${i===0?' is-leader':''}${isPlayer?' is-player':''}${damage?' has-damage':''}${inPit?' in-pit':''}`;
   let cell=timingByDriver.get(entry.number);
   if(!cell){cell=createTimingRow(entry);timingByDriver.set(entry.number,cell);}
   setAttributeIfChanged(cell.row,'class',rowClass);
   setTextIfChanged(cell.pos,String(i+1));
   setTextIfChanged(cell.name,presentation.clean&&!fullGrid?entry.code:entry.name);
   cell.detail.classList.toggle('is-alert',isAlert);setTextIfChanged(cell.detail,detail);
   setTextIfChanged(cell.gap,presentation.clean&&damage&&x.finishTime===null?detail:status);
   setTextIfChanged(cell.role,roleTag);
   setAttributeIfChanged(cell.tyre,'class',`tyre-icon ${compound}`);
   setTextIfChanged(cell.compound,compound[0].toUpperCase());setTextIfChanged(cell.age,(freshTyresFitted(x)?0:x.tyreAge??0).toFixed(1));
   const current=timingRows.children[visibleRows++];
   if(current!==cell.row)timingRows.insertBefore(cell.row,current??null);
  }
  while(timingRows.children.length>visibleRows)timingRows.lastElementChild!.remove();
  markers.forEach((dot,i)=>{const x=r.field?.[i];setAttributeIfChanged(dot,'visibility',x?'visible':'hidden');if(x)moveMapDot(dot,pointAt(x.distance,x.offset,fieldPoint));});
  const seatsReady=s.connected.a&&s.connected.b;
  const inLobby=s.race.phase==='lobby'&&(!s.live||s.live==='running');
  const canStart=options.canStart?.()??(c.canReset||c.team!==null);
  const canShowStart=inLobby&&canStart;
  const startReady=options.startReady?.(s)??true;
  const autoStartWatch=watchLink&&s.watch===true&&canShowStart&&seatsReady&&c.status==='CONNECTED';
  if(autoStartWatch&&!startCommand.pending&&!startCommand.failed)startCommand.run(()=>c.send({type:'start'}));
  startRace.hidden=!canShowStart||(autoStartWatch&&startCommand.pending);
  if(!inLobby)startCommand.reset();
  const startDisabled=!canShowStart||!seatsReady||c.status!=='CONNECTED'||startCommand.pending;
  const waitingForEngineer=inLobby&&!startReady&&Boolean(options.engineerPrompt);
  startRace.disabled=startDisabled||!startReady||feedView==='loading';
  text('start-race',startCommand.pending&&startReady?'Starting race…':'Start this race');
  updateEngineerHelp?.(waitingForEngineer?options.engineerPrompt!:'');
  if(skipEngineer){
   skipEngineer.hidden=!waitingForEngineer||!canStart;
   skipEngineer.disabled=startDisabled;
   setTextIfChanged(skipEngineer,startCommand.pending?'Starting race…':'Start without engineer');
  }
  waiting.hidden=!recovery.hidden||replay.active||(autoStartWatch&&startCommand.pending)||((camera==='detail'||camera==='showroom')&&(!canShowStart||!seatsReady))||(!inLobby&&(!!s.live||seatsReady));
  waiting.classList.toggle('grid-ready',inLobby&&seatsReady);
  if((shot==='tcam-a'||shot==='tcam-b')&&r.phase==='racing'&&waiting.hidden&&feedView==='3d'){
   const seat=shot==='tcam-a'?'a':'b',onboard=r.cars[seat];
   const place=order.findIndex(row=>row.entry.seat===seat);
   const seconds=onboard.finishTime!==null?onboard.lastLap:Math.max(0,r.time-onboard.lapStart);
   tcam.update(seat,onboard,order[place].entry,place+1,cornerName(onboard.distance),Math.min(r.laps,onboard.lap+1),seconds?timing(seconds):'0:00.000',timing(onboard.bestLap));
  }else tcam.hide();
  if(!waiting.hidden){
   const heading=inLobby?'Race lobby':'Waiting for teams';
   let message=inLobby?(s.solo?`Waiting for ${PERSONAS.a.name}.`:'Waiting for teams to join.'):(s.solo?`${PERSONAS.a.name} is offline.`:'A team is offline.');
   if(seatsReady){
    if(!canStart)message='Waiting for the host.';
    else if(startCommand.pending)message='Waiting for the lights…';
    else if(!startReady)message='Waiting for ChatGPT to subscribe.';
    else if(feedView==='loading')message='Loading the 3D grid…';
    else if(startCommand.failed)message='Start failed. Try again.';
    else message=feedView==='map'?'Grid ready in map view.':'Grid ready.';
   }
   if(waitingTitle.textContent!==heading)waitingTitle.textContent=heading;
   if(waitingMessage.textContent!==message)waitingMessage.textContent=message;
  }
  el('lights').hidden=r.phase!=='lights';for(let i=0;i<lightBulbs.length;i++)lightBulbs[i].classList.toggle('lit',5-r.countdown>=i);
  el('battle').hidden=!inBattle||r.phase!=='racing'||flag!=='green'||caution||car.pit!=='none'||rival.pit!=='none'||car.finishTime!==null||rival.finishTime!==null;
  text('battle-gap',gap===undefined?`${Math.round(separation)} m`:`${gap.toFixed(3)}s`);
  // The broadcast director can cut to the GT too. Follow the shot on
  // screen, so it never inherits a driver's revs, tyre wear or corner.
  const escort=shot==='safety'?safety:undefined;
  if(escort){
   const returning=safetyReleaseSignal(escort);
   const inPit=escort.pitEntry!==undefined&&Math.abs(escort.offset)>12;
   const speed=String(Math.round(escort.speed*3.6));
   setAttributeIfChanged(telemetryStrip,'data-escort',returning?'green':'amber');
   text('sc-speed',speed);
   text('sc-lamps',returning?'GREEN':'AMBER');
   text('sc-limit',String(speedLimitKph??'—'));
   text('sc-leader',order[0].entry.code);
   const target=safetyCarScheduledLap?(safetyCarScheduledLap-1)*LENGTH:escort.releaseDistance;
   const line=Math.min(r.laps*LENGTH,target);
   text('sc-target',safetyCarScheduledLap?'NEXT LAP':line===r.laps*LENGTH?'TO FLAG':'TO RELEASE');
   text('sc-remaining',String(Math.max(0,Math.ceil(line-order[0].car.distance))));
   text('position-label','SAFETY CAR · '+speed+' KM/H');
   text('corner',inPit?'Pit lane':cornerName(escort.distance));
  }else{
   if(telemetryStrip.hasAttribute('data-escort'))telemetryStrip.removeAttribute('data-escort');
   text('position-label','TRACK POSITION');
   text('corner',cornerName(car.distance));
  }
  text('map-lap',`${String(Math.min(r.laps,car.lap+1)).padStart(2,'0')}/${String(r.laps).padStart(2,'0')}`);for(const t of ['a','b'] as const){const p=pointAt(r.cars[t].distance);moveMapDot(el(`map-${t}`),p);}
  const cameraLabel=replay.active?'REPLAY / '+replay.label:feedView==='3d'?scene?.label??'LOADING':'CIRCUIT OVERVIEW';
  if(standalone)setAttributeIfChanged(viewport,'data-camera-label',cameraLabel);
  else text('camera-name',cameraLabel);
  const fresh=freshTyresFitted(car),fitted=visibleCompound(car),life=fresh?1:1-car.wear;
  text('speed-value',`${Math.round(car.speed*3.6).toString().padStart(3,'0')}`);text('speed-trap',`TRAP ${Math.round(speedTrap)}`);text('gear',String(car.gear));text('inputs',`THR ${Math.round(car.throttle*100)}% / BRK ${Math.round(car.brake*100)}%`);text('ers',`${Math.round(car.ers)}%`);text('ers-mode',car.instruction.ers.toUpperCase());gauge(4,car.ers/100);text('wear',`${Math.round(life*100)}%`);text('compound',fitted.toUpperCase());text('tyre-temp',`${Math.round(fresh?75:car.temperature)}°C / ${(fresh?0:car.tyreAge).toFixed(1)} L / ${car.fuel.toFixed(1)}KG`);text('last-lap',timing(car.lastLap));text('sector-label',`S${car.sector+1}`);for(let i=0;i<sectorBars.length;i++)sectorBars[i].style.borderColor=({purple:'#bd7bff',green:'#b8f56b',yellow:'#f6cb68'}[car.splitColours[i]]);
  gauge(0,car.rpm/12800);gauge(1,car.throttle);gauge(2,car.brake);gauge(3,life);
  const modeBadge=el('ers-mode'),compoundBadge=el('compound');
  if(modeBadge.dataset.mode!==car.instruction.ers)modeBadge.dataset.mode=car.instruction.ers;
  if(compoundBadge.dataset.compound!==fitted)compoundBadge.dataset.compound=fitted;
  if(lastTick!==r.tick){
   graph.push(car.speed/102);if(graph.length>60)graph.shift();lastTick=r.tick;
   const line=graph.map((v,i)=>`${i?'L':'M'}${(i*160/59).toFixed(1)},${(33-v*30).toFixed(1)}`).join(' ');
   trace[0].setAttribute('d',line);trace[1].setAttribute('d',line+` L${(graph.length-1)*160/59},35 H0Z`);
  }
  const decision=s.decisions[focus];
  el('driver-warning').hidden=!decision?.warning;
  const warning=decision?.api?.status===401||decision?.api?.status===403?'The driver could not sign in. Check the API key and provider access.':decision?.warning?'The driver service is unavailable. The car is using fallback control.':'';
  text('driver-warning',warning);
  const latest=r.events.filter(x=>['overtake','pit','lap','finish','incident','collision'].includes(x.kind)).at(-1);if(latest&&String(latest.id)!==lastEvent){lastEvent=String(latest.id);text('event-flash',latest.kind==='lap'&&r.fastest?.team===latest.team&&Math.abs(r.fastest.time-r.cars[latest.team].lastLap)<.01?'PURPLE LAP / '+latest.message:latest.message);el('event-flash').hidden=false;el('event-flash').style.setProperty('--flash-colour',latest.kind==='lap'?'#c399ff':PERSONAS[latest.team].colour);}if(latest&&r.time-latest.time>7)el('event-flash').hidden=true;
  const finished=order.filter(x=>x.car.finishTime!==null).length;
  const provisional=r.phase==='racing'&&finished>0&&!replay.active;
  const board=el('provisional') as HTMLDetailsElement;board.hidden=!provisional;
  if(provisional){
   text('provisional-summary',`Provisional · ${finished}/${order.length} finished · ${order.length-finished} running`);
   if(board.open){const provHtml=order.map(({entry,car},i)=>
    `<div><b>${i+1} · ${escapeHtml(entry.name)}</b><span>${car.finishTime===null?'On lap '+Math.min(r.laps,Math.max(1,Math.floor(car.distance/LENGTH)+1)):timing(car.finishTime)}</span></div>`).join('');if(provHtml!==lastProvisionalHtml){lastProvisionalHtml=provHtml;el('provisional-rows').innerHTML=provHtml;}}
  }else{board.open=false;lastProvisionalHtml='';}
  const classified=s.race.phase==='finished'&&!replay.active&&camera!=='showroom';
  if(!classified&&results.open)results.close();
  if(s.race.phase!=='finished'){
   resultsDismissed=false;
   if(resetCommand.pending||resetCommand.failed){resetCommand.reset();newRace.disabled=false;newRace.textContent='Race again ↗';}
  }else if(resetCommand.failed){
   resetCommand.reset();newRace.disabled=false;newRace.textContent='Race again ↗';
   text('results-status','The race did not reset. Try again.');el('results-status').hidden=false;
  }else if(replayCommand.failed&&results.open){
   text('results-status','The replay did not load. Try again.');el('results-status').toggleAttribute('hidden',false);
  }
  resultsOpen.hidden=!classified||!resultsDismissed;
  if(classified&&!resultsDismissed&&!document.querySelector('dialog[open]'))results.showModal();
  if(r.phase==='finished'&&!resultsRendered){resultsRendered=true;text('winner',order[0].car.finishTime===null?'Race results':order[0].entry.name+' wins');text('result-count',`${order.length} cars · Scroll for full classification`);const resHtml=order.map(({entry,car:x},i)=>`<div class="result-row" style="--team:${stripe(entry)}"><strong>${String(i+1).padStart(2,'0')}</strong><div><b>${escapeHtml(entry.name)}</b><span>${entry.team} · #${entry.number}${strategySeat===entry.seat&&strategySeat?' · YOUR CAR':solo&&entry.seat?(entry.seat==='a'?' · YOUR CAR':' · AI'):entry.seat?' · PLAYER '+entry.seat.toUpperCase():''}</span></div><div><b>${x.finishTime===null?'Unclassified':timing(x.finishTime)}</b></div></div>`).join('');el('result-rows').innerHTML=resHtml;}else if(r.phase!=='finished')resultsRendered=false;
 }
 const isPaused=()=>document.documentElement.dataset.mcpHidden==='true'||(embeddedFeed&&document.hidden);
 function scheduleFrame(){if(!disposed&&!frameId&&!isPaused())frameId=requestAnimationFrame(frame);}
 function stopFrame(){if(frameId){cancelAnimationFrame(frameId);frameId=0;}}
 function suspend3D(){
  if(!embeddedFeed||!scene)return;
  scene.dispose();scene=undefined;suspended3D=true;
  showFeed('loading');
 }
 function onVisibility(){
  if(disposed)return;
  replay.suspend();
  if(isPaused())stopFrame();
  else{lastFrame=performance.now();scheduleFrame();}
 }
 document.addEventListener('visibilitychange',onVisibility);
 document.addEventListener('mcp-visibility',onVisibility);
 function frame(now:number){
  frameId=0;
  if(disposed||isPaused())return;
  fps=fps*.95+Math.min(120,1000/Math.max(1,now-lastFrame))*.05;
  lastFrame=now;
  const state=c.state;
  recovery.toggleAttribute('hidden',!['RACE EXPIRED','INVALID LIVE INVITATION','DISCONNECTED'].includes(c.status));
  if(!recovery.hidden){
   waiting.toggleAttribute('hidden',true);
   setTextIfChanged(recoveryMessage,c.status==='DISCONNECTED'?'Connection lost.':'This race is no longer available.');
  }
  if(!state){
   if(standalone)el('connection').hidden=!connectionNeedsAttention(c.status);
   text('connection',c.status);scheduleFrame();return;
  }
  if(!presented||(state.race.circuit??'monza')!==track.id||suspended3D){
   const circuitChanged=!presented||(state.race.circuit??'monza')!==track.id;
   suspended3D=false;
   scene?.dispose();scene=undefined;
   if(circuitChanged){
    track=getTrack(state.race.circuit);
    ({LENGTH,pointAt,cornerName,SECTORS,tangentAt}=track);
   }
   renderFailed=false;
   if(embeddedFeed){mapAfter=now+12_000;showFeed('loading');}
   if(!telemetryOnly)try{
    scene=createScene(viewport,track);
    scene.setStudioSeat(studioSeat);
    scene.setFinish(studioFinish);
    scene.setTurntable(spinning);
   }
   catch(error){
    renderFailed=true;
    viewport.querySelector(':scope > canvas[aria-label]')?.remove();
    console.warn('Could not initialize the 3D race feed',error);
   }
   presented=true;
   if((track.id!=='spa-francorchamps'&&(camera==='eau-rouge'||camera==='radar'||camera==='pouhon'))||(track.id!=='las-vegas'&&(camera==='sphere'||camera==='strip'))||(track.id!=='silverstone'&&(camera==='wing'||camera==='maggotts'||(camera==='fanzone'&&track.id!=='spa-francorchamps'))))setCamera('broadcast');
   else scene?.setMode(camera);
   if(circuitChanged){endReplay();lastEvent='';graph=[];updateCircuit();}
  }
  let race=interpolate(state,c.received,now);
  if(replay.active){
   const recorded=state.race.phase==='lobby'?undefined:replay.sample(now);
   if(recorded)race=recorded;else endReplay();
  }
  const picture=finishPicture(race,track);
  if(scene)try{
   scene.render(picture,now,replay.playback);
  voiceLine?.show(scene.canvas,now);
  }catch(error){
   renderFailed=true;
   scene.dispose();scene=undefined;
   console.warn('Could not draw the 3D race feed',error);
  }
  if(!telemetryOnly&&(embeddedFeed||renderFailed||scene?.contextLost||scene?.startupError||feedView==='map')){
   const lost=Boolean(scene?.contextLost);
   const permanentFailure=renderFailed||(!lost&&Boolean(scene?.startupError));
   // Let the race start on the map while slow model downloads finish.
   const next=scene?.ready?'3d':(lost||permanentFailure||now>=mapAfter)?'map':'loading';
   const pending=next==='map'&&!lost&&!permanentFailure;
   if(permanentFailure&&scene){
    renderFailed=true;
    scene.dispose();scene=undefined;
   }
   if(next==='map'&&camera==='showroom')setCamera('broadcast');
   if(next!==feedView||pending!==preparing3D)showFeed(next,pending);
  }
  const shot=scene?.ready?scene.activeCamera:undefined;
  pitTiming(shot==='pits'&&feedView==='3d'?scene?.pitVisit:undefined);
  const audioCamera=shot??camera;
  const focus:Team=audioCamera.endsWith('-b')?'b':audioCamera.endsWith('-a')?'a':
   shot==='pits'&&scene?.pitVisit?.entry.seat?scene.pitVisit.entry.seat:
   race.cars.b.pit==='stopped'?'b':race.cars.a.pit==='stopped'?'a':race.leader;
  presentation.audio.update(picture,focus,{
   camera:audioCamera,replay:replay.active,paused:replay.paused,connected:replay.active||c.status==='CONNECTED'&&(
    race.phase!=='racing'||(state.connected.a&&state.connected.b&&now-c.received<500)),
   listener:shot?scene?.audioPose:undefined,elevation:shot?scene?.audioElevation:undefined,
  });
  if(shot!==lastShot||now-lastUi>100){lastShot=shot;lastUi=now;ui(state,race,now,shot);}
  scheduleFrame();
 }
 scheduleFrame();
 return {connection:c,suspend3D,exitCleanBroadcast:presentation.exitCleanBroadcast,dispose:()=>{
  if(disposed)return;
  disposed=true;requests.abort();
  document.removeEventListener('visibilitychange',onVisibility);document.removeEventListener('mcp-visibility',onVisibility);
  eventLog?.dispose();radio.dispose();driverRadio?.dispose();tcam.dispose();replay.close();
  Reflect.deleteProperty(window,'__raceState');Reflect.deleteProperty(window,'__renderStats');
  presentation.dispose();stopFrame();voiceLine?.hangUp();c.close();scene?.dispose();scene=undefined;el('app').replaceChildren();nodes.clear();
 }};
}
