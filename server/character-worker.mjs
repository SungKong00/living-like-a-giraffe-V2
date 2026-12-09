import { parentPort, workerData } from 'node:worker_threads'
import fs from 'node:fs/promises'
import { buildCharacter } from './build-character.mjs'

const output = await buildCharacter(
  await fs.readFile(workerData.source),
  workerData.recipe,
)
parentPort.postMessage(output, [output.buffer])
