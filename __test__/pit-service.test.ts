import {describe,expect,it} from 'vitest';
import {createRace,DT,humanInputToControls,steeringTo,stepRace} from '../src/race/physics';
import {pitCard} from '../src/race/pit-call';
import {startingRaceControl} from '../src/race/race-control';
import {kerbHeight} from '../src/race/suspension';
import {grid,opponents} from '../src/race/grid';
import {advanceField} from '../src/race/field-physics';
import {GARAGE_FACE,giveMergeRoom,pitQueueSpeed,freshTyresFitted,visibleCompound,TYRE_REFIT_S} from '../src/race/pit-service';
import {getTrack} from '../src/race/track';
import {BOX_OFFSET,repairEnd,repairFit,canRelease,serviceComplete,servicePhase,releaseConflict,cornerLocked,garageVisits,pitRoute,cornerService,frontJackPose,jackLift,pitBox,pitBoxOffset,releaseGreen,serviceClock} from '../src/race/pit-service';

describe('pit service',()=>{
 it('shows the tyres that are fitted even during a long repair or a traffic hold',()=>{
  const r=createRace(),a=r.cars.a,other=r.field[0];
  Object.assign(a,{pit:'stopped',pitTime:.5,totalStop:6,compound:'intermediate'});
  a.instruction.tyre='medium';
  Object.assign(other,{pit:'stopped',service:5.5,totalStop:6,compound:'medium',previousCompound:'intermediate'});
  for(const [seconds,expected] of [[.5,'intermediate'],[TYRE_REFIT_S+.01,'medium'],[5,'medium'],[7,'medium']] as const){
   a.pitTime=seconds;other.service=Math.max(0,6-seconds);
   for(const car of [a,other]){
    expect(visibleCompound(car)).toBe(expected);
    expect(freshTyresFitted(car)).toBe(expected==='medium');
   }
  }
  expect(a.compound).toBe('intermediate');
  expect(other.compound).toBe('medium');
 });
 const venues=['monza','silverstone','spa-francorchamps','las-vegas'] as const;
 it.each(venues)('tucks behind a car on the pit side before turning across its lane at %s',id=>{
  const t=getTrack(id),r=createRace(3,id),through=r.cars.a,boxing=r.field[0];
  r.field=[boxing];r.cars.b.finishTime=40;
  Object.assign(boxing,{distance:t.PIT_ENTRY-10,offset:0,speed:17});
  Object.assign(through,{distance:t.PIT_ENTRY-11,offset:t.PIT_SIDE*2.3,speed:17});
  expect(pitQueueSpeed(r,t,boxing,true)).toBeLessThan(through.speed);
  through.offset*=-1;
  expect(pitQueueSpeed(r,t,boxing,true)).toBe(Infinity);
  through.offset*=-1;through.distance+=16;
  expect(pitQueueSpeed(r,t,boxing,true)).toBe(Infinity);
 });
 for(const assisted of [true,false])it.each(venues)(`drives through a full ${assisted?'assisted':'manual'} stop on %s without teleporting or clipping the walls`,id=>{
  const t=getTrack(id),r=createRace(3,id),car=r.cars.a,box=pitBox(t,'a');
  r.phase='racing';r.field=[];r.time=65;r.cars.b.finishTime=64;
  Object.assign(car,{distance:t.PIT_ENTRY-(assisted?245:48),offset:0,speed:assisted?54:21,damage:[.25,0,0,0]});
  car.instruction.box=true;car.instruction.tyre='hard';
  const phases=[car.pit];
  let peakDecel=0,laneSpeed=0,arrivalSpeed=Infinity,arrivalError=Infinity;
  for(let i=0;i<7200;i++){
   const prior=car.pit,speed=car.speed;
   const target=prior==='exit'?18:prior==='stopped'?0:Math.min(22,Math.sqrt(10*Math.max(0,box-car.distance-speed*.35))+.35);
   const aim=pitRoute(t,car.distance+7,box);
   const steer=steeringTo(t,car.distance,car.offset,car.heading,7,aim)/(.38*Math.max(.18,1-speed/95*.76));
   stepRace(r,{a:humanInputToControls(car,assisted?{throttle:1,brake:0,steer:0,pitAssist:true}:
    {throttle:Math.max(0,(target-speed)*.33),brake:Math.max(0,(speed-target)*.3),steer,pitAssist:false})});
   peakDecel=Math.max(peakDecel,(speed-car.speed)/DT);
   if(car.pit!=='none')laneSpeed=Math.max(laneSpeed,car.speed);
   if(prior===car.pit)continue;
   phases.push(car.pit);
   if(car.pit==='stopped'){arrivalSpeed=speed;arrivalError=Math.abs(car.offset-pitBoxOffset(t));}
   if(car.pit==='none')break;
  }
  expect(phases).toEqual(['none','entry','stopped','exit','none']);
  expect(peakDecel).toBeLessThan(5*9.81);
  expect(laneSpeed).toBeLessThanOrEqual(t.PIT_LIMIT+.01);
  expect(arrivalSpeed).toBeLessThan(.6);expect(arrivalError).toBeLessThan(.3);
  expect(car.offset*t.PIT_SIDE).toBeGreaterThan(3);
  expect(car).toMatchObject({stops:1,warnings:0,compound:'hard'});
  expect(car.damage).toBeUndefined();expect(car.lastImpact).toBeUndefined();
 });
 it.each(venues)('keeps a manually steered car outside the garage at %s',id=>{
  const t=getTrack(id),r=createRace(3,id),c=r.cars.a;
  r.phase='racing';r.field=[];r.cars.b.finishTime=0;
  Object.assign(c,{pit:'entry',speed:18,offset:t.PIT_SIDE*18,distance:pitBox(t,'a')-80});
  let outer=0;
  for(let i=0;i<360;i++){
   stepRace(r,{a:humanInputToControls(c,{steer:-t.PIT_SIDE*.6,throttle:.4,brake:0,pitAssist:false})});
   outer=Math.max(outer,c.offset*t.PIT_SIDE+Math.abs(Math.cos(c.heading))+2.8*Math.abs(Math.sin(c.heading)));
  }
  expect(outer).toBeLessThanOrEqual(GARAGE_FACE+.01);
  expect(c.lastImpact?.source).toBe('BARRIER');expect(c.speed).toBeGreaterThan(10);
 });
 it('brakes earlier on wet slicks behind a slow queue at pit entry',()=>{
  const t=getTrack('las-vegas'),r=createRace(3,t.id),a=r.cars.a,b=r.cars.b;
  r.field=[];
  Object.assign(a,{pit:'entry',distance:t.PIT_ENTRY+62,speed:22,offset:-14});
  Object.assign(b,{pit:'entry',distance:t.PIT_ENTRY+103,speed:4,offset:-18});
  const wet=pitQueueSpeed(r,t,a,false,.34);
  expect(wet).toBeLessThan(16);
  expect(wet).toBeGreaterThan(b.speed);
  expect(pitQueueSpeed(r,t,a,false,1)).toBeGreaterThan(a.speed);
 });
 it.each(['wet','intermediate','medium'] as const)('brakes for the inside radius of the Vegas pit exit on %s tyres',compound=>{
  const t=getTrack('las-vegas'),r=createRace(3,t.id),c=r.cars.a;
  r.phase='racing';r.time=65;r.field=[];r.cars.b.finishTime=64;
  r.control=startingRaceControl('dry');
  const water=compound==='medium'?.65:.25;
  r.control.wetness=water;r.control.sectorWetness=[water,water,water];
  Object.assign(c,{pit:'exit',distance:t.LENGTH+51,offset:t.PIT_SIDE*18,speed:t.PIT_LIMIT,lap:1,temperature:49,compound});
  let drift=0;
  for(let tick=0;tick<2400&&c.distance<t.LENGTH+245;tick++){
   stepRace(r);
   drift=Math.max(drift,Math.abs(c.offset-t.pitOffset(c.distance)));
  }
  expect(c.distance).toBeGreaterThanOrEqual(t.LENGTH+245);
  expect(drift).toBeLessThan(.5);
  expect(c.lastImpact).toBeUndefined();
  expect(c.damage).toBeUndefined();
 });
 it('allows a manual driver to back out before the splitter',()=>{
  const t=getTrack('monza'),r=createRace(3,t.id),c=r.cars.a;
  r.phase='racing';r.field=[];r.cars.b.finishTime=0;
  Object.assign(c,{pit:'entry',speed:18,offset:-11.6,distance:t.PIT_ENTRY+55});
  c.instruction.box=true;
  stepRace(r,{a:humanInputToControls(c,{steer:-.5,throttle:1,brake:0,pitAssist:false})});
  expect(c).toMatchObject({pit:'none',warnings:0,instruction:{box:false}});
 });
 it('keeps a gap to lapped traffic at the entrance and leaves space when it rejoins',()=>{
  const t=getTrack('spa-francorchamps'),r=createRace(3,t.id),a=r.cars.a,b=r.cars.b;r.field=[];
  Object.assign(a,{distance:t.LENGTH+t.PIT_ENTRY+1,pit:'entry',speed:22});
  Object.assign(b,{distance:t.PIT_ENTRY+9,pit:'entry',speed:17});
  expect(pitQueueSpeed(r,t,a)).toBeLessThan(b.speed);
  b.pit='none';expect(pitQueueSpeed(r,t,a)).toBe(Infinity);
  Object.assign(b,{distance:t.PIT_EXIT-40,pit:'exit'});
  a.distance=t.LENGTH+t.PIT_EXIT-80;a.pit='none';
  expect(giveMergeRoom(r,t,a,3)).toBeLessThan(0);
  b.finishTime=0;expect(giveMergeRoom(r,t,a,3)).toBe(3);
 });
 it.each(['monza','silverstone','spa-francorchamps','las-vegas'] as const)('guides a manual pit entry past the wall to the assigned box at %s',id=>{
  const track=getTrack(id),race=createRace(3,id),car=race.cars.a;
  race.phase='racing';race.field=[];
  const lap=track.LENGTH,station=lap+pitBox(track,'a'),side=track.PIT_SIDE;
  const update=()=>stepRace(race,{a:humanInputToControls(car,{throttle:0,brake:0,steer:0,pitAssist:false})});
  Object.assign(car,{lap:1,distance:lap+track.PIT_ENTRY-.03,speed:18,offset:0});
  car.instruction.box=true;
  update();
  expect(car.pit).toBe('none');
  Object.assign(car,{distance:lap+track.PIT_ENTRY+70,offset:side*12});
  update();
  expect(car.pit).toBe('entry');
  Object.assign(car,{distance:station-19,offset:side*18,speed:22});
  const cue=pitCard(race,'a',{next:'soft',pitAssist:false});
  expect(cue?.detail).toBe('Box in 19 m · Brake · Move '+(side<0?'left':'right')+'.');
  Object.assign(car,{distance:station-.01,offset:side*23,speed:3,heading:.04,lateralVelocity:1.3});
  update();
  expect(car).toMatchObject({pit:'stopped',speed:0,lateralVelocity:0,steering:0,lateralG:0,brake:1,throttle:0});
  expect(car.distance).toBeCloseTo(station);
 });
 it.each([[-18,4],[-23,21],[-23,4,.35]])('skips unsafe service at offset %s and speed %s with the pit assist off',(offset,speed,heading=0)=>{
  const track=getTrack('monza'),race=createRace(3,track.id),car=race.cars.a;
  race.phase='racing';race.field=[];
  Object.assign(car,{distance:pitBox(track,'a')-.01,offset,speed,heading,pit:'entry',pitTime:2.6});
  car.instruction.box=true;
  const compound=car.compound;
  stepRace(race,{a:humanInputToControls(car,{throttle:0,brake:0,steer:0,pitAssist:false})});
  expect(car).toMatchObject({pit:'exit',pitTime:0,compound,stops:0,instruction:{box:false}});
  expect(car.speed).toBeGreaterThan(0);
  expect(garageVisits(track,race.cars).size).toBe(0);
  expect(pitCard(race,'a',{next:'soft',pitAssist:false})?.title).toMatch(/Missed box/);
 });
 it.each(['monza','las-vegas'] as const)('services simultaneous arrivals in separate boxes on %s',id=>{
  const race=createRace(3,id),track=getTrack(id);race.phase='racing';
  for(const team of ['a','b'] as const){
   Object.assign(race.cars[team],{distance:pitBox(track,team)-.01,offset:-18,pit:'entry',speed:3});
   race.cars[team].instruction.tyre=team==='a'?'hard':'soft';
  }
  stepRace(race);
  const {a,b}=race.cars;
  expect([a.pit,b.pit]).toEqual(['stopped','stopped']);expect(a.distance-b.distance).toBeCloseTo(28);
  for(let i=0;i<311;i++)stepRace(race);
  expect([a.pit,b.pit]).toEqual(['stopped','stopped']);
  stepRace(race);expect([a.pit,b.pit,a.compound,b.compound]).toEqual(['exit','exit','hard','soft']);
 });
 it.each(['monza','las-vegas'] as const)('clears the splitter and timing islands with the full car footprint on %s',id=>{
  const t=getTrack(id),race=createRace(3,id),start=t.PIT_ENTRY-150;
  race.phase='racing';race.field=[];
  for(const [a,b] of t.pitOpenings)for(let d=a;d<=b;d+=.5)
   expect(kerbHeight(t,d,-t.trackHalfWidth(d)-.55)).toBe(0);
  for(const [index,car] of Object.values(race.cars).entries()){
   Object.assign(car,{distance:start-index*18,offset:index?3:-3,speed:60});
   car.instruction.box=true;
  }
  // The timing island projects 1.44 m beyond the divider centre at -12 m.
  let closest=Infinity;const crossed=new Set<number>();
  const check=(id:number,d:number,offset:number,heading:number)=>{
   if(d+3<t.PIT_WALL_START||d-3>t.PIT_STOP+12)return;
   crossed.add(id);const rightEdge=offset+Math.abs(Math.cos(heading))+2.93*Math.abs(Math.sin(heading));
   closest=Math.min(closest,-13.44-rightEdge);
  };
  for(let i=0;i<3000;i++){
   stepRace(race);for(const [i,c] of Object.values(race.cars).entries())check(i,c.distance,c.offset,c.heading);
  }
  const ai=createRace(3,id);
  for(const [i,c] of ai.field.entries())Object.assign(c,{distance:start+(i%2)*t.LENGTH-i*6,speed:64,offset:i%2?3:-3});
  for(let i=0;i<1100;i++){
   advanceField(ai,t,1/30);for(const [i,c] of ai.field.entries())check(i+2,t.wrap(c.distance),c.offset,c.pitHeading??0);
  }
  expect(closest).toBeGreaterThan(.75);expect(crossed.size).toBe(22);
 });
 it.each(['monza','las-vegas','spa-francorchamps'] as const)('parks every constructor at a unique garage off the through lane on %s',id=>{
  const t=getTrack(id),s=createRace(3,id);s.phase='racing';
  const garageOffset=pitBoxOffset(t);
  expect(Math.sign(garageOffset)).toBe(id==='spa-francorchamps'?1:-1);
  expect(new Set(grid.map(e=>pitBox(t,e.team))).size).toBe(11);
  for(const [i,c] of s.field.entries()){
   const box=pitBox(t,opponents[i].team)+(i%2)*t.LENGTH;
   Object.assign(c,{distance:box-.05,offset:garageOffset,speed:8});
  }
  s.cars.a.finishTime=s.cars.b.finishTime=0;
  const serviced=new Set<number>();
  for(let i=0;i<650;i++){
   advanceField(s,t,1/30);
   const active=new Set<string>();
   for(const [j,c] of s.field.entries())if(c.service>0){
    const name=opponents[j].team;expect(active.has(name)).toBe(false);active.add(name);
    expect(t.wrap(c.distance)).toBeCloseTo(pitBox(t,name));expect(c.offset).toBeCloseTo(garageOffset);
    serviced.add(j);
   }
   if(serviced.size===20)break;
  }
  expect(serviced.size).toBe(20);
 });
 for(const playerFirst of [true,false])it.each(['monza','las-vegas'] as const)('double-stacks Ferrari while through traffic passes on %s, player first '+playerFirst,id=>{
  const t=getTrack(id),s=createRace(3,id);s.phase='racing';
  const box=pitBox(t,'Ferrari'),a=s.cars.a,lec=s.field[opponents.findIndex(e=>e.code==='LEC')];
  const otherIndex=opponents.findIndex(e=>e.code==='HUL'),rival=s.field[otherIndex];
  for(const c of s.field)c.finishTime=0;
  s.cars.b.finishTime=0;
  Object.assign(a,{pit:'entry',distance:box-(playerFirst?.08:10),offset:BOX_OFFSET,speed:5,damage:[.5,0,0,0]});
  Object.assign(lec,{pit:'entry',distance:t.LENGTH+box-(playerFirst?10:.08),offset:BOX_OFFSET,speed:5,finishTime:null});
  Object.assign(rival,{distance:box+(otherIndex%2)*t.LENGTH-13,offset:-18,speed:18,finishTime:null});
  const order:string[]=[];let waited=false,passed=false;
  for(let i=0;i<2700;i++){
   stepRace(s);
   const aIn=a.pit==='stopped',lIn=lec.service>0;
   expect(aIn&&lIn).toBe(false);
   const visits=garageVisits(t,s.cars,s.field);
   if(aIn||lIn){
    const code=aIn?'HAM':'LEC';if(!order.includes(code))order.push(code);
    expect(visits.get('Ferrari')?.entry.code).toBe(code);
    if(order.length===1){
     const tail=playerFirst?lec:a;
     if(tail.speed<.1&&Math.abs(t.wrap(tail.distance)-box+7.5)<.1)waited=true;
     if(t.wrap(rival.distance)>box+6)passed=true;
     if(!playerFirst)expect(a.damage?.[0]).toBe(.5);
    }
   }
  }
  expect(waited).toBe(true);expect(passed).toBe(true);expect(order).toEqual(playerFirst?['HAM','LEC']:['LEC','HAM']);
  expect(a.stops).toBe(1);expect(a.damage).toBeUndefined();
  expect(pitRoute(t,box,box)).toBe(BOX_OFFSET);
 });
 it('keeps a crew at home when an older snapshot reports a stop at another garage',()=>{
  const race=createRace(),track=getTrack('monza');
  const index=opponents.findIndex(e=>e.code==='LEC');
  Object.assign(race.field[index],{pit:'stopped',service:1,distance:pitBox(track,'Mercedes'),offset:BOX_OFFSET});
  expect(garageVisits(track,race.cars,race.field).size).toBe(0);
 });
 it('pivots around the planted front jack and signals only after withdrawal',()=>{
  expect(frontJackPose(1.65)).toMatchObject({pivot:1,withdraw:0});
  for(let tick=0;tick<=312;tick++){
   const t=tick/120;
   if(!releaseGreen(t))continue;
   const jack=frontJackPose(t);expect(jack.withdraw).toBe(1);
   // The outer caster is .245 m from centre. Clear the car's full metre of half-span.
   expect(jack.x-.245).toBeGreaterThan(1.05);
   expect(jackLift({distance:0,pit:'stopped',pitTime:t})).toMatchObject({front:0,rear:0});
   for(let i=0;i<4;i++)expect(cornerService(t,i)).toEqual({off:false,remove:1,fit:1,gun:0});
  }
  expect(releaseGreen(2.55)).toBe(false);
  expect(releaseGreen(2.57)).toBe(true);
 });
 it('pitches nose-up during loading and settles after the drop',()=>{
  const car={distance:0,pit:'stopped',pitTime:.20};
  const lift=jackLift(car);expect(lift.front).toBeGreaterThan(lift.rear);
  car.pitTime=2.43;expect(jackLift(car).dropBounce).toBeLessThan(0);
  car.pitTime=2.65;expect(jackLift(car).dropBounce).toBe(0);
 });
 it('recognises a damaged opponent and charges the same repair time as a player',()=>{
  const t=getTrack('monza'),race=createRace(3),car=race.field[0];
  race.phase='racing';race.time=72;
  race.cars.a.finishTime=race.cars.b.finishTime=0;
  race.field=[car];
  const team=opponents[0].constructorId,box=pitBox(t,team);
  Object.assign(car,{speed:33,offset:0,distance:t.PIT_ENTRY-240,plannedStops:[],damage:[0,0,.75,0]});
  advanceField(race,t,1/30);
  expect(car.weatherPit).toBeCloseTo(t.PIT_ENTRY);
  Object.assign(car,{speed:5,distance:box-.025,offset:pitBoxOffset(t)});
  advanceField(race,t,1/30);
  expect(car.pit).toBe('stopped');
  expect(car.service).toBeCloseTo(8.6);
  for(let i=0;i<120;i++)advanceField(race,t,1/30);
  const visit=garageVisits(t,race.cars,race.field).get(team)!;
  expect(visit.car.pitTime).toBeCloseTo(4);
  expect(repairEnd(visit.car)).toBe(-1);
  expect(servicePhase(visit.car)).toBe('Repairs');
  expect(jackLift(visit.car).rear).toBeGreaterThan(.08);
  expect(car.damage).toBeDefined();
  for(let i=0;i<140;i++)advanceField(race,t,1/30);
  expect(car.pit).toBe('exit');
  expect(car.damage).toBeUndefined();
  expect(servicePhase(garageVisits(t,race.cars,race.field).get(team)!.car)).toBe('Release');
 });

 it('fits the new wing before lowering the jacks and restores it when seeking backwards',()=>{
  const car=createRace(2).cars.a;
  Object.assign(car,{pit:'stopped',pitTime:4.2,totalStop:6.6,damage:[.5,.1,0,0]});
  expect(repairEnd(car)).toBe(1);
  expect(repairFit(car)).toBe(0);
  car.pitTime=5;
  expect(repairFit(car)).toBeGreaterThan(0);
  expect(repairFit(car)).toBeLessThan(1);
  car.pitTime=5.82;
  expect(repairFit(car)).toBe(1);
  expect(jackLift(car).front).toBeGreaterThan(.08);
  car.pitTime=4;
  expect(repairFit(car)).toBe(0);
 });

 it('holds the jack and release signal throughout a damage repair',()=>{
  const car={distance:0,pit:'stopped',pitTime:5,totalStop:8.6};
  expect(jackLift(car)).toEqual({front:.086,rear:.086,dropBounce:0});
  expect(releaseGreen(serviceClock(car))).toBe(false);
  car.pitTime=8.57;
  expect(jackLift(car)).toMatchObject({front:0,rear:0});
  expect(canRelease(car)).toBe(false);
  car.pitTime=8.6;expect(canRelease(car)).toBe(true);
 });
 it.each(['monza','silverstone','spa-francorchamps','las-vegas'] as const)('keeps the light red for passing traffic on a different lap at %s',id=>{
  const track=getTrack(id),race=createRace(4,id),car=race.cars.a,other=race.cars.b;
  const box=pitBox(track,'a');
  Object.assign(car,{pit:'stopped',distance:track.LENGTH+box,offset:pitBoxOffset(track),pitTime:2.6,totalStop:2.6});
  Object.assign(other,{pit:'exit',distance:box-25,offset:track.pitOffset(box-25),speed:22});
  expect(serviceComplete(race,track,car,2.6)).toBe(false);
  expect(canRelease(car)).toBe(false);expect(servicePhase(car)).toBe('Hold for traffic');
  car.pitTime=2.9;
  expect(serviceComplete(race,track,car,2.6)).toBe(false);
  expect(car.releaseDelay).toBeCloseTo(.3);
  other.distance=box+2;
  expect(serviceComplete(race,track,car,2.6)).toBe(true);
  expect(canRelease(car)).toBe(true);
  other.distance=box-25;other.offset=pitBoxOffset(track);
  expect(releaseConflict(track,box,other)).toBe(false);
  other.offset=track.pitOffset(box-25);other.speed=0;
  expect(releaseConflict(track,box,other)).toBe(false);
  other.speed=22;other.pit='none';expect(releaseConflict(track,box,other)).toBe(false);
 });
 it('holds all four confirmed corner signals during a long repair',()=>{
  const car={distance:0,pit:'stopped',pitTime:4,totalStop:6.7};
  expect(servicePhase(car)).toBe('Repairs');
  for(let i=0;i<4;i++)expect(cornerLocked(serviceClock(car),i)).toBe(true);
  expect(canRelease(car)).toBe(false);
 });
 it('keeps the car lifted while any wheel is off and clears the guns before release',()=>{
  for(let i=0;i<4;i++){
   expect(cornerService(.20,i).gun).toBeGreaterThan(.5);
   expect(cornerService(.85,i).off).toBe(true);
   expect(cornerService(1.9,i).off).toBe(false);
   for(let tick=0;tick<=312;tick++){
    const t=tick/120,c=cornerService(t,i);
    if(c.off)expect(jackLift({distance:0,pit:'stopped',pitTime:t})).toEqual({front:.086,rear:.086,dropBounce:0});
   }
   expect(cornerService(2.6,i)).toEqual({off:false,remove:1,fit:1,gun:0});
  }
  expect(jackLift({distance:0,pit:'exit',pitTime:2.6})).toEqual({front:0,rear:0,dropBounce:0});
 });
});
