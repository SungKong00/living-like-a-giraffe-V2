import { lodInfo as lodOf, characterLevels } from './character-levels.mjs'
import { attachWearables, characterFileKind, wearId } from './character-import.mjs'
import { characterSheet } from './character-sheet.mjs'
import { characterClips } from './character-route.mjs'
import { randomBytes } from 'node:crypto'
import { getBounds } from '@gltf-transform/core'
import { isFit, wearFits } from './wear-fits.mjs'
import { wearSlot } from './wear-slots.mjs'

export const BUILTIN = 'riragi'
export const BIPED = 'riragi-biped'
import { validColorPart } from './wear-colors.mjs'
const reject = (message) => Object.assign(Error(message), { status: 422 })
const jointsOf = (doc) => [
  ...new Set(
    doc
      .getRoot()
      .listSkins()
      .flatMap((s) => s.listJoints().map((j) => j.getName())),
  ),
]
// Wearables are nodes with a `wearable` custom property (exported as glTF
// extras) or a name starting with `Wear.`. Characters switch them on by ID.
const wearLabels = { cape: '케이프', flower: '꽃' }
function wearablesOf(doc) {
  const found = new Map()
  const skin = new Map()
  for (const node of doc.getRoot().listNodes()) {
    const extras = node.getExtras() ?? {}
    const name = node.getName()
    // A reduced level dresses with the wearable it stands in for.
    if (lodOf(node)) continue
    const tag = wearId(node)
    if (!tag) {
      if (node.getMesh() && typeof extras.hiddenByWear === 'string')
        for (const id of namesOf(extras.hiddenByWear)) {
          if (!skin.has(id)) skin.set(id, [])
          skin.get(id).push(name)
        }
      continue
    }
    const id = tag.slice(0, 40)
    if (!found.has(id))
      found.set(id, {
        id,
        label: String(extras.label ?? wearLabels[id] ?? id).slice(0, 40),
        // Where it is worn and what it takes off (see wear-slots.mjs).
        ...wearSlot(id, extras),
        nodes: [],
        parts: [],
        named: [],
      })
    const entry = found.get(id)
    entry.nodes.push(name)
    entry.parts.push(node)
    entry.named.push(...namesOf(extras.colorMaterials))
  }
  return [...found.values()].map(({ parts, named, ...w }) => ({
    ...w,
    ...(skin.has(w.id) && { coveredSkin: skin.get(w.id) }),
    ...looksOf(parts, named),
  }))
}
const namesOf = (listed) =>
  (Array.isArray(listed) ? listed : String(listed ?? '').split(','))
    .map((name) => String(name).trim())
    .filter(Boolean)
// What a character may change on a wearable: `paint` names the materials
// its colour replaces and their original colour, `fits` the fit keys its
// meshes carry as morph targets (see wear-fits.mjs). A wearable's colour is
// its main material, the one covering the most triangles, unless the model
// names materials in the `colorMaterials` custom property.
function looksOf(parts, named) {
  const area = new Map()
  const fits = new Set()
  for (const part of parts)
    part.traverse((node) => {
      const mesh = node.getMesh()
      if (!mesh) return
      // glTF names morph targets in the mesh's `extras.targetNames`, which
      // the reader also gives each primitive target as its name.
      for (const key of mesh.getExtras()?.targetNames ?? [])
        if (isFit(key)) fits.add(key)
      for (const prim of mesh.listPrimitives()) {
        for (const target of prim.listTargets())
          if (isFit(target.getName())) fits.add(target.getName())
        const material = prim.getMaterial()
        if (!material) continue
        const count =
          prim.getIndices()?.getCount() ??
          prim.getAttribute('POSITION')?.getCount() ??
          0
        area.set(material, (area.get(material) ?? 0) + count)
      }
    })
  const materials = [...area.keys()]
  const partsById = new Map()
  for (const material of materials) {
    const { colorPart: id, colorLabel: label } = material.getExtras()
    if (id === undefined && label === undefined) continue
    const name = material.getName()
    if (
      !validColorPart(id) ||
      typeof label !== 'string' ||
      !label.trim() ||
      label.length > 48 ||
      !name
    )
      throw reject('색 부위에는 유효한 ID, 이름표와 재질 이름이 필요합니다.')
    if (
      materials.some((other) => other !== material && other.getName() === name)
    )
      throw reject('색 부위의 재질 이름이 중복됩니다.')
    const part = partsById.get(id) ?? {
      id,
      label,
      materials: [],
      color: hexColor(material.getBaseColorFactor()),
    }
    if (part.label !== label)
      throw reject('같은 색 부위의 이름표가 서로 다릅니다.')
    part.materials.push(name)
    partsById.set(id, part)
  }
  const supportedFits = Object.keys(wearFits).filter((key) => fits.has(key))
  if (partsById.size)
    return { colorParts: [...partsById.values()], fits: supportedFits }
  const chosen = named.length
    ? materials.filter((m) => named.includes(m.getName()))
    : [...area]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 1)
        .map(([m]) => m)
  return {
    ...(chosen.length
      ? {
          paint: {
            materials: chosen.map((m) => m.getName()),
            color: hexColor(chosen[0].getBaseColorFactor()),
          },
        }
      : {}),
    fits: supportedFits,
  }
}
// glTF colour factors are linear; the studio shows sRGB hex.
const hexColor = (factor) =>
  '#' +
  factor
    .slice(0, 3)
    .map((v) => {
      const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
      return Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')
// Reduced levels are meshes with fewer triangles and materials that stand in
// for a node of the model when characters are small on screen: a node named
// `LOD1.<node>` or `LOD2.<node>`, or one with the custom properties `lod`
// (1 or 2) and `lodOf` (the node's name). A level only counts when that node
// exists and both are bound to the same skeleton. One merged mesh can stand
// in for several nodes: its custom property `lodCovers` names the others
// (a list, or names separated by commas), which are hidden while it shows.
export { lodLevels } from './character-levels.mjs'

function lodsOf(doc) {
  return characterLevels(doc.getRoot().listNodes().map(node => ({
    name: node.getName(), extras: node.getExtras(), skin: node.getSkin(),
  })))
}
// Vertices marked to keep their shape under clay (see clay-protect-loader).
const protects = (doc) =>
  doc
    .getRoot()
    .listMeshes()
    .some((m) =>
      m.listPrimitives().some((p) => p.getAttribute('_CLAY_PROTECT')),
    )
// What the studio needs to know about a model file beyond its joints.
export const modelFacts = (doc) => ({
  joints: jointsOf(doc),
  measured: measure(doc),
  wearables: wearablesOf(doc),
  // Reduced levels the scene may draw, and the nodes that look like one
  // but have no original to stand in for.
  ...lodsOf(doc),
  protect: protects(doc),
})

// Height of the model as exported, in metres (bind pose).
function measure(doc) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]
  if (!scene) return 1
  // Reduced levels stand in for parts of the model; they do not size it.
  let low = Infinity
  let high = -Infinity
  for (const node of scene.listChildren()) {
    if (lodOf(node)) continue
    const { min, max } = getBounds(node)
    low = Math.min(low, min[1])
    high = Math.max(high, max[1])
  }
  const height = high - low
  return Number.isFinite(height) && height > 0.01 ? round(height) : 1
}
const round = (v) => Math.round(v * 100) / 100
export const heightRange = Object.freeze({ min: 0.1, max: 20 })
export const strideRange = Object.freeze({ min: 0.05, max: 20 })
const cleanName = (name, fallback) =>
  String(name ?? '')
    .trim()
    .slice(0, 100) || fallback

// Clips and the node names they animate, read from a parsed GLB.
export function motionEntry(doc, id, name) {
  const animations = doc.getRoot().listAnimations()
  return {
    id,
    name: String(name).slice(0, 100),
    clips: animations.map((a, i) => ({
      name: a.getName() || '동작 ' + (i + 1),
      duration: Math.max(
        0,
        ...a.listSamplers().map((s) => s.getInput()?.getMax([])?.[0] ?? 0),
      ),
    })),
    targets: [
      ...new Set(
        animations.flatMap((a) =>
          a
            .listChannels()
            .map((c) => c.getTargetNode()?.getName())
            .filter(Boolean),
        ),
      ),
    ],
  }
}

export function characterCatalog({
  read,
  persist,
  store,
  parse,
  load,
  encode,
  bundledEntries,
  isBuiltin,
  layouts,
  hiddenModelIds = () => [],
}) {
  // Node names a motion animates that a model's skeleton has.
  const matching = (motion, joints) =>
    motion.targets.filter((name) => joints.includes(name)).length

  // What the studio sees: no internal joint lists.
  async function view(library = read(), includeHidden = false) {
    const bundled = await bundledEntries()
    const hidden = new Set(includeHidden ? [] : hiddenModelIds())
    const models = [
      ...bundled.map(({ model }) => ({
        ...model,
        ...(model.id === BUILTIN
          ? library.builtin
          : library.builtins?.[model.id]),
      })),
      ...library.models,
    ].filter((m) => !hidden.has(m.id))
    const motions = [
      ...bundled.map((entry) => entry.motion).filter(Boolean),
      ...library.motions,
    ].filter((motion) => !hidden.size || (!hidden.has(motion.model ?? motion.id) && models.some((model) => matching(motion, model.joints))))
    return {
      models: models.map((m) => ({
        id: m.id,
        name: m.name,
        file: m.file,
        joints: m.joints.length,
        ...(m.id === BIPED ? { suggestedMotion: BIPED + '/두 발 걷기' } : {}),
        // Height a character at 100% shows, and the height as exported.
        height: m.height ?? m.measured ?? 1,
        measured: m.measured ?? 1,
        // Ground one walk cycle covers at 100%, when the studio set it;
        // otherwise the scene measures it from the walk clip.
        ...(m.stride ? { stride: m.stride } : {}),
        wearables: m.wearables ?? [],
        lods: m.lods ?? [],
        lodOrphans: m.lodOrphans ?? [],
        // Its own protected vertices; otherwise a giraffe skeleton keeps
        // its face by height and other models have no protection.
        protect: !!m.protect,
        ...(m.bytes ? { bytes: m.bytes } : {}),
        ...(m.builtin ? { builtin: true } : {}),
      })),
      motions: motions.map((m) => ({
        id: m.id,
        ...(m.file && m.file !== m.id ? { file: m.file } : {}),
        name: m.name,
        clips: m.clips,
        targets: m.targets.length,
        ...(m.model ? { model: m.model } : {}),
        // Joints matched per model; 0 means the motion cannot move it.
        matched: Object.fromEntries(
          models.map((model) => [
            model.id,
            m.builtin && model.builtin && m.id !== model.id
              ? 0
              : matching(m, model.joints),
          ]),
        ),
        ...(m.builtin ? { builtin: true } : {}),
      })),
      // The model a character without one shows.
      fallback:
        (library.fallback &&
          models.some((m) => m.id === library.fallback) &&
          library.fallback) ||
        models[0]?.id ||
        null,
    }
  }
  async function save(library) {
    await persist(library)
    return view(library)
  }
  const protectedId = (id) => {
    if (isBuiltin(id)) throw reject('기본 캐릭터는 지울 수 없습니다.')
  }
  const notFound = () =>
    Object.assign(Error('자료실에 없는 모델입니다.'), { status: 404 })
  function freeId(library) {
    let id
    do id = randomBytes(8).toString('hex')
    while (id === BUILTIN || library.models.some((m) => m.id === id))
    return id
  }
  // Layouts include editable, published and saved versions using the library.
  async function usage(test) {
    const fallback = (await view(read(), true)).fallback
    let count = 0
    for (const layout of await layouts()) {
      const list = layout?.characters ?? layout?.giraffes ?? []
      count += list.filter((c) => test(c, fallback)).length
      const world = layout?.defaults?.character ?? layout?.defaults?.giraffe
      if (test({ motion: world?.motion, model: null, default: true }, fallback))
        count++
    }
    return count
  }
  const inUse = (count, what) => {
    if (count)
      throw Object.assign(
        Error(
          '초안·공개본·버전 기록의 캐릭터 ' +
            count +
            '곳에서 쓰는 ' +
            what +
            '입니다.',
        ),
        { status: 409 },
      )
  }
  // A motion's embedded actions and their checks against a parsed model.
  function requireSource(doc) {
    if (doc.getRoot().listScenes().some(s => s.getExtras().characterDelivery))
      throw reject('편집 원본 GLB를 선택하세요. 전달용 파일에는 원본 의상이나 동작이 빠질 수 있습니다.')
  }
  function rigged(doc) {
    requireSource(doc)
    if (!doc.getRoot().listSkins().length)
      throw reject(
        '리깅된 모델이 아닙니다. 아마추어와 스킨이 포함된 GLB를 올리세요.',
      )
    if (!doc.getRoot().listMeshes().length)
      throw reject('모델에 메시가 없습니다.')
  }

  return {
    list: view,
    sheet: async (layout) => characterSheet(layout, await view(read(), true)),
    async importFile(buffer, name, target) {
      const source = await parse(buffer)
      requireSource(source)
      const kind = characterFileKind(source)
      if (kind === 'model') return { kind, ...await this.addModel(buffer, name, source) }
      if (kind === 'motion') return { kind, library: await this.addMotion(buffer, name, source) }
      const visible = (await view()).models.filter((m) => !m.builtin)
      const model = target ? visible.find((m) => m.id === target) : visible.length === 1 ? visible[0] : null
      if (!model) throw reject('자료실에서 옷을 추가할 편집 가능한 모델을 선택하세요.')
      const base = await parse(await load(model.file))
      await attachWearables(base, source)
      const facts = modelFacts(base)
      const bytes = await encode(base)
      const library = read()
      const current = library.models.find((m) => m.id === model.id)
      if (current?.file !== model.file)
        throw Object.assign(Error('모델이 변경되었습니다. 최신 모델에서 다시 올리세요.'), { status: 409 })
      // Keep clips keyed to their existing immutable motion file, including
      // references in drafts and saved layouts. Only the drawing asset changes.
      Object.assign(current, facts, { measured: current.measured ?? facts.measured, file: store(bytes), bytes: bytes.byteLength })
      return { kind, id: current.id, library: await save(library) }
    },
    async addModel(buffer, name = '캐릭터 모델', source) {
      const doc = source ?? await parse(buffer)
      rigged(doc)
      const facts = modelFacts(doc)
      const library = read()
      const file = store(buffer)
      // The same file uploaded again lists the model it already is.
      const known = library.models.find((m) => m.file === file)
      if (known) return { id: known.id, library: await view(library) }
      const id = library.models.some((m) => m.id === file) ? freeId(library) : file
      library.models.push({
        id,
        file,
        name: cleanName(name, '캐릭터 모델'),
        ...facts,
        bytes: buffer.length,
      })
      // Actions exported with the model are motions for it too.
      library.motions = library.motions.filter((m) => m.id !== file)
      if (doc.getRoot().listAnimations().length)
        library.motions.unshift({
          ...motionEntry(doc, file, cleanName(name, '캐릭터 모델')),
          model: id,
        })
      return { id, library: await save(library) }
    },
    /**
     * Gives a model a new file and keeps its ID, name and height. Returns the
     * embedded motion's old and new file IDs so the studio can move characters
     * that played it.
     */
    async replaceModel(id, buffer, { wardrobe = false } = {}) {
      if (isBuiltin(id))
        throw reject(
          '기본 모델은 교체할 수 없습니다. 새 모델로 올린 뒤 캐릭터의 모델을 바꾸세요.',
        )
      const doc = await parse(buffer)
      const library = read()
      const model = library.models.find((m) => m.id === id)
      if (!model) throw notFound()
      rigged(doc)
      const facts = modelFacts(doc)
      if (wardrobe) {
        const nextIds = new Set(facts.wearables.map((w) => w.id))
        const missing = (model.wearables ?? []).filter((w) => !nextIds.has(w.id))
        if (missing.length)
          throw reject('기존 옷이 빠져 있습니다. 전체 모델에 포함하세요: ' + missing.map((w) => w.label).join(', '))
        if (!nextIds.size || !model.joints.every((name) => facts.joints.includes(name)))
          throw reject('기존 골격과 착용물이 포함된 전체 캐릭터 GLB를 선택하세요.')
        const current = library.motions.find((m) => m.model === id || m.id === model.file)
        const clips = new Set(doc.getRoot().listAnimations().map((a) => a.getName()))
        if (current?.clips.some((c) => !clips.has(c.name)))
          throw reject('이 모델의 기존 내장 동작도 함께 내보내세요.')
      }
      const from = model.file
      const file = store(buffer)
      if (library.models.some((m) => m.id !== id && m.file === file))
        throw reject('자료실의 다른 모델과 같은 파일입니다.')
      Object.assign(model, { file, ...facts, bytes: buffer.length })
      const embedded = library.motions.find(
        (m) => m.model === id || m.id === from,
      )
      // A wardrobe revision changes the drawing asset. Saved layouts still
      // point to clips in the immutable file that supplied the motion.
      if (wardrobe && embedded && embedded.clips.length === doc.getRoot().listAnimations().length)
        return { id, motion: null, library: await save(library) }
      library.motions = library.motions.filter(
        (m) => m.model !== id && m.id !== from && m.id !== file,
      )
      if (doc.getRoot().listAnimations().length)
        library.motions.unshift({
          ...motionEntry(doc, file, embedded?.name ?? model.name),
          model: id,
        })
      return {
        id,
        motion: embedded ? { from: embedded.id, to: file } : null,
        library: await save(library),
      }
    },
    /** Changes a model's name, the height it shows at 100% or its stride. */
    async updateModel(id, { name, height, stride } = {}) {
      const library = read()
      const model =
        id === BUILTIN
          ? (library.builtin ??= {})
          : id === BIPED && isBuiltin(id)
            ? ((library.builtins ??= {})[id] ??= {})
            : library.models.find((m) => m.id === id)
      if (!model) throw notFound()
      if (name !== undefined) {
        const clean = String(name).trim().slice(0, 100)
        if (!clean) throw reject('모델 이름을 입력하세요.')
        for (const m of library.motions) if (m.model === id) m.name = clean
        model.name = clean
      }
      if (height !== undefined) {
        const h = Number(height)
        if (!(h >= heightRange.min && h <= heightRange.max))
          throw reject(
            '기본 키는 ' +
              heightRange.min +
              '~' +
              heightRange.max +
              'm 사이로 정하세요.',
          )
        model.height = round(h)
      }
      // null goes back to the stride measured from the walk clip.
      if (stride === null) delete model.stride
      else if (stride !== undefined) {
        const v = Number(stride)
        if (!(v >= strideRange.min && v <= strideRange.max))
          throw reject(
            '걸음 길이는 ' +
              strideRange.min +
              '~' +
              strideRange.max +
              'm 사이로 정하세요.',
          )
        model.stride = round(v)
      }
      return save(library)
    },
    async removeModel(id) {
      protectedId(id)
      const library = read()
      if (!library.models.some((m) => m.id === id)) throw notFound()
      inUse(
        await usage(
          (c, fallback) => !c.default && (c.model ?? fallback) === id,
        ),
        '모델',
      )
      const file = library.models.find((m) => m.id === id).file
      const clipFiles = new Set([file, ...library.motions.filter((m) => m.model === id).map((m) => m.id)])
      inUse(
        await usage((c) =>
          characterClips(c).some((clip) => clipFiles.has(String(clip).split('/')[0])),
        ),
        '동작',
      )

      library.models = library.models.filter((m) => m.id !== id)
      // Its embedded actions go with it; separate motion files stay.
      library.motions = library.motions.filter(
        (m) => m.model !== id && m.id !== file,
      )
      if (library.fallback === id) delete library.fallback
      return save(library)
    },
    async addMotion(buffer, name = '동작', source) {
      const doc = source ?? await parse(buffer)
      requireSource(doc)
      if (!doc.getRoot().listAnimations().length)
        throw reject(
          '애니메이션이 없습니다. Blender에서 동작(액션)을 포함해 내보내세요.',
        )
      const bundled = await bundledEntries()
      const library = read()
      const motion = motionEntry(doc, store(buffer), name)
      const models = [
        ...bundled.map((e) => e.model),
        ...library.models,
      ].filter((m) => !hiddenModelIds().includes(m.id))
      // A model file uploaded again as a motion keeps its model link.
      const owner = library.motions.find((m) => m.id === motion.id)?.model
      if (owner) {
        motion.model = owner
        motion.name = library.models.find((m) => m.id === owner)?.name ?? motion.name
      }
      if (models.length && !models.some((m) => matching(motion, m.joints)))
        throw reject(
          '캐릭터 모델의 관절 이름과 맞는 동작이 없습니다. 같은 아마추어에서 만든 동작인지 확인하세요.',
        )
      library.motions = library.motions.filter((m) => m.id !== motion.id)
      library.motions.push(motion)
      return save(library)
    },
    async removeMotion(id) {
      protectedId(id)
      inUse(
        await usage((c) =>
          characterClips(c).some((clip) => String(clip).startsWith(id + '/')),
        ),
        '동작',
      )
      const library = read()
      library.motions = library.motions.filter((m) => m.id !== id)
      return save(library)
    },
  }
}
