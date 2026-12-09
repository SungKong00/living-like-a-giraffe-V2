"""Build the editable glasses/headset kit on the fitted clay wardrobe armature.

Usage: .venv/bin/python scripts/build-clay-accessories.py input.blend output.blend
Geometry dimensions are metres in the head's neutral pose.
"""
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

source, output = [Path(arg).resolve() for arg in sys.argv[-2:]]
if source == output:
    raise ValueError("Choose a separate fitting file for the accessory kit.")
bpy.ops.wm.open_mainfile(filepath=str(source))
scene = bpy.data.scenes['착용 · 파란 오버셔츠 · Kimodo']
bpy.context.window.scene = scene
rig = bpy.data.objects['기린 · 원화 골격']
rig.data.pose_position = 'REST'

# In the sculpt the skull looks slightly left even at rest. Fit to the eye
# line on the actual sculpt; x is across the face and y points to the nose.
def face(x, y, z):
    angle = .319
    return (math.cos(angle)*x + math.sin(angle)*y,
            math.sin(angle)*x - math.cos(angle)*y, z)

def material(name, hex_color, part, label, roughness, opacity=1):
    srgb = [int(hex_color[i:i+2], 16)/255 for i in (0,2,4)]
    rgb = [(c/12.92 if c < .04045 else ((c+.055)/1.055)**2.4) for c in srgb]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb,1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Alpha'].default_value = opacity
    m.diffuse_color = (*rgb,opacity)
    if opacity < 1:
        m.blend_method = 'BLEND'
        m.use_backface_culling = True
    m['colorPart'], m['colorLabel'] = part, label
    return m

plum = material('안경 · 자두 점토','573043','frame','테',.54)
smoke = material('렌즈 · 포도빛 스모크','39262a','lens','렌즈',.63,1)
clear = material('렌즈 · 맑은 유리','d8e9ed','lens','렌즈',.17,.14)
shell = material('헤드셋 · 구운 살구 점토','b86b48','shell','이어컵',.49)
pad = material('헤드셋 · 코코아 쿠션','604646','pad','쿠션',.69)
band = material('헤드셋 · 크림색 밴드','e2c299','band','밴드',.60)

def garment(wid, label, areas, category='accessory', excludes=''):
    col = bpy.data.collections.new(label)
    scene.collection.children.link(col)
    for key, val in dict(wearable=wid,label=label,wearCategory=category,
                         wearAreas=areas,wearExcludes=excludes).items():
        col[key] = val
    return col

def mount(obj, collection, bone):
    collection.objects.link(obj)
    for key in collection.keys():
        obj[key] = collection[key]
    obj.parent = rig
    group = obj.vertex_groups.new(name=bone)
    group.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')
    obj.modifiers.new('기린 골격', 'ARMATURE').object = rig
    return obj

def mesh(name, points, faces, mat, col, bone):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    bm=bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(data)
    bm.free()
    for poly in data.polygons: poly.use_smooth = True
    data.materials.append(mat)
    return mount(bpy.data.objects.new(name,data), col, bone)

def tube(name, path, radius, mat, col, bone):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions='3D'
    curve.bevel_depth=radius
    curve.bevel_resolution=3
    curve.resolution_u=7
    curve.use_fill_caps=True
    spline=curve.splines.new('BEZIER')
    spline.bezier_points.add(len(path)-1)
    for p,coords in zip(spline.bezier_points,path):
        p.co=coords
        p.handle_left_type=p.handle_right_type='AUTO'
    obj=bpy.data.objects.new(name,curve)
    col.objects.link(obj)
    deps=bpy.context.evaluated_depsgraph_get()
    data=bpy.data.meshes.new_from_object(obj.evaluated_get(deps),depsgraph=deps)
    bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.curves.remove(curve)
    data.materials.append(mat)
    return mount(bpy.data.objects.new(name,data),col,bone)

def quads(rows, count, closed=False):
    return [(r*count+i,r*count+(i+1)%count,((r+1)%rows)*count+(i+1)%count,
             ((r+1)%rows)*count+i) for r in range(rows if closed else rows-1)
            for i in range(count)]

# A moulded sheet with a broad brow and a softer, tapered lower edge.
# All three lens treatments share a coplanar front and the same aperture.
def outline(a, width, height):
    c, s = math.cos(a), math.sin(a)
    u = math.copysign(abs(c)**.49, c)
    v = math.copysign(abs(s)**.49, s)
    return width*u*(.91+.09*v) + .006*v, height*v

FRAME_Y = .258

def glass_point(side, u, v, depth=0):
    x = .142 + .83*u
    # Round off the lower nasal corner around the nose root. The outer
    # lens stays near the eye rather than standing level with the muzzle tip.
    nasal_corner = .034*max(0, -v/.084)**1.4 * max(0, (.12-u)/.23)
    return face(side*x, FRAME_Y + depth,
                3.443 + .76*v + .012*u + nasal_corner)

def perimeter(side, width, height, depth):
    return [glass_point(side, *outline(2*math.pi*i/64, width, height), depth)
            for i in range(64)]

def rim(col, side):
    # Rounded back and inset lip leave a broad clay face around the glass.
    profile = [(.115,.078,-.013),(.119,.083,-.008),(.120,.084,.002),
               (.118,.082,.010),(.113,.079,.014),(.091,.062,.014),
               (.085,.057,.010),(.083,.055,.005),(.084,.056,-.009),
               (.088,.060,-.014)]
    rows = [perimeter(side,*section) for section in profile]
    return mesh('자두테 · 림 '+str(side), sum(rows,[]),
                quads(len(rows),64,True), plum,col,'Head')

def lens(col, side, mat):
    scales = [.18,.48,.76,1.]
    rows = [perimeter(side,.088*k,.060*k,.004) for k in scales]
    faces = quads(len(rows),64) + [tuple(reversed(range(64)))]
    # Single optical surface avoids doubled tint; use both sides on clear glass.
    mesh(col['label']+' · 렌즈 '+str(side), sum(rows,[]), faces, mat,col,'Head')

def swept(name, path, widths, depths, broad, mat, col, bone, point=face):
    # Sweep elliptical sections perpendicular to a smooth cubic centreline.
    samples=[]
    points=[Vector(p) for p in path]
    for j,(a,b) in enumerate(zip(points,points[1:])):
        da=(b-points[max(0,j-1)])*.5
        db=(points[min(len(points)-1,j+2)]-a)*.5
        for k in range(8+int(j==len(points)-2)):
            t=k/8
            center=(2*t**3-3*t*t+1)*a + (t**3-2*t*t+t)*da + (-2*t**3+3*t*t)*b + (t**3-t*t)*db
            tangent=((6*t*t-6*t)*a + (3*t*t-4*t+1)*da + (-6*t*t+6*t)*b + (3*t*t-2*t)*db).normalized()
            axis=Vector(broad)
            axis=(axis-axis.dot(tangent)*tangent).normalized()
            cross=tangent.cross(axis)
            width=widths[j]*(1-t)+widths[j+1]*t
            depth=depths[j]*(1-t)+depths[j+1]*t
            samples.append([point(*(center + axis*(width*math.cos(i*math.pi/8))
                                + cross*(depth*math.sin(i*math.pi/8)))) for i in range(16)])
    faces=quads(len(samples),16)+[tuple(range(16)),tuple(range(len(samples)*16-16,len(samples)*16))]
    return mesh(name,sum(samples,[]),faces,mat,col,bone)

sun = garment('plum-shades','자주색 선글라스','eyes')
glasses = [rim(sun,s) for s in (-1,1)]
bridge = [(x, FRAME_Y, z) for x,z in [(-.057,3.466),(-.025,3.472),
          (0,3.473),(.025,3.472),(.057,3.466)]]
glasses.append(swept('자두테 · 안장형 브리지',bridge,[.016,.013,.012,.013,.016],
                     [.010]*5,(0,0,1),plum,sun,'Head'))
for side in (-1,1):
    def mirrored(points):
        return [(side*x,y,z) for x,y,z in points]
    pad_path = mirrored([(.055,FRAME_Y-.003,3.416),(.055,.254,3.411),(.056,.247,3.409),
                         (.057,.241,3.405),(.057,.239,3.401)])
    glasses.append(swept('자두테 · 코받침 '+str(side),pad_path,
        [.008,.008,.008,.009,.008],[.007,.007,.006,.006,.005],
        (1,0,0),plum,sun,'Head'))
    path = mirrored([(.238,FRAME_Y-.003,3.470),(.247,.157,3.466),
            (.250,.065,3.462),(.251,.025,3.470),(.244,-.016,3.489),(.234,-.039,3.481)])
    glasses.append(swept('자두테 · 넓은 다리 '+str(side),path,
        [.016,.017,.014,.011,.009,.004],[.010,.011,.010,.008,.007,.004],
        (0,0,1),plum,sun,'Head'))

for wid,label,mat in [('clear-glasses','투명 렌즈 안경',clear),
                       ('open-glasses','렌즈 없는 안경',None),
                       ('plum-shades','자주색 선글라스',smoke)]:
    col = sun if wid==sun['wearable'] else garment(wid,label,'eyes')
    if col!=sun:
        for original in glasses:
            obj=original.copy()
            col.objects.link(obj)
            obj.name=label+' · '+original.name
            for key in col.keys():
                obj[key]=col[key]
    if mat:
        mat.use_backface_culling=False
        for side in (-1,1):
            lens(col,side,mat)

def earcup(col,bone,side,center,normal,up,point):
    pos=Vector(center)
    normal=Vector(normal).normalized()
    horizontal=Vector(up).cross(normal).normalized()
    vertical=normal.cross(horizontal)
    def local(x,d,z):
        return pos+horizontal*x+normal*d+vertical*z
    # One oval earcup mould at both positions. The pad has a recessed centre.
    def mould(name,profile,mat):
        rows=[]
        for d,r in profile:
            row=[]
            for i in range(48):
                c,s=math.cos(i*math.pi/24),math.sin(i*math.pi/24)
                x=.089*math.copysign(abs(c)**.82,c)
                z=.108*math.copysign(abs(s)**.82,s)
                row.append(point(*local(r*x,d,r*z)))
            rows.append(row)
        faces=quads(len(rows),48)+[tuple(range(48)),tuple(range(48*(len(rows)-1),48*len(rows)))]
        mesh(col['label']+' · '+name+str(side),sum(rows,[]),faces,mat,col,bone)
    mould('눌린 이어패드',[(-.019,.35),(-.031,.48),(-.038,.64),(-.039,.78),
          (-.033,.91),(-.020,.99),(-.008,1),(.003,.96),(.008,.88)],pad)
    mould('볼록한 이어컵',[(.002,.86),(.005,.92),(.012,.97),(.025,.96),
          (.037,.88),(.047,.71),(.054,.47),(.057,.20)],shell)
    # Fork follows the cup perimeter and attaches near its horizontal pivot.
    fork=[local(-.088,.020,.001),local(-.085,.020,.050),local(-.059,.022,.090),
          local(0,.026,.117),local(.059,.022,.090),local(.085,.020,.050),local(.088,.020,.001)]
    tube(col['label']+' · 둥근 포크 '+str(side),[point(*v) for v in fork],.009,band,col,bone)
    for sign in (-1,1):
        rows=[]
        for i in range(13):
            t=math.pi*i/12
            rows.append([point(*local(sign*.086 + .012*math.sin(t)*math.cos(j*math.pi/8),
                                     .020 + .010*math.cos(t),
                                     .001 + .012*math.sin(t)*math.sin(j*math.pi/8)))
                         for j in range(16)])
        mesh(col['label']+' · 회전 핀 '+str((side,sign)),sum(rows,[]),quads(13,16),band,col,bone)
    return local(0,.026,.117)

def headset(col,bone,center,normal,arch,broad,up,point):
    pivots=[]
    for s in (-1,1):
        pivots.append(earcup(col,bone,s,(s*center[0],*center[1:]),(s*normal[0],*normal[1:]),up,point))
    path=[pivots[0],*arch,pivots[1]]
    swept(col['label']+' · 패딩 아치',path,[.013,.024,.032,.035,.032,.024,.013],
          [.010,.014,.016,.018,.016,.014,.010],broad,band,col,bone,point)

ear=garment('studio-headset','클레이 헤드셋 · 귀','ears,head',excludes='neck-headset')
headset(ear,'Head',(.313,.009,3.559),(.91,.40,.04),
        [(-.318,-.020,3.703),(-.216,-.073,3.754),(0,-.088,3.774),
         (.216,-.073,3.754),(.318,-.020,3.703)],(0,1,0),(0,0,1),face)

# The shoulders face straight ahead even with the head turned in the sculpt.
def shoulder_point(x, y, z):
    return (x, -y, z)

neck=garment('neck-headset','클레이 헤드셋 · 목','neck','neck',excludes='studio-headset')
headset(neck,'Neck.1',(.165,.176,2.059),(.56,.78,.28),
        [(-.201,.002,2.133),(-.153,-.153,2.132),(0,-.18,2.133),
         (.153,-.153,2.132),(.201,.002,2.133)],(0,0,1),(0,-.88,.55),shoulder_point)

# Open the fitting file with the sunglasses; each other position is its own
# collection and can be enabled for fitting or exported individually.
for col in (ear,neck,bpy.data.collections['투명 렌즈 안경'],bpy.data.collections['렌즈 없는 안경']):
    for obj in col.objects:
        obj.hide_set(True)
        obj.hide_render=True
rig.data.pose_position='POSE'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(output))
