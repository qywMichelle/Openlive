// Optional QA runner. All media and service replies are generated locally.
const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const { createHash } = require('node:crypto')
const { readFileSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createInterface } = require('node:readline')
const { chromium } = require('playwright-core')
const root = join(__dirname, '../../..')
const [first] = require(join(root, 'docs/tasks/ava-01-cabin-media.json'))
const start = first.steps[0][1]
const ms = first.steps[1][1].duration_ms

function makeClips() {
  const dir = mkdtempSync(join(tmpdir(), 'cabin-probe-'))
  const url = data => 'data:video/mp4;base64,' + data.toString('base64')
  try {
    execFileSync(process.env.PYTHON || 'python3', [
      '-B', join(__dirname, '../fixtures/build.py'), '--out', dir
    ])
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
    assert.equal(manifest.version, start.version)
    assert.deepEqual(Object.keys(manifest.clips).sort(), ['clip-t1', 'clip-t2'])
    const clips = {}
    for (const id of ['clip-t1', 'clip-t2']) {
      const item = manifest.clips[id]
      assert.equal(item.file, id + '.mp4')
      assert.equal(item.duration_ms, ms)
      assert.equal(item.audio_owner, 'media')
      const data = readFileSync(join(dir, item.file))
      assert.equal(createHash('sha256').update(data).digest('hex'), item.sha256)
      clips[id] = url(data)
    }
    // Negative control with the right picture but the other turn's audio.
    const mixed = join(dir, 'mixed.mp4')
    execFileSync('ffmpeg', [
      '-nostdin', '-v', 'error', '-i', join(dir, 'clip-t1.mp4'), '-i', join(dir, 'clip-t2.mp4'),
      '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', mixed
    ])
    return { clips, mixed:url(readFileSync(mixed)) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function sample(page) {
  await page.waitForFunction(() => {
    const p = window.player
    return p.video.currentTime > .2 && p.frames > 0 && p.hasSignal()
  })
  return page.evaluate(() => window.player.measure())
}

// Independent of the returned ID and manifest.
function checkSignal({ rgb, hz }, turn) {
  const expected = turn === 't1' ? [255, 0, 0] : [0, 0, 255]
  assert(rgb.every((v, i) => Math.abs(v - expected[i]) < 20), 'wrong picture: ' + rgb)
  assert(Number.isFinite(hz), 'no tone')
  assert(Math.abs(hz - (turn === 't1' ? 440 : 880)) < 5, 'wrong tone: ' + Math.round(hz))
  return { rgb, hz:Math.round(hz) }
}

async function observe(page, turn) {
  return checkSignal(await sample(page), turn)
}

async function exercise(page, rpc, session_id) {
  const replace = session_id !== 'resume'
  const interrupt = session_id === 'interrupt'
  const ids = { version: start.version, session_id }
  const submit = (turn_id, type, seq, extra = {}) =>
    rpc('submit', { ...extra, ...ids, turn_id, type, seq })
  const begin = id => submit(id, 'turn.start', 1, start)
  await page.evaluate(id => window.init(id), session_id)
  const receive = msg => page.evaluate(data => window.receive(data), msg)
  const id = replace ? 't2' : 't1'
  let seq = 0
  const report = async (type, played_ms) => {
    const [result, active] = await submit(id, 'playback.' + type, ++seq, { played_ms })
    assert.equal(result, 'accept')
    assert.equal(active, type === 'ended' ? 0 : 1)
  }

  assert.deepEqual(await begin('t1'), ['accept', 1])
  const [[old]] = await rpc('advance', 30)
  assert.equal(old.type, 'turn.ready')
  const time = () => page.evaluate(() => Math.round(window.player.video.currentTime * 1000))
  let ready = old, ack
  if (replace) {
    if (interrupt) {
      assert.equal(await receive(old), 'accept')
      await observe(page, 't1')
      const played_ms = await time()
      assert.deepEqual(await submit('t1', 'playback.progress', 1, { played_ms }), ['accept', 1])
    }
    // Retire locally before submitting cancel, even when the old ready is still in transit.
    await page.evaluate(() => window.retire())
    assert.equal(await page.locator('video').count(), 0)
    if (interrupt) {
      assert(await page.evaluate(() => window.retired.paused && !window.retired.isConnected))
    }
    assert.deepEqual(await submit('t1', 'turn.cancel', 2), ['accept', 0])
    await page.evaluate(() => { window.player.turn = 't2' })
    assert.deepEqual(await begin('t2'), ['accept', 1])
    if (session_id === 'pending') {
      assert.equal(await receive(old), 'ignore')
      assert.equal(await receive({ ...old, session_id:'foreign', turn_id:'t2', media_id:'clip-t2' }), 'ignore')
      assert.equal(await page.locator('video').count(), 0)
    }
    const [messages] = await rpc('advance', 30)
    assert.equal(messages.length, 2)
    ack = messages[0]
    ready = messages[1]
    assert.equal(ack.type, 'turn.cancelled')
    assert.equal(ack.turn_id, 't1')
    assert.equal(ack.session_id, session_id)
    assert.equal(ready.turn_id, 't2')
  }
  assert.equal(ready.media_id, 'clip-' + id)
  assert.equal(ready.audio_owner, 'media')
  assert.equal(ready.duration_ms, ms)
  assert.equal(await receive(ready), 'accept')
  await observe(page, id)
  await report('progress', await time())
  let before, after
  if (replace) {
    await page.waitForFunction(() => window.player.video.currentTime >= .9 && window.player.hasSignal())
    before = await time()
    await report('progress', before)
    await page.evaluate(() => {
      const p = window.player
      window.checkpoint = { node:p.video, frames:p.frames, at:p.video.currentTime }
    })
    assert.equal(await receive(old), 'ignore')
    assert.equal(await receive(ack), 'ignore')
    assert.equal(await receive(old), 'ignore')
    assert.equal(await receive(ready), 'ignore')
    assert.deepEqual(await submit('t1', 'playback.ended', interrupt ? 2 : 1, { played_ms:ms }), ['ignore', 1])
    await page.waitForFunction(() => {
      const p = window.player, check = window.checkpoint
      return p.video === check.node && p.video.currentTime > check.at + .16 &&
        p.frames > check.frames && p.hasSignal() && !p.video.paused
    })
    after = await time()
    assert(after > before && after < ms)
  } else {
    await page.waitForFunction(() => window.player.video.currentTime >= .45)
    await page.evaluate(() => window.player.track.pause(true))
    before = await time()
    await report('paused', before)
    await page.waitForTimeout(150)
    after = await time()
    assert.equal(after, before)
    assert(await page.evaluate(() => window.player.video.paused))
    const resumeAt = await page.evaluate(() => {
      const p = window.player
      p.track.pause(false)
      return Math.round(p.video.currentTime * 1000)
    })
    assert.equal(resumeAt, after)
    await report('resumed', resumeAt)
    await page.waitForFunction(t => !window.player.video.paused &&
      window.player.video.currentTime * 1000 > t + 160 && window.player.hasSignal(), after)
  }
  const signal = await observe(page, id)
  assert.equal(await page.locator('video').count(), 1)
  await page.waitForFunction(() => window.player.video.ended)
  assert.equal(await time(), ms)
  assert.deepEqual(await page.evaluate(() => {
    const p = window.player
    return [p.track.progress().done, p.started, document.querySelectorAll('video').length,
      p.video.getVideoPlaybackQuality().totalVideoFrames > 0, p.video.dataset.id]
  }), [true, interrupt ? 2 : 1, 1, true, ready.media_id])
  await report('ended', ms)
  await page.evaluate(() => window.retire())
  assert.equal(await receive(ready), 'ignore')
  assert.equal(await page.locator('video').count(), 0)
  assert.deepEqual(await rpc('advance', 100), [[], 0])
  assert.deepEqual(await rpc('release', session_id), [0, 0])
  console.log(session_id, { before, after, completed:id, ended:ms, ...signal })
}

async function main() {
  const { clips, mixed } = makeClips()
  const source = readFileSync(join(root, 'prototypes/cabin/takes.mjs')).toString('base64')
  const browser = await chromium.launch({ executablePath:process.env.CHROME,
    args:['--autoplay-policy=no-user-gesture-required', '--disable-background-networking'] })
  const child = spawn(process.env.PYTHON || 'python3', ['-B', join(__dirname,'bridge.py')],
    { stdio:['pipe','pipe','inherit'] })
  const lines = createInterface({ input:child.stdout })[Symbol.asyncIterator]()
  async function rpc(command, value) {
    child.stdin.write(JSON.stringify([command, value]) + '\n')
    const { value:line, done } = await lines.next()
    assert(!done, 'MediaMock disconnected')
    return JSON.parse(line)
  }
  try {
    const page = await browser.newPage({ offline:true })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(10000)
    await page.evaluate(async ({ clips, source, ms }) => {
      const { RecordedTrack } = await import('data:text/javascript;base64,' + source)
      const audio = new AudioContext()
      await audio.resume()
      window.init = (session, media = clips) => {
        window.player = { session, media, turn:'t1', started:0 }
      }
      window.retire = () => {
        const p = window.player
        p.turn = null
        if (p.video) {
          window.retired = p.video
          p.video.cancelVideoFrameCallback(p.frameRequest)
          p.track.stop()
          p.node.disconnect()
          p.track = p.node = p.video = null
        }
      }
      // This receiver is the test driver's local policy, not a deployed Studio transport.
      window.receive = msg => {
        const p = window.player
        if (msg.version !== '0.1' || msg.session_id !== p.session || msg.turn_id !== p.turn ||
            msg.type !== 'turn.ready' || p.track) return 'ignore'
        if (!Object.hasOwn(p.media, msg.media_id) || msg.audio_owner !== 'media' ||
            msg.duration_ms !== ms) return 'ignore'
        const video = document.createElement('video')
        video.dataset.id = msg.media_id
        video.src = p.media[msg.media_id]
        document.body.append(video)
        const node = audio.createMediaElementSource(video)
        const analyser = audio.createAnalyser()
        const mute = audio.createGain()
        mute.gain.value = 0
        node.connect(analyser).connect(mute).connect(audio.destination)
        analyser.fftSize = 4096
        const samples = new Float32Array(analyser.fftSize)
        p.hasSignal = () => {
          analyser.getFloatTimeDomainData(samples)
          return samples.some(x => Math.abs(x) > .01)
        }
        p.measure = () => {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 1
          const ctx = canvas.getContext('2d')
          ctx.drawImage(video, 0, 0, 1, 1)
          const rgb = [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
          analyser.getFloatTimeDomainData(samples)
          // Measure intervals between rising crossings of the synthetic sine.
          const crossings = []
          for (let i = 1; i < samples.length; i++) {
            if (samples[i - 1] <= 0 && samples[i] > 0) crossings.push(i)
          }
          const hz = audio.sampleRate * (crossings.length - 1) /
            (crossings.at(-1) - crossings[0])
          return { rgb, hz }
        }
        p.frames = 0
        const frame = () => {
          p.frames++
          p.frameRequest = video.requestVideoFrameCallback(frame)
        }
        p.frameRequest = video.requestVideoFrameCallback(frame)
        p.started++
        p.video = video
        p.node = node
        p.track = new RecordedTrack(video, 20, () => { throw Error('Unexpected voice fallback') })
        return 'accept'
      }
    }, { clips, source, ms })
    for (const scenario of ['resume', 'pending', 'replace', 'interrupt']) {
      await exercise(page, rpc, scenario)
    }
    // Keep t1 fixed. Vary the returned ID, then corrupt bytes under the correct ID.
    const control = { version:start.version, seq:1, session_id:'control', turn_id:'t1', type:'turn.ready',
      audio_owner:'media', duration_ms:ms }
    for (const [media_id, media, reason] of [
      ['clip-t2', clips, /^wrong picture:/],
      ['clip-t1', { ...clips, 'clip-t1':clips['clip-t2'] }, /^wrong picture:/],
      ['clip-t1', { ...clips, 'clip-t1':mixed }, /^wrong tone:/]
    ]) {
      await page.evaluate(data => window.init('control', data), media)
      const receive = id => page.evaluate(msg => window.receive(msg), { ...control, media_id:id })
      assert.equal(await receive('unknown'), 'ignore')
      assert.equal(await receive(media_id), 'accept')
      const signal = await sample(page)
      assert.throws(() => checkSignal(signal, 't1'), { name:'AssertionError', message:reason })
      assert(Math.abs(signal.hz - 880) < 5)
      await page.evaluate(() => window.retire())
    }
    assert.deepEqual(errors, [])
    console.log('Detected wrong ID, swapped video and mismatched audio')
  } finally {
    child.stdin.end()
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
