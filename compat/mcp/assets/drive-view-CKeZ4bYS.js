import{c as Ht,a as ca,P as Vt,f as ua,d as va,e as pa,m as ba,x as Kt,g as Yt,i as ma,o as jt,M as Wt,N as _t,j as fa,O as ga,l as ha,Q as ae,R as f,n as ya,b as ka,A as Ea,u as Aa,U as Ta,q as st,V as La}from"./event-log-view-BJm6NWVy.js";function Se(s){if(!s||!Number.isFinite(s))return"—:—.———";const n=Math.floor(s/60),g=s-n*60;return`${n}:${g.toFixed(3).padStart(6,"0")}`}const ge=(s,n,g)=>Math.max(n,Math.min(g,s));function Sa(s,n=.07,g=1.38){const S=Math.abs(s);if(S<=n)return 0;const r=(S-n)/(1-n);return Math.sign(s)*Math.pow(ge(r,0,1),g)}function Ca(s){const n=new Set,g=new AbortController,{signal:S}=g;let r=!1,q=!1,B=!1,H=0,C=0,M=0;const V=new Map;let U=null,K=null,Q=0;const k={throttle:0,brake:0,steer:0,ersOvertake:!1,drsPulse:!1,shiftUpPulse:!1,shiftDownPulse:!1,lookBack:!1};function Y(h){return h instanceof HTMLInputElement||h instanceof HTMLSelectElement||h instanceof HTMLTextAreaElement}const G=new Set(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space","Backspace"]);window.addEventListener("keydown",h=>{if(h.metaKey||h.ctrlKey||h.altKey||Y(h.target))return;G.has(h.code)&&h.preventDefault();const R=!h.repeat&&!n.has(h.code);if(n.add(h.code),!!R)switch(h.code){case"Escape":s.onPause();break;case"Space":case"KeyF":r=!0;break;case"KeyE":case"KeyX":case"PageUp":q=!0;break;case"KeyQ":case"KeyZ":case"PageDown":B=!0;break;case"KeyC":s.onCamera();break;case"KeyR":case"Backspace":s.onFlashback();break;case"KeyM":s.onMfdCycle();break;case"KeyP":s.onBoxToggle();break;case"KeyT":s.onCompoundCycle();break;case"Digit1":case"KeyJ":s.onErsMode(-1);break;case"Digit2":case"KeyK":s.onErsMode(1);break;case"BracketLeft":s.onBrakeBias(-1);break;case"BracketRight":s.onBrakeBias(1);break;case"KeyH":s.onHaloToggle();break;case"KeyL":s.onRacingLineToggle();break;case"KeyV":s.onAudioToggle();break}},{signal:S}),window.addEventListener("keyup",h=>{n.delete(h.code)},{signal:S}),window.addEventListener("blur",()=>{n.clear(),H=0,C=0,M=0},{signal:S}),window.addEventListener("gamepadconnected",h=>{U=h.gamepad.index,K=h.gamepad.id},{signal:S}),window.addEventListener("gamepaddisconnected",h=>{U===h.gamepad.index&&(U=null,K=null,V.clear())},{signal:S});function Z(){if(!navigator.getGamepads)return null;const h=navigator.getGamepads();if(U!==null){const R=h[U];if(R&&R.connected)return R}for(const R of h)if(R&&R.connected)return U=R.index,K=R.id,R;return K=null,null}function L(h,R){const ee=!!h.buttons[R]?.pressed,A=V.get(R)??!1;return V.set(R,ee),ee&&!A}function j(h,R){const ee=ge(h,.001,.05),A=Z();let se=!1,ce=!1,re=!1,oe=!1,he=0,l=0,c=0,T=!1;if(A){if(L(A,9)&&s.onPause(),R)se=L(A,3),ce=L(A,5),re=L(A,4),L(A,2)&&s.onFlashback(),L(A,8)&&s.onCamera(),L(A,1)&&s.onMfdCycle(),L(A,12)&&s.onErsMode(1),L(A,13)&&s.onErsMode(-1),L(A,14)&&s.onBrakeBias(-1),L(A,15)&&s.onBrakeBias(1);else for(const Ue of[1,2,3,4,5,8,12,13,14,15])L(A,Ue);he=ge(A.buttons[7]?.value??0,0,1),l=ge(A.buttons[6]?.value??0,0,1),c=Sa(-(A.axes[0]??0)),T=!!A.buttons[0]?.pressed,oe=!!A.buttons[11]?.pressed}const E=n.has("KeyW")||n.has("ArrowUp")?1:0,O=n.has("KeyS")||n.has("ArrowDown")?1:0,N=n.has("KeyA")||n.has("ArrowLeft"),F=n.has("KeyD")||n.has("ArrowRight"),P=(N?1:0)-(F?1:0),o=E>H?7.5:10.5;H+=(E-H)*Math.min(1,ee*o),Math.abs(H-E)<.01&&(H=E);const I=O>C?8.5:11.5;C+=(O-C)*Math.min(1,ee*I),Math.abs(C-O)<.01&&(C=O);const ye=P===0?11:Math.sign(P)!==Math.sign(M)?13:6.4;M+=(P-M)*Math.min(1,ee*ye),Math.abs(M-P)<.01&&(M=P);const Ee=ge(Math.max(H,he,k.throttle),0,1),W=ge(Math.max(C,l,k.brake),0,1),de=Math.abs(c)>.01||Math.abs(k.steer)>.01,Ie=Math.abs(c)>.01?c:Math.abs(k.steer)>.01?k.steer:ge(M,-1,1),Ae=n.has("ShiftLeft")||n.has("ShiftRight")||n.has("KeyO")||T||k.ersOvertake,xe=n.has("KeyB")||n.has("KeyN")||oe||k.lookBack,t={throttle:Ee,brake:W,steer:Ie,ersOvertake:Ae,drsToggle:r||se||k.drsPulse,shiftUp:q||ce||k.shiftUpPulse,shiftDown:B||re||k.shiftDownPulse,analogSteer:de};return r=!1,q=!1,B=!1,k.drsPulse=!1,k.shiftUpPulse=!1,k.shiftDownPulse=!1,{inputs:t,lookBack:xe,gamepadName:K}}function $(h,R,ee=70){const A=performance.now();if(A-Q<45)return;const se=Z();if(!se?.vibrationActuator?.playEffect)return;const ce=ge(h,0,1),re=ge(R,0,1);ce<.04&&re<.04||(Q=A,se.vibrationActuator.playEffect("dual-rumble",{startDelay:0,duration:ee,weakMagnitude:re,strongMagnitude:ce}).catch(()=>{}))}function X(){r=!1,q=!1,B=!1,k.drsPulse=!1,k.shiftUpPulse=!1,k.shiftDownPulse=!1}function z(){g.abort(),n.clear(),V.clear()}return{poll:j,rumble:$,touch:k,clearPulses:X,dispose:z}}const Pe=(s,n,g)=>Math.max(n,Math.min(g,s));function Ma(s=null){let n=null,g=null,S=null,r=null,q=null,B=null,H=null,C=null,M=null,V=null,U=null,K=null,Q=null,k=null,Y=null,G=!0,Z=!1,L=.36,j=1,$=0;function X(){if(n)return n;const l=window.AudioContext||window.webkitAudioContext;if(!l)return null;try{s?(n=s,s=null):n=new l}catch{return null}g=n.createGain(),g.gain.value=G?L:0,g.connect(n.destination),B=n.createBiquadFilter(),B.type="lowpass",B.frequency.value=950,B.Q.value=2.6,H=n.createGain(),H.gain.value=1e-4,B.connect(H),H.connect(g),S=n.createOscillator(),S.type="sawtooth",S.frequency.value=180,S.connect(B),r=n.createOscillator(),r.type="triangle",r.frequency.value=90;const c=n.createGain();c.gain.value=.65,r.connect(c),c.connect(B),q=n.createOscillator(),q.type="sawtooth",q.frequency.value=360;const T=n.createGain();T.gain.value=.24,q.connect(T),T.connect(B),C=n.createOscillator(),C.type="sine",C.frequency.value=1400,M=n.createGain(),M.gain.value=1e-4,C.connect(M),M.connect(g);const E=n.sampleRate*2,O=n.createBuffer(1,E,n.sampleRate),N=O.getChannelData(0);for(let I=0;I<E;I++)N[I]=Math.random()*2-1;const F=n.createBufferSource();F.buffer=O,F.loop=!0,U=n.createBiquadFilter(),U.type="bandpass",U.frequency.value=500,U.Q.value=.8,V=n.createGain(),V.gain.value=1e-4,F.connect(U),U.connect(V),V.connect(g);const P=n.createBufferSource();P.buffer=O,P.loop=!0,Q=n.createBiquadFilter(),Q.type="bandpass",Q.frequency.value=1650,Q.Q.value=6.5,K=n.createGain(),K.gain.value=1e-4,P.connect(Q),Q.connect(K),K.connect(g),Y=n.createOscillator(),Y.type="square",Y.frequency.value=48;const o=n.createBiquadFilter();return o.type="lowpass",o.frequency.value=160,k=n.createGain(),k.gain.value=1e-4,Y.connect(o),o.connect(k),k.connect(g),S.start(),r.start(),q.start(),C.start(),F.start(),P.start(),Y.start(),n}function z(){const l=X();l&&l.state==="suspended"&&l.resume().catch(()=>{})}function h(l){G=l,G&&n?.state==="suspended"&&n.resume().catch(()=>{}),n&&g&&g.gain.setTargetAtTime(G?L:0,n.currentTime,.04)}function R(l){L=Pe(l,0,1),n&&g&&G&&g.gain.setTargetAtTime(L,n.currentTime,.04)}function ee(l){if(!n&&G&&l.active&&!Z&&(Z=!0,z()),!n||!G||n.state!=="running")return;const c=n.currentTime;if(!l.active){H.gain.setTargetAtTime(1e-4,c,.08),M.gain.setTargetAtTime(1e-4,c,.08),V.gain.setTargetAtTime(1e-4,c,.08),K.gain.setTargetAtTime(1e-4,c,.08),k.gain.setTargetAtTime(1e-4,c,.08);return}l.gear!==j&&l.gear>0&&j>0&&($=c+.042),j=l.gear;const T=Pe(l.rpm,3200,13400),E=l.onRevLimiter?Math.sin(c*95)>0?1:.92:1,O=T/20*E;S.frequency.setTargetAtTime(O,c,.025),r.frequency.setTargetAtTime(O*.5,c,.025),q.frequency.setTargetAtTime(O*2.01,c,.025);const N=.35+l.throttle*.65,F=520+T/13200*2600*N;B.frequency.setTargetAtTime(F,c,.03);const P=c<$,o=P?.05:.14+l.throttle*.14+T/13200*.09;H.gain.setTargetAtTime(o,c,P?.008:.035);const I=Pe(l.speed/95,0,1),ye=1150+T/13200*1850+(l.ersDeploying?420:0);C.frequency.setTargetAtTime(ye,c,.04);const Ee=l.ersDeploying?.065:l.brake>.2&&l.speed>18?.035*l.brake:.014+l.throttle*.018;M.gain.setTargetAtTime(Ee,c,.05),U.frequency.setTargetAtTime(340+I*1300,c,.06),V.gain.setTargetAtTime(I*I*.11,c,.06);const W=Pe(Math.max(l.wheelspin,l.lockup),0,1);Q.frequency.setTargetAtTime(1400+W*750,c,.04),K.gain.setTargetAtTime(W>.1?W*.12:1e-4,c,.035);const de=l.offTrack?Math.min(.14,.03+I*.12):l.onKerb?Math.min(.11,.02+I*.09):1e-4;Y.frequency.setTargetAtTime(l.offTrack?34+I*28:54+I*42,c,.04),k.gain.setTargetAtTime(de,c,.03)}function A(l,c,T,E="sine",O=0){if(!G)return;const N=X();if(!N||!g||N.state!=="running")return;const F=N.currentTime+O,P=N.createOscillator(),o=N.createGain();P.type=E,P.frequency.setValueAtTime(l,F),o.gain.setValueAtTime(1e-4,F),o.gain.linearRampToValueAtTime(T,F+.008),o.gain.exponentialRampToValueAtTime(1e-4,F+c),P.connect(o),o.connect(g),P.start(F),P.stop(F+c+.02)}function se(l){l?A(987.77,.38,.24,"triangle",0):A(659.25,.13,.18,"triangle",0)}function ce(){A(1860,.055,.11,"sine",0),A(2340,.075,.13,"sine",.065)}function re(l){if(!G)return;const c=X();if(!c||!g||c.state!=="running")return;const T=Pe(l,.15,1),E=c.currentTime,O=c.createOscillator(),N=c.createGain();O.type="sawtooth",O.frequency.setValueAtTime(125+T*60,E),O.frequency.exponentialRampToValueAtTime(28,E+.22),N.gain.setValueAtTime(.28*T,E),N.gain.exponentialRampToValueAtTime(1e-4,E+.24),O.connect(N),N.connect(g),O.start(E),O.stop(E+.26)}function oe(){if(!G)return;const l=X();if(!l||!g||l.state!=="running")return;const c=l.currentTime,T=l.createOscillator(),E=l.createGain();T.type="sine",T.frequency.setValueAtTime(920,c),T.frequency.exponentialRampToValueAtTime(240,c+.26),E.gain.setValueAtTime(.16,c),E.gain.exponentialRampToValueAtTime(1e-4,c+.28),T.connect(E),E.connect(g),T.start(c),T.stop(c+.3)}function he(){s&&(s.close().catch(()=>{}),s=null),n&&(n.close().catch(()=>{}),n=null)}return{unlock:z,setEnabled:h,isEnabled:()=>G,setVolume:R,update:ee,playStartBeep:se,playDrsBeep:ce,playImpact:re,playFlashback:oe,dispose:he}}const rt=["tcam","cockpit","chase","nose"],Jt={tcam:"T-CAM",cockpit:"COCKPIT",chase:"CHASE",nose:"NOSE"},wa=["human","jev","autopilot"],Ra=["human","autopilot"],ot={human:"YOU",jev:"JEV",luna:"LUNA",autopilot:"AUTOPILOT"},dt=["full","corners","off"],Be=["harvest","balanced","deploy"],Ne=["soft","medium","hard","intermediate","wet"],Qt={soft:"S",medium:"M",hard:"H",intermediate:"I",wet:"W"},pe=(s,n,g)=>Math.max(n,Math.min(g,s));function Oa(s){return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}function Pa(s,n={}){const g=new URLSearchParams(location.search),S=n.embedded===!0,r=n.team??(g.get("team")==="b"?"b":"a"),q=S?null:g.get("driver"),B=S?null:g.get("engineer"),H=n.autostart??g.has("autostart");let C="tcam",M="full",V="auto",U="medium",K=!0,Q=!0,k=56,Y=1,G=!1,Z,L=r==="a"?"hard":"soft",j="car",$=!1,X=!1,z=0,h=performance.now(),R=0,ee="",A=0,se=0,ce=0,re=0,oe,he,l=!1,c=!1,T=[],E=!1,O=0,N="",F=[],P="",o=Ht(r,s,{role:"driver",shouldDecide:e=>!S&&(e.driverMode?.[r]??"jev")==="jev"}),I=null,ye=null;const Ee=ca(.045),W=()=>{const e=s.links?.[r]??`${location.origin}/?room=${s.room}&team=${r}#token=${s.token}`,a=new URL(e,location.origin);return a.searchParams.set("engineer",""),a.href},de=()=>s.links?.spectator??`${location.origin}/?room=${s.room}&spectate`,Ie=()=>s.links?.[r]??`${location.origin}/?room=${s.room}&team=${r}#token=${s.token}`,Ae=document.getElementById("app");Ae.innerHTML=`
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
    <section class="radio-overlay" id="drive-radio-banner" aria-label="Race radio" hidden></section>
    <div id="radio-announcement" class="radio-announcement" role="status" aria-atomic="true"></div>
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
       ${Ne.map(e=>`<button type="button" data-c="${e}" class="${e===L?"selected":""}">${Qt[e]}</button>`).join("")}
      </div>
      <button type="button" class="drive-box-btn" id="mfd-box-btn">REQUEST BOX THIS LAP <kbd>P</kbd></button>
      <div class="drive-mfd-row"><span>Est. Pit Stop</span><b id="mfd-pit-est">2.6s</b></div>
     </div>

     <div class="drive-mfd-page" id="mfd-room" hidden>
      <div class="drive-mfd-row"><span>Driver</span><b id="mfd-driver-val">YOU</b></div>
      <div class="drive-mfd-row"><span>Engineer</span><b id="mfd-eng-val">MOCKED</b></div>
      <div class="drive-mfd-actions">
       <button type="button" class="drive-box-btn" id="mfd-eng-toggle">Switch to Joined Engineer</button>
       <a class="drive-mfd-link" id="mfd-pitwall-link" href="${W()}" target="_blank">Open Strategy Pit Wall ↗</a>
       <button type="button" class="drive-mfd-link" id="mfd-copy-eng">Copy Engineer Invite Link</button>
       <a class="drive-mfd-link" id="mfd-broadcast-link" href="${de()}" target="_blank">Open World Feed ↗</a>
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
      <div class="drive-eyebrow">MCP GRAND PRIX · LIVE ROOM LOBBY · ${Vt[r].name.toUpperCase()} #${Vt[r].number}</div>
      <h1 id="lobby-title">Drive Mode</h1>
     </div>
     <div class="drive-head-links">
      <a class="drive-exit-link" id="lobby-broadcast-link" href="${de()}" target="_blank">World Feed ↗</a>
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
         <a class="drive-secondary-btn small" id="lobby-open-pitwall" href="${W()}" target="_blank">Open Strategy Pit Wall ↗</a>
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
     <a class="drive-secondary-btn" href="${Ie()}" target="_blank">Classic Pit Wall ↗</a>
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
      <a class="drive-secondary-btn small" href="${W()}" target="_blank">Open Strategy Pit Wall ↗</a>
      <button type="button" class="drive-secondary-btn small" id="pause-copy-eng">Copy Engineer Link</button>
     </div>
    </div>

    <div class="drive-cta-row">
     <button type="button" class="drive-primary-btn" id="pause-resume-btn">Back to Cockpit</button>
     <button type="button" class="drive-secondary-btn" id="pause-reset-btn">Reset Lobby</button>
     <a class="drive-secondary-btn" href="${de()}" target="_blank">World Feed ↗</a>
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
     <a class="drive-secondary-btn" href="${de()}" target="_blank">World Feed ↗</a>
    </div>
   </div>
  </div>
 </div>${S?'<section id="race-event-log" class="race-event-log" aria-labelledby="event-log-title"></section>':""}`;const xe=new Map(Array.from(Ae.querySelectorAll("[id]"),e=>[e.id,e])),t=e=>xe.get(e);S&&Ae.querySelectorAll('[data-dmode="jev"]').forEach(e=>{e.hidden=!0});const Ue=S?ua(t("race-event-log"),o):null,Ge=va(t("drive-radio-banner"),t("radio-announcement")),Ce=s.live?pa(t("drive-team-radio"),r,()=>o,{sendDriverQuestion:n.sendDriverQuestion}):null,lt=t("drive-viewport"),Xt=t("drive-hud"),zt=t("drive-loading"),Zt=t("drive-lobby"),Me=t("drive-pause"),ct=t("drive-results"),ut=t("drive-lights"),vt=Array.from(ut.querySelectorAll(".drive-light-pod")),ea=t("drive-rev-arc");let pt=-1;const ta=Array.from(t("drive-shift-leds").querySelectorAll("i")),aa=Array.from(t("drive-sectors").querySelectorAll("i")),Fe=ba(lt);let qe=null,He=!0;const ke=Ca({onCamera:()=>gt(),onFlashback:()=>{},onPause:()=>{const e=o.state;e&&e.race.phase!=="lobby"&&e.race.phase!=="finished"&&($=!$,Me.hidden=!$)},onMfdCycle:()=>{j=j==="car"?"pit":j==="pit"?"room":"car",We()},onBoxToggle:()=>yt(),onCompoundCycle:()=>{const e=(Ne.indexOf(L)+1)%Ne.length;L=Ne[e],t("mfd-compound-picks").querySelectorAll("button").forEach(a=>a.classList.toggle("selected",a.dataset.c===L)),t("mfd-next-tyre").textContent=L.toUpperCase()},onErsMode:e=>{const a=Z??o.state?.race.cars[r].instruction.ers??"balanced",d=(Be.indexOf(a)+e+Be.length)%Be.length;Z=Be[d],te(`ERS: ${Z.toUpperCase()}`,"info",1400)},onBrakeBias:e=>{k=pe(k+e,50,64)},onHaloToggle:()=>{He=!He},onRacingLineToggle:()=>ht(),onAudioToggle:()=>ft()}),le=Ma(n.audioOutput);let ie=!0,we=n.circuit??(Kt(g.get("circuit"))?g.get("circuit"):"monza"),_=Yt(we);const $e=()=>S&&(document.hidden||document.documentElement.dataset.mcpHidden==="true");function Ve(){const e=ma(lt,_);return e.setMode(At()),e.setRacingLine(M,r),e}let J=$e()?void 0:Ve();function bt(){const{LENGTH:e,pointAt:a}=_,d=Array.from({length:Math.ceil(e/25)},(u,y)=>a(y*25));t("dm-track").setAttribute("d",d.map((u,y)=>`${y?"L":"M"}${u.x.toFixed(1)},${u.z.toFixed(1)}`).join(" ")+"Z");const i=d.map(u=>u.x),m=d.map(u=>u.z),v=160;t("drive-map-svg").setAttribute("viewBox",`${Math.min(...i)-v} ${Math.min(...m)-v} ${Math.max(...i)-Math.min(...i)+v*2} ${Math.max(...m)-Math.min(...m)+v*2}`);const p=t("dm-field");p.innerHTML="";for(let u=0;u<jt.length;u++){const y=document.createElementNS("http://www.w3.org/2000/svg","circle");y.setAttribute("r","26"),y.setAttribute("fill",Wt[jt[u].team][0]),p.append(y)}}bt();function te(e,a="info",d=3400){ce=performance.now()+d;const i=t("drive-alert");i.textContent=e,i.dataset.tone=a,i.hidden=!1}function ue(e){return e?.driverMode?.[r]??"human"}function be(e){return e?.engineerMode?.[r]??"mock"}function Re(e){o.send({type:"driver-mode",mode:e}),te(e==="human"?"YOU ARE DRIVING":e==="jev"?"JEV TAKING CONTROL":"AUTOPILOT ENGAGED",e==="human"?"green":e==="jev"?"red":"info",2500)}function ia(){const e=W(),a=de();for(const d of["mfd-pitwall-link","lobby-open-pitwall"]){const i=document.getElementById(d);i&&(i.href=e)}for(const d of["mfd-broadcast-link","lobby-broadcast-link"]){const i=document.getElementById(d);i&&(i.href=a)}}async function Ke(e=!1){if(!s.local)return s;if(I)return I;const a=s.local,d=ue(o.state),i=e&&oe!==void 0&&oe!=="lobby"&&oe!=="finished";return I=(async()=>{te("OPENING LIVE ROOM FOR PIT WALL…","info",2500);const m=new URLSearchParams({drive:"",circuit:we,laps:String(a.laps)}),v=await fetch("/api/rooms?"+m.toString(),{method:"POST"});if(!v.ok)throw new Error("Could not open online room ("+v.status+").");const p=await v.json();if(X)throw new Error("Drive view closed");const u=new URL(p.owner),y=new URLSearchParams(u.hash.slice(1)).get("token")??"";u.searchParams.set("drive",""),u.searchParams.set("team",r),u.searchParams.set("engineer","joined"),history.replaceState(null,"",u.pathname+u.search+u.hash),s={room:p.room,token:y,links:p},ye={driverMode:d,engineerMode:"joined",start:i},Ge.show(void 0),se=0,oe=void 0;const D=o,w=Ht(r,s,{role:"driver",shouldDecide:Te=>(Te.driverMode?.[r]??"jev")==="jev"});return Et(w),o=w,D.close(),ia(),s})().finally(()=>{I=null}),I}function Oe(e){if(e==="joined"&&s.local){Ke(!0).catch(()=>te("COULD NOT OPEN LIVE ROOM","red",3e3));return}o.send({type:"engineer-mode",mode:e}),te(e==="joined"?"STRATEGY ENGINEER: LIVE PIT WALL":"STRATEGY ENGINEER: MOCKED AUTO","info",2500)}let Ye;async function je(e){if(s.local)try{await Ke(!0)}catch{te("COULD NOT OPEN LIVE ROOM","red",3e3);return}const a=W();try{if(await navigator.clipboard.writeText(a),X)return;clearTimeout(Ye);const d=e.textContent;e.textContent="Copied link ✓",Ye=setTimeout(()=>{e.textContent=d},1800)}catch{window.prompt("Copy Strategy Engineer Pit Wall link:",a)}}function ve(e,a){const d=t(e);d.addEventListener("click",i=>{const m=i.target.closest("button");if(!m)return;const v=m.dataset.val??m.dataset.dmode??m.dataset.emode??m.dataset.circuit;v&&(d.querySelectorAll("button").forEach(p=>p.classList.toggle("selected",p===m)),a(v))})}t("drive-mode-switcher").addEventListener("click",e=>{const d=e.target.closest("button")?.dataset.dmode;d&&Re(d)}),ve("lobby-driver-seg",e=>Re(e)),ve("pause-driver-seg",e=>Re(e)),ve("lobby-eng-seg",e=>Oe(e)),ve("pause-eng-seg",e=>Oe(e)),t("drive-eng-pill").onclick=()=>{j="room",We();const e=o.state;be(e)==="joined"&&!e?.engineerConnected?.[r]?window.open(W(),"_blank"):Oe(be(e)==="mock"?"joined":"mock")},t("mfd-eng-toggle").onclick=()=>{const e=be(o.state);Oe(e==="mock"?"joined":"mock")},t("lobby-copy-eng").onclick=()=>{je(t("lobby-copy-eng"))},t("pause-copy-eng").onclick=()=>{je(t("pause-copy-eng"))},t("mfd-copy-eng").onclick=()=>{je(t("mfd-copy-eng"))};for(const[e,a]of[["mfd-pitwall-link",W],["lobby-open-pitwall",W],["mfd-broadcast-link",de],["lobby-broadcast-link",de]])t(e).onclick=d=>{s.local&&(d.preventDefault(),Ke(!0).then(()=>window.open(a(),"_blank")).catch(()=>te("COULD NOT OPEN LIVE ROOM","red",3e3)))};ve("lobby-circuit-seg",e=>{Kt(e)&&o.send({type:"circuit",circuit:e})}),ve("opt-gearbox",e=>{V=e}),ve("opt-tc",e=>{U=e}),ve("opt-abs",e=>{K=e==="on"}),ve("opt-line",e=>{M=e,J?.setRacingLine(M,r),t("drive-line-label").textContent=M.toUpperCase()}),ve("opt-pit",e=>{Q=e==="on"});const mt=()=>{n.onStart?n.onStart():o.send({type:"start"})};t("drive-start-btn").onclick=()=>{ie&&le.unlock(),mt()},t("drive-menu-btn").onclick=()=>{$=!$,Me.hidden=!$},t("pause-close-btn").onclick=()=>{$=!1,Me.hidden=!0},t("pause-resume-btn").onclick=()=>{$=!1,Me.hidden=!0},t("pause-reset-btn").onclick=()=>{$=!1,Me.hidden=!0,E=!1,o.send({type:"reset"})},t("res-again-btn").onclick=()=>{E=!1,o.send({type:"reset"})},t("res-replay-btn").onclick=()=>o.send({type:"replay"}),t("drive-cam-btn").onclick=()=>gt(),t("drive-line-btn").onclick=()=>ht();function ft(){ie=!ie,ie&&le.unlock(),le.setEnabled(ie),t("drive-audio-label").textContent=ie?"ON":"OFF"}t("drive-audio-btn").onclick=()=>ft();function gt(){C=rt[(rt.indexOf(C)+1)%rt.length],t("drive-cam-label").textContent=Jt[C],te(`CAMERA: ${Jt[C]}`,"info",1400)}function ht(){M=dt[(dt.indexOf(M)+1)%dt.length],J?.setRacingLine(M,r),t("drive-line-label").textContent=M.toUpperCase(),te(`RACING LINE: ${M.toUpperCase()}`,"info",1400)}function We(){t("drive-mfd").querySelectorAll(".drive-mfd-tabs button").forEach(e=>{e.classList.toggle("active",e.dataset.mfd===j)}),t("mfd-car").hidden=j!=="car",t("mfd-pit").hidden=j!=="pit",t("mfd-room").hidden=j!=="room"}t("drive-mfd").querySelectorAll(".drive-mfd-tabs button").forEach(e=>{e.onclick=()=>{j=e.dataset.mfd,We()}}),t("mfd-bb-dec").onclick=()=>{k=pe(k-1,50,64)},t("mfd-bb-inc").onclick=()=>{k=pe(k+1,50,64)},t("mfd-compound-picks").addEventListener("click",e=>{const a=e.target.closest("button"),d=a?.dataset.c;d&&(L=d,t("mfd-compound-picks").querySelectorAll("button").forEach(i=>i.classList.toggle("selected",i===a)),t("mfd-next-tyre").textContent=d.toUpperCase())});function yt(){const e=o.state?.race.cars[r];if(!e)return;const a=!e.instruction.box;o.send({type:"radio",instruction:{...e.instruction,box:a,tyre:a?L:e.compound,line:a?`Box this lap for ${L} tyres.`:"Stay out. Cancelling pit request."}}),te(a?`BOX ARMED · ${L.toUpperCase()}`:"BOX CANCELLED · STAY OUT","amber",2200)}t("mfd-box-btn").onclick=()=>yt(),t("mfd-room").querySelectorAll("[data-rc-rain]").forEach(e=>{e.onclick=()=>o.send({type:"race-control",hazard:{kind:"rain",level:e.dataset.rcRain}})}),t("mfd-room").querySelector("[data-rc-sc]").onclick=()=>{const a=!!o.state?.race.control?.safetyCar?{kind:"safety-car-in"}:{kind:"safety-car",when:"now"};o.send({type:"race-control",hazard:a})};const kt=e=>{if(!(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement)&&!e.repeat&&e.code==="KeyG"){const a=S?Ra:wa,d=ue(o.state),i=a.indexOf(d),m=a[(i+1)%a.length];Re(m)}};if(window.addEventListener("keydown",kt),"ontouchstart"in window||navigator.maxTouchPoints>0){t("drive-touch").hidden=!1;const e=(m,v)=>{const p=t(m);p.addEventListener("pointerdown",u=>{u.preventDefault(),v(!0)}),p.addEventListener("pointerup",()=>v(!1)),p.addEventListener("pointercancel",()=>v(!1)),p.addEventListener("pointerleave",()=>v(!1))};let a=!1,d=!1;const i=()=>{ke.touch.steer=(a?1:0)-(d?1:0)};e("touch-left",m=>{a=m,i()}),e("touch-right",m=>{d=m,i()}),e("touch-gas",m=>{ke.touch.throttle=m?1:0}),e("touch-brk",m=>{ke.touch.brake=m?1:0}),e("touch-ers",m=>{ke.touch.ersOvertake=m}),t("touch-drs").addEventListener("pointerdown",m=>{m.preventDefault(),ke.touch.drsPulse=!0})}function Et(e){Ce&&(e.onQuestionAccepted=Ce.onAccepted,e.onQuestionError=Ce.onError),e.onReplay=a=>{a.length&&(T=a,E=!0,O=performance.now(),ct.hidden=!0,te("INSTANT REPLAY · 0.65×","purple",3e3))},e.onSnapshot=(a,d)=>{if(X)return;if(Ee.push(a,d),ye&&e.team){const w=ye;ye=null,ue(a)!==w.driverMode&&e.send({type:"driver-mode",mode:w.driverMode}),be(a)!==w.engineerMode&&e.send({type:"engineer-mode",mode:w.engineerMode}),w.start&&a.race.phase==="lobby"&&a.connected.a&&a.connected.b&&e.send({type:"start"})}!l&&e.team&&(l=!0,(q==="human"||q==="jev"||q==="autopilot")&&ue(a)!==q&&o.send({type:"driver-mode",mode:q}),(B==="joined"||B==="mock")&&be(a)!==B&&o.send({type:"engineer-mode",mode:B}));const i=n.canStart?.()??!0,m=n.startReady?.(a)??!0;H&&!c&&e.team&&i&&m&&a.race.phase==="lobby"&&a.connected.a&&a.connected.b&&(c=!0,mt()),a.race.circuit!==we&&(we=a.race.circuit,_=Yt(we),J?.dispose(),J=$e()?void 0:Ve(),bt());const v=ue(a);v==="human"&&he&&he!=="human"&&(Y=pe(a.race.cars[r].gear||1,1,8)),he=v;const u=be(a)==="joined"||!!(a.chatStrategy||a.guestChatStrategy),y=a.latestChatRadio?.[r]??a.race.radio.findLast(w=>!(w.team!==r||w.consultation||u&&w.source!=="live"||w.speaker!=="ENGINEER"&&w.source==="mock"));Ge.show(y,a.driverConsultRadio?.[r]);const D=a.race.events.filter(w=>w.team===r&&["pit","limits","collision","lap","overtake"].includes(w.kind)).at(-1);if(D&&D.id>se){se=D.id;const w=D.kind==="collision"||D.kind==="limits"?"red":D.kind==="pit"?"amber":D.kind==="lap"?"purple":"green";te(D.message,w,3e3)}}}Et(o);function At(){return C==="tcam"?r==="a"?"tcam-a":"tcam-b":C==="cockpit"?r==="a"?"cockpit-a":"cockpit-b":C==="nose"?r==="a"?"nose-a":"nose-b":r==="a"?"chase-a":"chase-b"}Object.defineProperty(window,"__raceState",{configurable:!0,get:()=>o.state}),window.__driveDebug={getState:()=>o.state,getMode:()=>({driverMode:ue(o.state),engineerMode:be(o.state),engineerConnected:!!o.state?.engineerConnected?.[r],camera:C,racingLine:M,seat:r,room:s.room,local:!!s.local,engineerUrl:W()}),setDriverMode:Re,setEngineerMode:Oe};let Tt=-1/0,Lt,St,Ct,Mt=!1,wt=!1;function na(e){const a=ue(e),d=be(e),i=!!e.engineerConnected?.[r];if(Lt===a&&St===d&&Mt===i&&Ct===e.race.circuit&&wt===o.canReset)return;Lt=a,St=d,Mt=i,Ct=e.race.circuit,wt=o.canReset,t("drive-mode-switcher").querySelectorAll("button").forEach(u=>{u.classList.toggle("active",u.dataset.dmode===a)});for(const u of["lobby-driver-seg","pause-driver-seg"])t(u).querySelectorAll("button").forEach(y=>{y.classList.toggle("selected",y.dataset.dmode===a)});const m=a==="human"?"Drive the car yourself with WASD/Arrows, Gamepad (dual rumble), or Touch.":a==="jev"?"Jev AI drives your car using the room’s live/mock driver pipeline. Take over anytime with G.":"Built-in deterministic autopilot holds the optimal racing line and obeys Strategy Engineer calls.";t("lobby-driver-desc").textContent!==m&&(t("lobby-driver-desc").textContent=m);for(const u of["lobby-eng-seg","pause-eng-seg"])t(u).querySelectorAll("button").forEach(y=>{y.classList.toggle("selected",y.dataset.emode===d)});const v=t("drive-eng-pill"),p=d==="mock"?"mock":i?"connected":"waiting";v.dataset.state=p,t("drive-eng-label").textContent=p==="mock"?"ENG: MOCKED":p==="connected"?"ENG: LIVE":"ENG: JOIN ↗",t("lobby-eng-status").textContent=d==="mock"?"Automatic Strategy Engineer will call pace, ERS & pit stops over team radio.":i?"● Strategy Engineer connected on Pit Wall — live radio active.":"○ Waiting for Strategy Engineer to join via the Pit Wall link below.",t("lobby-eng-status").dataset.state=p,t("mfd-driver-val").textContent=ot[a],t("mfd-eng-val").textContent=p==="mock"?"MOCKED":p==="connected"?"LIVE CONNECTED":"WAITING",t("mfd-eng-toggle").textContent=d==="mock"?"Switch to Joined Engineer":"Switch to Mocked Engineer",t("lobby-circuit-seg").querySelectorAll("button").forEach(u=>{u.classList.toggle("selected",u.dataset.circuit===e.race.circuit),u.disabled=!o.canReset})}function sa(e,a,d){const i=a.cars[r],m=a.cars[r==="a"?"b":"a"],v=ue(e),p=ha(a),u=Math.max(1,p.findIndex(b=>b.entry.seat===r)+1),y=a.phase==="lobby",D=a.phase==="finished"&&!E;ae(document.body,"data-phase",a.phase),ae(document.body,"data-room",e.room),ae(document.body,"data-circuit",a.circuit),ae(document.body,"data-connected",String(e.connected.a&&e.connected.b)),ae(document.body,"data-driver-mode",v),ae(document.body,"data-engineer-mode",be(e));const w=J?.ready;if(zt.hidden=w||y,Zt.hidden=!y,ct.hidden=!D,Xt.hidden=y,Ce?.sync(E),na(e),y){const b=e.connected.a&&e.connected.b,x=n.canStart?.()??!0,me=n.startReady?.(e)??!0,ne=t("drive-start-btn");ne.disabled=!b||!x||!me||o.status!=="CONNECTED",f(ne,b?x?me?`START ${_.name.toUpperCase()} GRAND PRIX (${a.laps} LAPS) ↗`:"Waiting for ChatGPT to subscribe…":"Waiting for Team A to start…":"Connecting seats…");const fe=qe?` · Gamepad: ${qe}`:"";f(t("lobby-pad-badge"),s.local?`Local Race · 0ms${fe}`:`Room ${e.room.slice(0,8)} · ${o.status} (${o.latency}ms)${fe}`)}if(f(t("drive-conn-pill"),s.local?"LOCAL · 0MS":`${o.status} · ${o.latency}MS`),f(t("drive-circuit-tag"),_.name.toUpperCase()),f(t("drive-corner-name"),_.cornerName(i.distance)),ut.hidden=a.phase!=="lights",a.phase==="lights"){const b=pe(Math.ceil(5-a.countdown),0,5);b>re&&ie&&le.playStartBeep(!1),re=b;for(let x=0;x<vt.length;x++)vt[x].classList.toggle("lit",x<b);f(t("drive-launch-label"),v==="human"?"GET READY — FLOOR GAS ON LIGHTS OUT!":v==="jev"?"JEV ON THE GRID — LIGHTS SEQUENCE":"AUTOPILOT ARMED — LIGHTS SEQUENCE")}else oe==="lights"&&a.phase==="racing"&&(ie&&le.playStartBeep(!0),te("LIGHTS OUT AND AWAY WE GO!","green",2400)),re=0;oe=a.phase,f(t("drive-pos-val"),`P${u}`),f(t("drive-lap-val"),`${Math.min(a.laps,i.lap+1)} / ${a.laps}`);const Te=i.finishTime!==null?i.lastLap:Math.max(0,a.time-i.lapStart);f(t("drive-cur-lap"),Te>0?Se(Te):"0:00.000"),f(t("drive-best-lap"),i.bestLap>0?Se(i.bestLap):"—:—.———");const{flag:_e}=ya(a),Ot=a.control?.rain??"dry",Dt=t("drive-flag-chip");f(Dt,E?"REPLAY":_e==="safety-car"?"SAFETY CAR":_e==="yellow"?"YELLOW":Ot!=="dry"?ka(Ot).toUpperCase():"GREEN"),ae(Dt,"data-sign",_e==="green"?"fast":"slow");const Pt=t("drive-pen-tag");Pt.hidden=i.penalty<=0,i.penalty>0&&f(Pt,`+${i.penalty}s PEN`);for(let b=0;b<3;b++)ae(aa[b],"data-state",i.sector===b?"active":i.splits[b]?i.splitColours[b]:"idle");const xt=p.slice(0,7);u>7&&p[u-1]&&xt.push(p[u-1]);const $t=p[0]?.car.distance??0,Bt=[],Je=xt.map(b=>{const x=p.indexOf(b),me=b.entry.seat===r,ne=x===0?"LEAD":`+${(Math.max(0,$t-b.car.distance)/Math.max(30,b.car.speed)).toFixed(1)}s`;Bt.push(b.car.finishTime!==null?"FIN":ne);const fe=Wt[b.entry.team]?.[0]??"#ed3446",Le=b.car.compound??"medium";return`<div class="drive-st-row${me?" is-player":""}"><span class="drive-st-pos">${x+1}</span><i class="drive-st-bar" style="background:${fe}"></i><span class="drive-st-code">${b.entry.code}${me?` <small>${ot[v]}</small>`:""}</span><span class="drive-st-gap"></span><span class="drive-st-tyre" data-c="${Le}">${Qt[Le]}</span></div>`}).join("");if(Je!==N){N=Je;const b=t("drive-standings");b.innerHTML=Je,F=Array.from(b.querySelectorAll(".drive-st-gap"))}F.forEach((b,x)=>f(b,Bt[x])),f(t("dst-pace"),`PACE: ${i.instruction.pace.toUpperCase()}`),f(t("dst-ers"),`ERS: ${(Z??i.instruction.ers).toUpperCase()}`),f(t("dst-tactic"),i.instruction.tactic.toUpperCase());const Qe=t("dst-box");Qe.hidden=!i.instruction.box&&i.pit==="none",Qe.hidden||f(Qe,i.pit!=="none"?`IN PIT LANE · ${i.pit.toUpperCase()}`:`BOX THIS LAP · ${i.instruction.tyre.toUpperCase()}`),d>ce&&(t("drive-alert").hidden=!0);const ra=Math.round(i.speed*3.6);f(t("drive-speed-val"),String(ra).padStart(3,"0")),f(t("drive-rpm-val"),`${Math.round(i.rpm)} RPM`),f(t("drive-gear-val"),String(i.gear)),t("drive-thr-bar").style.height=`${Math.round(i.throttle*100)}%`,t("drive-brk-bar").style.height=`${Math.round(i.brake*100)}%`;const oa=pe((i.rpm-8500)/4300,0,1),Xe=Math.round(pe((i.rpm-3500)/9300,0,1)*100);Xe!==pt&&(ea.setAttribute("stroke-dashoffset",String(100-Xe)),pt=Xe);const da=Math.round(oa*15);t("drive-shift-leds").classList.toggle("flash",i.rpm>=12650);for(let b=0;b<15;b++)ta[b].className=b<da?b<5?"lit-g":b<10?"lit-r":"lit-p":"";const Nt=t("drive-drs-pill"),It=_t(i,_)&&a.time>20;ae(Nt,"data-state",i.drs?"open":It?"ready":"off"),f(Nt,i.drs?"DRS OPEN":It?"DRS READY":"DRS");const ze=t("drive-driver-lamp");ae(ze,"data-mode",v);const Ut=e.decisions[r],Ze=e.aiControlStyle?.[r],Gt=Ze&&Ze!=="tactical"?Ea[Ze]:v==="jev"||v==="luna"?`${ot[v]}${Ut?` · ${Ut.responseMs}MS`:""}`:v==="human"?"YOU":"AUTO";f(ze,e.stepLockWaiting?`${Gt} · WAITING ON AI`:Gt),ze.classList.add("active"),t("drive-tc-lamp").classList.toggle("active",v==="human"&&U!=="off"),t("drive-abs-lamp").classList.toggle("active",v==="human"&&K);const et=v==="human"&&Z?Z:i.instruction.ers,tt=(i.ersPowerKw??0)>5,Ft=t("drive-ers-mode");f(Ft,`${tt?"DEPLOYING":et.toUpperCase()} · ${Math.round(i.ers)}%`),ae(Ft,"data-mode",tt?"overtake":et==="harvest"?"none":"balanced");const qt=t("drive-ers-fill");qt.style.width=`${pe(i.ers,0,100)}%`,qt.classList.toggle("overtake",tt),f(t("drive-fuel-val"),`${i.fuel.toFixed(1)} KG`),f(t("drive-bb-val"),`${k}%`);const at=t("drive-tyre-badge");at.dataset.compound!==i.compound&&(at.dataset.compound=i.compound,at.textContent=i.compound.toUpperCase());const it=Math.round((1-i.wear)*100);f(t("mfd-tyre-life"),`${it}%`),ae(t("mfd-tyre-life").parentElement,"data-health",it>45?"good":it>22?"warn":"crit"),f(t("mfd-tyre-temp"),`${Math.round(i.temperature)}°C`),ae(t("mfd-tyre-temp").parentElement,"data-health",i.temperature>112?"crit":i.temperature>104?"warn":"good"),f(t("mfd-ers-val"),et.toUpperCase()),f(t("mfd-bb-val"),`${k}%`);const la=Math.round(Aa(i.damage)*100);f(t("mfd-dmg-val"),`${la}%`),f(t("mfd-warn-val"),`${i.warnings} / +${i.penalty}s`),f(t("mfd-cur-tyre"),i.compound.toUpperCase()),f(t("mfd-next-tyre"),L.toUpperCase());const nt=t("mfd-box-btn");if(nt.classList.contains("armed")!==i.instruction.box&&(nt.classList.toggle("armed",i.instruction.box),nt.innerHTML=i.instruction.box?"BOX ARMED · CANCEL <kbd>P</kbd>":"REQUEST BOX THIS LAP <kbd>P</kbd>"),f(t("mfd-pit-est"),`${(_.PIT_STOP_SECONDS+Ta(i.damage)).toFixed(1)}s`),d-Tt>=100){Tt=d;const b=t("dm-field").children;for(let ne=0;ne<b.length;ne++){const fe=a.field[ne];if(!fe)continue;const Le=_.pointAt(fe.distance);st(b[ne],Le)}const x=_.pointAt(i.distance);st(t("dm-player"),x);const me=_.pointAt(m.distance);st(t("dm-rival"),me)}if(C==="tcam"&&He&&a.phase==="racing"&&!$?Fe.update(r,i,La(r),u,_.cornerName(i.distance),Math.min(a.laps,i.lap+1),Te>0?Se(Te):"0:00.000",i.bestLap>0?Se(i.bestLap):"—:—.———"):Fe.hide(),D){f(t("res-title"),`${p[0].entry.name} wins ${_.name}!`),f(t("res-pos"),`P${u}`),f(t("res-best"),i.bestLap>0?Se(i.bestLap):"—:—.———"),f(t("res-stops"),String(i.stops)),f(t("res-pen"),`${i.penalty}s`);const b=p.slice(0,10).map((x,me)=>{const ne=x.entry.seat===r,fe=x.car.compound??"medium",Le=x.car.finishTime!==null?Se(x.car.finishTime):`+${Math.round(Math.max(0,$t-x.car.distance))}m`;return`<tr class="${ne?"is-player":""}"><td>P${me+1}</td><td>${Oa(x.entry.name)}${ne?" (YOU)":""}</td><td>${fe.toUpperCase()}</td><td>${Le}</td></tr>`}).join("");b!==P&&(P=b,t("res-tbody").innerHTML=b)}}function Rt(e){if(z=0,X||$e())return;J??=Ve(),z=requestAnimationFrame(Rt);const a=Math.min(.05,(e-h)/1e3);h=e;const d=o.state,i=!!(d&&(d.race.phase==="racing"||d.race.phase==="lights")&&!$),m=ke.poll(a,i);qe=m.gamepadName;const v=m.inputs;if(v.shiftUp&&V==="manual"&&(Y=pe(Y+1,1,8)),v.shiftDown&&V==="manual"&&(Y=pe(Y-1,1,8)),v.drsToggle){const p=d?.race.cars[r];p&&_t(p,_)&&(G=!G,ie&&le.playDrsBeep())}if(v.brake>.05&&(G=!1),d&&d.race.phase==="racing"&&ue(d)==="human"&&!document.hidden){const p=$?{throttle:0,brake:.4,steer:0,pitAssist:Q}:{throttle:Math.round(v.throttle*100)/100,brake:Math.round(v.brake*100)/100,steer:Math.round(v.steer*100)/100,ersOvertake:v.ersOvertake,ersMode:Z,drs:G,brakeBias:k,gear:V==="manual"?Y:void 0,tc:U,abs:K,pitAssist:Q},u=JSON.stringify(p),D=u!==ee?50:600;e-R>=D&&(R=e,ee=u,o.send({type:"control",input:p}))}if(d){let p=Ee(d,o.received,e);if(E&&T.length>1){const D=(e-O)/1e3*.65*(1/(8*ga));if(D>=T.length-1)E=!1;else{const w=Math.floor(D);p=fa(T[w],T[w+1],D-w)}}J.setLookBack(m.lookBack&&!$),J.setHideCar(C==="nose"?r:null),t("drive-rear-chip").hidden=!m.lookBack||$;const u=At();J.activeCamera!==u&&J.setMode(u),J.render(p,e);const y=p.cars[r];if(ie&&p.phase==="racing"&&!$){const D=Math.abs(y.offset)>_.trackHalfWidth(y.distance)+.5;le.update({rpm:y.rpm,throttle:y.throttle,brake:y.brake,speed:y.speed,gear:y.gear,wheelspin:0,lockup:y.lockup??0,offTrack:D,onKerb:D,ersDeploying:(y.ersPowerKw??0)>5,onRevLimiter:y.rpm>=12750,active:!0}),ue(d)==="human"&&ke.rumble(D||y.lockup?.5:0,y.lockup?.7:D?.35:0,80)}else le.update({rpm:4e3,throttle:0,brake:0,speed:0,gear:1,wheelspin:0,lockup:0,offTrack:!1,onKerb:!1,ersDeploying:!1,onRevLimiter:!1,active:!1});e-A>=50&&(A=e,sa(d,p,e))}}function De(){X||($e()?(cancelAnimationFrame(z),z=0,ie&&le.setEnabled(!1)):z||(h=performance.now(),ie&&le.setEnabled(!0),z=requestAnimationFrame(Rt)))}return S&&(document.addEventListener("visibilitychange",De),document.addEventListener("mcp-visibility",De)),De(),{get connection(){return o},suspend3D:()=>{S&&(cancelAnimationFrame(z),z=0,J?.dispose(),J=void 0)},dispose:()=>{X||(X=!0,document.removeEventListener("visibilitychange",De),document.removeEventListener("mcp-visibility",De),cancelAnimationFrame(z),window.removeEventListener("keydown",kt),Ue?.dispose(),clearTimeout(Ye),ke.dispose(),le.dispose(),Fe.dispose(),Ge.dispose(),Ce?.dispose(),T.length=0,Reflect.deleteProperty(window,"__raceState"),Reflect.deleteProperty(window,"__driveDebug"),o.close(),J?.dispose(),J=void 0,Ae.replaceChildren(),xe.clear(),document.body.classList.remove("drive-active"))}}}export{Pa as mountDrive};
