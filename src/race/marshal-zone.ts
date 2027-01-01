import * as T from 'three';
import type {Track} from './track';

// The LED faces are baked into the survey, while each flag is an instance.
// Both shaders use the same five road samples so the warning follows corners
// and wraps the finish line. No per-frame search through the marshal meshes.
export function marshalZone(){
 const points={value:Array.from({length:5},()=>new T.Vector3())};
 let previous:number|undefined;
 function select(track:Track,station?:number){
  if(station===previous)return;
  previous=station;
  if(station===undefined){points.value[0].z=0;return;}
  for(let i=0;i<points.value.length;i++){
   const p=track.pointAt(station-230+i*54);
   points.value[i].set(p.x,p.z,46**2);
  }
 }
 return {points,select};
}

export const marshalZoneVertex=`
uniform vec3 yellowZone[5];
float localFlag(vec2 world){
 if(yellowZone[0].z<=0.)return 0.;
 for(int i=0;i<5;i++){
  vec2 delta=world-yellowZone[i].xy;
  if(dot(delta,delta)<yellowZone[i].z)return 1.;
 }
 return 0.;
}
`;
