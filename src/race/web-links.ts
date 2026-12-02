import type {HostedRoom, RoomLinks, Team} from './types';

export function webURL(origin:string, flags:Record<string,string>, token?:string) {
 const url=new URL('/',origin);
 url.search=new URLSearchParams(flags).toString();
 if(token)url.hash=new URLSearchParams({token}).toString();
 return url;
}

export function watchURL(origin:string,circuit:string) {
 return webURL(origin,{watch:'',circuit});
}

export function roomURL(room:HostedRoom, view:'spectator'|'pit-wall'|'engineer', team:Team, circuit=room.local?.circuit) {
 const origin=room.origin??location.origin;
 if(room.local&&view==='spectator')return watchURL(origin,circuit??room.local.circuit);
 if(room.live)return webURL(origin,{live:room.room},room.token);
 if(view!=='engineer')return (room.links?.spectator?httpLink(room.links.spectator,origin):undefined)??webURL(origin,{room:room.room,spectate:''});
 const url=(room.links?.[team]?httpLink(room.links[team],origin):undefined)??webURL(origin,{room:room.room,team},room.token);
 url.searchParams.set('engineer','');
 return url;
}

export async function createWebRoom(origin:string, flags:Record<string,string>, signal?:AbortSignal):Promise<RoomLinks> {
 const url=new URL('/api/rooms',origin);
 url.search=new URLSearchParams(flags).toString();
 const response=await fetch(url,{method:'POST',signal});
 if(!response.ok)throw Error('Could not open a new race.');
 return response.json();
}

export function httpLink(value:string,base:string):URL|undefined {
 try{
  const url=new URL(value,base);
  if((url.protocol==='http:'||url.protocol==='https:')&&!url.username&&!url.password)return url;
 }catch{}
}

/** Socket commands stay pending until the view observes a response or can offer a retry. */
export function pendingRaceCommand(now=()=>performance.now()){
 let expires=0,unconfirmed=false;
 return {
  get pending(){return unconfirmed&&now()<expires;},
  get failed(){return unconfirmed&&now()>=expires;},
  run(send:()=>void){
   if(unconfirmed&&now()<expires)return false;
   expires=now()+5000;
   unconfirmed=true;
   send();
   return true;
  },
  reset(){unconfirmed=false;},
 };
}

const entities:Record<string,string>={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
export const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,char=>entities[char]);
