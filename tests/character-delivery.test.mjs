import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { characterLibrary } from '../server/characters.mjs'
import { localCharacterDelivery } from '../server/character-delivery.mjs'
import { publicationRecipes } from '../shared/character-delivery.mjs'
import { displayLibrary } from '../shared/character-sheet.mjs'
import { characterProduct } from '../shared/character-product.mjs'
import { buildCharacter } from '../server/build-character.mjs'
import { riggedGiraffe } from './giraffe-fixture.mjs'

test('편집 원본, 동작 ID, 동시 요청과 캐시 재생성을 함께 보존한다', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'riragi-character-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const catalog = characterLibrary(dir, { builtin: null, biped: null })
  const original = await riggedGiraffe({ wear: true })
  const { id, library } = await catalog.addModel(original, '테스트 기린')
  const files = localCharacterDelivery(dir, catalog)
  const [first, second] = await Promise.all([
    files.editor(library),
    files.editor(library),
  ])
  assert.deepEqual(first, second)
  assert.deepEqual(await fs.readFile(catalog.file(id)), Buffer.from(original))
  assert.equal(first.models[0].file, library.models[0].file)
  assert.equal(first.models[0].bytes, original.byteLength)
  assert.deepEqual(first.models[0].lods, library.models[0].lods)
  const drawing = displayLibrary(first)
  const model = drawing.models[0]
  assert.notEqual(model.file, id)
  assert.notEqual(drawing.motions[0].file, model.file)
  assert.equal(first.motions[0].id, id)
  await fs.unlink(catalog.file(model.file))
  assert.deepEqual(
    await localCharacterDelivery(dir, catalog).editor(library),
    first,
  )
  const layout = {
    characters: [
      { model: id, wear: [] },
      { model: id, wear: ['cape'], route: { walk: id + '/Idle', points: [] } },
    ],
    defaults: { character: { motion: id + '/Idle' } },
  }
  const fixed = await catalog.sheet(layout)
  assert.deepEqual(publicationRecipes(fixed, layout), [
    { kind: 'model', source: id, wear: ['cape'] },
    { kind: 'motion', source: id, clips: ['Idle'] },
  ])
  const sheet = await files.publish(layout, fixed)
  assert.ok(sheet.models[id].wearables.some((w) => w.id === 'cape'))
  assert.equal(sheet.files.length, 2)
  assert.ok(!sheet.files.includes(id))
  const oldFiles = [...sheet.files]
  layout.characters[1].wear = []
  const next = await files.publish(layout, fixed)
  assert.notEqual(next.models[id].file, sheet.models[id].file)
  assert.deepEqual(next.models[id].wearables, [])
  assert.ok(oldFiles.every((id) => catalog.file(id)))
})

test('두발 기린의 새 축소 단계는 같은 스킨을 쓰고 세부 단계의 삼각형 수를 줄인다', async () => {
  const source = await fs.readFile(
    'assets-source/characters/riragi-clay/riragi-biped.glb',
  )
  const recipe = { kind: 'model', source: 'riragi-biped', wear: null }
  const bytes = Buffer.from(await buildCharacter(source, recipe))
  const { lods } = characterProduct(bytes, recipe)
  assert.throws(() => characterProduct(bytes, { ...recipe, wear: [] }))
  const doc = JSON.parse(
    bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)),
  )
  const nodes = new Map(doc.nodes.map((n) => [n.name, n]))
  const indices = (n) =>
    doc.meshes[n.mesh].primitives.reduce(
      (s, p) => s + doc.accessors[p.indices].count,
      0,
    )
  assert.ok(lods.some((l) => l.level === 2))
  for (const l of lods) {
    const original = nodes.get(l.of),
      reduced = nodes.get(l.node)
    assert.equal(original.skin, reduced.skin)
    assert.ok(
      indices(reduced) <=
        [original, ...(l.covers ?? []).map((name) => nodes.get(name))].reduce(
          (sum, n) => sum + indices(n),
          0,
        ),
    )
  }
  assert.ok(
    lods.some((l) => indices(nodes.get(l.node)) < indices(nodes.get(l.of))),
  )
})

test('폴더 원본을 등록하고 손상된 결과를 점검·복구하며 원본 덮어쓰기를 구분한다', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'riragi-check-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const catalog = characterLibrary(dir, { builtin: null, biped: null })
  const files = localCharacterDelivery(dir, catalog)
  const bytes = await riggedGiraffe()
  const name = '새 기린.glb'
  await fs.writeFile(path.join(dir, name), bytes)
  await fs.symlink(path.join(dir, name), path.join(dir, '연결.glb'))
  const empty = await files.checkEditor()
  assert.deepEqual(empty.folderFiles, [name])
  assert.equal(empty.library.models.length, 0)
  await assert.rejects(catalog.importFolderFile('../새 기린.glb'))
  await assert.rejects(catalog.importFolderFile('연결.glb'))
  const { id } = await catalog.importFolderFile(name)
  await assert.rejects(catalog.importFolderFile(id + '.glb'))
  const { library } = await files.checkEditor()
  assert.deepEqual(library.optimization, { ready: 2, total: 2 })
  const target = catalog.file(library.models[0].display.file)
  const healthy = await fs.readFile(target)
  const broken = Buffer.from(healthy)
  broken[broken.length - 1] ^= 1
  await fs.writeFile(target, broken)
  assert.equal((await files.checkEditor()).ready, true)
  assert.deepEqual(await fs.readFile(target), healthy)
  const originalTime = (await fs.stat(target)).mtimeMs
  assert.equal((await files.checkEditor()).ready, true)
  assert.equal((await fs.stat(target)).mtimeMs, originalTime)
  const layout = { characters: [{ model: id, wear: [] }] }
  const cast = await files.publish(layout)
  await fs.unlink(catalog.file(cast.files[0]))
  assert.equal(files.castAvailable(cast), false)
  assert.deepEqual(await files.publish(layout), cast)
  assert.equal(files.castAvailable(cast), true)
  await fs.writeFile(catalog.file(id), 'changed')
  const invalid = await files.checkEditor()
  assert.equal(invalid.ready, false)
  assert.match(invalid.library.optimization.errors[0], /원본/)
  await assert.rejects(files.publish(layout), /원본/)
  assert.equal((await catalog.importFolderFile(name)).id, id)
  assert.deepEqual(await fs.readFile(catalog.file(id)), Buffer.from(bytes))
  assert.equal((await files.checkEditor()).ready, true)
  assert.deepEqual(await files.publish(layout), cast)
})

test('동작 파일이 바뀌어도 같은 매핑 ID로 편집과 발행에서 새 동작을 사용한다', async () => {
  const { characterSheet } = await import('../shared/character-sheet.mjs')
  const { editorDelivery, publishedDelivery } = await import('../shared/character-delivery.mjs')
  const library = { models: [{ id: 'model', file: 'body' }], motions: [{ id: 'dance', file: 'replacement' }] }
  const layout = { characters: [{ model: 'model', motion: 'dance/Side step' }] }
  const sheet = characterSheet(layout, library)
  const result = r => ({ file: 'optim-' + r.source })
  assert.equal(editorDelivery(library, result).motions[0].display.file, 'optim-replacement')
  assert.deepEqual(publicationRecipes(sheet, layout), [
    { kind: 'model', source: 'body', wear: [] },
    { kind: 'motion', source: 'replacement', clips: ['Side step'] },
  ])
  assert.deepEqual(publishedDelivery(sheet, layout, result).motionFiles, { dance: 'optim-replacement' })
})
