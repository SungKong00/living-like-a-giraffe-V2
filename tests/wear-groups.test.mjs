import test from 'node:test'
import assert from 'node:assert/strict'
import { accessoryGroups } from '../shared/wear-groups.mjs'
import { dressWith } from '../shared/wear-slots.mjs'

test('groups accessories from model areas without changing what conflicts', () => {
  const hat = { id: 'baseball-cap' }
  const headset = {
    id: 'headset',
    category: 'accessory',
    areas: ['ears', 'head'],
    excludes: [],
  }
  const glasses = { id: 'plum-shades' }
  const custom = {
    id: 'bracelet',
    category: 'accessory',
    areas: ['wrist'],
    excludes: [],
  }
  const unknown = { id: 'charm' }
  const shirt = { id: 'crew-tee' }
  const catalog = [hat, headset, glasses, custom, unknown, shirt]
  const groups = new Map(accessoryGroups(catalog).map((g) => [g.id, g]))
  assert.deepEqual([...groups.keys()].sort(), [
    '',
    'ears',
    'eyes',
    'head',
    'wrist',
  ])
  assert.equal(groups.get('wrist').label, 'wrist')
  assert.deepEqual(groups.get('head').items, [hat])
  assert.deepEqual(groups.get('ears').items, [headset])
  assert.deepEqual(groups.get('').items, [unknown])
  assert.deepEqual(dressWith([hat.id, glasses.id], headset.id, catalog), {
    wear: [glasses.id, headset.id],
    removed: [hat.id],
  })
})
