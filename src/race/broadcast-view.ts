import type {Connection} from './network';
import {raceAudio} from './race-audio';
import {bindMusicToggle} from './audio/preferences';
import {webURL} from './web-links';
import {blocksRaceHotkey} from './drive-controls';

export function broadcastView(viewport:HTMLElement,initial:boolean,watchURL:string,connection:Connection,openLink?:(url:string)=>void,onCleanChange?:(clean:boolean)=>void){
 const toolbar=viewport.querySelector<HTMLElement>('.camera-controls')!,anchor=document.createComment('camera controls');
 toolbar.before(anchor);
 const radio=document.querySelector<HTMLElement>('#autopilot-radio'),radioAnchor=document.createComment('driver radio');
 radio?.before(radioAnchor);
 const enter=document.createElement('button');enter.id='clean-broadcast';enter.textContent='Clean broadcast';
 const feedActions=document.querySelector('.feed-actions')!;
 const raceControl=feedActions.querySelector<HTMLDetailsElement>('#race-control-menu');
 enter.setAttribute('aria-label','Clean broadcast');enter.setAttribute('aria-pressed','false');
 feedActions.querySelector('.feed-primary')!.prepend(enter);
 const menu=document.createElement('details');menu.className='broadcast-menu';
 menu.innerHTML=`<summary>Broadcast controls</summary><section><div class="broadcast-options"><button class="feed-replay" disabled>Instant replay</button><button class="audio-toggle">Enable sound</button><button type="button" class="music-toggle">Music</button><label>Volume <input aria-label="Sound level" type="range" min="0" max="1" step=".05"></label></div><div class="broadcast-links"><a class="private-watch">Watch a new race</a><a class="drive-entry" href="${openLink?'/?drive':'/'}">${openLink?'Drive':'Race setup'}</a></div></section>`;
 const exit=document.createElement('button');exit.id='exit-fullscreen';exit.textContent='Exit fullscreen';exit.hidden=true;
 viewport.append(menu,exit);const summary=menu.querySelector('summary')!,panel=menu.querySelector('section')!;
 const broadcastOptions=panel.querySelector('.broadcast-options')!;
 const privateWatch=menu.querySelector<HTMLAnchorElement>('.private-watch')!;
 const audioButton=menu.querySelector<HTMLButtonElement>('.audio-toggle')!;
 const musicButton=menu.querySelector<HTMLButtonElement>('.music-toggle')!;
 const audio=raceAudio(audioButton,menu.querySelector('input')!,connection);
 const unbindMusic=bindMusicToggle(musicButton,audio.setMusic);
 const raceMenuHeader=document.querySelector('#race-menu .web-setup-heading');
 const mcpOwnerControl=document.querySelector('#mcp-running-menu .mcp-menu-actions #mcp-owner');
 function restoreAudioControls(){
  if(mcpOwnerControl)mcpOwnerControl.before(audioButton,musicButton);
  else{
   raceMenuHeader?.after(musicButton);
   if(!openLink)enter.after(audioButton);
  }
 }
 restoreAudioControls();
 const watch=document.createElement('a');
 watch.className='watch-entry';
 watch.hidden=!!openLink;
 watch.textContent='Watch a new race';
 document.querySelector('#start-race')!.after(watch);
 const watchLinks=[watch,privateWatch];
 function setWatchURL(url:string){for(const link of watchLinks)link.href=url;}
 setWatchURL(watchURL);
 const driveEntry=menu.querySelector<HTMLAnchorElement>('.drive-entry')!;if(openLink){driveEntry.onclick=event=>{event.preventDefault();openLink(webURL(watchURL,{drive:''}).href);};}if(openLink)for(const link of watchLinks){
  link.onclick=event=>{event.preventDefault();openLink(link.href);};
 }
 const ac=new AbortController(),{signal}=ac;
 const inactive:HTMLElement[]=[];
 let clean=false;
 function set(next:boolean,focus=true){
  if(clean===next)return;
  clean=next;exit.hidden=!next;enter.setAttribute('aria-pressed',String(next));document.body.classList.toggle('clean-feed',next);menu.open=false;
  if(raceControl)raceControl.open=false;
  if(next){
   panel.prepend(toolbar);broadcastOptions.prepend(audioButton,musicButton);
   if(raceControl)broadcastOptions.after(raceControl);
   if(radio)viewport.append(radio);
   for(let node:HTMLElement|null=viewport;node&&node!==document.body;node=node.parentElement){
    for(const sibling of node.parentElement!.children)if(sibling!==node&&sibling instanceof HTMLElement&&!sibling.inert){
     sibling.inert=true;inactive.push(sibling);
    }
   }
  }else{
   anchor.after(toolbar);restoreAudioControls();
   if(raceControl)feedActions.append(raceControl);
   if(radio)radioAnchor.after(radio);
   for(const e of inactive)e.inert=false;
   inactive.length=0;
  }
  if(focus)(next?exit:enter).focus();
 }
 function toggleClean(next:boolean){
  set(next);
  onCleanChange?.(next);
 }
 enter.onclick=()=>toggleClean(true);exit.onclick=()=>toggleClean(false);
 menu.querySelector<HTMLButtonElement>('.feed-replay')!.onclick=()=>{menu.open=false;document.querySelector<HTMLButtonElement>('#replay-button')!.click();};
 toolbar.addEventListener('click',event=>{
  if(clean&&(openLink||(event.target as Element).closest('button[data-camera]'))){menu.open=false;summary.focus();}
 },{signal});
 function key(e:KeyboardEvent){
  if(e.repeat||blocksRaceHotkey(e))return;
  if(e.key==='Escape'&&clean){if(menu.open){menu.open=false;summary.focus();}else toggleClean(false);e.preventDefault();}
  if(!openLink&&e.key.toLowerCase()==='b'){toggleClean(!clean);e.preventDefault();}
  if(clean&&e.key.toLowerCase()==='c'){menu.open=!menu.open;summary.focus();e.preventDefault();}
 }
 window.addEventListener('keydown',key,{signal});set(initial,false);
 return {get clean(){return clean;},audio,setWatchURL,exitCleanBroadcast:()=>set(false),dispose(){set(false,false);audio.dispose();unbindMusic();ac.abort();enter.remove();audioButton.remove();musicButton.remove();menu.remove();exit.remove();watch.remove();anchor.remove();radioAnchor.remove();}};
}
