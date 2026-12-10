import './setup-steps.css';

export function setupStepNavigation(labels: readonly string[]) {
 return `<nav class="race-setup-nav" aria-label="Setup steps"><ol>${labels.map((label,index)=>
  `<li><button type="button" data-setup-go="${index}">${label}</button></li>`).join('')}</ol></nav>`;
}

export function bindSetupSteps(root: HTMLElement, fields: HTMLElement) {
 const panels = Array.from(fields.querySelectorAll<HTMLElement>('[data-setup-panel]'));
 const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-setup-go]'));
 const back = root.querySelector<HTMLButtonElement>('[data-setup-back]')!;
 const next = root.querySelector<HTMLButtonElement>('[data-setup-next]')!;
 const finish = root.querySelector<HTMLElement>('[data-setup-finish]')!;
 let current = 0;

 function show(index: number, focus = true) {
  current = index;
  panels.forEach((panel,i)=>{ panel.hidden = i !== current; });
  tabs.forEach((tab,i)=>{
   if(i === current)tab.setAttribute('aria-current','step');
   else tab.removeAttribute('aria-current');
  });
  back.hidden = current === 0;
  next.hidden = current === panels.length - 1;
  finish.hidden = !next.hidden;
  fields.scrollTop = 0;
  if(focus)panels[current].querySelector<HTMLElement>('h2,h3')?.focus({preventScroll:true});
 }

 tabs.forEach((tab,index)=>{ tab.onclick = ()=>show(index); });
 back.onclick = ()=>show(current-1);
 next.onclick = ()=>show(current+1);
 show(0,false);
 return {show};
}
