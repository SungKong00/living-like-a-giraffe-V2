import { characterAssets } from './assets.js'
import { wardrobeThumbnails } from './wardrobe-thumbnails.js'
import { characterCast, characterModel, characterMotion } from './cast.js'
import { screenPolicy } from './policy.js'
import { characterView } from './view.js'
import { characterHeight } from '../../shared/character-body.mjs'

// Characters in a scene, assembled from what each part owns (ADR 0006):
// `assets` reads and keeps the library's files, `cast` holds what every
// character is doing, `pose` turns clips into joint values, `view` draws them
// and `policy` says which of them are worth a pose. Code outside this folder imports this file only.

export { characterModel, characterMotion, motionList } from './cast.js'
export { screenPolicy } from './policy.js'

const adminFile = (id) => '/api/admin/characters/files/' + id + '.glb'
export const characterWardrobeThumbnails = (scene) =>
  wardrobeThumbnails(scene, adminFile)

/**
 * `onLoad()` runs after the layer has already applied the model, for UI only;
 * `onRoute(id)` when a character's route has read its clips and can walk.
 * `fileUrl(id)` gives a library file's address (the studio's by default);
 * `standIn` draws a placeholder while a model loads or is missing; `shadows`
 * lays a soft round shadow under each character; `policy` says which
 * characters are on screen (see policy.js).
 */
export function characterLayer(
  world,
  {
    onLoad,
    onRoute,
    fileUrl = adminFile,
    standIn = true,
    shadows = false,
    policy = screenPolicy(world),
  } = {},
) {
  const pendingModels = new Map()
  const placements = new Map()
  const assets = characterAssets(world.scene, { fileUrl, onModelSettled: () => notify() })
  const view = characterView(world, { standIn, shadows })
  const cast = characterCast(world, assets, policy, { onRoute })
  const unwatch = world.keepDrawing(cast.animating)
  // The editor owns selection detail; the visitor optionally owns a small
  // shared budget. Neither path recreates a model or touches the cast clock.
  let focused = null
  let selected = null
  let detailed = null
  let level = policy.level(0)
  let allocated = new Map()
  const applyLevel = (entry) =>
    view.setLevel(
      entry,
      entry.id === focused || entry.id === detailed
        ? 0
        : policy.detail
          ? (allocated.get(entry.id) ?? Math.max(1, level))
          : level,
    )
  let surveyed = -Infinity
  let layoutInUse = null
  let notifyQueued = false
  let disposed = false
  const notify = () => {
    if (notifyQueued || disposed) return
    notifyQueued = true
    queueMicrotask(() => {
      notifyQueued = false
      if (disposed || !layoutInUse) return
      update(layoutInUse)
      world.wake()
      onLoad?.()
    })
  }
  const leveled = world.scene.onBeforeRenderObservable.add(() => {
    const now = performance.now()
    if (policy.loadSurvey && now - surveyed >= policy.loadSurvey) {
      surveyed = now
      for (const { c, m, height } of placements.values())
        requestModel(c, m, height, cast.get(c.id))
    }
    if (policy.detail) {
      const next = policy.detail.step(performance.now(), () => {
        const project = world.characterProjection()
        const candidates = []
        for (const entry of cast.entries()) {
          if (!entry.file || !entry.parts.size) continue
          candidates.push({
            id: entry.id,
            ...project(entry.root.getAbsolutePosition(), entry.detailHeight),
          })
        }
        return candidates
      })
      if (!next) return
      allocated = next
    } else {
      const next = policy.level(level)
      if (next === level) return
      level = next
    }
    for (const entry of cast.entries()) applyLevel(entry)
  })
  function release(entry) {
    cast.remove(entry)
    try {
      view.release(entry)
    } finally {
      entry.modelUse?.release()
    }
  }

  function dropPending(id) {
    pendingModels.get(id)?.release()
    pendingModels.delete(id)
  }

  function requestModel(c, m, height, entry) {
    const priority = policy.loadPriority({
      place: entry.root.getAbsolutePosition(),
      height,
      room: entry.root.parent,
      walking: !!c.route,
      selected: c.id === selected || c.id === focused,
    })
    cast.prioritize(entry, priority ?? 'nearby')
    let next = pendingModels.get(c.id)
    if (next && next.file !== m?.file) {
      dropPending(c.id)
      next = null
    }
    if (!priority && next?.queued) dropPending(c.id)
    if (!m || entry.file === m.file || !priority) return priority
    if (next) next.prioritize(priority)
    else {
      next = assets.acquireModel(m.id, priority)
      if (next) {
        pendingModels.set(c.id, next)
        // Ready cache hits do not produce a new asset completion signal.
        if (next.container || next.failed) notify()
      }
    }
    return priority
  }

  function update(layout) {
    if (disposed) return
    layoutInUse = layout
    const list = layout.characters ?? []
    const ids = new Set(list.map((c) => c.id))
    for (const entry of [...cast.entries()])
      if (!ids.has(entry.id)) {
        release(entry)
        dropPending(entry.id)
        placements.delete(entry.id)
      }
    for (const c of list) {
      const m = assets.info(characterModel(assets.library, c))
      const height = characterHeight(c, m)
      placements.set(c.id, { c, m, height })
      const pending = pendingModels.get(c.id)
      let entry = cast.get(c.id)
      const ready = pending?.file === m?.file ? pending?.container : null
      if (!entry || (ready && entry.file !== pending.file) || (entry.file && !m)) {
        // Instantiate before returning the old shared resources. Failed or
        // superseded loads never evict the last usable model.
        const modelUse = ready ? pending : null
        const body = view.spawn(c, modelUse?.file ?? null, ready, m)
        if (modelUse) pendingModels.delete(c.id)
        if (entry) release(entry)
        entry = cast.add(c.id, { ...body, modelUse, modelInfo: m })
        applyLevel(entry)
      } else if (entry.file === m?.file) {
        entry.modelInfo = m
      }
      const info = entry.file ? entry.modelInfo : m
      view.place(entry, c, info)
      const priority = requestModel(c, m, height, entry)
      const { neck = 1, legs = 1, body = 1, head = 1 } = c.proportions ?? {}
      const renderedHeight = characterHeight(c, info)
      entry.detailHeight = renderedHeight * (.42 * neck + .28 * legs + .20 * body + .10 * head)
      if (entry.file) cast.perform(
        entry, c, info, characterMotion(layout, c), renderedHeight, priority ?? 'nearby',
      )
    }
  }

  world.scene.onDisposeObservable.addOnce(() => {
    disposed = true
    layoutInUse = null
    unwatch?.()
    world.scene.onBeforeRenderObservable.remove(leveled)
    for (const entry of [...cast.entries()]) release(entry)
    for (const id of pendingModels.keys()) dropPending(id)
    placements.clear()
    assets.dispose()
  })

  return Object.freeze({
    /** Uses a new library; replaced models stay visible until ready. */
    setLibrary: assets.setLibrary,
    prioritizeSelection(id) {
      const next = id ?? null
      if (next === selected) return
      const previous = selected
      selected = next
      for (const id of [previous, next]) {
        const placed = placements.get(id)
        if (placed) requestModel(placed.c, placed.m, placed.height, cast.get(id))
      }
    },
    keepDetail(id) {
      const next = id ?? null
      if (next === detailed) return
      detailed = next
      for (const entry of cast.entries()) applyLevel(entry)
      world.wake()
    },
    focusPreview(id) {
      focused = id
      for (const entry of cast.entries()) applyLevel(entry)
      cast.focusPreview(id)
    },
    update,
    /**
     * How tall character `c` stands in the scene, in metres, with the model
     * the library gives it (the stand-in's height while there is none).
     */
    height: (c) =>
      characterHeight(c, assets.info(characterModel(assets.library, c))),
    /** The node that carries a character's placement, or undefined. */
    root: (id) => cast.get(id)?.root,
    /**
     * 'ready' once the character shows its model, 'loading' while it loads,
     * 'missing' when the model is gone from the library or failed to load.
     */
    state(layout, c) {
      const model = assets.info(characterModel(assets.library, c))
      const pending = pendingModels.get(c.id)
      if (!model || (pending?.file === model.file && pending.failed)) return 'missing'
      return cast.get(c.id)?.file === model.file ? 'ready' : 'loading'
    },
    proportionDimensions: (id) => cast.get(id)?.proportions?.dimensions,
    /**
     * The studio's selected character `id` stands at its first point, or
     * walks its route from the start while `playing`. null lets every
     * character walk again from its own starting point.
     */
    rehearse: cast.rehearse,
    /**
     * How a character's route plays, or null without one: `loaded` once its
     * clips are read, `ready` when it can walk (false when the walk clip
     * cannot move the model), `speed` and `natural` in m/s, `pace` the walk
     * clip's rate before it is kept between ×0.5 and ×2, `stride` measured
     * in metres at 100% and `duration` of one lap in seconds.
     */
    route: cast.route,
    /**
     * How clay keeps the face: 'vertices' (the model's marked vertices),
     * 'giraffe' (by height on a giraffe skeleton) or null.
     */
    protection: (id) => cast.get(id)?.protection ?? null,
    /** True when clay keeps the character's face by the giraffe rule. */
    head: (id) => !!cast.get(id)?.head,
    /** How many characters there are and how many compute a pose each frame. */
    stats: () => ({
      ...cast.stats(),
      assets: assets.stats(),
      ...(policy.detail
        ? { original: [...allocated.values()].filter((v) => v === 0).length }
        : { level }),
    }),
    /** True while the character is playing a clip (for tests and the inspector). */
    playing: cast.playing,
  })
}
