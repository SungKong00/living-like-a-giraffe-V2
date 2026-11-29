// Prints what the studio reads from a character GLB's wearables: category,
// areas, exclusions, colour parts and fit keys, and which garments clash.
// usage: node scripts/wear-facts.mjs model.glb
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { modelFacts } from '../shared/character-library.mjs'
import { dressWith } from '../shared/wear-slots.mjs'

const file = process.argv[2]
if (!file) throw Error('usage: node scripts/wear-facts.mjs model.glb')
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(file)
const { wearables } = modelFacts(doc)
if (!wearables.length)
  console.log('옷이 없습니다. Wear.<id> 노드나 wearable 속성을 확인하세요.')
for (const w of wearables) {
  const colors = (w.colorParts ?? (w.paint ? [{ label: '색' }] : []))
    .map((p) => p.label)
    .join(', ')
  const clashes = wearables
    .filter((o) => o.id !== w.id)
    .filter((o) => dressWith([o.id], w.id, wearables).removed.length)
    .map((o) => o.id)
  console.log(
    [
      w.id + ' · ' + w.label,
      '  분류 ' +
        w.category +
        ' · 영역 ' +
        w.areas.join(',') +
        (w.excludes.length ? ' · 제외 ' + w.excludes.join(',') : ''),
      '  색 ' +
        (colors || '없음') +
        ' · 사이즈 ' +
        (w.fits?.join(',') || '없음'),
      '  입으면 벗음 ' + (clashes.join(', ') || '없음'),
    ].join('\n'),
  )
}
