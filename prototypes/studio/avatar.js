// Built locally with npm run build. Only the player supplies volume; the avatar never starts audio.
import * as THREE from 'three'
import { armPose, mouthPose } from './gestures.mjs'
export { programCue } from './presenter.mjs'
import { framing, restingArms } from './framing.mjs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'

export async function mountAvatar(canvas, url, getLevel, direction = () => null) {
  // VRM files are self-contained. Do not fetch external resources referenced by an imported file.
  const embedded = location.protocol === 'file:' && (url instanceof Blob || url instanceof ArrayBuffer)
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
  const model = embedded ? await loader.parseAsync(url instanceof Blob ? await url.arrayBuffer() : url, '') : await loader.loadAsync(url)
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
    const axis = new THREE.Vector3(), fore = new THREE.Vector3()
    const normal = new THREE.Vector3(), bend = new THREE.Vector3(), basis = new THREE.Matrix4()
    const sides = ['right','left']
    const fingers = ['Index','Middle','Ring','Little'].flatMap(name =>
      ['Proximal','Intermediate','Distal'].map(joint => name+joint))
    const target = new THREE.Quaternion()
    const euler = new THREE.Euler()
    function gesture(side, shot, t, weight, blend) {
      const sign = side === 'right' ? -1 : 1
      const pose = armPose(side, shot, t, weight)
      axis.fromArray(pose.upper).normalize().multiplyScalar(sign)
      fore.fromArray(pose.lower).normalize()
      normal.crossVectors(fore, axis).normalize()
      bend.crossVectors(axis, normal)
      target.setFromRotationMatrix(basis.makeBasis(axis,normal,bend))
      bone(side+'UpperArm').quaternion.slerp(target,blend)
      const angle = Math.acos(THREE.MathUtils.clamp(sign * axis.dot(fore),-1,1))
      target.setFromEuler(euler.set(pose.roll,-sign*angle,0,'YXZ'))
      bone(side+'LowerArm').quaternion.slerp(target,blend)
      const hand = bone(side+'Hand')
      hand.rotation.z = THREE.MathUtils.lerp(hand.rotation.z,pose.wrist,blend)
      for (const finger of fingers) {
        const node = bone(side+finger)
        if (node) node.rotation.z = THREE.MathUtils.lerp(node.rotation.z,-sign*pose.curl,blend)
      }
    }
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
      const presenting = !!direction()
      renderer.setDrawingBufferSize(w, h, scale)
      camera.aspect = w / h
      camera.zoom = presenting ? zoom * .78 : zoom
      camera.position.y = face.y - height * (presenting ? drop + .16 : drop)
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
    let presenting = false, lift = 0, attention = 0, reply = 0
    function animate(now) {
      const delta = THREE.MathUtils.clamp((now - last) / 1000, 0, .08)
      last = now
      if (canvas.isConnected && !canvas.clientWidth) {
        frame = requestAnimationFrame(animate)
        return
      }
      time += delta
      const cue = direction()
      if (presenting !== !!cue) {
        presenting = !!cue
        resize()
        if (!cue) {
          for (const side of sides) {
            bone(side+'UpperArm').rotation.set(0,0,side==='left' ? left : right)
            bone(side+'LowerArm').rotation.set(0,side==='left' ? -.32 : .32,0)
            bone(side+'Hand').rotation.z = 0
            for (const finger of fingers) {
              const node = bone(side+finger)
              if (node) node.rotation.z = 0
            }
          }
          for (const shape of ['oh','ih']) vrm.expressionManager?.setValue(shape,0)
        }
      }
      const level = cue && !cue.speaking ? 0 : THREE.MathUtils.clamp(getLevel() || 0, 0, 1)
      mouth = THREE.MathUtils.damp(mouth, level, level > mouth ? 30 : 22, delta)
      if (time > blinkAt + .18) blinkAt = time + 2.7 + Math.random() * 3
      const blink = Math.max(0, 1 - Math.abs(time - blinkAt - .09) / .09)
      vrm.expressionManager?.setValue('blink', blink)
      const opening = mouth < .015 ? 0 : mouth
      if (cue) {
        const shapes = mouthPose(Math.min(1,opening*1.38), cue.low, cue.high)
        for (const [key, weight] of Object.entries(shapes)) vrm.expressionManager?.setValue(key, weight)
        if (!cue.paused) lift = THREE.MathUtils.damp(lift, cue.speaking ? .74 + .26*speech : 0, 5, delta)
        if (!cue.paused && vrm.meta.metaVersion !== '0') {
          const blend = 1 - Math.exp(-10*delta)
          for (const side of sides) gesture(side,cue.shot,cue.time,lift,blend)
        }
      } else vrm.expressionManager?.setValue('aa', opening)
      // Slow envelope for emphasis so syllables never shake the whole head.
      speech = THREE.MathUtils.damp(speech, mouth, 4, delta)
      if (canSmile) happy.weight = (.06 + .12 * speech) * (1 - blink)
      // A small glance toward the detail at screen right. Face the viewer for answers.
      attention = THREE.MathUtils.damp(attention, cue?.shot === 'detail' ? 1 : 0, 6, delta)
      reply = THREE.MathUtils.damp(reply, cue?.shot === 'reply' ? 1 : 0, 6, delta)
      const breath = Math.sin(time * 1.55)
      const sway = Math.sin(time * .68)
      chest.rotation.set(-.019 * breath, -.085 + .035 * sway + .07 * attention, .014 * sway)
      head.rotation.set(.018 * breath + speech * (.025 + (.046 + .04 * reply) * Math.sin(time * 4.2)),
        .085 + .13 * attention + .032 * Math.sin(time * .91), .025 + .035 * Math.sin(time * .82))
      vrm.update(delta)
      renderer.render(scene, camera)
      frame = requestAnimationFrame(animate)
    }
    animate(last)
    // A single preview from the active renderer, without retaining a WebGL drawing buffer.
    dispose.preview = () => {
      resize()
      renderer.render(scene,camera)
      return canvas.toDataURL('image/png')
    }
    return dispose
  } catch (error) {
    dispose()
    throw error
  }
}

export { mountProduct } from './product-stage.js'
