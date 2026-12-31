const test = require('node:test')
const assert = require('node:assert/strict')
const Shots = require('./shots.js')
const {example,validate,scene,withModel} = require('./rundown.js')
const {AgentSimulation} = require('./agent.js')

const front={cue:'衣领',label:'领口',image:'scale'}
const detail={cue:'走线',label:'缝线',image:'pour'}
const data = {version:1,title:'穿搭',goal:'外套',questions:[],topics:[
  {title:'外套',lines:['先看看衣领，再把走线放大，最后再看衣领。'],back:'继续看。',shots:[front,detail]}
]}
function studio() {
  const sim=new AgentSimulation(scene(data,'custom'),false,'')
  sim.start()
  return sim
}
function until(sim,check) {
  for (let i=0;i<500 && !check();i++) sim.tick(50)
  assert(check())
}

test('director follows spoken words, changes shots and closes on takeover and end',()=>{
  const sim=studio(),d=Shots.director()
  assert.equal(d.frame(sim),null)
  const preview=sim.host.preview(sim.current,5000,sim.goal,sim.plan)
  assert.equal(preview,null)
  assert.equal(d.frame(sim),null)
  until(sim,()=>sim.subtitle.includes('衣领'))
  assert.equal(d.frame(sim).shot.label,'领口')
  sim.togglePause()
  sim.tick(8000)
  assert(!d.frame(sim).zoom)
  sim.togglePause()
  sim.tick(800)
  assert(d.frame(sim).zoom)
  until(sim,()=>sim.subtitle.includes('走线'))
  assert.equal(d.frame(sim).shot.label,'缝线')
  assert(!d.frame(sim).zoom)
  sim.takeover()
  assert.equal(d.frame(sim),null)
  sim.release()
  until(sim,()=>sim.subtitle.includes('衣领'))
  assert.equal(d.frame(sim).shot.label,'领口')
  sim.stop()
  assert.equal(d.frame(sim),null)
})

test('same cue can open again after a manual close or automatic timeout',()=>{
  const sim=studio(),d=Shots.director()
  Object.defineProperty(sim,'subtitle',{value:'衣领',writable:true})
  assert(d.frame(sim))
  d.close()
  assert(!d.frame(sim))
  sim.subtitle+='，再看看衣领'
  assert(d.frame(sim))
  sim.time+=6600
  assert(!d.frame(sim))
  sim.subtitle+='和衣领'
  assert(d.frame(sim))
})

test('an interrupted cue can complete on the suffix without replaying earlier cues',()=>{
  const sim=studio(),d=Shots.director()
  sim.host.pending={original:'衣领上的走线很好看',text:'线很好看'}
  Object.defineProperty(sim,'subtitle',{value:'',writable:true})
  assert.equal(d.frame(sim),null)
  sim.subtitle='线'
  assert.equal(d.frame(sim).shot.label,'缝线')
})

test('reply lead is never a cue and ambiguous cross-topic shots stay hidden',()=>{
  const sim=studio(),d=Shots.director()
  sim.current={isReply:true,lead:'小林问衣领？'}
  Object.defineProperty(sim,'subtitle',{value:'小林问衣领？',writable:true})
  assert.equal(d.frame(sim),null)
  sim.subtitle+='走线很清楚'
  assert.equal(d.frame(sim).shot.label,'缝线')
  sim.host.order.push({title:'袖口',shots:[{...detail,image:'grinder'}]})
  assert.equal(d.frame(sim),null)
})

test('programme photos are not sent to narration or match requests',()=>{
  const draft=structuredClone(data)
  draft.topics[0].shots[0].image='data:image/jpeg;base64,/9j/AAAB'
  draft.questions=[{ask:'怎么搭？',answer:'看看衣领。'}]
  const room=withModel(scene(draft,'private'),'自然聊天',null)
  const host=room.makeHost('外套')
  const {brief}=host.propose({messages:[],plan:[],time:0})
  assert.deepEqual(Object.keys(brief).sort(),['cue','line','previous','question','tone','topic'])
  const qa=host.propose({messages:[{text:'搭配方法？',ids:[1]}],plan:[],time:0})
  assert.deepEqual(qa.brief,{choices:['怎么搭？'],question:'搭配方法？'})
  assert.equal(host.chooseLine('先看衣领。',brief.line,false),brief.line)
})

test('old topics without shots remain valid, URLs, ambiguous and malformed cues are rejected',()=>{
  const plain=structuredClone(example)
  for(const t of plain.topics) delete t.shots
  assert.equal(validate(plain).topics[0].shots,undefined)
  for(const change of [
    t=>t.shots[0].image='https://invalid.example/img',
    t=>t.shots[0].image='data:image/svg+xml;base64,abc',
    t=>t.shots[0].image='file:///private/photo.jpg',
    t=>t.shots[0].cue='其他', t=>t.shots[0].x=101,
    t=>t.shots[0].label='<img>', t=>t.shots.push(front), t=>t.shots=null
  ]){
    const x=structuredClone(data)
    change(x.topics[0])
    assert.throws(()=>validate(x))
  }
})
