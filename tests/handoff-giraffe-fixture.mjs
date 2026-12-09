import { Document, NodeIO } from '@gltf-transform/core'

export const handoffIds = {
  old: '08010100-0000-4000-8000-000000000010',
  new: '08010100-0000-4000-8000-000000000011',
}
export const stand = {
  id: 'roof-giraffe',
  label: '옥상 기린',
  room: 'roof',
  position: [0, 0, 0],
  yaw: 0,
  scale: 0.5,
  wear: ['apron'],
}
export const walker = {
  ...stand,
  id: 'roof-walker',
  label: '옥상 산책',
  route: {
    mode: 'pingpong',
    points: [{ at: [0, 0] }, { at: [4, 0] }],
    walk: 'aaaaaaaaaaaaaaaa/걷기',
    idle: 'bbbbbbbbbbbbbbbb/대기',
    avoid: false,
  },
}
export const other = { ...stand, id: 'other-giraffe', room: 'other' }
export const tableAt = (x) => ({
  id: 'table',
  label: '컵 테이블',
  room: 'roof',
  kind: 'table',
  position: [x, 0, 0],
  rotation: [0, 0, 0, 1],
  scale: [1, 1, 1],
  color: 'original',
  finish: 'original',
})

export async function handoffScene({
  table = 5,
  roof = 'roof',
  shift = 0,
  shiftFloor = false,
  floorY = 0,
} = {}) {
  const doc = new Document()
  const buffer = doc.createBuffer()
  function square(name, radius, height) {
    const coords = [
      -radius,
      height,
      -radius,
      radius,
      height,
      -radius,
      radius,
      height,
      radius,
      -radius,
      height,
      -radius,
      radius,
      height,
      radius,
      -radius,
      height,
      radius,
    ]
    const pos = doc
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array(coords))
      .setBuffer(buffer)
    return doc
      .createNode(name)
      .setMesh(
        doc
          .createMesh()
          .addPrimitive(doc.createPrimitive().setAttribute('POSITION', pos)),
      )
  }
  const scene = doc.createScene('studio')
  const rooms = [{ id: 'other', label: '다른 방' }]
  scene.addChild(
    doc
      .createNode('other')
      .setExtras({ roomId: 'other' })
      .addChild(square('floor', 7, 0)),
  )
  const items = []
  if (roof) {
    rooms.push({ id: roof, label: '김장 옥상' })
    const room = doc
      .createNode('roof')
      .setTranslation([shift, 0, 0])
      .setExtras({ roomId: roof })
    const floor = square('floor', 7, floorY)
    if (shiftFloor) floor.setTranslation([-shift, 0, 0])
    scene.addChild(room.addChild(floor))
    if (roof === 'roof') {
      items.push(tableAt(table))
      room.addChild(
        doc
          .createNode('cups')
          .setTranslation([table, 0, 0])
          .setExtras({ itemId: 'table', kind: 'table' })
          .addChild(square('top', 0.5, 0.8)),
      )
    }
  }
  return {
    catalog: { rooms, items, sourceLights: [] },
    bytes: Buffer.from(await new NodeIO().writeBinary(doc)),
  }
}
