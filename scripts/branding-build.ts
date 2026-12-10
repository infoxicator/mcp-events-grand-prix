import {readFile} from 'node:fs/promises';
import {gzipSync,gunzipSync} from 'node:zlib';
import {type Plugin} from 'vite';
import {brandHtml,brandingMode,directoryBuild,unbranded} from '../src/race/branding';
import {stripModelArtwork} from './clean-glb';
import {rubberImage,neutralImage} from '../src/race/clean-model';
import {relayCatalog,relayScenario} from '../src/race/relay-scenarios';

export const webOutput=directoryBuild?'dist-directory':'dist';
export const mcpHostOutput=directoryBuild?'dist-directory-mcp-host':'dist-mcp-host';

// The release has no historical files, legacy branded widget bundles or ink
// embedded in binary image views. Keep the immutable source GLBs untouched.
export function brandingBuild(web=false):Plugin{
 return {name:'race-branding',enforce:'pre',
  config:()=>({define:{__DIRECTORY_BRANDING_LOCK__:JSON.stringify(directoryBuild)}}),
  transformIndexHtml:html=>brandHtml(html,directoryBuild,brandingMode),
  transform(code,id){
   if(unbranded&&id.endsWith('/radio-overlay.css'))return code.replace(/url\('\.\/assets\/radio-(?:ferrari|mercedes)\.webp'\)/g,'none');
  },
  async load(id){
   if(unbranded&&id.endsWith('/jgp26-ao.png?url'))return 'export default '+JSON.stringify(neutralImage);
   if(unbranded&&id.endsWith('/slick-print.png?url'))return 'export default '+JSON.stringify(rubberImage);
   if(!unbranded||!this.environment.config.isProduction||!id.endsWith('.glb.gz?url'))return;
   const path=id.slice(0,-4),bytes=gunzipSync(await readFile(path));
   const length=bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,20+length));
   const binary=bytes.subarray(28+length);
   stripModelArtwork(doc,binary);
   const json=Buffer.from(JSON.stringify(doc)),padded=Math.ceil(json.length/4)*4;
   const header=Buffer.alloc(20+padded,32);bytes.copy(header,0,0,20);json.copy(header,20);
   header.writeUInt32LE(header.length+8+binary.length,8);header.writeUInt32LE(padded,12);
   const packed=gzipSync(Buffer.concat([header,bytes.subarray(20+length,28+length),binary]));
   const ref=this.emitFile({type:'asset',name:path.split('/').at(-1),source:packed});
   return 'export default import.meta.ROLLUP_FILE_URL_'+ref;
  },
  async generateBundle(){
   if(!web||!unbranded)return;
   this.emitFile({type:'asset',fileName:'_headers',source:await readFile('public/_headers')});
   const replay=(name:string,value:unknown)=>this.emitFile({type:'asset',fileName:'replays/'+name+'.json',source:JSON.stringify(value)});
   replay('index',relayCatalog);replay('archive',[]);
   for(const race of relayCatalog){
    const {timing,motion}=relayScenario(race);
    replay(race.id,timing);replay(race.id+'-positions',motion);
   }
  },
 };
}
