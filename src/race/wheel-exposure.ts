import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {wheelStations} from './suspension';

// A shallow, dished annulus represents the time-integrated radiance of the
// vanes. The centrelock, bead and tyre silhouette remain actual geometry.
export function exposedRim(kind:'front'|'rear'|'field'){
 const positions:number[]=[],normals:number[]=[],shades:number[]=[],indices:number[]=[];
 const dish=kind==='rear'?1.24:1;
 const profile=[[.036,-.006,.17],[.053,-.003,.34],[.066,.001,.55],[.075,-.006,.26],
  [.094,-.018,.14],[.133,-.031*dish,.09],[.151,-.028*dish,.15],[.178,-.019*dish,.22],
  [.190,-.016,.26],[.204,-.011,.32],[.220,-.003,.40],[.232,.001,.55],[.239,.002,.49],[.243,-.003,.14]];
 const segments=48;
 for(const [row,[radius,depth,shade]] of profile.entries()){
  for(let i=0;i<segments;i++){
   const a=2*Math.PI*i/segments,y=Math.cos(a),z=Math.sin(a);
   const inner=profile[Math.max(0,row-1)],outer=profile[Math.min(profile.length-1,row+1)];
   const slope=(outer[1]-inner[1])/(outer[0]-inner[0]),unit=1/Math.hypot(1,slope);
   positions.push(depth,radius*y,radius*z);normals.push(unit,-slope*y*unit,-slope*z*unit);
   shades.push(shade,shade,shade);
   if(row){const j=row*segments+i,k=row*segments+(i+1)%segments;indices.push(j-segments,j,k,k,k-segments,j-segments);}
  }
 }
 const ring=new T.BufferGeometry();
 ring.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 ring.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
 ring.setAttribute('color',new T.Float32BufferAttribute(shades,3));ring.setIndex(indices);
 const material=new T.MeshStandardMaterial({name:'Exposed alloy',color:'#a9adb1',roughness:.36,metalness:.64,vertexColors:true,
  transparent:true,depthWrite:false,side:T.DoubleSide});
 material.forceSinglePass=true;
 const wheels:T.BufferGeometry[]=[];
 const axle=(width:number,x:number,y:number,z:number)=>{
  for(const side of [-1,1]){
   const g=ring.clone();if(side<0)g.rotateY(Math.PI);
   wheels.push(g.translate(x+side*(width/2+.008),y,z));
  }
 };
 if(kind==='field'){
  for(const w of wheelStations)axle(w.z>0?.305:.405,w.x,.36,w.z);
 }else axle(kind==='front'?.305:.405,0,0,0);
 const geometry=mergeGeometries(wheels)!;ring.dispose();for(const g of wheels)g.dispose();
 if(kind!=='field')return {geometry,material};
 material.onBeforeCompile=shader=>{
  shader.vertexShader='attribute vec2 wheelMotion;attribute vec2 fieldControl;varying float exposure;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   exposure=smoothstep(14.,42.,abs(wheelMotion.y));
   if(position.z>0.){vec2 hub=vec2(sign(position.x)*.81,1.55);float a=fieldControl.x;
    transformed.xz=hub+mat2(cos(a),-sin(a),sin(a),cos(a))*(transformed.xz-hub);}`);
  shader.fragmentShader='varying float exposure;\n'+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=exposure*.96;');
 };
 return {geometry,material};
}
