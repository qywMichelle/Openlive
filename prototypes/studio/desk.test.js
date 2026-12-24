const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')
const { scenes } = require('./simulation.js')

function studio(withAssistant = false) {
  const turns = [], jobs = []
  function collect(list) {
    return (data, signal) => new Promise((resolve,reject) => list.push({ data, signal, resolve, reject }))
  }
  const sim = new AgentSimulation(scenes[0], false, '演示选购', collect(turns),
    withAssistant ? collect(jobs) : null)
  sim.start()
  return { sim, turns, jobs }
}
const say = (text, reply_to = []) => ({ name:'speak', text, reply_to })
const wait = n => ({ name:'yield_control', wake_after:n })
const suggestion = {query:'无线连接', ids:[1], hits:[]}
async function reply(turn, ...calls) {
  turn.resolve({summary:'观察', calls})
  await Promise.resolve()
}

test('local prefetch is immediate, attributed, and invisible to the model after retirement', async () => {
  const { sim, turns, jobs } = studio()
  await reply(turns[0], wait(5))
  sim.send('甲','出差带哪款蓝牙键盘？')
  sim.send('乙','出差带哪款蓝牙键盘？')
  assert.equal(sim.research.length, 1)
  assert.deepEqual(sim.research[0].ids, [1,2])
  assert.ok(sim.research[0].hits.some(h=>h.product==='D'))
  sim.tick(1000)
  assert.equal(jobs.length,0)
  assert.equal(turns[1].data.research.length,1)
  assert.ok(turns[1].data.ideas.length >= 8)
  assert.match(turns[1].data.catalog.D,/蓝牙/)
  await reply(turns[1], say('溪石可以切换两台设备。',[1,2]))
  sim.tick(3700)
  assert.equal(turns[2].data.pending,0)
  assert.deepEqual(turns[2].data.research,[])
  assert.ok(turns[2].data.viewers.every(v=>v.last_text===null))
  assert.equal(sim.viewerProfiles()[0].last_text, '出差带哪款蓝牙键盘？')
  assert.equal(sim.research.length,1)
})

test('no new input: stale IDs, replayed answers and nearly identical monologues do not air', async () => {
  const { sim, turns } = studio()
  sim.send('甲','蓝牙？')
  await reply(turns[0],wait(1))
  sim.tick(1000)
  const line = '这款薄键盘可以在电脑和平板之间切换，出差时少带一套设备。'
  await reply(turns[1],say(line,[1]),wait(1))
  sim.tick(8000)
  await reply(turns[2],say(line,[1]))
  assert.ok(!sim.failed && !sim.current)
  sim.tick(1600)
  await reply(turns[3],say('这款薄键盘可以在电脑和平板之间切换，出差时少带一套设备！'))
  assert.ok(!sim.current && !sim.failed)
  assert.equal(sim.history.length,1)
  sim.send('乙','再讲一遍？')
  sim.tick(1000)
  await reply(turns[4],say(line,[2]))
  assert.ok(sim.current)
})

test('assistant batches in the background and cannot address arbitrary IDs or dispatch an action', async () => {
  const { sim, turns, jobs } = studio(true)
  sim.send('甲','蓝牙')
  sim.send('乙','有线和无线有什么区别')
  sim.tick(300)
  assert.equal(jobs.length,1)
  assert.equal(jobs[0].data.messages.length,2)
  assert.deepEqual(Object.keys(jobs[0].data.messages[0]),['id','text'])
  sim.send('丙','后来的问题')
  jobs[0].resolve({suggestions:[{...suggestion, ids:[1,2,3], hits:[
    {title:'蓝牙',text:'模拟摘要',url:'https://zh.wikipedia.org/wiki/Bluetooth'},
    {title:'坏链接',text:'忽略',url:'https://example.org'}
  ]}], calls:[say('越权')]})
  await Promise.resolve()
  assert.equal(sim.current,null)
  await reply(turns[0],wait(3))
  sim.tick(1000)
  const source = turns[1].data.research.find(row=>row.source==='维基百科')
  assert.equal(source.hits.length,1)
  assert.deepEqual(source.ids,[1,2])
  assert.equal(jobs.length,1)
})

test('operator control discards stale assistant results, assistant failure leaves the host online', async () => {
  for (const mode of ['stop','takeover','togglePause','cut','fail']) {
    const { sim, jobs } = studio(true)
    sim.send('小林','想了解无线连接')
    sim.tick(500)
    const before=sim.research.length
    if (mode==='fail') jobs[0].reject(new Error('private'))
    else {
      if (mode==='cut') sim.finish('打断')
      else sim[mode]()
      assert.ok(jobs[0].signal.aborted)
      jobs[0].resolve({suggestions:[suggestion]})
    }
    await Promise.resolve()
    assert.equal(sim.research.length,before)
    assert.ok(!sim.failed)
    assert.doesNotMatch(sim.researchStatus,/private/)
  }
})

test('host can actively search without a question and gets results before speaking', async () => {
  const {sim, turns} = studio()
  await reply(turns[0],{name:'search',query:'配列与桌面空间'})
  sim.tick(1000)
  const data = turns[1].data.results[0].data
  assert.match(data.hits[0].url,/keychron/)
  assert.equal(sim.research[0].source,'主播检索')
  await reply(turns[1],{name:'search',query:'与商品无关的消息'})
  sim.tick(1000)
  assert.deepEqual(turns[2].data.results[0].data.hits,[])
})

test('answered messages cannot be revived by a late result, and silence never calls the assistant', async () => {
  const {sim,turns,jobs}=studio(true)
  await reply(turns[0],wait(10))
  sim.tick(4000)
  assert.equal(jobs.length,0)
  sim.send('甲','蓝牙')
  sim.tick(500)
  await reply(turns[1],say('已答',[1]))
  sim.tick(2000)
  jobs[0].resolve({suggestions:[suggestion]})
  await Promise.resolve()
  assert.equal(sim.research.length,1)
  assert.deepEqual(turns[2].data.research,[])
})

test('offline trial can recommend a new product without cycling when the room is quiet', () => {
  const sim = new AgentSimulation(scenes[0],false)
  sim.start()
  sim.send('甲','出差用，推荐哪款便携蓝牙键盘？')
  sim.tick(300000)
  assert.ok(sim.events.some(e=>e.text.includes('说完') && e.text.includes('溪石')))
  assert.equal(sim.queue.length,0)
  assert.equal(sim.current,null)
  const spoken = sim.covered.slice()
  sim.tick(300000)
  assert.deepEqual(sim.covered,spoken)
})

test('an unfinished reply cannot be queued again with different punctuation', async () => {
  const { sim, turns } = studio()
  sim.send('小林','蓝牙？')
  await reply(turns[0],wait(1))
  sim.tick(1000)
  const text='小林，刚才你说的这个情况，其实特别适合紧凑配列的机械键盘'
  await reply(turns[1],say(text+'。',[1]))
  sim.tick(1300)
  await reply(turns[2],say(text+'！'))
  assert.equal(sim.prepared,null)
  sim.tick(9000)
  assert.equal(sim.history.length,1)
  sim.send('甲','换轴？')
  await reply(turns[3],say('这条之前已经答过',[1]))
  assert.ok(!sim.failed)
  sim.tick(1000)
  assert.equal(turns[4].data.messages[0].text,'换轴？')
})

test('repeated comment during lookup shares the same remote evidence', async () => {
  const { sim, jobs } = studio(true)
  sim.send('小林','蓝牙？')
  sim.tick(300)
  sim.send('阿远','蓝牙？')
  jobs[0].resolve({suggestions:[suggestion]})
  await Promise.resolve()
  assert.deepEqual(sim.research.at(-1).ids,[1,2])
  assert.equal(jobs.length,1)
})

test('offline replies cover their matching plan step exactly once', () => {
  for(const [scene,q] of [[scenes[0],'蓝牙怎么连？'], [scenes[1],'水温多少合适？']]) {
    const sim = new AgentSimulation(scene,false)
    sim.start()
    sim.send('甲',q)
    sim.tick(160000)
    assert.equal(new Set(sim.covered).size,sim.covered.length)
    assert.deepEqual(sim.plan.slice().sort(),sim.done.slice().sort())
  }
})

test('offline recommendations use explicit item names and requirements', () => {
  for(const [q,match] of [['对比溪石和极光',/溪石.*极光/], ['预算300元推荐哪款便携键盘？',/溪石/]]) {
    const sim = new AgentSimulation(scenes[0],false)
    sim.start()
    sim.send('甲',q)
    sim.tick(11500)
    assert.match(sim.current.letters.join(''),match)
  }
})

test('distinct comparison requests retain independent IDs', () => {
  const sim = new AgentSimulation(scenes[0],false)
  sim.start()
  sim.send('甲','对比云雀和松林')
  sim.send('乙','对比溪石和极光')
  sim.tick(11000)
  assert.deepEqual(sim.current.reply_to,[1])
  while (sim.time<50000 && !sim.current?.reply_to.includes(2)) sim.tick(50)
  assert.deepEqual(sim.current.reply_to,[2])
  assert.match(sim.current.letters.join(''),/溪石.*极光/)
})

test('a direct address without message binding stays pending for correction, not silent retirement', async () => {
  const { sim, turns } = studio()
  sim.send('甲','蓝牙？')
  await reply(turns[0],wait(1))
  sim.tick(1000)
  await reply(turns[1],say('甲，支持蓝牙。'))
  assert.equal(sim.current,null)
  assert.equal(sim.queue.length,1)
  sim.tick(1500)
  assert.match(turns[2].data.results[0].detail,/reply_to/)
  await reply(turns[2],say('甲，支持蓝牙。',[1]))
  sim.tick(2800)
  assert.equal(sim.queue.length,0)
})

test('closed plan can park after consecutive waits, then a fresh message wakes it exactly once', async () => {
  const {sim,turns} = studio()
  await reply(turns[0],{name:'update_plan',steps:['总结']},{...say('到这里。'),step:'总结'})
  sim.tick(2500)
  await reply(turns[1],wait(2))
  sim.tick(2000)
  await reply(turns[2],wait(2))
  sim.tick(60000)
  assert.ok(sim.standby)
  assert.equal(turns.length,3)
  sim.send('小林','刚刚说的价格是多少？')
  sim.tick(500)
  assert.equal(turns.length,4)
  assert.ok(!sim.standby)
})

test('repeated search is not executed again in the absence of fresh input', async () => {
  const {sim,turns} = studio()
  const search={ name:'search', query:'三种连接怎么选' }
  await reply(turns[0],search)
  sim.tick(1000)
  await reply(turns[1],search)
  assert.equal(sim.research.length,1)
  assert.equal(sim.failed,false)
  assert.equal(sim.results[0].status,'已拒绝')
})

test('a quiet room stops retrying a model stuck on the same speech', async () => {
  const { sim, turns } = studio()
  const line = say('看看这款键盘。')
  await reply(turns[0], line)
  for (const delay of [3500, 1500, 20000]) {
    sim.tick(delay)
    await reply(turns.at(-1), line)
  }
  sim.tick(120000)
  assert.equal(turns.length, 4)
  assert.equal(sim.standby, true)
  sim.send('甲', '我想看别的。')
  sim.tick(500)
  assert.equal(turns.length, 5)
})

test('personal recommendations do not pad a single match with unrelated products', () => {
  for (const budget of [300, 100]) {
    const sim = new AgentSimulation(scenes[0],false)
    sim.start()
    sim.send('小林', '出差用，预算 ' + budget + ' 元，推荐哪款便携蓝牙键盘？')
    sim.tick(11500)
    const line = sim.current.letters.join('')
    assert.match(line, budget === 300 ? /溪石/ : /没有查到/)
    assert.doesNotMatch(line,/云雀|松林/)
  }
})
