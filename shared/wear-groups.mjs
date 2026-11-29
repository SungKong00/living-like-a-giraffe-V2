import { slotted } from './wear-slots.mjs'

// Labels decorate the model's slots. A newly registered slot does not need a
// label here to appear, and secondary slots still apply to fitting conflicts.
const labels = new Map([
  ['head', '모자 · 머리 장식'],
  ['hair', '가발'],
  ['face-hair', '수염'],
  ['horn', '뿔 장식'],
  ['eyes', '안경'],
  ['ears', '귀 장식 · 헤드셋'],
  ['neck', '목 장식'],
  ['tie', '넥타이'],
  ['hands', '손 장식'],
  ['back', '등 장식'],
])

export function accessoryGroups(wearables) {
  const grouped = new Map()
  for (const item of wearables) {
    const { category, areas } = slotted(item)
    if (category !== 'accessory') continue
    const primary = areas[0]
    const id = primary && primary !== item.id ? primary : ''
    if (!grouped.has(id))
      grouped.set(id, {
        id,
        label: labels.get(id) ?? (id || '기타 액세서리'),
        items: [],
      })
    grouped.get(id).items.push(item)
  }
  return [...grouped.values()].sort(
    (a, b) =>
      Number(!a.id) - Number(!b.id) || a.label.localeCompare(b.label, 'ko'),
  )
}
