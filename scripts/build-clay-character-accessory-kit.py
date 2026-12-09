"""Fit the second clay accessory kit to the existing sculpt and rig.

Usage: .venv/bin/python scripts/build-clay-character-accessory-kit.py INPUT.blend OUTPUT.blend
Export the resulting collections with scripts/export-clay-wardrobe.py and their IDs.
"""
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

source, output = (Path(p).resolve() for p in sys.argv[1:])
if source == output:
    raise ValueError('Save the accessory kit to a separate file.')
bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False)
scene = bpy.data.scenes['착용 · 파란 오버셔츠 · Kimodo']
bpy.context.window.scene = scene
rig = bpy.data.objects['기린 · 원화 골격']
rig.data.pose_position = 'REST'
scene.frame_set(1)
bpy.context.view_layer.update()

# Sculpt-local coordinates, shared with the fitted eyewear: +y towards nose.
C, S = math.cos(.319), math.sin(.319)
N, TAU = 64, math.tau


def face(x, y, z):
    return (C*x + S*y, S*x - C*y, z)


def body(x, y, z):
    return (x, -y, z)


def material(name, color, part, label, roughness=.78, metallic=0):
    srgb = [int(color[i:i+2], 16)/255 for i in (0, 2, 4)]
    rgb = [(c/12.92 if c < .04045 else ((c+.055)/2.055)**2.4) for c in srgb]
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    for key, value in [('Base Color', (*rgb, 1)), ('Roughness', roughness), ('Metallic', metallic)]:
        shader.inputs[key].default_value = value
    mat['colorPart'], mat['colorLabel'] = part, label
    return mat


class Item:
    def __init__(self, ident, label, area='head', category='accessory'):
        self.collection = bpy.data.collections.new(label)
        scene.collection.children.link(self.collection)
        self.props = dict(wearable=ident, label=label, wearCategory=category, wearAreas=area)
        for key, val in self.props.items():
            self.collection[key] = val
        self.parts = []

    def mesh(self, name, vertices, polygons, mat, bone='Head', transform=face):
        # Merge shapes sharing a joint and material when saving the kit.
        self.parts.append((name, [transform(*p) for p in vertices], polygons, mat, bone))

    def save(self):
        groups = {}
        for name, vertices, polygons, mat, bone in self.parts:
            points, faces, names = groups.setdefault((mat, bone), ([], [], []))
            index = len(points)
            points.extend(vertices)
            faces.extend(tuple(i+index for i in p) for p in polygons)
            names.append(name)
        for (mat, bone), (vertices, faces, names) in groups.items():
            name = self.props['label'] + ' · ' + mat['colorLabel']
            data = bpy.data.meshes.new(name)
            data.from_pydata(vertices, [], faces)
            bm = bmesh.new()
            bm.from_mesh(data)
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
            bm.to_mesh(data)
            bm.free()
            for poly in data.polygons:
                poly.use_smooth = True
            data.materials.append(mat)
            obj = bpy.data.objects.new(name, data)
            self.collection.objects.link(obj)
            obj.parent = rig
            obj.vertex_groups.new(name=bone).add(list(range(len(data.vertices))), 1, 'REPLACE')
            obj.modifiers.new('기린 골격', 'ARMATURE').object = rig
            for key, val in self.props.items():
                obj[key] = val
            obj['parts'] = ', '.join(names)
            obj.hide_set(True)
            obj.hide_render = True


def surface(item, name, rows, mat, *, close=False, caps=True, **kwargs):
    n, m = len(rows[0]), len(rows)
    faces = [(j*n+i, j*n+(i+1)%n, ((j+1)%m)*n+(i+1)%n, ((j+1)%m)*n+i)
             for j in range(m if close else m-1) for i in range(n)]
    if caps and not close:
        faces += [tuple(reversed(range(n))), tuple(range((m-1)*n,m*n))]
    item.mesh(name, [p for row in rows for p in row], faces, mat, **kwargs)


def round_form(item, name, center, radii, mat, roll=0, **kwargs):
    x, y, z = center
    rx, ry, rz = radii
    rows = []
    for j in range(1, 16):
        t = math.pi*j/16
        row = []
        for i in range(32):
            a = TAU*i/32
            u, v, w = rx*math.sin(t)*math.cos(a), ry*math.sin(t)*math.sin(a), rz*math.cos(t)
            row.append((x+u*math.cos(roll)-w*math.sin(roll), y+v, z+u*math.sin(roll)+w*math.cos(roll)))
        rows.append(row)
    surface(item, name, rows, mat, **kwargs)


def tube(item, name, path, radius, mat, *, loop=False, hint=(0,0,1), thickness=1, **kwargs):
    pts = list(map(Vector, path))
    rows = []
    for i, p in enumerate(pts):
        axis = (pts[(i+1)%len(pts) if loop else min(i+1,len(pts)-1)] -
                pts[(i-1)%len(pts) if loop else max(i-1,0)]).normalized()
        up = Vector(hint)
        u = (up-axis.dot(up)*axis).normalized()
        if not u.length:
            u = axis.cross(Vector((0,1,0))).normalized()
        v = axis.cross(u)
        rows.append([tuple(p+radius*(math.cos(TAU*j/12)*thickness*u+math.sin(TAU*j/12)*v)) for j in range(12)])
    surface(item, name, rows, mat, close=loop, **kwargs)


def ring(fn, n=N):
    return [fn(TAU*i/n) for i in range(n)]


def brim(item, name, direction, width, start, depth, height, mat, curve=.035):
    # Rounded crescent with a progressively shorter reach at the temples.
    rows = []
    for t in [i/28 for i in range(29)]:
        a = (t-.5)*math.pi
        u, v = width*math.sin(a), math.cos(a)**.8
        y0 = direction*(start-.026*(1-v))
        z0 = height-curve*(abs(u)/width)**1.7
        reach = depth*(.06+.94*v)
        rows.append([(u, y0+direction*reach*(.5+.5*math.cos(TAU*i/20)),
                      z0+.013*math.sin(TAU*i/20)-.028*reach*math.cos(TAU*i/20)/depth)
                     for i in range(20)])
    surface(item, name, rows, mat)


def ring_profile(a, profile, tilt=0, ripple=0, lobes=9):
    cx, cy, rx, ry, z = profile
    w = 1 + ripple * math.cos(lobes*a)
    x, y = cx + w*rx*math.cos(a), cy + w*ry*math.sin(a)
    return x, y, z + tilt*(x-cx)


def crown(item, name, profile, mat, *, tilt=0, ripple=0, lobes=9):
    # Fit the uninterrupted sewing pattern to the bare scalp, not the horns
    # and ears. Opaque surfaces then sort by actual depth, just like clothing.
    rows = [ring(lambda a: ring_profile(a, p, tilt, ripple, lobes)) for p in profile]
    surface(item, name, rows, mat)
    return rows


def headband(item, name, mat, depth=.054, z=3.55):
    rows = []
    for height, scale in [(-.47,.99),(-.36,1.025),(.37,1.02),(.5,.98),(.43,.94),(-.43,.94)]:
        def p(a):
            return ring_profile(a,(0,-.031,.201*scale,.176*scale,
                                   z + height*depth + .017*math.sin(a)))
        rows.append(ring(p))
    surface(item,name,rows,mat,close=True)


def bucket_brim(item, mat, ribbon):
    # A bucket hat needs one brim around the full circumference.
    profiles = [(0,-.029,.195,.175,3.576),(0,-.029,.221,.205,3.571),
                (0,-.028,.270,.251,3.526),(0,-.028,.289,.274,3.489),
                (0,-.028,.291,.276,3.479),(0,-.028,.284,.270,3.473),
                (0,-.029,.200,.185,3.555)]
    def outline(a, p):
        x,y,z=ring_profile(a,p,ripple=.01,lobes=5)
        return x, y, z + .010*math.cos(2*a)
    surface(item,'한 바퀴 내려오는 챙',[ring(lambda a: outline(a,p)) for p in profiles],
            mat,close=True)
    run=(0,-.028,.274,.256,3.519)
    tube(item,'챙 둘레 박음선',ring(lambda a: outline(a,run)),.004,ribbon,loop=True)


def path_tube(item, name, coords, radius, mat):
    # Bézier-free cubic sample through short fabric seams.
    p = list(map(Vector, coords))
    samples = []
    for i in range(len(p)-1):
        a, b = p[i:i+2]
        u = (b-p[max(0,i-1)])*.5
        v = (p[min(i+2,len(p)-1)]-a)*.5
        for j in range(8):
            t = j/8
            samples.append(tuple((2*t**3-3*t*t+1)*a+(t**3-2*t*t+t)*u+(-2*t**3+3*t*t)*b+(t**3-t*t)*v))
    tube(item,name,[*samples,coords[-1]],radius,mat)





# 1. A paprika scarf with a low nape tie and two short fabric ends.
bandana = Item('kimjang-bandana','고춧빛 김장 두건')
paprika = material('김장 두건 · 고춧빛','ad4138','main','두건')
seam = material('김장 두건 · 살구 실','f6ae75','trim','가장자리')
headband(bandana,'한 바퀴 이어지는 두건 밑단',paprika,.052,3.529)
crown(bandana,'머리를 감싼 두건',[(0,-.032,.202,.174,3.534),(0,-.029,.204,.174,3.554),
      (0,-.025,.169,.147,3.605),(.006,-.024,.128,.118,3.638),(.012,-.019,.065,.069,3.651),
      (.012,-.019,.015,.018,3.655)],paprika,ripple=.032,lobes=5)
tube(bandana,'둘레에 수놓은 앞단', ring(lambda a: ring_profile(a,(0,-.031,.202,.175,3.544+.014*math.sin(a)))),.0055,seam,loop=True)
round_form(bandana,'귀 뒤 매듭',(-.172,-.139,3.496),(.049,.026,.028),paprika,.55)
for dx,dy,z,roll in [(-.185,-.158,3.446,-.39),(-.125,-.18,3.454,.50)]:
    round_form(bandana,'짧은 매듭 끝',(dx,dy,z),(.024,.015,.069),paprika,roll)

# 2. A low white disposable cap with a gathered front fabric and elastic.
hygiene = Item('kimjang-hygiene-cap','김장 위생모')
white = material('위생모 · 깨끗한 아이보리','f3ede0','main','위생모')
elastic = material('위생모 · 밴드','d5cfc0','band','고무단')
crown(hygiene,'한 장으로 이어진 부직포',[(0,-.030,.195,.171,3.551),(0,-.027,.205,.180,3.572),
      (0,-.022,.201,.178,3.612),(0,-.022,.169,.149,3.655),(0,-.021,.109,.106,3.688),
      (0,-.018,.046,.053,3.708),(0,-.017,.014,.016,3.712)],white,ripple=.051,lobes=14)
headband(hygiene,'주름을 모은 고무 둘레',elastic,.028,3.549)


# 3. Asymmetric vintage beret with felt piping and a tiny felt stem.
beret = Item('vintage-beret','빈티지 베레모')
felt = material('베레모 · 말린 자두빛','733044','main','펠트')
piping = material('베레모 · 코코아 장식','472631','trim','가장자리')
crown(beret,'한쪽으로 늘어진 펠트 상판',[(.004,-.033,.194,.169,3.554),(.018,-.034,.202,.173,3.584),
      (.041,-.032,.247,.212,3.625),(.051,-.032,.234,.201,3.651),
      (.047,-.030,.195,.163,3.678),(.035,-.025,.113,.091,3.697),
      (.025,-.020,.015,.016,3.706)],felt,tilt=-.16,ripple=.023,lobes=5)
headband(beret,'머리에 앉는 짙은 펠트 띠',piping,.029,3.559)
round_form(beret,'펠트 꼭지',(.025,-.020,3.711),(.015,.015,.025),felt,-.26)


# 4. Reverse cap. No fake forward visor: the adjustment clasp is in front.
reverse = Item('backward-baseball-cap','뒤로 쓴 야구모자')
denim = material('뒷챙 캡 · 먹청','29445a','main','본체')
visor = material('뒷챙 캡 · 진청','213344','brim','챙')
strap = material('뒷챙 캡 · 황갈색','c28648','band','조절끈')
crown(reverse,'뒤집어 쓴 여섯 패널 본체',[(0,-.032,.198,.175,3.542),(0,-.033,.202,.178,3.566),
      (0,-.037,.193,.171,3.603),(0,-.039,.168,.151,3.648),
      (0,-.042,.125,.113,3.684),(0,-.046,.069,.067,3.706),(0,-.048,.016,.017,3.713)],
      denim,ripple=.016,lobes=6)
brim(reverse,'뒤로 향한 굽은 챙',-1,.180,.169,.173,3.542,visor,.028)
for a in range(6):
    angle=(.5+a)*TAU/6
    coords=[ring_profile(angle,p,ripple=.016,lobes=6) for p in
            [(0,-.033,.205,.181,3.572),(0,-.038,.190,.166,3.622),
             (0,-.043,.129,.118,3.685),(0,-.047,.030,.031,3.715)]]
    path_tube(reverse,'패널 접합선',coords,.0037,visor)
round_form(reverse,'이마 조절끈',(0,.154,3.552),(.105,.020,.019),strap)
round_form(reverse,'앞 조절 버클',(.031,.173,3.554),(.020,.009,.022),visor)
for x in [-.063,-.042,-.021]:
    round_form(reverse,'조절 구멍',(x,.172,3.552),(.0048,.003,.005),visor)
round_form(reverse,'정수리 단추',(0,-.046,3.715),(.019,.019,.012),visor)


# 5. Broad interlocking gold links. Place on the lower neck, in front of
# collars, and leave the independent tie slot untouched.
chain = Item('chunky-gold-chain','굵은 금색 체인','neck','neck')
gold = material('체인 · 꿀빛 황동','e6ac45','main','금속',.36,.54)
for i in range(20):
    a = TAU*i/20
    def center(t):
        return Vector((.166*math.sin(t), .035+.189*math.cos(t), 2.154-.238*max(0,math.cos(t))**1.35+.036*max(0,-math.cos(t))))
    pos = center(a)
    along = (center(a+.01)-center(a-.01)).normalized()
    up = Vector((0,0,1))
    up = (up-up.dot(along)*along).normalized()
    side = along.cross(up)
    cross = .87*up+((-1)**i)*.49*side
    path = ring(lambda t: tuple(pos+.039*math.copysign(abs(math.cos(t))**.75,math.cos(t))*along+
                                 .029*math.copysign(abs(math.sin(t))**.75,math.sin(t))*cross),24)
    tube(chain,'체인 고리',path,.0108,gold,loop=True,hint=tuple(along.cross(cross)),bone='Neck.1',transform=body)

# 6. Soft bucket, broader at the brim, open around the ear line.
bucket = Item('low-bucket-hat','낮은 버킷햇')
blue = material('버킷 · 빛 바랜 파랑','476e78','main','본체')
stitch = material('버킷 · 연청 스티치','93a8a2','trim','챙 박음선')
crown(bucket,'평평한 윗판과 둥근 통',[(0,-.029,.206,.184,3.553),(0,-.028,.207,.184,3.576),
      (0,-.024,.182,.163,3.626),(0,-.022,.170,.152,3.674),
      (0,-.022,.160,.144,3.685),(0,-.022,.028,.030,3.687)],blue,ripple=.015,lobes=6)
bucket_brim(bucket,blue,stitch)


# 7. Rib-knit hat with a folded cuff and contrast stripe.
beanie = Item('striped-rib-beanie','줄무늬 골지 비니')
mustard = material('비니 · 머스터드','bf872c','main','골지')
stripe = material('비니 · 짙은 청록','31555b','stripe','띠')
profile=[(0,-.032,.191,.166,3.557),(0,-.032,.200,.171,3.593),
      (0,-.031,.179,.158,3.645),(-.006,-.034,.149,.132,3.686),
      (-.012,-.038,.096,.092,3.723),(-.015,-.039,.032,.038,3.740),
      (-.015,-.039,.012,.015,3.742)]
crown(beanie,'골지로 이어진 둥근 본체',profile,mustard,ripple=.024,lobes=18)
crown(beanie,'한 바퀴 접은 청록 띠',[(0,-.031,.192,.170,3.552),(0,-.031,.206,.179,3.563),
      (0,-.031,.207,.181,3.595),(0,-.031,.198,.175,3.615)],
      stripe,ripple=.022,lobes=18)
for i in range(18):
    a=TAU*i/18
    coords=[ring_profile(a,p,ripple=.028,lobes=18) for p in profile[2:]]
    path_tube(beanie,'편직 골',coords,.003,mustard)


# 8. Newsboy cap with a squashed crown, short peak, welting and covered button.
news = Item('clay-newsboy-cap','빈티지 뉴스보이 캡')
tweed = material('뉴스보이 캡 · 따뜻한 회갈색','81674e','main','본체')
welt = material('뉴스보이 캡 · 모카','524238','trim','챙과 접합선')
profile=[(0,-.027,.187,.173,3.549),(0,-.021,.202,.184,3.572),
      (0,-.015,.222,.202,3.605),(0,-.009,.211,.190,3.639),
      (0,-.006,.157,.141,3.672),(0,-.006,.089,.089,3.692),
      (0,-.006,.016,.018,3.701)]
crown(news,'여덟 패널의 한 장 본체',profile,tweed,ripple=.032,lobes=8)
brim(news,'앞으로 낮은 짧은 챙',1,.201,.103,.202,3.542,welt,.025)
round_form(news,'원단 단추',(0,-.006,3.702),(.023,.024,.012),welt)
for i in range(8):
    a=(i+.5)*TAU/8
    coords=[ring_profile(a,(x,y,w+.004,d+.004,z+.002),ripple=.032,lobes=8)
            for x,y,w,d,z in reversed(profile[2:])]
    path_tube(news,'볼록한 솔기',coords,.0035,welt)


# 9. One coordinated toggle, with rigid cuffs tracking each lower-arm chain.
sport = Item('sweatband-set','스포츠 헤어밴드와 손목밴드','head,hands')
mint = material('스포츠 밴드 · 민트','75ae9c','main','밴드')
dark = material('스포츠 밴드 · 진청','365065','stripe','줄무늬')
headband(sport,'스포츠 헤어밴드',mint,.068,3.546)
tube(sport,'한 바퀴 이은 중앙 배색', ring(lambda a: ring_profile(a,(0,-.031,.204,.179,3.548+.017*math.sin(a)))),.009,dark,loop=True)
for s in ('L','R'):
    hoof = bpy.data.objects['손발굽.'+s]
    group = max(hoof.vertex_groups, key=lambda g: sum(w.weight for v in hoof.data.vertices for w in v.groups if w.group==g.index))
    fore = rig.data.bones[group.name]
    if not fore.name.startswith('Forearm.'):
        raise ValueError('Expected the hand hoof to follow the forearm: ' + fore.name)
    center = fore.tail_local.lerp(fore.head_local,.18)
    axis = (fore.tail_local-fore.head_local).normalized()
    u = axis.cross(Vector((0,1,0))).normalized()
    v = axis.cross(u)
    def cuff(rows, name, mat):
        points = [ring(lambda a: tuple(center+t*axis+r*(math.cos(a)*u+math.sin(a)*v)),32) for t,r in rows]
        surface(sport,name,points,mat,close=True,bone=fore.name,transform=lambda *p:p)
    cuff([(-.041,.071),(-.033,.083),(.033,.083),(.041,.071),(.032,.062),(-.032,.062)],'둥근 손목밴드',mint)
    cuff([(-.010,.083),(-.007,.085),(.007,.085),(.010,.083)],'손목 줄무늬',dark)

# 10. A deliberately large single ear ring with a polished stud.
hoop = Item('clay-hoop-earring','굵은 후프 귀걸이','ears')
hoop_gold = material('후프 · 따뜻한 금빛','e3a848','main','금속',.38,.56)
center = (.324,-.032,3.423)
curve = ring(lambda a: (center[0]+.053*math.cos(a),center[1]-.014*math.cos(a),center[2]+.058*math.sin(a)),48)
tube(hoop,'둥근 후프',curve,.012,hoop_gold,loop=True,hint=(0,1,0))
round_form(hoop,'귀 아랫점 장식',(.324,-.035,3.484),(.022,.013,.021),hoop_gold)

for item in [bandana,hygiene,beret,reverse,chain,bucket,beanie,news,sport,hoop]:
    item.save()
# Open the kit with just the kimjang scarf as a fitting example.
for obj in bandana.collection.objects:
    obj.hide_set(False)
    obj.hide_render=False
rig.data.pose_position = 'POSE'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output))
