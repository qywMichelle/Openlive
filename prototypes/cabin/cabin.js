import { shotAt, clock } from './timeline.mjs'
import { render, scarfView, clamp } from './display.js'

const $ = id => document.getElementById(id)
const film = $('film'), c = film.getContext('2d', { alpha:false }), seek = $('seek')
const {show, cues} = assets
const audio = new Audio('data:audio/wav;base64,' + assets.wav)
const images = {}
const svg = path => '<svg viewBox="0 0 24 24">' + path + '</svg>'
const playIcon = svg('<path d="M6 4v16l13-8Z" fill="currentColor"/>')
const pauseIcon = svg('<path d="M8 5v14m8-14v14" stroke-width="4"/>')
let view, manual, chapter = -1, dragging, animation, recording, source, bus, destination, speaker, muted = false
let request = 0
const choose = i => cues.find(cue => cue[1] === i)[0]

function draw() {
  const t = audio.currentTime
  const frame = shotAt(cues,t)
  render(c,images,view,{show,cues,duration:audio.duration},frame,t,manual)
  if (chapter !== frame.chapter || manual) {
    chapter = frame.chapter
    $('count').textContent = manual ? '360°' : '0' + (chapter+1) + ' / 05'
    Array.from($('chapters').children).forEach((b,i) =>
      b.setAttribute('aria-current',String(!manual && chapter === i)))
  }
  $('words').textContent = manual ? '拖动或缩放查看围巾，双击恢复正面。退出后保留原进度。' : frame.line
  $('kind').textContent = manual ? '交互查看' : '本段口播'
  $('elapsed').textContent = clock(t)
  seek.value = t
  seek.style.setProperty('--done', t/audio.duration*100 + '%')
}

function sync() {
  const paused = audio.paused
  $('play').innerHTML = paused ? playIcon + (audio.ended ? '重新试播' : !audio.currentTime ? '开始试播' : '继续试播') : pauseIcon + '暂停'
  $('screenPlay').textContent = paused ? '播放' : '暂停'
  $('status').textContent = recording ? '录制中' : manual ? '模型查看' : paused ? audio.ended ? '已播完' : audio.currentTime ? '已暂停' : '待开播' : '模拟试播中'
  $('status').classList.toggle('record', !!recording)
  film.classList.toggle('orbit',!!manual)
  $('orbit').setAttribute('aria-pressed',String(!!manual))
  $('modeLabel').textContent = manual ? '退出 3D' : '查看 3D'
  for (const el of [$('play'), $('screenPlay'), $('reset'), seek, ...$('chapters').children]) el.disabled = !!recording
  $('orbit').disabled = !view || !!recording
  $('save').querySelector('span').textContent = recording ? '取消录制' : '录制视频'
  chapter = -1
  draw()
}

function tick() {
  draw()
  if (!audio.paused) animation = requestAnimationFrame(tick)
}

function setupSound() {
  if (!bus) {
    bus = new AudioContext()
    source = bus.createMediaElementSource(audio)
    destination = bus.createMediaStreamDestination()
    speaker = bus.createGain()
    source.connect(destination)
    source.connect(speaker).connect(bus.destination)
    speaker.gain.value = muted ? 0 : 1
  }
  return bus
}
async function start() {
  const id = ++request
  manual = null
  if (audio.ended) audio.currentTime = 0
  try {
    await Promise.all([setupSound().resume(), audio.play()])
    if (request !== id) return
    cancelAnimationFrame(animation)
    sync()
    tick()
  } catch {
    if (request !== id) return
    audio.pause()
    if (recording) stopCapture(false)
    sync()
    $('status').textContent = '请点击重试播放'
  }
}

function toggle() {
  if (recording) return
  if (audio.paused) start()
  else { request++; audio.pause(); sync() }
}
function go(time) {
  if (recording) return
  manual = null
  audio.currentTime = time
  sync()
}

function stopCapture(keep) {
  if (!recording) return
  request++
  recording.keep = keep
  if (recording.rec.state !== 'inactive') recording.rec.stop()
  recording = null
  audio.pause()
  sync()
}

async function capture() {
  if (recording) { stopCapture(false); return }
  let frames
  try {
    request++
    setupSound()
    audio.pause()
    go(0)
    frames = film.captureStream(30)
    const media = new MediaStream([...frames.getVideoTracks(),...destination.stream.getAudioTracks()])
    const mimeType = ['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t))
    const rec = new MediaRecorder(media,{mimeType, videoBitsPerSecond:8000000})
    const session = {rec,keep:false}
    const parts = []
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
    rec.onerror = () => { if (recording !== session) return; stopCapture(false); $('status').textContent = '录制失败，请重试' }
    rec.onstop = () => {
      frames.getTracks().forEach(t=>t.stop())
      if (!session.keep || !parts.length) return
      const link = document.createElement('a')
      link.download = 'OpenLive-SnowCabin.' + (rec.mimeType.includes('mp4')?'mp4':'webm')
      link.href = URL.createObjectURL(new Blob(parts,{type:rec.mimeType}))
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
      $('status').textContent = '已完成录制'
    }
    rec.start(1000)
    recording = session
    sync()
    await start()
  } catch {
    frames?.getTracks().forEach(t => t.stop())
    stopCapture(false)
    $('status').textContent = '浏览器不支持录制'
  }
}

function sound() {
  if (speaker) speaker.gain.value = muted ? 0 : 1
  $('mute').innerHTML = svg('<path d="M3 9v6h4l6 5V4L7 9Z"/>' +
    (muted ? '<path d="m17 10 5 5m0-5-5 5"/>' : '<path d="M16 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>'))
  $('mute').title = muted ? '恢复声音' : '静音'
  $('mute').setAttribute('aria-label',$('mute').title)
}
function setup() {
  $('play').onclick = $('screenPlay').onclick = toggle
  $('mute').onclick = () => { muted = !muted; sound() }
  $('reset').onclick = () => go(0)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && recording) {
      stopCapture(false)
      $('status').textContent = '录制已取消，请在前台录制'
    }
  })
  $('orbit').onclick = () => {
    request++
    audio.pause()
    manual = manual ? null : [-.31,.15,1]
    sync()
  }
  $('full').onclick = () => $('screen').requestFullscreen()
  $('exit').onclick = () => document.exitFullscreen()
  $('save').onclick = capture
  $('save').disabled = !window.MediaRecorder || !film.captureStream
  $('play').disabled = false
  seek.max = audio.duration
  seek.oninput = () => go(+seek.value)
  $('total').textContent = clock(audio.duration)
  audio.onended = () => { stopCapture(true); sync() }
  film.onpointerdown = e => {
    if (!manual) return
    film.setPointerCapture(e.pointerId)
    dragging = [e.clientX,e.clientY,...manual]
  }
  film.onpointermove = e => {
    if (!dragging || !manual || !film.hasPointerCapture(e.pointerId)) return
    const [x,y,a,b] = dragging
    manual[0] = a - (e.clientX-x)*8/film.clientWidth
    manual[1] = clamp(b + (e.clientY-y)*3/film.clientHeight,-1.25,1.25)
    draw()
  }
  film.ondblclick = () => { if (manual) { manual = [0,.12,1]; draw() } }
  film.onwheel = e => {
    if (!manual) return
    e.preventDefault()
    manual[2] = clamp(manual[2] * Math.exp(-e.deltaY*.0016),.65,2.6)
    draw()
  }
  window.onkeydown = e => {
    if (e.code === 'Space' && !e.repeat && !e.target.closest('input,button')) {
      e.preventDefault()
      toggle()
    }
  }
  const thumb = document.createElement('canvas')
  thumb.width=256; thumb.height=202
  const brush = thumb.getContext('2d')
  show.forEach(([name,mode],i) => {
    const btn = document.createElement('button')
    btn.className = 'track'
    btn.onclick = () => go(choose(i))
    btn.innerHTML = '<img alt=""><span>' + name + '<small>' + clock(choose(i)) + '</small></span>' +
      svg('<path d="M4 10v4m5-9v14m6-11v8m5-6v4" stroke-width="2.6"/>')
    if (mode === 'model' && view) {
      brush.fillStyle = '#e6d7c3'
      brush.fillRect(0,0,256,202)
      brush.drawImage(view(-.35,.16,1.47),0,29,1200,947,0,0,256,202)
    } else {
      const img = images[mode] || images.source
      const [x,y,w] = [[221,28,985],[640,234,980],[400,450,1500],[825,1175,965],[375,335,684]][i]
      brush.drawImage(img,x,y,w,w*202/256,0,0,256,202)
    }
    btn.firstChild.src = thumb.toDataURL('image/jpeg',.88)
    $('chapters').append(btn)
  })
  sound()
  sync()
  $('loading').hidden = true
  if (!view) $('status').textContent = '3D 不可用 · 已切换原图'
}

async function prepare() {
  const ready = new Promise((resolve,reject) => {
    if (audio.readyState) resolve()
    else { audio.onloadedmetadata = resolve; audio.onerror = reject }
  })
  await Promise.all([ready,...['wear','hold','source'].map(async name => {
    const image = images[name] = new Image()
    image.src = 'data:image/' + (name==='source' ? 'avif' : 'png') + ';base64,' + assets[name]
    await image.decode()
  })])
  try { view = await scarfView(assets.glb) } catch { view = null }
  setup()
}
prepare().catch(() => { $('loading').textContent = '资源加载失败，请在新版 Chrome 中打开。' })
