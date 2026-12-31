import * as T from 'three';
import {constructors, opponents, playerEntry} from './grid';
import type {RenderRace} from './scene';
import type {Track} from './track';

const MAX_FRAGMENTS=22, MAX_SPARKS=12, GRAVITY=9.81;
const paint=[playerEntry('a'),playerEntry('b'),...opponents].map(entry=>constructors[entry.constructorId][0]);

/** Ballistic flight from the wing, two inelastic ground contacts, then settling.
 * Evaluating in race seconds makes a seek and a live frame use the same pose. */
export function fragmentHeight(age:number,vertical:number){
 const flight=(vertical+Math.sqrt(vertical*vertical+2*GRAVITY*.29))/GRAVITY;
 if(age<flight)return .29+age*(vertical-.5*GRAVITY*age);
 let elapsed=age-flight,bounce=(GRAVITY*flight-vertical)*.37;
 for(let i=0;i<2;i++){
  const duration=2*bounce/GRAVITY;
  if(elapsed<duration)return elapsed*(bounce-.5*GRAVITY*elapsed);
  elapsed-=duration;bounce*=.34;
 }
 return 0;
}

export function impactEffects(scene:T.Scene,track:Track,heightAt:(distance:number)=>number){
 const chipMaterial=new T.MeshStandardMaterial({metalness:.21,roughness:.48});
 const hotMaterial=new T.MeshBasicMaterial({toneMapped:false,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
 const chip=new T.InstancedMesh(new T.TetrahedronGeometry(1),chipMaterial,22*MAX_FRAGMENTS);
 const hot=new T.InstancedMesh(new T.PlaneGeometry(1,1),hotMaterial,22*MAX_SPARKS);
 chip.name='Collision chips';hot.name='Barrier sparks';
 const pose=new T.Object3D(),tint=new T.Color(),p={x:0,z:0},tangent={x:0,z:0};
 const projected=new T.Vector3(),inverseView=new T.Quaternion();
 for(const pool of [chip,hot]){
  pool.setColorAt(0,tint);pool.frustumCulled=false;pool.count=0;pool.visible=false;
  pool.instanceMatrix.setUsage(T.DynamicDrawUsage);pool.instanceColor!.setUsage(T.DynamicDrawUsage);
  scene.add(pool);
 }
 return {pools:[chip,hot],update(race:RenderRace,camera:T.Camera){
  chip.count=hot.count=0;
  for(let i=0;i<Math.min(22,2+(race.field?.length??0));i++){
   const car=i===0?race.cars.a:i===1?race.cars.b:race.field![i-2],hit=car.lastImpact;
   if(!hit)continue;
   const age=race.time-hit.time;
   if(age<0||age>=5)continue;
   const strength=hit.strength??.48,energy=Math.sqrt(strength);
   const speed=hit.speed??car.speed,origin=hit.station??car.distance-age*car.speed;
   const lateral=hit.offset??car.offset,side=hit.side??0,rail=hit.source==='BARRIER';
   const count=Math.round(1+energy*(MAX_FRAGMENTS-1)),shrink=1-T.MathUtils.smoothstep(age,3.6,5);
   const seed=i*2.93+hit.time*5.17;
   for(let j=0;j<count;j++){
    const phase=seed+j*2.399963,spread=Math.sin(phase);
    const outward=rail&&side?-side*(.1+Math.abs(spread)):spread;
    const vertical=.32+energy*(1.4+1.5*Math.cos(phase*4.7));
    const height=fragmentHeight(age,vertical);
    // A large endplate has more inertia than the surrounding carbon slivers.
    const panel=j===0&&strength>.46,drag=panel?1.65:2.65+.38*(j%4);
    const travel=-Math.expm1(-age*drag)/drag;
    const station=origin+travel*(speed*(panel?.48:.16+.13*Math.cos(phase))+energy*4*spread);
    track.pointAt(station,lateral+travel*outward*(1+9*energy),p);
    const size=shrink*(panel?.222:(.018+.009*(j%5))*(.57+energy));
    pose.position.set(p.x,heightAt(station)+.022+height,p.z);
    const tumbling=Math.min(1,height*12);
    pose.rotation.set(Math.sin(phase+age*11)*tumbling,phase+travel*7,Math.cos(phase+age*17)*tumbling);
    pose.scale.set(size,.16*size,size*(panel?.76:1.4));pose.updateMatrix();
    chip.setMatrixAt(chip.count,pose.matrix);
    chip.setColorAt(chip.count++,tint.set(j%4?'#272a30':paint[i]??'#62646b'));
   }
   // Project instantaneous velocity onto the camera plane. The sparks trail
   // along a glancing strike and fan out on a splitter or car-to-car impact.
   if(age>=.49||strength<.055)continue;
   inverseView.copy(camera.quaternion).invert();
   const sparks=Math.round(energy*(rail?MAX_SPARKS:6));
   for(let j=0;j<sparks;j++){
    const life=.18+(j%5)*.075,fade=1-age/life;if(fade<=0)continue;
    const phase=seed+j*2.4;
    const vx=(rail&&side?-side*Math.abs(Math.sin(phase)):Math.sin(phase))*5*energy;
    const vz=speed*(.18+.025*j)+Math.cos(phase)*4,vy=.4+.65*(j%4);
    const h=.17+age*(vy-4.905*age);if(h<0)continue;
    const station=origin+age*vz;
    track.pointAt(station,lateral+vx*age,p);track.tangentAt(station,tangent);
    pose.position.set(p.x,heightAt(station)+h,p.z);
    projected.set(tangent.x*vz-tangent.z*vx,vy-9.81*age,tangent.z*vz+tangent.x*vx).applyQuaternion(inverseView);
    pose.quaternion.copy(camera.quaternion);pose.rotateZ(Math.atan2(-projected.x,projected.y));
    pose.scale.set(.012+.015*fade,Math.min(.64,.05+.018*Math.hypot(projected.x,projected.y))*fade,1);pose.updateMatrix();
    hot.setMatrixAt(hot.count,pose.matrix);
    hot.setColorAt(hot.count++,tint.setRGB(5*fade,2.35*fade*fade,.52*fade**3));
   }
  }
  for(const pool of [chip,hot]){
   pool.visible=pool.count>0;
   if(pool.visible){
    for(const attr of [pool.instanceMatrix,pool.instanceColor!]){
     attr.clearUpdateRanges();attr.addUpdateRange(0,pool.count*attr.itemSize);attr.needsUpdate=true;
    }
   }
  }
 },dispose(){for(const pool of [chip,hot]){pool.removeFromParent();pool.geometry.dispose();pool.material.dispose();pool.dispose();}}};
}
