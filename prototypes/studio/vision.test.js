const test=require('node:test')
const assert=require('node:assert/strict')
const {framePoint,palette,category,suggest,draft}=require('./vision.js')
const {validate,scene}=require('./rundown.js')
const {AgentSimulation}=require('./agent.js')
const {director}=require('./shots.js')

function pattern(color) {
  const pixels=new Uint8Array(64*64*4)
  for (let i=0;i<4096;i++) pixels.set(color(i%64,Math.floor(i/64)),4*i)
  return pixels
}

test('letterboxing maps Mac image positions onto the actual shot frame',()=>{
  assert.deepEqual(framePoint(10,90,400,800),{x:35,y:90})
  assert.deepEqual(framePoint(50,20,800,400),{x:50,y:30})
  assert.deepEqual(framePoint(0,100,800,600),{x:0,y:100})
})
test('color samples follow focal area and preserve left/right separation',()=>{
  const pixels=pattern(x=>x<32?[225,5,5]:[0,60,244])
  const {colors,direction}=palette(pixels,50,50)
  assert.deepEqual(colors,['红色','蓝色'])
  assert.equal(direction,'左')
  assert.deepEqual(palette(pixels,0,50).colors,['红色'])
  assert.deepEqual(palette(pixels,100,50).colors,['蓝色'])
  assert.match(suggest(colors,null,0,direction).line,/红色偏左，蓝色偏右/)
})
test('many similar-size color regions give neutral commentary',()=>{
  const bands=[[255,0,0],[0,255,0],[0,0,255],[0,0,0],[255,255,255],[140,140,140],[255,255,0],[255,0,255]]
  const {colors}=palette(pattern(x=>bands[x%8]),50,50)
  assert.deepEqual(colors,[])
  assert.match(suggest(colors,null,0).line,/颜色比较丰富/)
})
test('weak category matches and unknown labels do not become product names',()=>{
  assert.equal(category([{id:'scarf',score:2}]),null)
  for (const id of ['unknown','bagel','cabbage','booth','cupcake','bookcase']) {
    assert.equal(category([{id,score:95}]),null)
  }
  assert.equal(category([{id:'computer_keyboard',score:90}]).name,'键盘')
  assert.equal(category([{id:'textile',score:15}]).name,'织物')
})
test('six pictures make six independent spoken cues without leaking OCR or file metadata',()=>{
  const rows=Array.from({length:6},(_,i)=>({
    ...suggest(['蓝色'],{detail:'纹理'},i),
    x:30+i,y:44,image:'scale',words:['private-string'],file:'secret.png'
  }))
  const raw=draft('试播',rows)
  assert(!/private-string|secret.png/.test(JSON.stringify(raw)))
  const program=validate(raw)
  const sim=new AgentSimulation(scene(program,'show'),false,'')
  const shots=director(),seen=new Set()
  sim.start()
  for(let i=0;i<2400 && !sim.standby;i++) {
    sim.tick(100)
    const frame=shots.frame(sim)
    if(frame?.zoom) seen.add(frame.shot.x)
  }
  assert.deepEqual([...seen],[30,31,32,33,34,35])
  assert.equal(sim.done.length,6)
  rows[0].cue='稿中没有的词'
  assert.throws(()=>validate(draft('试播',rows)),/未出现在讲稿/)
})
