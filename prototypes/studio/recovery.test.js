const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')
const { scenes } = require('./simulation.js')
const act = (...calls) => ({ summary: '模拟决策', calls })
const wait = { name: 'yield_control', wake_after: 1 }
const plan = { name: 'update_plan', steps: ['手感', '报价'] }
const say = text => ({ name: 'speak', text })

async function advance(sim, ready, limit = 600) {
  for (let i=0; i<limit; i++) {
    await Promise.resolve()
    if (ready()) return
    sim.tick(100)
  }
  assert.fail('condition not met at ' + sim.time)
}

test('failure after a free-form welcome does not replay the opening', async () => {
  let calls = 0
  const sim = new AgentSimulation(undefined, false, '', async () => {
    if (!calls++) return act(plan, say('大家好！'))
    throw Object.assign(Error('private-provider-error'), { code: 'timeout' })
  })
  sim.start()
  await advance(sim, () => sim.failed)
  assert.equal(sim.current, null)
  assert.ok(!sim.plan.includes(sim.scene.chapters[0]))
  assert.equal(sim.failureReason, '模型响应超时')
  assert.equal(sim.review().errors, 1)
})

test('a retry that tries to dismiss a complaint stays offline and leaves the message pending', async () => {
  let calls = 0
  const sim = new AgentSimulation(undefined, false, '', async () => {
    if (++calls === 1) return act(plan, wait)
    if (calls === 2) throw Error()
    return act({ name: 'dismiss_messages', ids: [1] })
  })
  sim.start()
  sim.send('观众','我要投诉')
  await advance(sim, () => sim.failed)
  assert.ok(sim.reconnect())
  assert.ok(!sim.reconnect())
  await advance(sim, () => !sim.reconnecting)
  assert.ok(sim.failed)
  assert.equal(sim.urgentMessages()[0].id,1)
  assert.equal(sim.review().pending,1)
  assert.equal(sim.review().recoveries,0)
  assert.equal(sim.review().missRate,100)
})

test('pure waits stop polling even when the plan is incomplete and new chat wakes the host', async () => {
  let calls = 0
  const sim = new AgentSimulation(undefined,false,'',async () => ++calls === 1 ? act(plan, wait) : act(wait))
  sim.start()
  await advance(sim, () => sim.standby)
  assert.equal(calls,4)
  sim.send('小林','手感呢？')
  await advance(sim, () => calls > 4)
  assert.ok(!sim.standby)
})

test('cancelled reconnect ignores late speech and preserves end-of-session review', async () => {
  let finish, signal
  const sim = new AgentSimulation(undefined,false,'',async (input, s) => {
    if (!input.plan.length) throw Error()
    signal=s
    return new Promise(resolve => { finish=resolve })
  })
  sim.start()
  await advance(sim, () => sim.failed)
  assert.ok(sim.reconnect())
  await advance(sim, () => !!finish)
  sim.send('观众','有数字区吗')
  sim.stop()
  assert.ok(signal.aborted)
  finish(act(say('过期发言')))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(sim.current,null)
  assert.equal(sim.review().cancelled,1)
  assert.equal(sim.review().firstReplyMs,null)
  assert.equal(sim.review().pending,1)
  assert.equal(sim.review().recoveries,0)
})

for (const [scene,goal,topic] of [[0,'出差便携','便携键盘试用清单'],[0,'游戏','游戏键盘的触发行程'],
    [1,'解决苦涩','苦涩时先改一个变量'],[1,'练习粉水比','粉水比换算']]) {
  test('offline host chooses one relevant demonstration for ' + goal, () => {
    const sim = new AgentSimulation(scenes[scene],false,goal)
    sim.start()
    assert.ok(sim.plan.includes(topic))
    sim.tick(150000)
    assert.equal(sim.done.filter(t => t === topic).length,1)
  })
}

test('pause holds a valid retry until resume and an interrupted reply still counts as pending', async () => {
  let resolveRetry
  const sim = new AgentSimulation(undefined, false, '', input => {
    if (!input.plan.length) throw Object.assign(Error(), { code: 'limited' })
    return new Promise(resolve => { resolveRetry = resolve })
  })
  sim.start()
  await advance(sim, () => sim.failed)
  assert.equal(sim.failureReason, '模型服务限流')
  sim.send('观众', '办公用哪款？')
  assert.ok(sim.reconnect())
  await advance(sim, () => !!resolveRetry)
  sim.togglePause()
  resolveRetry(act({ ...say('这款更适合办公室。'), reply_to: [1] }))
  await Promise.resolve()
  assert.ok(sim.failed)
  assert.equal(sim.review().recoveries, 0)
  sim.togglePause()
  assert.equal(sim.review().recoveries, 1)
  assert.equal(sim.review().answered, 0)
  sim.takeover()
  assert.equal(sim.review().pending, 1)
  assert.ok(sim.say('先试试静音轴。', [1]))
  sim.tick(10000)
  assert.equal(sim.review().answered, 1)
  assert.equal(sim.review().duplicates, 0)
  assert.equal(sim.review().missRate, 0)
})
