import { embeddedGLB } from './embedded-glb.mjs'
import { recipeKey } from './character-delivery.mjs'
// Validate the helper's envelope before publishing its content hash. Reading
// the JSON chunk needs no mesh decoder on Cloudflare.
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { characterLevels } from './character-levels.mjs'

export function characterProduct(input, recipe) {
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  const invalid = () => {
    throw Object.assign(Error('올바른 캐릭터 전달용 GLB가 아닙니다.'), {
      status: 422,
    })
  }
  const doc = embeddedGLB(bytes, invalid)
  if (
    !Array.isArray(doc.scenes) ||
    !Array.isArray(doc.nodes) ||
    !doc.nodes.every((n) => n && typeof n === 'object')
  )
    invalid()
  const stamp = doc.scenes?.[doc.scene ?? 0]?.extras?.characterDelivery
  if (stamp !== recipeKey(recipe)) invalid()
  const file = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
  if (recipe.kind === 'motion') {
    if (doc.meshes?.length || !doc.animations?.length) invalid()
    const names = doc.animations.map((a) => a?.name)
    if (
      recipe.clips &&
      (names.length !== recipe.clips.length ||
        recipe.clips.some((n) => !names.includes(n)))
    )
      invalid()
    return { file }
  }
  if (!doc.meshes?.length || !doc.skins?.length || doc.animations?.length)
    invalid()
  const { lods } = characterLevels(
    (doc.nodes ?? []).filter((n) => n.mesh !== undefined),
  )
  return { file, lods, bytes: bytes.length }
}
