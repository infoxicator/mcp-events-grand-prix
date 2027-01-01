import {MathUtils,Vector3} from 'three';
import {pitBox, pitBoxOffset, ramp, repairEnd, serviceClock, type GarageVisit} from './pit-service';
import type {Track} from './track';

/** A short jib on the pit wall follows the approach, cranes over the wheel
 * change and pans down the fast lane. Coordinates stay inside the wall. */
export class PitCameraRig {
 readonly position=new Vector3();
 readonly target=new Vector3();
 private point={x:0,z:0};
 fov=50;
 update(track:Track,visit:GarageVisit,heightAt:(d:number)=>number,aspect:number,steady:boolean){
  const {entry,car,gap}=visit,box=pitBox(track,entry.constructorId);
  const side=track.PIT_SIDE,offset=pitBoxOffset(track);
  const arriving=car.pit==='entry',departing=car.pit==='exit';
  const clock=arriving?0:departing?2.6:serviceClock(car);
  const approach=arriving?1-ramp(gap,-19,-.5):0;
  const exit=departing?ramp(gap,0,12):0;
  const swing=steady?.46:ramp(clock,0,2.54);
  // The jack clock holds during wing repairs. Keep the jib moving on
  // elapsed service time, following the mechanics to the damaged end.
  const end=repairEnd(car),t=car.pitTime??0,total=car.totalStop??2.6;
  const travel=Math.min(1,(total-2.6)/4);
  const move=end&&!steady?ramp(t,1.40,Math.min(3.65,total*.61))*(1-ramp(t,Math.max(total-2.25,total*.61),total-.08)):0;
  const inspection=move*(.42+.58*travel);
  // On a phone, raise the crane inside the wall to fit both jacks.
  const lift=1-ramp(aspect,.46,.92);
  const laneOffset=offset-side*(5.3+1.75*swing+.9*approach+2.85*lift-1.65*inspection);
  const rail=box+5.85-3.35*swing+.95*approach+.9*lift+inspection*(end>0?3.4:-8.38);
  const lens=track.pointAt(rail,laneOffset,this.point);
  this.position.set(lens.x,heightAt(rail)+2.76+.65*swing+.56*approach+2.65*lift+2.88*inspection,lens.z);
  const follow=arriving?gap*(.46+.19*approach):departing?gap*(.6+.38*exit):end*inspection*1.63;
  const aim=track.pointAt(box+follow,offset+MathUtils.clamp((car.offset??offset)-offset,-5,5)*(arriving?.62:1),this.point);
  this.target.set(aim.x,heightAt(box+follow)+.76+.13*swing,aim.z);
  const portrait=Math.max(0,1.48-aspect);
  this.fov=Math.min(76,46-2.5*swing-7.5*inspection+7*approach+6*exit+portrait*27+lift*5);
  return this;
 }
}
