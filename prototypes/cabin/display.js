import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { caption } from './timeline.mjs'

const W = 1600, H = 900
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export async function scarfView(encoded) {
  const loader = new GLTFLoader(new THREE.LoadingManager().setURLModifier(path => {
    if (!path.startsWith('blob:')) throw new Error('Only embedded textures are supported')
    return path
  }))
  const {scene: scarf} = await loader.parseAsync(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer, '')
  const scene = new THREE.Scene()
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(1200, 1200)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const cam = new THREE.PerspectiveCamera(31, 1, .05, 10)
  const key = new THREE.DirectionalLight(0xfff5e8, 2.18)
  key.position.set(-1, 1.4, 1.4)
  key.castShadow = true
  Object.assign(key.shadow.camera, {left:-.74,right:.74,bottom:-.74,top:.74,near:.1,far:4})
  key.shadow.mapSize.set(1536, 1536)
  key.shadow.normalBias = .001
  key.shadow.radius = 3
  const rim = new THREE.DirectionalLight(0xffecd7, 2.6)
  rim.position.set(1, .45, -1)
  scene.add(scarf, key, rim, new THREE.HemisphereLight(0xfffbf7, 0xecd9ca, 1.66))
  scarf.traverse(o => {
    if (!o.isMesh) return
    o.castShadow = o.receiveShadow = true
    o.material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  })
  return function pose(yaw, pitch, zoom) {
    cam.position.setFromSphericalCoords(2.27 / zoom, Math.PI / 2 - pitch, yaw)
    cam.lookAt(0, 0, 0)
    renderer.render(scene, cam)
    return renderer.domElement
  }
}

function text(c, s, x, y, font, color, align = 'left') {
  c.fillStyle = color
  c.font = font
  c.textAlign = align
  c.fillText(s, x, y)
}

function photo(c, image, cx, cy, scale, x, y, w, h) {
  c.save()
  c.beginPath()
  c.rect(x, y, w, h)
  c.clip()
  c.drawImage(image, x+w/2-cx*scale, y+h/2-cy*scale, image.width*scale, image.height*scale)
  c.restore()
}

// Window panes in the two photographic plates, in their original 1672 x 941 coordinates.
export function winter(c, image, time, local, hold) {
  const scale = Math.max(W / image.width, H / image.height) * (1.012 + .045 * Math.min(1, local/10))
  c.save()
  c.translate((W - image.width*scale)*.44, (H-image.height*scale)*.34)
  c.scale(scale, scale)
  c.drawImage(image, 0, 0)
  c.beginPath()
  const panes = hold ? [[947,1083],[1102,1264],[1356,1538],[1580,1670]] :
    [[950,1077],[1101,1264],[1354,1537],[1578,1670]]
  panes.forEach(([x,r],i) => {
    c.rect(x, i < 2 ? 80 : 58, r-x, hold ? 178 : 200)
    if (!hold) {
      c.rect(x, 324, r-x, 171)
      if (i > 0) c.rect(x, 565, r-x, 151)
    }
  })
  c.clip()
  for (let i=1; i<=285; i++) {
    const x = 949 + (i*149.31)%730 + 11*Math.sin(.7*time+i)
    const y = ((i*91.93 + time*(20+5*(i%10)))%800)-15
    c.fillStyle = 'rgba(246,250,255,' + (.21 + .21*Math.sin(i+time*.32)) + ')'
    c.beginPath()
    c.arc(x,y,.8+(i%5)*.45,0,Math.PI*2)
    c.fill()
  }
  c.restore()
}

export function product(c, image, local, label, corner = false) {
  c.fillStyle = '#f5f5f5'
  c.fillRect(0,0,W,H)
  c.drawImage(image, corner ? -197 : -151,-147,1140,1140)
  // Leave the right edge free for the live presenter without cropping the label.
  const box = corner ? [693,158,590,464] : [786,122,746,586]
  c.save()
  c.beginPath()
  c.roundRect(...box,22)
  c.clip()
  const s = label ? 3.95 : 1.02 + .025*local
  photo(c,image,label ? 1646 : 1287, label ? 1628 : 1829,s*box[2]/746,...box)
  c.restore()
  c.strokeStyle = '#492e1c25'
  c.lineWidth = 2
  c.stroke()
  text(c, label ? '02   /   下摆标签' : '01   /   流苏配色', box[0], box[1]+box[3]+50, '500 26px sans-serif', '#71533a')
}

export function modelFrame(c, view, pose, inspect) {
  const wash = c.createRadialGradient(1040,315,55,840,440,1030)
  wash.addColorStop(0, '#fffae9')
  wash.addColorStop(.58, '#eae0ce')
  wash.addColorStop(1, '#cdb89e')
  c.fillStyle = wash
  c.fillRect(0,0,W,H)
  const X = inspect ? 800 : 1050
  c.save()
  c.translate(X, 823)
  c.scale(1,.105)
  const shadow = c.createRadialGradient(0,0,0,0,0,251)
  shadow.addColorStop(0,'#5c311b50')
  shadow.addColorStop(1,'#5c311b00')
  c.fillStyle = shadow
  c.fillRect(-260,-260,520,520)
  c.restore()
  if (!inspect) {
    text(c,'03   /   DRAPE',121,314,'24px Georgia','#834c3a')
    c.fillStyle = '#9e6a50'
    c.fillRect(122,349,72,2)
    text(c,'绕颈一圈',115,452,'600 66px "Songti SC",serif','#452c25')
    text(c,'错落垂放',115,546,'600 66px "Songti SC",serif','#452c25')
    text(c,'Winter in the Cabin',120,627,'italic 34px Georgia','#835d48')
  }
  const size = inspect ? 896 : 865
  c.drawImage(view(...pose),X-size/2,(inspect ? 427 : 420)-size/2,size,size)
}

export function render(c, images, view, timing, frame, t, manual) {
  const {chapter, line, index, local} = frame
  const {cues, show, duration} = timing
  const mode = manual ? 'model' : show[chapter][1]
  const title = {wear:'AI 试戴',hold:'AI 手持展示',model:'3D 围法示意',source:'商品原图'}[mode]
  const progress = (t-cues[index][0])/((cues[index+1]?.[0] ?? duration)-cues[index][0])
  c.save()
  if (mode === 'model' && view) {
    const f = clamp(local / (cues.find(row=>row[1]===3)[0]-cues.find(row=>row[1]===2)[0]),0,1)
    const sweep = f - .10*Math.sin(2*Math.PI*f)
    modelFrame(c,view,manual ?? [-.38 + 2*Math.PI*sweep,.13+.13*Math.sin(f*Math.PI),1],!!manual)
  } else if (mode === 'model' || mode === 'source') {
    product(c,images.source,local,chapter === 3 && index === 7)
  } else {
    winter(c,images[mode],t,local,mode === 'hold')
  }
  const chip = mode === 'model' && !view ? '商品原图' : title
  c.fillStyle = '#201810a6'
  c.beginPath()
  c.roundRect(41,36,chip.length*25+71,52,26)
  c.fill()
  c.fillStyle = '#ffd6a0'
  c.beginPath()
  c.arc(68,62,6,0,Math.PI*2)
  c.fill()
  text(c,chip,88,71,'500 25px sans-serif','#fff')
  const shade = c.createLinearGradient(0,666,0,900)
  shade.addColorStop(0,'#150e0700')
  shade.addColorStop(1,'#190f07ab')
  c.fillStyle = shade
  c.fillRect(0,666,W,234)
  const sub = manual ? '左右拖动旋转 · 上下拖动俯仰 · 滚轮缩放' : caption(line,progress)
  c.shadowBlur = 8
  c.shadowColor = '#000a'
  c.shadowOffsetY = 3
  text(c,sub,W/2,847,manual ? '500 29px sans-serif' : '600 42px sans-serif','#fff','center')
  c.restore()
}
