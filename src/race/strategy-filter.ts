import {isLiveKey,isRoomId} from './live';

export function normalizeStrategyFilter(value:unknown){
 const filter=value as {room?:unknown;team?:unknown;subscription_key?:unknown;subscriptionKey?:unknown}|null|undefined;
 if(!isRoomId(filter?.room))return;
 if(filter.team==='a'||filter.team==='b')return {room:filter.room,team:filter.team};
 const key=filter.subscription_key??filter.subscriptionKey;
 if(isLiveKey(key))return {room:filter.room,subscription_key:key};
}
