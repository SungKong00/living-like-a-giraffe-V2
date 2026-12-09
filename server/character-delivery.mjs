import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { put, json, writeAtomic } from './world-files.mjs'
import {
  editorRecipes,
  editorDelivery,
  publicationRecipes,
  publishedDelivery,
  recipeKey,
} from '../shared/character-delivery.mjs'
import { characterProduct } from '../shared/character-product.mjs'

function convert(source, recipe) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL('./character-worker.mjs', import.meta.url),
      {
        workerData: { source, recipe },
        execArgv: [],
      },
    )
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', (code) => {
      if (code) reject(Error('캐릭터 변환 종료 · ' + code))
    })
  })
}

export function localCharacterDelivery(dir, catalog) {
  const cache = path.join(dir, 'delivery')
  const pending = new Map()
  let tail = Promise.resolve()
  // A manual check or bake also validates bytes. Ordinary catalog reads keep
  // the cheap existence check; all paths share the same converter and cache.
  async function result(recipe, checkedSources) {
    const key = recipeKey(recipe)
    const source = catalog.file(recipe.source)
    if (!source)
      throw Error('등록된 원본 파일이 없습니다. 원본을 다시 올려 주세요.')
    if (
      checkedSources &&
      /^[a-f0-9]{16}$/.test(recipe.source) &&
      !checkedSources.has(source)
    ) {
      const bytes = await fs.promises.readFile(source)
      if (
        createHash('sha256').update(bytes).digest('hex').slice(0, 16) !==
        recipe.source
      )
        throw Error(
          '등록 후 원본 내용이 바뀌었습니다. 자료실에서 해당 파일을 새 버전으로 올려 주세요.',
        )
      checkedSources.add(source)
    }
    const record = path.join(cache, key + '.json')
    try {
      const saved = json(record)
      const output = typeof saved?.file === 'string' && catalog.file(saved.file)
      if (output) {
        if (!checkedSources) return saved
        const valid = characterProduct(
          await fs.promises.readFile(output),
          recipe,
        )
        if (valid.file === saved.file) {
          if (JSON.stringify(saved) !== JSON.stringify(valid))
            put(record, valid)
          return valid
        }
      }
    } catch (error) {
      if (
        !(error instanceof SyntaxError) &&
        error.code !== 'ENOENT' &&
        error.status !== 422
      )
        throw error
    }
    if (!pending.has(key)) {
      const work = tail
        .then(async () => {
          const bytes = await convert(source, recipe)
          const product = characterProduct(bytes, recipe)
          writeAtomic(path.join(dir, product.file + '.glb'), bytes)
          put(record, product)
          return product
        })
        .finally(() => pending.delete(key))
      tail = work.catch(() => {})
      pending.set(key, work)
    }
    return pending.get(key)
  }
  async function editor(listing, checkedSources) {
    const known = new Map()
    const errors = []
    for (const recipe of editorRecipes(listing)) {
      try {
        known.set(recipeKey(recipe), await result(recipe, checkedSources))
      } catch (error) {
        const entries =
          recipe.kind === 'model' ? listing.models : listing.motions
        const entry = entries.find(
          (m) => (recipe.kind === 'model' ? m.file : m.id) === recipe.source,
        )
        errors.push((entry?.name ?? recipe.source) + ' · ' + error.message)
      }
    }
    const view = editorDelivery(listing, (r) => known.get(recipeKey(r)))
    if (errors.length) view.optimization.errors = errors
    return view
  }
  return {
    editor: (listing) => editor(listing),
    castAvailable(cast) {
      return (cast?.files ?? []).every((id) => {
        const file = catalog.file(id)
        if (!file) return false
        if (!/^[a-f0-9]{16}$/.test(id)) return true
        try {
          return createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16) === id
        } catch (error) {
          if (error.code === 'ENOENT') return false
          throw error
        }
      })
    },
    async checkEditor() {
      const library = await editor(await catalog.list(), new Set())
      return {
        ready: library.optimization.ready === library.optimization.total,
        library,
        folderFiles: catalog.folderFiles(),
      }
    },
    async publish(layout, fixed) {
      const sheet = fixed === undefined ? await catalog.sheet(layout) : fixed
      const products = new Map()
      const checked = new Set()
      for (const recipe of publicationRecipes(sheet, layout))
        products.set(recipeKey(recipe), await result(recipe, checked))
      return publishedDelivery(sheet, layout, (r) => products.get(recipeKey(r)))
    },
  }
}
