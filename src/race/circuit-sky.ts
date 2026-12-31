import * as T from 'three';
import {britishSky} from './british-sky';
import type {CircuitId} from './track';
import monza from './assets/circuits/monza-afternoon.webp?url';
import spa from './assets/circuits/spa-clouds.webp?url';
import vegas from './assets/circuits/strip-night.webp?url';
import storm from './assets/circuits/storm-front.webp?url';

const climates={
 monza:{texture:monza,sun:[-60,42,-73],colour:'#ffdda9',power:4.85,fill:.67,haze:'#d7cbbb',density:.00119},
 silverstone:{texture:null,sun:[-80,89,-50],colour:'#fff2da',power:3.88,fill:.62,haze:'#bbcedd',density:.00078},
 'spa-francorchamps':{texture:spa,sun:[-80,74,-50],colour:'#fff1df',power:3.55,fill:.61,haze:'#9baebd',density:.00094},
 'las-vegas':{texture:vegas,sun:[-80,120,-50],colour:'#b6cdff',power:.89,fill:.74,haze:'#393653',density:.00053}
} as const;
export function climateFor(id:CircuitId){return climates[id];}

// A depth-tested sky draws only where the opaque pass left the depth buffer
// untouched. The sun stays fixed in world space across cuts and rear mirrors.
export function circuitSky(id:CircuitId){
 const climate=climateFor(id),night=id==='las-vegas',british=id==='silverstone';
 const direction=new T.Vector3(...climate.sun).normalize();
 const panorama=(url:string)=>{
  const map=new T.TextureLoader().load(url);
  map.flipY=false;map.wrapS=T.RepeatWrapping;map.colorSpace=T.NoColorSpace;
  return map;
 };
 const dry=climate.texture?panorama(climate.texture):britishSky();
 const rain=panorama(storm);
 const coverage={value:0},dryReady={value:false},rainReady={value:false};
 const material=new T.ShaderMaterial({
  uniforms:{panorama:{value:dry},rainFront:{value:rain},solar:{value:direction},coverage,dryReady,rainReady},
  side:T.BackSide,depthWrite:false,
  vertexShader:`
   varying vec3 ray;
   void main(){
    ray=position;
    vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
    gl_Position=clip.xyww;
   }`,
  fragmentShader:`
   uniform ${british?'samplerCube':'sampler2D'} panorama;
   uniform sampler2D rainFront;
   uniform vec3 solar;
   uniform float coverage;
   uniform bool dryReady,rainReady;
   varying vec3 ray;
   vec3 radiance(sampler2D tex,vec2 st){
    // Bound the seam derivative as longitude wraps through +/- pi.
    vec2 dx=dFdx(st),dy=dFdy(st);
    dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
    vec3 code=textureGrad(tex,st,dx,dy).rgb;
    return 8.*code*code*code;
   }
   void main(){
    vec3 d=normalize(ray);
    float elev=max(0.,asin(clamp(d.y,-1.,1.)));
    float az=atan(d.z,d.x),u=(az-atan(solar.z,solar.x))*.15915494;
    float alignment=clamp(dot(d,solar),0.,1.);
    float horizon=exp(-elev*8.);
    ${night?`
    vec3 cloud=dryReady?radiance(panorama,vec2(.60+u,1.-elev*.77)):vec3(.2);
    vec3 sky=vec3(.009,.0145,.043)+cloud*vec3(.013,.020,.044);
    float city=pow(.5+.5*cos(az*3.-.75),3.);
    sky+=vec3(.074,.029,.049)*exp(-elev*5.6);
    sky+=mix(vec3(.071,.028,.148),vec3(.22,.076,.041),city)*horizon;
    sky+=vec3(.025,.014,.04)*exp(-elev*2.)*pow(.5+.5*cos(az*7.+1.),3.);`:
    british?`
    vec3 sky=textureCube(panorama,vec3(-d.x,d.y,d.z)).rgb;
    sky=pow(max(sky,vec3(0.)),vec3(1.22,1.17,1.06))*vec3(.95,1.08,1.22);
    sky+=vec3(.096,.091,.088)*horizon;`:
    id==='monza'?`
    vec3 sky=radiance(panorama,vec2(.6074+u,1.-atan(tan(elev)*.405)*.63662));
    sky=pow(sky,vec3(1.14))*vec3(.41,.46,.54)+vec3(.011,.025,.04);
    sky+=vec3(.34,.17,.053)*horizon+vec3(.34,.18,.082)*pow(alignment,12.);`:`
    vec3 sky=radiance(panorama,vec2(.60+u,1.-atan(tan(elev)*1.99)*.63662));
    sky=sky*vec3(.76,.87,1.03)+vec3(.018,.033,.045);
    sky=mix(sky,vec3(.78,.89,1.),horizon*.48);`}
    ${night?'':`
    if(!dryReady)sky=mix(vec3(.14,.29,.55),vec3(.75,.8,.89),exp(-2.8*elev));
    vec3 sunlight=vec3(1.,.78,.52);
    sky+=sunlight*(.43*pow(alignment,18.)+1.1*pow(alignment,165.)+3.9*pow(alignment,1350.));
    sky+=sunlight*12.*smoothstep(.999955,.999985,alignment);`}
    if(coverage>0.){
     vec3 front=rainReady?radiance(rainFront,vec2(.43+u,1.-elev*.94)):vec3(.81+.24*horizon);
     float grey=dot(front,vec3(.22,.65,.13));
     vec3 stormLight=${night?'vec3(.013,.019,.035)*grey+vec3(.094,.051,.076)*horizon':
       'vec3(.17,.206,.26)*grey+vec3(.13,.16,.17)*horizon'};
     sky=mix(sky,stormLight,smoothstep(.0,.98,coverage));
    }
    gl_FragColor=vec4(sky,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 });
 const mesh=new T.Mesh(new T.BoxGeometry(2,2,2),material);
 mesh.name='Weather horizon';mesh.frustumCulled=false;mesh.renderOrder=10000;
 // CubeTextureLoader increments the version when all six faces are ready.
 // Keep the analytic horizon visible on slow or partially cached loads.
 mesh.onBeforeRender=()=>{dryReady.value=dry.version>0;rainReady.value=rain.version>0;};
 return {mesh,dry,rain,coverage};
}
