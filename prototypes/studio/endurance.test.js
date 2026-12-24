const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')
const { scenes } = require('./simulation.js')

const act = (...calls) => ({ summary: '本地回放', calls })
const wait = seconds => ({ name: 'yield_control', wake_after: seconds })
const say = (text, ids = [], step = null) => ({ name: 'speak', text, reply_to: ids, step })

// Yield for each mock decision. Skip long quiet intervals only once the runtime parks.
async function until(sim, ready, seconds = 60) {
  for (let i = 0; i <= seconds; i++) {
    await Promise.resolve()
    if (ready()) return
    sim.tick(1000)
  }
  assert.fail('Expected transition did not occur by simulated time ' + sim.time)
}

for (const [index, scene] of scenes.entries()) {
  test(scene.title + ' — eight simulated hours of bursts, quiet intervals and handoffs', async () => {
    const rounds = 48, burst = 24
    const quote = index ? '晨雾多少钱？' : '云雀多少钱？'
    let calls = 0
    const spoken = new Set()
    const sim = new AgentSimulation(scene, false, '', async input => {
      calls++
      if (!input.plan.length) return act(
        { name: 'update_plan', steps: ['演示'] }, say('开场。', [], '演示'))
      const ids = input.messages.flatMap(m => m.ids)
      if (!ids.length) return act(wait(3))
      const chatter = input.messages.find(m => m.text === '哈哈')
      if (chatter) return act({ name: 'dismiss_messages', ids: chatter.ids })
      for (const id of ids) {
        if (spoken.has(id)) throw new Error('Retired ID returned to the host')
        spoken.add(id)
      }
      return act(say('演示第' + ids[0] + '组。', ids))
    })
    sim.start()
    await until(sim, () => sim.standby)
    for (let round = 1; round <= rounds; round++) {
      const first = sim.serial + 1
      sim.send('甲', quote)
      sim.send('乙', quote)
      sim.send('丙', '哈哈')
      for (let j = 0; j < burst; j++) sim.send(j % 2 ? '乙' : '甲', '请示范第' + j + '项')
      await until(sim, () => sim.standby)
      assert.equal(sim.failed, false)
      assert.equal(sim.queue.length, 0)
      assert.equal(sim.messageStatus(first + 2), '已略过')
      for (const id of [first, first + 1]) assert.equal(sim.messageStatus(id), '小助手已答')
      for (let id = first + 3; id <= sim.serial; id++) assert.equal(sim.messageStatus(id), '主播已答')
      if (round % 6 === 0) {
        sim.takeover()
        sim.send('甲', '我要投诉')
        sim.send('乙', '请帮我看一下')
        assert.ok(sim.markHandled(sim.serial - 1))
        assert.ok(sim.say('已收到。', [sim.serial]))
        const at = sim.time
        sim.togglePause()
        sim.tick(60000)
        assert.equal(sim.time, at)
        sim.togglePause()
        sim.tick(2500)
        assert.equal(sim.messageStatus(sim.serial), '人工已答')
        sim.release()
        await until(sim, () => sim.standby)
      }
      const quiet = round * 600000 - sim.time
      assert.ok(quiet > 0)
      const count = calls
      sim.tick(quiet)
      await Promise.resolve()
      assert.equal(calls, count)
      assert.equal(sim.history.length <= 4 && sim.covered.length <= 12, true)
      assert.ok(sim.research.length <= 16 && sim.audience.get('甲').rows.length <= 6)
    }
    assert.equal(sim.time, 8 * 3600000)
    assert.equal(spoken.size, rounds * burst)
    assert.equal(sim.helper.count, rounds)
    assert.equal(sim.serial, rounds * (burst + 3) + 16)
    assert.ok(calls < rounds * 12)
    sim.stop()
    const review = sim.review()
    assert.equal(review.total, sim.serial)
    assert.equal(review.elapsedMs, sim.time)
    assert.equal(review.answered, rounds * (burst + 2) + 8)
    assert.equal(review.dismissed, rounds)
    assert.equal(review.handled, 8)
    assert.equal(review.missRate, 0)
    assert.equal(review.pending, 0)
    assert.equal(review.duplicates, 0)
    assert.equal(review.requests, calls)
    assert.equal(review.helperPosts, rounds)
    assert.equal(review.errors, 0)
    assert.ok(review.firstReplyMs > 0)
    assert.ok(Object.values(review).every(v => v === null || Number.isFinite(v)))
  })
}

test('network failure and recovery retain the custom plan, history, memory and pending IDs', async () => {
  const plan = ['介绍', '按需比较']
  let count = 0, resumed
  const sim = new AgentSimulation(scenes[0], false, '', async input => {
    count++
    if (count === 1) return act(
      { name: 'update_plan', steps: plan },
      { name: 'update_memory', text: '稍后挑一款' },
      say('开场。', [], plan[0]))
    if (count === 2) return act(
      { name: 'update_viewer_memory', author: '小林', text: '看重手感' }, wait(5))
    if (count === 3) throw Object.assign(new Error('network down'), { code: 'network' })
    if (count === 4) {
      resumed = input
      return act(say('两款手感不同。', [1], plan[1]))
    }
    return act(wait(5))
  })
  sim.start()
  sim.send('小林', '这款手感如何？')
  await until(sim, () => sim.failed)
  assert.ok(sim.reconnect())
  await until(sim, () => resumed && !sim.reconnecting)
  assert.deepEqual(resumed.plan, plan)
  assert.ok(resumed.done.includes(plan[0]))
  assert.ok(resumed.history.some(h => h.spoken === '开场。'))
  assert.equal(resumed.memory, '稍后挑一款')
  assert.equal(resumed.viewers[0].memory, '看重手感')
  assert.deepEqual(resumed.messages[0].ids, [1])
  await until(sim, () => sim.queue.length === 0)
  assert.equal(sim.failed, false)
  assert.equal(sim.messageStatus(1), '主播已答')
  assert.equal(sim.review().recoveries, 1)
  assert.equal(sim.review().errors, 1)
  assert.equal(sim.review().duplicates, 0)
  assert.equal(sim.review().answered, 1)
})
