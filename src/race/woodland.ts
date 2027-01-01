import * as T from 'three';
import type {Track} from './track';
import type {CircuitLand} from './circuit-land';
import {climateFor} from './circuit-sky';
import {vegetationTiles} from './vegetation-tiles';
import forestURL from './assets/circuits/woodland.webp?url';
import crowns from './assets/circuits/crowns.json' with {type:'json'};

type Tree={x:number;y:number;z:number;h:number;w:number;species:number;angle:number;tone:number};
type Cell={trees:Tree[];bounds:T.Sphere;offset:number};
const cellWidth=146;
const spruce=0,oak=1,pine=2,poplar=3;

function hash(x:number,z:number){
 let h=Math.imul(x,375593801)^Math.imul(z,61151603);
 h=Math.imul(h^(h>>>13),1274126177);
 return ((h^(h>>>16))>>>0)/4294967296;
}
function noise(x:number,z:number,period:number){
 x/=period;z/=period;
 const a=Math.floor(x),b=Math.floor(z);
 const u=T.MathUtils.smoothstep(x-a,0,1),v=T.MathUtils.smoothstep(z-b,0,1);
 return T.MathUtils.lerp(T.MathUtils.lerp(hash(a,b),hash(a+1,b),u),
  T.MathUtils.lerp(hash(a,b+1),hash(a+1,b+1),u),v);
}

// Use the original survey to locate the first stand of Ardennes spruce.
// Their old low-detail whorls have no solid centre when seen from below.
export function woodland(track:Track,land:CircuitLand){
 const spa=track.id==='spa-francorchamps',british=track.id==='silverstone';
 const cells=new Map<number,Cell>();
 const bounds=land.bounds.clone().expandByScalar(spa?1040:british?460:185);
 const clearings=spa?[{...track.pointAt(889,-42),r:28},{...track.pointAt(1222,-71),r:37},
  {...track.pointAt(3800,38),r:16}]:[];
 let count=0;
 function plant(x:number,z:number,h:number,w:number,species:number,y=land.ground(x,z)){
  if(y===undefined||x<bounds.min.x||x>bounds.max.x||z<bounds.min.y||z>bounds.max.y)return;
  for(const p of clearings)if((x-p.x)**2+(z-p.z)**2<(p.r+.5*w)**2)return;
  const i=Math.floor(x/cellWidth),j=Math.floor(z/cellWidth),key=i*65536+j;
  let cell=cells.get(key);
  if(!cell){
   cell={trees:[],bounds:new T.Sphere(),offset:0};
   cells.set(key,cell);
  }
  const p=hash(Math.round(x*2),Math.round(z*2));
  cell.trees.push({x,y:y-.24,z,h,w,species,angle:p*6.2831853,tone:.73+.51*hash(j*963+count,i*921)});
  count++;
 }
 function replaceSpruce(matrix:T.Matrix4){
  const e=matrix.elements,x=e[12],z=e[14],height=Math.hypot(e[4],e[5],e[6]);
  if(height<1.4)return false;
  plant(x,z,height*2.18,Math.hypot(e[0],e[1],e[2])*1.65,spruce,land.ground(x,z)??e[13]-height);
  return true;
 }
 function seed(){
  // Preserve trackside sight lines and the broad open infield at Silverstone.
  for(let d=0;d<track.LENGTH;d+=12){
   const p=track.pointAt(d);
   const pit=track.inZone(d,track.PIT_ENTRY,track.PIT_EXIT);
   land.reserve(p.x,p.z,pit?62:british?74:spa?43:24);
  }
  const step=spa?10.8:british?13.4:10.6;
  const min=bounds.min,max=bounds.max;
  for(let i=Math.floor(min.x/step);i<max.x/step;i++)for(let j=Math.floor(min.y/step);j<max.y/step;j++){
   const x=(i+hash(i,j)*1.1)*step,z=(j+hash(i+369,j-43)*1.1)*step;
   const cover=.58*noise(x,z,181)+.29*noise(x,z,69)+.13*noise(x,z,28);
   const chance=hash(i-511,j+33),age=hash(j*2,i+273),variety=hash(i*31,j*7);
   const mask=british?.59:spa?.322:.382;
   if(cover<mask+chance*(british?.085:.15)||!land.clear(x,z,6))continue;
   const species=spa?(variety>.83?oak:spruce):british?(variety>.82?poplar:oak):variety>.61?pine:variety<.17?poplar:oak;
   const height=(spa?14+13*age:british?7+9*age:13+13*age)*(.77+.43*cover);
   const ratio=species===spruce?.52:species===poplar?.33:species===pine?.98:.88;
   plant(x,z,height,height*ratio*(.81+.31*hash(i+20,j+119)),species);
  }
  if(british){
   // The hedgelines sit at the margins of the airfield. Vary the height
   // and leave gateways so the field boundary doesn't read as a green wall.
   const hedges=[
    [-540,710,-226,532],[-226,532,-101,672],[-594,822,-766,493],
    [-591,282,-786,34],[-129,-185,268,-214],[534,-127,664,169],
    [478,275,664,169],[748,374,877,689],[675,722,764,939],
    [566,1215,201,1578],[201,1578,306,1801],[11,1788,-179,1890],
    [-118,1992,-412,1762],[-519,1629,-683,1450],[-694,1241,-914,1029],
    [-320,955,-101,1092],[-294,1221,-136,1417],[57,191,155,293],
   ];
   for(const [x0,z0,x1,z1] of hedges){
    const count=Math.ceil(Math.hypot(x1-x0,z1-z0)/3.5);
    for(let i=0;i<=count;i++){
     const j=i/count,seed=hash(x0,i),width=hash(z0,i);
     const x=T.MathUtils.lerp(x0,x1,j)+seed*1.8,z=T.MathUtils.lerp(z0,z1,j)+Math.cos(i*.16)*2.4;
     if(!land.clear(x,z,3.6)||i%31===17||i%31===18)continue;
     const h=seed>.943?8.5+width*4:2.76+width*1.56;
     plant(x,z,h,h>7?h*.91:6.37,oak);
    }
   }
  }
  // Break up long open verges with unbroken belts of trees. For the English
  // fields leave the sight line down the Hangar and Wellington straights open.
  if(!british)for(const side of [-1,1]){
   for(let d=180;d<track.LENGTH-430;d+=8.5){
    if(Math.cos(d*.017+side*.9)+.47*Math.sin(d*.038)<-.63)continue;
    const n=Math.round(d),rand=hash(n,side);
    const p=track.pointAt(d,side*((spa?55:35)+rand*15));
    if(!land.clear(p.x,p.z,4))continue;
    const h=(spa?17:14)+hash(n,19)*9;
    const species=spa?spruce:Math.sin(d*.009)>.34?poplar:rand>.47?oak:pine;
    plant(p.x,p.z,h,h*(species===spruce?.55:species===poplar?.32:.84),species);
   }
  }
 }
 function finish(root:T.Group,animation:{value:number},water:{value:number},shade:(tree:Tree)=>void){
  const packed=new Float32Array(count*8);
  let i=0;
  const box=new T.Box3(),point=new T.Vector3(),tiles=Array.from(cells.values());
  for(const tile of tiles){
   box.makeEmpty();tile.offset=i;
   for(const tree of tile.trees){
    const {x,y,z,h,w,species,angle,tone}=tree;
    shade(tree);
    box.expandByPoint(point.set(x,y,z));box.expandByPoint(point.set(x,y+h,z));
    packed[i++]=x;packed[i++]=y;packed[i++]=z;packed[i++]=h;
    packed[i++]=w;packed[i++]=species;packed[i++]=angle;packed[i++]=tone;
   }
   box.getBoundingSphere(tile.bounds);tile.bounds.radius+=20;
   tile.trees.length=0;
  }
  const {geometry,compactStart}=crownGeometry();
  const update=vegetationTiles(geometry,tiles,packed,['stand','variety']);
  const material=treeMaterial(track,animation,water);
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;mesh.name='Bloodshot woodland';mesh.renderOrder=2;
  root.add(mesh);
  return (camera:T.PerspectiveCamera,compact:boolean)=>{
   // Only downward-looking cameras can see the detailed crown. At track
   // height draw the two vertical profiles, even in a dense Ardennes valley.
   const pitch=camera.matrixWorld.elements[9];
   if(pitch<=.25)geometry.setDrawRange(0,12);
   else if(compact)geometry.setDrawRange(compactStart,Infinity);
   else geometry.setDrawRange(0,compactStart);
   update(camera,compact?1010:spa?1710:1490);
  };
 }
 return {replaceSpruce,seed,finish};
}

// Two perpendicular, stable profiles and a pitched crown. A third overhead
// exposure fills the volume on steep camera angles without turning the tree
// as the car passes it. Only the useful width of the exposure is rasterised.
function crownGeometry(){
 const shape=new T.InstancedBufferGeometry();
 const pos:number[]=[],uv:number[]=[],view:number[]=[],indices:number[]=[];
 for(let side=0;side<2;side++){
  const base=pos.length/3;
  for(const [x,y] of [[-1,0],[1,0],[1,1],[-1,1]]){
   pos.push(side===0?x*.5:0,y,side===0?0:-x*.5);
   uv.push(x*.5,y);view.push(side);
  }
  indices.push(base,base+1,base+2,base,base+2,base+3);
 }
 // The depth grid is shared by every tree in a stand. One channel per
 // species lets all four canopies stay in the same instanced draw.
 const {divisions,heights}=crowns,stride=divisions+1;
 const relief=new Float32Array((8+heights.length)*4);
 for(let j=0;j<=divisions;j++)for(let i=0;i<=divisions;i++){
  const a=pos.length/3,x=i/divisions-.5,z=j/divisions-.5;
  const h=heights[j*stride+i];
  for(let s=0;s<4;s++)relief[4*a+s]=h[s]*.001;
  pos.push(x,0,z);uv.push(x,z+.5);view.push(2);
  if(i&&j)indices.push(a-stride-1,a-stride,a,a-stride-1,a,a-1);
 }
 // The smaller event displays resolve one sample in two. Share the
 // profile vertices and the full depth field with the high-resolution view.
 const compactStart=indices.length;
 indices.push(...indices.slice(0,12));
 for(let j=0;j<divisions;j+=2)for(let i=0;i<divisions;i+=2){
  const a=8+j*stride+i,b=a+Math.min(2,divisions-i),row=stride*Math.min(2,divisions-j);
  indices.push(a,b,b+row,a,b+row,a+row);
 }
 shape.setAttribute('relief',new T.BufferAttribute(relief,4));
 shape.setIndex(indices);shape.setAttribute('position',new T.Float32BufferAttribute(pos,3));
 shape.setAttribute('uv',new T.Float32BufferAttribute(uv,2));shape.setAttribute('viewIndex',new T.Float32BufferAttribute(view,1));
 return {geometry:shape,compactStart};
}

function treeMaterial(track:Track,animation:{value:number},water:{value:number}){
 const atlas=new T.TextureLoader().load(forestURL);
 atlas.name='Woodland projections';atlas.flipY=false;atlas.colorSpace=T.SRGBColorSpace;atlas.anisotropy=2;
 const sun=new T.Vector3(...climateFor(track.id).sun).normalize();
 return new T.ShaderMaterial({
  uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),atlas:{value:atlas},clock:animation,water,sun:{value:sun}},
  fog:true,side:T.DoubleSide,alphaToCoverage:true,
  vertexShader:`
   #include <common>
   #include <fog_pars_vertex>
   attribute vec4 stand,variety,relief;
   attribute float viewIndex;
   uniform float clock;
   uniform vec3 sun;
   varying vec2 atlasUV;
   varying vec4 profile;
   varying vec3 irradiance;
   varying float rangeFade;
   void main(){
    float type=variety.y;
    const vec4 spans=vec4(${crowns.cut.join(',')});
    float cut=spans[int(type)];
    float height=stand.w;
    vec3 local=position;
    vec2 tileUV=vec2(.5+uv.x*cut,.922-.911*uv.y);
    float overhead=smoothstep(.28,.66,normalize(cameraPosition-stand.xyz).y)*smoothstep(.25,.37,viewMatrix[1][2]);
    profile=vec4(0.);
    if(viewIndex>1.5){
     tileUV.y=.5+(uv.y-.5)*cut;
     local.y=relief[int(type)];
     // Keep the two side exposures registered to this canopy vertex.
     profile=vec4((type+.5+position.x*cut)*.25,(type+.5-position.z*cut)*.25,
      (.922-.824*local.y)/3.,1.);
     local.xz*=overhead*1.12;
    }else{
     local.y*=1.106-.21*overhead;
     local.xz*=1.-.18*overhead;
    }
    float a=variety.z;
    mat2 rotation=mat2(cos(a),sin(a),-sin(a),cos(a));
    vec2 offset=rotation*local.xz;
    vec3 world=stand.xyz+vec3(offset.x*variety.x,local.y*height,offset.y*variety.x);
    float sway=sin(clock*1.34+world.z*.26)+.55*sin(clock*.72+world.x*.56);
    world.x+=local.y*local.y*.055*sway;
    atlasUV=(vec2(type,viewIndex)+tileUV)/vec2(4.,3.);
    float crown=clamp(.48+dot(sun.xz,offset)*1.12+(local.y-.57)*.67,0.,1.);
    float warm=sin(a*6.+stand.y*.1);
    irradiance=mix(vec3(.68,.73,.85),vec3(1.38,1.32,1.12),crown)*variety.w;
    irradiance*=vec3(1.+warm*.17,1.+warm*.055,1.-warm*.19);
    vec4 mvPosition=viewMatrix*vec4(world,1.);
    gl_Position=projectionMatrix*mvPosition;
    rangeFade=smoothstep(370.,1070.,-mvPosition.z);
    #include <fog_vertex>
   }`,
  fragmentShader:`
   #include <common>
   #include <fog_pars_fragment>
   uniform sampler2D atlas;
   uniform float water;
   varying vec2 atlasUV;
   varying vec4 profile;
   varying vec3 irradiance;
   varying float rangeFade;
   void main(){
    vec4 pixel=texture2D(atlas,atlasUV,-.28);
    float coverage=smoothstep(.225-.09*rangeFade,.58-.20*rangeFade,pixel.a);
    if(profile.w>.5){
     // Near grazing incidence the overhead texels stretch down a branch.
     // Recover the vertical structure from the matching side projections.
     vec3 p=vec3(atlasUV.x,profile.z,atlasUV.y);
     vec3 n=abs(normalize(cross(dFdx(p),dFdy(p))+vec3(0.,1.e-12,0.)));
     vec4 front=texture2D(atlas,profile.xz,-.24);
     vec4 side=texture2D(atlas,vec2(profile.y,profile.z+1./3.),-.24);
     vec4 branch=mix(front,side,n.x/max(.001,n.x+n.z));
     float slope=1.-smoothstep(.12,.87,n.y);
     pixel.rgb=mix(pixel.rgb,branch.rgb,.83*slope*smoothstep(.31,.86,branch.a));
    }
    if(coverage<.18)discard;
    vec3 radiance=pixel.rgb*irradiance*(1.-.43*water);
    radiance=mix(radiance,vec3(dot(radiance,vec3(.21,.70,.09))),.135);
    gl_FragColor=vec4(radiance,coverage);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
   }`
 });
}
