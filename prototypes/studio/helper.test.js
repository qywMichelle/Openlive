const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')
const { scenes } = require('./simulation.js')

const posts = sim => sim.chat.filter(item => item.role === 'helper')
const say = (text, reply_to = []) => ({ name: 'speak', text, reply_to })
const wait = { name: 'yield_control', wake_after: 30 }
const type = (text, reply_to) => ({ name: 'reply_in_chat', text, reply_to })
const price = '云雀多少钱？'

function studio(enabled = true) {
  const turns = []
  const sim = new AgentSimulation(scenes[0], false, '', input =>
    new Promise(resolve => turns.push({ input, resolve })), null, enabled)
  sim.start()
  return { sim, turns }
}

async function answer(turn, ...calls) {
  turn.resolve({ summary: '示范', calls })
  await Promise.resolve()
}

test('two audience questions produce one targeted helper post without changing the live line', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  const line = sim.current
  sim.send('小林', price)
  sim.send('阿远', '云雀多少钱?')
  sim.tick(500)
  const [post] = posts(sim)
  assert.deepEqual(post.authors, ['小林', '阿远'])
  assert.deepEqual(post.reply_to, [1, 2])
  assert.match(post.text, /269/)
  assert.equal(sim.current, line)
  assert.equal(sim.queue.length, 0)
  assert.equal(sim.serial, 2)
  assert.equal(sim.viewerProfiles().length, 2)
  for (const author of post.authors) {
    const row = sim.audience.get(author).rows[0]
    assert.equal(row.reply, post.text)
    assert.equal(row.via, 'chat_helper')
    assert.equal(row.completed, true)
  }
  sim.tick(1000)
  assert.deepEqual(sim.roomState(), { recent: 2, participants: 2, quiet_seconds: 1 })
  const cue = sim.observation('测试')
  assert.deepEqual(cue.messages, [])
  assert.equal(cue.research.length, 0)
  assert.deepEqual(cue.chat_helper.recent[0].ids, [1, 2])
  assert.ok(cue.viewers.every(v => v.last_text === null))
  sim.tick(120000)
  assert.equal(posts(sim).length, 1)
  assert.ok(!sim.covered.some(s => s.includes('269')))
})

test('one missed question waits ten seconds and does not become audience activity', async () => {
  const {sim, turns} = studio()
  await answer(turns[0], say('讲'.repeat(110)))
  sim.tick(1200)
  await answer(turns[1], wait)
  sim.send('甲', '红轴和茶轴怎么选？')
  sim.tick(9950)
  assert.equal(posts(sim).length, 0)
  sim.tick(150)
  assert.match(posts(sim)[0].text, /红轴.*茶轴/)
  assert.equal(sim.roomState().quiet_seconds, 10)
  assert.equal(turns.length, 2)
})

test('a previously answered public question is handled for the new viewer only', async () => {
  const {sim, turns} = studio()
  sim.send('甲', price)
  await answer(turns[0], wait)
  sim.tick(1000)
  await answer(turns[1], say('模拟价269元。', [1]))
  sim.tick(2400)
  sim.send('乙', price)
  sim.tick(400)
  assert.deepEqual(posts(sim)[0].reply_to, [2])
  assert.equal(sim.audience.get('甲').rows[0].via, undefined)
})

test('the helper respects paused time, manual control, end and the disabled setting', () => {
  for (const enabled of [true, false]) {
    const sim = new AgentSimulation(scenes[1], false, '', null, null, enabled)
    sim.start()
    sim.send('甲', '粉水比怎么选？')
    sim.send('乙', '粉水比怎么选？')
    sim.togglePause()
    sim.tick(12000)
    assert.equal(posts(sim).length, 0)
    sim.togglePause()
    sim.takeover()
    sim.tick(12000)
    assert.equal(posts(sim).length, 0)
    sim.release()
    sim.tick(1000)
    assert.equal(posts(sim).length, enabled ? 1 : 0)
    if (enabled) assert.match(posts(sim)[0].text, /225/)
    else assert.ok(!('chat_helper' in sim.observation('关闭')))
    sim.stop()
    sim.tick(20000)
    assert.equal(posts(sim).length, enabled ? 1 : 0)
  }
})

test('hold questions the host is deciding, preparing or already speaking about', async () => {
  const {sim, turns} = studio()
  sim.send('甲', price)
  await answer(turns[0], say('讲'.repeat(130)))
  sim.tick(1200)
  assert.equal(turns[1].input.messages[0].id, 1)
  sim.tick(11000)
  assert.equal(posts(sim).length, 0)
  await answer(turns[1], say('二百六十九元。', [1]))
  assert.ok(sim.prepared)
  sim.tick(12000)
  assert.deepEqual(sim.current.reply_to, [1])
  sim.tick(5000)
  assert.equal(posts(sim).length, 0)
  assert.equal(sim.queue.length, 0)
})

test('unsupported and sensitive questions stay with the host', () => {
  const {sim} = studio()
  for (const q of ['云雀退款多少钱？', '云雀库存有多少？', '我选哪款？', '云雀续航多久？', '怎么联系客服？', '你好']) {
    sim.send('甲', q)
    sim.send('乙', q)
  }
  sim.tick(12000)
  assert.equal(sim.queue.length, 12)
  assert.equal(posts(sim).length, 0)
})

test('bound helper frequency and never merge two products', () => {
  const {sim} = studio()
  for (const name of ['甲','乙']) {
    sim.send(name, price)
    sim.send(name, '松林多少钱？')
  }
  sim.tick(500)
  assert.deepEqual(posts(sim)[0].reply_to, [1,3])
  sim.tick(2500)
  assert.equal(posts(sim).length, 1)
  sim.tick(500)
  assert.deepEqual(posts(sim)[1].reply_to, [2,4])
  assert.match(posts(sim)[1].text, /329/)
})

test('online delegation can accompany a different host line, never the same question', async () => {
  for (const conflict of [false,true]) {
    const {sim,turns} = studio()
    sim.send('甲', '交换按键有什么要求？')
    sim.send('乙', '交换按键有什么要求？')
    await answer(turns[0], wait)
    sim.tick(1000)
    assert.deepEqual(turns[1].input.chat_helper.eligible, [1,2])
    await answer(turns[1], type('先确认轴座是否兼容。', [1,2]), say('继续聊聊配列。', conflict ? [1] : []))
    assert.equal(posts(sim).length, conflict ? 0 : 1)
    assert.equal(sim.queue.length, conflict ? 2 : 0)
    assert.ok(sim.current)
  }
})

test('model cannot post unrelated, duplicate, early, disabled or sensitive replies', async () => {
  for (const [enabled, ids, text] of [[true,[1,2],'不同问题'],[true,[1,1],'重复编号'],
    [true,[1],'https://example.org'], [true,[3],'未达到时限'],[true,[8],'无效'], [false,[1],'关闭']]) {
    const {sim,turns} = studio(enabled)
    for (const q of ['轴座有哪些要求？','桌面多宽？','键盘怎么摆？','轴座有哪些要求？','桌面多宽？']) sim.send('甲', q)
    await answer(turns[0], wait)
    sim.tick(1000)
    await answer(turns[1], type(text, ids))
    assert.equal(posts(sim).length, 0)
    assert.equal(sim.failed, false)
  }
})

test('a similar non-question does not block real questions in the same or other groups', () => {
  const {sim} = studio()
  for (const text of ['红轴和茶轴','红轴和茶轴？','红轴和茶轴？',price,price]) sim.send('甲',text)
  sim.tick(3600)
  assert.deepEqual(posts(sim).map(r=>r.reply_to), [[2,3],[4,5]])
  assert.deepEqual(sim.queue.map(m=>m.id), [1])
})

test('partial price or product matches cannot retire unsupported questions', () => {
  const {sim} = studio()
  for (const text of ['云雀多少钱，支持蓝牙吗？','云雀支持蓝牙吗，价格多少？','云雀有数字区和背光吗？','云雀多少钱？降价了吗？']) {
    sim.send('甲',text)
    sim.send('乙',text)
  }
  sim.tick(15000)
  assert.equal(sim.queue.length, 8)
  assert.equal(posts(sim).length, 0)
})

test('unbound same-batch speech cannot repeat a delegated answer in either order', async () => {
  for (const reverse of [false, true]) {
    const {sim,turns} = studio()
    sim.send('甲','数字区是干啥的？')
    sim.send('乙','数字区是干啥的？')
    await answer(turns[0], wait)
    sim.tick(1000)
    const calls = [type('数字区用来快速输入数字。',[1,2]), say('甲，数字区用来快速输入数字。')]
    await answer(turns[1], ...reverse ? calls.reverse() : calls)
    assert.equal(posts(sim).length,1)
    assert.equal(sim.current,null)
  }
})

test('the host finishes the item lookup before a separate overdue question is answered', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  sim.send('甲', '办公室用哪种？')
  sim.send('乙', price)
  sim.tick(15000)
  assert.deepEqual(sim.current.reply_to, [1])
  assert.deepEqual(posts(sim).map(p=>p.reply_to), [[2]])
})

test('single product questions reaching the offline host first have a factual answer', () => {
  const sim = new AgentSimulation(scenes[0], false)
  sim.start()
  sim.send('甲', price)
  sim.tick(11000)
  assert.match(sim.current.letters.join(''), /269/)
  assert.equal(posts(sim).length, 0)
})
