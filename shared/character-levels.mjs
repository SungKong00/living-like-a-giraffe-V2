export const lodLevels = Object.freeze([1, 2])
export function lodInfo(node) {
  return lodInfoJSON(node.getName(), node.getExtras())
}
export function lodInfoJSON(name, extras = {}) {
  const level = Number(extras.lod)
  if (lodLevels.includes(level) && typeof extras.lodOf === 'string')
    return { level, of: extras.lodOf.trim() }
  const named = /^LOD([12])\.(.+)$/.exec(name)
  return named ? { level: Number(named[1]), of: named[2] } : null
}

// Both parsed authoring files and helper result headers use this same pairing
// rule. Resolve names only to originals, never to another reduced level.
export function characterLevels(nodes) {
  const originals = new Map()
  const reduced = []
  for (const node of nodes) {
    const lod = lodInfoJSON(node.name, node.extras)
    if (lod) reduced.push({ node, lod })
    else originals.set(node.name, node)
  }
  const lods = [],
    lodOrphans = []
  for (const { node, lod } of reduced) {
    const original = originals.get(lod.of)
    const raw = node.extras?.lodCovers
    const covers = (Array.isArray(raw) ? raw : String(raw ?? '').split(','))
      .map((name) => String(name).trim())
      .filter((name) => name && name !== lod.of)
    if (
      original &&
      original.skin === node.skin &&
      covers.every((name) => originals.has(name))
    )
      lods.push({ ...lod, node: node.name, ...(covers.length && { covers }) })
    else lodOrphans.push(node.name)
  }
  return { lods, lodOrphans }
}
