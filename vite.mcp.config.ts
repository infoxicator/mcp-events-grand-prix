import {circuitClusters} from './scripts/circuit-clusters';
import {CIRCUITS,getTrack,type CircuitId} from './src/race/track';
import {defineConfig} from 'vite';

// Ship the immutable three-metre racing line with the iframe. Solving the
// constrained path at startup repeats the same 1,000 relaxation sweeps.
const racingLines=Object.fromEntries((Object.keys(CIRCUITS) as CircuitId[]).map(id=>{
 const track=getTrack(id),count=Math.ceil(track.LENGTH/3),step=track.LENGTH/count;
 return [id,Array.from({length:count},(_,i)=>track.racingLineOffset(i*step))];
}));

export default defineConfig({
 base:'./',
 // A host can cache the widget and its JavaScript beyond a Worker deployment.
 // Keep the original fingerprinted files referenced by those cached builds.
 publicDir:'compat/mcp',plugins:[circuitClusters()],
 define:{'import.meta.env.MCP_APP':JSON.stringify('true'),__MCP_RACING_LINES__:JSON.stringify(racingLines)},
 build:{outDir:'dist/mcp',emptyOutDir:true,rollupOptions:{input:'mcp-app.html'}},
});
