import * as T from 'three';
import type {Track} from './track';

// Vegas shares paint materials with buildings and stripes. Its survey UVs
// are in three-metre units, unlike the dedicated daytime KerbBlock meshes.
// Map only the three sloped strips in each 85 cm wide kerb to a reserved
// UV range. The neighbouring white edge line has different endpoints.
export function mapStreetKerbs(geometry:T.BufferGeometry,track:Track){
 const uv=geometry.getAttribute('uv');
 if(!uv)return;
 for(let i=0;i<uv.count;i++){
  const station=3*(1-uv.getY(i));
  if(station<0||station>track.LENGTH)continue;
  const across=Math.abs(uv.getX(i)*3)-track.trackHalfWidth(station);
  if(Math.min(Math.abs(across),Math.abs(across-.187),Math.abs(across-.646),Math.abs(across-.85))>.012)continue;
  const corner=track.CORNERS.find(c=>c.speed<=78&&station>=c.d-18.04&&station<=c.d+25.04);
  if(!corner)continue;
  const block=(station-corner.d+18)/1.8;
  uv.setXY(i,32+across/.85,Math.abs(block-Math.round(block))<.04?Math.round(block):block);
 }
}

// The seven raised inserts at slow turns sit on turf or painted runoff.
// A feathered contact patch follows the grade and the tapered end caps.
export function kerbContacts(track:Track,heightAt:(station:number)=>number){
 const british=track.id==='silverstone';
 if(!british&&track.id!=='monza')return;
 const positions:number[]=[],colors:number[]=[],indices:number[]=[];
 for(const corner of track.CORNERS){
  if(corner.speed>=45)continue;
  for(const side of [-1,1])for(let j=-3;j<=3;j++){
   const station=corner.d+j*3,base=positions.length/3;
   const offset=side*(track.trackHalfWidth(station)+1.43);
   for(const along of [-1.13,-.92,-.76,0,.76,.92,1.13]){
    const end=Math.abs(along),width=(british?.26:.21)*(end>.8?british?.78:.46:1);
    const fade=end>1?0:end>.8?.48:1;
    for(const across of [-width-.14,-width,0,width,width+.14]){
     const d=station+along,p=track.pointAt(d,offset+across);
     positions.push(p.x,heightAt(d)+(british?.052:.046),p.z);
     colors.push(.015,.012,.01,Math.abs(across)>width?0:fade*.72);
    }
   }
   for(let row=0;row<6;row++)for(let col=0;col<4;col++){
    const i=base+row*5+col;
    indices.push(i,i+1,i+5,i+5,i+1,i+6);
   }
  }
 }
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geo.setAttribute('color',new T.Float32BufferAttribute(colors,4));
 geo.setIndex(indices);
 const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}));
 mesh.name='Kerb insert contacts';
 return mesh;
}

// Combine a fine aggregate scan with a stretched footprint for rubber.
// Resolve narrow grooves before shading so they fade at oblique angles.
export function kerbFinish(material:T.MeshStandardMaterial,grain:T.Texture,night:boolean,water:{value:number}){
 const base=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.onBeforeCompile=function(shader,renderer){
  base.call(this,shader,renderer);
  shader.uniforms.kerbGrain={value:grain};
  shader.uniforms.kerbWater=water;
  shader.vertexShader='varying vec2 blockUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\nblockUV='+(night?'vec2(uv.x-32.,uv.y);':'vec2(uv.x/1.1,1.-uv.y);'));
  shader.fragmentShader='varying vec2 blockUV;uniform sampler2D kerbGrain;uniform float kerbWater;\n'+shader.fragmentShader
   .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
    vec2 footprint=max(fwidth(blockUV)*vec2(1.,1.8),vec2(.001));
    ${night?'if(blockUV.x>=-.01 && blockUV.x<=1.01)':''}{
     float x=blockUV.x;
     float y=blockUV.y*1.8;
     vec3 gritBed=texture2D(kerbGrain,vec2(x*1.41,y*1.17)).rgb;
     vec3 drag=texture2D(kerbGrain,vec2(2.8*x+.09*y,.19*y)).rgb;
     float broken=.016*(gritBed.r-.6)+.021*gritBed.g;
     float seam=abs(fract(blockUV.y+.5)-.5)*1.8;
     float edge=min(x,1.-x);
     float groove=1.-smoothstep(.005,.016+min(footprint.y,.026),seam-broken);
     float lip=1.-smoothstep(.003,.015+min(footprint.y,.022),abs(seam-.028-broken));
     float visible=1.-smoothstep(.027,.16,footprint.y);
     float shoulder=1.-smoothstep(.012,.13,edge-broken);
     float contact=1.-smoothstep(.03,.26,abs(x-.37+.085*sin(y*1.3)));
     float tyre=smoothstep(.26,.76,drag.b+.24*(gritBed.r-.62))*(.32+.68*contact);
     float flake=smoothstep(.055,.37,gritBed.g+.13*drag.g+.07*shoulder);
     float spall=clamp(flake*(.32+shoulder)+.52*shoulder*smoothstep(.48,.8,drag.r)+.44*lip*visible,0.,1.);
     vec3 stone=vec3(.22,.21,.19)*(1.-.32*kerbWater);
     diffuseColor.rgb=mix(diffuseColor.rgb,stone,spall);
     diffuseColor.rgb*=clamp(.87+.78*(gritBed.r-.60),.42,1.17);
     diffuseColor.rgb*=1.-.35*shoulder-.19*contact;
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.025,.023,.021),.68*tyre);
     diffuseColor.rgb*=1.+(.14*lip-.86*groove)*visible;
     roughnessFactor=clamp(roughnessFactor+.14*spall-.20*tyre-.08*contact,.16,1.);
    }`);
 };
 material.customProgramCacheKey=()=>key+'-cast-kerb-'+material.name;
}
