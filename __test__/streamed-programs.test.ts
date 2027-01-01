import * as T from 'three';
import {expect,it,vi} from 'vitest';
import {prepareStreamedModel} from '../src/race/streamed-programs';

function program(){
 return {program:{},getUniforms:vi.fn(),getAttributes:vi.fn()};
}

function fixture(parallel=true){
 const previous=new T.WebGLRenderTarget(),initial=program();
 let target:T.WebGLRenderTarget|null=previous,linked=false;
 const gl={getExtension:()=>parallel?{COMPLETION_STATUS_KHR:123}:null,
  getProgramParameter:vi.fn(()=>linked),flush:vi.fn()};
 const programs=[initial],passes:{target:typeof target|null;fog:T.Scene['fog'];lights:T.Object3D[];objects:T.Object3D[]}[]=[];
 const renderer={
  getContext:()=>gl,info:{programs},getRenderTarget:()=>target,
  setRenderTarget:(next:T.WebGLRenderTarget|null)=>{target=next;},
  compile:vi.fn((o:T.Object3D,_camera:T.Camera,lighting:T.Scene)=>{
   passes.push({target,fog:lighting.fog,lights:lighting.children,objects:o instanceof T.Group?o.children:[o]});
   programs.push(program());
  }),
 };
 return {renderer:renderer as unknown as T.WebGLRenderer,gl,passes,programs,previous,complete(){linked=true;}};
}

it('stages the late crew and its textured depth pass without changing the live hierarchy',()=>{
 const f=fixture(),scene=new T.Scene(),camera=new T.PerspectiveCamera();
 const light=new T.DirectionalLight(),box=new T.Group(),depthTarget=new T.WebGLRenderTarget();
 const coat=new T.MeshStandardMaterial({map:new T.Texture()}),actor=new T.InstancedMesh(new T.BufferGeometry(),coat,20);
 actor.customDepthMaterial=new T.MeshDepthMaterial();
 actor.morphTexture=new T.DataTexture();
 scene.add(box,light);box.add(actor);box.visible=false;scene.fog=new T.FogExp2(0x88919b);
 const ready=prepareStreamedModel(f.renderer,scene,camera,[actor],null,depthTarget);
 expect(f.passes).toHaveLength(2);
 expect(f.passes[0].target).toBeNull();
 expect(f.passes[0].fog).toBe(scene.fog);
 expect(f.passes[0].lights).toEqual([light]);
 expect(f.passes[1].target).toBe(depthTarget);
 expect(f.passes[1].fog).toBeNull();
 const shadow=f.passes[1].objects[0] as T.InstancedMesh;
 expect(shadow).toBeInstanceOf(T.InstancedMesh);
 expect(shadow.morphTexture).toBe(actor.morphTexture);
 expect(shadow.geometry).toBe(actor.geometry);
 expect(shadow.material).toBe(actor.customDepthMaterial);
 expect(actor.customDepthMaterial).toMatchObject({map:coat.map,side:T.BackSide});
 expect(actor.parent).toBe(box);expect(actor.material).toBe(coat);expect(box.visible).toBe(false);
 expect(f.renderer.getRenderTarget()).toBe(f.previous);
 expect(ready()).toBe(false);
 expect(f.gl.getProgramParameter).toHaveBeenCalledWith(f.programs[1].program,123);
 for(const p of f.programs)expect(p.getUniforms).not.toHaveBeenCalled();
 f.complete();
 // A slow test runner may exhaust the frame budget after the first program.
 expect(ready()||ready()).toBe(true);
 expect(ready()).toBe(true);
 expect(f.programs[0].getUniforms).not.toHaveBeenCalled();
 for(const p of f.programs.slice(1)){
  expect(p.getUniforms).toHaveBeenCalledOnce();
  expect(p.getAttributes).toHaveBeenCalledOnce();
 }
});

it('uses one program per frame without parallel linking and ignores programs from other loads',()=>{
 const f=fixture(false),scene=new T.Scene(),camera=new T.PerspectiveCamera(),car=new T.Group();
 const target=new T.WebGLRenderTarget();
 vi.mocked(f.renderer.compile).mockImplementationOnce(()=>{f.programs.push(program(),program());return new Set();});
 const ready=prepareStreamedModel(f.renderer,scene,camera,[car],target);
 f.programs.push(program());
 expect(ready()).toBe(false);
 expect(f.programs[2].getAttributes).not.toHaveBeenCalled();
 expect(ready()).toBe(true);
 expect(f.programs[3].getAttributes).not.toHaveBeenCalled();
 expect(f.gl.getProgramParameter).not.toHaveBeenCalled();
});

it('restores the framebuffer even if preparation throws',()=>{
 const f=fixture();
 vi.mocked(f.renderer.compile).mockImplementationOnce(()=>{throw Error('lost context');});
 expect(()=>prepareStreamedModel(f.renderer,new T.Scene(),new T.PerspectiveCamera(),[new T.Group()],null)).toThrow('lost context');
 expect(f.renderer.getRenderTarget()).toBe(f.previous);
});
