// Capture rolling, directional specular-lighting maps from the finished
// venues. No remote assets or credentials are used by this offline job.
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {writeFile} from 'node:fs/promises';
import sharp from 'sharp';

const circuits=['monza','silverstone','spa-francorchamps','las-vegas'];
const selected=process.argv.slice(2);
if(selected.some(id=>!circuits.includes(id)))throw Error('Unrecognised circuit');
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},appType:'custom',logLevel:'error'});
let browser;
try{
 await server.listen();
 const base='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true,channel:process.platform==='darwin'?'chromium':undefined});
 for(const id of selected.length?selected:circuits){
  const page=await browser.newPage();
  const errors=[];
  page.on('console',msg=>{if(msg.type()==='error'||/GL_INVALID|INVALID_OPERATION|shader error/i.test(msg.text()))errors.push(msg.text());});
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
   const url=route.request().url();
   if(url===base+'/lighting')return route.fulfill({contentType:'text/html',body:'<!doctype html><html data-chatgpt-directory><body></body></html>'});
   if(url.startsWith(base+'/')||url.startsWith('blob:')||url.startsWith('data:'))return route.continue();
   return route.abort();
  });
  await page.goto(base+'/lighting');
  await page.evaluate(async id=>{
   const {probeCamera}=await import('/scripts/bloodshot/probe-camera.mjs');
   window.sampleLighting=await probeCamera(id);
  },id);
  const strips=[];
  for(let row=0;row<16;row++){
   const frame=await page.evaluate(row=>window.sampleLighting(row),row);
   if(errors.length)throw Error(errors.join('\n').slice(0,7000));
   strips.push(Buffer.from(frame,'base64'));
   if(row%4===3)console.log(id,16*(row+1),'of 256 probes');
  }
  const result=await sharp(Buffer.concat(strips),{raw:{width:136*16,height:72*16,channels:4}})
   .removeAlpha().webp({quality:92,effort:5}).toBuffer();
  await writeFile(new URL('../../src/race/assets/circuits/'+id+'-light.webp',import.meta.url),result);
  console.log(id,result.length,'bytes');
  await page.close();
 }
}finally{await browser?.close();await server.close();}
