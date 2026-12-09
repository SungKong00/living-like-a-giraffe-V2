import test from 'node:test'
import assert from 'node:assert/strict'
import { characterAssets } from '../web/characters/assets.js'
import { screenPolicy } from '../web/characters/policy.js'

const turn = () => new Promise((resolve) => setImmediate(resolve))
const catalog = (models, motions = []) => ({
  models: Object.entries(models).map(([id, file]) => ({ id, file })),
  motions,
})

test('공유 파일은 장면에서 한번만 읽고 마지막 인스턴스가 반환된 뒤 해제한다', async () => {
  const loaded = []
  const freed = []
  const assets = characterAssets(null, {
    load: async (file) => {
      loaded.push(file)
      return { dispose: () => freed.push(file) }
    },
  })
  assets.setLibrary(catalog({ a: 'old', b: 'old' }))
  for (let i = 0; i < 20; i++) assert.equal(assets.info('a').file, 'old')
  assert.deepEqual(loaded, [])
  assert.equal(assets.acquireModel('arbitrary-file'), null)
  const a = assets.acquireModel('a')
  const b = assets.acquireModel('b')
  assert.equal(await a.ready, await b.ready)
  assert.deepEqual(loaded, ['old'])
  assets.setLibrary(catalog({ a: 'new' }))
  a.release()
  a.release()
  assert.deepEqual(freed, [])
  assert.ok(b.container)
  b.release()
  assert.deepEqual(freed, ['old'])
  const again = assets.acquireModel('a')
  await again.ready
  again.release()
  assert.equal(assets.stats().ready, 1)
  assert.deepEqual(freed, ['old'])
  assets.dispose()
  assert.deepEqual(freed, ['old', 'new'])
})

test('대기 중 승격과 취소, 캐시 적중과 장면 종료는 중복 요청이나 콜백을 만들지 않는다', async () => {
  const started = [], freed = [], finish = {}, settled = []
  const assets = characterAssets(null, {
    concurrency: 2,
    onModelSettled: () => settled.push(true),
    load(file) {
      started.push(file)
      return new Promise((resolve) => {
        finish[file] = () => resolve({ dispose: () => freed.push(file) })
      })
    },
  })
  assets.setLibrary(catalog({ a: 'A', b: 'B', c: 'C', d: 'D' }))
  const a = assets.acquireModel('a', 'nearby')
  const b = assets.acquireModel('b', 'nearby')
  const c = assets.acquireModel('c', 'visible')
  const d = assets.acquireModel('d', 'nearby')
  b.prioritize('immediate')
  d.release()
  assert.equal(await d.ready, null)
  assert.deepEqual(started, ['B', 'C'])
  finish.B()
  await b.ready
  await turn()
  assert.deepEqual(started, ['B', 'C', 'A'])
  const otherB = assets.acquireModel('b')
  assert.equal(await otherB.ready, b.container)
  assets.dispose()
  finish.A()
  finish.C()
  assert.equal(await a.ready, null)
  assert.equal(await c.ready, null)
  assert.equal(a.container, null)
  assert.deepEqual(new Set(freed), new Set(['A', 'B', 'C']))
  assert.equal(settled.length, 1)
})

test('동작 파일은 등록된 별칭만 따라가며 모르는 파일이나 실패를 반복 요청하지 않는다', async () => {
  const requests = []
  const assets = characterAssets(null, {
    load: async (file) => {
      requests.push(file)
      if (file === 'broken') throw Error('잠시 받을 수 없음')
      return { animationGroups: [{ name: 'pose/a' }, { name: 'pose/b' }], dispose() {} }
    },
  })
  assets.setLibrary(catalog({}, [{ id: 'registered', file: 'hash' }, { id: 'broken' }]))
  const set = assets.motionSet(['registered/pose/a', 'unknown/pose/a', 'registered/pose/b'])
  const use = set.acquire()
  assert.deepEqual((await use.ready).map((x) => x?.name), ['pose/a', undefined, 'pose/b'])
  use.release()
  for (let i = 0; i < 10; i++) {
    const failed = assets.motionSet(['broken/pose/a']).acquire()
    assert.deepEqual(await failed.ready, [null])
    failed.release()
  }
  assert.deepEqual(requests, ['hash', 'broken'])
  assets.dispose()
})

test('방문자는 화면과 가까운 대상만 앞당기되 화면으로 걸어들어올 경로를 누락하지 않는다', () => {
  const world = { onScreen: ({ x }, margin) => x <= margin }
  const visitor = screenPolicy(world, { stream: true })
  const at = (x, extra) => ({ place: { x }, height: 2, ...extra })
  assert.equal(visitor.loadPriority(at(1)), 'visible')
  assert.equal(visitor.loadPriority(at(3)), 'nearby')
  assert.equal(visitor.loadPriority(at(12)), null)
  assert.equal(visitor.loadPriority(at(12, { walking: true })), 'nearby')
  assert.equal(visitor.loadPriority(at(12, { selected: true })), 'immediate')
  assert.equal(screenPolicy(world).loadPriority(at(12)), 'visible')
})
