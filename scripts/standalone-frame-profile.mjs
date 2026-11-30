import {open} from 'node:fs/promises';

// Sent to one test window. Timer queries are asynchronous and optional.
export function installFrameProbe(){
 const frames=[],gpuReady=[],pending=[];
 const raf=window.requestAnimationFrame.bind(window);
 let frame,sequence=0,previous,renderer,timer,gl,activeQuery;
 const clock=()=>performance.now();
 window.__frameProbe={frames,gpuReady,get timerAvailable(){return !!timer;}};
 window.requestAnimationFrame=callback=>raf(timestamp=>{
  if(!window.__perfMeasuring)return callback(timestamp);
  frame={sequence:sequence++,timestamp,start:clock(),passes:[],rafLag:clock()-timestamp};
  try{
   // Only inspect a few old queries on each frame. Never wait for a result.
   for(let i=0;i<4&&pending.length;i++){
    const item=pending[0];
    if(!gl.getQueryParameter(item.query,gl.QUERY_RESULT_AVAILABLE))break;
    pending.shift();
    if(!gl.getParameter(timer.GPU_DISJOINT_EXT))gpuReady.push({sequence:item.sequence,pass:item.pass,ms:gl.getQueryParameter(item.query,gl.QUERY_RESULT)/1e6});
    gl.deleteQuery(item.query);
   }
   callback(timestamp);
  }finally{
   if(frame.passes.length){
    const stats=window.__renderStats;
    frame.jsMs=clock()-frame.start;
    frame.interval=previous===undefined?null:timestamp-previous;
    frame.mode=stats?.cameraMode;
    frame.station=window.__raceState?.race.cars.a.distance;
    frame.fps=stats?.fps;
    frame.ratio=renderer.getPixelRatio();
    frame.buffer=[gl.drawingBufferWidth,gl.drawingBufferHeight];
    frame.visibility=document.visibilityState;
    previous=timestamp;
    frames.push(frame);
   }
   frame=null;
  }
 });
 window.__THREE_DEVTOOLS__??=new EventTarget();
 window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:instance})=>{
  if(!instance.isWebGLRenderer)return;
  renderer=instance;gl=renderer.getContext();timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const render=renderer.render,shadow=renderer.shadowMap.render,draw=renderer.renderBufferDirect;
  let activePass;
  renderer.renderBufferDirect=function(camera,scene,geometry,material,object,group){
   if(!frame)return draw.call(this,camera,scene,geometry,material,object,group);
   const programs=this.info.programs.length,start=clock();
   const sample=frame.sequence%12===0,info=this.info.render;
   const calls=info.calls,triangles=info.triangles;
   const result=draw.call(this,camera,scene,geometry,material,object,group);
   if(sample&&info.calls>calls){
    const label=scene===null?'shadow':activePass;
    const sections=frame.drawGroups??=Object.create(null);
    const rows=sections[label]??=Object.create(null);
    const name=material.name||object.name||material.type;
    const row=rows[name]??={calls:0,triangles:0,ms:0};
    row.calls+=info.calls-calls;
    row.triangles+=info.triangles-triangles;
    row.ms+=clock()-start;
   }
   if(this.info.programs.length>programs){
    (frame.firstUse??=[]).push({shadow:scene===null,object:object.name,material:material.name,
     materialType:material.type,skinned:!!object.isSkinnedMesh,instanced:!!object.isInstancedMesh,
     batched:!!object.isBatchedMesh,side:material.side,ms:clock()-start});
   }
   return result;
  };
  const counters=()=>[renderer.info.render.calls,renderer.info.render.triangles];
  function record(pass,action){
   const [calls,triangles]=counters(),start=clock();
   try{return action();}
   finally{
    const [endCalls,endTriangles]=counters();
    frame.passes.push({pass,ms:clock()-start,calls:endCalls-calls,triangles:endTriangles-triangles});
   }
  }
  renderer.shadowMap.render=function(...args){
   if(!frame||!this.enabled||(!this.autoUpdate&&!this.needsUpdate))return shadow.apply(this,args);
   return record('shadow',()=>{
    const result=shadow.apply(this,args);
    if(args[0].length)frame.shadowTargets=args[0].flatMap(({shadow})=>shadow?.map?[
     {size:[shadow.map.width,shadow.map.height],cascades:shadow.cascades??1},
    ]:[]);
    return result;
   });
  };
  renderer.render=function(scene,camera){
   if(!frame)return render.call(this,scene,camera);
   const target=this.getRenderTarget();
   const pass=camera.name==='Race camera'?'beauty':target?.width===512&&target?.height===128?'mirror':target?'offscreen':'screen';
   if(pass==='beauty')frame.beautySamples=target?.samples??0;
   const query=timer&&!activeQuery&&frame.sequence%5===0&&pending.length<32?gl.createQuery():null;
   if(query){activeQuery=query;gl.beginQuery(timer.TIME_ELAPSED_EXT,query);}
   const previousPass=activePass;activePass=pass;
   try{return record(pass,()=>render.call(this,scene,camera));}
   finally{
    activePass=previousPass;
    if(query){
     gl.endQuery(timer.TIME_ELAPSED_EXT);
     pending.push({sequence:frame.sequence,pass,query});
     activeQuery=null;
    }
   }
  };
 });
}

export async function finishTrace(cdp,streamPath){
 const complete=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
 await cdp.send('Tracing.end');
 const {stream}=await complete;
 const file=await open(streamPath,'w');
 try{
  for(;;){
   const result=await cdp.send('IO.read',{handle:stream,size:256*1024});
   await file.writeFile(Buffer.from(result.data,result.base64Encoded?'base64':'utf8'));
   if(result.eof)break;
  }
 }finally{
  await file.close();
  await cdp.send('IO.close',{handle:stream});
 }
}
