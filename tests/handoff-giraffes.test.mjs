import test from 'node:test'
import assert from 'node:assert/strict'
import { compareHandoff } from '../server/compare-handoff.mjs'
import {
  prepareHandoff,
  requireHandoffInspection,
} from '../server/prepare-handoff.mjs'
import {
  handoffIds,
  handoffScene,
  walker,
  stand,
  other,
  tableAt,
} from './handoff-giraffe-fixture.mjs'

async function setup(options, characters = [walker, other], webTable = 5) {
  const original = await handoffScene()
  const incoming = await handoffScene(options)
  const model = handoffIds.new
  const draft = {
    id: 'draft',
    model: handoffIds.old,
    layout: { items: [tableAt(webTable)], characters, spots: [], pages: [] },
  }
  const published = {
    ...draft,
    id: 'published',
    layout: { ...draft.layout, items: original.catalog.items },
  }
  const inputs = {
    catalog: (id) => (id === model ? incoming : original).catalog,
    editor: (id) => (id === model ? incoming : original).bytes,
    library: () => ({ models: [], motions: [] }),
  }
  return {
    draft,
    inputs,
    prepare: async (choices, editor = inputs.editor) => {
      const result = compareHandoff(
        model,
        incoming.catalog,
        published,
        original.catalog,
        draft,
        published,
        choices,
      )
      return prepareHandoff(draft, result, result, { ...inputs, editor })
    },
  }
}

test('unchanged room or confirmed whole-room move preserves authored routes', async () => {
  for (const options of [{}, { shift: 3 }]) {
    const { prepare } = await setup(options)
    const p = await prepare()
    assert.deepEqual(p.impact, { removed: [], stopped: [] })
    assert.deepEqual(p.candidate.layout.characters[0].route, walker.route)
  }
})

test('new mid-route obstacle removes the route but leaves the outfit and idle', async () => {
  const { prepare, draft } = await setup({ table: 2 })
  const p = await prepare()
  assert.deepEqual(p.impact.stopped, [{ id: walker.id, label: walker.label }])
  assert.equal(p.candidate.layout.characters[0].route, undefined)
  assert.equal(p.candidate.layout.characters[0].motion, walker.route.idle)
  assert.deepEqual(p.candidate.layout.characters[0].wear, ['apron'])
  assert.deepEqual(draft.layout.characters[0], walker)
  assert.throws(() => requireHandoffInspection(p), { status: 409 })
  assert.doesNotThrow(() => requireHandoffInspection(p, p.inspection))
})

test('standing position blocked or floor lowered removes only the blocked placement', async () => {
  for (const options of [{ table: 0 }, { floorY: -1 }]) {
    const { prepare } = await setup(options, [stand, other])
    const p = await prepare()
    assert.deepEqual(
      p.impact.removed[0].characters.map((c) => c.id),
      [stand.id],
    )
    assert.equal(p.impact.removed[0].characters[0].reason, 'position')
    assert.deepEqual(p.candidate.layout.characters, [other])
  }
})

test('deleted room and same-label replacement both remove only old room placements', async () => {
  for (const roof of [null, 'new-roof']) {
    const { prepare } = await setup({ roof })
    const p = await prepare()
    assert.equal(p.impact.removed[0].label, '김장 옥상')
    assert.deepEqual(p.impact.removed[0].characters, [
      { id: walker.id, label: walker.label, reason: 'room' },
    ])
    assert.deepEqual(p.candidate.layout.characters, [other])
  }
})

test('missing geometry or origin-only edits fail safely instead of proposing deletion', async () => {
  const { prepare } = await setup({ shift: 3, shiftFloor: true })
  await assert.rejects(prepare(), /김장 옥상의 방 기준점/)
  const empty = await setup({})
  await assert.rejects(
    empty.prepare(undefined, () => Buffer.from('not GLB')),
    { status: 422 },
  )
})

test('the exact merged choice is part of confirmation even with the same three IDs', async () => {
  const { prepare } = await setup({ table: 0 }, [walker, other], 6)
  const web = await prepare({ 'table.position': 'web' })
  const file = await prepare({ 'table.position': 'file' })
  assert.equal(web.candidate.id, file.candidate.id)
  assert.equal(web.candidate.model, file.candidate.model)
  assert.equal(web.impact.removed.length, 0)
  assert.equal(file.impact.removed.length, 1)
  assert.throws(() => requireHandoffInspection(file, web.inspection), {
    status: 409,
  })
})
