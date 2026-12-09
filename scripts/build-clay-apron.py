"""Tailor a single clay work top from the current fitted sleeve and torso pattern.

Usage: .venv/bin/python scripts/build-clay-apron.py wardrobe.blend apron.blend
"""
from math import atan2, cos, exp, pi, sin
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

source, output = map(lambda p: Path(p).resolve(), sys.argv[-2:])
if source == output:
    raise ValueError("Keep the starting pattern in a separate file.")
bpy.ops.wm.open_mainfile(filepath=str(source))
scene = bpy.data.scenes['착용 · 파란 오버셔츠 · Kimodo']
bpy.context.window.scene = scene
rig = bpy.data.objects['기린 · 원화 골격']
rig.data.pose_position = 'REST'
col = bpy.data.collections.new('김장 앞치마와 고무장갑')
scene.collection.children.link(col)
col['wearable'], col['label'] = 'kimjang-apron', '김장 앞치마와 고무장갑'
col['wearCategory'], col['wearAreas'] = 'top', 'torso,hands'
col['coversSkin'] = '피부 · 긴소매 안 겨드랑이,피부 · 장갑 안 손목,손발굽.L,손발굽.R'

def clay(name, hex_color, part, roughness):
    rgb = [int(hex_color[i:i+2],16)/255 for i in (0,2,4)]
    rgba = tuple((c/12.92 if c < .04045 else ((c+.055)/1.055)**2.4) for c in rgb)+(1,)
    mat = bpy.data.materials.new('김장 · '+name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = rgba
    bsdf.inputs['Roughness'].default_value = roughness
    mat.diffuse_color = rgba
    mat['colorPart'],mat['colorLabel'] = part,name
    return mat

shirt = clay('상의','A2B59E','shirt',.78)
pink = clay('앞치마','CE568B','apron',.43)
red = clay('고무장갑','C43648','gloves',.46)

def clamp(t):
    return max(0., min(1.,t))

def mix(a,b,t):
    return a*(1-t)+b*t

def weight_mix(a,b,t):
    return {k:mix(a.get(k,0),b.get(k,0),t) for k in a.keys()|b.keys()}

def obj_mesh(name, points, faces, weights, material, thick=0, bevel=0, sub=0):
    data=bpy.data.meshes.new(name)
    data.from_pydata(points,[],faces)
    data.materials.append(material)
    obj=bpy.data.objects.new(name,data)
    col.objects.link(obj)
    obj.parent=rig
    for k in col.keys():
        obj[k]=col[k]
    groups={}
    for i,ws in enumerate(weights):
        strongest=sorted(((w,k) for k,w in ws.items() if w>1e-5),reverse=True)[:4]
        total=sum(w for w,_ in strongest)
        for w,k in strongest:
            if k not in groups:
                groups[k]=obj.vertex_groups.new(name=k)
            groups[k].add([i],w/total,'REPLACE')
    for poly in data.polygons:
        poly.use_smooth=True
    if sub:
        mod=obj.modifiers.new('손으로 빚은 곡면','SUBSURF');mod.levels=sub
    if thick:
        mod=obj.modifiers.new('점토 단면','SOLIDIFY');mod.thickness=thick;mod.offset=-1
        mod.use_rim_only=(material==shirt)
    if bevel:
        mod=obj.modifiers.new('눌러 둥글린 가장자리','BEVEL')
        mod.width=bevel;mod.segments=3
    obj.modifiers.new('기린 골격','ARMATURE').object=rig
    return obj

def rest_surface(src):
    # Take the actual rest sculpt with its blended weights, before thickness.
    if src.name not in scene.objects:
        scene.collection.objects.link(src)
    state=[(m,m.show_viewport) for m in src.modifiers]
    levels={m:m.levels for m,_ in state if m.type=='SUBSURF'}
    for m,_ in state:
        if m.type=='SUBSURF':m.levels=min(m.levels,1)
        if m.type in ('ARMATURE','CORRECTIVE_SMOOTH','SOLIDIFY'):
            m.show_viewport=False
    dg=bpy.context.evaluated_depsgraph_get()
    dg.update()
    ev=src.evaluated_get(dg);me=ev.to_mesh()
    pts=[ev.matrix_world@v.co for v in me.vertices]
    faces=[tuple(p.vertices) for p in me.polygons]
    weights=[{src.vertex_groups[g.group].name:g.weight for g in v.groups
              if src.vertex_groups[g.group].name in rig.data.bones} for v in me.vertices]
    ev.to_mesh_clear()
    for m,level in levels.items():m.levels=level
    for m,enabled in state:
        m.show_viewport=enabled
    return pts,faces,weights

pts,faces,weights=rest_surface(bpy.data.objects['아이보리 셔츠 | 몸판과 소매'])
# Spread the underarm fold over the sleeve and the torso together. The
# original shirt has an abrupt weight change at the innermost armpit ring.
for pos, ws in zip(pts,weights):
    x=abs(pos.x)
    fade=exp(-((x-.285)/.076)**4-((pos.z-1.630)/.118)**4-(pos.y/.10)**4)
    arm=clamp((x-.242)/.046+(1.66-pos.z)*3)
    arm=arm*arm*(3-2*arm)
    side='L' if pos.x>0 else 'R'
    target={'Arm.'+side:arm, 'Clavicle.'+side:.07*(1-arm), 'Chest':.93*(1-arm)}
    blended=weight_mix(ws,target,fade)
    ws.clear();ws.update(blended)
# Relax the small inner gusset, retaining the outer sleeve cap and side seam.
neighbors=[set() for _ in pts]
for face in faces:
    for i,j in zip(face,(*face[1:],face[0])):
        neighbors[i].add(j);neighbors[j].add(i)
gusset={i:.54*exp(-((abs(p.x)-.278)/.059)**4-((p.z-1.64)/.089)**4-(p.y/.081)**4)
        for i,p in enumerate(pts) if .20<abs(p.x)<.35 and 1.52<p.z<1.76 and abs(p.y)<.10}
for _ in range(8):
    relaxed={i:pts[i].lerp(sum((pts[j] for j in neighbors[i]),Vector())/len(neighbors[i]),k)
             for i,k in gusset.items() if neighbors[i]}
    for i,p in relaxed.items():pts[i]=p

# The long rubber gauntlet needs more swing clearance than the original cuff.
# Continue the same slight outward angle from elbow to mitten.
def sleeve_ease(z):
    return .195*max(0.,1.53-z)

for p,ws in zip(pts,weights):
    if abs(p.x)>.30 and sum(w for k,w in ws.items() if k.startswith(('Arm.','Forearm.')))>.55:
        p.x+=(1 if p.x>0 else -1)*sleeve_ease(p.z)
tree=BVHTree.FromPolygons(pts,faces)
def from_face(pos,idx):
    face=faces[idx]
    # Interpolate groups locally; the source is already smoothly subdivided.
    strength=[1/max(.00001,(pts[i]-pos).length_squared) for i in face]
    total=sum(strength); ws={}
    for i,w in zip(face,strength):
        for k,g in weights[i].items():
            ws[k]=ws.get(k,0)+g*w/total
    return ws

def sample(radius_dir,z):
    center=Vector((0,0,z))
    pos,_,idx,_=tree.ray_cast(center,radius_dir,.8)
    if pos is None:
        raise ValueError(f'No torso pattern at {z}, {radius_dir}')
    return pos,from_face(pos,idx)

def linear(z, table):
    if z<=table[0][0]:return table[0][1]
    for (a,x),(b,y) in zip(table,table[1:]):
        if z<=b:
            return mix(x,y,(z-a)/(b-a))
    return table[-1][1]

# Angle around the body measured from the front. Below the waist the sides
# remain open. Neither the tail nor the rear trouser waistband is covered.
widths=[(.77,1.12),(1.05,1.05),(1.19,1.02),(1.38,1.13),(1.47,1.23),
        (1.52,1.15),(1.59,.99),(1.68,.85),(1.83,.79)]
def bib_top(u):
    return 1.805+.020*u*u

def exposed(p,ws):
    arm=sum(w for k,w in ws.items() if k.startswith(('Arm.','Forearm.')))
    if arm>.48 or abs(p.x)>.32:
        return p.z-1.388
    angle=abs(atan2(p.x,-p.y))
    width=linear(p.z,widths)
    # Keep a narrow seam allowance beneath the raised apron edge.
    return max((angle-width)*.20+.010, p.z-bib_top(min(1,angle/.79))+.010)

def trim_shirt():
    values=[exposed(p,w) for p,w in zip(pts,weights)]
    vs=[];ws=[];fs=[];index={}
    def add(key,p,w):
        if key not in index:
            index[key]=len(vs);vs.append(p);ws.append(w)
        return index[key]
    for face in faces:
        clipped=[]
        for i,j in zip(face,(*face[1:],face[0])):
            a,b=values[i],values[j]
            if a>=0:clipped.append(add(i,pts[i],weights[i]))
            if (a>=0)!=(b>=0):
                t=a/(a-b)
                clipped.append(add(tuple(sorted((i,j))),pts[i].lerp(pts[j],t),weight_mix(weights[i],weights[j],t)))
        if len(clipped)>=3:fs.append(clipped)
    return obj_mesh('김장 · 보이는 등판과 소매',vs,fs,ws,shirt,.005)

trim_shirt()
p,f,w=rest_surface(bpy.data.objects['반팔 · 넓은 목 시보리'])
obj_mesh('김장 · 둥근 티 목둘레',p,f,w,shirt,.003)

def quad_grid(rows,cols,wrap=False):
    return [(r*cols+c,r*cols+(c+1)%cols,(r+1)*cols+(c+1)%cols,(r+1)*cols+c)
            for r in range(rows-1) for c in range(cols if wrap else cols-1)]

def hip_weights(x,z):
    leg=.78*clamp((1.17-z)/.37)
    left=clamp(.5+x/.24)
    return {'Hips':1-leg,'Thigh.L':leg*left,'Thigh.R':leg*(1-left)}

def panel(u,z):
    a=u*linear(z,widths);d=Vector((sin(a),-cos(a),0))
    # Continue the fitted front into an A-line skirt with a little weight at the hem.
    base,w=sample(d,max(1.17,z))
    fall=clamp((1.17-z)/.34)
    r=(base.x**2+base.y**2)**.5
    r+=fall*(.078+.057*cos(a)**2)
    r+=.028*exp(-((z-1.13)/.145)**2)*abs(u)**2
    r+=.016*exp(-((z-1.375)/.080)**2)*abs(sin(a))**2
    # A pair of softly tooled diagonal folds and a broad compressed waist fold.
    fold=.005*sin(8*u+3*z)*clamp((1.75-z)/.35)
    fold+=.012*exp(-((z-(1.43+.069*u))/.032)**2)*(.4+.6*abs(u))
    fold+=.019*exp(-((u+.48+.90*(z-1.14))/.14)**2)*clamp((1.54-z)/.22)
    fold-=.009*exp(-((u+.29+.90*(z-1.14))/.11)**2)*clamp((1.48-z)/.26)
    fold+=.015*exp(-((u-.60+.62*(z-1.12))/.15)**2)*clamp((1.48-z)/.21)
    r+=.014+fold
    if z<1.17:w=hip_weights(r*sin(a),z)
    return Vector((r*sin(a),-r*cos(a),z)),w

columns=31;rows=32;ap=[];aw=[]
for row in range(rows):
    t=row/(rows-1)
    for colidx in range(columns):
        u=2*colidx/(columns-1)-1
        bottom=.866+.039*u*u+.010*sin(3.7*u+.45)
        p,w=panel(u,mix(bottom,bib_top(u),t));ap.append(p);aw.append(w)
obj_mesh('김장 · 가슴받이에서 밑단까지',ap,quad_grid(rows,columns),aw,pink,.012,.004,1)

def ribbon(name,path,ws,widths,normals,material,thickness):
    points=[];groups=[]
    for i,(center,weight,width,n) in enumerate(zip(path,ws,widths,normals)):
        tangent=path[min(i+1,len(path)-1)]-path[max(i-1,0)]
        across=tangent.cross(n).normalized()
        for side in (-1,-.78,0,.78,1):
            points.append(center+across*(width*side)+n*(.0026*(1-side*side)))
            groups.append(weight)
    obj_mesh(name,points,quad_grid(len(path),5),groups,material,thickness,.002,1)

# A softly rolled top edge is continuous with the corners of the bib.
edge_path=[];edge_w=[];edge_n=[]
for i in range(31):
    u=.977*(2*i/30-1)
    pos,ws=panel(u,bib_top(u)-.006)
    n=Vector((pos.x,pos.y,0)).normalized()
    edge_path.append(pos+n*.003);edge_w.append(ws);edge_n.append(n)
ribbon('김장 · 가슴받이 접은 윗단',edge_path,edge_w,[.0065]*31,edge_n,pink,.005)

# A flat halter curves over the shoulders and around the nape. Cast its
# centreline onto the visible top, with a short overlap at each bib corner.
neckpath=[];neckweights=[];necknorm=[]
for sign in (-1,1):
    half=[]
    for i in range(31):
        t=i/30
        a=.68+(pi-.68)*t**1.45
        z=1.794+.216*(1-(1-t)**3.35)
        d=Vector((sign*sin(a),-cos(a),0))
        # Near the neckline use the collar's own oval where the shirt ends.
        probe=min(z,1.983)
        p,w=sample(d,probe)
        high=clamp((z-1.972)/.038)
        nr=1/((d.x/.192)**2+(d.y/.176)**2)**.5
        r=mix(p.xy.length,nr,high)+.009
        pos=Vector((d.x*r,d.y*r,z+.006*high))
        n=(d+Vector((0,0,1.15*high))).normalized()
        half.append((pos,w,n))
    if sign==1:half=list(reversed(half))[1:]
    for p,w,n in half:neckpath.append(p);neckweights.append(w);necknorm.append(n)
ribbon('김장 · 목 뒤로 돌린 앞치마 끈',neckpath,neckweights,[.017]*len(neckpath),necknorm,pink,.008)

band=[];bw=[];bn=[]
for i in range(53):
    t=i/52;a=mix(1.16,2*pi-1.16,t);d=Vector((sin(a),-cos(a),0))
    z=1.459+.015*cos(2*pi*t);p,w=sample(d,z)
    band.append(p+d*.013);bw.append(w);bn.append(d)
ribbon('김장 · 허리 뒤 묶음끈',band,bw,[.023]*len(band),bn,pink,.008)

# Tie ends sit off-centre and above the tail. Both roots share the belt's
# skin weights. Their tips hang over the exposed back of the shirt.
for sign in (-1,1):
    path=[];ws=[];ns=[];ww=[]
    for i in range(20):
        t=i/19;x=.06+sign*(.087*t+.022*sin(pi*t))
        z=1.448-.139*t+.020*sin(pi*t)
        p,_,idx,_=tree.ray_cast(Vector((x,.6,z)),Vector((0,-1,0)))
        path.append(p+Vector((0,.020+.018*sin(pi*t),0)))
        ws.append(from_face(p,idx));ns.append(Vector((0,1,0)));ww.append(.016-.003*t)
    ribbon('김장 · 허리끈 끝 '+str(sign),path,ws,ww,ns,pink,.007)

# The glove is a single mould from hoof tip to cuff. Shape the tip with a
# shallow split and a medial pad rather than giving the giraffe human fingers.
for side,suffix in [(-1,'R'),(1,'L')]:
    profile=[(.992,.011,.011),(.998,.045,.041),(1.012,.067,.052),(1.030,.078,.064),
        (1.068,.082,.066),(1.103,.082,.067),(1.128,.076,.065),(1.151,.065,.056),
        (1.171,.061,.054),(1.183,.066,.059),(1.193,.065,.057),(1.204,.067,.060),
        (1.244,.073,.068),(1.303,.080,.076),(1.322,.083,.081),(1.329,.090,.084),(1.337,.090,.085),(1.362,.094,.090),(1.382,.097,.094),(1.386,.099,.097),
        (1.394,.101,.100),(1.404,.101,.100),(1.412,.098,.096),(1.414,.093,.091),
        (1.410,.087,.086),(1.398,.087,.085)]
    points=[];ws=[]
    for z,rx,ry in profile:
        t=clamp((z-1.08)/.32)
        cx=mix(.418,.395,t)+sleeve_ease(z);cy=mix(-.051,-.023,t)
        palm=clamp((1.166-z)/.085)
        for j in range(48):
            a=2*pi*j/48;c,s=cos(a),sin(a)
            # Press the two hoof lobes into a rounded rubber mitten.
            groove=exp(-(c/.17)**2)*palm
            thumb=.029*exp(-((z-1.095)/.041)**4)*exp(-((a-3.90)/.46)**2)
            x=cx+rx*c-thumb
            y=cy+ry*s*(1-.24*groove)-.68*thumb
            zz=z+.008*groove*clamp((1.055-z)/.043)
            if 1.325<z<1.388:
                x+=.0036*cos(16*a)*c;y+=.0036*cos(16*a)*s
            points.append((side*x,y,zz));ws.append({'Forearm.'+suffix:1})
    fs=quad_grid(len(profile),48,True)
    fs.append(tuple(reversed(range(48))))
    if side<0:fs=[tuple(reversed(f)) for f in fs]
    obj_mesh('김장 · 말아 올린 고무장갑.'+suffix,points,fs,ws,red,sub=1)

# Open the editable copy wearing the new top and the saved trouser pattern.
for collection in bpy.data.collections:
    is_clothes=collection.get('wearable') or collection.name in ('착용 · 파란 오버셔츠','02 · 네이비 정장')
    if is_clothes and collection!=col:
        for o in collection.objects:
            if o.name in scene.objects and '슬랙스' not in o.name:
                o.hide_set(True);o.hide_render=True
for suffix in ('L','R'):
    o=bpy.data.objects['손발굽.'+suffix];o.hide_set(True);o.hide_render=True
rig.data.pose_position='POSE'
scene.frame_set(1)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(output))
