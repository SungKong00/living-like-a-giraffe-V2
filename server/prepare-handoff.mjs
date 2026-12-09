import { createHash } from 'node:crypto'
import {
  handoffCandidate,
  requireApplicableHandoff,
} from './compare-handoff.mjs'
import { migrate, validate } from './layout.mjs'
import { reconcileHandoffCast } from './handoff-characters.mjs'
import { readHandoffTerrain } from './handoff-terrain.mjs'

export function hasHandoffImpact(impact) {
  return impact.removed.length > 0 || impact.stopped.length > 0
}

// One operation used by the review and apply routes. Both use the chosen
// furniture, not the furniture originally embedded in either Blender file.
export async function prepareHandoff(
  draft,
  result,
  expected,
  { catalog, editor, library },
) {
  requireApplicableHandoff(result, expected)
  const candidate = handoffCandidate(draft, result, expected.spots)
  const current = await catalog(result.model)
  const layout = migrate(candidate.layout)
  let impact = { removed: [], stopped: [] }
  if (layout.characters?.length) {
    const previous = await catalog(draft.model)
    const surviving = layout.characters.some((c) =>
      current.rooms.some((r) => r.id === c.room),
    )
    const after = await readHandoffTerrain(await editor(result.model), current)
    const before = !surviving
      ? null
      : draft.model === result.model
        ? after
        : await readHandoffTerrain(await editor(draft.model), previous)
    const next = reconcileHandoffCast(layout, {
      previous,
      current,
      before,
      after,
      model: result.model,
      previousLayout: draft.layout,
      library: surviving ? await library(layout) : { models: [] },
    })
    layout.characters = next.characters
    impact = next.impact
  }
  candidate.layout = validate(layout, current)
  const inspection = createHash('sha256')
    .update(
      JSON.stringify([
        result.model,
        result.revision,
        result.publication,
        candidate.layout,
        impact,
      ]),
    )
    .digest('hex')
  return { candidate, impact, inspection }
}

export function requireHandoffInspection(prepared, inspection) {
  if (
    (inspection !== undefined || hasHandoffImpact(prepared.impact)) &&
    inspection !== prepared.inspection
  )
    throw Object.assign(
      Error('가져오기 검사 결과가 바뀌었습니다. 변경 내용을 다시 확인하세요.'),
      { status: 409 },
    )
}
