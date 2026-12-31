import * as T from 'three';
import type {Track} from './track';
import type {CircuitLand} from './circuit-land';
import {barrierFace} from './crashes';
import {vegetationTiles,type VegetationCell} from './vegetation-tiles';
import type {woodlandLight} from './woodland-light';

// Narrow ribbons at the road edge. The two-metre spaces under a high
// camera are covered entirely by the scanned turf with no blade overdraw.
export function circuitVerge(root:T.Group,kit:T.Object3D,track:Track,land:CircuitLand,
 time:{value:number},water:{value:number},light:ReturnType<typeof woodlandLight>){
 const source=kit.getObjectByName('grass');
 if(!(source instanceof T.Mesh))throw new Error('Missing Bloodshot grass geometry');
 const geometry=new T.InstancedBufferGeometry();
 geometry.index=source.geometry.index.clone();
 for(const name of ['position','normal','uv'])geometry.setAttribute(name,source.geometry.getAttribute(name).clone());
 const tiles:VegetationCell[]=[],data:number[]=[];
 const box=new T.Box3(),p=new T.Vector3();
 let seed=0x91d3825;
 function random(){seed=Math.imul(seed,1664525)+1013904223|0;return (seed>>>0)/4294967296;}
 const rows=Math.ceil(track.LENGTH/18);
 for(let i=0;i<rows;i++)for(const side of [-1,1]){
  const offset=data.length;
  box.makeEmpty();
  for(let j=0;j<12;j++){
   const d=(i+(j+random()*.91)/12)*track.LENGTH/rows;
   if(side===track.PIT_SIDE&&track.inZone(d,track.PIT_ENTRY-15,track.PIT_EXIT+18))continue;
   const edge=barrierFace(track,d,side);
   const width=track.trackHalfWidth(d);
   const t=track.tangentAt(d),origin=track.pointAt(d);
   for(let k=0;k<10;k++){
    const gap=k<7?width+1.12+k*1.18:edge-1.89+(k-7)*2.34;
    if(k>=7&&gap<width+9)continue;
    const cross=side*(gap+.65*(random()-.5));
    const x=origin.x-t.z*cross,z=origin.z+t.x*cross;
    const y=land.grass(x,z);
    if(y===undefined)continue;
    const tilt=random()*2*Math.PI;
    const h=(.55+random()*.63)*(k<7?.75:1.52);
    const scale=.93+random()*.47;
    box.expandByPoint(p.set(x,y,z));
    data.push(x,y-.012,z,h,Math.cos(tilt)*scale,Math.sin(tilt)*scale,.67+.7*random(),random()*6.28);
   }
  }
  if(!box.isEmpty()){
   const bounds=box.getBoundingSphere(new T.Sphere());bounds.radius+=1.6;
   tiles.push({bounds,offset});
  }
 }
 const update=vegetationTiles(geometry,tiles,new Float32Array(data),['roots','clump'],4096);
 const reach={value:44};
 const m=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.94,envMapIntensity:.52});
 m.name='Verge blades';
 m.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,{venueTime:time,moisture:water,reach});
  shader.vertexShader=`
   attribute vec4 roots,clump;
   uniform float venueTime,reach;
   varying vec3 bladeColour;
   `+shader.vertexShader
   .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
     objectNormal=normalize(vec3(normal.x*.28,1.,normal.z*.28));`)
   .replace('#include <begin_vertex>',`
    float growth=1.-smoothstep(.47*reach,reach,distance(cameraPosition,roots.xyz));
    vec3 transformed=position;
    transformed.xz=mat2(clump.x,clump.y,-clump.y,clump.x)*position.xz;
    transformed.y*=growth*roots.w;
    float wave=sin(roots.x*.85+roots.z*.43+venueTime*3.1);
    transformed.x+=.021*uv.y*uv.y*growth*wave;
    transformed+=roots.xyz;
    vec3 deep=vec3(.013,.019,.004);
    vec3 tip=mix(vec3(.034,.074,.013),vec3(.091,.085,.022),clump.w*.15915);
    bladeColour=mix(deep,tip,uv.y)*clump.z;
   `);
  shader.fragmentShader='varying vec3 bladeColour;uniform float moisture;\n'+shader.fragmentShader
   .replace('#include <color_fragment>','diffuseColor.rgb=bladeColour*(1.-.34*moisture);')
   .replace('#include <normal_fragment_maps>','normal*=faceDirection;')
   .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
    reflectedLight.directSpecular*=.14;
    reflectedLight.indirectSpecular*=.19;`);
 };
 m.customProgramCacheKey=()=>'verge-blades';
 light.receive(m);
 const mesh=new T.Mesh(geometry,m);
 mesh.name='Three-dimensional grass';mesh.receiveShadow=true;mesh.frustumCulled=false;mesh.renderOrder=1;
 root.add(mesh);
 return (camera:T.PerspectiveCamera,high:boolean)=>{
  reach.value=high?57:38;
  update(camera,reach.value);mesh.visible=geometry.instanceCount>0;
 };
}
