// A character's route: floor points in its room walked in order, round and
// round or there and back. A point is passed (the corner is rounded) or it
// is a stop: arrive, turn to face, play its motion, wait, turn, leave.
//
// The route unrolls into a timetable of segments once the lengths of its
// clips are known. `routeAt(timetable, t)` then gives the place, the facing
// and the clips to blend at any time, so the studio and the visitor scene
// show the same walk and tests can check it without a scene.

export const routeLimits = Object.freeze({
  points: { min: 2, max: 12 },
  speed: { min: 0.2, max: 3 },
  repeat: { min: 1, max: 5 },
  wait: { min: 0, max: 60 },
  // Corners a computed path may add, on one leg and on the whole route.
  corners: { leg: 48, route: 256 },
})
export const routeDefaults = Object.freeze({ mode: 'loop', speed: 0.8 })

const list = (motion) => (motion == null ? [] : [motion].flat())

/** Every clip a route plays: its walk, its standing clip and its stops'. */
export function routeClips(route) {
  if (!route) return []
  return [
    route.walk,
    route.idle,
    ...(route.points ?? []).flatMap((p) => list(p.stop?.motion)),
  ].filter(Boolean)
}

/** Every clip a character (or the world default) plays, route included. */
export const characterClips = (c) => [
  ...list(c?.motion),
  ...routeClips(c?.route),
]

/** The same route with clips of file `from` read from file `to`. */
export function retargetRoute(route, from, to, has = () => true) {
  let changed = 0
  const swap = (clip) => {
    if (typeof clip !== 'string' || !clip.startsWith(from + '/')) return clip
    const next = to + clip.slice(from.length)
    if (!has(next)) return clip
    changed++
    return next
  }
  const next = {
    ...route,
    walk: swap(route.walk),
    ...(route.idle ? { idle: swap(route.idle) } : {}),
    points: route.points.map((p) =>
      p.stop?.motion == null
        ? p
        : {
            ...p,
            stop: {
              ...p.stop,
              motion: Array.isArray(p.stop.motion)
                ? p.stop.motion.map(swap)
                : swap(p.stop.motion),
            },
          },
    ),
  }
  return changed ? next : route
}

const deg = 180 / Math.PI
/** The shortest turn from yaw `a` to yaw `b`, in degrees (-180, 180]. */
export const turnBetween = (a, b) => {
  const d = (((b - a) % 360) + 540) % 360
  return d === 0 ? 180 : d - 180
}

// Corners of passed points are rounded this much at 100% size.
const CORNER = 0.6
const WALK_RAMP = 0.24 // seconds, only beside a stationary segment
const smooth = (x) => x * x * (3 - 2 * x)

// Distance expressed in seconds at cruise speed. Integrating the ease
// gives one clock for position and the footsteps, without frame history.
function travelClock(segment, time) {
  if (segment.kind === 'turn')
    return segment.duration * segment.pace * smooth(time / segment.duration)
  const { rampIn = 0, rampOut = 0, duration } = segment
  // Integral of smoothstep from 0 to u: u³ - u⁴/2.
  const rampDistance = (t, d) => {
    const u = t / d
    return t * u * u * (1 - u / 2)
  }
  if (time < rampIn) return rampDistance(time, rampIn)
  if (time > duration - rampOut)
    return duration - (rampIn + rampOut) / 2 - rampDistance(duration - time, rampOut)
  return time - rampIn / 2
}

/** A short, stable fingerprint of `text` (FNV-1a, hex). */
export function fingerprint(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * The legs of `route` as `[from, to]` point indices, in the order its
 * computed path stores them: point to point and, going round, back from the
 * last to the first. There and back walks the same legs home in reverse.
 */
export function routeLegs(route) {
  const count = route.points.length
  const legs = []
  for (let i = 0; i < count - 1; i++) legs.push([i, i + 1])
  if (route.mode !== 'pingpong') legs.push([count - 1, 0])
  return legs
}

/**
 * The fingerprint of what a computed path follows: the points' places and
 * the way round. A path made for other points no longer fits the route.
 */
export const routeShape = (route) =>
  'h' +
  fingerprint(
    JSON.stringify([
      route.mode ?? routeDefaults.mode,
      route.points.map((p) => p.at),
    ]),
  )

/** The route's computed path when it was made for these points, else null. */
export function routePath(route) {
  const path = route.path
  if (!path) return null
  if (path.shape !== routeShape(route)) return null
  if (path.legs.length !== routeLegs(route).length) return null
  if (path.y.length !== route.points.length) return null
  return path
}

// The places walked in order, one lap: each point, then the corners of the
// computed path on the leg it leaves on. `leg` is that leg's index.
function routeStations(route) {
  const { points } = route
  const path = routePath(route)
  const legs = routeLegs(route)
  const walked = legs.map((_, leg) => ({ leg, back: false }))
  if (route.mode === 'pingpong')
    for (let leg = legs.length - 1; leg >= 0; leg--)
      walked.push({ leg, back: true })
  const stations = []
  for (const { leg, back } of walked) {
    const a = legs[leg][back ? 1 : 0]
    stations.push({
      at: points[a].at,
      y: path?.y[a] ?? 0,
      stop: points[a].stop ?? null,
      leg,
    })
    const corners = path?.legs[leg] ?? []
    for (const [x, y, z] of back ? [...corners].reverse() : corners)
      stations.push({ at: [x, z], y, stop: null, leg })
  }
  return stations
}

/**
 * The timetable of `route`. `duration(clip)` gives a clip's length in
 * seconds (0 or undefined when it cannot play). `scale` is the character's
 * size, which sets how wide passed corners are rounded, `forward` is the yaw
 * a model faces when it walks toward +Z, `turnRate` is degrees a second,
 * `blend` the seconds a change of clip takes and `walkRate` how fast the walk
 * clip plays for the speed. A computed path made for these points adds its
 * corners and floor heights; any other path is ignored.
 */
export function routeTimeline(
  route,
  {
    duration = () => 0,
    scale = 1,
    forward = 0,
    turnRate = 180,
    blend = 0.3,
    walkRate = 1,
  } = {},
) {
  const points = route.points
  const radius = CORNER * scale
  const stations = routeStations(route)
  const m = stations.length
  stations.forEach((s, i) => {
    const to = stations[(i + 1) % m]
    s.dx = to.at[0] - s.at[0]
    s.dz = to.at[1] - s.at[1]
    s.length = Math.hypot(s.dx, s.dz)
  })
  const walkable = stations.filter((s) => s.length > 1e-6)
  const speed = route.speed ?? routeDefaults.speed
  if (!walkable.length || !(speed > 0))
    return {
      duration: 0,
      walk: 0,
      rate: walkRate,
      speed,
      segments: [],
      origin: points[0].at,
      height: stations[0]?.y ?? 0,
    }
  // A leg of no length borrows the heading of the next one that moves.
  for (let i = m - 1, pass = 0; pass < 2 * m; i = (i - 1 + m) % m, pass++) {
    const s = stations[i]
    s.heading =
      s.length > 1e-6
        ? Math.atan2(s.dx, s.dz) * deg + forward
        : (stations[(i + 1) % m].heading ?? s.heading)
  }
  // How much of each leg a rounded corner takes at this station.
  for (let i = 0; i < m; i++) {
    const s = stations[i]
    const before = stations[(i - 1 + m) % m]
    s.arrive = before.heading
    s.turn = turnBetween(before.heading, s.heading)
    const angle = Math.abs(s.turn)
    s.round = 0
    // A stop and a turn back on itself are made standing on the point.
    if (s.stop || angle > 150 || angle < 0.5) continue
    const half = Math.tan(angle / 2 / deg)
    s.round = Math.min(radius * half, 0.45 * before.length, 0.45 * s.length)
    s.radius = s.round / half
  }
  // The floor height `d` metres along the leg that leaves station `s`.
  const heightAlong = (s, d) => {
    const next = stations[(stations.indexOf(s) + 1) % m]
    return s.length > 1e-6 ? s.y + ((next.y - s.y) * d) / s.length : s.y
  }

  const segments = []
  const push = (segment) => {
    if (segment.duration > 1e-6) segments.push(segment)
  }
  const turn = (s, from, to) => {
    const by = turnBetween(from, to)
    if (Math.abs(by) < 0.5 || Math.abs(Math.abs(by) - 360) < 0.5) return
    push({
      kind: 'turn',
      clip: route.walk,
      pace: 0.5,
      at: s.at,
      y: s.y,
      leg: s.leg,
      from,
      by,
      duration: (1.5 * Math.abs(by)) / turnRate, // smoothstep peaks at 1.5
    })
  }
  for (let i = 0; i < m; i++) {
    const s = stations[i]
    const before = stations[(i - 1 + m) % m]
    const next = stations[(i + 1) % m]
    if (s.round > 0) {
      // Leave the point's corner: an arc from the leg before onto this one.
      const a = s.arrive / deg - forward / deg
      const origin = [
        s.at[0] - Math.sin(a) * s.round,
        s.at[1] - Math.cos(a) * s.round,
      ]
      push({
        kind: 'arc',
        clip: route.walk,
        pace: 1,
        leg: s.leg,
        origin,
        radius: s.radius,
        from: s.arrive,
        by: s.turn,
        forward,
        y: [
          heightAlong(before, before.length - s.round),
          heightAlong(s, s.round),
        ],
        duration: (s.radius * Math.abs(s.turn)) / deg / speed,
      })
    } else if (s.stop) {
      const face = s.stop.face ?? 'next'
      const facing = face === 'next' ? s.heading : face
      turn(s, s.arrive, facing)
      const clips = list(s.stop.motion)
      for (let n = 0; n < (s.stop.repeat ?? 1); n++)
        for (const clip of clips)
          push({
            kind: 'act',
            clip,
            at: s.at,
            y: s.y,
            leg: s.leg,
            yaw: facing,
            duration: duration(clip) || 0,
          })
      push({
        kind: 'wait',
        clip: route.idle ?? null,
        at: s.at,
        y: s.y,
        leg: s.leg,
        yaw: facing,
        duration: s.stop.wait ?? 0,
      })
      turn(s, facing, s.heading)
    } else turn(s, s.arrive, s.heading)
    const length = s.length - s.round - next.round
    const h = s.heading / deg - forward / deg
    const from = [
      s.at[0] + Math.sin(h) * s.round,
      s.at[1] + Math.cos(h) * s.round,
    ]
    push({
      kind: 'line',
      clip: route.walk,
      pace: 1,
      leg: s.leg,
      from,
      dir: [Math.sin(h), Math.cos(h)],
      yaw: s.heading,
      speed,
      y: [heightAlong(s, s.round), heightAlong(s, s.length - next.round)],
      duration: length / speed,
    })
  }
  // Preserve the approved path; change only the timing at real stops.
  const travels = (s) => s.kind === 'line' || s.kind === 'arc'
  let time = 0
  let walked = 0
  for (const [i, s] of segments.entries()) {
    if (travels(s)) {
      const cruise = s.duration
      const ramp = Math.min(cruise, WALK_RAMP)
      const before = segments[(i - 1 + segments.length) % segments.length]
      const after = segments[(i + 1) % segments.length]
      s.rampIn = travels(before) ? 0 : ramp
      s.rampOut = travels(after) ? 0 : ramp
      s.cruise = cruise
      s.duration += (s.rampIn + s.rampOut) / 2
    }
    s.start = time
    s.walked = walked
    time += s.duration
    if (s.pace) walked += travelClock(s, s.duration)
  }
  // A clip that follows another one fades in from that one's last pose.
  segments.forEach((segment, i) => {
    const before = segments[(i - 1 + segments.length) % segments.length]
    const same =
      before.clip === segment.clip && (segment.pace || before.kind === 'act')
    if (same || segments.length === 1) return
    segment.fade = Math.min(blend, segment.duration)
    segment.before = before
  })
  return {
    duration: time,
    walk: walked,
    rate: walkRate,
    speed,
    segments,
    origin: points[0].at,
    height: stations[0].y,
  }
}

// The clock a segment's clip reads `into` the segment, on lap `lap`.
const clipTime = (timeline, segment, into, lap) =>
  segment.pace
    ? (lap * timeline.walk + segment.walked + travelClock(segment, into)) *
      timeline.rate
    : into
// A motion plays once and holds its end; walking and standing go round.
const layer = (timeline, segment, into, lap, weight) => ({
  clip: segment.clip,
  time: clipTime(timeline, segment, into, lap),
  weight,
  loop: segment.kind !== 'act',
})

/**
 * Where the character is at time `t` (seconds, any size): `x`·`z` from its
 * place, `y` the floor height from its place, `leg` the leg it is on, `yaw`
 * in degrees and `layers`, the clips to blend as
 * `{ clip, time, weight, loop }` (two while one fades into the next). A null
 * clip is the rest pose. Walking clips read a clock that keeps running from
 * lap to lap so their steps never jump.
 */
export function routeAt(timeline, t) {
  const { segments, duration } = timeline
  if (!segments.length || !(duration > 0))
    return {
      x: timeline.origin[0],
      y: timeline.height ?? 0,
      z: timeline.origin[1],
      yaw: null,
      layers: [],
    }
  const lap = Math.floor(t / duration)
  const at = t - lap * duration
  let lo = 0
  let hi = segments.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (segments[mid].start <= at) lo = mid
    else hi = mid - 1
  }
  const s = segments[lo]
  const into = Math.min(Math.max(at - s.start, 0), s.duration)
  const travelled = s.cruise ? travelClock(s, into) : 0
  const f = s.cruise ? travelled / s.cruise : into / s.duration
  let x, z, yaw
  const y = Array.isArray(s.y) ? s.y[0] + (s.y[1] - s.y[0]) * f : s.y
  if (s.kind === 'line') {
    x = s.from[0] + s.dir[0] * s.speed * travelled
    z = s.from[1] + s.dir[1] * s.speed * travelled
    yaw = s.yaw
  } else if (s.kind === 'arc') {
    yaw = s.from + s.by * f
    const a0 = (s.from - s.forward) / deg
    const a = (yaw - s.forward) / deg
    const side = Math.sign(s.by) * s.radius
    x = s.origin[0] - side * (Math.cos(a) - Math.cos(a0))
    z = s.origin[1] + side * (Math.sin(a) - Math.sin(a0))
  } else {
    ;[x, z] = s.at
    yaw = s.kind === 'turn' ? s.from + s.by * smooth(f) : s.yaw
  }
  const layers = [layer(timeline, s, into, lap, 1)]
  if (s.fade && into < s.fade) {
    const w = smooth(into / s.fade)
    const b = s.before
    layers[0].weight = w
    // The segment before the first one ended on the lap before.
    layers.unshift(layer(timeline, b, b.duration, lo ? lap : lap - 1, 1 - w))
  }
  return { x, y, z, yaw, layers, kind: s.kind, leg: s.leg }
}

/**
 * The line the character walks in one lap, sampled at most `spacing` metres
 * apart along every straight and rounded stretch: `{ x, y, z, leg }` from
 * its place. Standing, turning and stopping add no samples.
 */
export function routeLine(timeline, spacing = 0.25) {
  const samples = []
  for (const s of timeline.segments) {
    if (s.kind !== 'line' && s.kind !== 'arc') continue
    const steps = Math.max(
      1,
      Math.ceil((s.duration * timeline.speed) / spacing),
    )
    for (let i = 0; i <= steps; i++) {
      const at = routeAt(timeline, s.start + (s.duration * i) / steps)
      const last = samples.at(-1)
      if (last && Math.hypot(last.x - at.x, last.z - at.z) < 1e-4) continue
      samples.push({ x: at.x, y: at.y, z: at.z, leg: s.leg })
    }
  }
  return samples
}

/**
 * Ground covered in one cycle of a walk that plays in place, from the joint
 * positions sampled evenly over the cycle (`samples[i]` is a list of
 * `[x, y, z]`, one per joint, the last sample one step before the first
 * repeats). The lowest moving joint is the foot on the ground, and the
 * ground moves under the body as fast as that foot slides back. Feet trade
 * places unevenly, so the stride is the usual slide between two samples (the
 * median) over the whole cycle rather than the sum of every slide.
 */
export function strideFromSamples(samples) {
  if (!samples.length) return 0
  // A joint that never rises (a root or a target on the floor) is no foot.
  const range = samples[0].map((_, j) => {
    const heights = samples.map((joints) => joints[j][1])
    return Math.max(...heights) - Math.min(...heights)
  })
  const most = Math.max(...range)
  const feet = range.flatMap((r, j) => (r > most * 0.02 ? [j] : []))
  if (!feet.length) return 0
  const lowest = (joints) =>
    feet.reduce((best, j) => (joints[j][1] < joints[best][1] ? j : best))
  const slides = []
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i]
    const b = samples[(i + 1) % samples.length]
    const foot = lowest(a)
    if (lowest(b) !== foot) continue
    slides.push(Math.hypot(b[foot][0] - a[foot][0], b[foot][2] - a[foot][2]))
  }
  if (!slides.length) return 0
  slides.sort((x, y) => x - y)
  return slides[slides.length >> 1] * samples.length
}
