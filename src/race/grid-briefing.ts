import {grid,playerEntry} from './grid';
import {tyreCompoundsMeta} from './physics';
import {dryCompounds,rainLabel} from './race-control';
import {getTrack} from './track';
import type {DriverAssists} from './driver-assists';
import type {DriverControlMode,Race,Team} from './types';

type Slick=typeof dryCompounds[number];
const guide:Record<Slick,string>={soft:'Most grip',medium:'Balanced',hard:'Longest life'};
const manual={
 high:'Hold the throttle. The car brakes for corners and follows the line. Steer to change lanes.',
 low:'Steer and brake for each turn. The car helps you find the line and slows you down if you enter too fast.',
 off:'You control steering and braking. Look for the distance boards as you approach each corner.',
};
const drivers={
 autopilot:'The car drives itself and the engineer calls your stops. You can take the wheel from the cockpit menu.',
 jev:'Jev makes the driving decisions. Choose a provider and driving mode below.',
 luna:'Luna makes the driving decisions. Choose a driving mode below.',
};

/** Runs only in the standalone lobby. Use the actual session plan and
 * simulation tyre wear, including the wear scaling in longer races. */
export function gridBriefing(root:HTMLElement,seat:Team,pick:(compound:Slick)=>void){
 const entry=playerEntry(seat);
 const driver=root.querySelector<HTMLElement>('#driver-guide')!;
 driver.dataset.seat=seat;
 driver.innerHTML='<small></small><strong></strong><p></p>';
 driver.querySelector('small')!.textContent=entry.team+' / #'+entry.number;
 const raceCard=root.querySelector<HTMLElement>('#grid-briefing')!;
 raceCard.innerHTML=`
  <div class="session-picture">
   <small></small>
   <strong id="drive-setup-summary"></strong>
   <p></p>
  </div>
  <div class="drive-group-label" id="tyre-label">Starting tyres</div>
  <div class="start-tyres" role="group" aria-labelledby="tyre-label">
   ${dryCompounds.map(name=>`<button type="button" data-tyre="${name}" aria-label="${name[0].toUpperCase()+name.slice(1)}">
    <i aria-hidden="true">${name[0].toUpperCase()}</i>
    <span><strong>${name[0].toUpperCase()+name.slice(1)}</strong><small>${guide[name]}</small></span>
    <span class="stint-estimate"></span>
   </button>`).join('')}
  </div>
  <p class="grid-advice"></p>`;
 const buttons=Array.from(raceCard.querySelectorAll<HTMLButtonElement>('button'));
 buttons.forEach((button,i)=>{button.onclick=()=>pick(dryCompounds[i]);});
 const card=raceCard.querySelector<HTMLElement>('.session-picture')!;
 let previous='';
 return (race:Race,mode:DriverControlMode,label:string,assists:DriverAssists,disabled:boolean)=>{
  const car=race.cars[seat];
  const forecast=race.control?.forecast;
  const rain=forecast?.trend==='worsening'?forecast.nextRain:race.control?.rain??'dry';
  const key=[race.circuit,race.laps,mode,assists.help,car.compound,rain,disabled].join('/');
  if(key===previous)return;
  previous=key;
  const venue=getTrack(race.circuit);
  driver.querySelector('strong')!.textContent=mode==='human'?
   ({high:'Easy',low:'Some help',off:'Full control'} as const)[assists.help]:label;
  driver.querySelector('p')!.textContent=mode==='human'?manual[assists.help]:drivers[mode];
  card.dataset.circuit=venue.id;
  card.querySelector('small')!.textContent=`${venue.country} · ${venue.night?'Night':'Day'} · ${venue.temperature}°C`;
  card.querySelector('strong')!.textContent=`${venue.name} · ${race.laps} ${race.laps===1?'lap':'laps'} · ${label}`;
  const forecastText=forecast?.trend==='worsening'?rainLabel(rain)+' expected':rainLabel(rain);
  card.querySelector('p')!.textContent=`P${grid.indexOf(entry)+1} on the grid · ${(race.laps*venue.OFFICIAL_LENGTH/1000).toFixed(2)} km · ${forecastText}`;
  const estimates=tyreCompoundsMeta(race.laps,venue.LENGTH);
  buttons.forEach((button,i)=>{
   const tyre=dryCompounds[i];
   const life=estimates[tyre].lapsToCliff;
   const duration=life+(life===1?' lap':' laps');
   button.setAttribute('aria-pressed',String(car.compound===tyre));
   button.disabled=disabled;
   button.querySelector('.stint-estimate')!.textContent='≈ '+duration;
   button.setAttribute('aria-description',guide[tyre]+'. About '+duration+' to 65% wear in the dry.');
  });
  const rules=race.laps<3?'':rain==='dry'?'Use two compounds in a dry race to avoid a 30-second penalty.':
   'Watch for standing water. The two-compound rule is waived once the race turns wet.';
  raceCard.querySelector('.grid-advice')!.textContent='Estimates show laps to 65% wear at a balanced dry pace. '+rules;
 };
}
