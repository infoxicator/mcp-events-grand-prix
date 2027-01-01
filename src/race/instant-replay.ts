import {blendRace} from './presentation-motion';
import {classification,opponents} from './grid';
import type {ImpactStamp,Race,Team} from './types';

export type ReplayClip='recent'|'highlight'|'finish';
export type ReplayMoment={kind:'Impact'|'Pit stop'|'Pass'|'Finish';team?:Team;field?:number;at:number;hit?:ImpactStamp};
export type ReplayShot={mode:'trackside'|'cable'|'pits'|'side'|'helicopter'|'chase-a'|'chase-b';subject?:Team;field?:number;hit?:ImpactStamp;finish?:boolean};
export const replayRates=[.25,.5,.65,1,2] as const;

function moments(frames:Race[],times:number[]){
 const found:ReplayMoment[]=[];
 function add(kind:ReplayMoment['kind'],team:Team|undefined,at:number,hit?:ImpactStamp,field?:number){
  // The two cars in a contact can report it on the same tick.
  const other=found.find(m=>m.kind===kind&&Math.abs(m.at-at)<.25);
  if(!other)found.push({kind,team,at,hit,field});
  else if(hit&&(other.hit?.strength??0)<(hit.strength??0)){
   other.team=team;other.hit=hit;other.at=at;other.field=field;
  }
 }
 for(let i=0;i<frames.length;i++){
  const current=frames[i],previous=frames[i-1];
  for(const seat of ['a','b'] as const){
   const car=current.cars[seat],prior=previous?.cars[seat],hit=car.lastImpact;
   if(hit&&hit.time!==prior?.lastImpact?.time&&hit.time>=frames[0].time&&hit.time<=current.time){
    add('Impact',seat,times[i],hit);
   }
   if(car.pit==='stopped'&&prior?.pit!=='stopped')add('Pit stop',seat,times[i]);
   if(prior&&prior.finishTime===null&&car.finishTime!==null)add('Finish',seat,times[i]);
  }
  for(let j=0;j<current.field.length;j++){
   const car=current.field[j],hit=car.lastImpact,prior=previous?.field[j];
   if(hit&&(hit.strength??0)>=.18&&hit.time!==prior?.lastImpact?.time&&hit.time>=frames[0].time&&hit.time<=current.time)
    add('Impact',undefined,times[i],hit,j);
   if(prior&&prior.finishTime===null&&car.finishTime!==null)add('Finish',undefined,times[i],undefined,j);
  }
  if(previous&&current.leader!==previous.leader&&current.cars.a.finishTime===null&&current.cars.b.finishTime===null
    &&current.cars.a.pit==='none'&&current.cars.b.pit==='none')add('Pass',current.leader,times[i]);
 }
 return found;
}

/** Pick the same angle on a seek as on uninterrupted playback. A fixed
 * camera at the recorded contact point can show the approach even if the
 * victim was running behind the leader and has no impact stamp yet. */
function directedShot(at:number,duration:number,marks:ReplayMoment[],frame:Race,winner?:ReplayMoment):ReplayShot{
 if(winner){
  const gap=winner.at-at;
  const mode=gap>3.6?'helicopter':gap>1.25?'cable':gap>-.58?'trackside':'side';
  return {mode,subject:winner.team,field:winner.field,finish:true};
 }
 const impact=marks.find(m=>m.kind==='Impact'&&at>=m.at-1.15&&at<=m.at+1.75);
 if(impact)return {mode:'trackside',subject:impact.team,field:impact.field,hit:impact.hit};
 const pit=marks.find(m=>m.kind==='Pit stop'&&at>=m.at-.8&&
  (at<=m.at+3||m.team&&frame.cars[m.team].pit==='stopped'));
 if(pit)return {mode:'pits',subject:pit.team};
 const pass=marks.find(m=>m.kind==='Pass'&&at>=m.at-1.6&&at<=m.at+1.8);
 if(pass)return {mode:'cable',subject:pass.team};
 const finish=marks.find(m=>m.kind==='Finish'&&at>=m.at-1.25&&at<=m.at+1);
 if(finish)return {mode:'trackside',subject:finish.team,field:finish.field,finish:true};
 if(duration<4)return {mode:'side'};
 if(at<2.25)return {mode:'helicopter'};
 if(duration-at<2)return {mode:'side'};
 const subject=marks.find(m=>m.at>at)?.team??frame.leader;
 return {mode:subject==='a'?'chase-a':'chase-b',subject};
}

/** A short, immutable clip. All positions are relative seconds, never frame
 * numbers. A legacy still sequence without timestamps uses its old 30 Hz rate. */
export class InstantReplay{
 readonly frames:Race[]=[];
 readonly times:number[];
 readonly moments:ReplayMoment[];
 readonly winner?:ReplayMoment;
 readonly duration:number;
 current=0;
 rate:number=.65;
 paused=false;
 private previous:number|null;
 private cursor=0;
 private cached?:Race;
 get shot(){return directedShot(this.current,this.duration,this.moments,this.frames[this.cursor],this.winner);}
 get pictureTime(){return this.origin+this.current*1000;}
 constructor(input:readonly Race[],private readonly origin:number,which:ReplayClip='recent'){
  if(!input.length)throw new Error('Empty replay');
  const timed=input.some(frame=>frame.time>input[0].time);
  for(const frame of input){
   if(timed){
    // Coalesce duplicate snapshots. If the driver used a flashback, a new
    // branch replaces the older history beyond that instant.
    while(this.frames.length&&this.frames.at(-1)!.time>=frame.time)this.frames.pop();
   }
   this.frames.push(frame);
  }
  this.times=this.frames.map((frame,i)=>timed?frame.time-this.frames[0].time:i/30);
  if(which==='finish'){
   const {entry,car}=classification(this.frames.at(-1)!)[0];
   if(car.finishTime!==null){
    const index=entry.seat?undefined:opponents.indexOf(entry);
    const crossed=this.frames.findIndex(r=>(entry.seat?r.cars[entry.seat]:r.field[index!])?.finishTime!=null);
    this.winner={kind:'Finish',team:entry.seat,field:index,at:this.times[Math.max(0,crossed)]};
   }
  }
  this.moments=this.winner?[this.winner]:moments(this.frames,this.times);
  this.duration=this.times.at(-1)!;
  this.previous=origin;
 }
 private setTime(time:number){
  this.current=Math.max(0,Math.min(this.duration,time));
  while(this.cursor>0&&this.times[this.cursor]>this.current)this.cursor--;
  while(this.cursor+1<this.frames.length&&this.times[this.cursor+1]<=this.current)this.cursor++;
  this.cached=undefined;
 }
 seek(time:number){
  if(!Number.isFinite(time))return;
  this.setTime(time);
  this.previous=null;
 }
 step(direction:-1|1){
  this.paused=true;
  const back=this.current>this.times[this.cursor]+1e-6?this.cursor:this.cursor-1;
  const next=direction>0?this.cursor+1:back;
  this.seek(this.times[Math.max(0,Math.min(this.frames.length-1,next))]);
 }
 pause(on:boolean){
  this.paused=on;
  this.previous=null;
  if(!on&&this.current===this.duration)this.setTime(0);
 }
 speed(rate:number){
  if(!replayRates.some(r=>rate===r))return;
  this.rate=rate;this.previous=null;
 }
 suspend(){this.previous=null;}
 sample(now:number):Race|undefined{
  const dt=this.previous===null?0:Math.max(0,(now-this.previous)/1000);
  this.previous=now;
  if(!this.paused&&dt>0){
   const time=this.current+dt*this.rate;
   if(time>this.duration&&this.current===this.duration)return;
   this.setTime(time);
  }
  if(this.cached)return this.cached;
  const i=this.cursor,a=this.frames[i],b=this.frames[i+1];
  this.cached=!b||this.current===this.times[i]?a:blendRace(a,b,(this.current-this.times[i])/(this.times[i+1]-this.times[i]));
  return this.cached;
 }
}
