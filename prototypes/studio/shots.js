// The director observes playback only. It never subscribes to a draft or a model request.
const ProductShots = (() => {
  const builtins = new Set(['scale','pour','grinder','scarf'])
  const isPhoto = src=>typeof src==='string' && src.startsWith('data:image/jpeg;base64,')
  const imageOK = src=>builtins.has(src) || (isPhoto(src) && src.length <= 192000 &&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(src))

  function validate(rows,lines,label,readText) {
    if (rows===undefined) return []
    if (!Array.isArray(rows) || rows.length > 4) throw Error(label+'最多可添加 4 张图片')
    const seen = new Set()
    return rows.map(row=>{
      if (!row || typeof row !== 'object' || Object.keys(row).some(k=>!['cue','label','image','x','y'].includes(k)) ||
          !imageOK(row.image)) throw Error(label+'的图片无效，请重新选择')
      const cue = readText(row.cue,16,label+'图片提示词')
      if (!lines.some(s=>s.includes(cue))) throw Error(label+'的图片提示词「'+cue+'」未出现在讲稿中')
      if (seen.has(cue)) throw Error(label+'的图片提示词重复')
      seen.add(cue)
      const {x=50,y=50} = row
      if (![x,y].every(n=>Number.isInteger(n) && n>=0 && n<=100)) throw Error(label+'图片焦点无效')
      return {cue,label:readText(row.label,24,label+'图片说明'),image:row.image,x,y}
    })
  }

  function match(sim) {
    const turn = sim.current
    if (!sim.scene.rundown || sim.manual || !turn || !['live','paused'].includes(sim.phase)) return null
    if (!turn.step && !turn.isReply) return null
    const heard = sim.subtitle.slice(turn.lead?.length || 0)
    if (!heard) return null
    const topic = sim.host.order[sim.host.index]
    // A cue split across an interruption can complete on the resumed suffix.
    const pending = turn.step && sim.host.pending
    const before = pending ? pending.original.slice(0,-pending.text.length) : ''
    const spoken = before+heard
    const topics = turn.isReply ? sim.host.order : [topic]
    let best = null, end = before.length, ambiguous = false
    for (const item of topics) {
      for (const shot of item?.shots || []) {
        const at = spoken.lastIndexOf(shot.cue)
        if (at < 0) continue
        const until = at+shot.cue.length
        if (until <= before.length) continue
        if (until > end || (until===end && shot.cue.length > best.cue.length)) {
          best = shot
          end = until
          ambiguous = false
        } else if (until===end && shot.cue===best.cue) ambiguous = true
      }
    }
    return !best || ambiguous ? null : {shot:best,end}
  }

  function director() {
    let turn, current, endpoint, since, closed
    return {
      close(){ closed = true },
      frame(sim) {
        const {shot,end} = match(sim) || {}
        if (turn!==sim.current || current!==shot || endpoint!==end) {
          endpoint = end
          turn = sim.current
          current = shot
          since = sim.time
          closed = false
        }
        const age = sim.time-since
        if (!shot || closed || age>=6500) return null
        return {shot,zoom:age>=750 && age<5500}
      }
    }
  }

  // Decode local rasters only, then encode a bounded, metadata-free display copy.
  async function photo(file) {
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type) || file.size > 12*1024*1024) {
      throw Error('请选择 12 MB 以内的 JPG、PNG、WebP 或 AVIF 图片')
    }
    const bitmap = await createImageBitmap(file).catch(()=>null)
    if (!bitmap) throw Error('图片无法读取，请换一张')
    try {
      const canvas = document.createElement('canvas')
      for (const size of [960,720,512,384]) {
        const scale = Math.min(1,size/Math.max(bitmap.width,bitmap.height))
        canvas.width = Math.max(1,Math.round(bitmap.width*scale))
        canvas.height = Math.max(1,Math.round(bitmap.height*scale))
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#fff'
        ctx.fillRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
        const src = canvas.toDataURL('image/jpeg',.84)
        if (imageOK(src)) return src
      }
      throw Error('图片过大，请换一张')
    } finally { bitmap.close() }
  }

  function draw(box,shot) {
    if (isPhoto(shot.image)) {
      const img = document.createElement('img')
      img.alt = shot.label
      img.src = shot.image
      box.replaceChildren(img)
    } else {
      const ns = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(ns,'svg')
      svg.setAttribute('viewBox','0 0 240 180')
      const use = document.createElementNS(ns,'use')
      use.setAttribute('href','#demo-'+shot.image)
      svg.append(use)
      box.replaceChildren(svg)
    }
  }

  function mount(panel) {
    const control = director(), box = panel.querySelector('.shotFrame')
    let last, lastCard
    panel.querySelector('button').onclick = ()=>{control.close(); panel.hidden=true}
    return (sim,card)=>{
      const frame = control.frame(sim)
      panel.hidden = !frame
      if (!frame) {
        if (last) box.replaceChildren()
        last = lastCard = null
        return false
      }
      const {shot,zoom} = frame
      if (last!==shot) {
        draw(box,shot)
        box.firstChild.style.transformOrigin = shot.x+'% '+shot.y+'%'
      }
      if (last!==shot || lastCard!==card) {
        panel.querySelector('small').textContent = card ? shot.label : ''
        panel.querySelector('strong').textContent = card?.heading || shot.label
        panel.querySelector('span').textContent = card?.note || ''
        last = shot
        lastCard = card
      }
      panel.classList.toggle('focused',zoom)
      return true
    }
  }
  return {validate,match,director,photo,draw,mount,isPhoto}
})()
if (typeof module !== 'undefined') module.exports = ProductShots
