// Import only renderable garment parts. The destination owns the animated
// bones; copying the source armature would leave the clothes on a second rig.
import { copyToDocument, unpartition } from '@gltf-transform/functions'
import { mat4 } from 'gl-matrix'

const invalid = (message) => Object.assign(Error(message), { status: 422 })

export function wearId(node) {
  const tag = node.getExtras().wearable
  return typeof tag === 'string' && tag.trim()
    ? tag.trim()
    : node.getName().startsWith('Wear.')
      ? node.getName().slice(5)
      : null
}
function owner(node) {
  for (let p = node; p; p = p.getParentNode()) if (wearId(p)) return p
}
const meshes = (doc) =>
  doc
    .getRoot()
    .listNodes()
    .filter((n) => n.getMesh())
export function characterFileKind(doc) {
  const parts = meshes(doc)
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]
  if (scene?.getExtras().characterAsset === 'motion') {
    if (doc.getRoot().listAnimations().length) return 'motion'
    throw invalid('동작 파일에 애니메이션 클립이 없습니다.')
  }
  if (parts.length && parts.every(owner)) return 'wearable'
  if (parts.length && doc.getRoot().listSkins().length) return 'model'
  if (!parts.length && doc.getRoot().listAnimations().length) return 'motion'
  throw invalid(
    'GLB의 용도를 확인할 수 없습니다. 의상·액세서리에 wearable ID를 지정하거나, 모델의 스킨 또는 동작의 애니메이션을 포함하세요.',
  )
}
const equivalent = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.0002)
const identity = Array.from(mat4.create())
const bindMatrix = (skin, index) =>
  skin.getInverseBindMatrices()?.getElement(index, []) ?? identity

export async function attachWearables(base, source) {
  const root = base.getRoot()
  const scene = root.getDefaultScene() ?? root.listScenes()[0]
  const bones = [...new Set(root.listSkins().flatMap((s) => s.listJoints()))]
  const boneFor = (name) => {
    const matches = bones.filter(
      (n) => n.getName() === name || n.getName() === 'ClayGiraffe.' + name,
    )
    if (matches.length !== 1)
      throw invalid('대상 모델에서 같은 관절을 찾을 수 없습니다: ' + name)
    return matches[0]
  }
  const existing = new Set(root.listNodes().map(wearId).filter(Boolean))
  const occupied = new Set(root.listNodes().map((n) => n.getName()))
  const parts = meshes(source)
  const baseSkins = root.listSkins()
  const skins = new Map()
  for (const ext of source.getRoot().listExtensionsUsed()) {
    const enabled = base.createExtension(ext.constructor)
    if (ext.isRequired()) enabled.setRequired(true)
  }
  const resources = parts.map((p) => p.getMesh())
  for (const skin of source.getRoot().listSkins()) {
    if (skin.getInverseBindMatrices())
      resources.push(skin.getInverseBindMatrices())
  }
  const copied = copyToDocument(base, source, resources)
  for (const part of parts) {
    const tag = owner(part)
    const id = wearId(tag)
    if (id.length > 40) throw invalid('착용물 ID를 40자 이내로 정하세요.')
    if (existing.has(id))
      throw invalid('이미 등록된 착용물입니다: ' + (tag.getExtras().label || id))
    const extras = { ...tag.getExtras(), ...part.getExtras(), wearable: id }
    for (const skinName of String(extras.coversSkin ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)) {
      const skin = root
        .listNodes()
        .find(
          (n) =>
            n.getMesh() &&
            n.getName() === skinName &&
            !owner(n) &&
            typeof n.getExtras().hiddenByWear === 'string',
        )
      if (!skin)
        throw invalid('대상 모델에 해당하는 피부 영역이 없습니다: ' + skinName)
      const hidden = new Set(
        skin
          .getExtras()
          .hiddenByWear.split(',')
          .map((s) => s.trim()),
      )
      hidden.add(id)
      skin.setExtras({
        ...skin.getExtras(),
        hiddenByWear: [...hidden].join(','),
      })
    }
    const name = 'Wear.' + id + '.' + part.getName()
    if (occupied.has(name))
      throw invalid('착용물 조각 이름이 겹칩니다: ' + name)
    occupied.add(name)
    const node = base
      .createNode(name)
      .setMesh(copied.get(part.getMesh()))
      .setExtras(extras)
    node.setWeights(part.getWeights())
    const skin = part.getSkin()
    if (skin) {
      if (!skins.has(skin)) {
        const joints = skin.listJoints().map((j) => boneFor(j.getName()))
        for (const [i, joint] of joints.entries()) {
          const sourceJoint = skin.listJoints()[i]
          const compatible = baseSkins.some((s) => {
            const index = s.listJoints().indexOf(joint)
            return (
              index >= 0 &&
              equivalent(bindMatrix(skin, i), bindMatrix(s, index))
            )
          })
          if (
            !compatible ||
            !equivalent(joint.getWorldMatrix(), sourceJoint.getWorldMatrix())
          )
            throw invalid(
              '관절 기본 자세나 바인드 행렬이 다릅니다: ' + joint.getName(),
            )
        }
        const original = baseSkins.find(
          (s) =>
            s.listJoints().length === joints.length &&
            joints.every(
              (j, i) =>
                s.listJoints()[i] === j &&
                equivalent(bindMatrix(skin, i), bindMatrix(s, i)),
            ),
        )
        if (original) skins.set(skin, original)
        else {
          const mapped = base.createSkin()
          for (const j of joints) mapped.addJoint(j)
          if (skin.getInverseBindMatrices())
            mapped.setInverseBindMatrices(
              copied.get(skin.getInverseBindMatrices()),
            )
          if (
            skin.getSkeleton() &&
            bones.some((b) => b.getName() === skin.getSkeleton().getName())
          )
            mapped.setSkeleton(boneFor(skin.getSkeleton().getName()))
          skins.set(skin, mapped)
        }
      }
      scene.addChild(
        node.setSkin(skins.get(skin)).setMatrix(part.getWorldMatrix()),
      )
    } else {
      // An explicit socket uses the mesh transform relative to that socket.
      // A mesh parented under an exported bone already has a bind-world pose.
      let ancestor = part.getParentNode()
      while (
        ancestor &&
        !bones.some((b) =>
          [ancestor.getName(), 'ClayGiraffe.' + ancestor.getName()].includes(
            b.getName(),
          ),
        )
      )
        ancestor = ancestor.getParentNode()
      const joint = boneFor(
        extras.attachTo ||
          ancestor?.getName() ||
          '(액세서리의 attachTo를 지정하세요)',
      )
      const local = ancestor
        ? mat4.multiply(
            mat4.create(),
            mat4.invert(mat4.create(), joint.getWorldMatrix()),
            part.getWorldMatrix(),
          )
        : part.getWorldMatrix()
      joint.addChild(node.setMatrix(local))
    }
  }
  await base.transform(unpartition())
}
