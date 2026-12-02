import{c as qt,a as ua,P as Kt,f as va,e as pa,m as ba,x as Vt,g as Yt,i as ma,o as jt,M as Wt,N as _t,j as fa,O as ga,l as ha,Q as ae,R as g,n as ya,b as Ea,A as ka,u as Aa,U as Ta,q as st,p as La}from"./event-log-view-BEzJ4X2E.js";function Me(s){if(!s||!Number.isFinite(s))return"—:—.———";const n=Math.floor(s/60),h=s-n*60;return`${n}:${h.toFixed(3).padStart(6,"0")}`}const ye=(s,n,h)=>Math.max(n,Math.min(h,s));function Sa(s,n=.07,h=1.38){const S=Math.abs(s);if(S<=n)return 0;const r=(S-n)/(1-n);return Math.sign(s)*Math.pow(ye(r,0,1),h)}function Ca(s){const n=new Set,h=new AbortController,{signal:S}=h;let r=!1,F=!1,$=!1,q=0,R=0,w=0;const K=new Map;let B=null,V=null,Q=0;const E={throttle:0,brake:0,steer:0,ersOvertake:!1,drsPulse:!1,shiftUpPulse:!1,shiftDownPulse:!1,lookBack:!1};function j(y){return y instanceof HTMLInputElement||y instanceof HTMLSelectElement||y instanceof HTMLTextAreaElement}const G=new Set(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space","Backspace"]);window.addEventListener("keydown",y=>{if(y.metaKey||y.ctrlKey||y.altKey||j(y.target))return;G.has(y.code)&&y.preventDefault();const D=!y.repeat&&!n.has(y.code);if(n.add(y.code),!!D)switch(y.code){case"Escape":s.onPause();break;case"Space":case"KeyF":r=!0;break;case"KeyE":case"KeyX":case"PageUp":F=!0;break;case"KeyQ":case"KeyZ":case"PageDown":$=!0;break;case"KeyC":s.onCamera();break;case"KeyR":case"Backspace":s.onFlashback();break;case"KeyM":s.onMfdCycle();break;case"KeyP":s.onBoxToggle();break;case"KeyT":s.onCompoundCycle();break;case"Digit1":case"KeyJ":s.onErsMode(-1);break;case"Digit2":case"KeyK":s.onErsMode(1);break;case"BracketLeft":s.onBrakeBias(-1);break;case"BracketRight":s.onBrakeBias(1);break;case"KeyH":s.onHaloToggle();break;case"KeyL":s.onRacingLineToggle();break;case"KeyV":s.onAudioToggle();break}},{signal:S}),window.addEventListener("keyup",y=>{n.delete(y.code)},{signal:S}),window.addEventListener("blur",()=>{n.clear(),q=0,R=0,w=0},{signal:S}),window.addEventListener("gamepadconnected",y=>{B=y.gamepad.index,V=y.gamepad.id},{signal:S}),window.addEventListener("gamepaddisconnected",y=>{B===y.gamepad.index&&(B=null,V=null,K.clear())},{signal:S});function Z(){if(!navigator.getGamepads)return null;const y=navigator.getGamepads();if(B!==null){const D=y[B];if(D&&D.connected)return D}for(const D of y)if(D&&D.connected)return B=D.index,V=D.id,D;return V=null,null}function A(y,D){const ee=!!y.buttons[D]?.pressed,k=K.get(D)??!1;return K.set(D,ee),ee&&!k}function W(y,D){const ee=ye(y,.001,.05),k=Z();let se=!1,le=!1,re=!1,Ae=!1,Ee=0,d=0,l=0,C=!1;if(k){if(A(k,9)&&s.onPause(),D)se=A(k,3),le=A(k,5),re=A(k,4),A(k,2)&&s.onFlashback(),A(k,8)&&s.onCamera(),A(k,1)&&s.onMfdCycle(),A(k,12)&&s.onErsMode(1),A(k,13)&&s.onErsMode(-1),A(k,14)&&s.onBrakeBias(-1),A(k,15)&&s.onBrakeBias(1);else for(const Ne of[1,2,3,4,5,8,12,13,14,15])A(k,Ne);Ee=ye(k.buttons[7]?.value??0,0,1),d=ye(k.buttons[6]?.value??0,0,1),l=Sa(-(k.axes[0]??0)),C=!!k.buttons[0]?.pressed,Ae=!!k.buttons[11]?.pressed}const M=n.has("KeyW")||n.has("ArrowUp")?1:0,T=n.has("KeyS")||n.has("ArrowDown")?1:0,O=n.has("KeyA")||n.has("ArrowLeft"),U=n.has("KeyD")||n.has("ArrowRight"),x=(O?1:0)-(U?1:0),H=M>q?7.5:10.5;q+=(M-q)*Math.min(1,ee*H),Math.abs(q-M)<.01&&(q=M);const Y=T>R?8.5:11.5;R+=(T-R)*Math.min(1,ee*Y),Math.abs(R-T)<.01&&(R=T);const c=x===0?11:Math.sign(x)!==Math.sign(w)?13:6.4;w+=(x-w)*Math.min(1,ee*c),Math.abs(w-x)<.01&&(w=x);const be=ye(Math.max(q,Ee,E.throttle),0,1),ce=ye(Math.max(R,d,E.brake),0,1),Te=Math.abs(l)>.01||Math.abs(E.steer)>.01,oe=Math.abs(l)>.01?l:Math.abs(E.steer)>.01?E.steer:ye(w,-1,1),me=n.has("ShiftLeft")||n.has("ShiftRight")||n.has("KeyO")||C||E.ersOvertake,Ue=n.has("KeyB")||n.has("KeyN")||Ae||E.lookBack,Le={throttle:be,brake:ce,steer:oe,ersOvertake:me,drsToggle:r||se||E.drsPulse,shiftUp:F||le||E.shiftUpPulse,shiftDown:$||re||E.shiftDownPulse,analogSteer:Te};return r=!1,F=!1,$=!1,E.drsPulse=!1,E.shiftUpPulse=!1,E.shiftDownPulse=!1,{inputs:Le,lookBack:Ue,gamepadName:V}}function N(y,D,ee=70){const k=performance.now();if(k-Q<45)return;const se=Z();if(!se?.vibrationActuator?.playEffect)return;const le=ye(y,0,1),re=ye(D,0,1);le<.04&&re<.04||(Q=k,se.vibrationActuator.playEffect("dual-rumble",{startDelay:0,duration:ee,weakMagnitude:re,strongMagnitude:le}).catch(()=>{}))}function X(){r=!1,F=!1,$=!1,E.drsPulse=!1,E.shiftUpPulse=!1,E.shiftDownPulse=!1}function z(){h.abort(),n.clear(),K.clear()}return{poll:W,rumble:N,touch:E,clearPulses:X,dispose:z}}const Ie=(s,n,h)=>Math.max(n,Math.min(h,s));function Ma(s=null){let n=null,h=null,S=null,r=null,F=null,$=null,q=null,R=null,w=null,K=null,B=null,V=null,Q=null,E=null,j=null,G=!0,Z=!1,A=.36,W=1,N=0;function X(){if(n)return n;const d=window.AudioContext||window.webkitAudioContext;if(!d)return null;try{s?(n=s,s=null):n=new d}catch{return null}h=n.createGain(),h.gain.value=G?A:0,h.connect(n.destination),$=n.createBiquadFilter(),$.type="lowpass",$.frequency.value=950,$.Q.value=2.6,q=n.createGain(),q.gain.value=1e-4,$.connect(q),q.connect(h),S=n.createOscillator(),S.type="sawtooth",S.frequency.value=180,S.connect($),r=n.createOscillator(),r.type="triangle",r.frequency.value=90;const l=n.createGain();l.gain.value=.65,r.connect(l),l.connect($),F=n.createOscillator(),F.type="sawtooth",F.frequency.value=360;const C=n.createGain();C.gain.value=.24,F.connect(C),C.connect($),R=n.createOscillator(),R.type="sine",R.frequency.value=1400,w=n.createGain(),w.gain.value=1e-4,R.connect(w),w.connect(h);const M=n.sampleRate*2,T=n.createBuffer(1,M,n.sampleRate),O=T.getChannelData(0);for(let Y=0;Y<M;Y++)O[Y]=Math.random()*2-1;const U=n.createBufferSource();U.buffer=T,U.loop=!0,B=n.createBiquadFilter(),B.type="bandpass",B.frequency.value=500,B.Q.value=.8,K=n.createGain(),K.gain.value=1e-4,U.connect(B),B.connect(K),K.connect(h);const x=n.createBufferSource();x.buffer=T,x.loop=!0,Q=n.createBiquadFilter(),Q.type="bandpass",Q.frequency.value=1650,Q.Q.value=6.5,V=n.createGain(),V.gain.value=1e-4,x.connect(Q),Q.connect(V),V.connect(h),j=n.createOscillator(),j.type="square",j.frequency.value=48;const H=n.createBiquadFilter();return H.type="lowpass",H.frequency.value=160,E=n.createGain(),E.gain.value=1e-4,j.connect(H),H.connect(E),E.connect(h),S.start(),r.start(),F.start(),R.start(),U.start(),x.start(),j.start(),n}function z(){const d=X();d&&d.state==="suspended"&&d.resume().catch(()=>{})}function y(d){G=d,G&&n?.state==="suspended"&&n.resume().catch(()=>{}),n&&h&&h.gain.setTargetAtTime(G?A:0,n.currentTime,.04)}function D(d){A=Ie(d,0,1),n&&h&&G&&h.gain.setTargetAtTime(A,n.currentTime,.04)}function ee(d){if(!n&&G&&d.active&&!Z&&(Z=!0,z()),!n||!G||n.state!=="running")return;const l=n.currentTime;if(!d.active){q.gain.setTargetAtTime(1e-4,l,.08),w.gain.setTargetAtTime(1e-4,l,.08),K.gain.setTargetAtTime(1e-4,l,.08),V.gain.setTargetAtTime(1e-4,l,.08),E.gain.setTargetAtTime(1e-4,l,.08);return}d.gear!==W&&d.gear>0&&W>0&&(N=l+.042),W=d.gear;const C=Ie(d.rpm,3200,13400),M=d.onRevLimiter?Math.sin(l*95)>0?1:.92:1,T=C/20*M;S.frequency.setTargetAtTime(T,l,.025),r.frequency.setTargetAtTime(T*.5,l,.025),F.frequency.setTargetAtTime(T*2.01,l,.025);const O=.35+d.throttle*.65,U=520+C/13200*2600*O;$.frequency.setTargetAtTime(U,l,.03);const x=l<N,H=x?.05:.14+d.throttle*.14+C/13200*.09;q.gain.setTargetAtTime(H,l,x?.008:.035);const Y=Ie(d.speed/95,0,1),c=1150+C/13200*1850+(d.ersDeploying?420:0);R.frequency.setTargetAtTime(c,l,.04);const be=d.ersDeploying?.065:d.brake>.2&&d.speed>18?.035*d.brake:.014+d.throttle*.018;w.gain.setTargetAtTime(be,l,.05),B.frequency.setTargetAtTime(340+Y*1300,l,.06),K.gain.setTargetAtTime(Y*Y*.11,l,.06);const ce=Ie(Math.max(d.wheelspin,d.lockup),0,1);Q.frequency.setTargetAtTime(1400+ce*750,l,.04),V.gain.setTargetAtTime(ce>.1?ce*.12:1e-4,l,.035);const Te=d.offTrack?Math.min(.14,.03+Y*.12):d.onKerb?Math.min(.11,.02+Y*.09):1e-4;j.frequency.setTargetAtTime(d.offTrack?34+Y*28:54+Y*42,l,.04),E.gain.setTargetAtTime(Te,l,.03)}function k(d,l,C,M="sine",T=0){if(!G)return;const O=X();if(!O||!h||O.state!=="running")return;const U=O.currentTime+T,x=O.createOscillator(),H=O.createGain();x.type=M,x.frequency.setValueAtTime(d,U),H.gain.setValueAtTime(1e-4,U),H.gain.linearRampToValueAtTime(C,U+.008),H.gain.exponentialRampToValueAtTime(1e-4,U+l),x.connect(H),H.connect(h),x.start(U),x.stop(U+l+.02)}function se(d){d?k(987.77,.38,.24,"triangle",0):k(659.25,.13,.18,"triangle",0)}function le(){k(1860,.055,.11,"sine",0),k(2340,.075,.13,"sine",.065)}function re(d){if(!G)return;const l=X();if(!l||!h||l.state!=="running")return;const C=Ie(d,.15,1),M=l.currentTime,T=l.createOscillator(),O=l.createGain();T.type="sawtooth",T.frequency.setValueAtTime(125+C*60,M),T.frequency.exponentialRampToValueAtTime(28,M+.22),O.gain.setValueAtTime(.28*C,M),O.gain.exponentialRampToValueAtTime(1e-4,M+.24),T.connect(O),O.connect(h),T.start(M),T.stop(M+.26)}function Ae(){if(!G)return;const d=X();if(!d||!h||d.state!=="running")return;const l=d.currentTime,C=d.createOscillator(),M=d.createGain();C.type="sine",C.frequency.setValueAtTime(920,l),C.frequency.exponentialRampToValueAtTime(240,l+.26),M.gain.setValueAtTime(.16,l),M.gain.exponentialRampToValueAtTime(1e-4,l+.28),C.connect(M),M.connect(h),C.start(l),C.stop(l+.3)}function Ee(){s&&(s.close().catch(()=>{}),s=null),n&&(n.close().catch(()=>{}),n=null)}return{unlock:z,setEnabled:y,isEnabled:()=>G,setVolume:D,update:ee,playStartBeep:se,playDrsBeep:le,playImpact:re,playFlashback:Ae,dispose:Ee}}const rt=["tcam","cockpit","chase","nose"],Jt={tcam:"T-CAM",cockpit:"COCKPIT",chase:"CHASE",nose:"NOSE"},Ra=["human","jev","autopilot"],wa=["human","autopilot"],ot={human:"YOU",jev:"JEV",luna:"LUNA",autopilot:"AUTOPILOT"},dt=["full","corners","off"],Be=["harvest","balanced","deploy"],Ge=["soft","medium","hard","intermediate","wet"],Qt={soft:"S",medium:"M",hard:"H",intermediate:"I",wet:"W"},pe=(s,n,h)=>Math.max(n,Math.min(h,s));function Oa(s){return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}function Pa(s,n={}){const h=new URLSearchParams(location.search),S=n.embedded===!0,r=n.team??(h.get("team")==="b"?"b":"a"),F=S?null:h.get("driver"),$=S?null:h.get("engineer"),q=n.autostart??h.has("autostart");let R="tcam",w="full",K="auto",B="medium",V=!0,Q=!0,E=56,j=1,G=!1,Z,A=r==="a"?"hard":"soft",W="car",N=!1,X=!1,z=0,y=performance.now(),D=0,ee="",k=0,se=0,le=0,re=0,Ae=0,Ee=0,d,l,C=!1,M=!1,T=[],O=!1,U=0,x="",H=[],Y="",c=qt(r,s,{role:"driver",shouldDecide:e=>!S&&(e.driverMode?.[r]??"jev")==="jev"}),be=null,ce=null;const Te=ua(.045),oe=()=>{const e=s.links?.[r]??`${location.origin}/?room=${s.room}&team=${r}#token=${s.token}`,a=new URL(e,location.origin);return a.searchParams.set("engineer",""),a.href},me=()=>s.links?.spectator??`${location.origin}/?room=${s.room}&spectate`,Ue=()=>s.links?.[r]??`${location.origin}/?room=${s.room}&team=${r}#token=${s.token}`,Le=document.getElementById("app");Le.innerHTML=`
 <div class="drive-mode" id="drive-root" data-seat="${r}"${S?' data-embedded="true"':""}${s.live?' data-live="true"':""}>
  <div class="drive-viewport" id="drive-viewport">
   <div class="drive-loading" id="drive-loading">
    <div class="drive-eyebrow">MCP GRAND PRIX · DRIVE MODE</div>
    <p id="drive-loading-text">Connecting to race room &amp; loading 3D circuit…</p>
   </div>
  </div>

  <div class="drive-hud" id="drive-hud" hidden>
   <div class="drive-topbar">
    <div class="drive-brand-nav">
     <a class="drive-home-link" href="/" title="Back to MCP Grand Prix">MCP <b>GP</b></a>
     <span class="drive-conn-pill" id="drive-conn-pill">CONNECTING</span>
     <div class="drive-corner-pill">
      <span id="drive-circuit-tag">MONZA</span>
      <b id="drive-corner-name">Start / Finish</b>
     </div>
    </div>

    <div class="drive-mode-switcher" id="drive-mode-switcher" role="group" aria-label="Driver control mode">
     <button type="button" data-dmode="human" class="active" title="Drive manually (G to cycle)">YOU</button>
     <button type="button" data-dmode="jev" title="Let Jev AI drive your car (G to cycle)">JEV</button>
     <button type="button" data-dmode="autopilot" title="Let car drive itself on optimal racing line (G to cycle)">AUTOPILOT</button>
    </div>

    <div class="drive-quick-actions">
     <button type="button" class="drive-eng-pill" id="drive-eng-pill" data-state="mock" title="Click to configure or open Strategy Engineer Pit Wall">
      <i class="dot"></i><span id="drive-eng-label">ENG: MOCKED</span>
     </button>
     <button type="button" class="drive-chip-btn" id="drive-cam-btn" title="Cycle camera (C)">CAM: <b id="drive-cam-label">T-CAM</b> <kbd>C</kbd></button>
     <button type="button" class="drive-chip-btn" id="drive-line-btn" title="Dynamic Racing Line (L)">LINE: <b id="drive-line-label">FULL</b> <kbd>L</kbd></button>
     <button type="button" class="drive-chip-btn" id="drive-audio-btn" title="Toggle V6 Hybrid Audio">SOUND: <b id="drive-audio-label">ON</b></button>
     <button type="button" class="drive-chip-btn" id="drive-menu-btn" title="Menu / Lobby (ESC)">MENU <kbd>ESC</kbd></button>
    </div>
   </div>

   <div class="drive-radio-stack" id="drive-radio-stack">
    <div class="drive-strategy-strip" id="drive-strategy-strip">
     <span class="dst-tag" id="dst-pace">PACE: BALANCED</span>
     <span class="dst-tag" id="dst-ers">ERS: BALANCED</span>
     <span class="dst-tag" id="dst-tactic">HOLD</span>
     <span class="dst-box" id="dst-box" hidden>BOX THIS LAP</span>
    </div>
    ${s.live?'<section class="drive-team-radio" id="drive-team-radio" aria-labelledby="drive-team-radio-title" hidden></section>':""}
    <div class="drive-radio-banner" id="drive-radio-banner" hidden>
     <div class="drb-head">
      <span class="drb-speaker" id="drb-speaker">STRATEGY ENGINEER</span>
      <span class="drb-source" id="drb-source">MOCKED</span>
      <span class="drb-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
     </div>
     <p class="drb-text" id="drb-text"></p>
    </div>
   </div>

   <div class="drive-lights-gantry" id="drive-lights" hidden>
    <div class="drive-lights-bar">
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
     <div class="drive-light-pod"><i></i><i></i></div>
    </div>
    <div class="drive-launch-guide">
     <div class="drive-launch-label" id="drive-launch-label">HOLD YOUR BREATH — LIGHTS SEQUENCE</div>
    </div>
   </div>

   <div class="drive-alert" id="drive-alert" hidden></div>
   <div class="drive-rear-chip" id="drive-rear-chip" hidden>◀ REAR VIEW ▶</div>

   <div class="drive-left-stack">
   <div class="drive-timing" id="drive-timing">
    <div class="drive-timing-head">
     <div class="drive-pos"><small>POS</small><strong id="drive-pos-val">P1</strong></div>
     <div class="drive-lap-box"><span>LAP</span><b id="drive-lap-val">1 / 3</b></div>
    </div>
    <div class="drive-clock-row">
     <span class="drive-cur-lap" id="drive-cur-lap">0:00.000</span>
     <span class="drive-delta" id="drive-flag-chip">GREEN</span>
    </div>
    <div class="drive-best-row">
     <span>BEST <b id="drive-best-lap">—:—.———</b></span>
     <span class="drive-invalid-tag" id="drive-pen-tag" hidden>+5s</span>
    </div>
    <div class="drive-sectors" id="drive-sectors">
     <i data-state="idle">S1</i><i data-state="idle">S2</i><i data-state="idle">S3</i>
    </div>
    <div class="drive-standings" id="drive-standings"></div>
   </div>


    <div class="drive-minimap">
     <svg id="drive-map-svg" viewBox="0 0 1000 1000" aria-label="Circuit minimap">
      <path class="dm-track" id="dm-track"/>
      <g class="dm-field" id="dm-field"></g>
      <circle class="dm-rival" id="dm-rival" r="36"/>
      <circle class="dm-player" id="dm-player" r="46"/>
     </svg>
    </div>
   <div class="drive-mfd" id="drive-mfd">
    <div class="drive-mfd-tabs">
     <button type="button" data-mfd="car" class="active">CAR</button>
     <button type="button" data-mfd="pit">PIT</button>
     <button type="button" data-mfd="room">PIT WALL</button>
    </div>
    <div class="drive-mfd-body">
     <div class="drive-mfd-page" id="mfd-car">
      <div class="drive-tyre-grid" id="mfd-tyres">
       <div class="drive-tyre-card" data-health="good"><small>TYRE LIFE</small><b id="mfd-tyre-life">100%</b></div>
       <div class="drive-tyre-card" data-health="good"><small>TEMP</small><b id="mfd-tyre-temp">85°C</b></div>
      </div>
      <div class="drive-mfd-row"><span>ERS Mode <kbd>F</kbd></span><b id="mfd-ers-val">BALANCED</b></div>
      <div class="drive-mfd-row">
       <span>Brake Bias <kbd>[</kbd><kbd>]</kbd></span>
       <div class="drive-mini-stepper">
        <button type="button" id="mfd-bb-dec">−</button>
        <b id="mfd-bb-val">56%</b>
        <button type="button" id="mfd-bb-inc">+</button>
       </div>
      </div>
      <div class="drive-mfd-row"><span>Damage</span><b id="mfd-dmg-val">0%</b></div>
      <div class="drive-mfd-row"><span>Warnings / Pen</span><b id="mfd-warn-val">0 / 0s</b></div>
     </div>

     <div class="drive-mfd-page" id="mfd-pit" hidden>
      <div class="drive-mfd-row"><span>Active Compound</span><b id="mfd-cur-tyre">SOFT</b></div>
      <div class="drive-mfd-row"><span>Next Compound</span><b id="mfd-next-tyre">HARD</b></div>
      <div class="drive-compound-picks" id="mfd-compound-picks">
       ${Ge.map(e=>`<button type="button" data-c="${e}" class="${e===A?"selected":""}">${Qt[e]}</button>`).join("")}
      </div>
      <button type="button" class="drive-box-btn" id="mfd-box-btn">REQUEST BOX THIS LAP <kbd>P</kbd></button>
      <div class="drive-mfd-row"><span>Est. Pit Stop</span><b id="mfd-pit-est">2.6s</b></div>
     </div>

     <div class="drive-mfd-page" id="mfd-room" hidden>
      <div class="drive-mfd-row"><span>Driver</span><b id="mfd-driver-val">YOU</b></div>
      <div class="drive-mfd-row"><span>Engineer</span><b id="mfd-eng-val">MOCKED</b></div>
      <div class="drive-mfd-actions">
       <button type="button" class="drive-box-btn" id="mfd-eng-toggle">Switch to Joined Engineer</button>
       <a class="drive-mfd-link" id="mfd-pitwall-link" href="${oe()}" target="_blank">Open Strategy Pit Wall ↗</a>
       <button type="button" class="drive-mfd-link" id="mfd-copy-eng">Copy Engineer Invite Link</button>
       <a class="drive-mfd-link" id="mfd-broadcast-link" href="${me()}" target="_blank">Open World Feed ↗</a>
      </div>
      <div class="drive-mfd-rc">
       <button type="button" data-rc-rain="dry">Dry</button>
       <button type="button" data-rc-rain="light">Rain</button>
       <button type="button" data-rc-sc="1">Safety Car</button>
      </div>
     </div>
    </div>
   </div>
   </div>

   <div class="drive-tacho" id="drive-tacho">
    <div class="drive-shift-leds" id="drive-shift-leds">${"<i></i>".repeat(15)}</div>
    <div class="drive-tacho-main">
     <svg class="tach-arc" viewBox="0 0 240 94" aria-hidden="true">
      <defs><linearGradient id="drive-rev-spectrum"><stop stop-color="#29e5a1"/><stop offset=".48" stop-color="#f5c95a"/><stop offset=".78" stop-color="#ff3548"/><stop offset="1" stop-color="#ed64ff"/></linearGradient></defs>
      <path class="tach-track" d="M13 83 C28 -9 211 -9 227 83"/>
      <path id="drive-rev-arc" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" d="M13 83 C28 -9 211 -9 227 83"/>
     </svg>
     <div class="drive-pedal-col">
      <div class="drive-pedal-track"><div class="drive-pedal-fill brake" id="drive-brk-bar"></div></div>
      <small>BRK</small>
     </div>
     <div class="drive-speed-block">
      <div class="drive-speed-num" id="drive-speed-val">000</div>
      <div class="drive-speed-unit">KM/H</div>
      <div class="drive-rpm-readout" id="drive-rpm-val">4000 RPM</div>
     </div>
     <div class="drive-gear-box">
      <small>GEAR</small>
      <div class="drive-gear-val" id="drive-gear-val">1</div>
     </div>
     <div class="drive-pedal-col">
      <div class="drive-pedal-track"><div class="drive-pedal-fill throttle" id="drive-thr-bar"></div></div>
      <small>THR</small>
     </div>
    </div>
    <div class="drive-status-pills">
     <span class="drive-drs-pill" id="drive-drs-pill" data-state="off">DRS</span>
     <span class="drive-assist-lamp" id="drive-driver-lamp" data-mode="human">YOU</span>
     <span class="drive-assist-lamp" id="drive-tc-lamp">TC</span>
     <span class="drive-assist-lamp" id="drive-abs-lamp">ABS</span>
    </div>
    <div class="drive-ers-wrap">
     <div class="drive-ers-head">
      <span>ERS BATTERY</span>
      <b class="drive-ers-mode" id="drive-ers-mode" data-mode="balanced">BALANCED · 90%</b>
     </div>
     <div class="drive-ers-bar"><div class="drive-ers-fill" id="drive-ers-fill" style="width:90%"></div></div>
    </div>
    <div class="drive-fuel-row">
     <span>FUEL <b id="drive-fuel-val">34.0 KG</b></span>
     <span>BB <b id="drive-bb-val">56%</b></span>
     <span>TYRE <b id="drive-tyre-badge">SOFT</b></span>
    </div>
   </div>

   <div class="drive-touch" id="drive-touch" hidden>
    <div class="drive-touch-group">
     <button type="button" class="drive-touch-btn" id="touch-left">◀</button>
     <button type="button" class="drive-touch-btn" id="touch-right">▶</button>
     <button type="button" class="drive-touch-btn small" id="touch-drs">DRS</button>
     <button type="button" class="drive-touch-btn small" id="touch-ers">ERS</button>
    </div>
    <div class="drive-touch-group">
     <button type="button" class="drive-touch-btn brk" id="touch-brk">BRK</button>
     <button type="button" class="drive-touch-btn gas" id="touch-gas">GAS</button>
    </div>
   </div>
  </div>

  <!-- ROOM LOBBY OVERLAY -->
  <div class="drive-overlay" id="drive-lobby">
   <div class="drive-card">
    <div class="drive-card-head">
     <div>
      <div class="drive-eyebrow">MCP GRAND PRIX · LIVE ROOM LOBBY · ${Kt[r].name.toUpperCase()} #${Kt[r].number}</div>
      <h1 id="lobby-title">Drive Mode</h1>
     </div>
     <div class="drive-head-links">
      <a class="drive-exit-link" id="lobby-broadcast-link" href="${me()}" target="_blank">World Feed ↗</a>
      <a class="drive-exit-link" href="/">All Modes</a>
     </div>
    </div>

    <div class="drive-setup-grid">
     <div>
      <div class="drive-group">
       <div class="drive-group-label">Driver Control <small>(Switch anytime mid-race with G)</small></div>
       <div class="drive-seg" id="lobby-driver-seg">
        <button type="button" data-dmode="human" class="selected">You (Drive)</button>
        <button type="button" data-dmode="jev">Jev (AI)</button>
        <button type="button" data-dmode="autopilot">Autopilot</button>
       </div>
       <p class="drive-mode-desc" id="lobby-driver-desc">Drive the car yourself with keyboard, gamepad, or touch controls.</p>
      </div>

      <div class="drive-group">
       <div class="drive-group-label">Strategy Engineer <small>(Pit Wall Radio)</small></div>
       <div class="drive-seg" id="lobby-eng-seg">
        <button type="button" data-emode="mock" class="selected">Mocked Engineer</button>
        <button type="button" data-emode="joined">Join Strategy Engineer</button>
       </div>
       <div class="drive-eng-box" id="lobby-eng-box">
        <div class="drive-eng-status" id="lobby-eng-status">Automatic strategist will call pace, ERS &amp; pit stops over team radio.</div>
        <div class="drive-eng-actions">
         <a class="drive-secondary-btn small" id="lobby-open-pitwall" href="${oe()}" target="_blank">Open Strategy Pit Wall ↗</a>
         <button type="button" class="drive-secondary-btn small" id="lobby-copy-eng">Copy Engineer Link</button>
        </div>
       </div>
      </div>

      <div class="drive-group">
       <div class="drive-group-label">Circuit</div>
       <div class="drive-seg" id="lobby-circuit-seg">
        <button type="button" data-circuit="monza" class="selected">Monza · Day</button>
        <button type="button" data-circuit="silverstone">Silverstone · Day</button>
        <button type="button" data-circuit="las-vegas">Las Vegas · Night</button>
       </div>
      </div>
     </div>

     <div class="drive-assists-panel">
      <h3>Driving Assists (When You Drive)</h3>
      <div class="drive-assist-row">
       <span>Gearbox</span>
       <div class="drive-seg" id="opt-gearbox">
        <button type="button" data-val="auto" class="selected">Auto</button>
        <button type="button" data-val="manual">Manual</button>
       </div>
      </div>
      <div class="drive-assist-row">
       <span>Traction Control</span>
       <div class="drive-seg" id="opt-tc">
        <button type="button" data-val="full">Full</button>
        <button type="button" data-val="medium" class="selected">Medium</button>
        <button type="button" data-val="off">Off</button>
       </div>
      </div>
      <div class="drive-assist-row">
       <span>Anti-Lock Brakes</span>
       <div class="drive-seg" id="opt-abs">
        <button type="button" data-val="on" class="selected">On</button>
        <button type="button" data-val="off">Off</button>
       </div>
      </div>
      <div class="drive-assist-row">
       <span>Dynamic Racing Line</span>
       <div class="drive-seg" id="opt-line">
        <button type="button" data-val="full" class="selected">Full</button>
        <button type="button" data-val="corners">Corners</button>
        <button type="button" data-val="off">Off</button>
       </div>
      </div>
      <div class="drive-assist-row">
       <span>Pit Assist</span>
       <div class="drive-seg" id="opt-pit">
        <button type="button" data-val="on" class="selected">On</button>
        <button type="button" data-val="off">Off</button>
       </div>
      </div>
      <div class="drive-pad-badge" id="lobby-pad-badge">Room: ${s.room.slice(0,8)} · Connecting…</div>
     </div>
    </div>

    <div class="drive-controls-strip">
     <span><kbd>W</kbd>/<kbd>↑</kbd> Gas</span>
     <span><kbd>S</kbd>/<kbd>↓</kbd> Brake</span>
     <span><kbd>A</kbd><kbd>D</kbd> Steer</span>
     <span><kbd>G</kbd> Switch Driver</span>
     <span><kbd>Space</kbd> DRS</span>
     <span><kbd>Shift</kbd> ERS Boost</span>
     <span><kbd>C</kbd> Camera</span>
     <span><kbd>V</kbd> Rear View</span>
     <span><kbd>P</kbd> Box</span>
     <span><kbd>ESC</kbd> Menu</span>
    </div>

    <div class="drive-cta-row">
     <button type="button" class="drive-primary-btn" id="drive-start-btn" disabled>Connecting to room…</button>
     <a class="drive-secondary-btn" href="${Ue()}" target="_blank">Classic Pit Wall ↗</a>
    </div>
   </div>
  </div>

  <!-- PAUSE / LIVE MENU OVERLAY -->
  <div class="drive-overlay" id="drive-pause" hidden>
   <div class="drive-card compact">
    <div class="drive-card-head">
     <div>
      <div class="drive-eyebrow">LIVE ROOM MENU · RACE CONTINUES IN REAL TIME</div>
      <h2>Cockpit Controls</h2>
     </div>
     <button type="button" class="drive-exit-link" id="pause-close-btn">Resume</button>
    </div>

    <div class="drive-group">
     <div class="drive-group-label">Driver Control</div>
     <div class="drive-seg" id="pause-driver-seg">
      <button type="button" data-dmode="human">You (Drive)</button>
      <button type="button" data-dmode="jev">Jev (AI)</button>
      <button type="button" data-dmode="autopilot">Autopilot</button>
     </div>
    </div>

    <div class="drive-group">
     <div class="drive-group-label">Strategy Engineer</div>
     <div class="drive-seg" id="pause-eng-seg">
      <button type="button" data-emode="mock">Mocked Engineer</button>
      <button type="button" data-emode="joined">Joined Strategy Engineer</button>
     </div>
     <div class="drive-eng-actions" style="margin-top:8px">
      <a class="drive-secondary-btn small" href="${oe()}" target="_blank">Open Strategy Pit Wall ↗</a>
      <button type="button" class="drive-secondary-btn small" id="pause-copy-eng">Copy Engineer Link</button>
     </div>
    </div>

    <div class="drive-cta-row">
     <button type="button" class="drive-primary-btn" id="pause-resume-btn">Back to Cockpit</button>
     <button type="button" class="drive-secondary-btn" id="pause-reset-btn">Reset Lobby</button>
     <a class="drive-secondary-btn" href="${me()}" target="_blank">World Feed ↗</a>
    </div>
   </div>
  </div>

  <!-- RESULTS OVERLAY -->
  <div class="drive-overlay" id="drive-results" hidden>
   <div class="drive-card">
    <div class="drive-card-head">
     <div>
      <div class="drive-eyebrow">▧ CHEQUERED FLAG · OFFICIAL ROOM CLASSIFICATION</div>
      <h2 id="res-title">Race Complete</h2>
     </div>
     <a class="drive-exit-link" href="/">All Modes</a>
    </div>
    <div class="drive-summary-stats">
     <div class="drive-stat-box"><small>FINISH POS</small><b id="res-pos">P1</b></div>
     <div class="drive-stat-box"><small>BEST LAP</small><b id="res-best">—:—.———</b></div>
     <div class="drive-stat-box"><small>PIT STOPS</small><b id="res-stops">0</b></div>
     <div class="drive-stat-box"><small>PENALTIES</small><b id="res-pen">0s</b></div>
    </div>
    <table class="drive-results-table">
     <thead><tr><th>POS</th><th>DRIVER</th><th>TYRE</th><th>TIME / STATUS</th></tr></thead>
     <tbody id="res-tbody"></tbody>
    </table>
    <div class="drive-cta-row">
     <button type="button" class="drive-primary-btn" id="res-again-btn">Race Again ↗</button>
     <button type="button" class="drive-secondary-btn" id="res-replay-btn">↶ Instant Replay</button>
     <a class="drive-secondary-btn" href="${me()}" target="_blank">World Feed ↗</a>
    </div>
   </div>
  </div>
 </div>${S?'<section id="race-event-log" class="race-event-log" aria-labelledby="event-log-title"></section>':""}`;const Ne=new Map(Array.from(Le.querySelectorAll("[id]"),e=>[e.id,e])),t=e=>Ne.get(e);S&&Le.querySelectorAll('[data-dmode="jev"]').forEach(e=>{e.hidden=!0});const Xt=S?va(t("race-event-log"),c):null,Re=s.live?pa(t("drive-team-radio"),r,()=>c,{sendDriverQuestion:n.sendDriverQuestion}):null,lt=t("drive-viewport"),zt=t("drive-hud"),Zt=t("drive-loading"),ea=t("drive-lobby"),we=t("drive-pause"),ct=t("drive-results"),ut=t("drive-lights"),vt=Array.from(ut.querySelectorAll(".drive-light-pod")),ta=t("drive-rev-arc");let pt=-1;const aa=Array.from(t("drive-shift-leds").querySelectorAll("i")),ia=Array.from(t("drive-sectors").querySelectorAll("i")),Fe=ba(lt);let He=null,qe=!0;const ke=Ca({onCamera:()=>gt(),onFlashback:()=>{},onPause:()=>{const e=c.state;e&&e.race.phase!=="lobby"&&e.race.phase!=="finished"&&(N=!N,we.hidden=!N)},onMfdCycle:()=>{W=W==="car"?"pit":W==="pit"?"room":"car",We()},onBoxToggle:()=>yt(),onCompoundCycle:()=>{const e=(Ge.indexOf(A)+1)%Ge.length;A=Ge[e],t("mfd-compound-picks").querySelectorAll("button").forEach(a=>a.classList.toggle("selected",a.dataset.c===A)),t("mfd-next-tyre").textContent=A.toUpperCase()},onErsMode:e=>{const a=Z??c.state?.race.cars[r].instruction.ers??"balanced",o=(Be.indexOf(a)+e+Be.length)%Be.length;Z=Be[o],te(`ERS: ${Z.toUpperCase()}`,"info",1400)},onBrakeBias:e=>{E=pe(E+e,50,64)},onHaloToggle:()=>{qe=!qe},onRacingLineToggle:()=>ht(),onAudioToggle:()=>ft()}),de=Ma(n.audioOutput);let ie=!0,Oe=n.circuit??(Vt(h.get("circuit"))?h.get("circuit"):"monza"),_=Yt(Oe);const $e=()=>S&&(document.hidden||document.documentElement.dataset.mcpHidden==="true");function Ke(){const e=ma(lt,_);return e.setMode(At()),e.setRacingLine(w,r),e}let J=$e()?void 0:Ke();function bt(){const{LENGTH:e,pointAt:a}=_,o=Array.from({length:Math.ceil(e/25)},(u,v)=>a(v*25));t("dm-track").setAttribute("d",o.map((u,v)=>`${v?"L":"M"}${u.x.toFixed(1)},${u.z.toFixed(1)}`).join(" ")+"Z");const i=o.map(u=>u.x),f=o.map(u=>u.z),p=160;t("drive-map-svg").setAttribute("viewBox",`${Math.min(...i)-p} ${Math.min(...f)-p} ${Math.max(...i)-Math.min(...i)+p*2} ${Math.max(...f)-Math.min(...f)+p*2}`);const b=t("dm-field");b.innerHTML="";for(let u=0;u<jt.length;u++){const v=document.createElementNS("http://www.w3.org/2000/svg","circle");v.setAttribute("r","26"),v.setAttribute("fill",Wt[jt[u].team][0]),b.append(v)}}bt();function te(e,a="info",o=3400){Ae=performance.now()+o;const i=t("drive-alert");i.textContent=e,i.dataset.tone=a,i.hidden=!1}function ue(e){return e?.driverMode?.[r]??"human"}function fe(e){return e?.engineerMode?.[r]??"mock"}function De(e){c.send({type:"driver-mode",mode:e}),te(e==="human"?"YOU ARE DRIVING":e==="jev"?"JEV TAKING CONTROL":"AUTOPILOT ENGAGED",e==="human"?"green":e==="jev"?"red":"info",2500)}function na(){const e=oe(),a=me();for(const o of["mfd-pitwall-link","lobby-open-pitwall"]){const i=document.getElementById(o);i&&(i.href=e)}for(const o of["mfd-broadcast-link","lobby-broadcast-link"]){const i=document.getElementById(o);i&&(i.href=a)}}async function Ve(e=!1){if(!s.local)return s;if(be)return be;const a=s.local,o=ue(c.state),i=e&&d!==void 0&&d!=="lobby"&&d!=="finished";return be=(async()=>{te("OPENING LIVE ROOM FOR PIT WALL…","info",2500);const f=new URLSearchParams({drive:"",circuit:Oe,laps:String(a.laps)}),p=await fetch("/api/rooms?"+f.toString(),{method:"POST"});if(!p.ok)throw new Error("Could not open online room ("+p.status+").");const b=await p.json();if(X)throw new Error("Drive view closed");const u=new URL(b.owner),v=new URLSearchParams(u.hash.slice(1)).get("token")??"";u.searchParams.set("drive",""),u.searchParams.set("team",r),u.searchParams.set("engineer","joined"),history.replaceState(null,"",u.pathname+u.search+u.hash),s={room:b.room,token:v,links:b},ce={driverMode:o,engineerMode:"joined",start:i},se=0,re=0,d=void 0;const P=c,L=qt(r,s,{role:"driver",shouldDecide:Se=>(Se.driverMode?.[r]??"jev")==="jev"});return kt(L),c=L,P.close(),na(),s})().finally(()=>{be=null}),be}function Pe(e){if(e==="joined"&&s.local){Ve(!0).catch(()=>te("COULD NOT OPEN LIVE ROOM","red",3e3));return}c.send({type:"engineer-mode",mode:e}),te(e==="joined"?"STRATEGY ENGINEER: LIVE PIT WALL":"STRATEGY ENGINEER: MOCKED AUTO","info",2500)}let Ye;async function je(e){if(s.local)try{await Ve(!0)}catch{te("COULD NOT OPEN LIVE ROOM","red",3e3);return}const a=oe();try{if(await navigator.clipboard.writeText(a),X)return;clearTimeout(Ye);const o=e.textContent;e.textContent="Copied link ✓",Ye=setTimeout(()=>{e.textContent=o},1800)}catch{window.prompt("Copy Strategy Engineer Pit Wall link:",a)}}function ve(e,a){const o=t(e);o.addEventListener("click",i=>{const f=i.target.closest("button");if(!f)return;const p=f.dataset.val??f.dataset.dmode??f.dataset.emode??f.dataset.circuit;p&&(o.querySelectorAll("button").forEach(b=>b.classList.toggle("selected",b===f)),a(p))})}t("drive-mode-switcher").addEventListener("click",e=>{const o=e.target.closest("button")?.dataset.dmode;o&&De(o)}),ve("lobby-driver-seg",e=>De(e)),ve("pause-driver-seg",e=>De(e)),ve("lobby-eng-seg",e=>Pe(e)),ve("pause-eng-seg",e=>Pe(e)),t("drive-eng-pill").onclick=()=>{W="room",We();const e=c.state;fe(e)==="joined"&&!e?.engineerConnected?.[r]?window.open(oe(),"_blank"):Pe(fe(e)==="mock"?"joined":"mock")},t("mfd-eng-toggle").onclick=()=>{const e=fe(c.state);Pe(e==="mock"?"joined":"mock")},t("lobby-copy-eng").onclick=()=>{je(t("lobby-copy-eng"))},t("pause-copy-eng").onclick=()=>{je(t("pause-copy-eng"))},t("mfd-copy-eng").onclick=()=>{je(t("mfd-copy-eng"))};for(const[e,a]of[["mfd-pitwall-link",oe],["lobby-open-pitwall",oe],["mfd-broadcast-link",me],["lobby-broadcast-link",me]])t(e).onclick=o=>{s.local&&(o.preventDefault(),Ve(!0).then(()=>window.open(a(),"_blank")).catch(()=>te("COULD NOT OPEN LIVE ROOM","red",3e3)))};ve("lobby-circuit-seg",e=>{Vt(e)&&c.send({type:"circuit",circuit:e})}),ve("opt-gearbox",e=>{K=e}),ve("opt-tc",e=>{B=e}),ve("opt-abs",e=>{V=e==="on"}),ve("opt-line",e=>{w=e,J?.setRacingLine(w,r),t("drive-line-label").textContent=w.toUpperCase()}),ve("opt-pit",e=>{Q=e==="on"});const mt=()=>{n.onStart?n.onStart():c.send({type:"start"})};t("drive-start-btn").onclick=()=>{ie&&de.unlock(),mt()},t("drive-menu-btn").onclick=()=>{N=!N,we.hidden=!N},t("pause-close-btn").onclick=()=>{N=!1,we.hidden=!0},t("pause-resume-btn").onclick=()=>{N=!1,we.hidden=!0},t("pause-reset-btn").onclick=()=>{N=!1,we.hidden=!0,O=!1,c.send({type:"reset"})},t("res-again-btn").onclick=()=>{O=!1,c.send({type:"reset"})},t("res-replay-btn").onclick=()=>c.send({type:"replay"}),t("drive-cam-btn").onclick=()=>gt(),t("drive-line-btn").onclick=()=>ht();function ft(){ie=!ie,ie&&de.unlock(),de.setEnabled(ie),t("drive-audio-label").textContent=ie?"ON":"OFF"}t("drive-audio-btn").onclick=()=>ft();function gt(){R=rt[(rt.indexOf(R)+1)%rt.length],t("drive-cam-label").textContent=Jt[R],te(`CAMERA: ${Jt[R]}`,"info",1400)}function ht(){w=dt[(dt.indexOf(w)+1)%dt.length],J?.setRacingLine(w,r),t("drive-line-label").textContent=w.toUpperCase(),te(`RACING LINE: ${w.toUpperCase()}`,"info",1400)}function We(){t("drive-mfd").querySelectorAll(".drive-mfd-tabs button").forEach(e=>{e.classList.toggle("active",e.dataset.mfd===W)}),t("mfd-car").hidden=W!=="car",t("mfd-pit").hidden=W!=="pit",t("mfd-room").hidden=W!=="room"}t("drive-mfd").querySelectorAll(".drive-mfd-tabs button").forEach(e=>{e.onclick=()=>{W=e.dataset.mfd,We()}}),t("mfd-bb-dec").onclick=()=>{E=pe(E-1,50,64)},t("mfd-bb-inc").onclick=()=>{E=pe(E+1,50,64)},t("mfd-compound-picks").addEventListener("click",e=>{const a=e.target.closest("button"),o=a?.dataset.c;o&&(A=o,t("mfd-compound-picks").querySelectorAll("button").forEach(i=>i.classList.toggle("selected",i===a)),t("mfd-next-tyre").textContent=o.toUpperCase())});function yt(){const e=c.state?.race.cars[r];if(!e)return;const a=!e.instruction.box;c.send({type:"radio",instruction:{...e.instruction,box:a,tyre:a?A:e.compound,line:a?`Box this lap for ${A} tyres.`:"Stay out. Cancelling pit request."}}),te(a?`BOX ARMED · ${A.toUpperCase()}`:"BOX CANCELLED · STAY OUT","amber",2200)}t("mfd-box-btn").onclick=()=>yt(),t("mfd-room").querySelectorAll("[data-rc-rain]").forEach(e=>{e.onclick=()=>c.send({type:"race-control",hazard:{kind:"rain",level:e.dataset.rcRain}})}),t("mfd-room").querySelector("[data-rc-sc]").onclick=()=>{const a=!!c.state?.race.control?.safetyCar?{kind:"safety-car-in"}:{kind:"safety-car",when:"now"};c.send({type:"race-control",hazard:a})};const Et=e=>{if(!(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement)&&!e.repeat&&e.code==="KeyG"){const a=S?wa:Ra,o=ue(c.state),i=a.indexOf(o),f=a[(i+1)%a.length];De(f)}};if(window.addEventListener("keydown",Et),"ontouchstart"in window||navigator.maxTouchPoints>0){t("drive-touch").hidden=!1;const e=(f,p)=>{const b=t(f);b.addEventListener("pointerdown",u=>{u.preventDefault(),p(!0)}),b.addEventListener("pointerup",()=>p(!1)),b.addEventListener("pointercancel",()=>p(!1)),b.addEventListener("pointerleave",()=>p(!1))};let a=!1,o=!1;const i=()=>{ke.touch.steer=(a?1:0)-(o?1:0)};e("touch-left",f=>{a=f,i()}),e("touch-right",f=>{o=f,i()}),e("touch-gas",f=>{ke.touch.throttle=f?1:0}),e("touch-brk",f=>{ke.touch.brake=f?1:0}),e("touch-ers",f=>{ke.touch.ersOvertake=f}),t("touch-drs").addEventListener("pointerdown",f=>{f.preventDefault(),ke.touch.drsPulse=!0})}function kt(e){Re&&(e.onQuestionAccepted=Re.onAccepted,e.onQuestionError=Re.onError),e.onReplay=a=>{a.length&&(T=a,O=!0,U=performance.now(),ct.hidden=!0,te("INSTANT REPLAY · 0.65×","purple",3e3))},e.onSnapshot=(a,o)=>{if(X)return;if(Te.push(a,o),ce&&e.team){const L=ce;ce=null,ue(a)!==L.driverMode&&e.send({type:"driver-mode",mode:L.driverMode}),fe(a)!==L.engineerMode&&e.send({type:"engineer-mode",mode:L.engineerMode}),L.start&&a.race.phase==="lobby"&&a.connected.a&&a.connected.b&&e.send({type:"start"})}!C&&e.team&&(C=!0,(F==="human"||F==="jev"||F==="autopilot")&&ue(a)!==F&&c.send({type:"driver-mode",mode:F}),($==="joined"||$==="mock")&&fe(a)!==$&&c.send({type:"engineer-mode",mode:$}));const i=n.canStart?.()??!0,f=n.startReady?.(a)??!0;q&&!M&&e.team&&i&&f&&a.race.phase==="lobby"&&a.connected.a&&a.connected.b&&(M=!0,mt()),a.race.circuit!==Oe&&(Oe=a.race.circuit,_=Yt(Oe),J?.dispose(),J=$e()?void 0:Ke(),bt());const p=ue(a);p==="human"&&l&&l!=="human"&&(j=pe(a.race.cars[r].gear||1,1,8)),l=p;const u=fe(a)==="joined"||!!(a.chatStrategy||a.guestChatStrategy),v=a.latestChatRadio?.[r]??a.race.radio.filter(L=>!(L.team!==r||L.consultation||u&&L.source!=="live"||L.speaker!=="ENGINEER"&&L.source==="mock")).at(-1);if(v&&v.id>se){se=v.id,le=performance.now()+7500;const L=t("drive-radio-banner");t("drb-speaker").textContent=v.strategist==="chatgpt"?"CHATGPT STRATEGIST":v.speaker==="ENGINEER"?"STRATEGY ENGINEER":`${v.speaker} (DRIVER)`,t("drb-source").textContent=v.source==="live"?"LIVE PIT WALL":v.source==="fallback"?"FALLBACK":"MOCKED",L.dataset.source=v.source,t("drb-text").textContent=`"${v.text}"`,L.hidden=!1}const P=a.race.events.filter(L=>L.team===r&&["pit","limits","collision","lap","overtake"].includes(L.kind)).at(-1);if(P&&P.id>re){re=P.id;const L=P.kind==="collision"||P.kind==="limits"?"red":P.kind==="pit"?"amber":P.kind==="lap"?"purple":"green";te(P.message,L,3e3)}}}kt(c);function At(){return R==="tcam"?r==="a"?"tcam-a":"tcam-b":R==="cockpit"?r==="a"?"cockpit-a":"cockpit-b":R==="nose"?r==="a"?"nose-a":"nose-b":r==="a"?"chase-a":"chase-b"}Object.defineProperty(window,"__raceState",{configurable:!0,get:()=>c.state}),window.__driveDebug={getState:()=>c.state,getMode:()=>({driverMode:ue(c.state),engineerMode:fe(c.state),engineerConnected:!!c.state?.engineerConnected?.[r],camera:R,racingLine:w,seat:r,room:s.room,local:!!s.local,engineerUrl:oe()}),setDriverMode:De,setEngineerMode:Pe};let Tt=-1/0,Lt,St,Ct,Mt=!1,Rt=!1;function sa(e){const a=ue(e),o=fe(e),i=!!e.engineerConnected?.[r];if(Lt===a&&St===o&&Mt===i&&Ct===e.race.circuit&&Rt===c.canReset)return;Lt=a,St=o,Mt=i,Ct=e.race.circuit,Rt=c.canReset,t("drive-mode-switcher").querySelectorAll("button").forEach(u=>{u.classList.toggle("active",u.dataset.dmode===a)});for(const u of["lobby-driver-seg","pause-driver-seg"])t(u).querySelectorAll("button").forEach(v=>{v.classList.toggle("selected",v.dataset.dmode===a)});const f=a==="human"?"Drive the car yourself with WASD/Arrows, Gamepad (dual rumble), or Touch.":a==="jev"?"Jev AI drives your car using the room’s live/mock driver pipeline. Take over anytime with G.":"Built-in deterministic autopilot holds the optimal racing line and obeys Strategy Engineer calls.";t("lobby-driver-desc").textContent!==f&&(t("lobby-driver-desc").textContent=f);for(const u of["lobby-eng-seg","pause-eng-seg"])t(u).querySelectorAll("button").forEach(v=>{v.classList.toggle("selected",v.dataset.emode===o)});const p=t("drive-eng-pill"),b=o==="mock"?"mock":i?"connected":"waiting";p.dataset.state=b,t("drive-eng-label").textContent=b==="mock"?"ENG: MOCKED":b==="connected"?"ENG: LIVE":"ENG: JOIN ↗",t("lobby-eng-status").textContent=o==="mock"?"Automatic Strategy Engineer will call pace, ERS & pit stops over team radio.":i?"● Strategy Engineer connected on Pit Wall — live radio active.":"○ Waiting for Strategy Engineer to join via the Pit Wall link below.",t("lobby-eng-status").dataset.state=b,t("mfd-driver-val").textContent=ot[a],t("mfd-eng-val").textContent=b==="mock"?"MOCKED":b==="connected"?"LIVE CONNECTED":"WAITING",t("mfd-eng-toggle").textContent=o==="mock"?"Switch to Joined Engineer":"Switch to Mocked Engineer",t("lobby-circuit-seg").querySelectorAll("button").forEach(u=>{u.classList.toggle("selected",u.dataset.circuit===e.race.circuit),u.disabled=!c.canReset})}function ra(e,a,o){const i=a.cars[r],f=a.cars[r==="a"?"b":"a"],p=ue(e),b=ha(a),u=Math.max(1,b.findIndex(m=>m.entry.seat===r)+1),v=a.phase==="lobby",P=a.phase==="finished"&&!O;ae(document.body,"data-phase",a.phase),ae(document.body,"data-room",e.room),ae(document.body,"data-circuit",a.circuit),ae(document.body,"data-connected",String(e.connected.a&&e.connected.b)),ae(document.body,"data-driver-mode",p),ae(document.body,"data-engineer-mode",fe(e));const L=J?.ready;if(Zt.hidden=L||v,ea.hidden=!v,ct.hidden=!P,zt.hidden=v,Re?.sync(O),sa(e),v){const m=e.connected.a&&e.connected.b,I=n.canStart?.()??!0,ge=n.startReady?.(e)??!0,ne=t("drive-start-btn");ne.disabled=!m||!I||!ge||c.status!=="CONNECTED",g(ne,m?I?ge?`START ${_.name.toUpperCase()} GRAND PRIX (${a.laps} LAPS) ↗`:"Waiting for ChatGPT to subscribe…":"Waiting for Team A to start…":"Connecting seats…");const he=He?` · Gamepad: ${He}`:"";g(t("lobby-pad-badge"),s.local?`Local Race · 0ms${he}`:`Room ${e.room.slice(0,8)} · ${c.status} (${c.latency}ms)${he}`)}if(g(t("drive-conn-pill"),s.local?"LOCAL · 0MS":`${c.status} · ${c.latency}MS`),g(t("drive-circuit-tag"),_.name.toUpperCase()),g(t("drive-corner-name"),_.cornerName(i.distance)),ut.hidden=a.phase!=="lights",a.phase==="lights"){const m=pe(Math.ceil(5-a.countdown),0,5);m>Ee&&ie&&de.playStartBeep(!1),Ee=m;for(let I=0;I<vt.length;I++)vt[I].classList.toggle("lit",I<m);g(t("drive-launch-label"),p==="human"?"GET READY — FLOOR GAS ON LIGHTS OUT!":p==="jev"?"JEV ON THE GRID — LIGHTS SEQUENCE":"AUTOPILOT ARMED — LIGHTS SEQUENCE")}else d==="lights"&&a.phase==="racing"&&(ie&&de.playStartBeep(!0),te("LIGHTS OUT AND AWAY WE GO!","green",2400)),Ee=0;d=a.phase,g(t("drive-pos-val"),`P${u}`),g(t("drive-lap-val"),`${Math.min(a.laps,i.lap+1)} / ${a.laps}`);const Se=i.finishTime!==null?i.lastLap:Math.max(0,a.time-i.lapStart);g(t("drive-cur-lap"),Se>0?Me(Se):"0:00.000"),g(t("drive-best-lap"),i.bestLap>0?Me(i.bestLap):"—:—.———");const{flag:_e}=ya(a),Ot=a.control?.rain??"dry",Dt=t("drive-flag-chip");g(Dt,O?"REPLAY":_e==="safety-car"?"SAFETY CAR":_e==="yellow"?"YELLOW":Ot!=="dry"?Ea(Ot).toUpperCase():"GREEN"),ae(Dt,"data-sign",_e==="green"?"fast":"slow");const Pt=t("drive-pen-tag");Pt.hidden=i.penalty<=0,i.penalty>0&&g(Pt,`+${i.penalty}s PEN`);for(let m=0;m<3;m++)ae(ia[m],"data-state",i.sector===m?"active":i.splits[m]?i.splitColours[m]:"idle");const xt=b.slice(0,7);u>7&&b[u-1]&&xt.push(b[u-1]);const It=b[0]?.car.distance??0,Nt=[],Je=xt.map(m=>{const I=b.indexOf(m),ge=m.entry.seat===r,ne=I===0?"LEAD":`+${(Math.max(0,It-m.car.distance)/Math.max(30,m.car.speed)).toFixed(1)}s`;Nt.push(m.car.finishTime!==null?"FIN":ne);const he=Wt[m.entry.team]?.[0]??"#ed3446",Ce=m.car.compound??"medium";return`<div class="drive-st-row${ge?" is-player":""}"><span class="drive-st-pos">${I+1}</span><i class="drive-st-bar" style="background:${he}"></i><span class="drive-st-code">${m.entry.code}${ge?` <small>${ot[p]}</small>`:""}</span><span class="drive-st-gap"></span><span class="drive-st-tyre" data-c="${Ce}">${Qt[Ce]}</span></div>`}).join("");if(Je!==x){x=Je;const m=t("drive-standings");m.innerHTML=Je,H=Array.from(m.querySelectorAll(".drive-st-gap"))}H.forEach((m,I)=>g(m,Nt[I])),g(t("dst-pace"),`PACE: ${i.instruction.pace.toUpperCase()}`),g(t("dst-ers"),`ERS: ${(Z??i.instruction.ers).toUpperCase()}`),g(t("dst-tactic"),i.instruction.tactic.toUpperCase());const Qe=t("dst-box");Qe.hidden=!i.instruction.box&&i.pit==="none",Qe.hidden||g(Qe,i.pit!=="none"?`IN PIT LANE · ${i.pit.toUpperCase()}`:`BOX THIS LAP · ${i.instruction.tyre.toUpperCase()}`),o>le&&(t("drive-radio-banner").hidden=!0),o>Ae&&(t("drive-alert").hidden=!0);const oa=Math.round(i.speed*3.6);g(t("drive-speed-val"),String(oa).padStart(3,"0")),g(t("drive-rpm-val"),`${Math.round(i.rpm)} RPM`),g(t("drive-gear-val"),String(i.gear)),t("drive-thr-bar").style.height=`${Math.round(i.throttle*100)}%`,t("drive-brk-bar").style.height=`${Math.round(i.brake*100)}%`;const da=pe((i.rpm-8500)/4300,0,1),Xe=Math.round(pe((i.rpm-3500)/9300,0,1)*100);Xe!==pt&&(ta.setAttribute("stroke-dashoffset",String(100-Xe)),pt=Xe);const la=Math.round(da*15);t("drive-shift-leds").classList.toggle("flash",i.rpm>=12650);for(let m=0;m<15;m++)aa[m].className=m<la?m<5?"lit-g":m<10?"lit-r":"lit-p":"";const $t=t("drive-drs-pill"),Bt=_t(i,_)&&a.time>20;ae($t,"data-state",i.drs?"open":Bt?"ready":"off"),g($t,i.drs?"DRS OPEN":Bt?"DRS READY":"DRS");const ze=t("drive-driver-lamp");ae(ze,"data-mode",p);const Gt=e.decisions[r],Ze=e.aiControlStyle?.[r],Ut=Ze&&Ze!=="tactical"?ka[Ze]:p==="jev"||p==="luna"?`${ot[p]}${Gt?` · ${Gt.responseMs}MS`:""}`:p==="human"?"YOU":"AUTO";g(ze,e.stepLockWaiting?`${Ut} · WAITING ON AI`:Ut),ze.classList.add("active"),t("drive-tc-lamp").classList.toggle("active",p==="human"&&B!=="off"),t("drive-abs-lamp").classList.toggle("active",p==="human"&&V);const et=p==="human"&&Z?Z:i.instruction.ers,tt=(i.ersPowerKw??0)>5,Ft=t("drive-ers-mode");g(Ft,`${tt?"DEPLOYING":et.toUpperCase()} · ${Math.round(i.ers)}%`),ae(Ft,"data-mode",tt?"overtake":et==="harvest"?"none":"balanced");const Ht=t("drive-ers-fill");Ht.style.width=`${pe(i.ers,0,100)}%`,Ht.classList.toggle("overtake",tt),g(t("drive-fuel-val"),`${i.fuel.toFixed(1)} KG`),g(t("drive-bb-val"),`${E}%`);const at=t("drive-tyre-badge");at.dataset.compound!==i.compound&&(at.dataset.compound=i.compound,at.textContent=i.compound.toUpperCase());const it=Math.round((1-i.wear)*100);g(t("mfd-tyre-life"),`${it}%`),ae(t("mfd-tyre-life").parentElement,"data-health",it>45?"good":it>22?"warn":"crit"),g(t("mfd-tyre-temp"),`${Math.round(i.temperature)}°C`),ae(t("mfd-tyre-temp").parentElement,"data-health",i.temperature>112?"crit":i.temperature>104?"warn":"good"),g(t("mfd-ers-val"),et.toUpperCase()),g(t("mfd-bb-val"),`${E}%`);const ca=Math.round(Aa(i.damage)*100);g(t("mfd-dmg-val"),`${ca}%`),g(t("mfd-warn-val"),`${i.warnings} / +${i.penalty}s`),g(t("mfd-cur-tyre"),i.compound.toUpperCase()),g(t("mfd-next-tyre"),A.toUpperCase());const nt=t("mfd-box-btn");if(nt.classList.contains("armed")!==i.instruction.box&&(nt.classList.toggle("armed",i.instruction.box),nt.innerHTML=i.instruction.box?"BOX ARMED · CANCEL <kbd>P</kbd>":"REQUEST BOX THIS LAP <kbd>P</kbd>"),g(t("mfd-pit-est"),`${(_.PIT_STOP_SECONDS+Ta(i.damage)).toFixed(1)}s`),o-Tt>=100){Tt=o;const m=t("dm-field").children;for(let ne=0;ne<m.length;ne++){const he=a.field[ne];if(!he)continue;const Ce=_.pointAt(he.distance);st(m[ne],Ce)}const I=_.pointAt(i.distance);st(t("dm-player"),I);const ge=_.pointAt(f.distance);st(t("dm-rival"),ge)}if(R==="tcam"&&qe&&a.phase==="racing"&&!N?Fe.update(r,i,La(r),u,_.cornerName(i.distance),Math.min(a.laps,i.lap+1),Se>0?Me(Se):"0:00.000",i.bestLap>0?Me(i.bestLap):"—:—.———"):Fe.hide(),P){g(t("res-title"),`${b[0].entry.name} wins ${_.name}!`),g(t("res-pos"),`P${u}`),g(t("res-best"),i.bestLap>0?Me(i.bestLap):"—:—.———"),g(t("res-stops"),String(i.stops)),g(t("res-pen"),`${i.penalty}s`);const m=b.slice(0,10).map((I,ge)=>{const ne=I.entry.seat===r,he=I.car.compound??"medium",Ce=I.car.finishTime!==null?Me(I.car.finishTime):`+${Math.round(Math.max(0,It-I.car.distance))}m`;return`<tr class="${ne?"is-player":""}"><td>P${ge+1}</td><td>${Oa(I.entry.name)}${ne?" (YOU)":""}</td><td>${he.toUpperCase()}</td><td>${Ce}</td></tr>`}).join("");m!==Y&&(Y=m,t("res-tbody").innerHTML=m)}}function wt(e){if(z=0,X||$e())return;J??=Ke(),z=requestAnimationFrame(wt);const a=Math.min(.05,(e-y)/1e3);y=e;const o=c.state,i=!!(o&&(o.race.phase==="racing"||o.race.phase==="lights")&&!N),f=ke.poll(a,i);He=f.gamepadName;const p=f.inputs;if(p.shiftUp&&K==="manual"&&(j=pe(j+1,1,8)),p.shiftDown&&K==="manual"&&(j=pe(j-1,1,8)),p.drsToggle){const b=o?.race.cars[r];b&&_t(b,_)&&(G=!G,ie&&de.playDrsBeep())}if(p.brake>.05&&(G=!1),o&&o.race.phase==="racing"&&ue(o)==="human"&&!document.hidden){const b=N?{throttle:0,brake:.4,steer:0,pitAssist:Q}:{throttle:Math.round(p.throttle*100)/100,brake:Math.round(p.brake*100)/100,steer:Math.round(p.steer*100)/100,ersOvertake:p.ersOvertake,ersMode:Z,drs:G,brakeBias:E,gear:K==="manual"?j:void 0,tc:B,abs:V,pitAssist:Q},u=JSON.stringify(b),P=u!==ee?50:600;e-D>=P&&(D=e,ee=u,c.send({type:"control",input:b}))}if(o){let b=Te(o,c.received,e);if(O&&T.length>1){const P=(e-U)/1e3*.65*(1/(8*ga));if(P>=T.length-1)O=!1;else{const L=Math.floor(P);b=fa(T[L],T[L+1],P-L)}}J.setLookBack(f.lookBack&&!N),J.setHideCar(R==="nose"?r:null),t("drive-rear-chip").hidden=!f.lookBack||N;const u=At();J.activeCamera!==u&&J.setMode(u),J.render(b,e);const v=b.cars[r];if(ie&&b.phase==="racing"&&!N){const P=Math.abs(v.offset)>_.trackHalfWidth(v.distance)+.5;de.update({rpm:v.rpm,throttle:v.throttle,brake:v.brake,speed:v.speed,gear:v.gear,wheelspin:0,lockup:v.lockup??0,offTrack:P,onKerb:P,ersDeploying:(v.ersPowerKw??0)>5,onRevLimiter:v.rpm>=12750,active:!0}),ue(o)==="human"&&ke.rumble(P||v.lockup?.5:0,v.lockup?.7:P?.35:0,80)}else de.update({rpm:4e3,throttle:0,brake:0,speed:0,gear:1,wheelspin:0,lockup:0,offTrack:!1,onKerb:!1,ersDeploying:!1,onRevLimiter:!1,active:!1});e-k>=50&&(k=e,ra(o,b,e))}}function xe(){X||($e()?(cancelAnimationFrame(z),z=0,ie&&de.setEnabled(!1)):z||(y=performance.now(),ie&&de.setEnabled(!0),z=requestAnimationFrame(wt)))}return S&&(document.addEventListener("visibilitychange",xe),document.addEventListener("mcp-visibility",xe)),xe(),{get connection(){return c},suspend3D:()=>{S&&(cancelAnimationFrame(z),z=0,J?.dispose(),J=void 0)},dispose:()=>{X||(X=!0,document.removeEventListener("visibilitychange",xe),document.removeEventListener("mcp-visibility",xe),cancelAnimationFrame(z),window.removeEventListener("keydown",Et),Xt?.dispose(),clearTimeout(Ye),ke.dispose(),de.dispose(),Fe.dispose(),Re?.dispose(),T.length=0,Reflect.deleteProperty(window,"__raceState"),Reflect.deleteProperty(window,"__driveDebug"),c.close(),J?.dispose(),J=void 0,Le.replaceChildren(),Ne.clear(),document.body.classList.remove("drive-active"))}}}export{Pa as mountDrive};
