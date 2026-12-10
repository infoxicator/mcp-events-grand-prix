import {seriesTitle,teamName} from '../src/race/branding';
import type {Env} from './index';
import {verifyAccessOwner} from './access';
import {liveAvailable,livePairingAvailable} from './live-providers';
import {json,privateHeaders,readSmallBody} from './http';
import type {LiveStrategist} from '../src/race/strategy-events';
import {isMatchup} from '../src/race/matchup';
import {isCircuit} from '../src/race/track';
import {isLiveKey,isRoomId,liveInvitation,liveLabel,liveSpectatorURL,pairingChallenge,
 LIVE_CALL_LIMIT,LIVE_PAIR_PATH,LIVE_TIME_MS,OWNER_LIVE_PATH,type LiveInvitation,type LivePhase} from '../src/race/live';

export const roomStub = (env: Env, room: string) => env.ROOMS.get(env.ROOMS.idFromName(room));
export interface LiveControls extends LiveInvitation {phase:LivePhase}

export async function handlePairing(req: Request, env: Env, onRoomActive?: (room: string) => void) {
 const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
 const respond = (data:unknown,status:number) => Response.json(data,{status,headers:{...cors,...privateHeaders}});
 if (req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
 if (req.method!=='POST') return respond({error:'Use POST.'},405);
 if (!livePairingAvailable(env)) return respond({error:'Private live racing is unavailable.'},503);
 const url = new URL(req.url), claim = url.pathname === `${LIVE_PAIR_PATH}/claim`;
 try {
  const raw = await readSmallBody(req);
  if (raw===null) return respond({error:'Pairing request too large.'},413);
  const {room,key,chat} = JSON.parse(raw) as {room?:unknown;key?:unknown;chat?:unknown};
  if (!isRoomId(room) || !isLiveKey(key)) return respond({error:'Invalid pairing.'},400);
  if (!claim) onRoomActive?.(room);
  if (!claim && !(await env.ROOM_CREATION.limit({key:`live-pair:${req.headers.get('CF-Connecting-IP')??'local'}`})).success) {
   return respond({error:'Try again in a minute.'},429);
  }
  const response = await roomStub(env,room).fetch(new Request(`${url.origin}/internal-${claim?'claim':'pair'}?room=${room}`,{
   method:'POST',body:claim?await pairingChallenge(key):JSON.stringify({challenge:key,chat:chat===true}),
  }));
  return new Response(response.body,{status:response.status,headers:{...cors,...privateHeaders,'Content-Type':'application/json'}});
 } catch {
  return respond({error:'Unable to pair this view.'},400);
 }
}

function page(title: string, body: string, status = 200, script?:string) {
 const nonce=script?crypto.randomUUID():undefined;
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · ${seriesTitle}</title>
<style>body{color-scheme:dark;margin:8vh auto;padding:0 20px;max-width:36rem;background:#0a0d12;color:#f5f7fa;font:1rem/1.55 system-ui}
h1{line-height:1.15}form{display:grid;justify-items:start;gap:1rem}select,button,input{font:inherit;padding:.45rem .65rem}input{width:100%;box-sizing:border-box}a{color:#ffc4ca}header a{color:#f5f7fa;text-decoration:none;font-weight:700}header a::before{content:"";display:inline-block;width:.65em;height:.65em;margin-right:.45em;background:#ed3446;transform:skewX(-20deg)}
button{background:#c7192b;color:white;border:0;border-radius:.25rem;cursor:pointer}</style></head>
<body><header><a href="/">${seriesTitle}</a></header><main><h1>${title}</h1>${body}</main>${script?`<script nonce="${nonce}">${script}</script>`:""}</body></html>`,{
  status,headers:{...privateHeaders,'Referrer-Policy':'same-origin','Content-Type':'text/html; charset=utf-8',
   'X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'${nonce?`; script-src 'nonce-${nonce}'`:''}`},
 });
}

function controls(origin:string, match:LiveControls) {
 const stop = match.phase==='running'
  ? `<form method="post" action="${OWNER_LIVE_PATH}?pair=${match.room}"><button name="confirm" value="stop">Stop live race</button></form>`
  : '';
 const active=match.phase==='running';
 return page(active?'Manage live race':liveLabel[match.phase],
  `<p>Race <strong>${match.room.slice(0,8)}</strong></p>${stop}
${active?`<p><label>Spectator invitation <input id="invitation" readonly value="${liveInvitation(match)}"></label></p>
<button type="button" id="copy-invitation">Copy invitation</button> <span id="copy-status" role="status"></span>`:''}
<p><a href="${liveSpectatorURL(origin,match)}" target="_blank" rel="noopener noreferrer">${active?'Open spectator':'Open race archive'} ↗</a></p>`,
  200,active?`
document.getElementById('copy-invitation').onclick=async()=>{
 const input=document.getElementById('invitation');
 const status=document.getElementById('copy-status');
 try{await navigator.clipboard.writeText(input.value);status.textContent='Copied';}
 catch{input.focus();input.select();status.textContent='Invitation selected. Press Ctrl+C or Command+C.';}
};`:undefined);
}

export async function handleOwnerLive(req: Request, env: Env, fetchKeys: typeof fetch) {
 const url = new URL(req.url);
 if (req.method!=='GET' && req.method!=='POST') return page('Method unavailable','',405);
 if (req.method==='POST' && req.headers.get('Origin')!==url.origin) return page('Request rejected','<p>Submit the form from this page.</p>',403);
 if (!await verifyAccessOwner(req,env,fetchKeys)) return page('Owner sign-in required','<p>Sign in through Cloudflare Access to continue.</p>',403);
 const room = url.searchParams.get('pair');
 if (!isRoomId(room)) return page('Pairing required','<p>Owner controls require a pairing link from your MCP client.</p><p><a href="/">Back to the pit wall</a></p>',400);
 const stub = roomStub(env,room);
 const unavailable = (status = 410) => page('Pairing unavailable','<p>This pairing has expired or is no longer available.</p><p><a href="/">Back to the pit wall</a></p>',status);
 if (req.method==='GET') {
  const response = await stub.fetch(`${url.origin}/internal-live`);
  if (!response.ok) return unavailable(response.status);
  const state = await response.json() as {challenge:string;chat?:boolean}|LiveControls;
  if ('phase' in state) return controls(url.origin,state);
  const chat=state.chat&&liveAvailable(env,'jev-vs-jev','chatgpt');
  const provider=liveAvailable(env);
  if(!chat&&!provider)return page('Live racing unavailable','<p>Configure live driver credentials and connect a supported strategist.</p>',503);
  const wantsLuna=url.searchParams.get('matchup')==='jev-vs-luna';
  const wantsVegas=url.searchParams.get('circuit')==='las-vegas';
  const wantsChat=chat&&(!provider||url.searchParams.get('strategist')==='chatgpt');
  const luna = provider&&liveAvailable(env,'jev-vs-luna') ? `<option value="jev-vs-luna"${wantsLuna?' selected':''}>Jev vs Luna</option>` : '';
  const minutes = LIVE_TIME_MS/60_000;
  return page('Confirm live race',`<p>Check that the MCP view shows pairing code <strong>${room.slice(0,8)}</strong>.</p>
<p>Live drivers and the optional provider strategist use your provider quota. One race can run for up to ${minutes} minutes and issue up to ${LIVE_CALL_LIMIT} provider requests.</p>
<form method="post" action="${OWNER_LIVE_PATH}?pair=${room}">
<input type="hidden" name="challenge" value="${state.challenge}">
<label>Circuit <select name="circuit"><option value="monza">Monza</option><option value="las-vegas"${wantsVegas?' selected':''}>Las Vegas</option><option value="silverstone"${url.searchParams.get('circuit')==='silverstone'?' selected':''}>Silverstone</option><option value="spa-francorchamps"${url.searchParams.get('circuit')==='spa-francorchamps'?' selected':''}>Spa-Francorchamps</option></select></label>
<label id="owner-matchup"${wantsChat?' hidden':''}>Driver matchup <select name="matchup"><option value="jev-vs-jev">Jev vs Jev</option>${luna}</select></label>
<label>Strategist <select id="owner-strategist" name="strategist">${provider?'<option value="provider">Race server strategist</option>':''}${chat?`<option value="chatgpt"${wantsChat?' selected':''}>ChatGPT Work</option>`:''}</select></label>
${chat?`<p>ChatGPT guides ${teamName('Ferrari')} in a solo race. After confirming, subscribe in the paired Work chat and click Start race in the widget.</p>`:''}
<button name="confirm" value="start">Confirm and start live race</button></form>`,200,chat&&provider?`
const strategist=document.getElementById('owner-strategist');
strategist.onchange=()=>{document.getElementById('owner-matchup').hidden=strategist.value==='chatgpt';};`:undefined);
 }
 if (req.headers.get('Content-Type')?.split(';')[0]!=='application/x-www-form-urlencoded') return page('Confirmation required','<p>Submit the confirmation form.</p>',400);
 const raw = await readSmallBody(req);
 if (raw===null) return page('Invalid confirmation','',413);
 const form = new URLSearchParams(raw);
 if (form.get('confirm')==='stop') {
  const response = await stub.fetch(new Request(`${url.origin}/internal-stop`,{method:'POST'}));
  return response.ok ? controls(url.origin,await response.json() as LiveControls) : unavailable(response.status);
 }
 const strategist:LiveStrategist|null=form.get('strategist')===null||form.get('strategist')==='provider'?'provider':form.get('strategist')==='chatgpt'?'chatgpt':null;
 const matchup=form.get('matchup'),circuit=form.get('circuit'),challenge=form.get('challenge');
 if(form.get('confirm')!=='start'||!strategist||!isMatchup(matchup)||!isCircuit(circuit)||!isLiveKey(challenge)) return page('Confirmation required','',400);
 const response = await stub.fetch(new Request(`${url.origin}/internal-start?room=${room}`,{
  method:'POST',body:JSON.stringify({matchup,circuit,challenge,strategist}),
 }));
 if (response.status===503) return page('Live racing unavailable','<p>Configure the selected driver and strategist credentials.</p>',503);
 return response.ok ? controls(url.origin,await response.json() as LiveControls) : unavailable(response.status);
}
