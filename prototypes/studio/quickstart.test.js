const test=require('node:test')
const assert=require('node:assert/strict')
const {product,scarf}=require('./quickstart.js')
const {validate,scene,withModel}=require('./rundown.js')
const {AgentSimulation}=require('./agent.js')
const {director}=require('./shots.js')
const photo={image:'data:image/jpeg;base64,/9j/AAAB',x:35,y:60,colors:['红色','灰色'],words:['保证发货'],kind:{name:'鞋'}}

test('a product becomes a playable show without inventing a price or reading OCR as facts',()=>{
  const show=validate(product('周末茶杯',photo,''))
  assert.equal(show.title,'周末茶杯')
  assert.match(show.topics[0].lines[1],/红色和灰色/)
  assert.doesNotMatch(JSON.stringify(show),/发货|保证|元|鞋/)
  assert.equal(show.questions.length,2)
  const sim=new AgentSimulation(scene(show,'program-quick'),false,'')
  sim.start()
  const seen=new Set(), cuts=director()
  for(let n=0;n<1200 && sim.phase==='live';n++) {
    sim.tick(50)
    const frame=cuts.frame(sim)
    if (frame) seen.add(frame.shot.cue)
  }
  assert.deepEqual([...seen],['全貌','局部'])
})

test('confirmed highlights become their own topic and the FAQ uses only provided facts',()=>{
  const show=validate(product('茶杯',photo,'  容量三百毫升。  \n\n随附杯盖。'))
  assert.equal(show.topics.length,3)
  const host=scene(show,'program-quick').makeHost('')
  const reply=host.propose({messages:[{text:'有什么特点？',ids:[2]}],plan:[],time:0})
  assert.equal(reply.calls.at(-1).text,'容量三百毫升。')
  assert.equal(show.questions.at(-1).written,false)
})

test('reject incomplete or malformed product details before opening the show',()=>{
  for(const notes of ['一样\n一样','a\nb\nc\nd','字'.repeat(81),'<>']) {
    assert.throws(()=>validate(product('茶杯',photo,notes)))
  }
  assert.throws(()=>product('茶杯',null,''))
  assert.throws(()=>product('  ',photo,''))
  assert.throws(()=>validate(product('杯子',{...photo,image:'https://example.test'},'')))
})

test('the scarf demo and custom product work without any host or room in the model brief',()=>{
  for (const raw of [scarf,product('茶杯',photo,'带把手。')]) {
    const data=validate(raw)
    const host=withModel(scene(data,'quick'),'自然聊天',null).makeHost(data.goal)
    const {brief}=host.propose({messages:[],time:0,plan:[]})
    assert.deepEqual(Object.keys(brief).sort(),['cue','line','previous','question','tone','topic'])
    assert.doesNotMatch(JSON.stringify(brief),/image|base64|保证发货/)
    assert.equal(host.order[0].title,data.topics[0].title)
  }
})

test('movie follows the audio clock, pauses and drops its private URL on a reply',()=>{
  const {sync}=require('./quickstart.js')
  const node={hidden:true,currentTime:0,readyState:3,duration:8,paused:true,
    async play(){this.paused=false},pause(){this.paused=true},load(){},
    removeAttribute(name){delete this[name]}}
  const track={programClip:{movie:new Blob(['fake']),offset:2},parts:[{start:1,until:6}]}
  const state={phase:'live',current:{track}}
  const output={context:{state:'running',currentTime:1.5}}
  sync(node,state,output)
  assert.equal(node.currentTime,2.5)
  assert.ok(!node.paused && !node.hidden)
  state.phase='paused'
  sync(node,state,output)
  assert.ok(node.paused)
  state.phase='live'
  state.current.isReply=true
  sync(node,state,output)
  assert.ok(node.hidden && !node.src)
  state.current.isReply=false
  track.stoppedAt=1.5
  sync(node,state,output)
  assert.ok(node.hidden)
})
