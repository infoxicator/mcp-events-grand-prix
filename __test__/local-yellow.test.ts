import {expect,it} from 'vitest';
import {createRace,DT,stepRace} from '../src/race/physics';
import {activeIncident,applyHazard,incidentGap,incidentPace,neutralisedQueue,reportIncident,speedRestriction,stepRaceControl} from '../src/race/race-control';
import {applyImpact,resolveTraffic} from '../src/race/crashes';
import {getTrack} from '../src/race/track';
import {marshalZone} from '../src/race/marshal-zone';

const track=getTrack('monza');

function incident(){
 const r=createRace(5,track.id);
 r.phase='racing';r.time=4;r.field=[];
 Object.assign(r.cars.a,{distance:track.LENGTH+7.52,speed:55,offset:3});
 applyImpact(r.cars.a,{source:'BARRIER',closing:20,side:1,rear:false},r.time);
 reportIncident(r,track,r.cars.a);
 return r;
}

it('warns approaching drivers across the timing line and clears the start of the next lap',()=>{
 const r=incident(),control=r.control;
 const gap=(d:number)=>incidentGap(control,4.5,track,{distance:d});
 expect(gap(track.LENGTH-120)).toBeCloseTo(130);
 expect(gap(2*track.LENGTH-120)).toBeCloseTo(130);
 expect(gap(-270)).toBe(Infinity);
 expect(gap(44)).toBeCloseTo(0);
 expect(gap(46)).toBe(Infinity);
 expect(incidentGap(control,5,track,{distance:-40,pit:'entry'})).toBe(Infinity);
 expect(incidentPace(gap(-250))).toBeGreaterThan(incidentPace(gap(-70)));
 expect(incidentPace(gap(5))).toBe(34);
 expect(activeIncident(control,3.9)).toBeUndefined();
 const film={...control!};
 r.time=11;stepRaceControl(r,track,DT);
 expect(control!.localYellow).toBeUndefined();
 expect(activeIncident(film,6)?.station).toBeCloseTo(10);
 expect(activeIncident(film,11)).toBeUndefined();
});

it('keeps local yellows separate from full-course flags, race starts and strategy calls',()=>{
 const r=incident();
 expect(r.control!.revision).toBe(0);
 expect(speedRestriction(r.control)).toBe(Infinity);
 expect(neutralisedQueue(r)).toBeUndefined();
 expect(applyHazard(r,track,{kind:'yellow',active:true})).toBe(true);
 expect(activeIncident(r.control,r.time)).toBeUndefined();
 expect(speedRestriction(r.control)*3.6).toBeCloseTo(160);
 applyHazard(r,track,{kind:'yellow',active:false});
 expect(activeIncident(r.control,r.time)).toBeUndefined();
 applyHazard(r,track,{kind:'safety-car',when:'now'});
 reportIncident(r,track,r.cars.a);
 expect(r.control!.localYellow).toBeUndefined();
});

it('ignores light touches, deep runoff and repairs in a closed pit box',()=>{
 const r=incident(),c=r.cars.a,hit=c.lastImpact!;
 delete r.control!.localYellow;
 for(const stamp of [{...hit,strength:.1},{...hit,speed:7},{...hit,offset:32},{...hit,station:undefined}]){
  c.lastImpact=stamp;
  reportIncident(r,track,c);
  expect(r.control!.localYellow).toBeUndefined();
 }
 c.lastImpact=hit;c.pit='stopped';reportIncident(r,track,c);
 expect(r.control!.localYellow).toBeUndefined();
});

it('turns the same local marshal lights on when a replay is rewound, including around lap zero',()=>{
 const zone=marshalZone(),points=zone.points.value;
 expect(points[0].z).toBe(0);
 zone.select(track,25);
 const before=points.map(p=>p.toArray());
 const upstream=track.pointAt(track.LENGTH-205);
 expect(points[0].x).toBeCloseTo(upstream.x);
 expect(points[0].y).toBeCloseTo(upstream.z);
 expect(points.every(p=>p.z>0)).toBe(true);
 zone.select(track,undefined);expect(points[0].z).toBe(0);
 zone.select(track,25);
 expect(zone.points.value).toBe(points);
 expect(points.map(p=>p.toArray())).toEqual(before);
});

it('takes the contact patch of a serious field collision only once',()=>{
 const r=createRace(5,track.id);
 const [a,b]=r.field;
 Object.assign(a,{distance:555,speed:78,offset:0});
 Object.assign(b,{distance:560.61,speed:27,offset:0});
 resolveTraffic([a,b],['AAA','BBB'],track,2,DT,undefined,r);
 const incident=r.control!.localYellow;
 expect(incident?.time).toBe(2);
 expect(incident?.station).toBeCloseTo(557.81,1);
 reportIncident(r,track,b);
 expect(r.control!.localYellow).toBe(incident);
});

it('an approaching autopilot lifts progressively while a distant rival keeps its pace',()=>{
 const r=incident();
 Object.assign(r.cars.a,{distance:track.LENGTH-61,offset:0,speed:68,damage:undefined,lastImpact:undefined});
 Object.assign(r.cars.b,{distance:track.LENGTH+580,offset:0,speed:47});
 const clear=structuredClone(r);
 delete clear.control!.localYellow;
 for(let i=0;i<25;i++){
  stepRace(r);stepRace(clear);
 }
 expect(r.cars.a.speed).toBeLessThan(clear.cars.a.speed);
 expect(r.cars.a.speed).toBeGreaterThan(54);
 expect(r.cars.b.speed).toBeCloseTo(clear.cars.b.speed,5);
});
