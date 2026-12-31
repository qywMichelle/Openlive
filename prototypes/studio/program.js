// The player owns the clock. Only played text and completed turns advance a run.
class ProgramHost {
  constructor({topics, invitations, briefReturns, openingStep = '', openingReturn,
    duration = Infinity, topicSeconds = Infinity, lineSeconds = 0}) {
    this.order = topics.slice()
    this.invitations = invitations
    this.briefReturns = briefReturns
    this.openingStep = openingStep
    this.openingReturn = openingReturn
    this.duration = duration
    this.topicSeconds = topicSeconds
    this.lineSeconds = lineSeconds
    this.index = this.count = 0
    this.recent = []
    this.opened = this.resume = this.introDone = false
    this.pending = this.intro = null
    this.invitedAt = -Infinity
    this.invitationIndex = this.shortReturns = 0
  }

  returnLine(time) {
    const remaining = this.duration*1000 - time
    if (this.ended(time/1000) || remaining <= 4000) return null
    if (time-this.invitedAt < 90000 || remaining <= 10000) {
      return {lead:'',text:this.briefReturns[this.shortReturns++ % this.briefReturns.length]}
    }
    this.invitedAt = time
    return {
      lead:this.invitations[this.invitationIndex++ % this.invitations.length],
      text:this.intro && !this.introDone ? this.openingReturn : this.order[this.index].back
    }
  }

  // Project onto a private copy. Never spend a topic on speculative audio.
  fork() {
    return Object.assign(Object.create(Object.getPrototypeOf(this)),this,{
      order:this.order.slice(),recent:this.recent.slice()
    })
  }

  preview(turn,end,goal,plan) {
    const next = this.fork()
    next.heard(turn,turn.letters.join(''))
    next.completed(turn,end)
    if (next.ended(end/1000)) return null
    return {next,draft:next.propose({time:end/1000,goal,plan,messages:[]})}
  }

  ended(seconds) {
    return seconds >= this.duration || this.index >= this.order.length
  }

  heard(turn,spoken) {
    if (turn.step && spoken.length >= 3) {
      this.opened = true
      this.resume = true
    }
  }

  defer(turn, spoken) {
    if (!turn.step || turn.isReply) return
    const full = turn.letters.join('')
    const rest = full.slice(spoken.length)
    if (turn.step === this.openingStep) {
      // A recording retains its own playhead. Only a text fallback needs a suffix.
      if (!turn.track?.video || turn.track.replaced) {
        if (rest.trim()) this.intro = rest
        else this.introDone = true
      }
      return
    }
    if (rest.trim()) this.pending = {text:rest,original:this.pending?.original || full}
  }

  completed(turn,time) {
    if (turn.step && turn.step === this.openingStep) {
      this.introDone = true
      return true
    }
    if (turn.isReply) {
      this.resume = true
      this.prioritize(turn.question,this.index+1)
      return false
    }
    const item = this.order[this.index]
    if (!item || turn.step !== item.title) return false
    this.resume = false
    this.recent.push(this.pending?.original || turn.letters.join(''))
    this.pending = null
    this.count++
    const limit = item.lines.length + (this.continuous ? item.extra?.length || 0 : 0)
    if (time < (this.index+1)*this.topicSeconds*1000 && this.count < limit) return false
    this.index++
    this.count = 0
    return true
  }

  prioritize(text,position) {
    const n = this.order.findIndex(row=>text.includes(row.title))
    if (n > position) this.order.splice(position,0,...this.order.splice(n,1))
  }

  propose(input) {
    const question = input.messages[0]
    const section = this.order[this.index]
    if (this.lineSeconds && !this.continuous && !question && !this.resume) {
      const gap = this.index*this.topicSeconds + this.count*this.lineSeconds - input.time
      if (gap > 0) return {summary:'等观众提问',calls:[{name:'yield_control',wake_after:gap}]}
    }
    const plan = this.order.map(row=>row.title)
    if (this.intro) plan.unshift(this.openingStep)
    const calls = input.plan.length === plan.length && plan.every((s,i)=>s===input.plan[i])
      ? [] : [{name:'update_plan',steps:plan}]
    if (!question && this.intro && !this.introDone) {
      calls.push({name:'speak',step:this.openingStep,text:this.intro})
      return {summary:this.openingStep,calls}
    }
    if (!question && this.pending) {
      calls.push({name:'speak',step:section.title,text:this.pending.text})
      return {summary:'接回未讲完的内容',calls}
    }
    const step = question ? null : section.title
    const {text,brief} = this.compose(input,section,question)
    calls.push({name:'speak',text,step,reply_to:question?.ids || []})
    return {summary:question ? '优先回答观众提问' : '继续'+step,calls,...(brief ? {brief} : {})}
  }
}

if (typeof module !== 'undefined') module.exports = { ProgramHost }
