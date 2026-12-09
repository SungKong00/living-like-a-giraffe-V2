import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera'
import { Camera } from '@babylonjs/core/Cameras/camera'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture'

// Shared placement-relative camera and fitting. Posing is done by the cast;
// framing only needs the skinned bounds when the model or its shape changes.
function previewFraming(world, canvas) {
  const { scene } = world
  const camera = new ArcRotateCamera(
    '선택 보기',
    Math.PI / 4,
    1.1,
    10,
    Vector3.Zero(),
    scene,
  )
  camera.mode = Camera.ORTHOGRAPHIC_CAMERA
  camera.overrideCloneAlphaBetaRadius = true
  const pivot = new TransformNode('선택 보기 기준', scene)
  camera.parent = pivot
  camera.minZ = 0.01
  let selected,
    selection,
    dirty = false,
    measurePose = false,
    framing = 0
  let meshes = []
  let halfHeight = 1
  let aspect = 0
  function frameCamera() {
    if (!selected || selected.isDisposed()) return []
    selected.computeWorldMatrix(true)
    pivot.position.copyFrom(selected.absolutePosition)
    pivot.rotationQuaternion = selected.absoluteRotationQuaternion
    const ratio = canvas.width / canvas.height
    if (!dirty && ratio === aspect) return meshes
    aspect = ratio
    const toPivot = pivot.computeWorldMatrix(true).clone().invert()
    const min = new Vector3(Infinity, Infinity, Infinity)
    const max = min.scale(-1)
    const corners = []
    meshes = [selected, ...selected.getChildMeshes()].filter(
      (m) =>
        m.isEnabled() &&
        m.isVisible &&
        m.getTotalVertices?.() > 0 &&
        m.material,
    )
    if (!meshes.length) return meshes
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true)
      if (mesh.skeleton && measurePose) mesh.refreshBoundingInfo(true, true)
      for (const point of mesh.getBoundingInfo().boundingBox.vectorsWorld) {
        const local = Vector3.TransformCoordinates(point, toPivot)
        min.minimizeInPlace(local)
        max.maximizeInPlace(local)
        corners.push(point)
      }
    }
    measurePose = false
    camera.setTarget(min.add(max).scale(0.5))
    camera.radius = Math.max(0.3, Vector3.Distance(min, max) * 1.5)
    const view = camera.getViewMatrix(true)
    let extent = 0.01
    for (const corner of corners) {
      const point = Vector3.TransformCoordinates(corner, view)
      extent = Math.max(extent, Math.abs(point.x) / aspect, Math.abs(point.y))
    }
    framing ||= extent * 1.3
    halfHeight = Math.max(framing, extent * 1.04)
    setFrustum(halfHeight, aspect)
    dirty = false
    return meshes
  }
  function setFrustum(height, ratio) {
    camera.orthoTop = height
    camera.orthoBottom = -height
    camera.orthoRight = height * ratio
    camera.orthoLeft = -camera.orthoRight
  }
  scene.onDisposeObservable.addOnce(() => {
    camera.dispose()
    pivot.dispose()
  })
  function invalidate(pose = true) {
    dirty = true
    measurePose ||= pose
    if (selected) world.wake()
  }
  return {
    camera,
    get dirty() {
      return dirty
    },
    get selected() {
      return selected && !selected.isDisposed()
    },
    update: frameCamera,
    fitSurface(scale, ratio) {
      setFrustum(halfHeight * scale, ratio)
    },
    select(node, next) {
      canvas.hidden = !node
      const changed =
        next?.id !== selection?.id || next?.type !== selection?.type
      if (!changed && node === selected) return false
      if (changed) {
        camera.alpha = Math.PI / 4
        camera.beta = 1.1
      }
      selection = next
      selected = node
      framing = 0
      meshes = []
      invalidate()
      return true
    },
    invalidate,
    orbit(yaw, pitch) {
      if (!selected) return
      camera.alpha += yaw
      camera.beta = Math.max(
        0.01,
        Math.min(Math.PI - 0.01, camera.beta + pitch),
      )
      invalidate(false)
    },
  }
}

// Small inspector portrait. This view shares the screen with the world.
export function selectionPreview(world, canvas, playing) {
  const { scene } = world
  const framing = previewFraming(world, canvas)
  const ctx = canvas.getContext('2d')
  const target = new RenderTargetTexture(
    '선택 보기',
    { width: canvas.width, height: canvas.height },
    scene,
  )
  target.activeCamera = framing.camera
  target.clearColor = scene.clearColor
  target.renderParticles = false
  target.renderSprites = false
  let busy = false,
    version = 0,
    lastFrame = 0,
    surfaceFrame = -1
  const observer = scene.onAfterRenderObservable.add(async () => {
    if (busy || !framing.selected) return
    const now = performance.now()
    if (
      !framing.dirty &&
      world.claySurfaceFrame === surfaceFrame &&
      !(playing() && now - lastFrame >= 100)
    )
      return
    const meshes = framing.update()
    if (!meshes.length) return
    target.renderList = meshes
    if (!target.isReadyForRendering()) {
      framing.invalidate(false)
      return
    }
    busy = true
    lastFrame = now
    surfaceFrame = world.claySurfaceFrame
    const request = version
    try {
      target.render()
      const pixels = await target.readPixels()
      if (request === version && pixels) {
        ctx.putImageData(
          new ImageData(
            new Uint8ClampedArray(
              pixels.buffer,
              pixels.byteOffset,
              pixels.byteLength,
            ),
            canvas.width,
            canvas.height,
          ),
          0,
          0,
        )
      }
    } finally {
      busy = false
    }
  })
  scene.onDisposeObservable.addOnce(() => {
    version++
    scene.onAfterRenderObservable.remove(observer)
    target.dispose()
  })
  return {
    select(node, selection) {
      if (!framing.select(node, selection)) return
      version++
      target.renderList = []
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    },
    orbit: framing.orbit,
    invalidate: framing.invalidate,
  }
}

// Full character editor. Selecting the character owns both its animation
// focus and the exclusive render pass; leaving it releases both together.
export function characterStage(world, canvas, cast) {
  const { scene } = world
  const framing = previewFraming(world, canvas)
  const ctx = canvas.getContext('2d')
  let release
  function draw() {
    const meshes = framing.update()
    if (!meshes.length) return
    const aspect = canvas.width / canvas.height
    const source = scene.getEngine().getRenderingCanvas()
    const w = Math.min(source.width, source.height * aspect)
    const h = w / aspect
    if (!h) return
    framing.fitSurface(source.height / h, source.width / source.height)
    const previousCamera = scene.activeCamera
    const candidates = scene.getActiveMeshCandidates
    const renderTargets = scene.renderTargetsEnabled
    // Disabling render targets skips their refresh, but Babylon can still
    // composite the world camera's cached selection outline into this pass.
    const otherCameraLayers = (scene.effectLayers ?? []).filter(
      (layer) => layer.isEnabled && layer.camera && layer.camera !== framing.camera,
    )
    try {
      for (const layer of otherCameraLayers) layer.isEnabled = false
      scene.activeCamera = framing.camera
      scene.getActiveMeshCandidates = () => ({
        data: meshes,
        length: meshes.length,
      })
      scene.renderTargetsEnabled = false
      scene.render()
      ctx.drawImage(
        source,
        (source.width - w) / 2,
        (source.height - h) / 2,
        w,
        h,
        0,
        0,
        canvas.width,
        canvas.height,
      )
    } finally {
      for (const layer of otherCameraLayers) layer.isEnabled = true
      scene.renderTargetsEnabled = renderTargets
      scene.getActiveMeshCandidates = candidates
      scene.activeCamera = previousCamera
    }
  }
  scene.onDisposeObservable.addOnce(() => release?.())
  return {
    select(id) {
      const node = id ? cast.root(id) : null
      if (!framing.select(node, id ? { id } : null)) return
      cast.focusPreview(id)
      release?.()
      release = node ? world.showEditorStage(draw) : null
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    },
    orbit: framing.orbit,
    invalidate: framing.invalidate,
  }
}
