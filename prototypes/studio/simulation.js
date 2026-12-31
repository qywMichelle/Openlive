// Simulation time is measured in milliseconds. The UI owns the wall clock.
const scenes = [
  {
    id: 'keyboard', title: '机械键盘选购指南',
    chapters: ['开场介绍', '轴体手感', '键盘配列', '选购总结'],
    script: [
      '大家好，我是小麦！今天我们聊聊第一把机械键盘怎么选。先试手感，再看桌面空间，最后一起定预算。',
      '先聊轴体。喜欢直上直下，可以试试红轴。想让手指感觉到按键触发的段落，可以试试茶轴。',
      '再看看桌面。经常输入数字，保留数字区会方便很多。如果桌面很小，试试去掉数字区的紧凑配列。',
      '最后记住三个问题。需要多安静？用不用数字区？预算有多少？带着答案去试打，看看哪一把最顺手。'
    ],
    preview: ['来啦，准备入坑机械键盘！', '今天想听听不同轴体的区别', '正好想给办公室换一把 👀'],
    questions: ['红轴和茶轴怎么选？', '办公室用哪种？', '预算三百够吗？'],
    replies: [
      [/办公|安静|静音|声音|吵/, '在办公室，可以先试静音轴，再听听空格键和回车键的声音。大键也会影响整体音量。'],
      [/预算|价格|多少[钱元]|贵|便宜|百|\d/, '预算有限时，先看配列和手感。无线、灯效和额外配件，可以按实际需要取舍。'],
      [/轴|手感/, '红轴按下去比较顺滑，茶轴中间有一点段落感。试着连续打一小段文字，更容易感受到区别。'],
      [/尺寸|数字|配列|大小/, '可以先用纸比一下键盘的尺寸，给鼠标留够空间。如果经常做表格，记得留一个数字区。']
    ]
  },
  {
    id: 'coffee', title: '手冲咖啡入门',
    chapters: ['开场介绍', '准备器具', '注水技巧', '风味回顾'],
    script: [
      '欢迎来到小麦的咖啡角！今天我们一起冲一杯咖啡，从手边的器具开始，看看怎么找到自己喜欢的味道。',
      '准备滤杯、滤纸和分享壶，先把滤纸打湿，倒掉润洗的水，再放入磨好的咖啡粉。',
      '开始注水吧。先让粉均匀湿润，稍等一会，再用稳定的小水流分次注入，观察水位的变化。',
      '等咖啡稍微凉一点再尝尝。记下这次的用量和味道，下次只改一个条件，比较容易找到喜欢的冲法。'
    ],
    preview: ['今天带着杯子来的！', '想试试自己在家冲咖啡', '我最喜欢带果香的豆子 ☕'],
    questions: ['粉水比怎么选？', '味道太苦怎么办？', '要买哪些器具？'],
    replies: [
      [/比例|粉水|多少|克/, '可以从一份咖啡粉配十五份水试起。比如十五克粉配两百二十五克水，再按喜好调整。'],
      [/苦|涩|研磨/, '如果觉得苦涩，下次可以把粉磨粗一点，保持其他条件不变，看看味道有没有变化。'],
      [/器具|买|预算|钱/, '先准备滤杯、匹配的滤纸和杯子，家里有厨房秤也可以用上。手冲壶能让水流更好控制。']
    ]
  }
]

// Share the keyboard catalogue, but keep the camera show distinct from ordinary Q&A.
const keyboardShow = {
  ...scenes[0], id: 'cloud75', product: 'cloud75',
  chapters: ['整机亮相', '紧凑配列', '拆看轴体', '大键试按'],
  script: [
    '大家好，我是小麦。今天来看云雀七十五。橙色的回车键，配上右上角的银色旋钮，你喜欢这个配色吗？',
    '从上面看，方向键还在，右边省掉了数字区。桌子小的朋友，可以多给鼠标留点空间。',
    '把这个键帽取下来，看看底下的红色轴芯。这款用的是静音线性轴，按下去是直上直下的手感。',
    '再按一下空格键。挑键盘的时候，记得也听听这些大键的声音。回到全景，云雀七十五的模拟价是二百六十九元。'
  ]
}

const viewers = ['橘子汽水', '阿远', '薄荷糖', '小林', '星野']
const autoTimes = [5500, 23800, 48000]

class Simulation {
  constructor(scene = scenes[0], auto = true, generate = null) {
    this.generate = generate
    this.history = []
    this.failed = false
    this.scene = scene
    this.auto = auto
    this.phase = 'ready'
    this.time = this.next = this.cue = 0
    this.carry = 0
    this.current = null
    this.queue = []
    this.events = []
    this.chat = auto ? scene.preview.map((text, i) => ({ author: viewers[i], text })) : []
  }

  log(text) {
    this.events.push({ time: this.time, text })
  }

  start() {
    if (this.phase !== 'ready') return
    this.phase = 'live'
    this.log('开始试播 · ' + this.scene.title)
    this.speak()
  }

  send(author, text) {
    if (this.phase !== 'live' || !author.trim() || !text.trim()) return false
    const message = { author, text, time: this.time }
    this.chat.push(message)
    this.queue.push(message)
    this.log(author + ' 发送弹幕 · ' + text)
    return true
  }

  reply({ author, text }) {
    const match = this.scene.replies.find(([pattern]) => pattern.test(text))
    if (this.scene.cabin) return match?.[1] || this.scene.fallback
    if (match) return author + '，' + match[1]
    if (/你好|嗨|哈喽|来了|hello|hi\b/i.test(text)) return '欢迎' + author + '，很高兴见到你！今天聊的是' + this.scene.title + '。'
    const excerpt = [...text].slice(0, 14).join('') + ([...text].length > 14 ? '…' : '')
    return author + '，看到你说的「' + excerpt + '」了。这个话题先记下，欢迎大家也分享自己的经验。'
  }

  speak() {
    const message = this.queue.shift()
    if (!message && this.next >= this.scene.script.length) return
    const label = message ? '回复 ' + message.author : this.scene.chapters[this.next]
    const fallback = message ? this.reply(message) : this.scene.script[this.next++]
    const turn = {
      label, isReply: !!message, question: message?.text ?? null,
      pending: !!this.generate && !this.failed, start: this.time, letters: []
    }
    this.current = turn
    if (!turn.pending) {
      this.begin(turn, fallback)
      return
    }
    turn.controller = new AbortController()
    this.log('正在思考 · ' + label)
    this.think(turn, message, fallback)
  }

  async think(turn, message, fallback) {
    const input = {
      topic: this.scene.title,
      segment: this.scene.chapters[Math.max(0, this.next - 1)],
      question: message ? { author: message.author, text: message.text } : null,
      history: this.history.slice(-4)
    }
    let line
    try {
      line = await this.generate(input, turn.controller.signal)
      if (typeof line !== 'string' || !line.trim()) throw new Error('empty')
    } catch {
      if (this.current !== turn) return
      this.failed = true
      this.log('模型暂不可用，本场切换为固定讲稿')
      line = fallback
    }
    if (this.current !== turn) return
    if (this.phase === 'paused') turn.saved = line
    else this.begin(turn, line)
  }

  begin(turn, line) {
    turn.letters = [...line.trim()]
    turn.start = this.time
    turn.pending = false
    turn.saved = null
    if (this.voice) {
      turn.track = this.voice.play(turn.letters.join(''), turn)
      turn.visible = 0
      this.log((turn.track?.video ? '本地视频 · ' : '合成语音 · ') + turn.label)
    } else this.log('开始发言 · ' + turn.label)
  }

  get subtitle() {
    if (!this.current) return ''
    const { start, letters, track, visible } = this.current
    if (track) return letters.slice(0, visible).join('')
    return letters.slice(0, 1 + Math.floor((this.time - start) / 175)).join('')
  }

  // A single clock drives script, chat and captions. No per-turn timeout survives a cut.
  tick(ms) {
    if (this.phase !== 'live') return
    // Fixed steps keep simultaneous chat and speech boundaries consistent at every speed.
    this.carry += ms
    while (this.phase === 'live' && this.carry >= 50) {
      this.carry -= 50
      this.step()
    }
  }

  get speechRemaining() {
    if (!this.current || this.current.pending) return 0
    if (this.current.track) return this.current.remaining || 0
    return this.current.letters.length * 175 + 900 - (this.time - this.current.start)
  }

  advance() {
    this.time += 50
    while (this.auto && this.cue < this.scene.questions.length && this.time >= autoTimes[this.cue]) {
      this.send(viewers[this.cue + 1], this.scene.questions[this.cue])
      this.cue++
    }
    const turn = this.current
    if (turn?.track) {
      const { visible, played, remaining, done, failed, interrupted } = turn.track.progress()
      if (!turn.visible && visible) {
        turn.start = this.time
        this.log('开始发言 · ' + turn.label)
      }
      Object.assign(turn, { visible, played, remaining })
      if (failed) {
        this.voice = null
        this.voiceFailed = true
        this.log('语音不可用 · 本场切换字幕')
        if (turn.track.partialFailure) this.failedChapter = turn.step || turn.label
        if (visible || turn.track.partialFailure) this.finish('语音中断')
        else {
          turn.track = null
          turn.start = this.time
        }
      } else if (done) this.finish('说完')
      else if (interrupted) this.finish('自然插话')
      return
    }
    if (turn && !turn.pending && this.speechRemaining <= 0) {
      this.finish('说完')
    }
  }

  step() {
    this.advance()
    if (!this.current && this.time >= this.availableAt) this.speak()
  }

  finish(reason) {
    if (!this.current) return
    if (this.current.track) {
      this.current.track.stop()
      // Without word timestamps only fully played segments are certain on interruption.
      if (reason !== '说完') this.current.visible = this.current.played || 0
    }
    this.current.controller?.abort()
    const entry = { question: this.current.question, spoken: this.subtitle }
    if (entry.spoken) {
      this.history.push(entry)
      if (this.history.length > 4) this.history.shift()
    }
    this.log(reason + ' · ' + this.current.label + ' · ' + this.subtitle)
    this.current = null
    this.availableAt = this.time + 650
    return entry
  }

  togglePause() {
    if (!['live', 'paused'].includes(this.phase)) return
    this.phase = this.phase === 'live' ? 'paused' : 'live'
    this.voice?.pause(this.phase === 'paused')
    this.log(this.phase === 'paused' ? '暂停试播' : '继续试播')
    if (this.phase === 'live' && this.current?.saved) this.begin(this.current, this.current.saved)
  }

  stop() {
    if (!['live', 'paused'].includes(this.phase)) return
    this.finish('停止发言')
    this.phase = 'ended'
    this.queue = []
    this.log('试播结束')
  }
}

if (typeof module !== 'undefined') module.exports = { Simulation, scenes, keyboardShow, viewers }
