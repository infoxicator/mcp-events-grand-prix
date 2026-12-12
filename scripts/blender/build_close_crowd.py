"""Run with Blender -b -P scripts/blender/build_close_crowd.py."""
import gzip, sys, tempfile
from pathlib import Path
import bpy

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here))
from grandstand_people import spectator_mesh

bpy.ops.wm.read_factory_settings(use_empty=True)
material = bpy.data.materials.new('Spectator0')
for pose in range(12):
    mesh = spectator_mesh(material, pose, supporter_regions=True, close=True)
    actor = bpy.data.objects.new(f'Fan{pose:02}', mesh)
    bpy.context.scene.collection.objects.link(actor)

with tempfile.TemporaryDirectory() as directory:
    raw = Path(directory) / 'fans.glb'
    bpy.ops.export_scene.gltf(filepath=str(raw), export_format='GLB',
                              export_vertex_color='ACTIVE', export_yup=True)
    output = here.parents[1] / 'src/race/assets/circuits/fans.glb.gz'
    output.write_bytes(gzip.compress(raw.read_bytes(), mtime=0))
