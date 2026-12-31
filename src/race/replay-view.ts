import {seriesTitle,unbranded} from './branding';
import {webTopbar} from './web-topbar';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/space-mono/400.css';
import {createReplayMap,type ReplayCamera,type ReplayMap} from './replay-map';
import {isArchiveReplay,replayCatalog,replayAt,replayDriverAt,replayFlag,replayRaceName,replayStandings,replayWeather,type ReplayPositions,type ReplayRace,type ReplayTiming} from './replay';
import {copyField} from '../clipboard';
import {archiveMotion,bundledMotion,type ReplayMotion} from './replay-motion';
import type {ReplayBenchmarkState} from '../../server/replay-benchmark';
import './replay.css';

const formatTime=(ms:number)=>{
 const seconds=Math.floor(ms/1000);
 return [Math.floor(seconds/3600),Math.floor((seconds%3600)/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
};
const lapTime=(s:number|null)=>s===null?'—':Math.floor(s/60)+':'+(s%60).toFixed(3).padStart(6,'0');
const gap=(value:number|string|null)=>typeof value==='number'?(value===0?'LEAD':'+'+value.toFixed(3)):String(value??'—');
const option=(label:string,value:string)=>new Option(label,value);
const tyres={soft:'S',medium:'M',hard:'H',intermediate:'I',wet:'W'} as const;
const capitalize=(name:string)=>name.charAt(0).toUpperCase()+name.slice(1);

async function json<T>(path:string,init?:RequestInit):Promise<T>{
 const response=await fetch(path,init);
 if(!response.ok){
  const body=await response.json().catch(()=>null);
  throw new Error(body?.error??(unbranded?'Could not load the practice replay.':'Could not load the historical replay.'));
 }
 return response.json();
}

interface ReplayOptions {
 origin?:string;
 embedded?:boolean;
 openLink?:(url:string)=>void|Promise<void>;
 benchmarkKey?:string;
 initialDriver?:number;
 initialLap?:number;
 onRaceChange?:(race:ReplayRace)=>void;
 onViewChange?:(view:'3d'|'telemetry')=>void;
}

export function mountReplay(params:URLSearchParams,options:ReplayOptions={}){
 const {origin='',embedded=false,openLink,onRaceChange,onViewChange}=options;
 const initialDriver=options.initialDriver??Number(params.get('driver'));
 const initialLap=options.initialLap??Number(params.get('lap'));
 const get=<T>(path:string,init?:RequestInit)=>json<T>(origin+path,init);
 const app=document.getElementById('app')!;
 app.classList.add('history-app');
 app.classList.toggle('history-embedded',embedded);
 const benchmark=params.get('benchmark');
 const showBenchmark=params.has('benchmark');
 const key=options.benchmarkKey??(embedded?null:new URLSearchParams(location.hash.slice(1)).get('key'));
 const auth={Authorization:'Bearer '+(key??'')};
 const path=(action:string)=>'/api/replay-benchmarks/'+encodeURIComponent(benchmark??'')+'/'+action;
 let view:'3d'|'telemetry'=params.get('view')==='3d'?'3d':params.get('view')==='telemetry'||benchmark?'telemetry':'3d';
 const replayTitle=unbranded?'Practice race replay':'Historical race replay';
 if(!embedded)document.title=replayTitle+' · '+seriesTitle;
 app.innerHTML=`
  ${embedded?'':webTopbar('replay')}
  <main class="history-main">
   <div class="history-heading"${embedded?' hidden':''}>
    <div class="history-heading-meta">
     <p id="replay-circuit" hidden></p>
     <label class="history-race-picker" for="replay-race"><span aria-hidden="true">Change race</span><select id="replay-race" aria-label="Race" disabled></select></label>
    </div>
    <h1 id="replay-title">${replayTitle}</h1>
   </div>
   <p id="replay-message" role="status">Loading race catalogue…</p>
   <div id="replay-content" hidden>
    <div class="history-grid">
     <section class="history-panel history-track" aria-label="Replay track">
      <div class="history-track-header"><div class="history-status"><strong id="replay-lap"></strong><span id="replay-flag"></span><span id="replay-weather"></span></div>
       <div class="history-toggle" role="group" aria-label="Track view"><button type="button" id="replay-3d">3D track</button><button type="button" id="replay-2d">2D telemetry</button></div>
      </div>
      <div class="history-canvas">
       <div id="replay-canvas"></div>
       <div class="history-shots" id="replay-shots" role="group" aria-label="3D replay camera" hidden>
        <button type="button" data-angle="overview" aria-pressed="true">Overview</button>
        <button type="button" data-angle="follow" aria-pressed="false">Follow</button>
        <button type="button" data-angle="chase" aria-pressed="false">Chase</button>
       </div>
       <p id="replay-map-status" role="status" hidden></p>
      </div>
      <div class="history-controls" id="replay-controls">
       <div class="history-progress"><time id="replay-elapsed"></time><input id="replay-seek" type="range" min="0" step="1" aria-label="Race time"><time id="replay-duration"></time></div>
       <div class="history-buttons">
        <div class="history-transport" role="group" aria-label="Playback">
         <button type="button" id="replay-reset" aria-label="Restart playback" title="Restart">↺</button><button type="button" id="replay-back" aria-label="Back 30 seconds">−30s</button>
         <button type="button" id="replay-play" class="history-primary">Play</button><button type="button" id="replay-forward" aria-label="Forward 30 seconds">+30s</button>
        </div>
        <div class="history-playback-options">
         <select id="replay-speed" aria-label="Playback speed" title="Playback speed"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option><option value="16">16×</option><option value="32">32×</option><option value="64">64×</option></select>
         <select id="replay-lap-select" aria-label="Lap" title="Jump to lap"></select>
        </div>
       </div>
      </div>
     </section>
     <section class="history-panel history-timing"><h2>Timing tower</h2><div class="history-scroll">
      <table><thead><tr><th scope="col">Pos</th><th scope="col">Driver</th><th scope="col">Interval</th><th scope="col">Tyre</th></tr></thead><tbody id="replay-standings"></tbody></table>
     </div></section>
     <section class="history-panel history-driver" aria-labelledby="replay-driver-heading">
      <header class="history-driver-title"><h2 id="replay-driver-heading">Driver telemetry</h2><select id="replay-driver" aria-labelledby="replay-driver-heading"></select></header>
      <dl class="history-readings">
       <div><dt>Speed</dt><dd id="replay-driver-speed"></dd></div><div><dt>Gear</dt><dd id="replay-gear"></dd></div>
       <div><dt>Throttle</dt><dd id="replay-throttle"></dd></div><div><dt>Brake</dt><dd id="replay-brake"></dd></div>
       <div><dt>Compound</dt><dd id="replay-tyre"></dd></div><div><dt>Tyre age</dt><dd id="replay-age"></dd></div>
       <div><dt>Last lap</dt><dd id="replay-last-lap"></dd></div>
      </dl>
     </section>
     <section class="history-panel history-control"><h2>Race control</h2><ul id="replay-reports"></ul></section>
    </div>
    <section class="history-panel history-benchmark" aria-label="Model benchmark"${showBenchmark?'':' hidden'}>
     <div class="history-benchmark-header"><div><h2>Model strategy benchmark</h2><p id="replay-benchmark-description">Compare pit calls with the recorded race.</p></div>
      <button type="button" id="replay-next" class="history-primary" hidden>Start benchmark</button>
     </div>
     ${embedded?'':`<details id="replay-setup"><summary>Connect a model</summary><p>Paste into a chat with ${seriesTitle} connected, then open the returned link.</p>
      <div class="history-prompt"><input id="replay-prompt" type="text" aria-label="Model benchmark prompt" readonly><button type="button" id="replay-copy">Copy prompt</button></div>
     </details>`}
     <div id="replay-benchmark-run" hidden>
      <p id="replay-benchmark-status" role="status"></p>
      <div id="replay-benchmark-results" hidden><dl class="history-score" id="replay-score"><div><dt>Replies</dt><dd id="replay-score-answered"></dd></div><div><dt>Pit timing matches</dt><dd id="replay-score-matched"></dd></div><div><dt>Recorded stops called</dt><dd id="replay-score-stops"></dd></div></dl>
       <div class="history-result-scroll"><table><thead><tr><th>Lap</th><th>Model call</th><th>Recorded call</th><th>Pit timing</th><th>Compound</th><th>Response</th></tr></thead><tbody id="replay-results"></tbody></table></div>
       <button type="button" id="replay-export">Download results</button>
      </div>
     </div>
    </section>
    <footer>${unbranded?'Original simulated practice run.':`Historical data from <a href="https://f1archive.org/" target="_blank" rel="noreferrer">F1Archive</a> and <a href="https://openf1.org/" target="_blank" rel="noreferrer">OpenF1</a>`}</footer>
   </div>
  </main>`;
 if(benchmark){
  const grid=app.querySelector('.history-grid')!;
  grid.before(app.querySelector('.history-benchmark')!);
  app.querySelector<HTMLElement>('label[for="replay-race"]')!.hidden=true;
 }
 const element=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById('replay-'+id)! as T;
 const label=(id:string,value:string)=>{const node=element(id);if(node.textContent!==value)node.textContent=value;};
 const raceSelect=element<HTMLSelectElement>('race'),driverSelect=element<HTMLSelectElement>('driver'),lapSelect=element<HTMLSelectElement>('lap-select');
 const slider=element<HTMLInputElement>('seek'),speed=element<HTMLSelectElement>('speed');
 const button2d=element<HTMLButtonElement>('2d'),button3d=element<HTMLButtonElement>('3d'),next=element<HTMLButtonElement>('next');
 const standings=element<HTMLTableSectionElement>('standings');
 const rows=new Map<number,{row:HTMLTableRowElement;position:HTMLTableCellElement;driver:HTMLButtonElement;interval:HTMLTableCellElement;tyre:HTMLTableCellElement}>();
 let timing:ReplayTiming|undefined,positions:ReplayMotion|undefined,map:ReplayMap|undefined;
 let time=0,selected=0,playing=false,frame=0,lastFrame=0,lastTable=0,loadVersion=0,mapVersion=0;
 let loadAbort:AbortController|undefined,bench:ReplayBenchmarkState|undefined,benchBusy=false,benchError='',advanceError='',benchTimer:number|undefined;
 const lifetime=new AbortController(),{signal}=lifetime;
 let benchPoll:AbortController|undefined;
 const downloads=new Map<string,number>();
 const prompt=app.querySelector<HTMLInputElement>('#replay-prompt'),copy=app.querySelector<HTMLButtonElement>('#replay-copy');
 let resultCount=-1,disposed=false,suspended=false,benchRevision=0;
 const shots=element('shots');
 const angles=shots.querySelectorAll<HTMLButtonElement>('button[data-angle]');
 let angle:ReplayCamera='overview';
 for(const choice of angles)choice.addEventListener('click',()=>{
  angle=choice.dataset.angle as ReplayCamera;
  for(const other of angles)other.setAttribute('aria-pressed',String(other===choice));
  map?.setCamera?.(angle);
 },{signal});
 const resize=new ResizeObserver(()=>{if(!suspended)map?.draw(time,selected);});
 resize.observe(element('canvas'));
 if(openLink)for(const link of app.querySelectorAll<HTMLAnchorElement>('a')){
  link.addEventListener('click',event=>{event.preventDefault();void openLink(link.href);},{signal});
 }

 function updateURL(raceChanged=false){
  if(embedded)return;
  const url=new URL(location.href);
  url.searchParams.set('replay',raceSelect.value);
  url.searchParams.set('view',view);
  if(raceChanged){url.searchParams.delete('driver');url.searchParams.delete('lap');}
  history.replaceState(null,'',url);
 }
 function message(text:string){label('message',text);element('message').hidden=!text;}
 function mountCanvas(){
  if(!timing||!positions)return;
  const revision=++mapVersion;
  shots.hidden=true;
  map?.dispose();map=undefined;
  button2d.disabled=button3d.disabled=!positions.track.length;
  element('canvas').replaceChildren();
  element('canvas').removeAttribute('aria-busy');
  if(!positions.track.length)return;
  button2d.setAttribute('aria-pressed',String(view==='telemetry'));
  button3d.setAttribute('aria-pressed',String(view==='3d'));
  const canvas=document.createElement('canvas');
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',view==='3d'?'3D view of recorded race positions':'2D track map of recorded race positions');
  element('canvas').replaceChildren(canvas);
  if(view==='telemetry'){
   map=createReplayMap(canvas,timing,positions);
   if(!suspended)map.draw(time,selected);
   return;
  }
  element('canvas').setAttribute('aria-busy','true');
  element('map-status').hidden=false;
  label('map-status','Preparing 3D track…');
  const race=timing,data=positions;
  void import('./replay-three').then(({createReplayScene})=>{
   if(revision!==mapVersion||disposed)return;
   map=createReplayScene(canvas,race,data);
   map.setCamera?.(angle);shots.hidden=false;
   element('canvas').removeAttribute('aria-busy');
   draw();
  }).catch(()=>{
   if(revision!==mapVersion||disposed)return;
   view='telemetry';updateURL();onViewChange?.(view);mountCanvas();
   message('3D is unavailable on this device. Showing the 2D race map.');
  });
 }
 function select(number:number){
  selected=number;driverSelect.value=String(number);draw(true);
 }
 function setTime(value:number){
  if(!timing||benchmark)return;
  time=Math.min(timing.duration,Math.max(0,value));
  draw(true);
 }
 function lapStart(race:ReplayTiming,lap:number){
  const starts=race.drivers.flatMap(driver=>driver.laps.filter(row=>row[1]===lap).map(row=>row[0]));
  return starts.length?Math.min(...starts):undefined;
 }
 function play(active:boolean){
  playing=active;lastFrame=0;
  if(frame)cancelAnimationFrame(frame);
  frame=active?requestAnimationFrame(tick):0;
  label('play',playing?'Pause':'Play');
 }
 function tick(now:number){
  if(!timing||!playing)return;
  if(lastFrame)time=Math.min(timing.duration,time+(now-lastFrame)*Number(speed.value));
  lastFrame=now;
  draw(now-lastTable>200);
  if(time<timing.duration)frame=requestAnimationFrame(tick);
  else{play(false);draw(true);}
 }
 function makeRows(race:ReplayTiming){
  rows.clear();standings.replaceChildren();
  for(const driver of race.drivers){
   const row=standings.insertRow(),position=row.insertCell(),driverCell=row.insertCell(),interval=row.insertCell(),tyre=row.insertCell();
   const control=document.createElement('button');
   control.type='button';control.style.setProperty('--driver-color',driver.color);
   control.textContent=driver.code;control.title=driver.name;control.setAttribute('aria-label',driver.name);
   control.addEventListener('click',()=>select(driver.number));
   driverCell.append(control);
   rows.set(driver.number,{row,position,driver:control,interval,tyre});
  }
 }
 const put=(node:HTMLElement,value:string)=>{if(node.textContent!==value)node.textContent=value;};
 function draw(updateTable=false){
  if(!timing||!positions||suspended)return;
  positions.prepare(time,selected);
  const status=positions.loading(time)||(element('canvas').hasAttribute('aria-busy')?'Preparing 3D track…':'');
  label('map-status',status);element('map-status').hidden=!status;
  map?.draw(time,selected);
  label('elapsed',formatTime(time));
  if(!benchmark)slider.value=String(Math.round(time));
  if(!updateTable)return;
  lastTable=performance.now();
  if(!benchmark)slider.setAttribute('aria-valuetext',formatTime(time)+' of '+formatTime(timing.duration));
  const ordered=replayStandings(timing,time);
  const lap=Math.max(1,...ordered.map(driver=>driver.lap));
  label('lap','Lap '+lap+' / '+timing.laps);
  lapSelect.value=String(lap);
  const flag=replayFlag(timing,time),weather=replayWeather(timing,time);
  label('flag',flag);element('flag').dataset.flag=flag;
  label('weather',weather?(weather.rain?'Rain':'No rain')+(weather.trackC===null?'':' · '+weather.trackC.toFixed(0)+'°C track'):'Weather unavailable');
  for(const [index,driver] of ordered.entries()){
   const row=rows.get(driver.number)!;
   if(standings.rows[index]!==row.row){
    const focused=document.activeElement===row.driver;
    standings.insertBefore(row.row,standings.rows[index]??null);
    if(focused)row.driver.focus({preventScroll:true});
   }
   const pressed=String(selected===driver.number);
   if(row.driver.getAttribute('aria-pressed')!==pressed)row.driver.setAttribute('aria-pressed',pressed);
   row.row.classList.toggle('selected',selected===driver.number);
   put(row.position,driver.position===null?'—':String(driver.position));
   put(row.interval,driver.status==='out'?'OUT':driver.inPit?'PIT':gap(driver.interval));
   put(row.tyre,driver.compound?tyres[driver.compound]:'—');
   row.tyre.dataset.tyre=driver.compound??'';
   row.tyre.title=driver.compound?capitalize(driver.compound):'Unknown tyre';
  }
  const driver=ordered.find(d=>d.number===selected)!;
  const input=driver.status==='running'?positions.telemetry(selected,time):null;
  label('driver-speed',input?input.speed+' km/h':'—');
  label('gear',input?(input.gear===0?'N':String(input.gear)):'—');
  label('throttle',input?input.throttle+'%':'—');
  label('brake',input?(input.brake>0?'On':'Off'):'—');
  label('tyre',driver.compound?capitalize(driver.compound):'—');
  label('age',driver.tyreAge===null?'—':driver.tyreAge+' laps');
  label('last-lap',lapTime(driver.lastLap));
  const reportIndex=replayAt(timing.control,time),report=element('reports');
  if(report.dataset.index!==String(reportIndex)){
   report.dataset.index=String(reportIndex);
   report.replaceChildren(...timing.control.slice(Math.max(0,reportIndex-3),reportIndex+1).reverse().map(([ms,message])=>{
    const entry=document.createElement('li'),clock=document.createElement('time');
    clock.textContent=formatTime(ms);entry.append(clock,document.createTextNode(message));return entry;
   }));
   if(reportIndex===-1){
    const entry=document.createElement('li');entry.textContent='No race control messages yet.';report.append(entry);
   }
  }
  if(prompt&&copy){
   const nextPrompt=`Open race ${timing.id} with open_grand_prix_replay in benchmark mode for driver ${selected}. Subscribe to grand_prix.strategy_required using the returned event_filter.`;
   if(prompt.value!==nextPrompt){prompt.value=nextPrompt;copy.textContent='Copy prompt';}
  }
 }
 async function load(id:string,initial=false){
  const version=++loadVersion;
  loadAbort?.abort();positions?.dispose();positions=undefined;
  mapVersion++;map?.dispose();map=undefined;
  const abort=loadAbort=new AbortController();
  play(false);
  element('content').hidden=true;
  message('Loading race timing and car positions…');
  try{
   const archived=isArchiveReplay(id);
   const [race,bundled]=await Promise.all([
    get<ReplayTiming>(archived?'/api/replays/'+encodeURIComponent(id)+'/timing':'/replays/'+encodeURIComponent(id)+'.json',{signal:abort.signal}),
    archived?undefined:get<ReplayPositions>('/replays/'+encodeURIComponent(id)+'-positions.json',{signal:abort.signal}),
   ]);
   const data=bundled?bundledMotion(bundled):await archiveMotion(race,abort.signal,()=>draw(true),origin);
   if(version!==loadVersion||disposed){data.dispose();return;}
   timing=race;positions=data;time=bench?.time??(initial&&initialLap>1?lapStart(race,Math.min(initialLap,race.laps))??0:0);
   const requested=initial?race.drivers.find(driver=>driver.number===initialDriver):undefined;
   selected=bench?.driver??requested?.number??race.drivers.find(driver=>driver.finish===1)?.number??race.drivers[0].number;
   raceSelect.value=id;
   label('title',replayRaceName(race));
   label('circuit',race.circuit.toUpperCase()+'  /  '+race.date);
   element('circuit').hidden=false;
   label('duration',formatTime(race.duration));
   driverSelect.replaceChildren(...race.drivers.map(driver=>option(driver.name+' · '+driver.team,String(driver.number))));
   driverSelect.value=String(selected);
   lapSelect.replaceChildren(...Array.from({length:race.laps},(_,i)=>option('Lap '+(i+1),String(i+1))));
   slider.max=String(race.duration);
   delete element('reports').dataset.index;
   makeRows(race);
   message('');element('content').hidden=false;
   app.querySelector<HTMLElement>('.history-heading')!.hidden=false;
   updateURL(!initial);mountCanvas();draw(true);
   onRaceChange?.(race);
   if(bench){
    const modelDriver=race.drivers.find(driver=>driver.number===bench!.driver)!;
    label('benchmark-description','Pit calls for '+modelDriver.name+' vs. the recorded race.');
    renderBenchmark(bench);
   }
  }catch(error){
   if(abort.signal.aborted||disposed)return;
   message((error as Error).message);
  }
 }
 function renderBenchmark(state:ReplayBenchmarkState){
  if(state.window||state.done||state.results.length!==bench?.results.length)advanceError='';
  bench=state;time=state.time;
  const results=state.results;
  next.disabled=benchBusy||!state.connected||Boolean(state.window)||state.done;
  next.hidden=state.done;
  label('next',benchBusy?'Advancing…':results.length?'Next decision':'Start benchmark');
  let status=state.connected?'Model connected.':'Waiting for the model to subscribe.';
  if(state.window){
   const remaining=Math.max(0,Math.ceil((state.window.expiresAt-Date.now())/1000));
   const delivery=state.window.delivery==='failed'?'Delivery failed. Advance after this decision expires.':state.window.delivery==='sending'?'Sending event':'Awaiting model radio';
   status=`Decision ${results.length+1} of ${state.total} · Lap ${state.window.lap} · ${state.window.reasons.join(' / ')} · ${delivery} · ${remaining}s remaining`;
  }else if(state.done)status='Benchmark complete.';
  else if(results.length&&state.connected)status=`${results.length} of ${state.total} decisions recorded.`;
  label('benchmark-status',benchError||advanceError||status);
  if(resultCount!==results.length){
   resultCount=results.length;
   const answered=results.filter(result=>result.responseMs!==null),matched=answered.filter(result=>result.timingMatch);
   const stops=results.filter(result=>result.historical.action==='box'),called=stops.filter(result=>result.timingMatch);
   label('score-answered',`${answered.length} / ${results.length}`);
   label('score-matched',`${matched.length} / ${answered.length}`);
   label('score-stops',`${called.length} / ${stops.length}`);
   const body=element<HTMLTableSectionElement>('results');
   body.replaceChildren();
   for(const result of [...results].reverse()){
    const row=body.insertRow();
    const model=result.action?(result.boxThisLap?'Box'+(result.tyre?' · '+capitalize(result.tyre):''):'Stay out')+' — '+result.radio:'Timed out';
    const historical=result.historical.action==='box'?'Box'+(result.historical.compound?' · '+capitalize(result.historical.compound):''):'Stay out';
    const match=(value:boolean|null)=>value===null?'—':value?'Match':'Different';
    for(const value of [String(result.lap),model,historical,match(result.timingMatch),match(result.compoundMatch),result.responseMs===null?'—':(result.responseMs/1000).toFixed(2)+'s']){
     row.insertCell().textContent=value;
    }
   }
   element('benchmark-results').hidden=!results.length;
  }
  draw(true);
 }
 async function refreshBenchmark(){
  if(benchBusy||benchPoll||disposed||suspended)return;
  const poll=benchPoll=new AbortController();
  const revision=++benchRevision;
  try{
   const state=await get<ReplayBenchmarkState>(path('status'),{headers:auth,signal:poll.signal});
   if(!disposed&&revision===benchRevision){benchError='';renderBenchmark(state);}
  }catch(error){
   if(disposed||revision!==benchRevision)return;
   benchError=(error as Error).message;
   label('benchmark-status',benchError);next.disabled=true;
  }finally{
   if(benchPoll===poll)benchPoll=undefined;
  }
 }

 raceSelect.addEventListener('change',()=>{if(raceSelect.value)void load(raceSelect.value);},{signal});
 driverSelect.addEventListener('change',()=>select(Number(driverSelect.value)),{signal});
 button2d.addEventListener('click',()=>{if(view==='telemetry')return;view='telemetry';message('');updateURL();onViewChange?.(view);mountCanvas();draw();},{signal});
 button3d.addEventListener('click',()=>{if(view==='3d')return;view='3d';message('');updateURL();onViewChange?.(view);mountCanvas();},{signal});
 slider.addEventListener('input',()=>setTime(Number(slider.value)),{signal});
 element('reset').addEventListener('click',()=>{play(false);setTime(0);},{signal});
 element('back').addEventListener('click',()=>setTime(time-30_000),{signal});
 element('forward').addEventListener('click',()=>setTime(time+30_000),{signal});
 element('play').addEventListener('click',()=>{
  if(benchmark||!timing)return;
  if(time>=timing.duration)setTime(0);
  play(!playing);
 },{signal});
 lapSelect.addEventListener('change',()=>{
  if(!timing)return;
  const start=lapStart(timing,Number(lapSelect.value));
  if(start!==undefined)setTime(start);
 },{signal});
 next.addEventListener('click',async()=>{
  if(disposed||benchBusy||next.disabled||!bench?.connected||bench.window||bench.done)return;
  benchRevision++;benchBusy=true;next.disabled=true;benchError='';advanceError='';
  benchPoll?.abort();benchPoll=undefined;
  next.textContent='Advancing…';
  try{
   const state=await get<ReplayBenchmarkState>(path('next'),{method:'POST',headers:auth,signal});
   if(!disposed){benchBusy=false;renderBenchmark(state);}
  }catch(error){
   if(disposed)return;
   benchBusy=false;
   advanceError=(error as Error).message;
   label('benchmark-status',advanceError);
   void refreshBenchmark();
  }
 },{signal});
 element('export').addEventListener('click',()=>{
  if(!bench||!timing)return;
  const URLObject=URL.createObjectURL(new Blob([JSON.stringify({raceName:replayRaceName(timing),...bench},null,2)],{type:'application/json'}));
  const link=document.createElement('a');link.href=URLObject;link.download=(unbranded?'mcp-gp-':'grand-prix-')+timing.id+'-benchmark.json';link.click();
  downloads.set(URLObject,window.setTimeout(()=>{URL.revokeObjectURL(URLObject);downloads.delete(URLObject);},1000));
 },{signal});
 if(copy&&prompt)copy.addEventListener('click',()=>void copyField(copy,prompt,'Copied','Prompt selected · press Ctrl+C or Command+C',()=>!disposed),{signal});
 async function start(){
  try{
   const [bundled,archive]=await Promise.all([get<ReplayRace[]>('/replays/index.json',{signal}),get<ReplayRace[]>('/replays/archive.json',{signal}).catch(()=>[])]);
   const catalog=replayCatalog(bundled,archive);
   if(disposed)return;
   if(!catalog.length)throw new Error(unbranded?'There are no practice races in the catalogue.':'There are no historical races in the catalogue.');
   const seasons=new Map<number,HTMLOptGroupElement>();
   for(const race of catalog){
    const group=seasons.get(race.year)??document.createElement('optgroup');
    group.label=String(race.year);group.append(option(replayRaceName(race),race.id));seasons.set(race.year,group);
   }
   raceSelect.replaceChildren(...seasons.values());
   if(benchmark){
    bench=await get<ReplayBenchmarkState>(path('status'),{headers:auth,signal});
    if(disposed)return;
    element('controls').hidden=true;
    if(!embedded)element('setup').hidden=true;
    element('benchmark-run').hidden=false;
    await load(bench.race,true);
    if(!disposed)syncBenchmarkTimer();
   }else{
    raceSelect.disabled=false;
    const id=params.get('replay');
    if(id&&!catalog.some(race=>race.id===id)){
     const placeholder=option('Choose a race','');
     placeholder.disabled=true;
     raceSelect.prepend(placeholder);raceSelect.value='';
     app.querySelector<HTMLElement>('.history-heading')!.hidden=false;
     message('This race is unavailable. Choose a race from the catalogue.');
     return;
    }
    await load(id||catalog[0].id,true);
   }
  }catch(error){if(!disposed)message((error as Error).message);}
 }
 function syncBenchmarkTimer(){
  clearInterval(benchTimer);benchTimer=undefined;
  if(bench&&!suspended&&!disposed)benchTimer=window.setInterval(()=>void refreshBenchmark(),1000);
 }
 function setSuspended(hidden:boolean){
  if(disposed||suspended===hidden)return;
  suspended=hidden;
  if(hidden){
   play(false);
   if(benchPoll){benchRevision++;benchPoll.abort();benchPoll=undefined;}
  }else{
   draw(true);
   if(bench)void refreshBenchmark();
  }
  syncBenchmarkTimer();
 }
 void start();
 const dispose=()=>{
  if(disposed)return;
  disposed=true;lifetime.abort();benchPoll?.abort();mapVersion++;loadAbort?.abort();play(false);map?.dispose();positions?.dispose();resize.disconnect();
  if(benchTimer)clearInterval(benchTimer);
  for(const [url,timer] of downloads){clearTimeout(timer);URL.revokeObjectURL(url);}
  downloads.clear();app.replaceChildren();app.classList.remove('history-app','history-embedded');
 };
 return Object.assign(dispose,{dispose,setSuspended});
}
