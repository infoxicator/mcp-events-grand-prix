import type {HostedRoom, RoomLinks, Team} from './types';

export function webURL(origin:string, flags:Record<string,string>, token?:string) {
 const url=new URL('/',origin);
 url.search=new URLSearchParams(flags).toString();
 if(token)url.hash=new URLSearchParams({token}).toString();
 return url;
}

export function roomURL(room:HostedRoom, view:'spectator'|'pit-wall'|'engineer', team:Team) {
 const origin=room.origin??location.origin;
 if(room.live)return webURL(origin,{live:room.room},room.token);
 if(view==='spectator')return new URL(room.links?.spectator??webURL(origin,{room:room.room,spectate:''}),origin);
 const url=new URL(room.links?.[team]||webURL(origin,{room:room.room,team},room.token),origin);
 if(view==='engineer')url.searchParams.set('engineer','');
 return url;
}

export async function createWebRoom(origin:string, flags:Record<string,string>):Promise<RoomLinks> {
 const url=new URL('/api/rooms',origin);
 url.search=new URLSearchParams(flags).toString();
 const response=await fetch(url,{method:'POST'});
 if(!response.ok)throw Error('Could not open a new race.');
 return response.json();
}
