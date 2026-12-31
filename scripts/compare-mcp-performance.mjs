// Compare production iframe recordings one case at a time. Screen dimensions
// alone cannot detect a quality governor silently reducing GPU resolution.
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';

const [before,after]=process.argv.slice(2);
if(!before||!after||resolve(before)===resolve(after)){
 throw Error('Usage: npm run compare:mcp -- <original report directory> <updated report directory>');
}
async function cases(dir){
 return (await readdir(dir)).filter(file=>file.endsWith('.json')&&!/-(motion|motion-gap|startup)\.json$/.test(file)).sort();
}
const [baseline,current]=await Promise.all([before,after].map(cases));
assert.ok(baseline.length,'No MCP timings found in '+before);
for(const file of current)if(!baseline.includes(file))console.warn('No baseline for '+file+' (excluded)');

function minimumBuffer(run){
 const sizes=[...run.samples,run,...run.cycles.map(c=>c.resumed)].map(s=>s.gpu?.drawingBuffer);
 assert.ok(run.samples.length&&sizes.every(s=>s?.length===2&&s.every(n=>Number.isInteger(n)&&n>0)),run.name+' missing drawing buffer');
 return [0,1].map(axis=>Math.min(...sizes.map(size=>size[axis])));
}
const rows=[];
for(const file of baseline){
 assert.ok(current.includes(file),'Missing MCP case '+file);
 const [a,b]=await Promise.all([before,after].map(async dir=>{
  const r=JSON.parse(await readFile(resolve(dir,file),'utf8'));
  assert.equal(r.name+'.json',file,'Mislabelled MCP case');
  assert.ok(!r.control&&!r.latePrograms&&r.circuit&&r.hardware?.[0]?.deviceString&&r.chromium&&r.profile?.frameCount>0&&
   [r.duration,r.width,r.height,r.deviceScaleFactor,r.cpuRate,r.timeTo3DMs,r.avgFps,r.p99FrameMs,r.maxFrameMs].every(n=>Number.isFinite(n)&&n>0),
   'Expected a timed MCP run without program tracing in '+file);
  if(r.over25Ms!==undefined)assert.ok(Number.isInteger(r.over25Ms)&&r.over25Ms>=0&&(r.over25Ms>0)===(r.maxFrameMs>25),
   'Invalid long frame count in '+file);
  for(const {hidden,suspended,resumed} of r.cycles){
   assert.ok(hidden.lost&&hidden.canvases===0&&hidden.pendingRaf===0&&hidden.rafDelta===0&&
    suspended.gpu?.geometries===0&&suspended.gpu.textures===0&&!suspended.scene?.sceneRetained&&
    resumed.canvases===1&&resumed.gpu?.lost===false,file+' failed to suspend or resume');
  }
  return r;
 }));
 for(const key of ['circuit','chromium','hardware','duration','cpuRate','deviceScaleFactor','width','height']){
  assert.deepEqual(b[key],a[key],file+' mismatched '+key);
 }
 assert.equal(b.cycles.length,a.cycles.length,file+' mismatched suspension count');
 assert.equal(b.profile.sampledFrames>0,a.profile.sampledFrames>0,file+' mismatched draw profiling');
 const first=minimumBuffer(a),last=minimumBuffer(b),issues=[];
 if(last.some((n,i)=>n<first[i]))issues.push('resolution');
 if(b.avgFps<a.avgFps-.1)issues.push('FPS');
 // The iframe clock includes postMessage dispatch and main-thread jitter.
 if(b.p99FrameMs>a.p99FrameMs+1)issues.push('p99');
 // Older reports only measured the longest interval.
 const counted=Number.isInteger(a.over25Ms)&&Number.isInteger(b.over25Ms);
 if(counted?b.over25Ms>a.over25Ms:b.maxFrameMs>25&&a.maxFrameMs<=25)issues.push('long frames');
 const pair=(key,precision=1)=>a[key].toFixed(precision)+' → '+b[key].toFixed(precision);
 rows.push({case:a.name,FPS:pair('avgFps',2),p99Ms:pair('p99FrameMs'),maxMs:pair('maxFrameMs'),first3Dms:pair('timeTo3DMs',0),
  minBuffer:first.join('×')+' → '+last.join('×'),result:issues.join(', ')||'PASS'});
}
console.table(rows);
const failed=rows.filter(r=>r.result!=='PASS');
if(failed.length)throw Error('Repeat and investigate '+failed.map(r=>r.case).join(', '));
console.log('All '+rows.length+' matched MCP cases passed.');
