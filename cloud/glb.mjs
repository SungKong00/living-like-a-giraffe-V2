import { embeddedGLB } from '../shared/embedded-glb.mjs'
// A helper may only return the embedded, self-contained visitor model for its snapshot.
export function validateResult(bytes, rooms, items) {
  const invalid = () => {
    throw Error('이 개정의 방과 가구를 포함한 GLB가 필요합니다.')
  }
  const doc = embeddedGLB(bytes, invalid)
  if (!doc.meshes?.length) invalid()
  const ids = (key) =>
    doc.nodes
      .map((n) => n.extras?.[key])
      .filter(Boolean)
      .sort()
  const same = (actual, expected) =>
    JSON.stringify(actual) === JSON.stringify(expected.map((r) => r.id).sort())
  if (!same(ids('roomId'), rooms) || !same(ids('itemId'), items)) invalid()
}
