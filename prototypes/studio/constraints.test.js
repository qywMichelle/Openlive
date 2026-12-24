const test = require('node:test')
const assert = require('node:assert/strict')
const lib = require('./library.js')
const { AgentSimulation } = require('./agent.js')
const [keyboard, coffee] = require('./simulation.js').scenes.map(s => s.title)

function reply(sim, text, author = '小林') {
  sim.send(author, text)
  const id = sim.serial
  const end = sim.time + 40000
  while (sim.time < end && !sim.current?.reply_to.includes(id)) sim.tick(50)
  assert.ok(sim.current?.reply_to.includes(id), text)
  const line = sim.current.letters.join('')
  while (sim.current?.reply_to.includes(id)) sim.tick(50)
  return line
}

test('explicit budget applies to ordinary office requests, without padding with A/B', () => {
  for (const cap of [100, 300]) {
    const sim = new AgentSimulation(undefined, false)
    sim.start()
    const text = '预算' + cap + '元，办公室用，想要静音键盘'
    const line = reply(sim, text)
    assert.doesNotMatch(line, /松林|329|白桦|199/)
    if (cap === 100) {
      assert.doesNotMatch(line, /云雀|269/)
      assert.match(line, /没有|未找到|无匹配|不够|没找到|超出/)
    } else assert.match(line, /云雀.*269/)
  }
})

test('budget corrections stay personal; a price lookup is not a recommendation', () => {
  const sim = new AgentSimulation(undefined, false)
  sim.start()
  reply(sim, '预算100元，想要静音键盘')
  reply(sim, '预算500元，想要静音键盘', '阿远')
  assert.match(reply(sim, '云雀75多少钱？'), /269/)
  const corrected = reply(sim, '预算改成300元，静音键盘推荐哪款？')
  assert.match(corrected, /云雀/)
  assert.doesNotMatch(corrected, /松林|329/)
  assert.match(reply(sim, '我选哪款？'), /云雀/)
  assert.match(reply(sim, '我选哪款？', '阿远'), /松林/)
})

const priceQuestion = '请问云雀75卖多少钱？'
async function delegated(text, question = priceQuestion) {
  const turns = []
  const sim = new AgentSimulation(undefined, false, '', input =>
    new Promise(resolve => turns.push({ input, resolve })))
  sim.start()
  for (const author of ['甲', '乙']) sim.send(author, question)
  turns[0].resolve({ summary: '等待', calls: [{ name: 'yield_control', wake_after: 30 }] })
  await Promise.resolve()
  sim.tick(1000)
  assert.deepEqual(turns[1].input.chat_helper.eligible, [1, 2])
  turns[1].resolve({ summary: '报价', calls: [{ name: 'reply_in_chat', reply_to: [1, 2], text }] })
  await Promise.resolve()
  return sim
}

test('wrong delegated quotes leave both questions unanswered', async () => {
  const sim = await delegated('云雀75模拟价99元。')
  assert.equal(sim.helper.count, 0)
  assert.deepEqual(sim.queue.map(m => m.id), [1, 2])
  assert.equal(sim.audience.get('甲').rows[0].reply, null)
  assert.equal(sim.results[0].status, '已拒绝')
})

test('correct delegated quote and automatic catalog reply are distinct valid paths', async () => {
  const sim = await delegated('云雀75模拟价269元。')
  assert.equal(sim.chat.at(-1).reason, '主播委派')
  assert.deepEqual(sim.chat.at(-1).reply_to, [1, 2])
  assert.equal(sim.queue.length, 0)
  const auto = new AgentSimulation(undefined, false)
  auto.start()
  for (const author of ['甲', '乙']) auto.send(author, '云雀多少钱？')
  auto.tick(500)
  assert.equal(auto.chat.at(-1).reason, '重复提问')
  assert.match(auto.chat.at(-1).text, /269/)
})

test('catalog budget needs a money cue, respects corrections and filters quiet requirements', () => {
  for (const q of ['云雀75多少钱？', '云雀75够吗？', '配列75-98', '20克粉，300克水', '98配列']) {
    assert.equal(lib.budget(q), null, q)
  }
  for (const [q, cap] of [['预算０元', 0], ['预算三百', 300], ['200到300元', 300],
    ['预算100，预算改成500', 500], ['预算两百六十九', 269]]) {
    assert.equal(lib.budget(q), cap, q)
  }
  const ids = lib.search(keyboard, '300元以内的办公室静音键盘').filter(h => h.product).map(h => h.product)
  assert.deepEqual(ids, ['A'])
  assert.deepEqual(lib.search(keyboard, '300元以内，办公用，要求蓝牙').filter(h => h.product).map(h => h.product), ['D'])
})

test('quote validation binds price to one known item, while keeping knowledge answers available', () => {
  for (const answer of ['云雀75模拟价269元。', '269元', 'A款售价 269 元', lib.products(keyboard).A + '。']) {
    assert.ok(lib.validQuote(keyboard, priceQuestion, answer), answer)
  }
  for (const answer of ['云雀75模拟价99元。', '松林98模拟价329元', '只需９９块', '云雀 75 九十九元',
    '云雀75售价99', '现价¥99', '云雀75售价269元，活动价99元', '云雀75模拟价269美元']) {
    assert.equal(lib.validQuote(keyboard, priceQuestion, answer), false, answer)
  }
  assert.equal(lib.validQuote(keyboard, '多少钱？', '269元'), false)
  assert.equal(lib.validQuote(coffee, '晨雾多少钱？', '模拟价59元。'), true)
  assert.equal(lib.validQuote(coffee, '粉水比怎么选？', '15克粉先用225克水。'), true)
})

test('common follow-ups use the remembered cap and a later correction wins', () => {
  const sim = new AgentSimulation(undefined,false)
  sim.start()
  reply(sim,'预算100元')
  for(const q of ['能推荐一款静音键盘吗？','办公室用哪款？']) {
    assert.doesNotMatch(reply(sim,q),/云雀|松林|269|329/)
  }
  assert.match(reply(sim,'预算改成300元，帮我挑静音键盘'),/云雀/)
})

test('reject wrong informal delegated prices with and without money units', async () => {
  for(const [question, line] of [['云雀75几块钱？','云雀75只要99。'],['云雀75卖几块？','99']]) {
    const sim = await delegated(line,question)
    assert.equal(sim.helper.count,0)
    assert.equal(sim.queue.length,2)
  }
})

test('remembered cap is respected for direct office and quiet requests', () => {
  const sim = new AgentSimulation(undefined,false)
  sim.start()
  reply(sim, '预算100元')
  for(const text of ['办公室用','想换一把静音键盘']) {
    assert.doesNotMatch(reply(sim,text),/云雀|松林|269|329/)
  }
})
