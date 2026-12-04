"""Check the saved stand envelopes against every track leg and surrounding meshes.

Run with blender -b scripts/blender/<circuit>.blend --python-exit-code 1
--python scripts/blender/check_grandstand_clearance.py.
"""
import json
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0,str(Path(__file__).parent))
from check_monza_clearance import barrier_distance
from grandstands import BANK_RAIL_V, BAY, COLUMNS, PITCH, SITES, footprint_distance, frame, local_bounds, rise


def check(cid, path):
    sites=SITES[cid]
    samples=path['samples']
    def sample(d):
        a,b=samples[d//2:d//2+2]
        t=(d-a['d'])/(b['d']-a['d'])
        return {k:a[k]+(b[k]-a[k])*t for k in ('x','z','tx','tz')}
    def pt(d,off):
        p=sample(d)
        return p['x']-off*p['tz'],0,p['z']+off*p['tx']

    equipment=[]
    if cid=='monza':
        for station in (1010,4180,5320):
            lane=barrier_distance(path,station)+9
            equipment.extend(pt(d,off) for d,off in ((station,lane),(station+4,lane),(station,lane+8)))
    issues=set()
    envelopes=[]
    limits=[max(barrier_distance(path,p['d']),abs(p['pit'])+4.6) for p in samples]
    for s in sites:
        axes=frame(s,sample,pt)
        margin=min(footprint_distance(s,axes,p['x'],p['z'])-limit for p,limit in zip(samples,limits))
        # One metre for the gaps between consecutive samples, two for fences/hardware.
        if margin<3:issues.add(f'{s.name}: only {margin:.2f} m outside track envelope')
        half,front,rear=local_bounds(s)
        cx,cz,cs,sn=axes
        corners=[(cx+cs*u-sn*v,-cz+sn*u+cs*v) for u,v in
                 [(-half,front),(half,front),(half,rear),(-half,rear)]]
        # Include buried footings and roof/flag peaks.
        tag=f'StandFooting_{s.d}_'
        surface='Grass' if s.style=='bank' else 'StandApron'
        footing=bpy.data.objects[tag+surface]
        floor=min(v.co.z for v in footing.data.vertices)-.1
        ceiling=max(v.co.z for obj in bpy.context.scene.objects if obj.name.startswith(tag)
                    for v in obj.data.vertices)+1.2
        if s.style=='bank':ceiling+=1.8
        verts=[(x,y,h) for h in (floor,ceiling) for x,y in corners]
        polys=[(0,1,2,3),(4,5,6,7),*((k,(k+1)%4,(k+1)%4+4,k+4) for k in range(4))]
        tree=BVHTree.FromPolygons(verts,polys)
        for other,_,_,_,_,other_tree in envelopes:
            if tree.overlap(other_tree):issues.add(f'{s.name} overlaps {other.name}')
        envelopes.append((s,axes,np.min(verts,axis=0),np.max(verts,axis=0),(floor,ceiling),tree))
        print(f'{s.name}: {margin:.1f} m clear of every track and pit envelope',flush=True)

    # Sample the actual exported grass triangles below both edges of every bay.
    # This includes the raised verge and the diagonal split of each DEM quad.
    terrain=[]
    for obj in bpy.context.scene.objects:
        if obj.name.startswith('StandFooting_') or obj.type!='MESH' or not obj.data.materials or obj.data.materials[0].name!='Grass':continue
        bounds=[obj.matrix_world @ Vector(c) for c in obj.bound_box]
        lo,hi=np.min(bounds,axis=0),np.max(bounds,axis=0)
        tree=BVHTree.FromPolygons([obj.matrix_world @ v.co for v in obj.data.vertices],
                                  [tuple(p.vertices) for p in obj.data.polygons])
        terrain.append((lo,hi,tree))
    terrain_samples=0
    bank_surfaces={}
    for s,(cx,cz,cs,sn),_,_,(bottom,_),_ in envelopes:
        half,front,rear=local_bounds(s)
        bank=s.style=='bank'
        footing=bpy.data.objects[f'StandFooting_{s.d}_'+('Grass' if bank else 'StandApron')]
        coords=[v.co for v in footing.data.vertices]
        mesh=BVHTree.FromPolygons(coords,[tuple(p.vertices) for p in footing.data.polygons])
        if bank:
            bank_surfaces[s]=mesh
            rail=bpy.data.objects[f'StandFooting_{s.d}_BankTimber'].data
            rails=BVHTree.FromPolygons([v.co for v in rail.vertices],[tuple(p.vertices) for p in rail.polygons])
            # Probe both sides of each joint as well as the centre of each span.
            for j in range(2*s.bays):
                for frac in (.001,.5,.999):
                    u=(j+frac-s.bays)*BAY/2
                    v=BANK_RAIL_V-.07
                    x,y=cx+cs*u-sn*v,-cz+sn*u+cs*v
                    hit=rails.ray_cast((x,y,100),(0,0,-1),200)[0]
                    turf=mesh.ray_cast((x,y,100),(0,0,-1),200)[0]
                    if hit is None or turf is None or not .57<hit.z-turf.z<.95:
                        issues.add(f'{s.name}: broken rail at {u:.2f} m')
        def ground(x,y):
            hits=[]
            for lo,hi,tree in terrain:
                if lo[0]<=x<=hi[0] and lo[1]<=y<=hi[1]:
                    hit=tree.ray_cast((x,y,100),(0,0,-1),200)[0]
                    if hit is not None:hits.append(hit.z)
            if not hits:raise ValueError(f'{s.name}: missing circuit ground')
            return max(hits)
        # Verify every exposed perimeter vertex against the original terrain.
        # Every front and rear bay station must meet the field at the toe.
        toes=0
        for co in coords:
            dx,dy=co.x-cx,co.y+cz
            u,v=dx*cs+dy*sn,-dx*sn+dy*cs
            edge=(abs(u)>s.bays*8.4/2+.5 or v<-1.7 or v>s.rows*1.48+1) if bank else (
                abs(abs(u)-half)<.02 or abs(v-front)<.02 or abs(v-rear)<.02)
            if edge:
                toes+=1
                gap=co.z-ground(co.x,co.y)
                if not -.26<=gap<=.015:issues.add(f'{s.name}: perimeter gap {gap:.3f} m')
        if toes<2*s.bays:issues.add(f'{s.name}: incomplete toe inspection')
        terrain_samples+=toes
        for i in range(2*s.bays+1):
            u=(i/2-s.bays/2)*8.4
            for v in (0,(s.rows-1)*(1.48 if bank else PITCH)):
                x,y=cx+cs*u-sn*v,-cz+sn*u+cs*v
                hit=mesh.ray_cast((x,y,100),(0,0,-1),200)[0]
                terrain_samples+=1
                if hit is None or hit.z<ground(x,y)-.12:issues.add(f'{s.name}: ground through seating area')
    print(f'{cid}: {terrain_samples} foundation-to-terrain samples',flush=True)
    fans={site:0 for site in sites}
    bays={site:0 for site in sites}
    stools={tuple(o.matrix_world.translation) for o in bpy.context.scene.objects if o.name.startswith('Instance_BankStool')}
    seated=set()
    bank_poses={s:[] for s in bank_surfaces}
    setbacks=[]
    for obj in bpy.context.scene.objects:
        if obj.type!='MESH' or obj.name.startswith(('LOD_','StandFooting_')):continue
        material=obj.data.materials[0].name
        if obj.name.startswith('Instance_BankStool'):continue
        if obj.name.startswith(('Instance_StandFan','Instance_GrandstandBay')):
            x,y,_=obj.matrix_world.translation
            containing=[(s,axes) for s,axes,*_ in envelopes if footprint_distance(s,axes,x,-y)<.001]
            if len(containing)!=1:
                issues.add(f'{obj.name} outside its seating area')
                continue
            site,axes=containing[0]
            counts=fans if obj.name.startswith('Instance_StandFan') else bays
            counts[site]+=1
            if site.style=='bank' and counts is fans:
                pose=int(obj.data.name.split()[-1].partition('.')[0])
                cx,cz,cs,sn=axes
                for corner in obj.bound_box:
                    xx,yy,_=obj.matrix_world @ Vector(corner)
                    setback=-(xx-cx)*sn+(yy+cz)*cs-(BANK_RAIL_V+.056)
                    setbacks.append(setback)
                    if setback<.65:issues.add(f'{obj.name}: only {setback:.3f} m behind rail')
                if pose in (6,7,10):
                    bank_poses[site].append(pose)
                    # Inspect actual sole vertices for both shoes.
                    for side in (-1,1):
                        gaps=[]
                        for vert in obj.data.vertices:
                            if vert.co.z>.001 or vert.co.x*side<=0:continue
                            sole=obj.matrix_world @ vert.co
                            turf=bank_surfaces[site].ray_cast((sole.x,sole.y,100),(0,0,-1),200)[0]
                            if turf is not None:gaps.append(sole.z-turf.z)
                        if not gaps or min(gaps)>.018 or min(gaps)<-.12:
                            issues.add(f'{obj.name}: unsupported standing shoe')
                else:
                    seated.add(tuple(obj.matrix_world.translation))
            for corner in obj.bound_box:
                x,y,_=obj.matrix_world @ Vector(corner)
                if footprint_distance(site,axes,x,-y)>.02:
                    issues.add(f'{obj.name} extends beyond {site.name}')
                    break
            continue
        if material in ('Grass','LeafLitter','RoughMeadow','GrandstandFlag'):continue
        world=obj.matrix_world
        bbox=[world @ Vector(c) for c in obj.bound_box]
        lo,hi=np.min(bbox,axis=0),np.max(bbox,axis=0)
        if material=='Trunk' or material.startswith('Canopy'):
            x,y,_=world.translation
            radius=max(math.hypot(p.x-x,p.y-y) for p in bbox)
            if any(math.hypot(x-ex,-y-ez)<radius+4.5 for ex,_,ez in equipment):
                issues.add(f'{obj.name} enters recovery or camera equipment clearance')
            for site,axes,*_ in envelopes:
                if footprint_distance(site,axes,x,-y,sightline=True)<radius:
                    issues.add(f'{obj.name} enters {site.name} viewing corridor')
        nearby=[entry for entry in envelopes if (entry[2]<=hi).all() and (entry[3]>=lo).all()]
        if not nearby:continue
        vv=np.empty(len(obj.data.vertices)*3,dtype=np.float32)
        obj.data.vertices.foreach_get('co',vv)
        matrix=np.asarray(world)
        vv=vv.reshape(-1,3)@matrix[:3,:3].T+matrix[:3,3]
        tree=None
        for s,(cx,cz,cs,sn),_,_,(low,high),prism in nearby:
            # Checking contained vertices also catches a small object entirely
            # enclosed by the prism (BVH surface intersection alone misses it).
            dx,dy=vv[:,0]-cx,vv[:,1]+cz
            half,front,rear=local_bounds(s)
            u,v=dx*cs+dy*sn,-dx*sn+dy*cs
            inside=(abs(u)<half)&(front<v)&(v<rear)&(low<vv[:,2])&(vv[:,2]<high)
            if inside.any():
                issues.add(f'{s.name} intersects {obj.name} ({material})')
                continue
            if tree is None:tree=BVHTree.FromPolygons(vv,[tuple(p.vertices) for p in obj.data.polygons])
            if prism.overlap(tree):issues.add(f'{s.name} intersects {obj.name} ({material})')
    for site in sites:
        capacity=site.bays*site.rows*COLUMNS
        occupancy=fans[site]/capacity
        if bays[site]!=site.bays or not .80<=occupancy<=.90:
            issues.add(f'{site.name}: {bays[site]} bays, {fans[site]}/{capacity} occupied')
    if stools!=seated:issues.add('Seated bank spectators and supporting stools do not match')
    for s,poses in bank_poses.items():
        cheering=poses.count(7)/len(poses)
        if not .15<=cheering<=.20:issues.add(f'{s.name}: {cheering:.1%} cheering')
        print(f'{s.name}: {cheering:.1%} cheering among {len(poses)} standing fans')
    print(f'{cid}: {len(stools)} occupied stools, minimum bank spectator setback {min(setbacks):.3f} m')
    if issues:raise ValueError('\n'+'\n'.join(sorted(issues)))
    print(f'{cid}: {len(sites)} stand envelopes, their crowds, vegetation and neighboring scenery clear')


if __name__=='__main__':
    cid=Path(bpy.data.filepath).stem
    root=Path(__file__).resolve().parents[2]
    check(cid,json.loads((root/f'data/{cid}-render-path.json').read_text()))
