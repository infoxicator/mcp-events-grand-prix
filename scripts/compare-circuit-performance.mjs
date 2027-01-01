// Compare each driving view independently. A fast lap at one venue should
// never conceal a slower camera at another venue or a drop in resolution.
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const [before,after]=process.argv.slice(2);
if(!before||!after||resolve(before)===resolve(after)){
 throw Error('Usage: npm run compare:circuits -- <original report directory> <updated report directory>');
}
const circuits=['monza','silverstone','spa-francorchamps','las-vegas'];
const cameras=['chase-a','tcam-a','cockpit-a'];
const rows=[];
for(const [quality,weather] of [['auto','dry'],['high','wet']]){
 const file=quality+'-'+weather+'.json';
 const [original,updated]=await Promise.all([before,after].map(async dir=>{
  const report=JSON.parse(await readFile(resolve(dir,file),'utf8'));
  assert.equal(report.quality,quality,file);
  assert.equal(report.weather,weather,file);
  assert.ok(Number.isInteger(report.frames)&&report.frames>=60,file+' needs at least 60 frames per camera');
  assert.ok(report.viewport?.width>0&&report.viewport.height>0,file+' missing viewport');
  assert.equal(report.results.length,circuits.length,file+' circuit count');
  return report;
 }));
 assert.deepEqual(updated.viewport,original.viewport,file+' viewport mismatch');
 assert.equal(updated.frames,original.frames,file+' frame count mismatch');
 for(const id of circuits){
  const [a,b]=[original,updated].map(report=>report.results.find(r=>r.id===id));
  assert.ok(a&&b,file+' missing '+id);
  assert.ok(a.renderer&&a.renderer===b.renderer,id+' GPU mismatch');
  assert.ok(a.cars===22&&b.cars===22,id+' needs the full field');
  assert.ok(a.samples.length===cameras.length&&b.samples.length===cameras.length,id+' camera count mismatch');
  for(const camera of cameras){
   const [first,last]=[a,b].map(r=>r.samples.find(s=>s.camera===camera));
   const label=file+' '+id+' '+camera;
   for(const sample of [first,last]){
    assert.ok(sample&&[sample.fps,sample.p99Ms,sample.width,sample.height].every(v=>Number.isFinite(v)&&v>0)&&
     Number.isInteger(sample.over25Ms)&&sample.over25Ms>=0,'Invalid sample in '+label);
   }
   // Leave room for the 0.1 ms granularity of the browser frame clock.
   const issues=[];
   if(last.fps<first.fps-.1)issues.push('FPS');
   if(last.p99Ms>first.p99Ms+.2)issues.push('p99');
   if(last.over25Ms>first.over25Ms)issues.push('long frames');
   if(last.width<first.width||last.height<first.height)issues.push('resolution');
   rows.push({quality,weather,circuit:id,camera,originalFPS:first.fps,updatedFPS:last.fps,
    p99Ms:last.p99Ms,over25Ms:last.over25Ms,originalSize:first.width+'×'+first.height,
    updatedSize:last.width+'×'+last.height,result:issues.join(', ')||'PASS'});
  }
 }
}
console.table(rows);
const slower=rows.filter(r=>r.result!=='PASS');
if(slower.length)throw Error(slower.length+' of '+rows.length+' camera views regressed. See the result column.');
console.log('All '+rows.length+' camera views passed.');
