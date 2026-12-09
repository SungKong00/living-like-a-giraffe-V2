// One rigid Head socket per hair mesh; do not ship vertex weights or a second rig.
// Usage: node scripts/rigidify-clay-hair-kit.mjs skinned-export.glb socket-export.glb
import assert from 'node:assert/strict'
import { NodeIO } from '@gltf-transform/core'
import { prune, unpartition } from '@gltf-transform/functions'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { mat4 } from 'gl-matrix'
import { characterFileKind } from '../shared/character-import.mjs'

const [source, destination, expectedCount = 10] = process.argv.slice(2)
assert(source && destination && source !== destination, 'Use a separate socket-export path.')
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(source)
assert.equal(characterFileKind(doc), 'wearable')
const root = doc.getRoot()
const packed = root.getDefaultScene()
const parts = root.listNodes().filter(node => node.getMesh())
const inverse = mat4.create()
assert.equal(parts.length, Number(expectedCount))
for (const node of parts) {
  const primitive = node.getMesh().listPrimitives()[0]
  const joint = primitive.getAttribute('JOINTS_0')
  const weights = primitive.getAttribute('WEIGHTS_0')
  const headIndex = joint.getElement(0, [])[0]
  const head = node.getSkin().listJoints()[headIndex]
  assert.equal(head.getName(), 'ClayGiraffe.Head')
  for (let i = 0; i < weights.getCount(); i++) {
    assert.equal(joint.getElement(i, [])[0], headIndex)
    assert.deepEqual(weights.getElement(i, []), [1, 0, 0, 0])
  }
  assert(mat4.invert(inverse, head.getWorldMatrix()))
  const local = mat4.multiply(mat4.create(), inverse, node.getWorldMatrix())
  node.getParentNode()?.removeChild(node)
  packed.addChild(node)
  node.setMatrix(local).setSkin(null).setExtras({ ...node.getExtras(), attachTo: 'Head' })
  primitive.setAttribute('JOINTS_0', null).setAttribute('WEIGHTS_0', null)
  console.log(node.getExtras().wearable, primitive.getIndices().getCount()/3)
}
for (const node of root.listNodes()) if (!node.getMesh()) node.dispose()
for (const skin of root.listSkins()) skin.dispose()
await doc.transform(prune(), unpartition())
assert.equal(root.listAnimations().length, 0)
await io.write(destination, doc)
