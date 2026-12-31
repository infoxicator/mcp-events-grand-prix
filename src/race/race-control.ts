import type {FieldCar} from './grid';
import type {Track} from './track';
import type {Compound,Race} from './types';

export const compounds=['soft','medium','hard','intermediate','wet'] as const;
export const dryCompounds=['soft','medium','hard'] as const;
export const rainLevels=['dry','light','moderate','heavy'] as const;
export type RainLevel=typeof rainLevels[number];
export type Hazard={kind:'safety-car';when:'now'|'next-lap'}|{kind:'safety-car-in'}|{kind:'yellow';active:boolean}|{kind:'rain';level:RainLevel};
export interface WeatherForecast {
 nextRain:RainLevel;
 arrivalLaps:[number,number];
 trend:'drying'|'steady'|'worsening';
}
export interface RaceControl {
 revision:number;
 change:string;
 rain:RainLevel;
 wetness:number;
 /** Seconds since a shower front reached the Eau Rouge valley. */
 showerAge?:number;
 scheduledShower?:'approaching'|'passing';
 sectorWetness?:[number,number,number];
 forecast?:WeatherForecast;
 /** Explicit trackside message from race control, when supplied by a replay or race feed. */
 marshalSignal?:'GREEN'|'YELLOW'|'DOUBLE YELLOW'|'SC'|'VSC'|'BLUE'|'RED'|'WHITE';
 /** A debris warning on the approach to a heavy impact, in lap metres. */
 localYellow?:Readonly<{time:number;station:number}>;
 yellowUntil?:number;
 safetyCar?:{distance:number;speed:number;offset:number;releaseDistance:number;pitEntry?:number;heading?:number};
 queuedSafetyCarLap?:number;
 safetyCarInLap?:number;
}

/** Illuminate the release signal before turn-in. A late recall past the
 * pit commitment point completes on the road at the restart line. */
export function safetyReleaseSignal(car:NonNullable<RaceControl['safetyCar']>){
 return (car.pitEntry??car.releaseDistance)-car.distance<150;
}
const safetyPace=110/3.6, safetyLimit=145/3.6, yellowLimit=160/3.6;
const clearAfter=7;

// Local incidents do not enter the full-course queue, call a strategy
// webhook or take the controls away from a manual driver.
export function reportIncident(race:Pick<Race,'control'>,track:Track,car:FieldCar){
 const hit=car.lastImpact;
 if(!hit||hit.station===undefined||car.finishTime!==null||(car.pit&&car.pit!=='none'))return;
 if((hit.strength??0)<.36||(hit.speed??0)<12)return;
 const station=track.wrap(hit.station);
 // Barrier contact out in a deep run-off area leaves the race line clear.
 if(!hit.headOn&&Math.abs(hit.offset??0)>track.trackHalfWidth(station)+9)return;
 const control=race.control??=startingRaceControl('dry');
 if(control.safetyCar||control.yellowUntil||control.marshalSignal)return;
 if(control.localYellow&&hit.time-control.localYellow.time<1)return;
 control.localYellow={time:hit.time,station};
}

export function activeIncident(control:RaceControl|undefined,time:number){
 if(!control?.localYellow||control.safetyCar||control.yellowUntil||control.marshalSignal)return;
 const incident=control.localYellow;
 if(time>=incident.time&&time<incident.time+clearAfter)return incident;
}

/** Distance to the incident, including a 35 m clearance after passing it.
 * A lap counter must never hide a warning across the start/finish line. */
export function incidentGap(control:RaceControl|undefined,time:number,track:Track,car:{distance:number;pit?:string}){
 const incident=activeIncident(control,time);
 if(!incident||(car.pit&&car.pit!=='none'))return Infinity;
 const ahead=track.wrap(incident.station-car.distance+35)-35;
 return ahead<=270?Math.max(0,ahead):Infinity;
}

// Blend into a lift on the approach. Normal braking/traction limits still
// apply, so a warning cannot jump a car to a different speed in one tick.
export function incidentPace(gap:number){
 return Number.isFinite(gap)?Math.sqrt(34**2+2*12*Math.max(0,gap-38)):Infinity;
}
export const rainWetness={dry:0,light:.24,moderate:.58,heavy:.94} as const;
// Sector 2 damps/dries fastest (exposed section), Sector 1 slowest, creating real crossover gradients.
const sectorRate:[number,number,number]=[.86,1.18,.98];
export const rainLabel=(level:RainLevel)=>level==='dry'?'Dry':`${level[0].toUpperCase()}${level.slice(1)} rain`;

export function parseHazard(value:unknown):Hazard|undefined{
 if(!value||typeof value!=='object')return;
 const hazard=value as Partial<Record<'kind'|'when'|'active'|'level',unknown>>;
 if(hazard.kind==='safety-car'&&(hazard.when==='now'||hazard.when==='next-lap'))return {kind:hazard.kind,when:hazard.when};
 if(hazard.kind==='safety-car-in')return {kind:hazard.kind};
 if(hazard.kind==='yellow'&&typeof hazard.active==='boolean')return {kind:hazard.kind,active:hazard.active};
 if(hazard.kind==='rain'&&rainLevels.includes(hazard.level as RainLevel))return {kind:hazard.kind,level:hazard.level as RainLevel};
}

function record(control:RaceControl,change:string){
 control.revision++;
 control.change=change;
}

function leaderDistance(race:Race){
 return Math.max(0,race.cars.a.distance,race.cars.b.distance,...race.field.map(car=>car.distance));
}

export const nextSafetyCarLap=(race:Race,track:Track)=>Math.floor(leaderDistance(race)/track.LENGTH)+2;

function computeForecast(control:RaceControl):WeatherForecast{
 if(control.scheduledShower==='approaching')return {nextRain:'heavy',arrivalLaps:[0,1],trend:'worsening'};
 const target=rainWetness[control.rain];
 if(target>control.wetness+.03)return {nextRain:control.rain,arrivalLaps:[0,1],trend:'worsening'};
 if(target<control.wetness-.03)return {nextRain:control.rain,arrivalLaps:[0,2],trend:'drying'};
 return {nextRain:control.rain,arrivalLaps:control.rain==='dry'?[2,5]:[0,1],trend:'steady'};
}

export function startingRaceControl(rain:RainLevel,circuit?:Track['id'],scheduleShower=false):RaceControl{
 const wetness=rainWetness[rain];
 const control:RaceControl={revision:0,change:'',rain,wetness,sectorWetness:[wetness,wetness,wetness]};
 if(circuit==='spa-francorchamps'&&rain==='dry'&&scheduleShower)control.scheduledShower='approaching';
 if(circuit==='spa-francorchamps'&&rain!=='dry'){
  control.showerAge=0;
  control.sectorWetness=[wetness,wetness*.46,wetness*.06];
  control.wetness=wetness*1.52/3;
 }
 control.forecast=computeForecast(control);
 return control;
}

function deploy(control:RaceControl,leader:number,track:Track,atLapStart=false){
 delete control.localYellow;
 const distance=leader+65;
 // Aim for one lap, then return through the real pit entrance. For an
 // immediate deployment mid-sector, use the nearest start/finish crossing
 // to that target. A queued deployment runs one full lap from its first tick.
 const target=leader+track.LENGTH;
 const line=Math.round(target/track.LENGTH)*track.LENGTH;
 control.safetyCar={
  distance,speed:safetyPace,offset:Math.min(5,track.trackHalfWidth(distance)-1),
  releaseDistance:atLapStart?target:line,pitEntry:line-track.LENGTH+track.PIT_ENTRY,
 };
 record(control,'Safety car deployed');
}

export function applyHazard(race:Race,track:Track,hazard:Hazard){
 if(race.phase!=='racing')return false;
 const control=race.control??=startingRaceControl('dry');
 switch(hazard.kind){
  case 'safety-car':{
   const leader=leaderDistance(race);
   if(hazard.when==='now'){
    if(control.safetyCar)return false;
    deploy(control,leader,track);
   }else{
    const nextLap=nextSafetyCarLap(race,track);
    if(nextLap>race.laps||control.queuedSafetyCarLap||control.safetyCarInLap)return false;
    control.queuedSafetyCarLap=nextLap;
    record(control,`Safety car scheduled for lap ${nextLap}`);
   }
   return true;
  }
  case 'safety-car-in':{
   const nextLap=nextSafetyCarLap(race,track);
   if(!control.safetyCar||control.safetyCarInLap||nextLap>race.laps)return false;
   control.safetyCarInLap=nextLap;
   const line=(nextLap-1)*track.LENGTH,entry=line-track.LENGTH+track.PIT_ENTRY;
   control.safetyCar.releaseDistance=line;
   // A late recall must not send the safety car through the divider.
   if(control.safetyCar.distance<entry+32)control.safetyCar.pitEntry=entry;
   else delete control.safetyCar.pitEntry;
   delete control.queuedSafetyCarLap;
   record(control,`Safety car in at start of lap ${nextLap}`);
   return true;
  }
  case 'yellow':
   if(Boolean(control.yellowUntil)===hazard.active)return false;
   if(hazard.active){delete control.localYellow;control.yellowUntil=race.time+30;}
   else delete control.yellowUntil;
   record(control,hazard.active?'Full-course yellow':'Yellow flags cleared');
   return true;
  case 'rain':
   if(control.rain===hazard.level){
    if(!control.scheduledShower)return false;
    delete control.scheduledShower;
    control.forecast=computeForecast(control);
    record(control,'Scheduled weather change cancelled');
    return true;
   }
   delete control.scheduledShower;
   control.rain=hazard.level;
   if(track.id==='spa-francorchamps')control.showerAge=0;
   control.forecast=computeForecast(control);
   record(control,hazard.level==='dry'?'Rain stopped. Track drying':`${rainLabel(hazard.level)} started`);
   return true;
 }
}

export function sectorWetnessOf(control:RaceControl|undefined,sector:number){
 if(!control)return 0;
 return control.sectorWetness?.[sector]??control.wetness;
}

export function wetnessBand(wetness:number){
 return wetness>=.75?3:wetness>=.34?2:wetness>=.22?1:0;
}

function spaSectorTarget(target:number,sector:number,age:number){
 if(sector===0)return target;
 const progress=Math.min(1,Math.max(0,(age-(sector===1?24:68))/80));
 const front=progress*progress*(3-2*progress);
 const fraction=sector===1?.46:.06;
 return target*(fraction+(1-fraction)*front);
}

export function stepRaceControl(race:Race,track:Track,dt:number){
 const control=race.control;
 if(!control||!Number.isFinite(dt)||dt<0)return;
 if(control.localYellow&&race.time>=control.localYellow.time+clearAfter)delete control.localYellow;
 if(control.scheduledShower==='approaching'&&race.time>=55){
  applyHazard(race,track,{kind:'rain',level:'heavy'});
  control.scheduledShower='passing';
 }else if(control.scheduledShower==='passing'&&race.time>=205){
  applyHazard(race,track,{kind:'rain',level:'dry'});
 }
 const target=rainWetness[control.rain];
 const sectors: [number,number,number]=control.sectorWetness??[control.wetness,control.wetness,control.wetness];
 const baseTau=target>control.wetness?16:32;
 const spa=track.id==='spa-francorchamps';
 if(spa)control.showerAge=Math.min(240,(control.showerAge??0)+dt);
 for(let i=0;i<3;i++){
  // The front reaches Les Combes first, then the sheltered Blanchimont return.
  // A sustained storm eventually wets all three sectors.
  let localTarget:number=target,tau=baseTau/sectorRate[i];
  if(spa){
   localTarget=spaSectorTarget(target,i,control.showerAge!);
   tau=localTarget>sectors[i]?(i===0?8:18):(i===0?48:i===1?29:14);
  }
  sectors[i]+=(localTarget-sectors[i])*-Math.expm1(-dt/tau);
  if(Math.abs(localTarget-sectors[i])<.001)sectors[i]=localTarget;
 }
 control.sectorWetness=sectors;
 control.wetness=(sectors[0]+sectors[1]+sectors[2])/3;
 if(Math.abs(target-control.wetness)<.001)control.wetness=target;
 control.forecast=computeForecast(control);
 if(control.wetness>=.25)race.wetRace=true;
 if(control.yellowUntil&&race.time>=control.yellowUntil){
  delete control.yellowUntil;
  record(control,'Yellow flags cleared');
 }
 if(!control.safetyCar&&!control.queuedSafetyCarLap)return;
 const leader=leaderDistance(race);
 const restartLine=control.safetyCarInLap===undefined?undefined:(control.safetyCarInLap-1)*track.LENGTH;
 const releaseDistance=restartLine??control.safetyCar?.releaseDistance;
 if(control.queuedSafetyCarLap&&leader>=(control.queuedSafetyCarLap-1)*track.LENGTH){
  delete control.queuedSafetyCarLap;
  deploy(control,leader,track,true);
 }else if(releaseDistance!==undefined&&leader>=releaseDistance){
  delete control.safetyCar;
  delete control.safetyCarInLap;
  record(control,'Safety car in');
 }
 const safety=control.safetyCar;
 if(safety){
  const approach=safety.pitEntry===undefined?Infinity:safety.pitEntry-safety.distance;
  const speed=Math.min(safetyPace,Math.sqrt(track.PIT_LIMIT**2+13*Math.max(0,approach-1)));
  safety.speed+=Math.max(-7*dt,Math.min(3.4*dt,speed-safety.speed));
  safety.distance+=safety.speed*dt;
  const targetOffset=approach<50?track.pitOffset(safety.distance+safety.speed*.24):track.racingLineOffset(safety.distance+safety.speed*.4);
  const rate=approach<50?4:1.2;
  const lateral=Math.max(-7.4,Math.min(7.4,(targetOffset-safety.offset)*rate));
  safety.offset+=lateral*dt;
  safety.heading=-Math.atan2(lateral,safety.speed);
 }
}

export function speedRestriction(control:RaceControl|undefined){
 return control?.safetyCar?safetyLimit:control?.yellowUntil?yellowLimit:Infinity;
}

type QueueEntry={distance:number;speed:number;clearance:number};
export function neutralisedQueue(race:Race){
 if(!Number.isFinite(speedRestriction(race.control)))return;
 const order=[race.cars.a,race.cars.b,...race.field].filter(onTrack).sort((a,b)=>b.distance-a.distance);
 const queue=new Map<FieldCar,QueueEntry>();
 const safety=race.control?.safetyCar;
 // The leader still observes the speed restriction until the line but
 // needn't trail a car now separated by the concrete pit wall.
 const paceCar=safety?.pitEntry!==undefined&&Math.abs(safety.offset)>15?undefined:safety;
 for(let index=0;index<order.length;index++){
  const car=order[index],ahead=index?order[index-1]:paceCar;
  if(ahead)queue.set(car,{distance:ahead.distance,speed:ahead.speed,clearance:Math.min(8,Math.max(0,ahead.distance-car.distance))});
 }
 return queue;
}

const onTrack=(car:FieldCar)=>car.finishTime===null&&(!car.pit||car.pit==='none');
export function followNeutralisedQueue(car:FieldCar,priorDistance:number,ahead:QueueEntry|undefined){
 if(!ahead)return;
 const limit=Math.max(priorDistance,ahead.distance-ahead.clearance);
 if(car.distance>limit){
  car.distance=limit;
  car.speed=Math.min(car.speed,ahead.speed);
 }
}

export function wetGrip(compound:Compound,wetness:number){
 if(compound==='wet')return .60+.36*wetness;
 if(compound==='intermediate')return .71+.32*wetness-.42*Math.max(0,wetness-.53);
 return 1-.70*wetness;
}

export function wetGripTable(wetness:number):Record<Compound,number>{
 const r=(c:Compound)=>Math.round(wetGrip(c,wetness)*100)/100;
 return {soft:r('soft'),medium:r('medium'),hard:r('hard'),intermediate:r('intermediate'),wet:r('wet')};
}

export function weatherTyre(control:RaceControl|undefined,current:Compound){
 if(!control)return current;
 const wetness=control.wetness;
 // Rain can build before the stop. On a drying track wait for the standing
 // water to clear, with a lower crossover for tyres already fitted.
 const rainfall=rainWetness[control.rain];
 // At Spa the pit forecast looks twenty seconds ahead along the shower front.
 const next=control.showerAge===undefined?rainfall:
  (rainfall+spaSectorTarget(rainfall,1,control.showerAge+20)+spaSectorTarget(rainfall,2,control.showerAge+20))/3;
 const expected=wetness+Math.max(0,next-wetness)*.88;
 const wetThreshold=current==='wet'?.75:.81;
 const intermediateThreshold=current==='wet'||current==='intermediate'?.28:.34;
 const target=expected>=wetThreshold?'wet':expected>=intermediateThreshold?'intermediate':'medium';
 return target==='medium'&&current!=='wet'&&current!=='intermediate'?current:target;
}

export function raceControlTelemetry(race:Race){
 const control=race.control,restriction=speedRestriction(control);
 return {revision:control?.revision??0,change:control?.change??null,
  flag:control?.safetyCar?'safety-car' as const:control?.yellowUntil?'yellow' as const:'green' as const,
  yellow:Boolean(control?.yellowUntil),speedLimitKph:Number.isFinite(restriction)?Math.round(restriction*3.6):null,
  safetyCarScheduledLap:control?.queuedSafetyCarLap??null,safetyCarInLap:control?.safetyCarInLap??null,
  safetyCarDistance:control?.safetyCar?.distance??null};
}
