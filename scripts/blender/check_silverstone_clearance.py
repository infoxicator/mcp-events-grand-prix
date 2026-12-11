"""Sweep the Silverstone driving, pit and garage routes against the Blender meshes."""
import json
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree


def check(path, height, venue='Silverstone', landmark='BritanniaScreen'):
    samples = path['samples']
    length = path['length']
    vertices, faces, locations = [], [], []
    footprints = []

    def sweep(lane, sections):
        previous = None
        for point, offset, half_width, headroom in sections:
            x = point['x'] - point['tz'] * offset
            z = point['z'] + point['tx'] * offset
            station = point['d']
            foot = height(station) + .16  # Leave room for paint and pavement microgeometry.
            start = len(vertices)
            for side, level in [(-1,foot),(1,foot),(1,foot+headroom),(-1,foot+headroom)]:
                v = side * half_width
                vertices.append((x-point['tz']*v, -z-point['tx']*v, level))
            footprints.append((x,-z))
            if previous is not None:
                for k in range(4):
                    j = (k+1)%4
                    faces.append((previous+k,previous+j,start+j,start+k))
                    locations.append((lane,round(station)))
            # Check each cross-section as well as the continuous floor, roof and sides.
            faces.append(tuple(start+k for k in range(4)))
            locations.append((lane,round(station)))
            previous = start

    sweep('track', ((p,0,p['width']-.04,3.54) for p in samples))
    pit = [p for p in samples if p['d']>=path['pitEntry']] + [p for p in samples if p['d']<=path['pitExit']]
    # The full painted travelling lane clears a car and the taller safety vehicle.
    sweep('pit', ((p,p['pit'],3.12,1.94) for p in pit))
    for box in path['pitBoxes']:
        route = []
        for p in pit:
            gap = (p['d']-box['distance']+length/2)%length-length/2
            if gap < -26 or gap > 22:
                continue
            def ramp(a,b):
                u = min(1,max(0,(gap-a)/(b-a)))
                return u*u*(3-2*u)
            route.append((p,p['pit']+path.get('pitSide',-1)*5*ramp(-24,-8)*(1-ramp(3,20)),1.05,1.27))
        sweep('garage '+str(box['bay']), route)

    if not any(landmark in obj.name for obj in bpy.context.scene.objects):
        raise RuntimeError(f'Load the {venue} circuit before checking clearance')
    corridor = BVHTree.FromPolygons(vertices,faces)
    near = KDTree(len(footprints))
    for i,(x,y) in enumerate(footprints):
        near.insert((x,y,0),i)
    near.balance()
    offenders = {}
    for obj in bpy.context.scene.objects:
        if obj.type!='MESH' or obj.name.startswith('LOD_'):
            continue
        world = obj.matrix_world
        if obj.name.startswith('Instance_'):
            centre = world.translation
            radius = max((world @ Vector(c)-centre).length for c in obj.bound_box)
            if near.find((centre.x,centre.y,0))[2] > radius+9:
                continue
        tree = BVHTree.FromPolygons([world @ v.co for v in obj.data.vertices],
                                    [tuple(p.vertices) for p in obj.data.polygons])
        for index,_ in corridor.overlap(tree):
            lane,station = locations[index]
            offenders.setdefault((lane,obj.name),set()).add(station)
    for (lane,obj),stations in sorted(offenders.items()):
        print(f'{lane} intersects {obj} at {min(stations)}..{max(stations)} m')
    if offenders:
        raise ValueError(f'{len(offenders)} mesh/lane intersections at {venue}')
    print(f'{venue} racing surface, pit lane and {len(path["pitBoxes"])} garage routes clear across {len(samples)} survey stations')


def check_saved(circuit, checker):
    root = Path(__file__).resolve().parents[2]
    path = json.loads((root/f'data/{circuit}-render-path.json').read_text())
    heights = json.loads((root/f'src/race/assets/circuits/{circuit}-manifest.json').read_text())['heights']

    def height(d):
        t=d%path['length']*len(heights)/path['length']
        a,b,c,v=[heights[(int(t)+k)%len(heights)] for k in (-1,0,1,2)]
        u=t%1
        return .5*(2*b+(c-a)*u+(2*a-5*b+4*c-v)*u*u+(3*b-a-3*c+v)*u**3)

    checker(path,height)


if __name__ == '__main__':
    check_saved('silverstone',check)
