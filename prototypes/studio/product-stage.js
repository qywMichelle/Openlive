import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { cue, cameraSpeech } from './product-cues.mjs'

// Target node, vertical offset, horizontal frame in metres, pitch, yaw.
const shots = {
  wide: [null, 0, .433, .78, -.36],
  spin: [null, 0, .455, .67, 0],
  top: [null, 0, .39, 1.569, 0],
  switch: ['DemoSwitch', .009, .108, .89, -.46],
  space: ['Spacebar', 0, .194, .63, .16],
}

export async function mountProduct(stage, controls, url = './cloud75.glb') {
  if (url !== './cloud75.glb' && !(location.protocol === 'file:' && url.startsWith('blob:'))) {
    throw new Error('Invalid product URL')
  }
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(path => {
    if (path !== url) throw new Error('External product resource')
    return path
  })
  const { scene: model } = await new GLTFLoader(manager).loadAsync(url)
  const cap = model.getObjectByName('DemoCap')
  const bar = model.getObjectByName('Spacebar')
  const stem = model.getObjectByName('DemoSwitch')
  if (!cap || !bar || !stem) throw new Error('Missing product parts')
  const rest = { cap: cap.position.y, bar: bar.position.y }
  const panel = stage.querySelector('#productStage')
  const canvas = panel.querySelector('canvas')
  const label = panel.querySelector('#shotName')
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = .91
  const world = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(29, 1, .002, 5)
  const room = new RoomEnvironment()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromScene(room, .04)
  world.environment = env.texture
  world.environmentIntensity = .62
  pmrem.dispose()
  room.dispose()
  const key = new THREE.DirectionalLight(0xfff0dc, 2.5)
  key.position.set(-.18, .38, .16)
  const rim = new THREE.DirectionalLight(0xd4dcff, 1.65)
  rim.position.set(.2, .17, -.25)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  key.castShadow = true
  Object.assign(key.shadow.camera, { left: -.21, right: .21, bottom: -.2, top: .2, near: .08, far: .85 })
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.normalBias = .00025
  key.shadow.radius = 4
  model.traverse(node => {
    if (node.isMesh) node.castShadow = node.receiveShadow = true
  })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShadowMaterial({ opacity: .33, depthWrite: false }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = new THREE.Box3().setFromObject(model).min.y - .0001
  floor.receiveShadow = true
  world.add(model, floor, key, rim)
  // Broad contact shadow under the feet, separate from the moving key shadows.
  const shadow = document.createElement('canvas')
  shadow.width = 512
  shadow.height = 256
  const brush = shadow.getContext('2d')
  brush.filter = 'blur(14px)'
  brush.fillStyle = '#24133583'
  brush.beginPath()
  brush.roundRect(46, 40, 420, 176, 18)
  brush.fill()
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(.403, .202),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadow), transparent: true, depthWrite: false }))
  contact.rotation.x = floor.rotation.x
  contact.position.set(.003, floor.position.y - .0001, -.002)
  world.add(contact)
  const focus = new THREE.Vector3(), target = new THREE.Vector3()
  let manual = 'auto', active = 'host', phase, product, spoken, frame, last
  let pitch = .78, yaw = -.36, width = .433, elapsed = 0, drag = 0, pointer
  const buttons = [...controls.querySelectorAll('button')]
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    renderer.setDrawingBufferSize(w, h, Math.min(2, Math.sqrt(2600000 / (w * h))))
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (phase === 'paused' && active !== 'host') draw(performance.now())
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  function draw(now) {
    const dt = phase === 'paused' ? 0 : Math.min(.05, (now - last) / 1000)
    last = now
    elapsed += dt
    const [node, dy, span, elevation, angle] = shots[active]
    target.set(0, 0, 0)
    if (node) model.getObjectByName(node).getWorldPosition(target)
    target.y += dy
    const k = 1 - Math.exp(-dt * 6)
    focus.lerp(target, k)
    pitch += (elevation - pitch) * k
    width += (span - width) * k
    const orbit = active === 'spin' ? elapsed * .57 :
      active === 'wide' && manual === 'auto' ? .24 * Math.sin(elapsed * .55) : 0
    const diff = angle + orbit + drag - yaw
    yaw += Math.atan2(Math.sin(diff), Math.cos(diff)) * k
    const distance = width * Math.max(1 / camera.aspect, active === 'spin' ? .94 : .69) /
      (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
    camera.position.setFromSphericalCoords(distance, Math.PI / 2 - pitch, yaw).add(focus)
    camera.lookAt(focus)
    const lift = active === 'switch' ? .024 : 0
    cap.position.y += (rest.cap + lift - cap.position.y) * k
    cap.position.x = stem.position.x + (cap.position.y - rest.cap) * .72
    const press = active === 'space' ? .003 * Math.max(0, Math.sin(elapsed * 5)) : 0
    bar.position.y += (rest.bar - press - bar.position.y) * (1 - Math.exp(-dt * 22))
    renderer.render(world, camera)
    if (phase !== 'paused') frame = requestAnimationFrame(draw)
  }
  function select() {
    const next = cue(product, phase, spoken, manual, active)
    const hidden = next === 'host'
    controls.hidden = product !== 'cloud75' || phase === 'ended'
    for (const b of buttons) {
      b.disabled = phase === 'paused'
      b.setAttribute('aria-pressed', String(b.dataset.shot === manual))
      if (b.dataset.shot === next) label.textContent = b.textContent
    }
    const animate = !hidden && phase !== 'paused'
    if (next === active && animate === Boolean(frame)) return
    cancelAnimationFrame(frame)
    frame = null
    if (next !== active) elapsed = drag = 0
    active = next
    panel.hidden = hidden
    stage.classList.toggle('showProduct', !hidden)
    if (!animate) return
    last = performance.now()
    resize()
    frame = requestAnimationFrame(draw)
  }
  for (const button of buttons) button.onclick = () => {
    manual = button.dataset.shot
    drag = 0
    select()
  }
  canvas.onpointerdown = event => {
    if (phase === 'paused') return
    canvas.setPointerCapture(event.pointerId)
    if (manual === 'auto' || active === 'spin') {
      manual = active === 'spin' ? 'wide' : active
      select()
      drag = yaw - shots[manual][4]
    }
    pointer = event.clientX
  }
  canvas.onpointermove = event => {
    if (phase === 'paused' || !canvas.hasPointerCapture(event.pointerId)) return
    drag -= (event.clientX - pointer) * 6 / canvas.clientWidth
    pointer = event.clientX
  }
  function update(sim) {
    const id = sim.scene.product, state = sim.phase, text = cameraSpeech(sim)
    if (id === product && phase === state && text === spoken) return
    if (id !== product || state === 'ended') manual = 'auto'
    product = id
    phase = state
    spoken = text
    select()
  }
  return { update }
}
