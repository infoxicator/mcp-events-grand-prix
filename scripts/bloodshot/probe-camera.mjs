// Run in a WebGL2 context through bake-probes.mjs. This is the same assembled
// circuit that ships in the game, with no racing cars or transient weather.
import * as T from 'three';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import {gzipBytes} from '../../src/race/embedded-glb';
import {getTrack} from '../../src/race/track';
import {loadCircuit} from '../../src/race/circuit-model';
import {climateFor,circuitSky} from '../../src/race/circuit-sky';
import dayURL from '../../src/race/assets/daylight.hdr.gz?url';
import nightURL from '../../src/race/assets/strip-reflection.hdr.gz?url';

export async function probeCamera(id){
 // Each bake runs in its own page. Start the manager before any sky
 // or ground loader so all in-flight textures finish before the first face.
 const manager=T.DefaultLoadingManager,failures=[];
 let textures=Promise.resolve(),loaded;
 manager.onStart=()=>{textures=new Promise(resolve=>{loaded=resolve;});};
 manager.onLoad=()=>loaded?.();
 manager.onError=url=>failures.push(url);
 const track=getTrack(id),night=track.night;
 const renderer=new T.WebGLRenderer({powerPreference:'high-performance'});
 const scene=new T.Scene(),pmrem=new T.PMREMGenerator(renderer);
 const climate=climateFor(id),sky=circuitSky(id);
 scene.background=new T.Color(climate.haze);
 scene.fog=new T.FogExp2(climate.haze,climate.density);
 const sun=new T.DirectionalLight(climate.colour,climate.power);
 sun.position.set(...climate.sun);
 scene.add(sky.mesh,sun,new T.HemisphereLight(night?'#879cec':'#b7d2fb',night?'#291333':'#504e43',climate.fill));
 const lamps=night?Array.from({length:4},(_,i)=>new T.PointLight(i%2?'#d7f1ff':'#f6ebff',710,55,2)):[];
 for(const lamp of lamps)scene.add(lamp);
 const circuit=loadCircuit(scene,track,pmrem,4,{value:0},renderer.extensions.has('WEBGL_multi_draw'),4,true);
 const [hdrBytes]=await Promise.all([gzipBytes(night?nightURL:dayURL),circuit.loaded]);
 if(!circuit.ready)throw Error(circuit.error??'Could not prepare circuit');
 if(!circuit.root.getObjectByName('Bloodshot portal'))throw Error('Missing venue geometry');
 const hdr=new HDRLoader().parse(hdrBytes);
 const map=new T.DataTexture(hdr.data,hdr.width,hdr.height,T.RGBAFormat,hdr.type);
 map.mapping=T.EquirectangularReflectionMapping;map.flipY=true;map.needsUpdate=true;
 scene.environment=pmrem.fromEquirectangular(map).texture;
 scene.environmentIntensity=night?.94:.69;
 await Promise.all([document.fonts.ready,textures]);
 if(failures.length||!sky.dry.version)throw Error('Missing lighting inputs for '+id+' '+failures.join(', '));
 const cube=new T.WebGLCubeRenderTarget(80,{type:T.HalfFloatType});
 const camera=new T.CubeCamera(.42,1500,cube);
 const lens=new T.PerspectiveCamera();
 // CubeCamera's faces are parented. Use a detached view so that distance
 // culling, forest tiles and architecture see the true world-space eye.
 scene.onBeforeRender=(renderer,scene,face)=>{
  lens.copy(face,false);face.matrixWorld.decompose(lens.position,lens.quaternion,lens.scale);
  circuit.update(16,lens.position,lens.position,60,true,false,lens);
  circuit.viewDetail(lens,.75,1);
 };
 const strip=new T.WebGLRenderTarget(136*16,72,{depthBuffer:false});
 const project=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
  uniforms:{probe:{value:cube.texture}},depthTest:false,depthWrite:false,
  vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:`
   varying vec2 st;
   uniform samplerCube probe;
   void main(){
    // Four texels of gutter isolate the individual irradiance maps at
    // oblique angles. Each row starts with the north pole at the top.
    vec2 uv=(st*vec2(136.,72.)-4.)/vec2(128.,64.);
    float azimuth=(uv.x-.5)*6.2831853;
    float elevation=(.5-clamp(uv.y,0.,1.))*3.14159265;
    vec3 dir=vec3(cos(azimuth)*cos(elevation),sin(elevation),sin(azimuth)*cos(elevation));
    vec3 rgb=textureCube(probe,dir).rgb;
    gl_FragColor=vec4(pow(clamp(rgb/8.,0.,1.),vec3(1./3.)),1.);
   }`
 }));
 project.frustumCulled=false;
 const view=new T.Camera(),bytes=new Uint8Array(136*16*72*4);
 return row=>{
  for(let col=0;col<16;col++){
   const d=(row*16+col)*track.LENGTH/256,p=track.pointAt(d);
   camera.position.set(p.x,circuit.heightAt(d)+1.25,p.z);
   lamps.forEach((light,i)=>{
    const station=45*(Math.floor(d/45)+Math.floor(i/2));
    const loc=track.pointAt(station,i%2?7.5:-7.5);
    light.position.set(loc.x,circuit.heightAt(station)+12.47,loc.z);
   });
   camera.update(renderer,scene);
   strip.viewport.set(136*col,0,136,72);
   renderer.setRenderTarget(strip);renderer.autoClear=false;
   renderer.render(project,view);renderer.autoClear=true;renderer.setRenderTarget(null);
  }
  renderer.readRenderTargetPixels(strip,0,0,136*16,72,bytes);
  if(!bytes.some((n,i)=>i%4!==3&&n>64))throw Error('Black probe strip');
  const blocks=[];
  for(let i=0;i<bytes.length;i+=32768)blocks.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
  return btoa(blocks.join(''));
 };
}
