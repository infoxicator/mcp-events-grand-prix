import {z} from 'zod';
import {CHAT_STRATEGY_MAX_LAPS} from '../src/race/live';

export const roomControlHeaders={
 'Access-Control-Allow-Origin':'*',
 'Access-Control-Allow-Headers':'Content-Type, Authorization',
 'Access-Control-Allow-Methods':'POST, OPTIONS',
 'Cache-Control':'no-store',
};
export const STRATEGY_CONTROL_BODY_LIMIT=1024;
export const strategySettingsInput=z.object({
 circuit:z.enum(['monza','las-vegas','silverstone','spa-francorchamps']).describe('Circuit: monza (default), las-vegas, silverstone, or spa-francorchamps.'),
 laps:z.number().int().min(3).max(CHAT_STRATEGY_MAX_LAPS).describe('Race distance in laps (default 5).'),
 driver:z.enum(['autopilot','human','jev','luna']).describe('Who drives your car: autopilot (default), human (manual controls), Jev System 1, or Luna.'),
 multiplayer:z.boolean().describe('Enable the Team B invitation to add a Mercedes strategist.'),
});
const strategyStopInput=z.object({key:z.string().regex(/^[a-f0-9]{64}$/)});
const strategyConfigureInput=strategyStopInput.extend(strategySettingsInput.shape);

export function parseStrategyControl(payload:unknown,configure:boolean){
 if(configure){
  const input=strategyConfigureInput.safeParse(payload);
  return input.success?{...input.data,action:'configure' as const}:null;
 }
 const input=strategyStopInput.safeParse(payload);
 return input.success?{...input.data,action:'stop' as const}:null;
}
