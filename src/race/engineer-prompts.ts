import {playerEntry} from './grid';
import {compoundName} from './pit-call';
import {callsToMake,lapTime,type EngineerCall} from './race-telemetry';
import {observeStrategy} from './strategy-observation';
import {getTrack} from './track';
import type {DriverControlMode,Race,Team} from './types';

/** Something the engineer says first. A host drops it after `ttlMs`, because old news confuses a driver. */
export interface EngineerPrompt {text:string;brief?:boolean;ttlMs:number}

const PREFIX='RACE UPDATE: ';
/** The driver needs quiet between calls. Urgent news may come sooner. */
const GAP={urgent:6,normal:22};
/** Before the same kind of call may come again. A fight goes on for laps, and the driver knows about it. */
const REPEAT_S=75;
/** Once is enough for a rule that does not change. */
const ONCE=new Set<EngineerCall['kind']>(['must-stop']);
const URGENT=new Set<EngineerCall['kind']>(['safety-car','yellow','damage','wrong-tyre','last-stop']);
const seconds=(value:number)=>Math.abs(value).toFixed(1)+' s';

/** Makes ChatGPT the engineer. The app sends it into the chat when the race starts, so it speaks as the driver. */
export function engineerBrief(race:Race,team:Team,driverMode:DriverControlMode='human'):string{
 const driver=playerEntry(team),car=race.cars[team],driving=driverMode==='human';
 return [
  `You are my Formula 1 race engineer on team radio for this whole race. ${driving?'I am driving':'The car drives itself and I watch with you, as'} ${driver.name}, car ${driver.number}, at ${getTrack(race.circuit).name}, ${race.laps} laps, on ${compoundName(car.compound)} tyres.`,
  'In ChatGPT Voice, your video shows my view with live telemetry next to it. Read it again before every call, and trust its numbers.',
  `You have two jobs. First, answer my questions at once. Second, do not wait for questions: the game sends messages that start with "${PREFIX.trim()}". They come from the game, not from me. Turn each one into a radio call that tells me what matters and what to do now.`,
  'Sound like a real engineer: calm, direct, one or two short sentences, the key number first. For example: "Gap behind zero point eight. Defend into turn one." Never read out lists or the update itself, do not repeat a call, and do not end with a question unless you need my decision.',
  driving?'Give me a clear yes or no on pit stops. I press P to pit and T to change the tyres. With Pit Assist off I have to steer and brake into the box.':'An automatic engineer orders the stops. Explain its calls and what comes next.',
  'Start now with a radio check: one sentence with your plan for this race.',
 ].join('\n');
}

/** Watches the race for one engineer, and gives the next thing to say, if there is one. */
export function createEngineerUpdates(team:Team){
 let seen:{phase:Race['phase'];lap:number;pit:string;flag:string;box:boolean;position:number}|undefined;
 let moved:{position:number;since:number}|undefined;
 let lastAt=-Infinity;
 const said=new Map<string,number>();
 const waiting=new Map<string,{text:string;urgent:boolean;at:number}>();

 return function next(race:Race):EngineerPrompt|null{
  const car=race.cars[team];
  if(race.phase==='lobby'||race.phase==='lights'){
   seen=moved=undefined;lastAt=-Infinity;said.clear();waiting.clear();
   return null;
  }
  const o=observeStrategy(race,team),now=race.time,{telemetry,gaps,tyres,raceControl}=o;
  const position=telemetry.position,done=car.finishTime!==null||race.phase==='finished';
  const current={phase:race.phase,lap:car.lap,pit:car.pit,flag:raceControl.flag,box:car.instruction.box,position};
  const place=()=>[`P${position}`,gaps.ahead!==null?`${seconds(gaps.ahead)} to the car ahead`:'nobody ahead',gaps.behind!==null?`${seconds(gaps.behind)} to the car behind`:'nobody behind'].join(', ');
  const add=(kind:string,text:string,urgent=false)=>{waiting.set(kind,{text,urgent,at:now});};
  if(!seen){
   // A host can join in the middle of a race. It gets only what is new from then on.
   seen=current;
   if(now<20)add('start',`The race has started. ${place()}. You are my race engineer. Give me the first call.`,true);
  }
  if(done){
   if(seen.phase==='racing'&&!said.has('finish')){
    said.set('finish',now);seen={...current,phase:'finished'};waiting.clear();
    return {text:`${PREFIX}The race is over. I finished P${position}, best lap ${car.bestLap?lapTime(car.bestLap):'none'}, ${car.stops} stop${car.stops===1?'':'s'}${car.penalty?`, ${car.penalty} s of penalties`:''}. Sum it up in two sentences.`,ttlMs:30_000};
   }
   return null;
  }
  if(current.lap>seen.lap&&current.lap>0){
   const left=race.laps-car.lap;
   add('lap',`Lap ${car.lap} done in ${lapTime(car.lastLap)}${car.lapTimes.length>1?`, best ${lapTime(car.bestLap)}`:''}. ${left===1?'This is the last lap':`${left} laps left`}. ${place()}. ${tyres.compound} tyres ${Math.round(tyres.wear*100)}% worn. As my race engineer, tell me the one thing to do on this lap.`);
  }
  if(current.box&&!seen.box&&car.pit==='none')add('box',`A stop is called for this lap, ${compoundName(car.instruction.tyre)} tyres. Confirm it and tell me what to do on the in-lap.`,true);
  if(current.pit==='exit'&&seen.pit==='entry'&&car.pitTime===0)add('out','I missed the box. Same tyres. Tell me to clear the lane and plan the next stop.',true);
  if(current.pit==='none'&&seen.pit==='exit'&&car.pitTime>0)add('out',`Out of the pits on ${compoundName(car.compound)} tyres. ${place()}. Tell me how to use them.`,true);
  if(current.flag==='green'&&seen.flag!=='green')add('green',`Green flag. We race again. ${place()}.`,true);
  // Places change back and forth in a fight, so wait until one holds.
  if(position===seen.position||car.pit!=='none')moved=undefined;
  else if(moved?.position!==position)moved={position,since:now};
  else if(now-moved.since>=4){
   add('position',`${position<seen.position?'I gained':'I lost'} ${Math.abs(position-seen.position)===1?'a place':`${Math.abs(position-seen.position)} places`}. ${place()}.`);
   seen.position=position;moved=undefined;
  }
  seen={...current,position:car.pit==='none'?seen.position:position};

  const calls=car.pit==='none'?callsToMake(race,o).map(call=>({...call,key:call.kind==='limits'?`limits ${telemetry.warnings}`:call.kind})):[];
  for(const {kind,key,text} of calls){
   const before=said.get(key);
   if(before!==undefined){
    // A call that still holds is not news. It comes back only after it was away for a while.
    if(ONCE.has(kind)||kind==='limits'||now-before<REPEAT_S){said.set(key,Math.max(before,now-REPEAT_S/2));continue;}
   }
   add(key,`${text} ${place()}. Make the call as my race engineer.`,URGENT.has(kind));
  }
  for(const [kind,{at}] of waiting)if(now-at>(kind==='lap'?25:12))waiting.delete(kind);
  // Old news misleads, such as a yellow flag that is gone, or a stop that the driver cancelled.
  const holds=new Set<string>(calls.map(({key})=>key));
  if(current.box)holds.add('box');
  if(current.flag==='green')holds.add('green');
  for(const kind of waiting.keys())if(!['start','lap','out','position'].includes(kind)&&!holds.has(kind))waiting.delete(kind);
  // The lap summary has the place and the gaps too, so it comes before the rest.
  const [kind,news]=[...waiting].find(([,entry])=>entry.urgent)??[...waiting].find(([name])=>name==='lap')??[...waiting][0]??[];
  if(!kind||!news||now-lastAt<(news.urgent?GAP.urgent:GAP.normal))return null;
  waiting.delete(kind);said.set(kind,now);lastAt=now;
  return {text:PREFIX+news.text,ttlMs:news.urgent?8000:12_000};
 };
}
