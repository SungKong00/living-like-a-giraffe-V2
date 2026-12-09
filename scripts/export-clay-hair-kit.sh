#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source_dir=assets-source/characters/riragi-clay
pack_dir="$source_dir/clay-hair"
blender_python="${BLENDER_PYTHON:-.venv/bin/python}"
work="$(mktemp -d)"
trap 'rm -r "$work"' EXIT
beards=(handlebar pencil goatee vandyke full)
wigs=(side-part bob curl quiff twin-buns)
mkdir -p "$pack_dir"
"$blender_python" scripts/build-clay-hair-kit.py "$source_dir/concept-suit/clay-accessories.blend" "$pack_dir/clay-hair-kit.blend"
export_group() {
    local name="$1" count="$2"
    shift 2
    # On some macOS bpy wheels teardown segfaults after a successful export;
    # return only after the existing exporter (including its checks) finishes.
    "$blender_python" -c 'import os, runpy, sys; sys.argv=sys.argv[1:]; runpy.run_path(sys.argv[0],run_name="__main__"); sys.stdout.flush(); sys.stderr.flush(); os._exit(0)' \
        scripts/export-clay-wardrobe.py "$pack_dir/clay-hair-kit.blend" "$work/$name.glb" "$@"
    node scripts/rigidify-clay-hair-kit.mjs "$work/$name.glb" "$pack_dir/$name.glb" "$count"
}
export_group clay-hair-kit 10 "${beards[@]/#/clay-beard-}" "${wigs[@]/#/clay-wig-}"
export_group clay-horn-star 1 clay-horn-star
