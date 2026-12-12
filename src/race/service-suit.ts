import {unbranded,teamName} from './branding';
import * as T from 'three';
import {constructors} from './grid';
import type {Constructor} from './pit-service';

type Limb='Arm'|'Leg';
// A-pose stations match the welded Blender source in build_service_suit.py.
export function suitFabric(source:T.MeshStandardMaterial,team:Constructor){
 const ferrari=team==='Ferrari',mercedes=team==='Mercedes',label=document.createElement('canvas');label.width=512;label.height=512;
 const sponsors:Record<Constructor,string>={Ferrari:'Shell',Mercedes:'PETRONAS',McLaren:'OKX','Red Bull Racing':'ORACLE','Racing Bulls':'VISA',Alpine:'BWT',Haas:'TOYOTA',Audi:'Revolut',Williams:'BARCLAYS','Aston Martin':'aramco',Cadillac:'TWG'};
 const ctx=label.getContext('2d')!;ctx.textAlign='center';
 ctx.fillStyle='#162025';ctx.fillRect(4,3,504,218);
 ctx.fillStyle=constructors[team][1];ctx.fillRect(4,4,504,13);
 ctx.fillStyle='#fffaf1';ctx.font='italic bold 91px Arial';ctx.fillText(unbranded?'PIT CREW':sponsors[team],256,123,484);
 ctx.font='bold 48px Arial';ctx.fillText(teamName(team).toUpperCase(),256,191,478);
 ctx.fillStyle='#131d21';ctx.fillRect(0,256,512,64);ctx.fillStyle='#c8c8bf';ctx.fillRect(210,270,92,36);
 ctx.fillStyle=constructors[team][1];ctx.fillRect(0,336,512,19);ctx.fillRect(0,365,512,8);
 ctx.fillStyle='#ededda';ctx.fillRect(0,400,220,110);ctx.fillStyle='#1b2b38';
 ctx.font='italic bold 53px Arial';ctx.fillText(unbranded?'CREW':'FIA',110,465);ctx.font='bold 19px Arial';ctx.fillText(unbranded?'SERVICE':'8856-2018',110,491);
 const patch=new T.CanvasTexture(label);patch.colorSpace=T.SRGBColorSpace;patch.anisotropy=4;
 const fabric=source.clone();fabric.addEventListener('dispose',()=>patch.dispose());fabric.color.set(ferrari?'#bc392f':mercedes?'#313a3d':constructors[team][0]);fabric.roughness=.95;
 fabric.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec3 restCloth;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nrestCloth=position;');
  shader.uniforms.seamColor={value:new T.Color(constructors[team][1])};shader.uniforms.teamPatch={value:patch};
  shader.fragmentShader='uniform vec3 seamColor;uniform sampler2D teamPatch;varying vec3 restCloth;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
   #include <map_fragment>
   bool sleeve=abs(restCloth.x)>.217;
   bool chest=restCloth.z>0.;
   float torsoArc=atan(restCloth.x,abs(restCloth.z));
   // Stretch fabric follows the side seams in bind space, so the inserts
   // and articulated knee panels follow the cloth through a crouch.
   float station=restCloth.y;
   float sideCut=abs(torsoArc)-1.03+.16*sin(16.*station);
   float flank=smoothstep(.12,.18,station)*(1.-smoothstep(.33,.41,station));
   float insert=smoothstep(-.012,.009,sideCut)*flank;
   float knee=abs(station+.426+.18*restCloth.z)-.096+.24*abs(abs(restCloth.x)-.104);
   float pad=1.-smoothstep(-.006,.004,knee);
   float elbow=1.-smoothstep(.052,.062,abs(station-.18+.27*restCloth.z));
   float cuff=1.-smoothstep(.034,.045,station);
   float panel=sleeve?max(cuff,elbow):max(insert,pad);
   vec3 ballistic=vec3(.017,.020,.024)+.085*diffuseColor.rgb;
   float ribs=.92+.08*cos(station*540.)*(1.-smoothstep(.002,.008,fwidth(station)));
   diffuseColor.rgb=mix(diffuseColor.rgb,ballistic*ribs,panel);
   if(!sleeve){
    float edgeLine=min(abs(knee-.009),abs(sideCut+.046)*.13+1.-flank);
    diffuseColor.rgb=mix(diffuseColor.rgb,seamColor,.52*(1.-smoothstep(.001,.004+fwidth(station),edgeLine)));
    diffuseColor.rgb*=.59+.41*smoothstep(.0,.065,abs(station-.12));
    diffuseColor.rgb*=1.-.43*smoothstep(.40,.48,station);
   }
   vec2 labelUV=vec2(.5+(chest?1.:-1.)*torsoArc/1.53,(restCloth.y-.279)/(chest?.098:.119));
   if(sleeve){
    // Around the outward normal, screen-right is -Z on the right arm and +Z on the left.
    float armOut=dot(vec2(abs(restCloth.x)-.166,restCloth.y-.425),vec2(.73,.68));
    float armDepth=restCloth.z-(.425-restCloth.y)*.11;
    float arc=atan(-sign(restCloth.x)*armDepth,armOut);
    labelUV=vec2(.5+arc/1.76,(restCloth.y-.266)/.084);
   }
   if(all(greaterThan(labelUV,vec2(0.))) && all(lessThan(labelUV,vec2(1.)))){
    vec4 ink=texture2D(teamPatch,vec2(labelUV.x,1.-(1.-labelUV.y)*.44));diffuseColor.rgb=mix(diffuseColor.rgb,ink.rgb,ink.a);
   }
   vec2 trimUV=vec2(-1.);
   if(restCloth.y>.106&&restCloth.y<.14&&abs(restCloth.x)<.185)trimUV=vec2(.5+torsoArc*.32,.375+(restCloth.y-.106)*3.66);
   if((sleeve&&restCloth.y>.217&&restCloth.y<.24)||(!sleeve&&restCloth.y<-.09&&abs(restCloth.x)>.17))
    trimUV=vec2(.5,.264+.08*fract(sleeve?(restCloth.y-.217)/.023:abs(restCloth.x)*31.));
   if(restCloth.z>.057&&abs(restCloth.x)<.046&&restCloth.y>.478&&restCloth.y<.518)
    trimUV=vec2((restCloth.x+.046)*4.6,(restCloth.y-.478)*5.3);
   if(trimUV.x>=0.){vec4 trim=texture2D(teamPatch,trimUV);diffuseColor.rgb=mix(diffuseColor.rgb,trim.rgb,trim.a);}
   vec2 quilting=vec2(restCloth.y+restCloth.x*.56,restCloth.y-restCloth.x*.56)*21.;
   vec2 edge=abs(fract(quilting)-.5);
   float span=max(fwidth(quilting.x),fwidth(quilting.y));
   float quilt=(1.-smoothstep(.012,.042+span,min(edge.x,edge.y)))*(1.-smoothstep(.18,.68,span));
   float frontPanel=smoothstep(.045,.095,restCloth.z)*smoothstep(.13,.16,restCloth.y)*(1.-smoothstep(.42,.46,restCloth.y));
   float zipWidth=abs(restCloth.x+.027);
   float zipPixel=fwidth(restCloth.x);
   float placket=frontPanel*(1.-smoothstep(.004,.008+zipPixel,zipWidth))*(1.-smoothstep(.006,.025,zipPixel));
   diffuseColor.rgb*=1.-.19*quilt-.46*placket;
   diffuseColor.rgb*=.79+.21*smoothstep(-.86,-.34,restCloth.y);
   float seam=restCloth.y-.421+.32*abs(restCloth.x);
   if(abs(restCloth.x)<.238 && abs(seam)<.006)diffuseColor.rgb=mix(diffuseColor.rgb,seamColor,.81);
   vec2 thread=vec2(dot(restCloth,vec3(443.,151.,77.)),dot(restCloth,vec3(-111.,457.,87.)));
   float weave=sin(thread.x*6.283)*sin(thread.y*6.283);
   diffuseColor.rgb*=1.+.035*weave*(1.-smoothstep(.2,.7,max(fwidth(thread.x),fwidth(thread.y))));
  `).replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
   float joint=sleeve?abs(restCloth.y-.20):abs(restCloth.y+.425);
   float fold=exp(-joint*joint/.005)*sin(89.*restCloth.y+8.*restCloth.z+4.*sin(18.*restCloth.x));
   float waist=exp(-180.*pow(abs(restCloth.y-.075),2.))*sin(104.*restCloth.y+3.*sin(restCloth.x*26.+restCloth.z*14.));
   float nap=.0038*fold+.0028*waist+.0016*placket+.00030*weave*(1.-smoothstep(.18,.6,max(fwidth(thread.x),fwidth(thread.y))))-.00070*quilt;
   vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
   vec3 tx=cross(dy,normal),ty=cross(normal,dx);
   float det=dot(tx,dx);
   normal=normalize(max(abs(det),1e-9)*normal-sign(det)*(dFdx(nap)*tx+dFdy(nap)*ty));
  `).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
   roughnessFactor-=.09*exp(-pow(abs(sleeve?restCloth.y-.20:restCloth.y+.425)*14.,2.));`);
 };fabric.customProgramCacheKey=()=>'constructor-service-patch';return {fabric,patch};
}
export function serviceSuit(source:T.SkinnedMesh,material:T.Material,size:number,skipHiddenMatrices=false){
 const scale=new T.Vector3(size,size,size);
 const bones=source.skeleton.bones.map(b=>{const copy=new T.Bone();copy.name=b.name;copy.matrixAutoUpdate=false;return copy;});
 const parts=new Map(bones.map(b=>[b.name,b]));
 const mesh=new T.SkinnedMesh(source.geometry,material);mesh.morphTargetDictionary={...source.morphTargetDictionary};mesh.add(...bones);
 mesh.bind(new T.Skeleton(bones,bones.map(()=>new T.Matrix4())),new T.Matrix4());
 if(skipHiddenMatrices){
  const propagate=mesh.updateMatrixWorld;
  mesh.updateMatrixWorld=function(force){if(this.visible)propagate.call(this,force);};
 }
 mesh.frustumCulled=false;mesh.castShadow=true;mesh.receiveShadow=true;
 const rest=new Map<string,{anchor:T.Vector3;axis:T.Vector3}>();
 for(const side of [-1,1])for(const limb of ['Arm','Leg'] as const){
  const arm=limb==='Arm',tag=side<0?'L':'R';
  const anchor=new T.Vector3(side*(arm?.166:.097),arm?.425:0,0);
  const axis=arm?new T.Vector3(side*.68,-.725,.08):new T.Vector3(side*.16,-.987,.02);
  axis.normalize();rest.set(limb+tag,{anchor,axis});rest.set((arm?'Fore':'Shin')+tag,{anchor:anchor.clone().addScaledVector(axis,arm?.31:.43),axis});
 }
 const point=new T.Vector3(),neutral=new T.Vector3(),swing=new T.Quaternion(),body=new T.Quaternion();
 function poseBone(name:string,base:T.Vector3,direction:T.Vector3){
  const {anchor,axis}=rest.get(name)!;
  neutral.copy(axis).applyQuaternion(body);swing.setFromUnitVectors(neutral,direction).multiply(body);
  point.copy(anchor).multiplyScalar(size).applyQuaternion(swing).negate().add(base);
  parts.get(name)!.matrix.compose(point,swing,scale);
 }
 return {mesh,size,scale,core(hips:T.Vector3,pelvis:T.Quaternion,chest:T.Vector3,q:T.Quaternion,neck:T.Vector3,head:T.Quaternion){
   body.copy(q);parts.get('Core')!.matrix.compose(hips,pelvis,scale);
   parts.get('Chest')!.matrix.compose(chest,q,scale);
   point.set(0,-.49*size,0).applyQuaternion(head).add(neck);parts.get('Neck')!.matrix.compose(point,head,scale);
  },
  limb(name:Limb,side:number,base:T.Vector3,joint:T.Vector3,upper:T.Vector3,lower:T.Vector3,bend:number){
   const tag=side<0?'L':'R';poseBone(name+tag,base,upper);poseBone((name==='Arm'?'Fore':'Shin')+tag,joint,lower);
   const morph=mesh.morphTargetDictionary!['Flex'+name+tag];mesh.morphTargetInfluences![morph]=T.MathUtils.smoothstep(bend,name==='Leg'?.29:.39,name==='Leg'?1.85:1.70);
  }};
}

/** A bay shares one pose texture for the full suit, its shadow and the distant suit. */
export function batchedServiceSuits(geometry:T.BufferGeometry,actors:ReturnType<typeof serviceSuit>[],fabric:T.MeshStandardMaterial){
 const boneCount=actors[0].mesh.skeleton.bones.length;
 const matrices=new Float32Array(actors.length*boneCount*16);
 const poses=new T.DataTexture(matrices,boneCount*4,actors.length,T.RGBAFormat,T.FloatType);
 const full=actors[0].mesh.geometry;
 const material=new T.MeshStandardMaterial({color:fabric.color,roughness:.95,vertexColors:geometry.hasAttribute('color')});
 const skin:T.Material['onBeforeCompile']=shader=>{
  shader.uniforms.servicePoses={value:poses};
  shader.vertexShader=shader.vertexShader
   .replace('#include <skinning_pars_vertex>',`
    uniform highp sampler2D servicePoses;
    attribute vec4 skinIndex;
    attribute vec4 skinWeight;
    mat4 serviceBone(float bone){
     int x=int(bone)*4;
     return mat4(texelFetch(servicePoses,ivec2(x,gl_InstanceID),0),
      texelFetch(servicePoses,ivec2(x+1,gl_InstanceID),0),
      texelFetch(servicePoses,ivec2(x+2,gl_InstanceID),0),
      texelFetch(servicePoses,ivec2(x+3,gl_InstanceID),0));
    }`)
   .replace('#include <skinbase_vertex>',`
    mat4 serviceSkin=skinWeight.x*serviceBone(skinIndex.x);
    if(skinWeight.y>0.)serviceSkin+=skinWeight.y*serviceBone(skinIndex.y);
    if(skinWeight.z>0.)serviceSkin+=skinWeight.z*serviceBone(skinIndex.z);
    if(skinWeight.w>0.)serviceSkin+=skinWeight.w*serviceBone(skinIndex.w);`)
   .replace('#include <skinnormal_vertex>','objectNormal=mat3(serviceSkin)*objectNormal;')
   .replace('#include <skinning_vertex>','transformed=(serviceSkin*vec4(transformed,1.)).xyz;');
 };
 material.onBeforeCompile=skin;
 material.customProgramCacheKey=()=>'distant-service-skin';
 const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
 depth.onBeforeCompile=skin;depth.customProgramCacheKey=()=>'service-depth-skin';
 function colouredSuit(source:T.MeshStandardMaterial){
  const result=source.clone();
  result.onBeforeCompile=(shader,renderer)=>{source.onBeforeCompile(shader,renderer);skin(shader,renderer);};
  result.customProgramCacheKey=()=>'instanced-constructor-service-patch';
  return result;
 }
 let close=colouredSuit(fabric);
 // Pooled crews rotate between constructors. Keep the compiled material and
 // its patch binding alive until the bay is disposed.
 const teamMaterials=new Map([[fabric,close]]);
 material.addEventListener('dispose',()=>poses.dispose());
 const mesh=new T.InstancedMesh(geometry,material,actors.length);
 mesh.customDepthMaterial=depth;mesh.frustumCulled=false;mesh.receiveShadow=true;
 // Allocate the complete morph texture before compacting visible actors.
 for(const [index,actor] of actors.entries())mesh.setMorphAt(index,actor.mesh);
 poses.needsUpdate=true;mesh.morphTexture!.needsUpdate=true;
 mesh.count=0;mesh.visible=false;
 return {mesh,active:false,setFabric(source:T.MeshStandardMaterial){
  if(source===fabric)return;
  let next=teamMaterials.get(source);
  if(!next){next=colouredSuit(source);teamMaterials.set(source,next);}
  close=next;material.color.copy(source.color);fabric=source;
 },reset(distant:boolean){
  this.active=distant;mesh.count=0;mesh.visible=false;mesh.castShadow=!distant;
  mesh.name=distant?'Distant pit suits':'Service suits';
  mesh.geometry=distant?geometry:full;mesh.material=distant?material:close;
 },dispose(){for(const kit of teamMaterials.values())kit.dispose();material.dispose();depth.dispose();},add(actor:ReturnType<typeof serviceSuit>){
  const index=mesh.count++;
  let offset=index*boneCount*16;
  // Service suits bind flat bones, with identity inverse binds, under each box.
  for(const bone of actor.mesh.skeleton.bones){matrices.set(bone.matrix.elements,offset);offset+=16;}
  mesh.setMorphAt(index,actor.mesh);
 },finish(){
  if(!mesh.count)return;
  mesh.visible=true;poses.needsUpdate=true;mesh.morphTexture!.needsUpdate=true;
 }};
}
