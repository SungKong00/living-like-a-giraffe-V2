"""Retarget Kimodo SOMA clips to the clay rig and export a motion-only GLB.

Usage: python scripts/export-clay-motions.py WARDROBE.glb SOMA_DIR OUTPUT.glb
"""

import json
import struct
import sys
from pathlib import Path

import numpy as np
from generate_clay_motions import REFERENCE, SEQUENCES, aim, bend_at, turn
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import ConvexHull
from scipy.spatial.transform import Rotation

I = np.eye(3)
ZERO = np.zeros(3)
LABELS = {
    "wait": "두리번거리며 기다리기",
    "peek": "옆으로 빼꼼 내다보기",
    "dance": "두 박자 제자리 춤",
    "guide": "이쪽으로 안내하기",
    "listen": "듣다가 끄덕이기",
    "warmup": "출발 전 준비운동",
    "outfit": "옷 핏 자랑하기",
    "kimjang": "배추 버무리기",
    "lookout": "발끝 들고 멀리 보기",
    "welcome": "목례하고 자리 권하기",
}
BENCH = ["벤치에 앉기", "벤치에 앉아 쉬기", "벤치에서 일어나기"]


def glb_chunks(path):
    blob = path.read_bytes()
    json_length = struct.unpack_from("<I", blob, 12)[0]
    return json.loads(blob[20 : 20 + json_length]), blob[28 + json_length :]


def blend(a, b, amount):
    offset = Rotation.from_matrix(a.T @ b).as_rotvec() * amount
    return a @ Rotation.from_rotvec(offset).as_matrix()


def rig_data(doc, binary):
    nodes = doc["nodes"]
    members = set(doc["skins"][0]["joints"])
    root = next(i for i in members if nodes[i]["name"] == "ClayGiraffe.Root")

    def descendants(i):
        yield i
        for child in nodes[i].get("children", []):
            if child in members:
                yield from descendants(child)

    joints = list(descendants(root))
    if set(joints) != members:
        raise ValueError("The clay rig must have one skeleton root.")
    rig, bases, origins, parents = [], {}, {}, {}
    order = {old: i for i, old in enumerate(joints)}
    for j in joints:
        node = {
            k: v
            for k, v in nodes[j].items()
            if k in ["name", "translation", "rotation", "scale"]
        }
        assert node["name"].startswith("ClayGiraffe.")
        name = node["name"].removeprefix("ClayGiraffe.")
        parent = parents.get(name)
        local = Rotation.from_quat(node.get("rotation", [0, 0, 0, 1])).as_matrix()
        bases[name] = bases[parent] @ local if parent else local
        xyz = node.get("translation", ZERO)
        origins[name] = (
            origins[parent] + bases[parent] @ xyz if parent else np.asarray(xyz)
        )
        children = [c for c in nodes[j].get("children", []) if c in order]
        if children:
            node["children"] = [order[c] for c in children]
        for c in children:
            parents[nodes[c]["name"].removeprefix("ClayGiraffe.")] = name
        rig.append(node)

    def vertices(label):
        node = next(n for n in nodes if n["name"] == label)
        primitive = doc["meshes"][node["mesh"]]["primitives"][0]
        acc = doc["accessors"][primitive["attributes"]["POSITION"]]
        view = doc["bufferViews"][acc["bufferView"]]
        return np.ndarray(
            (acc["count"], 3),
            dtype="<f4",
            buffer=binary,
            offset=view.get("byteOffset", 0) + acc.get("byteOffset", 0),
            strides=(view.get("byteStride", 12), 4),
        ).copy()

    return rig, bases, origins, parents, {s: vertices("발굽." + s) for s in ["L", "R"]}


def read_controls(name, size):
    keys = SEQUENCES[name]

    def sample(field, default):
        return PchipInterpolator(
            [t for t, p in keys], [p.get(field, default) for t, p in keys], axis=0
        )(np.arange(size))

    return {
        **{"step" + s: sample("step" + s, ZERO) for s in "LR"},
        **{"heel" + s: sample("heel" + s, 0) for s in "LR"},
        "sink": sample("sink", 0),
    }


def calibrated_curves(name, observed, reference):
    p = gaussian_filter1d(
        observed["posed_joints"].astype(float), 1.0, axis=0, mode="nearest"
    )
    raw = observed["global_rot_mats"] @ reference["global_rot_mats"][0].transpose(
        0, 2, 1
    )
    n = len(p)
    # Filter relative rotation vectors rather than averaging quaternion components.
    rv = Rotation.from_matrix(raw.reshape(-1, 3, 3)).as_rotvec().reshape(n, 77, 3)
    rv = gaussian_filter1d(rv, 1.15, axis=0, mode="nearest")
    angles = Rotation.from_rotvec(rv.reshape(-1, 3)).as_matrix().reshape(n, 77, 3, 3)
    shift = p[:, 0] - reference["posed_joints"][0, 0]
    # Kimodo normalizes the starting horizontal origin. Keep authored world offsets only.
    shift[:, [0, 2]] -= shift[0, [0, 2]]
    if name not in ("kimjang", "dance"):
        shift -= np.linspace(0, 1, n)[:, None] * (shift[-1] - shift[0])
    return p, angles, shift


def kimjang_arm(
    human, arm, sign, shoulder, low_hand, upper_rest, fore_rest, upper_pose, fore_pose
):
    hand = human[arm + 3] - human[arm + 1]
    upper = human[arm + 2] - human[arm + 1]
    # The left hand folds the near portion while the right presses farther into the basin.
    # Anchor each glove's downstroke to the filling without flattening its recovery arc.
    reach = np.array(
        [
            sign * 0.125 + 0.48 * (hand[0] - (0.08 if sign > 0 else -0.03)),
            1.08 + 0.75 * (hand[1] - low_hand),
            (0.76 if sign > 0 else 0.79) + 0.65 * (hand[2] - 0.35),
        ]
    )
    line = reach - shoulder
    # Carry the source elbow's bending plane to the new reach, then turn it just
    # enough for each thick mitten to enter on the inside of the rolled rim.
    pole = aim(hand, line) @ upper
    clearance = Rotation.from_rotvec(
        -sign * np.deg2rad(30) * line / np.linalg.norm(line)
    )
    elbow = bend_at(
        shoulder,
        reach,
        np.linalg.norm(upper_rest),
        np.linalg.norm(fore_rest),
        clearance.apply(pole),
    )
    # Swing from Kimodo's orientation to preserve the axial twist of the sleeve and mitten.
    return (
        aim(upper_pose @ upper_rest, elbow - shoulder) @ upper_pose,
        aim(fore_pose @ fore_rest, reach - elbow) @ fore_pose,
    )


def retarget(name, observed, reference, bases, origins, parents, hooves):
    p, angles, shifts = calibrated_curves(name, observed, reference)
    controls = read_controls(name, len(p))
    tracks = {joint: [] for joint in bases if joint != "Root"}
    translations = []
    centers, world = {}, {}
    if name == "kimjang":
        low_hand = {
            arm: np.percentile(p[:, arm + 3, 1] - p[:, arm + 1, 1], 5)
            for arm in (11, 39)
        }

    def set_joint(joint, delta):
        parent = parents[joint]
        centers[joint] = centers[parent] + world[parent] @ (
            origins[joint] - origins[parent]
        )
        world[joint] = delta

    for t, (human, rot, shift) in enumerate(zip(p, angles, shifts)):
        world["Root"] = I
        centers["Root"] = ZERO
        offset = shift * np.array([1.17, 1.16, 1.10])
        # Sit deep enough to transfer weight to the 45 cm lower tier.
        seated = np.clip(controls["sink"][t] / 0.40, 0, 1) if name == "bench" else 0
        offset += np.array([0, -0.114, -0.096]) * seated
        # Leave a little knee travel at full height, and rise around the hoof toe.
        offset[1] -= 0.020
        if name == "lookout":
            offset[1] = min(offset[1], 0.002 + 0.0011 * controls["heelL"][t])

        set_joint("Hips", blend(I, rot[0], 0.85))
        centers["Hips"] += offset
        targets = {}
        for side in ("L", "R"):
            foot = "Foot." + side
            move = controls["step" + side][t].copy()
            heel = controls["heel" + side][t]
            roll = turn(heel, 0, 0)
            sole = hooves[side] - origins[foot]
            contact = sole[(sole @ roll[1]).argmin()]
            rotated = roll @ contact
            move[2] += contact[2] - rotated[2]
            move[1] = (
                -origins[foot][1]
                - rotated[1]
                + max(0, move[1] - 0.06 * heel / 21) * 1.1
            )
            goal = origins[foot] + move
            targets[side] = (goal, roll)
            thigh, shin = "Thigh." + side, "Shin." + side
            socket = world["Hips"] @ (origins[thigh] - origins["Hips"])
            leg = (
                np.linalg.norm(origins[shin] - origins[thigh])
                + np.linalg.norm(origins[foot] - origins[shin])
                - 0.0008
            )
            flat = (centers["Hips"] + socket - goal)[[0, 2]]
            ceiling = goal[1] - socket[1] + np.sqrt(max(0, leg * leg - flat @ flat))
            centers["Hips"][1] = min(centers["Hips"][1], ceiling)
        for joint, joint_id in [("Spine", 2), ("Chest", 3)]:
            set_joint(joint, rot[joint_id])
        # Spread human head motion over the four neck joints, carrying some lag up the neck.
        for level, weight in enumerate([0.12, 0.27, 0.45, 0.67, 0.94]):
            j = "Head" if level == 4 else "Neck." + str(level + 1)
            delayed = angles[max(0, t - (level // 2)), 6]
            set_joint(j, blend(world["Chest"], delayed, weight))
        for side, arm in [("L", 11), ("R", 39)]:
            sign = 1 if side == "L" else -1
            thigh, shin, foot = [j + "." + side for j in ["Thigh", "Shin", "Foot"]]
            set_joint(thigh, I)
            goal, roll = targets[side]
            start = centers[thigh]
            a, b = origins[shin] - origins[thigh], origins[foot] - origins[shin]
            knee = bend_at(
                start,
                goal,
                np.linalg.norm(a),
                np.linalg.norm(b),
                np.array([sign * 0.09, 0, 1.0]),
            )
            set_joint(thigh, aim(a, knee - start))
            set_joint(shin, aim(b, goal - knee))
            set_joint(foot, roll)
            clav, upper, lower = [
                j + "." + side for j in ["Clavicle", "Arm", "Forearm"]
            ]
            set_joint(clav, blend(world["Chest"], rot[arm], 0.57))
            set_joint(upper, rot[arm + 1])
            set_joint(lower, rot[arm + 2])
            if name in ("kimjang", "bench"):
                # Solve from the actual shoulder to the distal glove/palm, respecting forearm length.
                shoulder = centers[upper]
                upper_rest = origins[lower] - origins[upper]
                # Distal centres measured on the rigid hoof and the longer rubber mitten.
                tip_rest = (
                    [sign * 0.522, 0.999, 0.051]
                    if name == "kimjang"
                    else [sign * 0.400, 1.026, 0.051]
                )
                fore_rest = np.asarray(tip_rest) - origins[lower]
                if name == "kimjang":
                    u, f = kimjang_arm(
                        human,
                        arm,
                        sign,
                        shoulder,
                        low_hand[arm],
                        upper_rest,
                        fore_rest,
                        world[upper],
                        world[lower],
                    )
                    set_joint(upper, u)
                    set_joint(lower, f)
                else:
                    reach = centers[shin] + np.array([sign * 0.012, 0.133, -0.012])
                    pole = np.array([sign * 0.61, -0.65, -0.48])
                    weight = seated**1.7
                    elbow = bend_at(
                        shoulder,
                        reach,
                        np.linalg.norm(upper_rest),
                        np.linalg.norm(fore_rest),
                        pole,
                    )
                    set_joint(
                        upper,
                        blend(world[upper], aim(upper_rest, elbow - shoulder), weight),
                    )
                    set_joint(
                        lower,
                        blend(world[lower], aim(fore_rest, reach - elbow), weight),
                    )
        # Follow the hips with a small delayed swing. In a seated pose the tail drapes beside the seat.
        inertia = np.clip((shifts[max(0, t - 4), 0] - shift[0]) * 115, -9, 9)
        set_joint(
            "Tail.01",
            world["Hips"] @ turn(52 * seated, 58 * seated, inertia - 4 * seated),
        )
        set_joint(
            "Tail.02", world["Tail.01"] @ turn(14 * seated, -12 * seated, inertia * 0.6)
        )
        for j, track in tracks.items():
            parent = parents[j]
            track.append(
                Rotation.from_matrix(
                    (world[parent] @ bases[parent]).T @ world[j] @ bases[j]
                ).as_quat()
            )
        translations.append(centers["Hips"])
    return {
        **{(k, "rotation"): np.array(v) for k, v in tracks.items()},
        ("Hips", "translation"): np.array(translations),
    }


def seal(tracks, first, last):
    # A common anchor at both ends and a short eased landing avoid a pop on repetition.
    for (joint, kind), arr in tracks.items():
        a, b = arr[first].copy(), arr[last].copy()
        if kind == "rotation" and a @ b < 0:
            b = -b
        anchor = (a + b) * 0.5
        if kind == "rotation":
            anchor /= np.linalg.norm(anchor)
        for start, direction in [(first, 1), (last, -1)]:
            for i in range(7):
                j = start + i * direction
                u = i / 7
                w = 1 - u * u * (3 - 2 * u)
                target = (
                    -anchor if kind == "rotation" and arr[j] @ anchor < 0 else anchor
                )
                arr[j] = (1 - w) * arr[j] + w * target
                if kind == "rotation":
                    arr[j] /= np.linalg.norm(arr[j])


def settle_on_floor(tracks, bases, origins, hooves):
    """Keep one real hoof on the floor even during quaternion crossfades."""
    hip = tracks[("Hips", "translation")]
    floor = np.full(len(hip), np.inf)
    for side in ("L", "R"):
        place = hip.copy()
        rotation = Rotation.from_quat(tracks[("Hips", "rotation")]).as_matrix()
        parent = "Hips"
        for joint in ["Thigh." + side, "Shin." + side, "Foot." + side]:
            local_offset = bases[parent].T @ (origins[joint] - origins[parent])
            place += rotation @ local_offset
            rotation = (
                rotation @ Rotation.from_quat(tracks[(joint, "rotation")]).as_matrix()
            )
            parent = joint
        local_sole = (hooves[side] - origins[parent]) @ bases[parent]
        local_sole = local_sole[ConvexHull(local_sole).vertices]
        bottom = place[:, 1] + (rotation[:, 1, :] @ local_sole.T).min(axis=1)
        floor = np.minimum(floor, bottom)
    hip[:, 1] -= floor


def audition(clips):
    """Join the clips for a single studio preview, including its loop boundary."""
    segments = {key: [] for key in clips[0][1]}
    for i, (_, tracks, first, last) in enumerate(clips):
        _, next_tracks, start, _ = clips[(i + 1) % len(clips)]
        # The three sections of the continuous bench take already meet exactly.
        shared = tracks is next_tracks
        for key, pieces in segments.items():
            poses = tracks[key][first : last + 1]
            pieces.append(poses[:-1] if shared else poses)
            if shared:
                continue
            a, b = poses[-1], next_tracks[key][start]
            if key[1] == "rotation" and a @ b < 0:
                b = -b
            u = np.arange(1, 13)[:, None] / 13
            w = u * u * (3 - 2 * u)
            bridge = (1 - w) * a + w * b
            if key[1] == "rotation":
                bridge /= np.linalg.norm(bridge, axis=1, keepdims=True)
            pieces.append(bridge)
    tracks = {k: np.concatenate(v + [v[0][:1]]) for k, v in segments.items()}
    return ("전체 동작 이어보기", tracks, 0, len(next(iter(tracks.values()))) - 1)


def pack(nodes, clips, output):
    scene = {
        "name": "리라지 기린 동작",
        "nodes": [0],
        "extras": {"characterAsset": "motion"},
    }
    doc = {
        "asset": {"version": "2.0", "generator": "Riragi / Kimodo-SOMA-RP-v1.2"},
        "scene": 0,
        "scenes": [scene],
        "nodes": nodes,
        "animations": [],
        "bufferViews": [],
        "accessors": [],
    }
    blob = bytearray()
    by_name = {n["name"].split(".", 1)[1]: i for i, n in enumerate(nodes)}

    def accessor(values, kind):
        a = np.asarray(values, dtype="<f4")
        assert np.isfinite(a).all()
        doc["bufferViews"].append(
            {"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes}
        )
        blob.extend(a.tobytes())
        record = {
            "bufferView": len(doc["bufferViews"]) - 1,
            "componentType": 5126,
            "count": len(a),
            "type": kind,
        }
        if kind == "SCALAR":
            record.update(min=[float(a.min())], max=[float(a.max())])
        doc["accessors"].append(record)
        return len(doc["accessors"]) - 1

    for label, tracks, lo, hi in clips:
        timer = accessor(np.arange(hi - lo + 1) / 30, "SCALAR")
        samplers, channels = [], []
        for (name, prop), track in tracks.items():
            data = track[lo : hi + 1].copy()
            if prop == "rotation":
                for i in range(1, len(data)):
                    if data[i] @ data[i - 1] < 0:
                        data[i] *= -1
            buf = accessor(data, "VEC4" if prop == "rotation" else "VEC3")
            channels.append(
                {
                    "sampler": len(samplers),
                    "target": {"node": by_name[name], "path": prop},
                }
            )
            samplers.append({"input": timer, "output": buf, "interpolation": "LINEAR"})
        doc["animations"].append(
            {"name": label, "samplers": samplers, "channels": channels}
        )
    doc["buffers"] = [{"byteLength": len(blob)}]
    header = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    output.write_bytes(
        struct.pack("<4sII", b"glTF", 2, 28 + len(header) + len(blob))
        + struct.pack("<I4s", len(header), b"JSON")
        + header
        + struct.pack("<I4s", len(blob), b"BIN\0")
        + blob
    )


def main():
    source, folder, output = map(Path, sys.argv[1:4])
    nodes, bases, origins, parents, hooves = rig_data(*glb_chunks(source))
    reference = np.load(REFERENCE)
    clips = []
    for name in sys.argv[4:] or SEQUENCES:
        motion = np.load(folder / (name + ".npz"))
        tracks = retarget(name, motion, reference, bases, origins, parents, hooves)
        end = len(motion["posed_joints"]) - 1
        seal(tracks, 0, end)
        if name == "bench":
            seal(tracks, 60, 120)
            clips.extend(
                (label, tracks, a, b)
                for label, (a, b) in zip(BENCH, [(0, 60), (60, 120), (120, end)])
            )
        else:
            clips.append((LABELS[name], tracks, 0, end))
    if len(clips) == len(LABELS) + len(BENCH):
        clips.append(audition(clips))
    for tracks in {id(tracks): tracks for _, tracks, _, _ in clips}.values():
        settle_on_floor(tracks, bases, origins, hooves)
    pack(nodes, clips, output)
    print(output, [c[0] for c in clips])


if __name__ == "__main__":
    main()
