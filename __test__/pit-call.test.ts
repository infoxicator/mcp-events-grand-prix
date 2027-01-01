import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {RaceRoom} from '../server/race-room';
import {asClientMessage} from '../server/room-protocol';
import {nextTyre} from '../src/race/brains';
import {connect} from '../src/race/network';
import {createRace,defaultTyreSets,dryCompoundRuleSatisfied} from '../src/race/physics';
import {pitCard} from '../src/race/pit-call';
import {pitCommitmentPoint} from '../src/race/strategy-calls';
import {getTrack} from '../src/race/track';
import {radioInput} from '../server/strategy-events';

const track=getTrack('monza');
/** A race with a person at the wheel, on the first lap, `before` metres ahead of the pit entry. */
async function race({chat=false,before=1500}={}){
 const room=new RaceRoom(crypto.randomUUID(),'http://127.0.0.1:5277',{JEV_MOCK:'1'},1,'jev-vs-jev',{},'monza',true,5,true);
 const driver=room.add(()=>{});
 await room.message(driver,{type:'join',team:'a',token:room.tokens.owner,role:'driver'});
 if(chat){
  room.live='running';room.strategyPractice=true;
  room.enableChatStrategy();
 }
 room.driverMode.a='human';
 room.race.phase='racing';
 const car=room.race.cars.a;
 car.distance=track.PIT_ENTRY-before;car.speed=60;
 const call=(box:boolean,tyre:'soft'|'medium'|'hard'='hard')=>room.message(driver,{type:'pit-call',box,tyre});
 return {room,car,driver,call};
}

describe('tyres on the grid',()=>{
 it('fits only the chosen set, keeps its inventory across a restart and locks at lights',async()=>{
  const conn=connect('a',{room:crypto.randomUUID(),token:'',links:null,
   local:{circuit:'monza',laps:3,speed:1,solo:true,drive:true,watch:false}},{role:'driver'});
  try{
   await Promise.resolve();
   for(const tyre of ['hard','medium','soft','medium'] as const){
    conn.send({type:'grid-tyre',tyre});
    const r=conn.state!.race;
    expect(r.cars.a).toMatchObject({compound:tyre,tyreSets:defaultTyreSets(tyre),compoundsUsed:[tyre],stops:0});
    expect(dryCompoundRuleSatisfied(r,r.cars.a)).toBe(false);
    expect(nextTyre(r,'a')).not.toBe(tyre);
   }
   conn.send({type:'laps',laps:10});
   conn.send({type:'circuit',circuit:'silverstone'});
   conn.send({type:'start'});
   conn.send({type:'grid-tyre',tyre:'soft'});
   expect(conn.state!.race.cars.a.compound).toBe('medium');
   conn.quickRestart!();
   expect(conn.state!.race.cars.a.tyreSets).toEqual(defaultTyreSets('medium'));
  }finally{conn.close();}
 });

 it('keeps each hosted driving seat separate and rejects spectators, engineers and invalid choices',async()=>{
  const room=new RaceRoom(crypto.randomUUID(),'http://127.0.0.1:5277',{JEV_MOCK:'1'},1,'jev-vs-jev',{},'monza',false,5,true);
  const a=room.add(()=>{}),b=room.add(()=>{}),engineer=room.add(()=>{}),viewer=room.add(()=>{});
  await room.message(a,{type:'join',team:'a',token:room.tokens.owner,role:'driver'});
  await room.message(b,{type:'join',team:'b',token:room.tokens.b,role:'driver'});
  await room.message(engineer,{type:'join',team:'a',token:room.tokens.a,role:'engineer'});
  await room.message(viewer,{type:'join',team:null,token:''});
  await room.message(a,{type:'grid-tyre',tyre:'hard'});
  await room.message(b,{type:'grid-tyre',tyre:'soft'});
  for(const peer of [engineer,viewer])await room.message(peer,{type:'grid-tyre',tyre:'medium'});
  expect(room.race.cars.a.compoundsUsed).toEqual(['hard']);
  expect(room.race.cars.b.compoundsUsed).toEqual(['soft']);
  expect(asClientMessage({type:'grid-tyre',tyre:'medium'})).toBeTruthy();
  for(const tyre of [0,'wet','intermediate','__proto__'])expect(asClientMessage({type:'grid-tyre',tyre})).toBeNull();
  expect(room.start()).toBe(true);
  await room.message(a,{type:'grid-tyre',tyre:'soft'});
  expect(room.race.cars.a.compound).toBe('hard');
 });
});

describe('the pit call of the person who drives',()=>{
 beforeEach(()=>{vi.useFakeTimers();});
 afterEach(()=>{vi.useRealTimers();});

 it.each([{chat:false},{chat:true}])('takes the car in and fits the chosen tyres ($chat)',async({chat})=>{
  const {room,car,driver,call}=await race({chat});
  await room.message(driver,{type:'voice-line',connected:true});
  await call(true,'medium');
  expect(car.instruction).toMatchObject({box:true,tyre:'medium'});
  await call(true,'hard');
  expect(car.instruction.tyre).toBe('hard');
  for(let second=0;second<90&&car.stops===0;second++){
   await room.message(driver,{type:'control',input:{throttle:.6,brake:0,steer:0,pitAssist:true}});
   room.advance(120);await vi.advanceTimersByTimeAsync(20);
  }
  expect(car).toMatchObject({stops:1,compound:'hard'});
  expect(car.instruction.box).toBe(false);
 });

 it('holds against automatic orders on that lap, also when the driver stays out',async()=>{
  const {room,car,call}=await race();
  await call(true,'medium');
  room.radio('a',{...car.instruction,pace:'manage',box:false,tyre:'soft',line:'Good rhythm.'},'mock');
  expect(car.instruction).toMatchObject({pace:'manage',box:true,tyre:'medium',line:'Box this lap for medium tyres.'});
  await call(false);
  expect(car.instruction.box).toBe(false);
  room.radio('a',{...car.instruction,box:true,tyre:'hard',line:'Box, box.'},'mock');
  expect(car.instruction).toMatchObject({box:false,line:'Staying out this lap, as you asked.'});
  car.lap++;
  room.radio('a',{...car.instruction,box:true,tyre:'hard',line:'Box, box.'},'mock');
  expect(car.instruction).toMatchObject({box:true,tyre:'hard'});
 });

 it('waits for the next lap after the last moment to commit, and can be cancelled',async()=>{
  const {room,car,call}=await race({before:60});
  await call(true,'medium');
  expect(car.instruction.box).toBe(false);
  expect(room.state().pitQueue?.a).toBe('medium');
  room.radio('a',{...car.instruction,line:'Good rhythm.'},'mock');
  await call(true,'hard');
  expect(room.state().pitQueue?.a).toBe('hard');
  await call(false);
  expect(room.state().pitQueue?.a).toBeUndefined();
  expect(car.instruction.box).toBe(false);
 });

 it('lets ChatGPT change the pace without cancelling the stop, and replace the stop when it says so',async()=>{
  const {room,car,call}=await race({chat:true});
  await call(true,'medium');
  const order=(input:object)=>room.submitStrategyEvent(radioInput.parse({room:room.id,radio:'Copy.',...input}));
  expect(order({action:'push'})).not.toHaveProperty('error');
  expect(car.instruction).toMatchObject({pace:'push',box:true,tyre:'medium'});
  expect(order({action:'extend'})).not.toHaveProperty('error');
  expect(car.instruction.box).toBe(false);
 });

 it('refuses calls from anyone who is not driving, bad messages, and tyres that ran out',async()=>{
  const {room,car,call}=await race();
  const engineer=room.add(()=>{});
  await room.message(engineer,{type:'join',team:'a',token:room.tokens.a,role:'engineer'});
  await room.message(engineer,{type:'pit-call',box:true,tyre:'hard'});
  expect(car.instruction.box).toBe(false);
  car.tyreSets={soft:1,medium:1,hard:0,intermediate:1,wet:1};
  await call(true,'hard');
  expect(car.instruction.box).toBe(false);
  room.driverMode.a='autopilot';
  await call(true,'medium');
  expect(car.instruction.box).toBe(false);
  expect(asClientMessage({type:'pit-call',box:'yes',tyre:'hard'})).toBeNull();
 });

 it('works the same in a race that runs in the browser without unsolicited start-line radio',()=>{
  const conn=connect('a',{room:'55555555-5555-4555-8555-555555555555',token:'',links:null,
   local:{circuit:'monza',laps:3,speed:1,solo:true,drive:true,watch:false}},{role:'driver'});
  const order=()=>conn.state!.race.cars.a.instruction;
  const teamARadio=()=>conn.state!.race.radio.filter(r=>r.team==='a');
  conn.send({type:'start'});vi.advanceTimersByTime(6000);
  // Solo human drive stays quiet at race start instead of forcing a lap-1 pit stop.
  expect(order().box).toBe(false);
  expect(teamARadio()).toHaveLength(0);
  conn.send({type:'pit-call',box:true,tyre:'medium'});
  expect(order()).toMatchObject({box:true,tyre:'medium'});
  conn.send({type:'pit-call',box:true,tyre:'hard'});
  expect(order()).toMatchObject({box:true,tyre:'hard'});
  conn.send({type:'pit-call',box:false,tyre:'hard'});
  expect(order().box).toBe(false);
  vi.advanceTimersByTime(10_000);
  expect(order().box).toBe(false);
  // Real race-control hazards still trigger a contextual radio call.
  conn.send({type:'race-control',hazard:{kind:'safety-car',when:'now'}});
  expect(teamARadio().at(-1)?.text).toContain('Safety car out');
  conn.close();
 });
});

describe('the pit card in the cockpit',()=>{
 function onTrack(before=1500,laps=5){
  const race=createRace(laps,'monza');
  race.phase='racing';race.cars.a.distance=track.PIT_ENTRY-before;
  return {race,car:race.cars.a};
 }
 it('stays away until there is something to decide, then follows the stop',()=>{
  const {race,car}=onTrack();
  const next=nextTyre(race,'a');
  expect(next).not.toBe(car.compound);
  expect(pitCard(race,'a',{next})).toBeNull();
  car.wear=.7;
  expect(pitCard(race,'a',{next})).toMatchObject({state:'advised',action:'Box this lap'});
  expect(pitCard(race,'a',{next,declined:true})).toBeNull();
  expect(pitCard(race,'a',{next,manual:false})).toBeNull();
  car.instruction={...car.instruction,box:true,tyre:'hard'};
  expect(pitCard(race,'a',{next})).toEqual({state:'ordered',title:'Box this lap · hard',detail:'Pit entry in 1500 m. The car turns in by itself.',action:'Stay out'});
  car.distance=pitCommitmentPoint(track.PIT_ENTRY)+10;
  expect(pitCard(race,'a',{next})?.action).toBeUndefined();
  car.pit='entry';
  expect(pitCard(race,'a',{next})).toMatchObject({state:'lane',title:'In the pit lane · hard'});
 });
 it('shows a stop that waits for the next lap',()=>{
  const {race}=onTrack(50);
  expect(pitCard(race,'a',{next:'hard',queued:'medium'})).toMatchObject({state:'queued',title:'Box next lap · medium',action:'Cancel'});
 });
});
