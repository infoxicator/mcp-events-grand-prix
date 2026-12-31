import {describe,expect,it} from 'vitest';
import {asClientMessage} from '../server/room-protocol';
import {InstantReplay} from '../src/race/instant-replay';
import {finishPicture,lineCoverage} from '../src/race/finish-line';
import {getTrack} from '../src/race/track';
import {createRace} from '../src/race/physics';
import {newRecording,recordedFrames,recordReplay,replayMessage,rewindRecording} from '../src/race/replay-recording';

function frame(time:number){
 const r=createRace(3);r.phase='racing';r.time=time;r.tick=Math.round(time*120);
 r.cars.a.distance=100+60*time;r.cars.b.distance=70+55*time;
 r.field[0].distance=20+50*time;
 return r;
}

describe('instant replay transport',()=>{
 it('interpolates actual timestamps and uses the same playhead for the camera clock',()=>{
  const frames=[frame(10),frame(10.05),frame(10.25),frame(10.4)];
  const clip=new InstantReplay(frames,5000);
  clip.speed(1);clip.sample(5000);
  const r=clip.sample(5150)!;
  expect(r.time).toBeCloseTo(10.15);expect(r.cars.a.distance).toBeCloseTo(709);
  expect(r.field[0].distance).toBeCloseTo(527.5);
  expect(clip.pictureTime).toBeCloseTo(5150);
  clip.pause(true);
  expect(clip.sample(7150)).toBe(r);
  clip.pause(false);clip.speed(.25);clip.sample(8000);clip.sample(8400);
  expect(clip.current).toBeCloseTo(.25);
  clip.suspend();clip.sample(120000);expect(clip.current).toBeCloseTo(.25);
  clip.speed(2);clip.sample(120100);
  expect(clip.sample(120200)).toBe(frames.at(-1));
  expect(clip.sample(120220)).toBeUndefined();
  clip.pause(false);expect(clip.sample(120300)).toBe(frames[0]);
  expect(frames.map(f=>f.time)).toEqual([10,10.05,10.25,10.4]);
 });

 it('steps to recorded neighbours, clamps seeks and keeps the historical still format playable',()=>{
  const frames=[frame(0),frame(.06),frame(.13)];
  const clip=new InstantReplay(frames,0);
  clip.seek(.09);clip.step(-1);
  expect(clip.paused).toBe(true);expect(clip.sample(0)).toBe(frames[1]);
  clip.step(1);clip.step(1);expect(clip.sample(1000)).toBe(frames[2]);
  clip.seek(-1);clip.step(-1);clip.seek(NaN);expect(clip.current).toBe(0);
  clip.speed(0);expect(clip.rate).toBe(.65);
  clip.seek(10);expect(clip.current).toBe(.13);
  const legacy=new InstantReplay(Array(36).fill(frames[0]),0);
  expect(legacy.duration).toBeCloseTo(35/30);
  expect(legacy.sample(1900)).toBe(frames[0]);expect(legacy.sample(1917)).toBeUndefined();
 });
 it('drops the abandoned branch including duplicate timestamps',()=>{
  const replacement=frame(1);
  const clip=new InstantReplay([frame(0),frame(1),frame(2),frame(3),frame(1),replacement,frame(1.2)],0);
  expect(clip.times).toEqual([0,1,1.2]);expect(clip.frames[1]).toBe(replacement);
 });
 it('shows the approach to a contact without mutating cars or triggering debris early',()=>{
  const frames=Array.from({length:101},(_,i)=>frame(i/10));
  for(const r of frames){
   if(r.time>=2)r.leader='b';
   if(r.time>=5){
    r.cars.a.lastImpact={time:5,source:'B',strength:.1,station:402};
    r.cars.b.lastImpact={time:5,source:'A',strength:.85,station:402};
   }
   if(r.time>=7&&r.time<9)r.cars.a.pit='stopped';
   if(r.time>=9.8)r.cars.b.finishTime=9.8;
  }
  frames.forEach((f,i)=>{if(i<20)f.leader='a';});
  const clip=new InstantReplay(frames,20);
  expect(clip.moments.map(m=>m.kind)).toEqual(['Pass','Impact','Pit stop','Finish']);
  clip.seek(1.8);expect(clip.shot.mode).toBe('cable');
  clip.seek(4.3);expect(clip.shot).toMatchObject({mode:'trackside',subject:'b',hit:{station:402}});
  expect(clip.sample(30)?.cars.b.lastImpact).toBeUndefined();
  clip.seek(5.1);expect(clip.sample(35)?.cars.b.lastImpact?.source).toBe('A');
  clip.seek(7.8);expect(clip.shot.mode).toBe('pits');
  clip.seek(4.3);expect(clip.shot.subject).toBe('b');
 });
});

describe('shared room recorder',()=>{
 it('retains one immutable copy per sample and strips the radio and cooldown maps',()=>{
  const buffer=newRecording(),r=frame(1);
  r.cars.a.pit='stopped';r.cars.a.releaseDelay=.03;r.cars.a.damage=[.1,.4,.5,0];
  r.cars.a.lastDriverReport='private';r.cars.a.intent.reply='private';
  r.cars.a.instruction.line='private';Object.assign(r.cars.a,{impactTimes:{car:1}});
  r.field[4].lastImpact={time:.9,source:'BARRIER',strength:.8};r.field[4].pit='exit';r.field[4].previousCompound='hard';
  recordReplay(buffer,r,r.leader);
  const stored=buffer.history[0];
  r.cars.a.damage[1]=.9;r.cars.a.eligible.fill(true);r.field[4].lastImpact.time=1.5;
  expect(stored.cars.a.damage![1]).toBe(.4);expect(stored.cars.a.releaseDelay).toBe(.03);
  expect(stored.field[4].lastImpact?.time).toBe(.9);expect(stored.field[4].previousCompound).toBe('hard');
  expect(JSON.stringify(stored)).not.toMatch(/private|impactTimes/);
  r.tick+=8;r.time+=8/120;r.cars.a.pit='exit';
  recordReplay(buffer,r,r.leader);expect(buffer.replay[0]).toBe(stored);
  expect(recordedFrames(buffer,'highlight')).toBe(buffer.replay);
  expect(recordedFrames(buffer,'recent')).toBe(buffer.history);
 });
 it('keeps a clean pass above a brush, then picks a hard hit, and rewinds both clips',()=>{
  const r=frame(0),buffer=newRecording();
  for(let i=0;i<180;i++){
   r.tick=i*8;r.time=i/15;
   recordReplay(buffer,r,r.leader);
  }
  expect(buffer.history).toHaveLength(120);
  r.tick++;r.time+=1/120;r.cars.b.distance=r.cars.a.distance+.1;r.leader='b';
  recordReplay(buffer,r,'a');
  const pass=buffer.replay;
  r.tick=180*8;r.time=12;r.cars.b.lastImpact={time:12,source:'A',strength:.1};
  recordReplay(buffer,r,r.leader);expect(buffer.replay).toBe(pass);
  r.tick+=8;r.time+=8/120;r.cars.b.lastImpact={time:r.time,source:'BARRIER',strength:.95};
  recordReplay(buffer,r,r.leader);expect(buffer.replay).not.toBe(pass);
  expect(buffer.replay.at(-1)).toBe(buffer.history.at(-1));
  rewindRecording(buffer,{tick:1200,time:10});
  expect(buffer.history.at(-1)!.tick).toBe(1200);expect(buffer.replay).toHaveLength(0);
  expect(recordedFrames(buffer)).toBe(buffer.history);expect(buffer.captureUntil).toBe(0);
 });
 it('records the chequered flag once even between samples and never grows the finished clip',()=>{
  const r=frame(3),buffer=newRecording();
  recordReplay(buffer,r,r.leader);
  r.tick++;r.time+=1/120;r.cars.a.finishTime=r.time;r.phase='finished';
  for(let i=0;i<10;i++)recordReplay(buffer,r,r.leader);
  expect(buffer.history).toHaveLength(2);
  expect(new InstantReplay(buffer.history,0).moments[0].kind).toBe('Finish');
 });
 it('holds a field winner and the run through the line while the rest finish much later',()=>{
  const r=frame(300),t=getTrack('monza'),buffer=newRecording(),finish=t.LENGTH*r.laps;
  for(let i=-120;i<=600;i++){
   r.time=300+i/15;r.tick=36000+i*8;
   r.cars.a.distance=finish-1300;r.cars.b.distance=finish-1500;
   Object.assign(r.field[4],i<0?{distance:finish+i*5,speed:75}:{finishTime:300,distance:finish,lineSpeed:75,speed:0});
   if(i===600){r.phase='finished';r.tick++;}
   recordReplay(buffer,r,r.leader);
  }
  const all=recordedFrames(buffer,'finish'),{message,raw}=replayMessage(all);
  const film=new InstantReplay(message.frames,0,'finish');
  expect(raw.length).toBeLessThan(1024*1024);
  expect(all.length).toBeLessThanOrEqual(115);
  expect(film.winner?.field).toBe(4);
  expect(film.winner?.at).toBeGreaterThan(4);
  expect(recordedFrames(buffer,'recent')[0].time).toBeGreaterThan(330);
  expect(buffer.history.at(-1)!.phase).toBe('finished');
  expect(film.shot).toMatchObject({mode:'helicopter',field:4});
  film.seek(film.winner!.at-2);expect(film.shot).toMatchObject({mode:'cable',field:4});
  film.seek(film.winner!.at);
  expect(film.shot).toMatchObject({mode:'trackside',field:4,finish:true});
  const at=film.sample(0)!;
  expect(lineCoverage(at,t)).toMatchObject({mode:'trackside',field:4});
  expect(finishPicture(at,t).field[4].speed).toBeCloseTo(75);
  expect(at.field[4].speed).toBe(0);
  film.seek(film.current+1);
  const later=finishPicture(film.sample(0)!,t);
  expect(later.field[4].distance).toBeGreaterThan(finish+55);
  expect(later.field[4].finishTime).toBe(300);
  expect(later.field[4].speed).toBeLessThan(75);
  expect(finishPicture(r,t).field[4].speed).toBe(0);
 });
 it('revises the finish for penalties, and removes the future when a driver rewinds',()=>{
  const buffer=newRecording(),r=frame(300),t=getTrack('monza'),finish=t.LENGTH*r.laps;
  recordReplay(buffer,r,r.leader);
  r.time=301;r.tick+=120;
  Object.assign(r.cars.a,{distance:finish,speed:70,finishTime:306,penalty:5});
  recordReplay(buffer,r,r.leader);
  r.time=302;r.tick+=120;
  Object.assign(r.cars.b,{distance:finish,speed:70,finishTime:302});
  recordReplay(buffer,r,r.leader);
  const movie=()=>new InstantReplay(recordedFrames(buffer,'finish'),0,'finish');
  expect(movie().winner?.team).toBe('b');
  expect(finishPicture(r,t).cars.a.distance).toBeGreaterThan(finish+50);
  rewindRecording(buffer,{tick:301*120,time:301});
  expect(movie().winner?.team).toBe('a');
  rewindRecording(buffer,{tick:300*120,time:300});
  expect(buffer.finishClip).toBeUndefined();
 });
 it('directs a major collision away from the player seats and merges both impact reports',()=>{
  const a=frame(8),b=frame(9),buffer=newRecording();
  const crash={time:8.99,source:'CAR',strength:.4,station:2260,side:1};
  b.field[3].lastImpact=crash;b.field[7].lastImpact={...crash,strength:.36};
  recordReplay(buffer,a,a.leader);recordReplay(buffer,b,b.leader);
  const reel=new InstantReplay(buffer.replay,0,'highlight');
  expect(reel.moments).toHaveLength(1);
  expect(reel.shot).toMatchObject({mode:'trackside',field:3,hit:{station:2260}});
 });
 it('bounds the real UTF-8 message while preserving the end, without changing the stored clip',()=>{
  const r=frame(1);r.cars.a.intent.reply='🏁'.repeat(1500);
  const last=frame(9);
  const frames=[...Array(164).fill(r),last];
  const {message,raw}=replayMessage(frames);
  expect(Buffer.byteLength(raw)).toBeLessThan(1024*1024);
  expect(JSON.parse(raw).frames.length).toBe(message.frames.length);
  expect(message.frames.at(-1)).toBe(last);expect(frames).toHaveLength(165);
  expect(asClientMessage({type:'replay',clip:'all'})).toBeNull();
  for(const clip of [undefined,'highlight','recent','finish'])expect(asClientMessage({type:'replay',clip})).toBeTruthy();
 });
});
