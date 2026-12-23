import type {IceServer} from '@mcp-realtime/ext-realtime/protocol';

/** Finds the race that somebody drives, so that they don't have to paste its address into the voice host. */
export const VOICE_LINE_TTL_MS=3*60*60_000;
const TURN_TTL_S=4*60*60;

export interface VoiceBindings{
 /** "1" opens /mcp/realtime. */
 REALTIME?:string;
 /** A Cloudflare TURN key, for hosts and drivers that cannot reach each other directly. */
 CF_TURN_KEY_ID?:string;
 CF_TURN_API_TOKEN?:string;
}
export const voiceEnabled=(env:VoiceBindings)=>env.REALTIME==='1';

/**
 * The name of the entry for one network. The host's extension and the race run in the same browser, so both
 * come from the same address. One IPv6 network is a /64, in which a computer changes its own address.
 */
export async function voiceCaller(headers:Headers){
 const address=headers.get('CF-Connecting-IP')??'local';
 let network=address;
 if(address.includes(':')&&!address.includes('.')){
  const [head,tail='']=address.split('::');
  const left=head.split(':').filter(Boolean),right=tail.split(':').filter(Boolean);
  const groups=address.includes('::')?[...left,...Array<string>(Math.max(0,8-left.length-right.length)).fill('0'),...right]:left;
  network=groups.slice(0,4).map(group=>parseInt(group,16).toString(16)).join(':');
 }
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('voice-line:'+network));
 return 'voice-line:'+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function turnServers(env:VoiceBindings,outbound:typeof fetch=fetch):Promise<IceServer[]|undefined>{
 if(!env.CF_TURN_KEY_ID||!env.CF_TURN_API_TOKEN)return undefined;
 try{
  const response=await outbound(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`,{
   method:'POST',headers:{Authorization:`Bearer ${env.CF_TURN_API_TOKEN}`,'Content-Type':'application/json'},
   body:JSON.stringify({ttl:TURN_TTL_S}),signal:AbortSignal.timeout(4000),
  });
  if(!response.ok)throw new Error(`HTTP ${response.status}`);
  const {iceServers}=await response.json() as {iceServers:IceServer|IceServer[]};
  // Browsers block port 53, and wait for it before they give up.
  return [iceServers].flat().map(server=>({...server,urls:[server.urls].flat().filter(url=>!/:53(\?|$)/.test(url))})).filter(({urls})=>urls.length);
 }catch(error){
  // A direct connection may still work.
  console.error('TURN credentials failed:',error instanceof Error?error.message:error);
  return undefined;
 }
}
