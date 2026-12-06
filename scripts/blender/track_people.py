"""Shared trackside figures. Local +Y is up and +Z faces the circuit.
UV.x identifies the head, signalling arm and flag. UV.y measures cloth span.
"""
import bpy
import math
from mathutils import Vector

def staff_material(mat, image, layer_name='Uniform and equipment'):
    nodes=mat.node_tree.nodes;links=mat.node_tree.links
    image_node=nodes.new('ShaderNodeTexImage');image_node.image=image
    uv=nodes.new('ShaderNodeUVMap');uv.uv_map='Artwork';links.new(uv.outputs['UV'],image_node.inputs['Vector'])
    colour=nodes.new('ShaderNodeVertexColor');colour.layer_name=layer_name
    mix=nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1
    links.new(colour.outputs['Color'],mix.inputs[1]);links.new(image_node.outputs['Color'],mix.inputs[2])
    links.new(mix.outputs[0],nodes.get('Principled BSDF').inputs['Base Color'])

def finish_staff_mesh(name,material,positions,faces,colours,controls,artwork=None):
    mesh=bpy.data.meshes.new(name);mesh.from_pydata(positions,[],faces);mesh.materials.append(material);mesh.update()
    colour=mesh.color_attributes.new(name='Uniform and equipment',type='BYTE_COLOR',domain='POINT')
    for i,c in enumerate(colours):colour.data[i].color=c
    uv=mesh.uv_layers.new(name='Articulation')
    for poly in mesh.polygons:
        poly.use_smooth=True
        for li in poly.loop_indices:uv.data[li].uv=controls[mesh.loops[li].vertex_index]
    if artwork is not None:
        art=mesh.uv_layers.new(name='Artwork')
        for loop in mesh.loops:art.data[loop.index].uv=artwork[loop.vertex_index]
    mesh.uv_layers.active_index=0
    return mesh

def staff_mesh(role,material,kit,alternate=False):
    """Head and headset pivot together. Only separate polo panels receive team dye."""
    positions,faces,colours,controls,artwork=[],[],[],[],[]
    cloth=(.81,.80,.78); charcoal=(.049,.056,.064); belt=(.025,.029,.032)
    rubber=(.025,.030,.038); leather=(.058,.065,.074); metal=(.27,.30,.31)
    skin=(.46,.263,.175) if alternate else (.57,.354,.237)
    hair=(.035,.022,.016) if alternate else (.071,.044,.028)
    official=role in ('marshal','finish','observer')
    signaller=role in ('marshal','finish')
    tape=(.65,.74,.71)
    if official:
        cloth=(.96,.145,.013) if signaller else kit
        charcoal=cloth
    head=1/3

    def vertex(p,colour,group,uv=(.48,.327)):
        x,y,z=p
        positions.append((x,-z,y));colours.append((*colour,1))
        controls.append((group,0 if colour==cloth else 1));artwork.append(uv)
        return len(positions)-1

    def connect(rings):
        n=len(rings[0])
        for a,b in zip(rings,rings[1:]):
            faces.extend((a[k],b[k],b[(k+1)%n],a[(k+1)%n]) for k in range(n))
        faces.extend((tuple(rings[0]),tuple(reversed(rings[-1]))))

    def rings_for(rows,col,group=0,n=16):
        return [[vertex((x+rx*math.cos(k*math.tau/n),y,z+rz*math.sin(k*math.tau/n)),col,group)
                  for k in range(n)] for x,y,z,rx,rz in rows]

    def loft(rows,col,group=0,n=16):
        connect(rings_for(rows,col,group,n))

    def oval(x,y,z,rx,ry,rz,col,group=0,n=12):
        loft([(x,y+h*ry,z,rx*r,rz*r) for h,r in
              [(-1,.20),(-.76,.65),(-.32,.95),(.25,.97),(.72,.69),(1,.18)]],col,group,n)

    def sleeve(a,b,profile,col,group=0,n=12):
        a,b=Vector(a),Vector(b);axis=(b-a).normalized()
        u=axis.orthogonal().normalized();v=u.cross(axis)
        connect([[vertex(a.lerp(b,t)+r*(u*math.cos(k*math.tau/n)+v*math.sin(k*math.tau/n)),col,group)
                  for k in range(n)] for t,r in profile])

    for side in (-1,1):
        x=side*.132;z=-side*.061
        loft([(x,.003,z+.039,.081,.142),(x,.027,z+.042,.085,.145)],rubber)
        loft([(x,.024,z+.041,.084,.142),(x,.062,z+.037,.085,.138),
              (x,.096,z+.012,.074,.098),(x,.144,z-.006,.062,.069)],leather)
        for off in (-.017,.014,.044):
            sleeve((x-.033,.108-off*.28,z+off+.037),(x+.033,.108-off*.28,z+off+.025),
                   [(0,.0026),(1,.0026)],rubber,n=6)
        legs=rings_for([(x,.115,z,.070,.075),(x,.149,z,.076,.078),(x,.188,z-.003,.069,.074),
              (x,.32,z-.01,.085,.088),(x,.432,z+.005,.075,.079),
              (x,.524,z+.024,.082,.089),(x,.566,z+.019,.084,.094),
              (side*.121,.699,z*.63,.099,.107),(side*.095,.80,z*.25,.095,.112)],charcoal)
        # A single outer silhouette from cuff to waist. The two halves meet along
        # the inseam and open into one continuous ellipse above the crotch.
        for y,width,depth in [(.855,.192,.118),(.922,.186,.129),(.99,.169,.119)]:
            ring=[]
            for k in range(16):
                angle=math.tau*k/16
                x=side*max(0,side*width*math.cos(angle));z=depth*math.sin(angle)
                ring.append(vertex((x,y,z),charcoal,0))
            legs.append(ring)
        connect(legs)
        if official:
            loft([(side*.132,.306,-side*.061-.009,.088,.092),
                  (side*.132,.349,-side*.061-.006,.087,.092)],tape)
    loft([(0,.971,0,.176,.129),(0,1.011,0,.172,.127)],belt)
    # Waist and chest are tailored independently of the trouser waistband.
    shirt=[(0,1.008,0,.173,.128),(0,1.027,0,.177,.131),(0,1.094,-.003,.169,.122),
          (0,1.205,.001,.180,.138),(0,1.313,.008,.207,.149),
          (0,1.383,.002,.210,.132),(0,1.421,-.003,.176,.104),
          (0,1.455,-.003,.082,.070)]
    rings=[]
    for j,(x,y,z,w,d) in enumerate(shirt):
        rings.append([vertex((w*math.cos(k*math.tau/24),y,z+d*math.sin(k*math.tau/24)),
                      cloth,0,(.31+.165*k/24,.10+.20*j/(len(shirt)-1))) for k in range(24)])
    connect(rings)

    def chest(x,y):
        a,b=next((a,b) for a,b in zip(shirt,shirt[1:]) if a[1]<=y<=b[1])
        t=(y-a[1])/(b[1]-a[1])
        _,_,z,w,d=[a[i]+(b[i]-a[i])*t for i in range(5)]
        return z+d*math.sqrt(1-(x/w)**2)+.0015

    def embroidery(cx,cy,w,h,row):
        rings=[]
        for j in (0,1):
            strip=[]
            for i in range(7):
                x=cx+w*(i/6-.5);y=cy+h*(j-.5)
                strip.append(vertex((x,y,chest(x,y)),(.94,.94,.94),0,
                             ((10+282*i/6)/1024,1-(590+row*79-j*61)/768)))
            rings.append(strip)
        a,b=rings
        for i in range(6):faces.append((a[i],a[i+1],b[i+1],b[i]))
    if official:
        for y,w,d in [(1.061,.177,.129),(1.238,.194,.150)]:
            loft([(0,y,0,w,d),(0,y+.033,.001,w+.003,d+.003)],tape,n=24)
    embroidery(-.096,1.338,.096,.023,2 if official else 0)
    embroidery(.097,1.332,.083,.020,2 if official else 1)
    for side in (-1,1):
        path=[(.04,1.387),(.106,1.384),(.160,1.376),(.183,1.365)]
        for (x,y),(u,v) in zip(path,path[1:]):
            sleeve((side*x,y,chest(x,y)),(side*u,v,chest(u,v)),[(0,.002),(1,.002)],metal,n=6)
    for y in (1.414,1.394,1.374):
        oval(.005,y,chest(.005,y),.003,.003,.002,leather,n=8)
    loft([(0,1.437,0,.071,.061),(0,1.488,0,.062,.056),(0,1.537,.012,.065,.062)],skin,head)
    loft([(0,1.431,0,.095,.079),(0,1.458,0,.083,.073),(0,1.469,0,.071,.063)],belt)
    for side in (-1,1):
        lapel=[]
        for u in (0,.25,.5,.75,1):
            edge=[]
            for v in (0,.33,.67,1):
                x=side*((.011+.057*u)*(1-v)+(.041+.055*u)*v)
                y=(1.448+.002*u)*(1-v)+(1.386+.031*u)*v
                edge.append(vertex((x,y,chest(x,y)+.002),belt,0))
            lapel.append(edge)
        for a,b in zip(lapel,lapel[1:]):
            for j in range(3):
                quad=(a[j],b[j],b[j+1],a[j+1])
                faces.append(quad if side<0 else tuple(reversed(quad)))
    # The jaw narrows to a forward chin. Brow, cheeks and nose have their own contours.
    loft([(0,1.495,.042,.033,.044),(0,1.507,.030,.056,.068),(0,1.531,.021,.075,.079),
          (0,1.567,.017,.083,.085),(0,1.598,.015,.092,.091),(0,1.628,.011,.095,.093),
          (0,1.666,.008,.094,.093),(0,1.707,.002,.088,.088),(0,1.744,-.006,.066,.073)],skin,head,28)
    loft([(0,1.578,.099,.011,.012),(0,1.586,.106,.020,.018),
          (0,1.596,.106,.015,.023),(0,1.631,.098,.009,.011)],skin,head)
    mouth=tuple(c*.59 for c in skin)
    oval(0,1.552,.102,.025,.003,.003,mouth,head)
    oval(0,1.547,.102,.020,.003,.003,tuple(c*.90 for c in skin),head)
    for side in (-1,1):
        # Tinted wraparound safety glasses follow the cheek back to the temple.
        rings=[]
        for extent,h,d in [(.010,.009,.106),(.019,.014,.105),(.046,.016,.097),(.063,.013,.088),(.081,.005,.069)]:
            x=side*extent
            rings.append([vertex((x,1.627+dy*h,d+dz),(.034,.047,.051),head)
                          for dy,dz in [(-1,0),(-.7,.003),(.8,.004),(1,0),(.7,-.003),(-.8,-.003)]])
        connect(rings if side>0 else list(reversed(rings)))
        sleeve((side*.085,1.632,.066),(side*.096,1.634,-.013),[(0,.004),(1,.004)],belt,head)
    sleeve((-.017,1.636,.106),(.017,1.636,.106),[(0,.0035),(1,.0035)],belt,head)
    loft([(0,1.636,-.023,.093,.077),(0,1.678,-.008,.098,.098),(0,1.719,-.010,.088,.092)],hair,head,20)
    loft([(0,1.660,-.001,.099,.105),(0,1.678,-.002,.102,.107),(0,1.708,-.006,.100,.104),
          (0,1.738,-.011,.087,.091),(0,1.761,-.012,.057,.064),(0,1.772,-.012,.014,.021)],belt,head,24)
    # Closed structured bill, with a curved leading edge and a shaded underside.
    rings=[]
    for k in range(17):
        u=(k-8)/8;top=1.676-.012*u*u;front=.173-.052*u*u;back=.079-.037*u*u
        rings.append([vertex((.096*u,top+dy,z),leather,head) for dy,z in
                      [(0,back),(-.011,front),(-.016,front),(-.005,back)]])
    connect(list(reversed(rings)))
    for side in (-1,1):
        oval(side*.097,1.626,-.006,.021,.046,.037,rubber,head)
        oval(side*.113,1.627,-.007,.012,.037,.029,leather,head)
    band=[(-.113,1.65,-.010),(-.101,1.717,-.018),(-.072,1.753,-.023),
          (-.030,1.772,-.024),(.030,1.772,-.024),(.072,1.753,-.023),(.101,1.717,-.018),(.113,1.65,-.010)]
    for a,b in zip(band,band[1:]):sleeve(a,b,[(0,.008),(1,.008)],leather,head,8)
    for a,b in [((-.110,1.612,.010),(-.086,1.559,.086)),((-.086,1.559,.086),(-.043,1.55,.119))]:
        sleeve(a,b,[(0,.004),(1,.004)],belt,head,8)
    oval(-.040,1.55,.119,.012,.007,.007,rubber,head)

    for side in (-1,1):
        shoulder=(side*.181,1.376,0)
        elbow=(side*.267,1.137,.049)
        wrist=(side*.159,1.148,.244)
        hand=(side*.143,1.173,.264)
        if official:
            if signaller and side>0:
                elbow=(.33,1.26,.063);wrist=(.45,1.456,.128);hand=(.48,1.50,.14)
            elif role=='observer' and side<0:
                elbow=(-.258,1.19,.07);wrist=(-.154,1.419,.164);hand=(-.121,1.457,.171)
            else:
                elbow=(side*.235,1.14,.023);wrist=(side*.202,.974,.096);hand=(side*.194,.935,.108)
        elif alternate and side>0:
            elbow=(.326,1.39,.097);wrist=(.158,1.591,.004);hand=(.146,1.62,-.006)
        elif alternate:
            elbow=(-.268,1.155,-.025);wrist=(-.197,.971,.07);hand=(-.181,.935,.092)
        group=2/3 if signaller and side>0 else 0
        if not official:
            sleeve(shoulder,elbow,[(-.07,.053),(.10,.074),(.32,.074),(.65,.061)],cloth,group)
        a,b,c=map(Vector,(shoulder,elbow,wrist))
        path=[(a.lerp(b,.61),.053),(a.lerp(b,.80),.052),(a.lerp(b,.93),.045),
              (b,.044),(b.lerp(c,.12),.048),(b.lerp(c,.31),.049),
              (b.lerp(c,.68),.038),(c,.030),(c.lerp(Vector(hand),.65),.029)]
        rings=[]
        if official:
            path=[(a.lerp(b,-.07),.044),(a.lerp(b,.10),.065),(a.lerp(b,.32),.064)]+path
        normal=(b-a).cross(c-b).normalized()
        for i,(centre,r) in enumerate(path):
            axis=(path[min(len(path)-1,i+1)][0]-path[max(0,i-1)][0]).normalized()
            v=normal.cross(axis)
            radius=r*(1.17 if official else 1)
            rings.append([vertex(centre+radius*(normal*math.cos(k*math.tau/16)+v*math.sin(k*math.tau/16)),cloth if official else skin,group)
                          for k in range(16)])
        connect(rings)
        x,y,z=hand
        oval(x,y,z,.031,.048,.024,skin,group)
        # Fingers share the palm and curl over the edge. The smaller outer
        # knuckle and higher thumb give the two sides of each grip a direction.
        if official or not alternate:
            for i in range(4):
                oval(x-side*(.013-.002*i),y+.029-i*.017,z+.019,.026-i*.002,.010,.013,skin,group)
            oval(x-side*.022,y+.029,z-.004,.015,.030,.015,skin,group)
        else:
            oval(x-side*.022,y+.001,z+.012,.013,.030,.014,skin)
    if role=='observer':
        loft([(-.120,1.424,.183,.031,.021),(-.12,1.503,.183,.033,.022)],rubber)
        sleeve((-.14,1.497,.184),(-.15,1.566,.184),[(0,.005),(1,.003)],belt,n=6)
    if signaller:
        sleeve((.425,1.44,.14),(1.27,2.30,.14),[(0,.015),(1,.014)],belt,2/3,n=8)
        # Subdivided fly with a stitched hoist. Both hoist corners lie on the pole.
        grid=[]
        for j in range(9):
            v=j/8;row=[]
            for k in range(16):
                u=k/15
                p=(1.26-.45*v+.77*u,2.29-.459*v-.27*u+.085*math.sin(7*u+v)*u,.14+.27*u+.096*math.sin(9*u+v)*u)
                row.append(vertex(p,(.013,.45,.065) if k else (.57,.7,.48),1))
                controls[-1]=(1,1-u)
            grid.append(row)
        for j,(a,b) in enumerate(zip(grid,grid[1:])):
            for k in range(15):
                quad=(a[k],b[k],b[k+1],a[k+1])
                if role=='finish':
                    ink=(.75,.76,.73) if (j//2+k//3)%2 else (.016,.018,.021)
                    copy=[]
                    for i in quad:
                        copy.append(len(positions));positions.append(positions[i]);controls.append(controls[i]);artwork.append(artwork[i]);colours.append((*ink,1))
                    quad=tuple(copy)
                faces.append(quad)
    if not official and not alternate:
        # Rubber tablet case slopes back toward the operator, palms around its side edges.
        def tablet(w,h,depth,centre,col):
            rings=[]
            for x in (-w,w):
                rings.append([vertex((x,1.207+y,.267+.55*y+z+centre),col,0)
                              for y,z in [(-h,-depth),(-h,depth),(h,depth),(h,-depth)]])
            connect(rings)
        tablet(.143,.082,.008,0,rubber)
        tablet(.132,.071,.001,-.009,(.042,.098,.128))
        oval(.113,1.264,.308,.008,.008,.004,leather,n=10)
        # Manufacturer inlay on the rear of the protective case.
        ids=[]
        for x,y,u,v in [(-.039,-.009,0,0),(.039,-.009,1,0),(.039,.009,1,1),(-.039,.009,0,1)]:
            ids.append(vertex((x,1.207+y,.276+.55*y),(.68,.68,.66),0,
                              ((10+282*u)/1024,1-(590-61*v)/768)))
        faces.append(tuple(ids))
    return finish_staff_mesh(role.title()+' in coveralls' if official else 'Garage headset' if alternate else 'Garage tablet',material,positions,faces,colours,controls,artwork)
