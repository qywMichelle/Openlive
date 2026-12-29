export function shotAt(cues, time) {
  let index = 0
  while (index + 1 < cues.length && cues[index + 1][0] <= time) index++
  const [, chapter, line] = cues[index]
  return { chapter, line, index, local: time - cues.find(cue => cue[1] === chapter)[0] }
}

export function clock(time) {
  return [Math.floor(time / 60), Math.floor(time % 60)].map(n => String(n).padStart(2, '0')).join(':')
}

export function caption(line, progress) {
  if ([...line].length <= 18) return line
  const marks = [...line.matchAll(/[，。？]/g)].filter(m => m.index >= 5 && m.index <= line.length - 5)
  if (!marks.length) return line
  const pivot = marks.sort((a, b) => Math.abs(a.index - line.length / 2) - Math.abs(b.index - line.length / 2))[0].index + 1
  return progress < pivot / line.length ? line.slice(0, pivot) : line.slice(pivot)
}
