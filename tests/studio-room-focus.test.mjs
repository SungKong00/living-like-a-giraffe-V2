import test from 'node:test'
import assert from 'node:assert/strict'
import { studioRoomFocus } from '../web/studio-room-focus.js'
import { screenPolicy } from '../web/characters/policy.js'

test('scope is reversible, excludes neighboring and nested rooms, and follows edited parents', () => {
  const roof = {}, other = { parent: roof }, helper = {}
  const cast = { parent: roof }, animal = { parent: cast }, chair = { parent: other }
  const focus = studioRoomFocus(new Map([['roof', roof], ['other', other]]))
  const base = { data: [helper, animal, chair], length: 3 }
  assert.equal(focus.candidates(base), base)
  assert.equal(focus.set('missing'), false)
  assert.equal(focus.set('roof'), true)
  assert.deepEqual(focus.candidates(base).data, [helper, animal])
  assert.equal(focus.candidates(base), focus.candidates(base))
  assert.equal(focus.shows(chair), false)
  cast.parent = other
  focus.invalidate()
  assert.deepEqual(focus.candidates(base).data, [helper])
  focus.set('other')
  assert.deepEqual(focus.candidates(base).data, base.data)
  focus.set(null)
  assert.equal(focus.candidates(base), base)
})

test('concentrated editor detail affects LOD, not visitor or scoped visibility', () => {
  const world = { onScreen: (_p, _r, room) => room === 'roof', pixelsPerMetre: () => 55 }
  const policy = screenPolicy(world, {lods:true})
  assert.equal(policy.shows(null,1,'roof'),true)
  assert.equal(policy.shows(null,1,'other'),false)
  assert.equal(policy.level(0),0)
  world.focusedRoom = 'roof'
  assert.equal(policy.level(0),1)
  world.focusedRoom = null
  assert.equal(policy.level(1),0)
})
