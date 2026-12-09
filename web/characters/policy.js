// What a scene spends on its characters. The numbers that bound that work
// live in this file only, and nothing here knows what a motion or a route
// contains.
//
// A policy is { shows(place, reach), idleCheck, level(now) }. `shows` says
// whether a character standing at world point `place`, reaching `reach`
// metres from it, is on screen: only those get a pose. `idleCheck` is how
// many milliseconds may pass, while the scene sleeps, between two looks at
// where the walkers are. `level(now)` is the reduced level every character
// is drawn at (0 is the original), given the level in use now.

// Looks per second at walkers that might enter a sleeping scene.
const IDLE_CHECKS_PER_SECOND = 4

// Below this many pixels per metre characters are drawn at a reduced level.
// The view is orthographic, so every character is the same size on screen
// and one number sets the level for all of them.
const LEVEL_BELOW = Object.freeze({ 1: 30, 2: 8 })
// A level is kept this far past its boundary, so zooming across one does
// not flicker between two levels.
const LEVEL_HOLD = 0.1
const LOAD_SURVEY_MS = 100
const NEARBY_REACH = 2.5

/**
 * The reduced level for `pixelsPerMetre`, given the level in use `now`:
 * the level changes only once the zoom is 10% past the boundary it crosses.
 */
export function levelFor(pixelsPerMetre, now = 0) {
  const at = (scale) =>
    pixelsPerMetre < LEVEL_BELOW[2] * scale
      ? 2
      : pixelsPerMetre < LEVEL_BELOW[1] * scale
        ? 1
        : 0
  // Coarser only when clearly below a boundary, finer only when clearly
  // above one.
  const coarser = at(1 - LEVEL_HOLD)
  const finer = at(1 + LEVEL_HOLD)
  return now < coarser ? coarser : now > finer ? finer : now
}

/**
 * Characters on screen move, on every device and however many there are.
 * A character's own height is the margin around the screen, so one that
 * walks in is already moving when its first limb shows. With `lods` the
 * characters are drawn at the reduced level their size on screen allows;
 * without, always as the original.
 */
export function screenPolicy(world, { lods = false, budget = false, stream = false } = {}) {
  return Object.freeze({
    shows: (place, reach, roomNode) => world.onScreen(place, reach, roomNode),
    idleCheck: 1000 / IDLE_CHECKS_PER_SECOND,
    detail: lods && budget ? detailAllocation() : null,
    loadSurvey: stream ? LOAD_SURVEY_MS : null,
    loadPriority({ place, height, room, walking, selected }) {
      if (selected) return 'immediate'
      if (!stream || world.onScreen(place, height, room)) return 'visible'
      // A walker can enter view from elsewhere. Its complete route is needed
      // to preserve stride and phase even if its starting point is off screen.
      if (walking || world.onScreen(place, Math.max(NEARBY_REACH, height * 2), room))
        return 'nearby'
      return null
    },
    level(now) {
      if (!lods) return 0
      const natural = levelFor(world.pixelsPerMetre(), now)
      return world.focusedRoom ? Math.max(1, natural) : natural
    },
  })
}

// Reference height used to express the established 8/30 px per metre
// thresholds in character pixels. Actual characters may be taller or shorter.
const DETAIL_REFERENCE = 3.82
const DETAIL_BUDGET = Object.freeze({
  slots: 3,
  exchangeGain: 1.15,
  holdMs: 300,
  sampleMs: 100,
})

/** Keep existing winners through small camera moves, without pinning a winner
 * that left the screen. Works only on detail selection, never animation. */
export function detailAllocation({
  slots,
  exchangeGain,
  holdMs,
  sampleMs,
} = DETAIL_BUDGET) {
  let previous = -Infinity
  let levels = new Map()
  let awarded = new Set()
  let candidate = new Map()
  let pending = null
  return {
    step(now, read) {
      if (now - previous < sampleMs) return null
      previous = now
      const next = new Map()
      const list = []
      const byId = new Map()
      for (const { id, pixels, centre, visible } of read()) {
        // Preserve the size hysteresis independently of the final slot result.
        const natural = levelFor(pixels / DETAIL_REFERENCE, levels.get(id) ?? 1)
        next.set(id, natural)
        if (!visible || natural !== 0) continue
        const score = pixels * (1 - 0.16 * Math.min(1, centre))
        const first = candidate.get(id) ?? now
        byId.set(id, first)
        list.push({ id, score, first })
      }
      levels = next
      candidate = byId
      list.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
      const winners = list.filter((item) => awarded.has(item.id))
      awarded = new Set(winners.map((item) => item.id))
      for (const item of list) {
        if (awarded.size >= slots) break
        if (now - item.first >= holdMs) awarded.add(item.id)
      }
      const weakest = list.filter((item) => awarded.has(item.id)).at(-1)
      const strongest = list.find((item) => !awarded.has(item.id))
      if (
        awarded.size === slots &&
        weakest &&
        strongest &&
        strongest.score >= weakest.score * exchangeGain
      ) {
        if (
          pending?.incoming !== strongest.id ||
          pending?.outgoing !== weakest.id
        )
          pending = { incoming: strongest.id, outgoing: weakest.id, since: now }
        if (now - pending.since >= holdMs) {
          awarded.delete(weakest.id)
          awarded.add(strongest.id)
          pending = null
        }
      } else pending = null
      return new Map(
        [...levels].map(([id, l]) => [
          id,
          awarded.has(id) ? 0 : Math.max(1, l),
        ]),
      )
    },
  }
}
