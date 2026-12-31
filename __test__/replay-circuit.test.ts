import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {expect,it} from 'vitest';
import {MeshResources} from '../src/race/mesh-resources';
import {replayProjection,replayOverview,replayCircuit} from '../src/race/replay-circuit';
import {bundledMotion} from '../src/race/replay-motion';
import {replayTrails} from '../src/race/replay-trails';
import type {ReplayPoint,ReplayPositions} from '../src/race/replay';

it('ships a separately loadable Bloodshot model with one draw and a distinct paint mask',async()=>{
 const archive=readFileSync(new URL('../src/race/assets/circuits/timing-car.glb.gz',import.meta.url));
 expect(archive.byteLength).toBeLessThan(50*1024);
 const gltf=await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(archive)).buffer,'');
 expect(gltf.asset.generator).toBe('Bloodshot');
 const car=gltf.scene.getObjectByName('timing-car') as T.Mesh;
 expect(car).toBeInstanceOf(T.Mesh);
 expect(car.geometry.index!.count/3).toBeLessThan(4000);
 const finish=car.geometry.getAttribute('_surface');
 expect(finish.normalized).toBe(true);
 expect(finish.array.some((v,i)=>i%4===3&&v===7)).toBe(true);
 expect(finish.array.some((v,i)=>i%4===3&&v===0)).toBe(true);
 car.geometry.computeBoundingBox();
 const size=car.geometry.boundingBox!.getSize(new T.Vector3());
 expect(size.z).toBeGreaterThan(4.9);expect(size.x).toBeCloseTo(2,1);
 new MeshResources().collect(gltf.scene).dispose();
});

it.each(['9558','9590'])('frames the complete %s survey on narrow, wide and embedded screens',id=>{
 const {track}=JSON.parse(readFileSync(new URL('../public/replays/'+id+'-positions.json',import.meta.url),'utf8')) as ReplayPositions;
 const {points}=replayProjection(track);
 const camera=new T.PerspectiveCamera(35,1,.018,400);
 for(const aspect of [.39,.85,1,1.72,2.9,4]){
  camera.aspect=aspect;
  camera.position.copy(replayOverview(camera,points));camera.lookAt(0,0,0);
  camera.updateProjectionMatrix();camera.updateMatrixWorld();
  const projected=points.map(p=>p.clone().project(camera));
  expect(projected.every(p=>Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1)).toBe(true);
 }
 const deck=replayCircuit(points);
 const vertices=deck.geometry.getAttribute('position');
 expect(vertices.count).toBeLessThan(100000);
 expect(vertices.array.every(Number.isFinite)).toBe(true);
 new MeshResources().collect(deck).dispose();
});

it('reconstructs traces from race time, discards missing samples and never bridges telemetry gaps',()=>{
 const track:ReplayPoint[]=[[0,0,0],[0,50,0],[50,50,0],[50,0,0]];
 const {project}=replayProjection(track);
 const positions=bundledMotion({step:500,track,cars:{'1':[0,0,0,1,0,0,2,0,0,48,49,0]},telemetry:{}});
 const traces=replayTrails(2,positions,project),point=new T.Vector3(),colour=new T.Color('cyan');
 function visit(t:number){
  traces.begin();traces.add(1,t,project(positions.point(1,t)!,point),colour,.12);traces.finish();
  return traces.mesh.geometry.drawRange.count;
 }
 expect(visit(0)).toBe(0);
 expect(visit(1000)).toBeGreaterThan(6);
 const data=traces.mesh.geometry.getAttribute('position').array.slice();
 expect(visit(1500)).toBe(0);
 expect(visit(1000)).toBeGreaterThan(6);
 expect(traces.mesh.geometry.getAttribute('position').array).toEqual(data);
 new MeshResources().collect(traces.mesh).dispose();
});
