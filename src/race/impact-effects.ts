import * as T from 'three';
import {constructors, opponents, playerEntry} from './grid';
import type {RenderRace} from './scene';
import type {Track} from './track';
import {pavementHeight} from './pavement';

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

// A broken, folded laminate with a lacquered outer surface, graphite back
// and a jagged edge. All sizes share the same vertex and instance buffers.
function splinter(){
 const outline=[[-.91,-.15,-.93],[.50,.11,-.74],[.94,.29,.37],[.10,-.03,1],[-.04,-.13,.59],[-.57,-.22,.79]];
 const positions:number[]=[],shades:number[]=[];
 function triangle(a:number[],b:number[],c:number[],light:number,drop=0){
  for(const p of [a,b,c]){
   positions.push(p[0],p[1]-drop,p[2]);shades.push(light,light,light);
  }
 }
 for(let i=0;i<outline.length;i++){
  const a=outline[i],b=outline[(i+1)%outline.length],mid=[0,0,0];
  const underA=[a[0],a[1]-.14,a[2]],underB=[b[0],b[1]-.14,b[2]];
  triangle(mid,b,a,1);
  triangle(mid,a,b,.18,.14);
  triangle(a,b,underB,.36);triangle(a,underB,underA,.36);
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geometry.setAttribute('color',new T.Float32BufferAttribute(shades,3));
 geometry.computeVertexNormals();
 return geometry;
}

export function impactEffects(scene:T.Scene,track:Track,heightAt:(distance:number)=>number){
 const chipMaterial=new T.MeshStandardMaterial({metalness:.24,roughness:.39,vertexColors:true});
 const hotMaterial=new T.ShaderMaterial({
  toneMapped:false,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  vertexShader:`varying vec2 tip;varying vec3 heat;
   void main(){tip=uv;heat=instanceColor;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec2 tip;varying vec3 heat;
   void main(){
    float core=1.-smoothstep(0.,.09+.4*tip.y,abs(tip.x-.5));
    float falloff=smoothstep(.0,.68,tip.y)*(1.-smoothstep(.88,1.,tip.y));
    gl_FragColor=vec4(heat*mix(vec3(1.,.21,.04),vec3(1.),tip.y),core*falloff);
    #include <colorspace_fragment>
   }`
 });
 const chip=new T.InstancedMesh(splinter(),chipMaterial,22*MAX_FRAGMENTS);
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
   // A tyre brush does not break off bodywork. Reserve the large shards
   // for wing damage and let a light rail strike produce only hot flecks.
   if(strength<.10&&!(rail&&speed>28&&age<.49))continue;
   const count=strength<.10?0:Math.round(1+energy*(MAX_FRAGMENTS-1)),shrink=1-T.MathUtils.smoothstep(age,3.6,5);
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
    const across=lateral+travel*outward*(1+9*energy);
    track.pointAt(station,across,p);
    const size=shrink*(panel?(strength>.90?.29:.18):(.018+.009*(j%5))*(.57+energy));
    const ground=heightAt(station)+.024+pavementHeight(track,station,across);
    pose.position.set(p.x,ground+.053*size+height,p.z);
    const tumbling=T.MathUtils.smoothstep(height,0,panel?.16:.07);
    pose.rotation.set(Math.sin(phase+age*11)*tumbling,phase+travel*7,Math.cos(phase+age*17)*tumbling);
    pose.scale.set(size*(panel?.63:.32+.08*(j%6)),.16*size,size*(panel?.92:1.4));pose.updateMatrix();
    chip.setMatrixAt(chip.count,pose.matrix);
    chip.setColorAt(chip.count++,tint.set(j%4?'#272a30':paint[i]??'#62646b'));
   }
   // Project instantaneous velocity onto the camera plane. The sparks trail
   // along a glancing strike and fan out on a splitter or car-to-car impact.
   if(age>=.49||(!rail&&strength<.18)||speed<8)continue;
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
    pose.scale.set(.019+.026*fade,Math.min(.85,.08+.024*Math.hypot(projected.x,projected.y))*fade,1);pose.updateMatrix();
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
