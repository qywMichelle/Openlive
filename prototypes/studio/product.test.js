const { test } = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')
const { keyboardShow, scenes } = require('./simulation.js')

test('offline product show follows the four recorded lines in order', () => {
  const sim = new AgentSimulation(keyboardShow, false)
  sim.start()
  for (let i = 0; i < 800; i++) sim.tick(100)
  assert.deepEqual(sim.done, keyboardShow.chapters)
  assert.deepEqual(sim.history.map(turn => turn.spoken), keyboardShow.script)
  assert.match(sim.products.A, /云雀 75.*269/)
})

test('camera responds to spoken prefixes, manual control, pause, interruption and scene exit', async () => {
  const { cue } = await import('./product-cues.mjs')
  const shot = (text, phase = 'live', mode = 'auto') => cue('cloud75', phase, text, mode, 'space')
  assert.equal(shot('把这个键'), 'wide')
  assert.equal(shot('把这个键帽'), 'switch')
  assert.equal(shot('空格键，回到全景'), 'wide')
  assert.equal(shot('空格键'), 'space')
  assert.equal(shot('数字区'), 'top')
  assert.equal(shot('数字区', 'live', 'spin'), 'spin')
  assert.equal(shot('数字区', 'paused'), 'space')
  assert.equal(shot(''), 'wide')
  assert.equal(shot('数字区', 'ended', 'spin'), 'host')
  for (const scene of scenes) assert.equal(cue(scene.product, 'live', '空格键', 'wide'), 'host')
})

test('after an interruption only the spoken part of the same chapter is restored', async () => {
  const { cue, cameraSpeech } = await import('./product-cues.mjs')
  const sim = new AgentSimulation(keyboardShow, false)
  const automatic = () => cue(sim.scene.product, sim.phase, cameraSpeech(sim), 'auto', 'wide')
  sim.start()
  while (sim.time < 60000 && sim.subtitle !== '再按一下空格键。') sim.tick(50)
  assert.equal(automatic(), 'space')
  sim.finish('打断')
  assert.equal(automatic(), 'wide')
  while (sim.time < 62000 && !sim.current) sim.tick(50)
  assert.equal(sim.subtitle, '挑')
  assert.equal(automatic(), 'space')
})

test('other recommendations do not show the Cloud 75 price in auto mode', async () => {
  const { cue, cameraSpeech } = await import('./product-cues.mjs')
  const sim = new AgentSimulation(keyboardShow, false)
  sim.start()
  sim.send('阿远', '预算200，推荐一个键盘')
  while (sim.time < 60000 && !sim.subtitle.includes('白桦')) sim.tick(50)
  assert.match(sim.subtitle, /白桦/)
  assert.equal(cue('cloud75', 'live', cameraSpeech(sim), 'auto'), 'host')
  assert.equal(cue('cloud75', 'live', cameraSpeech(sim), 'top'), 'top')
})

test('ask about an ambiguous keyboard range before retrieving or recommending products', () => {
  const library = require('./library.js')
  for (const text of ['静音键盘100-200', '推荐键盘 100 ～ 200？','100到200']) {
    assert.equal(library.search(keyboardShow.title,text).some(hit=>hit.product),false)
    const sim = new AgentSimulation(keyboardShow,false)
    sim.start()
    sim.send('小林',text)
    while (!sim.current?.isReply && sim.time<30000) sim.tick(50)
    const answer = sim.current?.letters.join('')
    assert.match(answer,/预算.*？/)
    assert.doesNotMatch(answer,/云雀|白桦|模拟价/)
  }
  assert.equal(library.budget('预算100-200'),200)
  assert.equal(library.budget('两百六十九元'),269)
  for (const text of ['75-98配列','配列75-98','咖啡 15-20 克','水温90-95度','预算100-200','100-200元']) {
    assert.equal(library.ambiguousBudget(keyboardShow.title,text),false)
  }
  assert.equal(library.ambiguousBudget(scenes[1].title,'咖啡15-20'),false)
})
