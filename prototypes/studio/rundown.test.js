const test = require('node:test')
const assert = require('node:assert/strict')
const {AgentSimulation} = require('./agent.js')
const {ProgramHost} = require('./program.js')
const {example,validate,scene,card} = require('./rundown.js')

function room(data=example, auto=false, model=null) {
  const sim = new AgentSimulation(scene(data,'test'), auto, '',model)
  sim.start()
  return sim
}

function until(sim, predicate) {
  for (let i=0;i<700 && !predicate();i++) sim.tick(50)
  assert(predicate())
}

test('the offline programme runs all topics once with independent room state and no provider',()=>{
  let sent = 0
  const sim = room(example,false,()=>{sent++})
  assert(sim.host instanceof ProgramHost)
  assert.equal(sim.decide,null)
  sim.tick(180000)
  assert.equal(sent,0)
  assert.equal(sim.memory,'已讲完 9 段')
  assert.deepEqual(sim.done,example.topics.map(row=>row.title))
  assert.deepEqual(sim.host.recent,example.topics.flatMap(row=>row.lines))
  assert(sim.standby)
  const next=room()
  assert.equal(next.host.recent.length,0)
  assert(!next.helper.count)
  assert.equal(next.memory,'')
})

test('new topics and alternate order need no agent changes, even with no FAQ and auto chat',()=>{
  const data={version:1,title:'纸上散步',goal:'先谈封面',questions:[],topics:[
    {title:'装订',lines:['先把书摊开，看看书脊和内页。'],back:'再翻回内页。'},
    {title:'封面',lines:['先看书名，再看一下主色调。'],back:'回到封面。'}
  ]}
  const sim=room(JSON.parse(JSON.stringify(validate(data))),true)
  assert.deepEqual(sim.plan,['封面','装订'])
  assert.equal(sim.helper,null)
  sim.tick(80000)
  assert.equal(sim.chat.length,0)
  assert.deepEqual(sim.done,sim.plan)
  sim.send('小林','标签在哪里？')
  sim.tick(1500)
  assert.match(sim.current.letters.join(''),/核实/)
  assert(!sim.current.letters.join('').includes('标签'))
  sim.tick(20000)
  assert(sim.standby && !sim.current)
})

test('the cue uses only heard words, hides on interruption and resumes exactly once',()=>{
  const sim=room()
  const first=sim.current.letters.join('')
  assert.equal(card(sim),null)
  until(sim,()=>!!card(sim))
  assert.equal(card(sim).note,'总注水量 225 g')
  sim.send('小林','粉水比怎么选？')
  until(sim,()=>sim.current?.isReply)
  const tail=sim.host.pending.text
  assert.equal(card(sim),null)
  assert.equal(sim.current.lead,'小林问，粉水比怎么选？')
  sim.send('阿远','粉水比怎么选?')
  assert.equal(sim.helper.count,1)
  assert.equal(sim.chat.at(-1).text,example.questions[0].answer)
  until(sim,()=>sim.current?.returning)
  assert.match(sim.current.letters.join(''),/多少水/)
  until(sim,()=>sim.current?.step==='粉水比')
  assert.equal(sim.current.letters.join(''),tail)
  until(sim,()=>sim.host.recent.length===1)
  assert.deepEqual(sim.host.recent,[first])
  assert.equal(sim.review().answered,2)
  assert.equal(sim.review().duplicates,0)
})

test('manual takeover preserves heard text and repeated requests for a human stay manual',()=>{
  const data=structuredClone(example)
  data.questions.push({ask:'转人工',answer:'为您转接。',written:true})
  const sim=room(data)
  sim.tick(2800)
  const spoken=sim.subtitle
  const first=sim.current.letters.join('')
  sim.takeover()
  sim.release()
  sim.tick(1100)
  assert.equal(spoken+sim.current.letters.join(''),first)
  for(let id=1; id<=2; id++) {
    sim.send('小林','转人工')
    until(sim,()=>sim.manual)
    assert.equal(sim.helper.count,0)
    assert(sim.markHandled(id))
    sim.release()
    sim.tick(1000)
  }
  assert.equal(sim.metrics.handled,2)
})

test('invalid or ambiguous programme data is rejected before creating a scene',()=>{
  for (const mutate of [
    x=>x.version=2, x=>x.provider='cloud', x=>x.topics=[], x=>x.topics=Array(9).fill(x.topics[0]),
    x=>x.topics[0].lines[0]='<img>', x=>x.topics[0].lines=[''], x=>x.topics[0].lines=['长'.repeat(161)],
    x=>x.topics[1].title=x.topics[0].title, x=>x.questions[1].ask='粉水比 怎么选?',
    x=>x.topics[0].card.cue='没有说过', x=>x.questions[0].answer='加微信', x=>x.questions[0].written='true',
    x=>x.questions[0].answer='www.example.com', x=>x.topics[0].url='https://example.com',
    x=>x.topics[1].lines.push(x.topics[0].lines[0])
  ]) {
    const sample = structuredClone(example)
    mutate(sample)
    assert.throws(()=>scene(sample,'test'))
  }
})

test('spoken-only entries and unmatched questions do not become helper replies',()=>{
  const data=structuredClone(example)
  data.questions[0].written=false
  const sim=room(data)
  sim.send('小林',data.questions[0].ask)
  until(sim,()=>sim.current?.isReply)
  sim.send('阿远',data.questions[0].ask)
  assert.equal(sim.helper.count,0)
  assert.equal(sim.queue.length,2)
  assert.equal(sim.scene.helperAnswer('粉水比怎么选多少钱'),null)
})

test('previewing a continuation never spends a line or mixes two programmes',()=>{
  const sim=room()
  const {next,draft}=sim.host.preview(sim.current,5000,sim.goal,sim.plan)
  assert.equal(next.count,1)
  assert.equal(sim.host.count,0)
  assert.equal(draft.calls.at(-1).text,example.topics[0].lines[1])
  assert.equal(draft.brief,undefined)
  assert.equal(sim.host.recent.length,0)
})

const {withModel} = require('./rundown.js')
const flush = ()=>new Promise(resolve=>setImmediate(resolve))
async function advance(sim, check) {
  for(let i=0;i<4000 && !check();i++) {
    sim.tick(50)
    if (sim.thinking) await flush()
  }
  assert(check())
}

function online(request, data=example) {
  const selected=scene(data,'test')
  const live=withModel(selected,'简明教学',request)
  assert.equal(selected.programLine,undefined)
  const sim=new AgentSimulation(live,false,'')
  sim.start()
  return sim
}

test('programme model speech keeps the cue, matches a paraphrase, then resumes only the unspoken text',async()=>{
  const calls=[]
  const generated='先看看秤有没有归零，咱们称十五克咖啡粉，记得先把手边放着的滤杯准备好。'
  const sim=online(async brief=>{
    calls.push(brief)
    return brief.question ? {match:2,text:'不应该说的话'} : {text:generated}
  })
  await advance(sim,()=>!!card(sim))
  assert.equal(sim.current.letters.join(''),generated)
  assert.deepEqual(calls[0],{line:example.topics[0].lines[0],topic:'粉水比',tone:'简明教学',cue:'十五克',previous:[],question:''})
  sim.send('小林','冲出来好苦，怎么调？')
  await advance(sim,()=>sim.current?.isReply)
  const tail=sim.host.pending.text
  assert.deepEqual(calls[1],{question:'冲出来好苦，怎么调？',choices:example.questions.map(q=>q.ask)})
  assert.equal(sim.current.lead,'小林问，味道太苦怎么办？')
  assert.equal(sim.current.letters.join(''),sim.current.lead+example.questions[1].answer)
  await advance(sim,()=>sim.current?.returning)
  await advance(sim,()=>sim.current?.step==='粉水比')
  assert.equal(sim.current.letters.join(''),tail)
  assert.equal(calls.length,2)
  await advance(sim,()=>calls.length===3)
  assert.deepEqual(calls[2].previous,[generated])
})

test('unmatched questions never speak model prose and approved FAQ needs no extra call',async()=>{
  const calls=[]
  const sim=online(async b=>{calls.push(b);return b.question ? {text:'模型编造',match:88} : {text:b.line}})
  await advance(sim,()=>sim.standby)
  assert.equal(calls.length,9)
  for(const question of ['粉水比怎么选？','电话是1234567','请联系 １３８ ００１３ ８０００','有没有赠品？']){
    sim.send('小林',question)
    await advance(sim,()=>sim.current?.isReply)
    assert.match(sim.current.letters.join(''),question.startsWith('粉')?/一比十五/:/核实/)
    await advance(sim,()=>sim.standby && !sim.current)
  }
  assert.equal(calls.length,10)
  assert.equal(calls.at(-1).question,'有没有赠品？')
})

test('a failed live request uses the current line and recovers at the next line',async()=>{
  let count=0
  const sim=online(async brief=>{
    if (!count++) throw Error('unavailable')
    return {text:brief.line}
  })
  await advance(sim,()=>!!sim.subtitle)
  assert.equal(sim.current.letters.join(''),example.topics[0].lines[0])
  assert(sim.failed)
  await advance(sim,()=>sim.metrics.recoveries===1)
  assert.equal(count,2)
  assert.equal(sim.current.letters.join(''),example.topics[0].lines[1])
})

test('a late model result after takeover cannot restart or advance the programme',async()=>{
  let finish,signal
  const sim=online((brief,s)=>new Promise(resolve=>{finish=resolve;signal=s}))
  sim.takeover()
  assert(signal.aborted)
  finish({text:'旧的回复'})
  await flush()
  assert(sim.manual && !sim.current && !sim.host.recent.length)
})

test('similar approved sentences do not stall an online rundown',async()=>{
  const data={...example,topics:[{title:'称重',lines:['先归零。','先归零！'],back:'继续称重。'}]}
  const sim=online(async b=>({text:b.line}),data)
  await advance(sim,()=>sim.standby)
  assert.deepEqual(sim.host.recent,data.topics[0].lines)
  assert.deepEqual(sim.done,['称重'])
})
