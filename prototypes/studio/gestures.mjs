// Relative joint targets for a normalized VRM 1 skeleton, facing +Z.
// The elbow bends toward local +Z. Wrist roll turns the palm towards the viewer.
export function armPose(side, shot, t, emphasis) {
  const right = side === 'right'
  const sign = right ? -1 : 1
  const exhibit = ['model','source','label'].includes(shot)
  const wave = .5 + .5 * Math.sin(t * 2.3 + (right ? .7 : 3.6))
  const open = right && exhibit
  const lift = emphasis * (right || shot === 'hold' ? .55 + .45 * wave : .21 + .45 * wave)
  const sweep = open ? .14 : .04
  return {
    upper: [sign * (.22 + sweep*lift), -1, .14 + .26*lift],
    lower: [sign * (-.61 + lift*(.46 + sweep)), .08 + lift*(.99 + .36*wave), .88 - .21*lift],
    roll: sign * (1.28 + lift * (open ? .84 : .42)),
    wrist: sign * (.05 + lift * (.11 + .17*Math.sin(3.4*t))),
    curl: .24 - lift * .16
  }
}

// Audio energy drives opening. Relative low and high frequency energy varies the shape.
export function mouthPose(open, low, high) {
  const mix = (low - high) / (low + high + 1)
  const round = Math.max(0, mix) * .65
  const wide = Math.max(0, -mix) * .62
  return { aa: open * (1-round-wide), oh: open * round, ih: open * wide }
}
