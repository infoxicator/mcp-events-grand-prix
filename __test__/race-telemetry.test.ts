import {describe,expect,it} from 'vitest';
import {describeTelemetry,lapTime} from '../src/race/race-telemetry';
import {RaceRoom} from '../server/race-room';
import type {ServerMessage} from '../src/race/types';

function drive(id:string,laps=5){
 const room=new RaceRoom(id,'http://127.0.0.1:5277',{JEV_MOCK:'1'},1,'jev-vs-jev',{},'monza',true,laps,true);
 const inbox:ServerMessage[]=[],peer=room.add(message=>inbox.push(message));
 return {room,peer,inbox,async join(){await room.message(peer,{type:'join',team:'a',token:room.tokens.owner,role:'driver'});return this;}};
}
async function racing(id:string,laps=5){
 const driver=await drive(id,laps).join();
 await driver.room.message(driver.peer,{type:'start'});
 driver.room.advance(120*6);
 return driver;
}
const line=(text:string,label:string)=>text.split('\n').find(row=>row.startsWith(label+':'))??'';

describe('telemetry for the race engineer',()=>{
 it('gives the car’s own numbers, briefly enough to read as a picture',async()=>{
  const {room}=await racing('numbers');
  const car=room.race.cars.a;
  car.wear=.41;car.fuel=7.25;car.ers=63;car.lastLap=car.bestLap=83.44;
  const text=describeTelemetry(room.race,'a');
  expect(line(text,'Lap')).toMatch(/^Lap: 1 of 5, sector 1, /);
  expect(line(text,'Tyres')).toContain('soft, 41% worn');
  expect(line(text,'Fuel')).toContain('7.3 kg');
  expect(line(text,'Battery')).toContain('63%');
  expect(line(text,'Lap times')).toBe('Lap times: last 1:23.4, best 1:23.4');
  expect(text.length).toBeLessThan(1200);
  expect(text.split('\n').length).toBeLessThanOrEqual(16);
 });

 it('puts the most urgent call first',async()=>{
  const {room}=await racing('calls'),{race}=room,car=race.cars.a;
  car.damage=[.5,0,0,0];car.wear=.9;
  expect(line(describeTelemetry(race,'a'),'CALL NOW')).toMatch(/^CALL NOW: Damage at the front left\./);
  race.control={revision:1,change:'Safety car deployed',rain:'dry',wetness:0,safetyCar:{distance:car.distance+65,speed:30,offset:0,releaseDistance:9e9}};
  expect(line(describeTelemetry(race,'a'),'CALL NOW')).toMatch(/^CALL NOW: Safety car is out\./);
  expect(line(describeTelemetry(race,'a'),'Flag')).toContain('SAFETY CAR');
 });

 it('warns about running dry in a short race, which has no fuel sample rule',async()=>{
  const {room}=await racing('fuel');
  room.race.cars.a.fuel=2;
  expect(line(describeTelemetry(room.race,'a'),'CALL NOW')).toContain('Short of fuel');
 });

 it('says to stop while the second tyre can still be fitted, and not after',async()=>{
  const {room}=await racing('rule'),{race}=room,car=race.cars.a;
  car.lap=race.laps-1;
  expect(describeTelemetry(race,'a')).toContain('Stop this lap, or take a 30 s penalty.');
  car.compoundsUsed=['soft','hard'];
  expect(describeTelemetry(race,'a')).not.toContain('second dry tyre');
 });

 it('covers the lobby and the finish',async()=>{
  const {room}=await drive('phases').join();
  expect(describeTelemetry(room.race,'a')).toContain('has not started the race');
  room.race.phase='finished';room.race.cars.a.finishTime=400;
  expect(describeTelemetry(room.race,'a')).toContain('Race finished in P');
 });

 it('rounds lap times without writing 60 seconds',()=>{
  expect(lapTime(59.96)).toBe('1:00.0');
  expect(lapTime(119.99)).toBe('2:00.0');
  expect(lapTime(65)).toBe('1:05.0');
 });
});
