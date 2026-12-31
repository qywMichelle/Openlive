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

  play(text,turn) {
    if (this.clips && !Object.hasOwn(this.clips, text)) return null
    let track
    if (turn?.returning) {
      // Keep the prepared narration muted until the host finishes the segue.
      track = new SpeechTrack(this,text,false,turn)
    } else if (this.next?.text === text && !this.next.track.failed && !turn?.isReply &&
        this.allowFrames?.() !== false) {
      track = this.next.track
      this.next = null
      track.activate()
    } else {
      this.discard()
      track = new SpeechTrack(this, text, false, turn?.isReply ? turn : null)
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
    if (track) track.lastAudioTime = undefined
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

// Natural interruptions stop on a synthesis boundary. Reuse that exact suffix
// and its original media clock. Never guess an offset from character counts.
function programClip(clips,text) {
  if (!clips) return
  if (clips.has(text)) return clips.get(text)
  for (const [line,clip] of clips) {
    if (!line.endsWith(text)) continue
    const skip=[...line].length-[...text].length
    const parts=clip.audio.trim().split('\n').map(JSON.parse)
    let offset=0
    for (const [index,part] of parts.entries()) {
      if (part.done) break
      if (part.start===skip) {
        const rest=parts.slice(index).map(p=>JSON.stringify(p.done ? p :
          {...p,start:p.start-skip,end:p.end-skip}))
        return {audio:rest.join('\n')+'\n',movie:clip.movie,offset}
      }
      offset+=atob(part.pcm).length/(2*part.rate)
    }
  }
}

class SpeechTrack {
  constructor(output, text, silent = false, reply = null) {
    this.silent = silent
    this.output = output
    // Only a silent preview of an upcoming host beat may request a visual.
    this.frames = silent && output.short && output.allowFrames?.() !== false ? output.frames : null
    this.prefixSeconds = 0
    this.controller = new AbortController()
    this.sources = new Set()
    this.parts = []
    this.length = [...text].length
    if (!reply) this.programClip = programClip(output.programClips,text)
    this.speak(text,reply).catch(() => this.fail())
  }

  async speak(text,turn) {
    // Keep a single playhead and receipt. Each stream has its own character
    // offsets and size limit. A cached answer can follow a synthesized lead.
    const lead = turn?.lead || ''
    if (lead) {
      await this.read(lead,this.output.replyClip?.(lead,turn),0)
      if (this.controller.signal.aborted) return
    }
    const answer = text.slice(lead.length)
    await this.read(answer,turn && this.output.replyClip?.(answer,turn),[...lead].length)
    if (!this.controller.signal.aborted) this.complete = true
  }

  async read(text,reply,base) {
    const limit = base + [...text].length
    const signal = this.controller.signal
    if (this.programClip) reply = this.programClip.audio
    const res = reply || this.output.clips ? new Response(reply || this.output.clips[text]) : await fetch('./api/speech', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OpenLive': 'studio',
        ...(this.frames ? {'X-OpenLive-Frames':'prepare'} : {}),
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
        if (item.done && this.parts.at(-1)?.end === limit) return
        if (!Number.isInteger(item.start) || !Number.isInteger(item.end) || base+item.end > limit) {
          throw Error('Invalid stream offsets')
        }
        this.schedule({...item,start:base+item.start,end:base+item.end})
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
    if (this.frames && this.silent && !this.requested && frame_id && rate === 24000) {
      // The warm service is single-flight. Pick one phrase with enough lead time.
      const runway = this.prefixSeconds + (this.output.leadSeconds?.() || 0)
      // AVA-22 took 4.8 s for 0.94 s of audio and 13.55 s for 6.35 s.
      if (runway >= 3.25 + 1.7 * buffer.duration) {
        this.requested = true
        this.prepareFrames(part)
      }
    }
    // Optional local motion must never turn a valid audio buffer into a failed track.
    try { this.output.prepareMotion?.(part,last) } catch { /* keep the audio */ }
    this.prefixSeconds += buffer.duration
  }

  prepareFrames(part) {
    try {
      const visual = this.frames(part.frame_id,part.buffer.length)
      if (!visual) return
      part.visual = visual
      visual.prepared.then(ok => {
        if (part.visual !== visual) return
        const now = this.output.context.currentTime
        if (!ok || (part.start != null && now >= part.start)) this.releaseFrames(part)
        else part.ready = true
      }).catch(()=>this.releaseFrames(part))
    } catch {
      this.releaseFrames(part)
    }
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
    return part?.ready ? part.visual?.frame(now - part.start) : null
  }

  progress(wallMs = performance.now()) {
    const now = this.stoppedAt ?? this.output.context.currentTime
    const part = this.parts.find(p => p.until > now)
    // Some devices report "running" with a frozen Web Audio clock.
    // Don't charge synthesis time, paused time or a muted preview.
    if (!part || this.output.paused || this.silent || this.stoppedAt != null) {
      this.lastAudioTime = undefined
    } else if (now !== this.lastAudioTime) {
      this.lastAudioTime = now
      this.advancedAt = wallMs
    } else if (wallMs-this.advancedAt >= 4000) {
      this.failed = true
      this.stop()
    }
    if (this.frames && this.stoppedAt == null) {
      for (const p of this.parts) {
        if (p.visual && (p.until <= now || (p.start <= now && !p.ready))) this.releaseFrames(p)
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
