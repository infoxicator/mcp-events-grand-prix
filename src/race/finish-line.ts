import type {Race,Team} from './types';
import type {FieldCar} from './grid';
import type {Track} from './track';
import type {ReplayShot} from './instant-replay';

const runout=3.5;
export const sinceLine=(car:{finishTime?:number|null;penalty?:number},time:number)=>
 car.finishTime==null?-Infinity:time-car.finishTime+(car.penalty??0);

/** Leave classification, lap distance and recorded timing untouched. Carry
 * the car through the line on the same trajectory for the TV cameras and
 * the audio listener. Evaluate the motion from race time so seeking, slow
 * motion and live racing use the same wheel positions. */
export function finishPicture(r:Race,track:Track):Race{
 const {a,b}=r.cars;
 if(a.finishTime===null&&b.finishTime===null&&!r.field.some(c=>c.lineSpeed!==undefined))return r;
 function coast<T extends FieldCar & {penalty?:number}>(car:T):T{
  if(car.finishTime===null||car.distance<r.laps*track.LENGTH-.1)return car;
  const age=sinceLine(car,r.time);
  if(age<0)return car;
  const v=car.lineSpeed??car.speed;
  if(v<=0)return car;
  if(age>runout)return car.lineSpeed!==undefined?car:{...car,speed:0,rpm:4000,throttle:0,ersPowerKw:0};
  const drag=Math.exp(-.8*age);
  const speed=v*(.63+.37*drag);
  const distance=car.distance+v*(.63*age+.37*(1-drag)/.8);
  const offset=car.pit&&car.pit!=='none'?track.pitOffset(distance):car.offset;
  return {...car,distance,speed,offset,drs:false,ersPowerKw:0,throttle:drag*.45,
   ...('rpm' in car?{rpm:Math.max(4000,Number(car.rpm)*speed/v),steering:0,heading:0,lateralG:0,acceleration:-.296*v*drag}:{})};
 }
 return {...r,cars:{a:coast(a),b:coast(b)},field:r.field.map(coast)};
}

/** The timing line is shared by all 22 cars. Give the leading contender
 * a fixed camera, then follow the next car home during the results wait. */
export function lineCoverage(r:{time:number;laps?:number;phase:string;
 cars:Record<Team,{distance:number;finishTime?:number|null;penalty?:number}>;field?:FieldCar[]},track:Track):ReplayShot|undefined{
 if(!r.laps||(r.phase!=='racing'&&r.phase!=='finished'))return;
 const finish=r.laps*track.LENGTH;
 if(r.time<finish/110)return;
 let closest=-Infinity,subject:Team|undefined,field:number|undefined;
 function consider(car:{distance:number;finishTime?:number|null;penalty?:number},team?:Team,index?:number){
  if(car.distance<=closest||sinceLine(car,r.time)>.58)return;
  closest=car.distance;subject=team;field=index;
 }
 consider(r.cars.a,'a');consider(r.cars.b,'b');
 if(r.field)for(let i=0;i<r.field.length;i++)consider(r.field[i],undefined,i);
 if(closest===-Infinity)return;
 if(finish-closest<100)return {mode:'trackside',subject,field,finish:true};
 if(r.cars.a.finishTime!=null||r.cars.b.finishTime!=null)return {mode:'cable',subject,field};
}
