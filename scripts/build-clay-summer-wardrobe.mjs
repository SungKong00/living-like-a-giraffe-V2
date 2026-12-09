/**
 * Summer clay wardrobe, derived from the active ClayGiraffe's fitted mesh shells.
 * Usage: node scripts/build-clay-summer-wardrobe.mjs <active.glb> <wearables.glb>
 * Node order, inverse bind matrices and the top's established armhole weights
 * are inherited. Shorts are cut at their true hem, not hidden at runtime.
 */
import assert from "node:assert/strict";
import { NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, simplify, weld } from "@gltf-transform/functions";
import validator from "gltf-validator";
import {
  MeshoptDecoder,
  MeshoptEncoder,
  MeshoptSimplifier,
} from "meshoptimizer";
import {
  attachWearables,
  characterFileKind,
} from "../shared/character-import.mjs";
import { modelFacts } from "../shared/character-library.mjs";
import { dressWith } from "../shared/wear-slots.mjs";

const [source, output, qaMerged] = process.argv.slice(2);
if (!source || !output)
  throw Error("Expected active character GLB and output wearable GLB");
await Promise.all([
  MeshoptDecoder.ready,
  MeshoptEncoder.ready,
  MeshoptSimplifier.ready,
]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "meshopt.decoder": MeshoptDecoder,
    "meshopt.encoder": MeshoptEncoder,
  });
const doc = await io.read(source);
const root = doc.getRoot();
const sourceMesh = (id, suffix) => {
  const nodes = root
    .listNodes()
    .filter(
      (n) => n.getExtras().wearable === id && n.getName().includes(suffix),
    );
  assert.equal(
    nodes.length,
    1,
    `Expected one fitting shell: ${id} / ${suffix}`,
  );
  return nodes[0];
};
const tee = sourceMesh("crew-tee", "몸판과 소매");
const neck = sourceMesh("crew-tee", "목 시보리");
const slacks = sourceMesh("slacks", "한 벌");
const palette = [
  {
    id: "clay-ringer-tee",
    label: "체리 링거 반팔",
    category: "top",
    main: "#F2D7AB",
    contrast: "#A23F55",
    detail: "#D77B76",
    kind: "ringer",
  },
  {
    id: "clay-sorbet-tee",
    label: "소르베 배색 반팔",
    category: "top",
    main: "#DA8E65",
    contrast: "#F7D4A2",
    detail: "#B35448",
    kind: "sorbet",
  },
  {
    id: "clay-marina-tee",
    label: "마리나 줄무늬 반팔",
    category: "top",
    main: "#BAC9CB",
    contrast: "#385B71",
    detail: "#FCDEAF",
    kind: "marina",
  },
  {
    id: "clay-camp-shorts",
    label: "캠프 롤업 반바지",
    category: "bottom",
    main: "#637B58",
    contrast: "#A1A26D",
    detail: "#D4C480",
    hem: 0.88,
    ease: 0.039,
    kind: "camp",
  },
  {
    id: "clay-track-shorts",
    label: "코랄 러닝 반바지",
    category: "bottom",
    main: "#B85C57",
    contrast: "#F0CDA0",
    detail: "#A94446",
    hem: 1.01,
    ease: 0.041,
    kind: "track",
  },
  {
    id: "clay-dock-shorts",
    label: "항구 작업 반바지",
    category: "bottom",
    main: "#53717A",
    contrast: "#74909A",
    detail: "#A9C0BA",
    hem: 0.81,
    ease: 0.052,
    kind: "dock",
  },
];
const copyMetadata = (variant, item) => ({
  label: variant.label,
  wearable: variant.id,
  wearCategory: variant.category,
  wearAreas: variant.category === "top" ? "torso" : "legs",
  ...item,
});
const srgb = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const material = (variant, part, label, hex) =>
  doc
    .createMaterial(variant.label + " · " + label)
    .setBaseColorFactor([
      ...hex
        .slice(1)
        .match(/../g)
        .map((component) => srgb(parseInt(component, 16) / 255)),
      1,
    ])
    .setMetallicFactor(0)
    .setRoughnessFactor(0.89)
    .setDoubleSided(true)
    .setExtras({ colorPart: part, colorLabel: label });
const keys = ["POSITION", "NORMAL", "JOINTS_0", "WEIGHTS_0"];
const vtx = (p, i) =>
  Object.fromEntries(keys.map((k) => [k, p.getAttribute(k).getElement(i, [])]));
function interpolate(a, b, t) {
  const r = Object.fromEntries(
    keys.slice(0, 2).map((k) => [k, a[k].map((v, i) => v + (b[k][i] - v) * t)]),
  );
  const weights = new Map();
  [a, b].forEach((v, i) =>
    v.JOINTS_0.forEach((j, k) =>
      weights.set(j, (weights.get(j) || 0) + v.WEIGHTS_0[k] * (i ? t : 1 - t)),
    ),
  );
  const strongest = [...weights.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, 4);
  const sum = strongest.reduce((v, e) => v + e[1], 0);
  while (strongest.length < 4) strongest.push([0, 0]);
  r.JOINTS_0 = strongest.map((e) => e[0]);
  r.WEIGHTS_0 = strongest.map((e) => e[1] / sum);
  const n = Math.hypot(...r.NORMAL);
  if (n) r.NORMAL = r.NORMAL.map((x) => x / n);
  return r;
}
// Polygon/plane clipping preserves boundary triangles and normalized skin
// weights on new vertices. A half-space is a signed-distance function.
function clip(poly, distance) {
  return poly.flatMap((b, i) => {
    const a = poly[(i + poly.length - 1) % poly.length],
      da = distance(a.POSITION),
      db = distance(b.POSITION);
    if (db >= 0) return da < 0 ? [interpolate(a, b, da / (da - db)), b] : [b];
    return da >= 0 ? [interpolate(a, b, da / (da - db))] : [];
  });
}
const height = (y) => (p) => p[1] - y;
const below = (y) => (p) => y - p[1];
const stacked = (low, high) => [height(low), below(high)];
const buffer = root.listBuffers()[0];
function emit(mesh, sourceName, polygons, mat, position = (p) => p) {
  const points = Object.fromEntries(keys.map((k) => [k, []]));
  const append = (v) =>
    keys.forEach((k) =>
      points[k].push(...(k === "POSITION" ? position(v[k]) : v[k])),
    );
  for (const polygon of polygons)
    for (let i = 1; i + 1 < polygon.length; i++) {
      const [a, b, c] = [polygon[0], polygon[i], polygon[i + 1]];
      const [x, y, z] = b.POSITION.map((p, k) => p - a.POSITION[k]),
        [u, v, w] = c.POSITION.map((p, k) => p - a.POSITION[k]);
      if (Math.hypot(y * w - z * v, z * u - x * w, x * v - y * u) > 1e-10) {
        append(a);
        append(b);
        append(c);
      }
    }
  const count = points.POSITION.length / 3;
  if (!count) return;
  const prim = doc.createPrimitive().setMaterial(mat);
  for (const k of keys) {
    const array =
      k === "JOINTS_0"
        ? new Uint16Array(points[k])
        : new Float32Array(points[k]);
    prim.setAttribute(
      k,
      doc
        .createAccessor(sourceName + " " + k)
        .setBuffer(buffer)
        .setType(k === "POSITION" || k === "NORMAL" ? "VEC3" : "VEC4")
        .setArray(array),
    );
  }
  prim.setIndices(
    doc
      .createAccessor(sourceName + " indices")
      .setBuffer(buffer)
      .setType("SCALAR")
      .setArray(Uint32Array.from({ length: count }, (_, i) => i)),
  );
  mesh.addPrimitive(prim);
}
function triangulated(prim) {
  const indices = prim.getIndices().getArray();
  const vertices = Array.from(
    { length: prim.getAttribute("POSITION").getCount() },
    (_, i) => vtx(prim, i),
  );
  const triangles = [];
  for (let i = 0; i < indices.length; i += 3)
    triangles.push([...indices.slice(i, i + 3)].map((k) => vertices[k]));
  return triangles;
}
function piece(node, mesh, title, variant) {
  assert.equal(
    node
      .getMesh()
      .listPrimitives()
      .every((p) => !p.listTargets().length),
    true,
    `${node.getName()} changed: preserve morph targets explicitly before using this builder.`,
  );
  const dst = doc
    .createNode()
    .setMatrix(node.getWorldMatrix())
    .setSkin(node.getSkin())
    .setName(`${variant.label} · ${title}`)
    .setMesh(mesh)
    .setExtras(copyMetadata(variant));
  (root.getDefaultScene() ?? root.listScenes()[0]).addChild(dst);
  outputNodes.add(dst);
}
const affectedFit = (x, y, z, v) => {
  const thighCenter = x > 0 ? 0.15 : -0.15;
  // Widen sides independently so the shorts have ordinary ease around their
  // inner seam. Keep the existing tail cut-out and waistband intact.
  const falloff = Math.min(1, Math.max(0, (1.29 - y) / 0.19));
  const xSpread = Math.abs(x - thighCenter) < 0.054 ? 0.1 : 0.27;
  const d = Math.max(0.065, Math.hypot(x - thighCenter, z));
  const factor = (v.ease + (v.kind === "camp" ? 0.005 : 0)) * falloff;
  return [
    x + ((x - thighCenter) * factor * xSpread) / d,
    y,
    z + ((z * factor) / d) * 0.74,
  ];
};
const outputNodes = new Set();
const counts = {};
for (const variant of palette) {
  const [main, contrast, detail] = [
    material(
      variant,
      "main",
      variant.category === "top" ? "옷감" : "바지 바탕",
      variant.main,
    ),
    material(
      variant,
      "contrast",
      variant.category === "top" ? "배색" : "허리와 밑단",
      variant.contrast,
    ),
    material(
      variant,
      "detail",
      variant.category === "top" ? "포인트" : "장식",
      variant.detail,
    ),
  ];
  if (variant.category === "top") {
    const mesh = doc.createMesh(variant.label);
    const [body, sleeves] = tee.getMesh().listPrimitives().map(triangulated);
    const collar = triangulated(neck.getMesh().listPrimitives()[0]).map((t) =>
      t.map((v) => ({
        ...v,
        POSITION: [
          v.POSITION[0] * 1.035,
          2.035 + (v.POSITION[1] - 2.035) * 1.15,
          v.POSITION[2] * 1.035,
        ],
      })),
    );
    // The fitted raglan cuff is oblique: use its own slope, not a vertical
    // body-axis plane, so the contrast follows the edge around the arm.
    const cuff = (p) => 1.457 - (p[1] - 0.357 * Math.abs(p[0]));
    const aboveCuff = (p) => -cuff(p);
    if (variant.kind === "ringer") {
      emit(
        mesh,
        "ringer main",
        body.concat(sleeves.map((t) => clip(t, aboveCuff))),
        main,
      );
      emit(
        mesh,
        "ringer ribs",
        collar.concat(sleeves.map((t) => clip(t, cuff))),
        contrast,
      );
    } else if (variant.kind === "sorbet") {
      emit(mesh, "sorbet clay", body, main);
      emit(mesh, "sorbet raglan", sleeves, contrast);
      emit(mesh, "sorbet neck", collar, detail);
    } else {
      const stripes = [
        [1.39, 1.442],
        [1.555, 1.607],
        [1.72, 1.772],
      ];
      const gap = [
        [-10, stripes[0][0]],
        ...stripes.slice(0, -1).map((s, i) => [s[1], stripes[i + 1][0]]),
        [stripes.at(-1)[1], 10],
      ];
      const areas = (lines, target) =>
        emit(
          mesh,
          "marina stripe",
          body
            .concat(sleeves)
            .flatMap((t) =>
              lines.map(([lo, hi]) => clip(clip(t, height(lo)), below(hi))),
            ),
          target,
        );
      areas(gap, main);
      areas(stripes, contrast);
      emit(mesh, "marina neck", collar, detail);
    }
    piece(tee, mesh, "몸판 · 소매 · 목", variant);
  } else {
    const mesh = doc.createMesh(variant.label);
    const pants = triangulated(slacks.getMesh().listPrimitives()[0]);
    const hem = (p) =>
      p[1] -
      variant.hem +
      (variant.kind === "track" ? 0.17 * Math.abs(p[0]) : 0);
    const band = variant.kind === "camp" ? 0.056 : 0.033;
    const trim = (p) => hem(p) - band;
    const fit = (p) => {
      const fitted = affectedFit(...p, variant);
      const distance = hem(p);
      if (variant.kind === "camp" && distance < band) {
        const bump = 0.008 * Math.sin((Math.PI * distance) / band);
        const dx = fitted[0] - (fitted[0] > 0 ? 0.15 : -0.15);
        const ray = Math.max(0.06, Math.hypot(dx, fitted[2]));
        fitted[0] += (bump * dx) / ray;
        fitted[2] += (bump * fitted[2]) / ray;
      }
      return fitted;
    };
    const waist = 1.31;
    const clipSeq = (t, ...planes) => planes.reduce(clip, t);
    const other = pants.map((t) => clipSeq(t, trim, below(waist)));
    const edges = pants
      .map((t) => clipSeq(t, hem, (p) => -trim(p)))
      .concat(pants.map((t) => clip(t, height(waist))));
    if (variant.kind === "track") {
      const cut = (p) => Math.abs(p[0]) - 0.24;
      const cut2 = (p) => 0.253 - Math.abs(p[0]);
      // Three disjoint pieces of one skin, no duplicated side stripe.
      emit(
        mesh,
        "track main",
        other.flatMap((t) => [
          clip(t, (p) => -cut(p)),
          clip(t, (p) => -cut2(p)),
        ]),
        main,
        fit,
      );
      emit(
        mesh,
        "track stripe",
        other.map((t) => clipSeq(t, cut, cut2)),
        detail,
        fit,
      );
    } else {
      // The dock-pocket marking is a real material island on the side panel,
      // cut into the base instead of layered as a second opaque shell.
      if (variant.kind === "dock") {
        const xSide = (p) => Math.abs(p[0]) - 0.241;
        const pocket = (t) => clipSeq(t, xSide, height(0.98), below(1.139));
        emit(mesh, "dock pocket", other.map(pocket), detail, fit);
        emit(
          mesh,
          "dock main",
          other.flatMap((t) => [
            clip(t, (p) => -xSide(p)),
            clipSeq(t, xSide, below(0.98)),
            clipSeq(t, xSide, height(1.139)),
          ]),
          main,
          fit,
        );
      } else {
        emit(mesh, "camp main", other, main, fit);
      }
    }
    emit(mesh, "rounded hem and waist panel", edges, contrast, fit);
    piece(slacks, mesh, "허리 · 엉덩이 · 바짓단", variant);
  }
}
// Keep only the shared rig and the six skinned garments. Removing source
// skin is different from adding a runtime coversSkin rule: exposed legs remain.
for (const a of [...root.listAnimations()]) a.dispose();
const joints = new Set(
  [...outputNodes].flatMap((n) => n.getSkin().listJoints()),
);
for (const n of [...root.listNodes()])
  if (n.getMesh() && !outputNodes.has(n)) {
    assert.ok(
      !joints.has(n),
      "A fitting joint cannot also be a removed skin mesh",
    );
    n.dispose();
  }
await doc.transform(
  prune({ keepAttributes: true }),
  weld(),
  simplify({
    simplifier: MeshoptSimplifier,
    ratio: 0.29,
    error: 0.004,
    lockBorder: true,
  }),
);
for (const n of outputNodes) {
  let triangles = 0;
  for (const p of n.getMesh().listPrimitives()) {
    triangles += p.getIndices().getCount() / 3;
    if (p.getAttribute("POSITION").getCount() <= 65536) {
      p.getIndices().setArray(new Uint16Array(p.getIndices().getArray()));
    }
    let weights = p.getAttribute("WEIGHTS_0");
    for (let k = 0; k < weights.getCount(); k++) {
      assert.ok(
        Math.abs(weights.getElement(k, []).reduce((a, b) => a + b, 0) - 1) <
          1e-5,
      );
    }
  }
  counts[n.getExtras().wearable] = {
    triangles,
    primitiveCount: n.getMesh().listPrimitives().length,
  };
}
assert.equal(characterFileKind(doc), "wearable");
assert.deepEqual(
  modelFacts(doc)
    .wearables.map((w) => w.id)
    .sort(),
  palette.map((v) => v.id).sort(),
);
await doc.transform(
  dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MATERIAL] }),
  prune({ keepAttributes: true }),
);
for (const extension of root.listExtensionsUsed())
  if (!extension.listProperties().length) extension.dispose();
const result = await validator.validateBytes(await io.writeBinary(doc));
assert.equal(result.issues.numErrors, 0, JSON.stringify(result.issues));
assert.equal(result.issues.numWarnings, 0, JSON.stringify(result.issues));
await io.write(output, doc);
console.info(JSON.stringify(counts, null, 2));
if (qaMerged) {
  const qa = await io.read(source);
  await attachWearables(qa, await io.read(output));
  const catalog = modelFacts(qa).wearables;
  const equippedIds = new Set(catalog.map((w) => w.id));
  for (const v of palette) {
    assert.ok(equippedIds.has(v.id));
    const isTop = v.category === "top";
    const counterpart = isTop ? "slacks" : "crew-tee";
    const conflict = isTop ? "crew-tee" : "slacks";
    const { wear, removed } = dressWith([counterpart, conflict], v.id, catalog);
    assert.deepEqual(wear, [counterpart, v.id]);
    assert.deepEqual(removed, [conflict]);
  }
  await io.write(qaMerged, qa);
}
