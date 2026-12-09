import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader.js'
import '@babylonjs/loaders/glTF/2.0/index.js'
import { displayLibrary } from '../../shared/character-sheet.mjs'

const empty = { models: [], motions: [], fallback: null }
const priorityRank = Object.freeze({ immediate: 2, visible: 1, nearby: 0 })

/** One scene owns one file cache. Only this owner may dispose a container. */
export function characterAssets(scene, {
  fileUrl,
  onModelSettled,
  concurrency = 3,
  load = (file) => LoadAssetContainerAsync(fileUrl(file), scene, { pluginExtension: '.glb' }),
} = {}) {
  const files = new Map()
  let library = empty
  let models = new Map()
  let motions = new Map()
  let retained = new Set()
  let disposed = false
  let scheduled = false
  let running = 0
  let nearbyRunning = 0

  function retire(record) {
    if (files.get(record.file) === record) files.delete(record.file)
    if (record.state === 'queued') record.finish(null)
    if (record.state === 'ready') {
      record.container.dispose()
      record.container = null
    }
    record.state = 'retired'
  }

  function schedule() {
    if (scheduled || disposed) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      if (disposed) return
      while (running < concurrency) {
        let next
        for (const candidate of files.values()) {
          if (candidate.state !== 'queued') continue
          if (candidate.priority === priorityRank.nearby && nearbyRunning) continue
          if (!next || candidate.priority > next.priority) next = candidate
        }
        if (!next) break
        start(next)
      }
    })
  }

  async function start(record) {
    record.state = 'loading'
    const nearby = record.priority === priorityRank.nearby
    running++
    if (nearby) nearbyRunning++
    let container
    try {
      container = await load(record.file)
    } catch {
      // A failed hash is not retried on every frame or pointer movement.
    } finally {
      running--
      if (nearby) nearbyRunning--
    }
    if (record.state === 'retired') {
      container?.dispose()
      record.finish(null)
      schedule()
    } else {
      record.container = container ?? null
      record.state = container ? 'ready' : 'failed'
      record.finish(record.container)
      schedule()
      if (record.model && record.users.size) onModelSettled?.()
    }
  }

  function acquire(file, priority, model = false) {
    if (disposed || !file) return null
    if (!Object.hasOwn(priorityRank, priority)) throw new Error('Unknown character load priority')
    let record = files.get(file)
    if (!record) {
      record = { file, state: 'queued', users: new Map(), priority: -1, container: null }
      record.ready = new Promise((resolve) => { record.finish = resolve })
      files.set(file, record)
    }
    record.model ||= model
    const use = {}
    let released = false
    const rank = () => {
      if (record.state !== 'queued') return
      record.priority = Math.max(...record.users.values())
      schedule()
    }
    record.users.set(use, priorityRank[priority])
    rank()
    const prioritize = (next) => {
      if (released || record.state !== 'queued') return
      if (!Object.hasOwn(priorityRank, next)) throw new Error('Unknown character load priority')
      if (record.users.get(use) === priorityRank[next]) return
      record.users.set(use, priorityRank[next])
      rank()
    }
    return Object.freeze({
      file,
      get queued() { return record.state === 'queued' },
      get failed() { return record.state === 'failed' },
      get container() { return released || record.state !== 'ready' ? null : record.container },
      ready: record.ready,
      prioritize,
      release() {
        if (released) return
        released = true
        record.users.delete(use)
        if (!record.users.size && (record.state === 'queued' || !retained.has(file))) retire(record)
        else rank()
      },
    })
  }

  return Object.freeze({
    get library() { return library },
    setLibrary(next) {
      if (disposed) return
      library = displayLibrary(next)
      models = new Map(library.models.map((m) => [m.id, m]))
      motions = new Map(library.motions.map((m) => [m.id, m.file ?? m.id]))
      retained = new Set([...Array.from(models.values(), (m) => m.file), ...motions.values()])
      for (const [file, record] of files)
        if (!retained.has(file) && !record.users.size) retire(record)
    },
    info: (id) => models.get(id),
    acquireModel: (id, priority = 'visible') => acquire(models.get(id)?.file, priority, true),
    // Freeze logical IDs to the delivery files at the moment the cast changes.
    // A request cannot fall back to an arbitrary file outside the library.
    motionSet(names) {
      const resolved = names.map((motion) => {
        const slash = motion.indexOf('/')
        return { file: slash > 0 ? motions.get(motion.slice(0, slash)) : undefined, name: motion.slice(slash + 1) }
      })
      return Object.freeze({
        key: JSON.stringify(resolved),
        acquire(priority = 'visible') {
          const uses = new Map()
          for (const { file } of resolved)
            if (file && !uses.has(file)) uses.set(file, acquire(file, priority))
          const leases = [...uses.values()].filter(Boolean)
          return Object.freeze({
            ready: Promise.all(resolved.map(async ({ file, name }) => {
              const container = await uses.get(file)?.ready
              return container?.animationGroups.find((group) => group.name === name) ?? null
            })),
            prioritize: (next) => leases.forEach((lease) => lease.prioritize(next)),
            release: () => leases.forEach((lease) => lease.release()),
          })
        },
      })
    },
    stats() {
      const counts = { queued: 0, loading: 0, ready: 0, failed: 0 }
      for (const record of files.values()) counts[record.state]++
      return counts
    },
    dispose() {
      disposed = true
      for (const record of files.values()) retire(record)
    },
  })
}
