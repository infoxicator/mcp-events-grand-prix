// Build in a private copy. Never write into an artist's Bloodshot installation.
import {execFileSync} from 'node:child_process';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync,gzipSync} from 'node:zlib';
import {pack} from './pack.mjs';
import {packCrowns,packWoodland} from './pack-woodland.mjs';

const here=fileURLToPath(new URL('./',import.meta.url));
const installed=resolve(process.env.BLOODSHOT_HOME??join(homedir(),'Documents/tools/bloodshot'));
const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:installed,encoding:'utf8'}).trim();
const cwd=resolve(process.env.BLOODSHOT_BUILD_ROOT??resolve(here,'../../artifacts/bloodshot'),revision);
const pin=readFileSync(join(installed,'scripts/BLOOD_SHA'),'utf8').trim().slice(0,9);
const bin=join(installed,'.toolchain','blood-0.0.23-'+pin,'bin');
// Blood requires a private cache outside every source checkout.
const cache=process.env.BLOOD_CACHE_DIR??mkdtempSync(join(tmpdir(),'jev-blood-'));
if(!process.env.BLOOD_CACHE_DIR)process.on('exit',()=>rmSync(cache,{recursive:true,force:true}));
const env={...process.env,
  BLOOD_CACHE_DIR:cache,
  CLANG_MODULE_CACHE_PATH:process.env.CLANG_MODULE_CACHE_PATH??join(cache,'clang'),
  BLOOD_BIN:process.env.BLOOD_BIN??join(bin,'blood'),
  BLOOD_STD_STORE:process.env.BLOOD_STD_STORE??(existsSync(join(bin,'std-store'))?join(bin,'std-store'):join(installed,'.blood/std-store'))};
const run=(tool,args)=>execFileSync(tool,args,{cwd,env,stdio:'inherit'});
if(!existsSync(join(cwd,'pkg'))){
  mkdirSync(cwd,{recursive:true});
  const snapshot=execFileSync('git',['archive',revision],{cwd:installed,maxBuffer:128*1024*1024});
  execFileSync('tar',['-xf','-'],{cwd,input:snapshot});
  cpSync(join(installed,'pkg'),join(cwd,'pkg'),{recursive:true});
}
if(process.argv.includes('--safety')){
 copyFileSync(join(here,'safety-gt.blood'),join(cwd,'src/examples/flagship/safety_gt.blood'));
 run('./scripts/bloodshot',['verify','safety_gt']);
 const parts=['hardware','wrap','wheel'].map((name,index)=>{
  const path='target/gt-'+name+'.glb';
  run('./target/safety_gt',['--export-glb',path,'--at','f'+index]);
  return readFileSync(join(cwd,path));
 });
 const {packSafety}=await import('./pack-safety.mjs');
 const shell=gunzipSync(readFileSync(join(here,'gt-shell.glb.gz')));
 const car=gzipSync(await packSafety(shell,parts,revision),{level:9});
 writeFileSync(resolve(here,'../../src/race/assets/safety-gt.glb.gz'),car);
 console.log('Bloodshot safety GT',car.length,'bytes');
}else if(process.argv.includes('--woodland')){
 const target=join(cwd,'target/tree-views');
 mkdirSync(target,{recursive:true});
 copyFileSync(join(here,'woodland.blood'),join(cwd,'src/examples/flagship/woodland.blood'));
 run('./scripts/bloodshot',['verify','woodland']);
 const frames=Array.from({length:12},(_,i)=>'f'+i).join(',');
 execFileSync('./target/woodland',['--size','1024x1024','--scale','1','--stills',target,'--at',frames,'--json'],{
  cwd,stdio:'inherit',env:{...env,BLOODSHOT_SPP:'64',BLOODSHOT_AOV:'matte,depth',BLOODSHOT_AOV_DIR:target}
 });
 const crowns=await packCrowns(target);
 const atlas=await packWoodland(target);
 writeFileSync(resolve(here,'../../src/race/assets/circuits/crowns.json'),crowns);
 writeFileSync(resolve(here,'../../src/race/assets/circuits/woodland.webp'),atlas);
 console.log('Bloodshot woodland',atlas.length,'bytes');
}else{
 const parts=['portal','marquee','flag','blade','lift','gallery','rotunda','lodge','resort','spire','beacon','mast',
  'grass','hauler','estate','hangar','post','boulevard','tribuna','rooftop','belvedere',
  'workshop','trolley',
  'solar','plant',
  'cascina','control',
  'auberge','cabaret',
  'aircraft','timing-car','club','dock','rotors','timing','video-wall'];
 copyFileSync(join(here,'trackside.blood'),join(cwd,'src/examples/flagship/trackside.blood'));
 run('./scripts/bloodshot',['verify','trackside']);
 for(const [index,name] of parts.entries()){
   run('./target/trackside',['--export-glb','target/'+name+'.glb','--at','f'+index]);
 }
 const scenery=parts.filter(name=>name!=='timing-car');
 const kit=await pack(scenery.map(name=>[name,readFileSync(join(cwd,'target',name+'.glb'))]),revision);
 const archive=gzipSync(kit,{level:9});
 writeFileSync(resolve(here,'../../src/race/assets/circuits/trackside.glb.gz'),archive);
 console.log('Bloodshot scenery',scenery.length,'castings,',archive.length,'bytes');
 // The archived-race map downloads only its own single instanced car.
 const replay=await pack([['timing-car',readFileSync(join(cwd,'target/timing-car.glb'))]],revision);
 const car=gzipSync(replay,{level:9});
 writeFileSync(resolve(here,'../../src/race/assets/circuits/timing-car.glb.gz'),car);
 console.log('Bloodshot replay car',car.length,'bytes');
}
