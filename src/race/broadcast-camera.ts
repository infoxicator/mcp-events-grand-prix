/** Real-time shot holds: independent of the accelerated race clock and battle events. */
export const BROADCAST_SHOTS=[
 {mode:'side',seconds:8},
 {mode:'tcam-a',seconds:7},
 {mode:'helicopter',seconds:9},
 {mode:'cockpit-b',seconds:7},
 {mode:'chase',seconds:8},
 {mode:'tcam-b',seconds:7},
 {mode:'cockpit-a',seconds:7},
 {mode:'trackside',seconds:9},
] as const;
export class BroadcastDirector {
 private index=0;
 private since:number|null=null;
 private incidentUntil=-Infinity;
 private lastIncident=-Infinity;
 private lastTime=-Infinity;
 private deployed:number|null=null;
 reset(){this.index=0;this.since=this.deployed=null;this.lastTime=this.incidentUntil=this.lastIncident=-Infinity;}
 safetyShot(now:number,visible:boolean){
  if(!visible){this.deployed=null;return false;}
  if(this.deployed===null||now<this.deployed)this.deployed=now;
  // One low rolling shot at the head of the queue, then give the race
  // back to the drivers. The hold is independent of simulation speed.
  return (now-this.deployed)%32000<5300;
 }
 update(now:number,incident=false){
  if(now<this.lastTime)this.reset();
  this.lastTime=now;
  if(incident&&now-this.lastIncident>12000){this.incidentUntil=now+1600;this.lastIncident=now;}
  if(now<this.incidentUntil)return 'trackside';
  if(this.since===null||now<this.since)this.since=now;
  if(now-this.since>=BROADCAST_SHOTS[this.index].seconds*1000){
   this.index=(this.index+1)%BROADCAST_SHOTS.length;this.since=now;
  }
  // A suspended/background tab resumes with one clean cut, never a burst of cuts.
  return BROADCAST_SHOTS[this.index].mode;
 }
}
