import * as T from 'three';
import type {Track} from './track';
import monza from './assets/circuits/monza-light.webp?url';
import silverstone from './assets/circuits/silverstone-light.webp?url';
import spa from './assets/circuits/spa-francorchamps-light.webp?url';
import vegas from './assets/circuits/las-vegas-light.webp?url';

const images={monza,silverstone,'spa-francorchamps':spa,'las-vegas':vegas};
const probeGLSL=`
 uniform sampler2D venueRadiance;
 uniform float venueReady;
 vec3 reflectedVenue(vec3 ray,float index,float lod){
  // The 16 x 16 atlas contains 256 world-aligned panoramas, each with
  // its own four-pixel gutters and a cubic encoding for bright emitters.
  float address=mod(index,256.);
  vec2 cell=vec2(mod(address,16.),floor(address/16.));
  vec2 angle=vec2(atan(ray.z,ray.x)*.15915494,-asin(clamp(ray.y,-1.,1.))*.31830989);
  vec2 uv=(cell+.5+angle*vec2(128./136.,64./72.))*.0625;
  vec3 code=textureLod(venueRadiance,uv,lod).rgb;
  return 8.*code*code*code;
 }`;

// One radiance texture is shared by both local drivers and the road.
// Loading is optional. Until ready, the full-sky environment stays in use.
export function circuitReflections(track:Track){
 const ready={value:0};
 const texture=new T.TextureLoader().load(images[track.id],()=>{ready.value=1;});
 texture.name=track.name+' • circuit light probes';
 texture.flipY=false;texture.colorSpace=T.NoColorSpace;
 texture.minFilter=T.LinearMipmapLinearFilter;
 const uniforms={venueRadiance:{value:texture},venueReady:ready};
 const step=track.LENGTH/256;
 function car(water:{value:number}){
  const frame={value:new T.Vector4()},lane={value:0};
  function bind(m:T.MeshPhysicalMaterial){
   if(!/^(Livery|DeepLivery|Ivory|HelmetPaint|HelmetVisor|HaloComposite|WheelDish|AeroLaminate|Upper flap laminate|RearFenceCarbon|Podium green)$/.test(m.name))return;
   const base=m.onBeforeCompile,key=m.customProgramCacheKey();
   m.onBeforeCompile=function(shader,renderer){
    base.call(this,shader,renderer);
    Object.assign(shader.uniforms,uniforms,{reflectionFrame:frame,reflectionLane:lane,coatWater:water});
    shader.fragmentShader=shader.fragmentShader
     .replace('#include <envmap_physical_pars_fragment>',`#include <envmap_physical_pars_fragment>
      #ifdef USE_ENVMAP
       ${probeGLSL}
       uniform vec4 reflectionFrame;
       uniform float reflectionLane,coatWater;
       vec3 localRadiance(vec3 viewDir,vec3 surfaceNormal,float roughness){
        vec3 studio=getIBLRadiance(viewDir,surfaceNormal,roughness);
        float weight=reflectionFrame.w*venueReady*(1.-smoothstep(.13,.54,roughness));
        if(weight<.015)return studio;
        vec3 ray=transformDirectionByInverseViewMatrix(reflect(-viewDir,surfaceNormal),viewMatrix);
        vec3 axis=vec3(reflectionFrame.y,0.,reflectionFrame.z);
        vec3 right=vec3(-axis.z,0.,axis.x);
        float cell=floor(reflectionFrame.x),f=fract(reflectionFrame.x);
        // Correct parallax most strongly for scenery beside the track.
        // The high sky stays at infinity while barriers slide along the car.
        float inverseRange=mix(.008,.048,abs(dot(ray,right)))*(1.-smoothstep(.19,.62,abs(ray.y)));
        vec3 shift=axis*${step.toFixed(5)}*inverseRange;
        vec3 a=ray+right*(reflectionLane*inverseRange)+shift*f;
        float lod=clamp(roughness*6.1-.39,0.,2.59);
        vec3 light=mix(reflectedVenue(normalize(a),cell,lod),
         reflectedVenue(normalize(a-shift),cell+1.,lod),smoothstep(0.,1.,f));
        float weather=1.-coatWater*smoothstep(.03,.41,ray.y)*${track.night?'.27':'.83'};
        light*=envMapIntensity*weather*${track.night?'1.62':'1.23'};
        return mix(studio,light,weight*(1.-coatWater*${track.night?'.09':'.34'}));
       }
      #endif`)
     .replace('#include <lights_fragment_maps>',T.ShaderChunk.lights_fragment_maps.replaceAll('getIBLRadiance(', 'localRadiance('));
   };
   m.customProgramCacheKey=()=>key+'-local-reflections';
  }
  return {bind,update(d:number,offset:number,studio:boolean){
   const t=track.tangentAt(d);
   frame.value.set(track.wrap(d)/step,t.x,t.z,studio?0:.89);lane.value=offset;
  }};
 }
 function road(m:T.MeshStandardMaterial){
  const base=m.onBeforeCompile,key=m.customProgramCacheKey();
  m.onBeforeCompile=function(shader,renderer){
   base.call(this,shader,renderer);
   Object.assign(shader.uniforms,uniforms);
   shader.fragmentShader=probeGLSL+'\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    float shine=(${track.night?'.092':'.0'}+.41*damp)*venueReady*(1.-smoothstep(80.,190.,vViewPosition.z));
    if(shine>.006){
     // A broader lobe than the lacquer. Keep out-of-frame trees, buildings
     // and floodlights present when a screen-space ray leaves the image.
     vec3 reflection=transformDirectionByInverseViewMatrix(reflect(-normalize(vViewPosition),normal),viewMatrix);
     float station=along/${step.toFixed(5)},base=floor(station);
     float blur=clamp(roughnessFactor*5.1,.67,2.54);
     vec3 image=mix(reflectedVenue(reflection,base,blur),reflectedVenue(reflection,base+1.,blur),fract(station));
     float cover=smoothstep(.04,.51,reflection.y);
     vec3 filmColour=image*mix(1.,${track.night?'.69':'.32'},cover);
     outgoingLight=mix(outgoingLight,filmColour,shine*(.11+.62*sheen));
    }
    #include <opaque_fragment>`);
  };
  m.customProgramCacheKey=()=>key+'-road-probes';
 }
 return {car,road,dispose(){texture.dispose();}};
}
export type CircuitReflections=ReturnType<typeof circuitReflections>;
export type CarReflections=ReturnType<CircuitReflections['car']>;
