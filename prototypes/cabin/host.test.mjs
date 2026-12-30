import test from 'node:test'
import assert from 'node:assert/strict'
import { AgentSimulation } from '../studio/agent.js'
import { cabinHost, hostShot } from './host.mjs'
import { snowScene } from './scene.mjs'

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
  assert.equal(sim.host.order[1][0],'流苏与下摆')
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
  assert.equal(tracks[3].text,first.text.slice(first.played))
  assert.equal(sim.host.recent.length,0)
  tracks[3].done=true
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
