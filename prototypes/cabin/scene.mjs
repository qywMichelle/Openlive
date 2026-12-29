export const answers = [
  [/价格|多少钱|下单|购买|几元|链接|库存|折扣|优惠|到手价/, '这场只展示搭配，没有提供售价或购买链接。'],
  [/真伪|正品|保真|真假|真的[吗么]/, '仅凭照片无法鉴定真伪，请向销售方核实。'],
  [/材质|面料|羊绒|成分|多长|尺寸|多宽|洗涤|水洗|怎么洗/, '可以看一下原图上的标签。具体成分、尺寸和洗护方式，请以实物说明为准。'],
  [/标签|吊牌|商标|标志|牌子|品牌/, '看商品原图的右下角，两枚小标签就在流苏上方。'],
  [/原图|流苏|细节|特写|下摆/, '拉近看一下原图，红色和深色的线条一直延伸到流苏。'],
  [/转一|转个|旋转|立体|侧面|背面|360|3d|怎么围|围法|怎么戴/i, '看一下三维围法示意，绕颈一圈，再让两端一长一短。'],
  [/展开|摊开|条纹|格纹|格子|颜色|配色|花纹/, '展开看，驼色底上有深浅相间的宽条纹，还有细细的红线。'],
  [/试戴|上身|搭|穿|毛衣|大衣/, '回到试戴画面，米白色毛衣能衬出围巾的驼色和红线。']
]

export const fallback = '这场展示驼色格纹围巾。想看试戴、格纹、三维围法，还是商品原图？'

export function snowScene(show) {
  return {
    id: 'cabin', title: '圣诞雪屋 · 格纹围巾', cabin: true,
    goal: '展示驼色格纹围巾的搭配、围法和流苏。根据弹幕切镜，价格与未核实信息不作承诺。',
    products: { A: '驼色格纹围巾，深浅宽条、红色细线、流苏下摆。未提供售价。' },
    chapters: show.map(([name])=>name),
    script: show.map(([, , lines])=>lines.join('')),
    preview: ['雪屋的灯光好温暖', '来看看冬日搭配', '喜欢这个格纹'],
    questions: ['可以展开看看吗？', '能转一圈吗？', '标签在哪里？'],
    replies: answers, fallback
  }
}

// Pick shots from the utterance being played, never the agent's next queued line.
export function camera(scene, current, spoken, lock) {
  if (lock !== 'auto') return lock
  if (!current) return 'wear'
  const step = scene.chapters.indexOf(current.step || current.label)
  const full = current.letters.join('')
  if (step >= 0 && scene.script[step].endsWith(full)) {
    if (step === 3) return /再看|右侧|标签/.test(spoken) ? 'label' : 'source'
    return ['wear','hold','model','source','wear'][step]
  }
  // Known replies have a shot from their first word. Free speech only uses the heard prefix.
  const scripted = scene.replies.some(([,reply]) => reply === full)
  const line = scripted ? full : spoken
  if (full === scene.fallback) return 'wear'
  if (/标签|右下角/.test(line)) return 'label'
  if (/原图|流苏/.test(line)) return 'source'
  if (/三维|转一圈|围法|3d/i.test(line)) return 'model'
  if (/展开|摊开/.test(line)) return 'hold'
  return 'wear'
}

// A cut can only resume after a fully played audio segment. Rebase PCM character offsets.
export function indexSuffixes(clips) {
  for (const [text, stream] of Object.entries(clips)) {
    const parts = stream.trim().split('\n').map(JSON.parse)
    for (const {start} of parts) {
      if (!start) continue
      const suffix = [...text].slice(start).join('')
      const rows = parts.filter(p => p.start >= start).map(p => ({...p,start:p.start-start,end:p.end-start}))
      clips[suffix] = [...rows,{done:true}].map(p => JSON.stringify(p)).join('\n')+'\n'
    }
  }
  return clips
}
