import {readFileSync,readdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {describe,expect,it,vi} from 'vitest';
import {brandHtml,resolveBranding} from '../src/race/branding';
import {grid,raceGrid} from '../src/race/grid';
import {liveryAtlas} from '../src/race/liveries';
import {cleanModel,neutralImage,rubberImage} from '../src/race/clean-model';
import {relayCatalog,relayScenario} from '../src/race/relay-scenarios';
import {replayDecisions} from '../src/race/replay';

vi.mock('cloudflare:workers',()=>({DurableObject:class {}}));

describe('developer branding modes',()=>{
 it('gives the Directory precedence over a conflicting developer setting',()=>{
  expect(resolveBranding()).toBe('branded');
  expect(resolveBranding(undefined,'unbranded')).toBe('unbranded');
  expect(resolveBranding('1','branded')).toBe('unbranded');
  for(const file of ['index.html','mcp-app.html','mcp-host.html','e2e-worker/fixtures/mcp-app-v36.html']){
   const html=readFileSync(file,'utf8');
   expect(brandHtml(html,false,'branded')).toBe(html);
   const locked=brandHtml(html,true,'branded');
   expect(locked).toContain('data-chatgpt-directory');
   expect(locked).toContain('MCP GP');
   if(file==='mcp-app.html'){
    expect(locked).toContain('Team A · Escudería Roja #44');
    expect(locked).toContain('aria-label="Spa-Francorchamps · Day"');
   }
   expect(locked).not.toMatch(/Formula 1|Grand Prix|Ferrari|Mercedes/i);
   expect(brandHtml(locked,true,'branded')).toBe(locked);
   expect(brandHtml(locked.replace('data-branding="unbranded"','data-branding="branded"'),true,'branded')).toBe(locked);
  }
 });

 it('keeps a Directory bundle fictional even if a host replaces the HTML branding marker',async()=>{
  vi.stubGlobal('__DIRECTORY_BRANDING_LOCK__',true);
  vi.stubGlobal('document',{documentElement:{hasAttribute:()=>false,dataset:{branding:'branded'}}});
  vi.resetModules();
  try{
   const {brandingMode,seriesTitle}=await import('../src/race/branding');
   expect(brandingMode).toBe('unbranded');expect(seriesTitle).toBe('MCP GP');
  }finally{vi.unstubAllGlobals();vi.resetModules();}
 });

 it('serves the deployment roster and replay assets when the Worker has an older branded bundle',async()=>{
  const workerModule='../worker/'+'index';
  const {createWorker}=await import(/* @vite-ignore */ workerModule) as {
   createWorker:()=>{fetch:(request:Request,env:unknown,ctx:unknown)=>Promise<Response>};
  };
  const worker=createWorker();
  const assets={fetch:async(req:Request)=>new URL(req.url).pathname==='/replays/index.json'
   ?Response.json([{id:'9590',name:'Italian Grand Prix'}])
   :new Response('<html><title>MCP Grand Prix</title></html>',{headers:{'Content-Type':'text/html'}})};
  const get=(path:string,vars:Record<string,string>)=>worker.fetch(new Request('https://race.example'+path),{ASSETS:assets,...vars},{});
  expect(await (await get('/replays/index.json',{})).json()).toEqual([{id:'9590',name:'Italian Grand Prix'}]);
  expect(await (await get('/health',{})).json()).toMatchObject({game:'MCP Grand Prix'});
  for(const vars of [{BRANDING_MODE:'unbranded'},{CHATGPT_DIRECTORY:'1',BRANDING_MODE:'branded'}]){
   const env={...vars} as Record<string,string>;
   expect(await (await get('/health',env)).json()).toMatchObject({game:'MCP GP'});
   expect(await (await get('/replays/index.json',env)).json()).toEqual(relayCatalog);
   expect((await get('/replays/9590.json',env)).status).toBe(404);
   expect(await (await get('/replays/701.json',env)).json()).toMatchObject({name:'Copper Sprint',drivers:expect.arrayContaining([expect.objectContaining({name:'Luis Hernández'})])});
   expect(await (await get('/?branding=branded',env)).text()).toContain('MCP GP');
  }
 });

 it('preserves seat, number, garage and team colours for the fictional field',()=>{
  const branded=raceGrid('branded'),clean=raceGrid('unbranded');
  expect(branded.find(e=>e.seat==='a')).toMatchObject({name:'Lewis Hamilton',team:'Ferrari',code:'HAM'});
  expect(clean.find(e=>e.seat==='a')).toMatchObject({name:'Luis Hernández',team:'Escudería Roja',code:'HER'});
  expect(clean.find(e=>e.seat==='b')).toMatchObject({name:'Jorge Rosales',team:'Flechas de Plata',code:'ROS'});
  expect(clean.map(e=>[e.number,e.constructorId,e.seat])).toEqual(branded.map(e=>[e.number,e.constructorId,e.seat]));
  expect(new Set(clean.map(e=>e.team)).size).toBe(11);
  expect(new Set(clean.map(e=>e.code)).size).toBe(22);
  expect(new Set(clean.map(e=>e.name)).size).toBe(22);
  for(const entry of clean)expect(branded.some(real=>real.team===entry.team||real.name===entry.name||real.code===entry.code)).toBe(false);
 });

 it('uses the locked fictional roster in live strategy standings and cockpit personas',async()=>{
  vi.stubEnv('CHATGPT_DIRECTORY','1');
  vi.stubEnv('BRANDING_MODE','branded');
  vi.resetModules();
  try{
   const [{createRace},{observeStrategy},{PERSONAS}]=await Promise.all([
    import('../src/race/physics'),import('../src/race/strategy-observation'),import('../src/race/types'),
   ]);
   const {CIRCUITS}=await import('../src/race/track');
   expect(CIRCUITS['spa-francorchamps'].grandPrix).toBe('BELGIAN GP');
   expect(PERSONAS.a.name).toBe('Escudería Roja');
   expect(PERSONAS.b.name).toBe('Flechas de Plata');
   const observation=observeStrategy(createRace(),'a');
   expect(observation.standings).toEqual(expect.arrayContaining([
    expect.objectContaining({code:'HER',team:'Escudería Roja',isUs:true}),
    expect.objectContaining({code:'ROS',team:'Flechas de Plata',isRivalPlayer:true}),
   ]));
   for(const row of observation.standings)expect(raceGrid('unbranded').some(entry=>entry.team===row.team&&entry.code===row.code)).toBe(true);
  }finally{vi.unstubAllEnvs();vi.resetModules();}
 });

 it('draws only numbers on clean livery tiles and caches the two atlases independently',()=>{
  const labels=new Map<object,string[]>();
  vi.stubGlobal('document',{createElement:()=>{
   const words:string[]=[];
   const ctx=new Proxy({measureText:()=>({width:90}),fillText:(value:string)=>words.push(value)},{
    get:(target,key)=>Reflect.get(target,key)??(()=>{}),
   });
   const canvas={getContext:()=>ctx};labels.set(canvas,words);return canvas;
  }});
  try{
   const branded=liveryAtlas(grid,1,'branded').image;
   expect(labels.get(branded)).toEqual(expect.arrayContaining(['PETRONAS','hp','CEVA','OKX','TOYOTA','ORACLE']));
   const clean=liveryAtlas(grid,1,'unbranded').image;
   expect(new Set(labels.get(clean))).toEqual(new Set(grid.map(entry=>String(entry.number))));
   expect(clean).not.toBe(branded);
   expect(liveryAtlas(grid,1,'branded').image).toBe(branded);
   expect(liveryAtlas(grid,1,'unbranded').image).toBe(clean);
  }finally{vi.unstubAllGlobals();}
 });

 it('removes baked decals and swaps car, pit and circuit prints before GLTF assembly',()=>{
  const root='src/race/assets/';
  const assets=readdirSync(root,{recursive:true,encoding:'utf8'}).filter(f=>f.endsWith('.glb.gz'));
  // Exercise the original badged road shell too. The Bloodshot conversion
  // strips its bonnet emblem offline before batching the metal details.
  assets.push('../../../scripts/bloodshot/gt-shell.glb.gz');
  const replaced=new Set<string>(),removed=new Set<string>();
  for(const file of assets){
   const glb=gunzipSync(readFileSync(root+file));
   const model=JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
   const before=structuredClone(model.nodes);
   cleanModel(model);
   if(file==='safety-gt.glb.gz'){
    expect(model.nodes.find((node:{name:string})=>node.name==='Machined_alloy')?.mesh).toBeDefined();
   }
   for(const [i,node] of model.nodes.entries())if(node.mesh===undefined&&before[i].mesh!==undefined)removed.add(node.name);
   for(const image of model.images??[])if(image.uri){
    expect(image.bufferView).toBeUndefined();expect(image.uri).toBe(image.name==='slick-print'?rubberImage:neutralImage);
    replaced.add(image.name);
   }
   if(file.startsWith('circuits/spa-francorchamps')){
    for(const suffix of ['garage','barriers','stand-print','chalet','sponsor-0','sponsor-1','sponsor-2','sponsor-3']){
     expect(model.images.find((image:{name:string})=>image.name==='spa-francorchamps-'+suffix)?.uri).toBe(neutralImage);
    }
   }
   if(file.startsWith('jgp26-')){
    for(const image of model.images)expect(image.bufferView).toBeUndefined();
    for(const node of model.nodes)if(node.name.startsWith('ConformalDecals'))expect(node.mesh).toBeUndefined();
   }
  }
  for(const name of ['halo-strip','front-bank-ink','steering-bank-ink','front-foil-ink','front-flap-print','nose-side-badge','rear-fence-ink','nose-print','slick-print','crew-atlas','silverstone-sponsor-0','las-vegas-barriers','monza-garage','spectators-supporters','garage-staff'])expect(replaced.has(name),name).toBe(true);
  for(const name of ['Machined alloy','Steering_VisorInk','DRS_MarkWhite','Chassis_HaloInk','ConformalDecals_BrandGold','NumberA_MarkWhite','NumberB_MarkWhite'])expect(removed.has(name),name).toBe(true);
 });

 it('provides usable strategy checkpoints and motion for every fictional benchmark driver',()=>{
  const roster=raceGrid('unbranded');
  for(const scenario of relayCatalog){
   const {timing,motion}=relayScenario(scenario);
   expect(timing.drivers.map(d=>[d.number,d.name,d.team])).toEqual(roster.map(d=>[d.number,d.name,d.team]));
   for(const driver of timing.drivers){
    expect(replayDecisions(timing,driver).length).toBeGreaterThan(0);
    expect(motion.cars[driver.number].length).toBeGreaterThan(3);
    expect(motion.telemetry[driver.number].length).toBeGreaterThan(4);
   }
  }
 });
});
