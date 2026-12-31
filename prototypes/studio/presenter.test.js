const test = require('node:test')
const assert = require('node:assert/strict')

function setup() {
  const track = {parts:[{start:1,until:2},{start:3,until:4}]}
  const sim = {scene:{rundown:{}},phase:'live',current:{track},time:1500}
  const output = {
    context:{state:'running',sampleRate:48000},active:track,
    analyser:{fftSize:1024,getByteFrequencyData(bins){ bins.fill(0); bins[7] = 255 }}
  }
  return {sim,output,track}
}

test('only the audible part of the current turn drives the host',async()=>{
  const {programCue} = await import('./presenter.mjs')
  const {sim,output} = setup()
  for (const [now,playing] of [[0,false],[1,true],[2,false],[2.99,false],[3,true],[4,false]]) {
    output.context.currentTime = now
    const cue = programCue(sim,output,false)
    assert.equal(cue.time,1.5)
    assert.equal(cue.speaking,playing)
    assert.equal(cue.low>cue.high,playing)
  }
})

test('previews, pause, takeover, stops and audio failures leave the mouth closed',async()=>{
  const {programCue} = await import('./presenter.mjs')
  for (const change of [
    ({sim})=>sim.phase='paused', ({sim})=>sim.phase='ended', ({sim})=>{sim.manual=true;sim.current=null},
    ({sim})=>sim.voiceFailed=true, ({sim})=>sim.current=null, ({track})=>track.stoppedAt=0,
    ({track})=>track.failed=true, ({track})=>track.silent=true, ({output})=>output.active={},
    ({output})=>output.paused=true, ({output})=>output.context.state='suspended'
  ]) {
    const state = setup()
    const {sim,output} = state
    output.context.currentTime=1
    output.analyser.getByteFrequencyData = ()=>assert.fail('read stale audio')
    change(state)
    assert.equal(programCue(sim,output,true).speaking,false)
  }
})

test('live detail takes priority over reply, then the return and resumed topic follow the player',async()=>{
  const {programCue} = await import('./presenter.mjs')
  const {sim,output} = setup()
  sim.current.isReply=true
  assert.equal(programCue(sim,output,true).shot,'detail')
  assert.equal(programCue(sim,output,false).shot,'reply')
  sim.current={returning:true}
  assert.equal(programCue(sim,null,false).shot,'return')
  sim.current={step:'pour'}
  assert.equal(programCue(sim,null,false).shot,'explain')
  sim.manual=true
  sim.current=null
  assert.equal(programCue(sim,output,true).shot,'rest')
  sim.scene={}
  assert.equal(programCue(sim,output,false),null)
})

test('the arm toward the product opens while the opposite hand rests',async()=>{
  const {armPose} = await import('./gestures.mjs')
  for(let t=0;t<10;t+=.1) {
    const far = armPose('right','detail',t,1)
    const near = armPose('left','detail',t,1)
    assert.ok(near.upper[0] > Math.abs(far.upper[0]))
    assert.ok(near.lower[1] > far.lower[1])
  }
})

test('a takeover stops the old turn and a new operator line moves the mouth again',async()=>{
  const {AgentSimulation} = require('./agent.js')
  const {scene,example} = require('./rundown.js')
  const {programCue} = await import('./presenter.mjs')
  const {output} = setup()
  const sim = new AgentSimulation(scene(example,'test'),false,'')
  output.context.currentTime=1
  output.play=()=>output.active={parts:[{start:1,until:2}],stop(){this.stoppedAt=1}}
  sim.voice=output
  sim.start()
  assert.equal(programCue(sim,output,false).speaking,true)
  sim.takeover()
  assert.equal(programCue(sim,output,false).speaking,false)
  assert.ok(sim.say('我先帮大家回答这个问题。'))
  const cue=programCue(sim,output,true)
  assert.equal(cue.shot,'manual')
  assert.equal(cue.speaking,true)
})
