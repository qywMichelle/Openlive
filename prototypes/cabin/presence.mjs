// Align the cadence, not the words. Never play the donor soundtrack.
export function unpackMotion(bytes) {
  const view = new DataView(bytes)
  if (view.getUint32(0) !== 0x4f4c4d31) throw Error('Unknown motion format')
  const images = [], levels = []
  let offset = 4
  for (let i = 0; i < 810; i++) {
    levels.push(view.getUint16(offset)/32768)
    const size = view.getUint32(offset+2)
    offset += 6
    if (size < 4 || size > 131072 || view.getUint16(offset) !== 0xffd8 ||
        view.getUint16(offset+size-2) !== 0xffd9) throw Error('Bad motion frame')
    images.push(new Blob([new Uint8Array(bytes,offset,size)],{type:'image/jpeg'}))
    offset += size
  }
  if (offset !== bytes.byteLength) throw Error('Trailing data')
  return {images,levels:normalize(levels)}
}

function normalize(rms) {
  const sorted = rms.slice().sort((a,b)=>a-b)
  const peak = Math.max(.02,sorted[Math.floor(.92*rms.length)])
  return rms.map(v=>Math.max(0,Math.min(1,1+Math.log10(Math.max(.00001,v)/peak)/1.6)))
}

export function envelope(buffer) {
  const pcm = buffer.getChannelData(0)
  const size = Math.round(buffer.sampleRate/25)
  const rms = []
  for (let i=0;i<pcm.length;i+=size) {
    const end = Math.min(i+size,pcm.length)
    let power = 0
    for (let j=i;j<end;j++) power += pcm[j]*pcm[j]
    rms.push(Math.sqrt(power/(end-i)))
  }
  return normalize(rms)
}

// A phrase follows consecutive whole frames. Every other frame may hold or
// skip once to follow a pause or accent. Do not jump between poses mid-phrase.
export function alignMotion(source, target, previous, preferred = 0) {
  const width = source.length, length = target.length
  if (!length || length > 400 || width < length) return null
  const steps = new Uint8Array(length*width)
  let cost = new Float32Array(width), next = new Float32Array(width)
  const continueAt = previous != null && previous+length < width ? previous+1 : null
  for (let j=0;j<width;j++) {
    const start = continueAt == null ? Math.abs(j-preferred)/width : j===continueAt ? 0 : Infinity
    cost[j] = start + (target[0]-source[j])**2
  }
  for (let i=1;i<length;i++) {
    for (let j=0;j<width;j++) {
      let best = j ? cost[j-1] : Infinity, step = 1
      if (i%2) {
        if (cost[j]+.12 < best) { best = cost[j]+.12; step = 0 }
        if (j>1 && cost[j-2]+.12 < best) { best = cost[j-2]+.12; step = 2 }
      }
      steps[i*width+j] = step
      next[j] = best + (target[i]-source[j])**2
    }
    const swap = cost
    cost = next
    next = swap
  }
  let j = 0
  for (let k=1;k<width;k++) if (cost[k]<cost[j]) j=k
  const path = new Uint16Array(length)
  for (let i=length-1;i>=0;i--) {
    path[i] = j
    j -= steps[i*width+j]
  }
  return path
}

export function composition(turn, lock, shot, introducing, previous) {
  if (lock === 'auto' && !turn) return previous || 'main'
  if (lock === 'auto' && introducing) return 'main'
  if (lock !== 'auto' || ['model','source','label'].includes(shot)) return 'corner'
  if (turn?.isReply || turn?.step === '流苏与下摆') return 'corner'
  return 'main'
}

// Keep the frame timeline owned by its audio part, including muted previews.
// A cancelled preview has no effect on the next active playhead.
export function installPresence(stage,controls,repaint) {
  const button = document.createElement('button')
  button.id = 'cabinPresence'
  button.title = '用本地雪屋动作跟随语音节奏，非逐字口型。已备云端画面优先'
  button.textContent = '主播常驻'
  button.setAttribute('aria-pressed','true')
  button.hidden = true
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 540
  canvas.id = 'cabinPresenter'
  canvas.hidden = true
  canvas.setAttribute('aria-label','雪屋主播 · 本地动作')
  const ctx = canvas.getContext('2d',{alpha:false})
  let motion, enabled = true, loading = false, preferred = 30
  let cloud, active, request, shown = -1, decoding = false, epoch = 0
  const paths = new WeakMap()
  button.onclick = ()=>{
    enabled = !enabled
    button.setAttribute('aria-pressed',String(enabled))
    repaint()
  }

  async function load() {
    if (loading || motion) return
    loading = true
    try {
      const res = await fetch('./cabin-motion.bin',{mode:'same-origin',redirect:'error',cache:'no-store'})
      if (!res.ok) throw Error('No motion')
      const pack = unpackMotion(await res.arrayBuffer())
      const still = await createImageBitmap(pack.images[3])
      ctx.drawImage(still,0,0)
      still.close()
      shown = 3
      motion = pack
      stage.append(canvas)
      controls.prepend(button)
      repaint()
    } catch {
      // Product shots, voice and the approved opening remain usable.
      motion = null
    } finally { loading = false }
  }

  function prepare(part,last) {
    if (!motion || !enabled || paths.has(part) || part.buffer.duration>16) return
    const previous = last && paths.get(last)?.at(-1)
    if (previous == null) preferred = (preferred+173)%600
    const path = alignMotion(motion.levels,envelope(part.buffer),previous,preferred)
    if (path) paths.set(part,path)
  }

  async function decode(index,part,tick) {
    if (decoding || shown === index) return
    decoding = true
    const turn = active.current, version = epoch
    try {
      const frame = await createImageBitmap(motion.images[index])
      // A slow decoder may trail by up to two ticks, never across a cut.
      const now = turn?.track?.output?.context.currentTime
      const timely = !part || (now < part.until && Math.floor((now-part.start)*25)-tick <= 2)
      if (epoch === version && active?.phase === 'live' && active.current === turn && timely) {
        ctx.drawImage(frame,0,0)
        shown = index
      }
      frame.close()
    } catch {
      motion = null
      repaint()
    } finally { decoding = false }
  }

  function follow() {
    request = null
    if (!active || active.phase !== 'live') return
    const track = active.current?.track
    const now = track?.output?.context.currentTime
    const part = track?.parts?.find(p=>p.start<=now && now<p.until)
    if (part) {
      if (!paths.has(part)) prepare(part)
      const path = paths.get(part)
      const tick = Math.floor((now-part.start)*25)
      if (path) decode(path[Math.min(path.length-1,tick)],part,tick)
    } else if (!track && shown>=0 && motion.levels[shown]>.25) {
      // Settle near the last pose during short gaps, not back at frame zero.
      let rest = shown
      for (let i=shown+1;i<Math.min(shown+9,motion.levels.length);i++) {
        if (motion.levels[i]<motion.levels[rest]) rest=i
      }
      decode(rest)
    }
    request = requestAnimationFrame(follow)
  }

  function show(sim,mode,face) {
    button.hidden = !sim
    const visible = !!(sim && mode && enabled && motion)
    if (active !== sim || !visible || face) epoch++
    active = visible && !face ? sim : null
    canvas.hidden = !visible
    if (visible && canvas.dataset.view !== mode) canvas.dataset.view = mode
    if (visible && face && face !== cloud) {
      const width = face.height * canvas.width/canvas.height
      ctx.drawImage(face,(face.width-width)/2,0,width,face.height,0,0,canvas.width,canvas.height)
      shown = -1
    }
    cloud = visible ? face : null
    if (!active || sim.phase !== 'live') {
      epoch++
      cancelAnimationFrame(request)
      request = null
    } else if (!request) follow()
    return visible
  }
  return {load,prepare,show,get layout(){return canvas.hidden ? null : canvas.dataset.view},get available(){return !!motion && enabled}}
}
