import * as T from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';

/** One projected view of the scene, shared by all wet pavement tiles. */
export function wetRoad(){
 const matrix={value:new T.Matrix4()},image={value:null as T.Texture|null},visible={value:0},clock={value:0};
 let plane:Reflector|undefined,last=-Infinity;
 const inverse=new T.Matrix4(),eye=new T.Vector3(),lastEye=new T.Vector3(),rain={value:0};
 function reset(){visible.value=0;image.value=null;last=-Infinity;}
 let disposed=false;
 return {matrix,image,visible,clock,rain,get width(){return visible.value?plane?.getRenderTarget().width??0:0;},update(renderer:T.WebGLRenderer,scene:T.Scene,camera:T.Camera,centre:T.Vector3,now:number,water:number,cut:boolean,rainfall=0,shadowRefresh=false){
  if(disposed)return;
  clock.value=now*.001;rain.value=rainfall;
  if(water<.075||camera.getWorldPosition(eye).y<=centre.y){reset();return;}
  const travel=eye.distanceToSquared(lastEye);
  // Offset the two expensive passes by one vsync when possible. Cuts
  // always get a fresh reflection and fast travel never waits past 48 ms.
  const interval=travel>1.44?(shadowRefresh?48:32):travel>.01?68:100;
  if(!cut&&now>=last&&now-last<interval)return;
  last=now;lastEye.copy(eye);
  if(!plane){plane=new Reflector(new T.PlaneGeometry(1,1),{textureWidth:512,textureHeight:288,clipBias:.0025,multisample:0});plane.rotation.x=-Math.PI/2;
   const texture=plane.getRenderTarget().texture;texture.generateMipmaps=true;texture.minFilter=T.LinearMipmapLinearFilter;}
  plane.position.copy(centre);plane.updateMatrixWorld();
  const reflected=plane.getReflectionCamera(camera);
  reflected.name='Wet pavement';reflected.layers.set(0);
  if(reflected instanceof T.PerspectiveCamera&&camera instanceof T.PerspectiveCamera){
   const targetHeight=plane.getRenderTarget().height;
   const pixelRatio=targetHeight/Math.max(targetHeight,renderer.domElement.height);
   reflected.fov=camera.fov;
   reflected.aspect=camera.aspect;
   reflected.zoom=camera.zoom*T.MathUtils.clamp(pixelRatio,.32,1);
  }
  const material=plane.material as T.ShaderMaterial;
  visible.value=0;image.value=null;
  plane.onBeforeRender(renderer,scene,camera,plane.geometry,material,null!);
  matrix.value.copy(material.uniforms.textureMatrix.value).multiply(inverse.copy(plane.matrixWorld).invert());
  image.value=plane.getRenderTarget().texture;visible.value=1;
 },reset,dispose(){if(disposed)return;disposed=true;reset();plane?.geometry.dispose();plane?.dispose();plane=undefined;}};
}
