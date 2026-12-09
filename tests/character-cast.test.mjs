import test from 'node:test'
import assert from 'node:assert/strict'

// A walker on a two-point route, with a clock and a screen the test moves.
async function stage(readClip = (_, walk) => walk) {
  const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine.js')
  const { Scene } = await import('@babylonjs/core/scene.js')
  const { TransformNode } =
    await import('@babylonjs/core/Meshes/transformNode.js')
  const { Animation } = await import('@babylonjs/core/Animations/animation.js')
  const { AnimationGroup } =
    await import('@babylonjs/core/Animations/animationGroup.js')
  const { Vector3 } = await import('@babylonjs/core/Maths/math.vector.js')
  const { characterCast } = await import('../web/characters/cast.js')
  const { restPose } = await import('../web/characters/pose.js')
  const engine = new NullEngine()
  const scene = new Scene(engine)
  // The walk lifts the joint to y 1–2; at rest it is at 0.
  const lift = new Animation(
    'lift',
    'position',
    60,
    Animation.ANIMATIONTYPE_VECTOR3,
  )
  lift.setKeys([
    { frame: 0, value: new Vector3(0, 1, 0) },
    { frame: 30, value: new Vector3(0, 2, 0) },
    { frame: 60, value: new Vector3(0, 1, 0) },
  ])
  const walk = new AnimationGroup('walk', scene)
  walk.addTargetedAnimation(lift, new TransformNode('Joint', scene))
  walk.normalize(0, 60)
  const clock = { ms: 0 }
  const screen = { shows: false }
  const asked = []
  const twoPoints = {
    points: [{ at: [0, 0] }, { at: [6, 0] }],
    walk: 'file/walk',
  }
  function walker(id, route = twoPoints) {
    const cast = characterCast(
      { scene, wake() {} },
      {
        motionSet: (names) => ({
          key: JSON.stringify(names),
          acquire: () => ({
            ready: Promise.all(names.map((name) => readClip(name, walk))),
            prioritize() {},
            release() {},
          }),
        }),
      },
      {
        shows(place, reach) {
          asked.push({ x: place.x, reach })
          return screen.shows
        },
        idleCheck: 250,
      },
      { now: () => clock.ms },
    )
    const root = new TransformNode('root', scene)
    const joint = new TransformNode('Joint', scene)
    joint.parent = root
    const entry = cast.add(id, {
      root,
      nodes: new Map([['Joint', joint]]),
      skeletons: [],
      file: 'model',
      rest: restPose([joint]),
    })
    const c = {
      id,
      position: [0, 0, 0],
      yaw: 0,
      scale: 1,
      route,
    }
    cast.perform(entry, c, null, null, 2)
    return { cast, root, joint }
  }
  const ready = async ({ cast }, id) => {
    for (let i = 0; i < 50 && !cast.route(id)?.ready; i++)
      await new Promise((done) => setTimeout(done, 5))
    assert.ok(cast.route(id).ready, '경로가 준비되지 않았습니다')
  }
  return {
    scene,
    clock,
    screen,
    asked,
    walker,
    ready,
    dispose() {
      scene.dispose()
      engine.dispose()
    },
  }
}

test('화면 밖 캐릭터는 자세 없이 경로만 나아가고, 들어오면 그리기를 깨운다', async () => {
  const s = await stage()
  try {
    const a = s.walker('a')
    await s.ready(a, 'a')
    const frame = () => s.scene.onBeforeAnimationsObservable.notifyObservers()

    // Off screen: it needs no frames, its joints are left as they were and
    // its place still follows the time.
    s.clock.ms = 1000
    assert.equal(a.cast.animating(), false)
    const early = a.root.position.clone()
    frame()
    const untouched = a.joint.position.y
    s.clock.ms = 5000
    assert.equal(a.cast.animating(), false)
    frame()
    assert.ok(
      a.root.position.subtract(early).length() > 0.1,
      '화면 밖에서 경로가 나아가지 않았습니다',
    )
    assert.equal(a.joint.position.y, untouched)
    assert.equal(s.asked.at(-1).reach, 2)
    assert.deepEqual(a.cast.stats(), { total: 1, posed: 0 })

    // The place depends on the time alone, not on the frames in between.
    // A second cast that began at the same moment and saw none of them.
    const late = s.clock.ms
    s.clock.ms = 0
    const b = s.walker('a')
    s.clock.ms = late
    await s.ready(b, 'a')
    b.cast.animating()
    assert.ok(b.root.position.subtract(a.root.position).length() < 1e-6)

    // Between two looks the answer is kept; the next look sees it walk in.
    s.screen.shows = true
    s.clock.ms += 100
    assert.equal(a.cast.animating(), false)
    s.clock.ms += 200
    assert.equal(a.cast.animating(), true)
    assert.deepEqual(a.cast.stats(), { total: 1, posed: 1 })
    frame()
    assert.notEqual(
      a.joint.position.y,
      untouched,
      '보이는 캐릭터의 자세를 쓰지 않았습니다',
    )

    // Entering/leaving the editor changes visibility immediately, even
    // between the world camera's scheduled visibility checks.
    s.screen.shows = false
    a.cast.focusPreview('a')
    assert.equal(a.cast.animating(), true)
    a.cast.focusPreview(null)
    assert.equal(a.cast.animating(), false)

    // The studio's rehearsed character shows whatever the screen says.
    s.screen.shows = false
    a.cast.rehearse('a', true)
    s.clock.ms += 300
    assert.equal(a.cast.animating(), true)
  } finally {
    s.dispose()
  }
})

test('계산한 길의 바닥 높이에 캐릭터를 세운다', async () => {
  const { routeLegs, routeShape } =
    await import('../shared/character-route.mjs')
  const s = await stage()
  try {
    const route = {
      points: [{ at: [0, 0] }, { at: [6, 0] }],
      mode: 'pingpong',
      walk: 'file/walk',
    }
    route.path = {
      shape: routeShape(route),
      basis: 't1:00000000',
      y: [0.2, 0.8],
      legs: routeLegs(route).map(() => []),
    }
    const a = s.walker('h', route)
    await s.ready(a, 'h')
    const heights = []
    for (let ms = 0; ms < 20000; ms += 250) {
      s.clock.ms = ms
      a.cast.animating()
      heights.push(a.root.position.y)
    }
    const low = Math.min(...heights)
    const high = Math.max(...heights)
    assert.ok(Math.abs(low - 0.2) < 0.05, '낮은 끝 ' + low)
    assert.ok(Math.abs(high - 0.8) < 0.05, '높은 끝 ' + high)
  } finally {
    s.dispose()
  }
})

test('동작 A → B → A 로딩 중 마지막 A만 재생되고 제거하면 남는 그룹이 없다', async () => {
  const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine.js')
  const { Scene } = await import('@babylonjs/core/scene.js')
  const { TransformNode } = await import('@babylonjs/core/Meshes/transformNode.js')
  const { Animation } = await import('@babylonjs/core/Animations/animation.js')
  const { characterCast } = await import('../web/characters/cast.js')
  const { characterAssets } = await import('../web/characters/assets.js')
  const engine = new NullEngine()
  const scene = new Scene(engine)
  const root = new TransformNode('Joint', scene)
  const finish = {}
  const reads = []
  const assets = characterAssets(scene, {
    load(file) {
      reads.push(file)
      const animation = new Animation(file, 'position.x', 60, Animation.ANIMATIONTYPE_FLOAT)
      animation.setKeys([{ frame: 0, value: 0 }, { frame: 60, value: 1 }])
      const source = { name: file, targetedAnimations: [{ animation, target: root }] }
      return new Promise((resolve) => {
        finish[file] = () => resolve({ animationGroups: [source], dispose() {} })
      })
    },
  })
  assets.setLibrary({ models: [], motions: [{ id: 'A' }, { id: 'B' }] })
  const cast = characterCast({ scene, wake() {} }, assets, { shows: () => true, idleCheck: 250 })
  const entry = cast.add('giraffe', { root, file: 'model', skeletons: [], nodes: new Map([['Joint', root]]) })
  const choose = (file) => cast.perform(entry, {}, null, { motion: file + '/' + file, order: 'sequence', speed: 1 }, 2)
  try {
    choose('A')
    await Promise.resolve()
    choose('B')
    await Promise.resolve()
    choose('A')
    finish.B()
    finish.A()
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(reads, ['A', 'B'])
    assert.deepEqual(scene.animationGroups.map((group) => [group.name, group.isStarted]), [['A · giraffe', true]])
    cast.remove(entry)
    assert.equal(scene.animationGroups.length, 0)
  } finally {
    assets.dispose()
    scene.dispose()
    engine.dispose()
  }
})

test('정지 클립이 늦게 와도 짧은 시간표를 먼저 시작하지 않는다', async () => {
  let finishStop
  const slow = await stage((name, walk) =>
    name === 'file/stop'
      ? new Promise((resolve) => { finishStop = () => resolve(walk) })
      : walk,
  )
  const fast = await stage()
  const route = {
    points: [{ at: [0, 0] }, { at: [6, 0], stop: { motion: 'file/stop' } }],
    walk: 'file/walk',
  }
  try {
    const a = slow.walker('same', route)
    const b = fast.walker('same', route)
    await fast.ready(b, 'same')
    assert.equal(a.cast.route('same').loaded, false)
    assert.equal(a.cast.route('same').duration, 0)
    slow.clock.ms = fast.clock.ms = 5000
    finishStop()
    await slow.ready(a, 'same')
    assert.equal(a.cast.route('same').duration, b.cast.route('same').duration)
    slow.scene.onBeforeAnimationsObservable.notifyObservers()
    fast.scene.onBeforeAnimationsObservable.notifyObservers()
    assert.deepEqual(a.root.position.asArray(), b.root.position.asArray())
    assert.equal(a.root.rotation.y, b.root.rotation.y)
  } finally {
    slow.dispose()
    fast.dispose()
  }
})
