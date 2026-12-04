import * as T from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';

/** One projected view of the scene, shared by all wet pavement tiles. */
export function wetRoad(){
 const matrix={value:new T.Matrix4()},image={value:null as T.Texture|null},visible={value:0},clock={value:0};
 let plane:Reflector|undefined,last=-Infinity;
 const inverse=new T.Matrix4(),eye=new T.Vector3();
 function reset(){visible.value=0;image.value=null;last=-Infinity;}
 let disposed=false;
 return {matrix,image,visible,clock,get width(){return visible.value?plane?.getRenderTarget().width??0:0;},update(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera,centre:T.Vector3,now:number,water:number,cut:boolean){
  if(disposed)return;
  clock.value=now*.001;
  if(water<.075||camera.getWorldPosition(eye).y<=centre.y){reset();return;}
  if(!cut&&now>=last&&now-last<82)return;
  last=now;
  if(!plane){plane=new Reflector(new T.PlaneGeometry(1,1),{textureWidth:512,textureHeight:288,clipBias:.0025,multisample:0});plane.rotation.x=-Math.PI/2;
   const texture=plane.getRenderTarget().texture;texture.generateMipmaps=true;texture.minFilter=T.LinearMipmapLinearFilter;}
  plane.position.copy(centre);plane.updateMatrixWorld();
  const material=plane.material as T.ShaderMaterial;
  visible.value=0;image.value=null;
  plane.onBeforeRender(renderer,scene,camera,plane.geometry,material,null!);
  matrix.value.copy(material.uniforms.textureMatrix.value).multiply(inverse.copy(plane.matrixWorld).invert());
  image.value=plane.getRenderTarget().texture;visible.value=1;
 },reset,dispose(){if(disposed)return;disposed=true;reset();plane?.geometry.dispose();plane?.dispose();plane=undefined;}};
}
