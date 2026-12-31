import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';

const gpu={drawingBuffer:[392,252],lost:false};
const report={
 name:'spa-inline',circuit:'spa-francorchamps',chromium:'test',hardware:[{deviceString:'test'}],
 duration:15000,width:420,height:840,cpuRate:1,deviceScaleFactor:1,profile:{frameCount:900,sampledFrames:0},
 timeTo3DMs:1200,avgFps:60,p99FrameMs:18,maxFrameMs:22,over25Ms:0,gpu,samples:[{gpu}],cycles:[],
};
function compare(update:object,original:object={}){
 const dir=mkdtempSync(join(tmpdir(),'race-mcp-comparison-'));
 try{
  const paths=[original,update].map((patch,i)=>{
   const folder=join(dir,String(i));mkdirSync(folder);
   writeFileSync(join(folder,report.name+'.json'),JSON.stringify({...report,...patch}));return folder;
  });
  const run=spawnSync(process.execPath,['scripts/compare-mcp-performance.mjs',...paths],{encoding:'utf8'});
  return {code:run.status,text:run.stdout+run.stderr};
 }finally{rmSync(dir,{recursive:true,force:true});}
}

it('accepts normal timing jitter on identical hardware and rejects incomparable profiles',()=>{
 expect(compare({avgFps:59.98,p99FrameMs:18.3}).code).toBe(0);
 expect(compare({cpuRate:4})).toMatchObject({code:1,text:expect.stringContaining('mismatched cpuRate')});
 expect(compare({latePrograms:[]})).toMatchObject({code:1,text:expect.stringContaining('without program tracing')});
});
it('catches temporary resolution loss even if the last frame has recovered',()=>{
 const sizes=[{gpu:{drawingBuffer:[320,210]}},{gpu}];
 expect(compare({samples:sizes})).toMatchObject({code:1,text:expect.stringContaining('resolution')});
});
it('catches new hitches at unchanged average fps using current and legacy reports',()=>{
 const hitch={maxFrameMs:33,over25Ms:1};
 expect(compare(hitch,{over25Ms:undefined})).toMatchObject({code:1,text:expect.stringContaining('long frames')});
 expect(compare({...hitch,over25Ms:2},hitch)).toMatchObject({code:1,text:expect.stringContaining('long frames')});
});
