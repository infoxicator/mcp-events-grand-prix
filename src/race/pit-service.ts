import {grid,opponents,playerEntry,type FieldCar,type GridEntry} from './grid';
import type {Car,Race,Team} from './types';
import type {Track} from './track';

export interface PitTelemetry{distance:number;releaseDelay?:number;pit?:string;pitTime?:number;totalStop?:number;offset?:number;heading?:number;compound?:string;previousCompound?:string;instruction?:{tyre?:string}}
export type Constructor=GridEntry['constructorId'];
// Indices of the 28 m garage modules authored in build_circuits.py.
export const garageBay:Record<Constructor,number>={
 McLaren:3,'Red Bull Racing':4,Alpine:5,Mercedes:6,Ferrari:7,Williams:8,
 Haas:9,'Racing Bulls':10,Audi:11,'Aston Martin':12,Cadillac:13,
};
const garageByTeam=new Map<string,number>(Object.entries(garageBay));
for(const entry of grid)garageByTeam.set(entry.team,garageBay[entry.constructorId]);
export const BOX_OFFSET=-23;
export const pitBoxOffset=(track:Pick<Track,'PIT_SIDE'>)=>-BOX_OFFSET*track.PIT_SIDE;
export function garageStation(track:Pick<Track,'PIT_STOP'>,bay:number){
 return track.PIT_STOP-200+28*bay;
}
export function pitBox(track:Pick<Track,'PIT_STOP'>,team:Team|GridEntry['team']){
 const name=team==='a'||team==='b'?playerEntry(team).constructorId:team;
 return garageStation(track,garageByTeam.get(name)!);
}
export function boxGap(track:Track,d:number,box:number){
 return track.wrap(d-box+track.LENGTH/2)-track.LENGTH/2;
}
export function pitRoute(track:Track,d:number,box:number){
 const gap=boxGap(track,d,box);
 return track.pitOffset(d)+track.PIT_SIDE*5*ramp(gap,-24,-8)*(1-ramp(gap,3,20));
}
const partner=new Map(grid.map(entry=>{
 const mate=grid.find(e=>e!==entry&&e.constructorId===entry.constructorId)!;
 return [entry,{mate,index:opponents.indexOf(mate),priority:grid.indexOf(entry)<grid.indexOf(mate)}] as const;
}));
// Work in the physical pit lane. Teammates may be on different race laps.
export function teammateInBox(race:Race,track:Track,entry:GridEntry,d:number,box:number){
 const own=boxGap(track,d,box);
 if(own < -45 || own>0.01)return false;
 const {mate,index,priority}=partner.get(entry)!;
 const other=mate.seat?race.cars[mate.seat]:race.field[index];
 if(!other||other.finishTime!==null||!other.pit||other.pit==='none')return false;
 const ahead=boxGap(track,other.distance,box);
 if(other.pit==='stopped')return Math.abs(ahead)<=1;
 return ahead<7 && (ahead>own+.00001||(Math.abs(ahead-own)<=.00001&&!priority));
}
export const STACK_GAP=7.5;

// A driver with the pit assist off must reach the working lane and brake
// before crossing the jacks. The tolerance allows a final short roll-in.
const BOX_TOLERANCE=1.1;
export const BOX_SPEED=30/3.6;
export function manualPitEntry(car:Car,track:Track){
 const [from,to]=track.pitOpenings[1];
 return track.inZone(car.distance,from,to)&&car.offset*track.PIT_SIDE>track.trackHalfWidth(car.distance)+1.5;
}
export function alignedForService(car:Car,track:Track){
 return Math.abs(car.offset-pitBoxOffset(track))<=BOX_TOLERANCE&&Math.abs(car.heading)<=.25;
}
export function arriveAtBox(car:Car,track:Track,box:number,duration:number,manual=false){
 car.pitTime=0;
 delete car.releaseDelay;
 if(manual&&(!alignedForService(car,track)||car.speed>BOX_SPEED)){
  car.pit='exit';
  car.instruction.box=false;
  delete car.totalStop;
  return false;
 }
 car.distance-=boxGap(track,car.distance,box);
 car.pit='stopped';
 car.totalStop=duration;
 car.speed=car.lateralVelocity=car.acceleration=car.lateralG=0;
 car.steering=car.throttle=car.lockup=car.ersPowerKw=0;
 car.brake=1;
 car.drs=false;
 return true;
}

/** Predict the crossing where the car accelerates out of its box into the
 * fast lane. Work in lap-relative metres. Cars queued behind the jacks or
 * already pulling into another bay do not block the release signal. */
export function releaseConflict(track:Track,box:number,other:FieldCar){
 if(other.finishTime!==null||(other.pit!=='entry'&&other.pit!=='exit')||other.speed<2)return false;
 const gap=boxGap(track,other.distance,box);
 if(gap>6||gap< -50||Math.abs(other.offset-track.pitOffset(other.distance))>2.1)return false;
 // The centreline crosses the outer edge of the running lane about 13 m
 // downstream. Check the interval while both cars could occupy that strip.
 return gap+other.speed*1.45<20&&gap+other.speed*2.1>6;
}
export function releaseBlocked(race:Race,track:Track,box:number){
 if(releaseConflict(track,box,race.cars.a)||releaseConflict(track,box,race.cars.b))return true;
 for(const car of race.field)if(releaseConflict(track,box,car))return true;
 return false;
}
export function serviceComplete(race:Race,track:Track,car:Race['cars'][Team],scheduled:number){
 if(car.pitTime<scheduled-.06)return false;
 if(releaseBlocked(race,track,car.distance)){
  car.releaseDelay=Math.max(0,car.pitTime-scheduled);
  return false;
 }
 delete car.releaseDelay;
 return car.pitTime+1e-8>=scheduled;
}
export interface GarageVisit{entry:GridEntry;car:PitTelemetry;gap:number}
export function garageVisits(track:Track,cars:Record<Team,PitTelemetry>,field:readonly FieldCar[]=[],visits=new Map<Constructor,GarageVisit>()){
 visits.clear();
 function add(entry:GridEntry,car:PitTelemetry){
  if(!car.pit||car.pit==='none'||(car.pit==='exit'&&car.pitTime===0))return;
  const gap=boxGap(track,car.distance,pitBox(track,entry.constructorId));
  if(gap < -135||gap>36)return;
  // A snapshot from an older race may still contain its index-based field stop.
  // Keep the team and its equipment at the assigned garage in that case.
  if(car.pit==='stopped'&&Math.abs(gap)>1)return;
  const previous=visits.get(entry.constructorId);
  // The departing car keeps its release signal until its tail clears.
  const priority=(c:PitTelemetry,g:number)=>c.pit==='stopped'?3:c.pit==='exit'&&g<7?2:c.pit==='entry'?1:0;
  if(previous){
   const rank=priority(car,gap)-priority(previous.car,previous.gap);
   if(rank<0||(rank===0&&previous.gap>=gap))return;
  }
  visits.set(entry.constructorId,{entry,car,gap});
 }
 add(playerEntry('a'),cars.a);add(playerEntry('b'),cars.b);
 for(const [i,c] of field.entries())if(opponents[i]&&c.pit&&c.pit!=='none'){
  add(opponents[i],{...c,heading:c.pitHeading,pitTime:track.PIT_STOP_SECONDS-(c.service??0)+(c.releaseDelay??0)});
 }
 return visits;
}
export function ramp(x:number,start:number,end:number){
 const u=Math.max(0,Math.min(1,(x-start)/(end-start)));return u*u*(3-2*u);
}
// Hold just after the last torque confirmation and before the drop starts.
export const REPAIR_HOLD=2.11;
export function serviceClock(car:PitTelemetry){
 const t=car.pitTime??0;
 return Math.min(t,Math.max(REPAIR_HOLD,t-Math.max(0,(car.totalStop??2.6)-2.6)));
}
/** Service seconds are authoritative, including when the viewer joins mid-stop or scrubs a replay. */
export function jackLift(car:PitTelemetry,out={front:0,rear:0,dropBounce:0}){
 const t=car.pit==='stopped'?serviceClock(car):0;
 out.front=.086*ramp(t,.08,.34)*(1-ramp(t,2.13,2.38));
 out.rear=.086*ramp(t,.14,.40)*(1-ramp(t,2.17,2.40));
 const drop=t-2.40;
 out.dropBounce=drop>0&&drop<.25?-.018*Math.sin(drop*42)*Math.exp(-drop*16)*(1-ramp(drop,.19,.25)):0;
 return out;
}
export const cornerOffsets=[.015,.05,.085,0] as const;
export function cornerLocked(seconds:number,index:number){return seconds>=1.99+cornerOffsets[index];}
export function cornerService(seconds:number,index:number,out={off:false,remove:0,fit:0,gun:0}){
 const t=seconds-cornerOffsets[index];
 out.off=t>=.49&&t<1.66;out.remove=ramp(t,.49,.99);out.fit=ramp(t,1.00,1.66);
 out.gun=ramp(t,-.15,.17)*(1-ramp(t,.44,.69))+ramp(t,1.50,1.71)*(1-ramp(t,1.99,2.23));
 return out;
}

export function frontJackPose(t:number,out={pivot:0,withdraw:0,handleYaw:0,x:0,z:0}){
 // Swing the handle around the loaded head before the operator opens the drop valve.
 const pivot=ramp(t,.74,1.64),withdraw=ramp(t,2.23,2.56);
 out.pivot=pivot;out.withdraw=withdraw;out.handleYaw=.94*pivot-.62*withdraw;out.x=1.38*withdraw;out.z=.30*withdraw;
 return out;
}
export function releaseGreen(t:number){
 // The last torque pulse ends at 2.23 + 0.085 seconds, before the release lamp.
 return t>=2.56;
}

/** Broadcast timing, the garage display and in-car instructions share one
 * phase calculation. In a recorded hold the wheels stay safely on the car. */
export function servicePhase(car:PitTelemetry){
 if(car.pit==='entry')return 'Box now';
 if(car.releaseDelay!==undefined)return 'Hold for traffic';
 if(canRelease(car))return 'Release';
 const t=serviceClock(car);
 if(t<.18)return 'Jacks up';
 if(t<.49)return 'Wheel guns';
 if(t<1.03)return 'Wheels off';
 if(t<1.71)return 'New tyres';
 if(t<2.08)return 'Torquing';
 if((car.totalStop??0)>2.6&&t<=REPAIR_HOLD)return 'Repairs';
 if(t<2.4)return 'Jacks down';
 return 'Stand by';
}

export function canRelease(car:PitTelemetry){
 if(car.pit==='exit')return true;
 if(car.pit!=='stopped'||car.releaseDelay!==undefined)return false;
 if((car.totalStop??2.6)>2.6&&(car.pitTime??0)<car.totalStop!)return false;
 return releaseGreen(serviceClock(car));
}
