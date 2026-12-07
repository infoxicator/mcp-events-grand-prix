import {raceGrid,paints} from './grid';
import {getTrack,type CircuitId} from './track';
import type {ReplayDriver,ReplayPoint,ReplayPositions,ReplayRace,ReplayTiming} from './replay';

export const relayCatalog:ReplayRace[]=[
 {id:'701',name:'Copper Sprint',circuit:'Monza',year:2026,date:'2026-03-14',laps:8},
 {id:'702',name:'Cloudbank Challenge',circuit:'Silverstone',year:2026,date:'2026-04-18',laps:8},
];
export const isRelayScenario=(id:string)=>relayCatalog.some(race=>race.id===id);

// Deterministic practice runs. Timing, motion, pit stops and pass order come
// from the same lap clock. No historical data or archive network calls are used.
export function relayScenario(race:ReplayRace){
 const wet=race.id==='702',laps=race.laps!,id:CircuitId=wet?'silverstone':'monza';
 const track=getTrack(id),grid=raceGrid('unbranded');
 const point=(distance:number,lane=0):ReplayPoint=>{
  const p=track.pointAt(distance,lane);
  return [Math.round(p.x),Math.round(p.z),0];
 };
 const motion:ReplayPositions={step:1000,track:Array.from({length:256},(_,i)=>point(i*track.LENGTH/256)),cars:{},telemetry:{}};
 const drivers:ReplayDriver[]=grid.map((entry,slot)=>{
  const stopLap=3+slot%3,pace=(wet?97000:88000)+slot*95;
  const d:ReplayDriver={number:entry.number,name:entry.name,code:entry.code,team:entry.team,color:paints(entry)[0],
   laps:[],stints:[[0,1,'medium',0]],pits:[],positions:[],gaps:[],end:0,out:false,finish:null};
  let start=0;
  for(let lap=1;lap<=laps;lap++){
   const service=lap===stopLap?21000:0;
   const duration=pace+(lap===1?slot*190:0)+Math.round(450*Math.sin(slot+lap))+service;
   const sec=duration/1000;
   d.laps.push([start,lap,sec,[sec*.31,sec*.36,sec*.33]]);
   if(service){
    d.pits.push([start+duration-service,start+duration,lap]);
    d.stints.push([start+duration,lap+1,wet?'intermediate':'hard',0]);
   }
   start+=duration;
  }
  d.end=start;
  motion.cars[d.number]=[];motion.telemetry[d.number]=[];
  return d;
 });
 const duration=Math.max(...drivers.map(d=>d.end));
 [...drivers].sort((a,b)=>a.end-b.end).forEach((d,i)=>d.finish=i+1);
 for(let time=0;time<=duration+1000;time+=1000){
  const order=drivers.map((d,i)=>{
   const lap=d.laps.findLast(([start])=>start<=time)!;
   const stop=d.pits.find(pit=>pit[2]===lap[1]);
   const movingTime=lap[2]!*1000-(stop?stop[1]-stop[0]:0);
   const fraction=Math.min(1,(time-lap[0])/movingTime);
   const distance=(lap[1]-1+fraction)*track.LENGTH;
   motion.cars[d.number].push(...point(distance,i%2?1.5:-1.5));
   const speed=fraction===1?0:Math.round(track.LENGTH/movingTime*3600);
   motion.telemetry[d.number].push(speed,speed?6:1,speed?85:0,speed?0:100);
   return {d,distance};
  }).sort((a,b)=>b.distance-a.distance||a.d.end-b.d.end);
  order.forEach(({d,distance},i)=>{
   if(time>d.end)return;
   if(d.positions.at(-1)?.[1]!==i+1)d.positions.push([time,i+1]);
   if(time%5000===0)d.gaps.push([time,(order[Math.max(0,i-1)].distance-distance)/60,(order[0].distance-distance)/60]);
  });
 }
 const timing:ReplayTiming={...race,laps,duration,drivers,
  control:[[0,'SESSION STARTED','GREEN','Track','SessionStatus'],[duration,'FINISH','CHEQUERED','Track','Flag']],
  weather:[[0,false,21,28],...(wet?[[280000,true,17,20] as ReplayTiming['weather'][number]]:[])]};
 return {timing,motion};
}

const scenarios=new Map<string,ReturnType<typeof relayScenario>>();
export function practiceAsset(name:string){
 if(name==='index')return relayCatalog;
 if(name==='archive')return [];
 const id=name.replace(/-positions$/,'');
 const race=relayCatalog.find(r=>r.id===id);
 if(!race)return null;
 let data=scenarios.get(id);
 if(!data){data=relayScenario(race);scenarios.set(id,data);}
 return id===name?data.timing:data.motion;
}
