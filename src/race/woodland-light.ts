import * as T from 'three';
import type {Track} from './track';
import {climateFor} from './circuit-sky';
import type {CircuitLand} from './circuit-land';
import type {ScenerySite} from './trackside-scenery';
import {venueAccess} from './venue-access';

// Store distant sunlight and contact occlusion in RG. The other two
// channels encode the asphalt and gravel service areas on the same survey.
export function woodlandLight(track:Track,land:CircuitLand,sites:ScenerySite[],root:T.Object3D,kit?:T.Object3D){
 const size=1536,field=new Uint8Array(size*size*4);
 for(let i=0;i<field.length;i+=4){field[i]=255;field[i+1]=255;}
 const bounds=land.bounds.clone().expandByScalar(track.id==='spa-francorchamps'?700:380);
 const x0=bounds.min.x,z0=bounds.min.y,dx=bounds.max.x-x0,dz=bounds.max.y-z0;
 const sx=size/dx,sz=size/dz;
 const [x,y,z]=climateFor(track.id).sun;
 const sun=new T.Vector2(-x,-z).normalize(),slope=Math.hypot(x,z)/y;
 const directionX=sun.x,directionZ=sun.y;
 function ellipse(x:number,z:number,along:number,across:number,channel:number,level:number){
  const cx=(x-x0)*sx-.5,cz=(z-z0)*sz-.5,extent=Math.max(along,across);
  const left=Math.max(0,Math.floor(cx-extent*sx)),right=Math.min(size-1,Math.ceil(cx+extent*sx));
  const top=Math.max(0,Math.floor(cz-extent*sz)),bottom=Math.min(size-1,Math.ceil(cz+extent*sz));
  const a=1/(along*along),b=1/(across*across);
  for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
   const u=(i-cx)/sx,v=(j-cz)/sz;
   const f=u*directionX+v*directionZ,g=v*directionX-u*directionZ;
   const q=f*f*a+g*g*b;
   if(q>1)continue;
   const index=(j*size+i)*4+channel;
   const darkness=level*(1-q*q);
   field[index]=Math.max(channel===0?28:91,field[index]*(1-darkness));
  }
 }
 venueAccess(track,sites,(p,q,r,surface,intensity=1)=>{
  const blur=1.06,left=Math.max(0,Math.floor((Math.min(p.x,q.x)-r-blur-x0)*sx));
  const top=Math.max(0,Math.floor((Math.min(p.z,q.z)-r-blur-z0)*sz));
  const right=Math.min(size-1,Math.ceil((Math.max(p.x,q.x)+r+blur-x0)*sx));
  const bottom=Math.min(size-1,Math.ceil((Math.max(p.z,q.z)+r+blur-z0)*sz));
  const ux=q.x-p.x,uz=q.z-p.z,inv=1/Math.max(.001,ux*ux+uz*uz);
  const channel=surface==='shade'?1:surface==='road'?2:3;
  for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
   const dx=(i+.5)/sx+x0-p.x,dz=(j+.5)/sz+z0-p.z;
   const t=T.MathUtils.clamp((dx*ux+dz*uz)*inv,0,1);
   const d=Math.sqrt((dx-t*ux)**2+(dz-t*uz)**2);
   const k=(j*size+i)*4+channel;
   const a=intensity*(1-T.MathUtils.smoothstep(d,r-blur,r+blur));
   field[k]=channel===1?Math.min(field[k],255*(1-a)):Math.max(field[k],255*a);
  }
 },land.develop);
 // Beyond the moving shadow camera, a stand still needs to sit on the
 // grass. Sweeping a rotated footprint towards the projected roof gives
 // a hexagon bounded by the two building axes and the sun's cross axis.
 const centre=new T.Vector3(),size3=new T.Vector3(),matrix=new T.Matrix4();
 function structure(mesh:T.Mesh,transform:T.Matrix4,heightRatio:number){
  const geometry=mesh.geometry;
  if(!geometry.boundingBox)geometry.computeBoundingBox();
  const box=geometry.boundingBox!;
  box.getCenter(centre).applyMatrix4(transform);box.getSize(size3);
  const m=transform.elements,scaleX=Math.hypot(m[0],m[2]),scaleZ=Math.hypot(m[8],m[10]);
  const w=.5*size3.x*scaleX,d=.5*size3.z*scaleZ;
  if(w<.45||d<.45)return;
  const ux=m[0]/scaleX,uz=m[2]/scaleX,vx=m[8]/scaleZ,vz=m[10]/scaleZ;
  const cx=centre.x,cz=centre.z;
  const roof=transform.elements[13]+m[5]*box.max.y;
  const h=Math.max(0,roof-(land.ground(cx,cz)??m[13]))*heightRatio;
  const sweep=h*slope,shiftX=directionX*sweep*.5,shiftZ=directionZ*sweep*.5;
  const halfWidth=w+Math.abs(ux*shiftX+uz*shiftZ),halfDepth=d+Math.abs(vx*shiftX+vz*shiftZ);
  const cross=w*Math.abs(ux*directionZ-uz*directionX)+d*Math.abs(vx*directionZ-vz*directionX);
  const blur=1.06;
  const ex=Math.abs(ux)*w+Math.abs(vx)*d+Math.abs(shiftX)+2;
  const ez=Math.abs(uz)*w+Math.abs(vz)*d+Math.abs(shiftZ)+2;
  const left=Math.max(0,Math.floor((cx+shiftX-ex-x0)*sx)),right=Math.min(size-1,Math.ceil((cx+shiftX+ex-x0)*sx));
  const top=Math.max(0,Math.floor((cz+shiftZ-ez-z0)*sz)),bottom=Math.min(size-1,Math.ceil((cz+shiftZ+ez-z0)*sz));
  for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
   const rx=(i+.5)/sx+x0-cx,rz=(j+.5)/sz+z0-cz;
   const x=rx-shiftX,z=rz-shiftZ;
   const edge=Math.max(Math.abs(ux*x+uz*z)-halfWidth,Math.abs(vx*x+vz*z)-halfDepth,
    Math.abs(x*directionZ-z*directionX)-cross);
   const base=Math.max(Math.abs(rx*ux+rz*uz)-w,Math.abs(rx*vx+rz*vz)-d);
   const k=(j*size+i)*4;
   field[k]=Math.min(field[k],255*(.19+.81*T.MathUtils.smoothstep(edge,-blur,blur)));
   field[k+1]=Math.min(field[k+1],255*(.44+.56*T.MathUtils.smoothstep(base,-.65,1.56)));
  }
 }
 root.traverse(mesh=>{
  if(!(mesh instanceof T.InstancedMesh)||!/^StandFinish/.test(mesh.material.name))return;
  const open=/open|bank/.test(mesh.material.name);
  for(let i=0;i<mesh.count;i++){
   mesh.getMatrixAt(i,matrix);matrix.premultiply(mesh.matrixWorld);
   structure(mesh,matrix,open?.62:.96);
  }
 });
 if(kit)for(const site of sites){
  if(!/^(gallery|marquee|rotunda|lodge|hangar|tribuna|estate|hauler|post|cascina|control|auberge|belvedere)$/.test(site.name))continue;
  const part=kit.getObjectByName(site.name);
  if(part instanceof T.Mesh)structure(part,site.matrix,/^(lodge|rotunda|marquee|control|auberge|belvedere)$/.test(site.name)?.73:.93);
 }
 const texture=new T.DataTexture(field,size,size,T.RGBAFormat);
 texture.name='Woodland and trackside shadows';texture.minFilter=T.LinearMipmapLinearFilter;
 texture.magFilter=T.LinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;
 const transform=new T.Vector4(x0,z0,1/dx,1/dz);
 return {texture,shade(tree:{x:number;z:number;h:number;w:number;species:number}){
  const {x,z,h,w,species}=tree;
  const sweep=h*slope,shift=sweep*(species===0?.4:species===2?.74:.61);
  ellipse(x+shift*directionX,z+shift*directionZ,sweep*(species===2?.19:.34)+w*.36,w*.46,0,.78);
  ellipse(x,z,w*.73+1,w*.68+1,1,.48);
 },contact(x:number,z:number,r:number){
  ellipse(x,z,r,r,1,.52);
 },receive(material:T.MeshStandardMaterial){
  const compile=material.onBeforeCompile,program=material.customProgramCacheKey();
  material.onBeforeCompile=function(shader,renderer){
   compile.call(this,shader,renderer);
   shader.uniforms.landOcclusion={value:texture};shader.uniforms.landRange={value:transform};
   shader.vertexShader='uniform vec4 landRange; varying vec2 landUV;\n'+shader.vertexShader
    .replace('#include <project_vertex>',`#include <project_vertex>
     landUV=((modelMatrix*vec4(transformed,1.)).xz-landRange.xy)*landRange.zw;`);
   shader.fragmentShader='uniform sampler2D landOcclusion; varying vec2 landUV;\n'+shader.fragmentShader
    .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
     vec2 fringe=min(landUV,1.-landUV);
     float boundary=smoothstep(.0,.018,min(fringe.x,fringe.y));
     vec2 coveredLand=mix(vec2(1.),texture2D(landOcclusion,landUV).rg,boundary);
     float direct=coveredLand.r*coveredLand.g;
     reflectedLight.directDiffuse*=direct;
     reflectedLight.directSpecular*=direct;
     reflectedLight.indirectDiffuse*=coveredLand.g*mix(vec3(.78,.89,1.),vec3(1.),coveredLand.r);
     reflectedLight.indirectSpecular*=coveredLand.g;`);
  };
  material.customProgramCacheKey=()=>program+'-canopy-floor';
 }};
}
