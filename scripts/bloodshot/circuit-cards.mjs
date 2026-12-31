// Render circuit-selection stills locally from the same lighting, cameras,
// Bloodshot landmarks and vehicles used in a race. Neutral art works in both builds.
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {writeFile} from 'node:fs/promises';
import sharp from 'sharp';

const shots={
 monza:['trackside',28],
 silverstone:['pits',-140],
 'spa-francorchamps':['eau-rouge',745],
 'las-vegas':['strip',3300],
 'driver-a':['showroom',0,'a'],
 'driver-b':['showroom',0,'b'],
};
const selected=process.argv.slice(2);
if(selected.some(id=>!Object.hasOwn(shots,id)))throw Error('Unrecognised card');
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false},appType:'custom',logLevel:'error'});
let browser;
try{
 await server.listen();
 const base='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({headless:true,channel:process.platform==='darwin'?'chromium':undefined});
 for(const id of selected.length?selected:Object.keys(shots)){
  const page=await browser.newPage({viewport:{width:1600,height:760},reducedMotion:'reduce'});
  const errors=[];
  page.on('console',msg=>{if(msg.type()==='error'||/GL_INVALID|INVALID_OPERATION|shader error/i.test(msg.text()))errors.push(msg.text());});
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
   const url=route.request().url();
   if(url===base+'/artwork')return route.fulfill({contentType:'text/html',body:'<!doctype html><html data-chatgpt-directory><body style="margin:0;width:100vw;height:100vh"></body></html>'});
   if(url.startsWith(base+'/')||url.startsWith('blob:')||url.startsWith('data:'))return route.continue();
   return route.abort();
  });
  await page.goto(base+'/artwork');
  const frame=await page.evaluate(async ({id,shot})=>{
   const [{createScene},{getTrack},{createRace}]=await Promise.all([
    import('/src/race/scene.ts'),import('/src/race/track.ts'),import('/src/race/physics.ts'),
   ]);
   const [mode,distance,seat]=shot;
   const track=getTrack(seat?'monza':id),scene=createScene(document.body,track,'high');
   const race=createRace(3,track.id);
   race.phase='racing';race.time=42;race.tick=5040;
   race.field=[];
   if(seat){scene.setStudioSeat(seat);scene.setTurntable(false);}
   Object.assign(race.cars.a,{distance,offset:-.4,speed:76});
   Object.assign(race.cars.b,{distance:distance-4.8,offset:2.5,speed:74});
   scene.setMode(mode);
   let settled=0;
   const start=performance.now();
   for(let i=0;settled<10;i++){
    await new Promise(requestAnimationFrame);
    scene.render(race,50000+i*1000/60);
    if(scene.ready)settled++;
    if(scene.startupError||performance.now()-start>60000)throw Error(scene.info.modelError||'Race scene failed to load');
   }
   return scene.canvas.toDataURL().split(',')[1];
  },{id,shot:shots[id]});
  if(errors.length)throw Error(errors.join('\n').slice(0,5000));
  const result=await sharp(Buffer.from(frame,'base64')).removeAlpha()
   .resize(...(shots[id][2]?[640,304]:[768,288])).webp({quality:82,effort:5}).toBuffer();
  if(result.length>48*1024)throw Error(id+' card exceeds 48 KiB');
  await writeFile(new URL('../../src/race/assets/circuits/'+id+'-card.webp',import.meta.url),result);
  console.log(id,result.length,'bytes');
  await page.close();
 }
}finally{await browser?.close();await server.close();}
