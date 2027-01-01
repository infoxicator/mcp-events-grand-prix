import {barrierFace} from './crashes';
import type {Track} from './track';
import type {ScenerySite} from './trackside-scenery';

type Point={x:number;z:number};
type Coat='road'|'grit'|'shade';
type Stroke=(p:Point,q:Point,r:number,surface:Coat,intensity?:number)=>void;

// Stamp onto the survey's terrain texture so the service paths follow the
// same bank, roll and elevation as the ground. The racing ribbon is untouched.
export function venueAccess(track:Track,sites:ScenerySite[],stroke:Stroke,protect:(x:number,z:number,r:number)=>void){
 const position=(s:ScenerySite)=>({x:s.matrix.elements[12],z:s.matrix.elements[14]});
 function route(points:Point[],r:number,coat:Coat='road',reserve=true){
  for(let i=1;i<points.length;i++){
   const p=points[i-1],q=points[i];
   stroke(p,q,r,coat);
   if(!reserve)continue;
   const steps=Math.max(1,Math.ceil(Math.hypot(q.x-p.x,q.z-p.z)/4.6));
   for(let j=0;j<steps;j++){
    const a=j/steps;
    protect(p.x+(q.x-p.x)*a,p.z+(q.z-p.z)*a,r+1.1);
   }
  }
 }
 function service(start:number,end:number,side:number,space:number,r:number,coat:Coat='grit'){
  const points:Point[]=[];
  for(let d=start;d<=end;d+=8){
   const offset=barrierFace(track,d,side)+space;
   if(track.signedCurvatureAt(d)*offset*side>.93){
    route(points,r,coat);points.length=0;
   }else points.push(track.pointAt(d,side*offset));
  }
  route(points,r,coat);
 }
 function lane(points:number[][],r:number,coat:Coat='road'){
  route(points.map(([x,z])=>({x,z})),r,coat);
 }
 if(track.id==='silverstone'){
  // Remnants of the airfield. Disused taxiways connect the old hangars,
  // paddock apron and perimeter service roads in the broad open infield.
  lane([[-441,1209],[-376,1154],[-129,1048],[157,925],[238,881]],8.2);
  lane([[-401,1125],[-344,1179],[-119,1497]],6.5);
  lane([[135,951],[21,1165],[-117,1437],[-179,1536]],7.8);
  lane([[-110,108],[-14,167],[203,334],[238,420]],5.9);
  lane([[248,133],[236,297],[223,443],[248,526]],3.1);
  lane([[-270,121],[-222,96],[125,63],[202,77],[245,135]],3.8);
  lane([[180,55],[190,121],[188,205],[223,256]],1.9,'grit');
  lane([[-414,1195],[-408,1236],[-341,1283],[-195,1475],[-137,1482]],2.6);
  lane([[-195,971],[-155,984],[-96,1043],[-44,1136],[67,1188]],2.15,'grit');
  lane([[-215,1124],[-68,1189],[44,1247]],2.35,'grit');
  service(2130,2710,-1,17,2.6,'road');
  service(2755,4420,-1,53,3.1,'road');
  service(2830,3240,1,43,2.22);
  service(3620,4950,1,23,2.47);
  service(4375,5140,-1,67,2.45);
  service(880,1560,-1,21,2.1);
  service(205,535,-1,64,2.1);
  service(5300,5470,-1,68,2.4);
 }else if(track.id==='spa-francorchamps'){
  for(const [start,end,side] of [[355,729,-1],[1180,1940,1],[2260,2530,-1],[3400,3840,1],
   [4070,4675,-1],[4915,5480,1],[5730,6150,1],[6220,6530,-1]])service(start,end,side,11.5,2.32);
 }else{
  service(86,533,1,12,2.1);service(606,820,-1,12,2.46);
  service(1155,1750,1,11.3,2.03);service(2740,3470,-1,13.2,2.35);
  service(3690,4250,1,11.7,2.2);service(4200,4680,-1,9.5,2.4);
  service(4880,5220,-1,14.4,2.3);
 }
 // The hauliers back onto one yard, with a through road between them
 // and the hospitality units. Keep the two loading aprons joined.
 const yard:Point[]=[],side=track.PIT_SIDE;
 for(let d=-392;d<=32;d+=8)yard.push(track.pointAt(d,side*(track.id==='silverstone'?77:66)));
 route(yard,4.7);
 for(const d of [-348,-268,-168,-60]){
  const back=track.id==='silverstone'?77:66;
  route([track.pointAt(d-11,side*back),track.pointAt(d-5,side*(back+3)),
   track.pointAt(d,side*(back+8)),track.pointAt(d,side*87)],3.25);
 }
 // Light gravel behind the public areas and service pads under the race
 // trucks. The narrow contact is separate from the broader sun shadow.
 let last:ScenerySite|undefined;
 for(const site of sites){
  const {name,matrix}=site,p=position(site),m=matrix.elements;
  const span=(localZ:number)=>({x:p.x+m[8]*localZ,z:p.z+m[10]*localZ});
  if(name==='estate'||name==='hauler'||name==='hangar'){
   const lorry=name==='hauler';
   const r=lorry?2.95:name==='hangar'?21:1.37;
   const length=lorry?10.4:name==='hangar'?13:1.9;
   if(name!=='estate')stroke(span(-length),span(length+6),r,'road');
   if(name==='estate')stroke(span(-1.62),span(1.52),1.37,'grit',.32);
   stroke(span(-length*.75),span(length*.68),r*.63,'shade',.63);
   if(last?.name===name){
    const previous=position(last);
    if(Math.hypot(p.x-previous.x,p.z-previous.z)<(lorry?7:5)){
     const off=lorry?13.7:3.9,e=last.matrix.elements;
     const entry={x:previous.x+e[8]*off,z:previous.z+e[10]*off};
     stroke(entry,span(off),lorry?4.2:2.05,lorry?'road':'grit',lorry?1:.75);
    }
   }
   last=site;
  }
  if(name==='cascina'||name==='control'||name==='auberge'||name==='belvedere'){
   const w=name==='cascina'?15:name==='control'?11:12;
   const point=(x:number,z:number)=>({x:p.x+m[0]*x+m[8]*z,z:p.z+m[2]*x+m[10]*z});
   const court=name==='control'?'road':'grit';
   route([point(-w,9),point(w,9)],4.24,court);
   route([point(-w,.5),point(w,.5)],6.81,court);
   const side=Math.sign(site.offset),end=site.d+19;
   const lane=side*(barrierFace(track,end,side)+12.25);
   route([point(-side*6,9),point(-side*10,14),track.pointAt(end,lane)],2.5,court);
   service(end-38,end+43,side,12.25,2.27,court);
  }
  if(name==='marquee'||name==='gallery'||name==='lodge'){
   const w=name==='gallery'?12:name==='marquee'?5:6.8;
   const a={x:p.x-w*m[0]+5*m[8],z:p.z-w*m[2]+5*m[10]};
   const b={x:p.x+w*m[0]+5*m[8],z:p.z+w*m[2]+5*m[10]};
   stroke(a,b,3.6,'grit',.91);
  }
 }
}
