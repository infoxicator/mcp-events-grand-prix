import type {Track} from './track';

export function circuitOutline(track:Track){
 const points=Array.from({length:Math.ceil(track.LENGTH/25)},(_,index)=>track.pointAt(index*25));
 const xs=points.map(point=>point.x),zs=points.map(point=>point.z);
 const left=Math.min(...xs),top=Math.min(...zs);
 const width=Math.max(...xs)-left,height=Math.max(...zs)-top;
 const scale=Math.max(width,height);
 const pad=scale*.065;
 const pointText=({x,z}:{x:number;z:number})=>`${x.toFixed(1)},${z.toFixed(1)}`;
 const path=points.map((point,index)=>`${index?'L':'M'}${pointText(point)}`).join(' ')+'Z';
 const marker=(distance:number,size:number)=>{
  const point=track.pointAt(distance),tangent=track.tangentAt(distance);
  const x=tangent.z*size,z=-tangent.x*size;
  return `M${pointText({x:point.x+x,z:point.z+z})}L${pointText({x:point.x-x,z:point.z-z})}`;
 };
 return {
  path,viewBox:`${left-pad} ${top-pad} ${width+2*pad} ${height+2*pad}`,
  start:points[0],radius:scale*.023,
  startLine:marker(0,scale*.04),
  sectors:track.SECTORS.slice(1,-1).map(distance=>marker(distance,scale*.022)).join(' '),
 };
}

export function drawCircuit(svg:SVGSVGElement,outline:ReturnType<typeof circuitOutline>){
 svg.setAttribute('viewBox',outline.viewBox);
 svg.querySelector('path')!.setAttribute('d',outline.path);
 const dot=svg.querySelector('circle')!;
 dot.setAttribute('cx',String(outline.start.x));
 dot.setAttribute('cy',String(outline.start.z));
 dot.setAttribute('r',String(outline.radius));
}
