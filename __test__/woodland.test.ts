import {describe,expect,it} from 'vitest';
import * as T from 'three';
import {getTrack} from '../src/race/track';
import {woodlandSites} from '../src/race/woodland';

describe('woodland placement',()=>{
 const track=getTrack('spa-francorchamps');
 function hillside(){
  const geometry=new T.PlaneGeometry(1500,1500,10,10);
  geometry.rotateX(-Math.PI/2);
  const positions=geometry.getAttribute('position');
  for(let i=0;i<positions.count;i++)positions.setY(i,positions.getX(i)*.125);
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({name:'Grass'}));
  mesh.position.set(100,35,0);
  mesh.updateMatrixWorld();
  return mesh;
 }
 it('follows the surveyed slope and keeps the racing corridor clear',()=>{
  const terrain=hillside(),sites=woodlandSites(terrain,track);
  expect(sites.length).toBeGreaterThan(100);
  expect(woodlandSites(terrain,track)).toEqual(sites);
  const road=Array.from({length:Math.ceil(track.LENGTH/10)},(_,i)=>track.pointAt(i*10));
  for(const site of sites){
   expect(site.y).toBeCloseTo(35+(site.x-100)*.125);
   expect(road.every(p=>(p.x-site.x)**2+(p.z-site.z)**2>110**2)).toBe(true);
  }
 });
 it('ignores non-terrain meshes',()=>{
  const mesh=hillside();mesh.material.name='Asphalt';
  expect(woodlandSites(mesh,track)).toEqual([]);
 });
});
