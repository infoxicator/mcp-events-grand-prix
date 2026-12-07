import {unbranded} from './branding';
import * as T from 'three';
import type {Track} from './track';
import type {RenderRace} from './scene';

const titles=[unbranded?'BRITISH GP':'BRITISH GRAND PRIX','WINSTON','MIND THE GAP','BOX THIS LAP','TYPICAL BRITISH SUMMER','CHEQUERED FLAG'];
const captions=['MCP GP    /    SILVERSTONE','THE WING    /    TRACK WATCH',unbranded?'PIT STRAIGHT    /    CLOSE RACING':'HAMILTON STRAIGHT    /    CLOSE RACING','KEEP CALM    /    PIT WALL','SILVERSTONE    /    WEATHER WATCH',unbranded?'BRITISH GP    /    FINISH':'BRITISH GRAND PRIX    /    FINISH'];

// Letterpress-style artwork drawn once. Each panel retains a transparent ground
// so folds, steam and the moving LED illumination pass behind the ink.
function artwork(){
 const canvas=document.createElement('canvas');
 const w=1024,h=320;canvas.width=w;canvas.height=h*titles.length;
 const c=canvas.getContext('2d')!;
 const ink='#18253a',cream='#fff1cf',tan='#d39a63';
 const path=(d:string,color:string|CanvasGradient,outline=0)=>{
  const p=new Path2D(d);c.fillStyle=color;c.fill(p);
  if(outline){c.lineWidth=outline;c.lineJoin='round';c.strokeStyle=ink;c.stroke(p);}
 };
 function oval(x:number,y:number,rx:number,ry:number,color:string){
  c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill();
 }
 function dog(){
  // Rose ears, wrinkled brows, short muzzle, hanging flews and a bowler.
  path('M -89 -44 Q -143 -125 -163 -69 Q -159 -35 -113 -10 L -96 18 L 98 16 Q 162 -23 151 -73 Q 137 -105 88 -50 Z',tan,6);
  path('M -137 -69 Q -115 -71 -104 -41 L -125 -53 Z M 137 -67 Q 115 -72 100 -37 L 126 -53 Z','#ad6860');
  const fur=c.createRadialGradient(-34,-45,6,12,15,122);
  fur.addColorStop(0,'#ffe0a9');fur.addColorStop(.49,'#db9b61');fur.addColorStop(.84,'#b7774c');fur.addColorStop(1,'#894d35');
  path('M -106 -14 Q -111 -93 -28 -93 Q 2 -102 25 -93 Q 102 -94 109 -22 Q 141 21 99 63 Q 82 108 20 103 Q -45 119 -93 70 Q -121 59 -119 28 Z',fur,6);
  path('M -32 -85 Q -6 -99 11 -88 Q -11 -56 18 -24 L 44 32 L -46 39 Q -27 5 -16 -22 Q -4 -43 -32 -85',cream);
  path('M -99 19 Q -84 -9 -30 -4 Q -2 0 1 11 Q 24 -4 60 -1 Q 109 2 103 47 Q 99 74 70 76 Q 48 91 24 68 L 0 75 Q -22 87 -49 74 Q -96 89 -104 49 Z',cream,5);
  path('M -53 68 Q -8 88 45 67 Q 31 98 -6 99 Q -33 100 -53 68 Z',ink);
  path('M 0 84 Q 14 83 23 79 Q 19 100 2 95 Z','#eb8384');
  path('M -31 9 Q -27 -6 2 -4 Q 33 -5 34 9 Q 31 21 4 31 Q -24 26 -31 9 Z',ink);
  oval(-14,9,7,4,'#687078');oval(17,9,7,4,'#687078');
  for(const sign of [-1,1]){
   for(let j=0;j<5;j++)oval(sign*(27+10*(j%3)),34+8*Math.floor(j/3),2.8,2.4,'#8e7764');
   c.save();c.scale(sign,1);
   path('M 81 -20 Q 64 -5 38 -11 Q 59 0 77 -9 Z M 79 55 Q 64 71 48 65 Q 66 79 80 64 Z','#c79769');
   c.restore();
  }
  path('M -87 77 Q -4 122 90 74 L 81 95 Q 0 135 -79 98 Z','#233b68',3);
  path('M -65 91 L -52 95 L -36 113 L -51 109 Z M -46 98 L -35 99 L -64 105 L -73 100 Z M 32 102 L 60 87 L 65 89 L 44 107 Z',cream);
  path('M -81 89 Q 5 127 83 87 L 82 92 Q 7 132 -79 95 Z','#cc3045');
  path('M -68 -86 Q -61 -153 0 -151 Q 58 -149 64 -85 Z',ink,3);
  path('M -49 -110 Q -39 -144 -11 -144 Q 2 -144 12 -139 Q -23 -137 -39 -106 Z','#47556a');
  path('M -64 -97 Q -3 -77 63 -99 L 67 -85 Q 0 -61 -68 -84 Z','#53606c');
  path('M -93 -95 Q -83 -102 -63 -88 Q 3 -65 69 -90 Q 102 -110 94 -91 Q 72 -62 5 -64 Q -62 -63 -93 -86 Z',ink);
 }
 titles.forEach((title,i)=>{
  c.save();c.translate(0,i*h);
  const hasDog=i===1||i===4;
  if(hasDog){
   c.save();c.translate(255,184);c.scale(1.04,1.04);dog();c.restore();
   if(i===4){
    path('M 91 75 Q 138 -12 250 6 Q 358 -11 420 76 Q 380 53 342 76 Q 297 50 258 77 Q 207 52 173 78 Q 127 55 91 75 Z','#263f77',4);
    path('M 227 11 L 252 6 L 279 9 L 287 67 Q 274 65 258 77 L 242 69 Z M 126 43 L 142 28 L 243 54 L 238 66 Z M 370 31 L 385 43 L 290 65 L 279 54 Z',cream);
    path('M 247 8 L 263 8 L 273 68 L 258 77 Z M 133 37 L 140 31 L 237 54 L 236 59 Z M 378 36 L 384 41 L 294 58 Z','#ce3546');
   }
  }
  if(i===2&&!unbranded){
   c.lineWidth=32;c.strokeStyle='#ee344b';c.beginPath();c.arc(231,157,78,0,Math.PI*2);c.stroke();
   c.fillStyle='#23467c';c.fillRect(110,137,242,44);c.fillStyle=cream;c.font='bold 27px Arial';c.textAlign='center';c.fillText('SILVERSTONE',231,168);
  }
  if(i===3){
   oval(234,235,93,11,'#bda67f');
   c.strokeStyle=cream;c.lineWidth=14;c.beginPath();c.ellipse(294,168,27,23,-.4,0,Math.PI*2);c.stroke();
   path('M 143 140 L 298 140 Q 288 233 235 233 L 212 233 Q 158 221 143 140 Z',cream);
   oval(220,141,77,11,'#d7c69f');oval(220,141,68,7,'#99512c');
  }
  const left=hasDog?431:i===2||i===3?379:78,space=982-left;
  c.textAlign='left';c.lineJoin='round';c.strokeStyle='#101e2e';
  function lettering(label:string,y:number,px:number,colour:string){
   c.font=`900 ${px}px Arial`;c.lineWidth=Math.max(4,px*.105);
   c.shadowColor='rgba(0,8,18,.85)';c.shadowBlur=5;c.shadowOffsetY=4;
   c.strokeText(label,left,y,space);c.shadowBlur=0;c.shadowOffsetY=0;
   c.fillStyle=colour;c.fillText(label,left,y,space);
  }
  lettering(captions[i],i===4?91:113,23,'#ffe4a3');
  if(i===4){lettering('TYPICAL BRITISH',172,78,cream);lettering('SUMMER',250,89,cream);}
  else lettering(title,220,hasDog?112:102,cream);
  c.restore();
 });
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;return map;
}

export function createBritishShow(centre:T.Vector3,bearing:number){
 const map=artwork();
 const uniforms={atlas:{value:map},seconds:{value:0},programme:{value:0},previous:{value:0},transition:{value:1},gaze:{value:0},wink:{value:0}};
 const material=new T.ShaderMaterial({uniforms,side:T.DoubleSide,toneMapped:false,
  vertexShader:'varying vec2 panel;void main(){panel=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`
   varying vec2 panel;uniform sampler2D atlas;uniform float programme,previous,transition,seconds,gaze,wink;
   float stripe(float d,float w){return 1.-smoothstep(w-fwidth(d),w+fwidth(d),abs(d));}
   vec3 flag(vec2 p){
    vec2 q=p-.5;float diag=q.y-sign(q.x*q.y)*q.x;
    vec3 c=mix(vec3(.014,.044,.18),vec3(.93,.89,.79),stripe(diag,.085));
    c=mix(c,vec3(.67,.012,.047),stripe(diag-.026*sign(q.x),.028));
    c=mix(c,vec3(.93,.89,.79),max(stripe(q.x,.084),stripe(q.y,.14)));
    return mix(c,vec3(.67,.012,.047),max(stripe(q.x,.046),stripe(q.y,.087)));
   }
   float disc(vec2 d,vec2 r){float v=length(d/r);return 1.-smoothstep(1.-fwidth(v),1.+fwidth(v),v);}
   vec3 show(float mode){
    vec2 p=panel;float t=seconds;vec2 wave=p+vec2(.006*sin(8.*p.y+t),.025*sin(p.x*10.-t*1.6));
    float fold=.86+.14*sin(14.*wave.x-t+.72*sin(6.*wave.y));
    vec3 bg=flag(wave)*fold;
    if(mode==1.||mode==3.){
     float lane=fract(wave.x*1.42+.32*wave.y-.056*t)-.5;
     bg=mix(vec3(.005,.070,.048),vec3(.020,.31,.15),smoothstep(-.4,.42,lane));
     bg=mix(bg,vec3(.92,.62,.16),max(stripe(lane+.12,.031),stripe(lane+.185,.008)));
     bg=mix(bg,vec3(.86,.91,.72),stripe(lane+.065,.010))*fold;
    }
    if(mode==4.){
     vec2 rain=vec2(p.x*54.+p.y*4.,p.y*4.+t*2.8);
     float streak=stripe(fract(rain.x)-.5,.034)*pow(fract(rain.y+sin(floor(rain.x)*7.)),4.);
     vec2 cell=fract(wave*vec2(8.,3.))-.5;
     float ripple=stripe(length(cell*vec2(.7,2.2))-fract(t*.65+p.x)*.65,.019);
     bg=mix(bg*.72,vec3(.67,.87,1.),.7*streak+.20*ripple);
    }
    if(mode==5.){
     float check=mod(floor(wave.x*18.)+floor(wave.y*6.),2.);
     bg=mix(vec3(.014,.023,.033),vec3(.96,.93,.80),check)*fold;
    }
    vec4 art=texture2D(atlas,vec2(p.x,(5.-mode+clamp(p.y,.001,.999))/6.));
    vec3 col=mix(bg,art.rgb,art.a);
    vec2 xy=vec2(p.x,1.-p.y)*vec2(1024.,320.);
    if(mode==1.||mode==4.){
     for(int k=0;k<2;k++){
      float side=float(k)*2.-1.;
      vec2 d=xy-vec2(255.+side*56.,155.);
      float browY=-23.-(k==1?wink*11.:0.)+.18*side*d.x+.012*d.x*d.x;
      col=mix(col,vec3(.082,.047,.035),disc(vec2(d.x,d.y-browY),vec2(22.,3.6)));
      float blink=pow(max(0.,cos(t*1.94)),85.);
      float open=max(.09,1.-max(blink,k==1?wink:0.));
      col=mix(col,vec3(.055,.031,.029),disc(d,vec2(19.5,13.*open+2.)));
      col=mix(col,vec3(.98,.91,.79),disc(d,vec2(17.,11.*open)));
      d-=vec2(gaze*9.,0.);
      col=mix(col,vec3(.14,.068,.032),disc(d,vec2(8.,9.*open)));
      col=mix(col,vec3(.012),disc(d,vec2(4.7,6.8*open)));
      col=mix(col,vec3(1.),disc(d+vec2(2.,2.*open),vec2(2.2,2.1*open)));
     }
    }
    if(mode==3.&&xy.y>47.&&xy.y<125.)for(int i=0;i<3;i++){
     float x=193.+float(i)*25.+6.*sin(xy.y*.083-t*2.+float(i));
     col+=vec3(.61,.68,.64)*exp(-.12*abs(xy.x-x))*sin((xy.y-47.)/78.*3.14159);
    }
    return col;
   }
   void main(){
    vec3 col=show(programme);
    if(transition<1.)col=mix(show(previous),col,smoothstep(0.,1.,transition));
    vec2 grid=panel*vec2(836.,204.);vec2 cell=fract(grid+vec2(mod(floor(grid.y),2.)*.5,0.))-.5;
    float resolved=1.-smoothstep(.22,1.,max(fwidth(grid.x),fwidth(grid.y)));
    float dotLED=1.-smoothstep(.29,.49,length(cell));float louver=1.-.15*smoothstep(.31,.49,abs(cell.y));
    gl_FragColor=vec4(col*(1.08+resolved*(dotLED-.58)*.41)*mix(1.,louver,resolved),1.);
    #include <colorspace_fragment>
   }`});
 let last=-1,lastTime:number|undefined,time=0,changed=0;
 const p={x:0,z:0},sin=Math.sin(bearing),cos=Math.cos(bearing),pages=[0,0,2,1,3,0];
 return {material,get programme(){return titles[last];},get gaze(){return uniforms.gaze.value;},update(race:RenderRace,track:Track,seconds:number,finish:boolean,reduced=false){
  const delta=seconds-(lastTime??seconds);
  const dt=reduced||delta<0||delta>.25?0:delta;
  lastTime=seconds;time+=dt;
  let distance=Infinity,look=0,pitting=false;
  for(let i=0;i<2+(race.field?.length??0);i++){
   const car=i===0?race.cars.a:i===1?race.cars.b:race.field![i-2];
   pitting||=!!car.pit&&car.pit!=='none';
   const station=track.wrap(car.distance);
   if(station>250&&station<track.LENGTH-300)continue;
   const at=track.pointAt(station,car.offset,p),dx=at.x-centre.x,dz=at.z-centre.z,r=Math.hypot(dx,dz);
   if(r<distance){distance=r;const horizontal=dx*cos-dz*sin,forward=dx*sin+dz*cos;
    look=T.MathUtils.clamp((Math.atan2(horizontal,forward)-.32)*1.7,-1,1);}
  }
  const active=race.phase==='racing',gap=Math.abs(race.cars.a.distance-race.cars.b.distance);
  const wet=(race.control?.wetness??0)>.09||!!(race.control?.rain&&race.control.rain!=='dry');
  const cycle=Math.floor(time/7)%pages.length;
  const page=finish?5:wet?4:pitting?3:
   active&&distance<225&&race.time>3?1:active&&gap>0&&gap<15&&race.cars.a.speed>15?2:
   pages[cycle];
  if(page!==last){uniforms.previous.value=last<0?page:last;uniforms.programme.value=page;changed=time;last=page;}
  uniforms.transition.value=reduced?1:Math.min(1,(time-changed)/.55);uniforms.seconds.value=time;
  uniforms.gaze.value=T.MathUtils.damp(uniforms.gaze.value,look,5,dt);
  uniforms.wink.value=distance<118?Math.pow(Math.max(0,Math.sin(time*2.6)),12):0;
 }};
}
