import {MathUtils,Vector3} from 'three';
import type {Track} from './track';

/** External cameras follow the road corridor, not the driver's steering corrections.
 * Symmetric battle framing avoids a focus jump every time the lead changes. */
export function battleStation(a:number,b:number){
 const gap=a-b,leaderWeight=MathUtils.smoothstep(Math.abs(gap),35,90);
 return (a+b)/2+Math.abs(gap)*.5*leaderWeight;
}
// Long glass keeps cars readable at survey height. The cable camera runs
// inside the road corridor so that trackside towers can't occlude a battle.
export const TOUR_OPENING=3.6;
export const tourStation=(seconds:number,steady=false)=>(seconds-(steady?0:TOUR_OPENING))*57;
export const AERIAL_CAMERA={back:75,side:100,height:190,fov:34};
export const CABLE_CAMERA={back:27,side:6.5,height:33,fov:44};
export const SIDE_CAMERA={back:10,side:26,height:14,fov:48};
export const CHASE_CAMERA={back:22,side:5,height:3.5,fov:52};
export class TrackingCameraRig {
 constructor(readonly lens:{back:number;side:number;height:number;fov:number}){
  this.position.set(-lens.side,lens.height,-lens.back);
 }
 readonly position=new Vector3();
 readonly target=new Vector3();
 private heading=new Vector3();
 private wantedHeading=new Vector3();
 private wantedTarget=new Vector3();
 private roadPoint={x:0,z:0};
 private behindPoint={x:0,z:0};
 private aheadPoint={x:0,z:0};
 private tangent={x:0,z:0};
 private lastTime:number|null=null;
 private offset=0;
 private station=0;
 reset(){this.lastTime=null;}
 update(track:Track,a:{distance:number;offset:number},b:{distance:number;offset:number},heightAt:(d:number)=>number,now:number){
  // Weight toward whichever car is ahead, continuously, with an equal midpoint
  // for a close battle. Use unwrapped distances so the finish line is continuous.
  const gap=a.distance-b.distance,weight=.5+.5*Math.sign(gap)*MathUtils.smoothstep(Math.abs(gap),35,90);
  const d=battleStation(a.distance,b.distance),wantedOffset=a.offset*weight+b.offset*(1-weight);
  if(!Number.isFinite(d)||!Number.isFinite(wantedOffset)||!Number.isFinite(now))return this;
  const p=track.pointAt(d,wantedOffset,this.roadPoint),behind=track.pointAt(d-55,0,this.behindPoint),ahead=track.pointAt(d+55,0,this.aheadPoint);
  this.wantedHeading.set(ahead.x-behind.x,0,ahead.z-behind.z);
  const headingLength=this.wantedHeading.lengthSq();
  if(!(headingLength>=1e-8)||!Number.isFinite(headingLength)){
   const tangent=track.tangentAt(d,this.tangent);
   this.wantedHeading.set(tangent.x,0,tangent.z);
   const tangentLength=this.wantedHeading.lengthSq();
   if(!(tangentLength>=1e-8)||!Number.isFinite(tangentLength))this.wantedHeading.set(0,0,1);
  }
  this.wantedHeading.normalize();
  const height=heightAt(d);
  if(!Number.isFinite(p.x)||!Number.isFinite(p.z)||!Number.isFinite(height))return this;
  this.wantedTarget.set(p.x,height+.5,p.z);
  const dt=this.lastTime===null?0:(now-this.lastTime)/1000;
  const cut=this.lastTime===null||dt<0||dt>.75||this.target.distanceToSquared(this.wantedTarget)>300**2;
  if(cut){this.offset=wantedOffset;this.heading.copy(this.wantedHeading);}
  else{
   this.offset+=(wantedOffset-this.offset)*-Math.expm1(-dt/.18);
   // Damped yaw on the shortest arc, with no frame-rate-dependent lerp factor.
   const yaw=Math.atan2(this.heading.x,this.heading.z),wanted=Math.atan2(this.wantedHeading.x,this.wantedHeading.z);
   const turn=Math.atan2(Math.sin(wanted-yaw),Math.cos(wanted-yaw));
   const next=yaw+turn*-Math.expm1(-dt/.9);this.heading.set(Math.sin(next),0,Math.cos(next));
  }
  // A pair of delayed snapshots can arrive together and compress several
  // metres of motion into one frame. Keep the side rig within two metres
  // of the live battle even at the accelerated demo clock.
  const trailing=this.lens===SIDE_CAMERA&&!cut?(d-this.station)*Math.exp(-dt/.032):0;
  this.station=d-MathUtils.clamp(trailing,-2,2);
  if(this.station===d&&this.offset===wantedOffset)this.target.copy(this.wantedTarget);
  else{
   const centre=track.pointAt(this.station,this.offset,this.roadPoint);
   const centreHeight=heightAt(this.station);
   if(Number.isFinite(centre.x)&&Number.isFinite(centre.z)&&Number.isFinite(centreHeight))this.target.set(centre.x,centreHeight+.5,centre.z);
   else this.target.copy(this.wantedTarget);
  }
  this.position.set(this.target.x-this.heading.x*this.lens.back-this.heading.z*this.lens.side,this.target.y+this.lens.height,this.target.z-this.heading.z*this.lens.back+this.heading.x*this.lens.side);
  this.lastTime=now;return this;
 }
}
