"""Render fitted summer looks; also save an editable GLB-derived Blender scene."""
import argparse
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument('merged_glb')
parser.add_argument('artifacts')
parser.add_argument('--wearable')
argv = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
cfg = parser.parse_args(argv)
path = Path(cfg.artifacts).resolve()
path.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(Path(cfg.merged_glb).resolve()))
scene = bpy.context.scene
rig = next(o for o in scene.objects if o.type == 'ARMATURE')
meshes = [o for o in scene.objects if o.type == 'MESH']
motion_data = rig.animation_data
print('Tracks:', [(t.name,[(s.name,s.action.name,s.frame_start,s.frame_end) for s in t.strips]) for t in motion_data.nla_tracks], flush=True)
camera_data = bpy.data.cameras.new('Wardrobe editorial camera')
camera = bpy.data.objects.new('Wardrobe editorial camera', camera_data)
scene.collection.objects.link(camera)
scene.camera = camera
camera_data.type = 'ORTHO'
scene.world = bpy.data.worlds.new('Soft clay studio')
scene.world.color = (.34,.34,.34)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.use_denoising = True
scene.render.threads_mode = 'FIXED'
scene.render.threads = 7
scene.render.resolution_x = 500
scene.render.resolution_y = 620
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.film_transparent = True
scene.view_settings.view_transform = 'AgX'
def light(name, xyz, energy, size):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy, data.shape, data.size = energy, 'DISK', size
    handy = bpy.data.objects.new(name, data)
    scene.collection.objects.link(handy)
    handy.location = xyz
    handy.rotation_euler = (Vector((0,0,1.9))-handy.location).to_track_quat('-Z','Y').to_euler()
light('Key', (2,-4,5), 430, 4)
light('Fill',(-3,-1,3), 220, 4)
light('Rim', (1,3,4), 320, 3)
def view(yaw, target):
    camera.location = Vector(target)+Vector((5*math.sin(yaw),-5*math.cos(yaw),.60))
    camera.rotation_euler = (Vector(target)-camera.location).to_track_quat('-Z','Y').to_euler()
def apply_outfit(wears):
    for obj in meshes:
        wid = obj.get('wearable')
        blocked = set(obj.get('hiddenByWear','').split(','))
        obj.hide_render = (bool(wid) and wid not in wears) or bool(wears & blocked)
        obj.hide_set(obj.hide_render)
def render(name, angle, zoom, target):
    camera_data.ortho_scale = zoom
    view(angle, target)
    scene.render.filepath = str(path/f'{name}.png')
    bpy.ops.render.render(write_still=True)
looks = (
  ('cherry-camp','clay-ringer-tee','clay-camp-shorts','low-bucket-hat'),
  ('sorbet-run','clay-sorbet-tee','clay-track-shorts','backward-baseball-cap'),
  ('marina-dock','clay-marina-tee','clay-dock-shorts','vintage-beret'),
)
for name, top, shorts, hat in looks:
    apply_outfit({top,shorts,hat})
    scene.frame_set(1)
    rig.data.pose_position = 'REST'
    render(name+'-front', .28,4.29,(0,0,1.88))
    render(name+'-back', 3.56,4.29,(0,0,1.88))
    render(name+'-detail', .50,1.81,(0,0,1.36))
    walk = next((t for t in motion_data.nla_tracks if '걷기' in t.name), None)
    wave = next((t for t in motion_data.nla_tracks if '인사' in t.name), None)
    rig.data.pose_position = 'POSE'
    for track, progress, title in ((walk,.28,'walk'),(wave,.36,'wave')):
        if track:
            motion_data.action = None
            for t in motion_data.nla_tracks:
                t.mute = t != track
                t.is_solo = t == track
            strip = track.strips[0]
            scene.frame_set(round(strip.frame_start + progress*(strip.frame_end-strip.frame_start)))
            # Walk data is in-place for live preview; center the hips if not.
            hips = next(b for b in rig.pose.bones if b.name.endswith('.Hips'))
            pt = rig.matrix_world @ hips.head
            render(name+'-'+title, -.42,4.29,(pt.x,pt.y,1.88))
    for t in motion_data.nla_tracks:
        t.is_solo = False
        t.mute = True
# Preserve browser-independent editable garment meshes, materials and weights.
if cfg.wearable:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(Path(cfg.wearable).resolve()))
    rig = next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    rig.data.pose_position = 'REST'
    for obj in bpy.context.scene.objects:
        if obj.get('wearable') and obj.get('wearable') not in {'clay-ringer-tee','clay-camp-shorts'}:
            obj.hide_set(True)
    bpy.ops.wm.save_as_mainfile(filepath=str(path/'clay-summer-wardrobe.blend'))
