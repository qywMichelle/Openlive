// One analyser for the sound already routed to the speakers. Never start a second player.
const spectrum = new Uint8Array(512)

export function voiceCue(sim, output, shot, speaking) {
  let low = 0, high = 0
  if (speaking && output?.active) {
    output.analyser.getByteFrequencyData(spectrum)
    const hz = output.context.sampleRate / output.analyser.fftSize
    for (let i=1; i<spectrum.length && i*hz<3600; i++) {
      const strength = Math.pow(10,(spectrum[i]-255)/73)
      if (i*hz < 850) low += strength
      if (i*hz > 1400) high += strength
    }
  }
  return {shot,time:sim.time/1000,paused:sim.phase === 'paused',speaking,low,high}
}

// The detail panel and the player own their respective timelines. A prepared
// utterance, a delayed network reply or a stale subtitle must not drive the face.
export function programCue(sim, output, detail) {
  if (!sim.scene.rundown) return null
  const turn = sim.current
  const track = turn?.track
  const onAir = sim.phase === 'live' || sim.phase === 'paused'
  let shot = 'rest'
  if (onAir && turn) {
    if (sim.manual) shot = 'manual'
    else if (detail) shot = 'detail'
    else if (turn.isReply) shot = 'reply'
    else shot = turn.returning ? 'return' : 'explain'
  }
  const speaking = !!(sim.phase === 'live' && !sim.voiceFailed &&
    track && track === output?.active && !track.silent && !track.failed && track.stoppedAt == null &&
    !output.paused && output.context.state === 'running' &&
    track.parts.some(p=>p.start <= output.context.currentTime && output.context.currentTime < p.until))
  return voiceCue(sim,output,shot,speaking)
}
