import * as T from 'three';
import type {RenderRace} from './scene';

/** Nine Hawks share one airframe and a single continuous smoke mesh. Local +Z is forward. */
export function createRedArrows(scene:T.Scene){
 const vertices:number[]=[],colours:number[]=[];
 const crimson=new T.Color('#d62035'),cream=new T.Color('#fff3db'),cockpit=new T.Color('#213347');
 function triangle(a:number[],b:number[],c:number[],colour:T.Color){
  vertices.push(...a,...b,...c);
  for(let i=0;i<3;i++)colours.push(colour.r,colour.g,colour.b);
 }
 const profile=[[-6,.32,.26],[-3,.82,.74],[0,.88,.93],[2.5,.60,.67],[5.8,.02,.04]];
 for(let j=1;j<profile.length;j++)for(let i=0;i<10;i++){
  const ring=(k:number,theta:number)=>[profile[k][1]*Math.cos(theta),profile[k][2]*Math.sin(theta),profile[k][0]];
  const a=i*Math.PI/5,b=(i+1)*Math.PI/5;
  const colour=j===3&&i>0&&i<5?cockpit:i===7?cream:crimson;
  triangle(ring(j-1,a),ring(j,b),ring(j,a),colour);triangle(ring(j-1,a),ring(j-1,b),ring(j,b),colour);
 }
 for(const s of [-1,1]){
  triangle([s*.4,-.15,1.3],[s*5,-.05,-2.1],[s*4.85,-.04,-2.9],crimson);
  triangle([s*.4,-.15,1.3],[s*4.85,-.04,-2.9],[s*.4,-.2,-2.1],crimson);
  triangle([s*.55,-.24,.45],[s*4.5,-.12,-2.55],[s*.6,-.24,-.25],cream);
  triangle([0,.1,-3.5],[s*2.45,.2,-5.85],[0,.2,-5.15],crimson);
 }
 triangle([0,.34,-2.6],[0,2.7,-5],[0,.3,-5.6],crimson);
 const geometry=new T.BufferGeometry();
 geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geometry.setAttribute('color',new T.Float32BufferAttribute(colours,3));
 geometry.computeVertexNormals();
 const jets=new T.InstancedMesh(geometry,new T.MeshStandardMaterial({vertexColors:true,roughness:.28,metalness:.42,side:T.DoubleSide}),9);
 // The six adjacent pairs of vertices across each tube give banked cameras a volumetric plume.
 const segments=56,sides=7,positions=new Float32Array(9*(segments+1)*sides*3);
 const tint:number[]=[],alpha:number[]=[],radials:number[]=[],lengths:number[]=[],indices:number[]=[];
 const diamond=[[0,0],[-1,1],[1,1],[-2,2],[0,2],[2,2],[-1,3],[1,3],[0,4]];
 const inks=['#e72c48','#fff7e6','#325ac3'].map(c=>new T.Color(c));
 const yaw=1.81,sn=Math.sin(yaw),cs=Math.cos(yaw);
 const ring=Array.from({length:sides},(_,k)=>({side:Math.cos(k*2*Math.PI/sides),up:Math.sin(k*2*Math.PI/sides)}));
 for(let j=0;j<9;j++)for(let n=0;n<=segments;n++)for(let k=0;k<sides;k++){
  const f=n/segments,c=inks[diamond[j][0]<0?0:diamond[j][0]>0?2:1];
  radials.push(ring[k].side*cs,ring[k].up,-ring[k].side*sn);lengths.push(f);
  tint.push(c.r,c.g,c.b);alpha.push((.98-.31*f)*(1-T.MathUtils.smoothstep(f,.59,1)));
  if(n===segments)continue;
  const a=(j*(segments+1)+n)*sides+k,b=a-k+(k+1)%sides;
  indices.push(a,b,b+sides,a,b+sides,a+sides);
 }
 const trails=new T.BufferGeometry(),pos=new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage);
 trails.setAttribute('position',pos);trails.setAttribute('color',new T.Float32BufferAttribute(tint,3));trails.setAttribute('opacity',new T.Float32BufferAttribute(alpha,1));trails.setAttribute('radial',new T.Float32BufferAttribute(radials,3));trails.setAttribute('trailLength',new T.Float32BufferAttribute(lengths,1));trails.setIndex(indices);
 const smoke=new T.Mesh(trails,new T.ShaderMaterial({transparent:true,side:T.DoubleSide,depthWrite:false,vertexColors:true,
  vertexShader:`
   attribute float opacity;attribute vec3 radial;attribute float trailLength;
   varying vec4 ink;varying float facing;varying vec3 plume;
   void main(){
    vec4 mv=modelViewMatrix*vec4(position,1.);
    facing=dot(normalize(normalMatrix*radial),normalize(-mv.xyz));
    ink=vec4(color,opacity);plume=vec3(position.x*.18+position.z*.08,position.y*.81,trailLength);
    gl_Position=projectionMatrix*mv;
   }`,
  fragmentShader:`
   varying vec4 ink;varying float facing;varying vec3 plume;
   void main(){
    float billow=.60+.15*sin(plume.x*.5+plume.y*.6)+.12*sin(plume.x+sin(plume.y)*2.)+.09*cos(plume.y*2.+plume.x);
    float core=(1.-smoothstep(.0,.25,plume.z))*.28;
    float thickness=smoothstep(.005,.64,facing)*min(1.,billow+core);
    vec3 shade=mix(ink.rgb,vec3(.91,.93,.96),.035+plume.z*.44);
    gl_FragColor=vec4(shade*(.88+.12*billow),ink.a*thickness);
    #include <colorspace_fragment>
   }`}));
 const flight=new T.Group();flight.name='Red Arrows • Diamond Nine';flight.add(smoke,jets);scene.add(flight);
 flight.visible=false;
 jets.frustumCulled=smoke.frustumCulled=false;
 const pose=new T.Object3D();
 // The team banks together over Becketts. Sample the bank at emission time
 // along each trail so the smoke stays where the aircraft laid it down.
 const bankAt=(t:number)=>.73*T.MathUtils.smoothstep(t,7,12);

 let start=-Infinity,lastPhase='',lastFinish=false,flightSeconds=0;
 return {get flightSeconds(){return flightSeconds;},update(r:RenderRace,now:number,finished:boolean,reduced:boolean){
  if(now<start||now-start>39||finished&&!lastFinish||r.phase==='racing'&&lastPhase!=='racing')start=now;
  lastFinish=finished;lastPhase=r.phase;
  const time=flightSeconds=now-start;
  flight.visible=!reduced&&time<20;
  if(!flight.visible)return;
  const distance=time*80;
  for(let j=0;j<9;j++){
   const [column,row]=diamond[j],along=distance-row*13,across=column*14;
   const bank=bankAt(time),lateral=across*Math.cos(bank);
   const x=-650+along*sn+lateral*cs,z=888+along*cs-lateral*sn,y=78+row*1.7+.022*along+across*Math.sin(bank);
   pose.position.set(x,y,z);pose.rotation.set(-.022,yaw,bank+.07*Math.sin(time*.31),'YXZ');pose.updateMatrix();jets.setMatrixAt(j,pose.matrix);
   for(let n=0;n<=segments;n++){
    const f=n/segments,lag=6+f*280,base=(j*(segments+1)+n)*sides;
    const oldBank=bankAt(time-lag/80),bankDrift=across*Math.cos(oldBank)-lateral;
    const drop=across*(Math.sin(oldBank)-Math.sin(bank));
    const drift=bankDrift+f*(4*Math.sin(f*15+j*.7+time*.5)+2*Math.sin(f*27-time*.7));
    const rad=.42+Math.sqrt(f)*(2.2+.48*Math.sin(n*.77+j))+f*(4.8+1.7*Math.sin(n*.64+j));
    for(let k=0;k<sides;k++){
     const side=drift+ring[k].side*rad;
     pos.setXYZ(base+k,x-lag*sn+side*cs,y+drop-.022*lag+ring[k].up*rad+f*f*5,z-lag*cs-side*sn);
    }
   }
  }
  jets.instanceMatrix.needsUpdate=pos.needsUpdate=true;
 },dispose(){flight.removeFromParent();jets.dispose();geometry.dispose();jets.material.dispose();trails.dispose();smoke.material.dispose();}};
}
