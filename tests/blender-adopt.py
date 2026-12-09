"""Run with the project bpy runtime: .venv/bin/python tests/blender-adopt.py

An artist names rooms only with top-level collections and grid origins.
"""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "world"))
from bake import prepare_surfaces
from lighten import drop_unseen, face_away
from model import adopt, inventory, tagged

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def room(name, origin):
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    anchor = bpy.data.objects.new(name.lower() + " | grid origin", None)
    anchor.location = origin
    collection.objects.link(anchor)
    return collection


def cube(collection, name, at, size=1.0):
    bpy.ops.mesh.primitive_cube_add(size=size, location=at)
    obj = bpy.context.object
    for c in obj.users_collection:
        c.objects.unlink(obj)
    collection.objects.link(obj)
    obj.name = name
    return obj


sauna = room("Sauna", (0, 12, 0))
shop = room("Shop", (12, 0, 0))
environment = bpy.data.collections.new("Studio | render only")
scene.collection.children.link(environment)

bench = cube(sauna, "Bench", (3, 15, 0.5))
detail = bench.modifiers.new("detail", "SUBSURF")
detail.levels = 4
blocker = cube(sauna, "Light cutter", (3, 15, 4))
blocker.visible_camera = False
shelf = cube(shop, "Shelf", (14, 2, 1))
ground = cube(environment, "Ground", (0, 0, -1), 100)

adopt(scene, {"Shop": {"id": "vintage", "label": "빈티지 숍"}})
rooms = tagged(scene, "roomId")
assert set(rooms) == {"sauna", "vintage"}, rooms
assert rooms["vintage"]["label"] == "빈티지 숍"
assert bench.parent is rooms["sauna"] and shelf.parent is rooms["vintage"]
assert ground.parent is None, "환경 오브젝트는 방에 들어가지 않는다"
assert (bench.matrix_world.translation - Vector((3, 15, 0.5))).length < 1e-5
adopt(scene)
assert set(tagged(scene, "roomId")) == {"sauna", "vintage"}, "다시 열어도 ID가 같다"
catalog = inventory(scene)
assert "view" not in catalog

# Only the disposable bake scene is lightened. The worker saves downloads
# before prepare_surfaces runs.
import lighten

lighten.ROOM_TRIANGLES = 2000
receivers = prepare_surfaces(scene)
assert blocker not in receivers, "카메라에 안 보이는 판은 굽기 대상이 아니다"
triangles = sum(
    len(p.vertices) - 2
    for o in rooms["sauna"].children_recursive
    if o.type == "MESH" and o.visible_camera
    for p in o.data.polygons
)
assert triangles <= 2000, triangles
drop_unseen(scene)
assert "Light cutter" not in bpy.data.objects
face_away(scene, (0.5, 0.7, 0.5))
print("adopt ok")
