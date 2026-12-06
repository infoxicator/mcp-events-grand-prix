"""Silverstone buildings in surveyed station frames. Dimensions are metres."""
import math
import random
from mathutils import Vector

import bpy


ROOF, SOFFIT, GLAZING, GARAGE_WALL, THRESHOLD, PATH = range(6)
ATLAS_SIZE = 256
CELL_WIDTH, CELL_HEIGHT = 64, 32


def finish_uv(row, variant, corners):
    # Leave a gutter around each panel for mipmapped views of the Wing.
    return [((variant*CELL_WIDTH+3+u*(CELL_WIDTH-6))/ATLAS_SIZE,
             (row*CELL_HEIGHT+3+v*(CELL_HEIGHT-6))/ATLAS_SIZE) for u,v in corners]


def bake_finishes(mat):
    """Share a small venue atlas between the roof, glazing, garage and paths."""
    atlas = bpy.data.images.new('Silverstone venue finishes', ATLAS_SIZE, ATLAS_SIZE, alpha=True)
    pixels = []
    grit = random.Random(612)
    palettes = [(.59,.64,.67),(.35,.39,.43),(.33,.41,.46),(.45,.46,.48),(.41,.40,.37),(.46,.43,.36)]
    for y in range(ATLAS_SIZE):
        row = y//CELL_HEIGHT
        v = max(0,min(1,(y%CELL_HEIGHT-2.5)/(CELL_HEIGHT-6)))
        for x in range(ATLAS_SIZE):
            if row >= len(palettes):
                pixels.extend((0,0,0,0))
                continue
            variant = x//CELL_WIDTH
            u = max(0,min(1,(x%CELL_WIDTH-2.5)/(CELL_WIDTH-6)))
            grain = math.sin(u*math.tau*13)*math.cos(v*math.tau*7)
            tone = (1,.91,1.06,.96)[variant]
            alpha = 1
            if row == ROOF:
                joint = abs((u*3+.5)%1-.5)
                tone *= (1-.27*max(0,1-joint/.15))*(.96+.06*v+.025*grain)
            elif row == SOFFIT:
                joint = abs((u*4+.5)%1-.5)
                tone *= (.45+.55*v**.8)*(1-.23*max(0,1-joint/.16))
            elif row == GLAZING:
                pane = int(min(.999,u)*5)
                reflection = (1,.86,1.13,.93,1.04)[(pane+variant)%5]
                tone *= reflection*(.64+.43*v+.16*max(0,1-abs(v-.78)*15))
            elif row == GARAGE_WALL:
                joint = abs((u*3+.5)%1-.5)
                tone *= (.51+.45*u)*(.78+.22*v)*(1-.22*max(0,1-joint/.16))
                tone *= 1-.14*max(0,1-abs(v-.21)*26)+.032*grain
            elif row == THRESHOLD:
                tone *= (.68+.30*v)*(1-.16*max(0,1-abs(v-.84)*24))+.035*grain
            else:
                edge = min(v,1-v)
                alpha = min(1,edge*(4.5+.7*math.sin(u*math.tau*2)))
                alpha *= alpha*(3-2*alpha)
                tone = .77+.12*min(1,edge*6)+.15*grit.random()
            pixels.extend((*[channel*tone for channel in palettes[row]],alpha))
    atlas.pixels.foreach_set(pixels)
    atlas.pack()
    for name,roughness,metalness in [('WingFinish',.61,.17),('WingGlazing',.29,.29),
                                      ('GarageFinish',.86,.04),('AccessPath',.96,0)]:
        mat(name,(1,1,1),roughness,metalness)
        material = bpy.data.materials[name]
        nodes = material.node_tree.nodes
        shader = nodes.get('Principled BSDF')
        texture = nodes.new('ShaderNodeTexImage')
        texture.image = atlas
        material.node_tree.links.new(texture.outputs['Color'],shader.inputs['Base Color'])
        if name == 'AccessPath':
            material.node_tree.links.new(texture.outputs['Alpha'],shader.inputs['Alpha'])
            material.surface_render_method = 'BLENDED'


def landmarks(pt, sample, mat, face, box, rod, blob, spectator, ground, instance_box, prop):
    for name, colour in [('RoyalBlue',(.025,.09,.34)), ('Crimson',(.65,.018,.04)),
                         ('Portland',(.83,.82,.72)), ('RAFKhaki',(.19,.24,.19)),
                         ('OxfordSlate',(.035,.042,.044)), ('Brick',(.39,.14,.09)),
                         ('Marigold',(.36,.19,.058)), ('CanvasTeal',(.056,.118,.098)), ('PlazaStone',(.12,.115,.098))]:
        mat(name,colour,.67)
    for name,key in [('WingFascia','wing'),('HeritageSign','raf'),('TavernSign','pub'),('BusLivery','bus')]:
        mat(name,(1,1,1),tex='silverstone-'+key)
    mat('UnionJack',(1,1,1),tex='union-jack')
    mat('TelephoneSign',(1,1,1),tex='silverstone-telephone')
    mat('InnBoard',(1,1,1),tex='silverstone-inn')
    mat('DestinationBlind',(1,1,1),tex='silverstone-destination')
    mat('CoachBrass',(.70,.48,.19),.46,.25)
    mat('Windsock',(.95,.22,.025))
    mat('WindsockIvory',(.92,.89,.80))
    mat('BritanniaScreen',(.10,.15,.27),emission=1)
    mat('RollerRim',(.132,.157,.165),.49,.62)
    mat('RollerSpoke',(.088,.103,.117),.48,.65)
    mat('RollerCabin',(.136,.028,.041),.43,.34)

    mat('RollerCabinGlazing',(.105,.18,.204),.21,.52)
    mat('RollerCabinFrame',(.127,.14,.14),.44,.60)
    mat('ObservationSteel',(.062,.084,.093),.48,.57)
    mat('Casement',(.052,.073,.064),.19,.42)
    mat('PathGravel',(1,1,1),.98,tex='gravel')
    mat('FairgroundAsphalt',(1,1,1),.94,tex='asphalt-color')
    mat('PubRender',(1,1,1),.93,tex='pub-render')
    mat('PubSlate',(1,1,1),.72,.08,tex='pub-slate')
    mat('InteriorOak',(.077,.049,.028),.85)
    canvas=['CanvasOlive','CanvasSlate','CanvasNavy','CanvasSand','CanvasWine','CanvasPine']
    for name,color in zip(canvas,[(.112,.125,.075),(.078,.087,.089),(.040,.059,.084),
                                  (.244,.200,.133),(.146,.058,.065),(.060,.101,.078)]):
        mat(name,color,.96)

    def frame(station,offset,level=0):
        x,y,z=pt(station,offset);t=sample(station);tx,tz=t['tx'],t['tz']
        angle=math.atan2(tx,tz)
        def P(s,o,h):return x+tx*s-tz*o,y+level+h,z+tz*s+tx*o
        def B(s,o,h,length,width,height,m):
            box(P(s,o,h),(width,height,length),m,angle)
        def F(coords,m,uv=None):face([P(*q) for q in coords],m,uv)
        def R(a,b,r,m):rod(P(*a),P(*b),r,m,8)
        return P,B,F,R,angle

    def banner(F,s,o,y,length,h,m):
        F([(s-length/2,o,y),(s+length/2,o,y),(s+length/2,o,y+h),(s-length/2,o,y+h)],m,[(0,0),(1,0),(1,1),(0,1)])
    def flag(P,R,s,o,h):
        R((s,o,-2),(s,o,h+.2),.08,'Steel')
        def tip(k,v):
            t=k/12
            return P(s+4.5*t,o+t*.40*math.sin(7*t+s),h-2.25*v-.38*t+.19*t*math.sin(10*t))
        for k in range(12):
            face([tip(k,1),tip(k+1,1),tip(k+1,0),tip(k,0)],'UnionJack',[(k/12,0),((k+1)/12,0),((k+1)/12,1),(k/12,1)])

    rng=random.Random(1948)
    bake_finishes(mat)
    workshop = bpy.data.materials['WorkshopBack'].node_tree.nodes.get('Principled BSDF')
    workshop.inputs['Emission Strength'].default_value = .035
    mat('StandGalvanised',(.29,.33,.36),.64,.24)
    mat('StandZinc',(.36,.38,.39),.69,.21)
    mat('WingAluminium',(.77,.82,.85),.46,.17)
    mat('CrownZinc',(.26,.34,.41),.44,.31)
    mat('WingClerestory',(.12,.22,.28),.27,.31)
    mat('CourtyardPavers',(.107,.102,.083),.94)
    mat('SpinnerYellow',(.98,.69,.015),.32)
    mat('HaloCrimson',(.74,.018,.044),.32,emission=.8)
    mat('HaloBlue',(.04,.16,.74),.32,emission=.70)
    mat('OakTimber',(.10,.063,.042))
    mat('DarkEarth',(.27,.18,.10))
    def tree(P,s,o,foot,h):
        rod(P(s,o,foot),P(s+.16,o,foot+h*.70),h*.024,'Trunk',6)
        for k in range(3):
            a=k*math.tau/3+s
            blob(P(s+math.cos(a)*h*.11,o+math.sin(a)*h*.11,foot+h*(.70+.035*k)),
                 (h*.24,h*.27,h*.26),'Canopy'+str(int(abs(s))%4),seed=k)
    def access_path(points,width,landing=None):
        """Follow the field triangles and feather the gravel into the lawn."""
        spans=[math.dist(a,b) for a,b in zip(points,points[1:])]
        directions=[((b[0]-a[0])/span,(b[1]-a[1])/span) for a,b,span in zip(points,points[1:],spans)]
        sections=[]
        total=sum(spans)
        distance=0
        for i,((x,z),span) in enumerate(zip(points,spans)):
            count=math.ceil(span/2.5)
            tx,tz=directions[i]
            for j in range(count+(i==len(spans)-1)):
                along=j*span/count
                nx,nz=tx,tz
                if j==0 and i>0:
                    px,pz=directions[i-1]
                    length=math.hypot(tx+px,tz+pz)
                    nx,nz=(tx+px)/length,(tz+pz)/length
                adj=width*(.5+.037*math.sin((distance+along)*.23))
                edge=[]
                for side in (-1,1):
                    u=x+along*tx-side*nz*adj
                    v=z+along*tz+side*nx*adj
                    h=ground(u,v)-1.91
                    if landing is not None:
                        ramp=max(0,1-(total-distance-along)/8)
                        h+=(landing-h)*ramp
                    edge.append((u,h,v))
                sections.append(edge)
            distance+=span
        for i,((a,b),(c,d)) in enumerate(zip(sections,sections[1:])):
            face([a,c,d,b],'AccessPath',finish_uv(PATH,(i//7)%4,panel_uv),top=True)

    def xz(point):
        return point[0],point[2]

    # Rolled aluminium roof ribbons run continuously over all fourteen bays.
    # The leading edge flares towards the track as each long wing rises.
    def roof(d,t):
        wave=.52+.48*math.cos((d+60)*math.tau/176)
        return pt(d,-46+(29+3.3*wave)*t,15.6+.7*math.sin(d/70)+1.4*t+(2.0+4.8*wave)*t*t)
    def underside(d,t):
        x,y,z=roof(d,t)
        return x,y-.48,z
    panel_uv=[(0,0),(1,0),(1,1),(0,1)]
    for d in range(-394,-2+1,4):
        variant=((d+394)//28)%4
        for lo,hi in [(0,.48),(.48,.78),(.78,1)]:
            face([roof(d,lo),roof(d+4,lo),roof(d+4,hi),roof(d,hi)],'WingFinish',
                 finish_uv(ROOF,variant,[(0,lo),(1,lo),(1,hi),(0,hi)]),top=True)
        face([underside(d,.55),underside(d+4,.55),underside(d+4,1),underside(d,1)],
             'WingFinish',finish_uv(SOFFIT,variant,panel_uv))
        face([underside(d,1),underside(d+4,1),roof(d+4,1),roof(d,1)],'WingFinish',
             finish_uv(SOFFIT,variant,[(0,.62),(1,.62),(1,1),(0,1)]))
        def clerestory(st):
            p=roof(st,.74);return pt(st,-23.25,p[1]-pt(st)[1]-.10)
        ca,cb=clerestory(d),clerestory(d+4)
        face([pt(d,-23.25,16.16),pt(d+4,-23.25,16.16),cb,ca],'WingGlazing',finish_uv(GLAZING,variant,panel_uv))
        rod(ca,cb,.115,'WingAluminium')
        rod(pt(d,-23.20,16.10),ca,.085,'Steel')
    for i in range(14):
        d=-380+28*i;P,B,F,R,_=frame(d,0)
        B(0,-36,11.2,27.98,14,6.8,'Glass')
        B(0,-27,15.15,28,5.6,2.1,'Glass')
        variant=(i*3+i//4)%4
        F([(-13.96,-24.19,14.11),(13.96,-24.19,14.11),(13.96,-24.19,16.19),(-13.96,-24.19,16.19)],
          'WingGlazing',finish_uv(GLAZING,variant,panel_uv))
        for h in [14.25,15.0,16.23]:B(0,-24.15,h,28,.16,.12,'WingAluminium')
        for col in [-12,-6,0,6,12]:B(col,-24.1,15.25,.12,.12,2.1,'Steel')
        for end in [-12,12]:R((0,-25,8.2),(end,-22.3,14.0),.23,'Crimson')
        B(0,-20.6,15.44,28.0,1.35,2.66,'OxfordSlate')
        B(0,-19.88,16.82,28,.18,.16,'WingAluminium')
        if i in (3,7,10,12):banner(F,0,-19.88,14.20,27.3,2.48,'WingFascia')
        for j in (-9,0,9):
            variant=(i+j//9)%4
            # Face the existing partitions with panels that darken toward the garage backplate.
            for side in (-1,1):
                st=d+j+4.34+side*.146
                face([pt(st,o,h) for o,h in [(-33.78,.17),(-25.04,.17),(-25.04,4.18),(-33.78,4.18)]],
                     'GarageFinish',finish_uv(GARAGE_WALL,variant,panel_uv))
            face([pt(st,o,.112) for st,o in [(d+j-3.55,-27.8),(d+j+3.55,-27.8),
                                             (d+j+3.55,-24.87),(d+j-3.55,-24.87)]],
                 'GarageFinish',finish_uv(THRESHOLD,variant,panel_uv),top=True)
            face([pt(st,o,.205) for st,o in [(d+j-3.59,-24.90),(d+j+3.59,-24.90),
                                             (d+j+3.59,-24.40),(d+j-3.59,-24.40)]],
                 'GarageFinish',finish_uv(THRESHOLD,variant,[(0,.68),(1,.68),(1,1),(0,1)]),top=True)
    # The hospitality street behind the garages turns into the open infield.
    # Painted modules, glazing, overhanging decks and mullions share unit meshes.
    units=[(d,-72+(i%2)*7) for i,d in enumerate(range(-355,-89,33))]
    units += [(d,-196) for d in (-72,-39,-6,27,60)]
    units += [(d,-234) for d in (-42,-9,24,57)]
    for i,(d,offset) in enumerate(units):
        P,_,_,_,angle=frame(d,offset)
        x,y,z=P(0,0,0);base=ground(x,z)-2-y
        trim=('Crimson','CanvasTeal','RoyalBlue','Marigold')[i%4]
        shell='Portland' if i%3 else 'OxfordSlate'
        def module(st,o,h,length,width,height,material):
            instance_box(P(st,o,base+h),(width,height,length),material,angle)
        module(0,1,-.21,32.8,19,1.0,'PlazaStone')
        module(0,0,2.0,27,9,4.8,shell)
        module(0,0,4.32,27.8,9.8,.42,'OxfordSlate')
        module(-1,0,6.15,24,8.8,3.45,'Glass')
        module(-1,0,8.05,25.5,10.1,.50,'WingAluminium')
        module(-1,5.10,7.97,25.5,.12,.32,trim)
        module(-1,4.53,2.44,21,.12,1.6,'Glass')
        for st in (-12,-5,2,9):
            module(st,4.43,6.15,.23,.14,3.35,shell)
        module(13,0,6.05,2.2,7.5,3.4,shell)
        module(11,4.58,1.64,1.8,.14,2.8,'Glass')
        module(10.9,5.55,2.99,3.6,2.2,.14,trim)
    for d,o in [(-230,-92),(-134,-94),(-16,-258),(79,-216)]:
        P,_,_,_,_=frame(d,o)
        for st,off,h in [(-8,-2,12),(1,-5,14),(7,3,11),(-2,5,13)]:
            x,y,z=P(st,off,0)
            tree(P,st,off,ground(x,z)-2-y,h)
    # The venue plan shows pedestrian access between the hospitality areas.
    # Use the existing gravel atlas to connect the built terraces in the infield.
    access_path([xz(pt(d,o)) for d,o in [(-348,-83),(-286,-82),(-228,-80),(-164,-82),(-105,-79),(-72,-90)]],3.7)
    access_path([xz(pt(d,o)) for d,o in [(-69,-205),(-36,-206),(-19,-211),(13,-217),(43,-219),(60,-225)]],4.1)
    access_path([xz(pt(d,o)) for d,o in [(-19,-211),(-22,-216),(-24,-225)]],3.2)
    P,B,F,R,_=frame(-40,-15)
    for st in [-8,-3,2,7]:flag(P,R,st,6,12)
    P,B,F,R,_=frame(-40,18)
    for st in [-1.91,1.91]:
        for o in [-1.27,1.27]:R((st,o,.1),(st,o,15.9),.095,'Steel')
    for side in [-1,1]:
        banner(F,0,side*1.28,14.4,3.75,1.6,'UnionJack')
        for h in [2.25,14.28,16.05]:B(0,side*1.26,h,3.99,.23,.11,'WingAluminium')

    # Broad convex LED facade, a tracked wrap of 108 degrees, slightly flared
    # at the top. The tangent and screen centre are shared with the live show.
    x,y,z=pt(69,-105);pedestal=4;origin=(x,y+pedestal,z)
    bearing=math.atan2(-.10,1.0)
    radius=53
    def radial(theta,h,r):
        a=bearing+theta
        return x+r*math.sin(a),y+h,z+r*math.cos(a)
    def screen(theta,h,r=radius):return radial(theta,h+pedestal,r)
    for i in range(48):
        a=(i/48-.5)*2.4;b=((i+1)/48-.5)*2.4
        for low,high,r,m in [(-2-pedestal,6,48,'OxfordSlate'),(6,12,50,'Glass'),(12,14,53,'Portland'),(14,45,53,'BritanniaScreen'),(45,46.4,53,'Crimson'),(46.4,47.2,54,'White')]:
            face([screen(a,low,r),screen(b,low,r),screen(b,high,r),screen(a,high,r)],m,[(i/48,0),((i+1)/48,0),((i+1)/48,1),(i/48,1)])
        if i%4==0:rod(radial(a,-2,50.9),screen(a,13.8,50.9),.17,'WingAluminium')
    # A shallow elliptical dome rises from the ribbon. Alternating meridian
    # seams catch the light, converging on a small lantern and a slender mast.
    def dome(a,t):
        return screen(a,46.9+12.3*math.sin(t),53.7*math.cos(t))
    for k in range(80):
        a=k*math.tau/80;b=(k+1)*math.tau/80
        for j in range(8):
            lo=j*math.pi/16;hi=(j+1)*math.pi/16
            face([dome(a,lo),dome(b,lo),dome(b,hi),dome(a,hi)],'CrownZinc',top=True)
            if k%4==0:rod(dome(a,lo),dome(a,hi),.16,'WingAluminium',5)
        for lo,hi,r,m in [(45.85,46.12,54.15,'HaloBlue'),(46.63,46.94,54.15,'HaloCrimson')]:
            face([screen(a,lo,r),screen(b,lo,r),screen(b,hi,r),screen(a,hi,r)],m)
        # Continue the enclosure around the service side of the screen.
        if abs((a+b)/2-math.pi)<math.pi-1.17:
            face([screen(a,12,49),screen(b,12,49),screen(b,46.9,53),screen(a,46.9,53)],'Glass')
    blob((x,y+pedestal+59,z),(2.2,1.15,2.2),'WingAluminium')
    rod((x,y+pedestal+59,z),(x,y+pedestal+65.5,z),.17,'Steel',8)
    # Brick plinth, exhibition rotunda, radial paving bands and forecourt lamps.
    for i in range(64):
        a=i*math.tau/64;b=(i+1)*math.tau/64
        for r0,r1,h,m in [(0,43,-.03,'PlazaStone'),(43,51,0,'OxfordSlate'),(51,57,.03,'PlazaStone'),(57,60,.04,'PathGravel')]:
            face([radial(a,h,r0),radial(b,h,r0),radial(b,h,r1),radial(a,h,r1)],m,top=True)
        for lo,hi,r,m in [(-3,1.3,48,'Brick'),(1.3,11+pedestal,46,'Glass'),(11+pedestal,13.3+pedestal,47,'Portland')]:
            face([radial(a,lo,r),radial(b,lo,r),radial(b,hi,r),radial(a,hi,r)],m)
        if i%2==0:rod(radial(a,1.2,46.2),radial(a,10.9+pedestal,46.2),.16,'White')
        if i%7==0:
            rod(radial(a,-2,58),radial(a,6.1,58),.12,'Steel')
            blob(radial(a,6.2,58),(.6,.28,.6),'Portland')
    P,B,F,R,_=frame(69,-105)
    for k in range(24):
        a=k*math.tau/24;st=57*math.cos(a);o=57*math.sin(a)
        B(st,o,.35,3.5,2.7,.73,'PlazaStone')
        if k%3:tree(P,st,o,.72,6.0+k%4)
        else:flag(P,R,st,o,9)
        for j in range(4):
            t=a+rng.uniform(-.055,.055);r=rng.uniform(52,55)
            spectator(P(r*math.cos(t),r*math.sin(t),.06),1,t,'Spectator0',(6,7,10)[(j+k)%3])
    # Wheel rotates in world XY about its surveyed hub. Cabins remain level.
    x,y,z=pt(3495,-98);cy=y+45;wheel=(x,cy,z);wr=36
    def rim(a,depth):return x+wr*math.cos(a),cy+wr*math.sin(a),z+depth
    for dz in [-2.1,2.1]:
        for i in range(100):
            a=i*math.tau/100;b=(i+1)*math.tau/100
            rod(rim(a,dz),rim(b,dz),.26,'RollerRim')
            if i%4==0:rod((x,cy,z+dz),rim(a,dz),.15,'RollerSpoke')
            if i%4==2:rod(rim(a,dz),rim(b,-dz),.09,'RollerSpoke')
        for sign in [-1,1]:
            rod((x+sign*13,y-2,z+dz*4),(x,cy,z+dz),.78,'ObservationSteel',10)
            box((x+sign*13,y-.30,z+dz*4),(3.3,.54,3.3),'PlazaStone')
        rod((x-8.3,y+15,z+dz*3),(x+8.3,y+15,z+dz*3),.25,'ObservationSteel')
    rod((x,cy,z-3.1),(x,cy,z+3.1),1.3,'RollerRim',16)
    for i in range(25):
        xx,yy,zz=rim(i*math.tau/25,0)
        yy-=1.12
        # Faceted panoramic pod with a tapered belly and glazed upper body.
        def pod(j,w,d,h):
            a=math.tau*j/8+math.pi/8
            return xx+w*math.cos(a),yy+h,zz+d*math.sin(a)
        levels=[(1.09,1.51,-2.61),(1.45,1.95,-2.19),(1.48,1.97,-1.89),(1.43,1.89,-.53),(1.29,1.74,-.32)]
        for k,m in enumerate(['RollerCabin','RollerCabin','RollerCabinGlazing','RollerCabinFrame']):
            for j in range(8):
                face([pod(j,*levels[k]),pod(j,*levels[k+1]),pod(j+1,*levels[k+1]),pod(j+1,*levels[k])],m)
                if k==2:rod(pod(j,*levels[k]),pod(j,*levels[k+1]),.064,'RollerCabinFrame',5)
        face([pod(j,*levels[-1]) for j in reversed(range(8))],'RollerCabinFrame',[(.5+.5*math.cos(j*math.tau/8),.5+.5*math.sin(j*math.tau/8)) for j in reversed(range(8))])
        for side in (-1,1):
            for dx in (-.86,.86):rod((xx,yy+1.12,zz+side*2.1),(xx+dx,yy-.72,zz+side*1.72),.10,'RollerCabinFrame')
    # The observation wheel occupies a fairground terrace, with cabins, ticket
    # booths, crowd barriers, a striped carousel canopy and a wood-chip path.
    P,B,F,R,angle=frame(3495,-98)
    def terrace(a,scale,h):
        return P(48*math.cos(a)*scale,35*math.sin(a)*scale,h)
    for k in range(32):
        a=k*math.tau/32;b=(k+1)*math.tau/32
        for inner,outer,h,m in [(0,.88,-.52,'FairgroundAsphalt'),(.88,.92,-.51,'PlazaStone'),(.92,1,-.52,'OxfordSlate')]:
            face([terrace(a,inner,h),terrace(a,outer,h),terrace(b,outer,h),terrace(b,inner,h)],m,top=True)
        face([terrace(a,1,-.52),terrace(b,1,-.52),terrace(b,1,-.78),terrace(a,1,-.78)],'PlazaStone')
        bank=[]
        for t in (b,a):
            xx,_,zz=terrace(t,1.11,0);bank.append((xx,ground(xx,zz)-2.03,zz))
        face([terrace(a,1,-.78),terrace(b,1,-.78),*bank],'Grass',top=True)
        if k%4==0:
            st=45*math.cos(a);o=32*math.sin(a)
            if k%8==0:flag(P,R,st,o,9)
            else:tree(P,st,o,-.53,7)
    for k,(st,o,tint) in enumerate([(-30,13,canvas[5]),(-13,23,canvas[4]),(12,24,canvas[3]),(32,9,canvas[2]),(26,-18,canvas[1]),(-23,-19,canvas[0])]):
        B(st,o,.62,7,3.7,2.24,'OakTimber')
        B(st,o+1.89,1.32,6.31,.10,1.02,'InteriorOak')
        B(st,o+2.10,.90,7,.65,.14,'ObservationSteel')
        for u in (-3.36,-1.63,1.63,3.36):B(st+u,o+1.99,1.68,.09,.11,1.6,'ObservationSteel')
        for side in (-1,1):
            face([P(st-3.75,o+side*2.48,2.5),P(st+3.75,o+side*2.48,2.5),P(st+3.75,o,3.28),P(st-3.75,o,3.28)],tint,top=True)
        B(st,o+2.41,2.44,7.53,.10,.19,tint)
        for j in range(12):
            spectator(P(st+rng.uniform(-4,4),o+3.9+rng.uniform(0,3),-.51),1.,angle+rng.random()*5,'Spectator0',(6,7,10)[j%3])
    for k in range(58):
        a=rng.random()*math.tau;r=rng.uniform(.25,.79)
        spectator(terrace(a,r,-.50),1,angle+a,'Spectator0',(6,7,10)[k%3])
    for i in range(12):
        a=i*math.tau/12;b=(i+1)*math.tau/12
        R((44*math.cos(a),31*math.sin(a),-.6),(44*math.cos(a),31*math.sin(a),5.7),.11,'Steel')
        for j in range(5):
            def festoon(k):
                t=k/5
                return (44*((1-t)*math.cos(a)+t*math.cos(b)),31*((1-t)*math.sin(a)+t*math.sin(b)),5.65-1.2*math.sin(math.pi*t))
            R(festoon(j),festoon(j+1),.033,'OxfordSlate')
            blob(P(*festoon(j)),(.075,.085,.075),'CoachBrass')
    landing=terrace(-math.pi/2,.93,-.50)
    access_path([(515,725),(507,729),xz(landing)],4.1,landing[1])
    P,B,F,R,angle=frame(3470,-155)
    for i in range(24):
        a=i*math.tau/24;b=(i+1)*math.tau/24
        def carnival(t,r,h):return (r*math.cos(t),r*math.sin(t),h)
        F([carnival(a,11,4),carnival(b,11,4),(0,0,9)],canvas[4] if i%2 else canvas[3])
        if i%3==0:R(carnival(a,10,-2),carnival(a,10,4),.13,'ObservationSteel')
    # Heritage apron. Riveted barrel vault and glazed double-height watch room.
    P,B,F,R,angle=frame(4060,-64)
    B(0,0,-.75,72,64,1.6,'Concrete')
    landing=P(25,-31,.065)
    access_path([xz(pt(4205,-132)),xz(pt(4150,-126)),xz(pt(4109,-117)),
                 xz(pt(4088,-106)),xz(landing)],4.8,landing[1])
    # A low, broken field edge outside the fence adds depth to the Hangar
    # chase without masking the Heritage apron or filling the open airfield.
    for i,(d,o) in enumerate([(3930,-43),(3937,-43),(3943,-44),(3951,-47),(3959,-48),
                              (3976,-50),(3983,-51),(3993,-53),(4002,-55),(4011,-57)]):
        x,_,z=pt(d,o)
        h=.92+.22*math.sin(i*2.4)
        blob((x,ground(x,z)-1.76,z),(3.5+.8*math.sin(i*1.7),h,1.5+.4*math.cos(i*1.6)),
             'Canopy'+str(1+i//4%2),seed=i)
    for i in range(11):
        d=4120+i*7.9
        o=-132-4.8*math.sin(i*.28)
        x,_,z=pt(d,o)
        blob((x,ground(x,z)-1.48,z),(3.3+.35*(i%3),.78+.22*(i%3),2.35),
             'Canopy'+str(i//4%4),seed=i)
    for i in range(42):
        a=i*math.pi/42;b=(i+1)*math.pi/42
        def shell(s,t,r):return (s,r*math.cos(t),3+r*.64*math.sin(t))
        F([shell(-21,a,17),shell(21,a,17),shell(21,b,17),shell(-21,b,17)],'RAFKhaki')
        for st in range(-21,22,4):R(shell(st,a,17.10),shell(st,b,17.10),.14,'Steel')
        for st in [-21,21]:
            F([(st,17*math.cos(a),7.0),(st,17*math.cos(b),7.0),shell(st,b,17),shell(st,a,17)],'RAFKhaki')
    for side in [-1,1]:
        B(0,side*16.85,1.45,42,.4,3.2,'RAFKhaki')
        for end in [-21,21]:
            B(end,side*9.7,3.48,.32,14.5,7.1,'OxfordSlate')
            for j in range(8):B(end+.21*(1 if end>0 else -1),side*(3.1+1.83*j),3.46,.10,.11,7.0,'Steel')
            B(end*.79,0,3.45,.16,7.2,7.0,'OakTimber')
            B(end*.80,0,4.3,.18,5.6,1.25,'LoungeLight')
    for o in [-9,0,9]:R((-19,o,6.85),(-19,o+2,6.85),.12,'LoungeLight')
    banner(F,0,17.1,1.2,28,3.7,'HeritageSign')
    # Brass hinges, rivets and warm light spilling through the open door.
    for end in [-1,1]:
        for o in [-2.8,2.8]:
            R((end*21.24,o,.1),(end*21.24,o,6.93),.10,'Steel')
        for h in [1.35,4.8,6.55]:
            B(end*21.28,-8,h,.12,11.0,.065,'Steel')
            B(end*21.28,8,h,.12,11.0,.065,'Steel')
    # Follow the crown of the corrugated vault with each concentric band.
    for r,lift,m in [(6.4,.04,'RoyalBlue'),(4.45,.07,'White'),(2.15,.10,'Crimson')]:
        for k in range(48):
            a=k*math.tau/48;b=(k+1)*math.tau/48
            def badge(t):
                o=r*math.sin(t)
                return (r*math.cos(t),o,3+.64*math.sqrt(17**2-o**2)+lift)
            face([P(0,0,13.88+lift),P(*badge(a)),P(*badge(b))],m,top=True)
    P,B,F,R,_=frame(4117,-63)
    B(0,0,4.7,13,10,12,'Brick');B(0,0,11.1,17,14,.6,'White');B(0,0,13,12,9,3.2,'Glass')
    B(0,0,14.9,14,11,.55,'Portland')
    for o in [-6.8,6.8]:
        R((-8.4,o,12.6),(8.4,o,12.6),.085,'Steel')
        for s in range(-8,9,2):R((s,o,11.3),(s,o,12.6),.056,'Steel')
    for s in range(-6,7,2):B(s,4.55,13,.14,.15,3.3,'White')
    R((0,0,15),(0,0,23.3),.13,'Steel');R((-2,0,21.3),(2,0,21.3),.12,'Steel')
    for i in range(10):
        def sock(k,a):return (k*.60,1+.12*k+(.86-.05*k)*math.cos(a),22.7-.11*k+(.86-.05*k)*math.sin(a))
        for j in range(16):
            a=j*math.tau/16;b=(j+1)*math.tau/16
            F([sock(i,a),sock(i+1,a),sock(i+1,b),sock(i,b)],'Windsock' if i//2%2==0 else 'WindsockIvory',[(i/10,0),((i+1)/10,0),((i+1)/10,1),(i/10,1)])
    # Spitfire display: tapered monocoque, elliptical planform, tailplane and propeller.
    P,B,F,R,angle=frame(4027,-49)
    B(0,0,-.12,16,18,.64,'PlazaStone')
    for side in [-1,1]:
        flag(P,R,-6.6,side*7.8,6.6)
        for k in range(6):spectator(P(-5+k*1.8,side*7.7,.20),1.,angle+side*1.57,'Spectator0',k)
    stations=[(-5,.20,1.70),(-3,.45,1.65),(0,.73,1.65),(2,.70,1.70),(4.3,.55,1.74),(4.8,.08,1.74)]
    for (s,r,h),(t,v,j) in zip(stations,stations[1:]):
        for k in range(16):
            a=k*math.tau/16;b=(k+1)*math.tau/16
            F([(s,r*math.cos(a),h+r*math.sin(a)),(t,v*math.cos(a),j+v*math.sin(a)),(t,v*math.cos(b),j+v*math.sin(b)),(s,r*math.cos(b),h+r*math.sin(b))],'DarkEarth' if (s+1.4*math.cos(a))%5<2.4 else 'RAFKhaki')
    for sign in [-1,1]:
        for k in range(18):
            def wing(i,edge):
                t=i*math.pi/36
                return (.2+edge*1.65*math.cos(t)-.55*math.sin(t),sign*6.6*math.sin(t),1.42+.26*math.sin(t))
            F([wing(k,-1),wing(k,1),wing(k+1,1),wing(k+1,-1)],'DarkEarth' if (k+sign*2)%11<5 else 'RAFKhaki')
        for rad,lift,m in [(.82,.024,'RoyalBlue'),(.56,.035,'White'),(.30,.046,'Crimson')]:
            for j in range(24):
                def mark(t):
                    o=sign*4.1+rad*math.sin(t)
                    return (-.18+rad*math.cos(t),o,1.42+.26*abs(o)/6.6+lift)
                face([P(-.18,sign*4.1,1.42+.26*4.1/6.6+lift),P(*mark(j*math.tau/24)),P(*mark((j+1)*math.tau/24))],m,top=True)
        F([(-4.3,0,1.7),(-3,0,1.7),(-4,sign*2.2,1.9),(-4.8,sign*1.9,1.8)],'RAFKhaki')
        R((1,sign,1.45),(1.7,sign*1.3,.48),.10,'Steel')
        blob(P(1.7,sign*1.3,.4),(.42,.43,.2),'Dark')
    F([(-4.8,0,1.7),(-4.7,0,3.5),(-4.2,0,3.7),(-3,0,1.7)],'Crimson')
    blob(P(-.4,0,2.27),(.66,.63,1.02),'Glass')
    for i in range(3):
        a=i*math.tau/3
        R((4.7,0,1.74),(4.7,1.57*math.cos(a),1.74+1.57*math.sin(a)),.13,'OxfordSlate')

    blob(P(4.8,0,1.74),(.42,.42,.46),'SpinnerYellow')

    # Viewing mound and an open-platform double-decker.
    P,B,F,R,angle=frame(155,-70)
    # A shallow planted bank ties the raised bus stop into the surrounding lawn.
    B(0,0,-.06,50,29,.20,'CourtyardPavers')
    stair_half=2.7
    for a,b in [((-25,-14.5),(25,-14.5)),((25,-14.5),(25,14.5)),((25,14.5),(stair_half,14.5)),((-stair_half,14.5),(-25,14.5)),((-25,14.5),(-25,-14.5))]:
        bank=[]
        for st,o in [a,b]:
            x,_,z=P(st if abs(st)==stair_half else st*1.19,o*1.30,0);bank.append((x,ground(x,z)-2.05,z))
        face([P(*a,.035),P(*b,.035),bank[1],bank[0]],'Grass',top=True)
    for st in [-22,-18,-14,-10,9,13,17,21]:
        B(st,13.6,.22,3.9,1.1,.42,'Brick')
        for k in [-1,0,1]:
            blob(P(st+k*1.28,13.6,.72),(.89,.57,.72),'Canopy1',seed=k)
            for j in range(3):blob(P(st+k*1.28+j*.18,13.73,.99),(.14,.12,.14),'Marigold' if st<0 else 'Crimson')
    x,y,z=P(0,18.85,0);lawn=ground(x,z)-2-y
    bottom=lawn-.45
    for j in range(9):
        top=.04+(lawn-.04)*j/9
        o=14.5+j*4.35/9
        B(0,o+4.35/18,(bottom+top)/2,2*stair_half,4.35/9,top-bottom,'PlazaStone')
        face([P(s,v,top+.005) for s,v in [(-stair_half,o),(stair_half,o),
                                        (stair_half,o+4.35/9),(-stair_half,o+4.35/9)]],
             'GarageFinish',finish_uv(THRESHOLD,1,panel_uv),top=True)
        for side in (-1,1):
            B(side*(stair_half+.09),14.5+(j+.5)*4.35/9,(bottom+top)/2+.07,.22,4.35/9,top-bottom+.14,'OxfordSlate')
    # The landing leaves the stairs square before the path turns toward the pavilion.
    access_path([xz(P(0,18.57,0)),xz(P(-.30,20.1,0)),xz(P(-1.40,21.55,0)),xz(P(-3.0,22.20,0)),xz(P(-4.8,22.3,0)),
                 (-250,776),(-262,770),(-273,768),(-292,771),(-316,779),(-337,787)],5.4)
    for st,o in [(-24,17),(-17,18.5),(13,18),(21,17.5),(25,17)]:
        x,_,z=P(st,o,0)
        blob((x,ground(x,z)-1.45,z),(2.3,.89,1.33),'Canopy'+str(abs(st)%4),seed=st)
    for st in [-22,-16,0,17,22]:
        tree(P,st,-10,0,8+abs(st)%3)
    for st,o in [(-20.6,4.6),(-4.6,4.8),(0,1.4),(8,3.08),(17,-.23)]:
        spectator(P(st,o,.05),1.07,st,'Spectator0',6)
    for st in [-11,4]:flag(P,R,st,-5,7.0)
    P,B,F,R,angle=frame(144,-69)
    deck=pt(155,-70)[1]+.045-P(0,0,0)[1]
    prop('Routemaster',P(0,0,deck),angle)
    for side in (-1,1):
        F([(u*side,side*1.35,deck+h) for u,h in [(-4.52,2.74),(4.52,2.74),(4.52,3.27),(-4.52,3.27)]],
          'BusLivery',[(0,0),(1,0),(1,1),(0,1)])
    F([(5.12,o,deck+h) for o,h in [(1.1,2.76),(-1.1,2.76),(-1.1,3.25),(1.1,3.25)]],'DestinationBlind')
    P,B,F,R,angle=frame(153,-61)
    deck=pt(155,-70)[1]+.045-P(0,0,0)[1]
    prop('Kiosk',P(0,0,deck),angle)
    for side in (-1,1):
        F([(u*side,side*.593,deck+h) for u,h in [(-.48,2.17),(.48,2.17),(.48,2.37),(-.48,2.37)]],
          'TelephoneSign',[(0,0),(1,0),(1,1),(0,1)])
    P,B,F,R,angle=frame(165,-71)
    # Construct the wall around the openings, giving the casements a deep
    # stone reveal and an interior surface behind the glazing.
    B(0,0,2.56,14.84,7.88,6.86,'InteriorOak')
    for sign in (-1,1):
        o=sign*4.12
        B(0,o,.67,15,.28,1.72,'PubRender')
        B(0,o,4.76,15,.28,2.48,'PubRender')
        for st in [-6,-3,0,3,6]:
            B(st,o,2.52,1.47,.28,2.0,'PubRender')
        for st in (-7.15,7.15):B(st,o,2.52,.70,.28,2.0,'PubRender')
        for win in (-4.5,-1.5,1.5,4.5):
            B(win,sign*3.86,2.52,1.55,.09,2.01,'Casement')
            for edge in (-.79,.79):B(win+edge,sign*4.02,2.52,.11,.44,2.04,'InteriorOak')
            B(win+.29,sign*3.94,2.8,.29,.03,1.25,'InteriorOak' if win<0 else 'OakTimber')
            B(win,sign*4.24,1.53,1.78,.40,.14,'PlazaStone')
            for k in (-.72,0,.72):B(win+k,sign*4.17,2.52,.065,.09,1.99,'OakTimber')
            for h in (1.64,2.51,3.39):B(win,sign*4.17,h,1.51,.10,.054,'OakTimber')
        coords=[(-8,sign*4.91,5.95),(8,sign*4.91,5.95),(8,0,9.12),(-8,0,9.12)]
        face([P(*q) for q in coords],'PubSlate',[(0,0),(6,0),(6,3),(0,3)],top=True)
        B(0,sign*4.83,5.86,16,.21,.23,'OakTimber')
        R((-8,sign*4.98,5.87),(8,sign*4.98,5.87),.086,'ObservationSteel')
    for st in (-7.4,7.4):B(st,0,2.62,.24,8.25,6.75,'PubRender')
    R((-8.05,0,9.13),(8.05,0,9.13),.15,'OxfordSlate')
    B(-5.5,-1,8.5,1.42,1.3,3.6,'Brick')
    for h in (9.94,10.22):B(-5.5,-1,h,1.62,1.49,.15,'Brick')
    banner(F,0,4.43,4.48,12.8,1.36,'TavernSign')
    # A wrought-iron bracket and two short chains carry the inn's hanging sign.
    turn=math.radians(37)
    def bracket(u,v,h):
        return (6+u*math.sin(turn)-v*math.cos(turn),6.18+u*math.cos(turn)+v*math.sin(turn),h)
    R(bracket(-2.48,0,4.70),bracket(1.22,0,4.70),.074,'OxfordSlate')
    R(bracket(-2.48,0,3.82),bracket(0,0,4.70),.058,'OxfordSlate')
    for u in [-.86,.86]:R(bracket(u,0,4.70),bracket(u,0,4.36),.038,'Dark')
    box(P(*bracket(0,0,3.69)),(2.62,1.34,.15),'OakTimber',angle+turn)
    for side in [-1,1]:
        F([bracket(side*u,side*.080,h) for u,h in [(-1.27,3.06),(1.27,3.06),(1.27,4.32),(-1.27,4.32)]],'InnBoard',[(0,0),(1,0),(1,1),(0,1)])
    for s in [-5,0,5]:
        B(s,8,.78,2.5,1.0,.13,'RAFKhaki')
        for o in [7.2,8.8]:B(s,o,.46,2.5,.4,.11,'RAFKhaki')
        for dd in [-.87,.87]:
            for direction in [-1,1]:R((s+dd,8+direction*.87,-.06),(s+dd,8-direction*.58,.78),.083,'RAFKhaki')
    # Garden entrance under a projecting timber gable, with a tiled roof,
    # oak door, brass latch, lamp and the inn name across its bressummer.
    B(0,4.38,1.38,1.65,.20,2.77,'OakTimber')
    B(0,4.52,1.31,1.36,.12,2.58,'RAFKhaki')
    B(0,4.59,1.94,1.04,.045,.79,'Casement')
    for k in [-1,0,1]:B(k*.32,4.62,1.94,.044,.05,.8,'OakTimber')
    B(0,4.62,1.94,1.08,.05,.044,'OakTimber')
    blob(P(.47,4.64,1.10),(.085,.085,.07),'Marigold')
    for st in [-1.58,1.58]:
        R((st,6.38,.04),(st,6.38,3.42),.13,'OakTimber')
        face([P(st*1.20,4.28,3.24),P(st*1.20,6.72,3.24),P(0,6.72,4.43),P(0,4.28,4.43)],'OxfordSlate',top=True)
        R((st*1.2,6.74,3.23),(0,6.74,4.44),.11,'Portland')
    B(0,6.63,3.28,3.68,.20,.18,'OakTimber')
    for st in [-2.70,2.70]:
        B(st,4.39,2.72,.26,.22,.43,'OxfordSlate')
        B(st,4.52,2.72,.15,.09,.27,'CoachBrass')
        B(st,4.46,2.96,.32,.29,.09,'OxfordSlate')
    # Window boxes and the two clay chimney pots complete the garden elevation.
    for st in [-4.5,-1.5,1.5,4.5]:
        B(st,4.60,1.39,1.51,.48,.29,'Brick')
        for k in range(11):
            t=math.sin(st*13+k*2.9)
            blob(P(st-.63+k*.12,4.64+.10*t,1.54+.12*t),(.16+.04*t,.12,.19+.06*t),'Crimson' if k%5==1 else 'Marigold' if k%7==3 else 'Canopy1',seed=k)
    for st in [-5.92,-5.12]:
        R((st,-1,10.18),(st,-1,10.94),.25,'Brick')
    # Gable ends, diagonal oak braces and leaded casements in the garden front.
    for end in [-1,1]:
        st=end*7.54
        F([(st,-4.22,6),(st,4.22,6),(st,0,9.04)],'PubRender')
        for o in [-4.3,4.3]:R((st,o,6),(st,0,9.11),.16,'OakTimber')
        for o in [-2,0,2]:R((st,o,6),(st,o,9.05-abs(o)*.7),.10,'OakTimber')
    for st in [-9,9]:
        B(st,6,.31,1.35,6.5,.62,'Brick')
        for o in [3.8,5.2,6.6,8]:blob(P(st,o,.94),(.72,.73,1.0),'Canopy1',seed=int(o))
    for st in [-5,0,5]:
        for j,(o,facing) in enumerate([(7.16,-1),(8.84,1)]):
            spectator(P(st+.34,o,.515),.97,angle+facing*math.pi/2,'Spectator0',j)
    # Families pitch in groups around a winding gravel footpath. Each camp
    # has a different outlook and its own communal table, trees or flag.
    for site,offset,groups in [(3030,-72,5),(3340,-120,8)]:
        def path_offset(t):return offset+7*math.sin(t*.047)+.074*t
        length=groups*17
        if site==3340:
            # Meet the rear of the wheel terrace before the camp lane reaches its low wall.
            landing=frame(3495,-98)[0](-44,-5,-.50)
            access_path([xz(pt(site+t,path_offset(t))) for t in range(0,113,7)]+[xz(landing)],3.8,landing[1])
        else:
            access_path([xz(pt(site+t,path_offset(t))) for t in range(0,length,5)]+[xz(pt(site+length,path_offset(length)))],3.8)
        for group in range(groups):
            st=site+group*17+4
            for side in [-1,1]:
                o=path_offset(st-site)+side*rng.uniform(10,15)
                P,B,F,R,angle=frame(st,o)
                x,y,z=P(0,0,0);foot=ground(x,z)-1.95-y
                for j in range(4):
                    a=j*math.pi/2+rng.uniform(-.35,.35)+group
                    ss=st+6*math.cos(a);oo=o+7*math.sin(a)
                    # Rotate each pitch about its own centre.
                    center=pt(ss,oo);cx,_,cz=center
                    heading=angle+a+.5
                    def pitch(u,v,h):
                        return (cx+u*math.sin(heading)-v*math.cos(heading),ground(cx,cz)-1.94+h,cz+u*math.cos(heading)+v*math.sin(heading))
                    colour=canvas[(group+j+(side+1)//2)%len(canvas)]
                    kind=(group*3+j)%7
                    if kind==0:
                        prop('Motorhome',pitch(0,0,0),heading)
                        # The rough field is triangulated on a large grid. Put the
                        # tyre shadows on that surface independently of the level van.
                        for axle in (-1.80,1.74):
                            for sidewall in (-1.17,1.17):
                                pad=[]
                                for du,dv in [(-.59,-.34),(.59,-.34),(.59,.34),(-.59,.34)]:
                                    px,_,pz=pitch(axle+du,sidewall+dv,0)
                                    pad.append((px,ground(px,pz)-1.985,pz))
                                face(pad,'GarageContact',[(0,0),(1,0),(1,1),(0,1)],top=True)
                        for k in range(8):
                            def awning(i,v):
                                t=i/8
                                return pitch(4.4*t-2.2,1.20+v*2.18,2.50-.52*v-.29*math.sin(math.pi*t)*v-.065*math.sin(v*math.pi)+.055*v*math.cos(t*22+v*3))
                            face([awning(k,0),awning(k+1,0),awning(k+1,1),awning(k,1)],colour,top=True)
                            a0,a1=awning(k,1),awning(k+1,1)
                            face([a0,a1,(a1[0],a1[1]-.14,a1[2]),(a0[0],a0[1]-.14,a0[2])],colour)
                        for u in (-2.2,2.2):rod(pitch(u,3.38,0),pitch(u,3.38,1.98),.035,'Steel')
                    else:
                        hoop=kind in (1,3,5)
                        base=1.86 if kind==6 else .035
                        def fly(t,v):
                            # Fabric between poles pulls towards the ground at midspan.
                            profile=math.cos(v*math.pi/2) if hoop else 1-abs(v)
                            sag=(.14 if hoop else .31)*math.sin(t*math.pi)**2*profile
                            # Diagonal valleys end at the pole sleeves and pegged hem.
                            tension=.092*math.sin(math.pi*t)*math.sin(math.pi*abs(v))*math.cos(15*t+6*abs(v)+kind)
                            return pitch(-2.24+4.48*t,v*(1.76-.16*math.sin(t*math.pi)),base+1.68*profile-sag+tension)
                        for k in range(6):
                            for j in range(8):
                                v=-1+j/4
                                face([fly(k/6,v),fly((k+1)/6,v),fly((k+1)/6,v+.25),fly(k/6,v+.25)],colour,top=True)
                        for side_edge in (-1,1):
                            for k in range(6):
                                rod(fly(k/6,side_edge),fly((k+1)/6,side_edge),.033,'CanvasSlate',4)
                            for t in (0,1):
                                anchor=pitch((2*t-1)*2.65,side_edge*2.03,.018)
                                rod(fly(t,side_edge*.77),anchor,.014,'RAFKhaki',4)
                                rod(anchor,(anchor[0],anchor[1]+.09,anchor[2]),.034,'Steel',4)
                                if kind==6:rod(fly(t,side_edge),pitch((2*t-1)*2.24,side_edge*1.76,0),.048,'Steel')
                        if kind!=6:
                            for t in (0,1):
                                end=2*t-1
                                u=end*2.24
                                # Both entrances have an inset dark inner tent and two
                                # diagonal fabric returns that hold the zip partly open.
                                def door(points,material):
                                    mapped=[pitch(x,v,h) for x,v,h in points]
                                    a,b,c=map(Vector,mapped[:3])
                                    normal=(b-a).cross(c-a)
                                    outward=normal.x*math.sin(heading)+normal.z*math.cos(heading)
                                    face(mapped if outward*end>=0 else mapped[::-1],material)
                                for sign in (-1,1):
                                    inner=.52 if sign==end else .85
                                    door([(u,sign*1.76,.035),(u,sign*inner,.035),
                                          (u-end*.12,sign*.15,1.24),(u,0,1.70)],colour)
                                    door([(u-end*.12,sign*.15,1.24),(u,sign*inner,.035),
                                          (u-end*.23,sign*(inner+.18),.13)],'CanvasSlate')
                                door([(u-end*.33,-1.34,.04),(u-end*.33,1.34,.04),
                                      (u-end*.33,0,1.57)],'Dark')
                            for k in range(6):
                                rod(fly(k/6,0),fly((k+1)/6,0),.026,'RAFKhaki',4)
                B(0,0,foot+.69,2.4,1.0,.16,'OakTimber')
                for v in [-.87,.87]:
                    B(0,v,foot+.39,2.5,.40,.14,'OakTimber')
                    for u in [-.87,.87]:B(u,v/2,foot+.32,.13,1.4,.64,'OakTimber')
                spectator(P(1.5,.6,foot),1,angle,'Spectator0',8)
                if group%3==0:flag(P,R,3.2,0,foot+6)
                if side<0:tree(P,2,-11,foot,7.8+group%4)
    return dict(britanniaCenter=[origin[0],origin[1]+29.5,origin[2]],britanniaBearing=bearing,rollerCenter=wheel,rollerRadius=wr)
