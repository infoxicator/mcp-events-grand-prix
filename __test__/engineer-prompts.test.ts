import {afterEach,expect,it,vi} from 'vitest';
import {RaceRoom} from '../server/race-room';
import {createEngineerUpdates,engineerBrief} from '../src/race/engineer-prompts';
import {createRace} from '../src/race/physics';

afterEach(()=>{vi.useRealTimers();});

/** A whole race on autopilot, seen by the engineer twice a second. */
async function wholeRace(){
 vi.useFakeTimers();
 const room=new RaceRoom(crypto.randomUUID(),'http://127.0.0.1:5277',{JEV_MOCK:'1'},1,'jev-vs-jev',{},'monza',true,5,true);
 const driver=room.add(()=>{});
 await room.message(driver,{type:'join',team:'a',token:room.tokens.owner,role:'driver'});
 await room.message(driver,{type:'driver-mode',mode:'autopilot'});
 await room.message(driver,{type:'start'});
 const next=createEngineerUpdates('a'),said:{at:number;text:string}[]=[];
 for(let step=0;step<1400&&room.race.phase!=='finished';step++){
  room.advance(60);await vi.advanceTimersByTimeAsync(20);
  const update=next(room.race);
  if(update)said.push({at:room.race.time,text:update.text});
 }
 return {race:room.race,said,next};
}

it('speaks first through a race, but leaves the driver quiet between calls',async()=>{
 const {race,said,next}=await wholeRace();
 if(process.env.SHOW)console.log(said.map(({at,text})=>`${at.toFixed(0)} ${text}`).join('\n'));
 expect(race.cars.a.finishTime).not.toBeNull();
 const all=said.map(({text})=>text).join('\n');
 for(const news of ['The race has started','Lap 2 done','This is the last lap','A stop is called for this lap','Out of the pits','The race is over'])expect(all).toContain(news);
 for(let i=1;i<said.length-1;i++)expect(said[i].at-said[i-1].at).toBeGreaterThanOrEqual(6);
 expect(said.length/(race.time/60)).toBeLessThan(4);
 expect(said.every(({text})=>text.startsWith('RACE UPDATE: ')&&text.length<330)).toBe(true);
 expect(next(race)).toBeNull();
});

it('calls out new trouble at once, and does not repeat it',()=>{
 const race=createRace(5,'monza'),next=createEngineerUpdates('a');
 race.phase='racing';race.time=100;race.cars.a.distance=2000;race.cars.a.compoundsUsed=['soft','hard'];
 expect(next(race)).toBeNull();
 race.cars.a.damage=[.6,0,0,0];
 race.time+=.5;
 expect(next(race)?.text).toContain('Damage at the front left');
 const later:string[]=[];
 for(let i=0;i<60;i++){race.time+=.5;const update=next(race);if(update)later.push(update.text);}
 expect(later.join('\n')).not.toContain('Damage');
});

it('forgets news that is no longer true, and starts again after a reset',()=>{
 const race=createRace(5,'monza'),next=createEngineerUpdates('a'),car=race.cars.a;
 const at=(time:number)=>{race.time=time;return next(race)?.text;};
 race.phase='racing';car.distance=2000;car.compoundsUsed=['soft','hard'];
 expect(at(0)).toContain('The race has started');
 car.instruction.box=true;
 expect(at(1)).toBeUndefined();
 car.instruction.box=false;
 expect(at(7)).toBeUndefined();
 race.time=300;race.phase='finished';
 expect(next(race)?.text).toContain('The race is over');
 race.phase='lobby';
 expect(at(0)).toBeUndefined();
 race.phase='racing';
 expect(at(0)).toContain('The race has started');
 race.phase='finished';
 expect(at(9)).toContain('The race is over');
});

it('tells the model who drives, and that the updates do not come from the driver',()=>{
 const race=createRace(5,'monza');
 const brief=engineerBrief(race,'a');
 expect(brief).toContain('I am driving');
 expect(brief).toContain('They come from the game, not from me');
 expect(brief.length).toBeLessThan(2000);
 expect(engineerBrief(race,'a','autopilot')).toContain('The car drives itself');
});
