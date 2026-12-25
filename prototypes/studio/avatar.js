// Built locally with npm run build. Only the player supplies volume; the avatar never starts audio.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'

export async function mountAvatar(canvas, url, getLevel) {
  // VRM files are self-contained. Do not fetch external resources referenced by an imported file.
  if (new URL(url, document.baseURI).origin !== location.origin) throw new Error('External avatar URL')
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
  const model = await loader.loadAsync(url)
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
    bone('leftUpperArm').rotation.z = -1.32
    bone('rightUpperArm').rotation.z = 1.32
    bone('leftLowerArm').rotation.y = -.32
    bone('rightLowerArm').rotation.y = .32
    const scene = new THREE.Scene()
    const key = new THREE.DirectionalLight(0xfff4ee, 1.6)
    key.position.set(1, 2, 3)
    scene.add(vrm.scene, key, new THREE.HemisphereLight(0xfffbff, 0xd8d8ff, 1.5))
    // Frame relative to the skeleton instead of the asset's units or accessories.
    const face = head.getWorldPosition(new THREE.Vector3())
    const height = face.y - bone('hips').getWorldPosition(new THREE.Vector3()).y
    if (!(height > 0)) throw new Error('Invalid VRM skeleton')
    const camera = new THREE.PerspectiveCamera(24, 1, height * .05, height * 8)
    camera.position.set(face.x, face.y - height * .025, face.z + height * 2.85)
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    function resize() {
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    resize()
    observer = new ResizeObserver(resize)
    observer.observe(canvas)

    let last = performance.now()
    let time = 0, blinkAt = 2.3, mouth = 0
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
      chest.rotation.x = -.02 * Math.sin(time * 1.55)
      head.rotation.set(.018 * Math.sin(time * 1.55) + mouth * .035,
        .048 * Math.sin(time * .68), .027 * Math.sin(time * .92))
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
