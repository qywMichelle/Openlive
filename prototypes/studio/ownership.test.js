const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')

function room() {
  const sim = new AgentSimulation(undefined, false)
  sim.start()
  return sim
}

test('a completed manual reply consumes only the selected question and records the interaction', () => {
  const s = room()
  s.send('小林','云雀多少钱？')
  s.send('阿远','松林多少钱？')
  s.takeover()
  assert.ok(s.say('小林，云雀模拟价269元。', [1]))
  assert.equal(s.messageStatus(1), '人工回复中')
  assert.equal(s.markHandled(2), false)
  s.tick(12000)
  assert.deepEqual(s.queue.map(m=>m.id),[2])
  assert.equal(s.messageStatus(1),'人工已答')
  assert.equal(s.audience.get('小林').rows[0].via,'manual')
  assert.deepEqual(s.history.at(-1).reply_to, [1])
  s.release()
  s.tick(2000)
  assert.deepEqual(s.chat.filter(m=>m.role).map(m=>m.reply_to),[[2]])
  assert.equal(s.messageStatus(2),'小助手已答')
})

test('reject stale and duplicate targets, preserve free speech and interrupted questions', () => {
  const s = room()
  s.send('小林','我想看配列')
  assert.equal(s.markHandled(1),false)
  s.takeover()
  assert.ok(s.say('自由讲解'))
  for (const ids of [[1,1],[1,2],['1'],null]) assert.equal(s.say('无效',ids),false)
  assert.equal(s.current.letters.join(''),'自由讲解')
  s.tick(4000)
  assert.equal(s.messageStatus(1),'待答')
  assert.ok(s.say('接下来是配列讲解',[1]))
  s.tick(100)
  s.release()
  assert.equal(s.messageStatus(1),'待答')
  assert.equal(s.audience.get('小林').rows[0].completed,false)
  assert.deepEqual(s.observation('交还').messages[0].ids,[1])
})

test('resolved complaints during takeover never retrigger handoff', () => {
  const s = room()
  s.takeover()
  s.send('甲','我要投诉')
  s.togglePause()
  assert.equal(s.markHandled(1),false)
  s.togglePause()
  assert.equal(s.markHandled(1),true)
  assert.equal(s.markHandled(1),false)
  assert.equal(s.urgentMessages().length,0)
  s.release()
  s.tick(12000)
  assert.equal(s.manual,false)
  assert.equal(s.messageStatus(1),'人工已处理')
})

test('transferred questions can still be tracked, interrupted and explicitly resolved', () => {
  const s = room()
  s.send('甲','投诉')
  s.tick(11000)
  assert.equal(s.manual,true)
  assert.equal(s.messageStatus(1),'已转人工')
  assert.ok(s.say('我正在核实。',[1]))
  s.release()
  s.tick(2000)
  assert.ok(!s.manual)
  assert.equal(s.urgentMessages()[0].id,1)
  s.takeover()
  assert.ok(s.say('已核实，谢谢。',[1]))
  s.tick(3000)
  assert.equal(s.messageStatus(1),'人工已答')
  assert.equal(s.transferred.length,0)
  s.release()
  s.tick(2000)
  assert.ok(!s.manual)
})

test('urgent and oldest questions are visible alongside popular and fresh messages', () => {
  const s = room()
  for(let n=1;n<=30;n++) s.send('甲',n===15?'我要投诉':'请讲配列'+n)
  for(let n=0;n<4;n++) for(let k=0;k<3;k++) s.send('乙','热门'+k)
  s.send('丙','最新')
  assert.deepEqual(s.urgentMessages().map(m=>m.id),[15])
  assert.equal(s.manual,false)
  const msgs=s.observation('现场').messages
  assert.equal(msgs.length,10)
  for(const id of [1,15,31,32,33,43]) assert.ok(msgs.some(m=>m.ids.includes(id)),id)
  s.tick(11000)
  assert.ok(s.manual)
  assert.deepEqual(s.transferred.map(m=>m.id),[15])
})

test('discussion or negation of complaints does not force a transfer', () => {
  for(const text of ['这种键盘有人投诉过吗？','我不想投诉','讲讲投诉处理流程','我不是要投诉']) {
    const s=room()
    s.send('甲',text)
    s.tick(30000)
    assert.equal(s.manual,false,text)
    assert.deepEqual(s.urgentMessages(),[])
  }
})

test('distinguish requests for help from complaint statistics', () => {
  for(const text of ['投诉率是多少？','投诉多吗？','投诉渠道在哪里？']) {
    const s=room()
    s.send('甲',text)
    s.tick(15000)
    assert.equal(s.manual,false,text)
  }
  for(const text of ['可以帮我转人工吗？','能转人工吗？','帮我联系人工客服']) {
    const s=room()
    s.send('甲',text)
    assert.equal(s.urgentMessages().length,1,text)
  }
})
