import {test,expect} from '@playwright/test';
import type {InstancedMesh,Object3D,WebGLRenderer} from 'three';
import {BOX_OFFSET,pitBox} from '../src/race/pit-service';
import {createRace} from '../src/race/physics';
import {getTrack} from '../src/race/track';
import type {RaceState} from '../src/race/types';

type ProbeWindow=Window&{
 __THREE_DEVTOOLS__:EventTarget;
 disposedGPU?:{geometries:number;textures:number;programs:number;lost:boolean};
 releasedRenderer?:WeakRef<WebGLRenderer>;
 scene?:WeakRef<Object3D>;
 pendingFrames:()=>number;
};

for(const driver of ['autopilot','human'])test(`MCP ${driver} releases the renderer across five offscreen cycles`,async({page,context})=>{
 // Keep the actual IntersectionObserver, teardown and restore paths. Only shorten
 // the offscreen grace period so this can run as part of the regular MCP suite.
 await page.addInitScript(()=>{
  const browserWindow=window as unknown as ProbeWindow;
  const frames=new Set<number>();
  const request=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame=callback=>{
   const id=request(time=>{frames.delete(id);callback(time);});
   frames.add(id);return id;
  };
  window.cancelAnimationFrame=id=>{frames.delete(id);cancel(id);};
  browserWindow.pendingFrames=()=>frames.size;
  const observers=browserWindow.__THREE_DEVTOOLS__=new EventTarget();
  observers.addEventListener('observe',event=>{
   const renderer=(event as CustomEvent<WebGLRenderer&{isWebGLRenderer?:boolean}>).detail;
   if(!renderer.isWebGLRenderer)return;
   delete browserWindow.disposedGPU;
   const render=renderer.render;
   renderer.render=function(scene,camera){
    if(camera.name==='Race camera'&&this.getRenderTarget()===null){
     browserWindow.scene=new WeakRef(scene);
     this.render=render;
    }
    render.call(this,scene,camera);
   };
   const dispose=renderer.dispose;
   renderer.dispose=function(){
    browserWindow.releasedRenderer=new WeakRef(this);
    dispose.call(this);
    queueMicrotask(()=>{browserWindow.disposedGPU={...this.info.memory,programs:this.info.programs?.length??0,lost:this.getContext().isContextLost()};});
   };
  });
  const timeout=browserWindow.setTimeout.bind(browserWindow);
  browserWindow.setTimeout=(fn,ms,...args)=>timeout(fn,ms===20_000?150:ms,...args);
 });
 // Hold race state constant so legitimate new event rows and start lights do
 // not count as retained DOM when comparing checkpoints.
 let freezeSnapshots=false;
 await page.routeWebSocket('**/api/rooms/*/ws',socket=>{
  socket.connectToServer().onMessage(message=>{if(!freezeSnapshots)socket.send(message);});
 });
 await page.goto('http://127.0.0.1:5388/?driver='+driver);
 const host=page.locator('#app-frame');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 // Setup enables this button when the host connects. It becomes visible on the Pit wall step.
 await app.locator('#mcp-accept:enabled').waitFor({state:'attached'});
 await expect(app.locator('input[name=driver][value="'+driver+'"]')).toBeChecked();
 await app.getByRole('button',{name:'Pit wall',exact:true}).click();
 await app.locator('#mcp-accept').click();
 await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
 const canvas=app.locator('canvas[aria-label]');
 await expect(app.locator('body')).toHaveAttribute('data-phase','racing',{timeout:30_000});
 freezeSnapshots=true;
 const session=await context.newCDPSession(page);
 await session.send('Performance.enable');
 const samples:{heap:number;listeners:number;nodes:number}[]=[];
 for(let i=0;i<5;i++){
  await expect(canvas).toBeVisible({timeout:30_000});
  const old=await canvas.evaluateHandle((el:HTMLCanvasElement)=>el.getContext('webgl2')!);
  try{
   expect(await old.evaluate(gl=>gl.isContextLost())).toBe(false);
   await host.evaluate(el=>{el.style.transform='translateY(200vh)';});
   await expect(canvas).toHaveCount(0);
   await expect.poll(()=>old.evaluate(gl=>gl.isContextLost())).toBe(true);
  }finally{await old.dispose();}
  expect(await app.locator('body').evaluate(()=>{
   const probe=window as unknown as ProbeWindow;
   return {...probe.disposedGPU,frames:probe.pendingFrames()};
  })).toEqual({geometries:0,textures:0,programs:0,lost:true,frames:0});
  await expect.poll(async()=>{
   await session.send('HeapProfiler.collectGarbage');
   return app.locator('body').evaluate(()=>{
    const {releasedRenderer,scene}=window as unknown as ProbeWindow;
    return !releasedRenderer?.deref()&&!scene?.deref();
   });
  }).toBe(true);
  const {metrics}=await session.send('Performance.getMetrics');
  const get=(name:string)=>metrics.find(m=>m.name===name)!.value;
  samples.push({heap:get('JSHeapUsedSize'),listeners:get('JSEventListeners'),nodes:get('Nodes')});
  await host.evaluate(el=>{el.style.transform='';});
 }
 await expect(canvas).toBeVisible({timeout:30_000});
 // SDK/network bookkeeping and incoming race history continue while the GL
 // context is gone. A retained scene alone is tens of MiB.
 const warmed=samples.slice(1);
 expect(Math.max(...warmed.map(s=>s.heap))-Math.min(...warmed.map(s=>s.heap))).toBeLessThan(4*1024*1024);
 expect(Math.max(...warmed.map(s=>s.listeners))-Math.min(...warmed.map(s=>s.listeners))).toBeLessThanOrEqual(4);
 expect(Math.max(...warmed.map(s=>s.nodes))-Math.min(...warmed.map(s=>s.nodes))).toBeLessThan(24);
});

test('MCP Silverstone reopens after host teardown during and after asset load',async({page})=>{
 const url='http://127.0.0.1:5388/?circuit=silverstone';
 const assetPattern='**/mcp/assets/silverstone-mcp.glb-*.gz';
 const host=page.locator('#app-frame');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const canvas=app.locator('canvas[aria-label="Live 3D Silverstone circuit"]');
 const open=async()=>{
  await page.goto(url);
  await app.locator('#mcp-accept:enabled').waitFor({state:'attached'});
  await expect(app.locator('input[name=circuit][value=silverstone]')).toBeChecked();
  await app.getByRole('button',{name:'Pit wall',exact:true}).click();
  await app.locator('#mcp-accept').click();
 };
 const close=async()=>{
  await page.locator('#host-close').click();
  await expect(host).toBeHidden();
  await expect(page.locator('#host-status')).toContainText('App closed');
 };
 for(let cycle=0;cycle<2;cycle++){
  const seen=page.waitForRequest(assetPattern);
  let release!:()=>void;
  const blocked=new Promise<void>(resolve=>{release=resolve;});
  await page.route(assetPattern,async route=>{
   await blocked;
   await route.abort().catch(()=>{});
  });
  try{
   await open();
   await seen;
   await expect(canvas).toBeHidden();
   await close();
  }finally{
   release();
   await page.unroute(assetPattern);
  }
  await open();
  await expect(canvas).toBeVisible({timeout:45_000});
  await expect(canvas).toHaveCount(1);
  await close();
 }
});

test('MCP Silverstone keeps one canvas through camera cuts, first service and circuit changes',async({page},info)=>{
 type ServiceProbe=Window&{__THREE_DEVTOOLS__:EventTarget;__raceState?:RaceState;gunCount?:()=>number};
 await page.addInitScript(()=>{
  const probe=window as unknown as ServiceProbe;
  (probe.__THREE_DEVTOOLS__=new EventTarget()).addEventListener('observe',event=>{
   const renderer=(event as CustomEvent<WebGLRenderer&{isWebGLRenderer?:boolean}>).detail;
   if(!renderer.isWebGLRenderer)return;
   delete probe.gunCount;
   const render=renderer.render;
   renderer.render=function(scene,camera){
    if(camera.name==='Race camera'&&this.getRenderTarget()===null){
     probe.gunCount=()=>{
      let count=0;
      scene.traverseVisible(object=>{if(object.name.endsWith(' pit SocketGun'))count+=(object as InstancedMesh).count;});
      return count;
     };
     this.render=render;
    }
    render.call(this,scene,camera);
   };
  });
 });
 const errors:string[]=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',message=>{
  if(message.type()==='error'&&/shader|WebGL|asset failed/i.test(message.text()))errors.push(message.text());
 });
 const fixture:{send?:(state:RaceState)=>void}={};
 let freeze=false;
 await page.routeWebSocket('**/api/rooms/*/ws',socket=>{
  socket.connectToServer().onMessage(raw=>{
   if(!freeze)socket.send(raw);
   const message=JSON.parse(String(raw));
   if(message.type==='state')fixture.send=state=>socket.send(JSON.stringify(state));
  });
 });
 const host=page.locator('#app-frame');
 const app=page.frameLocator('#app-frame').frameLocator('iframe');
 const body=app.locator('body');
 const canvas=app.locator('canvas[aria-label]');
 const open=async()=>{
  await page.goto('http://127.0.0.1:5388/?circuit=silverstone');
  await app.locator('#mcp-accept:enabled').waitFor({state:'attached'});
  await expect(app.locator('input[name=circuit][value=silverstone]')).toBeChecked();
  await app.getByRole('button',{name:'Pit wall',exact:true}).click();
  await app.locator('#mcp-accept').click();
  await expect(canvas).toBeVisible({timeout:45_000});
 };
 await open();
 await app.getByRole('button',{name:'Start without engineer',exact:true}).click();
 await expect(body).toHaveAttribute('data-phase','racing',{timeout:30_000});
 await expect.poll(()=>typeof fixture.send).toBe('function');
 const original=await canvas.evaluateHandle((element:HTMLCanvasElement)=>element.getContext('webgl2')!);
 const loseOriginal=async()=>await original.evaluate(gl=>gl.isContextLost());
 const checkLiveCanvas=async()=>{
  await expect(canvas).toHaveCount(1);
  await expect(canvas).toBeVisible({timeout:30_000});
  expect(await canvas.evaluate((element:HTMLCanvasElement)=>element.getContext('webgl2')?.isContextLost())).toBe(false);
 };
 try{
  const selectCamera=async(camera:string)=>{
   await app.locator(`button[data-camera="${camera}"]`).first().evaluate((button:HTMLButtonElement)=>button.click());
   await expect(app.locator('#viewport')).toHaveAttribute('data-camera',camera);
  };
  await selectCamera('wing');
  await selectCamera('cockpit-b');
  await selectCamera('pits');
  expect(await loseOriginal()).toBe(false);
  const state=await body.evaluate(()=>structuredClone((window as unknown as ServiceProbe).__raceState!));
  const race=createRace(5,'silverstone');
  Object.assign(race,{phase:'racing',time:85,tick:10200});
  Object.assign(race.cars.a,{distance:pitBox(getTrack('silverstone'),'a'),offset:BOX_OFFSET,
   speed:0,pit:'stopped',pitTime:1.2,totalStop:2.6});
  state.speed=1;
  state.race=race;
  freeze=true;
  if(!fixture.send)throw new Error('Missing race state socket');
  fixture.send(state);
  await expect.poll(()=>body.evaluate(()=>(window as unknown as ServiceProbe).gunCount?.()??0)).toBe(4);
  await checkLiveCanvas();
  const gunCount=await body.evaluate(()=>(window as unknown as ServiceProbe).gunCount?.());
  await app.locator('#viewport').screenshot({path:info.outputPath('silverstone-first-service.png')});
  state.race=createRace(5,'monza');
  Object.assign(state.race,{phase:'racing',time:86,tick:10320});
  fixture.send(state);
  await expect(body).toHaveAttribute('data-circuit','monza');
  await expect.poll(loseOriginal).toBe(true);
  await checkLiveCanvas();
  await app.locator('#viewport').screenshot({path:info.outputPath('replacement-monza-canvas.png')});
  console.log(JSON.stringify({cameraCuts:['wing','cockpit-b','pits'],firstPitGunInstances:gunCount,
   circuitSwitch:'silverstone → monza',previousContextLost:true,replacementCanvasCount:1}));
 }finally{await original.dispose();}
 await page.locator('#host-close').click();
 await expect(host).toBeHidden();
 freeze=false;
 await open();
 await expect(body).toHaveAttribute('data-circuit','silverstone');
 await checkLiveCanvas();
 expect(errors).toEqual([]);
 console.log(JSON.stringify({hostClosed:true,reopenedCircuit:'silverstone',workingCanvases:1,errors}));
});

test('the local host can reopen its app and is excluded from production assets',async({page,request})=>{
 const response=await request.get('/mcp-host/mcp-host.html');
 expect(response.status()).toBe(404);
 await page.goto('http://127.0.0.1:5388');
 await expect(page.locator('#host-status')).toHaveText('App connected');
 await page.getByRole('button',{name:'Close app',exact:true}).click();
 await expect(page.locator('#app-frame')).toBeHidden();
 await page.getByRole('button',{name:'Reopen app'}).click();
 await expect(page.locator('#host-status')).toHaveText('App connected');
 await expect(page.locator('#app-frame')).toBeVisible();
});
