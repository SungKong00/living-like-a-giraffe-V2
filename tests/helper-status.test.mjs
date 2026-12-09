import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import test from 'node:test'
import {
  bridgeOrigin,
  legacyBridgeOrigin,
  publisherVersion,
} from '../shared/helper-connection.mjs'
import { pairedStatus } from '../web/helper-status.js'

test('현재 도우미를 우선하고 이전 포트에는 버전 확인만 보낸다', async () => {
  const secret = randomBytes(32)
  const calls = []
  let current = true
  const post = async (origin, route, data) => {
    calls.push({ origin, route, data })
    if (!current && origin === bridgeOrigin) throw Error('닫힌 포트')
    return {
      proof: createHmac('sha256', secret).update(data.challenge).digest('hex'),
      publisherVersion: origin === bridgeOrigin ? publisherVersion : '4',
    }
  }
  assert.equal(
    (await pairedStatus(secret.toString('hex'), 'job', post)).compatible,
    true,
  )
  assert.equal(calls.length, 1)
  current = false
  const legacy = await pairedStatus(secret.toString('hex'), 'job', post)
  assert.equal(legacy.compatible, false)
  assert.equal(legacy.status.publisherVersion, '4')
  const last = calls.at(-1)
  assert.equal(last.origin, legacyBridgeOrigin)
  assert.equal(last.route, '/status')
  assert.deepEqual(Object.keys(last.data), ['challenge'])
  assert.equal(
    await pairedStatus(randomBytes(32).toString('hex'), 'job', post),
    null,
  )
})

test('현재 포트라도 버전이 다르면 작업을 보낼 수 없다', async () => {
  const secret = randomBytes(32)
  const result = await pairedStatus(
    secret.toString('hex'),
    undefined,
    async (origin, route, { challenge }) => {
      assert.equal(origin, bridgeOrigin)
      return {
        publisherVersion: '4',
        proof: createHmac('sha256', secret).update(challenge).digest('hex'),
      }
    },
  )
  assert.equal(result.compatible, false)
})
