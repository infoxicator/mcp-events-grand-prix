"""Original texture atlases, deterministic; reference photographs are never game textures."""
from PIL import Image,ImageDraw,ImageFont,ImageFilter
from pathlib import Path
from fan_sections import supporter_prints
import json,math,random,sys
random.seed(26)
out=Path('src/race/assets/circuits');out.mkdir(exist_ok=True)
font='/System/Library/Fonts/Helvetica.ttc'
def save(im,name):im.save(out/(name+'.png'),optimize=True)

def gravel_margin(pebbles):
 # Each stone lies wholly on one side of the irregular depositional front.
 # The four-texel solid/empty gutters keep the mip chain continuous at both ends.
 import numpy as np
 w,h=256,512
 y,x=np.indices((h,w));rng=np.random.default_rng(4118)
 grains=np.asarray(Image.fromarray(rng.integers(0,256,(h//3,w//3),dtype=np.uint8)).resize((w,h),Image.Resampling.BICUBIC))/255
 phase=2*math.pi*y/h
 front=.48+.105*np.sin(phase+.7)+.042*np.sin(3*phase-1.6)+.026*np.cos(7*phase)
 edge=(front-x/(w-1))/.53+grains-.5
 alpha=np.clip(.5+edge*4.4,0,1)
 alpha[:,:4]=1;alpha[:,-4:]=0
 margin=pebbles.resize((w,h),Image.Resampling.LANCZOS).convert('RGBA')
 margin.putalpha(Image.fromarray((alpha*255).astype('uint8')))
 save(margin,'gravel-margin')

if '--margin-only' in sys.argv:
 gravel_margin(Image.open(out/'gravel.jpg'))
 sys.exit(0)

def catch_fence():
 # Supersample the steel wire coverage and keep colour constant in transparent texels.
 mask=Image.new('L',(2048,2048));wire=ImageDraw.Draw(mask)
 for k in range(-2048,4097,256):
  for end in (-2048,2048):wire.line((k,0,k+end,2048),fill=248,width=15)
 wire.line((0,96,2048,96),fill=242,width=15)
 im=Image.new('RGBA',(512,512),(72,78,81,0))
 im.putalpha(mask.resize(im.size,Image.Resampling.LANCZOS));save(im,'fence')

if __name__=='__main__' and 'fence' in sys.argv:
 catch_fence()
 raise SystemExit

# Shared physical finishes for the race-service castings. Each tile has a
# gutter so filtered mip levels retain the paint and glass colours at distance.
def service_finishes():
 import numpy as np
 rng=np.random.default_rng(1974)
 palette=['#596367','#303638','#797f7c','#2e4149',
          '#bd632f','#c0bbae','#8a3836','#c7c1af',
          '#282727','#ae833e','#6e7575','#332d27',
          '#822c35','#bcb7a5','#514437','#453d36']
 tile=128
 sheet=Image.new('RGB',(4*tile,4*tile));orm=Image.new('RGB',(64,64))
 for i,base in enumerate(palette):
  y,x=np.indices((tile,tile))
  macro=np.asarray(Image.fromarray(rng.integers(30,200,(9,9),dtype='uint8')).resize((tile,tile),Image.Resampling.BICUBIC))/40-3
  grit=macro+rng.normal(0,2.4,(tile,tile))
  grit-=7*(y/tile)**4
  if i==3:grit=4*np.sin((x+y*.6)/39)+7*(1-y/tile)
  patch=Image.fromarray(np.uint8(np.clip(np.array(list(bytes.fromhex(base[1:])))+grit[:,:,None],0,255)))
  d=ImageDraw.Draw(patch)
  if i==0:
   for x0 in range(6,tile,14):
    d.line((x0,0,x0,tile),fill='#485356',width=2);d.line((x0+2,0,x0+2,tile),fill='#657073')
  if i==5:
   d.rectangle((6,7,121,120),outline='#545851',width=3)
   d.text((64,34),'MARSHAL',anchor='mm',font=ImageFont.truetype(font,20),fill='#2b3333')
   d.text((64,78),'POST',anchor='mm',font=ImageFont.truetype(font,40),fill='#323831')
  if i==14:
   for j in range(34):
    xx=int(rng.integers(tile));yy=int(rng.integers(tile));d.line((xx,yy,xx+int(rng.integers(9,65)),yy+1),fill='#574937')
  sheet.paste(patch,((i%4)*tile,(i//4)*tile))
  rough,metal=[(.65,.37),(.64,.42),(.45,.72),(.15,.43),(.52,.20),(.85,.08),(.81,.02),(.79,.02),
               (.95,0),(.53,.28),(.36,.79),(.95,0),(.34,.26),(.54,.28),(.88,0),(.94,0)][i]
  ImageDraw.Draw(orm).rectangle(((i%4)*16,(i//4)*16,(i%4+1)*16-1,(i//4+1)*16-1),fill=(255,round(rough*255),round(metal*255)))
 sheet.save(out/'service-finishes.jpg',quality=78,optimize=True)
 save(orm,'service-orm')

def pub_surfaces():
 rng=random.Random(1863)
 slate=Image.new('RGB',(256,256),'#262a29');d=ImageDraw.Draw(slate)
 for row in range(8):
  for col in range(-1,5):
   x=col*64+(row%2)*32;y=row*32
   g=rng.randrange(52,68);d.rectangle((x+1,y,x+62,y+30),fill=(g,g+3,g+4))
   d.line((x+2,y+29,x+61,y+30),fill=(g+10,g+12,g+12))
   for j in range(21):
    u=x+rng.randrange(61);v=y+rng.randrange(26);d.line((u,v,u+4,v-1),fill=(g+4,g+5,g+6))
 slate.save(out/'pub-slate.jpg',quality=84,optimize=True)
 render=Image.new('RGB',(192,192));pixels=[]
 for y in range(192):
  for x in range(192):
   grit=rng.gauss(0,3.8)+2*math.cos(x*.033)+2.5*math.sin(y*.04+x*.023)-12*(y/192)**3
   pixels.append(tuple(round(value+grit) for value in (164,151,126)))
 render.putdata(pixels);render.save(out/'pub-render.jpg',quality=79,optimize=True)

if '--supporters-only' not in sys.argv:
 pub_surfaces()
 service_finishes()
if '--props-only' in sys.argv:sys.exit(0)

# Rows are addressed by the stand generator. All lettering is original venue wayfinding.
def stand_prints():
 for circuit,labels in [
  ('silverstone',['HAMILTON','BECKETTS','CLUB CORNER','LUFFIELD','COPSE','SILVERSTONE','STOWE','VILLAGE']),
  ('spa-francorchamps',['MAIN STRAIGHT','LA SOURCE','RAIDILLON','KEMMEL','POUHON','BLANCHIMONT','BUS STOP','ENDURANCE']),
  ('monza',['CENTRALE','ASCARI','PARABOLICA','AUTODROMO','LATERALE','VEDANO','GRAN PREMIO','RETTIFILO'])]:
  british=circuit=='silverstone'
  im=Image.new('RGB',(1024,1024),'#aaabad')
  d=ImageDraw.Draw(im)
  for row,label in enumerate(labels):
   y=row*64
   d.rectangle((0,y,1023,y+63),fill='#243441' if british else '#243d33')
   for x in (4,1019):
    d.line((x,y+2,x,y+61),fill='#172626')
    for h in (8,54):d.ellipse((x-1,h+y-1,x+1,h+y+1),fill='#59605c')
   label_font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',44)
   d.text((512,y+31),label,font=label_font,anchor='mm',fill='#e2e1d7')
   for x in (246,716):
    d.rectangle((x,y+30,x+62,y+32),fill='#828d90' if british else '#998b6b')
  # Separate wide rail prints and compact pole flags share each 64px band.
  # Slight yarn stripes survive the closest gallery views and mip to matte cloth.
  lettering=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',43)
  numeral=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',47)
  for row,(base,stripe,edge,legend,mark) in enumerate(supporter_prints(british),8):
   y=row*64
   d.rectangle((0,y,1023,y+63),fill=base)
   for offset,width in [(0,840),(844,180)]:
    flare=width//5
    d.polygon([(offset,y),(offset+flare+23,y),(offset+flare-15,y+63),(offset,y+63)],fill=stripe)
    d.line((offset+flare+29,y,offset+flare-9,y+63),fill=edge,width=4)
   d.text((475,y+30),legend,font=lettering,anchor='mm',fill='#ece5d4')
   d.text((947,y+30),mark,font=numeral,anchor='mm',fill='#e8dfcb')
   for j in (3,59):d.line((3,y+j,1020,y+j),fill=edge,width=1)
   pixels=im.load()
   for dy in range(64):
    for x in range(1024):
     grain=(1,-2,0,1)[x%4]+(1,0,-2)[dy%3]
     pixels[x,y+dy]=tuple(max(0,min(255,c+grain)) for c in pixels[x,y+dy])
  save(im,circuit+'-stand-print')

def supporter_badges():
 # Reuse the blank fabric strip beneath the four existing portrait photographs.
 # The two 28px panels in each swatch fit a small chest transfer and cap stitching.
 source=Path(__file__).parent/'textures'
 im=Image.open(source/'spectators.jpg').convert('RGB')
 for offset in [(0,0),(256,0),(0,256),(256,256)]:
  left,top=offset
  portrait=im.crop((left,top,left+256,top+256))
  for cx in (88,169):
   eye=(cx-22,89,cx+22,118)
   patch=portrait.crop(eye)
   # Preserve the photographed eyelids and brow at the mip level sampled by
   # small faces. The eye socket supplies depth without a separate eye disc.
   patch=patch.filter(ImageFilter.UnsharpMask(radius=3,percent=65,threshold=3))
   portrait.paste(patch,eye)
  im.paste(portrait,(left,top))
 d=ImageDraw.Draw(im)
 d.rectangle((0,512,511,543),fill='#f8f6f1')
 # Each team owns two adjacent 28-pixel cells. Cell zero is unprinted cotton.
 for i,mark in enumerate(('', '4','81','44','16','63','12','1','30','14','18','23','55')):
  if mark:
   x=i*28
   d.text((x+14,527),mark,anchor='mm',font=ImageFont.truetype(font,14),fill='#585955')
 im.save(source/'spectators-supporters.jpg',quality=94,subsampling=0,optimize=True)

def supporter_relief():
 # One shared tangent-space bake, plus linear occlusion/roughness/metallic.
 # Four padded tiles cover face, shirt, hair and denim in both close LODs.
 import numpy as np
 dest=Path(__file__).parent/'textures'
 size=128
 y,x=np.indices((size,size),dtype=float)/(size-1)
 x=x*2-1;v=1-y
 def bump(cx,cy,wx,wy):
  return np.exp(-((x-cx)/wx)**2-((v-cy)/wy)**2)
 brow=bump(-.38,.60,.29,.055)+bump(.38,.60,.29,.055)
 cheeks=bump(-.52,.40,.31,.14)+bump(.52,.40,.31,.14)
 socket=bump(-.36,.53,.26,.055)+bump(.36,.53,.26,.055)
 face=.48*brow+.41*cheeks+.87*bump(0,.45,.16,.17)-.18*socket+.30*bump(0,.20,.34,.06)
 collar=np.exp(-((v-(.90-.14*(1-x*x)))/.022)**2)
 hem=np.exp(-((v-(.12+.043*np.cos(5*x)))/.026)**2)
 fabric=.30*collar+.28*hem
 for side in (-1,1):
  u=x*side
  for height,slope in [(.69,.22),(.40,-.19),(.18,.12)]:
   fabric+=.34*np.exp(-((v-height-slope*u-.03*np.sin(4*x))/.033)**2)*np.exp(-((u-.69)/.39)**2)
 hair=.18*np.cos(32*x+4*np.sin(v*4+x*3))+.09*np.sin(68*x+6*v)
 denim=.26*np.sin(23*v+4*x+2*np.sin(x*4))*np.exp(-((v-.48)/.25)**2)
 normal=Image.new('RGB',(size*2,size*2));orm=normal.copy()
 for idx,(height,occlusion,roughness) in enumerate([
     (face,.99-.18*socket-.16*(1-v)**3,.70+.13*(1-cheeks)-.08*brow),
     (fabric,.97-.20*collar-.24*hem-.13*(1-v)**2,.88+.06*np.cos(4*x+6*v)),
     (hair,.91+.06*hair,.69+.13*hair),
     (denim,.93-.24*np.exp(-((v-.35)/.09)**2),.90+.04*denim)]):
  dy,dx=np.gradient(height);norm=np.stack((-dx*2.6,dy*2.6,np.ones_like(x)),axis=-1)
  norm/=np.linalg.norm(norm,axis=-1,keepdims=True)
  where=(size*(idx%2),size*(idx//2))
  normal.paste(Image.fromarray(np.uint8(np.clip((norm*.5+.5)*255,0,255))),where)
  packed=np.stack([occlusion,roughness,np.zeros_like(x)],axis=-1)
  orm.paste(Image.fromarray(np.uint8(np.clip(packed*255,0,255))),where)
 normal.save(dest/'supporter-normal.png',optimize=True)
 orm.save(dest/'supporter-orm.png',optimize=True)

def downland():
 # Periodic irregular field boundaries, hedge shadows and wooded hollows.
 import numpy as np
 y,x=np.indices((512,512))*math.tau/512
 u=x/math.tau*9+.27*np.sin(y)+.12*np.sin(3*y+x)
 v=y/math.tau*7+.32*np.cos(x*2)+.18*np.sin(u*math.tau/9+y*2)
 ix=np.floor(u).astype(int)%9
 iy=np.floor(v+.37*(ix%3)).astype(int)%7
 boundary=np.minimum(np.abs((u+.5)%1-.5),np.abs((v+.37*(ix%3)+.5)%1-.5))
 palette=np.array([(100,112,78),(125,125,83),(106,117,78),(94,108,76),(121,131,94),(140,134,92)])
 fields=palette[np.random.default_rng(815).integers(0,len(palette),(7,9))[iy,ix]]
 grove=np.sin(2*x+np.sin(2*y))+.68*np.cos(3*y+x)+.14*np.sin(18*y+3*x)
 hedge=np.maximum(np.clip((.027-boundary)*45,0,1),np.clip((grove-1.10)*5,0,1))[...,None]
 grain=(2.7*np.sin(y*34+3*np.cos(x))+.9*np.cos(47*x))* (1-hedge[:,:,0])
 image=fields*(1-hedge)+np.array([63,81,61])*hedge+grain[:,:,None]
 Image.fromarray(image.astype('uint8')).save(out/'downland.jpg',quality=84,optimize=True)

supporter_badges()
supporter_relief()
if '--supporters-only' in sys.argv:sys.exit(0)
stand_prints()
if '--stands-only' in sys.argv:sys.exit(0)
downland()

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
 tyre=Image.new('RGB',panel.size,'#101820');td=ImageDraw.Draw(tyre)
 td.text((12,5),'TYRE TEMPERATURE   /   °C',font=ImageFont.truetype(font,19),fill='#bce4e4')
 for j,(label,temp) in enumerate([('FL',94),('FR',97),('RL',90),('RR',92)]):
  y=49+34*j
  td.text((14,y-6),label,font=ImageFont.truetype(font,18),fill='#c7d1d5')
  td.rectangle((58,y,295,y+11),fill='#26353e')
  td.rectangle((58,y,58+(temp-68)*7,y+11),fill=['#56c4c1','#f0ab56','#46a393','#59b8a5'][j])
  td.text((314,y-8),str(temp),font=ImageFont.truetype(font,20),fill='#e6edf0')
 for x0,x1,screen in [(.253,.448,panel),(.613,.784,tyre)]:
  rect=(int(w*x0),int(h*.284),int(w*x1),int(h*.392))
  photo.paste(screen.resize((rect[2]-rect[0],rect[3]-rect[1]),Image.Resampling.LANCZOS),rect)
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

def spa_panels():
 circuit='spa-francorchamps'
 barrier_print(circuit,['ARDENNES','EAU ROUGE','KEMMEL','BLANCHIMONT'])
 for key,caption in enumerate(['EAU ROUGE','ARDENNES','CIRCUIT DE SPA','BLANCHIMONT','FRITERIE  ·  GAUFRES']):
  im=Image.new('RGB',(768,96),'#21382e');d=ImageDraw.Draw(im)
  for j,colour in enumerate(['#171819','#eebd32','#bf3430']):
   d.polygon([(18+j*18,78),(30+j*18,18),(43+j*18,18),(31+j*18,78)],fill=colour)
  d.text((414,48),caption,anchor='mm',font=ImageFont.truetype(font,48),fill='#f2e7ce')
  save(im,circuit+('-sponsor-'+str(key) if key<4 else '-chalet'))
 timing_bank(circuit)
spa_panels()
if 'spa-francorchamps' in sys.argv:raise SystemExit
british_panels()
barrier_print('silverstone',['SILVERSTONE','BRITISH GP','NORTHAMPTONSHIRE','NEXUS'])
if __name__=='__main__' and 'silverstone' in sys.argv:
 timing_bank('silverstone')
 raise SystemExit
catch_fence()
im=Image.new('RGB',(256,256),(134,124,108));d=ImageDraw.Draw(im)
for i in range(20000):
 x=random.randrange(256);y=random.randrange(256);v=random.randrange(85,180);r=random.randrange(1,3);d.ellipse((x,y,x+r,y+r),fill=(v,int(v*.94),int(v*.82)))

# Match the long gantry fascia so the lettering keeps its printed proportions.
im=Image.new('RGB',(2048,100),(24,31,35));d=ImageDraw.Draw(im)
f=ImageFont.truetype(font,72)
d.text((1024,50),'NEXUS  /  MCP GRAND PRIX',font=f,anchor='mm',fill=(242,239,226))
for x in (42,1952):
 for col in range(3):
  for row in range(3):
   if (col+row)%2==0:d.rectangle((x+18*col,23+18*row,x+18*col+17,40+18*row),fill=(194,194,184))
save(im,'sign')
im=Image.new('RGB',(2048,96),'#131d29');d=ImageDraw.Draw(im)
bridge_font=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',78)
for x in (142,1906):
 for dx in (-38,0,38):
  d.polygon([(x+dx-21,72),(x+dx+5,22),(x+dx+22,22),(x+dx-4,72)],fill='#d7ac65')
d.text((1024,48),'LAS VEGAS   /   GRAND PRIX',font=bridge_font,anchor='mm',fill='#f3ecdd')
save(im,'strip-bridge')
# A two-metre repeat with a 22 cm stroke normal to the diagonal.
ink=Image.new('L',(512,192),0)
ImageDraw.Draw(ink).polygon([(24,192),(121,192),(377,0),(280,0)],fill=255)
hatch=Image.new('RGBA',(256,96),(185,186,181,255))
hatch.putalpha(ink.resize(hatch.size,Image.Resampling.LANCZOS))
save(hatch,'pit-hatch')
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
pebbles=texture([137,119,97],grit*12+7*ridge+3.5*macro+aggregate*13)
pebbles.save(out/'gravel.jpg',quality=89)
normal_map(ridge*.9+grit*.62+aggregate*.65,.35).save(out/'raked-normal.jpg',quality=91)
gravel_margin(Image.open(out/'gravel.jpg'))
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
