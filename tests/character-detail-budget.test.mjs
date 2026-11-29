import assert from 'node:assert/strict'
import test from 'node:test'
import { detailAllocation, screenPolicy } from '../web/characters/policy.js'

const item = (id, pixels = 150, centre = 0, visible = true) => ({
  id,
  pixels,
  centre,
  visible,
})
const originals = (levels) =>
  [...levels]
    .filter(([, level]) => level === 0)
    .map(([id]) => id)
    .sort()

test('close crowd keeps moving but reserves original detail for three visible actors', () => {
  const budget = detailAllocation()
  const cast = () => [
    ...Array.from({ length: 12 }, (_, i) => item('c' + i, 180 - i)),
    item('out', 500, 0, false),
    item('far', 24),
  ]
  assert.deepEqual(originals(budget.step(0, cast)), [])
  assert.deepEqual(originals(budget.step(300, cast)), ['c0', 'c1', 'c2'])
  const rest = budget.step(400, cast)
  assert.equal(rest.get('far'), 2)
  assert.equal(rest.get('c11'), 1)
  assert.notEqual(rest.get('out'), 0)
})

test('small oscillations keep slots; sustained major gain swaps once; leaving screen frees a slot', () => {
  const budget = detailAllocation()
  let visible = true,
    challenger = 145
  const cast = () => [
    item('A', 170, 0, visible),
    item('B', 169),
    item('C', 168),
    item('D', challenger),
  ]
  budget.step(0, cast)
  assert.deepEqual(originals(budget.step(300, cast)), ['A', 'B', 'C'])
  challenger = 181
  assert.deepEqual(originals(budget.step(700, cast)), ['A', 'B', 'C'])
  challenger = 210
  assert.deepEqual(originals(budget.step(800, cast)), ['A', 'B', 'C'])
  assert.equal(
    budget.step(835, () => {
      throw Error('camera sampled twice')
    }),
    null,
  )
  assert.deepEqual(originals(budget.step(1000, cast)), ['A', 'B', 'C'])
  assert.deepEqual(originals(budget.step(1100, cast)), ['A', 'B', 'D'])
  visible = false
  assert.deepEqual(originals(budget.step(1200, cast)), ['B', 'C', 'D'])
})

test('visitor policy opts into a budget but editor keeps its separate focus and detail', () => {
  const world = { onScreen: () => true, pixelsPerMetre: () => 60 }
  assert.equal(screenPolicy(world, { lods: true }).detail, null)
  assert.equal(screenPolicy(world, { lods: true }).level(0), 0)
  assert.ok(screenPolicy(world, { lods: true, budget: true }).detail)
  assert.equal(screenPolicy(world, { budget: true }).detail, null)
})
