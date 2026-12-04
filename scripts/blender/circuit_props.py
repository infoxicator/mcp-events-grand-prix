"""Instanced circuit equipment. Local +Z is forward, +X is the viewing side."""
import math
import bpy
from mathutils import Vector

PANEL, FRAME, ZINC, GLASS, ORANGE, PLATE, RED, IVORY, TYRE, OCHRE, CHROME, SEAT, COACH, ENAMEL, OAK, DIRT = range(16)
CLEAR = 16


class Casting:
    def __init__(self):
        self.vertices, self.faces, self.uv = [], [], []
        self.glass_faces = []

    def face(self, points, finish, uv=None):
        if finish==CLEAR:
            self.glass_faces.append(len(self.faces));finish=GLASS
        start=len(self.vertices)
        self.vertices.extend((x,-z,y) for x,y,z in points)
        self.faces.append(tuple(range(start,len(self.vertices))))
        corners=uv or ([(0,0),(1,0),(1,1),(0,1)] if len(points)==4 else
                       [(.5+.5*math.cos(i*math.tau/len(points)),.5+.5*math.sin(i*math.tau/len(points))) for i in range(len(points))])
        self.uv.extend(((finish%4+.045+.91*u)/4,(3-finish//4+.045+.91*v)/4) for u,v in corners)

    def box(self,x,y,z,w,h,d,m):
        pts=[(x+i*w/2,y+j*h/2,z+k*d/2) for k in (-1,1) for j in (-1,1) for i in (-1,1)]
        for indices in [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]:
            uv=[(1,0),(1,1),(0,1),(0,0)] if indices in ((0,2,3,1),(1,3,7,5)) else None
            self.face([pts[i] for i in indices],m,uv)

    def rod(self,a,b,r,m,n=8,r2=None):
        a,b=Vector(a),Vector(b)
        axis=(b-a).normalized();u=axis.orthogonal().normalized();v=axis.cross(u)
        rows=[[p+radius*(u*math.cos(i*math.tau/n)+v*math.sin(i*math.tau/n)) for i in range(n)]
              for p,radius in [(a,r),(b,r if r2 is None else r2)]]
        self.face(rows[0][::-1],m);self.face(rows[1],m)
        for i in range(n):
            j=(i+1)%n;self.face([rows[0][i],rows[0][j],rows[1][j],rows[1][i]],m)

    def shell(self,rings,materials):
        # Clockwise in plan (+Z towards the observer), outward wound sides.
        self.face(rings[0],materials[0]);self.face(rings[-1][::-1],materials[-1])
        for a,b,m in zip(rings,rings[1:],materials):
            for i in range(len(a)):
                j=(i+1)%len(a);self.face([a[i],b[i],b[j],a[j]],m)

    def finish(self,name,mat,glass):
        mesh=bpy.data.meshes.new(name);mesh.from_pydata(self.vertices,[],self.faces);mesh.materials.append(mat);mesh.update()
        if self.glass_faces:
            mesh.materials.append(glass)
            for i in self.glass_faces:mesh.polygons[i].material_index=1
        uv=mesh.uv_layers.new(name='Surface atlas')
        for loop in mesh.loops:uv.data[loop.index].uv=self.uv[loop.vertex_index]
        return mesh


def ring(w,d,h,chamfer=.1,x=0,z=0):
    return [(x+u,h,z+v) for u,v in [(-w+chamfer,-d),(w-chamfer,-d),(w,-d+chamfer),(w,d-chamfer),
                                     (w-chamfer,d),(-w+chamfer,d),(-w,d-chamfer),(-w,-d+chamfer)]]


def post(c):
    B,R=c.box,c.rod
    B(0,.15,0,2.18,.30,3.35,FRAME)
    B(-.21,1.35,0,1.62,2.20,3.12,PANEL)
    for x in (-1.04,1.04):
        for z in (-1.58,1.58):B(x,1.38,z,.12,2.4,.13,ZINC)
    # Front wall below the sill sits proud of the shadow box and window.
    B(1.02,.73,0,.20,.88,3.05,PANEL)
    B(1.10,1.11,0,.05,.083,3.13,ORANGE)
    B(1.10,1.17,0,.05,.034,3.13,IVORY)
    B(.65,1.77,0,.08,1.12,2.92,FRAME)
    B(.91,2.24,0,.24,.085,3.04,TYRE)
    B(.99,1.29,0,.26,.068,3.00,FRAME)
    B(.79,1.43,.44,.28,.10,1.37,OAK)
    for z in (-.95,0,.95):c.face([(.98,1.32,z-.43),(.98,2.22,z-.43),(.98,2.22,z+.43),(.98,1.32,z+.43)],CLEAR)
    for h in (1.25,2.29):B(1.055,h,0,.21,.08,3.04,ZINC)
    for z in (-1.48,-.47,.47,1.48):B(1.04,1.77,z,.10,1.04,.054,FRAME)
    B(0,1.36,-1.59,1.12,2.09,.11,FRAME)
    B(0,1.35,-1.65,.96,1.94,.035,PANEL)
    B(0,1.77,-1.68,.64,.59,.02,GLASS)
    B(.32,1.1,-1.70,.13,.033,.052,CHROME)
    B(0,.13,-1.84,1.37,.23,.55,ZINC)
    for x in (-.69,.69):
        R((x,.2,-2.05),(x,.98,-2.05),.032,ZINC)
        R((x,.98,-2.05),(x,1.1,-1.62),.032,ZINC)
    B(.19,2.53,0,2.89,.083,3.67,FRAME);B(.19,2.59,0,2.95,.047,3.71,ZINC)
    B(1.60,2.50,0,.10,.12,3.73,FRAME)
    B(-1.06,1.63,.32,.035,.61,.65,PLATE)
    B(1.14,.72,.68,.025,.51,.56,PLATE)
    R((-.74,2.65,-1),(-.74,3.46,-1),.023,FRAME)
    R((.85,2.66,-1.25),(.85,2.73,-1.25),.113,FRAME)
    R((.85,2.73,-1.25),(.85,2.93,-1.25),.094,ORANGE,10,.072)


def block(c,finish):
    levels=[(.51,.60,.0),(.57,.633,.13),(.57,.633,.32),(.536,.61,.35),(.536,.61,.42),
            (.57,.633,.45),(.57,.633,.83),(.536,.61,.86),(.536,.61,.93),(.57,.633,.96),(.54,.61,1.12),(.47,.57,1.18)]
    c.shell([ring(w,d,h,.13) for w,d,h in levels],[TYRE,finish,finish,FRAME,finish,finish,finish,FRAME,finish,finish,finish])
    c.box(-.57,.65,0,.082,.86,1.27,TYRE)
    for x in (-.29,.29):c.box(x,1.19,0,.12,.02,.28,FRAME)
    # The conveyor sheet retains a stack of three used tyres behind the shell.
    c.box(-1.06,.40,0,.68,.79,1.23,TYRE)
    for z in (-.30,.30):
        for h,r,next_h,next_r in [(.77,.29,.82,.32),(.82,.32,.96,.32),(.96,.32,1.0,.27),(1.,.27,1.,.15),(1.,.15,.84,.15)]:
            for j in range(10):
                def rim(k,y,radius):
                    a=k*math.tau/10
                    return (-1.05+radius*math.cos(a),y,z+radius*math.sin(a))
                c.face([rim(j,h,r),rim(j,next_h,next_r),rim(j+1,next_h,next_r),rim(j+1,h,r)],TYRE)


def wheel(c,x,y,z,r,side,tread=False):
    for start,end,radius,m in [(-.22,.13,1,TYRE),(.13,.21,.93,TYRE),(.21,.226,.59,FRAME),(.226,.246,.48,ZINC),(.246,.27,.25,FRAME)]:
        c.rod((x+side*start*r,y,z),(x+side*end*r,y,z),radius*r,m,20)
    for i in range(8):
        a=i*math.tau/8
        c.box(x+side*.258*r,y+.36*r*math.cos(a),z+.36*r*math.sin(a),.035*r,.08*r,.08*r,CHROME)
    if tread:
        for i in range(20):
            a=i*math.tau/20
            def p(t,offset):return (x+side*offset*r,y+1.015*r*math.cos(t),z+1.015*r*math.sin(t))
            c.face([p(a,-.21),p(a+.09,.12),p(a+.17,.12),p(a+.08,-.21)][::side],FRAME)


def crane(c):
    B,R=c.box,c.rod
    B(0,.85,0,2.20,.55,4.35,FRAME)
    c.shell([ring(1.05,2.32,1.03,.22),ring(1.22,2.29,1.32,.30),ring(1.14,2.13,1.63,.28)],[OCHRE,OCHRE])
    c.shell([ring(.93,.50,1.48,.21,z=-1.85),ring(.99,.53,1.99,.23,z=-1.78),ring(.86,.43,2.12,.19,z=-1.78)],[OCHRE,FRAME])
    for side in (-1,1):
        for z in (-1.57,1.53):
            wheel(c,side*1.12,.72,z,.72,side,True)
            B(side*1.25,1.48,z,.45,.11,1.56,OCHRE)
        for i in range(7):B(side*1.155,1.48,-1.20+i*.14,.028,.20,.063,FRAME)
        B(side*1.35,.67,-.30,.9,.16,.22,FRAME)
        R((side*1.76,.66,-.3),(side*1.76,.09,-.3),.084,CHROME)
        B(side*1.76,.06,-.3,.46,.12,.43,TYRE)
    B(.65,1.68,.66,.92,.19,1.44,FRAME);B(.65,2.0,.46,.53,.39,.51,SEAT)
    B(.65,2.22,.24,.50,.53,.10,SEAT)
    B(.65,2.57,.24,.31,.23,.12,SEAT)
    R((.65,1.77,1.21),(.65,2.13,1.02),.045,FRAME)
    B(.65,2.16,1.03,.40,.06,.17,FRAME)
    for x in (.18,1.12):
        c.face([(x,1.87,.05),(x,1.87,1.35),(x,2.84,1.35),(x,2.84,.05)],CLEAR)
    for z in (.04,1.36):
        c.face([(.19,1.86,z),(1.11,1.86,z),(1.11,2.84,z),(.19,2.84,z)],CLEAR)
    for x in (.17,1.13):
        for z in (.01,1.39):B(x,2.29,z,.077,1.22,.08,FRAME)
        B(x,2.13,.70,.083,.045,1.39,FRAME)
    B(.65,2.92,.70,1.14,.14,1.57,OCHRE)
    R((.96,2.98,.15),(.96,3.15,.15),.085,ORANGE,10)
    pivot=(-.42,1.88,-1.42);middle=(-.42,4.26,2.10);head=(-.42,5.53,4.08)
    R(pivot,middle,.32,OCHRE,4);R((-.42,4.06,1.82),head,.21,FRAME,4)
    R((-.42,1.52,.72),(-.42,2.91,.73),.15,OCHRE)
    R((-.42,2.9,.73),(-.42,3.42,.84),.085,CHROME)
    R((-.66,5.52,4.08),(-.18,5.52,4.08),.24,OCHRE,12)
    R((-.42,5.52,4.12),(-.42,4.33,4.12),.028,FRAME)
    for side in (-1,1):
        R((-.42,4.33,4.12),(-.42+side*.84,3.92,4.12),.032,FRAME)
        R((-.42+side*.82,3.84,4.12),(-.42+side*.72,3.25,4.12),.045,DIRT)
    for x in (-.68,-.16):
        R((x,4.74,2.89),(x,5.49,4.04),.073,OCHRE,8)
        R((x,5.46,4.05),(x,5.30,4.38),.064,CHROME,8)
        B(x,5.42,4.19,.084,.25,.45,FRAME)
    for i in range(7):B(-.71+i*.22,1.77,-2.27,.09,.31,.05,DIRT if i%3 else OCHRE)
    B(-.42,3.91,4.12,1.85,.13,.19,OCHRE)


def cab_screen(c):
    # The coach front angles aft at the roof. The rubber reveal and glass
    # both follow that face, clear of the coachwork along their entire edge.
    for half,low,high,depth,finish in [(.99,1.42,2.44,2.958,FRAME),(.93,1.49,2.38,2.970,GLASS)]:
        c.face([(-half,low,depth),(half,low,depth),(half-.07,high,depth-.028),(-half+.07,high,depth-.028)],finish)


def motorhome(c):
    B=c.box
    B(0,.62,0,2.17,.46,5.52,FRAME)
    c.shell([ring(1.18,2.88,.82,.22),ring(1.22,2.94,1.03,.22),ring(1.20,2.90,2.51,.25),ring(1.08,2.80,2.72,.24)],[FRAME,ENAMEL,ENAMEL])
    cab_screen(c)
    for x in (-.43,.43):c.rod((x-.27,1.55,2.98),(x+.18,1.69,2.978),.017,FRAME,6)
    B(0,1.11,2.94,1.16,.19,.04,FRAME)
    for side in (-1,1):
        for z in (-1.80,1.74):
            wheel(c,side*1.19,.47,z,.47,side)
            for k in range(10):
                def arch(i,r):return (side*1.30,.47+r*math.sin(i*math.pi/10),z+r*math.cos(i*math.pi/10))
                c.face([arch(k,.49),arch(k+1,.49),arch(k+1,.57),arch(k,.57)][::side],FRAME)
        c.rod((side*.97,.60,-2.35),(side*1.07,.04,-2.47),.049,ZINC)
        B(side*1.07,.035,-2.47,.24,.07,.27,TYRE)
        B(side*.89,1.45,-2.92,.16,.28,.05,RED)
        for z,w in [(-1.61,.91),(-.39,.96),(1.72,.87)]:
            B(side*1.207,1.96,z,.023,.61,w,GLASS)
            for end in (-1,1):
                B(side*1.24,1.96,z+end*w/2,.095,.69,.052,FRAME)
                B(side*1.24,1.96+end*.32,z,.095,.052,w+.05,FRAME)
        B(side*1.222,1.31,-.23,.035,.13,4.6,PANEL)
        B(side*.89,1.20,2.955,.32,.16,.03,IVORY)
    # Rear equipment hatch, number plate, and standoff ladder have visible returns.
    B(-.22,1.34,-2.945,1.10,.64,.065,FRAME)
    B(-.22,1.35,-2.986,1.03,.56,.035,ENAMEL)
    B(-.22,1.11,-3.01,.31,.06,.025,CHROME)
    B(0,.84,-2.95,.49,.125,.055,IVORY)
    for x in (.47,.84):c.rod((x,1.13,-3.02),(x,2.61,-3.02),.031,ZINC)
    for y in (1.25,1.53,1.81,2.09,2.37):c.rod((.47,y,-3.02),(.84,y,-3.02),.024,ZINC)
    B(0,2.78,-.60,.92,.16,.97,ZINC)


def double_decker(c):
    B,R=c.box,c.rod
    # Lower side skins terminate at the wheel arches. The tyres sit within
    # the cut-outs, underneath a deck that bridges both axles.
    B(0,.63,0,2.1,.38,9.85,FRAME)
    B(0,1.66,0,2.56,.14,10.1,COACH)
    for side in (-1,1):
        for left,right in [(-5.05,-4.13),(-2.51,2.51),(4.13,5.05)]:
            B(side*1.25,1.12,(left+right)/2,.12,1.,right-left,COACH)
        for z in (-3.32,3.32):
            wheel(c,side*1.20,.71,z,.71,side)
            for i in range(14):
                a=i*math.pi/14;b=(i+1)*math.pi/14
                def arch(t,r):return (side*1.318,.71+r*math.sin(t),z+r*math.cos(t))
                c.face([arch(a,.79),arch(b,.79),(side*1.318,1.66,z+.79*math.cos(b)),(side*1.318,1.66,z+.79*math.cos(a))][::side],COACH)
                c.face([arch(a,.78),arch(b,.78),arch(b,.83),arch(a,.83)][::side],FRAME)
        for sill,head,count,width in [(1.74,2.65,7,1.23),(3.36,4.23,8,1.17)]:
            for j in range(count):
                z=(j-(count-1)/2)*width
                x=side*1.18
                c.face([(x,sill,z-width*.46),(x,head,z-width*.46),(x,head,z+width*.46),(x,sill,z+width*.46)][::side],CLEAR)
                B(side*.79,sill+.16,z,.28,.54,.39,OAK if sill>3 else SEAT)
                B(side*1.25,head-.22,z,.047,.034,width-.09,ZINC)
            for j in range(count+1):
                B(side*1.27,(sill+head)/2,(j-count/2)*width,.10,head-sill+.05,.074,COACH)
            B(side*1.27,sill-.022,0,.11,.08,9.97,COACH)
        B(side*1.287,3.01,0,.11,.69,10.02,COACH)
        B(side*1.35,2.69,0,.035,.038,9.95,ENAMEL)
        B(side*1.35,3.32,0,.035,.038,9.95,ENAMEL)
    # Rounded front corners, crown and private rear boarding platform.
    c.shell([ring(1.34,5.10,4.22,.29),ring(1.33,5.10,4.40,.33),ring(1.21,5.,4.57,.39),
             ring(.99,4.86,4.64,.42)],[COACH,COACH,COACH])
    for end in (-1,1):
        for x in (-1.20,0,1.20):
            B(x,3.80,end*4.98,.081,.92,.16,COACH)
        for x in (-.6,.6):B(x,3.78,end*4.96,1.10,.81,.09,GLASS)
        B(0,3.00,end*5.01,2.49,.62,.20,COACH)
    B(-.53,1.64,4.98,1.38,.67,.26,COACH)
    B(-.53,2.25,4.93,1.29,.70,.14,GLASS)
    B(.77,1.25,5.01,.92,1.34,.83,COACH)
    B(.77,1.33,5.45,.81,.95,.08,ZINC)
    for i in range(10):B(.43+i*.076,1.34,5.50,.042,.82,.035,FRAME)
    B(0,.66,5.19,2.60,.14,.15,FRAME)
    for x in (-1.04,1.06):
        R((x,1.18,5.12),(x,1.18,5.51),.135,ZINC,16)
        R((x,1.18,5.50),(x,1.18,5.53),.108,IVORY,16)
    B(0,.56,-5.22,2.46,.13,1.10,FRAME)
    for i in range(9):B(.90-i*.225,.69+i*.26,-5.23,.27,.12,1.0,OAK)
    for x in (-1.12,1.12):
        R((x,.65,-5.64),(x,3.07,-5.64),.046,ZINC)
        R((x,3.08,-5.64),(x,3.08,-4.90),.05,COACH)


def kiosk(c):
    B,R=c.box,c.rod
    B(0,.10,0,1.15,.20,1.15,FRAME)
    B(0,1.30,0,.95,2.24,.95,GLASS)
    for x in (-.52,.52):
        for z in (-.52,.52):B(x,1.35,z,.12,2.39,.12,COACH)
    for side in (-1,1):
        for h in (.28,2.13,2.40):
            B(0,h,side*.54,1.12,.13,.10,COACH);B(side*.54,h,0,.10,.13,1.12,COACH)
        for h in (.52,.84,1.16,1.48,1.80):
            B(0,h,side*.513,.94,.037,.04,COACH);B(side*.513,h,0,.04,.037,.94,COACH)
        for q in (-.26,.26):
            B(q,1.21,side*.52,.034,1.82,.043,COACH);B(side*.52,1.21,q,.043,1.82,.034,COACH)
        B(0,2.27,side*.55,1.05,.25,.07,ENAMEL);B(side*.55,2.27,0,.07,.25,1.05,ENAMEL)
    B(-.37,1.12,.57,.036,.21,.045,CHROME)
    c.shell([ring(.62,.62,2.43,.07),ring(.62,.62,2.52,.08),ring(.51,.51,2.66,.08),ring(.31,.31,2.75,.09),ring(.08,.08,2.78,.03)],[COACH]*4)
    for low,high,r,r2,m in [(0,.18,.33,.33,FRAME),(.18,.27,.33,.29,FRAME),(.27,1.17,.29,.29,COACH),
                             (1.17,1.23,.33,.33,COACH),(1.23,1.33,.35,.30,COACH),(1.33,1.38,.30,.15,COACH)]:
        R((0,low,2.3),(0,high,2.3),r,m,24,r2)
    B(-.29,.98,2.3,.03,.067,.29,FRAME);B(-.29,.79,2.3,.024,.18,.15,ENAMEL)


def distance_prop(name,material):
    """Keep paint bands, glazing and silhouettes once the hardware is subpixel."""
    c=Casting();B=c.box
    if name.startswith('TecPro'):
        paint=RED if name.endswith('Red') else IVORY
        c.shell([ring(.55,.63,0,.09),ring(.55,.63,.94,.09),ring(.49,.59,1.18,.09)],[paint,paint])
        B(.56,.38,0,.025,.08,1.14,FRAME)
        B(.56,.88,0,.025,.07,1.14,FRAME)
        B(-.91,.46,0,.77,.92,1.24,TYRE)
    elif name=='MarshalPost':
        B(0,1.23,0,2.1,2.43,3.2,PANEL)
        B(1.06,1.76,0,.035,.94,2.82,GLASS)
        B(1.06,1.13,0,.04,.11,3.14,ORANGE)
        B(.16,2.54,0,2.91,.21,3.68,FRAME)
    elif name=='Motorhome':
        B(0,.64,0,2.12,.48,5.51,FRAME)
        c.shell([ring(1.2,2.92,.82,.22),ring(1.2,2.92,2.51,.22),ring(1.05,2.78,2.72,.23)],[ENAMEL,ENAMEL])
        cab_screen(c)
        B(-.21,1.36,-2.945,1.06,.58,.055,FRAME)
        B(-.21,1.36,-2.984,.98,.50,.037,ENAMEL)
        for side in (-1,1):B(side*.89,1.36,-2.95,.16,.28,.05,RED)
        for x in (.47,.84):B(x,1.88,-3.00,.065,1.45,.065,ZINC)
        for y in (1.24,1.59,1.94,2.29):B(.655,y,-3.00,.38,.045,.055,ZINC)
        for side in (-1,1):
            B(side*1.21,1.95,-.30,.025,.65,3.31,GLASS)
            for z in (-1.80,1.74):c.rod((side*1.04,.47,z),(side*1.27,.47,z),.47,TYRE,8)
    else:raise ValueError(name)
    return c.finish('LOD_'+name,material,None)


def make_prop(name,material,glass):
    casting=Casting()
    if name=='MarshalPost':post(casting)
    elif name.startswith('TecPro'):block(casting,RED if name.endswith('Red') else IVORY)
    elif name=='RecoveryCrane':crane(casting)
    elif name=='Motorhome':motorhome(casting)
    elif name=='Routemaster':double_decker(casting)
    elif name=='Kiosk':kiosk(casting)
    else:raise ValueError(name)
    return casting.finish(name,material,glass)
