import {ProtocolError,ProtocolErrorCode,type ServerExtension} from '@modelcontextprotocol/server';
import {REALTIME_EXTENSION_ID,REALTIME_METHODS,RealtimeCloseParamsSchema,RealtimeCloseResultSchema,RealtimeListParamsSchema,
 RealtimeListResultSchema,RealtimeOpenParamsSchema,RealtimeOpenResultSchema,type IceServer,type RealtimeSource} from '@mcp-realtime/ext-realtime/protocol';

export const MCP_REALTIME_PATH='/mcp/realtime';
export const TELEMETRY_URI='grand-prix://telemetry';
export const NO_RACE='RACE ENGINEER\nStatus: Nobody is driving yet. Telemetry starts when the driver opens a race.';
export const RACE_SOURCE:RealtimeSource={
 id:'grand-prix-race',title:'Race view and telemetry',
 description:'What the driver sees, and live telemetry of their car, for a race engineer who talks to them by voice.',
 profiles:['webrtc'],media:[{kind:'video',direction:'server-to-host'}],data:['observations','app'],stateResource:TELEMETRY_URI,
};

/** Which race a host wants. Without it, the race that the same person drives in another window. */
export interface VoiceSeat{room:string;key:string}
export interface VoiceEngineer{
 /** Passes the host's offer to the driver's page, which answers it. Throws a message for the user. */
 call:(offer:string,seat?:VoiceSeat)=>Promise<string>;
 describe:()=>Promise<string|null>;
 /** Relays for the host, if the server has any. */
 iceServers?:()=>Promise<IceServer[]|undefined>;
}

export function parseVoiceSeat(params:Record<string,unknown>|undefined):VoiceSeat|undefined{
 if(params?.room===undefined)return undefined;
 const {room,key}=params;
 if(typeof room!=='string'||!/^[a-f0-9-]{36}$/.test(room)||typeof key!=='string'||!key||key.length>128)
  throw new ProtocolError(ProtocolErrorCode.InvalidParams,'Invalid race seat.');
 return {room,key};
}

/**
 * The `realtime/*` methods. The driver's page is the other end of the connection, so this server handles no
 * media and also runs where it cannot, such as on Cloudflare Workers.
 */
export function voiceExtension(engineer:VoiceEngineer):ServerExtension{
 return {id:REALTIME_EXTENSION_ID,setup(context){
  context.setRequestHandler(REALTIME_METHODS.LIST,{params:RealtimeListParamsSchema,result:RealtimeListResultSchema},
   async()=>{
    const iceServers=await engineer.iceServers?.();
    return {sources:[{...RACE_SOURCE,...(iceServers?{iceServers}:{})}]};
   });
  context.setRequestHandler(REALTIME_METHODS.OPEN,{params:RealtimeOpenParamsSchema,result:RealtimeOpenResultSchema},async request=>{
   if(request.sourceId!==RACE_SOURCE.id||request.profile!=='webrtc')
    throw new ProtocolError(ProtocolErrorCode.InvalidParams,'Unknown source, or no access to it.');
   const seat=parseVoiceSeat(request.params);
   const answer=await engineer.call(request.offer,seat).catch(error=>{
    throw new ProtocolError(ProtocolErrorCode.InvalidParams,error instanceof Error?error.message:'The race did not answer.');
   });
   return {connectionId:crypto.randomUUID(),profile:'webrtc' as const,answer};
  });
  // The host closes its own end too, and the driver's page follows that.
  context.setRequestHandler(REALTIME_METHODS.CLOSE,{params:RealtimeCloseParamsSchema,result:RealtimeCloseResultSchema},async()=>({}));
 }};
}
