// These are visible features or styling actions, not claims about the material.
// Leave a few completed beats between mentions. A distinctive accent needs longer.
const points = [
  ['红线', /红.{0,5}(?:线|丝|纹|条|格|点缀)|(?:细线|线条).{0,4}红|一抹红|一点红/, 7],
  ['驼色底', /驼色|浅驼|驼底/, 2],
  ['格纹宽条', /格纹|格子|宽条|宽格|深棕|深浅条|条纹/, 2],
  ['流苏', /流苏|穗子|须边/, 2],
  ['标签', /标签|吊牌|小标/, 3],
  ['领口', /领口|衣领|领边|高领|翻领/, 2],
  ['搭肩', /搭肩|搭在肩|披在肩|搭到肩/, 3],
  ['绕颈', /绕.{0,3}圈|绕颈|围一圈/, 3],
  ['长短', /一长一短|长短|长一[点些]|短一[点些]|错开/, 2]
]

function features(text) {
  return points.filter(([,pattern])=>pattern.test(text)).map(([key])=>key)
}

export class PointMemory {
  constructor(source) {
    this.last = new Map(source?.last)
    this.used = new Set(source?.used)
  }

  // Includes answers and confirmed prefixes. Never read the unplayed tail.
  heard(spoken, beat) {
    for (const key of features(spoken)) this.last.set(key,beat)
  }

  cooling(beat) {
    return points.filter(([key,,gap])=>this.last.has(key) && beat - this.last.get(key) <= gap).map(([key])=>key)
  }

  select(facts, beat) {
    const avoid = this.cooling(beat)
    const available = facts.filter(fact=>!this.used.has(fact))
    // Prefer a fresh angle. When only related facts remain, vary the action.
    const cost = fact => features(fact).filter(key=>avoid.includes(key))
      .reduce((sum,key)=>sum+(key==='红线' ? 10 : 1),0)
    return available.sort((a,b)=>cost(a)-cost(b))[0]
  }

  brief(fact, beat) {
    const focus = features(fact)
    const omit = this.cooling(beat).filter(key=>!focus.includes(key))
    return fact + '只展开这一个动作或观察，不额外总结配色。' +
      (omit.length ? '刚讲过' + omit.join('、') + '，本段略过。' : '')
  }

  repeats(text, fact, recent) {
    // Even a new opening may be followed by the same styling tip.
    const prior = recent.slice(-6).join('。')
    for (const clause of text.split(/[，。！？；、]/)) {
      for (let i=0; i+7<=clause.length; i++) {
        if (prior.includes(clause.slice(i,i+7))) return true
      }
    }
    const beat = recent.length
    const asked = features(fact)
    const avoid = this.cooling(beat)
    return features(text).some(key=>avoid.includes(key) && !asked.includes(key))
  }
}
