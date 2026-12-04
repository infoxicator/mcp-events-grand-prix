import {readFileSync} from 'node:fs';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {copyField} from '../src/clipboard';
import {blocksRaceHotkey,createDriveControls} from '../src/race/drive-controls';
import {updateHudGauge,updateLitSegments} from '../src/race/tcam-telemetry';
import {httpLink,pendingRaceCommand,roomURL} from '../src/race/web-links';
import {invitationCode,parseInvitation,playerURL} from '../src/race/invitation';
import {liveInvitation,newLiveKey,parseLiveInvitation,parseStrategySeatInvitation,strategySeatInvitation} from '../src/race/live';
import type {HostedRoom} from '../src/race/types';

afterEach(()=>vi.unstubAllGlobals());

describe('race UI loading and recovery',()=>{
 const origin='https://race.test';
 const online:HostedRoom={room:'race',token:'owner',origin,links:{
  room:'race',expiresAt:0,owner:'/?room=race#token=owner',
  a:'/?room=race&team=a#token=driver-a',b:'/?room=race&team=b#token=driver-b',spectator:'/?room=race&spectate',
 }};

 it('opens a separate Watch race on the current local Drive circuit',()=>{
  const local:HostedRoom={room:'local',token:'',links:null,origin,local:{
   circuit:'monza',laps:3,speed:1,solo:true,drive:true,watch:false,
  }};
  expect(roomURL(local,'spectator','a','silverstone').href).toBe(origin+'/?watch=&circuit=silverstone');
  expect(roomURL(online,'spectator','a','silverstone').href).toBe(origin+'/?room=race&spectate');
 });

 it('preserves credential-free spectator links and engineer invitations',()=>{
  expect(roomURL(online,'spectator','a').href).toBe(origin+'/?room=race&spectate');
  expect(roomURL({...online,links:null},'spectator','b').href).toBe(origin+'/?room=race&spectate=');
  expect(roomURL(online,'engineer','a').href).toBe(origin+'/?room=race&team=a&engineer=#token=driver-a');
 });

 it('round-trips a hosted Watch AI team link through Join by invitation',()=>{
  const invitation={room:crypto.randomUUID(),team:'b',credential:crypto.randomUUID(),watch:true} as const;
  const url=playerURL(origin,invitation);
  expect(parseInvitation(url,origin)).toEqual(invitation);
  expect(new URL(url).searchParams.get('view')).toBe('pit-wall');
 });

 it('generates Grand Prix invite codes and still parses legacy invitations',()=>{
  const room=crypto.randomUUID(),credential=crypto.randomUUID(),key=newLiveKey();
  const team=invitationCode(room,'b',credential);
  const live=liveInvitation({room,key});
  const rival=strategySeatInvitation({room,key});
  expect(team).toBe(`gp:${room}:b:${credential}`);
  expect(live).toBe(`gp-live:${room}:${key}`);
  expect(rival).toBe(`gp-invite:${room}:${key}`);
  for(const value of [team,`jev:${room}:b:${credential}`]){
   expect(parseInvitation(value,origin)).toEqual({room,team:'b',credential});
  }
  for(const value of [live,`jev-live:${room}:${key}`]){
   expect(parseLiveInvitation(value,origin)).toEqual({room,key});
  }
  for(const value of [rival,`jev-strategy:${room}:${key}`]){
   expect(parseStrategySeatInvitation(value)).toEqual({room,key});
  }
  expect(()=>parseInvitation('race invite',origin)).toThrow('Use the complete race invitation or team link.');
 });

 it('sends a race command once until it is acknowledged or times out',()=>{
  let time=0;
  const command=pendingRaceCommand(()=>time);
  const send=vi.fn();
  expect(command.run(send)).toBe(true);
  expect(command.pending).toBe(true);
  expect(command.run(send)).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
  time=5000;
  expect(command.pending).toBe(false);
  expect(command.failed).toBe(true);
  expect(command.run(send)).toBe(true);
  command.reset();
  expect(command.pending).toBe(false);
  expect(command.failed).toBe(false);
  expect(command.run(send)).toBe(true);
  expect(send).toHaveBeenCalledTimes(3);
 });

 it('does not expose the close control before the setup module has mounted',()=>{
  const html=readFileSync(new URL('../mcp-app.html',import.meta.url),'utf8');
  const close=html.match(/<button id="mcp-back-feed"[^>]+>/)?.[0];
  expect(close).toMatch(/\bhidden\b/);
  expect(close).toMatch(/\bdisabled\b/);
 });

 it('renders only the Team B invitation controls in the widget',()=>{
  const html=readFileSync(new URL('../mcp-app.html',import.meta.url),'utf8');
  expect(html).toContain('id="mcp-guest-invite"');
  expect(html).not.toMatch(/id="mcp-(legacy-bar|play|sharing|invite|copy|release-seat|join-web)"/);
 });

 it('limits room navigation to HTTP and HTTPS links without credentials',()=>{
  const base='https://race.test';
  expect(httpLink('/?room=abc#token=def',base)?.href).toBe(base+'/?room=abc#token=def');
  expect(httpLink('javascript:alert(1)',base)).toBeUndefined();
  expect(httpLink('https://user:password@race.test',base)).toBeUndefined();
  expect(httpLink('https://[broken',base)).toBeUndefined();
 });
});

describe('copy feedback',()=>{
 function setupClipboard(writeText:ReturnType<typeof vi.fn>){
  const field={value:'first invitation',focus:vi.fn(),select:vi.fn()};
  const button={disabled:false,isConnected:true,textContent:'Copy invitation',setAttribute:vi.fn(),removeAttribute:vi.fn()};
  vi.stubGlobal('document',{execCommand:vi.fn(()=>false),activeElement:field});
  vi.stubGlobal('navigator',{clipboard:{writeText}});
  return {field,button,input:field as unknown as HTMLInputElement,control:button as unknown as HTMLButtonElement};
 }

 it('blocks duplicate copies and ignores a completion after the invitation changed',async()=>{
  let complete!:()=>void;
  const writeText=vi.fn(()=>new Promise<void>(resolve=>{complete=resolve;}));
  const {button,field,input,control}=setupClipboard(writeText);
  const copy=copyField(control,input,'Copied','Select and copy');
  expect(button.disabled).toBe(true);
  await copyField(control,input,'Copied','Select and copy');
  expect(writeText).toHaveBeenCalledExactlyOnceWith('first invitation');
  field.value='replacement invitation';
  complete();
  await copy;
  expect(button.disabled).toBe(false);
  expect(button.textContent).toBe('Copy invitation');
 });

 it('leaves the invitation selected and offers a retry when clipboard access fails',async()=>{
  const {button,field,input,control}=setupClipboard(vi.fn().mockRejectedValue(new Error('Clipboard blocked')));
  expect(await copyField(control,input,'Copied','Select and copy')).toBe(false);
  expect(field.select).toHaveBeenCalled();
  expect(button.textContent).toBe('Select and copy');
  expect(button.disabled).toBe(false);
 });

 it('confirms a successful fallback copy without writing again',async()=>{
  const writeText=vi.fn();
  const {button,input,control}=setupClipboard(writeText);
  vi.mocked(document.execCommand).mockReturnValue(true);
  expect(await copyField(control,input,'Copied','Select and copy')).toBe(true);
  expect(button.textContent).toBe('Copied');
  expect(writeText).not.toHaveBeenCalled();
 });
});

describe('cockpit input and instruments',()=>{
 it('blocks driving and broadcast shortcuts in an editor, composition or modal',()=>{
  class Target {
   constructor(readonly editable=false){}
   closest(){return this.editable?this:null;}
  }
  const querySelector=vi.fn().mockReturnValue(null);
  vi.stubGlobal('Element',Target);
  vi.stubGlobal('HTMLElement',Target);
  vi.stubGlobal('document',{querySelector});
  const hotkey=(overrides:Partial<KeyboardEvent>={})=>blocksRaceHotkey({key:'Escape',target:null,...overrides} as KeyboardEvent);
  expect(hotkey({target:new Target(true) as unknown as Element})).toBe(true);
  expect(hotkey({isComposing:true})).toBe(true);
  expect(hotkey({defaultPrevented:true})).toBe(true);
  expect(hotkey()).toBe(false);
  querySelector.mockReturnValue({});
  expect(hotkey()).toBe(true);
 });

 it('neutralizes pedals and pulses when driving becomes inactive',()=>{
  vi.stubGlobal('Element',class {});
  vi.stubGlobal('window',new EventTarget());
  vi.stubGlobal('document',Object.assign(new EventTarget(),{activeElement:null}));
  vi.stubGlobal('navigator',{});
  const controls=createDriveControls({} as Parameters<typeof createDriveControls>[0]);
  controls.touch.throttle=1;
  controls.touch.steer=-1;
  controls.touch.drsPulse=true;
  expect(controls.poll(.016,false).inputs).toMatchObject({throttle:0,steer:0,drsToggle:false});
  expect(controls.poll(.016,true).inputs).toMatchObject({throttle:0,steer:0,drsToggle:false});
  controls.dispose();
 });

 it('updates gauges through a transform only when the displayed level changes',()=>{
  let transform='';
  const write=vi.fn((next:string)=>{transform=next;});
  const style={get transform(){return transform;},set transform(next){write(next);}};
  const gauge={style} as HTMLElement;
  updateHudGauge(gauge,'Y',.501);
  updateHudGauge(gauge,'Y',.504);
  expect(write).toHaveBeenCalledExactlyOnceWith('scaleY(0.5)');
  updateHudGauge(gauge,'X',1.25);
  expect(write).toHaveBeenLastCalledWith('scaleX(1)');
 });

 it('touches only the segments that cross the current light level',()=>{
  const bars=Array.from({length:5},()=>({classList:{toggle:vi.fn()}}));
  const elements=bars as unknown as Element[];
  expect(updateLitSegments(elements,2,2)).toBe(2);
  expect(bars.every(bar=>!bar.classList.toggle.mock.calls.length)).toBe(true);
  expect(updateLitSegments(elements,2,4)).toBe(4);
  expect(bars.map(bar=>bar.classList.toggle.mock.calls)).toEqual([[],[],[['lit',true]],[['lit',true]],[]]);
  expect(updateLitSegments(elements,4,99)).toBe(5);
  expect(bars[4].classList.toggle).toHaveBeenCalledExactlyOnceWith('lit',true);
  expect(updateLitSegments(elements,5,4)).toBe(4);
  expect(bars[4].classList.toggle).toHaveBeenLastCalledWith('lit',false);
 });
});
