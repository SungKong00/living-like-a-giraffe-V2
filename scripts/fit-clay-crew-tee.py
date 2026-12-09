"""Cut and skin short raglan sleeves on the fitted shirt pattern.

Usage: .venv/bin/python scripts/fit-clay-crew-tee.py clay-apron.blend clay-tee-rounded.blend
"""
from math import cos, exp, pi, sin
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Vector

source, output = (Path(path).resolve() for path in sys.argv[-2:])
if source == output:
    raise ValueError('반팔 피팅은 별도 파일에 저장하세요.')
bpy.ops.wm.open_mainfile(filepath=str(source))
tee = bpy.data.objects['반팔 · 이어진 몸판과 소매']
pattern = bpy.data.objects['아이보리 셔츠 | 몸판과 소매']
shell = pattern.data.copy()
materials = list(tee.data.materials)
shell.materials.clear()
for material in materials:
    shell.materials.append(material)
if tee.vertex_groups.keys() != pattern.vertex_groups.keys():
    raise ValueError('반팔과 셔츠의 골격 그룹 순서를 확인하세요.')
tee.data = shell
# The openings keep their clay lip. An inner copy of the whole shell can
# come through the outside when the underarm unfolds during a wave.
thickness = next(m for m in tee.modifiers if m.type == 'SOLIDIFY')
thickness.use_rim_only = True
rig = next(m.object for m in tee.modifiers if m.type == 'ARMATURE')
bones = {g.index for g in tee.vertex_groups if g.name in rig.data.bones}

bm = bmesh.new()
bm.from_mesh(shell)
shapes = list(bm.verts.layers.shape.values())
weights = bm.verts.layers.deform.verify()

def move(vertex, target):
    offset = target - vertex.co
    for shape in shapes:
        vertex[shape] += offset
    vertex.co = target

def smooth(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)

def bind(vertex, side, arm, clavicle):
    groups = vertex[weights]
    for index in bones:
        if index in groups:
            del groups[index]
    for name, weight in [('Arm.' + side, arm), ('Clavicle.' + side, clavicle), ('Chest', 1-arm-clavicle)]:
        if weight > 1e-6:
            groups[tee.vertex_groups[name].index] = weight

# Match the ease and neckline of the original tee. Preserve all shape deltas,
# including the shoulder corrective and the opening around the tail at the hem.
bm.normal_update()
for vertex in bm.verts:
    move(vertex, vertex.co + .011 * vertex.normal)

for face in bm.faces:
    face.material_index = 0

for sign, side in [(1, 'L'), (-1, 'R')]:
    # Follow the 32-column quad sleeve up from its one open cuff. This keeps
    # the original armhole and avoids relying on offsets shifted by the tail cut.
    forearm = tee.vertex_groups['Forearm.' + side].index
    cuff = sorted((v for v in bm.verts if v.is_boundary and sign*v.co.x > .30
                   and v.co.z < 1.20 and forearm in v[weights]), key=lambda v: v.index)
    if len(cuff) != 32 or any(not bm.edges.get((v, cuff[(i+1)%32])) for i,v in enumerate(cuff)):
        raise ValueError(f'{side} 셔츠 소맷단의 32점 패턴을 확인하세요.')
    rows = [cuff]
    used = set(cuff)
    for _ in range(10):
        following = []
        for v in rows[-1]:
            options = [e.other_vert(v) for e in v.link_edges if e.other_vert(v) not in used]
            if len(options) != 1:
                raise ValueError(f'{side} 진동둘레까지 이어진 소매 패턴이 필요합니다.')
            following.append(options[0])
        rows.append(following)
        used.update(following)
    socket = rows[-1]
    retained = rows[-2:-6:-1]
    outer = max(range(32), key=lambda i: (socket[i].co.z + .55*sign*socket[i].co.x))
    # The inner strip belongs to the torso colour where it turns under the
    # arm. This keeps the raglan boundary off the tightest part of the fold.
    for row in retained[1:]:
        for vertex in row:
            for face in vertex.link_faces:
                face.material_index = 1
    direction = 1 if socket[(outer+8)%32].co.y > socket[(outer-8)%32].co.y else -1
    # Drop the fabric junction slightly below the body's web. Ease the same
    # change into the side chest so its rows keep their vertical order.
    for vertex in bm.verts:
        x, y, z = vertex.co
        if vertex in used and vertex not in socket:
            continue
        if sign*x > .14 and 1.42 < z < 1.83:
            drop = 0.047 * smooth((sign*x-.14)/.105) * exp(-((z-1.65)/.115)**2-(y/.128)**4)
            move(vertex, vertex.co - Vector((0,0,drop)))
    for k, anchor in enumerate(socket):
        theta = direction * (k - outer) * 2*pi/32
        radial, depth = cos(theta), sin(theta)
        cap = .5 + .5*radial
        # Equal angular spacing at the hem gives the exposed upper arm a round
        # opening. Each column blends back to its own point on the armhole.
        end = Vector((sign*(.352+.098*radial), -.002+.110*depth, 1.552+.035*radial))
        start = anchor.co.copy()
        inner = 1 - cap
        arm_weight = .14 + .14*cap + .09*inner**2
        clavicle_weight = .06 + .43*cap
        bind(anchor, side, arm_weight, clavicle_weight)
        # Turn the colour seam under the arm so its front and back corners
        # round over before the sleeve meets the side of the torso.
        underfold = exp(-(depth / .38)**2)
        seam = .26 - .16*inner + .35*inner**2*underfold
        for row, t in zip(retained, (seam, .52, .80, 1.0), strict=True):
            vertex = row[k]
            point = start.lerp(end, t)
            point.x += sign * (.014 + .043*cap - .012*inner**2) * sin(pi*t)
            point.y += .014*depth*sin(pi*t)
            point.z += .032*cap*sin(pi*t)
            move(vertex, point)
            transfer = smooth(t)
            bind(vertex, side, arm_weight*(1-transfer) + transfer,
                 clavicle_weight*(1-transfer))
    bmesh.ops.delete(bm, geom=[v for row in rows[:-5] for v in row], context='VERTS')
    bm.verts.index_update()

# Fair the underarm-to-side transition on the connected control cage.
# Rest geometry and binding weights must follow the same neighbourhood.
underarm = {}
for vertex in bm.verts:
    x, y, z = vertex.co
    if .19 < abs(x) < .345 and 1.41 < z < 1.75 and abs(y) < .145 and not vertex.is_boundary:
        fade = exp(-((abs(x)-.265)/.074)**4 - ((z-1.588)/.118)**4 - (y/.10)**4)
        if fade > .003:
            neighbors = [edge.other_vert(vertex) for edge in vertex.link_edges]
            underarm[vertex] = (.64 * fade, neighbors)
for _ in range(5):
    changes = []
    for vertex, (amount, neighbors) in underarm.items():
        center = sum((v.co for v in neighbors), Vector()) / len(neighbors)
        point = vertex.co.lerp(center, amount)
        influences = {}
        for group in bones:
            mean = sum(v[weights].get(group, 0) for v in neighbors) / len(neighbors)
            influences[group] = (1-amount)*vertex[weights].get(group, 0) + amount*mean
        changes.append((vertex, point, influences))
    for vertex, point, influences in changes:
        move(vertex, point)
        for group, value in influences.items():
            if value > 1e-7:
                vertex[weights][group] = value
            elif group in vertex[weights]:
                del vertex[weights][group]

# The raglan line is a material boundary within the same continuous surface.
for sign in (-1,1):
    panels = [f for f in bm.faces if f.material_index == 0]
    edges = {edge for face in panels for edge in face.edges}
    vertices = {v for face in panels for v in face.verts}
    bmesh.ops.bisect_plane(bm, geom=[*vertices,*edges,*panels],
        plane_co=(sign*.116,0,2.02), plane_no=(sign,0,.47), dist=1e-6)
for face in bm.faces:
    p = face.calc_center_median()
    if abs(p.x) + .47*(p.z-2.02) > .116:
        face.material_index = 1
bm.to_mesh(shell)
bm.free()
shell.update()
fitting = bpy.data.scenes['착용 · 짧은 챙 야구모자와 반팔']
bpy.context.window.scene = fitting
for collection in fitting.collection.children:
    if collection.get('wearable') in ('crew-tee', 'baseball-cap') or collection.name == '공통 · 슬랙스':
        for part in collection.objects:
            part.hide_set(False)
            part.hide_render = False
for side in ('L', 'R'):
    hoof = bpy.data.objects['손발굽.' + side]
    hoof.hide_set(False)
    hoof.hide_render = False
fitting.frame_set(1)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)
