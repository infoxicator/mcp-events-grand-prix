import * as T from 'three';

// Optional models may arrive after the grid has already been drawn. Compile
// with the same light counts, fog and framebuffer as their first live shot.
// Borrow the nodes without reparenting them or touching their visibility.
export function prepareStreamedModel(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera,
 objects:readonly T.Object3D[],target:T.WebGLRenderTarget|null,depthTarget?:T.WebGLRenderTarget){
 const gl=renderer.getContext(),parallel=gl.getExtension('KHR_parallel_shader_compile');
 const lights=new T.Scene(),model=new T.Group();
 lights.children=scene.children.filter(o=>o instanceof T.Light);
 lights.environment=scene.environment;lights.fog=scene.fog;
 model.children.push(...objects);
 const previous=renderer.getRenderTarget(),first=renderer.info.programs?.length??0;
 try{
  renderer.setRenderTarget(target);
  renderer.compile(model,camera,lights);
  // The animated suit has a custom depth shader. Match the morph stream
  // and the map and side that WebGLShadowMap copies from the colour pass.
  const suit=depthTarget&&objects.find(o=>o instanceof T.InstancedMesh&&o.customDepthMaterial);
  if(suit instanceof T.InstancedMesh&&suit.customDepthMaterial instanceof T.MeshDepthMaterial&&suit.material instanceof T.MeshStandardMaterial){
   const m=suit.material,depth=suit.customDepthMaterial;
   depth.map=m.map;
   depth.side=m.shadowSide??(m.side===T.DoubleSide?T.DoubleSide:m.side===T.FrontSide?T.BackSide:T.FrontSide);
   const caster=new T.InstancedMesh(suit.geometry,depth,1);
   caster.morphTexture=suit.morphTexture;
   lights.environment=null;lights.fog=null;
   renderer.setRenderTarget(depthTarget!);
   renderer.compile(caster,camera,lights);
  }
 }finally{renderer.setRenderTarget(previous);}
 const programs=renderer.info.programs?.slice(first)??[];
 if(programs.length)gl.flush();
 // Advance from the game's existing frame loop. Do not wait on LINK_STATUS
 // while the driver is still compiling, or reflect a whole crew in one frame.
 let index=0;
 return ()=>{
  const start=performance.now();
  while(index<programs.length){
   const entry=programs[index];
   if(entry.program){
    if(parallel&&!gl.getProgramParameter(entry.program as WebGLProgram,parallel.COMPLETION_STATUS_KHR))return false;
    entry.getUniforms();entry.getAttributes();
   }
   index++;
   if(!parallel||performance.now()-start>=1.5)break;
  }
  return index===programs.length;
 };
}
