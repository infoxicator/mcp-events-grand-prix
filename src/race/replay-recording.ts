import type {Car,Race,Team} from './types';
import {classification} from './grid';
import type {ReplayClip} from './instant-replay';

export interface Recording {
 history:Race[];
 replay:Race[];
 bestReplayScore:number;
 captureUntil:number;
 finishClip?:{frames:Race[];time:number;winner:number};
}
export function newRecording():Recording{
 return {history:[],replay:[],bestReplayScore:0,captureUntil:0};
}

const mm=(n:number)=>Math.round(n*1000)/1000;
const hundredths=(n:number)=>Math.round(n*100)/100;

// Driver intent text, instructions from the radio, and contact cooldowns can
// be arbitrarily long. None of them affect the pictures or the timing tower.
function filmedCar(c:Car&{impactTimes?:Record<string,number>}):Car{
 const {impactTimes,lastDriverReport,...car}=c;
 return {
  ...car,distance:mm(c.distance),offset:mm(c.offset),speed:hundredths(c.speed),
  steering:Math.round(c.steering*10000)/10000,heading:Math.round(c.heading*10000)/10000,
  lateralVelocity:mm(c.lateralVelocity),acceleration:hundredths(c.acceleration),lateralG:mm(c.lateralG),
  wear:Math.round(c.wear*10000)/10000,temperature:hundredths(c.temperature),fuel:hundredths(c.fuel),ers:hundredths(c.ers),
  eligible:[...c.eligible],lapTimes:[],splits:[...c.splits],bestSectors:[...c.bestSectors],splitColours:[...c.splitColours],
  intent:{...c.intent,reply:''},instruction:{...c.instruction,line:''},
  damage:c.damage?[...c.damage]:undefined,lastImpact:c.lastImpact?{...c.lastImpact}:undefined,
  compoundsUsed:c.compoundsUsed?.slice(),tyreSets:c.tyreSets?{...c.tyreSets}:undefined,
 };
}

function snapshot(r:Race):Race{
 return {
  ...r,cars:{a:filmedCar(r.cars.a),b:filmedCar(r.cars.b)},
  field:r.field.map(f=>({
   distance:mm(f.distance),offset:mm(f.offset),speed:hundredths(f.speed),
   finishTime:f.finishTime,service:hundredths(f.service),compound:f.compound,
   ...(f.totalStop!==undefined?{totalStop:hundredths(f.totalStop)}:{}),
   ...(f.damage&&f.pit==='stopped'?{damage:[...f.damage]}:{}),
   ...(f.lineSpeed!==undefined?{lineSpeed:hundredths(f.lineSpeed)}:{}),
   ...(f.pit&&f.pit!=='none'?{pit:f.pit}:{}),
   ...(f.previousCompound&&f.pit&&f.pit!=='none'?{previousCompound:f.previousCompound}:{}),
   ...(f.impactYaw?{impactYaw:mm(f.impactYaw)}:{}),
   ...(f.pitHeading?{pitHeading:mm(f.pitHeading)}:{}),
   ...(f.releaseDelay!==undefined?{releaseDelay:hundredths(f.releaseDelay)}:{}),
   ...(f.lastImpact&&r.time-f.lastImpact.time<=5?{lastImpact:{...f.lastImpact}}:{}),
  }) as Race['field'][number]),
  control:r.control?{...r.control,safetyCar:r.control.safetyCar?{...r.control.safetyCar}:undefined,
   ...(r.control.sectorWetness?{sectorWetness:[...r.control.sectorWetness] as [number,number,number]}:{})}:undefined,
  fastest:r.fastest?{...r.fastest}:null,events:[],radio:[],
 };
}

function feature(car:Car,previous:Car|undefined,time:number){
 if(!previous||car.finishTime!==null)return 0;
 const hit=car.lastImpact;
 if(hit&&hit.time!==previous.lastImpact?.time&&hit.time<=time&&time-hit.time<.1){
  const energy=hit.strength??0;
  // A light touch should never replace a clean pass. A heavy strike can.
  if(energy>=.09)return 48+78*energy;
 }
 if(previous.pit==='stopped'&&car.pit==='exit')return 46;
 if(previous.pit!=='stopped'&&car.pit==='stopped')return 44;
 return 0;
}

// The first physical finisher may have a time penalty. Keep enough history
// to cut to a later winner, without recording the whole wait for the field.
function captureFinish(buffer:Recording,frame:Race,previous?:Race){
 const clip=buffer.finishClip;
 if(!previous||frame.cars.a.finishTime!==previous.cars.a.finishTime||frame.cars.b.finishTime!==previous.cars.b.finishTime||
    frame.field.some((car,i)=>car.finishTime!==previous.field[i]?.finishTime)){
  const first=classification(frame)[0];
  if(first.car.finishTime!==null&&first.entry.number!==clip?.winner){
   buffer.finishClip={frames:buffer.history.slice(-88),time:frame.time,winner:first.entry.number};
   return;
  }
 }
 if(clip&&frame.time<=clip.time+1.8)clip.frames.push(frame);
}

/** One compact snapshot at 15 Hz, shared by the clips. Inspect for a pass
 * every tick so a lead change between recorded frames cannot be missed. */
export function recordReplay(buffer:Recording,race:Race,oldLeader:Team){
 const lastTick=buffer.history.at(-1)?.tick;
 const chequered=race.phase==='finished'&&lastTick!==race.tick;
 if(race.phase!=='racing'&&!chequered)return;
 const {a,b}=race.cars;
 const overtake=oldLeader!==race.leader&&a.finishTime===null&&b.finishTime===null&&a.pit==='none'&&b.pit==='none';
 const sample=chequered||race.tick%8===0;
 if(!sample&&!overtake)return;
 let score=overtake?100-Math.abs(a.distance-b.distance):0;
 const history=buffer.history,previous=history.at(-1);
 if(sample){
  const frame=snapshot(race);
  history.push(frame);
  if(history.length>120)history.shift();
  captureFinish(buffer,frame,previous);
  score=Math.max(score,feature(a,previous?.cars.a,race.time),feature(b,previous?.cars.b,race.time));
  // A collision in the pack can be the story even when neither human
  // seat was involved. Leave small touches out of the highlight reel.
  for(const car of frame.field){
   const hit=car.lastImpact;
   if(hit&&(hit.strength??0)>=.18&&hit.time>(previous?.time??-1)&&hit.time<=frame.time)
    score=Math.max(score,42+78*hit.strength!);
  }
  if(buffer.captureUntil>race.time){
   buffer.replay.push(frame);
   if(buffer.replay.length>165)buffer.replay.shift();
  }
 }
 if(score>buffer.bestReplayScore){
  buffer.bestReplayScore=score;
  buffer.replay=history.slice();
  buffer.captureUntil=race.time+3;
 }
}

export function rewindRecording(buffer:Recording,{tick,time}:Pick<Race,'tick'|'time'>){
 while(buffer.history.length&&buffer.history.at(-1)!.tick>tick)buffer.history.pop();
 if((buffer.replay.at(-1)?.tick??0)>tick||buffer.captureUntil>time){
  buffer.replay=[];buffer.bestReplayScore=0;buffer.captureUntil=0;
 }
 const clip=buffer.finishClip;
 if(clip){
  while(clip.frames.length&&clip.frames.at(-1)!.tick>tick)clip.frames.pop();
  if(clip.time>time){
   buffer.finishClip=undefined;
   // Reconstruct any earlier provisional winner in the retained branch.
   const history=buffer.history;
   buffer.history=[];
   for(const frame of history){
    const previous=buffer.history.at(-1);
    buffer.history.push(frame);
    captureFinish(buffer,frame,previous);
   }
  }
 }
}

export function recordedFrames(buffer:Recording,clip?:ReplayClip){
 if(clip==='finish')return buffer.finishClip?.frames??buffer.history;
 return clip!=='recent'&&buffer.replay.length?buffer.replay:buffer.history;
}

/** Reuse the serialized message on the wire. A large pileup can exceed the
 * WebSocket frame limit. Drop lead-in first, keeping the action and tail. */
export function replayMessage(frames:Race[]){
 const message={type:'replay' as const,frames};
 let raw=JSON.stringify(message);
 const maxBytes=1024*1024-1024;
 let bytes=new TextEncoder().encode(raw).length;
 while(bytes>maxBytes&&message.frames.length){
  const drop=Math.max(1,Math.ceil(message.frames.length*(1-maxBytes/bytes)));
  message.frames=message.frames.slice(drop);
  raw=JSON.stringify(message);
  bytes=new TextEncoder().encode(raw).length;
 }
 return {message,raw};
}
