import * as THREE from 'three';
import {replayBounds,visitReplayCars,type ReplayMap} from './replay-map';
import {MeshResources} from './mesh-resources';
import type {ReplayDriver,ReplayPoint,ReplayTiming} from './replay';
import type {ReplayMotion} from './replay-motion';

export function createReplayScene(canvas:HTMLCanvasElement,race:ReplayTiming,positions:ReplayMotion):ReplayMap{
 const bounds=replayBounds(positions.track);
 if(!bounds)throw new Error('Recorded circuit outline is unavailable.');
 const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
 renderer.setPixelRatio(Math.min(2,globalThis.devicePixelRatio||1));
 const world=new THREE.Scene();
 const camera=new THREE.PerspectiveCamera(35,1,.1,400);
 const {left,right,bottom,top,base}=bounds;
 const scale=24/Math.max(right-left,top-bottom),centreX=(left+right)/2,centreY=(bottom+top)/2;
 const rotate=top-bottom>right-left;
 const normalize=([x,y,z]:ReplayPoint,out:THREE.Vector3)=>{
  const dx=(x-centreX)*scale,dy=(y-centreY)*scale;
  return out.set(rotate?dy:dx,(z-base)*scale,rotate?-dx:dy);
 };
 const points=positions.track.map(point=>normalize(point,new THREE.Vector3()));
 const route=new THREE.CatmullRomCurve3(points,true);
 const road=new THREE.Mesh(new THREE.TubeGeometry(route,points.length*2,.115,5,true),new THREE.MeshStandardMaterial({color:0x242e3b,roughness:.85}));
 world.add(road);
 const trackLift=new THREE.Vector3(0,.116,0);
 const centerline=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points.map(p=>p.clone().add(trackLift))),new THREE.LineBasicMaterial({color:0x798c9b}));
 world.add(centerline);
 const start=new THREE.Mesh(new THREE.BoxGeometry(.10,.04,.33),new THREE.MeshBasicMaterial({color:0xf3f7f9}));
 start.position.copy(points[0]);start.position.y+=.125;
 const tangent=route.getTangent(0);
 start.rotation.y=-Math.atan2(tangent.z,tangent.x);
 world.add(start);
 const grid=new THREE.GridHelper(95,55,0x25353d,0x21333d);
 grid.position.y=-.22;world.add(grid);
 world.add(new THREE.HemisphereLight(0xe9f5ff,0x4c6570,2.3));
 const light=new THREE.DirectionalLight(0xe4f5ff,2);
 light.position.set(9,16,-15);world.add(light);
 const geometry=new THREE.BoxGeometry(.29,.14,.16);
 const cars=new Map(race.drivers.map(driver=>{
  const car=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:driver.color,emissive:driver.color,emissiveIntensity:.3}));
  world.add(car);car.visible=false;
  return [driver.number,{car,lastFrame:-1}] satisfies [number,{car:typeof car;lastFrame:number}];
 }));
 const highlight=new THREE.Mesh(new THREE.RingGeometry(.21,.253,30),new THREE.MeshBasicMaterial({color:0xf1ffff,side:THREE.DoubleSide}));
 highlight.rotation.x=-Math.PI/2;world.add(highlight);
 let previousWidth=0,previousHeight=0,previousRatio=renderer.getPixelRatio();
 let disposed=false,contextLost=false,lastTime=-Infinity,frame=0,time=0;
 const next=new THREE.Vector3(),prior=new THREE.Vector3();
 const drawCar=(driver:ReplayDriver,point:ReplayPoint,focus:boolean)=>{
  const entry=cars.get(driver.number)!;
  const {car}=entry;
  normalize(point,next);
  if(entry.lastFrame===frame-1&&time>=lastTime&&time-lastTime<1500)prior.copy(car.position);
  else{
   const sample=positions.point(driver.number,Math.max(0,time-100));
   if(sample)normalize(sample,prior);
   else prior.copy(next);
   if(lastTime!==time)car.rotation.y=0;
  }
  const dx=next.x-prior.x,dz=next.z-prior.z;
  if(dx*dx+dz*dz>.0005)car.rotation.y=-Math.atan2(dz,dx);
  car.position.copy(next);car.position.y+=.21;
  entry.lastFrame=frame;car.visible=true;
  if(focus){highlight.visible=true;highlight.position.copy(next);highlight.position.y+=.145;}
 };
 const lost=(event:Event)=>{event.preventDefault();contextLost=true;};
 const restored=()=>{contextLost=false;};
 canvas.addEventListener('webglcontextlost',lost);
 canvas.addEventListener('webglcontextrestored',restored);
 return {draw(now,selected){
  if(disposed||contextLost)return;
  const {clientWidth:w,clientHeight:h}=canvas;
  if(!w||!h)return;
  const ratio=Math.min(2,globalThis.devicePixelRatio||1);
  if(ratio!==previousRatio){renderer.setPixelRatio(ratio);previousRatio=ratio;}
  if(w!==previousWidth||h!==previousHeight){
   previousWidth=w;previousHeight=h;
   renderer.setSize(w,h,false);
   camera.aspect=w/h;
   const zoom=Math.max(1,1.25/camera.aspect);
   camera.far=Math.max(400,60*zoom);
   camera.position.set(3*zoom,33*zoom,25*zoom);
   camera.lookAt(0,0,0);camera.updateProjectionMatrix();
  }
  time=now;frame++;
  highlight.visible=false;
  visitReplayCars(race,positions,time,selected,drawCar);
  for(const {car,lastFrame} of cars.values())if(lastFrame!==frame)car.visible=false;
  lastTime=time;
  renderer.render(world,camera);
 },dispose(){
  if(disposed)return;
  disposed=true;
  canvas.removeEventListener('webglcontextlost',lost);
  canvas.removeEventListener('webglcontextrestored',restored);
  new MeshResources().collect(world).dispose();
  world.clear();cars.clear();renderer.dispose();
  if(!contextLost)renderer.forceContextLoss();
 }};
}
