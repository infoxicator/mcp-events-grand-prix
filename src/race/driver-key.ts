import type {AiControlStyle} from './ai-controls';
import type {JevProvider, StrategyDriver, Team} from './types';

export const isAiDriver = (driver: StrategyDriver): driver is 'jev' | 'luna' =>
 driver === 'jev' || driver === 'luna';

export const JEV_PROVIDER_COPY: Record<JevProvider, {label: string; placeholder: string}> = {
 typesafe: {label: 'TypeSafe API key', placeholder: 'Paste TypeSafe API key'},
 openrouter: {label: 'OpenRouter API key', placeholder: 'Paste OpenRouter API key (sk-or-...)'},
 vercel: {label: 'Vercel AI Gateway key', placeholder: 'Paste Vercel AI Gateway key (vck_...)'},
};

export async function submitDriverKey(origin: string, room: string, token: string, settings: {
 team: Team;
 engine: 'jev' | 'luna';
 provider?: JevProvider;
 apiKey: string;
 controlStyle: AiControlStyle;
}, signal: AbortSignal) {
 const response = await fetch(new URL(`/api/rooms/${room}/driver-key`, origin), {
  method: 'POST',
  headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
  body: JSON.stringify(settings),
  signal,
 });
 if (!response.ok) {
  const body = await response.json().catch(() => null) as {error?: unknown} | null;
  throw new Error(typeof body?.error === 'string' ? body.error : 'Could not configure driver API key.');
 }
}
