import {createScene} from './scene';
import {getTrack,type CircuitId} from './track';
import {tourStation} from './tracking-camera';
import {webURL} from './web-links';
import './style.css';

export function mountTrackTour(root:HTMLElement,circuit:CircuitId) {
 const track=getTrack(circuit);
 const tour=document.createElement('main');tour.className='track-tour';
 tour.innerHTML='<div class="track-tour-scene"></div><header><a class="track-tour-back"><span aria-hidden="true">←</span> Back to cameras</a><div class="track-tour-details"><h1></h1><p></p></div></header>';
 tour.querySelector('a')!.href=webURL(location.origin,{solo:'',local:'',circuit}).href;
 tour.querySelector('h1')!.textContent=track.name;
 tour.querySelector('p')!.textContent=`${(track.OFFICIAL_LENGTH/1000).toFixed(3)} km · Circuit tour`;
 root.replaceChildren(tour);
 const scene=createScene(tour.querySelector('.track-tour-scene')!,track);
 scene.setMode('flythrough');
 const steady=matchMedia('(prefers-reduced-motion: reduce)');
 let since:number|undefined;
 let frameId=requestAnimationFrame(function frame(t){
  if(scene.ready)since??=t;
  const seconds=(t-(since??t))/1000,d=tourStation(seconds,steady.matches);
  scene.render({cars:{a:{distance:d+73,offset:0,speed:57},b:{distance:d+57,offset:2,speed:57}},time:seconds,phase:'tour'},t);
  frameId=requestAnimationFrame(frame);
 });
 return ()=>{cancelAnimationFrame(frameId);scene.dispose();tour.remove();};
}
