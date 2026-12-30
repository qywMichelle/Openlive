import { scarfView, modelFrame, product, winter, clamp } from './display.js'
import { snowScene, camera, indexSuffixes } from './scene.mjs'
import { VoiceOutput } from '../studio/voice.mjs'
import { mountAvatar } from '../studio/avatar.js'
import { cabinHost, hostShot, readingQuestion, requestedShot } from './host.mjs'
import { composition, installPresence } from './presence.mjs'
import { cabinFrames } from './frames.mjs'
import { installDetails } from './details.mjs'
import { c4Text, c4Cues } from './c4.mjs'
import { bindTakes, installTakes } from './takes.mjs'
import show from './show.json'

// The optional private pack precedes Studio's normal app.js in the local build.
const { glb, wear, hold, source, clips, c4, replyClips } = globalThis.snowAssets
const avatar = globalThis.snowAssets.avatar && Uint8Array.from(
  atob(globalThis.snowAssets.avatar), ch => ch.charCodeAt(0)
).buffer
delete globalThis.snowAssets
const scene = snowScene(show)
const hostMode = location.protocol === 'http:' && location.hostname === '127.0.0.1' &&
  new URLSearchParams(location.search).get('host') === '1' ? cabinHost(scene) : null
const stage = document.getElementById('stage')
const takes = installTakes(scene,stage)
const canvas = document.getElementById('snowCanvas')
const controls = document.getElementById('snowControls')
const status = document.getElementById('snowStatus')
// Keep the original five chapters and their file picker separate from this fixed take.
const single = c4 && {
  ...scene, id:'cabin-c4', title:'雪屋 · C4 数字人',
  chapters:['雪屋试戴'], script:[c4Text],
  goal:'随讲解自动展示围巾配色和格纹细节，回答提问时切换商品镜头。'
}
const movie = (c4 || hostMode) && document.createElement('video')
let introAvailable = false
// Phrase boundaries fall within the pauses of the verified Mac audio.
const coatCues = [
  [0,1500,'配深灰大衣时，'],
  [1500,4260,'可以把浅驼色的一面翻到领口，'],
  [4260,6360,'留一条细红线在外面。']
]
const coatText = coatCues.map(row=>row[2]).join('')
const coat = hostMode && document.createElement('video')
const openingButton = document.createElement('button')
openingButton.id = 'cabinOpening'
openingButton.title = '开播前切换已备好的数字人片段'
let useCoat = false
function selectOpening(value) {
  useCoat = value
  openingButton.textContent = useCoat ? '开场 · 大衣搭配 6 秒' : introAvailable ? '开场 · 雪屋 32 秒' : '开场 · 直接讲解'
}
openingButton.onclick = () => selectOpening(!useCoat)
const frameButton = document.createElement('button')
frameButton.hidden = true
frameButton.textContent = '云端备片'
frameButton.title = '只为下段主动讲解向画面服务发送合成语音。弹幕回答和人工发言不申请画面'
frameButton.setAttribute('aria-pressed','false')
frameButton.onclick = () => frameButton.setAttribute('aria-pressed',String(!framesOn()))
function framesOn() { return frameButton.getAttribute('aria-pressed') === 'true' }
const presence = hostMode && installPresence(stage,controls,paint)
function prepareIntro(enabled, frames, sample, motion) {
  if (!hostMode) return
  if (frames === true && !frameButton.isConnected) {
    controls.prepend(frameButton)
    frameButton.hidden = active?.scene !== hostMode
  }
  if (motion && enabled) presence.load()
  introAvailable = enabled === true
  if (introAvailable && !movie.src) movie.src = './cabin-c4.mp4'
  if (sample && !coat.src) {
    coat.className = 'recordedTake'
    coat.setAttribute('aria-label','雪屋 · 大衣搭配')
    coat.playsInline = true
    coat.preload = 'auto'
    coat.onloadeddata = () => {
      if (!openingButton.isConnected) {
        controls.prepend(openingButton)
        openingButton.hidden = active?.scene !== hostMode
        const preferCoat = new URLSearchParams(location.search).get('opening') === 'coat'
        selectOpening((!active || active.phase === 'ready') && (preferCoat || !introAvailable))
      }
      paint()
    }
    coat.src = './cabin-coat.mp4'
  }
}
if (movie) {
  movie.className = 'recordedTake'
  movie.setAttribute('aria-label','雪屋 C4 · 围巾试戴')
  movie.playsInline = true
  movie.preload = 'auto'
  movie.onloadeddata = () => paint()
  movie.onseeked = () => paint()
  if (c4) movie.src = 'data:video/mp4;base64,' + c4
}
function bind(voice, selected, plan, voiceName) {
  if (selected === hostMode) {
    voice.prepareMotion = presence.prepare
    if (voiceName === 'kokoro' && replyClips) {
      const local = new Map(replyClips)
      voice.replyClip = (text, turn) => !active.manual && (turn.returning || requestedShot(turn.question)) ? local.get(text) : null
    }
    if (frameButton.isConnected && framesOn()) {
      voice.frames = (id,n) => cabinFrames(id,n,true)
      voice.prepareLeadMs = 24000
      voice.leadSeconds = () => (active?.speechRemaining || 0)/1000
      voice.allowFrames = () => active?.scene === hostMode && !active.manual
    }
    const clip = useCoat && !coat.error && coat.readyState >= 2 ? coat : introAvailable && movie
    if (!clip || clip.error || clip.readyState < 1) return voice
    if (clip.currentTime) clip.currentTime = 0
    plan.intro = clip === coat ? coatText : c4Text
    const opening = { chapters:['雪屋开场'], script:[plan.intro] }
    const cues = clip === coat ? coatCues : c4Cues
    const takesForHost = new Map([[0,{video:clip,cues}]])
    return bindTakes(voice,opening,takesForHost,stage,() => takesForHost.clear())
  }
  if (selected !== single) return takes.bind(voice)
  const fixed = new Map([[0,{video:movie,cues:c4Cues}]])
  return bindTakes(voice,single,fixed,stage)
}
const details = movie && installDetails(stage,controls,paint)
const screen = canvas.getContext('2d', { alpha:false })
const plate = document.createElement('canvas')
plate.width = 1600
plate.height = 900
const context = plate.getContext('2d',{alpha:false})
const host = document.getElementById('snowHost')
let hosted = false
function showPresenter() {
  return hosted && active && active.scene !== single
}
function togglePresenter(value) {
  hosted = value
  host.setAttribute('aria-pressed',String(value))
  stage.classList.toggle('hosted',!!showPresenter())
  paint()
}
function hostReady(ok, detail = '') {
  host.title = ok ? '显示或隐藏 3D 讲解员' : String(detail).slice(0,120)
  host.disabled = !ok
  host.textContent = ok ? '动态主播' : '3D 主播不可用'
  host.hidden = active?.scene === single || (!ok && active?.scene === hostMode)
  togglePresenter(ok && !(hostMode && active?.scene === hostMode && introAvailable))
}
host.onclick = () => togglePresenter(!hosted)
const spectrum = new Uint8Array(512)
function direction(output) {
  if (!showPresenter()) return null
  const speaking = active.phase === 'live' && !!active.subtitle
  let low = 0, high = 0
  if (speaking && output?.active) {
    output.analyser.getByteFrequencyData(spectrum)
    const hz = output.context.sampleRate / output.analyser.fftSize
    for (let i=1; i<spectrum.length && i*hz<3600; i++) {
      const strength = Math.pow(10,(spectrum[i]-255)/73)
      if (i*hz < 850) low += strength
      if (i*hz > 1400) high += strength
    }
  }
  return {shot,time:active.time/1000,paused:active.phase === 'paused',speaking,low,high}
}

// Keep the presenter in the snowy window, with an uncropped detail shot on the left.
function composite() {
  if (!showPresenter() || stage.classList.contains('recording')) return screen.drawImage(plate,0,0)
  screen.drawImage(photos.wear,1020,0,652,756,824,0,776,900)
  if (shot === 'wear') screen.drawImage(plate,196,0,824,900,0,0,824,900)
  else if (shot === 'hold') {
    screen.fillStyle = '#33231d'
    screen.fillRect(0,0,824,900)
    screen.drawImage(plate,0,164,824,464)
    screen.fillStyle = '#f8e9d4'
    screen.font = '500 33px sans-serif'
    screen.fillText('展开看格纹   /   AI 手持展示',56,713)
  } else if (shot === 'model' && view) {
    screen.drawImage(plate,388,0,824,900,0,0,824,900)
  } else {
    screen.fillStyle = '#f5f5f5'
    screen.fillRect(0,0,824,900)
    screen.drawImage(plate,758,0,842,900,0,10,824,880)
  }
  screen.fillStyle = '#e4c9a9'
  screen.fillRect(822,0,4,900)
}
const buttons = [...controls.querySelectorAll('[data-shot]')]
const labels = { wear:'AI 试戴', hold:'AI 手持展示', model:'3D 示意 · 可拖动', source:'商品原图 · 流苏', label:'商品原图 · 标签' }
let active, view, shot, start, lock = 'auto', yaw = 0, zoom = 1, drag, ready = false

async function decode(data, type='png') {
  const image = new Image()
  image.src = 'data:image/' + type + ';base64,' + data
  await image.decode()
  return image
}
const photos = {}
function select(value) {
  lock = value
  yaw = 0
  zoom = 1
  shot = null
  for (const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.shot===lock))
}
// The main Studio loop updates controls at 80 ms intervals. Only redraw the
// presenter between ticks, and stop polling when the track or shot changes.
let animation, paintedFace, answering
function followFrames() {
  animation = null
  const track = active?.current?.track
  if (!track?.frames || active.manual || lock !== 'auto' || active.phase !== 'live') return
  const face = track.frame
  if (face !== paintedFace) paint()
  if (!animation) animation = requestAnimationFrame(followFrames)
}
function paint() {
  if (!active || !ready) return
  openingButton.disabled = frameButton.disabled = !['ready','ended'].includes(active.phase)
  const track = active.current?.track
  const video = track?.video && !track.stopped ? track.video : null
  const preview = active.scene === single && active.phase === 'ready' &&
    lock === 'auto' && movie.readyState >= 2
  const recorded = !!video || preview
  if (video) {
    const corner = active.scene === hostMode && lock !== 'auto' && presence.available && !active.manual
    video.hidden = lock !== 'auto' && !corner
    video.classList.toggle('cornerTake',corner)
  }
  const speaking = !active.manual && ['live','paused'].includes(active.phase)
  const automatic = lock === 'auto' && speaking
  const narrating = active.scene === hostMode && speaking && !recorded
  const turn = active.current
  const introducing = narrating && readingQuestion(turn,active.subtitle)
  const answer = narrating && turn?.isReply && !introducing ? turn : null
  const requested = answer && requestedShot(answer.question)
  // These full shots already contain a close-up or a moving 3D view.
  const full = turn?.returning || introducing || requested && requested !== 'hold' || (narrating && presence.available &&
    (turn?.step === '流苏与下摆' || turn?.step === '围法比较'))
  const withDetails = details?.(active.scene === single || active.scene === hostMode,
    automatic && video === movie ? video : null, photos, (narrating && !full) || (video && video === coat) ? active : null, automatic)
  const face = narrating && automatic && track?.frame
  paintedFace = face
  if (automatic && narrating && track?.frames && active.phase === 'live' && !animation) {
    animation = requestAnimationFrame(followFrames)
  }
  stage.classList.toggle('recording',recorded || !!face)
  const t = active.time / 1000
  // Hold the previous shot through short handoffs, without guessing which
  // question the planner will select from a burst.
  const between = narrating && !turn && !active.standby
  const hold = between || (introducing && !presence.available)
  const next = active.scene === hostMode && lock === 'auto'
    ? (hold && shot) || hostShot(turn,active.subtitle,withDetails && narrating)
    : camera(active.scene, turn, active.subtitle, lock)
  // Start a fresh turntable even when the preceding shot was also 3D.
  if (answer && answer !== answering) start = t
  answering = answer
  if (shot !== next || recorded !== (canvas.dataset.recorded === '1')) {
    canvas.dataset.recorded = recorded ? '1' : '0'
    shot = next
    start = t
    canvas.classList.toggle('draggable',shot === 'model' && !!view)
  }
  const label = shot === 'model' && !view ? '3D 不可用 · 商品原图' : labels[shot]
  const sound = recorded ? ' · 视频原声' : !active.current ? '' : track ? ' · 合成旁白' : ' · 仅字幕'
  const layout = composition(turn,lock,shot,introducing,presence?.layout)
  const cornerFrame = face && layout === 'corner' && presence?.available
  const present = presence?.show(active.scene === hostMode ? active : null,
    narrating && (!face || cornerFrame) && !hosted && !active.voiceFailed && active.voice && !active.standby && layout,
    cornerFrame ? face : null)
  const corner = (present && layout === 'corner') || video?.classList.contains('cornerTake')
  stage.classList.toggle('cabinCorner',!!corner)
  const description = face && present ? label + ' · 已备主播小窗'
    : face ? '已备讲解 · 本地语音'
    : present && layout === 'main' ? '雪屋主播 · 本地动作'
    : present ? label + ' · 主播小窗'
    : video && video === coat && lock === 'auto' ? '大衣搭配 · 已备短片'
    : active.scene === single && track?.replaced ? '视频无法播放 · 已切换旁白'
    : preview ? 'C4 · 32.4 秒 · 八句口播'
    : recorded && lock === 'auto' ? (active.scene === hostMode ? '云端 C4 录播 · 原声' : '本地口播视频 · 原声') : label + sound
  if (status.textContent !== description) {
    status.textContent = description
    canvas.setAttribute('aria-label',description)
  }
  if (face && !present) {
    const width = face.height * canvas.width / canvas.height
    return screen.drawImage(face,(face.width-width)/2,0,width,face.height,0,0,canvas.width,canvas.height)
  }
  if (present && layout === 'main') return
  if (preview) return screen.drawImage(movie,0,0,canvas.width,canvas.height)
  if (recorded && lock === 'auto') return
  const elapsed = t - start
  const remaining = active.speechRemaining / 1000
  let angle = yaw
  if (lock === 'auto' && !hold) {
    // A streamed TTS duration grows as new audio arrives. Never rotate backwards.
    if (requested === 'model') {
      angle = 2 * Math.PI * Math.min(1,elapsed/4)
    } else angle = 2 * Math.PI * elapsed / Math.max(.2, elapsed+remaining)
  }
  if (shot === 'wear' || shot === 'hold') {
    winter(context,photos[shot],t,elapsed,shot==='hold')
  } else if (shot === 'model' && view) {
    yaw = angle
    modelFrame(context,view,[angle-.32,.17,zoom],true)
  } else product(context,photos.source,Math.min(6,elapsed),shot === 'label',corner)
  composite()
}
function update(sim) {
  takes.update(sim)
  if (sim === active) return paint()
  if (!sim.scene.cabin && !active) return
  presence?.show(null,null)
  stage.classList.remove('cabinCorner')
  active = sim.scene.cabin ? sim : null
  details?.(sim.scene === single,null,photos)
  openingButton.hidden = frameButton.hidden = sim.scene !== hostMode
  host.hidden = sim.scene === single || (host.disabled && sim.scene === hostMode)
  if (sim.scene === single && sim.phase === 'ready' && movie.currentTime) movie.currentTime = 0
  canvas.hidden = controls.hidden = !active
  stage.classList.toggle('snow',!!active)
  stage.classList.remove('recording')
  stage.classList.toggle('hosted',!!showPresenter())
  select('auto')
  paint()
}
for (const button of buttons) button.onclick = () => { select(button.dataset.shot); paint() }
canvas.onpointerdown = event => {
  if (shot !== 'model' || !view) return
  canvas.setPointerCapture(event.pointerId)
  if (lock === 'auto') {
    const current = yaw
    select('model')
    yaw = current
    paint()
  }
  drag = [event.clientX,yaw]
}
canvas.onpointermove = event => {
  if (shot !== 'model' || !drag || !canvas.hasPointerCapture(event.pointerId)) return
  yaw = drag[1] - (event.clientX-drag[0])*7/canvas.clientWidth
  paint()
}
canvas.onwheel = event => {
  if (shot !== 'model' || !view) return
  event.preventDefault()
  zoom = clamp(zoom*Math.exp(-event.deltaY*.0015),.7,2.25)
  paint()
}
status.textContent = '正在加载雪屋…'
Promise.all([decode(wear),decode(hold),decode(source,'avif'),scarfView(glb).catch(()=>null)])
  .then(result => {
    [photos.wear,photos.hold,photos.source,view] = result
    ready = true
    paint()
  }).catch(() => {
    status.textContent = '雪屋素材未能加载，请检查浏览器是否支持 AVIF。'
    for (const b of buttons) b.disabled = true
  })
globalThis.OpenLiveCabin = { scene, single, hostMode, update, bind, prepareIntro, VoiceOutput, avatar, mountAvatar, hostReady, direction, clips:clips && indexSuffixes(clips) }
