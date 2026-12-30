// A recorded take is atomic: its audio, lips and hands always share the media clock.
export function chapterFor(scene, text, turn) {
  if (!turn || turn.isReply) return -1
  const index = scene.chapters.indexOf(turn.step || turn.label)
  return scene.script[index] === text ? index : -1
}

export class RecordedTrack {
  constructor(video, length, fallback, clock = () => performance.now()) {
    this.video = video
    this.length = length
    this.fallback = fallback
    this.clock = clock
    this.time = 0
    this.attempt = 0
    this.pause(false)
  }

  pause(value) {
    if (this.stopped || this.replaced) return
    this.paused = value
    const token = ++this.attempt
    if (value) return this.video.pause()
    this.changed = this.clock()
    this.video.play().catch(() => {
      if (token === this.attempt) this.rejected = true
    })
  }

  yieldAtBoundary() {
    if (this.replaced) return this.replaced.yieldAtBoundary?.()
    if (!this.cues || this.stopped || this.cutAt != null) return
    const ms = this.video.currentTime * 1000
    const cue = this.cues.find(([,end]) => ms < end)
    if (cue && cue !== this.cues.at(-1)) this.cutAt = Math.max(ms, ms < cue[0] ? ms : cue[1])
  }

  // A timed caption is display-only. Never commit part of a recorded turn.
  get caption() {
    if (!this.cues || this.stopped) return
    const ms = this.video.currentTime * 1000
    return this.cues.find(([start,end]) => start <= ms && ms < end)?.[2] ?? ''
  }

  progress() {
    if (this.replaced) return this.replaced.progress()
    const { currentTime, duration, ended, error } = this.video
    if (currentTime !== this.time) {
      this.time = currentTime
      this.changed = this.clock()
    }
    const failed = !!error || this.rejected || (!ended && !this.paused && this.clock()-this.changed > 6000)
    // A blocked start can safely fall back. Never repeat a partially played line.
    if (failed && !this.time && !this.stopped) {
      this.stop()
      this.replaced = this.fallback()
      if (this.cutAt != null) this.replaced?.yieldAtBoundary?.()
      if (this.replaced) return this.replaced.progress()
    }
    if (failed) {
      this.partialFailure = this.time > 0
      this.stop()
    }
    const done = ended && !failed
    let visible = done ? this.length : Math.floor(this.length * Math.min(1, currentTime/duration))
    if (this.cues && !done) {
      visible = 0
      const ms = currentTime * 1000
      for (const [start,end,text] of this.cues) {
        if (ms < start) break
        const fraction = Math.min(1,(ms-start)/(end-start))
        visible += Math.ceil([...text].length * fraction)
      }
    }
    if (!failed && !done && this.cutAt != null && currentTime*1000 >= this.cutAt) {
      this.video.pause()
      return { visible, played:0, remaining:0, interrupted:true }
    }
    return { visible, played:done ? this.length : 0, remaining:Math.max(0,duration-currentTime)*1000, done, failed:!!failed }
  }

  stop() {
    if (this.replaced) return this.replaced.stop()
    if (this.stopped) return
    this.stopped = true
    this.attempt++
    this.video.pause()
    this.onStop?.(this.video.ended ? 0 : this.video.currentTime)
    this.video.remove()
  }
}

export function bindTakes(voice, scene, takes, stage, warn) {
  // One binding per rehearsal. Never transfer playheads to another rehearsal.
  const positions = new Map()
  let recording
  return {
    prepareLeadMs: voice.prepareLeadMs,
    prepare: voice.prepare?.bind(voice),
    discard: voice.discard?.bind(voice),
    play(text, turn) {
      const take = takes.get(chapterFor(scene,text,turn))
      if (!take) return voice.play(text,turn)
      const video = take.video
      // Reuse the paused clock. On a non-range HTTP response even seeking to
      // the current position can clamp Chrome back to the first frame.
      const position = positions.get(take) || 0
      // Ignore sub-frame clock drift on resume, but always rewind a new run.
      const drift = Math.abs(video.currentTime-position)
      if (position ? drift >= .04 : drift > 0) video.currentTime = position
      stage.append(video)
      recording = new RecordedTrack(video,[...text].length,() => {
        warn?.('视频未能播放，本段改用原讲解。')
        return voice.play(text,turn)
      })
      recording.cues = take.cues
      recording.onStop = time => positions.set(take,time)
      return recording
    },
    pause(value) {
      voice.pause(value)
      recording?.pause(value)
    }
  }
}

// Video metadata alone cannot distinguish a silent clip from a usable narration.
async function checkSound(file) {
  const context = new OfflineAudioContext(1, 1, 16000)
  const audio = await context.decodeAudioData(await file.arrayBuffer())
  for (let i = 0; i < audio.numberOfChannels; i++) {
    if (audio.getChannelData(i).some(sample => Math.abs(sample) > .001)) return
  }
  throw Error('未检测到有效原声，请检查音轨。')
}

export function installTakes(scene,stage) {
  const panel = document.getElementById('takes')
  const chapter = document.getElementById('takeChapter')
  const input = document.getElementById('takeFile')
  const remove = document.getElementById('dropTake')
  const add = document.getElementById('addTake')
  const notice = document.getElementById('takeNote')
  const takes = new Map()
  let busy = false, loading = false
  function refresh(message = '') {
    const i = chapter.selectedIndex
    const selected = takes.get(i)
    panel.querySelector('summary').textContent = '本地口播视频 · ' + takes.size + ' / ' + scene.chapters.length
    for (const [j,name] of scene.chapters.entries()) {
      chapter.options[j].textContent = (takes.has(j) ? '✓ ' : '') + (j+1) + '  ' + name
    }
    document.getElementById('takeScript').textContent = scene.script[i]
    notice.textContent = message || (selected ? selected.name + ' · ' + selected.video.duration.toFixed(1)+' 秒' : '本段使用默认画面')
    add.textContent = selected ? '替换视频' : '选取视频'
    chapter.disabled = add.disabled = busy || loading
    remove.disabled = busy || loading || !selected
  }
  for (const name of scene.chapters) chapter.add(new Option(name))
  chapter.onchange = () => refresh()
  function clear(i) {
    const take = takes.get(i)
    if (!take) return
    take.video.pause()
    take.video.removeAttribute('src')
    take.video.load()
    URL.revokeObjectURL(take.url)
    takes.delete(i)
  }
  remove.onclick = () => { clear(chapter.selectedIndex); refresh() }
  add.onclick = () => input.click()
  input.onchange = async () => {
    const file = input.files[0]
    input.value = ''
    if (!file || busy || loading) return
    const i = chapter.selectedIndex
    loading = true
    refresh('正在检查本地视频…')
    const video = document.createElement('video')
    video.className = 'recordedTake'
    video.setAttribute('aria-label',scene.chapters[i]+' · 本地口播视频')
    video.playsInline = true
    video.preload = 'auto'
    const url = URL.createObjectURL(file)
    let timer, message
    try {
      await new Promise((resolve,reject) => {
        timer = setTimeout(reject,12000)
        video.onloadeddata = resolve
        video.onerror = reject
        video.src = url
      })
      if (busy || !video.videoWidth || !(video.duration > 0 && Number.isFinite(video.duration))) throw Error()
      clearTimeout(timer)
      // Decoding uses the entire file in memory. Bound the cost per chapter.
      if (file.size > 256 * 1024 * 1024 || video.duration > 180) {
        message = '请选取 3 分钟以内、不超过 256 MB 的单章视频。'
        throw Error()
      }
      try {
        await checkSound(file)
      } catch (error) {
        message = '未检测到可解码的原声，请检查音轨。'
        throw error
      }
      if (busy) throw Error()
      clear(i)
      takes.set(i,{ video, url, name:file.name })
    } catch {
      URL.revokeObjectURL(url)
      message ||= busy ? '试播已开始，本次选择未生效。' : '无法读取视频，请使用浏览器可播放的 MP4 或 WebM。'
    } finally {
      clearTimeout(timer)
      video.onloadeddata = video.onerror = null
      loading = false
      refresh(message)
    }
  }
  refresh()
  return {
    bind: voice => bindTakes(voice,scene,takes,stage,message => { notice.textContent = message }),
    update(sim) {
      panel.hidden = sim.scene !== scene
      const active = sim.phase === 'live' || sim.phase === 'paused'
      if (busy !== active) {
        busy = active
        refresh()
      }
    }
  }
}
