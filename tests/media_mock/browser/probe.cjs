// Optional QA runner. All media and service replies are generated locally.
const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const { readFileSync, mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createInterface } = require('node:readline')
const { chromium } = require('playwright-core')
const root = join(__dirname, '../../..')
const [first] = require(join(root, 'docs/tasks/ava-01-cabin-media.json'))
const start = first.steps[0][1]
const ms = first.steps[1][1].duration_ms

function makeClip() {
  const dir = mkdtempSync(join(tmpdir(), 'cabin-probe-'))
  try {
    const file = join(dir, 'test.mp4')
    execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=25',
      '-f', 'lavfi', '-i', 'sine=frequency=600:sample_rate=48000',
      '-t', String(ms / 1000), '-c:v', 'libx264', '-c:a', 'aac', file
    ])
    return 'data:video/mp4;base64,' + readFileSync(file).toString('base64')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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
  const audible = () => page.waitForFunction(() =>
    window.player.hasSignal() && window.player.video.currentTime > .2 && window.player.frames > 0)
  let ready = old, ack
  if (replace) {
    if (interrupt) {
      assert.equal(await receive(old), 'accept')
      await audible()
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
  await audible()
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
    assert.deepEqual(await submit('t1', 'playback.ended', 1, { played_ms:ms }), ['ignore', 1])
    await page.waitForFunction(() => {
      const p = window.player, check = window.checkpoint
      return p.video === check.node && p.video.currentTime > check.at + .1 &&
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
      window.player.video.currentTime * 1000 > t + 100 && window.player.hasSignal(), after)
  }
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
  console.log(session_id, { before, after, completed:id, ended:ms })
}

async function main() {
  const clip = makeClip()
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
    await page.evaluate(async ({ clip, source }) => {
      const { RecordedTrack } = await import('data:text/javascript;base64,' + source)
      const audio = new AudioContext()
      await audio.resume()
      window.init = session => {
        window.player = { session, turn:'t1', started:0 }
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
        const video = document.createElement('video')
        video.dataset.id = msg.media_id
        video.src = clip
        document.body.append(video)
        const node = audio.createMediaElementSource(video)
        const analyser = audio.createAnalyser()
        const mute = audio.createGain()
        mute.gain.value = 0
        node.connect(analyser).connect(mute).connect(audio.destination)
        const samples = new Float32Array(analyser.fftSize)
        p.hasSignal = () => {
          analyser.getFloatTimeDomainData(samples)
          return samples.some(x => Math.abs(x) > .01)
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
    }, { clip, source })
    for (const scenario of ['resume', 'pending', 'replace', 'interrupt']) {
      await exercise(page, rpc, scenario)
    }
    assert.deepEqual(errors, [])
  } finally {
    child.stdin.end()
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
