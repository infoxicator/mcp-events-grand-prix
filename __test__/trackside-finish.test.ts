import * as T from 'three';
import {expect,it} from 'vitest';
import {unwrapImpactFaces} from '../src/race/trackside-finish';

it('recovers the height of each mould end on a grade across separate mesh tiles',()=>{
 const root=new T.Group();
 function tile(name:string,y:number,z:number){
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1.92,.29,0],3));
  const uv=new T.Float32BufferAttribute([0,1,1,1],2);
  geometry.setAttribute('uv',uv);
  const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({name}));
  mesh.position.set(-.03,y,z);root.add(mesh);
  return uv;
 }
 const tops=tile('ImpactIvory',10.96,-.05);
 const ribs=tile('ImpactRed',10.51,.80);
 const base=tile('ImpactRed',10,.68);
 const print=tile('BarrierPrint',9.5,.7);
 root.updateMatrixWorld(true);
 const joints=unwrapImpactFaces(root);
 expect(joints?.count).toBe(2);
 const matrix=new T.Matrix4();
 joints!.getMatrixAt(1,matrix);
 expect(matrix.elements[13]).toBeCloseTo(10+.29+.48);
 for(const [attribute,y] of [[tops,.96],[ribs,.51],[base,0],[print,1]] as const){
  expect(attribute.getY(0)).toBeCloseTo(y);
  expect(attribute.getY(1)).toBeCloseTo(y);
  expect(attribute.getX(0)).toBe(0);
  expect(attribute.getX(1)).toBe(1);
 }
});
