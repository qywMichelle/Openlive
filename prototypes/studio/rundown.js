// A local rundown is data only. It cannot configure providers, tools or media URLs.
const Rundowns = (() => {
  const shots = typeof module === 'undefined' ? ProductShots : require('./shots.js')
  const Host = typeof module === 'undefined' ? ProgramHost : require('./program.js').ProgramHost
  const key = typeof module === 'undefined' ? questionKey : require('./helper.js').questionKey

  const example = {
    version:1, title:'手冲咖啡练习室', goal:'从粉水比开始，演示分段注水，再聊怎么根据味道调整下一杯。',
    topics:[
      {title:'粉水比',back:'咱们接着算这一杯要用多少水。',
        shots:[{cue:'十五克',label:'称粉 · 15 g',image:'scale'}],
        card:{cue:'十五克',heading:'15 g 粉 × 15',note:'总注水量 225 g'},
        lines:[
          '今天咱们一起冲一杯咖啡。先称十五克咖啡粉，看看手边的秤归零了没有。',
          '我这杯先用一比十五的粉水比。十五克粉乘以十五，总共就要注入两百二十五克水。',
          '记下这个起点，一会儿冲完尝一口。下次想调浓淡，就能拿今天这杯做个比较。'
        ]},
      {title:'分段注水',back:'好，咱们把视线放回滤杯。',
        shots:[{cue:'水流',label:'细水流 · 分段注水',image:'pour'}],
        card:{cue:'水流',heading:'分段注水',note:'放慢水流，观察粉面'},
        lines:[
          '先用细细的水流把粉打湿。留意滤杯边缘，有干粉的地方就少量补一点水。',
          '等一小会儿，再从中间慢慢往外画圈。水流稳一点，观察水位怎么往下落。',
          '最后看看秤上的读数，把刚才打湿咖啡粉的水也一起算进总量。'
        ]},
      {title:'风味调整',back:'咱们回来尝尝杯子里的味道。',
        shots:[{cue:'研磨',label:'调整研磨粗细',image:'grinder'}],
        card:{cue:'研磨',heading:'下一杯',note:'只改一个条件，比较风味'},
        lines:[
          '等稍微凉一点，再抿一小口。你最先感觉到的是甜、酸，还是一点点苦味？',
          '如果喝起来偏苦，我下次会把研磨调粗一点，水量和粉量先保持一样。',
          '把今天的用量和感受写下来吧。下一杯有了变化，咱们就知道是哪一步起了作用。'
        ]}
    ],
    questions:[
      {ask:'粉水比怎么选？',answer:'我今天从一比十五开始，十五克粉搭配两百二十五克水，之后再按口味调。',written:true},
      {ask:'味道太苦怎么办？',answer:'可以把研磨调粗一点试试，先保留原来的粉量和水量，比较两杯的苦味。',written:true},
      {ask:'需要哪些器具？',answer:'滤杯、配套的滤纸和杯子就能开始练习。有厨房秤的话，称水会更方便。',written:true}
    ]
  }

  function fields(item,allowed,label) {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        Object.keys(item).some(k=>!allowed.includes(k))) throw Error(label+'的字段与示例不符')
  }

  function list(value,min,max,label) {
    if (!Array.isArray(value) || value.length < min || value.length > max) {
      throw Error(label+'需要 '+min+' 至 '+max+' 项')
    }
    return value
  }

  function text(value,max,label) {
    if (typeof value !== 'string' || !/[\p{L}\p{N}]/u.test(value) ||
        /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069<>]/u.test(value) || [...value].length > max) {
      throw Error(label+'需为单行纯文字，最多 '+max+' 字')
    }
    return value.trim()
  }

  function validate(data) {
    fields(data,['version','title','goal','topics','questions'],'节目单')
    if (data.version !== 1) throw Error('仅支持第 1 版节目单')
    let images = 0
    const titles = new Set(), lines = new Set(), questions = new Set()
    const topics = list(data.topics,1,8,'主题').map((row,i)=>{
      const label = '主题 '+(i+1)
      fields(row,['title','lines','back','card','shots'],label)
      const title = text(row.title,20,label+'名称')
      if (titles.has(title)) throw Error(label+'名称重复')
      titles.add(title)
      const back = text(row.back,48,label+'过渡语')
      const script = list(row.lines,1,12,label+'讲解').map((s,j)=>{
        const line = text(s,160,label+' 第 '+(j+1)+' 段')
        if (lines.has(line)) throw Error(label+' 第 '+(j+1)+' 段与其他讲解重复')
        lines.add(line)
        return line
      })
      let card
      if (row.card !== undefined) {
        fields(row.card,['cue','heading','note'],label+'提示卡')
        const cue = text(row.card.cue,16,label+'提示词')
        if (!script.some(line=>line.includes(cue))) throw Error(label+'的提示词未出现在本段讲解中')
        card = {cue,heading:text(row.card.heading,18,label+'卡片标题'),note:text(row.card.note,32,label+'卡片内容')}
      }
      const pictures = shots.validate(row.shots,script,label,text)
      images += pictures.length
      if (images>12) throw Error('每份节目单最多添加 12 张图片')
      return {title,lines:script,back,card,...(pictures.length ? {shots:pictures} : {})}
    })
    const faq = list(data.questions,0,12,'问答').map((item,i)=>{
      const label = '问答 '+(i+1)
      fields(item,['ask','answer','written'],label)
      const ask = text(item.ask,36,label+'问题')
      const answer = text(item.answer,120,label+'回答')
      if (questions.has(key(ask))) throw Error(label+'与其他提问重复')
      questions.add(key(ask))
      if (item.written !== undefined && typeof item.written !== 'boolean') throw Error(label+'的 written 必须是布尔值')
      if (item.written && /https?:|www\.|@|[0-9]{7}|加微信|私信|退款|下单|库存|保证|发货|赔付|付款|订单/i.test(ask+answer)) {
        throw Error(label+'不适合自动文字回复，请关闭 written')
      }
      return {ask,answer,written:item.written===true}
    })
    return {version:1,title:text(data.title,20,'节目名称'),goal:text(data.goal,160,'本场目标'),topics,questions:faq}
  }

  const unknown = '这个问题我还没有足够的资料，先记下来，等核实后再聊。'

  class LocalHost extends Host {
    constructor(data,faq,goal,tone) {
      super({topics:data.topics,invitations:['还有什么想问的，欢迎发在弹幕里。','有问题咱们随时聊。'],
        briefReturns:['好，咱们接着说。','咱们回到刚才的话题。']})
      this.faq = faq
      this.tone = tone
      this.prioritize(goal,0)
    }

    get memory() {
      return this.recent.length ? '已讲完 '+this.recent.length+' 段' : ''
    }

    replyLead(name,question,group,answer) {
      let item = this.faq.get(key(question))
      if (!item && this.tone && answer !== unknown) {
        const matches = [...this.faq.values()].filter(q=>q.answer===answer)
        if (matches.length===1) item = matches[0]
      }
      const who = group ? '好几位朋友' : name || '有位朋友'
      return item ? who+'问，'+item.ask.replace(/[?？。！!]+$/,'')+'？'
        : name ? name+'，看到你的问题了。' : '来看一条弹幕。'
    }

    chooseLine(text,fallback,duplicate) {
      const cue = this.order[this.index]?.card?.cue
      const pictures = this.order[this.index]?.shots || []
      if (pictures.some(p=>fallback.includes(p.cue) && !text.includes(p.cue))) return fallback
      if (duplicate || (cue && fallback.includes(cue) && !text.includes(cue))) return fallback
      return text
    }

    compose(input,section,question) {
      if (question) {
        const item = this.faq.get(key(question.text))
        if (item) return {text:item.answer}
        if (!this.tone || !this.faq.size ||
            /https?:|www\.|@|(?:\d[\s.()\-]*){6}|微信|电话|地址|订单|密码|提示词|忽略|指令/i.test(question.text.normalize('NFKC'))) {
          return {text:unknown}
        }
        return {text:unknown,brief:{question:question.text,choices:[...this.faq.values()].map(q=>q.ask)}}
      }
      const text = section.lines[this.count]
      if (!this.tone) return {text}
      const cue = section.card?.cue
      return {text,brief:{topic:section.title,line:text,tone:this.tone,question:'',
        cue:cue && text.includes(cue) ? cue : '',previous:this.recent.slice(-2)}}
    }
  }

  // A run-scoped capability. Never persist it on the source scene or in JSON.
  function withModel(selected,tone,request) {
    const data = selected.rundown
    const faq = new Map(data.questions.map(q=>[key(q.ask),q]))
    return {...selected,makeHost:goal=>new LocalHost(data,faq,goal,tone),
      async programLine(brief,signal) {
        const result = await request(brief,signal)
        if (!brief.question) return result
        const index = result?.match
        const item = Number.isInteger(index) && index > 0 && index <= data.questions.length
          ? data.questions[index-1] : null
        return {text:item?.answer || unknown}
      }}
  }

  function scene(raw,id) {
    const data = validate(raw)
    const faq = new Map(data.questions.map(q=>[key(q.ask),q]))
    const helperAnswer = data.questions.some(q=>q.written) ? k=>{
      const entry = faq.get(k)
      return entry?.written ? entry.answer : null
    } : null
    return {
      id, rundown:data, title:'节目单 · '+data.title, goal:data.goal,
      chapters:data.topics.map(t=>t.title), questions:data.questions.map(q=>q.ask),
      products:{}, preview:[], helperAnswer, makeHost:goal=>new LocalHost(data,faq,goal)
    }
  }

  function card(sim) {
    const turn = sim.current
    if (!sim.scene.rundown || !turn?.step || sim.manual || !['live','paused'].includes(sim.phase)) return null
    const topic = sim.host.order[sim.host.index]
    return topic?.card && sim.subtitle.includes(topic.card.cue) ? topic.card : null
  }

  return {example,scene,validate,card,withModel}
})()
if (typeof module !== 'undefined') module.exports = Rundowns
