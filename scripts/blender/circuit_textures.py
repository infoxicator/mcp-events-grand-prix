"""Original texture atlases, deterministic; reference photographs are never game textures."""
from PIL import Image,ImageDraw,ImageFont,ImageFilter
from pathlib import Path
import json,math,random,sys
random.seed(26)
out=Path('src/race/assets/circuits');out.mkdir(exist_ok=True)
font='/System/Library/Fonts/Helvetica.ttc'
def save(im,name):im.save(out/(name+'.png'),optimize=True)

# A single print sheet keeps long runs of changing barrier signage in one batch.
def barrier_print(circuit,labels):
 im=Image.new('RGB',(512,256));d=ImageDraw.Draw(im)
 for row,(label,bg) in enumerate(zip(labels,['#16443e','#7f2843','#28445d','#1a252b'])):
  d.rectangle((0,row*64,511,row*64+63),fill=bg);d.text((256,row*64+31),label,anchor='mm',font=ImageFont.truetype(font,40),fill='#ebe4cf')
 save(im,circuit+'-barriers')

# Timing displays carry the surveyed silhouette of their own circuit.
def timing_bank(circuit):
 source=json.loads(Path(f'data/{circuit}-render-path.json').read_text())['samples'][::10]
 xy=[(p['x'],p['z']) for p in source]
 xs,zs=zip(*xy);span=max(max(xs)-min(xs),max(zs)-min(zs))
 panel=Image.new('RGB',(384,192),(9,18,25));draw=ImageDraw.Draw(panel)
 draw.text((12,5),circuit.upper()+'  /  LIVE TIMING',font=ImageFont.truetype(font,18),fill=(177,223,225))
 trackline=[(81+(x-(min(xs)+max(xs))/2)*130/span,107+(z-(min(zs)+max(zs))/2)*130/span) for x,z in xy]
 draw.line(trackline+[trackline[0]],fill=(90,211,190),width=4)
 for j in range(5):
  draw.text((167,39+27*j),f'{j+1:02}    S{j%3+1}     +0.{14+27*j:03}',font=ImageFont.truetype(font,16),fill=(150,206-j*7,194))
 panel.save(out/(circuit+'-timing.jpg'),quality=91)
 photo=Image.open(out/'garage-backplate.jpg').convert('RGB');w,h=photo.size
 for x0,x1 in [(.253,.448),(.613,.784)]:
  rect=(int(w*x0),int(h*.284),int(w*x1),int(h*.392))
  photo.paste(panel.resize((rect[2]-rect[0],rect[3]-rect[1]),Image.Resampling.LANCZOS),rect)
 photo.save(out/(circuit+'-garage.jpg'),quality=91)

def british_panels():
 navy, ivory, scarlet, green, gold = '#102949','#fff5de','#b91c37','#103e36','#d4aa63'
 panels=[
  ('barrier','SILVERSTONE · BRITISH GRAND PRIX','HOME OF BRITISH MOTORSPORT',navy),
  ('sponsor-0','APEX TYRE WORKS','COMPETITION RUBBER',navy),
  ('sponsor-1','SILVERSTONE','NORTHAMPTONSHIRE   /   EST. 1948',green),
  ('sponsor-2','BRITISH GRAND PRIX','HAMILTON STRAIGHT   /   RACE WEEKEND',scarlet),
  ('sponsor-3','HOME OF BRITISH MOTORSPORT','SILVERSTONE CIRCUIT   /   EST. 1948',navy),
  ('wing','THE SILVERSTONE WING','H A M I L T O N   S T R A I G H T',navy),
  ('raf','RAF SILVERSTONE · 1943','ROYAL AIR FORCE   /   HERITAGE FLIGHT',green),
  ('pub','THE CHEQUERED FLAG ARMS','PUBLIC HOUSE   /   EST. 1950',green),
  ('bus','SILVERSTONE EXPRESS','ROUTE 50   /   MIND THE APEX',scarlet)]
 for key,title,sub,bg in panels:
  im=Image.new('RGB',(1024,160),bg);d=ImageDraw.Draw(im)
  d.rectangle((8,8,1015,151),outline=gold,width=3)
  for r,c in [(48,ivory),(38,navy),(27,ivory),(15,scarlet)]:
   d.ellipse((74-r,80-r,74+r,80+r),fill=c)
  size=67
  while True:
   f=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',size)
   if d.textlength(title,font=f)<840:break
   size-=1
  d.text((145,63),title,anchor='lm',font=f,fill=ivory)
  d.text((148,115),sub,anchor='lm',font=ImageFont.truetype(font,24),fill=gold)
  save(im,'silverstone-'+key)
 # The projecting board has its own two-line lettering at its physical aspect.
 bold='/System/Library/Fonts/Supplemental/Arial Bold.ttf'
 im=Image.new('RGB',(384,192),green);d=ImageDraw.Draw(im)
 d.rounded_rectangle((4,4,379,187),radius=9,outline=gold,width=6)
 for x in range(8):
  for y in range(2):
   if (x+y)%2==0:d.rectangle((144+x*12,17+y*12,155+x*12,28+y*12),fill=ivory)
 d.text((192,81),'CHEQUERED',anchor='mm',font=ImageFont.truetype(bold,48),fill=ivory)
 d.text((192,139),'FLAG ARMS',anchor='mm',font=ImageFont.truetype(bold,48),fill=ivory)
 save(im,'silverstone-inn')
 im=Image.new('RGB',(424,112),'#141917');d=ImageDraw.Draw(im)
 d.text((45,56),'50',anchor='mm',font=ImageFont.truetype(bold,59),fill=ivory)
 d.line((86,13,86,99),fill=ivory,width=2)
 d.text((254,56),'SILVERSTONE',anchor='mm',font=ImageFont.truetype(bold,43),fill=ivory)
 save(im,'silverstone-destination')
 # The bridge has a motorway-scale single line, legible on approach.
 im=Image.new('RGB',(1536,128),navy);d=ImageDraw.Draw(im)
 d.rectangle((0,115,1535,121),fill=scarlet)
 d.text((768,57),'SILVERSTONE · BRITISH GRAND PRIX',anchor='mm',font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',78),fill=ivory)
 save(im,'silverstone-bridge')
 # Enamel transom on all public-facing sides of the K6.
 im=Image.new('RGB',(384,90),ivory);d=ImageDraw.Draw(im)
 d.text((192,46),'TELEPHONE',anchor='mm',font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',51),fill=navy)
 save(im,'silverstone-telephone')
 # Counterchanged saltire. Red lies on the clockwise side of white in each quarter.
 im=Image.new('RGB',(600,300),navy);d=ImageDraw.Draw(im)
 for a,b in [((0,0),(600,300)),((0,300),(600,0))]:d.line([a,b],fill=ivory,width=60)
 for poly in [[(0,0),(45,0),(300,128),(300,150)],[(300,150),(600,300),(555,300),(300,172)],
              [(0,300),(0,278),(254,150),(300,150)],[(300,150),(600,0),(600,22),(346,150)]]:
  d.polygon(poly,fill=scarlet)
 for w,c in [(100,ivory),(60,scarlet)]:
  d.rectangle((300-w/2,0,300+w/2,300),fill=c);d.rectangle((0,150-w/2,600,150+w/2),fill=c)
 save(im,'union-jack')

british_panels()
barrier_print('silverstone',['SILVERSTONE','BRITISH GP','NORTHAMPTONSHIRE','NEXUS'])
if __name__=='__main__' and 'silverstone' in sys.argv:
 timing_bank('silverstone')
 raise SystemExit
# Supersample the steel wire coverage and keep colour constant in transparent texels.
mask=Image.new('L',(1024,1024));wire=ImageDraw.Draw(mask)
for k in range(-1024,2049,128):
 for end in (-1024,1024):wire.line((k,0,k+end,1024),fill=248,width=7)
wire.line((0,48,1024,48),fill=242,width=7)
im=Image.new('RGBA',(256,256),(72,78,81,0))
im.putalpha(mask.resize(im.size,Image.Resampling.LANCZOS));save(im,'fence')
im=Image.new('RGB',(256,256),(134,124,108));d=ImageDraw.Draw(im)
for i in range(20000):
 x=random.randrange(256);y=random.randrange(256);v=random.randrange(85,180);r=random.randrange(1,3);d.ellipse((x,y,x+r,y+r),fill=(v,int(v*.94),int(v*.82)))

im=Image.new('RGB',(1024,128),(24,31,35));d=ImageDraw.Draw(im);f=ImageFont.truetype(font,62);d.text((30,25),'NEXUS  /  MCP GRAND PRIX',font=f,fill=(240,234,210));save(im,'sign')
im=Image.new('RGB',(1024,96),(21,32,38));d=ImageDraw.Draw(im)
d.rectangle((0,87,1024,91),fill=(175,145,89))
d.text((512,45),'F1   PADDOCK CLUB',anchor='mm',font=ImageFont.truetype(font,62),fill=(247,239,217))
save(im,'paddock-club')
im=Image.new('RGBA',(128,128));d=ImageDraw.Draw(im)
for x in range(128):
 alpha=int(37*math.sin(math.pi*x/127)**2)
 for y in range(128):d.point((x,y),fill=(9,10,12,int(alpha*(.65+random.random()*.35))))
save(im,'rubber')
for number in [300,200,150,100,80,50]:
 im=Image.new('RGB',(576,400),(250,249,243));d=ImageDraw.Draw(im)
 d.rectangle((6,6,569,393),outline=(20,23,24),width=12)
 for left in (21,495):d.rectangle((left,22,left+59,37),fill=(181,38,31))
 heavy=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Black.ttf',242)
 glyph=str(number);x0,y0,x1,y1=d.textbbox((0,0),glyph,font=heavy)
 d.text(((576-x0-x1)/2,(400-y0-y1)/2),glyph,font=heavy,fill=(10,13,15))
 save(im,'brake-'+glyph)
# Formwork texture for concrete at metres-to-centimetres scale. Two fields of
# aggregate, rain traces and small air pockets break the flat barrier highlight.
rng=random.Random(448)
base=Image.new('L',(512,256))
base.putdata([rng.randrange(150,180) for _ in range(512*256)])
stain=Image.new('L',(32,16))
stain.putdata([rng.randrange(112,190) for _ in range(32*16)])
base=Image.blend(base,stain.resize(base.size,Image.Resampling.BICUBIC),.53)
d=ImageDraw.Draw(base)
for i in range(850):
 x=rng.randrange(512);y=rng.randrange(256);rad=rng.choices([.6,1.1,1.8],weights=[8,3,1])[0]
 d.ellipse((x-rad,y-rad,x+rad,y+rad),fill=rng.randint(112,148))
base.convert('RGB').save(out/'formed-concrete.jpg',quality=78,optimize=True)

for circuit in ('monza','las-vegas','silverstone'):timing_bank(circuit)
# Tileable, metre-scale racing surfaces. Pair albedo and relief with the same aggregate.
import numpy as np
rng=np.random.default_rng(2026);size=768
yy,xx=np.indices((size,size));phase=2*np.pi/size
def texture(base,noise):
 return Image.fromarray(np.clip(np.array(base)[None,None,:]+noise[:,:,None],0,255).astype('uint8'))
def normal_map(height,strength):
 dx=(np.roll(height,-1,1)-np.roll(height,1,1))*strength
 dy=(np.roll(height,-1,0)-np.roll(height,1,0))*strength
 n=np.stack((-dx,-dy,np.ones_like(dx)),axis=2);n/=np.linalg.norm(n,axis=2)[:,:,None]
 return Image.fromarray(((n*.5+.5)*255).astype('uint8'))
# Polygonal chips have a flat broken face, a raised lip and a dark binder gap.
# Stamp across tile boundaries so both the colour and derivative are periodic.
stones=Image.new('L',(size,size),80);chips=ImageDraw.Draw(stones);chip_rng=random.Random(1963)
for count,rmin,rmax in [(5300,2.2,4.6),(15000,.8,2.2)]:
 for _ in range(count):
  x=chip_rng.randrange(size);y=chip_rng.randrange(size);radius=chip_rng.uniform(rmin,rmax)
  bearing=chip_rng.random()*math.tau;slender=chip_rng.uniform(.47,.91);value=chip_rng.randrange(70,203)
  polygon=[]
  for j in range(5):
   angle=bearing+j*math.tau/5;r=radius*chip_rng.uniform(.7,1.2)
   polygon.append((x+r*math.cos(angle),y+slender*r*math.sin(angle)))
  for dx in ([0,size] if x<6 else [0,-size] if x>size-6 else [0]):
   for dy in ([0,size] if y<6 else [0,-size] if y>size-6 else [0]):
    chips.polygon([(a+dx,b+dy) for a,b in polygon],fill=value)
aggregate=np.asarray(stones.filter(ImageFilter.GaussianBlur(.42)),dtype=float)/55.-1.5
macro=np.sin(xx*phase*3+np.sin(yy*phase*2))+np.cos(yy*phase*4+xx*phase)
binder=rng.normal(0,.25,(size,size))
texture([78,80,81],aggregate*19+3*macro+7*binder).save(out.parent/'asphalt-color.jpg',quality=88)
normal_map(aggregate+.45*binder,.48).save(out.parent/'asphalt-normal.webp',quality=90)
blades=rng.normal(0,1,(size,size));blades=(blades+np.roll(blades,1,0)+np.roll(blades,2,0))*.52
texture([79,98,55],blades*12+macro*3+3*np.cos(xx*phase*2)).save(out.parent/'grass-color.jpg',quality=90)
ridge=np.cos(phase*(yy*24+xx*2)+3.8*np.sin(xx*phase)+1.4*np.sin(xx*phase*2+yy*phase))
grit=rng.normal(0,1,(size,size))
pebbles=texture([137,119,97],grit*16+11*ridge+3*macro)
pebbles.save(out/'gravel.jpg',quality=89)
normal_map(ridge*12+grit*.59,.39).save(out/'raked-normal.jpg',quality=91)
margin=pebbles.convert('RGBA')
coverage=np.clip((.82-xx/size+.10*macro+grit*.12)*2.2,0,1)
margin.putalpha(Image.fromarray((coverage*255).astype('uint8')))
save(margin.resize((256,512),Image.Resampling.LANCZOS),'gravel-margin')
# Shared wardrobe, separate portrait and stance for the second garage mechanic.
sources=Path('scripts/blender/textures')
crew=Image.open(sources/'crew-atlas.jpg').convert('RGB')
staff=Image.new('RGB',(1024,768));staff.paste(crew,(0,0));staff.paste(crew,(512,0))
portrait=Image.open(sources/'spectators.jpg').crop((0,0,256,256))
staff.paste(portrait.resize((512,512),Image.Resampling.LANCZOS),(512,0))
staff.save(sources/'garage-staff.jpg',quality=92)
normal_map(np.sin(phase*(xx*8+yy*3))+np.cos(phase*(yy*11-xx*4)),2.6).save(out/'water-normal.jpg',quality=88)
for index,(label,bg) in enumerate([('PIRELLI',(184,146,43)),('MONZA  /  ITALIA',(21,66,47)),('GRAN PREMIO',(131,27,37)),('AUTODROMO',(33,48,66))]):
 im=Image.new('RGB',(1024,128),bg);d=ImageDraw.Draw(im);d.text((512,66),label,anchor='mm',font=ImageFont.truetype(font,74),fill=(246,244,234));save(im,'sponsor-'+str(index))

barrier_print('monza',['AUTODROMO','GRAN PREMIO','LOMBARDIA','NEXUS'])
barrier_print('las-vegas',['VEGAS  /  GP','AURORA','NEON RACING','NEXUS'])
im=Image.new('RGBA',(256,128),(205,201,184,0));d=ImageDraw.Draw(im)
for i in range(22):
 d.text((16+32*(i%8),16+32*(i//8)),str(i+1),anchor='mm',font=ImageFont.truetype(font,22),fill=(205,201,184,220))
save(im,'grid-numbers')
# Layer clusters around radiating twigs. Lobed oak, pointed poplar and needle
# tufts keep distinct silhouettes on the same near and far branchlet meshes.
for species,extent,width,colour in [('oak',10,5,(72,94,39)),('poplar',9,3,(86,112,58)),('pine',8,1,(48,77,47))]:
 leaves=random.Random(species);im=Image.new('RGBA',(256,256),(*colour,0));d=ImageDraw.Draw(im)
 for branch in range(22):
  angle=branch*2.39996;reach=leaves.uniform(77,124)
  end=(128+reach*math.cos(angle),128+reach*math.sin(angle))
  d.line([(128,128),end],fill=(69,65,40,255),width=2)
  for j in range(145):
   t=leaves.random();side=leaves.gauss(0,12)*math.sin(math.pi*t)
   x=128+t*(end[0]-128)-side*math.sin(angle);y=128+t*(end[1]-128)+side*math.cos(angle)
   a=angle+leaves.uniform(-1.3,1.3);cs=math.cos(a);sn=math.sin(a);shade=leaves.uniform(.64,1.50)
   contour=[(-.7,0),(-.38,.8),(-.18,.58),(.06,1),(.29,.56),(.52,.65),(1,0),(.39,-.8),(.13,-.57),(-.1,-1),(-.42,-.7)] if species=='oak' else [(-.8,0),(-.1,1),(1,0),(0,-1)]
   d.polygon([(x+u*extent*cs-v*width*sn,y+u*extent*sn+v*width*cs) for u,v in contour],fill=tuple(int(c*shade) for c in colour)+(255,))
 save(im.quantize(colors=96),'leaves-'+species)
