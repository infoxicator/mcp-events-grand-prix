import * as T from 'three';

// A cell covers eight track metres. The manifest bounds come from the same
// Blender stand footprints as the flags. Nearby vertices share a cached texel,
// including after distant instances are rebatched under a different parent.
function fanSectionMap(zones:readonly number[][]){
 const cell=8;
 const minX=Math.floor(Math.min(...zones.map(z=>z[1]))/cell)-1;
 const minZ=Math.floor(Math.min(...zones.map(z=>z[2]))/cell)-1;
 const width=Math.floor(Math.max(...zones.map(z=>z[3]))/cell)-minX+2;
 const height=Math.floor(Math.max(...zones.map(z=>z[4]))/cell)-minZ+2;
 const data=new Uint8Array(width*height);
 for(const [team,left,front,right,rear] of zones){
  const first=Math.floor(left/cell)-minX,last=Math.floor(right/cell)-minX+1;
  for(let z=Math.floor(front/cell)-minZ;z<=Math.floor(rear/cell)-minZ;z++){
   data.fill(team,z*width+first,z*width+last);
  }
 }
 const map=new T.DataTexture(data,width,height,T.RedFormat);
 map.needsUpdate=true;
 return {map,origin:new T.Vector2(minX,minZ),at(x:number,z:number){
  const col=T.MathUtils.clamp(Math.floor(x/cell)-minX,0,width-1),row=T.MathUtils.clamp(Math.floor(z/cell)-minZ,0,height-1);
  return data[row*width+col];
 }};
}

const fanLookup=`
 uniform sampler2D fanMap;
 uniform vec2 fanOrigin;
 int fanSection(vec2 seat){
  ivec2 cell=ivec2(floor(seat*.125)-fanOrigin);
  return int(texelFetch(fanMap,clamp(cell,ivec2(0),textureSize(fanMap,0)-1),0).r*255.+.5);
 }
`;

// Linear diffuse reflectances for dyed cotton, fleece and embroidered trim.
// The independent cap and jacket samples keep neighbouring fans out of uniform.
const fanFabric=`
 vec3 fanFabric(int team,float swatch,bool trim){
  vec3 carbon=vec3(.035,.040,.045),chalk=vec3(.63,.61,.55);
  if(team==1){ // McLaren
   if(trim)return swatch<.66?vec3(.65,.242,.045):carbon;
   return swatch<.70?vec3(.60,.198,.032):swatch<.86?vec3(.44,.136,.030):carbon;
  }
  if(team==2){ // Ferrari
   if(trim)return swatch<.30?vec3(.64,.42,.064):swatch<.79?vec3(.50,.026,.032):chalk;
   return swatch<.69?vec3(.46,.025,.033):swatch<.82?vec3(.255,.026,.046):
          swatch<.89?chalk:swatch<.97?carbon:vec3(.57,.37,.056);
  }
  if(team==3){ // Mercedes
   if(trim)return swatch<.79?vec3(.034,.32,.28):vec3(.33,.37,.37);
   return swatch<.50?carbon:swatch<.68?vec3(.068,.081,.087):
          swatch<.89?vec3(.031,.28,.25):vec3(.28,.31,.31);
  }
  if(team==4){ // Red Bull
   if(trim)return swatch<.55?vec3(.40,.036,.051):swatch<.79?vec3(.52,.28,.052):vec3(.038,.062,.112);
   return swatch<.67?vec3(.029,.049,.097):swatch<.92?vec3(.056,.085,.15):vec3(.27,.036,.052);
  }
  if(team==5){ // Aston Martin
   if(trim)return swatch<.52?vec3(.36,.43,.076):vec3(.036,.16,.093);
   return swatch<.71?vec3(.031,.13,.076):swatch<.90?vec3(.054,.205,.135):carbon;
  }
  if(team==6){ // Williams
   if(trim)return swatch<.72?vec3(.066,.24,.46):chalk;
   return swatch<.61?vec3(.034,.085,.19):swatch<.89?vec3(.055,.185,.37):vec3(.16,.29,.41);
  }
  return swatch<.16?carbon:swatch<.31?vec3(.058,.080,.112):swatch<.46?vec3(.13,.16,.19):
         swatch<.58?vec3(.137,.139,.089):swatch<.74?vec3(.22,.205,.183):
         swatch<.86?vec3(.28,.202,.149):vec3(.51,.49,.445);
 }
`;

/** Skin the Blender instances in the vertex shader. All parts of a seated
 * person have the same instance origin, so skin, clothes and cap share a pose. */
export function tracksideMotion(night:boolean,circuit:string,zones:readonly number[][]){
 const sections=zones.length?fanSectionMap(zones):null;
 const clock={value:0},carA={value:new T.Vector2()},carB={value:new T.Vector2()};
 const green={value:new T.Vector2()},finish={value:0},flag={value:new T.Color()},waveFlag={value:0},safetyBoard={value:0};
 function bind(material:T.MeshStandardMaterial){
  const name=material.name,seated=name==='PitWallEngineer'||name.startsWith('Spectator')||name.startsWith('Seated');
  const marshal=name==='MarshalUniform'||name==='FinishUniform';
  if(['SafetyBoard','GrandstandFlag'].includes(name)){
   material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{actorTime:clock,safetyBoard});
    if(sections&&name==='GrandstandFlag'){
     Object.assign(shader.uniforms,{fanMap:{value:sections.map},fanOrigin:{value:sections.origin}});
     shader.vertexShader=fanLookup+shader.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
      #if defined(USE_INSTANCING) && defined(USE_MAP)
       vec2 seat=(modelMatrix*instanceMatrix[3]).xz;
       int team=fanSection(seat);
       if(team==0)team=1+int(fract(dot(floor(seat),vec2(.7549,.5698)))*6.);
       // White cloth and the grey metal pole share this instanced mesh.
       vMapUv=color.r>.84
        ?vec2((848.+uv.x*172.)/1024.,(512.+float(team)*64.+2.+uv.y*60.)/1024.)
        :vec2(.5,.97);
      #endif`);
    }
    shader.vertexShader='uniform float actorTime,safetyBoard;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
     #ifdef USE_INSTANCING
      vec3 origin=(modelMatrix*instanceMatrix[3]).xyz;
      ${name==='GrandstandFlag'?'transformed.z+=uv.x*.12*sin(actorTime*4.9+origin.x+uv.x*6.);':'transformed*=safetyBoard;'}
     #endif`);
   };
   material.customProgramCacheKey=()=>'track-prop-'+name+(sections?'-day':'');return;
  }
  if(!seated&&!name.endsWith('Uniform'))return;
  if(material.userData.articulated)return;
  if(seated&&name!=='PitWallEngineer'){material.roughness=1;material.metalness=0;}
  material.userData.articulated=true;
  material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,{actorTime:clock,actorCarA:carA,actorCarB:carB,greenLaps:green,finishSignal:finish,marshalFlag:flag,waveFlag});
   if(seated&&name!=='PitWallEngineer'){
    if(sections)Object.assign(shader.uniforms,{fanMap:{value:sections.map},fanOrigin:{value:sections.origin}});
    const textiles='varying vec4 textile; varying vec3 underShirt;\n';
    shader.vertexShader='#ifdef PACKED_FAN\nattribute vec4 fanData;\n#endif\n'+shader.vertexShader;
    shader.vertexShader=(sections?fanLookup:'')+fanFabric+textiles+shader.vertexShader;
    shader.fragmentShader=textiles+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
     // Portrait coordinates before the four-way atlas offset. Fade the
     // frames out once the eye sockets become smaller than a pixel.
     if(textile.w<-.5 && vViewPosition.z<18.){
      vec2 eye=vec2(abs(textile.x-.5),textile.y-.405);
      float lens=length(vec2((eye.x-.15)*7.5,eye.y*11.));
      float rim=1.-smoothstep(.89,1.12,lens);
      float bridge=(1.-smoothstep(.012,.027,abs(eye.y+.024)))*(1.-smoothstep(.28,.31,eye.x));
      vec3 glass=mix(vec3(.006,.009,.012),vec3(.075,.103,.124),smoothstep(.015,.077,-eye.y));
      diffuseColor.rgb=mix(diffuseColor.rgb,glass,max(rim,bridge)*(1.-smoothstep(9.,18.,vViewPosition.z)));
     }
     if(textile.w>.5 && vViewPosition.z<45.){
      vec2 cloth=vec2(textile.x+.57*textile.z,textile.y);
      vec2 footprint=fwidth(cloth);
      float resolve=1.-smoothstep(.004,.016,max(footprint.x,footprint.y));
      float warp=sin(dot(cloth,vec2(870.,290.)))*sin(cloth.y*730.);
      float fold=sin(cloth.y*64.+3.*sin(cloth.x*21.+textile.z*6.));
      if(textile.w>1.5 && textile.w<2.5 && textile.z>.05){
       float opening=.029+.045*smoothstep(.04,.40,textile.y);
       float panel=smoothstep(opening-footprint.x,opening+footprint.x,abs(textile.x));
       float zip=1.-smoothstep(.002,.006+footprint.x,abs(abs(textile.x)-opening));
       diffuseColor.rgb*=mix(underShirt,vec3(1.),panel);
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.19,.18,.16),.64*zip);
      }
      if(textile.w>2.5 && textile.z>.045){
       float seam=textile.w<3.5?textile.y-.32+.53*abs(textile.x):textile.y-.23;
       float piping=1.-smoothstep(.007,.012+footprint.y,abs(seam));
       diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.39,.38,.35),.63*piping);
      }
      diffuseColor.rgb*=1.+.045*warp*resolve+.058*fold*(1.-smoothstep(.018,.056,footprint.y));
     }`).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      if(textile.w>1.5 && textile.w<2.5)roughnessFactor*=.81;`);
   }
   if(night&&seated&&name!=='PitWallEngineer'){
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
     reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.16,.155,.15);`);
   }
   const deform=seated?`
    float torso=smoothstep(.19,.55,p.y);
    float pass=min(distance(origin.xz,actorCarA),distance(origin.xz,actorCarB));
    float reaction=fract(seed*23.17);
    float cheer=max(finishSignal,(1.-smoothstep(15.,90.,pass))*(.5+.5*sin(pass*.09-actorTime*4.+reaction*3.6)));
    cheer*=.28+.72*reaction;
    ${name==='PitWallEngineer'?'':`float rise=nearby*(.059*cheer+.035*finishSignal-.031*seed);
    float posture=nearby*((seed-.5)*.16-.073*cheer);
    p.y+=torso*rise;p.z+=torso*posture;
    p.x*=1.+torso*nearby*(fract(11.3*seed)-.5)*.18;`}
    yawPart(p,n,vec3(0.,.52,.018),nod*.31*torso);
    if(uv.y>.5){
     float neck=(p.y>1.2?1.39:.59)${name==='PitWallEngineer'?'':'+rise'};
     float neckZ=.028${name==='PitWallEngineer'?'':'+posture'};
     yawPart(p,n,vec3(0.,neck,neckZ),headTurn+nearby*(seed-.5)*.49);
     mat2 pitch=turn2(nearby*(fract(seed*7.31)-.5)*.26);
     p.yz=vec2(neck,neckZ)+pitch*(p.yz-vec2(neck,neckZ));n.yz=pitch*n.yz;
    }
    lean(p,n,vec3(0.,.20,0.),nod*torso);
   `:`
    float group=floor(uv.x*3.+.5);
    if(group>1.5){
     float signal=${name==='FinishUniform'?'finishSignal':`max(greenLaps.x*(1.-smoothstep(65.,180.,distance(origin.xz,actorCarA))),greenLaps.y*(1.-smoothstep(65.,180.,distance(origin.xz,actorCarB))))`};
     float swing=${marshal?'mix(-1.14+.025*sin(slow),-.26+.67*sin(wave),signal)':'(.060*sin(slow*.87)+.047*sin(.46*slow+seed*9.))*nearby'};
     if(group>2.5){
      float fly=uv.y,phase=wave*1.62-6.3*fly;
      p.y+=fly*(.045+.14*signal)*sin(phase);
      p.z+=fly*(.045+.13*signal)*cos(phase+.4);
      n=normalize(n+vec3(0.,.28*sin(phase),.22*cos(phase))*fly);
     }
     lean(p,n,vec3(.183,1.39,0.),swing);
    }
    ${name==='GarageUniform'?'headTurn*=.30;':''}
    if(group>.5&&group<1.5)yawPart(p,n,vec3(0.,1.46,.01),headTurn);
    float torso=smoothstep(.77,1.40,p.y);
    lean(p,n,vec3(0.,.87,0.),nod*.72*torso);
    p.z+=torso*.011*sin(slow)${name==='GarageUniform'?'*nearby':''};
   `;
   shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
    uniform float actorTime,finishSignal;uniform vec2 actorCarA,actorCarB,greenLaps;
    mat2 turn2(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
    void lean(inout vec3 p,inout vec3 n,vec3 pivot,float a){mat2 m=turn2(a);p.xy=pivot.xy+m*(p.xy-pivot.xy);n.xy=m*n.xy;}
    void yawPart(inout vec3 p,inout vec3 n,vec3 pivot,float a){mat2 m=turn2(a);p.xz=pivot.xz+m*(p.xz-pivot.xz);n.xz=m*n.xz;}
    void tracksidePose(inout vec3 p,inout vec3 n){
     #ifdef USE_INSTANCING
      ${sections&&seated&&name!=='PitWallEngineer'?`// Below the torso pivot these vertices have zero lean, cheer and head weight.
      if(p.y<=.19 && uv.y==0.)return;`:''}
      vec3 origin=(modelMatrix*instanceMatrix[3]).xyz;
      float nearby=1.-smoothstep(110.,175.,distance(origin,cameraPosition));
      ${seated||name==='GarageUniform'?'if(nearby<=0.)return;':''}
      float seed=fract(sin(dot(origin.xz,vec2(.327,1.732)))*1735.2);
      ${seated&&name!=='PitWallEngineer'?`if(uv.y>.5){
       float jaw=p.y>(1.2)?1.39:.59;
       p.x*=.88+.23*seed;
       p.y=jaw+(p.y-jaw)*(.90+.20*fract(seed*7.9));
      }`:''}
      float slow=actorTime*(1.03+.43*seed)+seed*48.;
      float wave=actorTime*(5.3+seed*.64)+seed*16.;
      float nod=(.041*sin(slow)+.025*sin(.47*slow+seed*14.))*nearby;
      float headTurn=(.21*sin(slow*.67+seed*23.)+.086*sin(slow*1.23))*nearby;
      ${deform}
     #endif
    }`).replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
     vec3 actorPosition=position;tracksidePose(actorPosition,objectNormal);`)
    .replace('#include <begin_vertex>','vec3 transformed=actorPosition;');
   if(marshal&&name!=='FinishUniform'){
    shader.vertexShader='uniform vec3 marshalFlag;uniform float waveFlag;\n'+shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
    #ifdef USE_COLOR
    if(uv.x>.86){vColor.rgb=marshalFlag;}
    #endif`).replace('float swing=mix','signal=max(signal,waveFlag);float swing=mix');
   }
   if(night&&(marshal||name==='PitCrewUniform')){
    shader.vertexShader='varying float reflectiveTape;\n'+shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
     reflectiveTape=0.;
     #ifdef USE_COLOR
      if(color.g>color.r && color.g>.52 && position.y<1.29)reflectiveTape=1.;
     #endif`);
    shader.fragmentShader='varying float reflectiveTape;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
     #if NUM_SPOT_LIGHTS > 0
      if(reflectiveTape>.01){
       vec3 eye=normalize(vViewPosition);
       float retro=0.;
       for(int i=0;i<NUM_SPOT_LIGHTS;i++){
        vec3 lightDir=normalize(spotLights[i].position+vViewPosition);
        retro=max(retro,pow(max(0.,dot(eye,lightDir)),16.));
       }
       reflectedLight.directDiffuse*=1.+reflectiveTape*retro*2.8;
      }
     #endif`);
   }
   if(name==='GarageUniform'||name==='PitWallEngineer')shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
    #if defined(USE_INSTANCING_COLOR) && defined(USE_COLOR)
     if(${name==='PitWallEngineer'?'uv.x>.1':'uv.y<.5'})vColor.rgb=color.rgb;
    #endif`);
   if(seated&&name!=='PitWallEngineer')shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`#include <color_vertex>
    textile=vec4(0.);underShirt=vec3(1.);
    #if defined(USE_INSTANCING) && defined(USE_COLOR)
     vec2 seat=(modelMatrix*instanceMatrix[3]).xz;
     // Hash the seat once. Two 16-bit samples separate attendance and fabric.
     #ifdef PACKED_FAN
     float hue=fanData.x,tone=fanData.y;
     #else
     ivec2 seatKey=ivec2(floor(seat*16.+.5));
     uint seed=uint(seatKey.x)*1597334677u ^ uint(seatKey.y)*3812015801u ^ 97809u;
     seed=(seed^(seed>>16u))*2246822519u;
     seed^=seed>>13u;
     float hue=float(seed&65535u)/65536.;
     float tone=float(seed>>16u)/65536.;
     #endif
     float region=floor(uv.x*5.+.5);
     float style=fract(tone*73.91+hue*19.37);
     if(region>5.5){
      region=style>=.275 && style<.54?0.:1.;
      #ifdef USE_MAP
       if(region<.5)vMapUv=vec2(.95,.98);
      #endif
     }
     textile=vec4(position,float(region<.5 || region>3.5));
     textile.y=position.y-(position.y>.9?.96:.16);
     if(region<.5||region>4.5){
      #ifdef PACKED_FAN
      int team=int(fanData.z);
      #else
      int team=${sections?'fanSection(seat)':'0'};
      #endif
      const float support[7]=float[7](${circuit==='monza'?'.56,.62,.70,.62,.60,.65,.60':'.52,.68,.68,.68,.65,.65,.60'});
      #ifdef PACKED_FAN
      float share=support[team]+fract(fanData.z)-.5;
      #else
      float pocket=.5+.5*sin(seat.x*.36+sin(seat.y*.49))*cos(seat.y*.24);
      float share=support[team]+.30*(pocket-.5);
      #endif
      float identity=fract(tone*13.47+hue*3.13);
      if(hue>=share)team=${circuit==='monza'?'(team!=0 && team!=2 && hue<share+.045)?2:0':'0'};
      else if(team==0){
       team=${circuit==='monza'?'identity<.57?2:identity<.75?1:identity<.89?3:4':
         'identity<.27?1:identity<.51?2:identity<.70?3:identity<.87?4:identity<.96?5:6'};
      }
      // Independent draws for garment, teammate and neutral fabric.
      // Terrace guests are authored with slightly shallower jackets than stand fans.
      #ifdef PACKED_FAN
      bool hospitality=fanData.w<0.;
      #else
      bool hospitality=length(instanceMatrix[2].xyz)<.98*length(instanceMatrix[1].xyz);
      #endif
      if(hospitality)team=0;
      bool numbered=team!=0 && style<.155;
      bool shell=style>=.275 && style<.54;
      bool casual=team==0 || style>=.68;
      #ifdef USE_MAP
       if(vMapUv.y>512./544. && vMapUv.x<56./512.){
        int badge=numbered?team*2-(tone<.5?1:0):0;
        vMapUv.x=mod(vMapUv.x,28./512.)+float(badge)*(28./512.);
       }
      #endif
      bool trim=region>4.5;
      float swatch=fract(tone*7.31+hue*4.79);
      vec3 dye=fanFabric(casual?0:team,swatch,trim);
      if(hospitality)dye=swatch<.33?vec3(.075,.104,.15):swatch<.65?vec3(.55,.50,.40):vec3(.73,.79,.80);
      if(shell&&!casual&&!trim){
       vec3 jacket=mix(vec3(.021,.026,.032),vec3(.055,.067,.088),swatch);
       underShirt=clamp(dye/jacket,vec3(.32),vec3(14.));dye=jacket;
       textile.w=2.;
      }else if(!casual&&!trim&&style>=.54)textile.w=style<.61?3.:4.;
      float luminance=dot(dye,vec3(.2126,.7152,.0722));
      float seatShade=mix(.53,1.,smoothstep(.02,.51,position.y));
      if(!trim){
       float collar=smoothstep(.31,.41,textile.y)*(1.-smoothstep(.04,.13,abs(position.x)));
       seatShade*=1.-.48*collar;
      }
      vColor.rgb*=mix(dye,vec3(luminance),.12)*seatShade*(.69+.51*fract(hue*41.23+tone*7.13));
     }
     if(region>.5&&region<1.5){
      #ifdef USE_MAP
       float portrait=floor(tone*4.);
       if(uv.y>.5 && style<${night?'.0':'.24'})textile=vec4(vMapUv*vec2(2.,544./256.),0.,-1.);
       vMapUv+=vec2(.5*mod(portrait,2.),(256./544.)*floor(portrait*.5));
      #endif
      vColor.rgb*=${night?'mix(vec3(.84,.79,.75),vec3(1.16,1.11,1.05),tone)':'mix(vec3(.72,.60,.50),vec3(.97,.91,.85),fract(tone*5.61+hue))'};
     }
     else if(region>1.5&&region<2.5)vColor.rgb*=${night?'mix(vec3(.22,.18,.16),vec3(2.7,2.3,1.85),hue)':'mix(vec3(.14,.16,.17),vec3(1.18,1.02,.85),hue*hue)'};
     else if(region>3.5&&region<4.5){
      vec3 twill=tone<.51?vec3(.091,.146,.207):tone<.81?vec3(.113,.119,.122):vec3(.33,.282,.187);
      vColor.rgb*=twill*(.76+.49*hue);
     }
     // Blender encodes row depth in torso depth / height. Rigid spatial
     // batching preserves both matrix column lengths and all twelve poses.
     #ifdef PACKED_FAN
     float canopy=max(0.,fanData.w);
     #else
     float canopy=clamp((length(instanceMatrix[2].xyz)/length(instanceMatrix[1].xyz)-1.)/.075,0.,1.);
     #endif
     float rowLight=smoothstep(0.,1.,canopy);
     float headLight=smoothstep(.22,.66,position.y);
     vColor.rgb*=mix(vec3(1.),${night?'vec3(.78,.84,.96)':'vec3(.53,.59,.68)'},rowLight);
     vColor.rgb*=mix(.72,1.12,headLight);
     if(region>2.5&&region<3.5&&tone>.95){float flash=smoothstep(.996,.999,sin(actorTime*1.71+tone*85.));vColor.rgb+=vec3(2.8)*flash;}
    #endif`);
  };
  material.customProgramCacheKey=()=>'trackside-'+(marshal||name==='PitWallEngineer'||name==='GarageUniform'||name==='PitCrewUniform'?name:seated?name+'-'+circuit:'crew');
 }
 // These inputs depend only on the fixed seat, never on the camera or race.
 // Calculate them once while packing the batch, alongside its instance matrix.
 function packFan(matrix:T.Matrix4,out:Float32Array,offset:number){
  const m=matrix.elements,x=Math.fround(m[12]),z=Math.fround(m[14]);
  let seed=Math.imul(Math.floor(x*16+.5),1597334677)^Math.imul(Math.floor(z*16+.5),3812015801)^97809;
  seed=Math.imul(seed^(seed>>>16),2246822519);seed^=seed>>>13;
  out[offset]=(seed&65535)/65536;out[offset+1]=(seed>>>16)/65536;
  const section=sections?.at(x,z)??0;
  out[offset+2]=section+.5+.15*Math.sin(x*.36+Math.sin(z*.49))*Math.cos(z*.24);
  const scale=Math.hypot(m[8],m[9],m[10])/Math.hypot(m[4],m[5],m[6]);
  out[offset+3]=scale<.98?-1:T.MathUtils.clamp((scale-1)/.075,0,1);
 }
 return {bind,packFan,dispose:()=>sections?.map.dispose(),update(time:number,a:T.Vector3,b:T.Vector3,openingA:boolean,openingB:boolean,finished:boolean,signal:string){
  clock.value=time;carA.value.set(a.x,a.z);carB.value.set(b.x,b.z);
  green.value.set(+openingA,+openingB);finish.value=+finished;waveFlag.value=Number(signal!=='GREEN');safetyBoard.value=Number(signal==='SC'||signal==='VSC');
  flag.value.setHex(signal==='GREEN'?0x18bd55:signal==='BLUE'?0x347bff:signal==='RED'?0xfe3324:signal==='WHITE'?0xffffff:0xffd02b);
 }};
}
