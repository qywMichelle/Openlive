// Keep the eye line above center as a portrait viewport exposes more of the torso.
// The nominal frame is 1.19 head-to-hip lengths tall at 24° vertical FOV.
export function framing(width, height, dpr) {
  const zoom = Math.min(1, width / height / .75)
  return {
    zoom,
    drop: .015 + .38 * (1 / zoom - 1),
    // Supersample the preview without exceeding roughly a 1080p drawing buffer.
    scale: Math.min(2, Math.max(1.5, dpr), Math.sqrt(2200000 / (width * height))),
  }
}

// rotateVRM0 flips the scene, but the normalized T-pose still has opposite arm axes.
export function restingArms(metaVersion) {
  const left = metaVersion === '0' ? 1.32 : -1.32
  return { left, right: -left }
}
