"""Shared crowd silhouettes, in local metres above the seat surface."""
import bpy,math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# Vertex normals from the full-size casting keep the same highlight on a
# forehead, shirt or limb as intermediate profile rings disappear.
_pose_normals={}

def spectator_mesh(material,pose,distant=False,engineer_colour=None,low_poly=False,supporter_regions=False,close=False):
    verts=[];faces=[];colors=[];tags=[];art=[];finish_uv=[];cap_faces=set()
    middle=distant and not low_poly
    # Middle distance keeps the authored outlines and removes hidden caps and small fittings.
    distant=low_poly
    engineer=engineer_colour is not None
    up=pose in (6,7,10)
    hips=Vector((0,.96 if up else .16,0))
    lean=[.02,.14,.03,-.055,.12,.07,.02,.03,-.055,.08,.015,.05][pose]
    twist=[-.08,.02,.1,-.40,.14,.09,-.22,.12,.43,.0,.21,-.22][pose]
    if engineer:
        lean=(.030,.054,.043,.021)[pose]
        twist=(-.045,.035,.080,-.066)[pose]
    def vert(p,tone,group,head=False,uv=(.95,.018),surface=None):
        x,y,z=p
        ao=1.
        if engineer_colour is None:
            relative=y-hips.y
            if group==0:ao=.67+.29*min(1,max(0,relative/.36))
            elif group in (1,6):ao=.86+.13*min(1,max(0,(relative-.43)/.16)) if head else .88
            elif group==2:ao=.73+.22*min(1,max(0,(relative-.52)/.13))
            else:ao=.64+.25*min(1,max(0,(y+.18)/.55))
            if group==4:
                # The inside knee and the cloth below the thigh receive less skylight.
                ao*=.84+.16*min(1,abs(x)/.15)
            if head and group==1 and surface is not None and pose in (0,4,7,9):
                front=max(0,min(1,surface.z/.085))
                ao*=1-.17*front*math.exp(-((surface.y-.563)/.035)**2)
            ao*=.97+.03*max(-1,min(1,z/.12))
        # Local projection into four quarter tiles: face, fabric, hair and trousers.
        if group in (1,6):
            tile=0; u=.5+x/.20 if head else .78;v=(y-hips.y-.435)/.208 if head else .36
        elif group==2:
            tile=2;u=.5+x/.20;v=(y-hips.y-.45)/.22
        elif group==4:
            tile=3;u=.5+x/.38;v=(y+.27)/(.27+hips.y+.1)
        else:
            tile=1;u=.5+x/.4;v=(y-hips.y)/.43
        if head and surface is not None:
            u=.5+surface.x/.20;v=(surface.y-(.45 if group==2 else .435))/.212
        u=max(.02,min(.98,u));v=max(.02,min(.98,v))
        finish_uv.append(((tile%2+u)*.5,(1-tile//2+v)*.5))
        verts.append((x,-z,y));colors.append((*[v*ao for v in tone],1));tags.append((group/5,1-float(head)));art.append((.33,1-.61*256/544) if group in (1,6) and not head else uv);return len(verts)-1
    def link(rings,bottom=True,top=True):
        for a,b in zip(rings,rings[1:]):
            for k in range(len(a)):faces.append((a[k],a[(k+1)%len(a)],b[(k+1)%len(a)],b[k]))
        if bottom and not (middle or distant):
            cap_faces.add(len(faces));faces.append(tuple(reversed(rings[0])))
        if top:
            cap_faces.add(len(faces));faces.append(tuple(rings[-1]))
    sides=16 if engineer else 12 if close else 8 if supporter_regions else 6
    def tube(a,b,ra,rb,group,col,bottom=True,top=True,head=False):
        a,b=Vector(a),Vector(b);axis=(b-a).normalized();u=axis.cross(Vector((0,0,1)))
        if u.length<.01:u=axis.cross(Vector((1,0,0)))
        u.normalize();v=axis.cross(u)
        n=12 if engineer else 4 if distant else 6
        profile=[(0,ra),(1,rb)]
        link([[vert(a+(b-a)*t+(u*math.cos(k*math.tau/n)+v*math.sin(k*math.tau/n))*r,col,group,head) for k in range(n)] for t,r in profile],bottom,top and (not distant or group==1))
    def shape(rows,group,col,upper=False,head=False,bottom=True,top=True,badge=None):
        rings=[]
        if distant and len(rows)>2:
            # Keep the brow and shoulder break. Dropping these maxima changes
            # projected area even when the head is only four pixels tall.
            keep={0,len(rows)//2,len(rows)-1,max(range(len(rows)),key=lambda i:rows[i][3])}
            if head and group==1 and len(rows)>5:keep.update((2,5))
            rows=[rows[i] for i in sorted(keep)]
        for x,y,z,rx,rz in rows:
            ring=[]
            segments=20 if (engineer or close) and head else 12 if head and supporter_regions and (not low_poly or group==1) else 8 if head else sides
            for k in range(segments):
                a=-k*math.tau/segments
                p=Vector((x+rx*math.cos(a),y,z+rz*math.sin(a)))
                uv=(.95,.018)
                if supporter_regions and head and group==2:
                    # Higher at the temple and forehead, lower at the nape. Part,
                    # crown and fringe have different profiles on the twelve cuts.
                    front=math.sin(a);part=math.cos(a+.46*pose)
                    hairline=.026*front-.017+.013*part
                    if pose in (3,10):hairline+=.028*max(0,front)+.012*abs(math.cos(a))
                    if pose in (2,8,11):hairline-=.035*(1-front)*.5
                    p.y+=hairline*(1-max(0,min(1,(y-.578)/.071)))
                    p.z-=.006*max(0,front)
                    p.x+=.006*part
                if head and group==1:
                    if supporter_regions and math.sin(a)>.05:
                        forward=math.sin(a); centre=math.exp(-(p.x/.029)**2)
                        p.z+=forward*(.029*centre*math.exp(-((y-.526)/.027)**2)
                            +.012*math.exp(-((y-.558)/.010)**2)
                            +.009*(1-centre)*math.exp(-((y-.519)/.017)**2))
                        p.x*=.93+.07*min(1,abs(y-.474)/.047)
                    uv=((.5+.32*p.x/.09)*.5,1-min(.96,max(.08,.965-(p.y-.453)*5.75))*256/544)
                    if math.sin(a)<-.3:uv=(.39,1-.16*256/544)
                if badge and math.sin(a)>.5:
                    is_cap=badge=='cap'
                    t=max(0,min(1,.5+p.x/(2*rx)))
                    h=max(0,min(1,(p.y-(.583 if is_cap else .11))/(.066 if is_cap else .29)))
                    uv=(((28 if is_cap else 0)+2+23*t)/512,(2+27*h)/544)
                surface=p.copy() if head and supporter_regions else None
                if surface is not None:
                    p.x*=.86;p.y=.455+1.12*(p.y-.455)
                if upper:p=torso(p)
                ring.append(vert(p,col,group,head,uv,surface))
            rings.append(ring)
        link(rings,bottom,top)
    def torso(p):
        x,y,z=p
        if engineer_colour is None:x*=.89+.022*(pose%10)
        z+=lean*min(1,max(0,y/.46));a=twist*min(1,max(0,y/.42))
        return hips+Vector((x*math.cos(a)+z*math.sin(a),y,z*math.cos(a)-x*math.sin(a)))
    shirt=(.77,.75,.72);skin=(.98,.96,.95);denim=(.21,.23,.25);hair=(.18,.12,.080)
    if engineer_colour is not None:
        shirt=engineer_colour;skin=[(.53,.32,.21),(.38,.208,.127),(.59,.39,.27),(.42,.26,.18)][pose];denim=(.045,.05,.06)
        headset=(.024,.029,.037)
        band=[(-.094,.55,.005),(-.088,.616,.005),(-.055,.654,.005),(0,.666,.005),(.055,.654,.005),(.088,.616,.005),(.094,.55,.005)]
        for a,b in zip(band,band[1:]):tube(torso(a),torso(b),.012,.012,3,headset,head=True)
        for sign in (-1,1):
            tube(torso((sign*.082,.55,.008)),torso((sign*.109,.55,.008)),.046,.041,3,headset,head=True)
        tube(torso((.107,.54,.015)),torso((.056,.49,.117)),.007,.007,3,headset,head=True)
        for side in (-1,1):
            shape([(side*.102,.515,.006,.015,.028),(side*.105,.547,.005,.021,.038),
                   (side*.101,.581,.005,.017,.028)],3,(.055,.063,.069),True,True)
        # The jaw projects from the neck, and the nose and eye sockets have a
        # distinct profile even for the operator seen edge-on at the end desk.
        shape([(0,.395,0,.053,.051),(0,.458,.007,.053,.054)],1,skin,True,True)
        skin_rings=[];hair_rings=[]
        hair=[(.059,.037,.024),(.034,.022,.018),(.082,.052,.036),(.093,.069,.052)][pose]
        for centre_y,z,rx,rz in [(.442,.046,.031,.043),(.452,.031,.053,.066),
                (.473,.020,.071,.079),(.505,.014,.081,.084),(.531,.011,.089,.091),
                (.548,.010,.091,.092),(.575,.007,.094,.096),
                (.614,.002,.090,.091),(.642,0,.071,.074),(.659,-.002,.031,.035)]:
            ring=[];seam=[]
            for k in range(20):
                a=-k*math.tau/20;y=centre_y
                if y==.575:
                    y+=.026*math.sin(a)+.005*math.cos(2*a+pose)
                pos=torso((rx*math.cos(a),y,z+rz*math.sin(a)))
                if centre_y<=.575:ring.append(vert(pos,skin,1,True))
                if centre_y>=.575:seam.append(vert(pos,hair,2,True))
            if ring:skin_rings.append(ring)
            if seam:hair_rings.append(seam)
        link(skin_rings,top=False);link(hair_rings,bottom=False)
        shape([(0,.506,.099,.011,.011),(0,.514,.105,.020,.017),
               (0,.525,.104,.015,.020),(0,.552,.097,.009,.009)],1,skin,True,True)
        for side in (-1,1):
            x=side*.038
            shape([(x,.541,.096,.013,.005),(x,.546,.097,.020,.008),(x,.550,.096,.014,.006)],
                  3,(.51,.44,.36),True,True)
            shape([(x,.541,.103,.006,.003),(x,.549,.104,.006,.002)],3,(.044,.033,.026),True,True)
            tube(torso((side*.019,.558,.101)),torso((side*.061,.558,.085)),.0035,.003,3,hair,head=True)
        shape([(0,.479,.099,.020,.003),(0,.482,.100,.025,.003)],3,tuple(c*.66 for c in skin),True,True)
    def arm_pose(side):
        if engineer:
            return (side*.220,.15,.085),(side*.156,.111,.33+.014*(pose%2))
        e=(side*.21,.17,.075);hand=(side*.148,.065,.245)
        if pose==1:e=(side*.19,.12,.22);hand=(side*.07,.075,.27)
        if pose==2:e=(side*.197,.16+.035*side,.12);hand=(.07+side*.040,.289+.015*side,.222+.034*side)
        if pose==9:e=(side*.209,.20+.031*side,.095);hand=(.077+side*.029,.412+.047*side,.220+.028*side)
        if pose==3:e=(side*.18,.18,.08);hand=(-side*.07,.21,.14)
        if pose==4 and side==1:e=(.21,.39,.08);hand=(.025,.588,.155)
        if pose==5:e=(side*.155,.24,.09);hand=(side*.045,.26,.29)
        if pose==6:e=(side*.215,.18,.060);hand=(side*.128,.102,.127) if side==1 else (.008,.305,.155)
        if pose==7:e=(side*.31,.47,.025);hand=(side*.29,.70,.11)
        if pose==8 and side==-1:e=(-.23,.22,0);hand=(-.36,.30,.03)
        if pose==10:e=(side*.22,.24,.035);hand=(side*.16,.04,.045)
        if pose==11 and side==1:e=(.24,.25,.065);hand=(.32,.34,.21)
        return e,hand
    jacket=supporter_regions and pose in (1,6,11)
    hem=.165 if jacket else .147
    if close:
        # A gathered hem, relaxed waist and dropped shoulder under the sleeve.
        shape([(0,-.014,.003,hem,.111),(0,.009,.008,hem+.012,.117),
               (0,.033,.005,hem-.001,.109),(.003,.061,.011,hem+.017,.118),
               (0,.091,.010,.156,.113),(-.003,.132,.007,.16,.117),
               (0,.239,.009,.172,.118),(0,.307,.007,.186,.127),
               (0,.351,.001,.177,.112),(0,.388,0,.144,.085),
               (0,.405,.007,.084,.066),(0,.414,.007,.070,.058)],0,shirt,True,badge='chest')
        shape([(0,.403,.007,.083,.066),(0,.418,.007,.073,.062)],0,(.39,.38,.37),True)
    else:shape([(0,-.013,.003,hem,.110),(0,.039,.005,hem+.013,.117),(0,.132,.003,.164,.119),
           (0,.285,.010,.190,.126),(0,.348,.001,.192,.111),(0,.388,0,.144,.085),
           (0,.417,.007,.072,.057)],0,shirt,True,badge='chest' if supporter_regions else None)
    if close:
        # Recess the neck below a projected chin and sculpt the eye socket.
        shape([(0,.394,.004,.056,.054),(0,.437,.004,.054,.056),
               (0,.458,.015,.054,.074),(0,.469,.024,.063,.084),
               (0,.490,.024,.076,.084),(0,.519,.022,.087,.093),
               (0,.526,.021,.089,.094),(0,.546,.022,.090,.090),
               (0,.558,.021,.091,.093),(0,.581,.012,.09,.093),
               (0,.607,.005,.084,.086),(0,.636,0,.058,.063)],1,skin,True,True)
    elif not engineer:shape([(0,.395,.009,.054,.054),(0,.443,.011,.058,.060),(0,.482,.024,.073,.082),(0,.528,.024,.087,.094),(0,.55,.025,.091,.094),(0,.603,.008,.088,.089),(0,.638,0,.061,.065)],1,skin,True,True)
    capped=pose in (0,4,7,9) and supporter_regions
    if supporter_regions and not capped:
        # Cropped/receding cuts hug the scalp. Longer cuts broaden at the
        # sides and taper to a nape instead of a horizontal band.
        short=pose in (3,10)
        shape([(0,.582,.008,.089,.092),(-.003,.608,.005,.092,.096),
               (-.004,.637,.001,.070 if short else .081,.072 if short else .083),
               (.001,.648 if short else .664,-.008,.038,.045)],2,hair,True,True)
        if not engineer and not distant and pose in (2,8,11):
            for sign in (-1,1):
                shape([(sign*.068,.479,-.036,.025,.048),(sign*.079,.525,-.029,.026,.067),
                       (sign*.080,.588,-.019,.025,.072)],2,hair,True,True)
    elif not engineer:
        shape([(0,.579,.009,.096,.102),(0,.620,.006,.092,.100),(0,.646,.002,.071,.074),
               (0,.659,-.004,.039,.043)],5 if capped else 2,shirt if capped else hair,True,True,badge='cap' if capped else None)
    if not engineer and pose in (0,4,7,9):
        shape([(0,.582,.066,.094,.113),(0,.592,.067,.093,.117)],5 if capped else 4,(.64,.63,.61) if capped else (.43,.44,.47),True,True)
    elif not engineer and pose in (2,5,8):
        shape([(0,.460,-.087,.043,.042),(0,.514,-.090,.067,.064),(0,.594,-.062,.074,.068)],2,hair,True,True)
    # Outer layers change the silhouette as well as the colour.
    if not engineer and pose in (1,6,11) and not distant:
        shape([(0,.298,-.077,.108,.062),(0,.354,-.085,.143,.087),(0,.414,-.061,.10,.061)],0 if supporter_regions else 4,(.53,.52,.50) if supporter_regions else (.33,.32,.32),True)
        for sign in (-1,1):
            tube(torso((sign*.045,.394,.083)),torso((sign*.052,.289,.119)),.004,.003,4,(.68,.65,.59))
    if not engineer and not distant and pose in (3,10):
        for sign in (-1,1):
            shape([(sign*.102,.517,.001,.02,.032),(sign*.10,.563,.003,.022,.043),(sign*.093,.585,.006,.018,.029)],4,(.06,.066,.072),True,True)
    if supporter_regions and not distant:
        for sign in (-1,1):
            shape([(sign*.086,.504,.011,.008,.013),(sign*.091,.522,.009,.014,.020),
                   (sign*.09,.542,.008,.010,.016)],1,(.78,.65,.60),True,True)
        if pose in (5,8,11):
            # Scarf ends lie diagonally over the chest. The collar overlaps
            # their upper ends and shades the base of the neck.
            shape([(.056,.18,.125,.032,.011),(.066,.30,.128,.037,.014),
                   (.033,.406,.077,.033,.016)],5,(.63,.65,.62),True)
            shape([(0,.392,.011,.105,.080),(0,.424,.013,.082,.070)],5,shirt,True)
    if not engineer and not distant and pose in (2,5,8,10):
        shape([(0,.029,0,.16,.115),(0,.057,0,.164,.117)],4,(.65,.65,.60),True)
    if not engineer and not distant and pose in (0,3,4,9):
        shape([(0,.397,.004,.098,.078),(0,.423,.008,.071,.067)],4,(.34,.32,.29),True)
    # The jacket hem overlaps the waistband. Seated trousers bear on the
    # chair at zero, while standing figures use the shoe sole as their pivot.
    shape([(0,hips.y-(.14 if up else .16),-.006,.134,.10),
           (0,hips.y-.052,0,.171,.118),(0,hips.y+.034,0,.145,.102)],4,denim,top=False)
    for side in (-1,1):
        if up:
            x=side*(.139 if pose!=10 else .157)
            z=.048 if side==1 else -.046
            # A single continuous trouser surface runs through the knee.
            shape([(x,.074,z,.068,.071),(x,.23,z+.009,.077,.082),
                   (side*.116,.45,z+.052,.087,.089),
                   (side*.111,.53,z+.044,.098,.101),
                   (side*.084,.81,.005,.108,.115),
                   (side*.078,.93,0,.104,.108)],4,denim,bottom=False,top=False)
            y=.04
        else:
            knee=(side*.112,.18,.26)
            foot=(side*(.085 if pose==8 else .138),-.23,.24)
            if not engineer and pose==3 and side==1:knee=(-.06,.30,.32);foot=(-.20,-.11,.26)
            tube(hips+Vector((side*.094,-.070,-.025)),knee,.119,.089,4,denim,bottom=False)
            # The calf tapers from a compressed kneecap to a turned trouser cuff.
            kx,ky,kz=knee
            fx,fy,fz=foot
            shape([(fx,fy,fz,.056,.060),(fx,fy+.043,fz+.004,.061,.063),
                   ((kx+fx)/2,(ky+fy)/2,(kz+fz)/2-.012,.067,.076),
                   (kx,ky-.030,kz+.004,.079,.084),(kx,ky+.025,kz-.008,.073,.075)],4,denim,top=False)
            x,y,z=foot
        shape([(x,y-.040,z+.041,.055,.103),(x,y-.017,z+.051,.070,.119),(x,y+.026,z+.040,.066,.105),(x,y+.066,z-.003,.052,.059)],4,(.038,.041,.046) if engineer else (.34,.32,.29))
        e,hand=arm_pose(side)
        a,b,c=torso((side*.157,.35,0)),torso(e),torso(hand)
        shoulder=torso((side*.137,.366,-.004))
        if engineer or close:
            # Rotate one continuous surface through the elbow instead of
            # intersecting two cylinders, whose end caps show in profile.
            normal=(b-a).cross(c-b).normalized()
            def arm_surface(path,group,tone):
                rings=[]
                steps=8 if close else 12
                for i,(centre,r,depth) in enumerate(path):
                    axis=(path[min(len(path)-1,i+1)][0]-path[max(0,i-1)][0]).normalized()
                    across=axis.cross(normal)
                    rings.append([vert(centre+r*math.cos(k*math.tau/steps)*normal+depth*math.sin(k*math.tau/steps)*across,
                                       tone,group) for k in range(steps)])
                link(rings)
            if close:
                wrist=(c-b).normalized()
                arm_surface([(shoulder,.050,.057),(a.lerp(b,.12),.074,.079),
                             (a.lerp(b,.36),.070,.074),(a.lerp(b,.54),.061,.063),
                             (a.lerp(b,.60),.065,.067),(a.lerp(b,.64),.061,.063)],0,shirt)
                arm_surface([(a.lerp(b,.61),.051,.052),(a.lerp(b,.84),.044,.046),
                             (b,.039,.043),(b.lerp(c,.22),.044,.045),
                             (b.lerp(c,.45),.041,.042),(b.lerp(c,.81),.030,.031),(c,.026,.026)],
                            0 if jacket else 6,shirt if jacket else skin)
                arm_surface([(c-wrist*.007,.026,.025),(c+wrist*.027,.034,.023),
                             (c+wrist*.054,.035,.019),(c+wrist*.078,.024,.011),
                             (c+wrist*.085,.014,.006)],1,skin)
                thumb=c+wrist*.022+Vector((-side*.023,.003,.006))
                tube(thumb,thumb+wrist*.035,.014,.009,1,skin)
                if side==-1 and pose in (0,2,4,5,7,8,9):
                    arm_surface([(c-wrist*.026,.031,.032),(c-wrist*.007,.030,.031)],3,(.034,.039,.043))
                continue
            arm_surface([(shoulder,.049,.058),(a.lerp(b,.15),.067,.075),
                         (a.lerp(b,.44),.064,.068),(a.lerp(b,.64),.056,.058)],0,shirt)
            wrist=(c-b).normalized()
            arm_surface([(a.lerp(b,.60),.049,.051),(a.lerp(b,.84),.045,.045),(b,.041,.043),
                         (b.lerp(c,.19),.044,.045),(b.lerp(c,.38),.045,.045),
                         (b.lerp(c,.73),.034,.036),(c,.028,.030),
                         (c+wrist*.031,.032,.027),(c+wrist*.055,.030,.020),
                         (c+wrist*.079,.021,.012)],1,skin)
            continue
        # A continuous sleeve head covers the deltoid while the lower cuff
        # follows the upper arm. A naked open tube leaves a notch at the shoulder.
        if distant:tube(shoulder,a.lerp(b,.67),.078,.058,0,shirt)
        else:
            tube(shoulder,a.lerp(b,.30),.059,.078,0,shirt)
            tube(a.lerp(b,.25),a.lerp(b,.67),.077,.058,0,shirt,bottom=False)
        sleeves=supporter_regions and pose in (1,6,11)
        # The jacket shader can extend the sleeve to the wrist on this same pose.
        arm=0 if sleeves else 6 if supporter_regions else 1
        tube(a.lerp(b,.62),b,.051,.044,arm,shirt if sleeves else skin,bottom=False)
        tube(b-(c-b).normalized()*.026,c,.045,.032,arm,shirt if sleeves else skin,top=False)
        wrist=(c-b).normalized()
        knuckle=c+wrist*.047
        tube(c,knuckle,.031,.038,1,skin,bottom=False)
        tube(knuckle,c+wrist*.079,.038,.017,1,skin,bottom=False)
        if not distant and not middle:
            thumb=c+wrist*.024+Vector((-side*.026,.002,.008))
            tube(thumb,thumb+wrist*.033,.013,.010,1,skin)
    if pose==5:
        shape([(0,.265 if pose==5 else .535,.29,.038,.014),(0,.375 if pose==5 else .63,.285,.038,.014)],3,(.09,.097,.10),True)
    mesh=bpy.data.meshes.new('Pit wall engineer' if engineer_colour is not None else 'Grandstand pose %02d'%pose);mesh.from_pydata(verts,[],faces);mesh.materials.append(material);mesh.update()
    color=mesh.color_attributes.new(name='Wardrobe',type='BYTE_COLOR',domain='POINT')
    for i,c in enumerate(colors):color.data[i].color=c
    uv=mesh.uv_layers.new(name='Wardrobe groups')
    for poly in mesh.polygons:
        poly.use_smooth=not supporter_regions or poly.index not in cap_faces
        for li in poly.loop_indices:uv.data[li].uv=tags[mesh.loops[li].vertex_index]
    layer=mesh.uv_layers.new(name='Artwork')
    for poly in mesh.polygons:
        # Keep the print on the front panel. Side and rear faces use plain cloth.
        panel=[art[i] for i in poly.vertices]
        badge=[u<56/512 and v<32/544 for u,v in panel]
        for li,uv in zip(poly.loop_indices,panel):
            layer.data[li].uv=(.95,.018) if any(badge) and not all(badge) else uv
    if supporter_regions:
        finish=mesh.uv_layers.new(name='Surface relief')
        for loop in mesh.loops:finish.data[loop.index].uv=finish_uv[loop.vertex_index]
        if not middle and not low_poly:
            # Bake the reach of ambient light at the collar, armpit, grip,
            # knees and cap brim using this pose's actual occluding surfaces.
            bvh=BVHTree.FromPolygons(verts,faces)
            shade=[]
            for vertex in mesh.vertices:
                n=vertex.normal.normalized();u=n.orthogonal().normalized();v=n.cross(u)
                start=vertex.co+n*.0018;occ=0
                for ray in range(12):
                    h=(ray+.5)/12;angle=ray*2.399963
                    direction=n*math.sqrt(h)+(u*math.cos(angle)+v*math.sin(angle))*math.sqrt(1-h)
                    _,_,_,distance=bvh.ray_cast(start,direction,.21)
                    if distance is not None:occ+=1-distance/.21
                shade.append(1-.35*occ/12)
            for i,c in enumerate(colors):
                color.data[i].color=(*[k*shade[i] for k in c[:3]],1)
            samples={}
            for poly in mesh.polygons:
                if not poly.use_smooth:continue
                for li in poly.loop_indices:
                    vertex=mesh.loops[li].vertex_index
                    samples.setdefault(tags[vertex],{})[vertex]=mesh.corner_normals[li].vector.copy()
            caches={}
            for region,entries in samples.items():
                tree=KDTree(len(entries))
                for index in entries:tree.insert(verts[index],index)
                tree.balance();caches[region]=(tree,entries,shade)
            _pose_normals[pose]=caches
        elif pose in _pose_normals:
            normals=[normal.vector.copy() for normal in mesh.corner_normals]
            for poly in mesh.polygons:
                if not poly.use_smooth:continue
                for li in poly.loop_indices:
                    vertex=mesh.loops[li].vertex_index
                    tree,entries,shade=_pose_normals[pose][tags[vertex]]
                    _,nearest,distance=tree.find(verts[vertex])
                    candidate=entries[nearest]
                    if distance<.043 and candidate.dot(normals[li])>.60:normals[li]=candidate
                    color.data[vertex].color=(*[k*shade[nearest] for k in colors[vertex][:3]],1)
            mesh.normals_split_custom_set(normals)
    mesh.uv_layers.active_index=0
    return mesh
