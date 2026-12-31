import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import type {CircuitLand} from './circuit-land';
import type {RenderRace} from './scene';
import type {Track} from './track';
import {marshalZone,marshalZoneVertex} from './marshal-zone';
import {activeIncident} from './race-control';
import {constructors,opponents,playerEntry} from './grid';


// One shared program for both Bloodshot castings. Only the LED faces sample
// the live bitmap. The housing, lamps and fasteners keep their own finishes.
function displayMaterial(map:T.Texture,night:boolean){
 const material=new T.MeshStandardMaterial({map,vertexColors:true});
 material.name='Live circuit display';
 material.onBeforeCompile=shader=>{
  shader.vertexShader='attribute vec4 _surface;varying vec4 screenFinish;\n'+shader.vertexShader
   .replace('#include <uv_vertex>',`#include <uv_vertex>
    float kind=floor(_surface.w*255.+.5);
    screenFinish=vec4(_surface.rgb,step(9.5,kind));
    if(kind==10.||kind==11.)vMapUv.x=(vMapUv.x+kind-10.)*.5;`);
  shader.fragmentShader='varying vec4 screenFinish;\n'+shader.fragmentShader
   .replace('#include <map_fragment>',`
    vec3 diodes=vec3(0.);
    if(screenFinish.w>.5){
     diodes=texture2D(map,vMapUv,-.34).rgb;
     diffuseColor.rgb=vec3(.009,.013,.016);
    }`)
   .replace('#include <roughnessmap_fragment>','float roughnessFactor=screenFinish.r;')
   .replace('#include <metalnessmap_fragment>','float metalnessFactor=screenFinish.g;')
   .replace('#include <emissivemap_fragment>',`
    totalEmissiveRadiance=diodes*${night?'1.45':'1.05'}+diffuseColor.rgb*screenFinish.b*${night?'8.':'2.5'};`);
 };
 material.customProgramCacheKey=()=>'live-display-'+night;
 return material;
}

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
 const faces:T.PlaneGeometry[]=[];
 function display(x:number,z:number,width:number,h:number,heading:number){
  faces.push(new T.PlaneGeometry(width,h).rotateY(heading).translate(x,heightAt(station)+8.7,z));
 }
 const towerOffset=-track.PIT_SIDE*18;
 const centre=track.pointAt(station,towerOffset);
 for(const side of [-1,1]){
  const q=track.pointAt(station,towerOffset-side*1.72);
  display(q.x,q.z,3.62,13.8,yaw+side*Math.PI/2);
  display(centre.x+side*1.92*t.x,centre.z+side*1.92*t.z,3.24,13.8,yaw+(side<0?Math.PI:0));
 }
 const towerFaces=new T.Mesh(mergeGeometries(faces),towerMaterial);
 for(const face of faces)face.dispose();
 towerFaces.name='Timing tower faces';scene.add(towerFaces);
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
 const start=make(512,64);
 start.map.flipY=false;
 let bridge=false,lapOnScreen=-1,lapsOnScreen=-1,leaderOnScreen='',statusOnScreen='';
 const structures:T.Mesh[]=[];
 function install(root:T.Group,kit:T.Group,land:CircuitLand){
  const gantry=kit.getObjectByName('timing'),wall=kit.getObjectByName('video-wall');
  if(!(gantry instanceof T.Mesh)||!(wall instanceof T.Mesh))return;
  bridge=true;
  live.map.flipY=false;
  const frame=new T.Mesh(gantry.geometry,displayMaterial(start.map,!!track.night));
  const foot=track.pointAt(.5,0),direction=track.tangentAt(.5);
  frame.name='Timing bridge';
  frame.position.set(foot.x,heightAt(0),foot.z);
  frame.rotation.y=Math.atan2(-direction.x,-direction.z);
  structures.push(frame);root.add(frame);
  const screen=displayMaterial(live.map,!!track.night);
  for(const mesh of screens){
   if(mesh.material===imageMaterial){
    const tv=new T.Mesh(wall.geometry,screen);
    tv.name='Circuit video wall';
    const p=mesh.position;
    tv.position.set(p.x,land.ground(p.x,p.z)??p.y-6.9,p.z);
    land.develop(p.x,p.z,5.3);
    tv.rotation.copy(mesh.rotation);
    structures.push(tv);root.add(tv);
   }
   // The two simple fallback shapes remain available without the model kit.
   mesh.removeFromParent();mesh.geometry.dispose();
  }
  screens.length=0;
 }
 function updateBridge(lap:number,laps:number,leader:string,state:string){
  if(!bridge)return;
  const winner=state==='FINISH'||state==='GREEN'&&lap!==laps?leader:'';
  if(lap===lapOnScreen&&laps===lapsOnScreen&&winner===leaderOnScreen&&state===statusOnScreen)return;
  lapOnScreen=lap;lapsOnScreen=laps;leaderOnScreen=winner;statusOnScreen=state;
  const c=start.ctx;
  c.fillStyle='#06090d';c.fillRect(0,0,512,64);
  c.textAlign='center';c.font='bold 46px monospace';
  if(state==='FINISH'){
   for(let i=0;i<16;i++)for(let j=0;j<4;j++){
    c.fillStyle=(i+j)%2?'#edf5ff':'#06090d';c.fillRect(i*16,j*16,16,16);
   }
  }else{
   c.fillStyle='#ffc653';c.fillText('LAP '+lap+'/'+laps,128,48,232);
  }
  const caution=state!=='GREEN'&&state!=='FINISH'&&state!=='GRID';
  if(caution){
   c.fillStyle=state==='RED'?'#ff3923':state==='BLUE'?'#339aff':state==='WHITE'?'#ffffff':'#ffbf17';
   c.fillRect(259,0,253,64);
   c.fillStyle='#0b0b0b';
   c.fillText(state,384,48,230);
  }else if(state==='GREEN'&&lap===laps){
   c.fillStyle='#faffff';c.fillText('LAST LAP',384,48,232);
  }else{
   c.fillStyle=state==='GRID'?'#ffd072':'#8affbd';
   c.fillText(state==='GRID'?'GRID':'P1 '+leader,384,48,230);
  }
  c.fillStyle='rgba(0,0,0,.25)';
  for(let y=0;y<64;y+=4)c.fillRect(0,y,512,1);
  start.map.needsUpdate=true;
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
  code,index,distance:0,finish:Infinity,color:constructors[team][team==='Mercedes'||team==='Red Bull Racing'?1:0],
 }));
 const displayedRanks=new Int16Array(10).fill(-1);let displayedCount=-1;
 const leaderRoute=new Path2D();
 const originX=384-(Math.max(...outline.map(p=>p.x))+minX)*scale/2;
 const originZ=130-(Math.max(...outline.map(p=>p.z))+minZ)*scale/2;
 const routeX=(x:number)=>originX+x*scale,routeZ=(z:number)=>originZ+z*scale;
 outline.forEach((p,i)=>{if(i)leaderRoute.lineTo(routeX(p.x),routeZ(p.z));else leaderRoute.moveTo(routeX(p.x),routeZ(p.z));});
 leaderRoute.closePath();
 const entry=(r:RenderRace,i:number)=>i===0?r.cars.a:i===1?r.cars.b:r.field?.[i-2];
 const currentLap=(laps:number)=>Math.min(laps,Math.floor(Math.max(0,ranks[0].distance)/track.LENGTH)+1);
 const nearExit=(d:number)=>track.wrap(track.PIT_EXIT-d)<120;
 const byPlace=(a:typeof ranks[number],b:typeof ranks[number])=>a.finish-b.finish||b.distance-a.distance;
 let lastExit=-Infinity,lastTelevision=-Infinity,televisionDirty=true,previousPhase='',previousTime=-Infinity,disposed=false;
 function televisionDue(camera:T.Vector3,now:number){
  if(lastTelevision===-Infinity)return true;
  if(now>=lastTelevision&&now-lastTelevision<500)return false;
  for(const site of televisionSites)if(site.distanceToSquared(camera)<600**2)return true;
  return false;
 }
 function updateTelevision(r:RenderRace,camera:T.Vector3,now:number){
  if(!televisionDirty||!televisionDue(camera,now))return;
  televisionDirty=false;
  lastTelevision=now;
  const c=live.ctx,laps=r.laps??1;
  c.fillStyle='#10171d';c.fillRect(0,0,512,224);
  c.fillStyle='#bd1634';c.fillRect(0,0,512,34);
  c.textAlign='left';c.fillStyle='#fff';c.font='bold 22px Arial';c.fillText(track.name.toUpperCase(),11,25,306);
  c.textAlign='right';c.font='bold 21px monospace';
  const status=r.phase==='lights'||r.phase==='lobby'?'GRID':last==='GREEN'?'LAP '+currentLap(laps)+'/'+laps:last;
  c.fillText(status,501,25,176);
  // Give the landscape screen its own typography and speed column. Only
  // update the bitmap when the camera can see one of the video walls.
  for(let i=0;i<Math.min(5,displayedCount);i++){
   const y=39+i*37,row=ranks[i],car=entry(r,row.index);
   if(!car)continue;
   c.fillStyle=i%2?'#1b2432':'#273140';c.fillRect(6,y,246,34);
   c.fillStyle=i?'#eff2fa':'#ffd554';c.font='bold 25px Arial';c.textAlign='right';c.fillText(String(i+1),35,y+26);
   c.fillStyle=row.color;c.fillRect(47,y+4,7,26);
   c.textAlign='left';c.font='bold 26px Arial';c.fillStyle='#fff';c.fillText(row.code,64,y+26);
   c.textAlign='right';c.font='bold 18px monospace';c.fillStyle='#bcdae4';
   c.fillText(car.finishTime!=null?'FIN':car.pit&&car.pit!=='none'?'PIT':Math.round(car.speed*3.6)+' KM/H',244,y+24);
  }
  c.lineWidth=4;c.lineJoin='round';c.strokeStyle='#adbbc9';c.stroke(leaderRoute);
  for(let i=displayedCount-1;i>=0;i--){
   const row=ranks[i],car=entry(r,row.index);
   if(!car||car.finishTime!=null&&i>0)continue;
   track.pointAt(car.distance,0,dot);
   const hero=row.index<2||!i;
   c.fillStyle=row.color;c.strokeStyle=!i?'#ffcf3c':'#0a0e16';c.lineWidth=hero?2:1;
   c.beginPath();c.arc(routeX(dot.x),routeZ(dot.z),hero?6:3,0,2*Math.PI);c.fill();c.stroke();
  }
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
 const textures=[monitors.map,live.map,tower.map,board.map,start.map];
 return {textures,install,bind(m:T.MeshStandardMaterial){
  if(m.name.startsWith('GridLens'))lenses[Number(m.name.slice(8))]=m;
  if(m.name==='TimingScreen'){
   m.color.set('#ffffff');m.emissive.set('#ffffff');m.map=monitors.map;m.emissiveMap=monitors.map;m.emissiveIntensity=.74;
   // Garage carts and the pit wall share four atlas cells. In Belgium
   // the viewer sees the reverse of the cart's screen. Mirror only that
   // cell so the strategy feed never swaps with telemetry.
   if(track.PIT_SIDE>0){
    m.onBeforeCompile=shader=>{
     shader.fragmentShader=shader.fragmentShader
      .replace('#include <map_fragment>',`vec2 displayUV=vMapUv;
       if(!gl_FrontFacing)displayUV.x=floor(displayUV.x*2.)+.5-displayUV.x;
       ${T.ShaderChunk.map_fragment.replaceAll('vMapUv','displayUV')}`)
      .replace('#include <emissivemap_fragment>',T.ShaderChunk.emissivemap_fragment.replaceAll('vEmissiveMapUv','displayUV'));
    };
    m.customProgramCacheKey=()=>'cart-display';
   }
  }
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
 },update(r:RenderRace,camera:T.Vector3,now:number,chequered=false){
  if(disposed)return last;
  for(const model of structures){
   const limit=model===structures[0]?780:580;
   model.visible=model.position.distanceToSquared(camera)<limit*limit;
  }
  const phaseChanged=r.phase!==previousPhase,rewound=r.time<previousTime;
  if(rewound||phaseChanged&&(r.phase==='lobby'||r.phase==='lights')){
   trace.fill(0);traceIndex=0;lastWall=lastTelevision=-Infinity;
  }
  previousPhase=r.phase;previousTime=r.time;
  const lit=r.phase==='lights'?Math.max(0,Math.min(5,Math.ceil(5-(r.countdown??0)))):0;
  lenses.forEach((m,i)=>{m.emissive.setHex(i<lit?0xff1810:0x170100);m.emissiveIntensity=i<lit?3:.18;});
  const state=chequered||r.phase==='finished'?'FINISH':r.control?.marshalSignal??(r.control?.safetyCar?'SC':(r.control?.yellowUntil??0)>r.time?'YELLOW':'GREEN');
  caution.select(track,r.phase==='racing'&&state==='GREEN'?activeIncident(r.control,r.time)?.station:undefined);
  if(now<lastExit||now-lastExit>=250||state!==last||phaseChanged||rewound){
   lastExit=now;const red=state==='RED'||r.phase==='lights';
   let blue=nearExit(r.cars.a.distance)||nearExit(r.cars.b.distance);
   for(let i=0;!blue&&i<(r.field?.length??0);i++)blue=nearExit(r.field![i].distance);
   if(exitLamps.PitExitStop)exitLamps.PitExitStop.emissiveIntensity=red?2.1:.035;
   if(exitLamps.PitExitGo)exitLamps.PitExitGo.emissiveIntensity=red?.035:2.1;
   if(exitLamps.PitExitBlue)exitLamps.PitExitBlue.emissiveIntensity=blue?2.1:.035;
  }
  const signalChanged=state!==last;
  if(signalChanged){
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
  const lead=ranks[0].index;
  const car=entry(r,lead);
  // A second finisher can take P1 on corrected time inside the same
  // second. Refresh the photo finish immediately even in slow motion.
  const resultsChanged=state==='FINISH'&&ranks.some(row=>row.finish!==(entry(r,row.index)?.finishTime??Infinity));
  const lapChanged=car&&Math.floor(Math.max(0,car.distance)/track.LENGTH)!==Math.floor(Math.max(0,ranks[0].distance)/track.LENGTH);
  if(!phaseChanged&&!rewound&&!signalChanged&&!lapChanged&&!resultsChanged&&(!bridge||lapsOnScreen===(r.laps??1))&&Math.floor(r.time)===lastSecond){
   updateTelevision(r,camera,now);updateWall(r,camera,now);return state;
  }
  lastSecond=Math.floor(r.time);
  televisionDirty=true;
  const ctx=tower.ctx;
  const count=2+(r.field?.length??0);
  for(const row of ranks){
   const car=entry(r,row.index);
   row.distance=car?.distance??-Infinity;
   row.finish=car?.finishTime??Infinity;
  }
  // Beyond the stripe the picture keeps moving. Preserve official finish
  // order, including penalties, on both the tower and the video walls.
  ranks.sort(byPlace);
  const laps=r.laps??1;
  updateBridge(currentLap(laps),laps,ranks[0].code,
   r.phase==='lights'||r.phase==='lobby'?'GRID':state);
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
  towerFaces.removeFromParent();towerFaces.geometry.dispose();
  // The circuit root owns Bloodshot geometry and display materials.
  screens.length=structures.length=lenses.length=0;
  delete exitLamps.PitExitStop;delete exitLamps.PitExitGo;delete exitLamps.PitExitBlue;
  support.dispose();imageMaterial.dispose();towerMaterial.dispose();
  for(const texture of textures)texture.dispose();
 }};
}
