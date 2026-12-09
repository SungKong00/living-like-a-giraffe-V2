import { characterBody, characterHeight } from '../shared/character-body.mjs'
import {
  routeLine,
  routePath,
  routeTimeline,
} from '../shared/character-route.mjs'
import {
  CELL,
  HEIGHT_TOLERANCE,
  insideFootprint,
  itemFootprint,
  routeBasis,
} from '../shared/route-terrain.mjs'
import { sameRoomFrame } from './handoff-terrain.mjs'

const blocked = (message) => Object.assign(Error(message), { status: 422 })

export function reconcileHandoffCast(
  layout,
  { previous, current, before, after, library, model, previousLayout },
) {
  const rooms = new Map(current.rooms.map((r) => [r.id, r]))
  const oldRooms = new Map(previous.rooms.map((r) => [r.id, r]))
  const models = new Map(library.models.map((m) => [m.id, m]))
  const removed = new Map()
  const stopped = []
  const characters = []
  const checkedRooms = new Map()
  const remove = (c, reason) => {
    if (!removed.has(c.room))
      removed.set(c.room, {
        room: c.room,
        label: oldRooms.get(c.room)?.label ?? c.room,
        characters: [],
      })
    removed.get(c.room).characters.push({ id: c.id, label: c.label, reason })
  }
  for (const c of layout.characters ?? []) {
    if (!rooms.has(c.room)) {
      remove(c, 'room')
      continue
    }
    if (!checkedRooms.has(c.room)) {
      const room = rooms.get(c.room).label ?? c.room
      if (!oldRooms.has(c.room) || !sameRoomFrame(c.room, before, after))
        throw blocked(
          `${room}의 방 기준점이 달라 원래 자리를 확인할 수 없습니다. Blender에서 방 기준점을 확인하고 다시 올리세요.`,
        )
      const collider = (terrain, items) => {
        const floor = terrain.floor(c.room)
        if (!floor?.heights.some(Number.isFinite))
          throw blocked(
            `${room}의 바닥 정보를 확인할 수 없습니다. Blender에서 방 형상을 확인하고 다시 올리세요.`,
          )
        const boxes = items
          .filter((i) => i.room === c.room)
          .map((i) => itemFootprint(i, terrain.itemBox(i.kind)))
        return { map: floor.map.withItems(boxes), boxes }
      }
      checkedRooms.set(c.room, [
        collider(before, previousLayout.items),
        collider(after, layout.items),
      ])
    }
    const height = characterHeight(c, models.get(c.model ?? library.fallback))
    const body = characterBody(height)
    const [x, y, z] = c.position
    const [prior, next] = checkedRooms.get(c.room).map(({ map, boxes }) => ({
      ground: map.forBody(body, [x, z, y]),
      boxes,
    }))
    const canStand = (dx, dy, dz) => {
      const at = [x + dx, z + dz]
      const standsOn = (scene) => {
        const h = scene.ground.heightAt(...at)
        return h !== null && Math.abs(h - y - dy) <= HEIGHT_TOLERANCE
      }
      // The grid conservatively flags authored placements near stage props.
      // Never remove those on a no-op import. A new overlap or lost ground is
      // evidence of a regression even when the old grid already warned.
      if (standsOn(prior) && !standsOn(next)) return false
      if (prior.ground.clear(...at) && !next.ground.clear(...at)) return false
      const overlaps = (scene) =>
        scene.boxes.some((box) => insideFootprint(box, at))
      return !overlaps(next) || overlaps(prior)
    }
    if (!canStand(0, 0, 0)) {
      remove(c, 'position')
      continue
    }
    if (!c.route) {
      characters.push(c)
      continue
    }
    const route = c.route
    const path = routePath(route)
    const pointsOK =
      route.points.every((p, i) =>
        canStand(p.at[0], path?.y[i] ?? 0, p.at[1]),
      ) &&
      (!path ||
        path.legs.every((leg) =>
          leg.every(([dx, dy, dz]) => canStand(dx, dy, dz)),
        ))
    // Use the route the viewer will actually walk, including rounded turns.
    // The route planner is intentionally not called: it could invent a detour.
    const timeline = pointsOK && routeTimeline(route, { scale: c.scale })
    const samples =
      timeline &&
      timeline.segments.reduce(
        (count, segment) =>
          count +
          (segment.kind === 'line' || segment.kind === 'arc'
            ? Math.ceil((segment.duration * timeline.speed * 4) / CELL) + 1
            : 0),
        0,
      )
    if (samples > 30_000)
      throw blocked(
        `${c.label}의 경로가 너무 길어 검사할 수 없습니다. 경로를 확인하세요.`,
      )
    const safe =
      timeline &&
      routeLine(timeline, CELL / 4).every((p) => canStand(p.x, p.y, p.z))
    if (safe) {
      characters.push(
        !path
          ? c
          : {
              ...c,
              route: {
                ...route,
                path: {
                  ...path,
                  basis: routeBasis(layout, c, { world: model, height }),
                },
              },
            },
      )
    } else {
      const { route: _, ...standing } = c
      // An explicit rest pose also prevents the world default from walking.
      characters.push({
        ...standing,
        motion: route.idle !== route.walk ? (route.idle ?? null) : null,
      })
      stopped.push({ id: c.id, label: c.label })
    }
  }
  return { characters, impact: { removed: [...removed.values()], stopped } }
}
