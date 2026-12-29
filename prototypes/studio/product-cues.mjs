// The offline agent resumes an interrupted chapter with only the unspoken suffix.
// Only restore confirmed words from this chapter. Replies and other products use the host.
export function cameraSpeech(sim) {
  const { scene, current, subtitle, history } = sim
  if (!scene.product || !current) return ''
  if (current.isReply || sim.manual) return null
  const step = current.step || current.label
  const script = scene.script[scene.chapters.indexOf(step)]
  const remaining = current.letters.join('')
  if (!script || !script.endsWith(remaining)) return null
  if (!subtitle || script === remaining) return subtitle
  let prefix = ''
  for (const turn of history) {
    if (turn.step !== step) continue
    if (turn.reason === '说完') prefix = ''
    else if (script.startsWith(prefix + turn.spoken)) prefix += turn.spoken
  }
  return prefix + remaining === script ? prefix + subtitle : subtitle
}

// Use the audible prefix (or visible captions), never text queued for a future turn.
export function cue(product, phase, spoken, manual, last) {
  if (product !== 'cloud75' || phase === 'ended') return 'host'
  if (phase === 'paused') return last
  if (manual !== 'auto') return manual
  if (spoken === null) return 'host'
  if (phase === 'ready' || !spoken) return 'wide'
  let next = 'wide'
  for (const [word] of spoken.matchAll(/从上面|俯视|配列|数字区|键帽|轴芯|轴体|线性轴|空格键|全景|云雀|回到主播/g)) {
    if (/键帽|轴芯|轴体|线性轴/.test(word)) next = 'switch'
    else if (/从上面|俯视|配列|数字区/.test(word)) next = 'top'
    else if (word === '空格键') next = 'space'
    else if (word === '回到主播') next = 'host'
    else next = 'wide'
  }
  return next
}
