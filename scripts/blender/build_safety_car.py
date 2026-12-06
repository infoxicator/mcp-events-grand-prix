"""Race-scale GT, modelled from Aston Martin's Vantage S safety car press photos.
https://media.astonmartin.com/the-new-aston-martin-vantage-s-assumes-fia-safety-car-duties-in-formula-1/
Y is up and +Z is the nose, matching the game and its spray emitters.
"""
import math
import sys
import tempfile
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
root = Path(__file__).resolve().parents[2]


def finish(name, color, metallic, roughness, glow=0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1)
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    if glow:
        shader.inputs['Emission Color'].default_value = (*color, 1)
        shader.inputs['Emission Strength'].default_value = glow
    return mat


paint = finish('Podium green', (.008, .205, .151), .58, .25)
paint.node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value = .85
carbon = finish('Satin carbon', (.014, .019, .022), .35, .36)
glass = finish('Smoked glass', (.018, .035, .045), .43, .13)
glazing=glass.node_tree.nodes['Principled BSDF']
glazing.inputs['Alpha'].default_value=.76
glazing.inputs['Coat Weight'].default_value=.78
glazing.inputs['Coat Roughness'].default_value=.12
glass.use_backface_culling=True
alloy = finish('Machined alloy', (.15, .18, .19), .78, .31)
graphite = finish('Forged graphite', (.043,.052,.059),.70,.30)
lime = finish('Lime coachline', (.64, .9, .025), .23, .31)
white = finish('Fleet white', (.88, .92, .93), .1, .38)
led = finish('Daylight signatures', (.76, .91, 1), .18, .21, 2.1)
red = finish('Tail ribbon', (.82, .009, .006), .15, .24, 1.4)
lens = finish('Optical covers', (.065,.115,.14), .12,.18)
lens.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value=.14
rubber = finish('Road tyre', (.018, .019, .020), .01, .86)


def mesh(name, vertices, faces, material, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(vertices, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(material)
    for face in data.polygons:
        face.use_smooth = smooth
    return obj


def skin(name, rows, material, smooth=True):
    n = len(rows[0])
    faces = [(j*n+k, j*n+k+1, (j+1)*n+k+1, (j+1)*n+k)
             for j in range(len(rows)-1) for k in range(n-1)]
    return mesh(name, [p for row in rows for p in row], faces, material, smooth)


def bead(name, points, radius, material, facets=6):
    pts = [Vector(p) for p in points]
    rows = []
    for i, p in enumerate(pts):
        axis = (pts[min(i+1, len(pts)-1)] - pts[max(0, i-1)]).normalized()
        u = axis.cross(Vector((0, 1, 0))).normalized()
        v = axis.cross(u)
        rows.append([p + radius * (u*math.cos(math.tau*k/facets) + v*math.sin(math.tau*k/facets))
                     for k in range(facets+1)])
    return skin(name, rows, material)


def box(name, pos, dims, mat, bevel=.012):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    obj = bpy.context.object
    obj.name = name
    obj.scale = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    mod = obj.modifiers.new('Edge radius', 'BEVEL')
    mod.width = bevel
    mod.segments = 4
    mod.harden_normals = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def oval(name, center, radii, material, segments=24, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, location=center)
    obj=bpy.context.object
    obj.name=name
    obj.scale=radii
    obj.data.materials.append(material)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for face in obj.data.polygons:
        face.use_smooth=True
    return obj


def plate(name, outline, offset, material, radius=0, segments=3):
    points=[Vector(p) for p in outline]
    n=len(points)
    obj=mesh(name,points+[p+Vector(offset) for p in points],
             [tuple(reversed(range(n))),tuple(range(n,2*n))]+
             [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)], material)
    if radius:
        mod=obj.modifiers.new('Rolled edge','BEVEL')
        mod.width=radius
        mod.segments=segments
        bpy.context.view_layer.objects.active=obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


# Each half section runs from the tunnel floor across the outer sill and
# fender crown to the bonnet centre. Sample the wheel opening as a true arc.
stations = [  # longitudinal position, half width, centre height, shoulder height
    (-2.32,.81,.75,.74), (-2.18,.96,.86,.84), (-1.85,1.015,.92,.89),
    (-1.49,1.035,.91,.94), (-1.02,.99,.88,.88), (-.58,.947,.83,.79),
    (.18,.943,.82,.77), (.73,.969,.82,.81), (1.15,1.007,.79,.86),
    (1.49,1.026,.75,.87), (1.82,1.0,.70,.81), (2.12,.949,.63,.74), (2.30,.866,.59,.65)]
axles = (-1.49, 1.49)
stations_z = sorted({round(a[0]+(b[0]-a[0])*i/6,6) for a,b in zip(stations,stations[1:]) for i in range(7)} |
                    {round(axle + .382*math.cos(k*math.pi/40), 6) for axle in axles for k in range(41)})


def interpolate(z, table):
    for i,(a,b) in enumerate(zip(table, table[1:])):
        if z <= b[0]+.00001:
            t = max(0, (z-a[0])/(b[0]-a[0]))
            prev=table[max(i-1,0)]
            nxt=table[min(i+2,len(table)-1)]
            dz=b[0]-a[0]
            return tuple((1-t)**2*((1+2*t)*a[k]+t*dz*(b[k]-prev[k])/(b[0]-prev[0]))
                         +t*t*((3-2*t)*b[k]+(t-1)*dz*(nxt[k]-a[k])/(nxt[0]-a[0])) for k in range(1,len(a)))


def profile(z):
    return interpolate(z,stations)


def sweep(z, f):
    return .15*f*f*max(0, (z-1.82)/.48) - .09*f*f*max(0, (-z-1.85)/.47)


# The bumper returns connect the body edge to an open grille mouth and plate recess.
# Define half-perimeters from the top centre, around the cheek, to the lower centre.
grille=[(0,.578),(.42,.571),(.60,.546),(.69,.477),(.775,.39),(.806,.336),
        (.786,.292),(.709,.253),(.57,.236),(.32,.23),(0,.229)]
bumper_parts=[]
body_rows=[]
for side in (-1,1):
    rows=[]
    for z in stations_z:
        w,h,shoulder=profile(z)
        dist=min(abs(z-axle) for axle in axles)
        lip=.35+math.sqrt(max(0,.382**2-dist**2)) if dist<=.382001 else .19
        crown=shoulder+.018
        ring=[(.78,lip+.005),(.949,lip+.006),(.983,lip),(1,lip+.026),
              (.998,lip+.37*(shoulder-lip)),(.99,shoulder-.068),(.976,shoulder-.020),
              (.953,shoulder),(.91,crown-.003),(.85,crown),(.75,.48*h+.52*crown+.024),
              (.64,.6*h+.4*shoulder+.018),(.53,h+.023),(.45,h+.018),(.28,h+.007),(0,h)]
        rows.append([(side*f*w,y,z-sweep(z,f)) for f,y in ring])
    body_rows.append(rows)
    for axle in axles:
        arch=[]
        for i in range(49):
            t=math.pi*i/48
            z=axle+.382*math.cos(t)
            y=.35+.382*math.sin(t)
            arch.append([(side*x,y+dy,z) for x,dy in [(profile(z)[0]*.989,-.002),(.974,-.010),(.79,-.011)]])
        skin('Rolled wheelhouse liner',arch,carbon)
    for front,row in [(True,rows[-1]),(False,rows[0])]:
        outline=list(reversed(row[2:]))+[row[1],row[0],(0,.18,row[-1][2])]
        # Resample the outer perimeter by arc length to carry a continuous rolled lip.
        path=[Vector(v) for v in outline]
        lengths=[0.]
        for u,v in zip(path,path[1:]):
            lengths.append(lengths[-1]+(v-u).length)
        inner=[Vector((side*x,y,2.322-.175*x*x)) for x,y in grille] if front else [
            Vector((side*x,y,-2.338+.10*x*x)) for x,y in [(0,.593),(.28,.593),(.37,.576),(.405,.55),
            (.408,.51),(.406,.47),(.383,.445),(.35,.432),(.28,.429),(.18,.429),(0,.429)]]
        # Match corresponding quadrants of both loops (top, side, bottom).
        knots=[0,.22,.43,.53,.61,.68,.74,.81,.87,.94,1]
        cut=[k*lengths[-1] for k in knots]
        rim=[];edge=[]
        for d in sorted(set(lengths+cut)):
            i=next((i for i in range(len(path)-1) if d<=lengths[i+1]),len(path)-2)
            j=next((j for j in range(len(cut)-1) if d<=cut[j+1]),len(cut)-2)
            edge.append(path[i].lerp(path[i+1],(d-lengths[i])/(lengths[i+1]-lengths[i])))
            rim.append(inner[j].lerp(inner[j+1],(d-cut[j])/(cut[j+1]-cut[j])))
        direction=1 if front else -1
        layers=[]
        for t in [0,.22,.52,.79,1]:
            layers.append([a.lerp(b,t)+Vector((0,0,direction*.027*math.sin(math.pi*t))) for a,b in zip(edge,rim)])
        bumper_parts.append(skin('Painted fascia return',[r[::direction*side] for r in layers],paint))
        recessed=[Vector((v.x*.965,.50+(v.y-.50)*.89,v.z-direction*(.081 if front else .037))) for v in rim]
        skin('Intake throat' if front else 'Plate well',[rim,recessed],carbon)
        mesh('Cavity backing',recessed,[tuple(range(len(recessed)))],carbon)
    box('Sill blade', (side*.938,.177,-.02), (.10,.056,2.12), carbon)
    bead('Sill piping', [(side*.99,.196,-1.07),(side*.994,.192,.66),(side*.988,.218,1.07)], .009, lime)
    def flank_point(y,z,clearance=.003):
        # Interpolate the painted flank in both directions so the inlaid trim
        # follows the sculpted surface, including the gill's taper.
        i=next(i for i in range(len(stations_z)-1) if z<=stations_z[i+1])
        def width(row):
            for a,b in zip(row[2:8],row[3:9]):
                if a[1]<=y<=b[1]:
                    return abs(a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]))
            return abs(row[7][0])
        t=(z-stations_z[i])/(stations_z[i+1]-stations_z[i])
        return (side*((1-t)*width(rows[i])+t*width(rows[i+1])+clearance),y,z)

    seam=[(.767,-.73),(.63,-.71),(.34,-.63),(.256,-.57),(.246,.55),
          (.270,.67),(.39,.77),(.665,.84)]
    contour=[]
    for (ya,za),(yb,zb) in zip(seam,seam[1:]):
        contour.extend(flank_point(ya+(yb-ya)*k/8,za+(zb-za)*k/8) for k in range(8))
    bead('Door shutline',contour,.003,carbon)
    gill=[(.996,.669,.737),(.91,.678,.734),(.67,.689,.723),(.35,.689,.705),(.20,.690,.696)]
    skin('Side strake intake',[[flank_point(y,z,.004) for y in (low,high)] for z,low,high in gill],carbon)
    bead('Strake spear',[flank_point(high-.003,z,.009) for z,_,high in gill],.006,alloy)
    box('Flush handle',flank_point(.73,-.56),(.012,.021,.14),carbon,.005)
    bead('Mirror arm', [(side*.80,.88,.46),(side*.965,.96,.40)], .022, carbon)
    oval('Mirror fairing',(side*1.015,.973,.401),(.122,.055,.113),paint)
    oval('Mirror glass',(side*1.015,.974,.340),(.105,.041,.049),alloy)

# Weld the two halves along the bonnet spine so the reflected sky crosses it continuously.
rows=[left[:-1]+right[::-1] for left,right in zip(*body_rows)]
shell=skin('Clamshell and quarter panels', [list(reversed(row)) for row in rows],paint)
bpy.ops.object.select_all(action='DESELECT')
for part in [shell,*bumper_parts]:
    part.select_set(True)
bpy.context.view_layer.objects.active=shell
bpy.ops.object.join()
bm=bmesh.new()
bm.from_mesh(shell.data)
bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.00004)
bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:])
bm.to_mesh(shell.data)
bm.free()

# Continuous greenhouse. The rails also define the glass edges and give the
# windscreen its rake. Pillars are surfaces of the same shell as the windows.
canopy = [(-1.69,.69,.891,.57,.916),(-1.32,.78,.866,.55,1.065),
          (-.86,.805,.837,.595,1.255),(-.60,.808,.83,.614,1.30),
          (-.18,.813,.828,.623,1.323),(.12,.816,.829,.625,1.305),
          (.25,.821,.83,.622,1.267),(.83,.807,.812,.714,.865),(.90,.76,.813,.67,.834)]
# Adjacent panels share vertices and normals across material seams.
cabin_rows=[]
cabin_z=sorted({round(a[0]+(b[0]-a[0])*k/8,6) for a,b in zip(canopy,canopy[1:]) for k in range(9)})
for z in cabin_z:
    w,b,r,t=interpolate(z,canopy)
    half=[(w,b,z),(w-.018,b+.025,z),((w+r)/2,(t+b)/2+.010,z),
          (r+.020,t-.028,z),(r,t,z)]
    half.extend((r*f,t+.035*(1-f*f),z) for f in [.87,.73,.56,.39,.19])
    cabin_rows.append(half+[(0,t+.035,z)]+[(-x,y,z) for x,y,z in reversed(half)])
cabin=skin('Glazed fastback',cabin_rows,glass)
cabin.data.materials.append(paint)
cabin.data.materials.append(carbon)
for poly in cabin.data.polygons:
    i,j=divmod(poly.index,20)
    band=min(j,19-j)
    z=(cabin_z[i]+cabin_z[i+1])*.5
    pillar=band<=3 and (z<-.85 or band==3 or z>.78)
    poly.material_index=1 if band==0 or pillar or (band>=4 and -.83<z<.23) else 2 if band<3 and -.55<z<-.48 else 0

# Dark parcel shelf masks the body skin beneath the glazing. Cabin fittings
# share the existing opaque finishes in the game export.
liner=[]
for z in (-1.36,-1.06,-.68,-.30,.14,.48,.70):
    w,base,_,_=interpolate(z,canopy)
    h=profile(z)[1]
    liner.append([(f*(w-.052),h+.027-.009*f*f,z) for f in (1,.8,.5,0,-.5,-.8,-1)])
skin('Cockpit liner',liner,carbon)
for side in (-1,1):
    # Backrest wings curl forward around the shoulders. The head restraint
    # grows from the same shell and tapers into a rounded rectangular crown.
    seat=[]
    for h,w,d,z in [(.846,.174,.063,-.25),(.947,.196,.072,-.29),(1.035,.218,.068,-.32),
                     (1.077,.177,.058,-.35),(1.096,.110,.052,-.36),
                     (1.162,.102,.049,-.384),(1.190,.087,.041,-.392),(1.194,.018,.012,-.392)]:
        ring=[]
        for k in range(17):
            a=-k*math.tau/16
            x=math.copysign(abs(math.cos(a))**.64,math.cos(a))
            back=math.copysign(abs(math.sin(a))**.65,math.sin(a))
            wing=.06*x*x if h<1.085 else 0
            ring.append((side*.35+x*w,h,z+d*back+wing))
        seat.append(ring)
    skin('Bucket seat shell',seat,carbon)
skin('Dash brow', [[(x,y,z-(x/.71)**2*.085) for z,y in
      [(.29,.863),(.32,.925),(.37,.950),(.50,.947),(.63,.909),(.72,.848)]]
      for x in [-.71,-.58,-.34,0,.34,.58,.71]],carbon)
bead('Steering rim',[(-.34+.147*math.cos(a),.985+.125*math.sin(a),.222+.038*math.sin(a))
                     for a in [math.tau*i/24 for i in range(25)]],.014,carbon,8)
bead('Rear roll hoop',[(-.65,.876,-.64),(-.57,1.153,-.686),(-.49,1.211,-.70),
                       (.49,1.211,-.70),(.57,1.153,-.686),(.65,.876,-.64)],.021,graphite,8)

def width_at(y):
    for (x0,y0),(x1,y1) in zip(grille,grille[1:]):
        if y0>=y>=y1:
            return x0+(x1-x0)*(y-y0)/(y1-y0)
    return 0

# Thin formed vanes nest inside the mouth, ahead of the radiator screen.
for y in [.263,.305,.350,.397,.444,.491,.53]:
    w=width_at(y)*.965
    rows=[]
    for k in range(33):
        f=k/16-1
        x=w*f
        cy=y+.016*(1-f*f)
        z=2.299-.175*x*x
        rows.append([(x,cy+dy,z+dz) for dy,dz in [(0,-.032),(.012,-.019),(.008,-.003),(.003,0),(-.002,-.003)]])
    skin('Formed dark chrome vane',rows,alloy)
for i in range(-23,24):
    x=i*.033
    rows=[]
    for k in range(30):
        y=.249+k*.0105
        if abs(x)<width_at(y)*.952:
            z=2.258-.175*x*x
            rows.append([(x-.002,y,z),(x+.002,y,z)])
    if len(rows)>1:
        skin('Radiator screen wires',rows,carbon)
for i in range(15):
    y=.255+i*.02
    w=width_at(y)*.949
    skin('Radiator screen weft',[[(w*f,y+dy,2.257-.175*(w*f)**2) for f in [k/12-1 for k in range(25)]] for dy in [-.0015,.0015]],carbon)
for s in (-1,1):
    lip=[(s*x,.17+.02*x*x,z) for x,z in [(0,2.38),(.28,2.368),(.57,2.347),(.72,2.32),
        (.82,2.275),(.91,2.20),(.961,2.09),(.975,1.99)]]
    skin('Splitter tray',[[(x,y+dy,z-dz) for x,y,z in lip] for dy,dz in
         [(-.018,.25),(-.018,.012),(-.011,0),(.003,0),(.015,.015),(.021,.21)]],carbon)
    bead('Splitter edge',[(x,y+.005,z) for x,y,z in lip],.006,lime,8)
    # Set the teardrop lens and guides on the actual crown of the wing.
    def on_wing(f,z,clearance):
        w,h,shoulder=profile(z)
        crown=[(.64,.6*h+.4*shoulder+.018),(.75,.48*h+.52*(shoulder+.018)+.024),(.85,shoulder+.018),(.91,shoulder+.015),(.953,shoulder)]
        for (fa,ya),(fb,yb) in zip(crown,crown[1:]):
            if f<=fb:
                y=ya+(yb-ya)*(f-fa)/(fb-fa)
                return (s*f*w,y+clearance,z-sweep(z,f))
    lamp=[(1.80,.873,.89),(1.87,.815,.922),(2.01,.756,.939),
          (2.16,.687,.937),(2.265,.677,.837),(2.28,.701,.786)]
    skin('Graphite lamp bucket',[[on_wing(lo+(hi-lo)*k/8,z,.008) for k in range(9)]
                          for z,lo,hi in lamp],carbon)
    for edge in [1,2]:
        bead('Headlamp gasket',[on_wing(row[edge],row[0],.013) for row in lamp],.009,carbon,8)
    for z,f in [(2.075,.843),(2.165,.839)]:
        x,y,pz=on_wing(f,z,.019)
        oval('Projector bezel',(x,y,pz),(.035,.010,.044),alloy)
        oval('Projector optic',(x,y+.005,pz+.008),(.024,.009,.032),graphite)
        oval('Projector hotspot',(x,y+.013,pz+.013),(.013,.003,.015),led)
    bead('Daylight light blade',[on_wing(lo+(hi-lo)*f,z,.020) for (z,lo,hi),f in
         zip(lamp,[.52,.76,.84,.82,.68,.36])],.008,led,10)
    skin('Headlamp cover',[[on_wing(lo+(hi-lo)*k/8,z,.015+.029*math.sin(math.pi*k/8))
                           for k in range(9)] for z,lo,hi in lamp],lens)
    badge=[(s*x,y,z) for x,y,z in [(0,.611,2.253),(.123,.623,2.222),(.116,.630,2.205),
                                     (.041,.626,2.212),(0,.620,2.216)]]
    plate('Wings emblem',badge,(0,.002,0),alloy)
    for k in range(3):
        z=1.04+.088*k
        bead('Bonnet extractor',[(s*.32,profile(z)[1]+.024,z),(s*.51,profile(z)[1]+.032,z-.03)],.016,carbon)
    tail_profile=[(0,.731,-2.353),(.36,.734,-2.344),(.61,.75,-2.320),
                  (.77,.771,-2.288),(.86,.792,-2.235),(.926,.809,-2.146),(.951,.813,-2.078)]
    ribbon=[(s*x,*interpolate(x,tail_profile)) for x in [.951*k/24 for k in range(25)]]
    bead('Tail lamp surround',ribbon,.026,carbon,12)
    bead('Tail ribbon',[(x,y+.004,z-.021) for x,y,z in ribbon],.011,red,12)
    # A continuous rising black valance wraps around both pairs of outlets.
    valance=[]
    for i in range(25):
        f=i/24
        x=s*.83*f
        z=-2.382+.125*f**3
        top=.350+.077*math.exp(-((f-.79)/.18)**2)-.061*f**6
        valance.append([(x,y,z+dz) for y,dz in [(.167,.155),(.179,.001),(.194,-.009),
                       ((.197+top)/2,-.003),(top,.006),(top+.014,.020),(top+.011,.090)]])
    skin('Sculpted rear valance',valance,carbon)
    plate('Swan neck pylon',[(s*.51,y,z) for y,z in [(.85,-2.03),(.89,-2.16),(1.103,-2.165),
          (1.105,-2.245),(1.145,-2.23),(1.146,-2.113),(1.116,-2.083)]],(s*.038,0,0),carbon,.009)
    plate('Swept wing endplate',[(s*.872,y,z) for y,z in [(1.11,-2.06),(1.145,-2.12),
          (1.16,-2.38),(1.056,-2.35),(1.034,-2.248)]],(s*.016,0,0),carbon,.008)
    for x in [.58,.725]:
        rings=[(-2.225,.055),(-2.393,.062),(-2.399,.057),(-2.399,.050),(-2.378,.048)]
        rows=[[(s*x+r*math.cos(i*math.tau/28),.294+r*math.sin(i*math.tau/28),z)
               for i in range(29)] for z,r in rings]
        skin('Rolled exhaust finisher',rows[:4],alloy)
        skin('Soot-lined tube',rows[3:],carbon)
        mesh('Dark exhaust bore',rows[-1][:-1],[tuple(range(28))],carbon)

rows=[]
for i in range(33):
    x=(i/16-1)*.877
    section=[]
    for upper in [True,False]:
        for k in (range(17) if upper else range(16,-1,-1)):
            t=(1-math.cos(k*math.pi/16))*.5
            camber=.025*math.sin(math.pi*t)+.030*t
            thickness=.050*math.sqrt(t)*(1-t)
            section.append((x,1.063+camber+(1 if upper else -1)*thickness+.018*(x/.877)**2,
                            -2.054-.275*t-.044*(x/.877)**2))
    rows.append(section)
skin('Cambered rear aerofoil',rows,carbon)
for x in [-.47,-.25,0,.25,.47]:
    plate('Diffuser channel',[(x,y,z) for y,z in [(.14,-2.02),(.147,-2.414),(.250,-2.397),(.235,-2.00)]],
          (.018,0,0),carbon,.004)
bead('Valance coachline',[(x,.202+.025*(abs(x)/.79)**2,-2.387+.12*abs(x/.83)**3) for x in [i*.079 for i in range(-10,11)]],.007,lime)
oval('Beacon shoe',(0,1.355,-.19),(.47,.032,.116),carbon,40)
oval('Lightbar black chassis',(0,1.381,-.19),(.515,.033,.124),carbon,40)
oval('Polycarbonate lightbar dome',(0,1.395,-.19),(.514,.042,.125),lens,40)

def lettering(name, location, normal, size):
    up=Vector((0,1,0))
    n=Vector(normal).normalized()
    bpy.ops.object.text_add(location=location)
    obj=bpy.context.object
    obj.data.body=name
    obj.data.align_x='CENTER'
    obj.data.align_y='CENTER'
    obj.data.size=size
    if door_font:
        obj.data.font=door_font
    else:
        obj.data.shear=.24
    obj.data.space_character=1.06
    obj.data.resolution_u=3
    obj.rotation_euler=Matrix((up.cross(n),up,n)).transposed().to_euler()
    obj.data.materials.append(white)
    bpy.ops.object.convert(target='MESH')
    if normal[0]:
        # Conform the ink to the curved door along its full length.
        world=obj.matrix_world.copy()
        local=world.inverted()
        for vert in obj.data.vertices:
            point=world @ vert.co
            point.x=normal[0]*(profile(point.z)[0]*.997+.008)
            vert.co=local @ point

font_path=Path('/System/Library/Fonts/Supplemental/Arial Bold Italic.ttf')
door_font=bpy.data.fonts.load(str(font_path)) if font_path.exists() else None
for s in [-1,1]:
    lettering('SAFETY CAR',(s*.947,.54,-.15),(s,0,.015),.203)
box('Rear identification panel',(0,.505,-2.309),(.73,.117,.012),carbon,.018)
lettering('SAFETY CAR',(0,.505,-2.318),(0,0,-1),.117)


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.join()
    obj=bpy.context.object
    obj.name=name
    return obj


# Author one road wheel around its true axle and share its mesh across four nodes.
def lathe(name, rings, material):
    rows=[]
    for x,r in rings:
        rows.append([(x,r*math.cos(k*math.tau/56),r*math.sin(k*math.tau/56)) for k in range(57)])
    return skin(name,rows,material)

parts=[lathe('Tyre',[(-.115,.235),(-.125,.305),(-.108,.337),(-.078,.35),
                     (.078,.35),(.108,.337),(.125,.305),(.115,.235)],rubber),
       lathe('Barrel',[(.110,.253),(.125,.246),(.126,.225),(.093,.221)],graphite),
       lathe('Brake disc',[(.062,.198),(.063,.210),(.067,.213),(.068,.055)],alloy),
       lathe('Centre cap',[(.119,.055),(.135,.051),(.137,.001)],alloy)]
for k in range(10):
    a=k*math.tau/10
    # A common forged stem divides into two tapering branches.
    for branch in [-1,1]:
        points=[(.118,.047,a-.115),(.118,.047,a+.115),(.112,.135,a+.088),
                (.121,.239,a+.10+branch*.12),(.121,.24,a+.034+branch*.12),(.112,.133,a-.042)]
        parts.append(plate('Forged Y spoke',[(x,r*math.cos(t),r*math.sin(t)) for x,r,t in points],
                           (-.019,0,0),graphite,.002,1))
wheel=join(parts,'WheelFL')
for i,(name,x,z) in enumerate([('WheelFL',-.91,1.49),('WheelFR',.91,1.49),('WheelRL',-.91,-1.49),('WheelRR',.91,-1.49)]):
    obj=wheel if i==0 else wheel.copy()
    if i:
        bpy.context.collection.objects.link(obj)
    obj.name=name
    obj.location=(x,.35,z)
    obj.scale.x=1 if x>0 else -1
    # The fixed caliper clears the rotating spoke web.
    oval('Brake caliper',(x+math.copysign(.087,x),.35,z-.17),(.020,.085,.049),lime)


# Keep named, editable body parts in the native scene; batch only the game export.
amber=finish('Amber signal', (1,.38,.014), .15,.28,2.5)
for side,name in [(-1,'BeaconL'),(1,'BeaconR')]:
    cells=[oval('LED module',(side*(.073+i*.075),1.409,-.19),(.028,.016,.071*(1-.09*i)),amber,16,8) for i in range(6)]
    join(cells,name)
parts=list(bpy.context.scene.objects)
model=bpy.data.objects.new('Safety GT',None)
bpy.context.collection.objects.link(model)
for part in parts:
    part.parent=model
model.rotation_euler.x=math.pi/2
bpy.context.view_layer.update()
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        space=area.spaces.active
        space.shading.color_type='MATERIAL'
        space.overlay.show_overlays=False
        space.region_3d.view_rotation=Vector((4,-6,2.1)).to_track_quat('Z','Y')
        space.region_3d.view_location=(0,0,.62)
        space.region_3d.view_distance=7.4
bpy.ops.object.select_all(action='DESELECT')
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'scripts/blender/safety-gt.blend'),compress=True)
model.rotation_euler.x=0
bpy.context.view_layer.update()
# Separate the continuous glass and pillar surface only after saving the editable scene.
bpy.ops.object.select_all(action='DESELECT')
cabin.select_set(True)
bpy.context.view_layer.objects.active=cabin
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.separate(type='MATERIAL')
bpy.ops.object.mode_set(mode='OBJECT')
parts=list(model.children)
for mat in list(bpy.data.materials):
    static=[o for o in parts if o.name not in ('WheelFL','WheelFR','WheelRL','WheelRR','BeaconL','BeaconR')
            and o.active_material==mat]
    if static:
        join(static,mat.name)
    # Joined Blender object references are invalid after bpy.ops.object.join().
    parts=list(model.children)

sys.path.insert(0,str(Path(__file__).parent))
from pack_glb import pack
with tempfile.TemporaryDirectory() as tmp:
    raw=Path(tmp)/'safety-gt.glb'
    bpy.ops.export_scene.gltf(filepath=str(raw),export_yup=False,export_animations=False,export_texcoords=False)
    pack(raw,root/'src/race/assets/safety-gt.glb.gz')
