// Where a wearable goes on a character and what it cannot be worn with.
// A wearable has a category (the list it is picked from), the areas of the
// body it covers and other wearables it never goes with. Wearing one takes
// off every worn wearable that shares an area or excludes it either way, so
// "one top at a time" follows from tops sharing the torso by default.
// Outerwear is made in one piece with what shows under it (an overshirt with
// its tee, a suit top with its shirt), so by default it covers the torso too
// and putting it on takes the top off. A suit top whose tie is part of it
// covers the neck as well.
//
// The model says so with custom properties on the wearable's node
// (`wearCategory`, `wearAreas`, `wearExcludes`, comma separated); wearables
// exported without them take the defaults below.

export const wearCategories = Object.freeze([
  { id: 'top', label: '상의', areas: ['torso'] },
  { id: 'bottom', label: '하의', areas: ['legs'] },
  { id: 'outer', label: '외투', areas: ['outer', 'torso'] },
  // Accessories cover only themselves unless they name an area.
  { id: 'accessory', label: '액세서리', areas: null },
])
const byId = new Map(wearCategories.map((c) => [c.id, c]))

// Wearables of models made before the custom properties, by wearable ID.
const known = Object.freeze({
  'ivory-shirt': { category: 'top' },
  'crew-tee': { category: 'top' },
  // The first suit's jacket was cut to go over its separate shirt.
  'navy-blazer': { category: 'outer', areas: ['outer'] },
  'blue-overshirt': { category: 'outer' },
  // The suit top holds its tie as well.
  'navy-suit': { category: 'outer', areas: ['outer', 'torso', 'neck'] },
  'navy-slacks': { category: 'bottom' },
  slacks: { category: 'bottom' },
  'green-track-pants': { category: 'bottom' },
  'burgundy-tie': { category: 'accessory', areas: ['neck'] },
  'plum-shades': { category: 'accessory', areas: ['eyes'] },
  'baseball-cap': { category: 'accessory', areas: ['head'] },
  'rolled-towel': { category: 'accessory', areas: ['head'] },
  flower: { category: 'accessory', areas: ['head'] },
  cape: { category: 'outer', areas: ['back'] },
})

const list = (value) =>
  (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((v) => String(v).trim().slice(0, 40))
    .filter(Boolean)

/**
 * The category, areas and exclusions of wearable `id` from its node's custom
 * properties `extras`, else the defaults for known wearables, else an
 * accessory covering only itself.
 */
export function wearSlot(id, extras = {}) {
  const base = known[id] ?? {}
  const category = byId.has(extras.wearCategory)
    ? extras.wearCategory
    : (base.category ?? 'accessory')
  const areas = list(extras.wearAreas)
  return {
    category,
    areas: areas.length
      ? areas
      : (base.areas ?? byId.get(category).areas ?? [id]),
    excludes: list(extras.wearExcludes).length
      ? list(extras.wearExcludes)
      : (base.excludes ?? []),
  }
}

/** A wearable from the library with its slot filled in, for older entries. */
export const slotted = (w) =>
  w.category && w.areas ? w : { ...w, ...wearSlot(w.id) }

const clash = (a, b) =>
  a.id !== b.id &&
  (a.areas.some((area) => b.areas.includes(area)) ||
    a.excludes.includes(b.id) ||
    b.excludes.includes(a.id))

/**
 * Puts on wearable `id` over `worn` (IDs) from the model's `wearables`.
 * Returns the new list and the IDs taken off because they clash with it.
 */
export function dressWith(worn, id, wearables) {
  const all = wearables.map(slotted)
  const item = all.find((w) => w.id === id)
  if (!item) throw Error('이 모델에 없는 옷입니다: ' + id)
  const removed = worn.filter((other) => {
    const w = all.find((x) => x.id === other)
    return w && clash(item, w)
  })
  return {
    wear: [...worn.filter((x) => x !== id && !removed.includes(x)), id],
    removed,
  }
}
