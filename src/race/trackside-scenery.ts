import * as T from 'three';
import type {CircuitLand} from './circuit-land';
import {barrierFace} from './crashes';
import {circuitHeight} from './elevation';
import type {Track} from './track';
import {constructors} from './grid';
import {GARAGE_FACE,garageBay,garageStation,type Constructor} from './pit-service';
import {printAreas} from './venue-print';

const footprints={portal:1,flag:.4,blade:.3,lift:4.4,marquee:7,gallery:14,rotunda:8,lodge:9,resort:52,spire:2.8,beacon:1.8,mast:2.3,
 hauler:8.6,estate:2.5,hangar:28,post:2.15,boulevard:21.5,tribuna:14.2,belvedere:11,rooftop:24,workshop:5.8,trolley:1.4,solar:11.8,plant:11.6,
 cascina:16.5,control:13,auberge:14,cabaret:26,club:8.3,dock:14.9};
type Part=keyof typeof footprints;
type RoofFitting={name:'rooftop'|'solar'|'plant';matrix:T.Matrix4};
export type ScenerySite={name:Part;d:number;offset:number;matrix:T.Matrix4;tint?:string};

const tribunaBays=[-96,-43,-16,11];
export function tribunaSections(track:Track){
 return tribunaBays.map(d=>{
  const {x,z}=track.pointAt(d,45);
  return [2,x-9,z-14,x+9,z+14];
 });
}

// Match the stepped terraces in trackside.blood. The existing twelve fan
// poses then travel through the same animation and LOD path as every stand.
export function tribunaSeats(sites:ScenerySite[],seat:(pose:number,matrix:T.Matrix4)=>void){
 const up=new T.Vector3(0,1,0),p=new T.Vector3(),q=new T.Quaternion(),size=new T.Vector3();
 const seated=[0,1,2,3,4,5,8,9,11],standing=[6,7,10];
 let seed=127742;
 function random(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed/4294967296;
 }
 for(const {name,matrix} of sites){
  if(name!=='tribuna')continue;
  for(const side of [-1,1]){
   const above=new Int8Array(15).fill(-1);
   for(let row=0;row<14;row++){
    let last=-1;
    for(let col=0;col<15;col++){
     if(random()<.086){above[col]=-1;last=-1;continue;}
     const rising=random()<.135,poses=rising?standing:seated;
     let choice=Math.floor(random()*poses.length);
     while(poses[choice]===last||poses[choice]===above[col])choice=(choice+1)%poses.length;
     last=above[col]=poses[choice];
     p.set(side*(1.08+col*.706)+.095*(random()-.5),2.24+row*.485+(rising?0:.35),
      5.38-row*.84+(rising?.321:.039)+.048*(random()-.5));
     const h=.865+.231*random();
     size.set(h*(.90+.153*random()),h,h*(1+.075*row/13));
     q.setFromAxisAngle(up,.6*(random()-.5));
     seat(last,new T.Matrix4().compose(p,q,size).premultiply(matrix));
    }
   }
  }
 }
}

export function scenerySites(track:Track,land:CircuitLand){
 const sites:ScenerySite[]=[];
 const up=new T.Vector3(0,1,0);
 const edge=(d:number,side:number,pad:number)=>side*(barrierFace(track,d,side)+pad);
 function place(name:Part,d:number,offset:number,scale=1,angle=-Math.sign(offset)*Math.PI/2,width=scale){
  const p=track.pointAt(d,offset),t=track.tangentAt(d);
  const y=land.ground(p.x,p.z)??circuitHeight(track.id,d);
  const q=new T.Quaternion().setFromAxisAngle(up,Math.atan2(-t.x,-t.z)+angle);
  const matrix=new T.Matrix4().compose(new T.Vector3(p.x,y-.035,p.z),q,new T.Vector3(width,scale,scale));
  sites.push({name,d,offset,matrix});
  if(name!=='portal')land.develop(p.x,p.z,footprints[name]*scale);
 }
 // Each foot clears the barrier. The truss can be stretched independently of
 // its 6.36 m headroom and of the vertical scale of the printed fascia.
 function bridges(...stations:number[]){
  for(const d of stations){
   const span=Math.max(10.8,Math.max(barrierFace(track,d,-1),barrierFace(track,d,1))+1.9);
   place('portal',d,0,1,0,span/16);
  }
 }
 function bank(name:'blade'|'flag'|'beacon'|'spire',start:number,count:number,step:number,side:number,scale=1){
  for(let i=0;i<count;i++){
   const d=start+i*step;
   const pad=name==='spire'?5.6:name==='beacon'?3.4:1.85;
   place(name,d,edge(d,side,pad),scale,name==='flag'?-.58:-side*.46);
  }
 }
 function tents(start:number,offset:number,count:number,scale=1){
  for(let i=0;i<count;i++)place('marquee',start+i*12*scale,offset,scale);
 }
 function cameras(sites:readonly [number,number][]){
  for(const [d,side] of sites)place('lift',d,edge(d,side,7),.9,-side*1.35);
 }
 // All vehicles in one row use a common bearing. Bend their local floor to
 // the grade of the site, skipping pitches too steep for a parking area.
 function parking(name:'hauler'|'estate',d:number,offset:number,columns:number,rows=1){
  const hauler=name==='hauler',front=Math.sign(offset),span=hauler?4.95:2.93;
  const t=track.tangentAt(d),p=track.pointAt(d,offset);
  const yaw=Math.atan2(-t.x,-t.z)-front*Math.PI/2;
  const pitch=hauler?23.4:7.86,depth=hauler?7.68:1.75;
  const base=sites.length;
  for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
   const seed=d*3+j*73+i*79;
   if(!hauler&&Math.sin(seed*.323)>.83)continue;
   const shift=span*(i-.5*(columns-1)),line=front*j*pitch+.22*Math.sin(seed);
   const x=p.x+shift*t.x-line*t.z,z=p.z+shift*t.z+line*t.x;
   if(!land.clear(x,z,footprints[name]))continue;
   const y=land.ground(x,z);
   if(y===undefined)continue;
   const dx=((land.ground(x+depth,z)??y)-(land.ground(x-depth,z)??y))/(2*depth);
   const dz=((land.ground(x,z+depth)??y)-(land.ground(x,z-depth)??y))/(2*depth);
   if(Math.hypot(dx,dz)>(hauler?.082:.143))continue;
   const angle=yaw+(!hauler&&Math.cos(seed)>.23?Math.PI:0)+(hauler?.025:.083)*Math.cos(seed*.673);
   const q=new T.Quaternion().setFromUnitVectors(up,new T.Vector3(-dx,1,-dz).normalize());
   q.multiply(new T.Quaternion().setFromAxisAngle(up,angle));
   const scale=hauler?1:.94+.085*Math.sin(seed*1.34);
   const matrix=new T.Matrix4().compose(new T.Vector3(x,y-.012,z),q,new T.Vector3(scale,scale,scale));
   // A crest can pass the slope test at the centre and still leave a tyre
   // in mid-air. Reject the pitch if the contact patches straddle a step.
   if(!hauler){
    const p=new T.Vector3();
    let clear=true;
    for(const side of [-.851,.851])for(const axle of [-1.42,1.41]){
     p.set(side,0,axle).applyMatrix4(matrix);
     const floor=land.ground(p.x,p.z);
     if(floor===undefined||Math.abs(p.y-floor)>.07)clear=false;
    }
    if(!clear)continue;
   }
   sites.push({name,d:d+shift,offset:offset+line,matrix});
  }
  for(let i=base;i<sites.length;i++){
   const m=sites[i].matrix.elements;
   land.develop(m[12],m[14],footprints[name]);
  }
 }
 function service(){
  for(const [i,corner] of track.CORNERS.entries()){
   const d=corner.d-53,side=track.signedCurvatureAt(corner.d)>0?-1:1;
   const offset=edge(d,side,3.1),p=track.pointAt(d,offset);
   if(land.clear(p.x,p.z,1.35))place('post',d,offset,1,-side*1.1);
   if(!track.night&&i%3===0){
    parking('estate',corner.d+132,side*71,5);
   }
  }
 }
 // The survey has three roller doors per 28 m bay. The slab is level
 // across the whole module, even where the pit lane changes gradient.
 function garages(){
  const side=track.PIT_SIDE;
  const paint=new Map(Object.entries(garageBay).map(([name,index])=>[index,constructors[name as Constructor][0]]));
  // Service-road facades and public terraces are visible from both
  // directions on the aerial pass. The apron sits on the garage datum.
  function rear(name:'dock'|'club',d:number,r:number,y:number,span=1,depth=1){
   const p=track.pointAt(d,side*r),t=track.tangentAt(d);
   const matrix=new T.Matrix4().makeRotationY(Math.atan2(-t.x,-t.z)-side*Math.PI/2);
   matrix.scale(new T.Vector3(span,1,depth)).setPosition(p.x,y,p.z);
   const tint=paint.get(Math.round((d+380)/28))??'#7292a5';
   sites.push({name,d,offset:side*r,matrix,tint});
   land.develop(p.x,p.z,footprints[name]*Math.max(span,depth));
  }
  if(track.id==='monza'){
   // The 24 existing transporter cabins are 12 × 7 m on a 15 m pitch.
   for(let i=0;i<24;i++){
    const d=-370+i*15;
    rear('club',d,53,circuitHeight(track.id,d));
   }
  }else if(track.id==='silverstone'){
   // Leave the Wing's alternating two-storey units and access paths free.
   for(const d of [-65,-41,-17])rear('club',d,69,circuitHeight(track.id,d)-1,1.38,1.28);
  }
  for(let i=0;i<14;i++){
   const centre=garageStation(track,i),y=circuitHeight(track.id,centre)+.105;
   const tint=paint.get(i)??'#7292a5';
   const d=centre-track.LENGTH;
   rear('dock',d,43,y-.105);
   if((track.night||track.id==='spa-francorchamps')&&i>0&&i<13){
    // Height changes abruptly across the valley at Spa. Seat each
    // terrace above the high corner and let its plinth absorb the grade.
    const r=track.night?63:68,span=i%3===0?1.24:1.57;
    let top=-Infinity,low=Infinity;
    for(const a of [-6.6*span,0,6.6*span])for(const b of [-6,0,6]){
     const p=track.pointAt(d+a,side*(r+b));
     const h=land.ground(p.x,p.z)??circuitHeight(track.id,d+a);
     top=Math.max(top,h);low=Math.min(low,h);
    }
    if(top-low<3.9)rear('club',d,r,top-.08,span,1.25);
   }
   const bearing=track.tangentAt(centre),angle=Math.atan2(-bearing.x,-bearing.z)-side*Math.PI/2;
   const roof=new T.Matrix4().makeRotationY(angle);
   const wing=track.id==='silverstone',solar=wing||(!track.night&&i%4!==2);
   let level=track.night?11.47:14.682,location=solar?33.1:28.04;
   if(wing){
    // First ruled strip of the Wing, halfway from its gutter to the first rib.
    // The roof rises both across the building and along its leading wave.
    const along=centre-track.LENGTH,wave=.52+.48*Math.cos((along+60)*Math.PI/88);
    const width=29+3.3*wave,rise=1.4+.48*(2+4.8*wave);
    location=46-.24*width;
    level=15.67+.7*Math.sin(along/70)+.24*rise;
    const grade=(circuitHeight(track.id,centre+10)-circuitHeight(track.id,centre-10))/20
     +.01*Math.cos(along/70)-.00945*Math.sin((along+60)*Math.PI/88);
    roof.multiply(new T.Matrix4().makeRotationZ(Math.atan(grade)));
    roof.multiply(new T.Matrix4().makeRotationX(-Math.atan(rise/width)));
   }
   const deck=track.pointAt(centre,side*location);
   roof.setPosition(deck.x,circuitHeight(track.id,centre)+level,deck.z);
   sites.push({name:solar?'solar':'plant',d:centre,offset:side*location,matrix:roof});
   for(const delta of [-9,0,9]){
    const d=centre+delta,offset=GARAGE_FACE*side;
    const p=track.pointAt(d,offset),t=track.tangentAt(d);
    const matrix=new T.Matrix4().makeRotationY(Math.atan2(-t.x,-t.z)-side*Math.PI/2).setPosition(p.x,y,p.z);
    sites.push({name:'workshop',d,offset,matrix,tint});
    if(delta!==0){
     const shift=.33*Math.sin(i*2.27+delta);
     const dolly=matrix.clone().multiply(new T.Matrix4().makeTranslation(shift,0,-2.48+shift));
     dolly.multiply(new T.Matrix4().makeRotationY(.28+shift));
     sites.push({name:'trolley',d,offset:offset+side*(2.48-shift),matrix:dolly,tint});
    }
   }
  }
 }
 // Survey each foundation at its centre and four corners. Keep the
 // downhill facade on its stone footing and the uphill doors clear.
 function building(name:'cascina'|'control'|'auberge'|'cabaret',d:number,offset:number,scale=1,turn=0){
  const side=Math.sign(offset),r=footprints[name]*scale;
  const t=track.tangentAt(d),angle=-side*Math.PI/2+turn;
  const yaw=Math.atan2(-t.x,-t.z)+angle;
  const p=track.pointAt(d,offset),y=land.ground(p.x,p.z)??circuitHeight(track.id,d);
  if(!land.clear(p.x,p.z,r))return;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  for(const a of [-.78,.78])for(const b of [-.43,.43]){
   const h=land.ground(p.x+r*(a*c+b*s),p.z+r*(b*c-a*s));
   if(h!==undefined&&(Math.abs(h-y)>(name==='auberge'?3.1:1.7)*scale))return;
  }
  place(name,d,offset,scale,angle);
 }
 function sheds(d:number,offset:number,count:number){
  for(let i=0;i<count;i++){
   const at=d+i*51;
   const p=track.pointAt(at,offset);
   if(land.clear(p.x,p.z,23))place('hangar',at,offset,.91);
  }
 }
 switch(track.id){
  case 'monza':
   bridges(490,1900,3190,4560);
   for(const d of tribunaBays)place('tribuna',d,45);
   place('rotunda',51,43);
   place('gallery',-284,46);
   tents(-352,43,4);tents(199,39,7);tents(865,-64,5);tents(3990,58,5);
   bank('flag',-230,12,21,1,1.1);bank('flag',93,6,17,1);
   bank('blade',329,6,13,1);bank('blade',802,7,14,-1);bank('blade',2046,5,13,1);
   bank('flag',3870,5,14,-1);bank('blade',5010,7,16,1);
   cameras([[-67,1],[727,-1],[2215,-1],[2915,1],[4054,1],[5192,-1]]);
   parking('hauler',-230,-98,13);parking('hauler',-118,-98,12);
   parking('estate',115,76,14,3);parking('estate',377,79,14,2);
   parking('estate',3990,86,12,2);
   building('cascina',398,-93,1.06,.12);building('cascina',1273,77,.87,-.21);
   building('cascina',2422,-54,.96,.18);building('cascina',3452,63,1.12,-.11);
   building('cascina',4206,-52,.85,.32);building('cascina',5210,87,1.2,-.13);
   break;
  case 'silverstone':
   bridges(1095,2450,3150,4450);
   for(const d of [-350,-322,-294])place('gallery',d,49);
   place('gallery',38,49);place('gallery',67,49);
   for(const d of [2174,2203,2232,2261])place('gallery',d,40);
   tents(-407,48,3);tents(108,51,8);tents(990,-64,6);tents(1358,47,7);
   tents(2620,54,6);tents(3502,-58,5);tents(3955,46,6);tents(4755,-58,5);
   bank('flag',-260,14,19,1,1.14);bank('flag',101,6,18,1);
   bank('blade',1040,6,14,-1);bank('blade',1510,6,14,1);
   bank('flag',2785,5,15,-1);bank('blade',3230,7,16,1);
   bank('blade',4520,7,16,-1);bank('flag',5524,6,14,1);
   cameras([[-40,1],[392,-1],[1562,-1],[2640,-1],[3375,1],[4620,1],[5350,-1]]);
   building('control',703,-83,1.04,-.16);building('control',2431,77,.92,.07);
   building('control',4135,101,.94,-.31);building('control',4855,60,.79,.06);
   sheds(2480,112,2);sheds(4170,131,3);sheds(3195,156,2);
   parking('hauler',-295,-102,12);parking('hauler',-211,-104,11);parking('hauler',-117,-104,11);
   parking('hauler',2226,72,15);parking('hauler',2369,80,13);
   parking('estate',-165,87,16,3);parking('estate',420,99,15,3);
   parking('estate',1195,-107,18,3);parking('estate',1980,-97,19,4);
   parking('estate',2990,-106,22,4);parking('estate',3375,-119,21,4);
   parking('estate',3690,-107,18,3);parking('estate',4314,72,16,2);
   parking('estate',4640,-102,21,4);parking('estate',5510,-109,22,3);
   break;
  case 'spa-francorchamps':
   bridges(1320,3090,5135,5710);
   place('belvedere',774,-55,1,0);
   place('lodge',-18,-46,1.1);place('lodge',15,-55,.86,-.64);
   place('lodge',883,61,1.15);place('lodge',916,69,.85,-1.83);
   place('lodge',1154,-48,.97);place('lodge',2160,63);
   place('lodge',3749,81,1.25);place('lodge',4487,-47,1.04);place('lodge',5770,-63,.81);
   tents(-330,-53,6);tents(345,-48,5);tents(1460,42,7);tents(3188,41,4);
   bank('flag',-243,12,19,-1,1.07);bank('flag',467,7,18,-1);
   bank('blade',726,7,16,1);bank('flag',1005,7,14,-1);
   bank('blade',1930,6,16,-1);bank('flag',3460,6,14,1);
   bank('blade',4520,6,16,1);bank('blade',6325,7,15,-1);
   cameras([[-80,-1],[186,-1],[954,-1],[2050,1],[3410,-1],[4340,1],[6000,-1]]);
   parking('hauler',-263,98,12);parking('hauler',-136,99,11);
   parking('estate',1508,82,12,3);parking('estate',2190,108,13,3);
   parking('estate',3736,116,8,2);parking('estate',6410,-112,13,2);
   building('auberge',168,-58,.94,.18);building('auberge',629,59,1.1,-.12);
   building('auberge',1088,-64,.9,.31);building('auberge',1517,53,1.02,-.18);
   building('auberge',2892,62,.9,-.16);building('auberge',3749,48,.88,.23);
   building('auberge',5204,-56,.78,.15);building('auberge',6157,-57,1.08,-.2);
   break;
  case 'las-vegas':
   bridges(762,2370,3750,4705,5550);
   // Original Art Deco towers frame the skyline beyond the resort frontage.
   place('resort',310,-239,1.21,-.44,1.16);place('resort',1108,287,.85,-1.23);
   place('resort',2680,-248,1.08,1.22,1.58);place('resort',3524,310,1.34,-1.04,1.1);
   place('resort',4635,-261,.81,1.83,1.14);place('resort',5565,288,1.3,-.86);
   for(const d of [-307,-216,-125,-34,57])place('mast',d,38,1.15);
   for(const d of [601,1055,1635,2467,3168,3933,4833,5381,5917]){
    place('mast',d,Math.min(-20,edge(d,-1,3.5)),.91);
    place('mast',d+90,Math.max(22,edge(d+90,1,3.5)),.94);
   }
   bank('beacon',-287,6,48,1,.9);bank('flag',-265,6,48,1,.97);
   bank('spire',605,5,49,1,.94);bank('beacon',1098,6,39,-1);
   bank('spire',2170,5,41,-1,.9);bank('beacon',2910,4,37,1);
   bank('spire',3250,7,53,1,1.16);bank('beacon',3570,5,42,-1);
   bank('spire',4090,6,62,-1,1.04);bank('beacon',4810,5,35,1);
   bank('spire',5250,6,41,1,.87);bank('beacon',5650,5,40,-1);
   building('cabaret',542,-52,1.13,.12);building('cabaret',1430,51,.9,-.21);
   // The low shops and their mechanical decks occupy the Strip itself.
   building('cabaret',2493,-59,1.14,-.15);building('cabaret',5327,58,.91,.13);
   for(const [d,side] of [[345,-1],[950,1],[1284,-1],[2146,1],[2704,1],[3245,-1],[3453,1],[3651,1],[3785,-1],[3972,1],[4185,-1],[4890,-1],[5941,1]]){
    const p=track.pointAt(d,side*30);
    if(land.clear(p.x,p.z,12))place('boulevard',d,side*30,.91);
   }
   break;
 }
 service();
 garages();
 return sites;
}

// Integrate the passage of each blade over a short camera exposure.
// This single transparent pass only runs close enough to see the blades.
function shutterMaterial(clock:{value:number},night:boolean){
 const material=new T.ShaderMaterial({
  name:'Helicopter shutter',transparent:true,side:T.DoubleSide,depthWrite:false,
  uniforms:{seconds:clock},
  vertexShader:`
   varying vec3 disc;
   void main(){
    bool mainRotor=abs(position.y-1.85)<.001;
    disc=mainRotor?vec3(position.z,-position.x,0.):vec3(position.y-1.43,position.z+7.18,1.);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec3 disc;
   uniform float seconds;
   void main(){
    bool tail=disc.z>.5;
    float radius=length(disc.xy),rate=tail?187.7:35.61;
    float interval=tail?3.14159265:2.09439510;
    float behind=mod(seconds*rate-atan(disc.y,disc.x)+.06,interval);
    float trail=1.-smoothstep(.03,rate/82.+.06,behind);
    float tip=tail?1.087:6.024;
    float px=max(.002,fwidth(radius));
    float cover=smoothstep(.14,.43,radius)*(1.-smoothstep(tip-px,tip+px,radius));
    float paint=smoothstep(tip-(tail?.132:.304),tip-(tail?.108:.281),radius);
    vec3 tone=mix(vec3(.032,.042,.063),tail?vec3(.63,.66,.68):vec3(.86,.51,.03),paint);
    gl_FragColor=vec4(tone*${night?'.24':'1.'},cover*trail*(tail?.135:.19));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`,
 });
 material.forceSinglePass=true;
 return material;
}

function sceneryMaterial(print:T.Texture,time:{value:number},night:boolean,flight:{value:number}){
 const m=new T.MeshStandardMaterial({map:print,vertexColors:true,side:T.DoubleSide,envMapIntensity:night?1.25:1});
 m.name='Circuit architecture';
 const areas=Object.values(printAreas).map(([x,y,w,h],i)=>
  `if(finish.w==${i+1}.)vMapUv=(vec2(${x}.,${y}.)+uv*vec2(${w}.,${h}.))/vec2(2048.,1024.);`).join('\n');
 const inputs='varying vec4 finish; varying vec3 localSite; varying float phase;\n';
 m.onBeforeCompile=shader=>{
  shader.uniforms.venueTime=time;
  shader.uniforms.flightSeconds=flight;
  shader.vertexShader=inputs+'attribute vec4 _surface; uniform float venueTime, flightSeconds;\n'+shader.vertexShader
   .replace('#include <color_vertex>',`#include <color_vertex>
    #ifdef USE_INSTANCING_COLOR
    // Only the enamel bands carry the team colour. Leave equipment neutral.
    if(_surface.w*255.<6.5)vColor.rgb=color.rgb;
    #endif`)
   .replace('#include <begin_vertex>',`#include <begin_vertex>
    finish=vec4(_surface.rgb,floor(_surface.w*255.+.5));
    localSite=position;
    phase=dot(instanceMatrix[3].xz,vec2(.161,.23));
    ${areas}
    if(finish.w==8.){
     float a=flightSeconds*35.61;
     transformed.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*transformed.xz;
    }else if(finish.w==9.){
     float a=flightSeconds*187.7;
     vec2 hub=vec2(1.43,-7.18);
     transformed.yz=hub+mat2(cos(a),sin(a),-sin(a),cos(a))*(transformed.yz-hub);
    }else if(finish.w==3.||finish.w==4.){
     float fold=uv.x;
     float flutter=venueTime*5.2+phase-fold*7.2+uv.y*.56;
     float gust=sin(flutter)+.4*sin(flutter*1.7+uv.y*1.17);
     transformed.z+=fold*gust*(finish.w==3.?.38:.16);
     transformed.y+=fold*fold*.086*sin(2.2*flutter);
    }`);
  shader.fragmentShader=inputs+shader.fragmentShader
   .replace('#include <map_fragment>',`
    float kind=floor(finish.w+.5);
    if(kind>.5&&kind<4.5)diffuseColor.rgb=texture2D(map,vMapUv,-.31).rgb;
    if(kind==6.){
     float choice=fract(sin(phase)*1475.26);
     vec3 paint=choice<.3?vec3(.75,.784,.79):choice<.5?vec3(.023,.033,.048):choice<.68?vec3(.207,.244,.267):
      choice<.76?vec3(.54,.022,.019):choice<.88?vec3(.024,.11,.37):choice<.94?vec3(.013,.265,.258):vec3(.85,.35,.041);
     diffuseColor.rgb=paint;
    }`)
   .replace('#include <roughnessmap_fragment>','float roughnessFactor=finish.x;')
   .replace('#include <metalnessmap_fragment>','float metalnessFactor=finish.y;')
   .replace('#include <emissivemap_fragment>',`
    totalEmissiveRadiance=diffuseColor.rgb*(finish.z*${night?'8.':'2.2'});
    if(kind>.5&&kind<4.5){
     float gain=kind<2.5?${night?'1.97':'.39'}:${night?'.56':'.21'};
     totalEmissiveRadiance+=gain*diffuseColor.rgb;
    }
    if(kind==5.){
     // The glass shells keep real reflections. Each floor reveals individual
     // lit rooms behind the mullions, with distant panes antialiased together.
     vec2 rooms=vec2(localSite.x+.31*localSite.z,localSite.y)/vec2(2.28,3.72);
     vec2 frame=abs(fract(rooms)-.5);
     float edge=max(frame.x,frame.y*1.54);
     float curtain=1.-.28*smoothstep(.23,.34,frame.x);
     float blind=.46+.54*smoothstep(.19,.46,fract(rooms.y));
     float fade=smoothstep(.15,.83,length(fwidth(rooms)));
     float lights=fract(sin(dot(floor(rooms),vec2(48.721,97.13))+phase)*4132.388);
     float aperture=mix(1.-smoothstep(.37,.45,edge),.49,fade);
     float lamp=mix(smoothstep(.41,.57,lights)*(.10+lights*lights)*curtain*blind,.21,fade);
     vec3 colour=mix(vec3(.48,.75,1.),vec3(1.,.61,.27),smoothstep(.58,.67,lights));
     totalEmissiveRadiance+=aperture*lamp*colour*${night?'.91':'.082'};
     diffuseColor.rgb*=.62+.38*aperture;
    }`);
 };
 m.customProgramCacheKey=()=>'bloodshot-circuit-'+night;
 return m;
}

// Silverstone has two streets of portable suites on different level pads.
// Read their actual roof transforms before the survey instances are regrouped.
export function hospitalityRoofs(root:T.Object3D){
 const roofs:RoofFitting[]=[];
 const size=new T.Vector3(),pose=new T.Matrix4(),turn=new T.Matrix4().makeRotationY(Math.PI/2);
 root.traverse(mesh=>{
  if(!(mesh instanceof T.InstancedMesh)||mesh.material.name!=='WingAluminium')return;
  for(let i=0;i<mesh.count;i++){
   mesh.getMatrixAt(i,pose);pose.premultiply(mesh.matrixWorld);
   size.setFromMatrixScale(pose);
   if(Math.abs(size.x-10.1)>.06||Math.abs(size.y-.5)>.04||Math.abs(size.z-25.5)>.06)continue;
   const matrix=new T.Matrix4().extractRotation(pose).multiply(turn).copyPosition(pose);
   matrix.elements[13]+=size.y*.5;
   roofs.push({name:roofs.length%3===1?'plant':'solar',matrix});
  }
 });
 return roofs;
}

// Locate the actual roof slabs in the incoming survey. Shops are displaced
// off the course by different distances and several lots were left open.
export function stripRoofs(root:T.Object3D){
 const roofs=new Map<string,RoofFitting>();
 const p=[new T.Vector3(),new T.Vector3(),new T.Vector3()];
 const along=new T.Vector3(),across=new T.Vector3(),up=new T.Vector3(0,1,0);
 const centre=new T.Vector3();
 root.traverse(mesh=>{
  if(!(mesh instanceof T.Mesh)||mesh.material.name!=='CopperRoof')return;
  const {index,attributes:{position}}=mesh.geometry;
  for(let i=0;i<(index?.count??position.count);i+=3){
   for(let j=0;j<3;j++)p[j].fromBufferAttribute(position,index?index.getX(i+j):i+j).applyMatrix4(mesh.matrixWorld);
   if(Math.abs(p[0].y-p[1].y)>.1||Math.abs(p[0].y-p[2].y)>.1)continue;
   // Each cap is a pair of right triangles. Find the 18.2 m edge, then
   // use the perpendicular to place and scale the equipment along the block.
   for(let j=0;j<3;j++){
    const a=p[j],b=p[(j+1)%3],c=p[(j+2)%3];
    if(Math.abs(a.distanceTo(b)-18.2)>.12)continue;
    const start=c.distanceToSquared(a)<c.distanceToSquared(b)?a:b;
    const opposite=start===a?b:a;
    along.subVectors(c,start);along.y=0;
    const length=along.length();
    if(length<38||length>58)continue;
    centre.lerpVectors(opposite,c,.5);
    const key=Math.round(centre.x)+'/'+Math.round(centre.z);
    const prior=roofs.get(key);
    if(prior&&prior.matrix.elements[13]>=centre.y)break;
    along.normalize();
    if((along.x<0)!==(Math.sin(.407*centre.x+.68*centre.z)<0))along.negate();
    across.crossVectors(along,up);
    const matrix=new T.Matrix4().makeBasis(along.multiplyScalar(length/44),up,across).setPosition(centre);
    roofs.set(key,{name:'rooftop',matrix});break;
   }
  }
 });
 return [...roofs.values()];
}

/** Closed, race-clock orbit over the main straight. Derive the bearing from
 * the tangent and the bank from the lateral acceleration. This also makes a
 * cut straight back into a replay deterministic. The volume rises above the
 * skyline in Vegas, away from the hotel roofs and lighting towers. */
export function helicopterOrbit(track:Track){
 const origin=track.pointAt(-132),t=track.tangentAt(-132);
 const height=circuitHeight(track.id,-132)+(track.night?149:64);
 const angle=new T.Euler(0,0,0,'YXZ'),rate=2*Math.PI/46;
 return (seconds:number,world:T.Matrix4)=>{
  const a=seconds*rate+.22,c=Math.cos(a),s=Math.sin(a);
  const u=203*c,v=116*s,du=-203*s,dv=116*c;
  const bank=Math.atan(203*116*rate*rate/(9.81*Math.hypot(du,dv)));
  angle.set(.056+.013*Math.sin(a*2),Math.atan2(t.x*du-t.z*dv,t.z*du+t.x*dv),bank);
  return world.makeRotationFromEuler(angle).setPosition(origin.x+t.x*u-t.z*v,
   height+5*Math.cos(a*2),origin.z+t.z*u+t.x*v);
 };
}

export function installScenery(track:Track,root:T.Object3D,kit:T.Object3D,sites:ScenerySite[],print:T.Texture,time:{value:number},night:boolean,roofs:RoofFitting[]=[],sharedDisplay=false){
 const flight={value:0},material=sceneryMaterial(print,time,night,flight);
 const groups=[];
 for(const name of Object.keys(footprints) as Part[]){
  const inside=name==='workshop'||name==='trolley';
  const yard=name==='club'||name==='dock';
  const roof=name==='rooftop'||name==='solar'||name==='plant';
  const stations:{matrix:T.Matrix4;tint?:string}[]=sites.filter(s=>s.name===name);
  if(roof)stations.push(...roofs.filter(s=>s.name===name));
  if(!stations.length)continue;
  const source=kit.getObjectByName(name);
  if(!(source instanceof T.Mesh))throw new Error('Missing Bloodshot scenery • '+name);
  const mesh=new T.InstancedMesh(source.geometry,material,stations.length);
  mesh.name='Bloodshot '+name;
  mesh.castShadow=!inside&&!night&&!roof&&!yard&&name!=='flag'&&name!=='blade';
  mesh.receiveShadow=!night;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const colors=inside||yard?stations.map(s=>new T.Color(s.tint)):null;
  stations.forEach(({matrix},i)=>{
   mesh.setMatrixAt(i,matrix);
   if(colors)mesh.setColorAt(i,colors[i]);
  });
  mesh.instanceColor?.setUsage(T.DynamicDrawUsage);
  mesh.computeBoundingSphere();
  const bounds=stations.map(({matrix})=>mesh.geometry.boundingSphere!.clone().applyMatrix4(matrix));
  const range=inside?(sharedDisplay?38:56):roof||yard?475:name==='resort'?2200:name==='estate'?540:name==='flag'||name==='blade'||name==='post'?480:850;
  // Small vehicles, flags and rooftop fittings resolve fewer than four
  // pixels on the secondary displays beyond these distances.
  const limit=sharedDisplay&&/^(flag|blade|hauler|estate|post|rooftop|solar|plant)$/.test(name)?245:range;
  groups.push({mesh,stations,colors,bounds,indices:new Int32Array(stations.length).fill(-1),range:limit});
  root.add(mesh);
 }
 const source=kit.getObjectByName('aircraft');
 if(!(source instanceof T.Mesh))throw new Error('Missing Bloodshot aircraft');
 const aircraft=new T.InstancedMesh(source.geometry,material,1);
 aircraft.name='Television helicopter';
 aircraft.matrixAutoUpdate=aircraft.matrixWorldAutoUpdate=false;
 aircraft.visible=false;
 root.add(aircraft);
 const discs=kit.getObjectByName('rotors');
 const shutter=!sharedDisplay&&discs instanceof T.Mesh?new T.Mesh(discs.geometry,shutterMaterial(flight,night)):undefined;
 if(shutter){
  shutter.matrixAutoUpdate=shutter.matrixWorldAutoUpdate=false;
  shutter.visible=false;
  root.add(shutter);
 }
 const orbit=helicopterOrbit(track),centre=new T.Vector3();
 function fly(seconds?:number,camera?:T.Vector3){
  if(shutter)shutter.visible=false;
  aircraft.visible=seconds!==undefined;
  if(seconds===undefined)return;
  flight.value=seconds;
  // The rest of the survey is static. Update this world transform alone,
  // leaving the cached instance buffer and the tree of parent nodes intact.
  orbit(seconds,aircraft.matrixWorld);
  if(shutter&&camera&&centre.setFromMatrixPosition(aircraft.matrixWorld).distanceToSquared(camera)<40**2){
   shutter.matrixWorld.copy(aircraft.matrixWorld);
   shutter.visible=true;
  }
 }
 return {groups,fly};
}
