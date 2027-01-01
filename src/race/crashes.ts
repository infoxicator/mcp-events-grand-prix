import type {FieldCar} from './grid';
import type {Track} from './track';
import {GARAGE_FACE,PIT_DIVIDER} from './pit-service';
import {reportIncident} from './race-control';
import type {Car, ImpactStamp, PanelDamage, Race} from './types';

export function damageLevel(panels?:PanelDamage){
 return panels?Math.min(1,Math.max(...panels)*.7+(panels[0]+panels[1]+panels[2]+panels[3])*.3):0;
}

/** Heavy wing/body damage requires extra pit box time (up to +8 s) to repair. */
export function damageRepairSeconds(damage?:PanelDamage){
 const level=damageLevel(damage);
 return level<=.15?0:Math.round(level*8*10)/10;
}

type MovingCar=FieldCar & {lateralVelocity?:number};
export interface Impact{closing:number;side:number;rear:boolean;source:string;lateralRate?:number;headOn?:boolean}

// Small, quantised additions to incident snapshots only. Anchor both cars in
// a traffic collision at the common contact patch, including across lap zero.
function stamp(hit:Impact,time:number,strength:number,station:number,offset:number,speed:number,lateral=hit.lateralRate!==undefined):ImpactStamp {
 const point:ImpactStamp={time,source:hit.source,side:hit.side,
  station:Math.round(station*100)/100,offset:Math.round(offset*100)/100,
  speed:Math.round(speed*10)/10,strength:Math.round(strength*1000)/1000};
 if(hit.headOn)point.headOn=true;
 if(lateral)point.lateral=true;
 if(hit.rear)point.rear=true;
 return point;
}

/** A broken front wing washes wide. Rear damage makes the car rotate more
 * readily on turn-in. Aero balance matters at speed and disappears in the box. */
export function damagedTurnIn(car:Car){
 if(!car.damage||car.pit!=='none'||car.speed<=16)return 1;
 const [fl,fr,rl,rr]=car.damage,load=Math.min(1,((car.speed-16)/53)**2);
 return 1+load*(.115*Math.max(rl,rr)-.21*Math.max(fl,fr));
}

// Use the near side of each contact. Longitudinal overlap alone is ordinary
// side-by-side racing. Relative speed across the contacting face sets severity.
export function trafficImpact(car:Car,other:MovingCar,track:Track,dt:number,source:string,fieldAge=0):Impact|undefined{
 if(car.finishTime!==null||other.finishTime!==null)return;
 const along=other.distance+other.speed*fieldAge-car.distance;
 const z=Math.abs(along)<track.LENGTH/2?along:track.wrap(along+track.LENGTH/2)-track.LENGTH/2;
 const x=other.offset+(other.lateralVelocity??0)*fieldAge-car.offset;
 const dz=car.speed-other.speed,dx=car.lateralVelocity-(other.lateralVelocity??0);
 const length=5.62,width=1.94;
 if(Math.abs(z)>length+Math.abs(dz)*dt||Math.abs(x)>width+Math.abs(dx)*dt)return;
 // Time of entry on each separating axis. If already touching, the
 // shallowest penetration identifies the face even when moving apart.
 const axialGap=Math.abs(z)-length,sideGap=Math.abs(x)-width;
 const axialRate=Math.sign(z)*dz,sideRate=Math.sign(x)*dx;
 if((axialGap>0&&axialRate<=0)||(sideGap>0&&sideRate<=0))return;
 const axialTime=axialGap>0?axialGap/axialRate:0;
 const sideTime=sideGap>0?sideGap/sideRate:0;
 const at=Math.max(axialTime,sideTime);
 if(at>dt||Math.abs(z-dz*at)>length+1e-6||Math.abs(x-dx*at)>width+1e-6)return;
 const sideHit=at>0?sideTime>axialTime:sideGap>axialGap;
 const closing=sideHit?sideRate:axialRate;
 if(closing<2.5)return;
 return {closing,side:Math.abs(x)<.28&&!sideHit?0:Math.sign(x),rear:z<0,source,lateralRate:sideHit?sideRate:undefined};
}

// Match the barrier cross-sections and the pit-side opening in build_circuits.py.
export function barrierFace(track:Track,distance:number,side:number){
 const d=track.wrap(distance);
 const pitEdge=side===track.PIT_SIDE?Math.abs(track.pitOffset(d))+4.6:0;
 if(track.id==='las-vegas')return Math.max(pitEdge,track.trackHalfWidth(d)+2)-.34;
 let edge=16;
 for(const corner of track.CORNERS){
  const delta=Math.abs(track.wrap(d-corner.d+track.LENGTH/2)-track.LENGTH/2);
  const radius=corner.name==='Parabolica'?275:144;
  if(delta<radius)edge=Math.max(edge,16+8*(1+Math.cos(Math.PI*delta/radius)));
 }
 const finish=Math.abs(track.wrap(d+155+track.LENGTH/2)-track.LENGTH/2);
 return Math.max(edge,pitEdge,16+15*(1-Math.min(1,Math.max(0,(finish-255)/100))))-.205;
}

// Resolve velocity along a rigid rail. The normal impulse also rubs the
// car along the barrier. A grazing tyre costs little, while a high-angle
// strike can no longer turn a flat-out car around a hairpin for free.
export function railExitSpeed(speed:number,closing:number){
 const normal=Math.min(speed,Math.max(0,closing));
 const tangent=Math.sqrt(Math.max(0,speed*speed-normal*normal));
 const friction=.38+.19*Math.min(1,normal/24);
 return Math.max(0,tangent-normal*friction);
}

export function hitBarrier(car:Car,track:Track,before:number):Impact|undefined{
 if(Math.abs(car.offset)<4)return;
 const halfWidth=Math.abs(Math.cos(car.heading))+2.8*Math.abs(Math.sin(car.heading));
 const nose=2.8*Math.cos(car.heading);
 const d=track.wrap(car.distance+nose);
 const across=car.offset*track.PIT_SIDE;
 const splitter=across>0&&track.inZone(d,track.PIT_WALL_START,track.PIT_EXIT-90);
 const noseStrike=splitter&&track.wrap(d-track.PIT_WALL_START)<=Math.max(0,car.distance-before)&&Math.abs(across-PIT_DIVIDER)<halfWidth+.34;
 // Test the garage frontage as well as the divider. The outer wall starts
 // upstream of the splitter, where the first garage already faces the apron.
 const atGarages=across>(PIT_DIVIDER+GARAGE_FACE)/2&&track.inZone(d,track.PIT_ENTRY+24,track.PIT_EXIT-90);
 let side=Math.sign(car.offset),limit:number;
 if(atGarages){
  const face=splitter?GARAGE_FACE:Math.min(GARAGE_FACE,barrierFace(track,car.distance,side));
  limit=side*(face-halfWidth);
 }else if(splitter){
  // Either lane can touch the divider. Resolve onto the side of approach.
  side=across>PIT_DIVIDER?-track.PIT_SIDE:track.PIT_SIDE;
  limit=PIT_DIVIDER*track.PIT_SIDE-side*(halfWidth+(track.wrap(d-track.PIT_WALL_START)<1.5?.34:.225));
 }else{
  const face=barrierFace(track,car.distance,side);
  if(!Number.isFinite(face))return;
  limit=side*(face-halfWidth);
 }
 if(side*(car.offset-limit)<0)return;
 const closing=noseStrike?car.speed:side*car.lateralVelocity;
 car.offset=limit;
 if(closing<=0)return;
 // Align smoothly along the barrier with a gentle deflection away from the wall so cars slide free without chattering.
 if(side*car.lateralVelocity>0)car.lateralVelocity=0;
 // A walking-speed brush shouldn't instantly straighten a crooked box entry.
 if(closing<1.5){
  // Only the fraction of lateral velocity straightened this tick can
  // generate friction. Charging the entire slide each tick traps slow cars.
  const scrub=.07+.93*Math.max(0,Math.min(1,(car.speed-16)/14));
  // A damaged wheel held against a rail keeps scrubbing along its length,
  // even once the normal velocity has settled. Charge that drag per metre.
  const travel=Math.max(0,Math.min(car.distance-before,car.speed/60));
  const rub=.35*travel*Math.max(0,Math.min(1,(car.speed-18)/16));
  car.speed=Math.max(0,railExitSpeed(car.speed,closing*scrub)-rub);
  car.heading*=1-scrub;return;
 }
 car.heading=noseStrike?0:side*Math.min(.06,Math.max(.025,Math.abs(car.heading)*.22));
 return {closing,side:noseStrike?0:side,rear:false,source:'BARRIER',headOn:noseStrike};
}

export function applyImpact(car:Car,hit:Impact,time:number,manual=false){
 const entrySpeed=car.speed;
 if(hit.source==='BARRIER'){
  // Keep the wall solid during the damage notification cooldown.
  car.speed=hit.headOn?car.speed*.06:railExitSpeed(car.speed,hit.closing);
  if(hit.closing>9){car.throttle=0;car.drs=false;}
 }
 if(car.lastImpact?.source===hit.source&&time-car.lastImpact.time<.8)return false;
 // Cars of similar mass share the impulse. A fixed wall absorbs no motion.
 const impactSpeed=hit.closing*(hit.source==='BARRIER'?1:.5);
 const severity=Math.min(1,Math.max(.025,(impactSpeed/26)**1.35));
 const panels:PanelDamage=car.damage?[...car.damage]:[0,0,0,0];
 const index=hit.rear?2:0;
 if(hit.side>=0)panels[index]=Math.min(1,panels[index]+severity);
 if(hit.side<=0)panels[index+1]=Math.min(1,panels[index+1]+severity);
 car.damage=panels;
 car.lastImpact=stamp(hit,time,severity,car.distance+(hit.rear?-2.48:2.48),car.offset+hit.side*.92,entrySpeed);
 // The wheel rebounds away from the rail after a heavy strike. Dissipate
 // normal energy, retain tangential momentum, and let shallow brushes slide.
 if(manual&&hit.source==='BARRIER'&&!hit.headOn&&hit.closing>6){
  const deflection=Math.min(.21,Math.atan2(.18*hit.closing,Math.max(9,car.speed)));
  car.heading=hit.side*Math.max(Math.abs(car.heading),deflection);
  car.lateralVelocity=-car.speed*Math.sin(car.heading);
 }
 if(hit.lateralRate){
  car.lateralVelocity-=hit.side*hit.lateralRate*.53;
  car.heading=-Math.asin(Math.max(-.56,Math.min(.56,car.lateralVelocity/Math.max(1,car.speed))));
 }
 if(hit.source==='BARRIER')return true;
 if(hit.lateralRate===undefined){
  car.speed=Math.max(0,car.speed+longitudinalImpulse(hit));
 }else car.speed=Math.max(0,car.speed-.06*hit.closing);
 return true;
}

// Equal-mass, low-restitution collision along the struck face. Both cars
// receive opposite impulses; a nose-to-tail collision pushes the leader on.
export function longitudinalImpulse(hit:Impact){
 return (hit.rear?1:-1)*.53*hit.closing;
}

// The contact manifold lives in metres along and across the track. Resolve near
// pairs at 120 Hz even when no damage event is due. Finished entries are ghosts.
type ContactCar = FieldCar & {team?:Car['team'];heading?:number;lateralVelocity?:number;impactSideSpeed?:number;impactYaw?:number;impactTimes?:Record<string,number>;damage?:PanelDamage;lastImpact?:Car['lastImpact']};
type ContactNotice = (car:Car,hit:Impact)=>void;

export function resolveTraffic(cars:ContactCar[],names:readonly string[],track:Track,time:number,dt:number,notice?:ContactNotice,race?:Pick<Race,'control'>,fieldAge=0){
 const halfLength=2.81,halfWidth=.97;
 const maxPasses=dt?1:Math.max(64,2*cars.length*cars.length);
 let impulsed:Set<number>|undefined;
 for(let pass=0;pass<maxPasses;pass++){
  let moved=false;
  for(let i=0;i<cars.length;i++){
   const a=cars[i];if(a.finishTime!==null)continue;
   for(let j=i+1;j<cars.length;j++){
    const b=cars[j];if(b.finishTime!==null)continue;
    let z=b.distance-a.distance;
    if(Math.abs(z)>track.LENGTH/2)z-=Math.round(z/track.LENGTH)*track.LENGTH;
    // The field advances every four driver ticks. Project a mixed pair
    // onto one clock for both the sweep and the separation pass. Never
    // advance the field state itself here or it would travel twice.
    const vz=a.speed-b.speed;
    const reach=6+Math.abs(vz)*dt;
    if(Math.abs(z)>reach+Math.max(a.speed,b.speed)*fieldAge)continue;
    const ageA=fieldAge&&!a.team&&b.team?fieldAge:0;
    const ageB=fieldAge&&a.team&&!b.team?fieldAge:0;
    z+=b.speed*ageB-a.speed*ageA;
    if(Math.abs(z)>reach)continue;
    const axSpeed=a.lateralVelocity??0,bxSpeed=b.lateralVelocity??0;
    const x=b.offset+bxSpeed*ageB-a.offset-axSpeed*ageA,vx=axSpeed-bxSpeed;
    if(Math.abs(x)>6+Math.abs(vx)*dt)continue;
    const ha=a.heading??((a.pitHeading??0)+(a.impactYaw??0)),hb=b.heading??((b.pitHeading??0)+(b.impactYaw??0));
    const ca=Math.cos(ha),sa=-Math.sin(ha),cb=Math.cos(hb),sb=-Math.sin(hb);
    let nx=0,nz=0,depth=Infinity,entry=-Infinity,leave=Infinity,ex=0,ez=0;
    // Slab intersection over the timestep also catches nose/quarter strikes before penetration.
    for(let k=0;k<4;k++){
     const ax=k===0?ca:k===1?sa:k===2?cb:sb,az=k===0?-sa:k===1?ca:k===2?-sb:cb;
     const radius=halfLength*(Math.abs(sa*ax+ca*az)+Math.abs(sb*ax+cb*az))
      +halfWidth*(Math.abs(ca*ax-sa*az)+Math.abs(cb*ax-sb*az));
     const p=x*ax+z*az,v=vx*ax+vz*az,penetration=radius-Math.abs(p);
     if(penetration<depth){depth=penetration;nx=ax*(Math.sign(p)||1);nz=az*(Math.sign(p)||1);}
     if(Math.abs(v)<1e-8){if(penetration<0){leave=-Infinity;break;}continue;}
     const t1=(p-radius)/v,t2=(p+radius)/v,start=Math.min(t1,t2);
     if(start>entry){entry=start;ex=ax*Math.sign(v);ez=az*Math.sign(v);}
     leave=Math.min(leave,Math.max(t1,t2));
    }
    if(depth<0){if(!dt||entry>dt||leave<Math.max(0,entry))continue;nx=ex;nz=ez;}
    const wa=a.pit==='stopped'?0:1,wb=b.pit==='stopped'?0:1,sum=wa+wb;
    if(!sum)continue;
    if(!dt&&depth>1e-7){
     const push=(depth+.00001)/sum;
     a.offset-=nx*push*wa;b.offset+=nx*push*wb;a.distance-=nz*push*wa;b.distance+=nz*push*wb;moved=true;
    }
    const closing=vx*nx+vz*nz;if(closing<=.00001)continue;
    // Apply velocity/yaw impulse at most once per pair per solver call so iterative
    // depenetration passes never cause high-frequency contact chatter or yaw flips.
    const pairKey=i*64+j;
    if(!dt){
     if(impulsed?.has(pairKey))continue;
     (impulsed??=new Set<number>()).add(pairKey);
    }
    const restitution=closing>=2.5?1.04:1.0;
    const impulse=restitution*closing/sum;
    const friction=Math.max(-.12*impulse,Math.min(.12*impulse,(vx*nz-vz*nx)/sum));
    const ix=nx*impulse+nz*friction,iz=nz*impulse-nx*friction;
    const applyYaw=closing>=.35;
    const contactSpeed=(a.speed+b.speed)*.5;
    // The same contact patch can lie on different laps for the two cars.
    const stationA=a.distance+a.speed*ageA+z*.5,stationB=b.distance+b.speed*ageB-z*.5;
    const offset=a.offset+axSpeed*ageA+x*.5;
    for(let slot=0;slot<2;slot++){
     const c=slot?b:a,weight=slot?wb:wa,sign=slot?1:-1;
     if(weight){
      c.speed=Math.max(0,c.speed+sign*iz*weight);
      c.lateralVelocity=(c.lateralVelocity??0)+sign*ix*weight;
      if(applyYaw){
       const torque=Math.max(-.11,Math.min(.11,(z*ix-x*iz)*.0032));
       if(c.team){
        const yawStep=Math.max(-.14,Math.min(.14,torque-Math.atan2(sign*ix,Math.max(18,c.speed))*.42));
        c.heading=Math.max(-.56,Math.min(.56,(c.heading??0)+yawStep));
       }else{
        c.impactSideSpeed=Math.max(-12,Math.min(12,(c.impactSideSpeed??0)+sign*ix));
        c.impactYaw=Math.max(-.34,Math.min(.34,(c.impactYaw??0)+torque));
       }
      }else if(!c.team&&Math.abs(ix)>.05){
       c.impactSideSpeed=Math.max(-12,Math.min(12,(c.impactSideSpeed??0)+sign*ix*.5));
      }
     }
     if(closing<2.5)continue;
     const source=names[slot?i:j];const last=c.impactTimes?.[source]??(c.lastImpact?.source===source?c.lastImpact.time:-Infinity);if(time-last<.8)continue;
     (c.impactTimes??={})[source]=time;
     const side=Math.abs(x)<.28&&Math.abs(nx)<.5?0:Math.sign(x)*-sign;
     const rear=z*-sign<0,hit={source,side,rear,closing};
     const damage=c.damage??[0,0,0,0],panel=rear?2:0,severity=Math.min(1,Math.max(.025,(closing/52)**1.35));
     const next:PanelDamage=[...damage];
     if(side>=0)next[panel]=Math.min(1,next[panel]+severity);
     if(side<=0)next[panel+1]=Math.min(1,next[panel+1]+severity);
     c.damage=next;
     c.lastImpact=stamp(hit,time,severity,slot?stationB:stationA,offset,contactSpeed,Math.abs(nx)>.62);
     if(race)reportIncident(race,track,c);
     if(c.team)notice?.(c as Car,hit);
    }
   }
  }
  if(!moved)break;
 }
}
