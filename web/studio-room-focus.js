// Studio-only filter. Room nodes and layout stay intact for guides, lighting,
// picking helpers and saves. Unscoped scene helpers (e.g. the studio floor) stay.
export function studioRoomFocus(rooms) {
  const ids = new Map([...rooms].map(([id, node]) => [node, id]))
  let room = null
  let cached
  function allows(id) {
    return room == null || id == null || id === room
  }
  function shows(node) {
    if (room == null) return true
    for (let n = node; n; n = n.parent) {
      if (ids.has(n)) return allows(ids.get(n))
    }
    return true
  }
  return {
    get room() {
      return room
    },
    set(id) {
      if (id != null && !rooms.has(id)) return false
      const next = id ?? null
      if (next === room) return false
      room = next
      cached = null
      return true
    },
    allows,
    shows,
    invalidate() {
      cached = null
    },
    // Babylon reuses the default candidate list. Do not mutate it; other
    // cameras and the single-character stage still own their own passes.
    candidates(base) {
      if (room == null) return base
      if (!cached || cached.source !== base.data || cached.size !== base.length) {
        const data = []
        for (let i = 0; i < base.length; i++) {
          const mesh = base.data[i]
          if (shows(mesh)) data.push(mesh)
        }
        cached = { source: base.data, size: base.length, list: { data, length: data.length } }
      }
      return cached.list
    },
  }
}
