"""Grandstand front-row centres in the exported station frame (+offset is driver's right).

Based on the operators' 2025 spectator plans (data/CIRCUITS-V2-SOURCES.md).
Bays share a single vertex-coloured mesh per architecture and row count.
"""
from dataclasses import dataclass
import math
import random

from fan_sections import TEAMS

import bpy
from mathutils import Vector

BAY = 8.4
PITCH = .86
COLUMNS = 12
BANK_RAIL_V = -.65
COVERED = ('wing', 'galleria', 'raidillon', 'endurance')


@dataclass(frozen=True)
class Stand:
    name: str
    d: int
    off: int
    bays: int
    rows: int
    style: str
    support: str = 'mixed'


SITES = {
    'spa-francorchamps': [
        Stand('Main Straight', 6880, -46, 10, 12, 'galleria', 'mclaren'),
        Stand('Main Straight south', 6760, -65, 8, 9, 'open'),
        Stand('Endurance', 535, -58, 13, 14, 'endurance'),
        Stand('Eau Rouge terraces', 688, -58, 7, 5, 'bank'),
        Stand('Les Combes', 2110, -70, 9, 9, 'open'),
        Stand('Bruxelles', 2790, -82, 7, 8, 'open'),
        Stand('Fagnes', 4300, -84, 7, 8, 'open'),
        Stand('Stavelot', 4670, -66, 7, 8, 'open'),
        Stand('Blanchimont', 6080, 60, 8, 8, 'open'),
        Stand('La Source', 142, -60, 5, 9, 'open'),
        Stand('Raidillon', 1066, -55, 12, 19, 'raidillon'),
        Stand('Kemmel bronze', 1710, -46, 6, 5, 'bank'),
        Stand('Pouhon', 3680, 65, 7, 10, 'open', 'ferrari'),
        Stand('Blanchimont bronze', 5800, 58, 6, 4, 'bank'),
        Stand('Bus Stop', 6420, -70, 6, 9, 'open'),
    ],
    'silverstone': [
        Stand('Hamilton Straight A', 5674, 43, 13, 14, 'wing', 'ferrari'),
        Stand('Hamilton Straight B', 5812, 39, 8, 10, 'open'),
        Stand('Abbey B', 110, -42, 6, 10, 'wing', 'mercedes'),
        Stand('Village A', 490, -47, 5, 8, 'open', 'aston'),
        Stand('Village B', 566, -55, 6, 10, 'wing', 'redbull'),
        Stand('The Loop', 676, 42, 4, 7, 'open'),
        Stand('Wellington Enclosure / Brooklands approach', 1520, 40, 4, 4, 'bank'),
        Stand('Luffield Corner', 1812, -54, 6, 10, 'wing', 'williams'),
        Stand('Luffield', 1938, -56, 6, 10, 'wing', 'williams'),
        Stand('Woodcote A', 2068, -48, 7, 10, 'wing'),
        Stand('National Pits Straight', 2332, -40, 7, 10, 'wing', 'aston'),
        Stand('Copse B', 2780, -57, 8, 10, 'wing', 'redbull'),
        Stand('Maggotts / Becketts viewing bank', 3450, -47, 4, 4, 'bank'),
        Stand('Becketts', 3690, -55, 9, 12, 'wing', 'mercedes'),
        Stand('Stowe', 4702, -65, 8, 10, 'open', 'mclaren'),
        Stand('Vale', 5142, -54, 6, 8, 'open'),
        Stand('Club Corner', 5458, -60, 9, 12, 'wing', 'ferrari'),
    ],
    'monza': [
        Stand('Gradinate Traguardo', 5634, 43, 11, 8, 'open', 'ferrari'),
        Stand('Laterale Destra', 136, -44, 9, 10, 'galleria', 'ferrari'),
        Stand('Centrale', 296, -41, 12, 14, 'galleria', 'ferrari'),
        Stand('Laterale Sinistra', 406, -39, 8, 10, 'galleria', 'ferrari'),
        Stand('Biassono 7', 635, -38, 6, 8, 'open', 'mercedes'),
        Stand('Alta Velocita', 850, 48, 6, 10, 'open', 'mercedes'),
        Stand('Prima Variante Esterna', 989, -91, 8, 10, 'open', 'mclaren'),
        Stand('Curva Grande prato', 1306, 46, 4, 4, 'bank'),
        Stand('Seconda Variante / Roggia', 2156, 62, 7, 8, 'open'),
        Stand('Lesmo 2 Interno', 2866, 65, 4, 7, 'open'),
        Stand('Serraglio', 3250, 41, 4, 7, 'open', 'redbull'),
        Stand('Ascari 3', 3880, 50, 5, 8, 'open'),
        Stand('Uscita Ascari A', 4170, 52, 6, 10, 'galleria', 'ferrari'),
        Stand('Ascari Esterna', 4110, -55, 5, 8, 'open', 'redbull'),
        Stand('Laterale Parabolica', 4922, -46, 9, 10, 'open', 'ferrari'),
        Stand('Gradinate Interno Parabolica', 5210, 50, 6, 5, 'bank', 'ferrari'),
        Stand('Parabolica Interna', 5434, 47, 6, 8, 'open', 'ferrari'),
        Stand('Vedano', 5534, -93, 5, 8, 'galleria', 'ferrari'),
    ],
}


def frame(site, sample, pt):
    s = sample(site.d)
    yaw = math.atan2(s['tx'], s['tz']) + math.copysign(math.pi / 2, site.off)
    x, _, z = pt(site.d, site.off)
    return x, z, math.cos(yaw), math.sin(yaw)


def local_bounds(site):
    if site.style == 'bank':
        return site.bays * BAY / 2 + 4.5, -4.5, site.rows * 1.48 + 5.2
    return site.bays * BAY / 2 + 1.8, -2.35, site.rows * PITCH + 1.45


def fan_zones(cid, sample, pt):
    # Bounds are in track X/Z metres and include the pole flags at both ends.
    zones=[]
    for site in SITES[cid]:
        if site.support=='mixed':continue
        cx,cz,cs,sn=frame(site,sample,pt)
        half,front,rear=local_bounds(site)
        corners=[(cx+cs*u-sn*v,cz-sn*u-cs*v) for u in (-half,half) for v in (front,rear)]
        xs,zs=zip(*corners)
        zones.append([TEAMS.index(site.support),math.floor(min(xs)),math.floor(min(zs)),
                      math.ceil(max(xs)),math.ceil(max(zs))])
    return zones


def footprint_distance(site, axes, x, z, sightline=False):
    cx, cz, cs, sn = axes
    dx, dz = x - cx, z - cz
    half, front, rear = local_bounds(site)
    if sightline:
        half += 3.5
        front = -abs(site.off)  # Extend to centreline to include the curved barrier at both ends.
    u, v = dx * cs - dz * sn, -dx * sn - dz * cs
    return math.hypot(max(0, abs(u) - half), max(0, front - v, v - rear))


def rise(style):
    return .34 if style == 'bank' else .64 if style == 'raidillon' else .52


def seat_x(column):
    return (column - (COLUMNS-1)/2) * .59


def surface_sampler(polygons):
    from mathutils.bvhtree import BVHTree
    vertices,faces=[],[]
    for poly in polygons:
        faces.append(tuple(range(len(vertices),len(vertices)+len(poly))))
        vertices.extend((x,-z,h) for x,h,z in poly)
    tree=BVHTree.FromPolygons(vertices,faces)
    def height(x,z):
        hit=tree.ray_cast((x,-z,150),(0,0,-1),300)[0]
        if hit is None:raise ValueError(f'No ground below ({x}, {z})')
        return hit.z
    return height


def bay_mesh(site, british, distant=False, horizon=False):
    # Local Blender X spans a bay, +Y goes up the rake, Z is height.
    verts, faces, colours, uvs = [], [], [], []
    covered=site.style in COVERED
    spa_grandstand=site.style in ('raidillon','endurance')
    step=rise(site.style)
    rear=site.rows*PITCH-.42
    top=(site.rows-1)*step
    # UV strips identify concrete, metal, profiled sheet, glass and seat polymer.
    # Within each strip UVs are projected metres for antialiased material detail.
    concrete=(.153,.157,.151) if british else (.183,.164,.143)
    steel=(.073,.089,.098)
    silver=(.108,.128,.139)
    sheet=(.32,.36,.39) if spa_grandstand else (.132,.149,.158) if british else (.113,.129,.117)
    glass=(.052,.085,.104) if british else (.051,.075,.069)
    seat=(.090,.113,.126) if site.style=='raidillon' else (.031,.080,.145) if site.style=='endurance' else (.025,.049,.079) if british else (.134,.030,.037)
    fascia=(.025,.042,.054) if british else (.030,.058,.044)
    def panel(points, tone):
        start=len(verts)
        verts.extend(points)
        faces.append(tuple(range(start,start+len(points))))
        n=(Vector(points[1])-Vector(points[0])).cross(Vector(points[2])-Vector(points[0])).normalized()
        kind=2 if tone==sheet else 3 if tone==glass else 1 if tone in (steel,silver) else 4 if tone==seat else 0
        for x,v,z in points:
            depth=max(0,min(1,(v+.3)/rear))
            canopy=(.12+.40*depth) if covered else 0.
            if covered and z>top+2 and n.z<-.4:canopy=.27+.17*depth
            if covered and v>rear-.2 and z>top+.6:canopy+=.10*min(1,(z-top)/2.8)
            face_light=.68+.32*max(0,n.z)
            if tone==seat:face_light=(.49 if n.z>.7 else .58+.33*max(0,min(1,(z%step)/.34)))
            gain=(1-canopy)*face_light
            if tone==glass:gain*=.84+.24*math.sin(x*1.6)+.28*max(0,z-top-1.)
            if tone==concrete and n.z>.9:gain*=.74+.26*min(1,abs((x+.295)%.59-.295)/.20)
            colours.append((tone[0]*gain*(1-.07*canopy),tone[1]*gain,tone[2]*gain*(1+.07*canopy),1))
            abscissa=v if abs(n.x)>.75 else x
            ordinate=v if abs(n.z)>.65 else z
            uvs.append((kind*32+8+abscissa,ordinate))

    def solid(bottom, top, tone):
        panel(bottom[::-1], tone)
        panel(top, tone)
        for k in range(len(top)):
            j = (k+1) % len(top)
            panel([bottom[k], bottom[j], top[j], top[k]], tone)

    def slab(x0, x1, v0, v1, h0, h1, tone, slope=0):
        bottom = [(x0,v0,h0),(x1,v0,h0),(x1,v1,h0+slope),(x0,v1,h0+slope)]
        solid(bottom, [(x,v,z+h1-h0) for x,v,z in bottom], tone)

    def beam(a, b, radius, tone):
        a,b = Vector(a),Vector(b)
        axis=(b-a).normalized()
        u=axis.cross(Vector((1,0,0)) if abs(axis.x)<.9 else Vector((0,1,0))).normalized()*radius
        v=axis.cross(u)
        ring=[u+v,-u+v,-u-v,u-v]
        solid([a+r for r in ring],[b+r for r in ring],tone)

    left,right=-BAY/2,BAY/2
    if site.style=='bank':
        # Mid-bay post. The site mesh joins these with rails following the rake.
        beam((0,BANK_RAIL_V,-.17),(0,BANK_RAIL_V,.82),.056,(.118,.083,.051))
        return verts,faces,colours,uvs
    for row in range(site.rows):
        v,h=row*PITCH,row*step
        tread=concrete if covered else silver
        # Thin folded steel deck leaves daylight through the modular undercroft.
        if distant:
            panel([(left,v-.42,h),(right,v-.42,h),(right,v+.44,h),(left,v+.44,h)],tread)
            panel([(left,v-.42,h-step),(right,v-.42,h-step),(right,v-.42,h),(left,v-.42,h)],tread)
        else:
            slab(left,right,v-.42,v+.44,h-(step if covered else .105),h,tread)
        if distant:
            top_step=h+step/2
            panel([(right-.52,v+.01,top_step),(right,v+.01,top_step),(right,v+.44,top_step),(right-.52,v+.44,top_step)],tread)
            panel([(right-.52,v+.01,h),(right,v+.01,h),(right,v+.01,top_step),(right-.52,v+.01,top_step)],tread)
            panel([(right-.52,v+.01,top_step+.009),(right,v+.01,top_step+.009),(right,v+.056,top_step+.009),(right-.52,v+.056,top_step+.009)],(.32,.224,.088))
        else:
            slab(right-.52,right,v+.01,v+.44,h,h+step/2,tread)
            slab(right-.52,right,v+.01,v+.056,h+step/2,h+step/2+.009,(.32,.224,.088))
        if horizon:
            # Below a pixel per seat, integrate the pan, seat back and gaps
            # into two row faces, keeping the outer seats and stair aisle.
            x0,x1=seat_x(0)-.20,seat_x(COLUMNS-1)+.20
            panel([(x0,v-.21,h+.37),(x1,v-.21,h+.37),(x1,v+.12,h+.34),(x0,v+.12,h+.34)],seat)
            panel([(x0,v+.12,h+.34),(x1,v+.12,h+.34),(x1,v+.19,h+.68),(x0,v+.19,h+.68)],seat)
        for col in range(0 if horizon else COLUMNS):
            x=seat_x(col)
            tint=seat
            # Moulded seat shell with curled shoulders and a shallow recessed pan.
            pan=[(x-.19,v-.21,h+.37),(x+.19,v-.21,h+.37),(x+.222,v+.12,h+.34),(x-.222,v+.12,h+.34)]
            panel(pan,tint)
            back=[pan[3],pan[2],(x+.215,v+.18,h+.62),(x+.16,v+.19,h+.68),(x-.16,v+.19,h+.68),(x-.215,v+.18,h+.62)]
            if distant:
                # At a one-pixel deck thickness both turned-in shoulder
                # corners share the outer silhouette of a single back panel.
                back=[back[j] for j in (0,1,3,4)]
            panel(back,tint)
        # One mounting rail beneath all the individual shells.
        slab(-3.52,3.52,v-.05,v+.08,h+.21,h+.32,steel)

    rear=site.rows*PITCH-.42
    top=(site.rows-1)*step
    for v,h in [(-.68,0),(rear,top)]:
        for x in [left+.11,0]:
            beam((x,v,h-.27),(x,v,h+1.00),.036,steel)
        for level in [.51,1.00]:
            beam((left,v,h+level),(right,v,h+level),.034,silver)
    if not covered:
        x=left+.11
        for v in (rear*.51,rear-.16):
            beam((x,v,-.32),(x,v,step*v/PITCH+.05),.074,steel)
            beam((x,v,-.20),(right-.1,v,step*v/PITCH-.12),.046,silver)
            if not distant:beam((right-.1,v,-.20),(x,v,step*v/PITCH-.12),.046,silver)
        beam((x,-.39,-.13),(x,rear,top-.10),.095,steel)
        return verts,faces,colours,uvs
    # Rear portal takes the cantilever load. Different roof sections yield the
    # shallow British wing and the Italian gallery's folded, raised leading edge.
    eave=top+3.1
    front=-1.99 if spa_grandstand else -1.42
    profile=[(front,eave+.45),(rear*.46,eave+1.03),(rear+.74,eave+.23)] if british else [
        (front,eave+.97),(rear*.26,eave+.62),(rear*.76,eave+.59),(rear+.74,eave+.25)]
    if spa_grandstand:
        # The Belgian stands have a thin, nearly level canopy supported
        # by a deep portal and truss rather than the folded Italian roof.
        profile=[(front,eave+.88),(rear*.51,eave+.78),(rear+.74,eave+.66)]
    for (a,ha),(b,hb) in zip(profile,profile[1:]):
        slab(left,right,a,b,ha,ha+.14,sheet,hb-ha)
        for x in [-2.8,0,2.8]:
            beam((x,a,ha+.15),(x,b,hb+.15),.026,silver)
    slab(left,right,front-.05,front+.10,profile[0][1]-.53,profile[0][1]+.17,fascia)
    slab(left,left+.036,front-.065,front-.051,profile[0][1]-.53,profile[0][1]+.17,steel)
    slab(left,right,rear+.19,rear+.28,top+.46,eave+.16,sheet)
    # Continuous sill and opaque mullions frame the inset commentary booths.
    slab(left+.23,right-.23,rear-.12,rear+.16,top+1.02,top+2.49,glass)
    slab(left+.16,right-.16,rear-.21,rear+.18,top+.92,top+1.04,steel)
    for x in (left+.30,-1.34,1.34,right-.30):
        slab(x-.032,x+.032,rear-.16,rear-.11,top+1.02,top+2.52,steel)
    # Deep fascia return, suspended luminaire trough, and boxed PA horns.
    for v,h in (profile[0],profile[1]):
        slab(left,right,v+.17,v+.28,h-.25,h-.08,steel)
    slab(-1.25,1.25,front+.23,front+.50,profile[0][1]-.32,profile[0][1]-.17,steel)
    slab(-1.19,1.19,front+.25,front+.48,profile[0][1]-.335,profile[0][1]-.322,(.32,.315,.272))
    beam((left+.27,front+.40,profile[0][1]-.65),(left+.27,front+.98,profile[0][1]-.19),.073,steel)
    x=left+.19
    if spa_grandstand:
        portal=(.48,.50,.49)
        beam((x,rear-.18,-.16),(x,rear-.18,eave+.66),.24,portal)
        beam((x,rear-.18,top*.35),(x,front+.45,eave+.33),.18,portal)
        beam((left,front+.4,eave+.35),(right,front+.4,eave+.35),.15,portal)
    beam((x,rear+.05,-.2),(x,rear+.05,eave+.21),.12,steel)
    beam((x,rear+.05,top+.70),(x,rear*.51,eave-.35),.082,steel)
    def chord(v):
        for (a,ha),(b,hb) in zip(profile,profile[1:]):
            if v<=b:return ha+(hb-ha)*(v-a)/(b-a)
        return profile[-1][1]
    for i in range(6):
        a=front+(rear-front)*i/6
        b=front+(rear-front)*(i+1)/6
        ha,hb=chord(a),chord(b)
        beam((x,a,ha-(.67 if i%2 else 0)),(x,b,hb-(0 if i%2 else .67)),.047,silver)
        beam((x,a,ha-.67),(x,b,hb-.67),.055,steel)
    return verts,faces,colours,uvs


def folding_stool(material):
    # One shared canvas sling with two pairs of crossing aluminium legs.
    verts,faces,colors=[],[],[]
    def quad(points,tint):
        i=len(verts)
        verts.extend(points)
        faces.append((i,i+1,i+2,i+3))
        colors.extend([(*tint,1)]*4)
    olive=(.118,.147,.097)
    edge=(.072,.081,.065)
    metal=(.083,.095,.095)
    for a,b,ha,hb in [(-.20,0,.032,0),(0,.19,0,.032)]:
        quad([(-.215,a,ha),(.215,a,ha),(.215,b,hb),(-.215,b,hb)],olive)
        for side in (-1,1):
            x=side*.216
            quad([(x,a,ha),(x,b,hb),(x,b,hb-.042),(x,a,ha-.042)],edge)
    for sign in (-1,1):
        for leg in (-1,1):
            x=sign*(.181 if leg>0 else .202)
            a,b=Vector((x,leg*.19,-.45)),Vector((x,-leg*.18,.026))
            t=(b-a).normalized().cross(Vector((1,0,0)))*.014
            w=Vector((.014,0,0))
            rim=[t+w,t-w,-t-w,-t+w]
            for i,r in enumerate(rim):
                q=rim[(i+1)%4]
                quad([a+r,a+q,b+q,b+r],metal)
    mesh=bpy.data.meshes.new('Folding canvas stool')
    mesh.from_pydata(verts,[],faces)
    finish=material.copy()
    finish.name='FoldingStool'
    finish.use_backface_culling=False
    mesh.materials.append(finish)
    layer=mesh.color_attributes.new(name='Stand finishes',type='BYTE_COLOR',domain='POINT')
    for i,c in enumerate(colors):layer.data[i].color=c
    mesh.update()
    return mesh


def build_stands(cid, sample, pt, terrain_height, face, spectator, prop, material, parent):
    triangles=0
    meshes={}
    stool=folding_stool(material)
    for site in SITES[cid]:
        rng=random.Random(site.d)
        cx,cz,cs,sn=frame(site,sample,pt)
        yaw=math.atan2(sn,cs)
        half,front,rear=local_bounds(site)
        def world(u,v,h):
            return cx+cs*u-sn*v,h,cz-sn*u-cs*v
        bank=site.style=='bank'
        covered=site.style in COVERED
        spa_grandstand=site.style in ('raidillon','endurance')
        width=site.bays*BAY/2
        end=site.rows*PITCH-.42
        crest=(site.rows-1)*rise(site.style)
        team=TEAMS.index(site.support)
        def print_uv(row, t, height, left=2, right=1022):
            return ((left+(right-left)*t)/1024, 1-(row*64+62-60*height)/1024)
        tag='StandFooting_'+str(site.d)
        def ground(u,v):
            x,_,z=world(u,v,0)
            return terrain_height(x,z)
        floor=[ground(u,v) for i in range(site.bays*2+1)
               for u in [-width+2*width*i/(site.bays*2)] for v in (-.85,end/2,end+.35)]
        ground_level=max(floor)
        level=ground_level+(.18 if bank else 3.65 if site.style=='raidillon' else .24)
        def wall(coords, name):
            u0,v0,_=coords[0]
            uv=[(math.hypot(u-u0,v-v0)/3,h/3) for u,v,h in coords]
            face([world(u,v,level+h) for u,v,h in coords],name,uv,special=tag)
        def bank_profile(u,v):
            if cid=='spa-francorchamps':
                # Cut a shallow spectator terrace into the steep hillside. Its
                # front, back and side toes still meet the surveyed ground.
                return level+.12+.12*max(0,v)+.025*math.sin(u*.30)
            return ground(u,v)+.36+.23*max(0,v)+.09*math.sin(u*.32+v*.49)+.06*math.cos(u*.18-v*.7)
        if bank:
            # Taper the ends and the back of the lawn into the actual terrain.
            # The irregular toe crosses below the field, eliminating a hard rim.
            us=[-width+i*BAY/2 for i in range(2*site.bays+1)]
            def station(u,band):
                wav=.56*math.sin(u*.34)+.42*math.cos(u*.21)
                vs=[-3.4+wav,-1.25,0,2,4,site.rows*1.48,site.rows*1.48+4.0+wav]
                v=vs[band]
                envelope=max(0,1-(abs(2*band/6-1))**2)
                if abs(u)>width+.1:u+=math.copysign(2.6*envelope,u)
                toe=abs(u)>width or band in (0,6)
                h=ground(u,v)-.11 if toe else bank_profile(u,v)
                return world(u,v,h)
            # Side shoulder lies outside the last spectators.
            us=[-width-1.6,*us,width+1.6]
            turf_triangles=[]
            for a,b in zip(us,us[1:]):
                for k in range(6):
                    quad=[station(a,k),station(b,k),station(b,k+1),station(a,k+1)]
                    for tri in ((quad[0],quad[1],quad[2]),(quad[0],quad[2],quad[3])):
                        turf_triangles.append(tri)
                        face(tri,'Grass',[(x/20,z/20) for x,_,z in tri],special=tag,top=True)
            bank_surface=surface_sampler(turf_triangles)
            def bank_height(u,v):
                x,_,z=world(u,v,0)
                return bank_surface(x,z)
            # Every span shares its exact end station and height with the next
            # one, including the terminal posts. Only the mid-bay posts repeat.
            stations=[-width+i*BAY/2 for i in range(2*site.bays+1)]
            for i,u in enumerate(stations):
                h=bank_height(u,BANK_RAIL_V)-level
                if i%2==0:
                    rim=[(u+du,BANK_RAIL_V+dv) for du,dv in
                         [(-.056,-.056),(.056,-.056),(.056,.056),(-.056,.056)]]
                    wall([(x,v,h+.82) for x,v in rim],'BankTimber')
                    for (x,v),(xx,vv) in zip(rim,rim[1:]+rim[:1]):
                        wall([(x,v,h-.17),(xx,vv,h-.17),(xx,vv,h+.82),(x,v,h+.82)],'BankTimber')
                if i==0:continue
                last=stations[i-1]
                low=bank_height(last,BANK_RAIL_V)-level
                rim=[(-.088,.65),(-.038,.65),(-.038,.765),(-.088,.765)]
                for (v,z),(vv,zz) in zip(rim,rim[1:]+rim[:1]):
                    wall([(last,BANK_RAIL_V+vv,low+zz),(u,BANK_RAIL_V+vv,h+zz),
                          (u,BANK_RAIL_V+v,h+z),(last,BANK_RAIL_V+v,low+z)],'BankTimber')
                if i==1:
                    wall([(last,BANK_RAIL_V+v,low+z) for v,z in reversed(rim)],'BankTimber')
                if i==len(stations)-1:
                    wall([(u,BANK_RAIL_V+v,h+z) for v,z in rim],'BankTimber')
        else:
            # A dark apron and its bevel run down to the actual triangulated verge.
            # Each edge is sampled independently on the sloping circuit terrain.
            apron=ground_level-level+.24 if site.style=='raidillon' else 0
            corners=[(-width-.2,-.89),(width+.2,-.89),(width+.2,end+.38),(-width-.2,end+.38)]
            outer=[(-half,front),(half,front),(half,rear),(-half,rear)]
            face([world(u,v,level+apron-.031) for u,v in corners],'StandApron',
                 [(u/3,v/3) for u,v in corners],special=tag,top=True)
            for k,(ua,va) in enumerate(corners):
                ub,vb=corners[(k+1)%4]
                oa,pa=outer[k];ob,pb=outer[(k+1)%4]
                segments=max(1,math.ceil(math.hypot(ub-ua,vb-va)/2.0))
                def section(t):
                    u,v=ua+(ub-ua)*t,va+(vb-va)*t
                    du,dv=oa+(ob-oa)*t-u,pa+(pb-pa)*t-v
                    bevel=min(.30,.14/max(.01,math.hypot(du,dv)))
                    toe=ground(u+du,v+dv)-.095
                    # Asphalt, a narrow rolled kerb and a tapered earth shoulder.
                    bands=[(0,level+apron-.031),(.08,level+apron-.031),(.08+bevel,level+apron-.069),(1,toe)]
                    return [world(u+s*du,v+s*dv,h) for s,h in bands]
                for i in range(segments):
                    a,b=section(i/segments),section((i+1)/segments)
                    for j,(inner,outer_tint) in enumerate([
                        ((1,1,1),(.98,.96,.91)),((.73,.70,.61),(.58,.54,.45)),
                        ((.65,.54,.38),(.76,.68,.44))]):
                        quad=[a[j],b[j],b[j+1],a[j+1]]
                        face(quad,'StandApron',[(x/2,z/2) for x,_,z in quad],special=tag,top=True,
                             tints=[inner,inner,outer_tint,outer_tint])
            if covered:
                for u in (-width+.025,width-.025):
                    wall([(u,-.42,-.038),(u,end,-.038),(u,end,crest),(u,-.42,0)],'StandPlinth')
                    v=end*.68
                    wall([(u,v,crest*.72+1.0),(u,end+.22,crest+.68),
                          (u,end+.22,crest+3.22),(u,v,crest+2.25)],'StandCheek')
                wall([(-width,end,-.038),(width,end,-.038),(width,end,crest),(-width,end,crest)],'StandPlinth')
            if site.style=='raidillon':
                # Two stacked slabs and a glazed hospitality level under
                # the rake. Recess each bay between its exposed pilasters.
                wall([(-width,-.64,-.70),(width,-.64,-.70),(width,-.64,-.38),(-width,-.64,-.38)],'White')
                wall([(-width,-.64,apron),(width,-.64,apron),(width,-.64,apron+.53),(-width,-.64,apron+.53)],'StandPlinth')
                for u in (-width,width):
                    wall([(u,-.64,apron),(u,end,apron),(u,end,.04),(u,-.64,.04)],'StandPlinth')
                for i in range(site.bays):
                    u=-width+i*BAY
                    wall([(u+.27,-.50,apron+.47),(u+BAY-.27,-.50,apron+.47),
                          (u+BAY-.27,-.50,-.58),(u+.27,-.50,-.58)],'Glass')
                    for x in (u+.24,u+2.05,u+4.2,u+6.35,u+BAY-.24):
                        wall([(x-.05,-.59,apron+.47),(x+.05,-.59,apron+.47),
                              (x+.05,-.59,-.58),(x-.05,-.59,-.58)],'White')
            if not covered:
                for u in (-width+.08,width-.08):
                    wall([(u,-.34,.04),(u,end,crest+.04),(u,end,crest+.80),(u,-.34,.8)],'StandCheek')
                # Close both end bents of the demountable deck, including pad
                # plates and diagonal lacing in the direction of the rake.
                for side in (-1,1):
                    u=side*(width-.11)
                    def end_member(va,ha,vb,hb,radius):
                        a,b=Vector((u,va,ha)),Vector((u,vb,hb))
                        along=(b-a).normalized()
                        cross=along.cross(Vector((1,0,0)))*radius
                        axis=Vector((radius,0,0))
                        rim=[axis+cross,-axis+cross,-axis-cross,axis-cross]
                        for i,q in enumerate(rim):
                            t=rim[(i+1)%4]
                            wall([a+q,a+t,b+t,b+q],'StandCheek')
                    for v,h in ((end*.48,crest*.49),(end-.13,crest)):
                        end_member(v,-.035,v,h,.072)
                    end_member(end*.48,.08,end-.13,crest-.13,.047)
                    end_member(end-.13,.08,end*.48,crest*.49-.13,.047)
                    end_member(-.37,-.04,end-.1,crest-.08,.085)
            labels=(['HAMILTON','BECKETTS','CLUB','LUFFIELD','COPSE','SILVERSTONE','STOWE','VILLAGE'] if cid=='silverstone'
                    else ['CENTRALE','ASCARI','PARABOLICA','AUTODROMO','LATERALE','VEDANO','GRAN PREMIO','VARIANTE'])
            if cid=='spa-francorchamps':labels=['MAIN STRAIGHT','LA SOURCE','RAIDILLON','KEMMEL','POUHON','BLANCHIMONT','BUS STOP','ENDURANCE']
            label=next((i for i,name in enumerate(labels) if name in site.name.upper()),None if cid=='spa-francorchamps' else 5 if cid=='silverstone' else 3)
            def board(u,span,v,lo,hi,row,left=2,right=1022):
                uv=[print_uv(row,t,h,left,right) for t,h in [(0,0),(1,0),(1,1),(0,1)]]
                wall([(u-span,v+.07,hi+.032),(u+span,v+.07,hi+.032),(u+span,v,hi),(u-span,v,hi)],'Steel')
                face([world(x,v,level+h) for x,h in [(u-span,lo),(u+span,lo),(u+span,hi),(u-span,hi)]],
                     'StandPrint',uv,special=tag)
            for i in range(site.bays):
                u=(i-(site.bays-1)/2)*BAY
                # Alternate lettering with quiet matte panel runs.
                if i==site.bays//2 and label is not None:
                    board(u,BAY*.5,-.74,.01,.77,label)
                    if covered:
                        h=crest+3.1+(.88 if spa_grandstand else .45 if cid=='silverstone' else .97)
                        board(u,BAY*.499,-2.06 if spa_grandstand else -1.49,h-.51,h+.155,label)
                elif team and i in (1,site.bays-2):
                    board(u,BAY*.5,-.74,.01,.77,8+team,4,836)
                else:
                    wall([(u-BAY/2,-.73,.01),(u+BAY/2,-.73,.01),(u+BAY/2,-.73,.77),(u-BAY/2,-.73,.77)],'StandCheek')
        key=(site.style,site.rows)
        if key not in meshes:
            finish=material.copy()
            finish.name=f'StandFinish_{site.style}_{site.rows}'
            for detail_level in range(3 if (cid=='silverstone' or spa_grandstand) and site.style!='bank' else 2):
                distant,horizon=detail_level>0,detail_level==2
                verts,faces,colors,uvs=bay_mesh(site,cid=='silverstone',distant,horizon)
                name=f'Grandstand bay {site.style} {site.rows}'
                mesh=bpy.data.meshes.new(('Distant '+name) if distant else name)
                mesh.from_pydata(verts,[],faces)
                mesh.materials.append(finish)
                layer=mesh.color_attributes.new(name='Stand finishes',type='BYTE_COLOR',domain='POINT')
                for i,c in enumerate(colors):layer.data[i].color=c
                detail=mesh.uv_layers.new(name='Surface metres')
                for loop in mesh.loops:detail.data[loop.index].uv=uvs[loop.vertex_index]
                mesh.update()
                if distant:
                    lod=bpy.data.objects.new(('LOD_Distant' if horizon else 'LOD_')+finish.name,mesh)
                    bpy.context.collection.objects.link(lod)
                else:
                    meshes[key]=(mesh,sum(len(f)-2 for f in faces))
        mesh,bay_tris=meshes[key]
        # Reserve adjacent seats in small blocks; a final partial group keeps
        # occupancy stable even on the short four-bay banks.
        groups=[]
        for bay in range(site.bays):
            for row in range(site.rows):
                col=0
                while col<COLUMNS:
                    size=min(COLUMNS-col,rng.randint(2,4))
                    groups.append([(bay,row,c) for c in range(col,col+size)])
                    col+=size
        # Patchy demand across consecutive bays, with different centres per stand.
        pockets=[(rng.uniform(0,site.bays),rng.uniform(0,site.rows)) for _ in range(max(2,site.bays//2))]
        def vacancy(group):
            bay,row,col=group[0]
            proximity=min(((bay+col/COLUMNS-u)/1.3)**2+((row-v)/3.2)**2 for u,v in pockets)
            return rng.random()+.72*math.exp(-proximity)
        groups.sort(key=vacancy,reverse=True)
        capacity=site.bays*site.rows*COLUMNS
        empty=set([place for group in groups for place in group][:round(capacity*rng.uniform(.135,.159))])
        bank_standing=bank_cheering=0
        poses={}
        fans=0
        for bay in range(site.bays):
            mid=(bay-(site.bays-1)/2)*BAY
            obj=bpy.data.objects.new('Instance_GrandstandBay',mesh)
            bpy.context.collection.objects.link(obj)
            obj.parent=parent
            x,_,z=world(mid,0,0)
            obj.location=(x,-z,level if not bank else bank_height(mid,BANK_RAIL_V))
            obj.rotation_euler.z=yaw
            triangles+=bay_tris
            for row in range(site.rows):
                for col in range(COLUMNS):
                    if (bay,row,col) in empty:continue
                    scale=rng.uniform(.855,1.125)
                    standing=rng.random() < ((.87 if row<2 else .26) if bank else .10)
                    column=bay*COLUMNS+col
                    adjacent={poses.get((row,column-1)),poses.get((row-1,column))}
                    nearby=adjacent|{poses.get((row,column-2)),poses.get((row-1,column-1)),poses.get((row-1,column+1))}
                    pool=(6,7,10) if standing else (0,1,2,3,4,5,8,9,11)
                    # Interleave the two resting stances. A raised-arm fan
                    # takes the next eligible seat whenever the bank owes
                    # one, keeping its 2-in-11 share across empty seats.
                    if bank and standing:
                        bank_standing+=1
                        if bank_cheering<round(2*bank_standing/11) and 7 not in adjacent:
                            pose=7;bank_cheering+=1
                        else:
                            pose=(6,10)[(row+column+site.d)%2]
                    else:
                        pose=rng.choice([p for p in pool if p not in nearby] or [p for p in pool if p not in adjacent])
                    poses[row,column]=pose
                    if pose in adjacent:raise ValueError(f'{site.name}: repeated pose at row {row}, seat {column}')
                    u=mid+seat_x(col)+rng.uniform(-.068,.068)
                    v=row*PITCH+(-.24 if standing else -.035)+rng.uniform(-.045,.045)
                    h=level+row*rise(site.style)+(0 if standing else .35)
                    if bank:
                        u+=.31*math.sin(row*1.3+bay)+rng.uniform(-.10,.10)
                        v=.97+row*1.48+.26*math.sin(u*.50+row)+rng.uniform(-.13,.13)
                        h=bank_height(u,v)+(-.018 if standing else .255*scale)
                    p=world(u,v,h)
                    direction=yaw+rng.uniform(-.58 if bank else -.36,.58 if bank else .36)
                    if bank and not standing:
                        chair=bpy.data.objects.new('Instance_BankStool',stool)
                        bpy.context.collection.objects.link(chair)
                        chair.parent=parent
                        chair.location=(p[0],-p[2],p[1])
                        chair.rotation_euler.z=direction
                        chair.scale=(scale,scale,scale)
                        triangles+=2*len(stool.polygons)
                    shade=row/(site.rows-1) if covered else 0
                    spectator(p,scale,direction,'Spectator0',pose,stand=True,canopy=shade)
                    if pose==7 and (col+row+bay)%5==0:
                        prop('GrandstandFlag',p,direction,scale)
                    fans+=1
        # Flags remain visible above the rear parapet at broadcast distance.
        if bank:
            # One small fabric parasol on the rear lawn, clear of the last row.
            u=.24*width
            v=site.rows*1.48+.12
            base=bank_height(u,v)-level
            for i in range(8):
                a=i*math.tau/8;b=(i+1)*math.tau/8
                def rim(angle,radius,h):
                    return (u+radius*math.cos(angle),v+radius*math.sin(angle),base+h)
                wall([rim(a,.023,-.08),rim(b,.023,-.08),rim(b,.023,2.13),rim(a,.023,2.13)],'StandCheek')
                fabric='StandCheek' if i%2 else 'StandCanvas'
                wall([rim(a,0,2.23),rim(a,.63,2.15),rim(b,.63,2.15)],fabric)
                wall([rim(a,.63,2.15),rim(a,1.10,1.91),rim(b,1.10,1.91),rim(b,.63,2.15)],fabric)
        for drape_bay in ([] if bank else range(0,site.bays,4)):
            u=-width+(.28+drape_bay)*BAY
            for mount in [u,u+3.86]:
                wall([(mount-.037,-.81,.94),(mount+.037,-.81,.94),(mount+.037,-.81,1.04),(mount-.037,-.81,1.04)],'Steel')
            for k in range(9):
                def drape(i,down):
                    t=i/9
                    return world(u+3.86*t,-.80-down*.11-.082*math.sin(t*22),level+.99-.79*down-(.14+.09*down)*math.sin(t*math.pi))
                flag='StandDrape' if cid=='silverstone' else ['BelgianFlagBlack','BelgianFlagYellow','BelgianFlagRed'][k//3] if cid=='spa-francorchamps' else ['ItalianFlagGreen','ItalianFlagWhite','ItalianFlagRed'][k//3]
                uv=[(k/9,1),((k+1)/9,1),((k+1)/9,0),(k/9,0)]
                if team:
                    flag='StandPrint'
                    uv=[print_uv(8+team,t,h,848,1020) for t,h in uv]
                face([drape(k,0),drape(k+1,0),drape(k+1,1),drape(k,1)],flag,uv,special=tag)
        for u in ([] if bank else [-width+1.3,width-2.7]):
            v=end+.35
            pole=level+crest+(4.5 if covered else 2.8)
            rim=[(u+.06,v),(u,v+.06),(u-.06,v),(u,v-.06)]
            for (a,b),(c,d) in zip(rim,rim[1:]+rim[:1]):
                wall([(a,b,crest-.1),(c,d,crest-.1),(c,d,pole-level),(a,b,pole-level)],'Steel')
            for k in range(9):
                def cloth(i,down):
                    t=i/9
                    return world(u+2.35*t,v+.23*t*math.sin(7*t+u),pole-.13-.96*down-.19*t)
                flag='UnionJack' if cid=='silverstone' else ['BelgianFlagBlack','BelgianFlagYellow','BelgianFlagRed'][k//3] if cid=='spa-francorchamps' else ['ItalianFlagGreen','ItalianFlagWhite','ItalianFlagRed'][k//3]
                uv=[(k/9,1),((k+1)/9,1),((k+1)/9,0),(k/9,0)]
                if team:
                    flag='StandPrint'
                    uv=[print_uv(8+team,t,h,848,1020) for t,h in uv]
                face([cloth(k,0),cloth(k+1,0),cloth(k+1,1),cloth(k,1)],flag,uv,special=tag)
        print(f'STAND {site.name} d={site.d} off={site.off:+} {site.style} {fans}/{site.bays*site.rows*COLUMNS}',flush=True)
    return triangles,len(meshes)+1
