import * as T from 'three';
import type {Track} from './track';

function sequence(seed:number){
 return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

// Small groups rather than individual tree sprites. Each row has a shaded
// understory, a broken crown and highlights on the side facing the sky.
function crownAtlas(spruce:boolean){
 const canvas=document.createElement('canvas');
 canvas.width=1024;canvas.height=128;
 const ctx=canvas.getContext('2d')!,random=sequence(614);
 for(let tile=0;tile<4;tile++){
  for(let row=0;row<2;row++)for(let i=0;i<11;i++){
   const x=tile*256+24+i*20+random()*8;
   const height=(78+random()*46)*(1-row*.21);
   const y=128-height,light=.72+random()*.39;
   const shade=(v:number)=>{
    const g=Math.round(v*light);
    return spruce?'rgb('+Math.round(g*.68)+','+g+','+Math.round(g*.79)+')':
     'rgb('+Math.round(g*.81)+','+g+','+Math.round(g*.58)+')';
   };
   ctx.fillStyle=shade(35);ctx.fillRect(x-1,y+4,2,height);
   if(spruce){
    for(let k=0;k<52;k++){
     const t=k/52,w=(1+15*t)*(.65+random()*.55),base=y+t*height;
     ctx.fillStyle=shade(42+41*(1-t)+random()*18);
     ctx.beginPath();ctx.moveTo(x-w,base+w*.38);ctx.lineTo(x,base-5);
     ctx.lineTo(x+w,base+w*.62);ctx.lineTo(x,base+3);ctx.fill();
    }
   }else{
    for(let k=0;k<64;k++){
     const t=1-k/64,r=3+random()*7;
     ctx.fillStyle=shade(39+49*(1-t)+random()*20);
     ctx.beginPath();ctx.arc(x+(random()-.5)*27,y+9+(height-8)*t,r,0,Math.PI*2);ctx.fill();
    }
   }
  }
 }
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.SRGBColorSpace;
 return texture;
}

// Use the exported terrain triangles themselves for elevation. The thin
// verge strips and podiums are intentionally excluded from the broad DEM.
export function woodlandSites(root:T.Object3D,track:Track){
 const spa=track.id==='spa-francorchamps',british=track.id==='silverstone';
 const spacing=spa?30:british?49:35,clearance=spa?126:british?230:154;
 const road:{x:number;z:number}[]=[];
 for(let d=0;d<track.LENGTH;d+=45)road.push(track.pointAt(d,0));
 const sites:{x:number;y:number;z:number;height:number;shade:number}[]=[];
 const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),random=sequence(1874);
 root.traverse(mesh=>{
  if(!(mesh instanceof T.Mesh)||mesh.material.name!=='Grass'||mesh instanceof T.InstancedMesh)return;
  const {index,attributes:{position}}=mesh.geometry;
  const vertex=(i:number,v:T.Vector3)=>v.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);
  for(let i=0;i<(index?.count??position.count);i+=3){
   vertex(i,a);vertex(i+1,b);vertex(i+2,c);
   const area=Math.abs((b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z))*.5;
   if(area<900)continue;
   const count=Math.floor(area/(spacing*spacing)+random());
   for(let j=0;j<count;j++){
    let u=random(),v=random();
    if(u+v>1){u=1-u;v=1-v;}
    const x=a.x+(b.x-a.x)*u+(c.x-a.x)*v,z=a.z+(b.z-a.z)*u+(c.z-a.z)*v;
    const cover=Math.sin(x*.016+Math.cos(z*.027))+.65*Math.cos(z*.021)+.42*Math.sin((x-z)*.039);
    if(cover<(spa?-.85:british?.64:-.30))continue;
    let distanceSq=Infinity;
    for(const p of road)distanceSq=Math.min(distanceSq,(p.x-x)**2+(p.z-z)**2);
    // Irregular clearings along the valley, with occasional low copses
    // between the open pasture and the more continuous upper tree line.
    const edge=clearance+(spa?52:26)*(1+Math.sin(.026*x+.009*z+cover));
    if(distanceSq<edge*edge||distanceSq>(spa?1250:950)**2)continue;
    const y=a.y+(b.y-a.y)*u+(c.y-a.y)*v;
    const height=(spa?25:british?15:21)*(.66+.62*random()+.12*cover);
    sites.push({x,y,z,height,shade:.68+.39*random()+.13*cover});
   }
  }
 });
 return sites;
}

// Two overlapping folds beyond the northern limit of the surveyed valley.
// Both are fixed in world space so La Source and the pit straight have
// different skyline silhouettes. The skirts disappear into the DEM.
function ardennesRidges(track:Track){
 const origin=track.pointAt(145),random=sequence(1950);
 const positions:number[]=[],colors:number[]=[],indices:number[]=[];
 const tint=new T.Color();
 for(const layer of [0,1]){
  const start=positions.length/3;
  for(let j=0;j<=768;j++){
   const a=(j/768-.5)*3.2-.47;
   const phase=a+layer*1.74;
   const radius=1140+layer*620+76*Math.sin(phase*6)+21*Math.cos(phase*17);
   const rim=1-T.MathUtils.smoothstep(Math.abs(a+.47),1.05,1.6);
   const swell=32*Math.sin(phase*4)+18*Math.cos(phase*9)+6*Math.sin(phase*27);
   const high=rim*(211+layer*140+swell+random()*4);
   const fold=.78+.13*Math.sin(phase*14)+.07*Math.cos(phase*33)+random()*.05;
   for(const [setback,altitude] of [[-220,-80],[-82,high*.72],[0,high],[180,-80]]){
    positions.push(origin.x+Math.sin(a)*(radius+setback),altitude,origin.z-Math.cos(a)*(radius+setback));
    tint.set(layer?'#617b83':'#415e60').multiplyScalar(fold*(altitude===high?1.06:.82));
    colors.push(tint.r,tint.g,tint.b);
   }
   if(j>0)for(let row=0;row<3;row++){
    const i=start+(j-1)*4+row;
    indices.push(i,i+1,i+4,i+1,i+5,i+4);
   }
  }
 }
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 geometry.setIndex(indices);
 const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
 mesh.name='Ardennes ridges';
 return mesh;
}

export function plantWoodland(root:T.Object3D,track:Track,destination:T.Group){
 if(track.id==='spa-francorchamps')destination.add(ardennesRidges(track));
 const sites=woodlandSites(root,track);
 if(!sites.length)return;
 const material=new T.MeshBasicMaterial({map:crownAtlas(track.id==='spa-francorchamps'),alphaTest:.42});
 material.onBeforeCompile=shader=>{
  shader.vertexShader='uniform float fogDensity;\n'+shader.vertexShader.replace('#include <project_vertex>',`
   vec4 mvPosition=modelViewMatrix*instanceMatrix[3];
   float height=instanceMatrix[1][1];
   float variant=mod(float(gl_InstanceID),4.);
   vMapUv.x=(variant+vMapUv.x)*.25;
   // The ground camera sees the crown silhouettes. The overhead camera
   // sees the original three-dimensional survey trees and terrain instead.
   float elevation=abs(viewMatrix[1].z);
   float visibility=1.-smoothstep(.28,.65,elevation);
   // Skip rasterizing distant groups once the exponential fog hides them.
   visibility*=1.-smoothstep(2.,2.4,-mvPosition.z*fogDensity);
   mvPosition.xy+=vec2(position.x*2.25,position.y+.29)*height*visibility;
   gl_Position=projectionMatrix*mvPosition;`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
   #ifdef USE_FOG
    gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,.46*smoothstep(145.,950.,vFogDepth));
   #endif
   #include <fog_fragment>`);
 };
 // Bound each patch independently so a narrow lens skips whole hillsides.
 const patches=new Map<string,typeof sites>();
 for(const site of sites){
  const key=Math.floor(site.x/400)+','+Math.floor(site.z/400);
  let patch=patches.get(key);
  if(!patch){patch=[];patches.set(key,patch);}
  patch.push(site);
 }
 const plane=new T.PlaneGeometry();
 const matrix=new T.Matrix4(),tint=new T.Color();
 const point=new T.Vector3();
 for(const patch of patches.values()){
  const mesh=new T.InstancedMesh(plane,material,patch.length);
  const bounds=new T.Sphere();
  patch.forEach(({x,y,z,height,shade},i)=>{
   mesh.setMatrixAt(i,matrix.makeScale(height*2.25,height,1).setPosition(x,y,z));
   mesh.setColorAt(i,tint.setScalar(shade));
   // Include the shifted corners at every possible billboard orientation.
   bounds.union(new T.Sphere(new T.Vector3(x,y,z),height*1.38));
  });
  mesh.boundingSphere=bounds;
  mesh.name='Distant woodland';mesh.renderOrder=2;
  mesh.onBeforeRender=(_,scene,camera)=>{
   const depth=-point.copy(bounds.center).applyMatrix4(camera.matrixWorldInverse).z;
   const hidden=scene.fog instanceof T.FogExp2&&(depth-bounds.radius)*scene.fog.density>=2.4;
   mesh.count=hidden||Math.abs(camera.matrixWorldInverse.elements[6])>=.65?0:patch.length;
  };
  destination.add(mesh);
 }
}
