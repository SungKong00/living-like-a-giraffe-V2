"""Sample an authored position F-curve using native Blender Bézier handles.

Usage: .venv/bin/python scripts/blender-motion-spacing.py input.json output.json
Input knots are [frame, position, signed units/second] with frames increasing.
The handles preserve the requested velocity at every knot. Only the requested
range is sampled, leaving clip length, contact events and other tracks to the caller.
"""
import json
import math
from pathlib import Path
import sys

import bpy


def sample(data):
    knots = data["knots"]
    fps = data["fps"]
    if (len(knots) < 2 or not math.isfinite(fps) or fps <= 0 or
            any(not all(map(math.isfinite, row)) or len(row) != 3 for row in knots) or
            any(a[0] >= b[0] for a, b in zip(knots, knots[1:]))):
        raise ValueError("Provide increasing finite [frame, position, velocity] knots and a positive fps")
    action = bpy.data.actions.new("Local pivot spacing")
    # This project's authoring Python is Blender 4.2 LTS.
    fc = action.fcurves.new("location", index=0)
    for frame, pos, _ in knots:
        fc.keyframe_points.insert(frame, pos)
    for i, ((frame, pos, rate), key) in enumerate(zip(knots, fc.keyframe_points, strict=True)):
        a = (frame - knots[max(i - 1, 0)][0]) / 3 or 1
        b = (knots[min(i + 1, len(knots) - 1)][0] - frame) / 3 or 1
        key.interpolation = "BEZIER"
        key.handle_left_type = key.handle_right_type = "FREE"
        key.handle_left = (frame - a, pos - a * rate / fps)
        key.handle_right = (frame + b, pos + b * rate / fps)
    fc.update()
    return [fc.evaluate(f) for f in data["sample"]]


if __name__ == "__main__":
    source, destination = map(Path, sys.argv[-2:])
    destination.write_text(json.dumps(sample(json.loads(source.read_text())), allow_nan=False))
