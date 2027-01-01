import {InstantReplay,replayRates,type ReplayClip,type ReplayMoment} from './instant-replay';
import {opponents,playerEntry} from './grid';
import type {CameraMode} from './scene';
import type {Race} from './types';
import './replay-controls.css';

const choices:[CameraMode,string][]=[
 ['broadcast','Director'],['trackside','Trackside'],['cable','Cable cam'],['helicopter','Aerial'],['pits','Pit lane'],
 ['chase-a','Chase A'],['chase-b','Chase B'],['tcam-a','Onboard A'],['tcam-b','Onboard B'],
 ['cockpit-a','Cockpit A'],['cockpit-b','Cockpit B'],
];
const icon=(path:string)=>'<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="'+path+'"/></svg>';
const play=icon('M5 2v16l13-8z'),pause=icon('M4 3h4v14H4zm8 0h4v14h-4z');
const stamp=(time:number)=>time.toFixed(2)+'s';

/** Mounted on demand so a live feed owns neither a frame list nor a second
 * camera toolbar. Closing returns the original exit button to its host. */
export function replayControls(host:HTMLElement,exit:HTMLElement,
 changeCamera:(camera:CameraMode)=>void,requestClip:(clip:ReplayClip)=>boolean){
 let clip:InstantReplay|undefined,panel:HTMLElement|undefined;
 let resize:ResizeObserver|undefined;
 let lastDraw=-Infinity,drawer:(()=>void)|undefined;
 let updateCamera:((angle:CameraMode)=>void)|undefined;
 const anchor=document.createComment('Replay exit');
 const close=()=>{
  if(!panel)return;
  resize?.disconnect();resize=undefined;
  host.style.removeProperty('--instant-height');
  exit.hidden=true;
  anchor.replaceWith(exit);
  panel.remove();
  host.removeAttribute('data-instant');
  clip=panel=drawer=updateCamera=undefined;
 };
 function open(frames:Race[],now:number,which:ReplayClip,finished=false){
  const pace=clip?.rate??.65;
  close();
  if(!frames.length)return;
  const movie=clip=new InstantReplay(frames,now,which);
  movie.speed(pace);
  const bar=panel=document.createElement('section');
  bar.className='instant-controls';
  bar.setAttribute('aria-label','Instant replay controls');
  bar.innerHTML=`
   <div class="instant-track">
    <span class="instant-badge">Replay</span>
    <button type="button" class="instant-finish" hidden></button>
    <div class="instant-rail"><input type="range" min="0" step="1" aria-label="Replay position"></div>
    <span class="instant-time"></span>
   </div>
   <div class="instant-actions">
    <div class="instant-shuttle">
     <button type="button" class="instant-back" aria-label="Previous frame">${icon('M3 3h2v14H3zM17 3L6 10l11 7z')}</button>
     <button type="button" class="instant-play"></button>
     <button type="button" class="instant-fwd" aria-label="Next frame">${icon('M15 3h2v14h-2zM3 3l11 7-11 7z')}</button>
    </div>
    <select class="instant-rate" aria-label="Replay speed"></select>
    <select class="instant-camera" aria-label="Replay camera"></select>
    <button type="button" class="instant-event" hidden></button>
    <button type="button" class="instant-clip"></button>
   </div>`;
  const find=<E extends HTMLElement>(name:string)=>bar.querySelector<E>('.instant-'+name)!;
  const toggle=find<HTMLButtonElement>('play'),speed=find<HTMLSelectElement>('rate'),angle=find<HTMLSelectElement>('camera');
  const event=find<HTMLButtonElement>('event'),switcher=find<HTMLButtonElement>('clip'),finish=find<HTMLButtonElement>('finish');
  const rail=find<HTMLElement>('rail'),slider=rail.querySelector('input')!,clock=find<HTMLElement>('time');
  slider.max=String(Math.max(1,Math.round(movie.duration*1000)));
  for(const rate of replayRates)speed.add(new Option(rate+'×',String(rate)));
  speed.value=String(movie.rate);
  for(const [id,name] of choices)angle.add(new Option(name,id));
  updateCamera=(view:CameraMode)=>{angle.value=view;};
  function select(view:CameraMode){angle.value=view;changeCamera(view);}
  angle.onchange=()=>select(angle.value as CameraMode);
  speed.onchange=()=>movie.speed(Number(speed.value));
  switcher.textContent=which==='recent'?'Highlight':'Latest';
  switcher.title=which==='recent'?'Watch the best moment of the race':'Watch the last eight seconds';
  function changeClip(next:ReplayClip){
   if(requestClip(next))switcher.disabled=finish.disabled=true;
  }
  switcher.onclick=()=>changeClip(which==='recent'?'highlight':'recent');
  finish.hidden=!finished;
  finish.textContent=which==='finish'?'Highlight':'Race finish';
  finish.title=which==='finish'?'Watch the race highlight':'Follow the winner across the line';
  finish.onclick=()=>changeClip(which==='finish'?'highlight':'finish');
  const winner=movie.winner;
  if(winner){
   const entry=winner.team?playerEntry(winner.team):opponents[winner.field!];
   find('badge').textContent='P1 · '+entry.code;
  }
  const marks=movie.moments;
  for(const mark of marks){
   const pip=document.createElement('i');pip.dataset.kind=mark.kind;
   pip.style.left=100*mark.at/(movie.duration||1)+'%';
   pip.title=mark.kind+' · '+stamp(mark.at);
   rail.append(pip);
  }
  const cue=()=>marks.find(m=>m.at>movie.current+.05)??marks[0];
  function jump(mark:ReplayMoment){
   movie.seek(movie.paused?mark.at:Math.max(0,mark.at-1.1));
   select(mark.kind==='Pit stop'?'pits':mark.kind==='Impact'||mark.kind==='Finish'?'trackside':'cable');
   draw();
  }
  if(marks.length){
   event.hidden=false;
   event.onclick=()=>jump(cue());
  }
  let shownPaused:boolean|undefined,lastMark:ReplayMoment|undefined;
  function draw(){
   const value=Math.round(movie.current*1000);
   slider.value=String(value);
   slider.setAttribute('aria-valuetext',stamp(movie.current)+' of '+stamp(movie.duration));
   clock.textContent=stamp(movie.current)+' / '+stamp(movie.duration);
   if(movie.paused!==shownPaused){
    shownPaused=movie.paused;
    toggle.innerHTML=shownPaused?play:pause;
    toggle.setAttribute('aria-label',shownPaused?'Play replay':'Pause replay');
    bar.toggleAttribute('data-paused',shownPaused);
   }
   const mark=cue();
   if(mark!==lastMark&&mark){
    event.textContent=mark.kind;
    event.dataset.kind=mark.kind;
    event.title='Jump to '+mark.kind.toLowerCase()+' · '+stamp(mark.at);
    event.setAttribute('aria-label',event.title);
    lastMark=mark;
   }
  }
  function step(delta:-1|1){movie.step(delta);draw();}
  toggle.onclick=()=>{movie.pause(!movie.paused);draw();};
  find('back').onclick=()=>step(-1);
  find('fwd').onclick=()=>step(1);
  slider.oninput=()=>{
   movie.pause(true);
   movie.seek(Number(slider.value)/1000);draw();
  };
  bar.onkeydown=e=>{
   e.stopPropagation();
   if(e.key==='Escape'){e.preventDefault();exit.click();return;}
   if(e.target instanceof HTMLSelectElement)return;
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();step(e.key==='ArrowLeft'?-1:1);
   }else if(e.key===' '&&e.target===slider){
    e.preventDefault();toggle.click();
   }
  };
  drawer=draw;
  exit.replaceWith(anchor);exit.hidden=false;
  find('actions').append(exit);
  host.dataset.instant='true';host.append(bar);
  select('broadcast');draw();lastDraw=now;
  resize=new ResizeObserver(([entry])=>{
   if(entry.target===panel)host.style.setProperty('--instant-height',bar.offsetHeight+'px');
  });
  resize.observe(bar);
  exit.focus({preventScroll:true});
 }
 return {open,close,
  get active(){return !!clip;},
  get playback(){return clip;},
  get paused(){return !!clip?.paused;},
  get label(){return clip?.paused?'PAUSED':(clip?.rate??.65)+'×';},
  setCamera(camera:CameraMode){updateCamera?.(camera);},
  suspend(){clip?.suspend();},
  failed(){panel?.querySelectorAll('.instant-clip,.instant-finish').forEach(button=>button.removeAttribute('disabled'));},
  sample(now:number){
   if(!clip)return;
   const frame=clip.sample(now);
   if(!clip.paused&&now-lastDraw>=33){drawer?.();lastDraw=now;}
   return frame;
  },
 };
}
