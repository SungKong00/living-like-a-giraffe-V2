import { recipeKey } from '../shared/character-delivery.mjs'
// All expensive character conversion runs on the editor's computer (local
// server or desktop helper). The catalog continues to own the editable source.
import { NodeIO, Logger } from '@gltf-transform/core'
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
} from '@gltf-transform/extensions'
import {
  joinPrimitives,
  prune,
  simplifyPrimitive,
} from '@gltf-transform/functions'
import {
  MeshoptEncoder,
  MeshoptDecoder,
  MeshoptSimplifier,
} from 'meshoptimizer'
import { wearId } from '../shared/character-import.mjs'
import { lodInfo } from '../shared/character-levels.mjs'

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'meshopt.encoder': MeshoptEncoder,
    'meshopt.decoder': MeshoptDecoder,
  })
  .setLogger(new Logger(Logger.Verbosity.ERROR))
const levels = [
  { level: 1, ratio: 0.22, error: 0.01 },
  { level: 2, ratio: 0.06, error: 0.035 },
]

function reducedMesh(doc, mesh, policy) {
  const reduced = doc
    .createMesh()
    .setExtras(mesh.getExtras())
    .setWeights(mesh.getWeights())
  for (const part of mesh.listPrimitives()) {
    const copy = part.clone()
    // compactPrimitive rewrites the target's attributes. Give each level
    // its own target objects, keeping the full-detail fit keys untouched.
    for (const target of copy.listTargets()) copy.swap(target, target.clone())
    if (copy.getMode() === 4 && (copy.getIndices()?.getCount() ?? 0) >= 240)
      simplifyPrimitive(copy, {
        simplifier: MeshoptSimplifier,
        ratio: policy.ratio,
        error: policy.error,
      })
    reduced.addPrimitive(copy)
  }
  return reduced
}
// Merge only generated parts that always draw together. Morph targets,
// material variants, distinct transforms and independently hidden skin keep
// their own draw nodes. Hand-authored levels never enter these groups.
function mergeLevels(doc, generated) {
  const groups = new Map()
  const ids = new Map()
  const id = (object) => {
    if (!ids.has(object)) ids.set(object, ids.size)
    return ids.get(object)
  }
  for (const { original, sibling, parents } of generated) {
    const primitives = sibling.getMesh().listPrimitives()
    const part = primitives[0]
    if (
      primitives.length !== 1 ||
      part.listTargets().length ||
      part.listExtensions().length
    )
      continue
    const key = JSON.stringify([
      sibling.getExtras().lod,
      parents.map(id),
      id(sibling.getSkin()),
      original.getMatrix(),
      wearId(original),
      original.getExtras().hiddenByWear ?? null,
      id(part.getMaterial()),
      part
        .listSemantics()
        .sort()
        .map((semantic) => {
          const a = part.getAttribute(semantic)
          return [
            semantic,
            a.getType(),
            a.getComponentType(),
            a.getNormalized(),
          ]
        }),
    ])
    const group = groups.get(key) ?? []
    group.push({ sibling, part })
    groups.set(key, group)
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const [{ sibling }, ...covered] = group
    const mesh = doc
      .createMesh()
      .addPrimitive(joinPrimitives(group.map((entry) => entry.part)))
    sibling.setMesh(mesh).setExtras({
      ...sibling.getExtras(),
      lodCovers: covered.map((entry) => entry.sibling.getExtras().lodOf),
    })
    for (const entry of covered) entry.sibling.dispose()
  }
}

function dressModel(doc, selected) {
  const root = doc.getRoot()
  const nodes = root.listNodes()
  const generated = []
  const byName = new Map()
  const ambiguous = new Set()
  for (const node of nodes) {
    const name = node.getName()
    if (byName.has(name)) ambiguous.add(name)
    byName.set(name, node)
  }
  const existing = new Set(
    nodes
      .map(lodInfo)
      .filter(Boolean)
      .map((l) => l.of),
  )
  const animated = new Set(
    root
      .listAnimations()
      .flatMap((a) => a.listChannels().map((c) => c.getTargetNode())),
  )
  for (const n of nodes.filter(lodInfo)) {
    const covers = n.getExtras().lodCovers
    for (const name of Array.isArray(covers)
      ? covers
      : String(covers ?? '').split(','))
      existing.add(String(name).trim())
  }
  const allowed = selected && new Set(selected)
  function retained(node) {
    for (let p = node; p; p = p.getParentNode()) {
      const id = wearId(p)
      if (id && !allowed.has(id)) return false
    }
    return true
  }
  for (const node of nodes) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const lod = lodInfo(node)
    if (allowed && !retained((lod && byName.get(lod.of)) || node)) {
      node.setMesh(null).setSkin(null)
      continue
    }
    // A supplied level may cover multiple body parts. Never mix generated
    // siblings with the artist's grouping for those parts.
    if (
      lod ||
      !node.getName() ||
      ambiguous.has(node.getName()) ||
      existing.has(node.getName())
    )
      continue
    if (
      !mesh
        .listPrimitives()
        .some(
          (p) => p.getMode() === 4 && (p.getIndices()?.getCount() ?? 0) >= 240,
        )
    )
      continue
    // Node animation can move this part independently. Do not clone a
    // moving transform without its motion. Skinned geometry follows joints.
    if (node.listChildren().length || animated.has(node)) continue
    const parent = node.getParentNode()
    const parents = parent
      ? [parent]
      : root.listScenes().filter((s) => s.listChildren().includes(node))
    if (!parents.length) continue
    for (const policy of levels) {
      const name = 'LOD' + policy.level + '.' + node.getName()
      if (byName.has(name)) continue
      const sibling = doc
        .createNode(name)
        .setTranslation(node.getTranslation())
        .setRotation(node.getRotation())
        .setScale(node.getScale())
        .setSkin(node.getSkin())
        .setMesh(reducedMesh(doc, mesh, policy))
        .setWeights(node.getWeights())
        .setExtras({ lod: policy.level, lodOf: node.getName() })
      for (const p of parents) p.addChild(sibling)
      generated.push({ original: node, sibling, parents })
    }
  }
  mergeLevels(doc, generated)
  for (const a of root.listAnimations()) a.dispose()
}
function motionOnly(doc, selected) {
  const root = doc.getRoot()
  const names = selected && new Set(selected)
  for (const [index, a] of root.listAnimations().entries()) {
    if (!a.getName()) a.setName('동작 ' + (index + 1))
    if (names && !names.has(a.getName())) a.dispose()
  }
  if (!root.listAnimations().length)
    throw Error('요청한 동작 클립을 찾을 수 없습니다.')
  for (const node of root.listNodes()) node.setMesh(null).setSkin(null)
}
export async function buildCharacter(bytes, recipe) {
  await Promise.all([
    MeshoptEncoder.ready,
    MeshoptDecoder.ready,
    MeshoptSimplifier.ready,
  ])
  const doc = await io.readBinary(new Uint8Array(bytes))
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]
  if (!scene) throw Error('캐릭터 장면을 찾을 수 없습니다.')
  scene.setExtras({
    ...scene.getExtras(),
    characterDelivery: recipeKey(recipe),
  })
  if (recipe.kind === 'model') dressModel(doc, recipe.wear)
  else if (recipe.kind === 'motion') motionOnly(doc, recipe.clips)
  else throw Error('알 수 없는 캐릭터 파일 종류입니다.')
  await doc.transform(
    prune({
      keepLeaves: recipe.kind === 'model',
      keepAttributes: true,
      keepSolidTextures: true,
    }),
  )
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  return io.writeBinary(doc)
}
