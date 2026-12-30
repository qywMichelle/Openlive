import test from 'node:test'
import assert from 'node:assert/strict'
import {cabinFrames} from './frames.mjs'

const id = 'abc12345'.repeat(4)
const tick = () => new Promise(resolve=>setImmediate(resolve))
const packet = i => [0,0,0,4,i,0,0,0]
function setup(t, decode, prefetch = false) {
  let stream, signal
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(url,'./api/cabin/frames/'+id)
    assert.equal(options.method,'POST')
    assert.equal(options.body,undefined)
    signal = options.signal
    return new Response(new ReadableStream({start(c){stream=c}}))
  })
  const saved = globalThis.createImageBitmap
  globalThis.createImageBitmap = decode
  t.after(()=>{globalThis.createImageBitmap=saved})
  const film = cabinFrames(id,960*5,prefetch)
  return {film,signal,stream}
}

test('OLV1 frames tolerate fragmented transport, skip late data and follow the audio clock',async t=>{
  const {film,signal,stream}=setup(t,async blob=>({
    width:704,height:384,n:new Uint8Array(await blob.arrayBuffer())[0],close(){this.closed=true}
  }))
  stream.enqueue(Uint8Array.of(0,0))
  await tick()
  assert(!film.frame(0))
  stream.enqueue(Uint8Array.from([...packet(0).slice(2),...packet(1),...packet(2)]))
  await tick()
  const first=film.frame(0)
  assert.equal(first.n,0)
  assert.equal(film.frame(0),first)
  assert(!film.frame(.16))
  stream.enqueue(Uint8Array.from([...packet(3),...packet(4)]))
  await tick()
  const last=film.frame(.16)
  assert.equal(last.n,4)
  assert(first.closed)
  film.close()
  assert(signal.aborted && last.closed)
  assert(!film.frame(.16))
})

test('late decode after interruption is discarded',async t=>{
  let resolve,closed=false
  const {film,stream}=setup(t,()=>new Promise(r=>{resolve=r}))
  stream.enqueue(Uint8Array.from(packet(0)))
  await tick()
  film.close()
  resolve({width:704,height:384,close(){closed=true}})
  await tick()
  assert(closed)
  assert(!film.frame(0))
})

test('invalid ids, oversized frames, broken streams and invalid JPEGs never produce visuals',async t=>{
  assert.equal(cabinFrames('../fake',960),null)
  assert.equal(cabinFrames(id,153601),null)
  for (const bytes of [[0,2,0,1],[0,0],packet(0)]) {
    await t.test(String(bytes.length),async sub=>{
      const {film,signal,stream}=setup(sub,async()=>{throw Error('bad JPEG')})
      stream.enqueue(Uint8Array.from(bytes))
      if (bytes.length===2) stream.close()
      await tick()
      assert(signal.aborted)
      assert(!film.frame(0))
    })
  }
})

test('a prefetch is invisible until every frame has decoded',async t=>{
  const {film,stream}=setup(t,async blob=>({
    width:704,height:384,n:new Uint8Array(await blob.arrayBuffer())[0],close(){}
  }),true)
  stream.enqueue(Uint8Array.from(packet(0)))
  await tick()
  assert(!film.frame(0))
  stream.enqueue(Uint8Array.from([1,2,3,4].flatMap(packet)))
  assert.equal(await film.prepared,true)
  assert.equal(film.frame(0).n,0)
  film.close()
  assert(!film.frame(0))
})

test('one bad JPEG or a truncated response invalidates the whole prepared phrase',async t=>{
  for(const truncated of [true,false]) await t.test(String(truncated),async child=>{
    const {film,stream}=setup(child,async blob=>{
      const n=new Uint8Array(await blob.arrayBuffer())[0]
      if(n===3)throw Error('bad JPEG')
      return {width:704,height:384,close(){}}
    },true)
    stream.enqueue(Uint8Array.from((truncated?[0,1]:[0,1,2,3,4]).flatMap(packet)))
    stream.close()
    assert.equal(await film.prepared,false)
    assert(!film.frame(0))
  })
})
