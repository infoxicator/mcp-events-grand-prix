import {loadStoredSetup,saveStoredSetup} from './feel-tuning';
import type {GearboxMode,TractionControl} from './drive-physics';
import type {RacingLineMode} from './racing-line';
import type {DrivingHelp} from './types';

export interface DriverAssists{
 help:DrivingHelp;gearbox:GearboxMode;tc:TractionControl;abs:boolean;line:RacingLineMode;pitAssist:boolean;
}
export type AssistPreset='easy'|'some'|'full';
const BASE={gearbox:'auto',abs:true,line:'full',pitAssist:true} as const;
export const ASSIST_PRESETS:Record<AssistPreset,DriverAssists>={
 easy:{...BASE,help:'high',tc:'full'},
 some:{...BASE,help:'low',tc:'full'},
 full:{...BASE,help:'off',tc:'medium'},
};
export const PRESET_COPY:Record<AssistPreset,string>={
 easy:'Hold the gas. The car follows the line and brakes for corners. Steer to change lane.',
 some:'You drive. The car nudges you to the line and brakes if you are much too fast.',
 full:'No help with steering or braking.',
};
export const isAssistPreset=(value:unknown):value is AssistPreset=>value==='easy'||value==='some'||value==='full';

const KEYS=Object.keys(ASSIST_PRESETS.full) as (keyof DriverAssists)[];
/** The preset that these settings are, or undefined after the driver changed one of them. */
export const presetOf=(assists:DriverAssists)=>(Object.keys(ASSIST_PRESETS) as AssistPreset[]).find(name=>KEYS.every(key=>ASSIST_PRESETS[name][key]===assists[key]));

const VALUES:{[K in keyof DriverAssists]:readonly DriverAssists[K][]}={
 help:['off','low','high'],gearbox:['auto','manual'],tc:['full','medium','off'],abs:[true,false],line:['full','corners','off'],pitAssist:[true,false],
};
function valid(input:Partial<DriverAssists>|null){
 const known:Partial<DriverAssists>={};
 for(const key of KEYS)if((VALUES[key] as readonly unknown[]).includes(input?.[key]))Object.assign(known,{[key]:input![key]});
 return known;
}

// The setup form and the cockpit share one copy, because an embedded page may not have storage.
let current:DriverAssists|undefined,first:AssistPreset='full';
const listeners=new Set<(assists:DriverAssists)=>void>();
/** What a driver gets who has not chosen yet. */
export function setFirstPreset(preset:AssistPreset){first=preset;}
export function driverAssists():DriverAssists{
 return current??={...ASSIST_PRESETS[first],...valid(loadStoredSetup())};
}
export function changeAssists(change:Partial<DriverAssists>){
 current={...driverAssists(),...valid(change)};
 saveStoredSetup({...loadStoredSetup(),...current});
 for(const listener of listeners)listener(current);
}
export function onAssists(listener:(assists:DriverAssists)=>void){
 listeners.add(listener);
 return ()=>{listeners.delete(listener);};
}
