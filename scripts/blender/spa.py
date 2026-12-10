"""Original Ardennes timber architecture, ridge campsite and valley radar mast."""
import math

# station, lateral setback, woodland clearing radius
SITES = [(774,-55,24),(889,-54,22),(1225,-76,38),(553,-59,75)]


def clearing(pt):
    centres=[(*pt(d,off)[::2],radius) for d,off,radius in SITES]
    return lambda x,z:any(math.hypot(x-cx,z-cz)<r for cx,cz,r in centres)


def landmarks(pt,sample,terrain,mat,face,box,rod):
    mat('Larch',(.26,.123,.059),.84)
    mat('ArdennesSlate',(.61,.67,.69),.81,tex='pub-slate')
    mat('LarchTrim',(.39,.22,.12),.87)
    mat('OchreCanvas',(.59,.32,.078),.94)
    mat('SpruceCanvas',(.05,.22,.16),.96)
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
                    block(u-.8+j*.65,depth/2+.65,1.50,.42,.30,.16,'OchreCanvas')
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
    for i in range(4):
        chalet(508+i*27,-59,25,9,5)
    p,block=frame(889,-54)
    for u in (-9,9):
        block(u,0,8,.7,.85,24,'Steel')
    block(0,0,16,24,1,11,'ArdennesSlate')
    face([p(u,.55,h) for u,h in [(11.6,10.9),(-11.6,10.9),(-11.6,21.1),(11.6,21.1)]],
         'ArdennesRadar',[(0,0),(1,0),(1,1),(0,1)])
    for i in range(10):
        local,_=frame(1200+i%5*10,-88-(i//5)*7)
        for side in (-1,1):
            face([local(-2,side*2.2,0),local(2,side*2.2,0),local(2,0,2.6),local(-2,0,2.6)],'SpruceCanvas' if i%2 else 'OchreCanvas',top=True)
        for u in (-2,2):
            face([local(u,-2.2,0),local(u,2.2,0),local(u,0,2.6)],'ArdennesSlate')

    # A sagging bunting line meets both wooden uprights at their tops.
    p,block=frame(1225,-66)
    rope=lambda u:4.3-.85*(1-(u/12)**2)
    for u in (-12,12):
        x,y,z=p(u,0,rope(u));rod((x,terrain(x,z)-.12,z),(x,y,z),.09,'BankTimber')
    for i in range(24):
        u=i-12;rod(p(u,0,rope(u)),p(u+1,0,rope(u+1)),.025,'Steel')
        face([p(u,0,rope(u)),p(u+.76,0,rope(u+.76)),p(u+.39,.08,rope(u+.39)-.82)],
             ['BelgianFlagBlack','BelgianFlagYellow','BelgianFlagRed'][i%3])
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
