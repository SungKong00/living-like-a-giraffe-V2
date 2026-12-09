import test from 'node:test'
import assert from 'node:assert/strict'
import { sceneResolution } from '../web/scene-resolution.js'

test('연속 프레임으로만 해상도를 바꾸고 캐릭터 편집에서는 즉시 복원한다', () => {
  const scales = []
  const policy = sceneResolution((scale) => scales.push(scale))
  let now = 0
  const frames = (n, ms) => {
    for (let i = 0; i < n; i++) policy.frame((now += ms))
  }
  for (let i = 0; i < 50; i++) {
    policy.pause()
    frames(1, 1000)
  }
  assert.deepEqual(scales, [])
  frames(24, 50)
  policy.focus(true)
  policy.focus(false)
  frames(25, 16)
  assert.deepEqual(scales, [1.25, 1, 1.25, 1])
})
