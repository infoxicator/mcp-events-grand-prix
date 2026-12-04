import {createScene} from './scene';
import {getTrack,type CircuitId} from './track';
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
 let frameId=requestAnimationFrame(function frame(t){
  scene.render({cars:{a:{distance:t*.05,offset:0,speed:60},b:{distance:t*.05-20,offset:2,speed:60}},time:t/1000,phase:'tour'},t);
  frameId=requestAnimationFrame(frame);
 });
 return ()=>{cancelAnimationFrame(frameId);scene.dispose();tour.remove();};
}
