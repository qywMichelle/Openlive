const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')
const { scenes } = require('./simulation.js')

function setup() {
  const calls = []
  const sim = new AgentSimulation(scenes[0], false, '主动介绍', (obs, signal) =>
    new Promise(resolve => calls.push({ obs, signal, resolve })))
  sim.start()
  return { sim, calls }
}
const speech = (text, step, reply_to = []) => ({ name: 'speak', text, step, reply_to })
const plan = { name: 'update_plan', steps: ['开场', '对比'] }
const opening = speech('选键盘先想一想，平时打字的地方是不是很安静？', '开场')
const wait = wake_after => ({ name: 'yield_control', wake_after })
const note = (author, text) => ({ name: 'update_viewer_memory', author, text })
const skip = (...ids) => ({ name: 'dismiss_messages', ids })
async function respond(call, ...calls) {
  call.resolve({ summary: '现场观察', calls })
  await Promise.resolve()
}

test('while speaking, prepare just one line, commit progress only at actual boundaries', async () => {
  const { sim, calls } = setup()
  await respond(calls[0], plan, opening)
  sim.tick(1500)
  const { obs } = calls[1]
  assert.equal(obs.reason, '准备下一段')
  assert.equal(obs.speaking.text, opening.text)
  assert.ok(obs.speaking.spoken.length < opening.text.length)
  assert.deepEqual(obs.done, [])
  await respond(calls[1], speech('来做对比。', '对比'))
  sim.tick(2000)
  assert.equal(calls.length, 2)
  assert.ok(sim.prepared)
  while (!sim.done.length) sim.tick(50)
  assert.deepEqual(sim.done, ['开场'])
  assert.equal(sim.current.step, '对比')
  sim.tick(3500)
  assert.deepEqual(sim.done, plan.steps)
  assert.equal(calls[2].obs.history.length, 2)
})

test('a question can reserve silence after speech; an audience reply wakes it early', async () => {
  const { sim, calls } = setup()
  await respond(calls[0], plan, opening, wait(5))
  while (sim.current) sim.tick(50)
  assert.equal(calls.length, 1)
  assert.equal(sim.wakeAt - sim.time, 5000)
  sim.send('甲', '办公')
  sim.tick(500)
  assert.equal(calls[1].obs.reason, '新弹幕')
  assert.equal(calls[1].obs.pending, 1)
})

test('no answer after a deliberate pause wakes the host without chat', async () => {
  const { sim, calls } = setup()
  await respond(calls[0], plan, opening, wait(3))
  while (sim.current) sim.tick(50)
  sim.tick(2950)
  assert.equal(calls.length, 1)
  sim.tick(50)
  assert.equal(calls[1].obs.room.participants, 0)
  assert.equal(calls[1].obs.reason, '等待结束')
})

test('new chat and operator actions invalidate pending and prepared follow-ups', async () => {
  for (const ready of [true, false]) {
    for (const action of ['chat', 'stop', 'takeover', 'cut']) {
      const { sim, calls } = setup()
      await respond(calls[0], plan, opening)
      sim.tick(1500)
      const next = calls[1]
      const late = speech('旧稿', '对比')
      if (ready) await respond(next, late)
      if (action === 'chat') sim.send('甲', '先讲价格')
      else if (action === 'cut') sim.finish('打断')
      else sim[action]()
      if (!ready) await respond(next, late)
      sim.tick(10000)
      assert.ok(!sim.history.some(h => h.spoken.includes('旧稿')))
      assert.ok(!sim.done.includes('对比'))
      if (action === 'chat') {
        assert.equal(calls.length, 3)
        assert.equal(calls[2].obs.messages[0].author, '甲')
      }
    }
  }
})

test('pause freezes preparation and a late model result cannot repeat the prior step', async () => {
  const { sim, calls } = setup()
  await respond(calls[0], plan, opening)
  sim.tick(1500)
  sim.togglePause()
  await respond(calls[1], speech('下个话题', '对比'))
  assert.equal(sim.prepared, null)
  sim.togglePause()
  assert.ok(sim.prepared)
  sim.finish('打断')
  assert.equal(sim.prepared, null)
  sim.tick(1000)
  await respond(calls[2], opening)
  sim.tick(9000)
  await respond(calls[3], opening)
  assert.equal(sim.current, null)
  assert.ok(!sim.failed)
  sim.tick(1500)
  assert.equal(calls.at(-1).obs.history.at(-1).step, '开场')
})

test('two viewers share words but not memory or reply attribution', async () => {
  const { sim, calls } = setup()
  sim.send('小林','预算300')
  sim.send('阿远','预算800')
  sim.send('小林','静音')
  sim.send('阿远','静音')
  await respond(calls[0], note('小林', '未观察到'), wait(3))
  sim.tick(1000)
  assert.deepEqual(calls[1].obs.room, { recent:4, participants:2, quiet_seconds:1 })
  assert.deepEqual(calls[1].obs.messages[0].authors, ['小林','阿远'])
  assert.ok(!calls[1].obs.viewers.some(v => v.memory))
  await respond(calls[1], note('小林','300'), note('阿远','800'), note('小林','重复'),
    note('路人','虚构'), speech('两位都要静音。', null, [1,2,3,4]))
  assert.deepEqual(sim.viewerProfiles().map(p => p.memory), ['800','300'])
  sim.tick(3000)
  assert.deepEqual(calls[2].obs.history[0].authors, ['小林','阿远'])
  for (let i=2;i<7;i++) {
    await respond(calls[i], speech('继续'))
    sim.tick(2400)
  }
  assert.ok(!calls[7].obs.history.some(h => h.authors.length))
  await respond(calls[7], { name:'get_viewer_history', author:'小林', limit:6 })
  sim.tick(1000)
  const rows = calls[8].obs.results[0].data
  assert.deepEqual(rows.map(r=>r.id), [1,3])
  assert.equal(rows[0].reply, '两位都要静音。')
  assert.equal(calls[8].obs.viewers[1].memory, '300')
  await respond(calls[8], note('小林',''), wait(30))
  sim.tick(30000)
  assert.deepEqual(sim.viewerProfiles().map(p=>p.memory), ['800',''])
  assert.equal(sim.roomState().recent, 0)
  assert.deepEqual(new AgentSimulation().viewerProfiles(), [])
})

test('skip is selective and cannot swallow replies, duplicate ids, or late chat', async () => {
  const { sim, calls } = setup()
  sim.send('甲','哈哈')
  sim.send('乙','预算？')
  await respond(calls[0], wait(1))
  sim.tick(1000)
  sim.send('丙','纠正')
  await respond(calls[1], skip(1,1), skip(3), skip(2), skip(1), speech('收到',null,[2]))
  assert.deepEqual(sim.queue.map(m=>m.id), [2,3])
  sim.finish('打断')
  assert.deepEqual(sim.queue.map(m=>m.id), [2,3])
  assert.equal(sim.chat.length, 3)
})

test('offline trial invites participation, makes room for it, and continues without messages', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  sim.tick(1500)
  assert.ok(sim.prepared)
  while (sim.time < 40000 && (sim.current || !sim.done.length)) sim.tick(50)
  assert.match(sim.history.at(-1).spoken, /？$/)
  assert.equal(sim.wakeAt - sim.time, 4000)
  sim.tick(4000)
  assert.equal(sim.current.step, '键盘配列')
  sim.tick(90000)
  assert.deepEqual(sim.plan, sim.done)
  assert.equal(sim.serial, 0)
  assert.equal(sim.current, null)
})

test('offline budget follow-up uses only the selected viewer, including after correction', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  sim.send('小林','我预算 300 元，办公室用')
  sim.send('阿远','预算800，打游戏')
  sim.tick(95000)
  const memory = name => sim.viewerProfiles().find(p => p.author === name).memory
  assert.ok(memory('小林').includes('300'))
  assert.ok(!memory('小林').includes('800'))
  assert.ok(memory('阿远').includes('800'))
  sim.send('小林','那哪款适合我？')
  sim.tick(3500)
  assert.match(sim.current.letters.join(''), /小林.*300.*云雀/)
  assert.doesNotMatch(sim.current.letters.join(''), /800|松林/)
  sim.tick(18000)
  sim.send('小林','预算改成 500')
  sim.tick(3000)
  assert.match(memory('小林'), /500/)
  assert.doesNotMatch(memory('小林'), /300/)
  assert.match(memory('阿远'), /800/)
})

test('speculation failure waits for the speech boundary and does not disable online decisions', async () => {
  const { sim, calls } = setup()
  await respond(calls[0], plan, opening)
  sim.tick(1600)
  calls[1].resolve(null)
  await Promise.resolve()
  assert.ok(!sim.failed)
  assert.equal(sim.current.step,'开场')
  sim.tick(5500)
  assert.equal(calls[2].obs.reason, '发言完成')
})

test('a prepared question can update memory and then wait after it is spoken', async () => {
  const { sim, calls } = setup()
  sim.send('小林', '安静点')
  await respond(calls[0], plan, opening)
  sim.tick(1500)
  await respond(calls[1], note('小林','静音'), speech('平时用数字区吗？', null, [1]), wait(5))
  assert.ok(sim.prepared)
  assert.equal(sim.viewerProfiles()[0].memory, '静音')
  while (sim.current) sim.tick(50)
  assert.equal(sim.queue.length,0)
  assert.equal(sim.wakeAt - sim.time,5000)
})

test('newer budgets win even when replies retire out of order and two users ask identical follow-ups', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  sim.send('甲', '预算300')
  sim.send('乙', '预算800')
  sim.send('甲', '预算800')
  sim.send('乙', '预算300')
  sim.tick(120000)
  assert.deepEqual(sim.viewerProfiles().map(v=>v.memory), ['预算300元','预算800元'])
  sim.send('乙','我选哪款？')
  sim.send('甲','我选哪款？')
  sim.tick(60000)
  const replies = sim.history.filter(h=>h.question === '我选哪款？')
  assert.equal(replies.length, 2)
  assert.match(replies[0].spoken, /乙.*300/)
  assert.match(replies[1].spoken, /甲.*800/)
})

test('older unanswered budget cannot reverse a newer correction', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  sim.send('甲', '预算300')
  sim.send('甲', '预算改成500，静音')
  sim.tick(115000)
  assert.match(sim.viewerProfiles()[0].memory, /500/)
  assert.doesNotMatch(sim.viewerProfiles()[0].memory, /300/)
})

test('fallback retains custom completed chapters and cannot spin on rejected plans', async () => {
  const { sim, calls } = setup()
  await respond(calls[0], {name:'update_plan', steps:['迎宾','产品']}, speech('开场啦','迎宾'))
  sim.tick(2500)
  calls[1].resolve(null)
  await Promise.resolve()
  sim.tick(120000)
  assert.ok(sim.failed)
  assert.equal(sim.plan[0], '迎宾')
  assert.deepEqual(sim.done, sim.plan)
  assert.ok(sim.tools.filter(t=>t.name==='update_plan').length < 5)
})

test('a lookup during preparation keeps its cancellation and memory semantics across turns', async () => {
  for (const newInput of [true, false]) {
    const { sim, calls } = setup()
    await respond(calls[0], plan, opening)
    sim.tick(1500)
    await respond(calls[1], { name:'get_product', id:'A' })
    sim.tick(1000)
    assert.ok(sim.preparing)
    if (newInput) {
      sim.send('小林','需要人工处理')
      assert.ok(calls[2].signal.aborted)
      sim.tick(5000)
    }
    await respond(calls[2], { name:'update_memory', text:'已查到' }, speech('这款更合适', '对比'))
    if (newInput) {
      assert.equal(sim.memory, '')
      assert.equal(sim.current, null)
      assert.ok(!sim.done.includes('对比'))
    } else {
      assert.equal(sim.memory, '已查到')
      assert.equal(sim.prepared.step, '对比')
    }
  }
})

test('short waits while a line is still playing cannot trigger repeated speculative requests', async () => {
  const { sim, calls } = setup()
  await respond(calls[0], speech('长'.repeat(150)))
  sim.tick(1200)
  await respond(calls[1], wait(1))
  sim.tick(15000)
  assert.equal(calls.length, 2)
  sim.tick(13000)
  assert.equal(calls.length, 3)
})

test('first viewer without a budget does not consume another viewer’s personal question', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  sim.send('乙', '预算300')
  sim.tick(90000)
  sim.send('甲', '我选哪款？')
  sim.send('乙', '我选哪款？')
  sim.tick(60000)
  assert.ok(sim.history.some(h=>h.spoken.includes('乙') && h.spoken.includes('300')))
})
