"""Solve and sample a connected neck chain with Blender's native IK and Copy Rotation.

Usage: .venv/bin/python scripts/blender-upper-motion.py input.json output.json
Input contains chain (ordered neck joints followed by head), rest, and frames.
Rest and each frame's pose map each joint to a 4x4 rigid transform in the same
coordinate system. Each frame adds target (head origin) and gaze (quaternion
w, x, y, z in authoring space). Output is evaluated matrices in the input basis.
Works on a temporary armature; does not open or modify a source project.
"""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector


def matrix(value):
    return Matrix(value)


def build_rig(chain, rest):
    armature = bpy.data.armatures.new("Upper-body authoring rig")
    rig = bpy.data.objects.new("Upper-body authoring rig", armature)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for i, name in enumerate(chain):
        bone = armature.edit_bones.new(name)
        bone.head = rest[name].translation
        bone.tail = (
            rest[chain[i + 1]].translation if i < len(chain) - 1
            else bone.head + Vector((0, 0.18, 0))
        )
        if i:
            bone.parent = armature.edit_bones[chain[i - 1]]
            bone.use_connect = True
    bpy.ops.object.mode_set(mode="OBJECT")
    # The GLB joint basis need not point towards the next joint; Blender's does.
    corrections = {name: rest[name].inverted() @ armature.bones[name].matrix_local
                   for name in chain}
    return rig, corrections


def create_target(name):
    target = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(target)
    target.rotation_mode = "QUATERNION"
    return target


def solve(data):
    chain = data["chain"]
    if len(chain) < 3 or len(set(chain)) != len(chain):
        raise ValueError("Expected a connected neck chain followed by the head")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rig, basis = build_rig(chain, {k: matrix(v) for k, v in data["rest"].items()})
    target, gaze = create_target("Head position"), create_target("Face direction")

    # Position is solved on the neck only. The final head joint rotates without
    # moving its origin. Rig geometry cannot stretch to chase an unreachable goal.
    ck = rig.pose.bones[chain[-2]].constraints.new("IK")
    ck.target = target
    ck.chain_count = len(chain) - 1
    ck.use_tail = True
    ck.use_stretch = False
    ck.iterations = 144
    # Avoid concentrating the response in the last vertebra next to the head.
    for name, stiffness in zip(chain[:-1], data.get("stiffness", [])):
        if not 0 <= stiffness < 1:
            raise ValueError("IK stiffness must be in [0, 1)")
        bone = rig.pose.bones[name]
        bone.ik_stiffness_x = bone.ik_stiffness_z = stiffness
    cr = rig.pose.bones[chain[-1]].constraints.new("COPY_ROTATION")
    cr.target = gaze
    cr.owner_space = "WORLD"
    cr.target_space = "WORLD"
    cr.mix_mode = "REPLACE"

    inv_basis = {name: basis[name].inverted() for name in chain}
    frames = []
    for frame in data["frames"]:
        target.location = frame["target"]
        gaze.rotation_quaternion = (
            Quaternion(frame["gaze"]) @ basis[chain[-1]].to_quaternion()
        )
        provisional = {name: matrix(frame["pose"][name]) @ basis[name] for name in chain}
        for i, name in enumerate(chain):
            bone = rig.pose.bones[name]
            opts = {}
            if i:
                parent = rig.pose.bones[chain[i - 1]]
                opts = dict(parent_matrix=provisional[parent.name],
                            parent_matrix_local=parent.bone.matrix_local)
            bone.matrix_basis = bone.bone.convert_local_to_pose(
                provisional[name], bone.bone.matrix_local, invert=True, **opts
            )
        bpy.context.view_layer.update()
        evaluated = rig.evaluated_get(bpy.context.evaluated_depsgraph_get())
        solved = {n: evaluated.pose.bones[n].matrix @ inv_basis[n] for n in chain}
        frames.append({n: [list(row) for row in value] for n, value in solved.items()})
    return frames


if __name__ == "__main__":
    source, destination = map(Path, sys.argv[-2:])
    destination.write_text(json.dumps(solve(json.loads(source.read_text())), allow_nan=False))
