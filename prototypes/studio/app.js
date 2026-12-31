const cabin = globalThis.OpenLiveCabin
const preview = location.protocol === 'file:' && (cabin || globalThis.OpenLiveKeyboard)
const previewVoice = () => !preview || sim.scene.id === preview.scene.id || sim.scene === preview.single
if (cabin) scenes.push(cabin.scene)
if (cabin?.single) scenes.push(cabin.single)
if (cabin?.hostMode) scenes.push(cabin.hostMode)
const byId = id => document.getElementById(id)
const scene = byId('scene'), auto = byId('auto'), feed = byId('feed')
const text = byId('text'), author = byId('author'), stage = byId('stage')
const productShot = byId('productShot'), programCard = byId('programCard')
const showShot = ProductShots.mount(productShot)
const start = byId('start'), subtitle = byId('subtitle')
const viewer = byId('viewer')
const brain = byId('brain')
const headers = { 'Content-Type': 'application/json', 'X-OpenLive': 'studio' }
const goal = byId('goal'), manualText = byId('manualText')
const onlineOption = brain.querySelector('[value=ai]')

const smart = byId('smart'), web = byId('web')
const chatHelper = byId('chatHelper')
let researchAvailable = false, cabinModel = '', normalModel = '', programModel = ''

function assistant() {
  if (scenes[scene.selectedIndex].makeHost || scenes[scene.selectedIndex].cabin || !researchAvailable || brain.value !== 'ai' || (!smart.checked && !web.checked)) return null
  const options = { smart: smart.checked, web: web.checked }
  return async (payload, signal) => {
    const response = await fetch('./api/research', {
      method: 'POST', headers, body: JSON.stringify({ ...payload, ...options }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(27000)])
    })
    if (!response.ok) throw new Error('Research unavailable')
    return response.json()
  }
}

let preferQS = new URLSearchParams(location.search).get('qs') === '1'
function showIdle(state) {
  const button = byId('qsIdle')
  if (!button) return
  button.hidden = !state
  if (!state) return
  const active = state.state === 'running'
  button.disabled = !active
  button.textContent = active ? '停止保活 · 已发 ' + state.pings + ' 次'
    : ({auth:'保活已停 · 请更新密钥',failed:'保活失败 · 已停止',expired:'保活已到期'})[state.state] || '保活已停止'
}
byId('qsIdle')?.addEventListener('click', async () => {
  try {
    const response = await fetch('./api/cabin/idle/stop', { method:'POST', headers })
    if (!response.ok) throw Error()
    showIdle(await response.json())
  } catch { byId('qsIdle').textContent = '未确认停止 · 点击重试' }
})

async function refreshBrain() {
  if (location.protocol === 'file:' || brain.disabled) return
  let online = false, research = false, modelName = '', cabinName = '', programName = '', visionAvailable = false
  try {
    const res = await fetch('./api/brain', { headers, cache: 'no-store', signal: AbortSignal.timeout(4500) })
    if (res.ok) {
      const info = await res.json()
      showIdle(info.qsIdle)
      programVideo = info.programVideo===true && location.hostname==='127.0.0.1'
      visionAvailable = info.programVision===true && location.hostname==='127.0.0.1'
      cabin?.prepareIntro?.(info.c4, info.cabinFrames, info.coat, info.cabinMotion)
      if (info.voice && !mediaRequested) {
        setupMedia(info)
        if (!info.avatar) cabin?.hostReady(false)
      }
      online = info.online === true && info.agent === true
      if (typeof info.model === 'string') modelName = info.model
      if (typeof info.cabinModel === 'string') cabinName = info.cabinModel
      if (typeof info.programModel === 'string') programName = info.programModel
      research = online && info.research === true
    }
  } catch { /* The local simulator remains available. */ }
  if (brain.disabled) return
  byId('visionOpen').hidden = !visionAvailable
  showQuick()
  const changed = sim.scene.rundown ? programName !== programModel
    : sim.scene === cabin?.hostMode && cabinName !== cabinModel
  programModel = programName
  cabinModel = cabinName
  researchAvailable = research
  normalModel = online ? modelName || 'Agent' : ''
  modelOption(sim.scene)
  if ((onlineOption.disabled || changed) && brain.value === 'ai') brain.value = 'agent'
  if (preferQS && sim.scene === cabin?.hostMode && cabinName && !onlineOption.disabled) brain.value = 'ai'
  preferQS = false
  render()
}

function modelOption(selected) {
  const name = selected.rundown ? programModel : selected === cabin?.hostMode ? cabinModel : normalModel
  onlineOption.disabled = !name || (!!selected.cabin && !selected.makeHost)
  onlineOption.textContent = selected.rundown && !name ? '节目单 · 仅本地' : name ? '模型 · ' + name : '模型 · 未连接'
}

let programVideo=false, preparedOutput
let openOnReady = new URLSearchParams(location.search).get('setup') === '1'
function showQuick() {
  const button=byId('quickOpen')
  button.hidden = byId('visionOpen').hidden || !VoiceOutput || !!cabin
  if (openOnReady && !button.hidden) {
    openOnReady = false
    button.click()
  }
}
let mediaRequested = false, VoiceOutput, output, unmount, voiceName
const audioOn = byId('audioOn')
const rate = byId('rate')
const avatarFile = byId('avatarFile')
const cast = byId('cast')
let currentAvatar = ''
cast.onchange = () => loadAvatar(cast.value)

let productView, sceneChosen = false
scene.addEventListener('change', () => { sceneChosen = true })
async function setupProduct() {
  const initial = sim
  try {
    const { mountProduct } = preview || await import('./avatar.js')
    productView = await mountProduct(stage, byId('shots'), preview?.productURL)
    scenes.push(keyboardShow)
    scene.add(new Option('云雀 75 · 3D 专场', keyboardShow.id))
    const keyboardEntry = !cabin && (preview || location.port === '8115')
    if (keyboardEntry && !sceneChosen && sim === initial && sim.phase === 'ready' && !scene.selectedIndex &&
        goal.value === defaultGoal(sim.scene) && brain.value === 'agent' && !text.value) {
      scene.selectedIndex = scenes.length - 1
      auto.checked = false
      scene.onchange()
    }
    render()
  } catch {
    byId('media').append(element('span', 'warning', '商品加载失败，可继续普通试播'))
  }
}

async function setupMedia(info) {
  if (info.product === 'cloud75') setupProduct()
  mediaRequested = true
  voiceName = info.voice
  byId('media').hidden = false
  setText('voiceName', info.voice === 'kokoro' ? 'Kokoro 语音' : 'Qwen · ' + info.voice)
  audioOn.disabled = true
  if ('avatar' in info) {
    byId('pickAvatar').hidden = false
    if (info.avatar) cast.add(new Option('小麦 · B', './avatar.vrm'))
    for (const [key, label] of Object.entries(info.cast || {})) {
      cast.add(new Option(label, './cast/' + encodeURIComponent(key) + '.vrm'))
    }
    cast.hidden = !info.cast
    if (info.avatar) loadAvatar('./avatar.vrm')
  }
  try {
    VoiceOutput = preview ? preview.VoiceOutput : (await import('./voice.mjs')).VoiceOutput
  } catch {
    setText('audioState', '无法加载语音组件')
  }
  showQuick()
  render()
}

const backdrop = byId('backdrop')
function changeBackdrop() {
  const dusk = backdrop.value === 'dusk'
  const room = stage.querySelector('.room')
  room.onerror = dusk ? () => {
    backdrop.value = 'classic'
    changeBackdrop()
  } : null
  room.src = dusk ? 'dusk.webp' : 'room.svg#backdrop'
  room.alt = ''
  stage.classList.toggle('dusk', dusk)
}
backdrop.onchange = changeBackdrop

async function loadAvatar(url) {
  cast.disabled = true
  byId('pickAvatar').disabled = true
  setText('avatarState', '加载形象中…')
  const previous = byId('avatarCanvas')
  const canvas = previous.cloneNode(false)
  try {
    const { mountAvatar, programCue } = preview || cabin || await import('./avatar.js')
    const release = await mountAvatar(canvas, url, () => output?.level() || 0, () => {
      if (!sim.scene.rundown) return cabin?.direction(output)
      const detail = !productShot.hidden || !programCard.hidden
      return programCue?.(sim,output,detail)
    })
    unmount?.()
    unmount = release
    previous.replaceWith(canvas)
    canvas.hidden = false
    cabin?.hostReady(true)
    if (!preview && backdrop.hidden) {
      backdrop.hidden = false
      changeBackdrop()
    }
    currentAvatar = typeof url !== 'string' || url.startsWith('blob:') ? '' : url
    cast.options[0].textContent = currentAvatar ? '选择形象' : '本地 VRM'
    setText('avatarState', '3D 主播已就绪')
    refreshQuick()
  } catch (err) {
    if (!unmount) cabin?.hostReady(false,err.message)
    setText('avatarState', unmount ? '加载失败，保留原形象' : '加载失败，使用插画')
  } finally {
    cast.value = currentAvatar
    cast.disabled = false
    byId('pickAvatar').disabled = false
    if (typeof url === 'string' && url.startsWith('blob:')) URL.revokeObjectURL(url)
  }
}

byId('pickAvatar').onclick = () => avatarFile.click()
avatarFile.onchange = () => {
  const file = avatarFile.files[0]
  avatarFile.value = ''
  if (!file) return
  if (file.size > 64 * 1024 * 1024 || !/\.vrm$/i.test(file.name)) {
    setText('avatarState', '请选择 64 MB 以内的 VRM')
    return
  }
  loadAvatar(preview ? file : URL.createObjectURL(file))
}
audioOn.onchange = () => render()

const decisionCodes = { 401:'auth', 403:'auth', 422:'invalid', 429:'limited', 502:'format', 503:'network', 504:'timeout' }

async function decide(input, signal, path = './api/decide') {
  let code
  try {
    const response = await fetch(path, {
      method: 'POST', headers, body: JSON.stringify(input),
      signal: AbortSignal.any([signal, AbortSignal.timeout(location.hostname === '127.0.0.1' ? 50000 : 30000)])
    })
    if (response.ok) return await response.json()
    code = decisionCodes[response.status] || 'network'
  } catch (error) {
    if (signal.aborted) throw error
    code = error.name === 'TimeoutError' ? 'timeout' : error.name === 'SyntaxError' ? 'format' : 'network'
  }
  throw Object.assign(new Error('Decision unavailable'), { code })
}

const captions = { ready: '待开播', live: '试播中', paused: '已暂停', ended: '已结束' }
const avatars = [['🍊', '#fff1dc'], ['🐳', '#dff2ff'], ['🌱', '#e2f7ed'], ['🐱', '#f0e9ff'], ['🌙', '#e4e8ff']]
let sim, panel = 'messages', rendered = 0, planKey
let last = performance.now()
let replyTarget = null
const messageRows = new Map()
let rowKey

function element(tag, className, content) {
  const el = document.createElement(tag)
  el.className = className
  el.textContent = content
  return el
}

function clock(ms) {
  return [3600, 60, 1].map((n, i) => String(Math.floor(ms / (1000*n)) % (i ? 60 : 100)).padStart(2, '0')).join(':')
}

function avatar(name) {
  const [icon, color] = avatars[viewers.indexOf(name)]
  const el = element('span', 'avatar', icon)
  el.style.background = color
  return el
}

function post(message) {
  if (message.role === 'helper') {
    const item = element('article', 'post helperPost')
    const body = element('section', '')
    const meta = element('div', 'row')
    meta.append(element('strong', '', message.author), element('small', '', clock(message.time)))
    const tags = message.authors.map(author => '@' + author).join(' ')
    const ref = message.reason + ' · 回复 #' + message.reply_to.join('、#')
    const line = element('p', '', ' ' + message.text)
    line.prepend(element('b', '', tags))
    body.append(meta, line, element('small', '', ref))
    item.append(element('span', 'avatar', '✦'), body)
    return item
  }
  const item = element('div', 'post')
  const body = element('section', '')
  const meta = element('div', 'row')
  meta.append(element('strong', '', message.author + (message.id ? ' · #' + message.id : '')),
    element('small', '', message.time == null ? '候场' : clock(message.time)))
  body.append(meta, element('p', '', message.text))
  if (message.id) {
    item.dataset.id = message.id
    const status = element('small', 'messageStatus', '')
    const actions = element('div', 'messageActions', '')
    const reply = element('button', 'replyTo', '回复此条')
    const handled = element('button', 'markHandled', '标记已处理')
    reply.type = handled.type = 'button'
    reply.onclick = () => {
      replyTarget = message
      render()
      manualText.focus()
    }
    handled.onclick = () => {
      if (!sim.markHandled(message.id)) return
      if (replyTarget === message) clearReply()
      render()
    }
    actions.append(reply, handled)
    body.append(status, actions)
    messageRows.set(message.id, { item, status, actions, reply, handled })
  }
  item.append(avatar(message.author), body)
  return item
}

function clearReply() {
  replyTarget = null
  manualText.value = ''
}

function renderMessageRows() {
  if (panel !== 'messages' || !(sim instanceof AgentSimulation)) return
  const key = [sim.phase, sim.manual, sim.serial, sim.batch, sim.current?.start,
    sim.queue.length, sim.transferred.length, replyTarget?.id].join('|')
  if (key === rowKey) return
  rowKey = key
  const pending = new Set([...sim.queue, ...sim.transferred].map(m => m.id))
  for (const [id, row] of messageRows) {
    const label = sim.messageStatus(id)
    if (row.status.textContent !== label) row.status.textContent = label
    row.actions.hidden = !sim.manual || !pending.has(id)
    row.handled.disabled = sim.phase !== 'live' || !!sim.current
    row.reply.disabled = row.handled.disabled || replyTarget?.id === id
    row.item.classList.toggle('selected', replyTarget?.id === id)
  }
}

function renderUrgent(active) {
  const urgent = active ? sim.urgentMessages() : []
  byId('urgent').hidden = !urgent.length
  if (!urgent.length) return
  const { id, author, text } = urgent[0]
  setText('urgentText', '需关注 ' + urgent.length + ' 条 · #' + id + ' ' + author + ' ' + text)
  byId('locateUrgent').dataset.id = id
}

function setText(id, value) {
  const node = byId(id)
  if (node.textContent !== value) node.textContent = value
}

function researchRecord({ query, ids, source, hits }) {
  const row = element('article', 'record')
  const ref = ids.length ? '弹幕 ' + ids.map(id => '#' + id).join('、') : '主播查询'
  row.append(element('small', '', source + ' · ' + ref), element('strong', '', query))
  for (const hit of hits) {
    const title = element('b', '', hit.product ? hit.product + ' · ' + hit.title : hit.title)
    if (typeof hit.url === 'string' && (
        hit.url.startsWith('https://zh.wikipedia.org/wiki/') ||
        hit.url === 'https://www.keychron.com/blogs/news/keyboard-size-layout-buying-guide' ||
        hit.url === 'https://bluebottlecoffee.com/brew-guides/pour-over')) {
      const link = element('a', '', '查看原文 ↗')
      link.href = hit.url
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      title.append(link)
    }
    row.append(title, element('p', '', hit.text))
  }
  if (!hits.length) row.append(element('p', '', '没有找到相关资料'))
  return row
}

let researchKey
function renderResources() {
  setText('researchStatus', sim.researchStatus || '收到相关问题时，助理会提前检索资料。')
  const key = JSON.stringify(sim.research)
  if (key !== researchKey) {
    byId('researchList').replaceChildren(...sim.research.slice().reverse().map(researchRecord))
    researchKey = key
  }
}

function renderFeed() {
  if (panel === 'research') return renderResources()
  const tools = panel === 'tools'
  const list = tools ? sim.tools : panel === 'logs' ? sim.events : sim.chat
  if (rendered === list.length) return renderMessageRows()
  const atEnd = rendered < 0 || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 50
  if (rendered <= 0) {
    feed.replaceChildren()
    messageRows.clear()
    rowKey = null
  }
  if (!list.length) {
    const empty = { messages:'还没有弹幕，等你来发第一条', logs:'还没有试播事件', tools:'还没有工具调用' }
    feed.append(element('p', 'empty', empty[panel]))
  } else {
    for (const item of list.slice(Math.max(0, rendered))) {
      if (panel === 'messages') feed.append(post(item))
      else {
        const row = element('div', 'record', tools ? item.detail : item.text)
        const meta = element('small', '', clock(item.time))
        if (tools) meta.append(element('code', '', item.name), element('b', '', item.status))
        row.prepend(meta)
        feed.append(row)
      }
    }
    renderMessageRows()
    if (atEnd) feed.scrollTop = feed.scrollHeight
  }
  rendered = list.length
}

function tab(id) {
  panel = id
  feed.hidden = panel === 'research'
  byId('resources').hidden = !feed.hidden
  for (const button of document.querySelectorAll('.tabs button')) {
    button.setAttribute('aria-pressed', String(button.id === id))
  }
  rendered = -1
  renderFeed()
}

function waiting() {
  return sim.wakeAt > sim.time && sim.wakeReason === '等待结束'
}

function hint() {
  if (sim.phase === 'ready') return brain.value === 'ai'
    ? '开播将持续调用模型，请勿输入敏感信息'
    : '开始试播后即可发送弹幕'
  if (sim.phase === 'ended') return sim instanceof AgentSimulation
    ? '可在直播计划查看复盘，重新试播将清空记录'
    : '本场已结束，重新试播将清空记录'
  if (sim.phase === 'paused') return '模拟时间已冻结，继续后可发送'
  if (sim.manual) return '人工接管中 · 自动回复已暂停'
  if (sim.standby) return (sim.standbyReason || '主播正在等新问题') + ' · 发弹幕可继续'
  if (sim.prepared) return '下一段已备好，当前发言结束后播放'
  if (sim.preparing) return sim.current ? '正在讲解，同时准备下一段…' : '正在准备下一段…'
  if (sim.thinking) return '正在等待模型返回…'
  if (waiting() && !sim.current) return '小麦主动留出互动时间，可以发送弹幕'
  if (sim.queue.length) return '待处理弹幕 · ' + sim.queue.length + ' 条'
  return '按 Enter 发送弹幕'
}

function renderAudience() {
  const room = sim.roomState()
  setText('recentChat', '近 30 秒 · ' + room.participants + ' 人发言 · ' + room.recent + ' 条')
  const quiet = Math.floor(room.quiet_seconds)
  const profiles = sim.viewerProfiles()
  setText('quiet', !profiles.length ? '暂无弹幕' : quiet ? '已安静 ' + quiet + ' 秒' : '刚刚发言')
  const profile = profiles.find(p => p.author === viewer.value)
  setText('viewerCount', '本场 ' + (profile?.count || 0) + ' 条弹幕')
  setText('viewerLast', profile?.last_text || '本场尚未发言')
  setText('viewerMemory', profile?.memory || '暂无记录')
}

function renderPlan() {
  const agent = sim instanceof AgentSimulation
  const steps = agent ? sim.plan : sim.scene.chapters
  const active = agent ? sim.current?.step : sim.current?.label
  const done = agent ? sim.done : steps.slice(0, sim.next).filter(step => step !== sim.failedChapter)
  const key = JSON.stringify([steps, done, active])
  if (key !== planKey) {
    planKey = key
    byId('steps').replaceChildren(...steps.map((title, i) => {
      const state = title === active ? 'active' : done.includes(title) ? 'done' : ''
      const li = element('li', state, title)
      li.prepend(element('span', '', state === 'done' ? '✓' : i + 1))
      return li
    }))
  }
  byId('steps').hidden = !steps.length
  setText('progress', steps.length ? steps.filter(t => done.includes(t)).length + ' / ' + steps.length : '等待制定')
  byId('roomStats').hidden = byId('insights').hidden = !agent
  if (!agent) return
  renderAudience()
  setText('summary', sim.summary || (sim.thinking ? '正在制定直播计划…' : '开播后，小麦会根据目标安排讲解顺序。'))
  setText('memory', sim.memory || '暂无记录')
  const seconds = Math.ceil((sim.wakeAt - sim.time) / 1000)
  if (waiting() && sim.phase === 'live' && !sim.manual && !sim.thinking) {
    setText('progress', byId('progress').textContent + '  ·  ' + seconds + ' 秒后唤醒')
  }
}

function render() {
  const { phase, chat, current, next } = sim
  QuickStudio.sync(byId('quickMovie'),sim,output)
  cabin?.update(sim)
  if (preview) {
    byId('media').hidden = !previewVoice()
    setText('voiceName', sim.scene === cabin?.single ? '视频原声与问答' : 'Kokoro · 专场预录')
  }
  const recorded = current?.track?.video && !current.track.stopped
  const buffered = current?.track?.parts?.some(part => part.start != null)
  const live = phase === 'live', paused = phase === 'paused'
  const active = live || paused
  byId('quickOpen').disabled = byId('visionOpen').disabled = byId('programEdit').disabled = active
  const programAI = brain.value === 'ai' && !!programModel && !!sim.scene.rundown
  byId('programMode').hidden = !programModel || !sim.scene.rundown
  byId('programAI').disabled = byId('programTone').disabled = active
  byId('programAI').checked = programAI
  byId('toneLabel').hidden = !programAI
  setText('programNotice', programAI
    ? '开播后向 MaaS 发送当前主题、讲稿片段和待匹配的弹幕与题目。答案使用节目单原文。'
    : '当前按原稿试播。开启后可换语气讲解，也能识别同一个问题的不同问法。')
  const card = Rundowns.card(sim)
  showShot(sim,card)
  programCard.hidden = !card
  if (card) {
    const fields = [current.step,card.heading,card.note]
    fields.forEach((value,i)=>{
      if (programCard.children[i].textContent !== value) programCard.children[i].textContent = value
    })
  }
  audioOn.disabled = active || !VoiceOutput
  if (VoiceOutput) {
    rate.disabled = active ? !!output : audioOn.checked && previewVoice()
    if (rate.disabled) rate.value = '1'
    const state = sim.failedChapter ? '视频中断 · 跳过本章，后续仅字幕' : sim.voiceFailed ? '语音中断 · 已切换字幕'
      : !(active ? output : audioOn.checked) ? '仅字幕'
      : paused ? '已暂停'
      : !byId('quickMovie').hidden ? '数字人 · 已生成 '+output.programClips.size+' 段'
      : recorded ? '本地视频 · 原声' : current?.track ? current.visible || buffered ? '播放中' : '正在合成…'
      : preview ? current ? '本句仅字幕' : sim.scene.product ? '讲稿有声 · 问答仅字幕' : '讲稿与常见问答有声 · 自由发言仅字幕'
      : '本地合成 · 1 倍速'
    byId('audioState').classList.toggle('warning', !!sim.voiceFailed)
    setText('audioState', state)
  }
  productView?.update(sim)
  stage.dataset.phase = phase
  setText('state', live && sim.manual ? '人工接管' : captions[phase])
  byId('clock').textContent = clock(sim.time)
  start.querySelector('span').textContent = { ready:'开始试播', live:'暂停', paused:'继续', ended:'重新试播' }[phase]
  start.querySelector('use').setAttribute('href', live ? '#pause' : '#play')
  const agent = sim instanceof AgentSimulation
  byId('interrupt').disabled = !live || (!current && !sim.thinking)
  byId('helperRow').hidden = !agent || (!!sim.host && !sim.scene.helperAnswer)
  chatHelper.disabled = live || paused
  const helperHint = sim.host ? '补答重复或等候满 10 秒的常见问题' : '补答漏问和重复提问'
  setText('helperStatus', !chatHelper.checked ? '已关闭' : sim.manual ? '接管中 · 已暂停'
    : !live && !paused && sim.phase !== 'ended' ? helperHint : '已发 ' + (sim.helper?.count || 0) + ' 条文字回复')
  byId('research').hidden = !agent || !!sim.scene.rundown
  byId('researchOptions').hidden = !!sim.host || !!sim.scene.cabin || !researchAvailable || brain.value !== 'ai'
  smart.disabled = web.disabled = live || paused
  if (!live && !paused && byId('researchOptions').hidden) smart.checked = web.checked = false
  byId('goalRow').hidden = byId('tools').hidden = byId('takeover').hidden = !agent
  byId('takeover').disabled = !live
  setText('takeover', sim.manual ? '交还主播' : '人工接管')
  byId('manual').hidden = !sim.manual || !(live || paused)
  byId('replyTarget').hidden = !replyTarget
  if (replyTarget) setText('replyLabel', '回复 #' + replyTarget.id + ' ' + replyTarget.author + ' · ' + replyTarget.text)
  byId('cancelReply').disabled = !live
  renderUrgent(agent && (live || paused))
  setText('request', sim.help ? '主播请求协助 · ' + sim.help : '')
  byId('say').disabled = !live || !manualText.value.trim()
  manualText.disabled = !live
  goal.readOnly = live || paused
  byId('end').disabled = !(live || paused)
  brain.disabled = scene.disabled = auto.disabled = live || paused
  const offline = agent && brain.disabled && (sim.failed || sim.reconnecting)
  byId('recovery').hidden = !offline
  brain.classList.toggle('offline', !!offline)
  if (offline) {
    const recovering = sim.ahead?.recovery || sim.request?.recovery
    setText('modelStatus', recovering ? '正在自动重连模型…' : sim.reconnecting
      ? paused ? '重连已暂停' : current ? '本段结束后重连模型' : '正在重连模型…'
      : (sim.failureReason || '模型暂不可用') + (sim.retryNext ? ' · 本段离线，下次自动重连' : ' · 已切换至离线模拟'))
    byId('reconnect').disabled = !live || sim.manual || sim.reconnecting || !!recovering
  }
  byId('review').hidden = !agent || phase === 'ready'
  byId('resumeDecisions').hidden = !live || !sim.standby
  byId('sendButton').disabled = !live || !text.value.trim()
  const status = hint()
  if (byId('hint').textContent !== status) byId('hint').textContent = status
  byId('count').textContent = chat.length - (sim.helper?.count || 0)
  const fallback = { ready:'我是小麦，准备好试播啦！', ended:'试播结束，感谢收看！', paused:'已暂停', live: next === sim.scene.chapters.length && !sim.queue.length ? '讲解完毕，欢迎继续提问' : '准备下一段…' }
  if (agent) {
    if (sim.manual) fallback.live = '已接管，等待人工发言'
    else if (sim.standby) fallback.live = '等待新的问题…'
    else if (sim.thinking) fallback.live = sim.plan.length ? '正在准备下一段…' : '正在制定直播计划…'
    else fallback.live = waiting() ? '正在听大家的提问…' : '准备继续讲解…'
  }
  if (sim.scene.cabin) fallback.ready = '圣诞雪屋 · 驼色格纹围巾'
  if (sim.scene.rundown) fallback.ready = sim.scene.rundown.title + (programAI ? ' · ' + byId('programTone').value : ' · 本地试播')
  else if (sim.host) fallback.ready = brain.value === 'ai' ? '模型试播 · 目标和弹幕将发送给所选模型' : '雪屋自主彩排 · 本地规则与实时语音'
  if (sim.scene === cabin?.single && !audioOn.checked) fallback.ready = '仅字幕模式 · 开启视频原声与问答后可播放 C4'
  // Keep production status in the operator controls, out of the viewer captions.
  const quiet = sim.host && live && !sim.manual && !sim.standby
  const phrase = current?.track?.caption ?? (sim.subtitle || (quiet ? '' :
    live && recorded ? '视频准备中…' : live && current?.track ? '正在合成语音…' : fallback[phase]))
  subtitle.hidden = !phrase
  const excerpt = [...phrase].slice(-30).join('')
  const line = (excerpt === phrase ? '' : '…') + excerpt
  if (subtitle.lastChild.textContent !== line) subtitle.lastChild.textContent = line
  renderPlan()
  renderFeed()
}

function reset() {
  output?.dispose()
  output = null
  const selected = scenes[scene.selectedIndex]
  document.title = (selected.product ? '云雀 75 · 3D 专场' : selected.title) + ' · OpenLive Studio'
  stage.classList.toggle('rundown',!!selected.rundown)
  const layout = selected.id==='program-quick' && quickLayout
  const layer = byId('quickLayer')
  layer.hidden = !layout
  stage.classList.toggle('quickScene',!!layout)
  stage.classList.toggle('photoScene',!!layout?.photo)
  if (layout) QuickStudio.paint(layer,layout)
  modelOption(selected)
  // A fixed-script interruption skips the rest of a chapter. C4 needs resumable turns.
  const singleTake = selected === cabin?.single
  brain.querySelector('[value=mock]').disabled = singleTake || !!selected.makeHost
  if ((onlineOption.disabled && brain.value === 'ai') || singleTake || (selected.makeHost && brain.value === 'mock') ||
      (selected.cabin && !selected.makeHost && brain.value === 'ai')) brain.value = 'agent'
  const choose = selected === cabin?.hostMode ? (input,signal) => decide(input,signal,'./api/cabin/line') : decide
  const room = selected.rundown && programModel && brain.value === 'ai'
    ? Rundowns.withModel(selected,byId('programTone').value,
        (input,signal)=>decide(input,signal,'./api/program/line')) : selected
  const fixed = brain.value === 'mock'
  sim = fixed ? new Simulation(selected, auto.checked)
    : new AgentSimulation(room, auto.checked, goal.value.trim() || defaultGoal(selected), brain.value === 'ai' ? choose : null, assistant(), chatHelper.checked, () => performance.now())
  if (!fixed) {
    const products = Object.entries(sim.products)
    setText('productCount', products.length + ' 款')
    byId('products').replaceChildren(...products.map(([id, description]) => {
      const item = element('p', '', description)
      item.prepend(element('b', '', id))
      return item
    }))
    byId('catalog').open = false
    byId('resources').scrollTop = 0
    researchKey = null
  }
  byId('catalog').hidden = !!selected.rundown
  const questions = [...selected.questions]
  if (selected.cabin) questions.push('流苏是什么颜色？', '怎么搭配大衣？')
  else if (!selected.rundown && !fixed && chatHelper.checked) questions.unshift((selected.id === 'keyboard' || selected.id === 'cloud75') ? '云雀多少钱？' : '晨雾多少钱？')
  if (!fixed && selected.id === 'keyboard') questions.unshift('稍后对比两款静音键盘？')
  byId('quick').replaceChildren(...questions.map(question => {
    const btn = element('button', '', question)
    btn.type = 'button'
    btn.onclick = () => { text.value = question; text.focus(); render() }
    return btn
  }))
  clearReply()
  tab('messages')
  render()
}

scenes.push(Rundowns.scene(Rundowns.example,'program-coffee'))
scenes.forEach(s => scene.add(new Option(s.title, s.id)))
if (cabin) {
  scene.selectedIndex = scenes.indexOf(cabin.hostMode || cabin.single || cabin.scene)
  auto.checked = false
}
if (new URLSearchParams(location.search).get('program') === 'coffee' || document.body.dataset.program === 'coffee') {
  scene.value = 'program-coffee'
  auto.checked = false
}
let quickLayout
function loadProgram(data,layout) {
  if (scene.disabled) return
  const custom = Rundowns.scene(data,layout?'program-quick':'program-local')
  if (layout) {
    quickLayout=layout
    custom.title='快速开播 · '+data.title
  }
  const index = scenes.findIndex(item=>item.id===custom.id)
  if (index < 0) {
    scenes.push(custom)
    scene.add(new Option(custom.title,custom.id))
  } else {
    scenes[index] = custom
    scene.options[index].textContent = custom.title
  }
  sceneChosen = true
  scene.value = custom.id
  auto.checked = false
  scene.onchange()
}
const refreshQuick = installQuickStudio({
  cloud:()=>programVideo,
  audio:()=>new VoiceOutput(null,true),
  snapshot:()=>unmount?.preview?.(),
  current:()=>scene.value==='program-coffee'?null:sim.scene.rundown,
  launch(data,layout,play,prepared) {
    if (scene.disabled) return prepared?.dispose()
    if (prepared) brain.value='agent'
    preparedOutput=prepared
    loadProgram(data,layout)
    stage.scrollIntoView({block:'nearest'})
    if (play) {
      audioOn.checked=true
      start.click()
    }
  }
})
const openEditor = installProgramEditor(()=>sim.scene.rundown,
  data=>loadProgram(data,scene.value==='program-quick' ? quickLayout : null))
installPhotoDraft(openEditor)
for (const select of [author, viewer]) {
  viewers.forEach(name => select.add(new Option(name)))
  select.value = '小林'
  select.onchange = () => {
    viewer.value = author.value = select.value
    byId('face').replaceChildren(avatar(author.value))
    byId('viewerMemory').scrollTop = 0
    if (sim instanceof AgentSimulation) renderAudience()
  }
}
byId('face').replaceChildren(avatar(author.value))
chatHelper.onchange = () => { if (sim.phase === 'ready') reset(); else render() }
brain.onchange = () => { preferQS = false; reset() }
byId('programAI').onchange = event => {
  brain.value = event.target.checked && programModel ? 'ai' : 'agent'
  brain.onchange()
}
byId('programTone').onchange = () => reset()
scene.onchange = () => {
  if (sim?.scene.rundown || scenes[scene.selectedIndex].rundown) brain.value = 'agent'
  goal.value = defaultGoal(scenes[scene.selectedIndex])
  text.value = ''
  reset()
}
auto.onchange = () => { if (sim.phase === 'ready') reset() }
document.querySelectorAll('.tabs button').forEach(button => {
  button.onclick = () => tab(button.id)
})
byId('reconnect').onclick = () => {
  sim.reconnect()
  render()
}

const reviewFields = {
  reviewStats: {
    total:'观众弹幕', answered:'已回复', pending:'待答', missRate:'漏答率',
    handled:'标记处理', dismissed:'已略过', duplicates:'重复回复', helperPosts:'小助手发言'
  },
  reviewTiming: {
    firstVisibleMs:'等到首字', firstReplyMs:'等到答完', queueMs:'排队', decisionMs:'决策',
    readyWaitMs:'候播', playbackMs:'播放'
  },
  reviewModel: {
    requests:'主播模型请求', modelResponses:'计时样本', modelResponseMs:'平均往返',
    cancelled:'已取消', errors:'请求失败', recoveries:'重连成功'
  }
}

function showReview() {
  const result = sim.review()
  const snapshot = { elapsedMs: result.elapsedMs }
  setText('reviewTime', '模拟时长 ' + clock(result.elapsedMs))
  for (const [id, fields] of Object.entries(reviewFields)) {
    const list = byId(id)
    list.replaceChildren()
    for (const [key, label] of Object.entries(fields)) {
      const value = Number.isFinite(result[key]) ? result[key] : null
      snapshot[key] = value
      let display = value ?? '—'
      if (value !== null && key === 'missRate') display = value.toFixed(1) + '%'
      if (value !== null && key.endsWith('Ms')) display = (value / 1000).toFixed(2) + ' 秒'
      const item = document.createElement('div')
      item.append(element('dt', '', label), element('dd', '', display))
      list.append(item)
    }
  }
  byId('downloadReview').onclick = () => {
    const file = new Blob([JSON.stringify(snapshot, null, 2)], { type:'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = 'openlive-review.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  byId('refreshReview').hidden = sim.phase === 'ended'
  if (!byId('reviewDialog').open) byId('reviewDialog').showModal()
}
byId('review').onclick = byId('refreshReview').onclick = showReview
byId('help').onclick = () => byId('guide').showModal()
start.onclick = () => {
  if (sim.phase === 'ready' || sim.phase === 'ended') {
    if (!goal.value.trim()) goal.value = defaultGoal(sim.scene)
    reset()
    if (VoiceOutput && audioOn.checked && previewVoice()) {
      try {
        output = preparedOutput || new VoiceOutput(preview ? preview.clips : null, !!sim.host)
        preparedOutput=null
        if (scene.value==='program-quick') output.programClips=quickLayout?.clips
        sim.voice = sim.scene.cabin ? cabin.bind(output,sim.scene,sim.host,voiceName) : output
      } catch {
        sim.voiceFailed = true
      }
    }
    sim.log(brain.selectedOptions[0].textContent)
    sim.start()
  } else sim.togglePause()
  last = performance.now()
  render()
}
byId('resumeDecisions').onclick = () => {
  sim.resumeDecisions()
  render()
}
byId('locateUrgent').onclick = event => {
  const id = Number(event.currentTarget.dataset.id)
  if (panel !== 'messages') tab('messages')
  const row = messageRows.get(id)
  if (!row) return
  row.item.scrollIntoView({ block: 'center' })
  row.item.tabIndex = -1
  row.item.focus({ preventScroll: true })
}
byId('cancelReply').onclick = () => {
  replyTarget = null
  render()
  manualText.focus()
}
byId('takeover').onclick = () => {
  clearReply()
  if (sim.manual) sim.release()
  else sim.takeover()
  render()
  if (sim.manual) manualText.focus()
}
manualText.oninput = render
byId('manual').onsubmit = event => {
  event.preventDefault()
  if (!sim.say(manualText.value.trim(), replyTarget ? [replyTarget.id] : [])) return
  clearReply()
  render()
  manualText.focus()
}
byId('interrupt').onclick = () => { sim.finish('打断'); render() }
byId('end').onclick = () => {
  sim.stop()
  output?.dispose()
  output = null
  clearReply()
  smart.checked = web.checked = false
  render()
  refreshBrain()
}
text.oninput = render
byId('compose').onsubmit = event => {
  event.preventDefault()
  if (!sim.send(author.value, text.value)) return
  text.value = ''
  render()
  if (panel === 'messages') feed.scrollTop = feed.scrollHeight
  text.focus()
}
byId('zoom').onclick = () => {
  const large = stage.classList.toggle('large')
  const label = large ? '退出放大' : '放大画面'
  byId('zoom').setAttribute('aria-label', label)
  byId('zoom').title = label
}
document.onkeydown = event => {
  if (event.key === 'Escape' && stage.classList.contains('large')) byId('zoom').click()
}
scene.onchange()
if (preview) {
  setupMedia({voice:'kokoro', product:preview.scene.product})
  if (preview.avatar) loadAvatar(preview.avatar)
  else cabin?.hostReady(false)
}
refreshBrain()
setInterval(refreshBrain, 15000)
setInterval(() => {
  if (sim.phase !== 'live') return
  const now = performance.now()
  sim.tick(Math.min(250, now - last) * Number(byId('rate').value))
  last = now
  render()
}, 80)
