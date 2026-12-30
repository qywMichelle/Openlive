// A new track per utterance isolates stale fetch completions and stop-induced ended events.
export class VoiceOutput {
  constructor(clips = null, short = false) {
    this.short = short
    this.clips = clips
    this.context = new AudioContext()
    this.analyser = this.context.createAnalyser()
    this.analyser.fftSize = 1024
    this.analyser.connect(this.context.destination)
    this.frame = new Float32Array(this.analyser.fftSize)
    this.context.onstatechange = () => this.watchContext()
    this.pause(false)
  }

  level() {
    if (!this.active || this.context.state !== 'running') return 0
    this.analyser.getFloatTimeDomainData(this.frame)
    let sum = 0
    for (const x of this.frame) sum += x * x
    return Math.min(1, Math.max(0, Math.sqrt(sum / this.frame.length) - .004) * 14)
  }

  // Only one silent track. Decoded buffers acquire a start time on promotion.
  prepare(text) {
    this.discard()
    if (!this.short || this.clips) return
    this.next = {text, track:new SpeechTrack(this,text,true)}
  }

  discard() {
    this.next?.track.stop()
    this.next = null
  }

  play(text) {
    if (this.clips && !Object.hasOwn(this.clips, text)) return null
    let track
    if (this.next?.text === text && !this.next.track.failed) {
      track = this.next.track
      this.next = null
      track.activate()
    } else {
      this.discard()
      track = new SpeechTrack(this, text)
    }
    this.active = track
    this.watchContext()
    return track
  }

  watchContext() {
    clearTimeout(this.timer)
    if (this.paused || !this.active || this.context.state === 'running') return
    this.timer = setTimeout(() => {
      if (!this.paused && this.context.state !== 'running') this.active?.fail()
    }, 4000)
  }

  pause(paused) {
    this.paused = paused
    this.watchContext()
    const track = this.active
    const action = paused ? this.context.suspend() : this.context.resume()
    action.catch(() => track?.fail())
  }

  dispose() {
    this.discard()
    clearTimeout(this.timer)
    this.active?.stop()
    this.context.onstatechange = null
    this.context.close().catch(() => {})
  }
}

class SpeechTrack {
  constructor(output, text, silent = false) {
    this.silent = silent
    this.output = output
    this.frames = output.short && output.allowFrames?.() !== false ? output.frames : null
    this.controller = new AbortController()
    this.sources = new Set()
    this.parts = []
    this.length = [...text].length
    this.read(text).catch(() => this.fail())
  }

  async read(text) {
    const signal = this.controller.signal
    const res = this.output.clips ? new Response(this.output.clips[text]) : await fetch('./api/speech', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OpenLive': 'studio',
        ...(this.frames ? {'X-OpenLive-Frames':'1'} : {}),
        ...(this.output.short ? {'X-OpenLive-Cadence':'cabin'} : {}) },
      body: JSON.stringify({ text }), signal: AbortSignal.any([signal, AbortSignal.timeout(180000)])
    })
    if (!res.ok) throw Error('Speech unavailable')
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let data = ''
    while (!signal.aborted) {
      const { done, value } = await reader.read()
      if (done) break
      data += value
      const lines = data.split('\n')
      data = lines.pop()
      for (const line of lines) {
        if (signal.aborted) return
        const item = JSON.parse(line)
        if (item.done && this.parts.length && this.parts.at(-1).end === this.length) {
          this.complete = true
          return
        }
        this.schedule(item)
      }
    }
    if (!signal.aborted) throw Error('Truncated speech')
  }

  schedule({ rate, pcm, start: offset, end, frame_id }) {
    const last = this.parts.at(-1)
    const from = last?.end || 0
    if (offset !== from || !Number.isInteger(end) || end <= from || end > this.length ||
        !Number.isInteger(rate) || rate < 8000 || rate > 96000) throw Error('Invalid segment')
    const raw = atob(pcm)
    if (!raw.length || raw.length % 2 || raw.length > rate * 120) throw Error('Invalid samples')
    const { context } = this.output
    const buffer = context.createBuffer(1, raw.length / 2, rate)
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) {
      const value = raw.charCodeAt(2*i) | (raw.charCodeAt(2*i+1) << 8)
      samples[i] = (value << 16 >> 16) / 32768
    }
    const part = {from,end,buffer,frame_id}
    this.parts.push(part)
    if (!this.silent) this.start(part,last)
    if (this.parts.length <= (this.silent ? 1 : 2)) this.prepareFrames(part)
  }

  prepareFrames(part) {
    if (!part?.frame_id || !this.frames || part.buffer.sampleRate !== 24000) return
    const id = part.frame_id
    part.frame_id = null
    part.visual = this.frames(id,part.buffer.length)
  }

  releaseFrames(part) {
    part.visual?.close()
    part.visual = null
  }

  activate() {
    this.silent = false
    this.parts.forEach((part,i)=>this.start(part,this.parts[i-1]))
  }

  start(part,last) {
    const {context, analyser} = this.output
    const {buffer} = part
    const start = Math.max(context.currentTime + .02, last?.until || 0)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(analyser)
    this.sources.add(source)
    source.onended = () => {
      source.disconnect()
      this.sources.delete(source)
    }
    source.start(start)
    Object.assign(part,{source,start,until:start+buffer.duration})
  }

  yieldAtBoundary() {
    if (this.yieldAt != null || this.failed) return
    // Already queued sources must not leak a syllable past the agreed boundary.
    const now = this.output.context.currentTime
    const active = this.parts.find(p => p.start <= now && p.until > now)
    if (active?.end === this.length || this.parts.at(-1)?.until <= now &&
        this.parts.at(-1)?.end === this.length) return
    this.controller.abort()
    this.yieldAt = active?.until ?? now
    for (const part of this.parts) if (part.start > now) {
      part.source.stop()
      this.releaseFrames(part)
    }
    this.parts = this.parts.filter(part => part.start <= now)
  }

  get frame() {
    if (this.stoppedAt != null || this.silent) return null
    const now = this.output.context.currentTime
    const part = this.parts.find(p => p.start <= now && now < p.until)
    return part?.visual?.frame(now - part.start)
  }

  progress() {
    const now = this.stoppedAt ?? this.output.context.currentTime
    const part = this.parts.find(p => p.until > now)
    if (this.frames && this.stoppedAt == null) {
      for (const p of this.parts) if (p.visual && p.until <= now) this.releaseFrames(p)
      if (part) {
        this.prepareFrames(part)
        this.prepareFrames(this.parts[this.parts.indexOf(part)+1])
      }
    }
    const played = part ? part.from : this.parts.at(-1)?.end || 0
    let visible = played
    if (part && now >= part.start) {
      visible += 1 + Math.floor((part.end - part.from) * (now - part.start) / (part.until - part.start))
    }
    const remaining = Math.max(0, (this.parts.at(-1)?.until - now) * 1000 || 0)
    const done = this.complete && !this.sources.size && !remaining && !this.controller.signal.aborted
    return { visible, played, remaining, done, failed: this.failed,
      interrupted: this.yieldAt != null && now >= this.yieldAt }
  }

  fail() {
    if (this.controller.signal.aborted) return
    this.failed = true
    this.stop()
  }

  stop() {
    this.stoppedAt ??= this.output.context.currentTime
    this.controller.abort()
    if (this.output.active === this) this.output.active = null
    for (const source of this.sources) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    this.sources.clear()
    for (const part of this.parts) this.releaseFrames(part)
  }
}
