import * as T from 'three';
import px from './assets/circuits/british-sky-px.webp?url';
import nx from './assets/circuits/british-sky-nx.webp?url';
import py from './assets/circuits/british-sky-py.webp?url';
import ny from './assets/circuits/british-sky-ny.webp?url';
import pz from './assets/circuits/british-sky-pz.webp?url';
import nz from './assets/circuits/british-sky-nz.webp?url';

/** Baked from the 4K panorama at the venue's solar altitude and azimuth. */
export function britishSky(){
 const sky=new T.CubeTextureLoader().load([px,nx,py,ny,pz,nz]);
 sky.colorSpace=T.SRGBColorSpace;
 return sky;
}
