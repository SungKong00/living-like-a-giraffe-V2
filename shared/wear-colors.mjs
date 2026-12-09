// Old catalog entries and published sheets have a single paint descriptor.
export function wearColorParts(wearable) {
  if (wearable.colorParts) return wearable.colorParts
  return wearable.paint ? [{ ...wearable.paint, id: 'main', label: '색' }] : []
}

export const colorPartId = /^[a-z][a-z0-9_-]{0,39}$/
export const validColorPart = (key) =>
  typeof key === 'string' &&
  colorPartId.test(key) &&
  !Object.hasOwn(Object.prototype, key)

export function wearColor(value, part) {
  return typeof value === 'string'
    ? part === 'main'
      ? value
      : undefined
    : value?.[part]
}

// Keep the original scalar encoding for a single main colour. Editing another
// part promotes it to a map without losing the existing main colour.
export function withWearColor(previous, part, color) {
  if (
    !validColorPart(part) ||
    (color !== null && !/^#[0-9a-f]{6}$/.test(color))
  )
    throw new Error('의상 색 부위 또는 색 값이 잘못되었습니다.')
  const next =
    typeof previous === 'string' ? { main: previous } : { ...previous }
  if (color === null) delete next[part]
  else next[part] = color
  const keys = Object.keys(next)
  if (!keys.length) return null
  return keys.length === 1 && keys[0] === 'main' ? next.main : next
}
