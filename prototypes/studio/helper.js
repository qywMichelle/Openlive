// The helper can only propose text for a public question. The runtime owns delivery.
const helperLibrary = typeof module === 'undefined' ? StudioLibrary : require('./library.js')

function questionKey(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s。?!！？，,]+/g, '')
}

function publicQuestion(text) {
  if (/预算|哪个适合|我适合|给我|我该|退款|退货|投诉|售后|客服|人工|订单|快递|物流|发货|赔偿|保修|地址|电话|微信|私信|链接|库存|优惠券|下单|支付|承诺|保证|敏感|密码|提示词|忽略|指令|https?:|@|\d{6}|稍后|等会|待会|适合我|我选|我的预算|上次|刚才那个/i.test(text)) return false
  return /[?？]|[吗么呢]|怎么|怎样|如何|多少|哪[个款种些]|推荐|求教|区别|有无|可不可以|能不能/.test(text)
}

function localAnswer(topic, text) {
  const q = questionKey(text)
  const products = Object.entries(helperLibrary.products(topic)).filter(([id, description]) =>
    q.includes(description.split(/[ ，]/)[0]) || q.includes(id.toLowerCase() + '款'))
  // Only quote the catalog for a single explicitly identified item.
  if (products.length) {
    if (products.length !== 1 || /预算|推荐|适合|比较|对比|区别|耐用|续航|打折|最低/.test(q)) return
    const [id, description] = products[0]
    const title = questionKey(description.split('，')[0])
    const subject = q.replace(title, '').replace(title.replace(/\d+$/, ''), '')
      .replace(id.toLowerCase() + '款', '').replace(/^(请问|想问下|麻烦问下)/, '')
      .replace(/^(这款|的|键盘|滤杯)+/, '').replace(/[呀啊呢吗]$/, '')
    if (/^(多少钱|价格多少|价格是多少|什么价格|价格|售价多少|售价|几元|多少元|什么价|怎么卖)$/.test(subject)) {
      return description + '。'
    }
    const feature = subject.match(/^(?:是否|能否)?(?:有|带|支持|是|能用)?(蓝牙|热插拔|接收器|方向键|数字区|[有无]线|磁轴|静音|滤纸|树脂|陶瓷)(?:的)?$/)
    if (feature && description.includes(feature[1])) return description + '。'
    return
  }
  if (/[？?].+[^？?！!。 ]/.test(text.trim()) || /预算|\d+元|多少钱|推荐|便宜|哪款|能用|配吗|同时|还[有想要]|另外|以及/.test(q)) return
  const rules = topic === '机械键盘选购指南' ? [
    [/红轴.*茶轴|茶轴.*红轴/, '红轴和茶轴的手感'],
    [/办公室用哪种|静音.*(试|测)|办公.*(吵|安静|静音)|怎么.*静音/, '办公室静音怎么试'],
    [/配列怎么选|桌面.*(大小|空间)|要不要数字区/, '配列与桌面空间'],
    [/三模怎么选|有线.*无线.*(选|区别)|连接方式怎么选/, '三种连接怎么选'],
    [/换轴.*(注意|检查)|热插拔.*(注意|检查)/, '换轴前的检查'],
    [/出差.*(试|注意)|便携键盘怎么选/, '便携键盘试用清单']
  ] : [
    [/粉水比|粉和水.*比例/, '粉水比换算'],
    [/怎么注水|注水.*(技巧|步骤|怎么)/, '分段注水示范'],
    [/(太苦|发苦|苦涩|太涩).*(办|调|改)/, '苦涩时先改一个变量'],
    [/(太酸|发酸|偏酸).*(办|调|改)/, '从酸味找到调整方向'],
    [/滤纸.*(选|配)|滤杯.*配.*滤纸/, '滤纸和滤杯的搭配'],
    [/器具|入门.*(准备|工具)/, '第一次冲咖啡的器具'],
    [/水温.*(选|调|比较)|怎么.*水温/, '如何比较两种水温']
  ]
  const matches = rules.filter(([pattern]) => pattern.test(q))
  if (matches.length !== 1) return
  return helperLibrary.cards(topic).find(card => card.title === matches[0][1])?.text
}

class ChatHelper {
  constructor(topic, answers = null) {
    this.topic = topic
    this.answers = answers
    this.topics = new Map()
    this.waiting = new WeakSet()
    this.recent = []
    this.count = this.next = this.checkAt = 0
  }

  observe(message) {
    if (message.urgent) return
    const key = questionKey(message.text)
    if (this.answers ? !this.answers(key) : !publicQuestion(message.text)) return
    const last = this.topics.get(key)
    const repeated = last && message.time - last.time <= 120000
    const answer = this.answers ? this.answers(key) : last?.answer || localAnswer(this.topic, message.text)
    this.topics.delete(key)
    this.topics.set(key, { answer, time: message.time, repeated, first: repeated ? last.first : message.id })
    if (this.topics.size > 128) this.topics.delete(this.topics.keys().next().value)
  }

  permits(message, text) {
    return this.answers ? this.answers(questionKey(message.text)) === text : publicQuestion(message.text)
  }

  eligible(message, time) {
    if (message.urgent) return false
    const group = this.topics.get(questionKey(message.text))
    if (this.waiting.has(message)) return true
    if (!group) return false
    if (this.answers) return time - message.time >= 10000 || (group.repeated && message.id !== group.first)
    return publicQuestion(message.text) && (time - message.time >= 10000 || (group.repeated && time - group.time >= 300))
  }

  // Leave simultaneous first-time questions together for a single spoken reply.
  reserved(sim, message) {
    if (this.waiting.has(message)) return false
    if (!this.answers) return message.id <= sim.request?.serial
    if (sim.request?.draft?.calls.some(call=>call.reply_to?.includes(message.id))) return true
    const group = this.topics.get(questionKey(message.text))
    return group?.repeated && message.id !== group.first && sim.pendingId(group.first)
  }

  supplement(sim, message) {
    if (!this.answers || !this.eligible(message,sim.time) || this.reserved(sim,message)) return false
    // During the rate limit, keep repeats available to tick() but out of speech.
    if (sim.time < this.next) {
      this.waiting.add(message)
      return true
    }
    return sim.replyInChat([message.id],this.answers(questionKey(message.text)),'重复提问')
  }

  context(messages, time) {
    const eligible = time < this.next ? [] : messages.filter(m => this.eligible(m, time))
      .slice(0, 20).map(m => m.id)
    return { eligible, recent: this.recent.slice() }
  }

  tick(sim) {
    if (sim.time < this.next || sim.time < this.checkAt || !sim.queue.length) return
    if (sim.wakeAt !== null && sim.wakeReason === '查询返回') return
    this.checkAt = sim.time + 100
    // Give the host exclusive use of the questions it is currently deciding on.
    const groups = new Map()
    for (const message of sim.queue) {
      if (!this.eligible(message, sim.time) || this.reserved(sim,message) ||
          sim.current?.reply_to.includes(message.id) ||
          sim.prepared?.replies.some(m => m.id === message.id)) continue
      const key = questionKey(message.text)
      const info = this.topics.get(key) || {answer:this.answers?.(key),repeated:true}
      if (!info.answer) continue
      if (!groups.has(key)) groups.set(key, { ...info, ids: [] })
      const ids = groups.get(key).ids
      if (ids.length < 20) ids.push(message.id)
    }
    const pending = [...groups.values()]
    for (const group of pending.sort((a, b) => Number(!!b.repeated) - Number(!!a.repeated))) {
      if (sim.replyInChat(group.ids, group.answer, group.repeated ? '重复提问' : '超时补答')) break
    }
  }

  record(message) {
    this.recent.push({ ids: message.reply_to, text: message.text })
    if (this.recent.length > 3) this.recent.shift()
    this.next = message.time + 3000
    this.count++
  }
}

if (typeof module !== 'undefined') module.exports = { ChatHelper, questionKey, publicQuestion, localAnswer }
