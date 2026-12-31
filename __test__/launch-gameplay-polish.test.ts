import {afterEach, describe, expect, it, vi} from 'vitest';
import {PerspectiveCamera, Scene} from 'three';
import {RAW_STEER} from '../src/race/ai-controls';
import {autopilotIntent, mockDriver, mockEngineer} from '../src/race/brains';
import {applyImpact, resolveTraffic} from '../src/race/crashes';
import {createDriveAudio} from '../src/race/drive-audio';
import {
 createDriveSession, defaultDriveConfig, formatLap, setNextCompound, stepDriveSession,
 toggleBoxRequest, triggerFlashback, type PlayerInputs,
} from '../src/race/drive-physics';
import {grid, opponents, playerEntry} from '../src/race/grid';
import type {Connection} from '../src/race/network';
import {createRace, DT, humanInputToControls, stepRace} from '../src/race/physics';
import {pitBox, teammateInBox} from '../src/race/pit-service';
import {raceAudio} from '../src/race/race-audio';
import {applyHazard, startingRaceControl, stepRaceControl, weatherTyre} from '../src/race/race-control';
import {createRaceWeather} from '../src/race/race-weather';
import {createRacingLine} from '../src/race/racing-line';
import {pitDecision,tyreDecision} from '../src/race/strategy-calls';
import {observeStrategy} from '../src/race/strategy-observation';
import {remainingOrderJoules} from '../src/race/strategy-radio';
import {Suspension} from '../src/race/suspension';
import {getTrack} from '../src/race/track';

const track=getTrack('monza');
const idle:PlayerInputs={throttle:0,brake:0,steer:0,ersOvertake:false,drsToggle:false,shiftUp:false,shiftDown:false};
function driving(options:Partial<ReturnType<typeof defaultDriveConfig>>={}){
 const session=createDriveSession({...defaultDriveConfig(),...options});
 session.race.phase='racing';
 session.race.field=[];
 return session;
}

describe('drive session',()=>{
 it('starts on a wet track with the actual starting sets deducted',()=>{
  const session=driving({weather:'heavy'});
  expect(session.race.control).toMatchObject({rain:'heavy',wetness:.94,sectorWetness:[.94,.94,.94]});
  for(const car of Object.values(session.race.cars)){
   expect(car.compound).toBe('wet');
   expect(car.tyreSets).toMatchObject({wet:1,soft:3,medium:2});
  }
 });
 it('ignores malformed pedal, steering and bias input before it enters the integrator',()=>{
  const session=driving({session:'time-trial'});
  for(let i=0;i<60;i++)stepDriveSession(session,{...idle,throttle:Infinity,brake:NaN,steer:NaN});
  expect(session.race.cars.a).toMatchObject({throttle:0,brake:0,steering:0,speed:0});
  expect(Number.isFinite(session.race.cars.a.rpm)).toBe(true);
 });
 it('honors a yellow flag on the player even with no queue ahead',()=>{
  const session=driving();
  const {race}=session;
  race.cars.b.finishTime=0;
  Object.assign(race.cars.a,{distance:80,speed:50,offset:0,throttle:1});
  applyHazard(race,track,{kind:'yellow',active:true});
  for(let i=0;i<120;i++)stepDriveSession(session,{...idle,throttle:1,ersOvertake:true});
  expect(race.cars.a.speed*3.6).toBeLessThanOrEqual(160.001);
  expect(race.cars.a.ersUsed).toBe(0);
 });
 it('applies wet lockup below the dry pedal threshold and releases it with ABS',()=>{
  for(const abs of [false,true]){
   const session=driving({weather:'heavy',session:'time-trial'});
   session.config.assists.abs=abs;
   session.mfd.brakeBias=62;
   Object.assign(session.race.cars.a,{distance:80,speed:55,brake:.7,offset:0});
   stepDriveSession(session,{...idle,brake:.7});
   expect(session.telemetry.lockup>0).toBe(!abs);
  }
 });
 it('does not turn reverse momentum into forward speed',()=>{
  const session=driving({session:'time-trial'});
  session.manualGear=-1;
  session.reverseSpeed=12;
  session.race.cars.a.speed=12;
  stepDriveSession(session,{...idle,throttle:.6});
  expect(session.telemetry.displayGear).toBe(1);
  expect(session.race.cars.a.speed).toBeLessThan(.25);
 });
 it('rejects depleted requests and consumes exactly one set at service',()=>{
  const session=driving();
  const car=session.race.cars.a;
  const sets=car.tyreSets!;
  sets.wet=0;
  setNextCompound(session,'wet');
  expect(session.mfd.nextCompound).not.toBe('wet');
  setNextCompound(session,'hard');
  toggleBoxRequest(session);
  Object.assign(car,{pit:'stopped',pitTime:track.PIT_STOP_SECONDS-DT,distance:pitBox(track,'a'),drs:true});
  toggleBoxRequest(session);
  expect(session.mfd.boxRequested).toBe(true);
  stepDriveSession(session,idle);
  expect(car).toMatchObject({compound:'hard',pit:'exit',stops:1,drs:false});
  expect(sets.hard).toBe(1);
  expect(session.mfd.boxRequested).toBe(false);
 });
 it.each(['monza','las-vegas'] as const)('uses the physical pit opening for an unassisted stop at %s',circuit=>{
  const session=driving({circuit}),layout=getTrack(circuit);
  session.config.assists.pitAssist=false;
  toggleBoxRequest(session);
  Object.assign(session.race.cars.a,{distance:layout.PIT_ENTRY-.05,speed:20,offset:0});
  stepDriveSession(session,idle);
  expect(session.race.cars.a.pit).toBe('none');
  expect(session.mfd.boxRequested).toBe(true);
  Object.assign(session.race.cars.a,{distance:layout.PIT_ENTRY+70,offset:-12});
  stepDriveSession(session,idle);
  expect(session.race.cars.a.pit).toBe('entry');
 });
 it('leaves the tyres on if the driver misses the box in a local session',()=>{
  const session=driving(),car=session.race.cars.a;
  session.config.assists.pitAssist=false;
  toggleBoxRequest(session);
  Object.assign(car,{pit:'entry',distance:pitBox(track,'a')-.01,offset:-18,speed:20});
  stepDriveSession(session,idle);
  expect(car).toMatchObject({pit:'exit',stops:0,pitTime:0});
  expect(session.mfd.boxRequested).toBe(false);
 });
 it('restores timing and resumes snapshot capture immediately after flashback',()=>{
  const session=driving({session:'time-trial'});
  for(let i=0;i<120;i++)stepDriveSession(session,idle);
  session.race.cars.a.bestLap=80;
  session.bestValidLap=80;
  session.bestLapTrace=[0,80];
  session.telemetry.lapInvalid=true;
  expect(triggerFlashback(session)).toBe(true);
  expect(session.bestValidLap).toBe(0);
  expect(session.bestLapTrace).toBeNull();
  expect(session.telemetry.lapInvalid).toBe(false);
  const count=session.snapshots.length;
  for(let i=0;i<30;i++)stepDriveSession(session,idle);
  expect(session.snapshots).toHaveLength(count+1);
 });
 it('times a trial from the line and excludes an invalid first lap from fastest lap',()=>{
  const session=driving({session:'time-trial'});
  const race=session.race, car=race.cars.a;
  race.time=4;
  Object.assign(car,{distance:-.01,speed:40,offset:0});
  stepDriveSession(session,idle);
  expect(car.lapStart).toBeGreaterThan(4);
  race.time=90;
  Object.assign(car,{distance:track.LENGTH-.05,speed:40,offset:0});
  session.lapInvalid=true;
  stepDriveSession(session,idle);
  expect(car.lastLap).toBeCloseTo(86);
  expect(race.fastest).toBeNull();
  expect(formatLap(59.9998)).toBe('1:00.000');
 });
 it('waits for the field and awards the winner from classification',()=>{
  const session=driving({laps:1});
  const race=session.race;
  race.cars.a.distance=track.LENGTH-.04;
  race.cars.a.speed=30;
  race.cars.b.distance=track.LENGTH-4;
  race.cars.b.speed=30;
  race.cars.a.penalty=5;
  stepDriveSession(session,idle);
  expect(race.phase).toBe('racing');
  for(let i=0;i<30&&race.phase==='racing';i++)stepDriveSession(session,idle);
  expect(race.phase).toBe('finished');
  expect(race.winner).toBe('b');
 });
 it('caps the rival’s ordered ERS deployment and records the actual energy',()=>{
  const session=driving();
  const rival=session.race.cars.b;
  Object.assign(rival,{distance:50,speed:25,throttle:1,ersUsed:3_999_900,ers:100});
  Object.assign(rival.instruction,{ers:'deploy',energy:{priority:'attack',zone:'any',budgetKJ:.05,expiresLap:2,startJoules:0}});
  rival.intent.ers=true;
  stepDriveSession(session,idle);
  expect(rival.ersDeployed).toBeCloseTo(50);
  expect(rival.ersUsed).toBeCloseTo(3_999_950);
 });
});

describe('race tactics and control',()=>{
 it('steers raw left and right in their named track directions',()=>{
  for(const [steer,direction] of [[RAW_STEER['hard-left'],-1],[RAW_STEER['hard-right'],1]] as const){
   const race=createRace();race.phase='racing';race.field=[];race.cars.b.finishTime=0;
   const car=race.cars.a;
   Object.assign(car,{distance:60,speed:20,offset:0});
   for(let i=0;i<30;i++)stepRace(race,{a:humanInputToControls(car,{steer,throttle:0,brake:0})});
   expect(Math.sign(car.offset)).toBe(direction);
  }
 });
 it('avoids sprint, minor damage and caution stops on the final lap',()=>{
  const race=createRace(3);
  race.phase='racing';
  const car=race.cars.a;
  Object.assign(car,{lap:2,distance:track.LENGTH*2+100,damage:[.2,0,0,0]});
  expect(mockEngineer(race,'a',true).box).toBe(false);
  car.instruction.box=true;
  applyHazard(race,track,{kind:'yellow',active:true});
  expect(mockEngineer(race,'a',true).box).toBe(false);
 });
 it('keeps grip tyres during drying, then crosses over as the water clears',()=>{
  const race=createRace(5);race.phase='racing';
  race.control=startingRaceControl('heavy');
  const car=race.cars.a;
  car.compound='wet';car.damage=[.2,0,0,0];
  applyHazard(race,track,{kind:'rain',level:'dry'});
  expect(mockEngineer(race,'a')).toMatchObject({box:true,tyre:'wet'});
  stepRaceControl(race,track,10);
  expect(weatherTyre(race.control,'wet')).toBe('intermediate');
  stepRaceControl(race,track,60);
  expect(weatherTyre(race.control,'intermediate')).toBe('medium');
  const wet=race.control.wetness;
  stepRaceControl(race,track,NaN);
  expect(race.control.wetness).toBe(wet);
 });
 it('does not recommend an exhausted weather set or attack a pitting opponent',()=>{
  const race=createRace(5);
  race.phase='racing';race.field=[];
  race.control=startingRaceControl('heavy');
  race.cars.a.tyreSets!.wet=0;
  Object.assign(race.cars.a,{distance:200,lateralVelocity:0});
  Object.assign(race.cars.b,{distance:220,pit:'entry',offset:1.5});
  expect(mockEngineer(race,'a')).toMatchObject({box:true,tyre:'intermediate'});
  race.cars.a.tyreSets!.intermediate=0;
  expect(mockEngineer(race,'a').box).toBe(false);
  expect(mockDriver(race,'a').side).toBe('hold');
  expect(autopilotIntent(race,'a').side).toBe('hold');
 });
 it('uses the remaining sector when a final-lap fuel warning arrives after sector two',()=>{
  const race=createRace(10);race.field=[];
  Object.assign(race.cars.a,{lap:9,sector:2,distance:9*track.LENGTH+track.SECTORS[2]+30,fuel:1});
  expect(mockEngineer(race,'a')).toMatchObject({fuelSave:{sector:2,expiresLap:10}});
  race.laps=5;
  Object.assign(race.cars.a,{lap:4,distance:4*track.LENGTH+track.SECTORS[2]+30});
  expect(mockEngineer(race,'a')).toMatchObject({fuelSave:{sector:2,expiresLap:5},line:expect.stringContaining('to the flag')});
  race.cars.a.finishTime=450;
  expect(mockEngineer(race,'a',true)).toMatchObject({box:false,ers:'harvest',line:expect.stringContaining('Chequered flag')});
 });
 it('keeps allocation, finish projections and DRS telemetry coherent',()=>{
  const race=createRace();
  race.field=[];race.phase='racing';race.time=25;
  const car=race.cars.a;
  car.distance=track.DRS_ZONES[0].start+1;
  expect(observeStrategy(race,'a').telemetry).toMatchObject({inDrsZone:true,drsAvailable:false});
  expect(remainingOrderJoules(car,{priority:'attack',budgetKJ:200,startJoules:600,expiresLap:1})).toBe(200_000);
  car.finishTime=25;
  expect(observeStrategy(race,'a')).toMatchObject({energy:{maximumRecoveryKJ:0},fuel:{projectedAtFlagKg:car.fuel}});
  expect(observeStrategy(race,'b').pit.estimatedRejoinPosition).toBe(2);
  expect(tyreDecision(.2,.8,0)).toMatchObject({call:{priority:'hold'},nextGap:.2,nextWear:.8});
  expect(pitDecision(21,8,2,15,false)).toMatchObject({priority:'box',message:expect.stringContaining('rejoin traffic')});
 });
 it('prevents a stopped teammate at an older garage station blocking the assigned box',()=>{
  const race=createRace();
  const entry=playerEntry('a'),index=opponents.findIndex(e=>e.team===entry.team);
  expect(grid.filter(e=>e.team===entry.team)).toHaveLength(2);
  const box=pitBox(track,'a'),mate=race.field[index];
  Object.assign(mate,{pit:'stopped',distance:box-20});
  expect(teammateInBox(race,track,entry,box-8,box)).toBe(false);
  mate.distance=box;
  expect(teammateInBox(race,track,entry,box-8,box)).toBe(true);
 });
 it('keeps parked cars fixed and applies wall deceleration during damage cooldown',()=>{
  const {cars:{a,b}}=createRace();
  Object.assign(a,{pit:'stopped',distance:100,offset:-23});
  Object.assign(b,{pit:'stopped',distance:100,offset:-23});
  resolveTraffic([a,b],['HAM','RUS'],track,1,0);
  expect([a.distance,a.offset,b.distance,b.offset]).toEqual([100,-23,100,-23]);
  a.speed=25;a.lastImpact={source:'BARRIER',time:1};
  expect(applyImpact(a,{source:'BARRIER',closing:25,side:0,rear:false,headOn:true},1.1)).toBe(false);
  expect(a.speed).toBeCloseTo(1.5);
 });
});

describe('presentation time discontinuities',()=>{
 it('hides the racing line after the driver has been classified',()=>{
  const racingLine=createRacingLine(track,()=>0),car=createRace().cars.a;
  try{
   racingLine.update(car,'full',0);
   expect(racingLine.mesh.visible).toBe(true);
   car.finishTime=90;
   racingLine.update(car,'full',0);
   expect(racingLine.mesh.visible).toBe(false);
  }finally{racingLine.dispose();}
 });
 it('keeps stations infinitesimally before the line on the old lap',()=>{
  const station=track.wrap(-1e-14);
  expect(station).toBeGreaterThan(track.LENGTH-.01);
  expect(station).toBeLessThan(track.LENGTH);
  expect(Number.isFinite(track.racingLineOffset(station))).toBe(true);
  expect(Number.isFinite(track.pointAt(station).x)).toBe(true);
 });
 it('recovers suspension animation after a bad clock sample',()=>{
  const suspension=new Suspension(),car={distance:100,speed:50,drs:true};
  suspension.update(track,car,1000,false);
  suspension.update(track,car,NaN,false);
  suspension.update(track,{...car,drs:false},1100,false);
  expect(suspension.flap).toBe(0);
  expect(Number.isFinite(suspension.heave)).toBe(true);
 });
 it('clears stale spray and beads after a rewind or skipped frame',()=>{
  const race=createRace();
  race.control=startingRaceControl('heavy');
  race.phase='racing';race.field=[];
  Object.assign(race.cars.a,{distance:30,speed:60});
  race.cars.b.finishTime=0;
  const scene=new Scene(),camera=new PerspectiveCamera(55,1.5,.1,1000);
  const p=track.pointAt(30);
  camera.position.set(p.x,2,p.z);
  const weather=createRaceWeather(scene,track,()=>0,true,[]);
  try{
   weather.update(race,camera,'cockpit-a',0,false,600);
   for(let i=1;i<=5;i++){
    race.time=i/10;race.cars.a.distance+=6;
    weather.update(race,camera,'cockpit-a',i/10,false,600);
   }
   expect(weather.beads).toBeGreaterThan(0);
   expect(weather.spray).toBeGreaterThan(0);
   race.time=30;
   weather.update(race,camera,'cockpit-a',30,false,600);
   expect(weather.beads).toBe(0);
   expect(weather.spray).toBe(0);
   race.time=.1;
   weather.update(race,camera,'cockpit-a',30.1,false,600);
   expect(weather.beads).toBe(0);
  }finally{weather.dispose();}
 });
});

const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
class AudioParamStub {
 value=0;
 setTargetAtTime=vi.fn((v:number)=>{expect(Number.isFinite(v)).toBe(true);});
 setValueAtTime=vi.fn();
 linearRampToValueAtTime=vi.fn();
 exponentialRampToValueAtTime=vi.fn();
 cancelScheduledValues=vi.fn();
}
class AudioNodeStub {
 frequency=new AudioParamStub();
 gain=new AudioParamStub();
 Q=new AudioParamStub();
 pan=new AudioParamStub();
 playbackRate=new AudioParamStub();
 threshold=new AudioParamStub();
 knee=new AudioParamStub();
 ratio=new AudioParamStub();
 attack=new AudioParamStub();
 release=new AudioParamStub();
 onended:(()=>void)|null=null;
 connect=(next:AudioNodeStub)=>next;
 disconnect=vi.fn();
 start=vi.fn();
 stop=vi.fn();
}
class AudioStub {
 state='suspended';
 currentTime=1;
 sampleRate=10;
 destination=new AudioNodeStub();
 nodes:AudioNodeStub[]=[];
 createGain=()=>this.node();
 createBiquadFilter=()=>this.node();
 createStereoPanner=()=>this.node();
 createBufferSource=()=>this.node();
 createDynamicsCompressor=()=>this.node();
 createWaveShaper=()=>this.node();
 createConvolver=()=>this.node();
 createBuffer=(_channels:number,length:number)=>({getChannelData:()=>new Float32Array(length)});
 decodeAudioData=vi.fn(async()=>({duration:1}));
 node(){const node=new AudioNodeStub();this.nodes.push(node);return node;}
 resume=vi.fn(async()=>{this.state='running';});
 close=vi.fn(async()=>{this.state='closed';});
}
function broadcastAudio(device:AudioStub){
 const claimAudio=vi.fn(async()=>true),releaseAudio=vi.fn();
 const connection={claimAudio,releaseAudio} as unknown as Connection;
 const doc=Object.assign(new EventTarget(),{hidden:false,documentElement:{dataset:{}}});
 const request=vi.fn(async(_name:string,_options:unknown,run:(lock:object)=>Promise<void>)=>run({}));
 vi.stubGlobal('document',doc);
 vi.stubGlobal('navigator',{locks:{request}});
 vi.stubGlobal('window',{AudioContext:class {constructor(){return device;}}});
 const button={textContent:'',onclick:null as null|(()=>Promise<void>),setAttribute:vi.fn()};
 const input={value:'.5',oninput:null};
 const audio=raceAudio(button as unknown as HTMLButtonElement,input as unknown as HTMLInputElement,connection);
 return {audio,button,claimAudio,releaseAudio,request,connection};
}
afterEach(()=>{
 vi.useRealTimers();
 vi.unstubAllGlobals();
});

describe('WebAudio ownership and cleanup',()=>{
 it('allows another gesture after a drive audio graph fails to initialize',()=>{
  const bad=new AudioStub(),working=new AudioStub();
  bad.createGain=()=>{throw new Error('device lost');};
  const open=vi.fn().mockReturnValueOnce(bad).mockReturnValueOnce(working);
  vi.stubGlobal('window',{AudioContext:class {constructor(){return open();}}});
  const audio=createDriveAudio();
  audio.setEnabled(true);
  audio.unlock();
  expect(bad.close).toHaveBeenCalledOnce();
  audio.unlock();
  expect(working.resume).toHaveBeenCalledOnce();
  audio.dispose();
 });
 it('stops and disconnects active drive sources, and cannot reopen after disposal',async()=>{
  vi.useFakeTimers();
  const device=new AudioStub();
  const open=vi.fn(()=>device);
  vi.stubGlobal('window',{AudioContext:class {constructor(){return open();}}});
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(new Uint8Array([0]))));
  const audio=createDriveAudio();
  const race=createRace();
  race.phase='racing';
  Object.assign(race.cars.a,{rpm:NaN,throttle:Infinity,speed:55,gear:3});
  const frame={camera:'cockpit',visible:true,connected:true,replay:false};
  audio.setEnabled(true);
  audio.unlock();
  audio.update(race,'a',track,frame);
  await vi.advanceTimersByTimeAsync(0);
  audio.playFlashback();
  const sources=device.nodes.filter(node=>node.start.mock.calls.length);
  expect(sources.length).toBeGreaterThanOrEqual(2);
  audio.setEnabled(false);
  for(const source of sources){
   expect(source.stop).toHaveBeenCalled();
   source.onended?.();
   expect(source.disconnect).toHaveBeenCalledOnce();
  }
  audio.dispose();audio.unlock();audio.update(race,'a',track,frame);audio.playStartBeep(false);
  await vi.advanceTimersByTimeAsync(120);
  expect(open).toHaveBeenCalledOnce();
  expect(device.resume).toHaveBeenCalledOnce();
  expect(device.close).toHaveBeenCalledOnce();
 });
 it('times out a suspended broadcast context before claiming ownership',async()=>{
  vi.useFakeTimers();
  const device=new AudioStub();
  device.resume.mockImplementation(()=>new Promise(()=>{}));
  const {button,audio,request,claimAudio}=broadcastAudio(device);
  const click=button.onclick!();
  await vi.advanceTimersByTimeAsync(1500);
  await click;
  expect(request).not.toHaveBeenCalled();
  expect(claimAudio).not.toHaveBeenCalled();
  expect(device.close).toHaveBeenCalledOnce();
  expect(button.textContent).toBe('Audio unavailable');
  audio.dispose();
 });
 it('releases a claim granted after the broadcast view is disposed',async()=>{
  const device=new AudioStub();
  const {button,audio,claimAudio,releaseAudio}=broadcastAudio(device);
  let grant:(value:boolean)=>void=()=>{};
  claimAudio.mockImplementation(()=>new Promise(resolve=>{grant=resolve;}));
  const click=button.onclick!();
  await settle();
  expect(claimAudio).toHaveBeenCalledOnce();
  audio.dispose();
  grant(true);
  await click;
  expect(releaseAudio).toHaveBeenCalledOnce();
  expect(device.close).toHaveBeenCalledOnce();
  expect(device.nodes).toHaveLength(0);
 });
 it('releases a broadcast claim when node creation fails and permits a retry',async()=>{
  const device=new AudioStub(),create=device.createGain;
  const {button,audio,claimAudio,releaseAudio}=broadcastAudio(device);
  device.createGain=()=>{throw new Error('device lost');};
  await button.onclick!();
  expect(releaseAudio).toHaveBeenCalledOnce();
  expect(device.close).toHaveBeenCalledOnce();
  expect(button.textContent).toBe('Audio unavailable');
  device.createGain=create;
  const click=button.onclick!();
  await settle();
  expect(claimAudio).toHaveBeenCalledTimes(2);
  expect(button.textContent).toBe('Mute sound');
  audio.dispose();
  await click;
  expect(releaseAudio).toHaveBeenCalledTimes(2);
 });
});
