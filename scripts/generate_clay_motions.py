"""Generate the place and gesture library with a local Kimodo SOMA-RP checkpoint.

Usage: python scripts/generate_clay_motions.py KIMODO_CHECKOUT CHECKPOINT_PARENT OUTPUT
The first pose of the existing SOMA greeting supplies a relaxed human stance.
Controls are sparse posed keyframes in Y-up, +Z-forward metres and degrees.
"""

import os
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = ROOT / "assets-source/characters/riragi-clay/first-sheet/kimodo-greeting-soma.npz"
IDENTITY = np.eye(3)


def turn(x=0, y=0, z=0):
    return Rotation.from_euler("xyz", [x, y, z], degrees=True).as_matrix()


def aim(source, dest):
    a = source / np.linalg.norm(source)
    b = dest / np.linalg.norm(dest)
    v = np.cross(a, b)
    mag = np.linalg.norm(v)
    if mag < 1e-8:
        return IDENTITY
    return Rotation.from_rotvec(v * (np.arctan2(mag, a @ b) / mag)).as_matrix()


def bend_at(start, end, length_a, length_b, pole):
    line = end - start
    direction = line / np.linalg.norm(line)
    distance = np.clip(np.linalg.norm(line), abs(length_a - length_b) + 1e-5, length_a + length_b - 1e-5)
    pole = pole - direction * (pole @ direction)
    along = (length_a**2 - length_b**2 + distance**2) / (2 * distance)
    return (
        start + along * direction + np.sqrt(max(0, length_a**2 - along**2)) * pole / np.linalg.norm(pole)
    )


def key(**pose):
    return pose


# arm angles are (forward, outward, elbow flexion). Neck angles are (nod, turn, side lean).
rest = {}
wait_left = key(x=0.033, chest=(0, 8, 2), look=(1, 27, -2))
wait_right = key(x=-0.028, chest=(0, -6, -2), look=(-2, -21, 2))
peek_lean = key(x=0.073, sink=0.058, chest=(5, 12, -16), look=(-4, 18, -11), L=(2, 7, 8), R=(3, 0, 22))
dance_l = key(
    x=0.075,
    sink=0.080,
    hips=(0, 8, -4),
    chest=(4, -13, 9),
    look=(-4, -5, -6),
    L=(19, 18, 50),
    R=(-12, 12, 36),
)
dance_r = key(
    x=-0.075,
    sink=0.080,
    hips=(0, -8, 4),
    chest=(4, 13, -9),
    look=(-4, 5, 6),
    L=(-12, 12, 36),
    R=(19, 18, 50),
)
dance_up = key(sink=0.022, chest=(-4, 0, 0), look=(6, 0, 0), L=(3, 16, 44), R=(3, 16, 44))
aside = key(
    x=0.073,
    sink=0.033,
    stepL=(0.105, 0, 0),
    hips=(0, 12, 0),
    chest=(1, 17, -3),
    look=(1, 18, 0),
    L=(27, 48, 19),
    R=(6, 0, 11),
)
nod = key(look=(22, -4, 0), chest=(5, 0, 0), R=(2, 0, 9))
sit = key(sink=0.40, z=-0.29, chest=(9, 0, 0), look=(4, 0, 0), L=(34, 8, 28), R=(34, 8, 28))
approach_seat = key(sink=0.19, z=-0.13, chest=(25, 0, 0), look=(-8, 0, 0), L=(32, 11, 17), R=(32, 11, 17))
stretch_l = key(
    x=0.036,
    sink=0.065,
    L=(25, 7, 48),
    R=(-8, 9, 43),
    stepR=(0, 0.066, -0.020),
    heelR=18,
    chest=(10, -9, 3),
    look=(-6, 8, 0),
)
stretch_r = key(
    x=-0.036,
    sink=0.065,
    R=(25, 7, 48),
    L=(-8, 9, 43),
    stepL=(0, 0.066, -0.020),
    heelL=18,
    chest=(10, 9, -3),
    look=(-6, -8, 0),
)
model_pose = key(
    x=0.028,
    z=-0.065,
    stepL=(0.03, 0, -0.13),
    hips=(0, 23, 0),
    chest=(-2, 13, -6),
    look=(-2, -28, 4),
    L=(-8, 16, 16),
    R=(4, 10, 26),
)
mix_base = key(sink=0.10, z=0.025, chest=(29, -5, 0), look=(14, 4, 0), L=(39, 13, 38), R=(45, 13, 36))
mix_out = dict(mix_base, R=(56, 23, 37), chest=(27, -12, -3), look=(12, 10, 0))
mix_in = dict(mix_base, R=(49, -20, 23), chest=(33, 10, 3), look=(15, -7, 0))
toes = key(
    rise=0.059,
    stepL=(0, 0.060, 0),
    stepR=(0, 0.060, 0),
    heelL=21,
    heelR=21,
    chest=(-3, 6, 0),
    look=(-11, 19, 0),
    L=(-4, 10, 6),
    R=(1, 8, 8),
)
bow = key(sink=0.033, chest=(18, 0, 0), look=(9, 0, 0), L=(9, 0, 13), R=(9, 0, 13))
offer = key(
    hips=(0, -17, 0),
    chest=(10, -20, 1),
    look=(6, -8, 0),
    R=(40, 37, 23),
    L=(12, 2, 18),
    x=-0.040,
    sink=0.04,
)

# The seated section is one generation so sitting, resting and standing share exact boundary poses.
SEQUENCES = {
    "wait": [
        (0, rest),
        (18, rest),
        (43, wait_left),
        (61, wait_left),
        (88, wait_right),
        (100, wait_right),
        (133, rest),
        (141, rest),
    ],
    "peek": [
        (0, rest),
        (14, key(sink=0.04, chest=(3, -4, 5), look=(0, 8, 0))),
        (37, peek_lean),
        (55, dict(peek_lean, look=(3, 23, -8))),
        (64, peek_lean),
        (89, rest),
        (94, rest),
    ],
    "dance": [
        (0, dance_up),
        (12, dance_l),
        (23, dance_up),
        (34, dance_r),
        (45, dance_up),
        (56, dance_l),
        (67, dance_up),
        (78, dance_r),
        (89, dance_up),
    ],
    "guide": [
        (0, rest),
        (13, key(x=-0.025, look=(0, 10, 0))),
        (25, dict(aside, stepL=(0.078, 0.043, 0), L=(15, 22, 26))),
        (43, aside),
        (63, dict(aside, look=(0, -21, 0))),
        (76, aside),
        (89, dict(aside, stepL=(0.068, 0.039, 0), L=(9, 18, 13))),
        (106, rest),
    ],
    "listen": [
        (0, rest),
        (18, key(look=(-3, -6, 4))),
        (31, key(look=(13, -6, 2))),
        (43, key(look=(-4, -5, 1))),
        (58, nod),
        (70, dict(nod, look=(19, -4, 0))),
        (89, rest),
        (94, rest),
    ],
    "bench": [
        (0, rest),
        (15, key(look=(8, 10, 0))),
        (29, approach_seat),
        (52, sit),
        (60, sit),
        (77, dict(sit, chest=(14, 0, -2), look=(10, 8, 3))),
        (95, dict(sit, chest=(10, 0, 0), look=(2, -6, 1))),
        (116, sit),
        (120, sit),
        (136, dict(sit, z=-0.20, chest=(28, 0, 0), L=(36, 10, 18), R=(36, 10, 18))),
        (150, approach_seat),
        (176, rest),
        (180, rest),
    ],
    "warmup": [
        (0, rest),
        (13, stretch_l),
        (23, key(sink=0.035, L=(8, 8, 41), R=(8, 8, 41))),
        (34, stretch_r),
        (45, rest),
        (56, stretch_l),
        (67, rest),
        (78, stretch_r),
        (95, key(chest=(12, 0, 0), look=(-8, 14, 0), L=(10, 5, 28), R=(15, 6, 29))),
        (108, rest),
    ],
    "outfit": [
        (0, rest),
        (15, key(x=-0.036, look=(0, -7, 0))),
        (29, dict(model_pose, stepL=(0.02, 0.05, -0.08))),
        (50, model_pose),
        (70, dict(model_pose, chest=(-3, 19, -9), look=(0, -38, 6))),
        (84, model_pose),
        (98, dict(model_pose, stepL=(0.01, 0.045, -0.065), hips=(0, 12, 0))),
        (118, rest),
    ],
    "kimjang": [
        (0, mix_base),
        (17, mix_out),
        (32, mix_in),
        (48, mix_out),
        (64, mix_in),
        (81, dict(mix_base, look=(-21, 14, 0), chest=(21, -4, 0))),
        (96, dict(mix_base, look=(-19, 14, 0))),
        (116, mix_base),
    ],
    "lookout": [
        (0, rest),
        (15, key(sink=0.038, look=(-4, -6, 0))),
        (36, toes),
        (53, dict(toes, look=(-8, -18, 1))),
        (66, dict(toes, look=(-8, -16, 1))),
        (86, rest),
        (93, rest),
    ],
    "welcome": [
        (0, rest),
        (19, bow),
        (32, key(look=(-2, -8, 0))),
        (55, offer),
        (73, dict(offer, look=(0, 27, 1))),
        (88, offer),
        (116, rest),
    ],
}


def human_pose(config, p0, r0, parents):
    pos, rot, delta = p0.copy(), r0.copy(), np.tile(IDENTITY, (len(p0), 1, 1))

    def angles(name):
        return np.array(config.get(name, (0, 0, 0)))

    local = {0: turn(*angles("hips"))}
    for j, w in [(1, 0.28), (2, 0.34), (3, 0.38)]:
        local[j] = turn(*(angles("chest") * w))
    for j, w in [(4, 0.27), (5, 0.28), (6, 0.45)]:
        local[j] = turn(*(angles("look") * w))
    for side, start, sign in [("L", 11, 1), ("R", 39, -1)]:
        forward, outward, elbow = config.get(side, (0, 0, 0))
        local[start] = turn(-forward * 0.09, 0, sign * outward * 0.14)
        local[start + 1] = turn(-forward, 0, sign * outward)
        local[start + 2] = turn(-elbow, 0, 0)
    pos[0] += [config.get("x", 0), config.get("rise", 0) - config.get("sink", 0), config.get("z", 0)]
    for j, parent in enumerate(parents):
        if j:
            pos[j] = pos[parent] + delta[parent] @ (p0[j] - p0[parent])
        parent_delta = delta[parent] if j else IDENTITY
        delta[j] = parent_delta @ local.get(j, IDENTITY)
        for side, hip in [("L", 67), ("R", 72)]:
            if j not in (hip, hip + 1, hip + 2):
                continue
            ankle = p0[hip + 2] + config.get("step" + side, np.zeros(3))
            if j == hip:
                knee = bend_at(
                    pos[j],
                    ankle,
                    np.linalg.norm(p0[j + 1] - p0[j]),
                    np.linalg.norm(p0[j + 2] - p0[j + 1]),
                    np.array([0.06 if side == "L" else -0.06, 0, 1.0]),
                )
                delta[j] = aim(p0[j + 1] - p0[j], knee - pos[j])
            elif j == hip + 1:
                delta[j] = aim(p0[j + 1] - p0[j], ankle - pos[j])
            else:
                delta[j] = turn(config.get("heel" + side, 0), 0, 0)
        rot[j] = delta[j] @ r0[j]
    return pos, rot


def main():
    checkout, checkpoints, output = (Path(p).resolve() for p in sys.argv[1:4])
    sys.path.insert(0, str(checkout))
    os.environ.update(CHECKPOINT_DIR=str(checkpoints), HF_HUB_OFFLINE="1")
    import torch
    from kimodo import load_model
    from kimodo.constraints import FullBodyConstraintSet
    from kimodo.skeleton import SOMASkeleton77

    class PoseOnly(torch.nn.Module):
        def forward(self, prompts):
            assert all(not text for text in prompts)
            return torch.zeros(len(prompts), 1, 4096), [0] * len(prompts)

    torch.set_num_threads(6)
    model = load_model("Kimodo-SOMA-RP-v1.2", device="cpu", text_encoder=PoseOnly())
    source_rig = SOMASkeleton77()
    parents = source_rig.joint_parents.tolist()
    model_joints = [source_rig.bone_index[n] for n in model.skeleton.bone_order_names]
    base = np.load(REFERENCE)
    output.mkdir(exist_ok=True, parents=True)
    for index, (name, keys) in enumerate(SEQUENCES.items()):
        if sys.argv[4:] and name not in sys.argv[4:]:
            continue
        torch.manual_seed(5140 + index)
        frames = torch.tensor([t for t, _ in keys])
        positions, orientations = zip(
            *(
                human_pose(pose, base["posed_joints"][0], base["global_rot_mats"][0], parents)
                for _, pose in keys
            )
        )
        control = FullBodyConstraintSet(
            model.skeleton,
            frames,
            torch.tensor(np.stack(positions)[:, model_joints]),
            torch.tensor(np.stack(orientations)[:, model_joints]),
        )
        assert control.global_joints_positions.shape[1] == model.skeleton.nbjoints
        with torch.inference_mode():
            motion = model(
                [""],
                keys[-1][0] + 1,
                constraint_lst=[control],
                num_denoising_steps=35,
                num_samples=1,
                post_processing=False,
                return_numpy=True,
            )
        np.savez_compressed(
            output / (name + ".npz"),
            control_frames=frames.numpy(),
            control_positions=np.stack(positions),
            control_rotations=np.stack(orientations),
            **{k: motion[k][0] for k in ["posed_joints", "global_rot_mats", "foot_contacts"]},
        )
        print("GENERATED", name, keys[-1][0] + 1, flush=True)


if __name__ == "__main__":
    main()
