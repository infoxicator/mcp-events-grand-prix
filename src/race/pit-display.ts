import * as T from 'three';
import {grid} from './grid';
import {teamName} from './branding';
import {circuitHeight} from './elevation';
import {cornerLocked,garageBay,pitBox,serviceClock,servicePhase,type Constructor,type PitTelemetry} from './pit-service';
import type {Track} from './track';

const stages={
 'Ready':['READY','#bbc9d2'],'Box now':['BOX','#ffbc26'],'Jacks up':['LIFT','#ff5442'],
 'Wheel guns':['GUNS','#ff5442'],'Wheels off':['OFF','#ff5442'],'New tyres':['FIT','#ff5442'],
 'Torquing':['LOCK','#ff5442'],'Repairs':['REPAIR','#ff5442'],'Jacks down':['DROP','#ff5442'],
 'Stand by':['WAIT','#ff5442'],'Hold for traffic':['HOLD','#ff3321'],'Release':['GO','#56ee82'],
};
const order=Object.keys(stages) as (keyof typeof stages)[];

/** All eleven garages share a static type sheet. Elapsed time, driver,
 * service phase and torque lights occupy four numbers per board. Neither
 * scrubbing nor changing the clock uploads a canvas during a stop. */
export function pitDisplays(root:T.Group,track:Track){
 const teams=Object.keys(garageBay) as Constructor[];
 const drivers=teams.map(team=>grid.filter(d=>d.constructorId===team));
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=1024;
 const c=canvas.getContext('2d')!;
 c.setTransform(2,0,0,2,0,0);c.fillStyle='#0a1119';c.fillRect(0,0,256,512);
 for(const [i,name] of teams.entries()){
  c.fillStyle='#c5d6df';c.font='bold 16px Arial';c.textAlign='left';
  c.fillText(teamName(name).toUpperCase(),7,15+i*20,161);
  c.textAlign='center';c.fillStyle='#fff';
  drivers[i].forEach((d,j)=>c.fillText(d.code,191+43*j,15+i*20,39));
 }
 c.textAlign='center';c.font='bold 39px monospace';c.fillStyle='#f2fcfd';
 const alphabet='0123456789.—';
 for(let i=0;i<alphabet.length;i++)c.fillText(alphabet[i],16+i%8*32,257+Math.floor(i/8)*48);
 for(const [i,key] of order.entries()){
  const [label,ink]=stages[key],x=i%3*84,y=320+Math.floor(i/3)*38;
  c.fillStyle=ink;c.fillRect(x+1,y+1,82,36);
  c.fillStyle='#09131a';c.font='bold 22px Arial';c.fillText(label,x+42,y+27,78);
 }
 c.fillStyle='#bdcdd4';c.font='bold 14px monospace';
 for(let i=0;i<4;i++)c.fillText(['FL','FR','RL','RR'][i],32+i*64,496);
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;map.flipY=false;
 const geometry=new T.PlaneGeometry(1.30,.46);
 const state=new T.InstancedBufferAttribute(new Float32Array(teams.length*4),4).setUsage(T.DynamicDrawUsage);
 geometry.setAttribute('pitState',state);
 const material=new T.MeshBasicMaterial({map,side:T.DoubleSide,toneMapped:false});
 material.onBeforeCompile=shader=>{
  const varyings='flat varying float boardDigits[6]; flat varying vec4 boardState; flat varying float bay;\n';
  shader.vertexShader='attribute vec4 pitState;\n'+varyings+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   boardState=pitState;
   bay=float(gl_InstanceID);
   // Build the six clock cells once per vertex.
   int hundredths=int(pitState.x);
   int dotAt=hundredths<1000?1:(hundredths<10000?2:3);
   int divisor=dotAt==1?100:(dotAt==2?1000:10000);
   for(int i=0;i<6;i++){
    float digit=float(hundredths/divisor%10);
    boardDigits[i]=i==dotAt?10.:(i>dotAt+2?12.:(hundredths<0?11.:digit));
    if(i!=dotAt&&divisor>1)divisor/=10;
   }`);
  shader.fragmentShader=varyings+shader.fragmentShader
   .replace('#include <map_fragment>',`
    vec2 p=vec2((gl_FrontFacing?vMapUv.x:1.-vMapUv.x)*256.,(1.-vMapUv.y)*96.);
    vec2 sheet=vec2(254.,507.);
    vec2 scale=vec2(256.,512.);
    // Adjacent digits need independent atlas cells but continuous
    // derivatives. Otherwise their boundaries select the coarsest mip.
    vec2 dx=dFdx(p)/scale,dy=dFdy(p)/scale;
    if(p.y<20.){
     if(p.x<170.)sheet=vec2(p.x,p.y+bay*20.);
     if(p.x>=210.&&boardState.w>=0.)sheet=vec2(p.x-41.+boardState.w*43.,p.y+bay*20.);
    }else if(p.y<68.){
     if(p.x>=5.&&p.x<149.){
      int column=int((p.x-5.)/24.);
      float glyph=boardDigits[column];
      sheet=vec2(mod(glyph,8.)*32.+4.+mod(p.x-5.,24.),220.+floor(glyph/8.)*48.+p.y-20.);
     }else if(p.x>=164.&&p.x<248.&&p.y>=25.&&p.y<63.){
      sheet=vec2(mod(boardState.y,3.)*84.+p.x-164.,320.+floor(boardState.y/3.)*38.+p.y-25.);
     }
    }else if(p.y>=76.)sheet=vec2(p.x,480.+p.y-76.);
    diffuseColor.rgb=textureGrad(map,sheet/scale,dx,dy).rgb;
    if(p.y>=68.&&p.y<75.&&abs(mod(p.x,64.)-32.)<27.){
     bool locked=(int(boardState.z)&(1<<int(p.x/64.)))!=0;
     diffuseColor.rgb=locked?vec3(.11,.92,.24):vec3(.058,.082,.10);
    }
   `);
 };
 material.customProgramCacheKey=()=>'garage-timing';
 const mesh=new T.InstancedMesh(geometry,material,teams.length);mesh.name='Garage service clocks';
 const matrix=new T.Matrix4();
 for(const [i,name] of teams.entries()){
  const d=pitBox(track,name),t=track.tangentAt(d),point=track.pointAt(d,20.84*track.PIT_SIDE);
  matrix.makeRotationY(Math.atan2(t.x,t.z)+track.PIT_SIDE*Math.PI/2);
  matrix.setPosition(point.x,circuitHeight(track.id,d)+2.879,point.z);mesh.setMatrixAt(i,matrix);
  state.setXYZW(i,-1,0,0,-1);
 }
 mesh.computeBoundingSphere();root.add(mesh);
 const range=(mesh.boundingSphere!.radius+180)**2;
 return {mesh,update(team:Constructor,camera:T.Vector3,car?:PitTelemetry,driver?:string){
  const i=teams.indexOf(team);
  if(i===0)mesh.visible=camera.distanceToSquared(mesh.boundingSphere!.center)<range;
  if(!car&&state.getY(i)===0)return;
  const stage=car?order.indexOf(servicePhase(car)):0;
  const time=car&&(car.pit==='stopped'||car.pit==='exit')?Math.round((car.pitTime??0)*100):-1;
  const clock=car?serviceClock(car):0;
  const slot=driver===drivers[i][0]?.code?0:driver===drivers[i][1]?.code?1:-1;
  let ready=0;
  if(car?.pit==='exit')ready=15;
  else if(car?.pit==='stopped')for(let j=0;j<4;j++)if(cornerLocked(clock,j))ready|=1<<j;
  if(time===state.getX(i)&&stage===state.getY(i)&&ready===state.getZ(i)&&slot===state.getW(i))return;
  state.setXYZW(i,time,stage,ready,slot);state.needsUpdate=true;
 }};
}
