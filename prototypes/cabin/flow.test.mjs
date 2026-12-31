import test from 'node:test'
import assert from 'node:assert/strict'
import {AgentSimulation} from '../studio/agent.js'
import {cabinHost} from './host.mjs'
import {snowScene} from './scene.mjs'

const flush=()=>new Promise(resolve=>setImmediate(resolve))
const first='先看看这条围巾。接下来我们一起看下摆。'
const second='换个方向试试看。把衣服的正面露出来。'
function setup(model) {
  const sim=new AgentSimulation(cabinHost(snowScene([])),false,'',model)
  const tracks=[], prepared=[]
  sim.voice={
    prepare(text){this.next=text;prepared.push(text)},
    discard(){this.next=null},
    play(text){
      const track={text,warm:this.next===text,visible:3,played:0,remaining:4600,complete:true,
        progress(){return this},stop(){this.stopped=true},yieldAtBoundary(){this.interrupted=true}}
      tracks.push(track)
      this.next=null
      return track
    },
    pause(){}
  }
  sim.start()
  return {sim,tracks,prepared}
}

test('only one next line is warmed, with no advance of memory or speech before completion',async()=>{
  const requests=[]
  const {sim,tracks,prepared}=setup(async brief=>{
    requests.push(brief)
    return {text:requests.length===1 ? first : second}
  })
  await flush()
  sim.tick(2000)
  await flush()
  assert.equal(requests.length,2)
  assert.deepEqual(requests[1].previous,[first])
  assert.deepEqual(sim.host.recent,[])
  assert.equal(sim.memory,'')
  assert.equal(tracks.length,1)
  assert.deepEqual(prepared,[second])
  sim.togglePause()
  sim.tick(5000)
  assert.equal(tracks.length,1)
  sim.togglePause()
  tracks[0].played=tracks[0].visible=first.length
  tracks[0].done=true
  sim.tick(250)
  await flush()
  assert.deepEqual(sim.host.recent,[first])
  assert(tracks[0].stopped && tracks[1].warm)
  assert.equal(tracks[1].text,second)
  assert.equal(requests.length,2)
  sim.stop()
})

test('a question cancels a stale model response and the answer warms only the unsaid tail',async()=>{
  let late, signal
  const {sim,tracks,prepared}=setup(async (brief,controller)=>{
    if(brief.question)return {text:'这条可以搭大衣。'}
    if(!brief.previous.length)return {text:first}
    signal=controller
    return new Promise(resolve=>{late=resolve})
  })
  await flush()
  tracks[0].played=tracks[0].visible=first.indexOf('。')+1
  sim.tick(1500)
  sim.send('小林','怎么搭配？')
  assert(signal.aborted)
  late({text:'这段过期内容不能播放。'})
  sim.tick(300)
  await flush()
  assert(sim.current.isReply)
  sim.tick(1400)
  await flush()
  assert.deepEqual(prepared,['接下来我们一起看下摆。'])
  assert.equal(sim.metrics.cancelled,1)
  assert.equal(sim.host.recent.length,0)
  sim.takeover()
  assert(!sim.voice.next)
  assert(!sim.ahead)
})

test('ready audio is discarded on chat, manual takeover, stop or a late time boundary',()=>{
  for (const action of ['chat','takeover','stop','deadline']) {
    const {sim,tracks}=setup(null)
    sim.tick(1600)
    assert(sim.voice.next)
    if (action==='chat')sim.send('甲','看标签')
    else if (action==='deadline') {
      sim.time=599990
      tracks[0].done=true
      sim.tick(500)
      assert(sim.standby)
    } else sim[action]()
    assert(!sim.voice.next && !sim.ahead)
    assert.equal(tracks.length,1)
  }
})

test('a late model result after promotion cannot synthesize expired speech',async()=>{
  let resolve
  const {sim,tracks,prepared}=setup(brief=>brief.previous.length ?
    new Promise(done=>{resolve=done}) : Promise.resolve({text:first}))
  await flush()
  sim.time=595000
  tracks[0].remaining=3000
  sim.tick(100)
  assert(sim.ahead)
  tracks[0].done=true
  sim.tick(300)
  assert(sim.request.ahead)
  sim.tick(5000)
  resolve({text:second})
  await flush()
  assert(sim.standby)
  assert.deepEqual(prepared,[])
  assert.equal(tracks.length,1)
})

test('fast eight-second turns cover ten minutes without reusing an angle',()=>{
  const {sim}=setup(null)
  for (let i=0;i<12200 && !sim.standby;i++){
    const t=sim.current
    if(t){
      t.track.remaining=Math.max(0,8000-(sim.time-t.start))
      t.track.visible=t.letters.length
      t.track.done=!t.track.remaining
    }
    sim.tick(50)
  }
  assert(sim.time>=600000 && sim.standby)
  assert.equal(new Set(sim.host.recent).size,sim.host.recent.length)
  assert(!sim.host.recent.some(s=>s.includes('undefined')))
})

test('voice loss after eight angles still leaves a valid next local draft',()=>{
  const {sim}=setup(null)
  const host=sim.host
  host.count=8
  host.points.used=new Set(host.order[0].lines)
  host.continuous=false
  const next=host.propose({goal:'围巾',plan:[],time:100,messages:[]})
  assert(!next.brief.detail.includes('undefined'))
  assert(!next.calls.at(-1).text.includes('undefined'))
})

test('a discarded recovery preview cannot buy a third attempt on chat',async()=>{
  const calls=[]
  const {sim}=setup(async brief=>{
    calls.push(brief)
    throw Object.assign(new Error(),{code:calls.length===1?'network':'auth'})
  })
  await flush()
  assert(sim.failed && sim.retryNext)
  sim.tick(1500)
  await flush()
  assert.equal(calls.length,2)
  sim.send('小林','怎么搭配毛衣？')
  sim.tick(400)
  await flush()
  assert.equal(calls.length,2)
  assert(sim.failed && !sim.retryNext && sim.current.isReply)
})

test('a successful recovery preview is used exactly once after promotion',async()=>{
  let calls=0
  const {sim,tracks}=setup(async()=>{
    if(++calls===1)throw new Error('unavailable')
    return {text:second}
  })
  await flush()
  sim.tick(1500)
  await flush()
  assert(sim.failed)
  tracks[0].visible=tracks[0].played=tracks[0].text.length
  tracks[0].done=true
  sim.tick(300)
  await flush()
  assert.equal(calls,2)
  assert(!sim.failed && !sim.retryNext)
  assert.equal(sim.metrics.recoveries,1)
  assert(tracks[1].warm)
})
