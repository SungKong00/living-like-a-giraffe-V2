// Change only the world canvas, after sustained slow or fast rendering.
// DOM controls and the focused character stage keep their own resolution.
const scales = [1, 1.25, 1.6, 2]
export function sceneResolution(setScale) {
  let level = 0,
    previous = null
  const samples = []
  function pause() {
    previous = null
    samples.length = 0
  }
  return {
    pause,
    frame(now) {
      if (previous !== null) samples.push(now - previous)
      previous = now
      if (samples.length < 24) return
      const median = samples.sort((a, b) => a - b)[12]
      samples.length = 0
      const next =
        median > 42
          ? Math.min(level + 1, scales.length - 1)
          : median < 19
            ? Math.max(0, level - 1)
            : level
      if (next !== level) {
        level = next
        setScale(scales[level])
        pause()
      }
    },
    focus(on) {
      pause()
      if (level) setScale(on ? 1 : scales[level])
    },
  }
}
