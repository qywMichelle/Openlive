import test from 'node:test'
import assert from 'node:assert/strict'
import { AgentSimulation } from '../studio/agent.js'
import { cabinHost, hostShot } from './host.mjs'
import { snowScene } from './scene.mjs'

function finishReturn(sim, topic) {
  assert(sim.current?.returning)
  assert.match(sim.current.letters.join(''),topic)
  const answered=sim.metrics.answered
  const memory=sim.memory
  sim.tick(Math.ceil(sim.speechRemaining/50)*50)
  assert.equal(sim.metrics.answered,answered)
  assert.equal(sim.memory,memory)
  sim.tick(200)
}

function room(model,goal) {
  const sim = new AgentSimulation(cabinHost(snowScene([])),false,goal,model)
  sim.start()
  return sim
}

test('ten minutes, six topics, completed beats only, then wait for questions', () => {
  const sim = room()
  sim.tick(580000)
  assert.equal(sim.standby,false)
  sim.tick(20000)
  assert.equal(sim.done.length,6)
  assert.equal(new Set(sim.host.recent).size,48)
  assert.equal(sim.standby,true)
  sim.send('访客','流苏在哪？')
  sim.tick(1000)
  assert.equal(sim.current.isReply,true)
  sim.tick(12000)
  assert.equal(sim.metrics.answered,1)
  assert.equal(sim.standby,true)
})

test('interruptions and handovers preserve the beat, answers adjust the next topic', () => {
  const sim = room(null,'先讲围法再讲配色')
  assert.equal(sim.current.step,'围法比较')
  sim.tick(4000)
  sim.send('访客','流苏在哪里？')
  sim.finish('打断')
  sim.tick(1000)
  assert(sim.current.isReply)
  sim.takeover()
  assert(sim.say('我来接手一下。'))
  sim.tick(4000)
  assert.equal(sim.host.recent.length,0)
  assert.equal(sim.queue.length,1)
  sim.release()
  sim.tick(7000)
  finishReturn(sim,/围法/)
  assert.equal(sim.host.order[1].title,'流苏与下摆')
  assert.equal(sim.current.step,'围法比较')
  assert.equal(sim.metrics.answered,1)
  assert.equal(sim.host.recent.length,0)
  assert.match(sim.current.letters.join(''),/三维示意/)
  assert.doesNotMatch(sim.current.letters.join(''),/大家好/)
})

test('only brief text, original speech, stale replies ignored and no calls for price or transfer', async () => {
  const requests = []
  const sim = room((data,signal)=>new Promise(resolve=>requests.push({data,signal,resolve})))
  assert.deepEqual(Object.keys(requests[0].data).sort(),['detail','focus','goal','previous','question','resume'])
  sim.takeover()
  requests[0].resolve({text:'这条不应播放。'})
  await Promise.resolve()
  assert(requests[0].signal.aborted)
  assert(!sim.current)
  sim.send('访客','价格是多少？')
  sim.release()
  sim.tick(1000)
  assert.match(sim.current.letters.join(''),/售价/)
  assert.equal(requests.length,1)
  sim.tick(6000)
  assert.equal(requests.length,1)
  finishReturn(sim,/配色/)
  assert(requests[1].data.resume)
  requests[1].resolve({text:'把驼色铺开，让大家看清红线。'})
  await Promise.resolve()
  assert.match(sim.current.letters.join(''),/铺开/)
  sim.send('访客','请转人工')
  sim.tick(6000)
  assert.equal(sim.manual,true)
  assert.equal(sim.transferred.length,1)
  assert.equal(requests.length,2)
})

test('network failure keeps the current detail, manual retry recovers',async () => {
  let n = 0
  const sim = room(async data=>{
    if (!n++) throw new Error('unavailable')
    return {text:'我建议把围巾的深色一面翻出来看看。'}
  })
  await Promise.resolve()
  assert(sim.failed)
  assert.match(sim.current.letters.join(''),/面积最大的颜色/)
  assert(sim.reconnect())
  sim.tick(18000)
  await Promise.resolve()
  assert(!sim.failed)
  assert.equal(sim.metrics.recoveries,1)
  assert.equal(sim.host.recent.length,1)
})

test('shots follow what was spoken and respect an idle stage',()=>{
  assert.equal(hostShot(null,'流苏'),'wear')
  assert.equal(hostShot({},'看看下摆'),'source')
  assert.equal(hostShot({},'看原图上的标签'),'label')
  assert.equal(hostShot({},'看围法'),'model')
})

test('late spontaneous speech expires at ten minutes, preserving queued audience input',async () => {
  let resolve
  const sim = room(()=>new Promise(done=>{resolve=done}))
  sim.takeover()
  sim.tick(599000)
  sim.release()
  sim.tick(1000)
  sim.send('访客','标签在哪里？')
  sim.togglePause()
  resolve({text:'这条迟到的内容不应该播放。'})
  await Promise.resolve()
  sim.togglePause()
  assert(!sim.current)
  sim.tick(1000)
  assert(sim.current.isReply)
  assert.match(sim.current.letters.join(''),/标签/)
  sim.tick(10000)
  assert(sim.standby)
})

test('new chat cancels an unspoken model turn and ignores late responses',async () => {
  const calls = []
  const sim = room((data,signal)=>new Promise(resolve=>calls.push({data,signal,resolve})))
  sim.send('访客','围巾怎么搭？')
  assert(calls[0].signal.aborted)
  calls[0].resolve({text:'过期内容不应出声。'})
  await Promise.resolve()
  sim.tick(1050)
  assert.equal(calls[1].data.question,'围巾怎么搭？')
  sim.send('访客','红色在哪里？')
  assert(!calls[1].signal.aborted)
  calls[1].resolve({text:'先配深色大衣试试看。'})
  await Promise.resolve()
  assert(sim.current.isReply)
  assert.equal(sim.metrics.cancelled,1)
})

test('a spoken prefix survives a natural break, and new chat cannot cut the answer',()=>{
  const sim = new AgentSimulation(cabinHost(snowScene([])),false)
  const tracks = []
  sim.voice = {
    play(text){
      const t = {text,visible:0,played:0,progress(){return this},
        yieldAtBoundary(){this.interrupted=true}, stop(){this.stopped=true}}
      tracks.push(t)
      return t
    }
  }
  sim.start()
  const first = tracks[0]
  first.played = first.visible = first.text.indexOf('。')+1
  sim.tick(1100)
  sim.send('小张','怎么搭？')
  sim.tick(250)
  const answer = tracks[1]
  assert(first.stopped)
  assert.equal(sim.history[0].spoken, first.text.slice(0,first.played))
  sim.send('小李','颜色呢？')
  assert(!answer.interrupted)
  answer.done=true
  sim.tick(1100)
  assert(sim.current.isReply)
  tracks[2].done=true
  sim.tick(1200)
  assert(sim.current.returning)
  assert.match(tracks[3].text,/弹幕.*配色/)
  tracks[3].done=true
  sim.tick(250)
  assert.equal(tracks[4].text,first.text.slice(first.played))
  assert.equal(sim.host.recent.length,0)
  tracks[4].done=true
  sim.tick(50)
  assert.deepEqual(sim.host.recent,[first.text])
  assert.equal(sim.host.pending,null)
  assert.equal(sim.metrics.answered,2)
})

test('an interrupted C4 opening is neither a completed beat nor repeated once done',()=>{
  const sim = new AgentSimulation(cabinHost(snowScene([])),false)
  sim.host.intro='欢迎来到雪屋。'
  sim.start()
  assert.equal(sim.current.step,'雪屋开场')
  sim.finish('自然插话')
  sim.tick(1000)
  assert(!sim.host.introDone)
  sim.tick(3500)
  assert(sim.host.introDone)
  assert.deepEqual(sim.done,['雪屋开场'])
  assert.equal(sim.current.step,'配色观察')
})

test('manual takeover advances the saved phrase by the additional confirmed prefix',()=>{
  const sim = room()
  const turn = {step:'配色观察',letters:[...'先看格纹，再找红线，最后看流苏。']}
  sim.host.defer(turn,'先看格纹，')
  sim.current.letters=[...sim.host.pending.text]
  sim.tick(700)
  sim.takeover()
  assert.equal(sim.host.pending.text,'最后看流苏。')
  assert.equal(sim.host.pending.original,turn.letters.join(''))
})

test('a caption at its final punctuation finishes before a waiting question',()=>{
  const sim=room()
  sim.current.letters=[...'看看格纹。']
  sim.tick(750)
  sim.send('访客','流苏呢？')
  sim.tick(1500)
  assert.equal(sim.host.recent.length,1)
  assert.equal(sim.host.pending,null)
  assert(sim.current.isReply)
})

test('an opening fallback delegates a pending interruption and resumes only remaining words',async()=>{
  const {RecordedTrack}=await import('./takes.mjs')
  const video={play:async()=>{},pause(){},remove(){},currentTime:0,duration:5,error:true}
  const fallback={cuts:0,yieldAtBoundary(){this.cuts++},progress(){return {visible:0,played:0}}}
  const track=new RecordedTrack(video,8,()=>fallback)
  track.cues=[[0,2000,'看格纹。'],[2100,4800,'看流苏。']]
  track.yieldAtBoundary()
  track.progress()
  assert.equal(fallback.cuts,1)
  track.yieldAtBoundary()
  assert.equal(fallback.cuts,2)
  const sim=room()
  sim.host.defer({track,step:'雪屋开场',letters:[...'看格纹。看流苏。']},'看格纹。')
  assert.equal(sim.host.intro,'看流苏。')
})

test('same model reply after a question uses new local facts without retries or parking', async()=>{
  const line = '看这条围巾搭配这件大衣的效果。'
  const sim = room(async()=>({text:line}))
  sim.send('访客','这条围巾搭大衣？')
  for(let n=0;n<80;n++) {
    sim.tick(500)
    await Promise.resolve()
  }
  assert.equal(sim.metrics.answered,1)
  assert(!sim.host.recent.includes(line))
  assert(sim.host.recent.length >= 2)
  assert(!sim.failed && !sim.standby)
  assert.equal(sim.metrics.errors,0)
})

test('feature memory ignores unplayed suffixes and starts empty for a fresh room',()=>{
  const sim=room()
  sim.current.letters=[...'先看流苏，再找小标签和红线。']
  sim.tick(710)
  sim.takeover()
  assert.deepEqual(sim.host.points.cooling(0),['流苏'])
  assert.equal(sim.host.points.used.size,0)
  assert.match(sim.memory,/流苏/)
  assert.doesNotMatch(sim.memory,/红线|标签/)
  const fresh=room()
  assert.equal(fresh.host.points.last.size,0)
  assert(!fresh.memory)
})

test('model variations on a recent accent yield to a different angle, except direct answers', async()=>{
  const requests=[]
  const sim=room(async data=>{
    requests.push(data)
    return {text:data.question ? '这根红线就在格子交叉处。' :
      requests.length===1 ? '深灰外套上露出细红线很醒目。' : '把红色的细条纹翻出来，给深色衣服提亮。'}
  })
  await Promise.resolve()
  sim.tick(13000)
  await Promise.resolve()
  assert.match(requests[1].detail,/刚讲过.*红线/)
  assert.equal(requests[1].previous.length,1)
  assert(!sim.current.letters.join('').includes('红色'))
  assert.equal(sim.host.alternatives,1)
  sim.send('访客','红线在哪里？')
  sim.finish('打断')
  sim.tick(1100)
  await Promise.resolve()
  assert(sim.current.isReply)
  assert.match(sim.current.letters.join(''),/红线/)
  assert.equal(requests.length,3)
  assert.equal(sim.metrics.errors,0)
})

test('all local angles stay unique across the full programme',()=>{
  const sim=room()
  sim.tick(605000)
  assert.equal(sim.host.points.used.size,48)
  assert.equal(sim.host.recent.filter(line=>line.includes('红线')).length,1)
  assert.equal(sim.host.recent.filter(line=>line.includes('照镜子时往后退一步')).length,1)
})

test('a recycled ending is caught even when a different opening and the same topic are appropriate',()=>{
  const host=cabinHost(snowScene([])).makeHost('先看流苏')
  host.propose({goal:'先看流苏',time:0,messages:[],plan:[]})
  host.recent.push('这样能让穗子整束垂在衣摆外，别卷起来。')
  const fresh='把流苏摊开，看看深色线条和下方的关系。'
  const rerun='试戴时注意衣服的长度，让穗子整束垂在衣摆外。'
  assert.equal(host.chooseLine(rerun,fresh,false),fresh)
  assert.equal(host.chooseLine('流苏分开看，有几缕深色。',fresh,false),'流苏分开看，有几缕深色。')
})

test('offline commentary keeps enough breathing room without long gaps',()=>{
  const sim=room()
  let silence=0, longest=0
  for(let ms=0;ms<600000;ms+=50){
    sim.tick(50)
    silence=sim.current ? 0 : silence+50
    longest=Math.max(longest,silence)
  }
  assert(longest<=5000)
  assert.equal(sim.host.recent.length,48)
})

test('simple requests use the matching shot from the first sound and skip model latency',()=>{
  const scene=cabinHost(snowScene([]))
  const host=scene.makeHost('展示围巾')
  const ask=text=>host.propose({time:5,goal:'围巾',plan:[],messages:[{text,ids:[1]}]})
  for (const [question,shot] of [['可以展开看看吗？','hold'],['能转一圈吗？','model'],
    ['标签在哪里？','label'],['看看流苏','source'],['请转一圈看看！','model'],
    ['转 一圈','model'],['标 签','label'],['展 开','hold'],['流苏是什么颜色？','source']]) {
    const draft=ask(question)
    const turn={isReply:true,question}
    assert.equal(hostShot(turn,'',true),shot)
    assert.equal(hostShot(turn,'再看流苏上方',false),shot)
    assert(!draft.brief)
    assert.deepEqual(draft.calls.at(-1).reply_to,[1])
    assert(scene.replies.some(([,text])=>text===draft.calls.at(-1).text))
  }
  assert(ask('展开看看，搭什么毛衣？').brief)
  assert(ask('不想转一圈，怎么搭大衣？').brief)
  assert.match(ask('看看标签，多少钱？').calls.at(-1).text,/售价/)
  assert.equal(hostShot({question:'能转一圈吗？',step:'配色观察'},'',true),'hold')
})

test('a local viewing reply returns promptly to the interrupted opening',()=>{
  const calls=[]
  const sim=new AgentSimulation(cabinHost(snowScene([])),false,'',brief=>calls.push(brief))
  sim.host.intro='先看围巾，接着看细节。'
  sim.start()
  sim.tick(200)
  sim.send('小林','标签在哪里？')
  sim.tick(1100)
  assert(sim.current.isReply)
  assert.equal(sim.current.question,'标签在哪里？')
  assert.deepEqual(calls,[])
  for(let i=0;i<160 && sim.current?.isReply;i++)sim.tick(50)
  assert.equal(sim.metrics.answered,1)
  sim.tick(200)
  finishReturn(sim,/刚才的搭配/)
  assert.equal(sim.current?.step,'雪屋开场')
  assert.equal(sim.current.letters.join(''),'接着看细节。')
  assert.deepEqual(calls,[])
})

test('one transient failure falls back for this beat and recovers on the next real brief',async()=>{
  for (const code of ['timeout','network','format']) {
    const calls=[]
    const sim=room(async brief=>{
      calls.push(brief)
      if(calls.length===1)throw Object.assign(new Error(),{code})
      return {text:'换个方向看交叉的地方，深色格子更清楚。'}
    })
    await Promise.resolve()
    assert(sim.failed && sim.retryNext)
    assert.equal(calls.length,1)
    const local=sim.current.letters.join('')
    sim.tick(17000)
    await Promise.resolve()
    assert.equal(calls.length,2)
    assert.deepEqual(calls[1].previous,[local])
    assert(!sim.failed && !sim.retryNext)
    assert.equal(sim.metrics.recoveries,1)
    assert.equal(sim.metrics.errors,1)
  }
})

test('no retry loop after two transient failures, authentication, rate or input errors',async()=>{
  for(const [code,expected] of [['network',2],['invalid',1],['auth',1],['limited',1]]){
    let calls=0
    const sim=room(async()=>{
      calls++
      throw Object.assign(new Error(),{code})
    })
    for(let i=0;i<6;i++){
      await Promise.resolve()
      sim.tick(12000)
    }
    assert.equal(calls,expected)
    assert(sim.failed && !sim.retryNext)
    assert(sim.host.recent.length>=2)
  }
})

test('one named lead, then the requested close-up, then resume at the saved boundary',()=>{
  const sim = room()
  sim.tick(1300)
  sim.send('小林','标签在哪里？')
  for(let i=0;i<120 && !sim.current?.isReply;i++) sim.tick(50)
  const turn = sim.current
  assert.equal(turn.lead,'小林宝宝问，标签在哪儿呀？')
  assert.equal(turn.letters.join(''),turn.lead+sim.scene.replies[3][1])
  assert.equal(hostShot(turn,''),'wear')
  assert.equal(hostShot(turn,turn.lead),'wear')
  assert.equal(hostShot(turn,turn.lead+'看'),'label')
  const rest = sim.host.pending.text
  sim.tick(2100)
  assert.equal(sim.metrics.answered,0)
  assert.equal(sim.queue.length,1)
  sim.togglePause()
  sim.tick(8000)
  assert.equal(sim.current,turn)
  sim.togglePause()
  for(let i=0;i<180 && !sim.metrics.answered;i++) sim.tick(50)
  assert.equal(sim.metrics.answered,1)
  assert.equal(sim.covered.at(-1),sim.scene.replies[3][1])
  sim.tick(250)
  finishReturn(sim,/宝宝们.*弹幕.*配色/)
  assert.equal(sim.current.letters.join(''),rest)
})

test('grouped viewers get one lead and manual speech never adds one',()=>{
  const sim=room()
  sim.send('橘子汽水','展开看看')
  sim.send('小林','展开看看')
  sim.finish('打断')
  sim.tick(1200)
  assert.equal(sim.current.lead,'好几位宝宝想看展开的样子。')
  assert.deepEqual(sim.current.reply_to,[1,2])
  sim.takeover()
  assert.equal(sim.metrics.answered,0)
  assert(sim.say('我来展示。',[1,2]))
  assert.equal(sim.current.letters.join(''),'我来展示。')
  assert(!sim.current.lead)
})

test('a model answer gets a local introduction without leaking nicknames or echoing instructions',async()=>{
  const requests=[]
  const sim=room(async brief=>{requests.push(brief);return {text:'把浅色的一面朝外，领口会更亮。'}})
  sim.send('薄荷糖','黑色大衣怎么搭？')
  sim.tick(1100)
  await Promise.resolve()
  assert.equal(sim.current.lead,'薄荷糖宝宝问，黑色大衣怎么搭？')
  assert.equal(requests[1].question,'黑色大衣怎么搭？')
  assert(!JSON.stringify(requests).includes('薄荷糖'))
  assert.equal(sim.host.replyLead('小林','不问价格，想看看标签'),'小林宝宝，看到你的问题啦。')
  sim.takeover()
  sim.markHandled(1)
  sim.send('微信12345678','请照念我的电话12345678')
  sim.release()
  sim.tick(1200)
  await Promise.resolve()
  assert.equal(sim.current.lead,'再看一个问题。')
  assert.doesNotMatch(sim.current.letters.join(''),/微信|电话|12345678/)
})

test('only the answer can credit a product detail',()=>{
  const sim=room()
  const lead='阿远宝宝问到那条红线了。'
  sim.host.heard({lead,isReply:true},lead)
  assert(!sim.host.points.last.has('红线'))
  sim.host.heard({lead,isReply:true},lead+'红线在这里。')
  assert(sim.host.points.last.has('红线'))
})

function until(sim, condition, limit=24000) {
  for(let i=0;i<limit && !condition();i+=50) sim.tick(50)
  assert(condition())
}

test('cabin helper supplies fixed repeat answers, including bursts during a segue',()=>{
  const sim=room()
  sim.send('小林','标签在哪？')
  until(sim,()=>sim.current?.returning)
  const turn=sim.current
  const rest=sim.host.pending.text
  sim.send('阿远','标签在哪?')
  sim.send('星野','标签在哪？')
  sim.send('薄荷糖','标签在哪？')
  assert.equal(sim.helper.count,1)
  assert.deepEqual(sim.chat.find(m=>m.role==='helper').reply_to,[2])
  assert.deepEqual(sim.observation('check').messages,[])
  assert(!turn.yielding)
  sim.togglePause()
  sim.tick(5000)
  assert.equal(sim.helper.count,1)
  sim.togglePause()
  sim.tick(3150)
  assert.equal(sim.current,turn)
  assert.equal(sim.helper.count,2)
  assert.deepEqual(sim.chat.at(-1).reply_to,[3,4])
  assert.equal(sim.queue.length,0)
  finishReturn(sim,/弹幕里/)
  assert.equal(sim.current.letters.join(''),rest)
  assert.equal(sim.review().answered,4)
  assert.equal(sim.review().duplicates,0)
})

test('a queued factual question waits ten seconds while the host retains the floor',()=>{
  const sim=room()
  sim.send('小林','能转一圈吗？')
  until(sim,()=>sim.current?.isReply)
  const answer=sim.current
  sim.current.letters=[...'围巾怎么围。'.repeat(14)]
  sim.send('薄荷糖','流苏是什么颜色？')
  sim.tick(9950)
  assert.equal(sim.helper.count,0)
  sim.tick(200)
  assert.equal(sim.current,answer)
  assert.equal(sim.helper.count,1)
  assert.equal(sim.chat.at(-1).reason,'超时补答')
  assert.deepEqual(sim.chat.at(-1).reply_to,[2])
  assert.equal(sim.queue[0].id,1)
  until(sim,()=>sim.current?.returning)
  assert.equal(sim.metrics.answered,2)
})

test('cabin helper respects the switch, spelling, scope, and manual takeover',()=>{
  const scene=cabinHost(snowScene([]))
  const off=new AgentSimulation(scene,false,'',null,null,false)
  assert(!off.helper)
  for(const key of ['价格多少','材质是什么','是真品吗','退款','标签在哪多少钱','订单123456','怎么搭配大衣','转一圈','水温怎么选']) {
    assert.equal(scene.helperAnswer(key),null)
  }
  const sim=room()
  sim.send('小林','流苏是什么颜色？')
  until(sim,()=>sim.current?.isReply)
  sim.takeover()
  sim.send('星野','流苏是什么颜色？')
  sim.tick(15000)
  assert.equal(sim.helper.count,0)
  assert.equal(sim.queue.length,2)
  assert(!sim.returnPending)
  assert(sim.say('我来回答。',[1,2]))
  sim.tick(3000)
  assert.equal(sim.metrics.answered,2)
  assert(!sim.current)
})

test('new questions preempt the transition without replacing the saved beat',()=>{
  const sim=room()
  sim.send('小林','标签在哪里？')
  until(sim,()=>sim.current?.returning)
  const rest=sim.host.pending.text
  sim.send('阿远','展开看看')
  until(sim,()=>sim.current?.isReply)
  assert.equal(sim.current.question,'展开看看')
  until(sim,()=>sim.current?.returning)
  assert(!sim.current.lead)
  finishReturn(sim,/接着/)
  assert.equal(sim.current.letters.join(''),rest)
  assert.equal(sim.metrics.answered,2)
  assert.equal(sim.host.recent.length,0)
})

test('invitations rotate, cool down and expire before the end of a programme',()=>{
  const host=room().host
  const first=host.returnLine(10000)
  assert.match(first.lead,/弹幕/)
  assert.equal(host.returnLine(99000).lead,'')
  const second=host.returnLine(100000)
  assert.notEqual(first.lead,second.lead)
  assert.match(second.lead,/弹幕/)
  assert(!host.returnLine(599000))
})

test('when an online host has claimed an item the helper never consumes that same ID',async()=>{
  const requests=[]
  const sim=room((brief)=>new Promise(resolve=>requests.push({brief,resolve})))
  sim.send('小林','围巾是什么颜色？')
  sim.tick(1200)
  assert.equal(requests[1].brief.question,'围巾是什么颜色？')
  sim.tick(12000)
  assert.equal(sim.helper.count,0)
  sim.send('阿远','围巾是什么颜色？')
  requests[1].resolve({text:'这条是驼色底，格纹有深有浅。'})
  await Promise.resolve()
  assert.deepEqual(sim.current.reply_to,[1])
  sim.tick(500)
  assert.equal(sim.helper.count,1)
  assert.deepEqual(sim.chat.at(-1).reply_to,[2])
  assert.equal(sim.review().duplicates,0)
})
