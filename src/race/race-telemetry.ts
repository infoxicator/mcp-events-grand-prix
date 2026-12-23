import {damageLevel} from './crashes';
import {playerEntry} from './grid';
import {dryCompounds} from './race-control';
import {observeStrategy} from './strategy-observation';
import {getTrack} from './track';
import type {Compound,DriverControlMode,PanelDamage,Race,Team} from './types';

type Observation=ReturnType<typeof observeStrategy>;

const seconds=(value:number)=>value.toFixed(1)+' s';
const percent=(value:number)=>Math.round(value*100)+'%';
export function lapTime(value:number){
 const tenths=Math.round(value*10),minutes=Math.floor(tenths/600);
 return `${minutes}:${((tenths-minutes*600)/10).toFixed(1).padStart(4,'0')}`;
}

function damagedPanels(damage:PanelDamage|undefined){
 return ['front left','front right','rear left','rear right'].filter((_,index)=>(damage?.[index]??0)>.15);
}
function bestWetTyre({weather,tyres}:Observation){
 return (Object.entries(weather.wetGripByCompound) as [Compound,number][])
  .filter(([compound])=>compound===tyres.compound||tyres.availableSets[compound]>0)
  .reduce((best,entry)=>entry[1]>best[1]?entry:best);
}

export interface EngineerCall {
 kind:'safety-car'|'yellow'|'damage'|'wrong-tyre'|'last-stop'|'fuel'|'tyres'|'behind'|'ahead'|'limits'|'must-stop';
 text:string;
}
/** What an engineer would raise now, most urgent first. The model still decides. */
export function callsToMake(race:Race,o:Observation):EngineerCall[]{
 const {tyres,pit,fuel,weather,raceControl,gaps,telemetry}=o;
 const calls:EngineerCall[]=[],panels=damagedPanels(o.damage);
 const add=(kind:EngineerCall['kind'],text:string)=>{calls.push({kind,text});};
 const canStop=pit.phase==='none'&&!(pit.pastCommitment&&o.lapsRemaining<=1);
 const mustStop=canStop&&!tyres.dryCompoundRuleSatisfied
  ?`Must still use a second dry tyre (${dryCompounds.filter(c=>c!==tyres.compound&&tyres.availableSets[c]>0).join(' or ')||'none left'}).`:'';
 // Races of ten laps or more also need a fuel sample at the end.
 const shortOfFuel=(race.laps>=10?fuel.fiaMinimumSampleKg:0)-fuel.projectedAtFlagKg;
 if(raceControl.flag==='safety-car')add('safety-car','Safety car is out. A stop costs less now.');
 if(raceControl.flag==='yellow')add('yellow','Yellow flag. Slow down and do not overtake.');
 if(panels.length)add('damage',`Damage at the ${panels.join(', ')}. Repair adds ${seconds(pit.estimatedRepairSeconds)} to a stop.`);
 const [tyre,grip]=bestWetTyre(o);
 if(canStop&&weather.wetness>.05&&tyre!==tyres.compound&&grip-weather.wetGripByCompound[tyres.compound]>.08)
  add('wrong-tyre',`Wrong tyre for this track. The ${tyre} has more grip.`);
 if(mustStop&&o.lapsRemaining<=2)add('last-stop',`${mustStop} ${o.lapsRemaining===1?'Stop this lap':'Stop this lap or next'}, or take a 30 s penalty.`);
 if(shortOfFuel>0)add('fuel',`Short of fuel by ${shortOfFuel.toFixed(1)} kg. Lift and coast.`);
 if(canStop&&tyres.estimatedLapsToCliff<1)add('tyres','Tyres are nearly finished. Pit soon or manage them.');
 if(gaps.behind!==null&&gaps.behind<1)add('behind','Car behind is within a second. Defend, and use battery on the straight.');
 if(gaps.ahead!==null&&gaps.ahead<1)add('ahead',telemetry.drsAvailable?'DRS is available. Attack.':'Car ahead is within a second. Get close for DRS.');
 if(telemetry.warnings)add('limits',`${telemetry.warnings} track limits warning${telemetry.warnings===1?'':'s'}. Keep it inside the lines.`);
 if(mustStop&&o.lapsRemaining>2)add('must-stop',mustStop);
 return calls.slice(0,3);
}

/** The whole state on one screen. A host may draw it as a picture, so the lines are short and labelled. */
export function describeTelemetry(race:Race,team:Team,driverMode:DriverControlMode='human'):string{
 const car=race.cars[team],track=getTrack(race.circuit),o=observeStrategy(race,team);
 const {telemetry,tyres,fuel,energy,pit,weather,raceControl,gaps}=o;
 const driver=playerEntry(team);
 const order=car.instruction.line;
 const title=`RACE ENGINEER · ${driver.name} #${driver.number} · ${track.name}`+(driverMode==='human'?'':`\nDriver: ${driverMode==='autopilot'?'autopilot':'AI'}. The user watches.${order?` Last order: ${order}`:''}`);
 if(race.phase==='lobby')return `${title}\nStatus: On the grid, ${race.laps} laps. The driver has not started the race yet.\nTyres: ${tyres.compound}`;
 if(race.phase==='lights')return `${title}\nStatus: Start lights are on, ${race.laps} laps. Starting P${telemetry.position} on ${tyres.compound} tyres.`;

 const place=`P${telemetry.position} of ${race.field.length+2}`;
 const laps=[car.lastLap?`last ${lapTime(car.lastLap)}`:'',car.bestLap?`best ${lapTime(car.bestLap)}`:''].filter(Boolean).join(', ');
 if(car.finishTime!==null||race.phase==='finished')return [
  title,`Status: Race finished in ${place}.`,`Laps: ${laps||'none'}`,
  `Stops: ${car.stops}`,`Penalties: ${car.penalty?seconds(car.penalty):'none'}`,
  `Track limits warnings: ${car.warnings}`,
 ].join('\n');

 const row=(offset:number)=>o.standings.find(({pos})=>pos===telemetry.position+offset);
 const rival=(offset:-1|1)=>{
  const other=row(offset);
  if(!other)return 'nobody';
  return `${other.code} ${seconds(Math.abs(other.gapToUsSeconds))}, ${other.pit==='none'?`${other.compound} ${percent(other.wear)} worn`:'in the pits'}`;
 };
 const panels=damagedPanels(o.damage),damage=Math.round(damageLevel(o.damage)*100);
 const pitState=pit.phase==='none'
  ?`${pit.stops} stop${pit.stops===1?'':'s'} so far. Stopping now costs ${seconds(pit.pitLossSeconds)}, rejoin about P${Math.max(telemetry.position,pit.estimatedRejoinPosition)}. ${pit.pastCommitment?'Too late for this lap.':`Entry in ${pit.distanceToCommitmentM} m.`}${pit.plannedCompound?` Stop called for this lap, ${pit.plannedCompound} tyres. The car turns in by itself. P cancels it.`:driverMode==='human'?' The driver presses P to stop.':''}`
  :`${pit.phase==='stopped'?'In the box':pit.phase==='entry'?'Entering the pit lane':'Leaving the pits'}, ${pit.plannedCompound??tyres.compound} tyres.`;
 const wet=weather.wetness>.05?`track ${percent(weather.wetness)} wet, by sector ${weather.sectorWetness.map(percent).join(' ')}`:'dry track';
 const flag={green:'green',yellow:'YELLOW','safety-car':'SAFETY CAR'}[raceControl.flag];
 const calls=callsToMake(race,o);
 return [
  title,
  `Lap: ${telemetry.lap} of ${race.laps}, sector ${telemetry.sector}, ${track.cornerName(car.distance)}`,
  `Position: ${place}`,
  `Ahead: ${rival(-1)}`,
  `Behind: ${rival(1)}${gaps.closingBehind!==null&&gaps.closingBehind>1?', closing':''}`,
  `Speed: ${telemetry.speedKph} km/h, gear ${car.gear}`,
  `Tyres: ${tyres.compound}, ${percent(tyres.wear)} worn, ${tyres.temperatureC} °C, about ${tyres.estimatedLapsToCliff} laps left`,
  `Spare sets: ${(Object.entries(tyres.availableSets) as [Compound,number][]).filter(([,n])=>n>0).map(([c,n])=>`${c} ${n}`).join(', ')||'none'}`,
  `Fuel: ${fuel.remainingKg.toFixed(1)} kg, ${fuel.projectedAtFlagKg.toFixed(1)} kg at the flag`,
  `Battery: ${Math.round(car.ers)}%, ${Math.round(energy.ersUsedThisLapKJ/100)/10} of ${energy.ersLapLimitKJ/1000} MJ used this lap${telemetry.drsAvailable?'. DRS available':''}`,
  `Pit: ${pitState}`,
  `Lap times: ${laps||'none yet'}`,
  `Weather: ${wet}. Outlook ${weather.outlook==='dry'?'dry':weather.outlook+' rain'}`,
  `Flag: ${flag}${raceControl.speedLimitKph?`, limit ${raceControl.speedLimitKph} km/h`:''}`,
  `Damage: ${damage?`${damage}%${panels.length?`, ${panels.join(', ')}`:', minor'}`:'none'}${telemetry.penaltySeconds?`. Penalty ${seconds(telemetry.penaltySeconds)}`:''}`,
  `CALL NOW: ${calls.map(({text})=>text).join(' ')||'Nothing urgent.'}`,
 ].join('\n');
}
