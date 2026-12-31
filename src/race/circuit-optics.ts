import * as T from 'three';
import type {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import type {Track} from './track';
import {climateFor} from './circuit-sky';

// A repeating scalar field in sun space. Sampling the same field at three
// scales keeps the penumbra coherent on cars, terrain, fencing and buildings.
function cloudField(){
 const values=new Uint8Array(64*64);
 let seed=88291;
 for(let i=0;i<values.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  values[i]=seed>>>24;
 }
 const field=new T.DataTexture(values,64,64,T.RedFormat);
 field.wrapS=field.wrapT=T.RepeatWrapping;
 field.minFilter=field.magFilter=T.LinearFilter;
 field.needsUpdate=true;
 return field;
}

// Reuse the resolved scene depth. All distances and thickness tests below are
// in eye-space metres, so the effect survives FOV changes and onboard cuts.
export function raceOptics(output:OutputPass,target:T.WebGLRenderTarget,camera:T.PerspectiveCamera,track:Track,high:boolean){
 const depth=new T.DepthTexture(1,1,T.UnsignedIntType);
 depth.name='Camera depth';target.depthTexture=depth;target.resolveDepthBuffer=true;
 // The scene pass and bloom both render into the read buffer. The last pass
 // presents directly, so the other buffer never needs a depth allocation.
 output.needsSwap=false;
 const quality={value:1},wetness={value:0},weather={value:0},travel={value:0},glare={value:new T.Vector3()};
 const sun=new T.Vector3(...climateFor(track.id).sun).normalize(),light=new T.Vector3();
 const wind={value:0};
 if(!track.night){
  const clouds=cloudField();
  Object.assign(output.uniforms,{clouds:{value:clouds},sunDirection:{value:sun},wind});
  output.material.addEventListener('dispose',()=>clouds.dispose());
 }
 Object.assign(output.uniforms,{
  eyeClip:{value:camera.projectionMatrix},eyeInverse:{value:camera.projectionMatrixInverse},
  eyeWorld:{value:camera.matrixWorld},eyeDepth:{value:depth},detailTier:quality,
  wetness,skyCover:weather,travel,glare
 });
 const material=output.material;
 material.glslVersion=T.GLSL3;
 material.vertexShader='#define attribute in\n#define varying out\n'+material.vertexShader;
 material.fragmentShader=`
  #define varying in
  #define texture2D texture
  layout(location=0) out highp vec4 sceneColour;
  #define gl_FragColor sceneColour
  `+material.fragmentShader
  .replace('void main()',`
   uniform mat4 eyeClip,eyeInverse,eyeWorld;
   uniform highp sampler2D eyeDepth;
   uniform float detailTier,wetness,skyCover,travel;
   uniform vec3 glare;
   vec3 reconstruct(vec2 uv){
    float depth=texture2D(eyeDepth,uv).r;
    vec4 p=eyeInverse*vec4(uv*2.-1.,depth*2.-1.,1.);
    return p.xyz/p.w;
   }
   float sceneVisibility(vec3 p,vec3 n){
    // A rotated spiral, with finer spacing close to the contact. The falloff
    // rejects unrelated silhouettes across gaps in the depth buffer.
    float radius=mix(.21,1.8,smoothstep(1.,30.,-p.z));
    vec2 extent=min(vec2(.047),.5*radius*vec2(eyeClip[0][0],eyeClip[1][1])/max(.06,-p.z));
    float occluded=0.;
    vec2 axis=vec2(.794,.608);
    const int taps=${high?16:10};
    for(int i=0;i<taps;i++){
     float f=(float(i)+.8)/float(taps);
     vec2 uv=vUv+axis*(.05+.95*f*f)*extent;
     vec3 delta=reconstruct(uv)-p;
     float sq=dot(delta,delta);
     float projected=dot(n,delta)*inversesqrt(sq+.00001);
     float attenuation=max(0.,1.-sq/(radius*radius));
     occluded+=max(0.,projected-.11)*attenuation;
     axis=mat2(-.73737,.67549,-.67549,-.73737)*axis;
    }
    return 1.-min(.49,occluded*(2.14/float(taps)))*(1.-smoothstep(35.,110.,-p.z));
   }
   vec3 roadReflection(vec3 colour,vec3 p,vec3 n){
    // Short screen-space rays add moving cars and illuminated signs to the
    // wet film. Misses keep the probe and the high-quality projected puddle.
    vec3 worldNormal=mat3(eyeWorld)*n;
    float facing=clamp(dot(normalize(-p),n),0.,1.);
    float ground=smoothstep(.82,.985,worldNormal.y)*smoothstep(.20,.66,-(mat3(eyeWorld)*p).y);
    ground*=smoothstep(1.3,3.8,-p.z)*(1.-smoothstep(30.,80.,-p.z));
    if(ground<.04||facing>.88)return colour;
    vec3 ray=reflect(normalize(p),n);
    vec4 end=eyeClip*vec4(p+ray*min(52.,-p.z*3.4),1.);
    if(end.w<.25)return colour;
    vec2 offset=(.5+.5*end.xy/end.w)-vUv;
    if(dot(offset,offset)<.000006)return colour;
    float prev=0.,confidence=0.;
    vec2 sampleUV=vUv;
    for(int i=1;i<=15;i++){
     float t=float(i)/15.;
     float f=t*(.44+.56*t);
     vec2 uv=vUv+offset*f;
     if(min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y))<.002)break;
     float rayDepth=1./mix(1./-p.z,1./end.w,f);
     float separation=rayDepth+reconstruct(uv).z;
     if(separation>.028){
      float lo=prev,hi=f;
      for(int j=0;j<3;j++){
       float mid=(lo+hi)*.5;
       float z=1./mix(1./-p.z,1./end.w,mid);
       if(z+reconstruct(vUv+offset*mid).z>0.)hi=mid;else lo=mid;
      }
      sampleUV=vUv+hi*offset;
      vec2 pad=min(sampleUV,1.-sampleUV);
      confidence=smoothstep(.0,.045,min(pad.x,pad.y))*smoothstep(.008,.055,hi);
      float thickness=1./mix(1./-p.z,1./end.w,hi)+reconstruct(sampleUV).z;
      confidence*=1.-smoothstep(.35,2.35,thickness);
      break;
     }
     prev=f;
    }
    if(confidence<=0.)return colour;
    vec3 surface=(eyeWorld*vec4(p,1.)).xyz;
    vec2 jitter=sin(surface.xz*vec2(148.,87.)+surface.zx*vec2(31.,63.));
    vec2 uv=sampleUV+jitter*vec2(.00093,.00232);
    vec3 image=texture2D(tDiffuse,uv).rgb*.5+
     (texture2D(tDiffuse,uv+vec2(.001,.003)).rgb+texture2D(tDiffuse,uv-vec2(.001,.003)).rgb)*.25;
    float fresnel=.14+.86*pow(1.-facing,2.2);
    float weight=ground*confidence*fresnel*(${track.night?'.155':'.0'}+wetness*${high?'.40':'.60'});
    return mix(colour,min(image,vec3(3.5)),clamp(weight,0.,.72));
   }
   ${track.night?'':`
   uniform sampler2D clouds;
   uniform vec3 sunDirection;
   uniform float wind;
   vec3 daylight(vec3 colour,vec3 p){
    vec3 world=(eyeWorld*vec4(p,1.)).xyz;
    vec2 st=world.xz-world.y*sunDirection.xz/sunDirection.y;
    st=(st+vec2(3.8,-1.95)*wind)/11520.;
    mat2 rotate=mat2(.8,.6,-.6,.8);
    float field=.54*texture2D(clouds,st).r+.31*texture2D(clouds,rotate*st*2.52).r+
      .15*texture2D(clouds,st*5.02).r;
    float shadeMask=smoothstep(.46,.71,field);
    float strength=${track.id==='silverstone'?'.365':track.id==='monza'?'.185':'.282'};
    float softShadow=strength*shadeMask*(1.-skyCover)*(1.-smoothstep(400.,1150.,-p.z));
    colour*=1.-vec3(1.,.891,.685)*softShadow;
    ${track.id==='spa-francorchamps'?`
    // Valley fog catches the skylight below the tree line. Integrate the
    // camera and target heights so it also reads from the ridge and heli.
    float valley=1.-smoothstep(-32.,32.,mix(world.y,eyeWorld[3].y,.32));
    float veil=smoothstep(86.,620.,-p.z)*valley*(.122+.165*field);
    colour=mix(colour,vec3(.405,.512,.595),veil*(1.-.65*skyCover));`:''}
    return colour;
   }`}
   vec3 photograph(vec3 colour){
    vec3 p=reconstruct(vUv);
    vec3 dx=dFdx(p),dy=dFdy(p);
    vec3 n=normalize(cross(dx,dy)+vec3(0.,0.,1.e-11));
    float discontinuity=max(abs(dx.z),abs(dy.z))/max(.01,-p.z);
    if(detailTier>=0.&&detailTier<2.5&&-p.z<110.&&discontinuity<.10){
     colour*=sceneVisibility(p,n);
     if(wetness>${track.night?'-.5':'.07'})colour=roadReflection(colour,p,n);
    }
    if(travel>0.&&-p.z>4.){
     // Short, speed-dependent exposure at the edges of a moving lens.
     vec2 delta=vUv-vec2(.5,.54);
     float peripheral=smoothstep(.16,.53,length(delta));
     float keep=clearance(protectedCars[0])*clearance(protectedCars[1]);
     vec2 smear=delta*min(.021,travel/max(1.,-p.z))*peripheral*keep;
     if(dot(smear,smear)>.0000004){
      vec3 taps=texture2D(tDiffuse,vUv-smear*.92).rgb+texture2D(tDiffuse,vUv+smear*.92).rgb+
       texture2D(tDiffuse,vUv-smear*.43).rgb+texture2D(tDiffuse,vUv+smear*.43).rgb;
      colour=mix(colour,.25*taps,.63*peripheral*keep);
     }
    }
    ${track.night?'':'if(detailTier>=0.&&detailTier<2.5&&-p.z<1200.)colour=daylight(colour,p);'}
    if(glare.z>0.){
     // A bright disk vanishes behind grandstands and bridge decks.
     vec2 sunUV=glare.xy;
     float source=step(.999961,texture2D(eyeDepth,sunUV).r);
     source+=step(.999961,texture2D(eyeDepth,sunUV+vec2(.003,.003)).r);
     source+=step(.999961,texture2D(eyeDepth,sunUV-vec2(.003,.003)).r);
     vec2 delta=(vUv-sunUV)*vec2(eyeClip[1][1]/eyeClip[0][0],1.);
     float r=length(delta);
     float veil=.038*exp(-r*2.34)+.16*exp(-r*11.)+.065*exp(-abs(delta.y)*132.-abs(delta.x)*4.);
     colour+=glare.z*source*.333*vec3(1.,.686,.328)*veil*(1.-skyCover);
    }
    return colour;
   }
   void main()`)
  .replace('// tone mapping','gl_FragColor.rgb=photograph(gl_FragColor.rgb);\n// tone mapping')
  .replace('// color space',`if(detailTier>=0.){
    vec3 c=gl_FragColor.rgb;
    float luma=dot(c,vec3(.2126,.7152,.0722));
    float low=1.-smoothstep(.018,.29,luma);
    float high=smoothstep(.39,.94,luma);
    c=mix(vec3(luma),c,${track.night?'1.115':'1.035'}-.05*skyCover);
    c*=1.+vec3(-.044,.002,.066)*low+vec3(.019,.008,-.02)*high;
    c+=.048*c*(1.-c)*(2.*c-1.);
    gl_FragColor.rgb=clamp(c,0.,1.);
   }
   // color space`);
 return (tier:number,water=0,rain=0,speed=0,time=0)=>{
  quality.value=tier;wetness.value=water;weather.value=rain;
  wind.value=time;
  travel.value=speed>32?Math.min(.168,(speed-32)*.00245):0;
  glare.value.z=0;
  if(track.night||tier<0||rain>.91)return;
  light.copy(sun).transformDirection(camera.matrixWorldInverse);
  if(light.z>=0)return;
  light.applyMatrix4(camera.projectionMatrix);
  const dx=1-Math.abs(light.x),dy=1-Math.abs(light.y);
  if(dx>0&&dy>0)glare.value.set(.5+.5*light.x,.5+.5*light.y,T.MathUtils.smoothstep(Math.min(dx,dy),0,.12));
 };
}
