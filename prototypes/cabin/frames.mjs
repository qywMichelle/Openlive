// The loopback bridge validates the OLV1 echo and forwards only length-prefixed JPEGs.
async function* packets(body, count) {
  const reader = body.getReader()
  let bytes = new Uint8Array(4), filled = 0, prefix = true
  try {
    while (count) {
      const {value, done} = await reader.read()
      if (done) throw Error('Incomplete frames')
      for (let i = 0; i < value.length;) {
        const n = Math.min(value.length - i, bytes.length - filled)
        bytes.set(value.subarray(i,i+n),filled)
        filled += n
        i += n
        if (filled !== bytes.length) continue
        if (prefix) {
          const size = new DataView(bytes.buffer).getUint32(0)
          if (size < 4 || size > 131072) throw Error('Invalid JPEG size')
          bytes = new Uint8Array(size)
        } else {
          yield bytes
          if (!--count) return
          bytes = new Uint8Array(4)
        }
        prefix = !prefix
        filled = 0
      }
    }
  } finally {
    reader.cancel().catch(()=>{})
  }
}

export function cabinFrames(id, samples) {
  if (!/^[a-f0-9]{32}$/.test(id) || !(samples > 0 && samples <= 153600)) return null
  const controller = new AbortController()
  const queue = new Map()
  let target = 0, shown = -1, image, decoding = false

  function close() {
    controller.abort()
    image?.close()
    image = null
    queue.clear()
  }

  // Decode at most one frame at a time. Skip frames already behind the audio clock.
  async function decode() {
    if (decoding || controller.signal.aborted) return
    let index = target
    while (index > shown && index >= target-2 && !queue.has(index)) index--
    if (index <= shown || !queue.has(index)) return
    decoding = true
    try {
      const next = await createImageBitmap(new Blob([queue.get(index)],{type:'image/jpeg'}))
      if (controller.signal.aborted || next.width !== 704 || next.height !== 384) {
        next.close()
        close()
        return
      }
      image?.close()
      image = next
      shown = index
      for (const key of queue.keys()) if (key <= shown) queue.delete(key)
    } catch {
      close()
    } finally {
      decoding = false
    }
  }

  async function read() {
    const response = await fetch('./api/cabin/frames/'+id, {
      method:'POST', headers:{'X-OpenLive':'studio'}, mode:'same-origin', redirect:'error',
      signal:controller.signal
    })
    if (!response.ok) throw Error('Frames unavailable')
    let index = 0
    for await (const bytes of packets(response.body,Math.ceil(samples/960))) {
      if (controller.signal.aborted) return
      if (index >= target-2) queue.set(index,bytes)
      if (index++ === target) decode()
    }
  }
  read().catch(close)
  return {
    close,
    frame(seconds) {
      target = Math.floor(seconds*25)
      for (const key of queue.keys()) if (key < target-2) queue.delete(key)
      decode()
      return shown <= target && target-shown <= 2 ? image : null
    }
  }
}
