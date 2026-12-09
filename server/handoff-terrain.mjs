// Read only the spatial data from the same immutable editor asset shown in Studio.
import { WebIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from './vendor/meshoptimizer/decoder.mjs'
import { mat4, vec3 } from 'gl-matrix'
import { CELL, surfaceHeights, walkMap } from '../shared/route-terrain.mjs'
import { embeddedGLB } from '../shared/embedded-glb.mjs'

const sceneError = (message) => Object.assign(Error(message), { status: 422 })
const near = (a, b, tolerance) =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tolerance)

export async function readHandoffTerrain(bytes, catalog) {
  const invalid = () => {
    throw sceneError(
      '방의 지형 정보를 읽지 못했습니다. Blender 파일을 다시 검사하세요.',
    )
  }
  try {
    embeddedGLB(bytes, invalid)
    await MeshoptDecoder.ready
    const document = await new WebIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
      .readBinary(bytes)
    const root = document.getRoot()
    const rooms = new Map(),
      items = new Map(),
      kinds = new Map()
    const seen = new Set()
    const visit = (node) => {
      if (seen.has(node)) return
      seen.add(node)
      const { roomId, itemId, kind } = node.getExtras()
      if (roomId) {
        if (rooms.has(roomId)) invalid()
        rooms.set(roomId, node)
      }
      if (itemId) {
        if (items.has(itemId)) invalid()
        items.set(itemId, node)
        if (!kinds.has(kind)) kinds.set(kind, node)
      }
      for (const child of node.listChildren()) visit(child)
    }
    // Match the glTF loader's default scene, not unrelated objects in the file.
    const scene = root.getDefaultScene() ?? root.listScenes()[0]
    for (const node of scene.listChildren()) visit(node)
    if (
      rooms.size !== catalog.rooms.length ||
      !catalog.rooms.every((r) => rooms.has(r.id)) ||
      items.size !== catalog.items.length ||
      !catalog.items.every((i) => items.get(i.id)?.getExtras().kind === i.kind)
    )
      invalid()

    const trianglesOf = (owner, skipItems, landmarks) => {
      const into = mat4.invert(mat4.create(), owner.getWorldMatrix())
      if (!into) invalid()
      const triangles = []
      const point = vec3.create(),
        transformed = vec3.create()
      const walk = (node) => {
        if (
          node !== owner &&
          (node.getExtras().roomId || (skipItems && node.getExtras().itemId))
        )
          return
        const matrix = mat4.multiply(mat4.create(), into, node.getWorldMatrix())
        const primitives = node.getMesh()?.listPrimitives() ?? []
        if (
          landmarks &&
          primitives.length &&
          node !== owner &&
          node.getName()
        ) {
          const name = node.getName()
          landmarks.set(name, landmarks.has(name) ? null : matrix)
        }
        for (const p of primitives) {
          const position = p.getAttribute('POSITION')
          const indices = p.getIndices()
          const count = (indices ?? position)?.getCount()
          if (!position || p.getMode() !== 4 || !count || count % 3) invalid()
          for (let q = 0; q < count; q++) {
            const index = indices ? indices.getScalar(q) : q
            if (
              !Number.isInteger(index) ||
              index < 0 ||
              index >= position.getCount()
            )
              invalid()
            position.getElement(index, point)
            vec3.transformMat4(transformed, point, matrix)
            if (!transformed.every(Number.isFinite)) invalid()
            triangles.push(...transformed)
            if (triangles.length > 2_700_000) invalid()
          }
        }
        for (const child of node.listChildren()) walk(child)
      }
      walk(owner)
      return triangles
    }
    const bounds = (triangles) => {
      const min = [Infinity, Infinity, Infinity],
        max = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < triangles.length; i += 3)
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], triangles[i + k])
          max[k] = Math.max(max[k], triangles[i + k])
        }
      return { min, max }
    }
    const maps = new Map(),
      boxes = new Map()
    const floor = (id) => {
      if (maps.has(id)) return maps.get(id)
      const room = rooms.get(id)
      if (!room) return null
      const landmarks = new Map()
      const triangles = trianglesOf(room, true, landmarks)
      const { min, max } = bounds(triangles)
      const stable = (v) => Math.round(v * 10000) / 10000
      const origin = [stable(min[0]), stable(min[2])]
      const columns = Math.ceil((stable(max[0]) - origin[0]) / CELL)
      const rows = Math.ceil((stable(max[2]) - origin[1]) / CELL)
      if (
        columns <= 0 ||
        rows <= 0 ||
        !Number.isFinite(columns * rows) ||
        columns * rows > 100000
      )
        throw sceneError(
          `${catalog.rooms.find((r) => r.id === id)?.label ?? id}의 바닥을 검사할 수 없습니다. 방 형상을 확인하세요.`,
        )
      const grid = { origin, cell: CELL, columns, rows }
      const heights = surfaceHeights(triangles, grid)
      const sampled = {
        grid,
        heights,
        landmarks,
        map: walkMap({ ...grid, heights }),
      }
      maps.set(id, sampled)
      return sampled
    }
    return {
      frame: (id) => rooms.get(id)?.getWorldMatrix(),
      floor,
      itemBox(kind) {
        if (!boxes.has(kind)) {
          const node = kinds.get(kind)
          if (!node) invalid()
          const geometry = trianglesOf(node, false)
          if (!geometry.length) invalid()
          boxes.set(kind, bounds(geometry))
        }
        return boxes.get(kind)
      },
    }
  } catch (e) {
    if (e.status === 422) throw e
    invalid()
  }
}

// Local shapes that still agree after the root moved mean the room itself
// moved. A changed origin alone changes the coordinates of the floor samples.
export function sameRoomFrame(id, before, after) {
  if (near(before.frame(id), after.frame(id), 0.001)) return true
  const a = before.floor(id),
    b = after.floor(id)
  if (
    a.grid.rows !== b.grid.rows ||
    a.grid.columns !== b.grid.columns ||
    !near(a.grid.origin, b.grid.origin, 0.015)
  )
    return false
  const matched = [...a.landmarks].flatMap(([name, matrix]) => {
    const next = b.landmarks.get(name)
    return matrix && next ? [[matrix, next]] : []
  })
  return (
    matched.length > 0 &&
    matched.every(([matrix, next]) => near(matrix, next, 0.015)) &&
    a.heights.some(Number.isFinite) &&
    a.heights.every(
      (h, i) =>
        (Number.isNaN(h) && Number.isNaN(b.heights[i])) ||
        Math.abs(h - b.heights[i]) <= 0.03,
    )
  )
}
