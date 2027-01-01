import {strict as assert} from 'node:assert';
import {RaceRoom} from '../server/race-room';
import {contactNames} from '../src/race/grid';
import {applyHazard, safetyReleaseSignal, type Hazard} from '../src/race/race-control';
import {CIRCUITS, getTrack, type CircuitId} from '../src/race/track';

// Run the same mock drivers and engineer decisions as Watch. Clock the
// room in four-tick steps, the cadence of the other 20 cars in the field.
const storm: [number, Hazard][] = [
 [18, {kind: 'rain', level: 'heavy'}],
 [30, {kind: 'safety-car', when: 'now'}],
 [46, {kind: 'safety-car-in'}],
 [170, {kind: 'rain', level: 'dry'}],
];

function run(circuit: CircuitId, changes: typeof storm) {
 const track = getTrack(circuit);
 const room = new RaceRoom('traffic-' + circuit, 'http://127.0.0.1:5277',
  {JEV_MOCK: '1', ENGINEER_MOCK: '1'}, 1, 'jev-vs-jev', {}, circuit, false, 3, false, true);
 try {
  const race = room.race, cars = [race.cars.a, race.cars.b, ...race.field];
  const contacts = new Set<string>(), pitContacts: string[] = [];
  let next = 0, inLane = false, pitSpeed = 0;
  race.phase = 'lights';
  for (let packet = 0; packet < 22_000 && room.race.phase !== 'finished'; packet++) {
   if (next < changes.length && race.time >= changes[next][0]) {
    assert(applyHazard(race, track, changes[next][1]), 'Could not apply the race control sequence');
    next++;
   }
   room.advance(4);
   const gt = race.control?.safetyCar;
   if (gt && Math.abs(gt.offset) > 15) {
    assert(safetyReleaseSignal(gt), 'The safety car entered on amber');
    inLane = true;
    pitSpeed = Math.max(pitSpeed, gt.speed);
   }
   for (let i = 0; i < cars.length; i++) {
    const car = cars[i], hit = car.lastImpact;
    if (!hit || race.time - hit.time > .05) continue;
    // Both participants report the same incident.
    const key = [contactNames[i], hit.source].sort().join('/') + ' at ' + hit.time;
    if (contacts.has(key)) continue;
    contacts.add(key);
    const other = cars[contactNames.indexOf(hit.source)];
    if ((car.pit && car.pit !== 'none') || (other?.pit && other.pit !== 'none')) pitContacts.push(key);
   }
  }
  assert.equal(next, changes.length);
  if (changes.length) {
   assert(inLane, 'The safety car missed its pit entry');
   assert(pitSpeed <= track.PIT_LIMIT + .01, 'The safety car exceeded the pit limiter');
  }
  assert.equal(cars.filter(car => car.finishTime !== null).length, 22, circuit + ' did not finish');
  assert(cars.every(car => car.stops), circuit + ' had a missing stop');
  assert.equal(room.paidCalls, 0);
  return {circuit, scenario: changes.length ? 'storm and recall' : 'standard',
   stops: cars.reduce((n, c) => n + (c.stops ?? 0), 0), contacts: contacts.size, pitContacts};
 } finally {
  room.dispose();
 }
}

const results = (Object.keys(CIRCUITS) as CircuitId[]).flatMap(id => [run(id, []), run(id, storm)]);
console.table(results.map(r => ({...r, pitContacts: r.pitContacts.length})));
for (const r of results) assert.deepEqual(r.pitContacts, [], r.circuit + ' ' + r.scenario + ' ' + r.pitContacts.join(', '));
