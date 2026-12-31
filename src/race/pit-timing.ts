import {compoundColors, paints} from './grid';
import {setAttributeIfChanged, setTextIfChanged} from './hud-dom';
import {canRelease, cornerLocked, cornerOffsets, serviceClock, servicePhase, type GarageVisit} from './pit-service';
import './pit-timing.css';

/** Pit feed and in-car timing share the service clock, including on a paused replay. */
export function mountPitTiming(viewport:HTMLElement){
 const panel=document.createElement('section');
 panel.className='pit-timing';panel.hidden=true;
 panel.setAttribute('aria-label','Pit service');
 panel.innerHTML='<b></b><span></span><strong></strong><div class="wheel-status">'+
  ['FL','FR','RL','RR'].map(name=>'<i>'+name+'</i>').join('')+'</div><time></time>';
 const driver=panel.querySelector('b')!,compound=panel.querySelector('span')!;
 const phase=panel.querySelector('strong')!,elapsed=panel.querySelector('time')!;
 const lights=Array.from(panel.querySelectorAll('i'));
 viewport.append(panel);
 let lastDriver='',tyre='',lastClock=-1,previous='';
 return (visit?:GarageVisit,dock=viewport)=>{
  if(!visit){if(!panel.hidden)panel.hidden=true;return;}
  if(panel.parentElement!==dock)dock.append(panel);
  const {car,entry}=visit,step=servicePhase(car);
  const time=car.pit==='entry'?-1:Math.round((car.pitTime??0)*100);
  const fitted=(car.pit==='exit'?car.compound:car.instruction?.tyre)??car.compound??'';
  if(!panel.hidden&&time===lastClock&&step===previous&&lastDriver===entry.code&&tyre===fitted)return;
  panel.hidden=false;lastClock=time;previous=step;
  if(lastDriver!==entry.code){
   lastDriver=entry.code;driver.textContent=entry.code;panel.style.setProperty('--constructor',paints(entry)[0]);
  }
  if(fitted!==tyre){
   tyre=fitted;compound.textContent=tyre[0]?.toUpperCase()??'';
   compound.style.color=compoundColors[tyre]??'#bbb';
   compound.title=tyre;
  }
  const service=serviceClock(car),green=canRelease(car);
  setTextIfChanged(phase,step);setTextIfChanged(elapsed,time<0?'–.––':(time/100).toFixed(2));
  setAttributeIfChanged(panel,'data-signal',green?'green':time<0?'amber':'red');
  for(let i=0;i<4;i++){
   const seconds=service-cornerOffsets[i];
   const state=green||cornerLocked(service,i)?'locked':seconds<.17?'ready':seconds<.49?'loose':seconds<1.66?'off':'seated';
   setAttributeIfChanged(lights[i],'data-stage',state);
   setAttributeIfChanged(lights[i],'aria-label',lights[i].textContent+' '+state);
  }
 };
}
