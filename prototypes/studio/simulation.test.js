const test = require('node:test')
const assert = require('node:assert/strict')
const { Simulation, scenes } = require('./simulation.js')

function run(sim, ms) {
  for (let i = 0; i < ms; i += 50) sim.tick(50)
}

test('lobby previews never enter the reply queue and timed chat fires only once', () => {
  const sim = new Simulation()
  sim.tick(6000)
  assert.equal(sim.time, 0)
  assert.equal(sim.chat.length, 3)
  assert.equal(sim.queue.length, 0)
  sim.start()
  run(sim, 5450)
  assert.equal(sim.chat.length, 3)
  run(sim, 100)
  assert.equal(sim.chat.length, 4)
  assert.equal(sim.queue.length, 1)
  run(sim, 90000)
  assert.equal(sim.chat.length, 6)
  assert.equal(sim.current, null)
  assert.equal(sim.next, 4)
})

test('paused time freezes both captions and scheduled chat', () => {
  const sim = new Simulation()
  sim.start()
  run(sim, 5000)
  const before = sim.subtitle
  sim.togglePause()
  run(sim, 20000)
  assert.equal(sim.subtitle, before)
  assert.equal(sim.time, 5000)
  assert.equal(sim.send('小林', '你好'), false)
  sim.togglePause()
  sim.tick(500)
  assert.ok(sim.subtitle.startsWith(before))
  assert.equal(sim.chat.length, 4)
})

test('cut records only spoken text, answers in order and resumes at the next chapter', () => {
  const sim = new Simulation(scenes[0], false)
  sim.start()
  sim.tick(500)
  const spoken = sim.subtitle
  sim.send('一', '轴体')
  sim.send('二', '预算')
  sim.finish('打断')
  assert.equal(sim.subtitle, '')
  assert.ok(sim.events.at(-1).text.endsWith(spoken))
  run(sim, 700)
  assert.equal(sim.current.label, '回复 一')
  assert.match(sim.current.letters.join(''), /红轴/)
  sim.finish('打断')
  run(sim, 700)
  assert.equal(sim.current.label, '回复 二')
  run(sim, 10000)
  assert.equal(sim.current.label, sim.scene.chapters[1])
})

test('stop from paused drops pending replies and fresh sessions are isolated', () => {
  const sim = new Simulation()
  sim.start()
  sim.send('小林', '你好')
  sim.togglePause()
  sim.stop()
  const prior = JSON.stringify(sim)
  run(sim, 30000)
  sim.start()
  assert.equal(sim.send('小林', '你好'), false)
  assert.equal(JSON.stringify(sim), prior)
  assert.equal(sim.queue.length, 0)
  assert.equal(sim.current, null)
  assert.equal(new Simulation().events.length, 0)
})

test('manual-only chat is still available after the last chapter', () => {
  const sim = new Simulation(scenes[1], false)
  assert.equal(sim.send('小林', '你好'), false)
  sim.start()
  run(sim, 70000)
  assert.equal(sim.current, null)
  assert.equal(sim.chat.length, 0)
  assert.equal(sim.send('小林', '  '), false)
  assert.equal(sim.send('  ', '你好'), false)
  assert.ok(sim.send('小林', '粉水比例？'))
  sim.tick(100)
  assert.match(sim.current.letters.join(''), /十五份水/)
})

test('captions preserve Unicode characters and complete logs preserve the actual words', () => {
  const sim = new Simulation()
  sim.start()
  sim.send('🐈', '🌿')
  sim.finish('打断')
  sim.tick(650)
  assert.equal(sim.subtitle, '🐈')
  const reply = sim.current.letters.join('')
  sim.tick(10000)
  assert.ok(sim.events.some(event => event.text.endsWith(reply)))
})

test('uneven frames and accelerated clock produce the same automatic event timeline', () => {
  for (const scene of scenes) {
    function timeline(step) {
      const sim = new Simulation(scene)
      sim.start()
      for (let t = 0; t < 100000; t += step) sim.tick(Math.min(step, 100000 - t))
      return sim.events
    }
    assert.deepEqual(timeline(80), timeline(320))
    assert.deepEqual(timeline(318), timeline(320))
  }
})

function manualBrain() {
  const calls = []
  const generate = (data, signal) => new Promise((resolve, reject) => {
    calls.push({ data, signal, resolve, reject })
  })
  const sim = new Simulation(scenes[0], false, generate)
  sim.start()
  return { sim, calls }
}

test('generation is serialized and receives the latest question and only spoken context', async () => {
  const { sim, calls } = manualBrain()
  sim.send('小林', '键盘能带上飞机吗？')
  sim.tick(20000)
  assert.equal(calls.length, 1)
  assert.equal(sim.subtitle, '')
  calls[0].resolve('甲乙丙丁')
  await Promise.resolve()
  sim.tick(200)
  sim.finish('打断')
  sim.tick(700)
  assert.equal(calls[1].data.question.text, '键盘能带上飞机吗？')
  assert.deepEqual(calls[1].data.history, [{ question: null, spoken: '甲乙' }])
  calls[1].resolve('可以先确认行李尺寸。')
  await Promise.resolve()
  assert.equal(sim.subtitle, '可')
})

test('cut and end discard delayed responses, even if transport ignores abort', async () => {
  const { sim, calls } = manualBrain()
  sim.finish('打断')
  assert.equal(calls[0].signal.aborted, true)
  sim.tick(700)
  calls[0].resolve('过期回答')
  await Promise.resolve()
  assert.equal(sim.subtitle, '')
  assert.equal(sim.current.pending, true)
  sim.stop()
  assert.equal(calls[1].signal.aborted, true)
  calls[1].reject(new Error('late failure'))
  await Promise.resolve()
  assert.equal(sim.current, null)
  assert.equal(sim.failed, false)
})

test('result arriving on pause stays hidden until resume', async () => {
  const { sim, calls } = manualBrain()
  sim.togglePause()
  calls[0].resolve('暂停的内容')
  await Promise.resolve()
  assert.equal(sim.subtitle, '')
  sim.togglePause()
  assert.equal(sim.subtitle, '暂')
  sim.tick(400)
  sim.togglePause()
  sim.togglePause()
  assert.equal(sim.subtitle, '暂停的')
  assert.equal(sim.events.filter(e => e.text.startsWith('开始发言')).length, 1)
})

test('one failure visibly switches this session to local rules', async () => {
  const { sim, calls } = manualBrain()
  calls[0].reject(new Error('private data'))
  await Promise.resolve()
  assert.ok(sim.failed)
  assert.ok(sim.subtitle)
  assert.ok(!JSON.stringify(sim.events).includes('private data'))
  sim.tick(15000)
  assert.equal(calls.length, 1)
})
