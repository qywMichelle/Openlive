// One scarf, with an offline rehearsal and an optional text-only model.
// Advance only on a completed utterance. Questions never spend a product beat.
const sections = [
  ['配色观察', /颜色|配色|驼色|红线/, 'hold', [
    '先把围巾展开，离远一点看，面积最大的颜色是驼色。',
    '把视线移到格子交叉的地方，深色线条一下就清楚了。',
    '把浅色的部分留在脸旁边，再把深色的格子放低一点。',
    '从驼色底上找那条细红线，它比旁边的深色条纹窄得多。',
    '把有深棕宽条的一面翻出来，看看领口的轮廓有什么变化。',
    '并排看浅色细条和深色宽条，两种线的粗细很不一样。',
    '把红线折到里侧，再把这一角轻轻翻出来，对比一下。',
    '把格子横过来看，再换成竖着垂下去，线条走向变了。'
  ]],
  ['领口搭配', /搭配|大衣|毛衣|领口/, 'wear', [
    '米白毛衣和浅驼色挨在一起，领口的颜色过渡比较柔和。',
    '如果今天穿深灰大衣，可以把浅色的一面翻向外侧。',
    '换成黑色外套时，可以让围巾两端自然搭在前襟。',
    '高领毛衣本身已经有层次了，围巾可以松松地搭在肩上。',
    '圆领上衣可以留出一点领边，让衣服和围巾都看得见。',
    '外套上已经有图案的话，可以把大块驼色留在正面。',
    '想用红色配件做呼应，可以先找围巾上那条很细的红线。',
    '把衣领立起来时，可以把围巾的末端收在外套里面。'
  ]],
  ['围法比较', /围法|怎么围|怎么戴|绕|转一圈/, 'model', [
    '先看三维示意，围巾两端垂在身前，不打结也可以试搭。',
    '一边稍长一点，另一边短一些，末端的层次就分开了。',
    '把长的那端松松地绕一圈，再把两端放到身前。',
    '单侧搭肩时，可以让一端留在背后，另一端自然垂下。',
    '试试把正面的结往旁边挪一点，再把上面那层摊开。',
    '穿翻领大衣时，先沿着领子搭下去，再决定要不要绕一圈。',
    '两端留得差不多长，对称的围法看起来更规整。',
    '如果想保留领口的空间，可以少绕一圈，直接披着。'
  ]],
  ['流苏与下摆', /流苏|下摆|细节|标签/, 'source', [
    '看看商品原图最下面，驼色的流苏之间夹着几缕深色。',
    '顺着这条细红线往下找，到了下摆还能看到红色。',
    '看原图右侧，流苏上方能找到两枚小标签。',
    '把围巾一端翻向里面，就可以把小标签藏在不显眼的位置。',
    '流苏分散开的时候，能看出深色格纹是从哪里延伸下来的。',
    '两端错开一点，可以避免流苏全部堆在同一个位置。',
    '如果外套下摆有很多装饰，可以把流苏收进前襟。',
    '对照一下标签和格纹的位置，挑一个自己喜欢的朝向。'
  ]],
  ['穿搭场景', /通勤|周末|拍照|场合|出门/, 'wear', [
    '早上通勤的时候，试试把围巾搭在素色外套里面。',
    '周末穿浅色针织衫出门，可以把格纹展开一点。',
    '站在浅色背景前拍照，可以把深棕色宽条留在肩头。',
    '室内脱下外套以后，可以把围巾从绕颈改成搭肩。',
    '背单肩包时，先把肩带放好，再让流苏垂到另一边。',
    '如果喜欢简单的配色，鞋子或者包选一种棕色就够了。',
    '想突出一件亮色上衣，可以只在领口露一点浅驼色。',
    '坐下时可以把两端理到同一侧，起身前再把流苏抖开。'
  ]],
  ['选择与回顾', /选择|对比|格纹|格子/, 'hold', [
    '如果只看第一眼，你先注意到的是驼色底，还是深棕格纹？',
    '喜欢线条利落一点，可以让一条宽格竖着垂在外套正面。',
    '偏爱柔和的感觉，就把驼色的区域摊开，让深色留在下面。',
    '想看细节时，先从红线交叉的地方找起，再顺着它看向流苏。',
    '试戴和三维画面方便看围法，核对格纹细节还得看商品原图。',
    '比较两种围法时，让外套保持不变，只换围巾两端的长度。',
    '从自己的衣柜里挑一件最常穿的大衣，想想哪一面适合放在领口。',
    '如果想再看一次，可以问我格纹、流苏或者标签在哪里。'
  ]]
]
const ideas = [
  '可以先看全貌，再把视线移回靠近脸颊的那一块。',
  '照镜子时往后退一步，更容易看出整体比例。',
  '也可以换个方向对照，看看哪一面跟今天的衣服更合拍。',
  '如果有喜欢的搭法，弹幕里告诉我，我们可以一起比较。',
  '试搭时一次只换一个位置，变化最容易看清。',
  '想让领口清爽一点，可以把露出来的花纹收窄一些。',
  '选的时候也想想平常穿得最多的那件外套。',
  '先看自己喜欢哪一种效果，再决定要不要换个围法。'
]
const sensitive = /价格|卖价|价钱|售价|到手价|多少钱|几元|多钱|下单|购买|库存|折扣|优惠|链接|发货|包邮|真假|真伪|正品|保真|品牌|牌子|商标|材质|面料|羊毛|羊绒|纯棉|真丝|涤纶|成分|长宽|多长|多宽|尺寸|洗涤|水洗|怎么洗|保暖|起球|售后|退货/
function pick(text) {
  let best, first = Infinity
  for (const row of sections) {
    const offset = text.search(row[1])
    if (offset >= 0 && offset < first) {
      first = offset
      best = row
    }
  }
  return best
}

export function cabinHost(scene) {
  return {
    ...scene, id:'cabin-host', title:'雪屋 · 十分钟自主试播',
    goal:'用十分钟讲清驼色格纹围巾的配色、围法和日常搭配。优先回答观众，未知参数不猜测。',
    makeHost: goal => new Host(goal,scene)
  }
}

class Host {
  constructor(goal,scene) {
    this.scene = scene
    this.order = sections.slice()
    this.prioritize(goal,0)
    this.index = 0
    this.count = 0
    this.recent = []
    this.opened = false
    this.pending = null
    this.intro = null
    this.introDone = false
    this.resume = false
  }

  prioritize(text,position) {
    const n = this.order.indexOf(pick(text))
    if (n > position) this.order.splice(position,0,...this.order.splice(n,1))
  }

  ended(seconds) {
    return seconds >= 600 || this.index >= this.order.length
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
    if (turn.step === '雪屋开场') {
      if (!turn.track?.video || turn.track.replaced) {
        if (rest.trim()) this.intro = rest
        else this.introDone = true
      }
      return
    }
    if (!rest.trim()) return
    this.pending = { text:rest, original:this.pending?.original || full }
  }

  completed(turn,time) {
    if (turn.step === '雪屋开场') {
      this.introDone = true
      return true
    }
    if (turn.isReply) {
      this.resume = true
      this.prioritize(turn.question,this.index+1)
      return false
    }
    const item = this.order[this.index]
    if (!item || turn.step !== item[0]) return false
    this.resume = false
    this.recent.push(this.pending?.original || turn.letters.join(''))
    this.pending = null
    this.count++
    if (time < (this.index+1)*100000 && this.count < item[3].length) return false
    this.index++
    this.count = 0
    return true
  }

  propose(input) {
    const action = (summary,...calls) => ({summary,calls})
    const question = input.messages[0]
    const query = question?.text || ''
    const reply = this.scene.replies.find(([pattern])=>pattern.test(query))?.[1]
    const section = this.order[this.index]
    // Fast speech leaves room for viewers. A message wakes the host immediately.
    const gap = this.index*100 + this.count*12.5 - input.time
    if (!question && gap > 0 && !this.resume) {
      return action('等观众提问',{name:'yield_control',wake_after:gap})
    }
    const plan = this.order.map(row=>row[0])
    if (this.intro) plan.unshift('雪屋开场')
    const calls = input.plan.join('/') === plan.join('/') ? [] : [{name:'update_plan',steps:plan}]
    if (!question && this.intro && !this.introDone) {
      return action('雪屋数字人开场',...calls,{name:'speak',step:'雪屋开场',text:this.intro})
    }
    if (!question && this.pending) {
      return action('接回未讲完的内容',...calls,{name:'speak',step:section[0],text:this.pending.text})
    }
    const step = question ? null : section[0]
    const fact = section?.[3][this.count]
    const angle = pick(query)
    let text
    if (question) {
      text = reply || (angle ? angle[3][0] : this.scene.fallback)
      if (sensitive.test(query) && !this.scene.replies.slice(0,3).some(([pattern])=>pattern.test(query))) {
        text = '这个信息还没有核实，请以商品说明或销售方的确认为准。'
      }
    } else {
      const opening = !this.opened && !this.resume ? '大家好，今天一起试试这条驼色格纹围巾。' :
        this.resume ? '接着刚才的展示，我们再看一处。' : ''
      text = opening + fact + ideas[(this.count*3+this.index)%ideas.length]
    }
    calls.push({name:'speak',text,step,reply_to:question?.ids || []})
    const result = action(question ? '优先回答围巾提问' : '继续'+step,...calls)
    if (input.time < 600 && !sensitive.test(query)) {
      result.brief = {goal:input.goal, focus:step || '回答观众', question:query,
        detail:question ? reply || angle?.[3][0] || '' : fact,
        previous:this.recent.slice(-3), resume:this.resume}
    }
    return result
  }
}

export function hostShot(current, spoken) {
  if (!current) return 'wear'
  if (/标签|吊牌/.test(spoken)) return 'label'
  if (/流苏|下摆|商品原图/.test(spoken)) return 'source'
  if (/绕|围法|三维/.test(spoken)) return 'model'
  if (/展开|红线|格子|格纹/.test(spoken)) return 'hold'
  return sections.find(row=>row[0]===current.step)?.[2] || 'wear'
}
