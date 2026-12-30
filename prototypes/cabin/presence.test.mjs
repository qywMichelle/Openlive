import test from 'node:test'
import assert from 'node:assert/strict'
import {alignMotion,composition,envelope,installPresence,unpackMotion} from './presence.mjs'

function fixture() {
  const bytes = new Uint8Array(4+810*10)
  bytes.set([79,76,77,49])
  for (let i=0;i<810;i++) bytes.set([4,0,0,0,0,4,255,216,255,217],4+i*10)
  return bytes
}

test('a motion pack has exactly 810 framed images with no trailing data',()=>{
  const bytes = fixture()
  const {images,levels} = unpackMotion(bytes.buffer)
  assert.equal(images.length,810)
  assert.equal(images[0].size,4)
  assert.equal(levels.length,810)
  assert.throws(()=>unpackMotion(bytes.buffer.slice(0,-1)))
  assert.throws(()=>unpackMotion(new Uint8Array([...bytes,0]).buffer))
  bytes[9]=255
  assert.throws(()=>unpackMotion(bytes.buffer))
})

test('use 40 ms of actual samples per pose, including a partial tail',()=>{
  const pcm=new Float32Array(1921)
  pcm.fill(.2,960,1920)
  const levels=envelope({sampleRate:24000,getChannelData:()=>pcm})
  assert.deepEqual(levels,[0,1,0])
  assert.deepEqual([...alignMotion([1,1,0,1,0,1],levels,null,2)],[2,3,4])
})

test('stay continuous across buffers and bound speed, including near the end of C4',()=>{
  const source=Array.from({length:810},(_,i)=>.5+.5*Math.sin(i))
  const target=source.slice(40,156).reverse()
  for(const prev of [null,4,670,809]){
    const path=alignMotion(source,target,prev)
    assert.equal(path.length,target.length)
    if (prev===4||prev===670)assert.equal(path[0],prev+1)
    for(let i=1;i<path.length;i++){
      const diff=path[i]-path[i-1]
      assert(path[i]<810 && diff>=0 && diff<=2)
      if(i%2===0)assert.equal(diff,1)
    }
  }
  assert.equal(alignMotion(source,Array(401).fill(0)),null)
})

test('product questions and handoffs keep their shot even between turns',()=>{
  assert.equal(composition({step:'配色观察'},'auto','hold'),'main')
  assert.equal(composition({isReply:true},'auto','hold'),'corner')
  assert.equal(composition(null,'auto','hold',false,'main'),'main')
  assert.equal(composition({isReply:true},'auto','label',true,'corner'),'main')
  assert.equal(composition({isReply:true},'label','label',true,'main'),'corner')
  assert.equal(composition({isReply:true},'auto','label',false,'main'),'corner')
  assert.equal(composition(null,'auto','hold',null,'corner'),'corner')
  assert.equal(composition({step:'围法比较'},'auto','model'),'corner')
  assert.equal(composition({},'label','label'),'corner')
})

test('accept one slow decode but drop late frames on pause, cut and cloud handoff',async t=>{
  let next,finish
  const drawn=[]
  const saved={}
  function stub(name,value) {
    saved[name]=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
  }
  t.after(()=>{
    for(const [name,prop] of Object.entries(saved)){
      if(prop)Object.defineProperty(globalThis,name,prop)
      else delete globalThis[name]
    }
  })
  stub('document',{createElement:()=>({dataset:{},setAttribute(){},getContext:()=>({drawImage:f=>drawn.push(f.id)})})})
  stub('requestAnimationFrame',fn=>{next=fn;return 1})
  stub('cancelAnimationFrame',()=>{})
  stub('fetch',async()=>new Response(fixture()))
  stub('createImageBitmap',async()=>({id:'still',close(){}}))
  const host=installPresence({append(){}},{prepend(){}},()=>{})
  await host.load()
  const context={currentTime:0}
  const part={start:0,until:2,buffer:{sampleRate:24000,duration:2,getChannelData:()=>new Float32Array(48000)}}
  const sim={phase:'live',current:{track:{parts:[part],output:{context}}}}
  stub('createImageBitmap',()=>new Promise(resolve=>{finish=id=>resolve({id,close(){}})}))
  host.show(sim,'main')
  context.currentTime=.075
  next()
  finish('late')
  await Promise.resolve()
  assert.deepEqual(drawn,['still','late'])
  for(const action of ['pause','turn','cloud','end']){
    context.currentTime+=.2
    sim.phase='live'
    host.show(sim,'main')
    next()
    if(action==='pause'){sim.phase='paused';host.show(sim,'main')}
    if(action==='turn')sim.current={...sim.current}
    if(action==='cloud')host.show(sim,'corner',{id:'cloud',height:384,width:704})
    if(action==='end')host.show(null,null)
    finish(action+'-expired')
    await Promise.resolve()
  }
  assert.deepEqual(drawn,['still','late','cloud'])
})
