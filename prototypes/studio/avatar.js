// Built locally with npm run build. Only the player supplies volume; the avatar never starts audio.
import * as THREE from 'three'
import { framing, restingArms } from './framing.mjs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'

export async function mountAvatar(canvas, url, getLevel) {
  // VRM files are self-contained. Do not fetch external resources referenced by an imported file.
  const embedded = location.protocol === 'file:' && url instanceof Blob
  if (!embedded && new URL(url, document.baseURI).origin !== location.origin) {
    throw new Error('External avatar URL')
  }
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(path => {
    if (path === url || path.startsWith('blob:') || path.startsWith('data:')) return path
    throw new Error('External avatar resource')
  })
  const loader = new GLTFLoader(manager)
  loader.register(parser => {
    const { images = [], buffers = [] } = parser.json
    if ([...images, ...buffers].some(asset => asset.uri && !asset.uri.startsWith('data:'))) {
      throw new Error('External avatar resource')
    }
    return new VRMLoaderPlugin(parser)
  })
  const model = embedded ? await loader.parseAsync(await url.arrayBuffer(), '') : await loader.loadAsync(url)
  const vrm = model.userData.vrm
  let renderer, observer, frame
  function dispose() {
    cancelAnimationFrame(frame)
    observer?.disconnect()
    VRMUtils.deepDispose(model.scene)
    if (renderer) {
      renderer.dispose()
      renderer.forceContextLoss()
      renderer = null
    }
  }

  try {
    if (!vrm) throw new Error('Invalid VRM avatar')
    VRMUtils.rotateVRM0(vrm)
    const bone = name => vrm.humanoid.getNormalizedBoneNode(name)
    const head = bone('head')
    const chest = bone('chest') || bone('spine')
    // VRM's normalized skeleton starts in a T-pose. Rest both arms beside the torso.
    const { left, right } = restingArms(vrm.meta.metaVersion)
    bone('leftUpperArm').rotation.z = left
    bone('rightUpperArm').rotation.z = right
    bone('leftLowerArm').rotation.y = -.32
    bone('rightLowerArm').rotation.y = .32
    const scene = new THREE.Scene()
    // Legacy VRoid materials tend to clip pale skin under the studio key light.
    const intensity = vrm.meta.metaVersion === '0' ? .76 : 1
    const key = new THREE.DirectionalLight(0xffe0cd, 2.05 * intensity)
    key.position.set(-2.1, 2, 3)
    const edge = new THREE.DirectionalLight(0x95caff, 1.08 * intensity)
    edge.position.set(2.5, 1, -2)
    scene.add(vrm.scene, key, edge, new THREE.HemisphereLight(0xe7eeff, 0xffd3e8, 1.6 * intensity))
    // A soft sky reflection on grazing angles. Respect authored rims and outlines.
    for (const material of vrm.materials || []) {
      // Linear-only VRM textures shimmer when hair and fabric shrink on screen.
      for (const map of [material.map, material.shadeMultiplyTexture]) {
        if (!map || map.isCompressedTexture || map.minFilter !== THREE.LinearFilter) continue
        map.generateMipmaps = true
        map.minFilter = THREE.LinearMipmapLinearFilter
        map.needsUpdate = true
      }
      if (!material.isMToonMaterial || material.isOutline || material.rimMultiplyTexture ||
          material.parametricRimColorFactor.getHex() !== 0) continue
      material.parametricRimColorFactor.set(0x5d73b7)
      material.parametricRimFresnelPowerFactor = 3.6
      material.rimLightingMixFactor = .25
    }
    // Frame relative to the skeleton instead of the asset's units or accessories.
    const face = head.getWorldPosition(new THREE.Vector3())
    const height = face.y - bone('hips').getWorldPosition(new THREE.Vector3()).y
    if (!(height > 0)) throw new Error('Invalid VRM skeleton')
    const camera = new THREE.PerspectiveCamera(24, 1, height * .05, height * 8)
    camera.position.set(face.x, face.y, face.z + height * 2.79)
    // A lens at eye height keeps the gaze level even when the portrait crop moves down.
    const lens = new THREE.Object3D()
    lens.position.copy(camera.position)
    lens.position.y += height * .12
    if (vrm.lookAt) vrm.lookAt.target = lens
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
    function resize() {
      const { clientWidth: w, clientHeight: h } = canvas
      if (!w || !h) return
      const { scale, zoom, drop } = framing(w, h, devicePixelRatio)
      renderer.setDrawingBufferSize(w, h, scale)
      camera.aspect = w / h
      camera.zoom = zoom
      camera.position.y = face.y - height * drop
      camera.updateProjectionMatrix()
    }
    resize()
    observer = new ResizeObserver(resize)
    observer.observe(canvas)

    const happy = vrm.expressionManager?.getExpression('happy')
    const canSmile = happy && !happy.isBinary &&
      happy.overrideMouth !== 'block' && happy.overrideBlink !== 'block'
    let last = performance.now()
    let time = 0, blinkAt = 2.3, mouth = 0, speech = 0
    function animate(now) {
      const delta = THREE.MathUtils.clamp((now - last) / 1000, 0, .08)
      last = now
      time += delta
      const level = THREE.MathUtils.clamp(getLevel() || 0, 0, 1)
      mouth = THREE.MathUtils.damp(mouth, level, level > mouth ? 30 : 22, delta)
      if (time > blinkAt + .18) blinkAt = time + 2.7 + Math.random() * 3
      const blink = Math.max(0, 1 - Math.abs(time - blinkAt - .09) / .09)
      vrm.expressionManager?.setValue('blink', blink)
      vrm.expressionManager?.setValue('aa', mouth < .015 ? 0 : mouth)
      // Slow envelope for emphasis so syllables never shake the whole head.
      speech = THREE.MathUtils.damp(speech, mouth, 4, delta)
      if (canSmile) happy.weight = (.06 + .12 * speech) * (1 - blink)
      const breath = Math.sin(time * 1.55)
      const sway = Math.sin(time * .68)
      chest.rotation.set(-.019 * breath, -.085 + .035 * sway, .014 * sway)
      head.rotation.set(.018 * breath + speech * (.025 + .046 * Math.sin(time * 4.2)),
        .085 + .032 * Math.sin(time * .91), .025 + .035 * Math.sin(time * .82))
      vrm.update(delta)
      renderer.render(scene, camera)
      frame = requestAnimationFrame(animate)
    }
    animate(last)
    return dispose
  } catch (error) {
    dispose()
    throw error
  }
}

export { mountProduct } from './product-stage.js'
