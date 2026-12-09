"""Export the fitted blue overshirt and suit together from the cuff fitting scene."""
import sys
from pathlib import Path

import bpy
import bmesh

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
source, output = map(Path, args[:2])
selected_wear = set(args[2:])
bpy.ops.wm.open_mainfile(filepath=str(source.resolve()))
scene = bpy.data.scenes['착용 · 파란 오버셔츠 · Kimodo']
bpy.context.window.scene = scene
rig = bpy.data.objects['기린 · 원화 골격']
rig.data.pose_position = 'REST'
scene.frame_set(1)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 1

def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.hide_set(False)
    obj.hide_viewport = False
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

def prepare_pants_fit(obj):
    # Sample the same rounded mesh at each fit extreme before skinning.
    armature = next(mod for mod in obj.modifiers if mod.type == 'ARMATURE')
    armature.show_viewport = False
    graph = bpy.context.evaluated_depsgraph_get()
    shapes = {}
    for name in ('Basis', 'leg_width', 'leg_length'):
        for key in obj.data.shape_keys.key_blocks:
            key.value = float(key.name == name and name != 'Basis')
        graph.update()
        evaluated = obj.evaluated_get(graph)
        if name == 'Basis':
            basis = bpy.data.meshes.new_from_object(evaluated, preserve_all_data_layers=True, depsgraph=graph)
        else:
            shapes[name] = [vertex.co.copy() for vertex in evaluated.data.vertices]
    obj.data = basis
    for mod in list(obj.modifiers):
        if mod != armature:
            obj.modifiers.remove(mod)
    armature.show_viewport = True
    obj.shape_key_add(name='Basis')
    for name, positions in shapes.items():
        key = obj.shape_key_add(name=name)
        key.slider_min = -1
        for vertex, position in zip(key.data, positions, strict=True):
            vertex.co = position


def prepare(obj):
    if obj.data.users > 1:
        obj.data = obj.data.copy()
    activate(obj)
    if obj.data.shape_keys and {"leg_width", "leg_length"} <= set(obj.data.shape_keys.key_blocks.keys()):
        prepare_pants_fit(obj)
        return
    if obj.data.shape_keys:
        mixed = obj.shape_key_add(name='Export fit', from_mix=True)
        coords = [p.co.copy() for p in mixed.data]
        obj.shape_key_clear()
        for v, co in zip(obj.data.vertices, coords):
            v.co = co
    for mod in list(obj.modifiers):
        if mod.type == 'ARMATURE':
            mod.show_viewport = False
        elif mod.type == 'CORRECTIVE_SMOOTH':
            obj.modifiers.remove(mod)
        else:
            if mod.type == 'SUBSURF':
                mod.levels = min(mod.levels, 1)
            bpy.ops.object.modifier_apply(modifier=mod.name)
    for mod in obj.modifiers:
        mod.show_viewport = True

def shader(mat):
    return next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

def flat(mat, color):
    socket = shader(mat).inputs['Base Color']
    if socket.is_linked:
        mat.node_tree.links.remove(socket.links[0])
    socket.default_value = color

def bake_skin(obj):
    activate(obj)
    mesh = obj.data
    src = mesh.uv_layers.active.name
    mat = mesh.materials[0]
    nt = mat.node_tree
    uv = nt.nodes.new('ShaderNodeUVMap')
    uv.uv_map = src
    nt.links.new(uv.outputs[0], nt.nodes['Image Texture'].inputs['Vector'])
    mesh.uv_layers.new(name='Studio skin')
    mesh.uv_layers.active_index = len(mesh.uv_layers)-1
    mesh.uv_layers.active.active_render = True
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(island_margin=.012)
    bpy.ops.object.mode_set(mode='OBJECT')
    image = bpy.data.images.new('기린 반점', 1024, 1024, alpha=False)
    for material in mesh.materials:
        nodes = material.node_tree.nodes
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = image
        nodes.active = tex
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=6)
    image.pack()
    tex = nt.nodes.active
    uv2 = nt.nodes.new('ShaderNodeUVMap')
    uv2.uv_map = mesh.uv_layers.active.name
    nt.links.new(uv2.outputs[0],tex.inputs[0])
    nt.links.new(tex.outputs[0],shader(mat).inputs['Base Color'])

def split_covered_skin(body, scene, name, wearables, classify, heights):
    """Give a concealed patch its own node; keep the baked UVs and joint weights."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for height in heights:
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces],
                               plane_co=(0, 0, height), plane_no=(0, 0, 1), dist=1e-6)
    bm.to_mesh(body.data)
    bm.free()
    covered = body.copy()
    covered.data = body.data.copy()
    covered.name = name
    covered['hiddenByWear'] = ','.join(wearables)
    scene.collection.objects.link(covered)
    for obj in (body, covered):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        deform = bm.verts.layers.deform.active
        arm = {g.index for g in obj.vertex_groups if g.name.startswith(('Arm.', 'Forearm.'))}

        def inside(face):
            weighted_arm = any(sum(v[deform].get(i, 0) for i in arm) > .1 for v in face.verts)
            return classify(face.calc_center_median(), weighted_arm)

        bmesh.ops.delete(bm, geom=[f for f in bm.faces if inside(f) == (obj == body)], context='FACES')
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
    return covered


def split_stripes(obj):
    # Cut the evaluated shirt on its original Generated-Z pigment boundaries.
    mesh = obj.data
    zs = [v.co.z for v in mesh.vertices]
    lo, hi = min(zs), max(zs)
    base = mesh.materials[0]
    stripe = base.copy()
    stripe.name = '티 · 네이비 줄무늬'
    flat(base,(.91,.81,.63,1))
    flat(stripe,(.024,.034,.085,1))
    mesh.materials.append(stripe)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for cycle in range(5):
        for boundary in (cycle, cycle+.476):
            z = lo+(hi-lo)*boundary/4.15
            if lo < z < hi:
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts,*bm.edges,*bm.faces],plane_co=(0,0,z),plane_no=(0,0,1),dist=.000001)
    for face in bm.faces:
        u = (face.calc_center_median().z-lo)/(hi-lo)*4.15
        if face.material_index == 0 and u%1 < .476:
            face.material_index = len(mesh.materials)-1
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

palette = {
    '오버셔츠 · 코발트 점토': ('main','재킷 본체'),
    '접힌 소맷단 · 밝은 파랑': ('cuff','소맷단'),
    '아이보리 티 · 네이비 가로줄': ('tee','티 바탕'),
    '흰 티 · 시보리 점토': ('tee','티 바탕'),
    '티 · 네이비 줄무늬': ('stripe','줄무늬'),
    '가지빛 네이비 점토': ('main','재킷 본체'),
    '접힌 같은 네이비': ('lapel','라펠'),
    '크림 셔츠': ('shirt','셔츠'),
    '감색 단추': ('button','단추'),
    '와인색 넥타이': ('tie','넥타이'),
    '네이비 슬랙스': ('main','바지'),
}
wardrobe = {}
for col, wid, label in [('착용 · 파란 오버셔츠','blue-overshirt','파란 오버셔츠'),('02 · 네이비 정장','navy-suit','네이비 정장 상의'),('공통 · 슬랙스','slacks','슬랙스')]:
    for obj in bpy.data.collections[col].objects:
        wardrobe[obj] = (wid,label)
# Additional accessories and garments declare a common wearable ID on their collection.
for collection in bpy.data.collections:
    if collection.get('wearable'):
        for obj in collection.objects:
            wardrobe[obj] = (collection['wearable'], collection['label'])
# A fitting collection is a finished garment. An untagged collection must not silently disappear.
for collection in bpy.data.collections:
    if collection.name.startswith(('착용 ·', '피팅 ·')):
        missing = [obj.name for obj in collection.all_objects if obj.type == 'MESH' and obj not in wardrobe]
        if missing:
            raise ValueError(f'{collection.name} 착용물 선언 누락: {missing}')
# Older fitting scenes predate coversSkin. For a new design the collection
# (or its mesh) declares which of the body's cut patches the garment covers.
pants_skin = '피부 · 바지 안 골반과 다리'
sleeve_skin = '피부 · 긴소매 안 겨드랑이'
wrist_skin = '피부 · 장갑 안 손목'
coverage = {
    'slacks': [pants_skin], 'green-track-pants': [pants_skin],
    'navy-suit': [sleeve_skin],
    'blue-overshirt': [sleeve_skin], 'green-track-open': [sleeve_skin],
    'green-track-closed': [sleeve_skin], 'ivory-shirt': [sleeve_skin],
}
# Rigid body parts (e.g. the two hooves inside gloves) can be covered whole.
body_parts = {obj.name for obj in bpy.data.collections['01 · 클레이 기린'].objects if obj.type == 'MESH'}
def declare_coverage(wid, value):
    if value is None:
        return
    names = [name.strip() for name in value.split(',') if name.strip()]
    if set(names) - {pants_skin, sleeve_skin, wrist_skin} - body_parts:
        raise ValueError(f'{wid}의 피부 영역을 확인하세요: {value}')
    if wid in declared and declared[wid] != names:
        raise ValueError(f'{wid} 착용물의 coversSkin 선언이 서로 다릅니다')
    declared[wid] = names

declared = {}
for col in bpy.data.collections:
    if col.get('wearable'):
        declare_coverage(col['wearable'], col.get('coversSkin'))
for obj, (wid, _) in wardrobe.items():
    declare_coverage(wid, obj.get('coversSkin'))
coverage.update(declared)
def garments_over(patch):
    return [wid for wid, patches in coverage.items() if patch in patches]

body = bpy.data.objects['기린 · 온몸']
objects = [*bpy.data.collections['01 · 클레이 기린'].objects,body,*wardrobe]
if selected_wear:
    missing = selected_wear - {wid for wid, _ in wardrobe.values()}
    if missing:
        raise ValueError(f'착용물을 찾을 수 없습니다: {sorted(missing)}')
    wardrobe = {obj: item for obj, item in wardrobe.items() if item[0] in selected_wear}
    objects = list(wardrobe)
extra_skin = []
for obj in objects:
    if obj.name not in scene.objects:
        scene.collection.objects.link(obj)
    obj.hide_render = False
    prepare(obj)
    if any(m.type == 'ARMATURE' for m in obj.modifiers) and obj.parent != rig:
        world = obj.matrix_world.copy()
        obj.parent = rig
        obj.matrix_world = world
    if obj.name in body_parts and garments_over(obj.name):
        obj['hiddenByWear'] = ','.join(garments_over(obj.name))
    if obj == body:
        bake_skin(obj)
        extra_skin.append(split_covered_skin(obj, scene, pants_skin,
            garments_over(pants_skin), lambda p, arm: .275 < p.z < 1.35 and not arm, (.275, 1.35)))
        # Side chest and upper arms stay inside a long-sleeved jacket, including at arm lift.
        extra_skin.append(split_covered_skin(obj, scene, sleeve_skin,
            garments_over(sleeve_skin),
            lambda p, arm: 1.19 < p.z < 1.985 and (arm or (abs(p.x) > .155 and p.z > 1.46)),
            (1.19, 1.985)))
        if garments_over(wrist_skin):
            extra_skin.append(split_covered_skin(obj, scene, wrist_skin,
                garments_over(wrist_skin), lambda p, arm: arm and p.z <= 1.19, ()))
    if obj in wardrobe:
        obj['wearable'],obj['label'] = wardrobe[obj]
        if selected_wear and coverage.get(obj['wearable']):
            obj['coversSkin'] = ','.join(coverage[obj['wearable']])
        if obj.name == '아이보리 셔츠 | 몸판과 소매':
            # Curve the side hem above the wrist's path in the Kimodo walk.
            # The sleeve shares this mesh; leave its weighted vertices alone.
            arm = {g.index for g in obj.vertex_groups if g.name.startswith(('Arm.', 'Forearm.'))}
            for vertex in obj.data.vertices:
                if any(g.group in arm and g.weight > .1 for g in vertex.groups):
                    continue
                p = vertex.co
                side = min(1, max(0, (abs(p.x) - .15) / .10))
                hem = min(1, max(0, (1.51 - p.z) / .34))
                p.z += .115 * side**2 * (3 - 2 * side) * hem**2
        if obj.name.startswith('줄무늬 티'):
            split_stripes(obj)
        if obj.name.startswith('슬랙스 · 허리띠'):
            belt = obj.data.materials[0].copy()
            belt.name='슬랙스 · 허리 배색'
            obj.data.materials[0]=belt
            palette[belt.name]=('belt','허리띠')
    for mat in obj.data.materials:
        if mat.name in palette:
            mat['colorPart'],mat['colorLabel'] = palette[mat.name]
        inp = shader(mat).inputs['Base Color']
        if inp.is_linked and inp.links[0].from_node.type == 'VALTORGB':
            flat(mat,mat.diffuse_color)
        normal = shader(mat).inputs['Normal']
        if normal.is_linked:
            mat.node_tree.links.remove(normal.links[0])

    if obj in wardrobe and not any(shader(m).inputs['Base Color'].is_linked for m in obj.data.materials):
        while len(obj.data.uv_layers):
            obj.data.uv_layers.remove(obj.data.uv_layers[0])

rig.data.pose_position = 'POSE'
activate(rig)
for obj in objects + extra_skin:
    obj.select_set(True)
# Both Kimodo actions belong to this skeleton. Export them as separate clips.
if rig.animation_data:
    for track in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(track)
rig.animation_data_create().action = bpy.data.actions['Kimodo · 원화 기린의 발굽 인사']
bpy.ops.export_scene.gltf(filepath=str(output.resolve()), use_selection=True, use_active_scene=True,
    export_extras=True, export_animations=not selected_wear, export_animation_mode='ACTIONS', export_frame_step=2,
    export_rest_position_armature=True, export_all_influences=False)

def scope_joint_names(path):
    """Keep this rig's clips from matching unrelated rigs on 'Head' alone.

    glTF animations and skins reference node indices, so changing display names
    here also scopes both exported clips without editing Blender action paths.
    """
    import json
    import struct

    blob = path.read_bytes()
    json_size = struct.unpack_from('<I', blob, 12)[0]
    scene_data = json.loads(blob[20:20 + json_size])
    expected = {(obj.name, wid) for obj, (wid, _) in wardrobe.items()}
    exported = {(node['name'], node.get('extras', {}).get('wearable')) for node in scene_data['nodes'] if 'mesh' in node}
    if expected - exported:
        raise ValueError(f'GLB에서 누락된 착용물 메시: {expected - exported}')
    for joint in {idx for skin in scene_data['skins'] for idx in skin['joints']}:
        node = scene_data['nodes'][joint]
        node['name'] = 'ClayGiraffe.' + node['name']
    encoded = json.dumps(scene_data, ensure_ascii=False, separators=(',', ':')).encode()
    encoded += b' ' * (-len(encoded) % 4)
    binary = blob[20 + json_size:]
    header = struct.pack('<4sIIII', b'glTF', 2, 20 + len(encoded) + len(binary), len(encoded), 0x4E4F534A)
    path.write_bytes(header + encoded + binary)

scope_joint_names(output)
