import {mockEngineer} from './brains';
import {dryCompoundRuleSatisfied} from './physics';
import {pitCommitmentPoint} from './strategy-calls';
import {observeStrategy} from './strategy-observation';
import {getTrack} from './track';
import {BOX_SPEED,boxGap,pitBox,pitRoute,servicePhase,teammateInBox} from './pit-service';
import {playerEntry} from './grid';
import type {Car,Compound,Instruction,Race,Team} from './types';

/** What the driver asked for from the cockpit. */
export interface DriverPitCall {lap:number;stops:number;box:boolean;tyre:Compound}

export const compoundName=(tyre:Compound)=>tyre==='wet'?'full wet':tyre;
/** The call holds until the stop is made, or until its lap ends. */
export const driverCallStands=(car:Car,call:DriverPitCall|undefined):call is DriverPitCall=>
 call!==undefined&&car.stops===call.stops&&(car.pit!=='none'||call.lap>=car.lap);
export const canOrderPit=(race:Race,car:Car)=>race.phase==='racing'&&car.finishTime===null&&car.pit==='none';

export function pitOrder(car:Car,box:boolean,tyre:Compound):Instruction{
 return {...car.instruction,box,tyre:box?tyre:car.compound,line:box?`Copy. Box this lap for ${compoundName(tyre)} tyres.`:'Copy. Stay out.'};
}

/** An automatic order can change the pace, but not the pit call that the driver made. */
export function keepDriverCall(instruction:Instruction,car:Car,call:DriverPitCall):Instruction{
 const nextLap=call.lap>car.lap&&car.pit==='none';
 const box=nextLap?car.instruction.box:call.box,tyre=box?call.tyre:car.compound;
 const same=instruction.box===box&&(!box||instruction.tyre===tyre);
 const line=same||(nextLap&&!instruction.box)?instruction.line
  :nextLap?`Box next lap for ${compoundName(call.tyre)} tyres.`
  :box?`Box this lap for ${compoundName(tyre)} tyres.`:'Staying out this lap, as you asked.';
 return {...instruction,box,tyre,line};
}

export interface PitCard {
 state:'advised'|'ordered'|'queued'|'lane';
 title:string;detail:string;
 /** The label of the pit button. Without it, there is nothing left to decide. */
 action?:string;
}

/** What the cockpit tells the driver about a stop. Null when there is nothing to decide. */
export function pitCard(race:Race,team:Team,{next,queued,declined=false,manual=true,pitAssist=true}:
 {next:Compound;queued?:Compound;declined?:boolean;manual?:boolean;pitAssist?:boolean}):PitCard|null{
 const car=race.cars[team],track=getTrack(race.circuit);
 if(race.phase!=='racing'||car.finishTime!==null)return null;
 const fitted=compoundName(car.instruction.tyre);
 if(car.pit==='stopped')return {state:'lane',title:`${servicePhase(car)} · ${fitted}`,
  detail:car.releaseDelay!==undefined?'Fast lane occupied. Wait for green.':`${car.pitTime.toFixed(1)} s · Hold for the release light.`};
 if(car.pit==='entry'){
  const box=pitBox(track,team),gap=Math.max(0,-boxGap(track,car.distance,box));
  const title=`In the pit lane · ${fitted}`;
  if(teammateInBox(race,track,playerEntry(team),car.distance,box)){
   return {state:'lane',title:'Box occupied',detail:'Hold behind your teammate.'};
  }
  let tip='Limiter on.';
  if(manual&&!pitAssist){
   const offset=pitRoute(track,car.distance+Math.min(9,gap),box)-car.offset;
   const brake=car.speed>BOX_SPEED&&car.speed*car.speed>=14*Math.max(0,gap-6);
   const line=Math.abs(offset)>.8?(offset<0?'Move left':'Move right'):'Hold line';
   tip=(brake?'Brake · ':'')+line+'.';
  }
  return {state:'lane',title,detail:`Box in ${Math.ceil(gap)} m · ${tip}`};
 }
 if(car.pit==='exit')return {state:'lane',
  title:car.pitTime===0?'Missed box · No tyre change':'Leaving the pits',
  detail:manual&&!pitAssist?'Limiter on. You steer.':'Limiter on. The car drives itself.'};
 const past=car.distance>=0&&track.wrap(car.distance)>pitCommitmentPoint(track.PIT_ENTRY);
 const entry=Math.round(track.wrap(track.PIT_ENTRY-car.distance)/10)*10;
 if(car.instruction.box)return {state:'ordered',title:`Box this lap · ${fitted}`,
  detail:`Pit entry in ${entry} m. ${pitAssist||!manual?'The car turns in by itself.':'Then steer to your box.'}`,
  ...(past?{}:{action:'Stay out'})};
 if(queued)return {state:'queued',title:`Box next lap · ${compoundName(queued)}`,detail:'Too late for this lap.',action:'Cancel'};
 if(!manual||declined||past)return null;
 const plan=mockEngineer(race,team,true);
 return plan.box?{state:'advised',title:`Pit stop advised · ${compoundName(next)}`,detail:`Pit entry in ${entry} m. Your call.`,action:'Box this lap'}:null;
}

export interface PitStrategyOdds {
 rejoinText: string;
 ruleText: string;
 warning?: string;
}

/** Projected rejoin position, traffic, and mandatory compound rule status for the cockpit pit UI. */
export function pitStrategyOdds(race: Race, team: Team): PitStrategyOdds | null {
 if (race.phase !== 'racing') return null;
 const car = race.cars[team];
 if (car.finishTime !== null) return null;
 const obs = observeStrategy(race, team);
 const traffic = obs.pit.rejoinTrafficAhead && obs.pit.rejoinTrafficAhead.gapSeconds < 2.2
  ? `behind ${obs.pit.rejoinTrafficAhead.code} (+${obs.pit.rejoinTrafficAhead.gapSeconds.toFixed(1)}s)`
  : 'clear air';
 const rejoinText = `Rejoin ~P${obs.pit.estimatedRejoinPosition} · ${traffic}`;
 const ruleMet = dryCompoundRuleSatisfied(race, car);
 const ruleText = race.wetRace ? 'Wet race · free tyres' : ruleMet ? '2-compound rule met' : '2nd dry compound required';
 const warning = obs.pit.teammateInPitLane ? 'Double-stack risk · teammate in pit lane' : undefined;
 return {rejoinText, ruleText, warning};
}

