const { test } = require('node:test')
const assert = require('node:assert/strict')

test('landscape and inline mobile keep a stable bust shot', async () => {
  const { framing } = await import('./framing.mjs')
  for (const [w, h] of [[777, 422], [364, 260], [1920, 1080]]) {
    const shot = framing(w, h, 1)
    assert.equal(shot.zoom, 1)
    assert.equal(shot.drop, .015)
  }
})

test('portrait zoom-out keeps a constant horizontal field and lowers the camera', async () => {
  const { framing } = await import('./framing.mjs')
  for (const w of [320, 390, 540]) {
    const { zoom, drop } = framing(w, 844, 2)
    assert.ok(Math.abs(w / 844 / zoom - .75) < 1e-6)
    assert.ok(drop > .015)
    assert.ok(drop * zoom < .38)
  }
})

test('preview antialiasing and large screen pixel budget', async () => {
  const { framing } = await import('./framing.mjs')
  assert.equal(framing(777, 422, 1).scale, 1.5)
  assert.equal(framing(375, 260, 3).scale, 2)
  for (const [w, h] of [[1440, 990], [3840, 2160]]) {
    assert.ok(w * h * framing(w, h, 3).scale ** 2 <= 2200001)
  }
})

test('resting arms point down on both VRM skeleton orientations', async () => {
  const { restingArms } = await import('./framing.mjs')
  for (const version of ['0', '1']) {
    const { left, right } = restingArms(version)
    const leftX = version === '0' ? -1 : 1
    assert.ok(leftX * Math.sin(left) < -.95)
    assert.ok(-leftX * Math.sin(right) < -.95)
  }
})

test('speech shapes conserve opening and close on silence', async () => {
  const { mouthPose } = await import('./gestures.mjs')
  for (const [lo,hi] of [[0,0],[90,0],[0,90]]) {
    const {aa,oh,ih} = mouthPose(.83,lo,hi)
    assert.ok(Math.abs(aa+oh+ih-.83) < 1e-6 && Math.min(aa,oh,ih)>=0)
    assert.deepEqual(mouthPose(0,lo,hi),{aa:0,oh:0,ih:0})
  }
})
test('presentation moves the product-side wrist with a feasible elbow angle', async () => {
  const { armPose } = await import('./gestures.mjs')
  for (const side of ['right','left']) {
    for (const shot of ['wear','hold','source','model','label','detail','reply','return','explain']) {
      for (let i=0; i<200; i++) {
        const {upper,lower} = armPose(side,shot,i/12,i/200)
        const dot = upper.reduce((s,v,j)=>s+v*lower[j],0)
        const elbow = Math.acos(dot/Math.hypot(...upper)/Math.hypot(...lower))
        assert.ok(elbow > .1 && elbow < 2.58)
      }
    }
  }
  assert.notDeepEqual(armPose('right','wear',0,1),armPose('right','label',0,1))
})
