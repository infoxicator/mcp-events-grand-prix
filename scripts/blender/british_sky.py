"""Bake the Silverstone sky from Poly Haven's CC0 48d and 38d Kloofendal Pure Sky HDRIs.

Pass the two 4K Radiance files in that order. The first supplies isolated cumulus,
the second a veil of higher cloud. Both solar discs align with the venue light.
"""
from pathlib import Path
import math
import subprocess
import sys
import numpy as np
from PIL import Image

WIDTH, HEIGHT=4096,2048
SUN_ALT=math.atan2(89,math.hypot(80,50))
SUN_X=round(WIDTH*(.5+math.atan2(-50,-80)/math.tau))

def panorama(path,reverse=False):
    raw=subprocess.check_output(['magick',path,'-define','quantum:format=floating-point',
                                 '-depth','32','-endian','LSB','RGB:-'])
    pixels=np.frombuffer(raw,'<f4').reshape(HEIGHT,WIDTH,3)
    if reverse:pixels=pixels[:,::-1]
    sy,sx=np.unravel_index(pixels[:HEIGHT//2,:,0].argmax(),(HEIGHT//2,WIDTH))
    source_alt=math.pi*(.5-(sy+.5)/HEIGHT)
    def sample(elevation):
        angle=math.atan2(math.sin(elevation)*math.tan(source_alt)/math.tan(SUN_ALT),math.cos(elevation))
        v=np.clip((.5-angle/math.pi)*HEIGHT-.5,0,HEIGHT-1)
        lo=int(v);frac=v-lo
        return np.roll(pixels[lo]*(1-frac)+pixels[min(HEIGHT-1,lo+1)]*frac,SUN_X-sx,axis=0)
    return sample

def cube_faces(source, directory, size=1024):
    # WebGL cube face order and orientation. Three reflects X for image cubemaps.
    t,s=np.mgrid[0:size,0:size]
    s=(s+.5)*2/size-1
    t=(t+.5)*2/size-1
    one=np.ones_like(s)
    directions=[(-one,-t,-s),(one,-t,s),(-s,one,t),(-s,-one,-t),(-s,-t,one),(s,-t,-one)]
    for face,(x,y,z) in zip(('px','nx','py','ny','pz','nz'),directions):
        length=np.sqrt(x*x+y*y+z*z)
        u=((np.arctan2(z,x)/math.tau+.5)*WIDTH-.5)%WIDTH
        v=np.clip((.5-np.arcsin(y/length)/math.pi)*HEIGHT-.5,0,HEIGHT-1)
        ix=u.astype(int);iy=v.astype(int)
        fx=(u-ix)[:,:,None];fy=(v-iy)[:,:,None]
        jx=(ix+1)%WIDTH;jy=np.minimum(iy+1,HEIGHT-1)
        pixels=(source[iy,ix]*(1-fx)+source[iy,jx]*fx)*(1-fy)+(source[jy,ix]*(1-fx)+source[jy,jx]*fx)*fy
        Image.fromarray(pixels.astype('uint8')).save(directory/f'british-sky-{face}.webp',quality=94,method=6)

def bake(low,high):
    cumulus=panorama(low,True);cirrus=panorama(high)
    result=np.empty((HEIGHT,WIDTH,3),dtype='uint8')
    for row in range(HEIGHT):
        altitude=math.pi*(.5-(row+.5)/HEIGHT)
        rgb=cumulus(altitude);veil=cirrus(altitude)
        clear=np.clip((rgb[:,2]-rgb[:,0])/(.001+rgb[:,2]),0,1)
        ice=clear*np.clip((altitude-.12)*1.5,0,1)*.35
        rgb=rgb*(1-ice[:,None])+veil*ice[:,None]
        # Preserve the measured shape of the silver linings and cool undersides.
        rgb=np.maximum(rgb*np.array([1.13,1.32,1.48]),0)
        display=rgb/(.62+rgb)
        haze=math.exp(-max(0.,altitude)*8)
        display=display*(1-.23*haze)+np.array([.59,.66,.74])*.23*haze
        result[row]=(np.clip(display,0,1)**(1/2.2)*255).astype('uint8')
    output=Path(__file__).resolve().parents[2]/'src/race/assets/circuits/british-summer.webp'
    Image.fromarray(result).save(output,quality=94,method=6)
    cube_faces(result,output.parent)
    print(f'{WIDTH} x {HEIGHT}, solar azimuth {math.degrees(math.atan2(-50,-80)):.2f}°, elevation {math.degrees(SUN_ALT):.2f}°')

if __name__=='__main__':
    bake(*sys.argv[1:3])
