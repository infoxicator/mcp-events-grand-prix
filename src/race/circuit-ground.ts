import * as T from 'three';
import type {CircuitId} from './track';

// All parts of the turf share a world-space projection. There is no UV seam
// between the narrow, cambered verge and the large triangulated infield.
// The verge UVs also encode lateral metres and distance to the guard rail.
export function circuitTurf(m:T.MeshStandardMaterial,id:CircuitId,turf:T.Texture,litter:T.Texture|null){
 const british=id==='silverstone',alpine=id==='spa-francorchamps';
 m.map=turf;
 m.color.set(british?'#639848':alpine?'#63994d':'#80934a');
 m.roughness=.94;m.envMapIntensity=.64;
 m.onBeforeCompile=shader=>{
  const vars='varying vec2 ground, vergeMetres;\n';
  shader.vertexShader=vars+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
   ground=(modelMatrix*vec4(transformed,1.)).xz;
   vergeMetres=vec2(uv.x-512.,1.-uv.y);
   vMapUv=ground/2.51;`);
  if(litter)shader.uniforms.litterMap={value:litter};
  shader.fragmentShader=vars+(litter?'uniform sampler2D litterMap;\n':'')+shader.fragmentShader
   .replace('#include <color_fragment>',`#include <color_fragment>
    // Use other scales and orientations of the scan for the larger patches
    // of lighter seed and compacted grass. Avoid periodic rows of identical tufts.
    vec2 field=mat2(.891,.454,-.454,.891)*ground;
    vec3 sward=texture2D(map,field*.0327,-.36).rgb;
    vec3 cover=texture2D(map,ground*.00547+vec2(.43,.17)).rgb;
    float broad=sin(.029*ground.x+.016*ground.y)*cos(.043*ground.y-.014*ground.x);
    float bed=clamp((sward.g-.115)*8.2+(cover.g-.119)*5.6,-.37,.39);
    float straw=smoothstep(.018,.083,cover.r-cover.g+bed*.04-broad*.016);
    float trim=1.-smoothstep(18.,34.,abs(vergeMetres.x));
    float offset=abs(vergeMetres.x);
    float width=abs(offset-vergeMetres.y);
    float tramline=1.-smoothstep(.09,.49,abs(width-3.74+.16*broad)-.34*bed);
    float wear=(1.-smoothstep(.12,1.18,offset-6.11+.15*broad))+.35*tramline;
    // Slightly lighter/darker passes of a mower follow the circuit on the
    // shoulder and the field direction further out. Fade before aliasing.
    float pass=mix(.38*field.x+.35*sin(field.y*.015),offset*1.21,trim);
    float mow=smoothstep(-.34,.34,cos(pass))-.5;
    mow*=1.-smoothstep(.32,2.5,fwidth(pass));
    diffuseColor.rgb*=mix(vec3(.74,1.01,1.12),vec3(1.52,1.12,.86),straw);
    diffuseColor.rgb*=1.+bed*.71+mow*mix(.093,.21,trim)+broad*.089;
    diffuseColor.rgb*=mix(vec3(1.),vec3(1.46,.93,.72),wear);
    // A strip of compressed, sun-bleached ground sits at the fence foot.
    float rail=(1.-smoothstep(.01,1.73,width+.51*bed))*trim;
    diffuseColor.rgb*=1.-.32*rail;
    ${british?`
     vec2 pasture=field+vec2(17.*sin(.005*field.y),16.*sin(.008*field.x));
     vec2 parcel=pasture/vec2(151.,107.),border=abs(fract(parcel+.5)-.5)*vec2(151.,107.);
     vec2 cell=floor(parcel+.5);
     float crop=fract(sin(dot(cell,vec2(75.42,39.47)))*2744.12);
     float distanceToRidge=min(border.x,border.y);
     float parcelFade=smoothstep(.0,4.,distanceToRidge)*(1.-trim);
     diffuseColor.rgb*=mix(vec3(1.),mix(vec3(.67,.79,.86),vec3(1.8,1.24,.83),crop),parcelFade);
     diffuseColor.rgb*=1.-.19*(1.-smoothstep(.45,2.6,distanceToRidge))*(1.-trim);
    `:''}
    // Survey-aligned service paths. Feather their edges into the surrounding
    // grass, with gravel worn lighter along the centre.
    vec2 route=texture2D(landOcclusion,landUV).ba;
    vec2 margin=min(landUV,1.-landUV);
    float inside=smoothstep(.0,.01,min(margin.x,margin.y));
    route*=inside*mix(1.,smoothstep(.0,2.,offset-vergeMetres.y),trim);
    vec3 sealed=vec3(.054,.056,.059)*(1.+.41*bed+.08*broad);
    vec3 sand=vec3(.147,.123,.084)*(1.+.62*bed+.15*broad);
    diffuseColor.rgb=mix(diffuseColor.rgb,sand,smoothstep(.06,1.,route.y+.11*bed)*.91);
    diffuseColor.rgb=mix(diffuseColor.rgb,sealed,smoothstep(.06,.93,route.x+.065*bed));
    ${litter?`
     vec2 woodlandCover=texture2D(canopyLight,canopyUV).rg;
     float shade=max(1.-woodlandCover.r,1.-woodlandCover.g);
     float woodland=smoothstep(17.,34.,offset)*smoothstep(.045,.59,shade+.12*broad);
     vec3 loam=texture2D(litterMap,ground*.42).rgb;
     diffuseColor.rgb=mix(diffuseColor.rgb,loam*vec3(.12,.15,.14)*(1.+.32*broad),woodland);
    `:''}`)
   .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
    // Filter the microrelief of the scanned ground as the view becomes
    // grazing. Use the mapped sward as a bump source, in metres.
    float relief=diffuseColor.g*.16*(1.-smoothstep(7.,31.,vViewPosition.z));
    vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
    vec3 du=cross(dy,normal),dv=cross(normal,dx);
    float area=dot(du,dx);
    normal=normalize(max(abs(area),1.e-8)*normal-sign(area)*(du*dFdx(relief)+dv*dFdy(relief)));`);
 };
 m.customProgramCacheKey=()=>'turf-'+id;
}

export function gravelBed(m:T.MeshStandardMaterial){
 m.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec2 ground;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
   ground=(modelMatrix*vec4(transformed,1.)).xz;`);
  shader.fragmentShader='varying vec2 ground;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float broad=sin(ground.x*.034+ground.y*.013)*sin(ground.y*.047-ground.x*.019);
   float wave=19.*sin(ground.y*.026);
   float sweep=dot(ground,vec2(.79,-.61))+.016*wave*wave;
   float tracks=abs(fract(sweep/19.+.05*broad)-.5)*19.;
   float rut=(1.-smoothstep(.11,.42,abs(tracks-.81)))*smoothstep(-.35,.7,broad);
   float moisture=.55*sin(ground.x*.16+ground.y*.07+.81*sin(ground.y*.11))
     +.45*cos(ground.y*.23-ground.x*.06);
   diffuseColor.rgb*=1.+.095*moisture+.045*broad-.13*rut;`);
 };
 m.customProgramCacheKey=()=>'landscape-'+m.name;
}
