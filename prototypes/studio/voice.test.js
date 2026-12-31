const test = require('node:test')
const assert = require('node:assert/strict')
const { AgentSimulation } = require('./agent.js')

function studio() {
  const sim = new AgentSimulation(undefined, false)
  const output = {
    play(text) {
      return {
        text, visible:0, played:0, remaining:0,
        progress() { return this },
        stop() { this.stopped = true }
      }
    },
    pause(paused) { this.paused = paused }
  }
  sim.voice = output
  sim.start()
  const intro = sim.current.track
  sim.takeover()
  assert.ok(intro.stopped)
  sim.send('甲', '这款怎么样？')
  sim.say('先试手感。再看配列。', [1])
  return { sim, output, track:sim.current.track }
}

test('a long synthesis and an empty playback queue cannot finish a reply', () => {
  const { sim, output, track } = studio()
  sim.tick(10000)
  assert.equal(sim.subtitle, '')
  assert.equal(sim.review().pending, 1)
  track.visible = 2
  sim.tick(50)
  assert.equal(sim.subtitle, '先试')
  sim.togglePause()
  assert.ok(output.paused)
  track.visible = track.played = 5
  sim.tick(8000)
  assert.equal(sim.subtitle, '先试')
  sim.togglePause()
  assert.ok(!output.paused)
  sim.tick(1500)
  assert.equal(sim.review().answered, 0)
  track.visible = track.played = 10
  track.done = true
  sim.tick(50)
  assert.ok(track.stopped)
  assert.equal(sim.review().firstVisibleMs, 10050)
  assert.equal(sim.review().firstReplyMs, 11600)
  assert.equal(sim.review().answered, 1)
  assert.equal(sim.history.at(-1).spoken, track.text)
})

test('only finished sentences are kept on interrupt and late results cannot answer a retry', () => {
  const { sim, track } = studio()
  track.visible = 8
  track.played = 5
  sim.tick(50)
  sim.finish('打断')
  assert.ok(track.stopped)
  assert.equal(sim.history.at(-1).spoken, '先试手感。')
  assert.ok(sim.say(track.text, [1]))
  track.done = true
  sim.tick(2500)
  assert.equal(sim.subtitle, '')
  assert.equal(sim.review().pending, 1)
  sim.stop()
  assert.equal(sim.history.length, 1)
  assert.equal(sim.history[0].spoken, '先试手感。')
  assert.equal(sim.review().duplicates, 0)
})

test('failure before first sound falls back to captions, mid-speech failure keeps pending', () => {
  const { sim, track } = studio()
  track.failed = true
  sim.tick(50)
  assert.equal(sim.subtitle, '先')
  assert.ok(sim.voiceFailed)
  sim.tick(5000)
  assert.equal(sim.review().answered, 1)
  const other = studio()
  other.track.visible = 3
  other.sim.tick(500)
  other.track.failed = true
  other.sim.tick(5000)
  assert.equal(other.sim.current, null)
  assert.equal(other.sim.review().pending, 1)
  assert.equal(other.sim.history.length, 0)
})

test('voice playback needs both the last audio frame and an explicit stream terminator', async t => {
  const { VoiceOutput } = await import('./voice.mjs')
  const sources = []
  class Context {
    state = 'running'
    currentTime = 0
    async resume() {}
    async close() {}
    createAnalyser() { return { connect() {} } }
    createBuffer(_, size, rate) {
      return { duration: size / rate, getChannelData: () => new Float32Array(size) }
    }
    createBufferSource() {
      const source = { start() {}, stop() {}, connect() {}, disconnect() {} }
      sources.push(source)
      return source
    }
  }
  const real = global.AudioContext
  global.AudioContext = Context
  t.after(() => { global.AudioContext = real })
  let stream
  t.mock.method(global, 'fetch', async () => new Response(new ReadableStream({
    start(controller) { stream = controller }
  })))
  const output = new VoiceOutput()
  t.after(() => output.dispose())
  const next = () => new Promise(resolve => setImmediate(resolve))
  const part = JSON.stringify({ pcm:'AQACAA==', rate:24000, start:0, end:2 }) + '\n'
  const encode = s => new TextEncoder().encode(s)
  const track = output.play('你好')
  stream.enqueue(encode(part.slice(0, 5)))
  stream.enqueue(encode(part.slice(5)))
  await next()
  output.context.currentTime = 1
  assert.equal(track.progress().played, 2)
  assert.ok(!track.progress().done)
  stream.enqueue(encode('{"done":true}\n'))
  stream.close()
  await next()
  assert.ok(!track.progress().done)
  sources[0].onended()
  assert.ok(track.progress().done)
  track.stop()
  const cut = output.play('你好')
  stream.enqueue(encode(part))
  stream.close()
  await next()
  output.context.currentTime = 2
  assert.equal(cut.progress().played, 0)
  assert.equal(cut.progress().visible, 0)
  assert.ok(cut.progress().failed)
  assert.ok(!cut.progress().done)
  assert.equal(output.level(), 0)
  const gap = output.play('甲乙丙丁戊己')
  stream.enqueue(encode(part + JSON.stringify({ start:4, end:6, rate:24000, pcm:'AQACAA==' }) +
    '\n{"done":true}\n'))
  stream.close()
  await next()
  assert.ok(gap.progress().failed)
  assert.ok(!gap.progress().done)
})

test('natural handoff drains just the current phrase and drops queued audio before onset', async t => {
  const { VoiceOutput } = await import('./voice.mjs')
  const sources = []
  class Context {
    currentTime = 0
    state = 'running'
    async resume() {}
    async close() {}
    createAnalyser() { return { connect() {} } }
    createBuffer() { return { sampleRate:24000, length:2, duration:1, getChannelData:()=>new Float32Array(2) } }
    createBufferSource() {
      const node = {start(){},connect(){},disconnect(){},stop(){this.stopped=true}}
      sources.push(node)
      return node
    }
  }
  const prior = global.AudioContext
  global.AudioContext = Context
  t.after(()=>{global.AudioContext=prior})
  const stream = [0,2,4].map(start=>JSON.stringify({start,end:start+2,rate:24000,pcm:'AQACAA==',frame_id:String(start)}))
    .join('\n') + '\n{"done":true}\n'
  t.mock.method(global,'fetch',async (_,options)=>{
    assert.equal(options.headers['X-OpenLive-Cadence'],'cabin')
    return new Response(stream)
  })
  const output = new VoiceOutput(null,true)
  t.after(()=>output.dispose())
  const released = []
  output.frames = id => ({prepared:Promise.resolve(true),frame:time=>[id,time],close:()=>released.push(id)})
  output.leadSeconds = () => 10
  output.prepare('甲乙丙丁戊己')
  await new Promise(resolve=>setImmediate(resolve))
  const turn = output.play('甲乙丙丁戊己')
  await new Promise(resolve=>setImmediate(resolve))
  output.context.currentTime=.5
  assert.deepEqual(turn.frame,['0',.48])
  turn.yieldAtBoundary()
  assert.deepEqual(released,[])
  assert.equal(sources.length,3)
  assert(!sources[0].stopped)
  assert(sources[1].stopped && sources[2].stopped)
  assert.equal(turn.progress().interrupted,false)
  output.context.currentTime=1.1
  assert.equal(turn.progress().played,2)
  assert.deepEqual(released,['0'])
  assert(!turn.frame)
  assert.equal(turn.progress().interrupted,true)
  assert.equal(turn.progress().done,false)
  turn.stop()
  const queued = output.play('甲乙丙丁戊己')
  queued.yieldAtBoundary()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(queued.progress().played,0)
  assert.equal(queued.progress().interrupted,true)
  assert.equal(sources.length,3)
})

test('silent cabin buffers start only on matching playback and never outlive cancellation',async t=>{
  const {VoiceOutput}=await import('./voice.mjs')
  const starts=[], requests=[]
  class Context {
    state='running'
    currentTime=0
    async resume(){}
    async close(){}
    createAnalyser(){return {connect(){}}}
    createBuffer(_,size,rate){return {duration:size/rate,getChannelData:()=>new Float32Array(size)}}
    createBufferSource(){return {connect(){},disconnect(){},stop(){},start(at){starts.push(at)}}}
  }
  const previous=global.AudioContext
  global.AudioContext=Context
  t.after(()=>{global.AudioContext=previous})
  const next=()=>new Promise(resolve=>setImmediate(resolve))
  t.mock.method(global,'fetch',async (_,opts)=>{
    requests.push(opts)
    return new Response('{"pcm":"AQACAA==","rate":24000,"start":0,"end":2}\n{"done":true}\n')
  })
  const output=new VoiceOutput(null,true)
  t.after(()=>output.dispose())
  output.prepare('第一')
  await next()
  assert(output.next.track.complete)
  assert(!output.active)
  assert.deepEqual(starts,[])
  output.context.currentTime=10
  const first=output.play('第一')
  assert.equal(requests.length,1)
  assert.deepEqual(starts,[10.02])
  output.prepare('第二')
  await next()
  assert.equal(output.active,first)
  output.discard()
  assert(requests[1].signal.aborted)
  assert.equal(starts.length,1)
  first.stop()
  output.prepare('第三')
  output.play('问答')
  await next()
  assert(requests[2].signal.aborted)
  assert.equal(starts.length,2)
  output.frames=()=>assert.fail('manual audio must remain local')
  output.allowFrames=()=>false
  output.play('人工')
  await next()
  assert.equal(requests.at(-1).headers['X-OpenLive-Frames'],undefined)
  output.prepare('第四')
  output.dispose()
  assert(requests.at(-1).signal.aborted)
})

test('single-flight cabin preparation skips late pictures and never sends replies',async t=>{
  const {VoiceOutput}=await import('./voice.mjs')
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  const prior=global.AudioContext
  global.AudioContext=class {
    currentTime=0
    state='running'
    async resume(){}
    async close(){}
    createAnalyser(){return {connect(){}}}
    createBuffer(){return {sampleRate:24000,length:2,duration:1,getChannelData:()=>new Float32Array(2)}}
    createBufferSource(){return {start(){},stop(){},connect(){},disconnect(){}}}
  }
  t.after(()=>{global.AudioContext=prior})
  const wanted=[],opened=[],closed=[]
  t.mock.method(global,'fetch',async (_,opts)=>{
    wanted.push(opts.headers['X-OpenLive-Frames'])
    const lines=[0,1,2].map(start=>JSON.stringify({start,end:start+1,rate:24000,pcm:'AQACAA==',frame_id:String(start)}))
    return new Response([...lines,'{"done":true}',''].join('\n'))
  })
  const output=new VoiceOutput(null,true)
  t.after(()=>output.dispose())
  output.leadSeconds=()=>4
  let finish
  output.frames=id=>{
    opened.push(id)
    return {prepared:new Promise(resolve=>{finish=resolve}),frame:()=>id,close:()=>closed.push(id)}
  }
  output.prepare('甲乙丙')
  await tick()
  assert.deepEqual(opened,['1'])
  const talk=output.play('甲乙丙')
  output.context.currentTime=.5
  talk.yieldAtBoundary()
  assert.deepEqual(closed,['1'])
  finish(true)
  await tick()
  assert(!talk.frame)
  talk.stop()

  output.prepare('甲乙丙')
  await tick()
  const late=output.play('甲乙丙')
  output.context.currentTime=1.7
  finish(true)
  await tick()
  assert(!late.frame)
  assert(!late.failed)
  assert.equal(late.progress().played,1)
  late.stop()
  output.prepare('甲乙丙')
  await tick()
  const reply=output.play('甲乙丙',{isReply:true})
  await tick()
  assert.equal(wanted.at(-1),undefined)
  assert(!reply.frames)
  assert.deepEqual(closed,['1','1','1'])
  assert.deepEqual(opened,['1','1','1'])
  reply.stop()

  // The same words in a local viewing reply need neither TTS nor a frame ticket.
  const count=wanted.length
  output.replyClip=()=>JSON.stringify({start:0,end:3,rate:24000,pcm:'AQACAA=='})+'\n{"done":true}\n'
  const cached=output.play('甲乙丙',{isReply:true})
  await tick()
  assert(cached.complete && !cached.frames && !cached.failed)
  assert.equal(wanted.length,count)
  cached.stop()
  const live=output.play('甲乙丙')
  await tick()
  assert.equal(wanted.length,count+1)
  live.stop()
})

test('a named introduction and the cached answer share one clock and one completion',async t=>{
  const { VoiceOutput } = await import('./voice.mjs')
  const tick = ()=>new Promise(resolve=>setImmediate(resolve))
  const prior = global.AudioContext
  global.AudioContext = class {
    currentTime = 0
    state = 'running'
    async resume(){}
    async close(){}
    createAnalyser(){return {connect(){}}}
    createBuffer(){return {duration:1,getChannelData:()=>new Float32Array(2)}}
    createBufferSource(){return {start(){},stop(){},connect(){},disconnect(){}}}
  }
  t.after(()=>{global.AudioContext=prior})
  const output = new VoiceOutput(null,true)
  t.after(()=>output.dispose())
  const clip = end=>JSON.stringify({start:0,end,rate:24000,pcm:'AQACAA=='})+'\n{"done":true}\n'
  const wanted = []
  t.mock.method(global,'fetch',async(_,opts)=>{
    wanted.push(JSON.parse(opts.body).text)
    return new Response(clip(2))
  })
  const lead = '你好'
  const answer = '看标签'
  output.replyClip = text=>text===answer ? clip(3) : null
  const track = output.play(lead+answer,{isReply:true,lead})
  await tick()
  assert.deepEqual(wanted,[lead])
  assert.deepEqual(track.parts.map(p=>[p.from,p.end]),[[0,2],[2,5]])
  const [intro,body] = track.parts
  assert.equal(body.start,intro.until)
  output.context.currentTime = intro.until
  intro.source.onended()
  assert.equal(track.progress().played,2)
  assert.equal(track.progress().visible,3)
  assert(!track.progress().done)
  output.context.currentTime = body.until
  body.source.onended()
  assert(track.progress().done)
  track.stop()
  output.replyClip = text=>clip(text.length)
  const cached = output.play(lead+answer,{isReply:true,lead})
  await tick()
  assert.equal(wanted.length,1)
  assert(cached.complete && !cached.failed)
  cached.stop()

  // A segue gets its own local audio without discarding the prepared tail.
  output.prepare('续讲')
  await tick()
  const prepared = output.next.track
  const bridge = output.play(lead+answer,{returning:true,lead})
  await tick()
  assert(bridge.complete && !bridge.frames)
  assert.equal(output.next.track,prepared)
  assert(prepared.silent)
  bridge.stop()
  assert.equal(output.play('续讲'),prepared)
  assert(!prepared.silent)
  assert.deepEqual(wanted,[lead,'续讲'])
  prepared.stop()
  output.replyClip = ()=>clip(5)
  const bad = output.play(lead+answer,{isReply:true,lead})
  await tick()
  assert(bad.failed && !bad.parts.length)
})

test('a frozen output clock fails after four seconds of active buffered time only',async t=>{
  const {VoiceOutput}=await import('./voice.mjs')
  const prior=global.AudioContext
  global.AudioContext=class {
    currentTime=0
    state='running'
    async resume(){}
    async suspend(){}
    async close(){}
    createAnalyser(){return {connect(){}}}
    createBuffer(){return {duration:8,getChannelData:()=>new Float32Array(2)}}
    createBufferSource(){return {start(){},stop(){},connect(){},disconnect(){}}}
  }
  t.after(()=>{global.AudioContext=prior})
  const clip=JSON.stringify({start:0,end:2,rate:24000,pcm:'AQACAA=='})+'\n{"done":true}\n'
  const output=new VoiceOutput({'测试':clip})
  t.after(()=>output.dispose())
  const track=output.play('测试')
  assert(!track.progress(10).failed)
  await new Promise(resolve=>setImmediate(resolve))
  assert(!track.progress(10000).failed)
  output.pause(true)
  assert(!track.progress(20000).failed)
  output.pause(false)
  assert(!track.progress(25000).failed)
  assert(!track.progress(28999).failed)
  assert(track.progress(29000).failed)
  assert.equal(track.progress(29001).played,0)
  assert(!track.progress(29002).done)
})

test('prepared narration resumes only on exact clause boundaries and excludes replies',async t=>{
  const {VoiceOutput}=await import('./voice.mjs')
  const prior=global.AudioContext
  global.AudioContext=class {
    state='running'
    currentTime=0
    async resume() {}
    async close() {}
    createAnalyser(){return {connect(){}}}
    createBuffer(_,n,rate){return {duration:n/rate,getChannelData:()=>new Float32Array(n)}}
    createBufferSource(){return {start(){},stop(){},connect(){},disconnect(){}}}
  }
  t.after(()=>{global.AudioContext=prior})
  const part=(start,end)=>JSON.stringify({start,end,rate:24000,pcm:'AQACAA=='})+'\n'
  const done='{"done":true}\n'
  const fetch=t.mock.method(global,'fetch',async()=>new Response(part(0,2)+done))
  const output=new VoiceOutput(null,true)
  t.after(()=>output.dispose())
  const clip={audio:part(0,3)+part(3,5)+done,movie:new Blob(['movie'])}
  output.programClips=new Map([['第一，看图',clip]])
  output.prepare('第一，看图')
  const first=output.play('第一，看图',{step:'讲解'})
  assert.equal(first.programClip,clip)
  first.stop()
  const rest=output.play('看图',{step:'讲解'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(rest.complete)
  assert.equal(rest.programClip.offset,2/24000)
  assert.equal(rest.parts[0].from,0)
  assert.equal(rest.parts[0].end,2)
  assert.equal(fetch.mock.callCount(),0)
  rest.stop()
  assert.equal(output.play('看图',{isReply:true}).programClip,undefined)
  assert.equal(fetch.mock.callCount(),1)
})
