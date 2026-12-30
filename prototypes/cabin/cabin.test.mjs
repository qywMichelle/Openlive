import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { caption, clock, shotAt } from './timeline.mjs'

const show = JSON.parse(readFileSync(new URL('./show.json',import.meta.url)))
const cues = show.flatMap(([, , lines], i) => lines.map((line, j) => [9*i + 4*j, i, line]))

test('every shot begins on its first spoken syllable, even after seeking backwards', () => {
  for (const [start,chapter,line] of cues.slice().reverse()) {
    const current = shotAt(cues,start)
    assert.equal(current.chapter,chapter)
    assert.equal(current.line,line)
    if (!current.local && start) assert.equal(shotAt(cues,start - .0001).chapter,chapter - 1)
  }
  assert.equal(shotAt(cues,100).chapter,4)
})

test('caption splitting preserves every word of the spoken script', () => {
  for (const [, , line] of cues) {
    const first = caption(line,0), last = caption(line,.999)
    assert.equal(first === last ? first : first+last, line)
  }
})

test('the original photograph is used for the claims about labels', () => {
  assert.deepEqual(show.map(row=>row[1]),['wear','hold','model','source','wear'])
  const labels = cues.filter(row => row[2].includes('标签'))
  assert.equal(labels.length,1)
  assert.equal(show[labels[0][1]][1], 'source')
})

test('timestamps use the audio clock', () => {
  assert.equal(clock(0),'00:00')
  assert.equal(clock(46.22525),'00:46')
  assert.equal(clock(60.01),'01:00')
})

import {snowScene, camera, indexSuffixes} from './scene.mjs'
import {AgentSimulation} from '../studio/agent.js'
import {Simulation} from '../studio/simulation.js'
const cabin = snowScene(show)

test('Studio answers a viewer using the matching shot and finishes all five chapters', () => {
  const sim = new AgentSimulation(cabin,false)
  sim.start()
  sim.send('小林','能转一圈吗？')
  const seen = new Set()
  for (let n=0;n<1500;n++) {
    sim.tick(50)
    if (sim.current?.isReply) seen.add(camera(cabin, sim.current, sim.subtitle, 'auto'))
  }
  assert.deepEqual([...seen], ['model'])
  assert.deepEqual(sim.done, cabin.chapters)
  assert.equal(sim.review().pending,0)
  assert.deepEqual(sim.products,cabin.products)
})

test('operator speech and explicit locks take precedence over the viewer question', () => {
  const sim = new AgentSimulation(cabin,false)
  sim.start()
  sim.takeover()
  sim.send('阿远','转一圈看看')
  assert.ok(sim.say('请看标签。',[1]))
  assert.equal(camera(cabin,sim.current,'请','auto'),'wear')
  assert.equal(camera(cabin,sim.current,'请看标签','auto'),'label')
  assert.equal(camera(cabin,sim.current,'请看标签','hold'),'hold')
  sim.togglePause()
  const now = sim.time
  sim.tick(1000)
  assert.equal(sim.time,now)
})

test('scarf answers avoid invented prices and maintain the image source', () => {
  const sim = new Simulation(cabin,false)
  for (const [text,expected] of [['可以展开看看吗？','hold'],['标签在哪里？','label'],['流苏是什么颜色？','source'],['怎么搭配大衣？','wear']]) {
    const letters = [...sim.reply({author:'小林',text})]
    assert.equal(camera(cabin,{letters},'','auto'),expected)
  }
  assert.match(sim.reply({author:'小林',text:'多少钱？'}),/没有提供售价/)
})

test('a confirmed speech cut preserves the correct segment and offsets', () => {
  const clips = indexSuffixes({'甲乙丙':'{"start":0,"end":1,"pcm":"x"}\n{"start":1,"end":3,"pcm":"y"}\n{"done":true}\n'})
  assert.deepEqual(clips['乙丙'].trim().split('\n').map(JSON.parse),[{start:0,end:2,pcm:'y'},{done:true}])
})

import {bindTakes, chapterFor, RecordedTrack} from './takes.mjs'
const videoStub = () => ({
  duration: 8, currentTime:0,
  play() { this.running = true; return Promise.resolve() },
  pause() { this.running = false },
  remove() { this.removed = true }
})

test('only complete matching chapter narration uses a local take', () => {
  const step = cabin.chapters[0], text = cabin.script[0]
  assert.equal(chapterFor(cabin,text,{step}),0)
  assert.equal(chapterFor(cabin,text,{label:step}),0)
  assert.equal(chapterFor(cabin,text,{step,isReply:true}),-1)
  assert.equal(chapterFor(cabin,text,{label:'人工发言'}),-1)
  assert.equal(chapterFor(cabin,text.slice(3),{step}),-1)
})

test('original sound and simulated speech never overlap, pause and cut release the video', () => {
  const sim = new Simulation(cabin,false)
  const video = videoStub()
  let spoken = 0
  const voice = {play() { spoken++; return null },pause() {}}
  sim.voice = bindTakes(voice,cabin,new Map([[0,{video}]]),{append(){}},assert.fail)
  sim.start()
  assert.equal(spoken,0)
  video.currentTime = 4
  sim.tick(50)
  assert.equal(sim.speechRemaining,4000)
  assert.equal(sim.subtitle,cabin.script[0].slice(0,Math.floor(cabin.script[0].length/2)))
  sim.togglePause()
  assert.equal(video.running,false)
  sim.togglePause()
  assert.equal(video.running,true)
  sim.send('小林','标签在哪里')
  sim.finish('打断')
  assert.equal(video.running,false)
  assert.equal(video.removed,true)
  assert.equal(sim.history.length,0)
  sim.tick(750)
  assert.equal(spoken,1)
  assert.ok(sim.current.isReply)
})

test('the media clock finishes one take even at low rendering rates', () => {
  const video = videoStub()
  const track = new RecordedTrack(video,40,assert.fail)
  video.currentTime = video.duration
  video.ended = true
  assert.deepEqual(track.progress(),{visible:40,played:40,remaining:0,done:true,failed:false})
  track.stop()
  assert.equal(video.running,false)
})

test('a blocked video start falls back once, a stalled partial take never replays audio', async () => {
  let count = 0, now = 0
  const video = videoStub()
  video.play = () => Promise.reject(Error('blocked'))
  const track = new RecordedTrack(video,40,() => {
    count++
    return {progress:() => ({visible:2}),stop(){}}
  })
  await Promise.resolve()
  assert.equal(track.progress().visible,2)
  assert.equal(track.progress().visible,2)
  assert.equal(count,1)
  const other = videoStub()
  const stalled = new RecordedTrack(other,40,assert.fail,()=>now)
  other.currentTime = 2
  assert.equal(stalled.progress().visible,10)
  now += 7000
  assert.equal(stalled.progress().failed,true)
  stalled.stop()
  assert.equal(other.running,false)
})

test('a decoder stall before the first subtitle releases the video and cannot leak sound', () => {
  let now = 0
  const video = videoStub()
  const track = new RecordedTrack(video,40,assert.fail,()=>now)
  video.currentTime = .08
  assert.equal(track.progress().visible,0)
  now = 6500
  assert.equal(track.progress().failed,true)
  assert.equal(video.running,false)
  assert.equal(video.removed,true)
})

test('the offline agent answers an interruption and resumes the same take at its media position', () => {
  for (const manual of [false,true]) {
    const sim = new AgentSimulation(cabin,false)
    const video = videoStub()
    let count = 0
    sim.voice = bindTakes({play:()=>null,pause(){}},cabin,new Map([[0,{video}]]),
      {append(){count++}},assert.fail)
    sim.start()
    video.currentTime = 3.21
    sim.tick(150)
    if (manual) {
      sim.takeover()
      sim.release()
    } else {
      sim.send('小林','标签在哪里？')
      sim.finish('打断')
    }
    assert.equal(video.running,false)
    for(let i=0;i<300 && count<2;i++) sim.tick(50)
    if (!manual) assert.equal(sim.review().answered,1)
    assert.equal(count,2)
    assert.equal(video.currentTime,3.21)
    assert.equal(video.running,true)
    sim.stop()
    assert.equal(video.running,false)
  }
})

test('a failed partial take never becomes a fresh caption or a completed chapter', () => {
  for (const time of [.01,4]) {
    const sim = new AgentSimulation(cabin,false)
    const video = videoStub()
    sim.voice = bindTakes({play:assert.fail,pause(){}},cabin,new Map([[0,{video}]]),
      {append(){}},assert.fail)
    sim.start()
    video.currentTime = time
    video.error = {code:3}
    sim.tick(100)
    assert.equal(sim.current,null)
    assert.equal(sim.standby,true)
    assert.equal(sim.voiceFailed,true)
    assert.equal(video.running,false)
    assert.equal(sim.resumeDecisions(),true)
    sim.tick(1500)
    assert.equal(sim.current?.step,cabin.chapters[1])
    assert.deepEqual(sim.done,[])
  }
})

import { c4Cues, c4Text } from './c4.mjs'
const single = snowScene([['雪屋试戴', 'wear', [c4Text]]])

test('C4 uses eight timed lines without changing the five chapter script', () => {
  assert.equal(c4Cues.length,8)
  assert.equal(c4Text.length,152)
  assert.equal(cabin.chapters.length,5)
  assert(c4Text.startsWith(cabin.script[0]) && c4Text.endsWith(cabin.script.at(-1)))
  assert.equal(chapterFor(cabin,c4Text,{step:cabin.chapters[0]}),-1)
  const v = {...videoStub(),duration:32.4,ended:false}
  const track = bindTakes({play:assert.fail},single,new Map([[0,{video:v,cues:c4Cues}]]),
    {append(){}},assert.fail).play(c4Text,{step:single.chapters[0]})
  let count = 0
  for (const [start,end,line] of c4Cues) {
    v.currentTime = (start+1)/1000
    assert.equal(track.caption,line)
    v.currentTime = end/1000
    count += [...line].length
    assert.equal(track.progress().visible,count)
    assert.equal(track.progress().played,0)
    assert.equal(track.progress().done,false)
  }
  v.currentTime = 32.39
  assert.equal(track.progress().done,false)
  v.currentTime = 32.4
  v.ended = true
  assert.equal(track.progress().played,152)
  assert(track.progress().done)
})

test('C4 resumes at the same cue after a question or takeover, then completes exactly once', () => {
  for (const manual of [false,true]) {
    const sim = new AgentSimulation(single,false)
    const video = {...videoStub(),duration:32.4,ended:false}
    let starts = 0, replies = 0
    sim.voice = bindTakes({play(text){ assert.notEqual(text,c4Text); replies++; return null },pause(){}},
      single,new Map([[0,{video,cues:c4Cues}]]),{append(){starts++}},assert.fail)
    sim.start()
    video.currentTime = 12.5
    sim.tick(150)
    assert.equal(sim.current.track.caption,c4Cues[3][2])
    if (manual) { sim.takeover(); sim.release() }
    else { sim.send('小林','标签在哪里？'); sim.finish('打断') }
    assert(!video.running)
    for(let i=0;i<300 && starts<2;i++) sim.tick(50)
    assert.equal(starts,2)
    assert.equal(replies,manual ? 0 : 1)
    assert.equal(video.currentTime,12.5)
    assert.equal(sim.current.track.caption,c4Cues[3][2])
    video.currentTime = 32.4
    video.ended = true
    for(let i=0;i<800;i++) sim.tick(50)
    assert.deepEqual(sim.done,single.chapters)
    assert.equal(starts,2)
    assert.equal(replies,manual ? 0 : 1)
    sim.stop()
  }
})

test('failed C4 cannot restart as subtitles when decisions resume; questions remain available', () => {
  const sim = new AgentSimulation(single,false)
  const video = {...videoStub(),duration:32.4,ended:false}
  sim.voice = bindTakes({play:assert.fail,pause(){}},single,new Map([[0,{video,cues:c4Cues}]]),
    {append(){}},assert.fail)
  sim.start()
  video.currentTime = 7
  video.error = {code:3}
  sim.tick(100)
  assert(sim.standby && sim.voiceFailed)
  assert(sim.resumeDecisions())
  sim.tick(1500)
  assert.equal(sim.current,null)
  sim.send('小林','标签在哪里？')
  for(let i=0;i<1000;i++) sim.tick(50)
  assert.equal(sim.review().answered,1)
  assert.equal(sim.current,null)
  assert.deepEqual(sim.done,[])
})

import { detailAt } from './details.mjs'

test('C4 shows the product unprompted and follows the media position in either direction', () => {
  assert.equal(detailAt(0),null)
  assert.equal(detailAt(2400).label,'驼色格纹围巾')
  assert.equal(detailAt(6400).image,'wear')
  for (const [line, label] of [[2,'浅驼底色'],[3,'深棕格纹'],[4,'红线细节']]) {
    const cue = detailAt(c4Cues[line][0]+1)
    assert.equal(cue.label,label)
    assert.equal(cue.image,'source')
  }
  assert.equal(detailAt(23200),null)
  assert.equal(detailAt(32400),null)
  assert.equal(detailAt(12500).label,'深棕格纹')
  assert.equal(detailAt(1800).label,'驼色格纹围巾')
})

test('red line moves from overview to close-up using media time, within photo bounds', () => {
  const wide = detailAt(20000)
  const close = detailAt(22500)
  assert(wide.width > close.width*2)
  assert.deepEqual(detailAt(22500),close)
  assert.equal(detailAt(20000,true).width,close.width)
  for (let ms=0;ms<32400;ms+=40) {
    const cue = detailAt(ms)
    if (!cue) continue
    const {x,y,width,image} = cue
    const height = width * .8
    assert(width>0 && x>=0 && y>=0 && x+width<=1)
    assert(y+height <= (image==='wear' ? 941/1672 : 1))
  }
})

test('C4 resumes without seeking a non-range response and rewinds only on a new run',()=>{
  // Chrome clamps even an assignment of the paused time to the only seekable point, zero.
  let position=0, seeks=0
  const video={...videoStub(),duration:32.4,ended:false,
    get currentTime(){return position},
    set currentTime(value){seeks++;position=0}
  }
  const take={video,cues:c4Cues}
  const bind=()=>bindTakes({play:()=>null},single,new Map([[0,take]]),{append(){}},assert.fail)
  const turn={step:single.chapters[0]}
  const player=bind()
  let track=player.play(c4Text,turn)
  for(const at of [8.61,15.42]){
    position=at
    track.stop()
    // A detached player can report a slightly different clock within one frame.
    const drift=at===8.61 ? 0 : .0002
    position+=drift
    player.play('回答问题。',{isReply:true})
    track=player.play(c4Text,turn)
    assert.equal(video.currentTime,at+drift)
  }
  assert.equal(seeks,0)
  track.stop()
  bind().play(c4Text,turn)
  assert.equal(video.currentTime,0)
  assert.equal(seeks,1)
})
