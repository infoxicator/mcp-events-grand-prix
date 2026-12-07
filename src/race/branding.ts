export type BrandingMode = 'branded' | 'unbranded';

export function resolveBranding(directory?: string, mode?: string): BrandingMode {
 return directory === '1' || mode === 'unbranded' ? 'unbranded' : 'branded';
}

// Read once per document or deployment isolate. URL parameters and widget state
// never participate. Workers with nodejs_compat expose deployment vars on process.env.
const env = typeof process === 'undefined' ? undefined : process.env;
const root = typeof document === 'undefined' ? undefined : document.documentElement;
declare const __DIRECTORY_BRANDING_LOCK__:boolean;
const directoryBundle = typeof __DIRECTORY_BRANDING_LOCK__ !== 'undefined' && __DIRECTORY_BRANDING_LOCK__;
export const directoryBuild = directoryBundle || env?.CHATGPT_DIRECTORY === '1' || root?.hasAttribute('data-chatgpt-directory') === true;
export const brandingMode = resolveBranding(directoryBuild ? '1' : undefined,
 root?.dataset.branding ?? (import.meta as ImportMeta & {env?:{VITE_BRANDING_MODE?:string}}).env?.VITE_BRANDING_MODE ?? env?.BRANDING_MODE ?? env?.VITE_BRANDING_MODE);
export const unbranded = brandingMode === 'unbranded';
export const seriesTitle = unbranded ? 'MCP GP' : 'MCP Grand Prix';

export const fictionalTeams = {
 Ferrari:'Escudería Roja', Mercedes:'Flechas de Plata', McLaren:'Papaya Mecánica', 'Red Bull Racing':'Toro Bravo',
 'Racing Bulls':'Toritos Racing', Alpine:'Alpino Rosa', Haas:'Ases Racing', Audi:'Oído Motors',
 Williams:'Guillermos Racing', 'Aston Martin':'Don Martín', Cadillac:'Cadilago',
} as const;
export type ConstructorId = keyof typeof fictionalTeams;
export const teamName = (id:ConstructorId, mode = brandingMode) => mode === 'unbranded' ? fictionalTeams[id] : id;

export function brandHtml(html:string, directory:boolean, mode:BrandingMode){
 if(!directory && mode==='branded')return html;
 const marker = directory ? ' data-chatgpt-directory' : '';
 return html.replace(/<html\b[^>]*>/i, tag => tag
  .replace(/\sdata-(?:branding|chatgpt-directory)(?:=(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi,'')
  .replace(/^<html/i,'<html data-branding="unbranded"'+marker))
  .replaceAll('Grand Prix','GP')
  .replaceAll('Ferrari',fictionalTeams.Ferrari).replaceAll('Mercedes',fictionalTeams.Mercedes)
  .replace('Unofficial racing demo for MCP Events. Independent of Formula 1 and its teams.','A fictional racing series with live pit strategy.')
  .replace('Explore historical races and compare your pit calls with the record.','Compare your pit calls with simulated benchmark runs.');
}

// Keep the same driving and strategy instructions for both deployments.
export function racingCopy(text:string, mode=brandingMode){
 if(mode==='branded')return text;
 return text.replace(/\bF1\b/g,'open-wheel').replace(/\bFIA\s+/g,'')
  .replace(/\bFerrari\b/g,fictionalTeams.Ferrari).replace(/\bMercedes\b/g,fictionalTeams.Mercedes);
}
