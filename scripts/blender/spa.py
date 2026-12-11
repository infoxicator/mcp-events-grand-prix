"""Original Ardennes timber architecture, ridge campsite and valley radar mast."""
import math

# station, lateral setback, woodland clearing radius
SITES = [(774,-55,24),(889,-54,22),(1225,-76,38),(539,41,71)]


def clearing(pt):
    centres=[(*pt(d,off)[::2],radius) for d,off,radius in SITES]
    return lambda x,z:any(math.hypot(x-cx,z-cz)<r for cx,cz,r in centres)


def landmarks(pt,sample,terrain,mat,face,box,rod):
    mat('Larch',(.26,.123,.059),.84)
    mat('ArdennesSlate',(.61,.67,.69),.81,tex='pub-slate')
    mat('LarchTrim',(.39,.22,.12),.87)
    mat('OchreCanvas',(.59,.32,.078),.94)
    mat('SpruceCanvas',(.05,.22,.16),.96)
    mat('BoarBronze',(.24,.123,.050),.49,.53)
    mat('WaffleGold',(.74,.34,.064),.81)
    mat('FoodPaper',(.72,.60,.39),.93)
    mat('ChaletPrint',(1,1,1),tex='spa-francorchamps-chalet')
    mat('ArdennesRadar',(.025,.11,.09),.6,emission=.8)

    def frame(d,off):
        x,_,z=pt(d,off);s=sample(d);tx,tz=s['tx'],s['tz']
        base=terrain(x,z)
        def local(u,v,h):
            return x+tx*u-tz*v,base+h,z+tz*u+tx*v
        def block(u,v,h,length,depth,height,material):
            box(local(u,v,h),(depth,height,length),material,math.atan2(tx,tz))
        return local,block

    def chalet(d,off,length,depth,eaves,shop=False):
        p,block=frame(d,off)
        block(0,0,eaves/2-2,length,depth,eaves+4,'Larch')
        for u in range(-length//2+1,length//2,3):
            block(u,depth/2+.1,eaves*.68,2.5,.15,eaves*.43,'Glass')
            block(u+1.35,depth/2+.24,eaves*.6,.2,.35,eaves*.8,'BankTimber')
        for side in (-1,1):
            v=side*(depth/2+.95);h=eaves+depth*.42
            face([p(-length/2-1,0,h),p(length/2+1,0,h),p(length/2+1,v,eaves),p(-length/2-1,v,eaves)],'ArdennesSlate',[(0,0),(length/3,0),(length/3,2),(0,2)],top=True)
            for u in (-length/2,length/2):
                face([p(u,0,h),p(u,v,eaves),p(u,0,eaves)],'Larch')
        if shop:
            block(0,depth/2+1.2,1.05,13,2.4,.21,'Larch')
            for j in range(-6,7):
                block(j,depth/2+1.05,3.9,1.,2.35,.21,'OchreCanvas' if j%2 else 'SpruceCanvas')
            for j in (-6,6):
                rod(p(j,depth/2+2,.1),p(j,depth/2+2,3.94),.08,'BankTimber')
            # Fascia clears the window framing and remains legible from the bunting.
            face([p(u,depth/2+.55,h) for u,h in [(-6,2.70),(6,2.70),(6,3.54),(-6,3.54)]],'ChaletPrint')
            for h in (.22,.46,.70,.94,1.18,1.42):
                block(0,depth/2+.025,h,length,.10,.08,'LarchTrim')
            for u in (-3.6,0,3.6):
                block(u,depth/2+.3,1.92,3.35,.24,1.16,'Glass')
                block(u,depth/2+.53,1.34,3.5,.80,.15,'LarchTrim')
                for j in range(3):
                    cup=u-.8+j*.65
                    block(cup,depth/2+.65,1.55,.23,.23,.34,'FoodPaper')
                    for k in range(5):
                        x=cup+(k-2)*.035
                        rod(p(x,depth/2+.65,1.69),p(x+.045*math.sin(k*2.4),depth/2+.66,1.79+.036*(k%3)),.021,'WaffleGold',4)
            # A waffle plaque screwed to the timber post by the service hatch.
            block(-6.34,depth/2+.53,2.05,1.05,.17,.83,'WaffleGold')
            for u in (-6.70,-6.46,-6.22,-5.98):
                for h in (1.81,2.05,2.29):
                    block(u,depth/2+.63,h,.15,.057,.15,'LarchTrim')
            block(-4,-1,eaves+2.7,.8,.85,3.3,'ArdennesSlate')
            block(-4,-1,eaves+4.4,1.15,1.2,.18,'Steel')
            for u,v in [(-8,7),(10,6.3)]:
                x,_,z=p(u,v,0);floor=terrain(x,z)-p(0,0,0)[1]
                for j in range(4):
                    block(u,v-.41+j*.27,floor+.83,2.4,.25,.12,'LarchTrim')
                for side in (-1,1):
                    block(u,v+side*.98,floor+.44,2.65,.38,.12,'Larch')
                    for end in (-1,1):
                        rod(p(u+end*.84,v+side*.67,floor-.10),p(u+end*.84,v-side*.37,floor+.82),.065,'Steel')
        else:
            block(0,depth/2+1,eaves*.41,length+2,3,.38,'Larch')
            for u in range(-length//2,length//2+1,2):
                rod(p(u,depth/2+2.4,eaves*.41),p(u,depth/2+2.4,eaves*.41+1.15),.05,'Steel')
            rod(p(-length/2,depth/2+2.4,eaves*.41+1.15),p(length/2,depth/2+2.4,eaves*.41+1.15),.065,'Steel')
    chalet(774,-55,18,11,12)
    chalet(1225,-76,16,8,4.2,True)
    for i in range(5):
        p,block=frame(485+i*26,41)
        block(0,-.8,2.67,24.9,8.4,6.1,'Concrete')
        block(0,-.65,6.08,25.7,9.8,.27,'ArdennesSlate')
        block(0,-.30,5.05,24.7,7.2,1.72,'Larch')
        for u in (-8,-4,0,4,8):
            block(u,-4.01,5.1,3.45,.11,1.27,'Glass')
            block(u+.79,-5.06,2.05,3.55,.29,3.62,'GarageShutter')
            for h in (1.55,2.0,2.45,2.9):
                block(u+.79,-5.24,h,3.55,.055,.04,'Steel')
        block(0,-6,4.18,25.2,2.5,.18,'LarchTrim')
        for u in (-10,-5,0,5,10):
            rod(p(u,-4.8,3.47),p(u,-7.1,4.13),.065,'Steel')
        for side in (-1,1):
            block(side*11,-7.0,2, .23,.29,4.1,'Concrete')
    p,block=frame(889,-54)
    for u in (-9,9):
        block(u,0,8,.7,.85,24,'Steel')
    block(0,0,16,24,1,11,'ArdennesSlate')
    face([p(u,.55,h) for u,h in [(11.6,10.9),(-11.6,10.9),(-11.6,21.1),(11.6,21.1)]],
         'ArdennesRadar',[(0,0),(1,0),(1,1),(0,1)])
    for i in range(10):
        local,_=frame(1200+i%5*10,-88-(i//5)*7)
        cloth='SpruceCanvas' if i%2 else 'OchreCanvas'
        for side in (-1,1):
            face([local(-2,side*2.2,0),local(2,side*2.2,0),local(2,0,2.6),local(-2,0,2.6)],cloth,top=True)
        for u in (-2,2):
            end=[local(u,-2.2,0),local(u,2.2,0),local(u,0,2.6)]
            face(end if u<0 else end[::-1],cloth)
            x,_,z=local(u*1.50,0,0)
            rod(local(u,0,2.50),(x,terrain(x,z)+.04,z),.025,'BankTimber',4)
            x,_,z=local(u,0,0)
            rod((x,terrain(x,z)-.08,z),local(u,0,2.51),.047,'BankTimber',4)

    # A sagging bunting line meets both wooden uprights at their tops.
    p,block=frame(1225,-66)
    rope=lambda u:4.3-.85*(1-(u/12)**2)
    for u in (-12,12):
        x,y,z=p(u,0,rope(u));rod((x,terrain(x,z)-.12,z),(x,y,z),.09,'BankTimber')
    for i in range(24):
        u=i-12;rod(p(u,0,rope(u)),p(u+1,0,rope(u+1)),.025,'Steel')
        face([p(u,0,rope(u)),p(u+.76,0,rope(u+.76)),p(u+.39,.08,rope(u+.39)-.82)],
             ['BelgianFlagBlack','BelgianFlagYellow','BelgianFlagRed'][i%3])

    # A cast-bronze Ardennes boar on the chalet terrace. Uneven rings form
    # the shoulder hump and taper to the snout and tucked hindquarters.
    p,block=frame(1232,-66.5)
    block(0,0,.23,2.42,1.02,.56,'StandPlinth')
    block(0,0,.55,2.50,1.10,.10,'ArdennesSlate')
    rings=[(-.91,.12,1.14,.25),(-.56,.32,1.24,.43),(.05,.36,1.26,.49),
           (.43,.33,1.27,.47),(.65,.22,1.19,.32),(.92,.17,1.11,.24),(1.16,.12,1.05,.145)]
    def rim(section,k):
        u,w,h,r=section;phi=k*math.tau/10
        return p(u,w*math.cos(phi),h+r*math.sin(phi))
    for a,b in zip(rings,rings[1:]):
        for k in range(10):face([rim(a,k),rim(a,k+1),rim(b,k+1),rim(b,k)],'BoarBronze')
    for section,sign in ((rings[0],-1),(rings[-1],1)):
        for k in range(10):
            face([p(section[0],0,section[2]),rim(section,k),rim(section,k+sign)],'BoarBronze')
    for side in (-1,1):
        for u in (-.51,.41):
            rod(p(u,side*.20,.55),p(u+.09,side*.22,1.02),.088,'BoarBronze',6)
        face([p(.50,side*.16,1.38),p(.29,side*.27,1.88),p(.76,side*.23,1.55)],'BoarBronze')
        face([p(.76,side*.23,1.55),p(.29,side*.27,1.88),p(.65,side*.13,1.41)],'BoarBronze')
        rod(p(.81,side*.14,.96),p(.97,side*.22,1.22),.037,'ImpactIvory',6)
        rod(p(.64,side*.20,1.33),p(.66,side*.226,1.34),.024,'Dark',6)
    rod(p(-.88,0,1.27),p(-1.02,.08,1.52),.033,'BoarBronze',6)
    x,_,z=pt(1225,-76)
    return {'chaletFloor':terrain(x,z)}


def spruce_mesh(material, detail, seed):
    """Drooping radial branch fans taper to a single leader, including at distance."""
    import bpy
    verts,faces,uvs=[],[],[]
    tiers=6 if detail>=24 else 4 if detail>=16 else 3
    branches=8 if detail>=24 else 6 if detail>=16 else 4
    for tier in range(tiers):
        t=tier/tiers
        for j in range(branches):
            angle=2*math.pi*j/branches+tier*2.39+seed
            radius=(1-t)**.74*(.94+.13*math.sin(5*j+2*tier))
            h=-.84+1.81*t
            def branch(delta,r,z):
                return (math.cos(angle+delta)*r,math.sin(angle+delta)*r,z)
            start=len(verts)
            verts.extend([branch(0,.03,h+.43),branch(-.62,radius*.87,h-.09),
                          branch(0,radius,h-.22),branch(.62,radius*.87,h-.09),
                          branch(0,radius*.58,h+.13)])
            uvs.extend([(.5,1.),(0.,.11),(.51,0.),(1.,.11),(.5,.50)])
            faces.extend(tuple(start+i for i in f) for f in [(0,1,4),(1,2,4),(2,3,4),(3,0,4)])
    mesh=bpy.data.meshes.new('Norway spruce branch whorls');mesh.from_pydata(verts,[],faces)
    mesh.materials.append(material);mesh.update();layout=mesh.uv_layers.new(name='Needles')
    for loop in mesh.loops:layout.data[loop.index].uv=uvs[loop.vertex_index]
    return mesh
