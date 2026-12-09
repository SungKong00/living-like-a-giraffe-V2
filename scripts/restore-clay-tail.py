"""Fit the first turnaround's original tail to the current, clothed clay giraffe."""
from math import exp, sin, cos, pi
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Quaternion, Vector

donor, base, output = [Path(v).resolve() for v in sys.argv[1:]]
if output in (donor, base):
    raise ValueError("Choose a new fitting file to preserve the originals.")

# Keep the donor topology, materials and the soft blend at the second joint.
bpy.ops.wm.open_mainfile(filepath=str(donor))
joint_names = ('Tail.01', 'Tail.02')
source = bpy.data.objects['Riragi.Rig']
joints = [(name, source.data.bones[name].head_local.copy(),
           source.data.bones[name].tail_local.copy(),
           source.data.bones[name].matrix_local.to_3x3().col[2].copy()) for name in joint_names]
meshes = {}
for name in ('꼬리 · 줄기', '꼬리 · 붓'):
    obj = bpy.data.objects[name]
    meshes[name] = ([v.co.copy() for v in obj.data.vertices],
                    [tuple(p.vertices) for p in obj.data.polygons],
                    [(v.index, obj.vertex_groups[g.group].name, g.weight)
                     for v in obj.data.vertices for g in v.groups],
                    obj.data.materials[0].name)
walk = bpy.data.actions['두 발 걷기 · Kimodo · 첫 3면도']
walk_samples = {}
for name in joint_names:
    curves = [walk.fcurves.find(f'pose.bones["{name}"].rotation_quaternion', index=i)
              for i in range(4)]
    walk_samples[name] = [Quaternion([fc.evaluate(f) for fc in curves]).normalized()
                          for f in range(1, 35)]

bpy.ops.wm.open_mainfile(filepath=str(base))
scene = bpy.data.scenes['착용 · 파란 오버셔츠 · Kimodo']
bpy.context.window.scene = scene
rig = bpy.data.objects['기린 · 원화 골격']
if any(name in rig.data.bones for name in joint_names):
    raise ValueError("The wardrobe already has a tail.")
with bpy.data.libraries.load(str(donor)) as (_, dst):
    dst.materials = [m[3] for m in meshes.values()]
mats = dict(zip([m[3] for m in meshes.values()], dst.materials))

def fitted(p):
    # The root sits on the rear pelvis below the waistband. Curve the first
    # few centimetres away from the belt while retaining the long free end.
    return Vector((p.x, p.y-.014+.077*(1-exp(-max(0,1.304-p.z)/.060)), p.z-.016))

bpy.context.view_layer.objects.active = rig
rig.hide_set(False)
bpy.ops.object.mode_set(mode='EDIT')
for idx, (name, head, tip, axis) in enumerate(joints):
    bone = rig.data.edit_bones.new(name)
    bone.head, bone.tail = fitted(head), fitted(tip)
    bone.parent = rig.data.edit_bones['Hips' if idx == 0 else joint_names[idx-1]]
    bone.use_connect = idx > 0
    bone.align_roll(axis)
bpy.ops.object.mode_set(mode='OBJECT')

body = bpy.data.collections['01 · 클레이 기린']
for name, (points, faces, weights, material) in meshes.items():
    data = bpy.data.meshes.new(name)
    data.from_pydata([fitted(p) for p in points], [], faces)
    data.materials.append(mats[material])
    for poly in data.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new(name, data)
    obj.parent = rig
    body.objects.link(obj)
    for idx, joint, weight in weights:
        group = obj.vertex_groups.get(joint) or obj.vertex_groups.new(name=joint)
        group.add([idx], weight, 'REPLACE')
    obj.modifiers.new('둥근 점토 표면', 'SUBSURF').levels = 1
    obj.modifiers.new('골반에서 이어지는 꼬리', 'ARMATURE').object = rig

# The studio hides the pelvis under trousers. Keep a recessed piece of skin
# behind the opening so its edge has depth even when that skin patch is hidden.
bm = bmesh.new()
bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1)
for v in bm.verts:
    x, y, z = v.co
    v.co = (.092*x, .118+.018*y, 1.263+.083*z)
data = bpy.data.meshes.new('꼬리 뿌리 안쪽 피부')
bm.to_mesh(data)
bm.free()
for poly in data.polygons:
    poly.use_smooth = True
data.materials.append(mats['honey'])
lining = bpy.data.objects.new(data.name, data)
body.objects.link(lining)
lining.parent = rig
lining.vertex_groups.new(name='Hips').add(list(range(len(data.vertices))), 1., 'REPLACE')
lining.modifiers.new('골반에 고정', 'ARMATURE').object = rig

for action in bpy.data.actions:
    if not action.name.startswith('Kimodo ·'):
        continue
    start, end = map(int, action.frame_range)
    walk = '걷기' in action.name
    # Walk twice through the donor's stride. For the greeting, use the
    # upper arm's lift as a small counterbalance, with a lag at the tuft.
    lift = action.fcurves.find('pose.bones["Arm.R"].rotation_quaternion', index=3)
    if not walk and lift is None:
        raise ValueError(f'{action.name}: missing greeting arm channel')
    for idx, name in enumerate(joint_names):
        curves = [action.fcurves.new(f'pose.bones["{name}"].rotation_quaternion',
                                     index=i, action_group=name) for i in range(4)]
        for f in range(start, end+1):
            if walk:
                phase = ((f-start)/(end-start)*2 % 1)*33
                n = int(phase)
                q = walk_samples[name][n].slerp(walk_samples[name][n+1], phase-n)
            else:
                signal = lift.evaluate(max(start,f-2-idx*2))-lift.evaluate(start)
                q = Quaternion((0,0,1), signal*(.16+.12*idx))
            for curve, value in zip(curves,q):
                curve.keyframe_points.insert(f,value, options={'FAST'}).interpolation='LINEAR'
        for curve in curves:
            curve.update()

# Cut a small ellipse only into the back panel, preserving the surrounding
# hem. BMesh interpolates joint weights, UVs and shape layers at each cut.
def tail_opening(obj, center_z, width, height):
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    cx, cz = 0., center_z
    candidates = [f for f in bm.faces if any(abs(v.co.x)<.14 and
                  center_z-.20<v.co.z<center_z+.20 and v.co.y>.09 for v in f.verts)]
    for i in range(16):
        a = 2*pi*i/16
        point = Vector((cx+width*cos(a), 0, cz+height*sin(a)))
        normal = Vector((cos(a)/width, 0, sin(a)/height)).normalized()
        edges = {e for f in candidates for e in f.edges}
        verts = {v for e in edges for v in e.verts}
        parts = bmesh.ops.bisect_plane(bm, geom=[*verts,*edges,*candidates],
                                       plane_co=point, plane_no=normal, dist=1e-7)
        candidates = [f for f in parts['geom'] if isinstance(f,bmesh.types.BMFace)
                      and (f.calc_center_median()-point).dot(normal)<0.000001]
    if not candidates:
        raise ValueError(f'{obj.name}: no back panel at tail exit')
    bmesh.ops.delete(bm, geom=candidates, context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

# The old track pattern has a dip at the back waistband for the former
# high exit. Level the rib above the new port and keep its fit shapes.
track = bpy.data.objects['트랙 팬츠 · 옆줄과 발목 시보리']
for v in track.data.vertices:
    x, y, z = v.co
    if abs(x) >= .17 or y < .095 or z <= 1.18:
        continue
    dz = .049*exp(-(x/.088)**2)*min(1., (z-1.18)/.156)
    for key in track.data.shape_keys.key_blocks:
        key.data[v.index].co.z += dz
    v.co.z = z+dz

for obj in list(bpy.data.objects):
    if obj.name in ('슬랙스 · 한 벌', '트랙 팬츠 · 옆줄과 발목 시보리'):
        tail_opening(obj, 1.265, .033, .038)
    elif '몸판과 소매' in obj.name or obj.name == '재킷 · 앞판에서 접은 라펠과 소매':
        # The larger ease at the back of a jacket puts its opening a little
        # farther along the descending tail than the opening in the trousers.
        tail_opening(obj, 1.253, .039, .045)

# Give the free edge of the soft cap a little lift above the upright frame.
brim = bpy.data.objects['야구모자 · 둥근 곡챙']
for v in brim.data.vertices:
    d = sin(.319)*v.co.x - cos(.319)*v.co.y
    t = max(0,min(1,(d-.17)/.18))
    across = abs(cos(.319)*v.co.x + sin(.319)*v.co.y)
    leading = min(1, max(0, (d+.45*across-.145)/.125))
    v.co.z += .030*t*t*(3-2*t) + .028*leading**2*(3-2*leading)

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output))
