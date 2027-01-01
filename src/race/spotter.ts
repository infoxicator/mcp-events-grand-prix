import type {FieldCar} from './grid';
import type {Race,Team} from './types';
import type {Track} from './track';

type Side='clear'|'closing'|'alongside';
export type Proximity={left:Side;right:Side;brake:boolean};

/** Physical gaps, independent of race position. A car a lap behind can
 * still be alongside. Leave ordinary slipstreaming and safe passes quiet. */
export function proximity(race:Race,seat:Team,track:Track):Proximity{
 const result:Proximity={left:'clear',right:'clear',brake:false};
 const me=race.cars[seat];
 if(race.phase!=='racing'||me.finishTime!==null||me.pit!=='none'||me.speed<3)return result;
 function check(other:FieldCar){
  if(other.finishTime!==null)return;
  const along=other.distance-me.distance;
  const gap=along-Math.round(along/track.LENGTH)*track.LENGTH;
  if(gap< -27||gap>45)return;
  const across=other.offset-me.offset;
  if(Math.abs(across)>5.8)return;
  // A queue behind the concrete divider is on a separate road. At the
  // merge, start calling cars again as soon as the barrier ends.
  if(other.pit&&other.pit!=='none'&&track.inZone(other.distance,track.PIT_WALL_START,track.PIT_EXIT-90))return;
  const closing=me.speed-other.speed;
  if(gap>5.5&&closing>5&&me.speed>15){
   const ttc=(gap-5.5)/closing;
   const crossing=across+((other.lateralVelocity??0)-me.lateralVelocity)*Math.min(.36,ttc);
   if(ttc<.72&&Math.abs(across)<2.4&&Math.abs(crossing)<1.86)result.brake=true;
  }
  if(Math.abs(across)<.7)return;
  const side=across<0?'left':'right';
  if(gap>=-5.7&&gap<=5.4)result[side]='alongside';
  else if(result[side]==='clear'&&gap< -5.7&&gap>=-8+Math.min(0,closing)*.78&&closing<1)result[side]='closing';
 }
 check(race.cars[seat==='a'?'b':'a']);
 for(const other of race.field)check(other);
 return result;
}
