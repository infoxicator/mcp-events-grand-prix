import {seriesTitle} from './branding';
import {createWebRoom,escapeHtml,httpLink,pendingRaceCommand,roomURL,webURL} from './web-links';
import {moveMapDot,setTextIfChanged,setAttributeIfChanged} from './hud-dom';
import {AI_CONTROL_LABELS,isAiControlStyle,type AiControlStyle} from './ai-controls';
import {isAiDriver,JEV_PROVIDER_COPY,submitDriverKey} from './driver-key';
import {connectionNeedsAttention,webTopbar} from './web-topbar';
import {bindJoinInvitation,joinInvitationDisclosure,renderInvitations} from './web-invitations';
import {bindSetupSteps,setupStepNavigation} from './setup-steps';
import {circuitOutline,drawCircuit} from './circuit-outline';
import './drive.css';
import {bindEngineerHelp,engineerHelp,type EngineerRaceStart} from './engineer-invite';
import {damageLevel} from './crashes';
import {damageRepairSeconds, drsAllowed, dryCompoundRuleSatisfied, FIA_MIN_FUEL_KG, surfaceAt} from './physics';
import {formatLap, type GearboxMode, type TractionControl} from './drive-physics';
import {blocksRaceHotkey,createDriveControls,type DriveActionCallbacks} from './drive-controls';
import {createDriveAudio} from './drive-audio';
import {proximity} from './spotter';
import {finishPicture,sinceLine} from './finish-line';
import {bindMusicToggle, readAudioPreference, saveAudioPreference} from './audio/preferences';
import {
 ACTION_LABELS,
 createPbDeltaTracker,
 DEFAULT_KEY_BINDINGS,
 FEEL,
 formatKeyCode,
 loadFeelPreferences,
 loadStoredSetup,
 saveFeelPreferences,
 saveStoredSetup,
 type DriveDifficulty,
 type RemappableAction,
} from './feel-tuning';
import {kerbHeight} from './suspension';
import {createScene, type CameraMode} from './scene';
import {graphicsQuality,saveGraphicsQuality,type GraphicsQuality} from './render-resolution';
import {mountTcamTelemetry,updateHudGauge} from './tcam-telemetry';
import {copyInvitation} from '../clipboard';
import {connect, createInterpolator, type Connection} from './network';
import {mountEventLog} from './event-log-view';
import {mountDriverRadio, type SendDriverQuestion} from './driver-radio';
import {createVoiceLine} from './voice-line';
import {nextTyre} from './brains';
import {compoundName, pitCard, pitStrategyOdds} from './pit-call';
import {radioOverlay} from './radio-overlay';
import {replayControls} from './replay-controls';
import type {ReplayClip} from './instant-replay';
import {mountPitTiming} from './pit-timing';
import {boxGap, freshTyresFitted, pitBox, serviceClock, visibleCompound} from './pit-service';
import {CIRCUITS, getTrack, isCircuit, type CircuitId} from './track';
import {classification, opponents, playerEntry} from './grid';
import {TimingTrace, timingColour, towerIndex} from './live-timing';
import {gridBriefing} from './grid-briefing';
import {activeIncident,incidentGap,nextSafetyCarLap,raceControlTelemetry,safetyReleaseSignal, rainLabel, type Hazard, type RainLevel} from './race-control';
import {
 PERSONAS,
 isJevProvider,
 type Compound,
 type DriverControlMode,
 type EngineerControlMode,
 type ErsMode,
 type HostedRoom,
 type DrivingHelp,
 type HumanControlInput,
 type Race,
 type RaceState,
 type Team,
} from './types';
import type {RacingLineMode} from './racing-line';
import {ASSIST_PRESETS, PRESET_COPY, changeAssists, driverAssists, isAssistPreset, onAssists, presetOf} from './driver-assists';

type DriveCameraKind = 'tcam' | 'cockpit' | 'chase' | 'nose';

const CAMERA_CYCLE: readonly DriveCameraKind[] = ['tcam', 'cockpit', 'chase', 'nose'];
const CAMERA_LABELS: Record<DriveCameraKind, string> = {
 tcam: 'T-CAM',
 cockpit: 'COCKPIT',
 chase: 'CHASE',
 nose: 'NOSE',
};
const DRIVER_CYCLE: readonly DriverControlMode[] = ['human', 'jev', 'autopilot'];
const BASIC_DRIVER_CYCLE: readonly DriverControlMode[] = ['human', 'autopilot'];
const DRIVER_LABELS: Record<DriverControlMode, string> = {
 human: 'YOU',
 jev: 'JEV',
 luna: 'LUNA',
 autopilot: 'AUTOPILOT',
};
/** The same settings in the lobby and in the cockpit menu. */
const ASSIST_PANELS = ['opt', 'live'] as const;
const ON_OFF = [['on', 'On'], ['off', 'Off']] as const;
const ASSIST_ROWS = [
 ['help', 'Steering & braking help', [['high', 'High'], ['low', 'Low'], ['off', 'Off']]],
 ['gearbox', 'Gearbox', [['auto', 'Auto'], ['manual', 'Manual']]],
 ['tc', 'Traction Control', [['full', 'Full'], ['medium', 'Medium'], ['off', 'Off']]],
 ['abs', 'Anti-Lock Brakes', ON_OFF],
 ['line', 'Dynamic Racing Line', [['full', 'Full'], ['corners', 'Corners'], ['off', 'Off']]],
 ['pit', 'Pit Assist', ON_OFF],
] as const;
function assistRows(prefix: typeof ASSIST_PANELS[number]) {
 const row = (name: string, label: string, options: readonly (readonly [string, string])[]) => `<div class="drive-assist-row">
         <span id="${prefix}-${name}-label">${label.replace('&', '&amp;')}</span>
         <div class="drive-seg" id="${prefix}-${name}" role="group" aria-labelledby="${prefix}-${name}-label">
          ${options.map(([value, text]) => `<button type="button" data-val="${value}">${text}</button>`).join('')}
         </div>
        </div>`;
 return row('preset', 'Driving', [['easy', 'Easy'], ['some', 'Some help'], ['full', 'Full control']])
  + `<p class="drive-assist-note" id="${prefix}-note" aria-live="polite"></p>`
  + ASSIST_ROWS.map(([name, label, options]) => row(name, label, options)).join('');
}
const LINE_CYCLE: readonly RacingLineMode[] = ['full', 'corners', 'off'];
const ERS_CYCLE: readonly ErsMode[] = ['harvest', 'balanced', 'deploy'];
const COMPOUNDS: readonly Compound[] = ['soft', 'medium', 'hard', 'intermediate', 'wet'];
const COMPOUND_SHORT: Record<Compound, string> = {
 soft: 'S',
 medium: 'M',
 hard: 'H',
 intermediate: 'I',
 wet: 'W',
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface DriveMountOptions extends EngineerRaceStart {
 circuit?: CircuitId;
 team?: Team;
 embedded?: boolean;
 launchPad?: boolean;
 autostart?: boolean;
 sendDriverQuestion?: SendDriverQuestion;
 openLink?: (url:string)=>void;
 spectatorURL?:string;
 /** A voice assistant can now connect to this seat. */
 onVoiceLine?:()=>void;
 engineerBriefed?:()=>boolean|undefined;
}

export function mountDrive(room: HostedRoom, options: DriveMountOptions = {}): {connection: Connection; suspend3D: () => void; dispose: () => void} {
 const lifetime=new AbortController();
 const startCommand=pendingRaceCommand(),resetCommand=pendingRaceCommand(),replayCommand=pendingRaceCommand();
 const params = new URLSearchParams(location.search);
 const embedded = options.embedded === true;
 const seat: Team = options.team ?? (params.get('team') === 'b' ? 'b' : 'a');
 const initialDriverParam = embedded ? null : params.get('driver');
 const initialEngineerParam = embedded ? null : params.get('engineer');
 const webSetup = !embedded && !room.live;
 let quality:GraphicsQuality = embedded ? 'auto' : graphicsQuality(params);
 function circuitButton(id:CircuitId){
  const lane=CIRCUITS[id];
  const session='<small>'+(lane.night?'Night':'Day')+'</small>';
  const details=webSetup?`<svg class="drive-circuit-outline" aria-hidden="true" preserveAspectRatio="xMinYMid meet"><path/><circle/></svg>
   <span class="circuit-info">${session}<span class="circuit-stats" aria-hidden="true">${(getTrack(id).OFFICIAL_LENGTH/1000).toFixed(3)} km · ${lane.corners} turns</span></span>`:session;
  return `<button type="button" data-circuit="${id}"${id==='monza'?' class="selected"':''}>${lane.name} ${details}</button>`;
 }
 const launchPad = webSetup && options.launchPad;
 const engineerControls = Boolean(params.has('engineer') || room.live) && !embedded;
 let selectedAiDriver: 'jev' | 'luna' | undefined;
 let sharingRace = false;
 let configuringDriver = false;
 let pendingAiStart: {engine: 'jev' | 'luna'; controlStyle: AiControlStyle; expires: number} | null = null;
 const autostart = options.autostart ?? params.has('autostart');

 let cameraKind: DriveCameraKind = 'tcam';
 const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
 let keepDrivingView=false,showingCrew=false;
 const feelPrefs = loadFeelPreferences();
 let assists = driverAssists();
 let brakeBias = 56;
 let manualGear = 1;
 let manualDrs = false;
 let drsBufferedUntil = 0;
 let prevDrsReady = false;
 let shiftBeepedGear = 0;
 let lastSeenImpactTime = -1;
 let lastKerbHapticAt = 0;
 let ersGhostPct = 90;
 let ersGhostHoldUntil = 0;
 let tyreGhostPct = 100;
 let tyreGhostHoldUntil = 0;
 let finishDetectedAt = 0;
 let crossedLine=false;
 let startGridPlace = 0;
 let lastRaceNewPb = false;
 let lastRacePbImprovement = 0;
 let localErsMode: ErsMode | undefined;
 let nextCompound: Compound = seat === 'a' ? 'hard' : 'soft';
 let tyrePicked = false;
 let declinedPitLap = -1;
 let pitCardAt = 0;
 let pitCueKey = '';
 let pitCueUntil = 0;
 let pitCueHover = false;
 let pitCueForced = false;
 let playerPitActionAt = 0;
 let mfdTab: 'car' | 'pit' | 'room' = 'car';
 let menuOpen = false;
 let disposed = false;
 let frameId = 0;
 let lastFrameAt = performance.now();
 let lastControlSentAt = 0;
 let lastControlSignature = '';
 let lastSentSteerSign = 0;
 let lastHudAt = 0;
 let lastEventId = 0;
 let alertText = '';
 let alertTone: 'info' | 'green' | 'amber' | 'red' | 'purple' = 'info';
 let alertUntil = 0;
 let prevLightsLit = 0;
 let prevPhase: Race['phase'] | undefined;
 let prevDriverMode: DriverControlMode | undefined;
 let initialModesSent = false;
 let autostartSent = false;
 let replayCamera:CameraMode='broadcast';
 let requestedClip:ReplayClip='highlight';
 let resultsRendered=false;

 let conn = connect(seat, room, {
  role: 'driver',
  shouldDecide: (s) => !embedded && !s.aiControlStyle?.[seat] && (s.driverMode?.[seat] ?? 'jev') === 'jev',
 });
 conn.setLocalDriveOptions?.({difficulty: feelPrefs.difficulty, closeRacing: feelPrefs.closeRacing});
 const voiceLine = createVoiceLine({team: seat, state: () => conn.state, status: () => conn.status,
  send: (message) => conn.send(message), briefed: options.engineerBriefed});
 let promotingRoom: Promise<HostedRoom> | null = null;
 let promoteForEngineer=false;
 let promotedStart=false;
 let promotedPending: {driverMode?: DriverControlMode; engineerMode: EngineerControlMode; start: boolean; gridTyre?:Compound} | null = null;
 const interpolate = createInterpolator(room.local ? 0 : 0.045);

 const requestedCircuit=params.get('circuit');
 // Unpinned online cockpits get their circuit from the first room snapshot.
 let currentCircuit=options.circuit??(isCircuit(requestedCircuit)?requestedCircuit:room.local?.circuit);
 let track=getTrack(currentCircuit??'monza');
 const pbTracker = createPbDeltaTracker(track.id, track.LENGTH);
 let pbWarnings=0;
 const roomLink=(view:Parameters<typeof roomURL>[1])=>!room.local&&view==='spectator'&&options.spectatorURL
  ?options.spectatorURL:roomURL(room,view,seat,currentCircuit).href;
 const origin=room.origin??location.origin;
 const home=webURL(origin,{}).href;
 const teamRadio=room.live?'<section class="drive-team-radio" id="drive-team-radio" aria-label="Team radio" hidden></section>':'';
 const driverSwitcher=`<div class="drive-mode-switcher" id="drive-mode-switcher" role="group" aria-label="Driver control mode">
  <button type="button" data-dmode="human" class="active" title="Drive manually (G to cycle)">YOU</button>
  ${(launchPad||engineerControls)&&webSetup?'<button type="button" data-dmode="jev" title="Let Jev AI drive your car (G to cycle)">JEV</button>':''}
  <button type="button" data-dmode="autopilot" title="Let car drive itself on optimal racing line (G to cycle)">AUTOPILOT</button>
 </div>`;
 const pitWallButton=`<button type="button" class="drive-eng-pill" id="drive-eng-pill" data-state="mock" aria-label="Show Pit Wall instruments">
  <i class="dot" aria-hidden="true"></i><span id="drive-eng-label">Pit Wall</span>
 </button>`;
 const lineButton='<button type="button" class="drive-chip-btn" id="drive-line-btn" title="Cycle racing line (L)">Line <b id="drive-line-label">Full</b> <kbd>L</kbd></button>';
 const followUpButtons='<button type="button" class="drive-chip-btn" id="drive-results-open" hidden>Race results</button><button type="button" class="drive-chip-btn" id="drive-live-exit" hidden>Back to live</button>';

 const app = document.getElementById('app')!;
 if(!embedded)document.body.classList.add('drive-active');
 app.innerHTML = `
 ${embedded?'':webTopbar('race','<span class="mode-topbar-status" id="drive-conn-pill" role="status" hidden></span>')}
 <div class="drive-mode" id="drive-root" data-seat="${seat}"${embedded ? ' data-embedded="true"' : ''}${engineerControls ? ' data-engineer-controls="true"' : ''}${room.live ? ' data-live="true"' : ''}>
  <div class="drive-viewport" id="drive-viewport">
   <div class="drive-loading" id="drive-loading">
    <div class="drive-eyebrow">${seriesTitle.toUpperCase()} · DRIVE</div>
    <p id="drive-loading-text" role="status">Connecting to race room &amp; loading 3D circuit…</p>
    <a id="drive-loading-home" href="${home}" data-app-home hidden>${embedded?'Back to the pit wall':'Back to Race setup'}</a>
   </div>
  </div>

  <div class="drive-hud" id="drive-hud" hidden>
   <div class="drive-impact-flash" id="drive-impact-flash" aria-hidden="true"></div>
   <div id="drive-spotter" class="drive-spotter" hidden aria-hidden="true">
    <i class="spot-left" id="spot-left"></i>
    <b id="spot-brake" hidden>Brake</b>
    <i class="spot-right" id="spot-right"></i>
   </div>
   <div class="drive-topbar">
    <div class="drive-brand-nav">
     <a class="drive-home-link" href="${home}" data-app-home title="Back to ${seriesTitle}">MCP <b>GP</b></a>
     ${embedded?'<span class="drive-conn-pill" id="drive-conn-pill">CONNECTING</span>':''}
     <div class="drive-corner-pill">
      <span id="drive-circuit-tag">MONZA</span>
      <b id="drive-corner-name">Start / Finish</b>
     </div>
     <span class="drive-damage-pill" id="drive-damage-pill" hidden></span>
    </div>

    ${embedded?driverSwitcher:''}

    <div class="drive-quick-actions">
     ${embedded?pitWallButton:''}
     ${room.local&&!embedded?'<button type="button" class="drive-chip-btn" id="drive-flashback-btn" title="Rewind 4 seconds (Backspace)" hidden>Rewind <kbd>Bksp</kbd></button>':''}
     <button type="button" class="drive-chip-btn" id="drive-pit-btn" title="Request or cancel a pit stop (P)">Pit <b id="drive-pit-tyre"></b> <kbd>P</kbd></button>
     <button type="button" class="drive-chip-btn" id="drive-cam-btn" title="Cycle camera (C)">${embedded?'':'Cam '}<b id="drive-cam-label">T-CAM</b> <kbd>C</kbd></button>
     ${embedded?lineButton:''}
     ${embedded?followUpButtons:''}
     <button type="button" class="drive-chip-btn" id="drive-menu-btn" title="Cockpit menu (Esc)" aria-controls="drive-pause" aria-expanded="false">Menu <kbd>Esc</kbd></button>
    </div>
   </div>
   ${embedded?'':`<div class="drive-follow-up">${followUpButtons}</div>`}

   <div class="drive-radio-stack" id="drive-radio-stack">
    <div class="drive-strategy-strip" id="drive-strategy-strip">
     ${embedded?`<span class="dst-tag"><span>Pace</span> <b id="dst-pace">Balanced</b></span>
     <span class="dst-tag"><span>ERS</span> <b id="dst-ers">Balanced</b></span>`:''}
     <span class="dst-tag" id="dst-tactic" hidden>Hold</span>
    </div>
    <section class="drive-pit-card" id="drive-pit-card" aria-label="Pit call" hidden>
     <b id="pit-card-title" role="status"></b>
     <span id="pit-card-detail"></span>
     <span class="drive-pit-odds" id="pit-card-odds" hidden></span>
     <div class="drive-pit-card-actions" id="pit-card-actions">
      <button type="button" id="pit-card-box"><span id="pit-card-action"></span> <kbd>P</kbd></button>
      <button type="button" id="pit-card-tyre" aria-label="Change the next tyres">Tyres <kbd>T</kbd></button>
     </div>
    </section>

    <section class="radio-overlay" id="drive-radio-banner" aria-label="Race radio" hidden></section>
    <div id="radio-announcement" class="radio-announcement" role="status" aria-atomic="true"></div>
    ${embedded?'':teamRadio}
   </div>

   <div class="drive-lights-gantry" id="drive-lights" hidden>
    <div class="drive-lights-bar">
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
    </div>
    <div class="drive-launch-guide">
     <div class="drive-launch-label" id="drive-launch-label">Start lights</div>
     <div class="drive-launch-meter" id="drive-launch-meter" hidden>
      <div class="drive-launch-sweet"></div>
      <div class="drive-launch-fill" id="drive-launch-fill"></div>
     </div>
    </div>
   </div>

   <div class="drive-alert" id="drive-alert" hidden></div>
   <div class="drive-rear-chip" id="drive-rear-chip" hidden>◀ REAR VIEW ▶</div>

   <div class="drive-left-stack">
   <div class="drive-timing" id="drive-timing">
    <div class="drive-timing-head">
     <div class="drive-pos"><strong id="drive-pos-val">P1</strong></div>
     <div class="drive-lap-box"><span>LAP</span><b id="drive-lap-val">1 / 3</b></div>
    </div>
    <div class="drive-clock-row">
     <span class="drive-cur-lap" id="drive-cur-lap">0:00.000</span>
     <span class="drive-delta" id="drive-flag-chip">GREEN</span>
    </div>
    <div class="drive-best-row">
     <span>BEST <b id="drive-best-lap">—:—.———</b></span>
     <span class="drive-pb-delta" id="drive-delta-val" hidden></span>
     <span class="drive-invalid-tag" id="drive-pen-tag" hidden>+5s</span>
    </div>
    <div class="drive-sectors" id="drive-sectors">
     <i data-state="idle">S1</i><i data-state="idle">S2</i><i data-state="idle">S3</i>
    </div>
    <div class="drive-standings" id="drive-standings"></div>
   </div>


    <div class="drive-minimap">
     <svg id="drive-map-svg" viewBox="0 0 1000 1000" aria-label="Circuit minimap">
      <path class="dm-track" id="dm-track"/>
      <circle id="dm-pit" r="40" fill="#ffb466" stroke="#131922" stroke-width="15"><title>Pit entry</title></circle>
      <g class="dm-field" id="dm-field"></g>
      <circle id="dm-lead" r="78" fill="none" stroke="#fff" stroke-width="14"><title>Race leader</title></circle>
      <circle class="dm-rival" id="dm-rival" r="46"/>
      <circle id="dm-safety" r="71" stroke="#141921" stroke-width="21" visibility="hidden"><title>Safety car</title></circle>
      <circle class="dm-player" id="dm-player" r="62"/>
      <circle id="dm-incident" r="82" fill="none" stroke="#ffcf26" stroke-width="29" visibility="hidden"><title>Local yellow</title></circle>
     </svg>
    </div>
   <div class="drive-mfd" id="drive-mfd">
    <div class="drive-mfd-tabs" role="group" aria-label="Cockpit instruments">
     <button type="button" data-mfd="car" aria-controls="mfd-car" aria-pressed="true" class="active">CAR</button>
     <button type="button" data-mfd="pit" aria-controls="mfd-pit" aria-pressed="false">PIT</button>
     <button type="button" data-mfd="room" aria-controls="mfd-room" aria-pressed="false">PIT WALL</button>
    </div>
    <div class="drive-mfd-body">
     <div class="drive-mfd-page" id="mfd-car">
      <div class="drive-tyre-grid" id="mfd-tyres">
       <div class="drive-tyre-card" data-health="good"><small>TYRE LIFE</small><b id="mfd-tyre-life">100%</b><div class="drive-life-bar"><div class="drive-life-ghost" id="mfd-tyre-ghost"></div><div class="drive-life-fill" id="mfd-tyre-fill"></div></div></div>
       <div class="drive-tyre-card" data-health="good"><small>TEMP</small><b id="mfd-tyre-temp">85°C</b></div>
      </div>
      ${embedded?'':'<div class="drive-mfd-row"><span>Pace</span><b id="dst-pace">BALANCED</b></div>'}
      <div class="drive-mfd-row"><span>ERS <kbd>1</kbd> <kbd>2</kbd></span><b id="mfd-ers-val">BALANCED</b></div>
      <div class="drive-mfd-row">
       <span>Brake Bias <kbd>[</kbd><kbd>]</kbd></span>
       <div class="drive-mini-stepper">
        <button type="button" id="mfd-bb-dec" aria-label="Decrease brake bias">−</button>
        <b id="mfd-bb-val">56%</b>
        <button type="button" id="mfd-bb-inc" aria-label="Increase brake bias">+</button>
       </div>
      </div>
      <div class="drive-mfd-row"><span>Damage</span><b id="mfd-dmg-val">0%</b></div>
      <div class="drive-mfd-row"><span>Warnings / Penalty</span><b id="mfd-warn-val">0 / 0s</b></div>
     </div>

     <div class="drive-mfd-page" id="mfd-pit" hidden>
      <div class="drive-mfd-row"><span>Tyres</span><b id="mfd-cur-tyre">SOFT</b></div>
      <div class="drive-mfd-row"><span>Next tyres</span><b id="mfd-next-tyre">HARD</b> <kbd>T</kbd></div>
      <div class="drive-compound-picks" id="mfd-compound-picks">
       ${COMPOUNDS.map((c) => `<button type="button" data-c="${c}" class="${c === nextCompound ? 'selected' : ''}">${COMPOUND_SHORT[c]}</button>`).join('')}
      </div>
      <button type="button" class="drive-box-btn" id="mfd-box-btn">Box this lap <kbd>P</kbd></button>
      <div class="drive-mfd-row"><span>Est. stop</span><b id="mfd-pit-est">2.6s</b></div>
      <div class="drive-mfd-odds" id="mfd-pit-odds" hidden></div>
     </div>

     <div class="drive-mfd-page" id="mfd-room" hidden>
      <div class="drive-mfd-row"><span>Driver</span><b id="mfd-driver-val">YOU</b></div>
      <div class="drive-mfd-row"><span>Engineer</span><b id="mfd-eng-val">Automatic</b></div>
      <div class="drive-mfd-actions">
       <button type="button" class="drive-mfd-link" id="mfd-engineer-menu">Engineer settings</button>
      </div>
      <div class="drive-mfd-rc">
       <button type="button" data-rc-rain="dry">Dry</button>
       <button type="button" data-rc-rain="light">Rain</button>
       <button type="button" data-rc-sc="1">Deploy safety car</button>
      </div>
     </div>
    </div>
   </div>
   </div>

   <div class="drive-tacho" id="drive-tacho">
    <div class="drive-shift-leds" id="drive-shift-leds">${'<i></i>'.repeat(15)}</div>
    <div class="drive-tacho-main">
     <svg class="tach-arc" viewBox="0 0 240 94" aria-hidden="true">
      <defs><linearGradient id="drive-rev-spectrum"><stop stop-color="#29e5a1"/><stop offset=".48" stop-color="#f5c95a"/><stop offset=".78" stop-color="#ff3548"/><stop offset="1" stop-color="#ed64ff"/></linearGradient></defs>
      <path class="tach-track" d="M13 83 C28 -9 211 -9 227 83"/>
      <path id="drive-rev-arc" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" d="M13 83 C28 -9 211 -9 227 83"/>
     </svg>
     <div class="drive-pedal-col">
      <div class="drive-pedal-track"><div class="drive-pedal-fill brake" id="drive-brk-bar"></div></div>
      <small>BRK</small>
     </div>
     <div class="drive-speed-block">
      <div class="drive-speed-num" id="drive-speed-val">000</div>
      <div class="drive-speed-unit">KM/H</div>
      <div class="drive-rpm-readout" id="drive-rpm-val">4000 RPM</div>
     </div>
     <div class="drive-gear-box">
      <small>GEAR</small>
      <div class="drive-gear-val" id="drive-gear-val">1</div>
     </div>
     <div class="drive-pedal-col">
      <div class="drive-pedal-track"><div class="drive-pedal-fill throttle" id="drive-thr-bar"></div></div>
      <small>THR</small>
     </div>
    </div>
    <div class="drive-status-pills">
     <span class="drive-drs-pill" id="drive-drs-pill" data-state="off">DRS</span>
     <span class="drive-assist-lamp" id="drive-driver-lamp" data-mode="human">YOU</span>
     <span class="drive-assist-lamp" id="drive-tc-lamp">TC</span>
     <span class="drive-assist-lamp" id="drive-abs-lamp">ABS</span>
    </div>
    <div class="drive-ers-wrap">
     <div class="drive-ers-head">
      <span>ERS<span> BATTERY</span></span>
      <b class="drive-ers-mode" id="drive-ers-mode" data-mode="balanced">BALANCED · 90%</b>
     </div>
     <div class="drive-ers-bar"><div class="drive-ers-ghost" id="drive-ers-ghost" style="width:90%"></div><div class="drive-ers-fill" id="drive-ers-fill" style="width:90%"></div></div>
    </div>
    <div class="drive-fuel-row">
     <span>FUEL <b id="drive-fuel-val">34.0 KG</b></span>
     <span>BB <b id="drive-bb-val">56%</b></span>
     <span>TYRE <b id="drive-tyre-badge">SOFT</b></span>
    </div>
   </div>

   <div class="drive-touch" id="drive-touch" hidden>
    <div class="drive-touch-group">
     <button type="button" class="drive-touch-btn" id="touch-left" aria-label="Steer left">◀</button>
     <button type="button" class="drive-touch-btn" id="touch-right" aria-label="Steer right">▶</button>
     <button type="button" class="drive-touch-btn small" id="touch-drs">DRS</button>
     <button type="button" class="drive-touch-btn small" id="touch-ers">ERS</button>
    </div>
    <div class="drive-touch-group">
     <button type="button" class="drive-touch-btn brk" id="touch-brk" aria-label="Brake">BRK</button>
     <button type="button" class="drive-touch-btn gas" id="touch-gas" aria-label="Accelerate">GAS</button>
    </div>
   </div>
  </div>

  <!-- ROOM LOBBY OVERLAY -->
  <div class="drive-overlay${webSetup?' race-setup-stage':''}" id="drive-lobby">
   <div class="drive-card">
    <div class="drive-card-head">
     <div>
      ${launchPad?'':`<div class="drive-eyebrow">${PERSONAS[seat].name} #${PERSONAS[seat].number}</div>`}
      <h1 id="lobby-title">${launchPad?'Race setup':'Drive'}</h1>
     </div>
     ${embedded
      ? `<a class="drive-exit-link" id="lobby-broadcast-link" data-room-view="spectator" href="${roomLink('spectator')}" target="_blank">World Feed ↗</a>`
      : webSetup&&document.fullscreenEnabled?'<button type="button" class="drive-exit-link" id="drive-setup-fullscreen">Fullscreen</button>':''}
    </div>

    ${webSetup?setupStepNavigation(['Circuit','Driver','Race']):''}
    ${embedded?'':'<div class="drive-setup-fields">'}
    <div class="drive-setup-grid">
     <section${webSetup?' data-setup-panel':''}>
      ${webSetup?'<h2 tabindex="-1">Choose your circuit</h2>':''}
      <div class="drive-group">
       <div class="drive-group-label">Circuit</div>
       <div class="drive-seg" id="lobby-circuit-seg" role="group" aria-label="Circuit">
        ${(['monza','spa-francorchamps','silverstone','las-vegas'] as const).map(circuitButton).join('')}
       </div>
      </div>
      ${webSetup?`<div class="drive-group">
       <div class="drive-group-label">Number of laps</div>
       <div class="drive-seg" id="lobby-laps-seg" role="group" aria-label="Number of laps">
        ${[3,5,10].map(laps=>`<button type="button" data-val="${laps}"${laps===room.local?.laps?' class="selected"':''}>${laps} laps</button>`).join('')}
       </div>
      </div>
      <div class="drive-group">
       <div class="drive-group-label">Graphics</div>
       <div class="drive-seg" id="lobby-quality-seg" role="group" aria-label="Graphics">
        <button type="button" data-val="auto"${quality==='auto'?' class="selected"':''} title="Adjusts detail to keep motion smooth">Auto</button>
        <button type="button" data-val="high"${quality==='high'?' class="selected"':''} title="Higher resolution, reflections and bloom. Requires a faster GPU.">High</button>
       </div>
      </div>`:''}
     </section>
     <section${webSetup?' data-setup-panel hidden':''}>
      ${webSetup?'<h2 tabindex="-1">Choose your driver</h2>':''}
      <div class="drive-group">
       <div class="drive-group-label">Driver</div>
       <div class="drive-seg" id="lobby-driver-seg" role="group" aria-label="Driver">
        <button type="button" data-dmode="human" class="selected">Manual</button>
        <button type="button" data-dmode="autopilot">Autopilot</button>
        ${webSetup?`<button type="button" data-dmode="jev">Jev System 1</button>
        <button type="button" data-dmode="luna">Luna</button>`:''}
       </div>
       ${webSetup?'<div id="driver-guide"></div>':''}
      </div>

      ${engineerControls?`<div class="drive-group">
       <div class="drive-group-label">Engineer</div>
       <div class="drive-seg" id="lobby-eng-seg" role="group" aria-label="Engineer">
        <button type="button" data-emode="mock" class="selected">Automatic</button>
        <button type="button" data-emode="joined">Joined engineer</button>
       </div>
       <div class="drive-eng-box" id="lobby-eng-box" hidden>
        <div class="drive-eng-status" id="lobby-eng-status">Waiting for engineer</div>
        <div class="drive-eng-actions">
         <a class="drive-secondary-btn small" id="lobby-open-pitwall" data-room-view="engineer" href="${roomLink('engineer')}" target="_blank">Open Pit Wall ↗</a>
         <button type="button" class="drive-secondary-btn small" id="lobby-copy-eng" aria-label="Copy engineer link">Copy link</button>
        </div>
       </div>
      </div>`:''}

      ${webSetup?`<fieldset class="drive-driver-key" id="lobby-driver-key-panel" hidden>
       <div class="drive-driver-preferences web-setup-fields">
        <label id="lobby-jev-provider-label">Provider
         <select id="lobby-jev-provider" aria-label="Provider">
          <option value="typesafe">TypeSafe</option><option value="openrouter">OpenRouter</option><option value="vercel">Vercel AI Gateway</option>
         </select>
        </label>
        <label>Driving mode
         <select id="lobby-driving-mode" aria-label="Driving mode">
          <option value="tactical">Tactical</option><option value="raw">Raw controls</option>
          <option value="step-locked">Step-locked raw</option><option value="no-assist">Hybrid without traffic assist</option>
         </select>
        </label>
       </div>
       <label id="lobby-driver-key-label" for="lobby-driver-key">API key</label>
       <div class="web-setup-input-row">
        <input type="password" id="lobby-driver-key" maxlength="512" autocomplete="off" spellcheck="false" aria-describedby="lobby-key-note lobby-key-error">
        <button type="button" id="lobby-key-toggle" aria-pressed="false">Show</button>
       </div>
       <p id="lobby-key-note">Session only · never stored</p>
       <p id="lobby-key-error" class="web-setup-error" role="alert"></p>
      </fieldset>`:''}
     <div class="drive-setup-sections">
      <details class="drive-assists-panel">
       <summary>Driving assists</summary>
       <div class="drive-assist-list">
        ${assistRows('opt')}
        ${embedded?'<div class="drive-pad-badge" id="lobby-pad-badge" hidden></div>':''}
       </div>
      </details>

      <details class="drive-key-reference">
       <summary>Keyboard controls</summary>
       <div class="drive-controls-strip">
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>W</kbd>/<kbd>↑</kbd></span> Gas</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>S</kbd>/<kbd>↓</kbd></span> Brake</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>A</kbd><kbd>D</kbd></span> Steer</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>Space</kbd>/<kbd>F</kbd></span> DRS</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>Shift</kbd></span> ERS Boost</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>G</kbd></span> Switch Driver</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>C</kbd></span> Camera</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>B</kbd></span> Rear View</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>P</kbd></span> Pit / Stay Out</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>T</kbd></span> Next Tyres</span>
        <span class="drive-shortcut"><span class="drive-keycaps"><kbd>Esc</kbd></span> Menu</span>
       </div>
      </details>
     </div>
     </section>

     ${webSetup?`<section class="drive-setup-sections" data-setup-panel hidden>
      <h2 tabindex="-1">Ready to race</h2>
      <div id="grid-briefing"></div>
      <div id="drive-share-panel" hidden>
       <button type="button" id="drive-share-action" aria-controls="drive-share-links" aria-expanded="false">Add Multiplayer · Share race</button>
       <div id="drive-share-links" hidden></div>
      </div>
      ${joinInvitationDisclosure}
     </section>`:''}
    </div>
    ${embedded?'':'</div>'}
    ${embedded&&options.engineerPrompt?engineerHelp():''}
    <div class="drive-cta-row${embedded?' engineer-start-actions':''}">
     ${webSetup?'<button type="button" class="drive-secondary-btn" data-setup-back hidden>Back</button><button type="button" class="drive-primary-btn" data-setup-next>Next</button><button type="button" class="drive-secondary-btn" id="drive-quick-start" title="Jump straight to the starting lights">Quick race</button>':''}
     <button type="button" class="drive-primary-btn" id="drive-start-btn" ${webSetup?'data-setup-finish hidden ':''}disabled>Connecting to room…</button>
     ${embedded&&options.engineerPrompt?'<button type="button" id="drive-start-without-engineer" class="engineer-start-skip" hidden disabled>Start without engineer</button>':''}
     <button type="button" class="drive-chip-btn" id="drive-audio-btn" title="Toggle sound (V)" aria-pressed="false">Sound <b id="drive-audio-label">off</b></button>
     <button type="button" class="drive-chip-btn" id="drive-music-btn">Music</button>
    </div>
   </div>
  </div>

  <p id="drive-action-status" role="status" hidden></p>
  <!-- LIVE MENU -->
  <dialog class="drive-overlay" id="drive-pause" aria-labelledby="drive-menu-title">
   <div class="drive-card">
    <div class="drive-card-head">
     <div>
      <h2 id="drive-menu-title">Cockpit menu</h2><p>Race stays live.</p>
     </div>
     <button type="button" class="drive-exit-link" id="pause-close-btn">Close menu</button>
    </div>

    ${embedded?'':`<div class="drive-group">
     <div class="drive-group-label">Driver</div>
     ${driverSwitcher}
    </div>
    <div class="drive-menu-controls">${lineButton}${pitWallButton}</div>`}

    ${engineerControls?`<div class="drive-group">
     <div class="drive-group-label">Engineer</div>
     <div class="drive-seg" id="pause-eng-seg" role="group" aria-label="Engineer">
      <button type="button" data-emode="mock">Automatic</button>
      <button type="button" data-emode="joined">Joined engineer</button>
     </div>
     <div class="drive-eng-box" id="pause-eng-box" hidden>
      <div class="drive-eng-status" id="pause-eng-status">Waiting for engineer</div>
      <div class="drive-eng-actions">
       <a class="drive-secondary-btn small" data-room-view="engineer" href="${roomLink('engineer')}" target="_blank">Open Pit Wall ↗</a>
       <button type="button" class="drive-secondary-btn small" id="pause-copy-eng" aria-label="Copy engineer link">Copy link</button>
      </div>
     </div>
    </div>`:''}

    <details class="drive-assists-panel drive-feel-panel" id="pause-assists" open>
     <summary>Driving help &amp; assists</summary>
     <div class="drive-assist-list">
      ${assistRows('live')}
     </div>
    </details>
    <details class="drive-assists-panel drive-feel-panel">
     <summary>Feel, Difficulty &amp; Accessibility</summary>
     <div class="drive-assist-list">
      <div class="drive-assist-row">
       <label for="opt-motion-range">Camera Motion &amp; Shake <b id="opt-motion-val">${Math.round(feelPrefs.motionIntensity * 100)}%</b></label>
       <input type="range" id="opt-motion-range" min="0" max="100" step="5" value="${Math.round(feelPrefs.motionIntensity * 100)}">
      </div>
      ${room.local?`<div class="drive-assist-row">
       <span id="opt-diff-label">AI Difficulty</span>
       <div class="drive-seg" id="opt-diff" role="group" aria-labelledby="opt-diff-label">
        <button type="button" data-val="rookie"${feelPrefs.difficulty==='rookie'?' class="selected"':''}>Rookie</button>
        <button type="button" data-val="pro"${feelPrefs.difficulty==='pro'?' class="selected"':''}>Pro</button>
        <button type="button" data-val="legend"${feelPrefs.difficulty==='legend'?' class="selected"':''}>Legend</button>
       </div>
      </div>
      <div class="drive-assist-row">
       <label><input type="checkbox" id="opt-close-racing"${feelPrefs.closeRacing?' checked':''}> Close Racing Pacing</label>
      </div>`:''}
      <div class="drive-assist-row drive-toggle-checks">
       <label><input type="checkbox" id="opt-ers-toggle"${feelPrefs.ersToggle?' checked':''}> ERS Boost: Toggle</label>
       <label><input type="checkbox" id="opt-rear-toggle"${feelPrefs.rearViewToggle?' checked':''}> Rear View: Toggle</label>
       <label><input type="checkbox" id="opt-touch-autogas"${feelPrefs.touchAutoGas?' checked':''}> Touch Auto-Gas</label>
      </div>
      <details class="drive-remap-panel">
       <summary>Remap keyboard controls</summary>
       <div class="drive-remap-grid" id="drive-remap-grid"></div>
       <button type="button" class="drive-secondary-btn small" id="drive-remap-reset">Reset defaults</button>
      </details>
     </div>
    </details>

    <div class="drive-cta-row">
     ${room.local?'<button type="button" class="drive-primary-btn" id="pause-quick-restart-btn">Quick restart <kbd>R</kbd></button>':''}
     <button type="button" class="drive-secondary-btn" id="pause-reset-btn">Reset lobby</button>
     <a class="drive-secondary-btn" data-room-view="spectator" href="${roomLink('spectator')}" target="_blank">World Feed ↗</a>
    </div>
    <p id="drive-menu-status" class="drive-modal-status" role="status" hidden></p>
   </div>
  </dialog>

  <!-- RESULTS OVERLAY -->
  <dialog class="drive-overlay" id="drive-results" aria-labelledby="res-title">
   <div class="drive-card">
    <div class="drive-card-head">
     <div>
      <h2 id="res-title">Race results</h2>
     </div>
     <button type="button" class="drive-exit-link" id="res-close">Close results</button>
    </div>
    <div class="drive-summary-stats">
     <div class="drive-stat-box"><small>Finish</small><b id="res-pos">P1</b></div>
     <div class="drive-stat-box"><small>Best lap</small><b id="res-best">—:—.———</b></div>
     <div class="drive-stat-box"><small>Stops</small><b id="res-stops">0</b></div>
     <div class="drive-stat-box"><small>Penalties</small><b id="res-pen">0s</b></div>
    </div>
    <p class="drive-res-breakdown" id="res-breakdown" hidden></p>
    <div class="drive-classification" tabindex="0" role="region" aria-label="Race classification"><table class="drive-results-table">
     <thead><tr><th>POS</th><th>DRIVER <span id="res-classification-count" aria-hidden="true"></span></th><th>TYRE</th><th>TIME / STATUS</th></tr></thead>
     <tbody id="res-tbody"></tbody>
    </table></div>
    <div class="drive-cta-row">
     <button type="button" class="drive-primary-btn" id="res-again-btn">Race again</button>
     <button type="button" class="drive-secondary-btn" id="res-replay-btn">Instant replay</button>
     <a class="drive-secondary-btn" data-room-view="spectator" href="${roomLink('spectator')}" target="_blank">World Feed ↗</a>
    </div>
    <p id="drive-results-status" class="drive-modal-status" role="status" hidden></p>
   </div>
  </dialog>
 </div>${teamRadio}${embedded || room.live ? '<section id="race-event-log" class="race-event-log" aria-labelledby="event-log-title"></section>' : ''}`;

 const elements=new Map(Array.from(app.querySelectorAll<HTMLElement>('[id]'),node=>[node.id,node]));
 const el=(id:string)=>elements.get(id)!;
 const eventLog = embedded || room.live ? mountEventLog(el('race-event-log'), conn) : null;
 const audio = createDriveAudio();
 const radio = radioOverlay(el('drive-radio-banner'), el('radio-announcement'), audio.speakRadio);
 const audioButton = el('drive-audio-btn');
 const musicButton = el('drive-music-btn') as HTMLButtonElement;
 const unbindMusic = bindMusicToggle(musicButton, audio.setMusic);
 const lobbyActions = audioButton.parentElement!;
 const driverRadio = room.live ? mountDriverRadio(el('drive-team-radio'), seat, () => conn, {sendDriverQuestion: options.sendDriverQuestion}) : null;
 const viewport = el('drive-viewport');
 const pitTiming=mountPitTiming(el('drive-root'));
 const serviceDock=el('drive-radio-stack');
 const replay=replayControls(el('drive-root'),el('drive-live-exit'),angle=>{replayCamera=angle;},requestReplay);
 const hudEl = el('drive-hud');
 const spotter=el('drive-spotter'),spotLeft=el('spot-left'),spotRight=el('spot-right'),spotBrake=el('spot-brake');
 const loadingEl = el('drive-loading');
 const loadingText=el('drive-loading-text');
 const loadingHome=el('drive-loading-home');
 const lobbyEl = el('drive-lobby');
 const briefing=webSetup&&import.meta.env.MCP_APP!=='true'?
  gridBriefing(lobbyEl,seat,tyre=>conn.send({type:'grid-tyre',tyre})):undefined;
 const setupSteps = webSetup ? bindSetupSteps(lobbyEl,lobbyEl.querySelector<HTMLElement>('.drive-setup-fields')!) : undefined;
 const fullscreenButton = el('drive-setup-fullscreen');
 if(fullscreenButton){
  const syncFullscreen=()=>{fullscreenButton.textContent=document.fullscreenElement?'Exit fullscreen':'Fullscreen';};
  document.addEventListener('fullscreenchange',syncFullscreen,{signal:lifetime.signal});
  fullscreenButton.onclick=async()=>{
   try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
   }catch{reportAction('Fullscreen is unavailable.');}
  };
  syncFullscreen();
 }
 const pauseEl=el('drive-pause') as HTMLDialogElement;
 const resultsEl=el('drive-results') as HTMLDialogElement;
 const resultsOpen=el('drive-results-open');
 let resultsDismissed=false;
 const lightsEl = el('drive-lights');
 const lightPods = Array.from(lightsEl.querySelectorAll<HTMLElement>('.drive-light-pod'));
 const revArc=el('drive-rev-arc');
 let previousRev=-1;
 let previousLit=0;
 const compactHud=matchMedia('(max-width: 700px)');
 const shiftLeds = Array.from(el('drive-shift-leds').querySelectorAll<HTMLElement>('i'));
 const sectorChips = Array.from(el('drive-sectors').querySelectorAll<HTMLElement>('i'));
 const tcam = mountTcamTelemetry(viewport);
 let latestGamepadName: string | null = null;
 let haloVisible = true;
 const controlCallbacks: DriveActionCallbacks = {
  onCamera: () => cycleCamera(),
  onMenu: () => setMenu(!menuOpen),
  onMfdCycle: () => {
   mfdTab = mfdTab === "car" ? "pit" : mfdTab === "pit" ? "room" : "car";
   syncMfdTabs();
  },
  onBoxToggle: () => togglePitBox(),
  onCompoundCycle: () => {
   if (menuOpen) return;
   // Rain tyres are one key press away only when it rains. The PIT page always has them.
   const control = conn.state?.race.control;
   const wet = Boolean(control && (control.wetness > .05 || control.rain !== 'dry'));
   const idx = COMPOUNDS.indexOf(nextCompound);
   const next = [...COMPOUNDS.slice(idx + 1), ...COMPOUNDS.slice(0, idx)].find((c) => hasTyres(c) && (wet || !['intermediate', 'wet'].includes(c)));
   if (next) pickTyre(next);
  },
  onErsMode: (dir) => {
   const cur = localErsMode ?? conn.state?.race.cars[seat].instruction.ers ?? "balanced";
   const idx = (ERS_CYCLE.indexOf(cur) + dir + ERS_CYCLE.length) % ERS_CYCLE.length;
   localErsMode = ERS_CYCLE[idx];
   audio.playTone('ui-click');
   showAlert(`ERS: ${localErsMode.toUpperCase()}`, "info", 1400);
  },
  onBrakeBias: changeBias,
  onHaloToggle: () => { haloVisible = !haloVisible; audio.playTone('ui-click'); },
  onRacingLineToggle: () => cycleRacingLine(),
  onAudioToggle: () => toggleAudio(),
  onFlashback: () => triggerLocalFlashback(),
  onQuickRestart: () => triggerQuickRestart(),
 };
 const controls = createDriveControls(controlCallbacks, {
  bindings: feelPrefs.bindings,
  ersToggle: feelPrefs.ersToggle,
  rearViewToggle: feelPrefs.rearViewToggle,
  touchAutoGas: feelPrefs.touchAutoGas,
 });

 let sceneFailed=false;
 const hidden=()=>embedded&&(document.hidden||document.documentElement.dataset.mcpHidden==='true');
 function makeScene(){
  try{
   const view=createScene(viewport,track,quality);
   view.setMode(resolveSceneCamera());view.setRacingLine(replay.active?'off':assists.line,seat);
   return view;
  }catch(error){
   sceneFailed=true;
   viewport.querySelector(':scope > canvas[aria-label]')?.remove();
   console.warn('Could not initialize the cockpit view',error);
  }
 }
 let scene=currentCircuit&&!hidden()?makeScene():undefined;
 let presentedScene:typeof scene,hiddenCar:Team|null=null;

 function rebuildMinimap() {
  const {LENGTH, pointAt} = track;
  const pts = Array.from({length: Math.ceil(LENGTH / 25)}, (_, i) => pointAt(i * 25));
  el('dm-track').setAttribute('d', pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.z.toFixed(1)}`).join(' ') + 'Z');
  const xs = pts.map((p) => p.x);
  const zs = pts.map((p) => p.z);
  const pad = 160;
  el('drive-map-svg').setAttribute(
   'viewBox',
   `${Math.min(...xs) - pad} ${Math.min(...zs) - pad} ${Math.max(...xs) - Math.min(...xs) + pad * 2} ${Math.max(...zs) - Math.min(...zs) + pad * 2}`,
  );
  moveMapDot(el('dm-pit'),pointAt(track.PIT_ENTRY));
  el('dm-rival').setAttribute('fill',timingColour(playerEntry(seat==='a'?'b':'a')));
  const fieldG = el('dm-field');
  fieldG.innerHTML = '';
  for (let i = 0; i < opponents.length; i++) {
   const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
   dot.setAttribute('r', '36');
   dot.setAttribute('fill', timingColour(opponents[i]));
   fieldG.append(dot);
  }
 }
 if(currentCircuit)rebuildMinimap();

 function showAlert(text: string, tone: typeof alertTone = 'info', durationMs = 3400) {
  alertText = text;
  alertTone = tone;
  alertUntil = performance.now() + durationMs;
  const node = el('drive-alert');
  node.textContent = text;
  node.dataset.tone = tone;
  node.hidden = false;
 }

 function currentDriverMode(s?: RaceState | null): DriverControlMode {
  return s?.driverMode?.[seat] ?? 'human';
 }
 function currentEngineerMode(s?: RaceState | null): EngineerControlMode {
  return s?.engineerMode?.[seat] ?? 'mock';
 }
 function setDriverMode(mode: DriverControlMode) {
  conn.send({type: 'driver-mode', mode});
  const label = mode === 'human' ? 'YOU ARE DRIVING' : mode === 'jev' ? 'JEV TAKING CONTROL' : 'AUTOPILOT ENGAGED';
  showAlert(label, mode === 'human' ? 'green' : mode === 'jev' ? 'red' : 'info', 2500);
 }
 const roomLinks=app.querySelectorAll<HTMLAnchorElement>('[data-room-view]');
 const targetView=(link:HTMLAnchorElement)=>link.dataset.roomView as Parameters<typeof roomURL>[1];
 function syncRoomLinks() {
  for(const link of roomLinks)link.href=roomLink(targetView(link));
 }
 const feedbackNodes=['drive-action-status','drive-menu-status','drive-results-status'].map(el);
 const feedbackNode=()=>feedbackNodes[pauseEl.open?1:resultsEl.open?2:0];
 let feedbackTimer:ReturnType<typeof setTimeout>|undefined;
 function reportAction(message:string,hold=false){
  if(disposed)return;
  clearTimeout(feedbackTimer);
  for(const node of feedbackNodes)node.hidden=true;
  const feedback=feedbackNode();
  feedback.textContent=message;
  feedback.hidden=false;
  if(!hold)feedbackTimer=setTimeout(()=>{feedback.hidden=true;},4500);
 }
 async function ensureOnlineRoom({joinedEngineer=false,multiplayer=false,configureDriver=false}={}): Promise<HostedRoom> {
  if (!room.local && (!multiplayer || room.links?.b)) return room;
  promoteForEngineer||=joinedEngineer;
  if (promotingRoom) return promotingRoom;
  const settings = conn.state?.race ?? room.local;
  if(!settings)throw new Error('Race settings are unavailable.');
  promotingRoom = (async () => {
   reportAction('Opening a new online race on this circuit…',true);
   const flags:Record<string,string>={drive:'',circuit:settings.circuit,laps:String(settings.laps)};
   if(multiplayer)flags.multiplayer='';
   const links=await createWebRoom(origin,flags,lifetime.signal);
   if(disposed)throw new Error('Drive view closed');
   const ownerUrl=httpLink(links.owner,origin);
   if(!ownerUrl)throw new Error('Invalid online race link');
   const desiredDriver=configureDriver?undefined:currentDriverMode(conn.state);
   const desiredEngineer=promoteForEngineer?'joined':currentEngineerMode(conn.state);
   const phase=conn.state?.race.phase;
   const wasActive=phase==='lights'||phase==='racing';
   const token = new URLSearchParams(ownerUrl.hash.slice(1)).get('token') ?? '';
   ownerUrl.searchParams.set('drive', '');
   ownerUrl.searchParams.set('team', seat);
   if(engineerControls)ownerUrl.searchParams.set('engineer', desiredEngineer);
   history.replaceState(null, '', ownerUrl.pathname + ownerUrl.search + ownerUrl.hash);
   room = {room: links.room, token, links, origin};
   promotedPending = {driverMode: desiredDriver, engineerMode: desiredEngineer, start: wasActive,
    gridTyre:conn.state?.race.cars[seat].compoundsUsed?.[0]};
   radio.show(undefined);
   startCommand.reset();resetCommand.reset();replayCommand.reset();
   lastEventId = 0;
   prevPhase = undefined;
   const oldConn = conn;
   const nextConn = connect(seat, room, {
    role: 'driver',
    shouldDecide: (s) => !s.aiControlStyle?.[seat] && (s.driverMode?.[seat] ?? 'jev') === 'jev',
   });
   attachConnection(nextConn);
   conn = nextConn;
   oldConn.close();
   syncRoomLinks();
   reportAction('Online race opened.');
   return room;
  })().finally(() => { promotingRoom=null;promoteForEngineer=false; });
  return promotingRoom;
 }

 function setEngineerMode(mode: EngineerControlMode) {
  if (mode === 'joined' && room.local) {
   void ensureOnlineRoom({joinedEngineer:true}).catch(() => reportAction('Could not open an online race. Try again.'));
   return;
  }
  conn.send({type: 'engineer-mode', mode});
  showAlert(mode === 'joined' ? 'Joined engineer' : 'Automatic engineer', 'info', 2500);
 }

 let copyingEngineerLink=false;
 async function copyEngineerLink(btn: HTMLButtonElement) {
  if(copyingEngineerLink||disposed)return;
  copyingEngineerLink=true;btn.disabled=true;
  const label=btn.textContent;
  btn.textContent=room.local?'Opening online race…':'Copying link…';
  let restoreFocus=false;
  try {
   if(room.local)await ensureOnlineRoom({joinedEngineer:true});
   if(disposed)return;
   const field=document.createElement('input');
   field.readOnly=true;field.value=roomLink('engineer');field.className='drive-copy-field';
   field.setAttribute('aria-label','Strategy Engineer Pit Wall link');
   reportAction('Pit Wall link',true);
   const feedback=feedbackNode();feedback.append(field);
   const copied=await copyInvitation(field);
   if(disposed||!feedback.contains(field))return;
   if(copied){
    restoreFocus=document.activeElement===field;
    reportAction('Pit Wall link copied.');
   }else if(feedback.firstChild)feedback.firstChild.textContent='Link selected. Press Ctrl+C or Command+C.';
  } catch {
   reportAction('Could not open an online race. Try again.');
  }finally{
   btn.textContent=label;btn.disabled=false;copyingEngineerLink=false;
   if(restoreFocus&&!disposed)btn.focus({preventScroll:true});
  }
 }

 function setChoice(button: HTMLButtonElement, selected: boolean, activeClass = 'selected') {
  button.classList.toggle(activeClass, selected);
  button.setAttribute('aria-pressed', String(selected));
 }
 function bindSeg(containerId: string, onPick: (val: string) => void, selectOnClick = true) {
  const container = el(containerId);
  const buttons = container.querySelectorAll('button');
  buttons.forEach((b) => setChoice(b, b.classList.contains('selected')));
  container.addEventListener('click', (ev) => {
   const btn = (ev.target as HTMLElement).closest('button');
   if (!btn) return;
   const val = btn.dataset.val ?? btn.dataset.dmode ?? btn.dataset.emode ?? btn.dataset.circuit;
   if (!val) return;
   if (selectOnClick) buttons.forEach((b) => setChoice(b, b === btn));
   onPick(val);
  });
 }

 // Driver mode switchers
 el('drive-mode-switcher').addEventListener('click', (ev) => {
  const btn = (ev.target as HTMLElement).closest('button');
  const mode = btn?.dataset.dmode as DriverControlMode | undefined;
  if (mode){selectedAiDriver=undefined;setDriverMode(mode);}
 });
 bindSeg('lobby-driver-seg', (val) => {
  const driver=val as DriverControlMode;
  if(webSetup){
   const next=isAiDriver(driver)?driver:undefined;
   if(selectedAiDriver!==next)clearLobbyKey();
   selectedAiDriver=next;
   syncLobbyDriver(driver);
   if(next)(next==='jev'?providerSelect:controlSelect)?.scrollIntoView({block:'nearest'});
   if(next)return;
  }
  setDriverMode(driver);
 });

 // Engineer mode switchers (Lobby, Pause, Topbar, MFD)
 if(engineerControls){
  bindSeg('lobby-eng-seg', (val) => setEngineerMode(val as EngineerControlMode), false);
  bindSeg('pause-eng-seg', (val) => setEngineerMode(val as EngineerControlMode), false);
  el('lobby-copy-eng').onclick = () => void copyEngineerLink(el('lobby-copy-eng') as HTMLButtonElement);
  el('pause-copy-eng').onclick = () => void copyEngineerLink(el('pause-copy-eng') as HTMLButtonElement);
 }
 el('drive-eng-pill').onclick = () => {
  mfdTab = 'room';
  syncMfdTabs();
  if(!embedded)setMenu(false);
 };
 el('mfd-engineer-menu').onclick=()=>setMenu(true);
 let openingRoomLink=false;
 for(const link of roomLinks)link.onclick=event=>{
  const view=targetView(link);
  if(options.openLink){event.preventDefault();options.openLink(link.href);return;}
  if(!room.local||view==='spectator')return;
  event.preventDefault();
  if(openingRoomLink||disposed)return;
  openingRoomLink=true;
  const tab=window.open('about:blank','_blank');
  if(tab)tab.opener=null;
  void ensureOnlineRoom({joinedEngineer:view==='engineer'}).then(()=>{
   if(disposed){tab?.close();return;}
   if(tab)tab.location.replace(roomLink(view));
   else location.assign(roomLink(view));
  }).catch(()=>{
   tab?.close();
   reportAction('Could not open an online race. Try again.');
  }).finally(()=>{openingRoomLink=false;});
 };
 if(options.openLink)for(const link of app.querySelectorAll<HTMLAnchorElement>('[data-app-home]')){
  link.onclick=event=>{event.preventDefault();options.openLink!(link.href);};
 }

 // Circuit switcher (owner)
 for(const icon of el('lobby-circuit-seg').querySelectorAll<SVGSVGElement>('.drive-circuit-outline')){
  const circuit=icon.closest('button')?.dataset.circuit;
  if(isCircuit(circuit))drawCircuit(icon,circuitOutline(getTrack(circuit)));
 }
 bindSeg('lobby-circuit-seg', (val) => {
  if(isCircuit(val)&&!promotingRoom){
   conn.send({type:'circuit',circuit:val});
  }
 });
 if(webSetup)bindSeg('lobby-quality-seg', value=>{
  if(value===quality||(value!=='auto'&&value!=='high'))return;
  quality=value;
  saveGraphicsQuality(quality);
  // The render targets and reflection passes are allocated per scene.
  scene?.dispose();
  scene=undefined;
  presentedScene=undefined;
  sceneFailed=false;
 });

 // Driving assists, in the lobby and in the cockpit menu
 const persistSetup = () => {
  if (!webSetup) return;
  const r = conn.state?.race;
  saveStoredSetup({
   ...loadStoredSetup(),
   circuit: r?.circuit ?? currentCircuit,
   laps: (r?.laps === 3 || r?.laps === 5 || r?.laps === 10 ? r.laps : undefined),
  });
 };
 function syncAssists() {
  const preset = presetOf(assists);
  for (const prefix of ASSIST_PANELS) {
   const values: Record<string, string> = {
    preset: preset ?? '', help: assists.help, gearbox: assists.gearbox, tc: assists.tc, line: assists.line,
    abs: assists.abs ? 'on' : 'off', pit: assists.pitAssist ? 'on' : 'off',
   };
   for (const [name, value] of Object.entries(values)) {
    el(`${prefix}-${name}`).querySelectorAll<HTMLButtonElement>('button').forEach(b => setChoice(b, b.dataset.val === value));
   }
   setTextIfChanged(el(`${prefix}-note`), preset ? PRESET_COPY[preset] : 'Your own mix of settings.');
  }
  el('drive-line-label').textContent = assists.line;
  scene?.setRacingLine(replay.active?'off':assists.line, seat);
 }
 for (const prefix of ASSIST_PANELS) {
  bindSeg(`${prefix}-preset`, (v) => { if (isAssistPreset(v)) changeAssists(ASSIST_PRESETS[v]); }, false);
  bindSeg(`${prefix}-help`, (v) => changeAssists({help: v as DrivingHelp}), false);
  bindSeg(`${prefix}-gearbox`, (v) => changeAssists({gearbox: v as GearboxMode}), false);
  bindSeg(`${prefix}-tc`, (v) => changeAssists({tc: v as TractionControl}), false);
  bindSeg(`${prefix}-abs`, (v) => changeAssists({abs: v === 'on'}), false);
  bindSeg(`${prefix}-line`, (v) => changeAssists({line: v as RacingLineMode}), false);
  bindSeg(`${prefix}-pit`, (v) => changeAssists({pitAssist: v === 'on'}), false);
 }
 const stopAssists = onAssists((next) => {
  // The gear the car is in now, so that a switch to manual does not drop it to first.
  if (next.gearbox === 'manual' && assists.gearbox !== 'manual') manualGear = conn.state?.race.cars[seat]?.gear || 1;
  assists = next;
  syncAssists();
 });
 syncAssists();

 // Feel, Difficulty & Accessibility controls inside Cockpit menu
 const motionRange = el('opt-motion-range') as HTMLInputElement;
 const motionVal = el('opt-motion-val');
 motionRange.oninput = () => {
  const pct = clamp(Number(motionRange.value), 0, 100);
  motionVal.textContent = `${pct}%`;
  feelPrefs.motionIntensity = pct / 100;
  saveFeelPreferences(feelPrefs);
 };
 if (room.local && el('opt-diff')) {
  bindSeg('opt-diff', (val) => {
   feelPrefs.difficulty = val as DriveDifficulty;
   saveFeelPreferences(feelPrefs);
   conn.setLocalDriveOptions?.({difficulty: feelPrefs.difficulty, closeRacing: feelPrefs.closeRacing});
   showAlert(`AI DIFFICULTY · ${val.toUpperCase()}`, 'info', 1400);
  });
  const closeBox = el('opt-close-racing') as HTMLInputElement;
  closeBox.onchange = () => {
   feelPrefs.closeRacing = closeBox.checked;
   saveFeelPreferences(feelPrefs);
   conn.setLocalDriveOptions?.({difficulty: feelPrefs.difficulty, closeRacing: feelPrefs.closeRacing});
  };
 }
 const ersToggleBox = el('opt-ers-toggle') as HTMLInputElement;
 ersToggleBox.onchange = () => {
  feelPrefs.ersToggle = ersToggleBox.checked;
  saveFeelPreferences(feelPrefs);
  controls.setOptions({ersToggle: feelPrefs.ersToggle});
 };
 const rearToggleBox = el('opt-rear-toggle') as HTMLInputElement;
 rearToggleBox.onchange = () => {
  feelPrefs.rearViewToggle = rearToggleBox.checked;
  saveFeelPreferences(feelPrefs);
  controls.setOptions({rearViewToggle: feelPrefs.rearViewToggle});
 };
 const touchAutoBox = el('opt-touch-autogas') as HTMLInputElement;
 touchAutoBox.onchange = () => {
  feelPrefs.touchAutoGas = touchAutoBox.checked;
  saveFeelPreferences(feelPrefs);
  controls.setOptions({touchAutoGas: feelPrefs.touchAutoGas});
 };

 // Remap keyboard controls
 const remapGrid = el('drive-remap-grid');
 let activeBindAction: RemappableAction | null = null;
 const renderRemapGrid = () => {
  remapGrid.innerHTML = (Object.keys(DEFAULT_KEY_BINDINGS) as RemappableAction[]).map(action =>
   `<div class="drive-remap-row"><span>${ACTION_LABELS[action]}</span><button type="button" data-bind-action="${action}" class="${activeBindAction === action ? 'capturing' : ''}">${activeBindAction === action ? 'Press key…' : formatKeyCode(feelPrefs.bindings[action])}</button></div>`
  ).join('');
 };
 renderRemapGrid();
 remapGrid.addEventListener('click', (ev) => {
  const btn = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-bind-action]');
  if (!btn) return;
  activeBindAction = btn.dataset.bindAction as RemappableAction;
  controls.setCapturingBind(true);
  renderRemapGrid();
 });
 window.addEventListener('keydown', (ev) => {
  if (!activeBindAction) return;
  ev.preventDefault();
  ev.stopPropagation();
  if (ev.code !== 'Escape') {
   feelPrefs.bindings[activeBindAction] = ev.code;
   saveFeelPreferences(feelPrefs);
   controls.setOptions({bindings: feelPrefs.bindings});
   audio.playTone('ui-click');
  }
  activeBindAction = null;
  controls.setCapturingBind(false);
  renderRemapGrid();
 }, {capture: true, signal: lifetime.signal});
 el('drive-remap-reset').onclick = () => {
  feelPrefs.bindings = {...DEFAULT_KEY_BINDINGS};
  saveFeelPreferences(feelPrefs);
  controls.setOptions({bindings: feelPrefs.bindings});
  activeBindAction = null;
  controls.setCapturingBind(false);
  renderRemapGrid();
  audio.playTone('ui-click');
 };

 // Start / Pause / Reset / Replay
 const startBtn=el('drive-start-btn') as HTMLButtonElement;
 const skipEngineer=lobbyEl.querySelector<HTMLButtonElement>('#drive-start-without-engineer');
 const updateEngineerHelp=bindEngineerHelp(lobbyEl);
 const keyInput=el('lobby-driver-key') as HTMLInputElement | undefined;
 const providerSelect=el('lobby-jev-provider') as HTMLSelectElement | undefined;
 const controlSelect=el('lobby-driving-mode') as HTMLSelectElement | undefined;
 function setLobbyKeyError(message:string){
  el('lobby-key-error').textContent=message;
  keyInput?.setAttribute('aria-invalid',String(Boolean(message)));
  if(message){setupSteps?.show(1,false);keyInput?.focus();}
 }
 function showLobbyKey(visible:boolean){
  if(!keyInput)return;
  keyInput.type=visible?'text':'password';
  el('lobby-key-toggle').textContent=visible?'Hide':'Show';
  el('lobby-key-toggle').setAttribute('aria-pressed',String(visible));
 }
 function clearLobbyKey(){
  if(!keyInput)return;
  keyInput.value='';
  showLobbyKey(false);
  setLobbyKeyError('');
 }
 function syncLobbyDriver(driver:DriverControlMode){
  el('lobby-driver-seg').querySelectorAll<HTMLButtonElement>('button').forEach(button=>setChoice(button,button.dataset.dmode===driver));
  if(!webSetup)return;
  for(const panel of lobbyEl.querySelectorAll<HTMLElement>('.drive-assists-panel,.drive-key-reference'))panel.hidden=driver!=='human';
  const panel=el('lobby-driver-key-panel') as HTMLFieldSetElement;
  panel.hidden=!selectedAiDriver;
  if(!selectedAiDriver||!keyInput||!providerSelect)return;
  const provider=isJevProvider(providerSelect.value)?providerSelect.value:'typesafe';
  const luna=selectedAiDriver==='luna';
  el('lobby-jev-provider-label').hidden=luna;
  const copy=luna?{label:'OpenAI API key',placeholder:'Paste OpenAI API key (sk-...)'}:JEV_PROVIDER_COPY[provider];
  el('lobby-driver-key-label').textContent=copy.label;
  keyInput.placeholder=copy.placeholder;
 }
 const shareButton=el('drive-share-action') as HTMLButtonElement | undefined;
 const invitePanel=el('drive-share-links');
 function hideInvitations(){
  if(!shareButton)return;
  invitePanel.hidden=true;
  shareButton.setAttribute('aria-expanded','false');
 }
 if(webSetup&&keyInput&&providerSelect&&shareButton){
  const provider=providerSelect;
  const input=keyInput;
  input.oninput=()=>{
   setLobbyKeyError('');
   if(selectedAiDriver!=='jev')return;
   const trimmed=input.value.trim();
   if(trimmed.startsWith('sk-or-'))provider.value='openrouter';
   else if(trimmed.startsWith('vck_'))provider.value='vercel';
   syncLobbyDriver('jev');
  };
  provider.onchange=()=>{clearLobbyKey();syncLobbyDriver('jev');};
  el('lobby-key-toggle').onclick=()=>showLobbyKey(input.type==='password');
  bindSeg('lobby-laps-seg', val=>{
   const laps=Number(val);
   if(laps===3||laps===5||laps===10){
    conn.send({type:'laps',laps});
   }
  },false);
  bindJoinInvitation(lobbyEl,origin,true);
  shareButton.onclick=async()=>{
   const race=conn.state?.race;
   if(shareButton.disabled||promotingRoom||configuringDriver||race?.phase!=='lobby')return;
   if(!invitePanel.hidden){
    hideInvitations();
    return;
   }
   shareButton.disabled=true;sharingRace=true;
   try{
    const {links}=await ensureOnlineRoom({multiplayer:true});
    if(disposed||!links?.b)return;
    renderInvitations(invitePanel,links,origin,[seat==='a'?'b':'a'],'drive');
    invitePanel.hidden=false;
    shareButton.setAttribute('aria-expanded','true');
    shareButton.textContent='Share race';
   }catch{
    reportAction('Could not open an online race. Try again.');
   }finally{
    shareButton.disabled=false;sharingRace=false;
   }
  };
 }

 const enableAudioOnGesture = () => {
  if (!audio.isEnabled() && readAudioPreference('jev-sound') !== '0') {
   setAudioEnabled(true, false);
  }
 };
 const sendStart=(withoutEngineer?:boolean)=>{
  enableAudioOnGesture();
  persistSetup();
  return startCommand.run(()=>options.onStart?options.onStart(withoutEngineer):conn.send({type:'start'}));
 };
 const quickStartBtn = el('drive-quick-start') as HTMLButtonElement | undefined;
 if (quickStartBtn) {
  quickStartBtn.onclick = () => {
   if (startBtn.disabled || disposed || promotingRoom || configuringDriver || sharingRace || conn.state?.race.phase !== 'lobby' || conn.status !== 'CONNECTED') return;
   if (sendStart()) {
    startBtn.disabled = true;
    quickStartBtn.disabled = true;
    startBtn.textContent = 'Starting race…';
   }
  };
 }
 function startWhenAiReady(state:RaceState){
  if(!pendingAiStart||!conn.team||conn.status!=='CONNECTED'||state.race.phase!=='lobby'||
    !state.connected.a||!state.connected.b||state.driverMode?.[seat]!==pendingAiStart.engine||
    state.aiControlStyle?.[seat]!==pendingAiStart.controlStyle)return;
  pendingAiStart=null;
  sendStart();
 }
 startBtn.onclick = async () => {
  const state=conn.state;
  if(startBtn.disabled||disposed||promotingRoom||configuringDriver||sharingRace||state?.race.phase!=='lobby'||conn.status!=='CONNECTED')return;
  const driver=selectedAiDriver;
  if(driver&&keyInput&&providerSelect&&controlSelect){
   const apiKey=keyInput.value.trim();
   if(!apiKey){setLobbyKeyError('Enter an API key to use this driver.');return;}
   const settings={
    team:seat,engine:driver,apiKey,
    provider:driver==='jev'&&isJevProvider(providerSelect.value)?providerSelect.value:undefined,
    controlStyle:isAiControlStyle(controlSelect.value)?controlSelect.value:'tactical' as const,
   };
   configuringDriver=true;
   startBtn.disabled=true;
   try{
    const online=await ensureOnlineRoom({configureDriver:true});
    await submitDriverKey(origin,online.room,online.token,settings,lifetime.signal);
    if(disposed)return;
    clearLobbyKey();
    pendingAiStart={engine:driver,controlStyle:settings.controlStyle,expires:performance.now()+12_000};
    if(conn.state)startWhenAiReady(conn.state);
   }catch(error){
    if(!disposed)setLobbyKeyError(error instanceof Error?error.message:'Could not configure driver API key.');
   }finally{configuringDriver=false;}
   return;
  }
  if(sendStart()){startBtn.disabled=true;startBtn.textContent='Starting race…';}
 };
 if(skipEngineer)skipEngineer.onclick=()=>{
  if(skipEngineer.disabled||disposed||conn.state?.race.phase!=='lobby'||conn.status!=='CONNECTED')return;
  if(sendStart(true)){
   startBtn.disabled=true;
   skipEngineer.disabled=true;
   skipEngineer.textContent='Starting race…';
  }
 };
 function setMenu(open:boolean){
  if(open&&(!conn.state||['lobby','finished'].includes(conn.state.race.phase)))return;
  menuOpen=open;
  el('drive-menu-btn').setAttribute('aria-expanded',String(open));
  if(open&&!pauseEl.open)pauseEl.showModal();
  else if(!open&&pauseEl.open)pauseEl.close();
 }
 el('drive-menu-btn').onclick=()=>setMenu(!menuOpen);
 el('pause-close-btn').onclick=()=>setMenu(false);
 pauseEl.oncancel=event=>{event.preventDefault();setMenu(false);};
 const canReset=()=>conn.canReset&&!conn.state?.live&&conn.status==='CONNECTED';
 function resetRace(){
  if(resetCommand.pending||disposed)return;
  if(!canReset()){reportAction('Only the race owner can reset this race.');return;}
  if(menuOpen)setMenu(false);
  closeReplay();
  if(resetCommand.run(()=>conn.send({type:'reset'})))reportAction('Resetting race…',true);
 }
 function triggerLocalFlashback() {
  if (!room.local || embedded || menuOpen || replay.active) return;
  if (!conn.flashback) return;
  if (conn.flashback()) {
   pbTracker.invalidate();
   audio.playFlashback();
   controls.haptic('drs', 0.9);
   showAlert('FLASHBACK · -4.0s REWIND', 'purple', 2200);
  } else {
   audio.playTone('deny');
  }
 }
 function triggerQuickRestart() {
  if (!room.local || !conn.quickRestart || disposed || conn.state?.race.phase === 'lobby') return;
  enableAudioOnGesture();
  if (menuOpen) setMenu(false);
  if (resultsEl.open) resultsEl.close();
  closeReplay();
  resultsDismissed = false;
  resultsRendered = false;
  finishDetectedAt = 0;
  lastRaceNewPb = false;
  lastRacePbImprovement = 0;
  startGridPlace = 0;
  lastSeenImpactTime = -1;
  pitCueKey = '';
  pitCueUntil = 0;
  pitCueForced = false;
  playerPitActionAt = 0;
  radio.show(undefined);
  conn.quickRestart();
  showAlert('QUICK RESTART · LIGHTS', 'info', 1800);
 }
 if (el('drive-flashback-btn')) {
  el('drive-flashback-btn').onclick = () => { triggerLocalFlashback(); el('drive-flashback-btn').blur(); };
 }
 if (el('pause-quick-restart-btn')) {
  el('pause-quick-restart-btn').onclick = () => triggerQuickRestart();
 }
 el('pause-reset-btn').onclick=resetRace;
 el('res-again-btn').onclick=()=>{
  if(room.local&&conn.quickRestart){triggerQuickRestart();return;}
  if(canReset()){resetRace();return;}
  if(embedded){reportAction('Open a new race from the race menu.');return;}
  const state=conn.state;
  if(!state)return;
  const flags:Record<string,string>={drive:'',circuit:state.race.circuit,laps:String(state.race.laps)};
  if(!room.local)flags[state.solo?'online':'multiplayer']='';
  flags.driver=currentDriverMode(state);
  if(engineerControls)flags.engineer=currentEngineerMode(state);
  location.assign(webURL(origin,flags));
 };
 const resultsReplay=el('res-replay-btn') as HTMLButtonElement;
 function requestReplay(clip:ReplayClip){
  if(disposed||!conn.state?.replayAvailable||conn.state.race.phase!=='finished')return false;
  const sent=replayCommand.run(()=>{requestedClip=clip;conn.send({type:'replay',clip});});
  if(sent)resultsReplay.disabled=true;
  return sent;
 }
 function closeReplay(){
  replayCommand.reset();
  if(!replay.active)return;
  replay.close();
  scene?.setRacingLine(assists.line,seat);
  pitTiming();
 }
 resultsReplay.onclick=()=>{if(!resultsReplay.disabled)requestReplay('highlight');};
 const dismissResults=()=>{resultsDismissed=true;resultsEl.close();resultsOpen.hidden=false;resultsOpen.focus();};
 el('res-close').onclick=dismissResults;
 resultsEl.oncancel=event=>{event.preventDefault();dismissResults();};
 resultsOpen.onclick=()=>{resultsDismissed=false;resultsOpen.hidden=true;resultsEl.showModal();};
 el('drive-live-exit').onclick=()=>{
  closeReplay();
  if(conn.state?.race.phase==='finished'&&!resultsEl.open)resultsEl.showModal();
 };

 // Camera / Racing Line / Audio buttons
 el('drive-cam-btn').onclick = () => cycleCamera();
 el('drive-line-btn').onclick = () => cycleRacingLine();
 function setAudioEnabled(enabled: boolean, persist = true) {
  audio.setEnabled(enabled);
  if (enabled) audio.unlock();
  if (persist) saveAudioPreference('jev-sound', enabled ? '1' : '0');
  audioButton.setAttribute('aria-pressed', String(enabled));
  el('drive-audio-label').textContent = enabled ? 'on' : 'off';
 }
 function toggleAudio() {
  setAudioEnabled(!audio.isEnabled(), true);
 }
 audioButton.onclick = toggleAudio;

 function cycleCamera() {
  if(conn.state?.race.cars[seat].pit==='stopped')keepDrivingView=true;
  cameraKind = CAMERA_CYCLE[(CAMERA_CYCLE.indexOf(cameraKind) + 1) % CAMERA_CYCLE.length];
  el('drive-cam-label').textContent = CAMERA_LABELS[cameraKind];
  audio.playTone('ui-click');
  showAlert(CAMERA_LABELS[cameraKind], 'info', 1400);
 }
 function cycleRacingLine() {
  changeAssists({line: LINE_CYCLE[(LINE_CYCLE.indexOf(assists.line) + 1) % LINE_CYCLE.length]});
  audio.playTone('ui-click');
  showAlert(`Racing line · ${assists.line.toUpperCase()}`, 'info', 1400);
 }

 // MFD Tabs & Pit Controls
 function syncMfdTabs() {
  el('drive-mfd').querySelectorAll<HTMLButtonElement>('.drive-mfd-tabs button').forEach((b) => {
   setChoice(b, b.dataset.mfd === mfdTab, 'active');
  });
  el('mfd-car').hidden = mfdTab !== 'car';
  el('mfd-pit').hidden = mfdTab !== 'pit';
  el('mfd-room').hidden = mfdTab !== 'room';
 }
 el('drive-mfd').querySelectorAll<HTMLButtonElement>('.drive-mfd-tabs button').forEach((btn) => {
  btn.onclick = () => {
   mfdTab = btn.dataset.mfd as typeof mfdTab;
   syncMfdTabs();
  };
 });
 function changeBias(delta:number){
  const prev = brakeBias;
  brakeBias=clamp(brakeBias+delta,50,64);
  (el('mfd-bb-dec') as HTMLButtonElement).disabled=brakeBias<=50;
  (el('mfd-bb-inc') as HTMLButtonElement).disabled=brakeBias>=64;
  setTextIfChanged(el('mfd-bb-val'),`${brakeBias}%`);
  audio.playTone(brakeBias === prev ? 'deny' : 'ui-click');
 }
 el('mfd-bb-dec').onclick=()=>changeBias(-1);
 el('mfd-bb-inc').onclick=()=>changeBias(1);
 el('mfd-compound-picks').addEventListener('click', (ev) => {
  const btn = (ev.target as HTMLElement).closest('button');
  const c = btn?.dataset.c as Compound | undefined;
  if (!c) return;
  pickTyre(c);
 });
 const hasTyres = (c: Compound) => (conn.state?.race.cars[seat].tyreSets?.[c] ?? 1) > 0;
 const pitOrdered = () => Boolean(conn.state && (conn.state.race.cars[seat].instruction.box || conn.state.pitQueue?.[seat]));
 function pickTyre(c: Compound) {
  if (!hasTyres(c)) {
   audio.playTone('deny');
   showAlert(`No ${compoundName(c)} sets left`, 'amber', 1500);
   return;
  }
  nextCompound = c;
  tyrePicked = true;
  if (canRequestPit() && pitOrdered()) {
   pitCueForced = true;
   pitCueKey = '';
   playerPitActionAt = conn.state?.race.time ?? 0;
   conn.send({type: 'pit-call', box: true, tyre: c});
  }
  audio.playTone('ui-click');
  showAlert(`Next tyres: ${compoundName(c)}`, 'info', 1400);
  pitCardAt = 0;
 }

 function togglePitBox() {
  const car = conn.state?.race.cars[seat];
  if(!canRequestPit()||!car||menuOpen){
   if (!menuOpen && conn.state?.race.phase === 'racing') {
    audio.playTone('deny');
    showAlert('Pit call unavailable right now', 'amber', 1400);
   }
   return;
  }
  const box = !pitOrdered();
  if(box&&!hasTyres(nextCompound)){
   audio.playTone('deny');
   showAlert(`No ${compoundName(nextCompound)} sets left`, 'amber', 1500);
   return;
  }
  declinedPitLap = box ? -1 : car.lap;
  pitCueForced = true;
  pitCueKey = '';
  playerPitActionAt = conn.state?.race.time ?? 0;
  conn.send({type: 'pit-call', box, tyre: nextCompound});
  audio.playTone('ui-click');
  showAlert(box?'Pit request sent':'Staying out','info',1800);
 }
 // Space is a driving control, so a clicked button must not keep the focus.
 for (const [id, act] of [['mfd-box-btn', togglePitBox], ['drive-pit-btn', togglePitBox], ['pit-card-box', togglePitBox], ['pit-card-tyre', () => controlCallbacks.onCompoundCycle()]] as const)
  el(id).onclick = () => { act(); el(id).blur(); };
 const pitCardBox = el('drive-pit-card');
 pitCardBox.addEventListener('pointerenter', () => { pitCueHover = true; }, {signal: lifetime.signal});
 pitCardBox.addEventListener('pointerleave', () => { pitCueHover = false; }, {signal: lifetime.signal});
 pitCardBox.addEventListener('focusin', () => { pitCueHover = true; }, {signal: lifetime.signal});
 pitCardBox.addEventListener('focusout', () => { pitCueHover = false; }, {signal: lifetime.signal});

 function updatePitCall(s: RaceState, now: number) {
  const car = s.race.cars[seat], queued = s.pitQueue?.[seat];
  const manual = currentDriverMode(s) === 'human' && !replay.active;
  const liveStrategist = currentEngineerMode(s) === 'joined' || Boolean(s.chatStrategy || s.guestChatStrategy);
  if (s.race.phase !== 'racing') {
   pitCueKey = '';
   pitCueUntil = 0;
   pitCueForced = false;
   playerPitActionAt = 0;
  }
  if (car.instruction.box) nextCompound = car.instruction.tyre;
  else if (queued) nextCompound = queued;
  else if (car.pit !== 'none') tyrePicked = false;
  if (now - pitCardAt >= 250) {
   pitCardAt = now;
   if (!tyrePicked && !pitOrdered() && s.race.phase === 'racing') nextCompound = nextTyre(s.race, seat);
   const card = replay.active ? null : pitCard(s.race, seat, {next: nextCompound, queued, declined: declinedPitLap === car.lap, manual, pitAssist: assists.pitAssist});
   const box = el('drive-pit-card');
   const entryDist = track.wrap(track.PIT_ENTRY - car.distance);
   const approachingPit = car.pit === 'none' && car.distance > 120 && entryDist <= 900;
   const earlySprintLap1 = !liveStrategist && !pitCueForced && card?.state === 'advised' && s.race.laps <= 4 && car.lap === 0 && damageLevel(car.damage) < .22;
   const autoFarOrder = !liveStrategist && !pitCueForced && card?.state !== 'lane' && (!approachingPit || earlySprintLap1);
   if (card && !autoFarOrder) {
    const cueKey = `${card.state}:${card.title}:${approachingPit ? 'near' : 'far'}`;
    if (cueKey !== pitCueKey) {
     pitCueKey = cueKey;
     pitCueUntil = now + (card.state === 'lane' ? 4000 : 5200);
    }
    const visible = car.pit === 'entry' || now < pitCueUntil || pitCueHover;
    box.hidden = !visible;
    if (visible) {
     setAttributeIfChanged(box, 'data-state', card.state);
     setTextIfChanged(el('pit-card-title'), card.title);
     setTextIfChanged(el('pit-card-detail'), card.detail);
     el('pit-card-actions').hidden = !card.action || !canRequestPit();
     setTextIfChanged(el('pit-card-action'), card.action ?? '');
     const odds = pitStrategyOdds(s.race, seat);
     const cardOdds = el('pit-card-odds');
     const mfdOdds = el('mfd-pit-odds');
     if (odds) {
      const parts = [odds.rejoinText, odds.ruleText, odds.warning].filter(Boolean).join(' · ');
      cardOdds.hidden = false;
      setTextIfChanged(cardOdds, parts);
      mfdOdds.hidden = false;
      setTextIfChanged(mfdOdds, parts);
     } else {
      cardOdds.hidden = true;
      mfdOdds.hidden = true;
     }
    }
   } else {
    box.hidden = true;
    const odds = pitStrategyOdds(s.race, seat);
    const mfdOdds = el('mfd-pit-odds');
    if (odds) {
     mfdOdds.hidden = false;
     setTextIfChanged(mfdOdds, [odds.rejoinText, odds.ruleText, odds.warning].filter(Boolean).join(' · '));
    } else {
     mfdOdds.hidden = true;
    }
   }
  }
  el('drive-pit-btn').hidden = !canRequestPit() || car.pit !== 'none';
  el('drive-pit-btn').classList.toggle('active', pitOrdered());
  setTextIfChanged(el('drive-pit-tyre'), pitOrdered() ? `Box · ${nextCompound}` : nextCompound);
  el('mfd-compound-picks').querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
   b.classList.toggle('selected', b.dataset.c === nextCompound);
   b.disabled = !hasTyres(b.dataset.c as Compound);
  });
 }

 const canRequestPit=()=>conn.team===seat&&conn.status==='CONNECTED'&&conn.state?.race.phase==='racing'&&currentDriverMode(conn.state)==='human'&&!replay.active;
 const canControlRace=()=>!replay.active&&conn.status==='CONNECTED'&&conn.state?.race.phase==='racing'&&
  Boolean(conn.state.drive&&conn.canReset&&!conn.state.live);
 const raceControls=el('mfd-room').querySelector<HTMLElement>('.drive-mfd-rc')!;
 const scButton=raceControls.querySelector<HTMLButtonElement>('[data-rc-sc]')!;
 function sendHazard(hazard:Hazard){
  if(!canControlRace())return;
  conn.send({type:'race-control',hazard});
  showAlert(hazard.kind==='safety-car-in'?'Safety car recall requested':hazard.kind==='safety-car'?'Safety car deployment requested':'Weather change requested','info',1800);
 }
 raceControls.querySelectorAll<HTMLButtonElement>('[data-rc-rain]').forEach(btn=>{
  btn.onclick=()=>sendHazard({kind:'rain',level:btn.dataset.rcRain as RainLevel});
 });
 scButton.onclick=()=>sendHazard(conn.state?.race.control?.safetyCar?{kind:'safety-car-in'}:{kind:'safety-car',when:'now'});

 // Extra hotkeys (G: cycle driver mode, L: racing line, P: pit box)
 const onKeyDown = (e: KeyboardEvent) => {
  if(e.repeat||menuOpen||blocksRaceHotkey(e))return;
  if (e.code === 'KeyG' && conn.state?.race.phase !== 'lobby') {
   const cycle = (launchPad||engineerControls)&&webSetup ? DRIVER_CYCLE : BASIC_DRIVER_CYCLE;
   const cur = currentDriverMode(conn.state);
   const idx = cycle.indexOf(cur);
   const next = cycle[(idx + 1) % cycle.length];
   selectedAiDriver=undefined;
   setDriverMode(next);
  }
 };
 window.addEventListener('keydown', onKeyDown);

 // Touch buttons (visible on touch devices)
 if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
  el('drive-touch').hidden = false;
  const bindHold = (id: string, onChange: (down: boolean) => void) => {
   const node = el(id);
   let pointer:number|undefined;
   node.addEventListener('pointerdown',ev=>{
    if(pointer!==undefined||ev.button!==0)return;
    ev.preventDefault();pointer=ev.pointerId;node.setPointerCapture(pointer);
    node.classList.add('is-held');onChange(true);
   },{signal:lifetime.signal});
   const release=()=>{
    if(pointer===undefined)return;
    pointer=undefined;node.classList.remove('is-held');onChange(false);
   };
   for(const event of ['pointerup','pointercancel','lostpointercapture'] as const){
    node.addEventListener(event,ev=>{if(pointer===ev.pointerId)release();},{signal:lifetime.signal});
   }
   window.addEventListener('blur',release,{signal:lifetime.signal});
   document.addEventListener('visibilitychange',()=>{if(document.hidden)release();},{signal:lifetime.signal});
  };
  let touchL = false, touchR = false, lastTouchDir: 1 | -1 | 0 = 0;
  const syncTouchSteer = () => {
   if (touchL && touchR) controls.touch.steer = FEEL.switches.newestDirectionWins && lastTouchDir ? lastTouchDir : 0;
   else controls.touch.steer = (touchL ? 1 : 0) - (touchR ? 1 : 0);
  };
  bindHold('touch-left', (d) => { touchL = d; if (d) lastTouchDir = 1; syncTouchSteer(); });
  bindHold('touch-right', (d) => { touchR = d; if (d) lastTouchDir = -1; syncTouchSteer(); });
  bindHold('touch-gas', (d) => { controls.touch.throttle = d ? 1 : 0; });
  bindHold('touch-brk', (d) => { controls.touch.brake = d ? 1 : 0; });
  bindHold('touch-ers', (d) => { controls.touch.ersOvertake = d; });
  el('touch-drs').addEventListener('pointerdown', (ev) => { if(ev.button===0){ev.preventDefault(); controls.touch.drsPulse = true;} },{signal:lifetime.signal});
 }

 function attachConnection(target: typeof conn) {
 target.onJoined = () => {if(target===conn&&target.team===seat){voiceLine.announce();options.onVoiceLine?.();}};
 target.onVoiceOffer = (offer) => {if(target===conn)void voiceLine.answer(offer);};
 if (driverRadio) {
  target.onQuestionAccepted = driverRadio.onAccepted;
  target.onQuestionError = driverRadio.onError;
 }
 target.onReplay = (frames) => {
  if(disposed||target!==conn||!replayCommand.pending)return;
  replayCommand.reset();
  if(!frames.length||conn.state?.race.phase!=='finished'||frames[0].circuit!==currentCircuit){
   replay.failed();return;
  }
  if(resultsEl.open)resultsEl.close();
  scene?.setRacingLine('off',seat);
  replay.open(frames,performance.now(),requestedClip,true);
 };

 // Snapshot handler
 target.onSnapshot = (s, received) => {
  if (disposed||target!==conn) return;
  interpolate.push(s, received);

  if (promotedPending && target.team) {
   const p = promotedPending;
   promotedPending = null;
   if (p.driverMode && !s.aiControlStyle?.[seat] && currentDriverMode(s) !== p.driverMode) target.send({type: 'driver-mode', mode: p.driverMode});
   if (currentEngineerMode(s) !== p.engineerMode) target.send({type: 'engineer-mode', mode: p.engineerMode});
   if(p.gridTyre&&p.gridTyre!==s.race.cars[seat].compound&&(p.gridTyre==='soft'||p.gridTyre==='medium'||p.gridTyre==='hard')){
    target.send({type:'grid-tyre',tyre:p.gridTyre});
   }
   promotedStart=p.start;
  }
  if(promotedStart&&target.team&&s.race.phase==='lobby'&&s.connected.a&&s.connected.b){
   promotedStart=false;sendStart();
  }
  // Apply URL-requested initial modes once connected
  if (!initialModesSent && target.team) {
   initialModesSent = true;
   if (initialDriverParam === 'human' || initialDriverParam === 'jev' || initialDriverParam === 'autopilot') {
    if (currentDriverMode(s) !== initialDriverParam) conn.send({type: 'driver-mode', mode: initialDriverParam});
   }
   if (initialEngineerParam === 'joined' || initialEngineerParam === 'mock') {
    if (currentEngineerMode(s) !== initialEngineerParam) conn.send({type: 'engineer-mode', mode: initialEngineerParam});
   }
  }
  const canStartNow = options.canStart?.() ?? true;
  const startReadyNow = options.startReady?.(s) ?? true;
  if (autostart && !selectedAiDriver && !autostartSent && target.team && canStartNow && startReadyNow && s.race.phase === 'lobby' && s.connected.a && s.connected.b) {
   autostartSent = true;
   sendStart();
  }

  if(s.race.phase==='lobby')startWhenAiReady(s);
  else {pendingAiStart=null;if(keyInput?.value)clearLobbyKey();}

  if(replay.active&&(s.race.phase!=='finished'||s.race.circuit!==currentCircuit))closeReplay();

  // Handle circuit changes dynamically
  if (s.race.circuit !== currentCircuit) {
   currentCircuit = s.race.circuit;
   track = getTrack(currentCircuit);
   pbTracker.reset(currentCircuit, track.LENGTH);
   scene?.dispose();
   sceneFailed=false;
   scene=undefined;
   rebuildMinimap();
   syncRoomLinks();
  }

  // Sync manual gear on mode transition into human
  const dMode = currentDriverMode(s);
  if (dMode === 'human' && prevDriverMode && prevDriverMode !== 'human') {
   manualGear = clamp(s.race.cars[seat].gear || 1, 1, 8);
  }
  prevDriverMode = dMode;

  // Check for new Team Radio calls for our car (suppress automatic lap-1 launch chatter in manual drive)
  const engMode = currentEngineerMode(s);
  const liveStrategist = engMode === 'joined' || Boolean(s.chatStrategy || s.guestChatStrategy);
  const latestRadio = s.race.phase !== 'racing' && s.race.phase !== 'finished'
   ? undefined
   : s.latestChatRadio?.[seat] ?? s.race.radio.findLast((x) => {
      if (x.team !== seat || x.consultation) return false;
      if (liveStrategist && x.source !== 'live') return false;
      if (x.speaker !== 'ENGINEER' && x.source === 'mock') return false;
      if (dMode === 'human' && !liveStrategist && x.source === 'mock' && x.time < 3 && (playerPitActionAt <= 0 || x.time < playerPitActionAt - 0.5)) {
       return false;
      }
      return true;
     });
  radio.show(latestRadio, s.driverConsultRadio?.[seat]);

  // Check for new race events (limits, pit, lap, collision)
  const latestEvent = s.race.events.filter((ev) => ev.team === seat && ['pit', 'limits', 'collision', 'lap', 'overtake', 'start'].includes(ev.kind)).at(-1);
  if (latestEvent && latestEvent.id > lastEventId) {
   lastEventId = latestEvent.id;
   const tone: typeof alertTone =
    latestEvent.kind === 'collision' || latestEvent.kind === 'limits' ? 'red'
     : latestEvent.kind === 'pit' ? 'amber'
      : latestEvent.kind === 'lap' ? 'purple' : 'green';
   if (latestEvent.kind === 'limits') audio.playTone('warning');
   showAlert(latestEvent.message, tone, 3000);
  }
 };
 }
 attachConnection(conn);

 function resolveSceneCamera(): CameraMode {
  if(replay.active)return replayCamera;
  if(launchPad&&(!conn.state||conn.state.race.phase==='lobby'))return 'broadcast';
  if (cameraKind === 'tcam') return seat === 'a' ? 'tcam-a' : 'tcam-b';
  if (cameraKind === 'cockpit') return seat === 'a' ? 'cockpit-a' : 'cockpit-b';
  if (cameraKind === 'nose') return seat === 'a' ? 'nose-a' : 'nose-b';
  return seat === 'a' ? 'chase-a' : 'chase-b';
 }

 // Expose authoritative state & drive debug hooks
 Object.defineProperty(window, '__raceState', {configurable: true, get: () => conn.state});
 (window as unknown as Record<string, unknown>).__driveDebug = {
  getState: () => conn.state,
  getMode: () => ({
   driverMode: currentDriverMode(conn.state),
   engineerMode: currentEngineerMode(conn.state),
   engineerConnected: Boolean(conn.state?.engineerConnected?.[seat]),
   camera: cameraKind,
   activeCamera: scene?.activeCamera,
   racingLine: assists.line,
   seat,
   room: room.room,
   local: Boolean(room.local),
   engineerUrl: roomLink('engineer'),
  }),
  setDriverMode,
  setEngineerMode,
  feel: FEEL,
 };

 const timingTrace=new TimingTrace();
 const compactTower=matchMedia('(max-width:700px), (max-height:570px), (pointer:coarse) and (max-height:860px)');
 const mapPoint={x:0,z:0};
 let lastMapAt=-Infinity;
 const standings=el('drive-standings');
 const standingRows=Array.from({length:8},()=>{
  const row=document.createElement('div');
  row.className='drive-st-row';
  row.innerHTML='<span class="drive-st-pos"></span><i class="drive-st-bar"></i><span class="drive-st-code"><span></span> <small hidden></small></span><span class="drive-st-gap"></span><span class="drive-st-tyre"></span>';
  row.hidden=true;standings.append(row);
  const cell=(selector:string)=>row.querySelector<HTMLElement>(selector)!;
  return {row,pos:cell('.drive-st-pos'),bar:cell('.drive-st-bar'),code:cell('.drive-st-code span'),mode:cell('small'),gap:cell('.drive-st-gap'),tyre:cell('.drive-st-tyre')};
 });
 const throttleFill=el('drive-thr-bar'),brakeFill=el('drive-brk-bar'),ersFill=el('drive-ers-fill');
 let controlDriver:DriverControlMode|undefined,controlEngineer:EngineerControlMode|undefined;
 let controlCircuit:CircuitId|undefined,controlLaps:number|undefined,controlOnline=false,controlReset=false,controlPromoting=false;
 function syncControlButtons(s: RaceState) {
  const dMode = currentDriverMode(s);
  const eMode = currentEngineerMode(s);
  const engOnline = Boolean(s.engineerConnected?.[seat]);

  const promoting=promotingRoom!==null;
  if(controlDriver===dMode&&controlEngineer===eMode&&controlOnline===engOnline&&controlCircuit===s.race.circuit&&controlLaps===s.race.laps&&controlReset===conn.canReset&&controlPromoting===promoting)return;
  controlDriver=dMode;controlEngineer=eMode;controlOnline=engOnline;controlCircuit=s.race.circuit;controlLaps=s.race.laps;controlReset=conn.canReset;
  controlPromoting=promoting;
  // In-race driver mode
  el('drive-mode-switcher').querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
   setChoice(b, b.dataset.dmode === dMode, 'active');
  });
  syncLobbyDriver(selectedAiDriver??dMode);

  // Engineer mode switchers
  const engState = eMode === 'mock' ? 'mock' : engOnline ? 'connected' : 'waiting';
  if(engineerControls)for (const panel of ['lobby', 'pause']) {
   el(`${panel}-eng-seg`).querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    setChoice(b, b.dataset.emode === eMode);
   });
   el(`${panel}-eng-box`).hidden = eMode !== 'joined';
   const status = el(`${panel}-eng-status`);
   status.textContent = engOnline ? 'Engineer connected' : 'Waiting for engineer';
   status.dataset.state = engState;
  }
  el('drive-eng-pill').dataset.state = engState;

  el('mfd-driver-val').textContent = DRIVER_LABELS[dMode];
  el('mfd-eng-val').textContent = engState === 'mock' ? 'Automatic' : engState === 'connected' ? 'Connected' : 'Waiting';

  // Circuit seg
  el('lobby-circuit-seg').querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
   setChoice(b, b.dataset.circuit === s.race.circuit);
   b.disabled=!conn.canReset||promoting;
  });
  if(webSetup)el('lobby-laps-seg').querySelectorAll<HTMLButtonElement>('button').forEach(button=>{
   setChoice(button,Number(button.dataset.val)===s.race.laps);
   button.disabled=!conn.canReset||promoting;
  });
 }

 function updateHud(s: RaceState, r: Race, now: number) {
  const car = r.cars[seat];
  const rival = r.cars[seat === 'a' ? 'b' : 'a'];
  const dMode = currentDriverMode(s);
  const order = classification(r);
  const place = Math.max(1, order.findIndex((row) => row.entry.seat === seat) + 1);
  const inLobby = r.phase === 'lobby';
  const isFinished = r.phase === 'finished' && !replay.active;
  if(replay.active&&replayCommand.failed){replayCommand.reset();replay.failed();}

  setAttributeIfChanged(document.body,'data-phase',r.phase);
  setAttributeIfChanged(document.body,'data-room',s.room);
  setAttributeIfChanged(document.body,'data-circuit',r.circuit);
  setAttributeIfChanged(document.body,'data-connected',String(s.connected.a && s.connected.b));
  setAttributeIfChanged(document.body,'data-driver-mode',dMode);
  setAttributeIfChanged(document.body,'data-engineer-mode',currentEngineerMode(s));

  if((inLobby||isFinished)&&menuOpen)setMenu(false);
  const sceneUnavailable=sceneFailed||Boolean(scene?.startupError);
  loadingHome.toggleAttribute('hidden',true);
  setAttributeIfChanged(loadingEl,'data-state',sceneUnavailable?'unavailable':'loading');
  setTextIfChanged(loadingText,sceneUnavailable?'3D cockpit unavailable · Telemetry is still live':'Loading 3D circuit…');
  loadingEl.toggleAttribute('hidden',Boolean(scene?.ready)||inLobby||r.phase==='lights'||isFinished);
  lobbyEl.toggleAttribute('hidden',!inLobby);
  if(!isFinished&&resultsEl.open)resultsEl.close();
  if(s.race.phase!=='finished'){resultsDismissed=false;resultsRendered=false;finishDetectedAt=0;}
  if(!replay.active&&car.finishTime===null)crossedLine=false;
  if(!replay.active&&!crossedLine&&car.finishTime!==null){
   crossedLine=true;
   audio.playTone('chequered');
   showAlert(`CHEQUERED FLAG · P${place}!`, place<=3?'purple':'green', 2600);
  }
  if(isFinished&&!finishDetectedAt)finishDetectedAt=now;
  const finishBeatReady=!FEEL.switches.finishBeat||(finishDetectedAt>0&&now-finishDetectedAt>=FEEL.finishBeatMs);
  resultsOpen.hidden=!isFinished||!resultsDismissed;
  if(isFinished&&finishBeatReady&&!resultsDismissed&&!document.querySelector('dialog[open]'))resultsEl.showModal();
  if(el('drive-flashback-btn')){
   el('drive-flashback-btn').hidden=!room.local||embedded||!FEEL.switches.flashback||r.phase!=='racing'||dMode!=='human'||replay.active;
  }
  if(quickStartBtn){
   quickStartBtn.disabled=startBtn.disabled;
   quickStartBtn.hidden=!inLobby||Boolean(selectedAiDriver);
  }
  hudEl.toggleAttribute('hidden',inLobby);
  const audioActions = resultsEl.open ? el('res-replay-btn').parentElement! :
   pauseEl.open ? el('pause-reset-btn').parentElement! :
   inLobby ? lobbyActions : el('drive-menu-btn').parentElement!;
  if (audioButton.parentElement !== audioActions) audioActions.append(audioButton, musicButton);
  driverRadio?.sync(replay.active);

  syncControlButtons(s);
  if(!inLobby)startCommand.reset();
  if(inLobby&&(resetCommand.pending||resetCommand.failed)){
   resetCommand.reset();
   for(const node of feedbackNodes)if(node.textContent==='Resetting race…')node.hidden=true;
  }
  else if(resetCommand.failed){resetCommand.reset();reportAction('The race did not reset. Try again.');}

  // Lobby ready state
  if (inLobby) {
   const seatsReady = s.connected.a && s.connected.b;
   const canStart = options.canStart?.() ?? true;
   const startReady = options.startReady?.(s) ?? true;
   if(pendingAiStart&&now>=pendingAiStart.expires){
    pendingAiStart=null;setLobbyKeyError('Race start was interrupted. Enter the key to try again.');
   }
   const busy=configuringDriver||Boolean(pendingAiStart);
   if(webSetup){
    (el('lobby-driver-key-panel') as HTMLFieldSetElement).disabled=busy;
    el('lobby-driver-seg').inert=busy||sharingRace||(!launchPad&&!conn.team);
    el('lobby-circuit-seg').inert=busy||sharingRace;
    el('lobby-laps-seg').inert=busy||sharingRace;
    if(shareButton){
     el('drive-share-panel').hidden=!room.local&&!room.links?.owner;
     setTextIfChanged(shareButton,room.links?.b?'Share race':'Add Multiplayer · Share race');
     shareButton.inert=busy||promotingRoom!==null;
    }
   }
   const laps=`${r.laps} ${r.laps===1?'lap':'laps'}`;
   if(briefing){
    const mode=selectedAiDriver??dMode;
    const label=el('lobby-driver-seg').querySelector(`[data-dmode="${mode}"]`)?.textContent?.trim()??mode;
    briefing(r,mode,label,assists,busy||sharingRace||!conn.team||promotingRoom!==null||startCommand.pending||!s.drive);
   }
   const startDisabled=!seatsReady||!canStart||!conn.team||conn.status!=='CONNECTED'||busy||sharingRace||promotingRoom!==null||startCommand.pending;
   const waitingForEngineer=embedded&&!startReady&&Boolean(options.engineerPrompt);
   startBtn.disabled=startDisabled||!startReady;
   setTextIfChanged(startBtn,busy?'Configuring driver…':!seatsReady
    ? shareButton&&!invitePanel.hidden?'Waiting for the invited driver…':'Connecting seats…'
    : !canStart?'Waiting for Team A to start…'
     : startCommand.pending&&startReady?'Starting race…'
      : embedded?'Start this race':startCommand.failed?'Retry start':`Start race · ${laps}`);
   updateEngineerHelp?.(waitingForEngineer?options.engineerPrompt!:'');
   if(skipEngineer){
    skipEngineer.hidden=!waitingForEngineer||!canStart;
    skipEngineer.disabled=startDisabled;
    setTextIfChanged(skipEngineer,startCommand.pending?'Starting race…':'Start without engineer');
   }
   if(embedded){
    el('lobby-pad-badge').hidden=!!room.local&&!latestGamepadName;
    setTextIfChanged(el('lobby-pad-badge'),latestGamepadName?`Gamepad: ${latestGamepadName}`:conn.status);
   }
  }

  if(embedded)setTextIfChanged(el('drive-conn-pill'),room.local?'LOCAL':conn.status);
  setTextIfChanged(el('drive-circuit-tag'),track.name.toUpperCase());
  setTextIfChanged(el('drive-corner-name'),track.cornerName(car.distance));

  // Starting lights + interactive launch RPM sweet-spot meter
  lightsEl.toggleAttribute('hidden',r.phase!=='lights');
  const launchMeter = el('drive-launch-meter');
  if (r.phase === 'lights') {
   if (!startGridPlace) startGridPlace = place;
   const lit = clamp(Math.ceil(5 - r.countdown), 0, 5);
   if(lit!==prevLightsLit)for(let i=0;i<lightPods.length;i++)lightPods[i].classList.toggle('lit',i<lit);
   prevLightsLit = lit;
   const showMeter = dMode === 'human' && FEEL.switches.interactiveLaunch;
   launchMeter.hidden = !showMeter;
   if (showMeter) {
    const revPct = clamp((car.rpm - 4000) / 9000, 0, 1);
    const inSweet = car.rpm >= FEEL.launch.optimalMinRpm && car.rpm <= FEEL.launch.optimalMaxRpm;
    const fill = el('drive-launch-fill');
    fill.style.width = `${Math.round(revPct * 100)}%`;
    fill.dataset.state = inSweet ? 'optimal' : car.rpm > FEEL.launch.overRevRpm ? 'over' : 'low';
    setTextIfChanged(el('drive-launch-label'), inSweet ? 'OPTIMAL RPM · HOLD FOR LIGHTS OUT'
     : car.rpm > FEEL.launch.optimalMaxRpm ? 'EASE OFF · AIM FOR GREEN' : 'HOLD GAS IN GREEN ZONE FOR LAUNCH');
   } else {
    setTextIfChanged(el('drive-launch-label'),dMode==='human'?'Accelerate when the lights go out':'Start lights');
   }
  } else {
   launchMeter.hidden = true;
   if (prevPhase === 'lights' && r.phase === 'racing') {
    showAlert('Lights out', 'green', 2400);
   }
   prevLightsLit = 0;
  }
  if(!replay.active&&r.phase==='lights'&&prevPhase!=='lights'){
   pbTracker.reset(track.id,track.LENGTH);
   pbWarnings=0;
  }
  prevPhase = r.phase;

  // Timing, position & persisted live PB delta
  setTextIfChanged(el('drive-pos-val'),`P${place}`);
  setTextIfChanged(el('drive-lap-val'),`${Math.min(r.laps, car.lap + 1)} / ${r.laps}`);
  const curLapSec = car.finishTime !== null ? car.lastLap : Math.max(0, r.time - car.lapStart);
  setTextIfChanged(el('drive-cur-lap'),curLapSec > 0 ? formatLap(curLapSec) : '0:00.000');

  const trackPb=FEEL.switches.pbDelta&&!replay.active&&(r.phase==='racing'||r.phase==='finished');
  const pbState = trackPb
   ? pbTracker.update(car.distance,car.lap,curLapSec,car.lastLap,track.LENGTH,
      dMode==='human'&&car.warnings===pbWarnings&&!car.outsideTrack&&car.pit==='none')
   : {deltaSeconds: null, bestLap: pbTracker.bestLap, newPb: false, improvementSeconds: 0};
  if(trackPb)pbWarnings=car.warnings;
  if (pbState.newPb) {
   lastRaceNewPb = true;
   lastRacePbImprovement = pbState.improvementSeconds;
   audio.playTone('pb');
   const imp = pbState.improvementSeconds > 0.005 ? ` (−${pbState.improvementSeconds.toFixed(3)}s)` : '';
   showAlert(`NEW PERSONAL BEST · ${formatLap(pbState.bestLap)}${imp}`, 'purple', 3200);
  }
  const shownBest = car.bestLap > 0 ? car.bestLap : pbState.bestLap;
  setTextIfChanged(el('drive-best-lap'), shownBest > 0 ? formatLap(shownBest) : '—:—.———');
  const deltaNode = el('drive-delta-val');
  if (pbState.deltaSeconds !== null && r.phase === 'racing' && car.distance > 40) {
   const sign = pbState.deltaSeconds <= 0 ? '−' : '+';
   deltaNode.hidden = false;
   setTextIfChanged(deltaNode, `${sign}${Math.abs(pbState.deltaSeconds).toFixed(3)}s`);
   setAttributeIfChanged(deltaNode, 'data-sign', pbState.deltaSeconds <= 0 ? 'fast' : 'slow');
  } else {
   deltaNode.hidden = true;
  }

  const {flag} = raceControlTelemetry(r);
  const incident=r.phase==='racing'?activeIncident(r.control,r.time):undefined;
  const caution=!!incident&&Number.isFinite(incidentGap(r.control,r.time,track,car));
  const rain = r.control?.rain ?? 'dry';
  const flagEl = el('drive-flag-chip');
  setTextIfChanged(flagEl,replay.active
   ? 'REPLAY · '+replay.label
   : car.finishTime!==null ? 'FINISHED · '+order.filter(row=>row.car.finishTime!==null).length+'/'+order.length
   : caution ? 'LOCAL YELLOW'
   : flag === 'safety-car'
    ? r.control?.safetyCar&&safetyReleaseSignal(r.control.safetyCar)?'SC IN · HOLD':'SAFETY CAR'
    : flag === 'yellow'
     ? 'YELLOW'
     : rain !== 'dry'
      ? rainLabel(rain).toUpperCase()
      : 'GREEN');
  setAttributeIfChanged(flagEl,'data-sign',caution||flag==='yellow'?'yellow':flag === 'green' ? 'fast' : 'slow');

  const penTag = el('drive-pen-tag');
  penTag.hidden = car.penalty <= 0;
  if (car.penalty > 0) setTextIfChanged(penTag,`+${car.penalty}s PEN`);

  for (let i = 0; i < 3; i++) {
   const state = car.sector === i ? 'active' : car.splits[i] ? car.splitColours[i] : 'idle';
   setAttributeIfChanged(sectorChips[i],'data-state',state);
   const glyph = state === 'purple' ? ' ★' : state === 'green' ? ' ▲' : state === 'yellow' ? ' •' : '';
   setTextIfChanged(sectorChips[i], `S${i + 1}${glyph}`);
  }

  timingTrace.update(r,order[0].car.distance,track.LENGTH);
  standingRows.forEach((cell,slot)=>{
   const idx=towerIndex(slot,place,order.length,compactTower.matches);
   const row=order[idx];
   cell.row.toggleAttribute('hidden',!row);
   if(!row)return;
   const isPlayer = row.entry.seat === seat;
   cell.row.classList.toggle('separated',slot===3&&idx!==3);
   const col = timingColour(row.entry);
   const comp = visibleCompound(row.car);
   cell.row.classList.toggle('is-player',isPlayer);
   setTextIfChanged(cell.pos,String(idx+1));
   setAttributeIfChanged(cell.bar,'style',`background:${col}`);
   setTextIfChanged(cell.code,row.entry.code);
   cell.mode.toggleAttribute('hidden',!isPlayer);
   if(isPlayer)setTextIfChanged(cell.mode,DRIVER_LABELS[dMode]);
   setTextIfChanged(cell.gap,timingTrace.label(row.car,idx===0?'LEAD':undefined));
   setAttributeIfChanged(cell.tyre,'data-c',comp);
   setTextIfChanged(cell.tyre,COMPOUND_SHORT[comp]);
  });

  // Strategy strip
  setTextIfChanged(el('dst-pace'),embedded?car.instruction.pace:car.instruction.pace.toUpperCase());
  if(embedded)setTextIfChanged(el('dst-ers'),localErsMode ?? car.instruction.ers);
  const tactic = el('dst-tactic');
  tactic.hidden = car.instruction.tactic === 'hold';
  setTextIfChanged(tactic,car.instruction.tactic);
  updatePitCall(s, now);
  if (now > alertUntil) el('drive-alert').hidden = true;

  // Clear the driver's frozen inputs when the director takes the feed.
  hudEl.classList.toggle('post-finish',!replay.active&&sinceLine(car,r.time)>2.2);
  // Tachometer & Pedals
  const kph = Math.round(car.speed * 3.6);
  setTextIfChanged(el('drive-speed-val'),String(kph).padStart(3, '0'));
  setTextIfChanged(el('drive-rpm-val'),`${Math.round(car.rpm)} RPM`);
  setTextIfChanged(el('drive-gear-val'),String(car.gear));
  updateHudGauge(throttleFill,'Y',car.throttle);
  updateHudGauge(brakeFill,'Y',car.brake);

  const rpmRatio = clamp((car.rpm - 8500) / (12800 - 8500), 0, 1);
  const rev=Math.round(clamp((car.rpm-3500)/9300,0,1)*100);
  if(rev!==previousRev){revArc.setAttribute('stroke-dashoffset',String(100-rev));previousRev=rev;}
  const litLeds = Math.round(rpmRatio * 15);
  el('drive-shift-leds').classList.toggle('flash', car.rpm >= 12650);
  for(let i=Math.min(previousLit,litLeds);i<Math.max(previousLit,litLeds);i++){
   shiftLeds[i].className = i < litLeds ? (i < 5 ? 'lit-g' : i < 10 ? 'lit-r' : 'lit-p') : '';
  }
  previousLit=litLeds;

  // Status pills (DRS, Active Driver Lamp, TC, ABS)
  const drsPill = el('drive-drs-pill');
  const drsReady = drsAllowed(car, track) && r.time > 20;
  setAttributeIfChanged(drsPill,'data-state',car.drs ? 'open' : drsReady ? 'ready' : 'off');
  setTextIfChanged(drsPill,car.drs ? 'DRS OPEN' : drsReady ? 'DRS READY' : 'DRS');

  const driverLamp = el('drive-driver-lamp');
  setAttributeIfChanged(driverLamp,'data-mode',dMode);
  const style = s.aiControlStyle?.[seat];
  const badge = style && style !== 'tactical' ? AI_CONTROL_LABELS[style]
    : dMode === 'jev' || dMode === 'luna'
     ? DRIVER_LABELS[dMode]
     : dMode === 'human' ? 'YOU' : 'AUTO';
  setTextIfChanged(driverLamp,s.stepLockWaiting ? `${badge} · WAITING ON AI` : badge);
  driverLamp.classList.add('active');

  el('drive-tc-lamp').classList.toggle('active', dMode === 'human' && assists.tc !== 'off');
  el('drive-abs-lamp').classList.toggle('active', dMode === 'human' && assists.abs);

  // ERS & Fuel (with trailing ghost drain bar — "the bar that drains twice")
  const ersModeDisplay = dMode === 'human' && localErsMode ? localErsMode : car.instruction.ers;
  const deploying = (car.ersPowerKw ?? 0) > 5;
  const ersModeEl = el('drive-ers-mode');
  setTextIfChanged(ersModeEl,`${deploying ? 'DEPLOYING' : ersModeDisplay.toUpperCase()} · ${Math.round(car.ers)}%`);
  setAttributeIfChanged(ersModeEl,'data-mode',deploying ? 'overtake' : ersModeDisplay === 'harvest' ? 'none' : 'balanced');
  updateHudGauge(ersFill,'X',car.ers/100);
  ersFill.classList.toggle('overtake', deploying);
  if (car.ers >= ersGhostPct) {
   ersGhostPct = car.ers;
   ersGhostHoldUntil = now + 350;
  } else if (now > ersGhostHoldUntil) {
   ersGhostPct = Math.max(car.ers, ersGhostPct - 2.6);
  }
  updateHudGauge(el('drive-ers-ghost'), 'X', ersGhostPct / 100);

  setTextIfChanged(el('drive-fuel-val'),`${car.fuel.toFixed(1)} KG`);
  setTextIfChanged(el('drive-bb-val'),`${brakeBias}%`);
  const tyreBadge=el('drive-tyre-badge');
  const fitted=visibleCompound(car),fresh=freshTyresFitted(car);
  if(tyreBadge.dataset.compound!==fitted){tyreBadge.dataset.compound=fitted;tyreBadge.textContent=fitted.toUpperCase();}

  // MFD Car & Pit updates + diegetic top-bar status pill
  const tyreLife = fresh ? 100 : Math.round((1 - car.wear) * 100);
  setTextIfChanged(el('mfd-tyre-life'),`${tyreLife}%`);
  setAttributeIfChanged(el('mfd-tyre-life').parentElement!,'data-health',tyreLife > 45 ? 'good' : tyreLife > 22 ? 'warn' : 'crit');
  updateHudGauge(el('mfd-tyre-fill'), 'X', tyreLife / 100);
  if (tyreLife >= tyreGhostPct) {
   tyreGhostPct = tyreLife;
   tyreGhostHoldUntil = now + 380;
  } else if (now > tyreGhostHoldUntil) {
   tyreGhostPct = Math.max(tyreLife, tyreGhostPct - 1.8);
  }
  updateHudGauge(el('mfd-tyre-ghost'), 'X', tyreGhostPct / 100);
  const tyreTemp=fresh?75:car.temperature;
  setTextIfChanged(el('mfd-tyre-temp'),`${Math.round(tyreTemp)}°C`);
  setAttributeIfChanged(el('mfd-tyre-temp').parentElement!,'data-health',tyreTemp > 112 ? 'crit' : tyreTemp > 104 ? 'warn' : 'good');
  setTextIfChanged(el('mfd-ers-val'),ersModeDisplay.toUpperCase());
  setTextIfChanged(el('mfd-bb-val'),`${brakeBias}%`);
  const dmgPct = Math.round(damageLevel(car.damage) * 100);
  setTextIfChanged(el('mfd-dmg-val'),`${dmgPct}%`);
  const dmgPill = el('drive-damage-pill');
  if (r.phase === 'racing' && (dmgPct >= 15 || tyreLife <= 25)) {
   dmgPill.hidden = false;
   const msg = dmgPct >= 15 ? `WING DMG ${dmgPct}%` : `TYRE CLIFF ${tyreLife}%`;
   setTextIfChanged(dmgPill, msg);
   setAttributeIfChanged(dmgPill, 'data-tone', dmgPct >= 30 || tyreLife <= 15 ? 'crit' : 'warn');
  } else {
   dmgPill.hidden = true;
  }
  setTextIfChanged(el('mfd-warn-val'),`${car.warnings} / +${car.penalty}s`);
  setTextIfChanged(el('mfd-cur-tyre'),fitted.toUpperCase());
  setTextIfChanged(el('mfd-next-tyre'),nextCompound.toUpperCase());
  const boxBtn=el('mfd-box-btn') as HTMLButtonElement;
  const confirmed=pitOrdered();
  if(boxBtn.dataset.confirmed!==String(confirmed)){
   boxBtn.classList.toggle('armed',confirmed);
   boxBtn.dataset.confirmed=String(confirmed);
   boxBtn.innerHTML=confirmed?'Cancel box <kbd>P</kbd>':'Box this lap <kbd>P</kbd>';
  }
  boxBtn.disabled=!canRequestPit();
  boxBtn.title=dMode==='human'?'':'Take manual control to make your own pit calls.';
  raceControls.hidden=!canControlRace();
  const sc=s.race.control;
  scButton.disabled=Boolean(sc?.safetyCarInLap)||(Boolean(sc?.safetyCar)&&nextSafetyCarLap(s.race,track)>s.race.laps);
  setTextIfChanged(scButton,sc?.safetyCarInLap?'Safety car returning':sc?.safetyCar?'Recall safety car':'Deploy safety car');
  setTextIfChanged(el('mfd-pit-est'),`${(track.PIT_STOP_SECONDS + damageRepairSeconds(car.damage)).toFixed(1)}s`);

  // Minimap dots
  if(now-lastMapAt>=100){
   lastMapAt=now;
   const fieldDots = el('dm-field').children;
   for (let i = 0; i < fieldDots.length; i++) {
    const f = r.field[i];
    setAttributeIfChanged(fieldDots[i],'visibility',f?'visible':'hidden');
    if(f)moveMapDot(fieldDots[i],track.pointAt(f.distance,f.offset,mapPoint));
   }
   moveMapDot(el('dm-player'),track.pointAt(car.distance,car.offset,mapPoint));
   moveMapDot(el('dm-rival'),track.pointAt(rival.distance,rival.offset,mapPoint));
   const leader=order[0].car;
   moveMapDot(el('dm-lead'),track.pointAt(leader.distance,leader.offset,mapPoint));
   const safety=r.phase==='racing'?r.control?.safetyCar:undefined;
   const marker=el('dm-safety');
   setAttributeIfChanged(marker,'visibility',safety?'visible':'hidden');
   if(safety){
    setAttributeIfChanged(marker,'fill',safetyReleaseSignal(safety)?'#62f59a':'#ffb22c');
    moveMapDot(marker,track.pointAt(safety.distance,safety.offset,mapPoint));
   }
   const ring=el('dm-incident');
   setAttributeIfChanged(ring,'visibility',incident?'visible':'hidden');
   if(incident)moveMapDot(ring,track.pointAt(incident.station));
  }
  // T-cam 2026 Halo Overlay (when in T-Cam & racing)
  if(!replay.active&&scene?.ready&&scene.activeCamera.startsWith('tcam-')&&car.pit!=='stopped'&&haloVisible&&r.phase==='racing'&&!menuOpen&&!compactHud.matches){
   tcam.update(
    seat,
    car,
    playerEntry(seat),
    place,
    track.cornerName(car.distance),
    Math.min(r.laps, car.lap + 1),
    curLapSec > 0 ? formatLap(curLapSec) : '0:00.000',
    car.bestLap > 0 ? formatLap(car.bestLap) : '—:—.———',
   );
  } else {
   tcam.hide();
  }

  // Chequered Flag Results
  if (isFinished) {
   resultsReplay.toggleAttribute('disabled',!s.replayAvailable||replayCommand.pending);
   if(replayCommand.failed){replayCommand.reset();reportAction('The replay did not load. Try again.');}
   if(resultsRendered)return;
   resultsRendered=true;
   setTextIfChanged(el('res-title'),`${order[0].entry.name} wins ${track.name}!`);
   setTextIfChanged(el('res-pos'),`P${place}`);
   setTextIfChanged(el('res-classification-count'),`${order.length} cars`);
   setTextIfChanged(el('res-best'),car.bestLap > 0 ? formatLap(car.bestLap) : '—:—.———');
   setTextIfChanged(el('res-stops'),String(car.stops));
   setTextIfChanged(el('res-pen'),`${car.penalty}s`);
   const breakdownParts: string[] = [];
   if (startGridPlace > 0) {
    const delta = startGridPlace - place;
    breakdownParts.push(delta > 0 ? `+${delta} places gained from P${startGridPlace}` : delta < 0 ? `${delta} places from P${startGridPlace}` : `Held P${place}`);
   }
   if (lastRaceNewPb) {
    breakdownParts.push(`New circuit PB${lastRacePbImprovement > 0.005 ? ` (−${lastRacePbImprovement.toFixed(3)}s)` : ''}`);
   }
   if (car.compoundPenaltyApplied || !dryCompoundRuleSatisfied(r, car)) {
    breakdownParts.push('+30s: 2 dry tyre compounds rule missed');
   }
   if (car.fuelPenaltyApplied || (r.laps >= 10 && car.fuel < FIA_MIN_FUEL_KG)) {
    breakdownParts.push('+30s: FIA 1.0 kg fuel sample short');
   }
   const limitsPenalty = Math.floor(car.warnings / 3) * 5;
   if (limitsPenalty > 0) {
    breakdownParts.push(`+${limitsPenalty}s: track limits (${car.warnings} warnings)`);
   }
   const breakdownNode = el('res-breakdown');
   breakdownNode.hidden = breakdownParts.length === 0;
   if (breakdownParts.length) setTextIfChanged(breakdownNode, breakdownParts.join(' · '));
   const rHtml = order.map((row, idx) => {
    const isP = row.entry.seat === seat;
    const comp = (row.car.compound ?? 'medium') as Compound;
    const timeStr = row.car.finishTime !== null ? formatLap(row.car.finishTime) : 'Unclassified';
    return `<tr class="${isP ? 'is-player' : ''}"><td>P${idx + 1}</td><td>${escapeHtml(row.entry.name)}${isP ? ' (YOU)' : ''}</td><td>${comp.toUpperCase()}</td><td>${timeStr}</td></tr>`;
   }).join('');
   el('res-tbody').innerHTML=rHtml;
  }
 }

 function tick(now: number) {
  frameId=0;
  if(disposed||hidden())return;
  if(currentCircuit&&!scene&&!sceneFailed)scene=makeScene();
  frameId=requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - lastFrameAt) / 1000);
  lastFrameAt = now;

  const s = conn.state;
  if(!embedded){
   const status=el('drive-conn-pill');
   status.toggleAttribute('hidden',!connectionNeedsAttention(conn.status));
   setTextIfChanged(status,conn.status);
  }
  const activeDriving = Boolean(!replay.active && s && (s.race.phase === 'racing' || s.race.phase === 'lights') && s.race.cars[seat].finishTime===null && !menuOpen);
  const polled = controls.poll(dt, activeDriving, s?.race.phase === 'lights');
  latestGamepadName = polled.gamepadName;
  const inp = polled.inputs;

  if (!replay.active && inp.shiftUp && assists.gearbox === 'manual') {
   const next = clamp(manualGear + 1, 1, 8);
   if (next !== manualGear) { manualGear = next; controls.haptic('shift', 0.65); }
  }
  if (!replay.active && inp.shiftDown && assists.gearbox === 'manual') {
   const next = clamp(manualGear - 1, 1, 8);
   if (next !== manualGear) { manualGear = next; controls.haptic('shift', 0.55); }
  }
  const currentCar = s?.race.cars[seat];
  const drsReadyNow = Boolean(s && currentCar && s.race.phase === 'racing' && drsAllowed(currentCar, track) && s.race.time > 20);
  if (drsReadyNow && !prevDrsReady && currentDriverMode(s) === 'human' && !menuOpen) {
   audio.playTone('drs-ready');
  }
  prevDrsReady = drsReadyNow;

  if (inp.drsToggle) {
   if (drsReadyNow) {
    manualDrs = !manualDrs;
    drsBufferedUntil = 0;
    if (manualDrs) {
     controls.haptic('drs', 0.85);
     showAlert('DRS OPEN', 'green', 1200);
    }
   } else if (FEEL.switches.drsInputBuffer && currentCar && s?.race.phase === 'racing') {
    drsBufferedUntil = now + FEEL.drsBufferMs;
   } else if (s?.race.phase === 'racing') {
    audio.playTone('deny');
    showAlert(track.isDrsZone(currentCar?.distance ?? 0) ? 'DRS NOT ELIGIBLE (>1.0s)' : 'NO DRS ZONE', 'amber', 1400);
   }
  } else if (drsBufferedUntil > 0) {
   if (drsReadyNow) {
    manualDrs = true;
    drsBufferedUntil = 0;
    controls.haptic('drs', 0.85);
    showAlert('DRS OPEN', 'green', 1200);
   } else if (now >= drsBufferedUntil) {
    drsBufferedUntil = 0;
    if (s?.race.phase === 'racing') {
     audio.playTone('deny');
     showAlert(track.isDrsZone(currentCar?.distance ?? 0) ? 'DRS NOT ELIGIBLE (>1.0s)' : 'NO DRS ZONE', 'amber', 1400);
    }
   }
  }
  if (inp.brake > 0.05) manualDrs = false;

  // Send manual driving inputs: 0 ms (every frame) for local low-latency rooms; immediate on steering reversals / 30 Hz online
  if (!replay.active && s && (s.race.phase === 'racing' || s.race.phase === 'lights') && currentCar?.finishTime===null && currentDriverMode(s) === 'human' && !document.hidden) {
   const input: HumanControlInput = menuOpen
    // With full help, the car keeps going by itself while the driver reads the menu.
    ? {throttle: assists.help === 'high' ? 0.6 : 0, brake: assists.help === 'high' ? 0 : 0.4, steer: 0, pitAssist: assists.pitAssist, help: assists.help,
       gear: assists.gearbox === 'manual' ? manualGear : undefined}
    : {
       throttle: Math.round(inp.throttle * 100) / 100,
       brake: Math.round(inp.brake * 100) / 100,
       steer: Math.round(inp.steer * 100) / 100,
       ersOvertake: inp.ersOvertake,
       ersMode: localErsMode,
       drs: manualDrs,
       brakeBias,
       gear: assists.gearbox === 'manual' ? manualGear : undefined,
       tc: assists.tc,
       abs: assists.abs,
       pitAssist: assists.pitAssist,
       help: assists.help,
      };
   const sig = JSON.stringify(input);
   const changed = sig !== lastControlSignature;
   const steerSign = Math.sign(input.steer);
   const reversed = steerSign !== lastSentSteerSign && steerSign !== 0;
   const immediateLocal = Boolean(room.local && FEEL.switches.lowLatencyLocal);
   const minGap = immediateLocal ? 0 : reversed ? 0 : changed ? 33 : 600;
   if (now - lastControlSentAt >= minGap) {
    lastControlSentAt = now;
    lastControlSignature = sig;
    lastSentSteerSign = steerSign;
    conn.send({type: 'control', input});
   }
  }

  // Step local physics directly inside requestAnimationFrame with smooth continuous field & sub-tick projection
  const localFrame = room.local && FEEL.switches.lowLatencyLocal && !replay.active && conn.stepLocal
   ? conn.stepLocal(now)
   : null;

  const latestState = conn.state;
  // Render 3D world from authoritative interpolated room state (or Instant Replay)
  if(!latestState){
   const disconnected=['RACE EXPIRED','INVALID LIVE INVITATION','DISCONNECTED'].includes(conn.status);
   setTextIfChanged(loadingText,disconnected?'This race is no longer available.':conn.status==='RECONNECTING'?'Reconnecting to race…':'Connecting to race room & loading 3D circuit…');
   loadingHome.toggleAttribute('hidden',!disconnected);
  }else{
   let renderedRace = localFrame ?? interpolate(latestState, conn.received, now);
   if (replay.active) {
    const frame=replay.sample(now);
    if(frame)renderedRace=frame;
    else el('drive-live-exit').click();
   }

   const driver=renderedRace.cars[seat];
   const picture=finishPicture(renderedRace,track);
   const watchingFinish=!replay.active&&sinceLine(driver,renderedRace.time)>2.2;
   const servicing=!replay.active&&driver.pit==='stopped';
   if(!servicing)keepDrivingView=false;
   // Give the driver the view back while the jacks are coming down. A
   // camera override lasts for the whole stop, including a long repair.
   const cutToCrew=servicing&&!keepDrivingView&&!reduceMotion.matches&&feelPrefs.motionIntensity>0&&
    (cameraKind==='tcam'||cameraKind==='chase')&&!polled.lookBack&&serviceClock(driver)<2.23;
   if(cutToCrew!==showingCrew){
    showingCrew=cutToCrew;
    el('drive-cam-label').textContent=showingCrew?'PIT BOX':CAMERA_LABELS[cameraKind];
    if(showingCrew)tcam.hide();
   }
   if(!replay.active){
    const gap=driver.pit==='exit'?boxGap(track,driver.distance,pitBox(track,seat)):0;
    const show=servicing||(driver.pit==='exit'&&driver.pitTime>0&&gap>=0&&gap<7);
    pitTiming(show?{car:driver,entry:playerEntry(seat),gap}:undefined,serviceDock);
   }
   el('drive-rear-chip').toggleAttribute('hidden',!polled.lookBack||menuOpen||replay.active);
   const spotting=!menuOpen&&!replay.active&&!polled.lookBack&&renderedRace.phase==='racing'&&
    driver.finishTime===null&&driver.pit==='none'&&currentDriverMode(latestState)==='human';
   if(spotter.hidden===spotting)spotter.hidden=!spotting;
   if(spotting){
    const near=proximity(renderedRace,seat,track);
    setAttributeIfChanged(spotLeft,'data-state',near.left);
    setAttributeIfChanged(spotRight,'data-state',near.right);
    if(spotBrake.hidden===near.brake)spotBrake.hidden=!near.brake;
   }
   if(scene)try{
    scene.setLookBack(polled.lookBack&&!menuOpen&&!replay.active);
    const hide=!replay.active&&!watchingFinish&&cameraKind==='nose'?seat:null;
    if(presentedScene!==scene||hiddenCar!==hide){
     scene.setHideCar(hide);hiddenCar=hide;presentedScene=scene;
    }
    const desiredCam=watchingFinish?'broadcast':cutToCrew?'pits':resolveSceneCamera();
    if(scene.selectedCamera!==desiredCam)scene.setMode(desiredCam,cutToCrew?seat:undefined);
    scene.render(picture,now,replay.playback);
    if(replay.active)pitTiming(scene.activeCamera==='pits'?scene.pitVisit:undefined);
    voiceLine.show(scene.canvas,now);
   }catch(error){
    sceneFailed=true;scene.dispose();scene=undefined;presentedScene=undefined;
    console.warn('Could not draw the cockpit view',error);
   }

   audio.update(picture, seat, track, {
    camera: scene?.ready ? scene.activeCamera : cameraKind, visible: !document.hidden, connected: replay.active || conn.status === 'CONNECTED',
    replay: replay.active, paused: menuOpen || replay.paused,
    listener: scene?.ready ? scene.audioPose : undefined,
    elevation: scene?.ready ? scene.audioElevation : undefined,
   });
   if (!replay.active && renderedRace.phase === 'racing' && !menuOpen && currentDriverMode(latestState) === 'human') {
    const car = renderedRace.cars[seat];
    // Manual upshift audio cue
    if (assists.gearbox === 'manual') {
     if (car.throttle > .45 && car.brake < .05 && car.rpm >= 11850 && car.gear < 8 && shiftBeepedGear !== car.gear) {
      shiftBeepedGear = car.gear;
      audio.playTone('shift');
     } else if (car.rpm < 11000) {
      shiftBeepedGear = 0;
     }
    }
    // Layered collision feedback (visual impact edge flash + high-priority impact rumble)
    const hit = car.lastImpact;
    if (hit && hit.time !== lastSeenImpactTime && renderedRace.time >= hit.time && renderedRace.time - hit.time < .45) {
     lastSeenImpactTime = hit.time;
     const force = Math.sqrt(clamp(hit.strength ?? .28, 0, 1));
     controls.haptic('impact', force);
     if (FEEL.motionIntensity > 0 && force > .22) {
      const flash = el('drive-impact-flash');
      flash.dataset.side = !hit.side ? 'front' : hit.side < 0 ? 'left' : 'right';
      for (const animation of flash.getAnimations()) animation.cancel();
      flash.animate([{opacity: force * FEEL.motionIntensity}, {opacity: 0}],
       {duration: 135 + force * 235, easing: 'ease-out'});
     }
    }
    // Meaningful event-specific haptics for kerbs, surfaces, lockup, and wheelspin
    const surf = surfaceAt(track, car.distance, car.offset, car.pit);
    const kerb = Math.max(kerbHeight(track, car.distance, car.offset - .82), kerbHeight(track, car.distance, car.offset + .82));
    if (car.lockup && car.lockup > 0.12) {
     controls.haptic('lockup', car.lockup);
    } else if ((surf === 'gravel' || surf === 'grass') && car.speed > 8) {
     controls.haptic('offtrack', surf === 'gravel' ? 0.95 : 0.65);
    } else if (kerb > 0.015 && car.speed > 10 && now - lastKerbHapticAt > 55) {
     lastKerbHapticAt = now;
     controls.haptic('kerb', clamp(kerb * 10, 0.35, 1));
    } else if (car.wheelspin && car.wheelspin > 0.22) {
     controls.haptic('wheelspin', car.wheelspin);
    }
   }

   if (now - lastHudAt >= 50) {
    lastHudAt = now;
    updateHud(latestState, renderedRace, now);
   }
  }
 }

 function onVisibility(){
  if(disposed)return;
  replay.suspend();
  audio.setVisible(!document.hidden && !hidden());
  if(hidden()){
   cancelAnimationFrame(frameId);frameId=0;
  }else if(!frameId){
   lastFrameAt=performance.now();
   frameId=requestAnimationFrame(tick);
  }
 }
 document.addEventListener('visibilitychange',onVisibility);
 if(embedded)document.addEventListener('mcp-visibility',onVisibility);
 onVisibility();

 return {
  get connection() { return conn; },
  suspend3D:()=>{
   if(!embedded)return;
   cancelAnimationFrame(frameId);frameId=0;
   scene?.dispose();scene=undefined;
   presentedScene=undefined;sceneFailed=false;
   audio.setVisible(false);
  },
  dispose: () => {
   if(disposed)return;
   disposed = true;
   lifetime.abort();
   document.removeEventListener('visibilitychange',onVisibility);
   document.removeEventListener('mcp-visibility',onVisibility);
   cancelAnimationFrame(frameId);
   window.removeEventListener('keydown', onKeyDown);
   eventLog?.dispose();
   clearTimeout(feedbackTimer);stopAssists();controls.dispose();
   unbindMusic();
   audio.dispose();
   tcam.dispose();radio.dispose();driverRadio?.dispose();replay.close();
   Reflect.deleteProperty(window,'__raceState');Reflect.deleteProperty(window,'__driveDebug');
   voiceLine.hangUp();
   conn.close();
   scene?.dispose();scene=undefined;app.replaceChildren();elements.clear();
   document.body.classList.remove('drive-active');
  },
 };
}
