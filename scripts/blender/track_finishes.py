"""Bake repeating surface details in metres. Shared by the three Blender venues."""
from pathlib import Path
import math
import sys

import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[2] / 'src/race/assets/circuits'


def surface_tiles():
    rng = np.random.default_rng(413)
    n = 512
    y, x = np.indices((n, n))
    def noise(size):
        field = rng.normal(128, 40, (size, size)).clip(0, 255).astype('uint8')
        # Padding the periodic lattice keeps the endpoints and their slopes continuous.
        pad = np.pad(field, 2, mode='wrap')
        return (np.asarray(Image.fromarray(pad).resize((n, n), Image.Resampling.BICUBIC,
                          box=(2, 2, size+2, size+2)), dtype=float)-128)/40
    grain = noise(256)*.60 + noise(512)*.40
    mottling = noise(8)*.55 + noise(32)*.45
    stone = 162 + 9*mottling + 5*grain + 5*np.sin(y*math.tau/n*11 + noise(4)*3)
    pores = (noise(128) + .4*noise(48)) > 1.35
    stone -= 24*pores
    Image.fromarray(np.stack([stone*1.05,stone,stone*.91],-1).clip(0,255).astype('uint8')).save(OUT/'limestone.jpg',quality=84)
    # Poly Haven forest_floor_diff_1k.jpg, a 2.1 m leaf-litter scan.
    if len(sys.argv)>1:
        Image.open(sys.argv[1]).convert('RGB').save(OUT/'woodland-litter.jpg',quality=85,subsampling=0)
    # A tapered pinnate frond. The transparent silhouette is shared by the low fans.
    frond=Image.new('RGBA',(192,384))
    draw=ImageDraw.Draw(frond)
    draw.line([(94,383),(96,155),(100,4)],fill=(109,116,56,255),width=2)
    for k in range(22):
        t=k/22;cy=355-342*t;cx=94+6*t
        length=86*(1-t)**.70*min(1,.50+k*.25)
        for side in (-1,1):
            tip=(cx+side*length,cy-length*.40)
            draw.line([(cx,cy),tip],fill=(84,100,47,255),width=2)
            for leaf in range(11):
                u=(leaf+.35)/11;px=cx+side*length*u;py=cy-.40*length*u
                blade=(1-u*.68)*length*.16
                for direction in (-1,1):
                    colour=(69+int(21*u),85+int(27*t),38+int(15*u),255)
                    draw.polygon([(px,py),(px+side*blade*.40,py+direction*blade*.6),
                                  (px+side*blade,py+direction*blade-.2*blade),(px+side*blade*.42,py)],fill=colour)
    frond.save(OUT/'bracken.png')
    # Pigment coverage, exposed aggregate and directional rubber in one linear lookup.
    abrasion=noise(64)*.58+noise(170)*.26+.16*grain
    dragged=np.asarray(Image.fromarray(rng.integers(10,246,(24,256),dtype='uint8')).resize((n,n),Image.Resampling.BICUBIC))/255
    channels=[160+25*grain+13*mottling, np.clip((abrasion-.55)*135,0,180),dragged*210]
    Image.fromarray(np.stack(channels,-1).clip(0,255).astype('uint8')).save(OUT/'paint-grit.jpg',quality=86,subsampling=0)


if __name__ == '__main__':
    surface_tiles()
