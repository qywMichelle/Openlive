// Browser and node:test share the same clock and execution rules.
const BaseSimulation = typeof module === 'undefined' ? Simulation : require('./simulation.js').Simulation

const studioNames = typeof module === 'undefined' ? viewers : require('./simulation.js').viewers
const Shelf = typeof module === 'undefined' ? StudioLibrary : require('./library.js')
const AssistantDesk = typeof module === 'undefined' ? ToolAgent : require('./desk.js').ToolAgent

const ChatTools = typeof module === 'undefined'
  ? { ChatHelper, questionKey, publicQuestion, localAnswer } : require('./helper.js')

function spokenKey(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '')
}

// Only compare substantive, completed lines. Keep different numbers distinct.
function repetition(text, spoken) {
  const key = spokenKey(text)
  if (key.length < 3) return false
  return spoken.some(line => {
    const old = spokenKey(line)
    if (key === old) return true
    if (key.length < 20 || Math.abs(key.length - old.length) > key.length / 4 ||
        String(key.match(/\d+/g)) !== String(old.match(/\d+/g))) return false
    let overlap = 0
    for (let i=0; i<key.length-2; i++) if (old.includes(key.slice(i, i+3))) overlap++
    return overlap >= .84 * (Math.max(old.length, key.length) - 2)
  })
}

function defaultGoal(scene) {
  if (scene.goal) return scene.goal
  if (scene.product) return '展示云雀 75 的紧凑配列、静音线性轴和空格键，说明模拟价格。'
  return scene.title === '机械键盘选购指南'
    ? '帮新手挑选第一把机械键盘，结合观众的使用场景和预算给建议。'
    : '带新手冲出第一杯手冲咖啡，根据观众的问题调整讲解。'
}

function validText(value, limit) {
  return typeof value === 'string' && value.trim().length > 0 && [...value].length <= limit
}

// Flag explicit requests without interrupting the current speech on keyword matches.
function needsHuman(text) {
  const q = text.replace(/[\s，,。！!？?]+/g, '')
  if (/^(?:投诉|退款纠纷|人工客服|转人工)$/.test(q)) return true
  if (/流程|教程|案例|什么意思|过吗|投诉(?:率|多|少|渠道|数量|比例|次数|量|记录|情况|反馈|处理)/.test(q)) return false
  const request = q.replace(/^(?:主播|小麦|你好|麻烦|请|帮我|给我|可以|能不能|能|现在|真的|一下)+/, '')
  return /^(?:我)?(?:想要|想|要|需要|申请|遇到)?(?:转接?人工|联系人工|找人工|人工处理|人工客服|退款纠纷)/.test(request) ||
    /^(?:我(?:要|想要?|需要)|我要去|请帮我)投诉/.test(request) || request === '投诉'
}

// Reserve room for the oldest question as well as urgent and popular groups.
function sample(messages) {
  const groups = new Map()
  for (const { id, author, text } of messages) {
    const group = groups.get(text) || { id, author, text, count: 0, ids: [], authors: [] }
    group.count++
    if (group.ids.length < 20) {
      group.ids.push(id)
      group.authors.push(author)
    }
    groups.set(text, group)
  }
  const distinct = [...groups.values()]
  const popular = distinct.slice().sort((a, b) => b.count - a.count).slice(0, 3)
  const urgent = distinct.filter(m => needsHuman(m.text)).slice(0, 3)
  const oldest = distinct[0]
  const latest = distinct.sort((a, b) => b.id - a.id)
  return [...new Set([...urgent, ...popular, oldest, ...latest].filter(Boolean))].slice(0, 10)
}

class AgentSimulation extends BaseSimulation {
  constructor(scene, auto, goal, decide = null, assist = null, chatEnabled = true, wallNow = null) {
    super(scene, auto)
    this.goal = validText(goal, 160) ? goal.trim() : defaultGoal(this.scene)
    this.host = scene?.makeHost?.(this.goal)
    this.decide = scene?.rundown ? scene.programLine || null : decide
    this.reconnecting = false
    this.retryNext = false
    this.failureReason = ''
    this.onlinePlan = null
    this.metrics = { answered: 0, handled: 0, dismissed: 0, duplicates: 0,
      requests: 0, modelResponses: 0, cancelled: 0, errors: 0, recoveries: 0 }
    this.replyDelay = { queue: 0, decision: 0, readyWait: 0, playback: 0 }
    this.modelDelay = 0
    this.wallNow = wallNow
    this.wallBefore = 0
    this.plan = []
    this.done = []
    this.tools = []
    this.results = []
    this.memory = this.summary = this.help = ''
    this.audience = new Map()
    this.transferred = []
    this.statuses = new Map()
    this.manual = false
    this.request = null
    this.prepared = null
    this.wakeAt = null
    this.notBefore = this.observed = this.serial = this.batch = 0
    this.products = this.scene.products || Shelf.products(this.scene.title)
    this.desk = new AssistantDesk(this.scene.title, this.decide ? assist : null)
    this.helper = chatEnabled && (!this.host || this.scene.helperAnswer)
      ? new ChatTools.ChatHelper(this.scene.title, this.scene.helperAnswer) : null
    this.lastAudienceTime = 0
    this.covered = []
    this.lastSpokenSerial = -1
    this.searches = new Set()
    this.clearGuard()
  }

  // Aggregate by audience message ID. Do not export authors, chat, notes or model results.
  review() {
    const { answered, handled, dismissed, modelResponses } = this.metrics
    const { queue, decision, readyWait, playback } = this.replyDelay
    const visible = queue + decision + readyWait
    const mean = sum => answered ? Math.round(sum / answered) : null
    const total = this.serial
    const pending = total - dismissed - answered - handled
    return { ...this.metrics, total, pending, helperPosts: this.helper?.count || 0,
      elapsedMs: this.time, queueMs: mean(queue), decisionMs: mean(decision),
      readyWaitMs: mean(readyWait), firstVisibleMs: mean(visible), playbackMs: mean(playback),
      firstReplyMs: mean(visible + playback),
      modelResponseMs: modelResponses ? Math.round(this.modelDelay / modelResponses) : null,
      missRate: total > dismissed ? Math.round(1000 * pending / (total - dismissed)) / 10 : 0 }
  }

  // Only the attempt that finished contributes timings. Text posts are visible immediately.
  recordReply(messages, status, { decisionAt = this.time, readyAt = this.time, start = this.time } = {}) {
    for (const { id, time } of messages) {
      const prior = this.statuses.get(id)
      if (prior && prior !== '已转人工') {
        this.metrics.duplicates++
        continue
      }
      this.statuses.set(id, status)
      this.metrics.answered++
      this.replyDelay.queue += decisionAt - time
      this.replyDelay.decision += readyAt - decisionAt
      this.replyDelay.readyWait += start - readyAt
      this.replyDelay.playback += this.time - start
    }
  }

  reconnect() {
    if (!this.decide || !this.failed || this.reconnecting || this.manual || this.phase !== 'live') return false
    this.cancel()
    this.clearGuard()
    this.reconnecting = true
    this.retryNext = false
    if (this.current) {
      this.current.considered = true
      this.current.waitAfter = null
    } else this.schedule(0, '手动重连')
    this.log(this.current ? '本段结束后重连模型' : '正在重连模型')
    return true
  }

  useLocal(code) {
    const reasons = { timeout: '模型响应超时', auth: this.host ? '模型鉴权失败，请核对服务地址与密钥后重启' : '调试授权失效', network: '模型服务连接失败',
      limited: '模型服务限流', format: '模型返回格式异常', invalid: '请求未通过校验', tools: '模型操作全部被拒绝' }
    // Spend just the next normal narration request, never replay the failed message.
    this.retryNext = !!(this.host && this.decide && !this.failed && !this.reconnecting &&
      ['network','timeout','format'].includes(code))
    this.failureReason = Object.hasOwn(reasons, code) ? reasons[code] : reasons.network
    if (!this.host && !this.failed && this.plan.length) this.onlinePlan = this.plan.slice()
    this.desk.cancel()
    this.metrics.errors++
    this.failed = true
    this.reconnecting = false
    this.log(this.failureReason + (this.retryNext ? ' · 本段离线，下次自动重连' : ' · 离线继续，可手动重连'))
  }

  get research() { return this.desk.records }

  get researchStatus() { return this.desk.status }

  pendingId(id) {
    return !this.current?.reply_to.includes(id) && this.queue.some(message => message.id === id)
  }

  messageStatus(id) {
    if (this.current?.reply_to.includes(id)) return this.manual ? '人工回复中' : '主播回复中'
    return this.statuses.get(id) || '待答'
  }

  urgentMessages() {
    return [...this.transferred, ...this.queue].filter(m => m.urgent)
  }

  get thinking() { return !!this.request }

  get preparing() { return !!this.request?.preparing }

  viewerProfiles() {
    return [...this.audience.values()].slice(-10).reverse().map(({ profile }) => ({ ...profile }))
  }

  roomState() {
    const authors = new Set()
    let recent = 0
    for (let i = this.chat.length - 1; i >= 0 && this.chat[i].time > this.time - 30000; i--) {
      if (this.chat[i].role === 'helper') continue
      authors.add(this.chat[i].author)
      recent++
    }
    const since = this.time - this.lastAudienceTime
    return { recent, participants: authors.size, quiet_seconds: Math.floor(since / 1000) }
  }

  start() {
    if (this.phase !== 'ready') return
    this.phase = 'live'
    this.log('开始试播 · ' + this.goal)
    this.think('开播')
  }

  send(author, text) {
    if (!validText(author, 24) || !validText(text, 120) || !super.send(author, text)) return false
    const message = this.queue.at(-1)
    message.id = ++this.serial
    if (needsHuman(text)) {
      message.urgent = true
      this.log('需人工关注 · #' + message.id)
    }
    const viewer = this.audience.get(author) || {
      first: message.id, profile: { author, count: 0, memory: '' }, rows: []
    }
    viewer.profile.count++
    viewer.profile.last_text = text
    viewer.rows.push({ ...message, reply: null })
    if (viewer.rows.length > 6) viewer.rows.shift()
    this.audience.delete(author)
    this.audience.set(author, viewer)
    this.lastAudienceTime = this.time
    if (!this.manual) {
      if (!this.host) this.desk.observe(message, this.time)
      this.helper?.observe(message)
      // A repeat with a known written answer need not interrupt ongoing speech.
      if (this.host && this.helper?.supplement(this,message)) return true
    }
    this.clearGuard()
    // New input invalidates a speculative continuation, but never cuts live speech.
    if (this.prepared || this.preparing || (this.wakeAt !== null && this.wakePreparing)) {
      this.cancel()
      this.log('现场有变化 · 重新考虑下一段')
    }
    if (this.host && !this.manual) {
      this.dropAhead()
      // Replies keep the floor. Only a spontaneous turn can give way to a question.
      if (this.request?.draft?.brief?.question === '') this.cancel()
      const line = this.current
      if ((line?.step || line?.returning) && !line.isReply) {
        if (line.track) line.track.yieldAtBoundary?.()
        else line.yielding = true
      }
    }
    // Coalesce bursts; reconsider once after this line, avoiding a request per message.
    if (!this.manual && !this.thinking && !this.current) this.schedule(500, '新弹幕', true)
    return true
  }

  clearGuard() {
    this.standby = false
    this.standbyReason = ''
    this.staleRounds = this.toolRounds = this.waitRounds = 0
    this.evidence = new Set()
    this.searches.clear()
  }

  park(reason) {
    this.wakeAt = null
    this.standby = true
    this.standbyReason = reason
    this.log(reason + ' · 暂停自动决策')
  }

  resumeDecisions() {
    if (!this.standby || this.manual || this.phase !== 'live') return false
    this.clearGuard()
    this.schedule(0, '运营者唤醒')
    return true
  }

  // Compare actual results across batches, not the model's summary or the receipt ID.
  guardTools(turn, calls, repeated) {
    if (!this.decide || this.failed || this.manual || this.serial !== turn.serial) return
    const completed = this.results.filter(r => r.status === '已完成')
    if (completed.some(r => ['dismiss_messages', 'reply_in_chat'].includes(r.name))) {
      this.clearGuard()
      return
    }
    // An unfinished plan must not let a silent model poll forever.
    const waiting = !this.current && this.results.some(r => r.status === '已安排') && !completed.length
    this.waitRounds = waiting ? this.waitRounds + 1 : 0
    if (this.waitRounds >= 3 && !this.standby) {
      this.park('连续三轮等待，现场无变化')
      return true
    }
    if (this.prepared || (this.current && !turn.preparing) || (!completed.length && !repeated)) return
    let fresh = false
    for (const [i, result] of this.results.entries()) {
      if (result.status !== '已完成') continue
      const value = result.name === 'update_viewer_memory'
        ? [calls[i].author, calls[i].text] : result.data ?? result.detail
      const key = JSON.stringify([result.name, value])
      if (!this.evidence.has(key)) fresh = true
      this.evidence.add(key)
    }
    this.staleRounds = fresh ? 0 : this.staleRounds + 1
    this.toolRounds++
    if (this.staleRounds < 3 && this.toolRounds < 16) return
    if (this.current) {
      // Let the current line finish and wake the host at its natural boundary.
      this.wakeAt = null
      this.log('暂停无进展的预查，等待当前发言结束')
      return true
    }
    this.park(this.staleRounds >= 3 ? '连续三轮工具操作没有新进展' : '连续 16 轮工具操作未发言')
  }

  schedule(delay, reason, earlierOnly = false, preparing = false) {
    if (this.standby) return
    const when = Math.max(this.notBefore, this.time + delay)
    if (earlierOnly && this.wakeAt !== null && this.wakeAt <= when) return
    this.wakeAt = when
    this.wakeReason = reason
    this.wakePreparing = preparing
  }

  step() {
    this.advance()
    if (this.current?.yielding && /[，。？！；,!?]$/.test(this.subtitle) &&
        [...this.subtitle].length < this.current.letters.length) this.finish('自然插话')
    if (!this.manual) this.helper?.tick(this)
    if (!this.manual && !this.failed) this.desk.tick(this)
    if (this.standby || (this.wallNow && this.decide && (!this.failed || this.reconnecting || this.retryNext) && this.wallNow() < this.wallBefore)) return
    if (!this.manual && !this.thinking && this.wakeAt !== null && this.time >= this.wakeAt) {
      this.think(this.wakeReason, this.wakePreparing)
      return
    }
    if (this.host) return this.prepareProgram()
    const line = this.current
    if (!line || this.manual || this.thinking || this.prepared || this.wakeAt !== null ||
        line.considered || line.waitAfter || this.time < this.notBefore) return
    // At most one speculative turn per substantial line. Never poll the model in a loop.
    if ((line.track && !line.visible) || this.speechRemaining < 3000 || this.time - line.start < 1000) return
    line.considered = true
    if ((this.decide && !this.failed) || (!this.queue.length && line.step && !this.memory)) {
      this.think('准备下一段', true)
    }
  }

  needsSpeech(message) {
    return !this.current?.reply_to.includes(message.id) && !this.helper?.waiting.has(message)
  }

  observation(reason) {
    const available = this.queue.filter(m => this.needsSpeech(m))
    const messages = sample(available)
    const pending = new Set(messages.flatMap(m => m.ids))
    // Do not present a viewer's old text to the host as fresh input.
    const viewers = this.viewerProfiles().map(v => {
      const last = this.audience.get(v.author).rows.at(-1)
      return { ...v, last_text: pending.has(last.id) ? last.text : null }
    })
    const speaking = this.current && {
      step: this.current.step, spoken: this.subtitle, text: this.current.letters.join(''),
      reply_to: this.current.reply_to.slice()
    }
    return {
      topic: this.scene.title, goal: this.goal, time: this.time / 1000,
      plan: this.plan.slice(), done: this.done.slice(-32), memory: this.memory,
      history: this.history.slice(), pending: available.length, messages,
      viewers, room: this.roomState(), catalog: { ...this.products },
      research: this.desk.context(pending),
      researching: !!this.desk.active,
      ...(this.helper ? { chat_helper: this.helper.context(available.filter(m => pending.has(m.id)), this.time) } : {}),
      ideas: Shelf.cards(this.scene.title).map(c => c.title),
      covered: this.covered.slice(-8).map(line => [...line].slice(0, 70).join('')),
      changes: '新增弹幕 ' + (this.serial - this.observed) + ' 条，待答 ' + available.length + ' 条',
      speaking, results: this.results.map(r => ({ ...r })), products: Object.keys(this.products), reason
    }
  }

  // One muted preview, only once the audio timeline of the current turn is known.
  prepareProgram() {
    const line = this.current
    if (!line?.visible || !this.voice?.prepare || this.manual || this.thinking || this.ahead ||
        line.considered || this.reconnecting || this.queue.some(m=>this.needsSpeech(m))) return
    const left = this.speechRemaining
    if (!left || left > (this.voice.prepareLeadMs || 4800) || !(line.track?.complete || line.track?.video)) return
    line.considered = true
    const preview = this.host.preview(line,this.time+left,this.goal,this.plan)
    if (!preview) return
    const {next,draft} = preview
    const speech = draft.calls.find(c=>c.name==='speak')
    if (!speech || speech.step === this.host.openingStep) return
    const slot = this.ahead = {
      key:JSON.stringify([draft.brief,speech.step,speech.text]),
      controller:new AbortController(), voice:this.voice
    }
    if (!draft.brief || !this.decide || (this.failed && !this.retryNext)) {
      slot.voice.prepare(speech.text)
      return
    }
    // Consume the single opportunity on dispatch, even if chat cancels the preview.
    slot.recovery = this.retryNext
    this.retryNext = false
    const {signal} = slot.controller
    this.metrics.requests++
    slot.sentAt = this.wallNow?.()
    slot.result = (async()=>{
      try {
        const response = await this.decide(draft.brief,signal)
        if (signal.aborted || this.host.ended(this.time/1000)) return {response:null}
        slot.receivedAt = this.wallNow?.()
        if (validText(response?.text,180)) {
          const previous = [...this.covered,line.letters.join('').slice(line.lead?.length || 0),...next.recent]
          const selected = next.chooseLine(response.text,speech.text,repetition(response.text,previous))
          slot.voice.prepare(selected.trim())
        }
        return {response}
      } catch (error) { return {error} }
    })()
  }

  dropAhead() {
    const slot = this.ahead
    if (!slot) return
    this.ahead = null
    if (slot.result) this.metrics.cancelled++
    slot.controller.abort()
    slot.voice.discard()
  }

  think(reason, preparing = false) {
    this.wakeAt = null
    if (this.returnPending && !this.queue.some(m=>this.needsSpeech(m)) && !this.current && !this.manual) {
      this.returnPending = false
      const cue = this.host.returnLine(this.time)
      if (cue) {
        this.summary = '接回讲解'
        this.current = {returning:true,label:this.summary,lead:cue.lead,step:null,
          isReply:false,authors:[],replies:[],reply_to:[],serial:this.serial}
        this.begin(this.current,cue.lead + cue.text)
        return
      }
    }
    const input = this.observation(this.reconnecting ? '手动重连，接续实播内容' : reason)
    if (this.reconnecting && this.onlinePlan) {
      input.plan = this.onlinePlan.slice()
      input.done = this.done.filter(step => input.plan.includes(step))
      input.results = []
    }
    const turn = {
      controller: new AbortController(), serial: this.serial, speaking: this.current,
      retry: this.reconnecting, online: !!this.decide && (!this.failed || this.reconnecting || this.retryNext),
      decisionAt: this.time, preparing, reason, eligible: input.chat_helper?.eligible || []
    }
    this.request = turn
    this.notBefore = this.time + 1000
    this.log('观察 · ' + reason + ' · ' + input.changes)
    if (this.host) {
      this.host.continuous ??= !!this.voice?.prepare
      if (!input.messages.length && this.host.ended(input.time)) {
        this.dropAhead()
        this.request = null
        this.reconnecting = false
        this.park('本轮讲解结束，等待提问')
        return
      }
      const urgent = input.messages.find(m => needsHuman(m.text))
      turn.draft = urgent
        ? {summary:'转交人工',calls:[{name:'request_human',reason:'请核实观众的售后诉求',reply_to:urgent.ids}]}
        : this.host.propose(input)
      // Re-plan from what actually played. Never commit speculative state.
      if (this.ahead) {
        const speech = turn.draft.calls.find(c=>c.name==='speak')
        const key = JSON.stringify([turn.draft.brief,speech?.step,speech?.text])
        if (!speech || this.ahead.key !== key || input.messages.length ||
            !!this.ahead.result !== !!((turn.online || this.ahead.recovery) && turn.draft.brief)) this.dropAhead()
        else {
          if (this.ahead.recovery) turn.online = turn.recovery = true
          turn.ahead = this.ahead
          this.ahead = null
          turn.controller = turn.ahead.controller
          turn.sentAt = turn.ahead.sentAt
        }
      }
      if (!turn.online || !turn.draft.brief) {
        turn.online = false
        turn.retry = false
        this.receive(turn,turn.draft)
        return
      }
    }
    if (!turn.online) {
      // A failed recording has no trustworthy word boundary. Do not replay it or count it as done.
      if (this.failedChapter) input.failedChapter = this.failedChapter
      this.receive(turn, demoDecision(input, this.scene, this.audience))
      return
    }
    if (turn.ahead) return this.ask(turn,input)
    turn.recovery = this.retryNext
    this.retryNext = false
    if (this.wallNow) {
      turn.sentAt = this.wallNow()
      this.wallBefore = turn.sentAt + 1000
    }
    this.metrics.requests++
    this.ask(turn, input)
  }

  async ask(turn, input) {
    let decision
    try {
      if (turn.draft) {
        const buffered = turn.ahead && await turn.ahead.result
        if (buffered?.error) throw buffered.error
        const line = buffered ? buffered.response : await this.decide(turn.draft.brief,turn.controller.signal)
        const speech = turn.draft.calls.find(c=>c.name==='speak')
        if (this.request === turn && validText(line?.text,180)) {
          speech.text = speech.reply_to.length ? line.text
            : this.host.chooseLine(line.text,speech.text,repetition(line.text,[...this.covered,...this.host.recent]))
          decision = turn.draft
        }
      } else decision = await this.decide(input, turn.controller.signal)
    } catch (error) {
      turn.failure = typeof error?.code === 'string' ? error.code :
        error?.name === 'TimeoutError' ? 'timeout' : 'network'
      decision = null
    }
    this.receive(turn, decision)
  }

  receive(turn, decision) {
    if (this.request !== turn) return
    const valid = decision && validText(decision.summary, 120) &&
      Array.isArray(decision.calls) && decision.calls.length > 0 && decision.calls.length <= 6
    // Measure once on arrival, even when execution is held until resume.
    if (valid && turn.online && this.wallNow && !turn.saved) {
      this.modelDelay += (turn.ahead?.receivedAt ?? this.wallNow()) - turn.sentAt
      this.metrics.modelResponses++
    }
    if (this.phase === 'paused') {
      turn.saved = { decision }
      return
    }
    this.request = null
    if (turn.draft?.brief && !turn.draft.brief.question && this.host.ended(this.time / 1000)) {
      turn.ahead?.voice.discard()
      this.reconnecting = false
      if (this.queue.length) this.schedule(0, '优先回答提问')
      else this.park('本轮讲解结束，等待提问')
      return
    }
    let beforeRetry
    if (!valid) {
      if (turn.preparing) {
        this.metrics.errors++
        this.log('预备发言未返回有效内容 · 本段结束后重新观察')
        if (!this.current) this.schedule(650, '发言完成')
        return
      }
      this.useLocal(turn.failure || 'format')
      if (turn.retry) {
        this.schedule(500, '离线继续')
        return
      }
      turn.decisionAt = this.time
      decision = turn.draft || demoDecision(this.observation('切换离线'), this.scene, this.audience)
    } else if (turn.retry || turn.recovery) {
      // A valid envelope is not enough: the runtime must also accept an action.
      beforeRetry = { plan: this.plan, done: this.done }
      if (this.onlinePlan) {
        this.plan = this.onlinePlan.slice()
        this.done = this.done.filter(step => this.plan.includes(step))
      }
      this.failed = this.reconnecting = this.retryNext = false
    }
    this.observed = turn.serial
    this.summary = decision.summary
    this.log('决策 · ' + this.summary)
    const lookups = this.results.filter(r => r.data)
    const querying = decision.calls.some(c =>
      ['get_product', 'get_chat_messages', 'get_viewer_history', 'search'].includes(c?.name))
    const reserved = new Set(decision.calls.flatMap(c =>
      ['speak', 'request_human'].includes(c?.name) && Array.isArray(c.reply_to) ? c.reply_to : []))
    // During a lookup preamble, the active wait still belongs to the query.
    const preambleWait = lookups.length && !turn.preparing &&
      decision.calls.some(c => c?.name === 'yield_control')
    const delegates = decision.calls.filter(c => c?.name === 'reply_in_chat' &&
      validText(c.text, 120) && Array.isArray(c.reply_to) && c.reply_to.some(id => turn.eligible.includes(id)))
    const context = { turn, reserved, querying, preambleWait, delegates,
      pendingAuthors: new Set(this.queue.filter(m => m.id <= turn.serial &&
        !this.current?.reply_to.includes(m.id)).map(m => m.author)) }
    this.results = []
    this.batch++
    const used = new Set()
    for (const [index, call] of decision.calls.entries()) {
      if (this.manual) break
      const receipt = { id: this.batch + '.' + (index + 1), name: 'unknown', status: '已拒绝', detail: '参数无效' }
      // A lookup preamble does not answer the question or finish its chapter.
      const proposal = querying && call?.name === 'speak' ? { name: 'speak', text: call.text } : call
      this.execute(proposal, receipt, used, context)
      this.results.push(receipt)
    }
    if (beforeRetry) {
      if (this.results.every(r => r.status === '已拒绝')) {
        Object.assign(this, beforeRetry)
        this.failed = true
        this.useLocal('tools')
        this.results.forEach(r => this.record(r))
        this.schedule(500, '离线继续')
        return
      }
      this.failureReason = ''
      this.onlinePlan = null
      this.metrics.recoveries++
      this.log('已恢复模型 · 继续本场直播')
    }
    // A combined question and wait starts its pause only after the question is heard.
    const waiting = this.results.find(r => r.name === 'yield_control' && r.status === '已安排')
    const line = this.prepared || this.current
    if (waiting && !querying && line && this.results.includes(line.receipt)) {
      line.waitAfter = this.wakeAt - this.time
      line.seen = turn.serial
      this.wakeAt = null
      waiting.detail = '说完后等待 ' + line.waitAfter / 1000 + ' 秒'
    } else if (waiting && !querying && turn.speaking && this.current &&
               this.speechRemaining > this.wakeAt - this.time) {
      // Avoid repeated wake-ups for a still unchanged monologue.
      this.schedule(this.speechRemaining, '等待结束')
      waiting.detail = '等当前发言结束'
    }
    if (this.decide && !this.failed && !this.manual && !line && !this.queue.length &&
        waiting && this.results.length === 1 && turn.reason === '等待结束' &&
        this.plan.length && this.plan.every(step => this.done.includes(step))) {
      this.park('计划已讲完')
      waiting.detail = '计划已讲完，等待新弹幕唤醒'
    }
    const defer = this.guardTools(turn, decision.calls, context.repeated)
    this.results.forEach(receipt => this.record(receipt))
    if (defer || this.manual || this.standby) return
    if (context.repeated && !this.current && this.serial === turn.serial && this.wakeAt === null) {
      // Never fall back to a new opening just because the model replayed old material.
      this.schedule(this.staleRounds <= 1 ? 1500 : 20000, '换一个话题')
    } else if (!context.repeated && !turn.preparing && !this.current && !this.results.some(r => r.status !== '已拒绝')) {
      if (!this.failed) this.useLocal('tools')
    }
    if (this.prepared && this.serial > turn.serial) this.cancel()
    if (turn.speaking && !querying && !this.prepared && !this.results.some(r => r.status === '已开始')) {
      this.results.push(...lookups)
    }
    if (!this.current && this.serial > this.observed) {
      this.schedule(500, '新弹幕', true)
    } else if (this.wakeAt === null && this.results.some(r => r.data)) {
      this.schedule(0, '查询返回', false, turn.preparing)
    } else if (turn.speaking && !this.current && this.wakeAt === null) {
      this.schedule(650, '发言完成')
    } else if (!this.current && this.wakeAt === null) {
      this.schedule(1000, '继续决策')
    }
  }

  replyInChat(ids, text, reason, decisionAt = this.time) {
    if (!this.helper || this.phase !== 'live' || this.manual || this.time < this.helper.next ||
        !Array.isArray(ids) || !ids.length || ids.length > 20 || !validText(text, 120) ||
        /https?:|www\.|@|[<>]|[0-9]{7}|加微信|私信|退款|下单|库存|保证|发货|赔付|付款|订单/i.test(text)) return false
    const messages = this.queue.filter(m => ids.includes(m.id))
    if (messages.length !== ids.length || messages.some(m =>
        !this.helper.eligible(m, this.time) || !this.helper.permits(m, text) ||
        ChatTools.questionKey(m.text) !== ChatTools.questionKey(messages[0].text) ||
        this.current?.reply_to.includes(m.id) || this.prepared?.replies.some(r => r.id === m.id))) return false
    if (reason === '主播委派' && !Shelf.validQuote(this.scene.title, messages[0].text, text)) return false
    const authors = [...new Set(messages.map(m => m.author))]
    const post = { role: 'helper', author: '直播小助手', text: text.trim(), time: this.time,
      authors, reply_to: ids.slice(), reason }
    this.chat.push(post)
    this.helper.record(post)
    this.recordReply(messages, '小助手已答', { decisionAt })
    for (const message of messages) {
      const row = this.audience.get(message.author).rows.find(r => r.id === message.id)
      if (row) Object.assign(row, { reply: post.text, completed: true, via: 'chat_helper' })
    }
    this.queue = this.queue.filter(m => !ids.includes(m.id))
    if (reason !== '主播委派') this.record({
      name: 'reply_in_chat', status: '已完成', detail: reason + ' · #' + ids.join('、#')
    })
    return true
  }

  record({ name, status, detail }) {
    this.tools.push({ time: this.time, name, status, detail })
    this.log([name, status, detail].join(' · '))
  }

  execute(call, result, used, context) {
    const { turn, reserved, querying, preambleWait } = context
    const seen = turn.serial
    if (!call || typeof call.name !== 'string') return
    const { name, text, steps, step, reply_to: ids = [] } = call
    const key = name === 'update_viewer_memory' && typeof call.author === 'string'
      ? name + ':' + call.author : name
    if (name !== 'get_product' && used.has(key)) {
      result.name = name
      result.detail = '本批已执行同类操作'
      return
    }
    switch (name) {
      case 'update_plan':
        result.name = name
        if (!Array.isArray(steps) || !steps.length || steps.length > 8 ||
            !steps.every(s => validText(s, 32)) || new Set(steps).size !== steps.length) return
        if ([...this.done, this.current?.step].some(step => step && !steps.includes(step))) {
          result.detail = '保留已完成和正在讲解的环节'
          return
        }
        this.plan = steps.slice()
        result.detail = steps.join(' → ')
        break
      case 'update_memory':
        result.name = name
        if (typeof text !== 'string' || [...text].length > 800) return
        this.memory = text
        result.detail = text || '清空场次记忆'
        break
      case 'update_viewer_memory':
      case 'get_viewer_history': {
        result.name = name
        const viewer = this.audience.get(call.author)
        if (!viewer || viewer.first > seen) return
        if (name === 'update_viewer_memory') {
          if (typeof text !== 'string' || [...text].length > 200) return
          viewer.profile.memory = text
          result.detail = call.author + (text ? ' · 已更新本场记忆' : ' · 已清空本场记忆')
        } else {
          if (!Number.isInteger(call.limit) || call.limit < 1 || call.limit > 6) return
          result.data = viewer.rows.filter(row => row.id <= seen).slice(-call.limit).map(row => ({ ...row }))
          result.detail = call.author + ' · 最近 ' + result.data.length + ' 条互动'
        }
        break
      }
      case 'reply_in_chat': {
        result.name = name
        if (!Array.isArray(ids) || !ids.length || ids.some(id => !turn.eligible.includes(id) || reserved.has(id)) ||
            !this.replyInChat(ids, text, '主播委派', turn.decisionAt)) {
          result.detail = '未发送，请核对待答编号和商品库报价'
          context.repeated = true
          return
        }
        result.detail = '小助手已发文字 · #' + ids.join('、#')
        break
      }
      case 'dismiss_messages': {
        result.name = name
        const ids = call.ids
        if (!Array.isArray(ids) || !ids.length || ids.length > 20 ||
            ids.some(id => reserved.has(id) || id > seen || this.current?.reply_to.includes(id) ||
              context.delegates.some(c => c.reply_to.includes(id))) ||
            this.queue.filter(m => !m.urgent && ids.includes(m.id)).length !== ids.length) return
        this.queue = this.queue.filter(m => !ids.includes(m.id))
        this.metrics.dismissed += ids.length
        for (const id of ids) this.statuses.set(id, '已略过')
        result.detail = '无需单独回应 · ' + ids.length + ' 条'
        break
      }
      case 'search': {
        result.name = name
        if (!validText(call.query, 60)) return
        const query = spokenKey(call.query)
        if (this.searches.has(query)) {
          context.repeated = true
          result.detail = '已经查过，请使用上一轮结果或换个话题'
          return
        }
        this.searches.add(query)
        const hits = Shelf.search(this.scene.title, call.query)
        this.desk.add(call.query, [], '主播检索', hits)
        result.data = { query: call.query, hits }
        result.detail = call.query + ' · 本地 ' + hits.length + ' 条'
        break
      }
      case 'get_product':
        result.name = name
        if (typeof call.id !== 'string' || !Object.hasOwn(this.products, call.id)) {
          result.detail = '找不到模拟商品'
          return
        }
        result.data = { id: call.id, description: this.products[call.id] }
        result.detail = call.id + ' · ' + result.data.description
        break
      case 'get_chat_messages':
        result.name = name
        if (!Number.isInteger(call.limit) || call.limit < 1 || call.limit > 20) return
        result.data = this.queue.filter(m => m.id <= seen && !this.current?.reply_to.includes(m.id))
          .slice(-call.limit).map(m => ({ ...m }))
        result.detail = '返回 ' + result.data.length + ' 条待答弹幕'
        break
      case 'speak': {
        result.name = name
        if (!validText(text, 180) || (step != null && !this.plan.includes(step)) ||
            !Array.isArray(ids) || ids.length > 20 || !ids.every(id => Number.isInteger(id) && id <= seen)) return
        if (this.decide && !this.failed && (
            ids.some(id => !this.pendingId(id)) ||
            (turn.speaking && repetition(text, [turn.speaking.letters.join('')])) ||
            // A rundown has already checked the rewrite. Never discard the original or a pending suffix.
            (!this.scene.rundown && !ids.length && seen === this.lastSpokenSerial && repetition(text, this.covered)) ||
            (step && this.done.includes(step) && !ids.length))) {
          context.repeated = true
          result.detail = '已回应或已讲过，换个角度或等待新问题'
          return
        }
        if (turn.speaking && ((step && turn.speaking.step === step) ||
            text.trim() === turn.speaking.letters.join('') ||
            ids.some(id => turn.speaking.reply_to.includes(id)))) {
          result.detail = '不能重复本段'
          return
        }
        // Ask for a binding rather than guessing which of a viewer's messages was answered.
        if (this.decide && !this.failed && !ids.length && !querying &&
            ([...context.pendingAuthors].some(author =>
              text.trim().startsWith(author) && /[，,：:！!]/.test(text.trim()[author.length])) ||
              repetition(text, context.delegates.map(c => c.text)))) {
          context.repeated = true
          result.detail = '点名回答请提供对应弹幕 reply_to，未消费待答问题'
          return
        }
        const replies = this.queue.filter(m => ids.includes(m.id))
        if (replies.length !== ids.length) return
        const timing = { decisionAt: turn.decisionAt, readyAt: this.time }
        result.detail = step || (ids.length ? '回答弹幕' : '自由讲解')
        if (this.current) {
          if (querying || preambleWait || this.manual || this.prepared) {
            result.detail = '正在发言'
            return
          }
          result.status = '已安排'
          this.prepared = { text, step, replies, receipt: result, timing }
          return
        }
        result.status = '已开始'
        this.play(text, step, replies, result, timing)
        break
      }
      case 'yield_control':
        result.name = name
        if (!Number.isFinite(call.wake_after)) return
        this.schedule(Math.max(1, Math.min(30, call.wake_after)) * 1000, '等待结束')
        result.status = '已安排'
        result.detail = (this.wakeAt - this.time) / 1000 + ' 秒后观察'
        break
      case 'request_human': {
        result.name = name
        if (!validText(call.reason, 120) || !Array.isArray(ids) || ids.length > 20 ||
            !ids.every(id => Number.isInteger(id) && id <= seen)) return
        const transferred = this.queue.filter(m => ids.includes(m.id))
        if (transferred.length !== ids.length) return
        this.takeover(call.reason)
        this.transferred.push(...transferred)
        for (const id of ids) this.statuses.set(id, '已转人工')
        this.queue = this.queue.filter(m => !ids.includes(m.id))
        result.detail = call.reason + (ids.length ? ' · 已转人工 ' + ids.length + ' 条' : '')
        break
      }
      default:
        result.detail = '未授权的工具'
        return
    }
    used.add(key)
    if (result.status === '已拒绝') result.status = '已完成'
  }

  play(text, step, replies, receipt, timing = { decisionAt: this.time, readyAt: this.time }) {
    const authors = [...new Set(replies.map(m => m.author))]
    this.current = {
      ...timing, replies, step: step || null, reply_to: replies.map(m => m.id), receipt, authors,
      label: this.manual ? '人工发言' : step || (authors.length ? '回复 ' + authors.join('、') : '讲解'),
      question: replies[0]?.text || null, isReply: !!authors.length
    }
    this.searches.clear()
    this.current.serial = this.serial
    if (!this.manual && authors.length && this.host?.replyLead) {
      const name = authors.length === 1 && studioNames.includes(authors[0]) ? authors[0] : ''
      const lead = this.host.replyLead(name, this.current.question, authors.length > 1, text)
      this.current.lead = lead
      text = lead + text.trim()
    }
    this.begin(this.current, text)
  }

  cancel() {
    this.dropAhead()
    this.request?.ahead?.voice.discard()
    if (this.prepared) {
      this.prepared.receipt.status = '已打断'
      this.record(this.prepared.receipt)
      this.prepared = null
    }
    this.searches.clear()
    if (this.request?.online && !this.request.saved) this.metrics.cancelled++
    this.reconnecting = false
    this.request?.controller.abort()
    this.request = null
    this.wakeAt = null
  }

  finish(reason) {
    const completed = reason === '说完'
    if (!completed) {
      this.cancel()
      this.desk.cancel()
    }
    const turn = this.current
    if (turn) {
      const entry = super.finish(reason)
      if (!this.manual && this.host) {
        this.host.heard(turn,entry.spoken)
      }
      if (this.host && !this.manual && !completed && turn.step &&
          (reason === '自然插话' || reason === '停止发言' || this.host.pending || turn.step === this.host.openingStep)) {
        this.host.defer(turn,entry.spoken)
      }
      Object.assign(entry, { reason, step: turn.step, manual: this.manual, authors: turn.authors })
      for (const author of turn.authors) {
        for (const row of this.audience.get(author).rows) {
          if (turn.reply_to.includes(row.id)) {
            row.reply = entry.spoken
            row.completed = completed
            if (this.manual) row.via = 'manual'
            else if (row.via) delete row.via
          }
        }
      }
      if (turn.receipt) {
        turn.receipt.status = completed ? '已完成' : '已打断'
        this.record(turn.receipt)
      }
      if (completed) {
        entry.reply_to = turn.reply_to.slice()
        this.recordReply(turn.replies, this.manual ? '人工已答' : '主播已答', turn)
        if (this.manual) this.transferred = this.transferred.filter(m => !turn.reply_to.includes(m.id))
        if (!this.manual && !turn.returning) {
          this.covered.push(entry.spoken.slice(turn.lead?.length || 0))
          if (this.covered.length > 12) this.covered.shift()
          this.lastSpokenSerial = turn.serial
          this.clearGuard()
        }
        if (turn.waitAfter && this.serial === turn.seen) this.schedule(turn.waitAfter, '等待结束')
        this.queue = this.queue.filter(m => !turn.reply_to.includes(m.id))
        const finished = !this.host || (!this.manual && this.host.completed(turn,this.time))
        if (!this.manual && turn.isReply && this.host?.returnLine) this.returnPending = true
        if (finished && turn.step && !this.done.includes(turn.step)) this.done.push(turn.step)
      }
    }
    if (turn && this.host && !this.manual) this.memory = this.host.memory
    if (this.manual || this.thinking || reason === '停止发言') return
    if (reason === '语音中断') {
      this.park('语音中断，已保留待答')
      return
    }
    if (completed && this.prepared && this.phase === 'live') {
      const { text, step, replies, receipt, timing, waitAfter, seen } = this.prepared
      this.prepared = null
      receipt.status = '已开始'
      this.record(receipt)
      this.play(text, step, replies, receipt, timing)
      Object.assign(this.current, { waitAfter, seen })
      return
    }
    if (!completed || this.serial > this.observed || this.wakeAt === null) {
      const resume = completed && (turn?.returning || this.returnPending)
      const delay = this.host && this.queue.some(m=>this.needsSpeech(m)) ? 120 : this.ahead || resume ? 150 : 650
      this.schedule(delay, completed ? '发言完成' : reason, true)
    }
  }

  togglePause() {
    super.togglePause()
    if (this.phase === 'paused') this.desk.cancel()
    if (this.phase === 'live' && this.request?.saved) {
      this.receive(this.request, this.request.saved.decision)
    }
  }

  takeover(reason = '') {
    if (this.phase !== 'live' || this.manual) return
    this.finish('停止发言')
    this.clearGuard()
    this.returnPending = false
    this.manual = true
    this.help = reason
    this.log('人工接管' + (reason ? ' · ' + reason : ''))
  }

  say(text, ids = []) {
    if (!this.manual || this.phase !== 'live' || !validText(text, 180) ||
        !Array.isArray(ids) || ids.length > 20) return false
    const replies = [...this.queue, ...this.transferred].filter(m => ids.includes(m.id))
    if (replies.length !== ids.length) return false
    if (this.current) this.finish('打断')
    this.play(text, null, replies, null)
    return true
  }

  markHandled(id) {
    if (!this.manual || this.phase !== 'live' || this.current) return false
    const message = [...this.queue, ...this.transferred].find(m => m.id === id)
    if (!message) return false
    this.queue = this.queue.filter(m => m !== message)
    this.transferred = this.transferred.filter(m => m !== message)
    const row = this.audience.get(message.author).rows.find(m => m.id === id)
    if (row) Object.assign(row, { via: 'manual', completed: true, reply: null })
    this.metrics.handled++
    this.statuses.set(id, '人工已处理')
    this.log('人工已处理 · #' + id)
    return true
  }

  release() {
    if (!this.manual || this.phase !== 'live') return
    this.finish('停止发言')
    this.manual = false
    this.help = ''
    this.log('交还主播')
    this.schedule(0, '交还主播')
  }

  stop() {
    super.stop()
    this.manual = false
    this.help = ''
  }
}

// Deterministic Brain for file:// demos and failure recovery. It can only propose
// the same tools as the remote model and never mutates the runtime itself.
function demoDecision(input, scene, audience) {
  // Only remember explicit demo preferences. The online Brain selects its own notes.
  const updates = []
  for (const viewer of input.viewers) {
    if (!input.messages.some(m => m.authors.includes(viewer.author))) continue
    // Read this viewer's own timeline, including replies already retired out of order.
    const messages = audience.get(viewer.author).rows
    const facts = new Set(viewer.memory.split('、').filter(Boolean))
    const text = messages.map(m => m.text).join(' ')
    const budget = messages.map(m => Shelf.budget(m.text)).findLast(value => value !== null)
    if (budget !== undefined) {
      for (const fact of facts) if (fact.startsWith('预算')) facts.delete(fact)
      facts.add('预算' + budget + '元')
    }
    for (const tag of ['办公', '游戏', '静音', '数字区', '便携', '蓝牙', '出差', '果香', '一人份']) {
      if (text.includes(tag)) facts.add(tag)
    }
    const memory = [...facts].join('、')
    if (memory !== viewer.memory) {
      viewer.memory = memory
      updates.push({ name: 'update_viewer_memory', author: viewer.author, text: memory })
    }
  }
  const decision = chooseDemoAction(input, scene)
  decision.calls.unshift(...updates.slice(0, 6 - decision.calls.length))
  return decision
}

function chooseDemoAction(input, scene) {
  const { goal, memory, done, history, messages, results } = input
  const keyboard = scene.title === '机械键盘选购指南'
  const compare = keyboard ? '静音键盘对比' : '滤杯对比'
  const [intro, basics, next, wrap] = scene.chapters
  const focus = keyboard ? /静音|办公|比较|对比/ : /滤杯|比较|对比/
  const swap = keyboard ? /配列|数字区/ : /注水/
  const cards = Shelf.cards(input.topic)
  const demos = keyboard
    ? [[/出差|便携/, '便携键盘试用清单'], [/游戏|磁轴/, '游戏键盘的触发行程']]
    : [[/苦涩|太苦|过萃/, '苦涩时先改一个变量'], [/粉水比|用量/, '粉水比换算']]
  const topic = demos.find(([pattern]) => pattern.test(goal))?.[1] ||
    (keyboard ? '三种连接怎么选' : '如何比较两种水温')
  const extra = cards.find(card => card.title === topic)
  const scripted = scene.cabin || scene.product
  const plan = scripted ? scene.chapters.slice() : [intro, ...(swap.test(goal) ? [next, basics] : [basics, next]), extra.title, wrap]
  if (!scripted && focus.test(goal)) plan.splice(1, 0, compare)
  const opened = done.length > 0 || input.covered.length > 0
  if (opened && !done.includes(intro)) plan.shift()
  function speak(text, step, reply_to = []) {
    // With deterministic scripts, match consecutive spoken prefixes after cuts.
    let remaining = text
    for (const previous of history) {
      if (!step || previous.step !== step) continue
      if (previous.reason === '说完') remaining = text
      else if (remaining.startsWith(previous.spoken)) remaining = remaining.slice(previous.spoken.length)
    }
    return { name: 'speak', text: remaining || '这一段就讲到这里。', step, reply_to }
  }
  const note = text => ({ name: 'update_memory', text })
  const wait = seconds => ({ name: 'yield_control', wake_after: seconds })
  const arrange = steps => ({
    name: 'update_plan', steps: [...done, ...steps.filter(s => !done.includes(s))].slice(0, 8)
  })
  const action = (summary, ...calls) => ({ summary, calls })
  if (input.speaking && input.reason !== '准备下一段') return action('等待当前讲解结束', wait(2))
  if (!input.plan.length || input.reason === '切换离线') {
    const opening = !scripted && focus.test(goal)
      ? '大家好，我是小麦！今天先做一次' + compare + '。大家平时最在意哪一点？'
      : scene.script[0]
    const calls = [arrange(plan)]
    if (!opened) calls.push(speak(opening, intro))
    return action('围绕本场目标安排讲解，先听听大家的需求', ...calls)
  }

  const urgent = messages.find(m => needsHuman(m.text))
  if (urgent) {
    return action('涉及售后，需要运营者介入', { name: 'request_human', reason: '请核实并处理售后问题', reply_to: urgent.ids })
  }
  const chatter = messages.filter(m => /^(哈哈+|[👍👏❤❤️]+|666+|好的|收到)$/.test(m.text))
  if (chatter.length) {
    return action('已看到大家的反馈，继续当前话题',
      { name: 'dismiss_messages', ids: chatter.flatMap(m => m.ids).slice(0, 20) })
  }
  const wanted = messages.find(m => focus.test(m.text))
  // Keep the original plan nonempty even if its only chapter failed.
  const pending = input.plan.filter(title =>
    title !== input.failedChapter && !done.includes(title) && title !== input.speaking?.step)
  if (scene.cabin) {
    const question = messages[0]
    if (question) {
      const reply = scene.replies.find(([pattern]) => pattern.test(question.text))?.[1] || scene.fallback
      return action('根据围巾提问切换镜头', speak(reply, null, question.ids))
    }
    if (!pending.length) return action('等待新的围巾问题', wait(30))
    const step = pending[0]
    const line = scene.script[scene.chapters.indexOf(step)]
    return line ? action('讲解' + step, speak(line, step)) : action('恢复围巾讲稿', arrange(plan))
  }
  const unclear = messages.find(m => Shelf.ambiguousBudget(input.topic,m.text))
  if (unclear) {
    return action('先确认数字范围的含义', speak('这个区间指的是预算吗？请告诉我最高可以接受多少元。', null, unclear.ids))
  }
  const promised = memory.includes('待办：' + compare)
  const select = wanted || messages[0]
  const follow = select && /适合我|我选哪|推荐|哪款|哪种|买哪|选哪|帮我[选挑]|想买|想要|办公|静音|选购|想换|入手|游戏用|买一/.test(select.text)
  const answers = follow
    ? select.ids.filter((id, i) => select.authors[i] === select.author)
    : select?.ids || []
  const recall = '待办：' + compare
  const keep = line => [memory, line].filter(Boolean).join('\n').slice(-800)
  if (wanted && /稍后|等会|待会/.test(wanted.text) && !promised && !done.includes(compare)) {
    const remainder = pending.filter(s => s !== compare)
    remainder.splice(Math.min(1, remainder.length), 0, compare)
    return action('记下约定，把对比放在下个环节之后',
      arrange([...done, ...remainder]), note(keep(recall)),
      speak(wanted.author + '，记下了！稍后我们拿两款放在一起比一比。', null, answers))
  }

  if (select && ChatTools.publicQuestion(select.text)) {
    const answer = ChatTools.localAnswer(input.topic, select.text)
    if (answer?.includes('模拟价')) {
      return action('核对商品资料后回应', speak(select.author + '，' + answer, null, answers))
    }
  }
  const profile = input.viewers.find(v => v.author === select?.author)
  const explicit = Shelf.budget(select?.text)
  const budget = explicit ?? (follow ? Shelf.budget(profile?.memory) : null)
  const capped = budget !== null
  const query = profile && capped ? profile.memory + '，' + select.text : select?.text
  const picks = Shelf.search(input.topic, query).filter(h => h.product).map(h => h.product)
  if (capped && !picks.length) {
    return action('没有合适的模拟商品', speak(
      select.author + '，目前没有查到满足这些条件又在' + budget + '元以内的商品。', null, answers))
  }
  const pair = capped ? picks.slice(0, 2) : [...new Set([...picks, 'A', 'B'])].slice(0, 2)
  // A different message may have taken priority between the lookup and the next decision.
  const previous = results.filter(r => r.name === 'get_product' && r.data)
  const lookup = previous.map(r => r.data.id).join('') === pair.join('') ? previous : []
  const prefetched = input.research.filter(row => row.ids.includes(select?.id)).flatMap(row => row.hits)
  if (select && !capped && !lookup.length && !/稍后|待会|等会|对比|比较/.test(select.text) &&
      /便携|出差|蓝牙|无线|磁轴|热插拔|键帽|游戏|溪石|白桦|极光|山雀|折云|涟漪|静湖|清野|水温|研磨|粉水比|滤纸|浸泡|苦涩/.test(select.text)) {
    const hit = prefetched.find(h => (!h.url || !h.url.includes('wikipedia.org')) && (h.product || !/推荐|买哪|哪款/.test(select.text)))
    if (hit) {
      const step = pending.includes(hit.title) ? hit.title : null
      return action('用预查资料回应提问', speak(hit.text, step, select.ids))
    }
  }
  if (lookup.length || capped || wanted || (!select && pending[0] === compare)) {
    if (!lookup.length) {
      const steps = [...done.filter(s => s !== compare), compare, ...pending.filter(s => s !== compare)]
      const calls = []
      if (!capped && pair.join('') === 'AB') {
        if (!done.includes(compare) && pending[0] !== compare) calls.push(arrange(steps))
        if (!promised && !memory.includes(compare)) calls.push(note(keep('观众关注' + compare)))
      }
      calls.push(...pair.map(id => ({ name: 'get_product', id })))
      return action(pair.length === 1 ? '核对商品资料' : '查询两款模拟商品，准备对比', ...calls)
    }
    const descriptions = lookup.map(r => r.data?.description).filter(Boolean)
    if (capped && descriptions.length) {
      const options = lookup.filter(r => Number(r.data.description.match(/模拟价 (\d+)/)?.[1]) <= Number(budget))
      const advice = options.length ? '可以看看' + options.map(r => r.data.description).join('，还有') : '这两款都超出了预算。'
      return action('根据这位观众的预算筛选', speak(
        select.author + '，按你说的' + budget + '元预算，' + advice, null, answers))
    }
    const standardPair = lookup.map(r => r.data?.id).join('') === 'AB'
    const advice = !standardPair ? '' : keyboard ? '常做表格选带数字区的，桌面小就选紧凑款。' : '一人冲煮可以先试树脂款。'
    const text = descriptions.length === 2
      ? '来看模拟商品。' + descriptions.join('。') + '。' + advice
      : '资料还不齐，暂时没法完整比较这两款。'
    return action('根据查到的资料回应观众', speak(text, standardPair && descriptions.length === 2 && input.plan.includes(compare) && !done.includes(compare) ? compare : null, wanted ? answers : []))
  }

  const calls = []
  if (promised && done.includes(compare)) calls.push(note(memory.replace(recall, '已完成：' + compare)))
  if (select) {
    const match = scene.replies.find(([pattern]) => pattern.test(select.text))
    const reply = follow ? '你大概有多少预算，主要在哪儿用？'
      : match?.[1] || '我看到你的留言了。今天聊的是' + scene.title + '，你最想了解哪一点？'
    return action('回应' + select.author + '的提问', ...calls, speak(select.author + '，' + reply, null, answers))
  }
  if (!pending.length) return action('本场讲解完毕后等待新问题', ...calls, wait(30))
  const step = pending[0]
  const line = step === extra.title ? extra.text : scene.script[scene.chapters.indexOf(step)]
  if (!line) return action('按离线场景重新安排讲解', arrange(plan))
  if (!scene.product && step === basics && !input.viewers.length) {
    const question = keyboard ? '大家更喜欢顺滑一点，还是有段落感？' : '大家平时都用什么滤杯？'
    return action('介绍完' + step + '，留一点时间给观众', speak(line + question, step), wait(4))
  }
  const speech = speak(line, step)
  return action((speech.text !== line ? '接着讲解' : '按计划讲解') + step, ...calls, speech)
}

if (typeof module !== 'undefined') module.exports = { AgentSimulation, defaultGoal }
