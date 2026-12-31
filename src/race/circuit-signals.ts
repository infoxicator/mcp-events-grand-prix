import * as T from 'three';
import type {RenderRace} from './scene';
import type {Track} from './track';
import {marshalZone,marshalZoneVertex} from './marshal-zone';
import {activeIncident} from './race-control';
import {constructors,opponents,playerEntry} from './grid';

export function circuitSignals(scene:T.Scene,track:Track,heightAt:(station:number)=>number,caution=marshalZone()){
 const lenses:T.MeshStandardMaterial[]=[];
 const make=(w:number,h:number)=>{
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;return {ctx:canvas.getContext('2d',{willReadFrequently:true})!,map};
 };
 const tower=make(192,768),board=make(192,96),station=track.LENGTH-40,t=track.tangentAt(station);
 board.map.flipY=false;
 const british=track.id==='silverstone',yaw=Math.atan2(t.x,t.z);
 const towerMaterial=new T.MeshBasicMaterial({map:tower.map,toneMapped:false});
 const towerFaces:T.Mesh[]=[];
 function display(x:number,z:number,width:number,h:number,heading:number){
  const mesh=new T.Mesh(new T.PlaneGeometry(width,h),towerMaterial);
  mesh.position.set(x,heightAt(station)+8.7,z);mesh.rotation.y=heading;
  scene.add(mesh);towerFaces.push(mesh);
 }
 const towerOffset=-track.PIT_SIDE*18;
 const centre=track.pointAt(station,towerOffset);
 for(const side of [-1,1]){
  const q=track.pointAt(station,towerOffset-side*1.72);
  display(q.x,q.z,3.62,13.8,yaw+side*Math.PI/2);
  display(centre.x+side*1.92*t.x,centre.z+side*1.92*t.z,3.24,13.8,yaw+(side<0?Math.PI:0));
 }
 const live=make(512,224),screens:T.Mesh[]=[],support=new T.MeshStandardMaterial({color:'#30383a',roughness:.65});
 const imageMaterial=new T.MeshBasicMaterial({map:live.map});
 const televisionSites:T.Vector3[]=[];
 for(const d of (british?[1350,2850,4500]:track.night?[1520,3840,track.LENGTH-680]:[1010,4180,track.LENGTH-840])){
  const site=track.pointAt(d,-40),orientation=track.tangentAt(d),floor=heightAt(d);
  for(const [geometry,mat,h] of [[new T.BoxGeometry(.65,6.2,.65),support,3.1],[new T.PlaneGeometry(8.8,3.85),imageMaterial,6.9]] as const){
   const mesh=new T.Mesh(geometry,mat);mesh.position.set(site.x+orientation.z*(mat===support?.45:0),floor+h,site.z-orientation.x*(mat===support?.45:0));mesh.rotation.y=Math.atan2(-orientation.z,orientation.x);scene.add(mesh);screens.push(mesh);
   if(mat===imageMaterial)televisionSites.push(mesh.position);
  }
 }
 const outline=Array.from({length:144},(_,i)=>track.pointAt(track.LENGTH*i/144));
 const minX=Math.min(...outline.map(p=>p.x)),minZ=Math.min(...outline.map(p=>p.z));
 const scale=Math.min(215/(Math.max(...outline.map(p=>p.x))-minX),172/(Math.max(...outline.map(p=>p.z))-minZ));
 const monitors=make(512,256);monitors.map.flipY=false;
 const wallStart=track.pointAt(track.PIT_STOP-200+3*28,13*track.PIT_SIDE),wallEnd=track.pointAt(track.PIT_STOP-200+13*28,13*track.PIT_SIDE);
 const wallStartY=heightAt(track.PIT_STOP-200+3*28)+2,wallEndY=heightAt(track.PIT_STOP-200+13*28)+2;
 const wallX=wallEnd.x-wallStart.x,wallZ=wallEnd.z-wallStart.z,wallLengthSq=wallX*wallX+wallZ*wallZ;
 const trace=new Float32Array(96),dot={x:0,z:0},route=new Path2D();
 const mapScale=scale*.63;
 for(const [i,p] of outline.entries()){
  const x=297+(p.x-minX)*mapScale,y=18+(p.z-minZ)*mapScale;
  if(i)route.lineTo(x,y);else route.moveTo(x,y);
 }
 route.closePath();
 let traceIndex=0,lastWall=-Infinity,last='',lastSecond=-1;
 const exitLamps:Partial<Record<'PitExitStop'|'PitExitGo'|'PitExitBlue',T.MeshStandardMaterial>>={};
 const ranks=[playerEntry('a'),playerEntry('b'),...opponents].map(({code,constructorId:team},index)=>({
  code,index,distance:0,color:constructors[team][team==='Mercedes'||team==='Red Bull Racing'?1:0],
 }));
 const displayedRanks=new Int16Array(10).fill(-1);let displayedCount=-1;
 const leaderRoute=new Path2D();
 outline.forEach((p,i)=>{const x=274+(p.x-minX)*scale,y=40+(p.z-minZ)*scale;if(i)leaderRoute.lineTo(x,y);else leaderRoute.moveTo(x,y);});leaderRoute.closePath();
 const nearExit=(d:number)=>track.wrap(track.PIT_EXIT-d)<120;
 const byDistance=(a:typeof ranks[number],b:typeof ranks[number])=>b.distance-a.distance;
 let lastExit=-Infinity,lastTelevision=-Infinity,televisionDirty=true,previousPhase='',previousTime=-Infinity,disposed=false;
 function televisionDue(camera:T.Vector3,now:number){
  if(lastTelevision===-Infinity||import.meta.env.MCP_APP!=='true')return true;
  if(now>=lastTelevision&&now-lastTelevision<500)return false;
  for(const site of televisionSites)if(site.distanceToSquared(camera)<600**2)return true;
  return false;
 }
 function updateTelevision(r:RenderRace,camera:T.Vector3,now:number){
  if(!televisionDirty||!televisionDue(camera,now))return;
  televisionDirty=false;
  lastTelevision=now;
  const c=live.ctx;c.fillStyle='#10171d';c.fillRect(0,0,512,224);c.fillStyle='#bd1634';c.fillRect(0,0,512,30);
  c.fillStyle='#ffffff';c.font='bold 20px Arial';c.fillText(track.name.toUpperCase()+'   •   LIVE RACE ORDER',10,22);
  c.drawImage(tower.ctx.canvas,9,84,174,396,9,36,239,181);
  c.lineWidth=3;c.strokeStyle='#8d9f9d';c.stroke(leaderRoute);
  for(let i=0;i<2;i++){track.pointAt(i?r.cars.b.distance:r.cars.a.distance,0,dot);c.fillStyle=i?'#0de0c9':'#fa494e';c.beginPath();c.arc(274+(dot.x-minX)*scale,40+(dot.z-minZ)*scale,5,0,2*Math.PI);c.fill();}
  live.map.needsUpdate=true;
 }
 function updateWall(r:RenderRace,camera:T.Vector3,now:number){
  const along=T.MathUtils.clamp(((camera.x-wallStart.x)*wallX+(camera.z-wallStart.z)*wallZ)/wallLengthSq,0,1);
  if((camera.x-wallStart.x-along*wallX)**2+(camera.z-wallStart.z-along*wallZ)**2+(camera.y-wallStartY-along*(wallEndY-wallStartY))**2>=120**2)return;
  if(now>=lastWall&&now-lastWall<(import.meta.env.MCP_APP==='true'?500:250))return;
  lastWall=now;
  const ctx=monitors.ctx;ctx.fillStyle='#0b151e';ctx.fillRect(0,0,512,256);ctx.fillStyle='#76d7cf';ctx.font='bold 16px monospace';
  ctx.fillText('LIVE TIMING',8,19);ctx.fillText('CIRCUIT GPS',263,19);ctx.fillText('SPEED  /  KM/H',8,148);ctx.fillText('PIT STRATEGY',263,148);
  ctx.drawImage(tower.ctx.canvas,9,84,174,396,8,24,225,101);
  ctx.strokeStyle='#718a9a';ctx.lineWidth=2;ctx.stroke(route);
  const a=r.cars.a,b=r.cars.b;
  for(let i=0;i<2+(r.field?.length??0);i++){
   const car=i===0?a:i===1?b:r.field![i-2];track.pointAt(car.distance,0,dot);
   ctx.fillStyle=i===0?'#ff4a42':i===1?'#21f0d1':'#e3dd99';
   ctx.fillRect(295+(dot.x-minX)*mapScale,16+(dot.z-minZ)*mapScale,4,4);
  }
  trace[traceIndex]=a.speed;trace[48+traceIndex]=b.speed;traceIndex=(traceIndex+1)%48;
  for(let car=0;car<2;car++){
   ctx.strokeStyle=car?'#21d5c6':'#ff544f';ctx.beginPath();
   for(let i=0;i<48;i++){const x=8+i*5,y=245-trace[car*48+(traceIndex+i)%48]*.86;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);}
   ctx.stroke();
  }
  ctx.fillStyle='#e8e9de';ctx.font='bold 17px monospace';
  ctx.fillText(playerEntry('a').code+'  '+(a.compound??'medium').toUpperCase(),264,174);
  ctx.fillText(playerEntry('b').code+'  '+(b.compound??'medium').toUpperCase(),264,197);
  ctx.fillStyle='#9ac7de';ctx.fillText('RAIN  '+(r.control?.rain??'dry').toUpperCase(),264,224);
  ctx.fillText('WET   '+Math.round((r.control?.wetness??0)*100)+'%',264,249);
  monitors.map.needsUpdate=true;
 }
 const textures=[monitors.map,live.map,tower.map,board.map];
 return {textures,bind(m:T.MeshStandardMaterial){
  if(m.name.startsWith('GridLens'))lenses[Number(m.name.slice(8))]=m;
  if(m.name==='TimingScreen'){m.color.set('#ffffff');m.emissive.set('#ffffff');m.map=monitors.map;m.emissiveMap=monitors.map;m.emissiveIntensity=.74;}
  if(m.name==='PitExitStop'||m.name==='PitExitGo'||m.name==='PitExitBlue')exitLamps[m.name]=m;
  if(m.name==='SafetyBoard'){m.color.set('#ffffff');m.map=board.map;m.emissiveMap=board.map;m.emissive.set('#ffffff');m.emissiveIntensity=.45;}
  if(m.name==='MarshalLED'){
   m.emissive.set('#ffffff');m.map=board.map;m.emissiveMap=board.map;
   m.onBeforeCompile=shader=>{
    shader.uniforms.yellowZone=caution.points;
    // The printed faces run right to left in the survey. Stand them
    // proud of the backing plate even on the tightest outside walls.
    shader.vertexShader=marshalZoneVertex+'varying float incidentPanel;\n'+shader.vertexShader
     .replace('#include <uv_vertex>',`#include <uv_vertex>
      vMapUv.x=1.-vMapUv.x;
      vEmissiveMapUv.x=1.-vEmissiveMapUv.x;`)
     .replace('#include <begin_vertex>',`#include <begin_vertex>
      transformed+=normal*.134;
      incidentPanel=localFlag((modelMatrix*vec4(position,1.)).xz);`);
    shader.fragmentShader='varying float incidentPanel;\n'+shader.fragmentShader
     .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
      if(incidentPanel>.5){
       float arrow=fract(2.*vMapUv.x-.68*abs(vMapUv.y-.5)+.17);
       diffuseColor.rgb=vec3(.05,.035,.01);
       totalEmissiveRadiance=vec3(1.,.59,.011)*(.21+1.63*step(.29,arrow));
      }`);
   };
   m.customProgramCacheKey=()=>'marshal-led';
  }
 },update(r:RenderRace,camera:T.Vector3,now:number){
  if(disposed)return last;
  const phaseChanged=r.phase!==previousPhase,rewound=r.time<previousTime;
  if(rewound||phaseChanged&&(r.phase==='lobby'||r.phase==='lights')){
   trace.fill(0);traceIndex=0;lastWall=lastTelevision=-Infinity;
  }
  previousPhase=r.phase;previousTime=r.time;
  const lit=r.phase==='lights'?Math.max(0,Math.min(5,Math.ceil(5-(r.countdown??0)))):0;
  lenses.forEach((m,i)=>{m.emissive.setHex(i<lit?0xff1810:0x170100);m.emissiveIntensity=i<lit?3:.18;});
  const state=r.phase==='finished'?'FINISH':r.control?.marshalSignal??(r.control?.safetyCar?'SC':(r.control?.yellowUntil??0)>r.time?'YELLOW':'GREEN');
  caution.select(track,r.phase==='racing'&&state==='GREEN'?activeIncident(r.control,r.time)?.station:undefined);
  if(now<lastExit||now-lastExit>=250||state!==last||phaseChanged||rewound){
   lastExit=now;const red=state==='RED'||r.phase==='lights';
   let blue=nearExit(r.cars.a.distance)||nearExit(r.cars.b.distance);
   for(let i=0;!blue&&i<(r.field?.length??0);i++)blue=nearExit(r.field![i].distance);
   if(exitLamps.PitExitStop)exitLamps.PitExitStop.emissiveIntensity=red?2.1:.035;
   if(exitLamps.PitExitGo)exitLamps.PitExitGo.emissiveIntensity=red?.035:2.1;
   if(exitLamps.PitExitBlue)exitLamps.PitExitBlue.emissiveIntensity=blue?2.1:.035;
  }
  if(state!==last){
   last=state;const ctx=board.ctx;ctx.fillStyle='#111817';ctx.fillRect(0,0,192,96);
   ctx.fillStyle=state==='GREEN'?'#26874b':(state==='FINISH'||state==='WHITE')?'#e4e7e3':state==='BLUE'?'#458bff':state==='RED'?'#ff5143':'#ffce2a';
   if(state==='FINISH'){for(let i=0;i<8;i++)for(let j=0;j<4;j++)if((i+j)%2===0)ctx.fillRect(i*24,j*24,24,24);}
   else{ctx.fillRect(0,0,192,96);ctx.fillStyle='#14241c';ctx.font='bold 42px Arial';ctx.textAlign='center';if(state==='DOUBLE YELLOW'){ctx.font='bold 34px Arial';ctx.fillText('DOUBLE',96,41);ctx.fillText('YELLOW',96,79);}
    else ctx.fillText(state,96,63);}
   ctx.fillStyle='rgba(0,0,0,.26)';
   for(let y=0;y<96;y+=4)ctx.fillRect(0,y,192,1);
   for(let x=0;x<192;x+=4)ctx.fillRect(x,0,1,96);
   board.map.needsUpdate=true;
  }
  if(!phaseChanged&&!rewound&&Math.floor(r.time)===lastSecond){
   updateTelevision(r,camera,now);updateWall(r,camera,now);return state;
  }
  lastSecond=Math.floor(r.time);
  televisionDirty=true;
  const ctx=tower.ctx;
  const count=2+(r.field?.length??0);
  for(const row of ranks){
   const i=row.index;
   row.distance=i<count?(i===0?r.cars.a:i===1?r.cars.b:r.field![i-2]).distance:-Infinity;
  }
  ranks.sort(byDistance);
  // The tower contains only the ten positions and driver codes. A race
  // clock tick or a GPS dot moving on another screen leaves its bitmap valid.
  let changed=count!==displayedCount;
  for(let i=0;i<Math.min(10,count);i++){
   if(displayedRanks[i]!==ranks[i].index)changed=true;
   displayedRanks[i]=ranks[i].index;
  }
  displayedCount=count;
  if(changed){
   ctx.fillStyle='#080e13';ctx.fillRect(0,0,192,768);
   ctx.fillStyle='#f0b948';ctx.fillRect(9,12,174,58);
   ctx.fillStyle='#171b20';ctx.font='bold 24px Arial';ctx.textAlign='center';ctx.fillText('RACE ORDER',96,50);
   for(let i=0;i<Math.min(10,count);i++){
    const y=84+i*66,row=ranks[i];
    ctx.fillStyle=i%2?'#1e2932':'#101b25';ctx.fillRect(9,y,174,62);
    ctx.fillStyle=row.color;ctx.fillRect(59,y+8,7,46);
    ctx.font='bold 35px Arial';ctx.fillStyle='#ccd3d6';ctx.textAlign='right';ctx.fillText(String(i+1),53,y+44);
    ctx.font='bold 43px Arial';ctx.fillStyle='#fff9ed';ctx.textAlign='left';ctx.fillText(row.code,74,y+46);
   }
   if(british && count<7){
    ctx.strokeStyle='#58d4d3';ctx.lineWidth=3;ctx.beginPath();
    outline.forEach((p,i)=>{const x=12+(p.x-minX)*scale*.83,y=390+(p.z-minZ)*scale*.85;if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
    ctx.closePath();ctx.stroke();ctx.fillStyle='#e8d9a4';ctx.font='bold 19px monospace';ctx.fillText('SILVERSTONE',12,708);
   }
   tower.map.needsUpdate=true;
  }
  updateTelevision(r,camera,now);
  updateWall(r,camera,now);return state;
 },dispose(){
  if(disposed)return;
  disposed=true;
  for(const s of screens){s.removeFromParent();s.geometry.dispose();}
  for(const face of towerFaces){face.removeFromParent();face.geometry.dispose();}
  screens.length=towerFaces.length=lenses.length=0;
  delete exitLamps.PitExitStop;delete exitLamps.PitExitGo;delete exitLamps.PitExitBlue;
  support.dispose();imageMaterial.dispose();towerMaterial.dispose();
  for(const texture of textures)texture.dispose();
 }};
}
