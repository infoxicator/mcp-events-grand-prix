import {createEngineerUpdates,engineerBrief,type EngineerPrompt} from './engineer-prompts';
import {describeTelemetry} from './race-telemetry';
import type {ClientMessage,DriverControlMode,Race,RaceState,ServerMessage,Team} from './types';

const VIEW={width:960,height:540,fps:15,bitrate:2_000_000};
// From the MCP `realtime` extension. Its library would add a schema validator to this page.
const DATA_CHANNEL_LABEL='mcp-realtime';
const TELEMETRY_MS=500;
const GATHER_MS=1500;
// The page gets no new state then, for example because its window is hidden.
const OFFLINE=['PAUSED','RECONNECTING','DISCONNECTED','RACE EXPIRED','CONNECTING'];
const PAUSED='RACE ENGINEER\nStatus: No live telemetry now. The race window is hidden or lost its connection. Do not use earlier numbers.';

interface VoiceLineOptions{
 team:Team;
 state:()=>RaceState|null;
 status:()=>string;
 send:(message:ClientMessage)=>void;
 /** Whether the chat already has the engineer's instructions. Undefined while that can still happen. */
 briefed?:()=>boolean|undefined;
}

/**
 * The driver's end of a line to a voice assistant, which is the race engineer. The server only passes on
 * the offer and the answer. The view of the track and the telemetry go straight from this page to the host.
 */
export function createVoiceLine({team,state,status,send,briefed:inChat}:VoiceLineOptions){
 let line:{peer:RTCPeerConnection;channel?:RTCDataChannel;timer?:ReturnType<typeof setInterval>}|undefined;
 let view:{context:CanvasRenderingContext2D;track:MediaStreamTrack}|undefined;
 let connected=false,drawnAt=0;

 function announce(){send({type:'voice-line',connected});}
 function hangUp(){
  if(!line)return;
  const {peer,channel,timer}=line;
  line=undefined;
  clearInterval(timer);
  if(channel?.readyState==='open')try{channel.send(JSON.stringify({kind:'ended',reason:'source_ended'}));}catch{/* The host sees the connection close. */}
  view?.track.stop();view=undefined;
  // Closing at once would drop the message.
  setTimeout(()=>peer.close(),200);
  if(connected){connected=false;announce();}
 }

 function openView(){
  const canvas=document.createElement('canvas');
  canvas.width=VIEW.width;canvas.height=VIEW.height;
  const context=canvas.getContext('2d',{alpha:false})!;
  // Without this, a host that joins before the first drawn frame gets no video at all.
  context.fillRect(0,0,VIEW.width,VIEW.height);
  const track=canvas.captureStream(VIEW.fps).getVideoTracks()[0];
  track.contentHint='motion';
  view={context,track};
  return track;
 }

 function startTelemetry(opened:NonNullable<typeof line>,channel:RTCDataChannel){
  let seq=0,last='';
  const nextUpdate=createEngineerUpdates(team);
  /** A host that lets this race speak first gives it to the model as a message. Another host ignores it. */
  const say=({text,brief,ttlMs}:EngineerPrompt)=>channel.send(JSON.stringify({kind:'app',payload:{type:'voice:say',text,...(brief?{brief}:{}),ttlMs}}));
  let briefed=false;
  const speak=(race:Race,mode?:DriverControlMode)=>{
   const told=inChat?inChat():false;
   if(told)briefed=true;
   else if(told===false&&!briefed){briefed=true;say({text:engineerBrief(race,team,mode),brief:true,ttlMs:60_000});}
   // The instructions come first, and the chat may still refuse them.
   if(told===undefined)return;
   const update=nextUpdate(race);
   if(update)say(update);
  };
  const report=()=>{
   const current=state(),race=current?.race;
   if(line!==opened||channel.readyState!=='open'||!race)return;
   const paused=OFFLINE.includes(status())&&race.phase!=='finished';
   if(!paused)speak(race,current.driverMode?.[team]);
   const text=paused?PAUSED:describeTelemetry(race,team,current.driverMode?.[team]);
   if(text===last)return;
   last=text;
   channel.send(JSON.stringify({kind:'observation',seq:++seq,content:[{type:'text',text}]}));
  };
  opened.channel=channel;
  opened.timer=setInterval(report,TELEMETRY_MS);
  connected=true;announce();
  report();
 }

 async function answer({id,sdp,iceServers}:Extract<ServerMessage,{type:'voice-offer'}>){
  // One engineer at a time. A new one takes over.
  hangUp();
  const peer=new RTCPeerConnection({iceServers:iceServers??[{urls:'stun:stun.cloudflare.com:3478'}]});
  const opened:NonNullable<typeof line>=line={peer};
  const hungUp=()=>{if(line===opened)hangUp();};
  try{
   peer.ondatachannel=({channel})=>{
    if(channel.label!==DATA_CHANNEL_LABEL||opened.channel){channel.close();return;}
    channel.onclose=hungUp;
    if(channel.readyState==='open')startTelemetry(opened,channel);
    else channel.onopen=()=>startTelemetry(opened,channel);
   };
   peer.onconnectionstatechange=()=>{if(peer.connectionState==='failed'||peer.connectionState==='closed')hungUp();};
   await peer.setRemoteDescription({type:'offer',sdp});
   const video=peer.getTransceivers().find(({receiver})=>receiver.track.kind==='video');
   if(video){
    // Only VP8, which also keeps the answer below the size limit of a room message.
    const codecs=RTCRtpReceiver.getCapabilities('video')?.codecs.filter(({mimeType})=>/^video\/(vp8|rtx)$/i.test(mimeType));
    if(codecs?.length)video.setCodecPreferences(codecs);
    video.direction='sendonly';
    await video.sender.replaceTrack(openView());
   }
   await peer.setLocalDescription();
   if(video){
    const parameters=video.sender.getParameters();
    for(const encoding of parameters.encodings)encoding.maxBitrate=VIEW.bitrate;
    parameters.degradationPreference='maintain-resolution';
    await video.sender.setParameters(parameters).catch(()=>{});
   }
   if(peer.iceGatheringState!=='complete')await new Promise<void>(resolve=>{
    const timer=setTimeout(resolve,GATHER_MS);
    peer.addEventListener('icegatheringstatechange',()=>{if(peer.iceGatheringState==='complete'){clearTimeout(timer);resolve();}});
   });
   if(line!==opened)throw new Error('Another engineer connected.');
   send({type:'voice-answer',id,sdp:peer.localDescription!.sdp});
  }catch(error){
   hungUp();
   send({type:'voice-answer',id,error:String(error instanceof Error?error.message:error).slice(0,200)});
  }
 }

 return {
  announce,answer,hangUp,
  /** Call this right after the scene is drawn, because a WebGL canvas is empty later. */
  show(canvas:HTMLCanvasElement,now:number){
   if(!view||!connected||now-drawnAt<1000/VIEW.fps-4||!canvas.width||!canvas.height)return;
   drawnAt=now;
   const scale=Math.max(VIEW.width/canvas.width,VIEW.height/canvas.height);
   const width=canvas.width*scale,height=canvas.height*scale;
   view.context.drawImage(canvas,(VIEW.width-width)/2,(VIEW.height-height)/2,width,height);
  },
 };
}
