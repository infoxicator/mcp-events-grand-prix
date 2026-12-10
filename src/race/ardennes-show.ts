import * as T from 'three';
import type {RenderRace} from './scene';
import type {Track} from './track';

/** Three live rain cells, a boar weather vane and the Belgian flag on one LED panel. */
export function createArdennesShow(){
 const label=document.createElement('canvas');label.width=1024;label.height=448;
 const ink=label.getContext('2d')!;
 ink.fillStyle='#102327';ink.fillRect(0,0,1024,67);ink.fillRect(0,389,1024,59);
 ink.fillStyle='#f3dfae';ink.font='bold 36px sans-serif';ink.fillText('ARDENNES   /   MÉTÉO',24,48);
 ink.textAlign='right';ink.font='bold 24px monospace';ink.fillText('RADAR   ●   LIVE',998,45);
 ink.textAlign='center';ink.font='bold 24px sans-serif';
 ['S1   EAU ROUGE','S2   POUHON','S3   BLANCHIMONT'].forEach((text,i)=>ink.fillText(text,(i+.5)*1024/3,428));
 const legend=new T.CanvasTexture(label);legend.colorSpace=T.SRGBColorSpace;
 const uniforms={legend:{value:legend},clock:{value:0},water:{value:new T.Vector3()},gaze:{value:0},finish:{value:0}};
 const material=new T.ShaderMaterial({uniforms,side:T.DoubleSide,toneMapped:false,
  vertexShader:'varying vec2 panel;void main(){panel=vec2(1.-uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`
   varying vec2 panel;uniform sampler2D legend;uniform vec3 water;uniform float clock,gaze,finish;
   float disc(vec2 p){float d=length(p);return 1.-smoothstep(1.-fwidth(d),1.+fwidth(d),d);}
   void main(){
    vec2 pixel=panel*vec2(190.,84.);
    float flag=panel.x+.045*sin(panel.y*7.+clock*1.8);
    vec3 col=flag<.333?vec3(.035,.041,.045):flag<.667?vec3(.88,.53,.013):vec3(.60,.025,.036);
    float lane=floor(min(.999,panel.x)*3.);
    float rain=lane<1.?water.x:lane<2.?water.y:water.z;
    vec2 radar=vec2(fract(panel.x*3.)-.5,panel.y-.5)*vec2(2.25,2.6);
    float r=length(radar);
    vec3 screen=vec3(.012,.065,.058);
    float ring=abs(fract(3.*r+.5)-.5);
    screen+=vec3(.02,.21,.14)*(1.-smoothstep(.025,.065,ring));
    float sweep=fract((atan(radar.y,radar.x)-clock*.94)/6.28318);
    screen+=vec3(.03,.16,.08)*exp(-sweep*12.);
    vec2 cell=radar+vec2(.14*sin(clock*.33+lane),.12*cos(clock*.48+lane));
    float cloud=disc(cell/(.13+.66*rain));
    screen=mix(screen,mix(vec3(.10,.55,.72),vec3(1.,.42,.025),rain),cloud*rain);
    col=mix(col,screen,(1.-smoothstep(.98,1.03,r)));
    // Compact boar silhouette on the lower brass rail. Its snout follows the cars.
    vec2 p=(panel-vec2(.48+.035*gaze,.22))*vec2(2.27,1.);
    p.x*=gaze<0.?-1.:1.;
    p.y+=.018*water.x*sin(clock*2.2);
    float boar=max(disc(p/vec2(.105,.065)),disc((p-vec2(.095,.001))/vec2(.059,.040)));
    boar=max(boar,disc((p-vec2(.074,.045))/vec2(.018,.034)));
    boar=max(boar,disc((p-vec2(.145,.018))/vec2(.016,.014)));
    float hoof=disc((vec2(abs(p.x),p.y)-vec2(.063,-.053))/vec2(.015,.037));
    col=mix(col,vec3(.20,.098,.037),max(boar,hoof));
    col=mix(col,vec3(1.,.85,.52),disc((p-vec2(.107,.015))/vec2(.007,.009)));
    vec4 lettering=texture2D(legend,panel);col=mix(col,lettering.rgb,lettering.a);
    float check=mod(floor(panel.x*16.)+floor(panel.y*7.),2.);
    col=mix(col,mix(vec3(.018),vec3(.93),check),finish);
    float radius=length(fract(pixel)-.5),aa=max(.01,fwidth(radius));
    float led=1.-smoothstep(.37-aa,.37+aa,radius);
    col*=mix(.45+.55*led,.78,smoothstep(.4,1.6,max(fwidth(pixel.x),fwidth(pixel.y))));
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
   }`});
 return {material,update(race:RenderRace,track:Track,seconds:number,finish:boolean,reduced:boolean){
  const wet=race.control?.sectorWetness;
  if(wet)uniforms.water.value.fromArray(wet);else uniforms.water.value.setScalar(race.control?.wetness??0);
  uniforms.clock.value=reduced?0:seconds;
  uniforms.finish.value=Number(finish);
  const gap=(d:number)=>track.wrap(d-889+track.LENGTH/2)-track.LENGTH/2;
  const a=gap(race.cars.a.distance),b=gap(race.cars.b.distance);
  uniforms.gaze.value=T.MathUtils.clamp((Math.abs(a)<Math.abs(b)?a:b)/85,-1,1);
 }};
}
