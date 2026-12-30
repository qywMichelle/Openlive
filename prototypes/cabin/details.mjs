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
  const live = new LiveDetails()
  let enabled = true, last
  toggle.onclick = () => {
    enabled = !enabled
    toggle.setAttribute('aria-pressed',String(enabled))
    repaint()
  }
  return (selected, video, photos, narration, automatic = true) => {
    toggle.hidden = !selected
    const turn = narration?.current
    const dynamic = live.update(turn,narration?.subtitle.slice(turn?.lead?.length || 0),narration?.time,reduced.matches)
    const cue = selected && automatic && enabled && (video
      ? !video.ended && !video.error && video.readyState >= 2 && detailAt(video.currentTime*1000,reduced.matches)
      : dynamic)
    panel.hidden = !cue
    if (!cue) return enabled
    if (last && last.image === cue.image && last.width === cue.width && last.x === cue.x && last.y === cue.y && last.label === cue.label) return true
    const img = photos[cue.image]
    const w = img.naturalWidth
    const size = cue.width*w
    ctx.drawImage(img,cue.x*w,cue.y*w,size,size*.8,0,0,photo.width,photo.height)
    label.textContent = cue.label
    photo.setAttribute('aria-label', cue.image === 'wear' ? '试戴示意图' : '商品原图')
    last = cue
    return true
  }
}

// For unscripted speech the subtitle is the played prefix, never the full draft.
const crops = {
  red:    ['红线细节','source',401,271,110,800],
  base:   ['浅驼底色','source',382,238,128,800],
  grid:   ['深棕格纹','source',346,516,164,800],
  fringe: ['流苏配色','source',1287,1970,550,2500],
  tag:    ['下摆标签','source',1646,1628,202,2500],
  neck:   ['领口示意','wear',239,224,170,600]
}
const signals = [
  ['red', /红(?:色|的|色的)?(?:细细的|细|小|窄)?(?:线|格|条纹)|细红线|一抹红/g],
  ['base', /驼色|浅驼|底色/g],
  ['grid', /格纹|格子|深棕|深色宽条|宽格|宽条|浅色细条/g],
  ['fringe', /穗子|流苏|须边|下摆/g],
  ['tag', /标签|吊牌|小标/g],
  ['neck', /领口|衣领|领边|绕颈|围法|绕一圈|高领/g]
]

function latest(spoken) {
  let match = null
  for (const [key,pattern] of signals) {
    for (const hit of spoken.matchAll(pattern)) {
      const end = hit.index + hit[0].length
      if (!match || end > match.end) match = {key,end}
    }
  }
  return match
}

export class LiveDetails {
  update(turn, spoken, now, reduced = false) {
    if (this.turn !== turn || !spoken || !spoken.startsWith(this.prefix)) {
      this.turn = turn
      this.active = this.seen = this.hit = null
      this.prefix = ''
    }
    if (!turn || !spoken) return null
    if (spoken !== this.prefix) {
      this.prefix = spoken
      this.hit = latest(spoken)
    }
    const hit = this.hit
    if (!hit) return null
    // Skip a last-word flash. Use only the length of the remaining text, not its content.
    const tail = turn.letters ? turn.letters.length - [...(turn.lead || '')].length - [...spoken].length : Infinity
    const settled = !this.active || now-this.start >= 1800
    if (hit.end !== this.seen && (settled || hit.key === this.active)) {
      this.seen = hit.end
      if (hit.key === this.active) this.mentioned = now
      else if (tail >= 5 && spoken.length-hit.end < 12) {
        this.active = hit.key
        this.start = this.mentioned = now
      }
    }
    if (!this.active) return null
    const age = now-this.start
    if (now-this.mentioned >= 4500 || (age >= 1800 && spoken.length-this.seen >= 15)) {
      this.active = null
      return null
    }
    const [label,image,cx,cy,size,ref] = crops[this.active]
    const t = reduced ? 1 : Math.min(1,Math.max(0,(age-250)/1150))
    const width = size/ref * (1 + .28*(1-t*t*(3-2*t)))
    return {label,image,width,x:cx/ref-width/2,y:cy/ref-width*.4}
  }
}
