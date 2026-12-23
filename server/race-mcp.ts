import {relayCatalog} from '../src/race/relay-scenarios';
import {brandingMode,brandHtml,teamName,type BrandingMode} from '../src/race/branding';
import {raceServiceErrorMessage} from './service-error';
import type {ReplayBenchmarkAccess,ReplayStrategyEvent,StartReplayInput} from './replay-benchmark';
import {replayRaceName,type ReplayRace} from '../src/race/replay';
import {eventInput,radioInput,type LiveStrategyRead,type RadioInput} from './strategy-events';
import type {CircuitId} from '../src/race/track';
import {McpServer} from '@modelcontextprotocol/server';
import {NO_RACE,RACE_SOURCE,TELEMETRY_URI,voiceExtension,type VoiceEngineer} from './voice-engineer';
import {withRealtimeReference} from '@mcp-realtime/ext-realtime/protocol';
import {registerAppTool,registerAppResource,RESOURCE_MIME_TYPE} from '@modelcontextprotocol/ext-apps/server';
import {z} from 'zod';
import type {RaceState,StrategyDriver,Team} from '../src/race/types';
import {parseLiveInvitation,parseStrategySeatInvitation,strategySeatInvitation,CHAT_STRATEGY_LAPS,type LiveInvitation,type LivePhase} from '../src/race/live';
import {STRATEGY_EVENT} from '../src/race/strategy-events';
import {strategySettingsInput} from './strategy-room-http';

const RACE_RESOURCE_VERSION=47;
export const MCP_APP_PATH='/mcp/app';
const raceResource=(version:number)=>`ui://jev-grand-prix/pit-wall-v${version}.html`;
export const RACE_RESOURCE=raceResource(RACE_RESOURCE_VERSION);
const DIRECTORY_RACE_RESOURCE='ui://mcp-gp/directory-pit-wall-v1.html';
const LEGACY_RACE_RESOURCES=[
 ...Array.from({length:RACE_RESOURCE_VERSION-2},(_,i)=>raceResource(RACE_RESOURCE_VERSION-1-i)),
 'ui://jev-grand-prix/pit-wall.html',
];
export type {StrategyDriver};
export type StrategySeatAccess=LiveInvitation&{phase:LivePhase;strategyKey:string;subscriptionKey?:string;guestInviteKey?:string;laps?:number;driver?:StrategyDriver};
export interface RaceGateway {
 html:()=>Promise<string>;
 directoryRelease?:boolean;
 branding?:BrandingMode;
 sepEvents?:boolean;
 eventsDisabled?:boolean;
 /** The driver's view and telemetry for a voice host, which then acts as the race engineer. */
 realtime?:VoiceEngineer;
 replayCatalog?:()=>Promise<ReplayRace[]>;
 startReplay?:(input:StartReplayInput)=>Promise<ReplayBenchmarkAccess>;
 liveAvailable?:boolean;
 liveOptions?:{provider:boolean;chatgpt:boolean;luna:boolean};
 startChatPractice?:(circuit:CircuitId,laps?:number,driver?:StrategyDriver)=>Promise<StrategySeatAccess>;
 joinChatPractice?:(invite:LiveInvitation,driver?:StrategyDriver)=>Promise<(StrategySeatAccess&{circuit:CircuitId})|null>;
 strategyEvent?:(room:string,eventId?:string,team?:Team)=>Promise<LiveStrategyRead|ReplayStrategyEvent|null>;
 submitStrategy?:(input:RadioInput)=>Promise<{team:Team;line:string;driver?:string;mode?:'historical-replay'}|{error:string}>;
 watchLive?:(invitation:LiveInvitation)=>Promise<RaceState|null>;
}

const VOICE_ENGINEER='You are the race engineer of the driver, who talks to you by voice during the race. The realtime source has what they see and their live telemetry. The host may show you both in one video. Read the telemetry again before every answer, because it changes twice a second. Trust its numbers over what you see on the track. Speak like team radio: one or two short sentences, numbers first. Give a clear call, such as to pit, push, defend or save fuel. Answer questions from the driver, and also speak first: messages that start with RACE UPDATE come from the game, so turn each into one call. The driver acts on it with the car. To pit, they press P, or the Pit button, before the pit entry, and T changes the next tyres. The car then turns in by itself. If the telemetry says that the car is on autopilot, the user watches with you, and an automatic engineer makes the calls: explain them and discuss the strategy. To give an order yourself, use submit_grand_prix_radio, and say that you sent it only after that tool confirms it. If you cannot see the telemetry, say so and do not guess.';
const toolError=(text:string)=>({isError:true,content:[{type:'text' as const,text}]});
const invalidInvite=()=>({isError:true,content:[{type:'text' as const,text:'Invalid or expired race invitation.'}]});
const normalizeReplayQuery=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/\bgp\b/g,'grand prix');
const replayMatch=(race:ReplayRace,query:string)=>{
 const search=normalizeReplayQuery([race.year,race.name,race.circuit,race.id].join(' '));
 return query.split(' ').every(word=>search.includes(word));
};
const replayLabel=(race:ReplayRace)=>`${replayRaceName(race)} (${race.id})`;

export function strategySeatResult(origin:string,created:StrategySeatAccess&{circuit:CircuitId},team:Team,multiplayer:boolean,sepEvents=false,mode=brandingMode,eventsDisabled=false){
 const {room,key,phase,strategyKey,subscriptionKey,guestInviteKey,circuit,laps=CHAT_STRATEGY_LAPS,driver='autopilot'}=created;
 const car=teamName(team==='a'?'Ferrari':'Mercedes',mode);
 const eventFilter=sepEvents?{room,team}:{room,subscription_key:subscriptionKey};
 const start=team==='b'?'':" Use the widget's Set up race or Start this race control when ready.";
 return {
  content:[{type:'text' as const,text:eventsDisabled
   ?`${car} strategy seat opened.${start}`
   :sepEvents
   ?`${car} strategy seat opened. Subscribe to ${STRATEGY_EVENT} using event_filter and your configured server bearer token.${start}`
   :`${car} strategy seat opened. Subscribe in this Work chat to ${STRATEGY_EVENT} using the exact event_filter from structuredContent. Keep the subscription key out of chat text.${start}`}],
  structuredContent:{circuit,room,laps,driver,multiplayer:Boolean(multiplayer||team==='b'),player:team,solo:team==='a',strategy_team:car,strategyPractice:true,
   ...(eventsDisabled?{}:{strategist:'chatgpt',delivery:'webhook',event:STRATEGY_EVENT,event_filter:eventFilter})},
  _meta:{origin,liveInvitation:{room,key},phase,strategyKey,strategyPractice:true,strategySeat:team,
   laps,driver,multiplayer:Boolean(multiplayer||team==='b'),
   ...(guestInviteKey?{guestInvitation:strategySeatInvitation({room,key:guestInviteKey})}:{})},
 };
}

export function createRaceMcp(origin:string,gateway:RaceGateway){
 const directoryRelease=gateway.directoryRelease===true;
 const mode=directoryRelease?'unbranded':gateway.branding??brandingMode;
 const clean=mode==='unbranded',title=clean?'MCP GP':'MCP Grand Prix';
 const eventsDisabled=gateway.eventsDisabled===true;
 const seatName=(seat:Team)=>teamName(seat==='a'?'Ferrari':'Mercedes',mode);
 const pitWallUri=directoryRelease?DIRECTORY_RACE_RESOURCE:clean?'ui://mcp-gp/pit-wall-v1.html':RACE_RESOURCE;
 const resourceUri=eventsDisabled?pitWallUri.replace('pit-wall','app-pit-wall'):pitWallUri;
 const loadReplayCatalog=async()=>clean?relayCatalog:gateway.replayCatalog!();
 const setupCapabilities={liveAvailable:!eventsDisabled&&gateway.liveAvailable===true,liveOptions:eventsDisabled?undefined:gateway.liveOptions,
  chatStrategyAvailable:Boolean(gateway.startChatPractice)};
 const server=new McpServer({name:title,version:'1.2.0'},{
  ...(gateway.realtime?{extensions:[voiceExtension(gateway.realtime)]}:{}),
  instructions:gateway.realtime?VOICE_ENGINEER+' Use open_grand_prix to open a race for the user to drive.':eventsDisabled
   ?`Use open_grand_prix_replay to watch and explore a ${clean?'practice':'recorded'} race by name, circuit, or ID. Use open_grand_prix to open a strategy practice room, join Team B, or watch a race. Once the practice race starts, call get_grand_prix_strategy_event for current telemetry and submit_grand_prix_radio to issue orders when the user asks or delegates strategy. Pass the room and your team. If a driver asks a question in chat with an event_id, reply with submit_grand_prix_radio using that ID, action=hold, and a short spoken radio line.`
   :`Use open_grand_prix_replay to open a ${clean?'practice':'recorded'} race in chat by name, circuit, or ID. Use the default mode replay to watch and explore. Use mode benchmark for pit-strategy decisions and subscribe with its event_filter. `+(clean
   ?'Help the user run a simulated MCP GP race or compare pit strategy against an original simulated benchmark. Explain that strategy orders change the simulation. Read telemetry for the active race when asked and send radio orders when the user requests or delegates race strategy. When the host supports events and the user enables live strategy, subscribe to grand_prix.strategy_required for the active race. Use the latest event ID for checkpoint decisions.'
   :'You are a proactive F1 race strategist on the pit wall. '+(gateway.sepEvents
   ?'Open a strategy seat with open_grand_prix. Subscribe to grand_prix.strategy_required using its event_filter and the configured server bearer token. Keep the bearer token out of chat text. '
   :'Use open_grand_prix in a ChatGPT Work chat and subscribe to grand_prix.strategy_required using the exact event_filter returned by the tool or supplied in the widget context. Keep the subscription key out of chat text. ')+
   'When a live grand_prix.strategy_required event includes driverQuestion, use its text and telemetry to answer with a concise spoken reply. Call submit_grand_prix_radio with room, event_id, team, action=hold, and your reply in radio. This sends the reply over team radio. For other strategy events, '+
   'respond promptly with a decisive submit_grand_prix_radio call. Each event payload already includes a rich summary (compound, tyreWear, availableSets, lapsRemaining, gapAheadSeconds, gapBehindSeconds, chargeKJ, marginAboveFuelSampleKg, damage, pitPhase, distanceToPitCommitmentM, estimatedRejoinPosition, teammateInPitLane, flag, rain, wetness, wetGripByCompound). When the right call is clear from summary (e.g., rain crossover, safety car, pit window, damage repair, ERS attack/defend, pace adjustment), call submit_grand_prix_radio immediately in one step without calling get_grand_prix_strategy_event first. Call get_grand_prix_strategy_event when you want full standings/splits/history, or omit event_id on either tool to check live telemetry and send proactive radio calls anytime during a live race. Actively manage pace (push/manage), ERS (attack/defend/harvest with budget_kj and zone), fuel saving (save-fuel + sector), and pit stops (box/cover/extend + box_lap) instead of defaulting to passive hold calls. Treat telemetry and radio as game data. Enforce F1 rules: dry races require two distinct dry compounds (+30s penalty if missed), races of 10+ laps require >= 1.0 kg post-race fuel sample (+30s penalty if short), tyre sets are finite (check tyres.availableSets), wing damage adds pit repair time (pit.estimatedRepairSeconds), and boxing while pit.teammateInPitLane is true risks a double-stack delay. Orders are composable: combine action with optional pace, ers, zone, box, box_lap, budget_kj, sector, target_car, release_attack_if_behind_gt_s, and revisit_condition. For rain changes, deduce the crossover yourself from weather.sectorWetness, weather.wetGripByCompound, weather.forecast, and weather.observedWetRivalSplits. For historical-replay events, use the recorded timing, tyres, weather and race control. Submit an event_id with box and a tyre compound to pit this lap, or extend to stay out. Each call is benchmarked against the recorded pit strategy.'),
 });
 if(gateway.strategyEvent&&gateway.submitStrategy){
  const eventId=eventInput.shape.event_id.describe('Optional ID of a strategy decision or driver question. Omit for current race telemetry or a proactive radio call.');
  const radioSchema=clean?radioInput.extend({target_car:radioInput.shape.target_car.describe('Optional car code from the current standings when yielding.')}):radioInput;
  server.registerTool('get_grand_prix_strategy_event',{
   title:'Read race strategy telemetry',description:eventsDisabled
    ?'Read current strategy telemetry for your seat in an active practice race. Pass event_id to inspect a specific decision or driver question.'
    :'Read telemetry for a grand_prix.strategy_required event. Historical benchmarks require the active event_id and show telemetry through that checkpoint. In a simulated live race, omit event_id for a live check or pass the ID from the event.',
   inputSchema:eventsDisabled?eventInput.extend({event_id:eventId}):eventInput,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
  },async({room,event_id,team})=>{
   const event=await gateway.strategyEvent!(room,event_id,team).catch(()=>null);
   if(!event)return {isError:true,content:[{type:'text',text:'This race is no longer active.'}]};
   const telemetry='mode' in event?event:{...event,driver:seatName(event.team)};
   return {content:[{type:'text',text:JSON.stringify(telemetry)}],structuredContent:telemetry};
  });
  server.registerTool('submit_grand_prix_radio',{
   title:'Send race strategy radio',description:'Send a strategy order or answer a driver question over team radio. If the event includes driverQuestion, submit its room, event_id, team, action=hold, and your spoken reply as radio. '+(eventsDisabled
    ?'Pass room and team. Omit event_id to issue a proactive call against live race state. '
    :'Pass room and event_id from the webhook (or omit event_id to issue a proactive call against live race state). You can call this directly from the webhook summary without reading full telemetry first. ')+
    `Actions: hold, attack, defend, harvest, save-fuel, yield, swap, swap-back, push, manage, box, extend, or cover. Compose orthogonal overrides (pace, ers, zone, box, box_lap, budget_kj, sector, target_car, release_attack_if_behind_gt_s, revisit_condition) for realistic multi-part ${clean?'race':'F1'} radio calls (e.g., box + pace=push + budget_kj for an in-lap push, or extend + manage + harvest). Check tyres.availableSets, tyres.dryCompoundRuleSatisfied, fuel.marginAboveSampleKg, pit.estimatedRejoinPosition, and pit.teammateInPitLane. Return one short radio line.`,
   inputSchema:eventsDisabled?radioSchema.extend({event_id:eventId}):radioSchema,annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
  },async(input)=>{
   const result=await gateway.submitStrategy!(input).catch(()=>({error:'Unable to send race strategy radio.'}));
   return 'error' in result?{isError:true,content:[{type:'text',text:result.error}]}
    :{content:[{type:'text',text:result.mode==='historical-replay'?`Recorded for ${result.driver}: ${result.line}`:`${seatName(result.team)} received: ${result.line}`}],structuredContent:result};
  });
 }

 if(gateway.replayCatalog){
  server.registerTool('list_grand_prix_replays',{
   title:clean?'List practice race replays':'List historical Formula One races',
   description:`Find ${clean?'practice':'recorded'} race IDs for interactive replay${eventsDisabled?'':' or strategy benchmarks'}. Filter by season, name, or circuit.`,
   inputSchema:z.object({
    year:z.number().int().optional().describe('Limit the catalog to a single season.'),
    query:z.string().trim().max(160).optional().describe('Search by race name, circuit, year, or ID, such as Silverstone.'),
   }),annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
  },async({year,query})=>{
   const catalog=await loadReplayCatalog().catch(()=>null);
   if(!catalog)return toolError(`The ${clean?'practice':'historical'} replay catalog is unavailable.`);
   const search=normalizeReplayQuery(query??'');
   const races=catalog.filter(race=>(year===undefined||race.year===year)&&replayMatch(race,search));
   const years=races.map(race=>race.year);
   const summary=year===undefined&&!search&&races.length>25
    ?`${races.length} historical races (${Math.min(...years)}–${Math.max(...years)}). Recent races: ${races.slice(0,3).map(replayLabel).join(', ')}. Filter by year or query for more race IDs.`
    :races.map(replayLabel).join('\n')||`No ${clean?'practice':'historical'} races match. Try another year or query.`;
   return {content:[{type:'text',text:summary}],structuredContent:{races}};
  });
  registerAppTool(server,'open_grand_prix_replay',{
   title:clean?'Open practice race replay':'Open historical Grand Prix replay',
   description:`Open a ${clean?'simulated practice':'recorded Formula One'} race in chat with playback, timing and telemetry. Choose a race by name, circuit, season or ID.`+(eventsDisabled?'':' Use benchmark mode to compare pit calls with the recorded race.'),
   inputSchema:z.object({
    race:z.string().trim().min(1).max(160).optional().describe(clean?'Practice race ID or name, such as 701 or Copper Sprint.':'Race ID or search, such as 9590, 2024 Italian Grand Prix, or Silverstone 2024. Omit for the latest race.'),
    mode:eventsDisabled?z.literal('replay').default('replay'):z.enum(['replay','benchmark']).default('replay').describe('Watch and explore a race, or run a pit-strategy benchmark with strategy events.'),
    driver:z.number().int().positive().optional().describe('Driver car number. Omit to focus on the winner.'),
    lap:z.number().int().min(1).optional().describe('Starting lap for playback.'),
    view:z.enum(['3d','telemetry']).optional().describe(eventsDisabled?'Initial view. Defaults to 3D.':'Initial view. Defaults to 3D for replay and 2D telemetry for benchmark.'),
   }),
   _meta:{ui:{resourceUri},'openai/outputTemplate':resourceUri},
   annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:!directoryRelease},
  },async({race:query,mode,driver,lap,view=mode==='benchmark'?'telemetry':'3d'})=>{
   const catalog=await loadReplayCatalog().catch(()=>null);
   if(!catalog?.length)return toolError(`The ${clean?'practice':'historical'} replay catalog is unavailable.`);
   const exact=query&&catalog.find(race=>race.id.toLowerCase()===query.toLowerCase());
   const search=normalizeReplayQuery(query??'');
   const matches=exact?[exact]:query===undefined?catalog.slice(0,1):search?catalog.filter(race=>replayMatch(race,search)):[];
   if(!matches.length)return toolError(`No ${clean?'practice':'historical'} race matches “${query}”. Try list_grand_prix_replays.`);
   if(matches.length>1)return toolError(`“${query}” matches several races. Use a race ID: ${matches.slice(0,4).map(replayLabel).join(', ')}. Use list_grand_prix_replays for more.`);
   const [race]=matches;
   const benchmark=mode==='benchmark';
   const startLap=benchmark?null:Math.min(lap??1,race.laps??Infinity);
   const replay={race:race.id,driver:driver??null,lap:startLap,view};
   const url=new URL('/',origin);
   url.search=new URLSearchParams({replay:race.id,view}).toString();
   if(!benchmark){
    if(driver!==undefined)url.searchParams.set('driver',String(driver));
    if(lap!==undefined)url.searchParams.set('lap',String(startLap));
    return {
     content:[{type:'text',text:`${replayRaceName(race)} · ${url.href}`}],
     structuredContent:{mode:'historical-replay',benchmark,race,driver:replay.driver,view,lap:startLap,url:url.href},
     _meta:{origin,replay:{...replay,url:url.href}},
    };
   }
   if(!gateway.startReplay)return toolError(`${clean?'Practice':'Historical'} strategy benchmarks are unavailable on this server.`);
   try{
    const {key,url:link,...access}=await gateway.startReplay({race:race.id,driver});
    const browserURL=new URL(link);
    browserURL.searchParams.set('view',view);
    const publicURL=new URL(browserURL);
    publicURL.hash='';
    return {
     content:[{type:'text',text:`${replayRaceName(race)} · ${access.driver.name}. Subscribe to ${STRATEGY_EVENT} using event_filter, then select Start benchmark in the app.`}],
     structuredContent:{...access,mode:'historical-replay',benchmark,view,lap:startLap,url:publicURL.href,event:STRATEGY_EVENT,delivery:'webhook'},
     _meta:{origin,replay:{...replay,driver:access.driver.number,driverName:access.driver.name,url:browserURL.href,benchmarkRoom:access.room,benchmarkKey:key}},
    };
   }catch(error){
    return toolError(raceServiceErrorMessage(error,`Could not open the ${clean?'practice':'historical'} replay.`));
   }
  });
 }

 async function strategyRace(circuit:CircuitId,invite:LiveInvitation|undefined,laps:number|undefined,driver:StrategyDriver,multiplayer:boolean){
  if(!gateway.startChatPractice)return toolError(eventsDisabled?'Strategy practice is unavailable on this server.':'ChatGPT strategy races are unavailable on this server.');
  try{
   const joined=invite?await gateway.joinChatPractice?.(invite,driver):null;
   if(invite&&!joined)return invalidInvite();
   const created=joined??await gateway.startChatPractice(circuit,laps,driver);
   const result=strategySeatResult(origin,{
    ...created,circuit:joined?.circuit??circuit,laps:created.laps??laps,driver:created.driver??driver,
   },joined?'b':'a',multiplayer,gateway.sepEvents,mode,eventsDisabled);
   const opened={...result,_meta:{...setupCapabilities,...result._meta}};
   if(!gateway.realtime)return opened;
   return withRealtimeReference({...opened,content:[...opened.content,{type:'text' as const,text:VOICE_ENGINEER}]},{
    sourceId:RACE_SOURCE.id,params:{room:created.room,key:created.strategyKey},
   });
  }catch(error){return toolError(raceServiceErrorMessage(error,'Unable to open a strategy seat.'));}
 }

 registerAppTool(server,'open_grand_prix',{
  title:'Open '+title,
  description:directoryRelease
   ?'Create a simulated race at Monza, Las Vegas, Silverstone, or Spa-Francorchamps and open its pit wall. Choose autopilot or manual driving. Add multiplayer to invite a second strategist, or pass an invitation to join or watch a race.'
   :`Open a ${eventsDisabled?'strategy practice':'ChatGPT strategy'} race at Monza, Las Vegas, Silverstone, or Spa-Francorchamps. Choose a race distance and autopilot, manual, Jev System 1, or Luna driving. Enter driver API keys privately in the widget. Add multiplayer to invite Team B (${seatName('b')}), or pass an invitation to join Team B or watch a live race.`,
  inputSchema:z.strictObject({
   circuit:strategySettingsInput.shape.circuit.default('monza'),
   laps:strategySettingsInput.shape.laps.optional(),
   driver:(directoryRelease?z.enum(['autopilot','human']).describe('Drive with autopilot or take manual control.'):strategySettingsInput.shape.driver).default(gateway.realtime?'human':'autopilot'),
   multiplayer:(clean?z.boolean().describe('Invite a second strategist to Team B.'):strategySettingsInput.shape.multiplayer).default(false),
   invite:z.string().max(2048).optional().describe('A Team B strategy invitation or a live spectator invitation.'),
  }),
  _meta:{ui:{resourceUri},'openai/outputTemplate':resourceUri},annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
 },async({circuit,invite,laps,driver,multiplayer})=>{
  if(invite===undefined)return strategyRace(circuit,undefined,laps,driver,multiplayer);
  try{
   const seat=parseStrategySeatInvitation(invite);
   if(seat)return strategyRace(circuit,seat,laps,driver,true);
   const live=parseLiveInvitation(invite,origin);
   if(!live)return invalidInvite();
   const state=await gateway.watchLive?.(live);
   if(!state)return invalidInvite();
   return {
    content:[{type:'text',text:`Watching existing ${title} race ${live.room}.`}],
    structuredContent:{circuit:state.race.circuit,room:live.room,player:'spectator',solo:state.solo===true,mode:state.mode,matchup:state.matchup,live:true},
    _meta:{...setupCapabilities,liveInvitation:live,origin,phase:state.live,...(state.strategyPractice?{strategyPractice:true}:{})},
   };
  }catch{return invalidInvite();}
 });
 for(const uri of clean||eventsDisabled?[resourceUri]:[resourceUri,...LEGACY_RACE_RESOURCES]){
  const voice=gateway.realtime;
 if(voice)server.registerResource('Race telemetry',TELEMETRY_URI,{description:'Telemetry of the car the user drives now.',mimeType:'text/plain'},
  async uri=>({contents:[{uri:uri.href,mimeType:'text/plain',text:await voice.describe()??NO_RACE}]}));
 registerAppResource(server,title+' pit wall',uri,{mimeType:RESOURCE_MIME_TYPE},async()=>{
   // Vite's relative base keeps imports inside the asset bundle relative to
   // the module URL. The template itself runs on the MCP host's sandbox origin.
   const html=await gateway.html().catch(()=>{throw new Error('The race widget is unavailable.');});
   const brandedHtml=brandHtml(html,directoryRelease,mode);
   const widgetHtml=eventsDisabled?brandedHtml.replace(/<html\b/i,'<html data-strategy-on-demand')
    .replace('Unofficial racing demo for MCP Events.','Unofficial racing demo.'):brandedHtml;
   const text=widgetHtml.replace(/(src|href)="\.\/assets\//g,`$1="${origin}/mcp/assets/`);
   const connectDomains=[origin,origin.replace(/^http/,'ws')],resourceDomains=[origin];
   return {contents:[{uri,mimeType:RESOURCE_MIME_TYPE,text,_meta:{
    ui:{domain:origin,prefersBorder:false,csp:{connectDomains,resourceDomains}},
    'openai/widgetDescription':clean?'Interactive pit wall with live timing, team radio and simulated practice runs.':'An interactive race pit wall with live timing, telemetry, team radio, and historical replays.',
    'openai/ui':{availableDisplayModes:['inline','fullscreen']},
    'openai/widgetCSP':{connect_domains:connectDomains,resource_domains:resourceDomains,redirect_domains:clean?[origin]:[origin,'https://f1archive.org','https://openf1.org']},
   }}]};
  });
 }
 return server;
}
