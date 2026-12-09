"""Sculpt the five face-hair and five wig styles for the existing clay giraffe.

.venv/bin/python scripts/build-clay-hair-kit.py FIT_SOURCE.blend OUTPUT.blend
Export the ten IDs via scripts/export-clay-wardrobe.py; see clay-hair/README.md.
"""
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

source, output = (Path(p).resolve() for p in sys.argv[1:])
if source == output:
    raise ValueError('Save the kit to a separate file.')
bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False)
scene = bpy.data.scenes['착용 · 파란 오버셔츠 · Kimodo']
bpy.context.window.scene = scene
rig = bpy.data.objects['기린 · 원화 골격']
rig.data.pose_position = 'REST'
scene.frame_set(1)
bpy.context.view_layer.update()
TAU = math.tau
C, S = math.cos(.319), math.sin(.319)


def face(x, y, z):
    """Giraffe-local: +Y towards nose, +Z upwards (basis reflects X cross Y)."""
    return Vector((C*x + S*y, S*x - C*y, z))


head = bpy.data.objects['기린 · 볼과 주둥이']
evaluated = head.evaluated_get(bpy.context.evaluated_depsgraph_get())
sculpt = BVHTree.FromPolygons(
    [evaluated.matrix_world @ v.co for v in evaluated.data.vertices],
    [p.vertices for p in evaluated.data.polygons],
)


def muzzle_y(x, z, inset=.011):
    """Sample the original sculpt so the roots embed instead of floating."""
    hit, _, _, _ = sculpt.ray_cast(face(x, .8, z), face(0, -1, 0))
    if hit is None:
        raise ValueError((x, z))
    return S*hit.x - C*hit.y - inset


class Style:
    def __init__(self, slug, label, slot, srgb):
        self.props = {'wearable':slug, 'label':label, 'wearCategory':'accessory', 'wearAreas':slot}
        self.verts, self.faces, self.parts = [], [], []
        self.color = srgb

    def shell(self, part, rings, first=None, last=None):
        """Close smooth cross sections with poles; no coincident-grid normals."""
        offset, sides = len(self.verts), len(rings[0])
        self.parts.append(part)
        self.verts.extend(face(*v) for ring in rings for v in ring)
        for j in range(len(rings)-1):
            for i in range(sides):
                a, b = offset+j*sides+i, offset+j*sides+(i+1)%sides
                self.faces.append((a,b,b+sides,a+sides))
        for end, pole, reverse in ((0,first,True),(len(rings)-1,last,False)):
            base = offset+end*sides
            if pole is None:
                self.faces.append(tuple(range(base,base+sides))[::(-1 if reverse else 1)])
            else:
                idx = len(self.verts)
                self.verts.append(face(*pole))
                for i in range(sides):
                    a,b = base+i,base+(i+1)%sides
                    self.faces.append((b,a,idx) if reverse else (a,b,idx))

    def save(self):
        color = [int(self.color[i:i+2],16)/255 for i in (0,2,4)]
        color = tuple(v/12.92 if v < .04045 else ((v+.055)/1.055)**2.4 for v in color)+(1,)
        label = self.props['label']
        mat = bpy.data.materials.new(label+' · 무광 클레이')
        mat.diffuse_color = color
        mat.use_nodes = True
        shader = mat.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = color
        shader.inputs['Roughness'].default_value = .75
        shader.inputs['Specular IOR Level'].default_value = .26
        mat['colorPart'], mat['colorLabel'] = 'main', '색상'
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(self.verts, [], self.faces)
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        for poly in mesh.polygons:
            poly.use_smooth = True
        mesh.materials.append(mat)
        collection = bpy.data.collections.new(label)
        scene.collection.children.link(collection)
        obj = bpy.data.objects.new(label,mesh)
        collection.objects.link(obj)
        for child in (collection,obj):
            for key,value in self.props.items():
                child[key] = value
        obj['parts'] = ', '.join(self.parts)
        obj.parent = rig
        obj.vertex_groups.new(name='Head').add(list(range(len(mesh.vertices))),1,'REPLACE')
        obj.modifiers.new('기린 골격','ARMATURE').object = rig
        obj.hide_set(True)
        obj.hide_render = True
        mesh.calc_loop_triangles()
        print(self.props['wearable'],len(mesh.loop_triangles))
        return obj


def oval(style, name, center, radii, *, tilt=0, sides=14, steps=7):
    x,y,z = center
    rx,ry,rz = radii
    c,s = math.cos(tilt),math.sin(tilt)
    def p(phi,a):
        u,v,w = rx*math.sin(phi)*math.cos(a),ry*math.sin(phi)*math.sin(a),rz*math.cos(phi)
        return x+u*c-w*s,y+v,z+u*s+w*c
    style.shell(name,[[p(math.pi*j/steps, TAU*i/sides) for i in range(sides)]
        for j in range(1,steps)],p(0,0),p(math.pi,0))


def curve_points(nodes, subdiv):
    """Catmull-Rom sections: Cartesian center, width in two local directions."""
    all_points = list(map(Vector,nodes))
    for j in range(len(nodes)-1):
        p,q = all_points[j:j+2]
        u = (q-all_points[max(j-1,0)])*.5
        v = (all_points[min(j+2,len(nodes)-1)]-p)*.5
        for i in range(subdiv):
            t=i/subdiv
            yield (2*t**3-3*t*t+1)*p + (t**3-2*t*t+t)*u + (-2*t**3+3*t*t)*q + (t**3-t*t)*v
    yield all_points[-1]


def lock(style,name,nodes,*,hint=(0,1,0),steps=3,sides=10):
    # One smooth clay lock, not dozens of alpha cards or particle strands.
    samples = list(curve_points(nodes,steps))
    pts = [Vector(tuple(p)[:3]) for p in samples]
    rings=[]
    for i,p in enumerate(pts[1:-1],start=1):
        tangent=(pts[i+1]-pts[i-1]).normalized()
        axis=Vector(hint)
        major=(axis-tangent.dot(axis)*tangent).normalized()
        if not major.length:
            major=tangent.cross(Vector((1,0,0))).normalized()
        minor=tangent.cross(major)
        h,w=(max(.001,r) for r in tuple(samples[i])[3:5])
        rings.append([p+major*h*math.cos(TAU*j/sides)+minor*w*math.sin(TAU*j/sides) for j in range(sides)])
    style.shell(name,rings,pts[0],pts[-1])


def scalp(style,name,levels,*,wave=0,phase=0):
    # Open-looking hairline without an actual hole; roots sit under the sculpt.
    # Each ring: center x/y, radii x/y, z, hairline elevation towards the face.
    rings=[]
    for k,(cx,cy,rx,ry,z,front) in enumerate(levels):
        ring=[]
        for i in range(36):
            a=TAU*i/36
            ripple=1+(wave*math.cos(7*a+phase)+wave*.4*math.cos(11*a+phase))*(.85 if k else .45)
            ring.append((cx+rx*ripple*math.cos(a),cy+ry*ripple*math.sin(a),
                z+front*math.sin(a)+wave*.085*math.sin(5*a+phase)))
        rings.append(ring)
    style.shell(name,rings,None,(levels[-1][0],levels[-1][1],levels[-1][4]+.009))


def stache(style, name, layout):
    for sign in (-1,1):
        nodes=[(sign*x,muzzle_y(sign*x,z,inset),z,height,width) for x,z,inset,height,width in layout]
        lock(style,name+(' 왼쪽' if sign < 0 else ' 오른쪽'),nodes,steps=4,sides=12)


# Five distinct graphic shapes, with the base mouth line visible.
handle = Style('clay-beard-handlebar','말아 올린 콧수염','face-hair','583126')
stache(handle,'양끝이 올라가는 손잡이',[
    (0,3.305,.007,0,0),(.034,3.315,.010,.030,.020),(.074,3.312,.006,.036,.024),
    (.115,3.309,-.009,.035,.022),(.151,3.318,-.024,.023,.017),(.156,3.348,-.040,.018,.013),
    (.143,3.354,-.048,0,0),
])

pencil = Style('clay-beard-pencil','연필 콧수염','face-hair','48352f')
stache(pencil,'이중 선',[(.007,3.310,.005,0,0),(.035,3.322,.007,.023,.010),
    (.076,3.319,.009,.025,.010),(.107,3.310,.009,.020,.009),(.128,3.306,.005,0,0)])

goat = Style('clay-beard-goatee','뾰족 염소수염','face-hair','874b38')
lock(goat,'턱 아래로 뻗는 뾰족한 수염',[(0,.278,3.244,0,0),(0,.298,3.214,.051,.068),
    (.009,.291,3.170,.041,.052),(.018,.275,3.120,.030,.031),(.036,.263,3.091,0,0)],
    steps=5,sides=16)
oval(goat,'입술 아래 작은 점토 덩어리',(0,.358,3.237),(.030,.024,.021))

van = Style('clay-beard-vandyke','반다이크 수염','face-hair','81756c')
stache(van,'빗어내린 콧수염',[(.008,3.318,-.005,0,0),(.041,3.320,.012,.035,.020),(.083,3.309,.001,.035,.023),
    (.122,3.301,-.008,.027,.016),(.149,3.307,-.008,0,0)])
lock(van,'두 갈래 턱수염',[(0,.249,3.243,0,0),(0,.273,3.209,.073,.070),(0,.276,3.162,.057,.046),
    (.016,.273,3.143,.044,.025),(.032,.262,3.122,0,0)],steps=4,sides=16)
lock(van,'턱수염 안쪽 작은 갈래',[(-.035,.288,3.196,0,0),(-.041,.307,3.167,.029,.024),
    (-.030,.304,3.142,.024,.014),(-.014,.290,3.118,0,0)])

full = Style('clay-beard-full','둥근 짧은 턱수염','face-hair','965338')
# Keep volume under the muzzle, instead of drawing a helmet around the eyes.
oval(full,'턱을 감싸는 하나의 짧은 부피',(0,.234,3.227),(.159,.121,.069),sides=24,steps=11)
for sign in (-1,1):
    lock(full,'볼에서 턱으로 넘어가는 구레나룻',[(sign*.169,.175,3.356,0,0),
        (sign*.171,.197,3.309,.039,.027),(sign*.159,.236,3.263,.048,.037),
        (sign*.106,.289,3.215,.045,.049),(sign*.036,.284,3.186,0,0)],steps=4,sides=12)
stache(full,'짧고 둥근 윗수염',[(.002,3.307,.004,0,0),(.043,3.312,.013,.034,.021),
    (.089,3.302,.007,.031,.018),(.130,3.291,.003,0,0)])

# Human-inspired silhouettes on a giraffe: retain the horns and whole ear tips.
part = Style('clay-wig-side-part','옆가르마 웨이브','hair,head','97614d')
scalp(part,'낮게 빗은 바탕',[(0,-.037,.160,.151,3.534,.019),
    (0,-.043,.183,.172,3.569,.023),(-.005,-.043,.157,.150,3.617,.018),
    (-.017,-.042,.098,.119,3.654,.014),(-.012,-.045,.027,.057,3.675,.007)])
for i in range(4):
    d=i*.020
    lock(part,'왼쪽으로 빗어 붙인 웨이브',[(.116-i*.006,.081-d,3.597+i*.012,0,0),
        (.051,.136-d,3.635+i*.014,.042,.025),(-.039,.156-d,3.644+i*.011,.046,.028),
        (-.117,.131-d,3.608+i*.016,.043,.026),(-.176,.081-d,3.530+i*.020,0,0)],
        steps=5,hint=(0,0,1),sides=12)
for i in range(2):
    lock(part,'가르마의 짧은 오른쪽 뭉치',[(.100+i*.016,.135-i*.025,3.632,0,0),
        (.142+i*.012,.113-i*.038,3.593+i*.019,.043,.029),(.169,.044-i*.030,3.558+i*.016,.034,.023),
        (.160,-.062-i*.034,3.534+i*.016,0,0)],hint=(0,0,1),sides=12)


bob = Style('clay-wig-bob','둥근 단발','hair,head','693b3e')
scalp(bob,'뒷목 위로 떨어지는 단발 바탕',[(0,-.053,.176,.144,3.405,.109),
    (0,-.057,.209,.177,3.465,.090),(0,-.052,.208,.193,3.535,.073),
    (0,-.048,.183,.179,3.595,.033),(0,-.024,.121,.126,3.656,.009),
    (0,-.020,.032,.045,3.678,.002)])
for sign in (-1,1):
    lock(bob,'관자놀이를 타는 긴 옆머리',[(sign*.114,.138,3.627,0,0),(sign*.168,.133,3.589,.063,.049),
        (sign*.207,.071,3.517,.046,.046),(sign*.229,.022,3.415,.041,.036),
        (sign*.205,.045,3.374,0,0)],steps=5,sides=14)
for i in range(3):
    x=-.101+i*.074
    lock(bob,'둥글게 말린 짧은 앞머리',[(x-.041,.061,3.658,0,0),(x-.010,.141,3.613,.048,.035),
        (x+.018,.159,3.566-i*.006,.030,.032),(x+.029,.145,3.536-i*.003,0,0)],steps=4,sides=12)

curl = Style('clay-wig-curl','둥실둥실 곱슬머리','hair,head','442e29')
scalp(curl,'큰 곱슬 실루엣',[(0,-.047,.168,.153,3.510,.035),
    (0,-.045,.211,.192,3.572,.036),(.003,-.041,.194,.169,3.651,.024),
    (0,-.042,.147,.139,3.705,.017),(0,-.038,.061,.064,3.741,.005)],wave=.045)
for i in range(9):
    a=TAU*i/9+.20
    oval(curl,'손으로 굴린 곱슬 덩어리',(.149*math.cos(a),-.036+.139*math.sin(a),3.625+.015*math.sin(2*a+.4)),
        (.063,.061,.070),sides=12,steps=6)
for x,y,z,s in [(-.05,.021,3.714,.074),(.052,.020,3.710,.069),(.023,-.075,3.721,.064),(-.071,-.117,3.696,.054),
                 (-.049,.134,3.657,.062),(.051,.135,3.670,.066)]:
    oval(curl,'위쪽 곱슬 덩어리',(x,y,z),(s,s*.95,s*.86),sides=12,steps=6)

quiff = Style('clay-wig-quiff','위로 쓸어 올린 퀴프','hair,head','5c4336')
scalp(quiff,'짧게 정리한 옆머리',[(0,-.032,.159,.164,3.525,.025),
    (0,-.036,.183,.169,3.557,.024),(0,-.037,.169,.156,3.612,.018),
    (0,-.041,.100,.106,3.655,.006),(0,-.040,.041,.056,3.664,.004)])
# Shift the upper rings back and sideways so the top reads as one broad clay
# wave. The lower crest overlaps only the visible front of the short sides.
scalp(quiff,'한쪽으로 넘어가는 큰 퀴프',[(.010,.015,.137,.133,3.582,.024),
    (.004,.029,.176,.156,3.618,.033),(-.015,.043,.158,.139,3.660,.037),
    (-.042,.036,.136,.111,3.705,.033),(-.070,.020,.100,.085,3.739,.022),
    (-.096,.004,.065,.050,3.750,.012),(-.124,-.006,.030,.029,3.746,.007)],wave=.027,phase=.31)
for shift,rise in [(-.078,.002),(-.009,.015),(.059,-.007)]:
    lock(quiff,'정면의 얕은 빗자국',[(shift+.060,.170,3.627,0,0),
        (shift+.032,.183,3.661,.016,.014),(shift+.007,.164,3.702+rise,.017,.014),
        (shift-.027,.113,3.735+rise,.016,.012),
        (shift-.056,.067,3.749+rise*.55,0,0)],steps=4,sides=12)

bun = Style('clay-wig-twin-buns','양갈래 만두머리','hair,head','655575')
scalp(bun,'가운데로 나눠 빗은 바탕',[(0,-.048,.154,.144,3.515,.040),
    (0,-.048,.175,.161,3.549,.030),(0,-.048,.158,.148,3.601,.023),
    (0,-.036,.102,.112,3.642,.017),(0,-.037,.033,.048,3.660,.006)])
for sign in (-1,1):
    for i in range(2):
        lock(bun,'가운데 이마에서 만두 쪽으로 묶은 방향',[(sign*(.010+i*.022),.112-i*.022,3.601,0,0),
            (sign*(.064+i*.024),.092-i*.019,3.612+i*.014,.037,.027),
            (sign*(.106+i*.018),-.016,3.649+i*.010,.027,.032),
            (sign*.163,-.106,3.695,0,0)],steps=4,hint=(0,0,1),sides=10)
    oval(bun,'둥글게 묶은 큰 만두',(sign*.192,-.118,3.716),(.083,.079,.073),
        tilt=sign*.30,sides=20,steps=10)
    lock(bun,'옆에서 만두를 감는 작은 매듭',[(sign*.147,-.080,3.686,0,0),
        (sign*.184,-.059,3.719,.027,.028),(sign*.216,-.069,3.754,.027,.029),
        (sign*.230,-.111,3.772,.024,.021),(sign*.192,-.160,3.777,0,0)],steps=4,sides=12)

# Optional accessory separate from the ten hairstyle IDs. It rides on the right
# horn a little above the hairstyle envelope, leaving the horn cap unobscured.
horn_star = Style('clay-horn-star','별 뿔 장식','horn','ecac45')
points = []
for i in range(10):
    a=math.pi/2 + TAU*i/10
    r=.045 if i%2==0 else .025
    points.append((r*math.cos(a),r*math.sin(a)))
def star_ring(y,factor):
    ring=[]
    for i,(x,z) in enumerate(points):
        px,pz=points[i-1]
        nx,nz=points[(i+1)%len(points)]
        for a in (.15,.50,.85):
            # Round the corners without putting a whole subdivision grid on it.
            ax,az=(px+x)/2,(pz+z)/2
            bx,bz=(nx+x)/2,(nz+z)/2
            u=(1-a)**2*ax+2*a*(1-a)*x+a*a*bx
            v=(1-a)**2*az+2*a*(1-a)*z+a*a*bz
            ring.append((.156+factor*u,y,3.737+factor*v))
    return ring
horn_star.shell('말랑한 별 펜던트',[star_ring(y,s) for y,s in (
    (.004,.67),(.014,1.16),(.033,1.25),(.046,1.11),(.051,.77))],
    (.156,-.002,3.737),(.156,.053,3.737))
oval(horn_star,'뿔에 끼우는 점토 클립',(.124,-.019,3.715),(.040,.035,.023),
    tilt=math.pi/12,sides=14,steps=7)

styles = (handle,pencil,goat,van,full,part,bob,curl,quiff,bun,horn_star)
objects = [style.save() for style in styles]
# Open on one compatible pair. The other styles are visible on request
# in the outliner. No base geometry is edited or hidden by either wearable slot.
for obj in (objects[0],objects[5]):
    obj.hide_render = False
    obj.hide_set(False)
rig.data.pose_position = 'POSE'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output))
