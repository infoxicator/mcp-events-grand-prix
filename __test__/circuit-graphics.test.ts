import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import sharp from 'sharp';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {expect,it,vi} from 'vitest';
import {surveyLand} from '../src/race/circuit-land';
import {barrierFace} from '../src/race/crashes';
import {graphicsQuality,racePixelRatio,saveGraphicsQuality} from '../src/race/render-resolution';
import {rubberMap} from '../src/race/rubber-map';
import {wetWheelPaths} from '../src/race/wet-wheel-paths';
import {startingRaceControl} from '../src/race/race-control';
import {garageBay,pitBox,pitBoxOffset,type Constructor} from '../src/race/pit-service';
import {constructors,playerEntry} from '../src/race/grid';
import {PitCameraRig} from '../src/race/pit-camera';
import {getTrack} from '../src/race/track';
import {helicopterOrbit,hospitalityRoofs,installScenery,scenerySites,stripRoofs,tribunaSeats} from '../src/race/trackside-scenery';
import {vegetationTiles} from '../src/race/vegetation-tiles';

const ids=['monza','silverstone','spa-francorchamps','las-vegas'] as const;
const asset=(name:string)=>readFileSync(new URL('../src/race/assets/circuits/'+name,import.meta.url));

it('ships the Bloodshot meshes and the material channels used by the instanced shader',async()=>{
 const buffer=gunzipSync(asset('trackside.glb.gz'));
 const model=await new GLTFLoader().parseAsync(Uint8Array.from(buffer).buffer,'');
 expect(model.asset.generator).toBe('Bloodshot');
 const required=new Set<string>(['grass','hauler','estate','rooftop','belvedere','aircraft','rotors','timing','video-wall']);
 for(const id of ids){
  const track=getTrack(id);
  for(const site of scenerySites(track,surveyLand(new T.Group(),track)))required.add(site.name);
 }
 const finishes:Record<string,number>={portal:1,tribuna:1,beacon:2,flag:3,blade:4,hauler:6,estate:6,workshop:7,trolley:7,club:7,dock:7,aircraft:8,timing:10,'video-wall':12};
 for(const name of required){
  const mesh=model.scene.getObjectByName(name) as T.Mesh;
  expect(mesh,name).toBeInstanceOf(T.Mesh);
  const geo=mesh.geometry,surface=geo.getAttribute('_surface');
  expect(surface.count).toBe(geo.getAttribute('position').count);
  expect(surface.normalized).toBe(true);
  expect(geo.getAttribute('normal').normalized).toBe(true);
  expect(geo.getAttribute('uv').normalized).toBe(true);
  if(name==='timing'){
   expect(surface.array.some((v,i)=>i%4===3&&v===11)).toBe(true);
   expect(geo.index!.count/3).toBeLessThan(2000);
  }
  if(name==='aircraft')expect(surface.array.some((v,i)=>i%4===3&&v===9)).toBe(true);
  expect(geo.index!.count%3).toBe(0);
  expect(geo.boundingSphere!.radius).toBeGreaterThan(0);
  if(finishes[name]){
   expect(surface.array.some((v,i)=>i%4===3&&v===finishes[name]),name).toBe(true);
  }
 }
 const track=getTrack('monza'),centre=new T.Vector3().setFromMatrixPosition(helicopterOrbit(track)(3,new T.Matrix4()));
 for(const shared of [true,false]){
  const root=new T.Group();
  const {fly}=installScenery(track,root,model.scene,[],new T.Texture(),{value:0},false,[],shared);
  const shutter=root.children.find(child=>child instanceof T.Mesh&&child.material.name==='Helicopter shutter') as T.Mesh|undefined;
  if(shared){expect(shutter).toBeUndefined();continue;}
  expect(shutter!.geometry.index!.count).toBe(12);
  fly(3,centre);
  expect(shutter!.visible).toBe(true);
  expect(shutter!.matrixWorld).toEqual(root.getObjectByName('Television helicopter')!.matrixWorld);
  fly(3,centre.clone().addScalar(60));
  expect(shutter!.visible).toBe(false);
  fly(3,centre);fly(undefined);
  expect(shutter!.visible).toBe(false);
 }
 const trees=await sharp(asset('woodland.webp')).metadata();
 expect(trees).toMatchObject({width:2048,height:1536,hasAlpha:true});
 const {heights,cut,divisions}=JSON.parse(asset('crowns.json').toString()) as {
  heights:number[][];cut:number[];divisions:number;
 };
 expect(cut).toHaveLength(4);
 expect(heights).toHaveLength((divisions+1)**2);
 expect(heights.every(level=>level.length===4&&level.every(h=>h>0&&h<=1090))).toBe(true);
 for(let i=0;i<4;i++)expect(Math.max(...heights.map(level=>level[i]))).toBeGreaterThan(810);
});

it('fits a single mechanical deck to the top of each rotated Strip roof',()=>{
 const root=new T.Group(),material=new T.MeshBasicMaterial();
 material.name='CopperRoof';
 const roof=new T.Mesh(new T.BoxGeometry(18.2,.47,52.7),material);
 roof.rotation.y=1.38;roof.position.set(203.4,13.44,-194.9);
 root.add(roof,new T.Mesh(new T.BoxGeometry(2,.5,19),material));
 root.updateMatrixWorld(true);
 const stations=stripRoofs(root);
 expect(stations).toHaveLength(1);
 const {matrix}=stations[0];
 expect(matrix.elements[13]).toBeCloseTo(13.675);
 expect(matrix.determinant()).toBeCloseTo(52.7/44);
 const end=new T.Vector3(22,0,0).applyMatrix4(matrix);
 expect(Math.abs(roof.worldToLocal(end).z)).toBeCloseTo(26.35);
});

it('aligns equipment to the top of the rotated Silverstone suites and skips the Wing itself',()=>{
 const root=new T.Group();
 const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial({name:'WingAluminium'}),2);
 const m=new T.Matrix4().makeRotationY(.85).scale(new T.Vector3(10.1,.5,25.5)).setPosition(7,4,18);
 mesh.setMatrixAt(0,m);mesh.setMatrixAt(1,new T.Matrix4().makeScale(27,.35,25.5));
 root.position.set(13,2,-10);root.add(mesh);root.updateMatrixWorld(true);
 const roofs=hospitalityRoofs(root);
 expect(roofs).toHaveLength(1);
 const {matrix}=roofs[0];
 expect(new T.Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([20,6.25,8]);
 expect(matrix.determinant()).toBeCloseTo(1);
 const end=new T.Vector3(11,0,0).applyMatrix4(matrix).applyMatrix4(root.matrixWorld.clone().multiply(m).invert());
 expect(Math.abs(end.z)).toBeCloseTo(11/25.5);
 expect(end.y).toBeCloseTo(.5);
});

it('seats the Monza crowd on the correct risers and leaves the central aisles open',()=>{
 const track=getTrack('monza');
 const stands=scenerySites(track,surveyLand(new T.Group(),track)).filter(site=>site.name==='tribuna');
 expect(stands).toHaveLength(4);
 const fans=new Set<number>();
 let total=0,errors=0;
 tribunaSeats(stands,(pose,matrix)=>{
  fans.add(pose);total++;
  const p=new T.Vector3().setFromMatrixPosition(matrix);
  const valid=stands.some(stand=>{
   const local=p.clone().applyMatrix4(stand.matrix.clone().invert());
   const row=(local.y-2.24-([6,7,10].includes(pose)?0:.35))/.485;
   return Math.abs(local.x)>1&&Math.abs(local.x)<11.1&&Math.abs(row-Math.round(row))<.0001&&
    Math.round(row)>=0&&Math.round(row)<14&&Math.abs(local.z-(5.38-row*.84))<.37;
  });
  if(!valid)errors++;
 });
 expect(errors).toBe(0);
 expect(total).toBeGreaterThan(1400);
 expect(fans.size).toBe(12);
});

it.each(ids)('%s has a complete light atlas and over-track bridges outside both barriers',async id=>{
 const track=getTrack(id);
 const atlas=await sharp(asset(id+'-light.webp')).metadata();
 expect(atlas).toMatchObject({width:16*136,height:16*72});
 const sites=()=>scenerySites(track,surveyLand(new T.Group(),track));
 const first=sites();
 expect(first).toEqual(sites());
 const bridges=first.filter(s=>s.name==='portal');
 expect(bridges.length).toBeGreaterThanOrEqual(4);
 for(const {matrix,d} of bridges){
  const halfSpan=new T.Vector3().setFromMatrixScale(matrix).x*16;
  for(const side of [-1,1])expect(halfSpan).toBeGreaterThan(barrierFace(track,d,side)+1);
 }
 expect(first.every(s=>s.matrix.determinant()>0&&s.matrix.elements.every(Number.isFinite))).toBe(true);
});

it.each(ids)('%s frames both jacks from the portrait pit camera',id=>{
 const track=getTrack(id),box=pitBox(track,'a'),offset=pitBoxOffset(track),rig=new PitCameraRig();
 const camera=new T.PerspectiveCamera(50,390/800);
 for(const pitTime of [0,.5,1.25,2.1,2.6]){
  const car={distance:box,pit:'stopped',offset,pitTime};
  rig.update(track,{car,gap:0,entry:playerEntry('a')},()=>0,camera.aspect,false);
  camera.fov=rig.fov;camera.updateProjectionMatrix();
  camera.position.copy(rig.position);camera.lookAt(rig.target);camera.updateMatrixWorld();
  for(const end of [-3.35,3.35]){
   const p=track.pointAt(box+end,offset);
   const q=new T.Vector3(p.x,.25,p.z).project(camera);
   expect(Math.abs(q.x)).toBeLessThan(.98);
   expect(Math.abs(q.y)).toBeLessThan(.80);
  }
 }
});

it.each(ids)('%s replays the orbit with a closed flight path, even after a time jump',id=>{
 const orbit=helicopterOrbit(getTrack(id)),m=new T.Matrix4(),start=orbit(12,m).clone();
 orbit(219,m);
 expect(orbit(12,m)).toEqual(start);
 const end=orbit(58,m);
 end.elements.forEach((v,i)=>expect(v).toBeCloseTo(start.elements[i],6));
 for(let i=0;i<46;i++){
  const pose=orbit(i,m);
  expect(pose.determinant()).toBeCloseTo(1);
  expect(pose.elements[13]).toBeGreaterThan(id==='las-vegas'?130:49);
 }
});

it.each(ids)('%s fits every crew to a clear garage door and seats its equipment behind the sill',id=>{
 const track=getTrack(id),sites=scenerySites(track,surveyLand(new T.Group(),track));
 const doors=sites.filter(s=>s.name==='workshop'),carts=sites.filter(s=>s.name==='trolley');
 expect(doors).toHaveLength(42);
 expect(carts).toHaveLength(28);
 expect(sites.filter(s=>s.name==='solar'||s.name==='plant')).toHaveLength(14);
 const docks=sites.filter(s=>s.name==='dock'),suites=sites.filter(s=>s.name==='club');
 expect(docks).toHaveLength(14);
 expect(suites.length).toBeGreaterThanOrEqual(3);
 for(const {matrix,d,offset} of suites){
  const p=track.pointAt(d,track.PIT_SIDE*48);
  const local=new T.Vector3(p.x,0,p.z).applyMatrix4(matrix.clone().invert());
  expect(offset*track.PIT_SIDE).toBeGreaterThanOrEqual(53);
  expect(local.z).toBeGreaterThan(4.75);
 }
 for(const team of Object.keys(garageBay) as Constructor[]){
  const box=pitBox(track,team),centre=track.pointAt(box,pitBoxOffset(track));
  const door=doors.find(s=>s.d===box)!;
  expect(door.tint).toBe(constructors[team][0]);
  const dock=docks[garageBay[team]];
  expect(dock.offset).toBe(track.PIT_SIDE*43);
  expect(dock.tint).toBe(door.tint);
  expect(dock.matrix.elements[13]).toBeCloseTo(door.matrix.elements[13]-.105,4);
  const local=new T.Vector3(centre.x,0,centre.z).applyMatrix4(door.matrix.clone().invert());
  expect(local.x).toBeCloseTo(0,3);
  expect(local.z).toBeCloseTo(1.7,3);
  expect(carts.some(c=>Math.abs(c.d-box)<8)).toBe(false);
 }
});

it('interpolates the upper terrain in world space and excludes pavement and site footprints',()=>{
 function triangle(material:string,height:number,span:number){
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute([0,height,0,span,height+span*.2,0,0,height+span*.1,span],3));
  geo.setIndex([0,1,2]);
  return new T.Mesh(geo,new T.MeshBasicMaterial({name:material}));
 }
 const root=new T.Group();
 root.add(triangle('Grass',0,116),triangle('Grass',-10,116),triangle('Asphalt',.01,35));
 root.position.set(10000,2,10000);root.updateMatrixWorld();
 const land=surveyLand(root,getTrack('monza'));
 expect(land.ground(10010,10020)).toBeCloseTo(6);
 expect(land.grass(10010,10020)).toBeUndefined();
 expect(land.grass(10070,10020)).toBeCloseTo(18);
 expect(land.ground(10115,10115)).toBeUndefined();
 expect(land.clear(10060,10060,22)).toBe(true);
 land.develop(10038,10060,5);
 expect(land.clear(10060,10060,22)).toBe(false);
 expect(land.developed(10044,10060,2)).toBe(true);
 expect(land.developed(10048,10060,2)).toBe(false);
});

it('restores the original instance order after tiles leave and re-enter the view',()=>{
 const geometry=new T.InstancedBufferGeometry();
 const tiles=[0,60,120].map((x,i)=>({offset:i*8,bounds:new T.Sphere(new T.Vector3(x,0,-37),2)}));
 const camera=new T.PerspectiveCamera(85,2,.1,500);
 const update=vegetationTiles(geometry,tiles,Float32Array.from({length:24},(_,i)=>i),['a','b']);
 function visible(x:number){
  camera.position.x=x;camera.updateMatrixWorld();update(camera,70);
  return Array.from({length:geometry.instanceCount},(_,i)=>geometry.getAttribute('a').getX(i));
 }
 expect(visible(0)).toEqual([0,8]);
 expect(visible(60)).toEqual([0,8,16]);
 expect(visible(120)).toEqual([8,16]);
 expect(visible(0)).toEqual([0,8]);
});

it('keeps distinct rubber and lock-up channels and wraps at the start line',()=>{
 const map=rubberMap(getTrack('spa-francorchamps'));
 expect(map.wrapT).toBe(T.RepeatWrapping);
 expect(map.format).toBe(T.RGFormat);
 const {data,width,height}=map.image;
 if(!data)throw Error('Missing rubber texture');
 let wear=0,locks=0;
 for(let i=0;i<width*height*2;i+=2){
  if(data[i]>60)wear++;
  if(data[i+1]>60)locks++;
 }
 expect(wear).toBeGreaterThan(locks);
 expect(locks).toBeGreaterThan(1000);
 map.dispose();
});

it('clears two tyre widths through standing water, refills them and forgets a rewound lap',()=>{
 const track=getTrack('monza'),paths=wetWheelPaths(track);
 const {width,height,data}=paths.texture.image;
 if(!data)throw Error('Missing film texture');
 const a={speed:63,distance:track.LENGTH-4,offset:1};
 const b={speed:0,distance:110,offset:-3};
 const race={time:1,cars:{a,b},phase:'racing',control:startingRaceControl('heavy')};
 const read=(row:number,lane:number)=>data[row*width+Math.floor((lane/18+.5)*width)];
 paths.update(race);
 a.distance+=12.6;race.time+=.2;paths.update(race);
 for(const row of [height-1,0,1]){
  expect(read(row,1-.7675)).toBeGreaterThan(240);
  expect(read(row,1+.7675)).toBeGreaterThan(240);
  expect(read(row,1)).toBe(0);
 }
 a.speed=0;race.time+=.5;paths.update(race);
 expect(read(0,1-.7675)).toBeGreaterThan(0);
 expect(read(0,1-.7675)).toBeLessThan(240);
 race.time=0;paths.update(race);
 expect(data.some(Boolean)).toBe(false);
 a.speed=65;a.distance+=12;race.time+=.2;paths.update(race);
 expect(data.some(Boolean)).toBe(true);
 race.control=startingRaceControl('dry');paths.update(race);
 expect(data.some(Boolean)).toBe(false);
 paths.dispose();
});

it('refills overlapping wheel tracks once per update and stops uploading when clear',()=>{
 const paths=wetWheelPaths(getTrack('monza')),data=paths.texture.image.data!;
 const car={speed:65,distance:7,offset:0};
 const race={time:1,cars:{a:car,b:{...car}},phase:'racing',control:startingRaceControl('heavy')};
 paths.update(race);
 car.distance+=11;race.cars.b.distance+=11;race.time+=.2;paths.update(race);
 const slot=data.indexOf(255);
 expect(slot).toBeGreaterThanOrEqual(0);
 car.speed=race.cars.b.speed=0;
 race.time+=.5;paths.update(race);
 expect(data[slot]).toBe(203);
 for(let i=0;i<5;i++){race.time+=.5;paths.update(race);}
 expect(data.some(Boolean)).toBe(false);
 const version=paths.texture.version;
 race.time+=.5;paths.update(race);
 expect(paths.texture.version).toBe(version);
 paths.dispose();
});

it('starts Auto at native 1080p, scales down under load and caps High at UHD',()=>{
 expect(racePixelRatio(1920,1080,1,1,false)).toBe(1);
 const automatic=[0,1,2,3,4].map(t=>racePixelRatio(1920,1080,2,t,false));
 expect(automatic).toEqual([...automatic].sort((a,b)=>b-a));
 expect(racePixelRatio(1440,810,1,0,true)).toBe(1.2);
 expect(racePixelRatio(1920,1080,1,0,true)).toBe(1);
 expect(racePixelRatio(2560,1440,1,0,true)).toBe(1);
 expect(racePixelRatio(1920,1080,2,0,true)).toBe(2);
 expect(racePixelRatio(3840,2160,2,0,true)).toBe(1);
});

it('keeps the original three-window pixel budget for live races and honours High',()=>{
 expect(racePixelRatio(1100,675,1,3,false,'standard')).toBeCloseTo(.8*.83);
 expect(racePixelRatio(1100,675,1,3,false,'dense')).toBeCloseTo(.8*.83**2);
 for(const feed of ['standard','dense'] as const){
  expect(racePixelRatio(1100,675,1,4,false,feed)).toBeCloseTo(.8*.83**2);
  expect(racePixelRatio(1920,1080,1,0,true,feed)).toBe(racePixelRatio(1920,1080,1,0,true));
 }
});

it('honours explicit quality overrides and tolerates disabled browser storage',()=>{
 const store=new Map<string,string>();
 try{
  vi.stubGlobal('localStorage',{setItem:(k:string,v:string)=>store.set(k,v),getItem:(k:string)=>store.get(k)});
  expect(graphicsQuality(new URLSearchParams())).toBe('auto');
  saveGraphicsQuality('high');
  expect(graphicsQuality(new URLSearchParams())).toBe('high');
  expect(graphicsQuality(new URLSearchParams('quality=auto'))).toBe('auto');
  vi.stubGlobal('localStorage',undefined);
  saveGraphicsQuality('auto');
  expect(graphicsQuality(new URLSearchParams())).toBe('auto');
  expect(graphicsQuality(new URLSearchParams('quality=high'))).toBe('high');
 }finally{vi.unstubAllGlobals();}
});
