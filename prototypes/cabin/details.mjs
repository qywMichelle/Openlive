import { c4Cues } from './c4.mjs'

// The calibrated source photo is square. The wear illustration is 1672 × 941.
// Crop coordinates and widths use the image width as the unit on both axes.
const frames = [
  // cue, label, source, centre x/y and crop width on the reference thumbnail
  [1800,         '驼色格纹围巾', 'source', 390, 397, 718, 800],
  [c4Cues[1][0], '围法示意',     'wear',   239, 224, 170, 600],
  [c4Cues[2][0], '浅驼底色',     'source', 382, 238, 128, 800],
  [c4Cues[3][0], '深棕格纹',     'source', 346, 516, 164, 800],
  [c4Cues[4][0], '红线细节',     'source', 401, 271, 110, 800],
  [c4Cues[5][0], '红线细节',     'source', 457, 385, 240, 800]
]

export function detailAt(ms, reduced = false) {
  if (!(ms >= frames[0][0] && ms < c4Cues[6][0])) return null
  let index = frames.length-1
  while (index > 0 && ms < frames[index][0]) index--
  const [start,label,image,cx,cy,size,ref] = frames[index]
  let width = size / ref
  // On “远看…走近一点”, frame the crossing, then zoom into the red strands.
  if (start === c4Cues[5][0]) {
    const t = reduced ? 1 : Math.min(1,Math.max(0,(ms-start-900)/1650))
    width -= (size-72)/ref * t*t*(3-2*t)
  }
  return { label,image,width,x:cx/ref-width/2,y:cy/ref-width*.4 }
}

export function installDetails(stage, controls, repaint) {
  const toggle = document.createElement('button')
  toggle.textContent = '细节小窗'
  toggle.id = 'detailToggle'
  toggle.hidden = true
  toggle.setAttribute('aria-pressed','true')
  controls.prepend(toggle)
  const panel = document.createElement('figure')
  panel.id = 'c4Detail'
  panel.hidden = true
  const photo = document.createElement('canvas')
  photo.width = 600
  photo.height = 480
  const label = document.createElement('figcaption')
  panel.append(photo,label)
  stage.append(panel)
  const ctx = photo.getContext('2d', {alpha:false})
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let enabled = true, last
  toggle.onclick = () => {
    enabled = !enabled
    toggle.setAttribute('aria-pressed',String(enabled))
    repaint()
  }
  return (selected, video, photos) => {
    toggle.hidden = !selected
    const cue = selected && enabled && video && !video.ended && !video.error &&
      video.readyState >= 2 && detailAt(video.currentTime*1000,reduced.matches)
    panel.hidden = !cue
    if (!cue) return
    if (last && last.image === cue.image && last.width === cue.width && last.x === cue.x && last.y === cue.y) return
    const img = photos[cue.image]
    const w = img.naturalWidth
    const size = cue.width*w
    ctx.drawImage(img,cue.x*w,cue.y*w,size,size*.8,0,0,photo.width,photo.height)
    label.textContent = cue.label
    photo.setAttribute('aria-label', cue.image === 'wear' ? '试戴示意图' : '商品原图')
    last = cue
  }
}
