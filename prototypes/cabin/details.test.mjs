import test from 'node:test'
import assert from 'node:assert/strict'
import { LiveDetails } from './details.mjs'
import { hostShot } from './host.mjs'

test('use only played words, then zoom, freeze and close on a topic change',()=>{
  const d=new LiveDetails()
  const turn={letters:[...'先往下看流苏，手里拎着包时最好让两边自然垂在身前，接着看看标签的位置。']}
  assert.equal(d.update(turn,'先往下看',0),null)
  const wide=d.update(turn,'先往下看流苏',400)
  assert.equal(wide.label,'流苏配色')
  const close=d.update(turn,'先往下看流苏，手里拎着包',1950)
  assert(close.width<wide.width)
  assert.deepEqual(d.update(turn,'先往下看流苏，手里拎着包',1950),close)
  assert.equal(d.update(turn,'先往下看流苏，手里拎着包时最好让两边自然垂在身前',4500),null)
  assert.equal(d.update(turn,'先往下看流苏，手里拎着包时最好让两边自然垂在身前',5500),null)
})

test('short cues do not flicker, and a repeated mention extends a close-up',()=>{
  const d=new LiveDetails(), turn={}
  const a='红线', b=a+'的旁边是格子'
  assert.equal(d.update(turn,a,0).label,'红线细节')
  assert.equal(d.update(turn,b,900).label,'红线细节')
  assert.equal(d.update(turn,b,1800).label,'深棕格纹')
  assert.equal(d.update(turn,b+'，再看格子',6300).label,'深棕格纹')
  assert.equal(d.update(turn,b+'，再看格子',10800),null)
  assert.equal(d.update(turn,b+'，再看格子',12000),null)
  assert.equal(d.update({letters:[...'最后是红线。']},'最后是红线',12300),null)
})

test('next turn, interruptions, manual control and unrelated replies start without a stale cue',()=>{
  const d=new LiveDetails()
  const t={}
  assert.equal(d.update(t,'浅驼色',0).label,'浅驼底色')
  assert.equal(d.update({},'没有售价或购买链接。',20),null)
  assert.equal(d.update({},'看标签',50).label,'下摆标签')
  assert.equal(d.update(null,'',80),null)
  assert.equal(d.update(t,'',100),null)
  assert.equal(d.update(t,'回来看领口',120).image,'wear')
  assert.equal(d.update(t,'回来看',200),null)
})

test('six crops remain within the source photos and honour reduced motion',()=>{
  for (const line of ['细红线','驼色底','格纹','流苏','标签','领口']){
    const d=new LiveDetails(), turn={}
    const wide=d.update(turn,line,0)
    const end=d.update(turn,line,1500)
    assert.deepEqual(new LiveDetails().update({},line,0,true),end)
    for (const c of [wide,end]) {
      assert(c.x>=0 && c.y>=0 && c.x+c.width<=1)
      assert(c.y+c.width*.8<=(c.image==='wear'?941/1672:1))
    }
  }
})

test('keep the main shot steady with automatic insets, restore full shots when off',()=>{
  const t={step:'流苏与下摆'}
  assert.equal(hostShot(t,'',true),hostShot(t,'看右下角的标签',true))
  assert.equal(hostShot(t,'看标签',false),'label')
  assert.equal(hostShot({step:'围法比较'},'流苏',true),'model')
})
