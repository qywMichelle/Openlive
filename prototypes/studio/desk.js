// Only the host may speak. This assistant returns reading material keyed by message ID.
const library = typeof module === 'undefined' ? StudioLibrary : require('./library.js')

class ToolAgent {
  constructor(topic, assist) {
    this.topic = topic
    this.assist = assist
    this.records = []
    this.status = '监听新弹幕 · 本地资料'
    this.buffer = []
    this.active = null
    this.next = this.wallBefore = 0
    this.searched = new Map()
  }

  add(query, ids, source, hits) {
    const row = { query, ids, source, hits }
    this.records.push(row)
    if (this.records.length > 16) this.records.shift()
    return row
  }

  observe({ id, text }, time) {
    const query = text.trim()
    if (query.length < 2 || /^(?:哈哈+|你好啊?|来了|谢谢|收到|好的|666+|[\p{Emoji_Presentation}\s！!。]+)$/u.test(query)) return
    const key = query.toLowerCase().replace(/[\s?？!！。]+/g, '')
    if (!key) return
    const previous = this.searched.get(key)
    if (previous && time - previous.time < 30000) {
      for (const row of this.records) {
        if (row.ids.includes(previous.ids.at(-1))) row.ids = [...row.ids, id].slice(-20)
      }
      previous.ids.push(id)
      if (previous.ids.length > 20) previous.ids.shift()
      return
    }
    const group = { ids: [id], time, text: query }
    this.searched.set(key, group)
    if (this.searched.size > 50) this.searched.delete(this.searched.keys().next().value)
    const hits = library.search(this.topic, query)
    if (hits.length) this.add(query, [id], '本地预查', hits)
    if (!this.assist) return
    if (!this.buffer.length) this.next = Math.max(this.next, time + 250)
    this.buffer.push(group)
    if (this.buffer.length > 8) this.buffer.shift()
  }

  tick(sim) {
    if (this.active || !this.buffer.length || sim.time < this.next) return
    if (sim.wallNow && sim.wallNow() < this.wallBefore) return
    const batches = this.buffer.map(group => ({
      group, id: group.ids.find(id => sim.pendingId(id))
    })).filter(item => item.id != null)
    this.buffer = []
    if (!batches.length) return
    // One flight per room, never block or enqueue a second model call behind it.
    this.next = sim.time + 5000
    if (sim.wallNow) this.wallBefore = sim.wallNow() + 5000
    this.run(batches, sim)
  }

  async run(batches, sim) {
    const messages = batches.map(({group, id}) => ({id, text: group.text}))
    const controller = new AbortController()
    this.active = controller
    this.status = '正在筛选 ' + messages.length + ' 条弹幕'
    try {
      const response = await this.assist({ topic: this.topic, messages }, controller.signal)
      if (this.active !== controller) return
      let added = 0
      for (const { query, ids, hits } of response.suggestions.slice(0, 3)) {
        const current = batches.filter(item => ids.includes(item.id)).flatMap(item => item.group.ids)
          .filter(id => sim.pendingId(id)).slice(0, 20)
        if (!current.length || typeof query !== 'string' || !query.trim() || [...query].length > 60) continue
        const local = library.search(this.topic, query)
        if (local.length) {
          this.add(query, current, '助理选题', local)
          added++
        }
        const articles = hits.filter(h => /^https:\/\/zh\.wikipedia\.org\/wiki\//.test(h.url) &&
          typeof h.text === 'string' && typeof h.title === 'string').slice(0, 2)
        if (articles.length) {
          this.add(query, current, '维基百科', articles)
          added++
        }
      }
      this.status = response.notice || (added ? '助理已备好资料' : '暂无额外资料')
      if (added && !sim.current && !sim.thinking) sim.schedule(250, '资料就绪', true)
    } catch {
      if (this.active === controller) this.status = '助理暂不可用，继续使用本地资料'
    } finally {
      if (this.active === controller) this.active = null
    }
  }

  context(available) {
    // History is still visible to the operator, but retired questions never re-enter as research.
    const rows = []
    for (const row of this.records.slice().reverse()) {
      const ids = row.ids.filter(id => available.has(id))
      if (!ids.length) continue
      rows.push({ ...row, ids, hits: row.hits.slice(0, 2) })
      if (rows.length === 3) break
    }
    return rows
  }

  cancel() {
    this.active?.abort()
    this.active = null
    this.buffer = []
    this.status = '保留本场资料'
  }
}

if (typeof module !== 'undefined') module.exports = { ToolAgent }
