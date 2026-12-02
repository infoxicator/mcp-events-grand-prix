import type {Connection} from './network';
import type {Race,Team} from './types';
import {getTrack} from './track';
import {kerbHeight} from './suspension';

export interface RadioSpeech {start:()=>void;word:(charIndex:number)=>void;end:()=>void}

/** One audible feed per origin. Unlock and ownership both require a user gesture. */
export function raceAudio(button:HTMLButtonElement,level:HTMLInputElement,connection:Connection){
 let context:AudioContext|undefined,output:GainNode|undefined,engine:OscillatorNode|undefined,
     engineGain:GainNode|undefined,engineFilter:BiquadFilterNode|undefined,noise:AudioBuffer|undefined;
 let opening:AudioContext|undefined;
 let cancelResume:(()=>void)|undefined,release:(()=>void)|undefined;
 let active=false,pending=false,disposed=false,gear=0,service=-1,lastFx=-Infinity,lastDistance=Infinity,lastRaceTime=-Infinity;
 const cues=new Set<()=>void>();
 let radio:{utterance:SpeechSynthesisUtterance;end:()=>void}|undefined;
 const heard:Record<Team,number>={a:-1,b:-1};
 const read=(key:string)=>{try{return localStorage.getItem(key);}catch{return null;}};
 const save=(key:string,value:string)=>{try{localStorage.setItem(key,value);}catch{/* Embedded view without storage. */}};
 let volume=Number(read('jev-volume')??.42);
 if(!Number.isFinite(volume))volume=.42;volume=Math.min(1,Math.max(0,volume));level.value=String(volume);
 const label=()=>{button.textContent=active?'Mute sound':read('jev-muted')==='0'?'Resume sound':'Enable sound';button.setAttribute('aria-pressed',String(active));};
 const hidden=()=>document.hidden||document.documentElement.dataset.mcpHidden==='true';
 function quiet(){if(context&&engineGain)engineGain.gain.setTargetAtTime(0,context.currentTime,.025);gear=0;service=-1;lastDistance=Infinity;}
 function stopRadio(){
  if(!radio)return;
  const {end}=radio;
  radio=undefined;
  speechSynthesis.cancel();
  end();
 }
 function stop(){
  opening=undefined;
  cancelResume?.();
  active=false;
  if(context&&output)output.gain.setTargetAtTime(0,context.currentTime,.009);
  release?.();
  release=undefined;
  stopRadio();
  label();
 }
 function speakRadio(line:string,speech:RadioSpeech){
  if(!active||volume===0||hidden()||!window.speechSynthesis||!window.SpeechSynthesisUtterance)return;
  const voice=speechSynthesis.getVoices().find(v=>v.localService&&v.lang.startsWith('en'));
  if(!voice)return;
  stopRadio();
  const utterance=new SpeechSynthesisUtterance(line);
  utterance.voice=voice;utterance.volume=volume;utterance.rate=1.14;
  const current=radio={utterance,end:speech.end};
  const finish=()=>{if(radio===current){radio=undefined;speech.end();}};
  utterance.onstart=()=>{if(radio===current)speech.start();};
  utterance.onboundary=event=>{if(radio===current&&event.name==='word')speech.word(event.charIndex);};
  utterance.onend=finish;utterance.onerror=finish;
  try{speechSynthesis.speak(utterance);}catch{radio=undefined;return;}
  return ()=>{if(radio===current){radio=undefined;speechSynthesis.cancel();}};
 }
 button.onclick=async()=>{
  if(active){save('jev-muted','1');stop();return;}if(pending||disposed||hidden())return;
  if(!navigator.locks){button.textContent='Audio unavailable';return;}
  pending=true;
  let audio:AudioContext|undefined;
  const unavailable=()=>{if(!disposed)button.textContent='Audio unavailable';};
  try{
   window.speechSynthesis?.getVoices();
   const Audio=window.AudioContext??(window as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
   if(!Audio){unavailable();return;}
   const a=audio=opening=new Audio();
   let timer:ReturnType<typeof setTimeout>|undefined;
   // Invoke resume inside the trusted click. Bound the wait before claiming either audio lock.
   const resumed=await new Promise<boolean>(resolve=>{
    cancelResume=()=>resolve(false);
    timer=setTimeout(cancelResume,1500);
    void a.resume().then(()=>resolve(a.state==='running'),cancelResume);
   }).finally(()=>{clearTimeout(timer);cancelResume=undefined;});
   const abandoned=()=>disposed||opening!==a||hidden();
   if(abandoned())return;
   if(!resumed){unavailable();return;}
   await navigator.locks.request('jev-broadcast-audio',{ifAvailable:true},async lock=>{
    if(abandoned())return;
    if(!lock){button.textContent='Sound in another tab';return;}
    const claimed=await connection.claimAudio();
    let engineStarted=false;
    try{
     if(abandoned())return;
     if(!claimed){button.textContent='Sound in another window';return;}
     context=a;output=a.createGain();output.gain.value=0;output.connect(a.destination);
     engine=a.createOscillator();engine.type='sawtooth';engineFilter=a.createBiquadFilter();engineFilter.type='lowpass';
     engineGain=a.createGain();engineGain.gain.value=0;engine.connect(engineFilter).connect(engineGain).connect(output);
     engine.start();engineStarted=true;
     noise=a.createBuffer(1,a.sampleRate*.32,a.sampleRate);const data=noise.getChannelData(0);
     for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
     output.gain.setTargetAtTime(volume*.52,a.currentTime,.025);
     lastRaceTime=-Infinity;
     active=true;save('jev-muted','0');label();
     await new Promise<void>(resolve=>{release=resolve;});
     if(a.state==='running'&&!hidden()&&!disposed)await new Promise(resolve=>setTimeout(resolve,45));
    }finally{
     if(claimed)connection.releaseAudio();
     if(context===a){
      for(const dispose of cues)dispose();
      if(engineStarted)engine?.stop();
      engine?.disconnect();engineFilter?.disconnect();engineGain?.disconnect();output?.disconnect();
      context=engine=output=engineGain=engineFilter=noise=undefined;
     }
     if(a.state!=='closed')await a.close().catch(()=>{});
    }
   });
  }catch{unavailable();}
  finally{
   if(opening===audio)opening=undefined;
   if(audio&&audio.state!=='closed')await audio.close().catch(()=>{});
   pending=false;
  }
 };
 level.oninput=()=>{
  const next=Number(level.value);
  if(!Number.isFinite(next))return;
  volume=Math.max(0,Math.min(1,next));save('jev-volume',String(volume));
  if(active&&!hidden()&&context&&output)output.gain.setTargetAtTime(volume*.52,context.currentTime,.025);
  if(volume===0)stopRadio();
 };
 function cue(hz:number,end:number,duration:number,loudness:number,rough:boolean,delay=0,pan=0){
  const a=context!,now=a.currentTime+delay,g=a.createGain(),filter=a.createBiquadFilter();filter.type='bandpass';filter.Q.value=rough?.95:2.1;
  filter.frequency.setValueAtTime(hz,now);filter.frequency.exponentialRampToValueAtTime(end,now+duration);
  const src=rough?Object.assign(a.createBufferSource(),{buffer:noise!,loop:true}):a.createOscillator();
  if('frequency' in src){src.type='sawtooth';src.frequency.setValueAtTime(hz,now);src.frequency.exponentialRampToValueAtTime(end,now+duration);}
  g.gain.setValueAtTime(.001,now);g.gain.exponentialRampToValueAtTime(loudness,now+.012);g.gain.exponentialRampToValueAtTime(.001,now+duration);
  const stereo=a.createStereoPanner();stereo.pan.value=pan;src.connect(filter).connect(g).connect(stereo).connect(output!);src.start(now);src.stop(now+duration+.012);
  const disconnect=()=>{src.onended=null;src.disconnect();filter.disconnect();g.disconnect();stereo.disconnect();cues.delete(disconnect);};
  src.onended=disconnect;cues.add(disconnect);
 }
 function update(r:Race,team:Team,connected:boolean){
  if(!context||!active)return;
  if(r.time<lastRaceTime){heard.a=heard.b=-1;lastFx=-Infinity;quiet();for(const dispose of cues)dispose();}
  lastRaceTime=r.time;
  if(!connected||hidden()||r.phase!=='racing'){quiet();return;}
  if(context.state!=='running')return;
  const car=r.cars[team],t=context.currentTime,load=Number.isFinite(car.throttle)?Math.min(1,Math.max(.08,car.throttle)):.08;
  engine!.frequency.setTargetAtTime(Number.isFinite(car.rpm)?Math.max(45,car.rpm/60*1.5):45,t,.027);
  engineFilter!.frequency.setTargetAtTime(410+load*1700,t,.05);
  engineGain!.gain.setTargetAtTime(car.pit==='stopped'?.014:gear&&car.gear!==gear?.02:.055+.075*load,t,.025);
  gear=car.gear;
  // An impact takes the transient slot over kerb chatter and passing engines.
  const phase=car.pit==='stopped'?(car.pitTime<.38?0:car.pitTime<1.57?1:car.pitTime<2.15?2:3):-1;
  const impact=car.lastImpact?.time??-1,age=r.time-impact;
  if(impact>=0&&impact!==heard[team]&&age>=0&&age<.17&&gear){
   cue(820,82,.20,.47,true);lastFx=t;
  }else if(phase>=0&&phase!==service){if(phase===1||phase===2){for(let corner=0;corner<4;corner++)cue(1900+corner*80,770,.12,.16,true,corner*.039,corner%2?.68:-.68);}else cue(570,160,.105,.29,true);lastFx=t;}
  else if(phase<0&&car.speed>15&&t-lastFx>.38){
   const track=getTrack(r.circuit);
   if(kerbHeight(track,car.distance,car.offset+.81)+kerbHeight(track,car.distance,car.offset-.81)>.019||Math.abs(car.lateralG)>3.9){
    cue(1300,740,.13,.085,true);lastFx=t;
   }else{
    let nearest=Math.abs(r.cars[team==='a'?'b':'a'].distance-car.distance);
    for(const other of r.field)nearest=Math.min(nearest,Math.abs(other.distance-car.distance));
    if(nearest<5&&lastDistance>=5){cue(405,153,.48,.14,false);lastFx=t;}lastDistance=nearest;
   }
  }
  heard[team]=impact;service=phase;
 }
 connection.onAudioLost=stop;
 const visibility=()=>{
  if(hidden()){
   if(pending&&!active){stop();return;}
   quiet();stopRadio();
   if(context&&output)output.gain.setTargetAtTime(0,context.currentTime,.015);
  }else if(active&&context&&output){
   output.gain.setTargetAtTime(volume*.52,context.currentTime,.025);
   if(context.state!=='running'&&context.state!=='closed')void context.resume().catch(()=>{});
  }
 };
 document.addEventListener('visibilitychange',visibility);document.addEventListener('mcp-visibility',visibility);
 label();return {update,speakRadio,dispose(){if(disposed)return;disposed=true;document.removeEventListener('visibilitychange',visibility);document.removeEventListener('mcp-visibility',visibility);button.onclick=level.oninput=null;if(connection.onAudioLost===stop)connection.onAudioLost=undefined;stop();}};
}
