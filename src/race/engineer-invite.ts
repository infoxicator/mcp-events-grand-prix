import {seriesTitle} from './branding';
import {copyField} from '../clipboard';
import {STRATEGY_EVENT} from './strategy-events';
import type {RaceState,Team} from './types';
import './engineer-invite.css';

export interface EngineerRaceStart {
 canStart?:()=>boolean;
 startReady?:(state:RaceState)=>boolean;
 onStart?:(withoutEngineer?:boolean)=>void;
 engineerPrompt?:string;
}

export function engineerPrompt(room:string,seat:Team){
 if(document.documentElement.hasAttribute('data-strategy-on-demand'))return '';
 return `Subscribe to ${STRATEGY_EVENT} as my ${seriesTitle} race engineer for Team ${seat.toUpperCase()} (room ${room}). Use this race seat’s event_filter.`;
}

export function engineerHelp(pillId?:string){
 return `<details class="engineer-invite" hidden>
  <summary${pillId?` id="${pillId}"`:''}><span${pillId?' aria-live="polite"':''}>${pillId?'Engineer not ready':'Connect ChatGPT'}</span></summary>
  <div class="engineer-invite-content">
   <p>Paste this prompt into the race’s ChatGPT chat.</p>
   <div class="engineer-invite-actions">
    <input type="text" aria-label="Engineer subscription prompt" readonly>
    <button type="button">Copy prompt</button>
   </div>
  </div>
 </details>`;
}

export function bindEngineerHelp(root:HTMLElement){
 const details=root.querySelector<HTMLDetailsElement>('.engineer-invite');
 if(!details)return;
 const summary=details.querySelector('summary')!;
 const label=summary.querySelector('span')!;
 const field=details.querySelector('input')!;
 const copy=details.querySelector('button')!;
 summary.onclick=event=>{if(details.hasAttribute('data-ready'))event.preventDefault();};
 copy.onclick=()=>void copyField(copy,field,'Copied','Selected · press Ctrl/Cmd+C');
 return (nextPrompt:string,ready=false)=>{
  if(field.value!==nextPrompt){
   field.value=nextPrompt;
   copy.textContent='Copy prompt';
   details.open=false;
  }
  details.hidden=!nextPrompt;
  if(ready)details.open=false;
  details.toggleAttribute('data-ready',ready);
  if(summary.id){
   const text=ready?'ChatGPT race engineer ready':'Engineer not ready';
   if(label.textContent!==text)label.textContent=text;
  }
 };
}
