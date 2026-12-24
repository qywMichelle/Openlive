const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')

const product = id => ({ name: 'get_product', id })
const wait = seconds => ({ name: 'yield_control', wake_after: seconds })
const say = (text, reply_to = []) => ({ name: 'speak', text, reply_to })

function studio(choose) {
  const inputs = []
  const sim = new AgentSimulation(undefined, false, null, async input => {
    inputs.push(input)
    // Changing a public summary alone should never count as progress.
    return { summary: '第' + inputs.length + '轮', calls: [choose(inputs.length - 1, input)] }
  })
  sim.start()
  async function advance(seconds) {
    await Promise.resolve()
    for (let i = 0; i < seconds; i++) {
      sim.tick(1000)
      await Promise.resolve()
    }
  }
  return { sim, inputs, advance }
}

for (const [name, actions] of [
  ['one product', [product('A')]],
  ['unchanged chat', [{ name: 'get_chat_messages', limit: 5 }]],
  ['unchanged memory', [{ name: 'update_memory', text: '介绍静音键盘' }]],
  ['alternating products', [product('A'), product('B')]]
]) {
  test('stop ineffective decisions for ' + name + ' and stay parked', async () => {
    const { sim, inputs, advance } = studio(i => actions[i % actions.length])
    await advance(60)
    assert.ok(inputs.length >= 3 && inputs.length <= actions.length + 5,
      'decisions in 60s: ' + inputs.length)
    assert.equal(sim.standby, true)
    assert.ok(sim.standbyReason?.trim())
    assert.equal(sim.failed, false)
    assert.equal(sim.history.length, 0)
    const parked = inputs.length
    await advance(180)
    assert.equal(inputs.length, parked)
  })
}

test('a new question wakes a stalled host and can be answered', async () => {
  const { sim, inputs, advance } = studio((i, input) => input.messages.length
    ? say('有数字区。', input.messages[0].ids)
    : input.history.length ? wait(30) : product('A'))
  await advance(60)
  assert.equal(sim.standby, true)
  const parked = inputs.length
  sim.send('小林', '这款有数字区吗？')
  await advance(5)
  assert.deepEqual(inputs[parked].messages[0].ids, [1])
  assert.equal(sim.standby, false)
  assert.deepEqual(sim.history[0].reply_to, [1])
  assert.equal(sim.queue.length, 0)
})

test('operator handback gives a parked host a fresh turn', async () => {
  const { sim, inputs, advance } = studio(() => product('A'))
  await advance(60)
  assert.equal(sim.standby, true)
  const parked = inputs.length
  sim.takeover()
  await advance(10)
  assert.equal(inputs.length, parked)
  sim.release()
  await advance(1)
  assert.ok(inputs.length > parked)
  assert.equal(sim.standby, false)
})

test('different product results in succession lead to speech without a false stop', async () => {
  const ids = ['A', 'B', 'C', 'D', 'E', 'F']
  const { sim, inputs, advance } = studio(i => i < ids.length
    ? product(ids[i]) : i === ids.length ? say('共六款。') : wait(30))
  await advance(10)
  assert.deepEqual(inputs.slice(1, 7).map(input => input.results[0].data.id), ids)
  assert.equal(sim.history[0].spoken, '共六款。')
  assert.equal(sim.standby, false)
  assert.equal(sim.failed, false)
})

test('intentional silence preserves the wake time and allows a new line', async () => {
  const actions = [product('A'), product('A'), product('A'), wait(8), say('继续讲。')]
  const { sim, inputs, advance } = studio(i => actions[i] || wait(30))
  for (let i = 0; i < 30 && inputs.length < 4; i++) await advance(1)
  await advance(7)
  assert.equal(inputs.length, 4)
  assert.equal(sim.standby, false)
  await advance(1)
  assert.equal(inputs[4].time - inputs[3].time, 8)
  assert.equal(sim.current.letters.join(''), '继续讲。')
})

test('a rejected repeated search parks with an unresolved question until manual wake', async () => {
  const {sim,inputs,advance}=studio(()=>({name:'search',query:'蓝牙'}))
  sim.send('甲','看看手感')
  await advance(120)
  assert.ok(sim.standby)
  assert.equal(sim.queue.length,1)
  const count=inputs.length
  await advance(90)
  assert.equal(inputs.length,count)
  assert.ok(sim.resumeDecisions())
  assert.equal(sim.resumeDecisions(),false)
  await advance(1)
  assert.equal(inputs.length,count+1)
})

test('distinct personal notes are progress, even when the public receipts match', async () => {
  const {sim,advance}=studio(i => !i ? wait(1) : i < 6 ?
    {name:'update_viewer_memory',author:'甲',text:'进度'+i} : say('已更新。',[1]))
  sim.send('甲','想了解一下。')
  await advance(7)
  assert.equal(sim.viewerProfiles()[0].memory,'进度5')
  assert.equal(sim.standby,false)
})

test('fast simulation cannot accelerate browser decision or assistant requests', async () => {
  let now = 0, turns = 0, jobs = 0
  const sim = new AgentSimulation(undefined,false,'',
    async () => { turns++; return {summary:'读取',calls:[product('A')]} },
    async () => { jobs++; return {suggestions:[]} }, false, () => now)
  sim.start()
  sim.send('甲','连接方式')
  await Promise.resolve()
  sim.tick(6000)
  await Promise.resolve()
  sim.send('乙','配列大小')
  sim.tick(6000)
  assert.deepEqual([turns,jobs],[1,1])
  now=1000
  sim.tick(50)
  await Promise.resolve()
  assert.deepEqual([turns,jobs],[2,1])
  now=5000
  sim.tick(1000)
  assert.deepEqual([turns,jobs],[3,2])
})

test('stall guard also bounds speculative lookups without interrupting the live line', async () => {
  const {sim,inputs,advance}=studio(i => !i ? say('讲'.repeat(170)) : product('A'))
  await advance(25)
  assert.ok(inputs.length <= 6)
  assert.equal(sim.current.letters.length,170)
  assert.equal(sim.failed,false)
  await advance(20)
  assert.equal(sim.history[0].spoken.length,170)
  assert.equal(sim.standby,true)
  assert.ok(inputs.length <= 11)
})

test('rotating unique tool values have a finite no-speech ceiling and only one wake', async () => {
  const {sim,inputs,advance}=studio(i => ({name:'update_memory',text:'进度'+i}))
  await advance(90)
  assert.equal(inputs.length,16)
  assert.equal(sim.standby,true)
  sim.togglePause()
  assert.equal(sim.resumeDecisions(),false)
  sim.togglePause()
  assert.equal(sim.resumeDecisions(),true)
  await advance(1)
  assert.equal(inputs.length,17)
})
