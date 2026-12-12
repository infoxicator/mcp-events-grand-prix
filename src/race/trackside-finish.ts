import * as T from 'three';

// The exported mould repeats the full UV tile on every bevel. Recover one
// continuous height for the face, including across survey tile boundaries.
// Each end of a 1.92 m module spans 0.85 m from the foot to the back lip.
export function unwrapImpactFaces(root:T.Object3D){
 const ends=new Map<number,T.Vector3[]>();
 const faces:{uv:T.BufferAttribute|T.InterleavedBufferAttribute;points:T.Vector3[]}[]=[];
 const key=(x:number,z:number)=>Math.floor(x)*65536+Math.floor(z);
 root.traverse(o=>{
  if(!(o instanceof T.Mesh)||!/^Impact(Red|Ivory)$/.test(o.material.name))return;
  const {position,uv}=o.geometry.attributes;
  if(!uv)return;
  const points:T.Vector3[]=[];
  for(let i=0;i<position.count;i++){
   const p=new T.Vector3().fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);
   const cell=key(p.x,p.z);
   let group=ends.get(cell);
   if(!group){group=[];ends.set(cell,group);}
   group.push(p);points.push(p);
  }
  faces.push({uv,points});
 });
 const plates:T.Matrix4[]=[];
 for(const {uv,points} of faces)points.forEach((p,i)=>{
  let foot=p.y;
  let back:T.Vector3|undefined;
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
   const group=ends.get(key(p.x+dx,p.z+dz));
   if(!group)continue;
   for(const q of group){
    const dist=(p.x-q.x)**2+(p.z-q.z)**2;
    if(q.y<foot&&dist<.9**2)foot=q.y;
    // Only the base-to-back diagonal spans both the complete height and
    // the 73 cm depth. Adjacent modules can be in separate survey tiles.
    if(Math.abs(q.y-p.y-.96)<.01&&dist>.68**2&&dist<.78**2)back=q;
   }
  }
  uv.setY(i,Math.min(.96,p.y-foot));
  if(back&&p.y-foot<.01){
   const yaw=Math.atan2(back.x-p.x,back.z-p.z);
   plates.push(new T.Matrix4().makeRotationY(yaw).setPosition((p.x+back.x)/2,p.y+.48,(p.z+back.z)/2));
  }
 });
 if(!plates.length)return;
 const fill=new T.InstancedMesh(new T.BoxGeometry(.044,.94,.68),new T.MeshBasicMaterial({color:'#25262a'}),plates.length);
 fill.name='Recessed impact joints';
 plates.forEach((matrix,i)=>fill.setMatrixAt(i,matrix));
 return fill;
}

export function impactFinish(m:T.MeshStandardMaterial,grain:T.Texture,water:{value:number}){
 m.roughness=.72;m.envMapIntensity=.68;
 m.onBeforeCompile=shader=>{
  shader.uniforms.shellGrain={value:grain};
  shader.uniforms.shellWater=water;
  shader.vertexShader='varying vec2 mould;\n'+shader.vertexShader.replace('#include <begin_vertex>',
   '#include <begin_vertex>\nmould=vec2(uv.x*1.92,uv.y);');
  shader.fragmentShader='varying vec2 mould;uniform sampler2D shellGrain;uniform float shellWater;\n'+shader.fragmentShader
   .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
    vec3 world=cameraPosition-vViewPosition*mat3(viewMatrix);
    float h=mould.y, endDist=.96-abs(mould.x-.96);
    vec2 footprint=max(fwidth(mould),vec2(.001));
    float resolve=1.-smoothstep(.016,.095,max(footprint.x,footprint.y));
    float along=dot(world.xz,vec2(.81,.63));
    vec3 grain=texture2D(shellGrain,mould*vec2(.72,1.3)).rgb;
    vec3 dirt=texture2D(shellGrain,vec2(along*.064,h*2.4)).rgb;
    float foot=1.-smoothstep(.04,.34,h+.13*(grain.r-.62));
    float joint=1.-smoothstep(.0,.042,endDist);
    float belt=1.-smoothstep(.064,.075+footprint.y,abs(h-.374));
    float weave=.5+.5*cos(1050.*h)*max(0.,1.-260.*footprint.y);
    float lip=1.-smoothstep(.002,.011+footprint.y,abs(h-.504));
    float recess=length(vec2(endDist-.134,abs(h-.51)-.187));
    float boss=1.-smoothstep(.023,.030+footprint.x,recess);
    float ring=1.-smoothstep(.002,.009+footprint.x,abs(recess-.034));
    float scrub=smoothstep(.36,.78,dirt.b+.21*grain.g)*(1.-smoothstep(.11,.43,abs(h-.49)));
    diffuseColor.rgb*=vec3(.88,.86,.82)*(.84+.24*grain.r)*(1.-.48*foot-.31*joint);
    diffuseColor.rgb*=1.-.52*scrub+resolve*(.18*lip-.64*boss+.18*ring);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.027,.029,.028)*(.84+.32*weave),.86*belt);
    diffuseColor.rgb*=1.-.21*shellWater;
    roughnessFactor=mix(.72-.14*scrub,.27+.08*grain.r,shellWater)+.08*belt;`);
 };
}

export function printedPanel(m:T.MeshStandardMaterial,water:{value:number}){
 const previous=m.onBeforeCompile,key=m.customProgramCacheKey(),rail=m.name==='BarrierPrint';
 m.onBeforeCompile=function(shader,renderer){
  previous.call(this,shader,renderer);
  shader.uniforms.panelWater=water;
  shader.fragmentShader='uniform float panelWater;\n'+shader.fragmentShader
   .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
    // The rail artwork is a four-row atlas. Overhead banners repeat horizontally.
    vec2 panel=vMapUv*vec2(1.,${rail?'4.':'1.'});
    vec2 size=vec2(${rail?'7.84,.75':'11.44,1.43'});
    vec2 dist=abs(fract(panel+.5)-.5)*size;
    vec2 aa=max(fwidth(panel)*size,vec2(.001));
    float close=1.-smoothstep(.02,.095,max(aa.x,aa.y));
    float rim=min(dist.x,dist.y);
    float folded=1.-smoothstep(.009,.022+aa.y,rim);
    float trim=1.-smoothstep(.001,.006+aa.y,abs(rim-.021));
    float stud=length(vec2((fract(panel.x*6.)-.5)*size.x/6.,dist.y-.048));
    float fixing=1.-smoothstep(.009,.017+aa.x,stud);
    float runoff=exp(-dist.y*12.)*(.55+.22*sin(panel.x*74.)+.18*sin(panel.x*211.));
    float shade=(1.-.26*runoff-.22*folded*close)*(1.-.13*panelWater);
    diffuseColor.rgb*=shade;
    totalEmissiveRadiance*=shade;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.31,.32,.31),close*max(.52*trim,fixing));
    roughnessFactor=mix(.61,.32,panelWater)-.16*fixing*close;`);
 };
 m.customProgramCacheKey=()=>key+'-printed-panel-'+m.name;
}
