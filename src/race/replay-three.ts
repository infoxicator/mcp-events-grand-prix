import * as T from 'three';
import {visitReplayCars,type ReplayCamera,type ReplayMap} from './replay-map';
import {replayCircuit,replayOverview,replayProjection} from './replay-circuit';
import {replayTrails} from './replay-trails';
import {MeshResources} from './mesh-resources';
import {embeddedGLB} from './embedded-glb';
import timingCar from './assets/circuits/timing-car.glb.gz?url';
import type {ReplayDriver,ReplayPoint,ReplayTiming} from './replay';
import type {ReplayMotion} from './replay-motion';

/** A directional marker gives the map a useful first frame while the compact
 * Bloodshot car loads. Both draw the entire field in one instanced pass. */
function fieldMesh(count:number){
 const marker=new T.ConeGeometry(1.16,4.8,6).rotateX(Math.PI/2).translate(0,.8,0);
 const n=marker.getAttribute('position').count;
 marker.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(n*3).fill(1),3));
 marker.setAttribute('_surface',new T.Float32BufferAttribute(new Float32Array(n*4).fill(7/255),4));
 const material=new T.MeshLambertMaterial({vertexColors:true});
 material.onBeforeCompile=shader=>{
  shader.vertexShader='attribute vec4 _surface;\n'+shader.vertexShader.replace('#include <color_vertex>',`
   #include <color_vertex>
   // Keep carbon, tyres and the driver independent of the constructor paint.
   vColor.rgb=color.rgb*mix(vec3(1.),instanceColor,step(6.5/255.,_surface.w));
   vColor.rgb+=color.rgb*_surface.z*1.35;
  `);
 };
 const field=new T.InstancedMesh(marker,material,Math.max(1,count));
 field.name='Historical field';field.frustumCulled=false;field.count=0;
 field.instanceMatrix.setUsage(T.DynamicDrawUsage);
 field.setColorAt(0,new T.Color(0xffffff));field.instanceColor!.setUsage(T.DynamicDrawUsage);
 return field;
}

export function createReplayScene(canvas:HTMLCanvasElement,race:ReplayTiming,positions:ReplayMotion):ReplayMap{
 const {project,points}=replayProjection(positions.track);
 const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true});
 renderer.setPixelRatio(Math.min(2,globalThis.devicePixelRatio||1));
 const world=new T.Scene(),camera=new T.PerspectiveCamera(35,1,.018,400);
 const deck=replayCircuit(points);
 world.add(deck);
 const grid=new T.GridHelper(90,90,0x325566,0x284452);
 grid.material.transparent=true;grid.material.opacity=.40;
 grid.position.y=-.21;world.add(grid);
 const trails=replayTrails(race.drivers.length,positions,project);
 world.add(trails.mesh);
 world.add(new T.HemisphereLight(0xe9f5ff,0x667582,2.12));
 const light=new T.DirectionalLight(0xfff1de,2.46);
 light.position.set(9,16,-15);world.add(light);
 const field=fieldMesh(race.drivers.length);
 const shadows=new T.InstancedMesh(new T.CircleGeometry(1,12).rotateX(-Math.PI/2),
  new T.MeshBasicMaterial({color:0x03080d,transparent:true,opacity:.57,depthWrite:false}),field.instanceMatrix.count);
 shadows.instanceMatrix.setUsage(T.DynamicDrawUsage);shadows.frustumCulled=false;
 const cars=new Map(race.drivers.map(driver=>[driver.number,{
  color:new T.Color(driver.color).multiplyScalar(1.25),position:new T.Vector3(),yaw:0,lastFrame:-1,
 }]));
 const highlight=new T.Mesh(new T.RingGeometry(.87,1,48).rotateX(-Math.PI/2),
  new T.MeshBasicMaterial({color:0xf5ffff,transparent:true,opacity:.95,depthWrite:false,depthTest:false}));
 highlight.renderOrder=3;
 world.add(field,shadows,highlight);
 const tag=canvas.parentElement?document.createElement('span'):undefined;
 if(tag){
  tag.className='history-marker';tag.setAttribute('aria-hidden','true');
  canvas.parentElement!.append(tag);
 }
 const loading=new AbortController();
 let previousWidth=0,previousHeight=0,previousRatio=renderer.getPixelRatio();
 let disposed=false,contextLost=false,lastTime=-Infinity,frame=0,time=0;
 let mode:ReplayCamera='overview',driverNumber=0,modelScale=.06,showCourse=true;
 let focus:ReturnType<typeof cars.get>,focusDriver:ReplayDriver|undefined;
 const next=new T.Vector3(),prior=new T.Vector3(),screen=new T.Vector3(),forward=new T.Vector3();
 const transform=new T.Object3D(),target=new T.Vector3(),overview=new T.Vector3();
 const drawCar=(driver:ReplayDriver,point:ReplayPoint,selected:boolean)=>{
  const entry=cars.get(driver.number)!;
  project(point,next);
  if(entry.lastFrame===frame-1&&time>=lastTime&&time-lastTime<1500)prior.copy(entry.position);
  else{
   const sample=positions.point(driver.number,Math.max(0,time-120));
   if(sample)project(sample,prior);else prior.copy(next);
   entry.yaw=0;
  }
  const dx=next.x-prior.x,dz=next.z-prior.z;
  if(dx*dx+dz*dz>1e-9)entry.yaw=Math.atan2(dx,dz);
  entry.lastFrame=frame;entry.position.copy(next);
  if(showCourse||mode!=='chase')trails.add(driver.number,time,next,entry.color,modelScale*(selected?1.47:.94));
  const slot=field.count++;
  transform.position.copy(next);transform.position.y+=.008;
  transform.rotation.set(0,entry.yaw,0);
  transform.scale.setScalar(modelScale);
  transform.updateMatrix();field.setMatrixAt(slot,transform.matrix);field.setColorAt(slot,entry.color);
  transform.scale.set(modelScale*1.2,1,modelScale*2.9);
  transform.position.y-=.002;transform.updateMatrix();
  shadows.setMatrixAt(slot,transform.matrix);
  if(selected){focus=entry;focusDriver=driver;}
 };
 function placeCamera(){
  if(!focus||mode==='overview'){
   // A retired or missing driver leaves a usable overview of the remaining field.
   camera.position.copy(overview);target.set(0,0,0);camera.fov=35;
  }else{
   target.copy(focus.position);
   if(mode==='follow'){
    camera.position.copy(target);camera.position.x+=.48;camera.position.y+=2.98;camera.position.z+=1.85;
    camera.fov=40;
   }else{
    // Use a wider time baseline for the virtual crane than the car wheels.
    // This avoids framing jitters on quantized positions or wide frame gaps.
    const p=positions.point(driverNumber,Math.max(0,time-290));
    if(p)forward.subVectors(target,project(p,prior)).setY(0);else forward.set(0,0,0);
    if(forward.lengthSq()<.000001)forward.set(Math.sin(focus.yaw),0,Math.cos(focus.yaw));
    else forward.normalize();
    camera.position.copy(target).addScaledVector(forward,-.46);
    camera.position.y+=.195;target.addScaledVector(forward,.24);target.y+=.021;
    camera.fov=43;
   }
  }
  camera.lookAt(target);camera.updateProjectionMatrix();camera.updateMatrixWorld();
  highlight.visible=!!focus&&mode!=='chase';
  if(focus&&focusDriver){
   highlight.position.copy(focus.position);highlight.position.y+=.015;
   highlight.scale.setScalar(modelScale*3.35);
   if(tag){
    screen.copy(focus.position).project(camera);
    const x=T.MathUtils.clamp((screen.x+1)*previousWidth*.5,24,Math.max(24,previousWidth-24));
    const y=T.MathUtils.clamp((1-screen.y)*previousHeight*.5-19,21,previousHeight-5);
    tag.style.transform='translate('+x.toFixed(1)+'px,'+y.toFixed(1)+'px) translate(-50%,-100%)';
    if(tag.textContent!==focusDriver.code){
     tag.textContent=focusDriver.code;tag.style.setProperty('--driver-color',focusDriver.color);
    }
   }
  }
  if(tag)tag.hidden=!highlight.visible;
 }
 function draw(now:number,selected:number){
  if(disposed||contextLost)return;
  const {clientWidth:w,clientHeight:h}=canvas;
  if(!w||!h)return;
  const ratio=Math.min(2,globalThis.devicePixelRatio||1);
  if(ratio!==previousRatio){renderer.setPixelRatio(ratio);previousRatio=ratio;}
  if(w!==previousWidth||h!==previousHeight){
   previousWidth=w;previousHeight=h;renderer.setSize(w,h,false);
   camera.aspect=w/h;camera.fov=35;
   overview.copy(replayOverview(camera,points));
   camera.far=Math.max(80,overview.length()+40);
  }
  time=now;driverNumber=selected;frame++;field.count=0;focus=undefined;focusDriver=undefined;
  const driver=race.drivers.find(d=>d.number===selected);
  showCourse=mode==='overview'||!driver||time>driver.end+(driver.out?2000:18000)||!positions.point(selected,time);
  modelScale=showCourse?T.MathUtils.clamp(overview.length()/h*1.3,.067,.125):mode==='follow'?.037:.024;
  trails.begin();visitReplayCars(race,positions,time,selected,drawCar);trails.finish();
  shadows.count=field.count;field.instanceMatrix.needsUpdate=true;
  field.instanceColor!.needsUpdate=true;shadows.instanceMatrix.needsUpdate=true;
  placeCamera();lastTime=time;
  renderer.render(world,camera);
 }
 const redraw=()=>{if(Number.isFinite(lastTime))draw(lastTime,driverNumber);};
 const lost=(event:Event)=>{event.preventDefault();contextLost=true;};
 const restored=()=>{contextLost=false;redraw();};
 canvas.addEventListener('webglcontextlost',lost);
 canvas.addEventListener('webglcontextrestored',restored);
 void embeddedGLB(timingCar,true,loading.signal).then(model=>{
  const resources=new MeshResources().collect(model.scene);
  const car=model.scene.getObjectByName('timing-car');
  if(disposed||!(car instanceof T.Mesh)){resources.dispose();return;}
  field.geometry.dispose();field.geometry=car.geometry;
  resources.geometries.delete(car.geometry);resources.dispose();
  canvas.setAttribute('data-model','ready');redraw();
 }).catch(()=>{if(!disposed)canvas.setAttribute('data-model','marker');});
 return {draw,setCamera(next){mode=next;redraw();},dispose(){
  if(disposed)return;
  disposed=true;loading.abort();tag?.remove();
  canvas.removeEventListener('webglcontextlost',lost);
  canvas.removeEventListener('webglcontextrestored',restored);
  new MeshResources().collect(world).dispose();
  world.clear();cars.clear();renderer.dispose();
  if(!contextLost)renderer.forceContextLoss();
 }};
}
