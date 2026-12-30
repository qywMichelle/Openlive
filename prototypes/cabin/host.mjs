import { PointMemory } from './points.mjs'

// One scarf, with an offline rehearsal and an optional text-only model.
// Advance only on a completed utterance. Questions never spend a product beat.
const sections = [
  ['配色观察', /颜色|配色|驼色|红线/, 'hold', [
    '先把围巾展开，离远一点看，面积最大的颜色是驼色。照镜子时往后退一步，更容易看出整体比例。',
    '把视线移到格子交叉的地方，深色线条一下就清楚了。把旁边空出来的那一块也放进视线里，对比就出来了。',
    '把浅色的部分留在脸旁边，再把深色的格子放低一点。如果想要脸旁边的轮廓更清楚，也可以把深浅两面换个位置。',
    '从驼色底上找那条细红线，它比旁边的深色条纹窄得多。不想让它太显眼，就让这条线刚好贴着折边。',
    '把有深棕宽条的一面翻出来，看看领口的轮廓有什么变化。同一件上衣，换一面就能看到两种不同的轮廓。',
    '并排看浅色细条和深色宽条，两种线的粗细很不一样。挑一条做折边的参照，围起来更容易理齐。',
    '沿着一条浅色细条对折，再把折边翻开一点，看看边缘的变化。折边留得越宽，正面能看到的图案就越少。',
    '把格子横过来看，再换成竖着垂下去，线条走向变了。拍照时也可以试着斜搭，让画面里多一条斜线。'
  ]],
  ['领口搭配', /搭配|大衣|毛衣|领口/, 'wear', [
    '米白毛衣和浅驼色挨在一起，领口的颜色过渡比较柔和。可以稍微往下拉一点，露出毛衣原本的纹路。',
    '如果今天穿深灰大衣，可以把浅色的一面翻向外侧。大衣扣起来以后，左右各留一小块浅色就好。',
    '换成黑色外套时，可以让围巾两端自然搭在前襟。试试让两端顺着门襟垂下来，和扣子排在一起。',
    '高领毛衣本身已经有层次了，围巾可以松松地搭在肩上。我会把靠近下巴的地方拨松一点，转头更自在。',
    '圆领上衣可以留出一点领边，让衣服和围巾都看得见。把靠近脖子的那层轻轻往外翻，上衣的弧线就露出来了。',
    '外套上已经有图案的话，可以把大块驼色留在正面。这样外套的花色和围巾上的线条就不会全挤在一起。',
    '想和耳饰一起戴，可以把围巾往肩膀处压低一点，让耳饰露出来。转一下头看看，别让耳饰的下沿碰到围巾。',
    '把衣领立起来时，可以把围巾的末端收在外套里面。再把前面压平，扣外套时就不容易鼓起一团。'
  ]],
  ['围法比较', /围法|怎么围|怎么戴|绕|转一圈/, 'model', [
    '先看三维示意，围巾两端垂在身前，不打结也可以试搭。正面看一遍，再把视角转到侧面，看两边落在哪里。',
    '一边稍长一点，另一边短一些，末端的层次就分开了。穿短外套时，我会把短的一边提到衣摆附近。',
    '把长的那端松松地绕一圈，再把两端放到身前。绕完用手指把贴着下巴的那一层拨松一点。',
    '单侧搭肩时，可以让一端留在背后，另一端自然垂下。如果想让正面更干净，就让前面这一端贴着衣襟。',
    '试试把正面的结往旁边挪一点，再把上面那层摊开。结放在一侧以后，正中间就空出来放项链了。',
    '穿翻领大衣时，先沿着领子搭下去，再决定要不要绕一圈。可以先露出外套的翻边，这样搭好了也看得见衣服的剪裁。',
    '两端留得差不多长，对称的围法看起来更规整。找一颗扣子当参照，左右对齐就很方便。',
    '如果想保留领口的空间，可以少绕一圈，直接披着。披好以后让背后那一段铺平，就不会全堆在脖子后面。'
  ]],
  ['流苏与下摆', /流苏|下摆|细节|标签/, 'source', [
    '看看商品原图最下面，驼色的流苏之间夹着几缕深色。从左边慢慢看到右边，深色的几束之间还隔着浅色。',
    '顺着一束穗子往上找，看看它和下摆相接的地方。和上面的图案连起来看，会更容易找到这束的起点。',
    '看原图右侧，流苏上方能找到两枚小标签。两枚一上一下，找的时候可以先看那枚大一点的。',
    '把围巾一端翻向里面，就可以把小标签藏在不显眼的位置。也可以把这一端放到身后，换另一端留在正面。',
    '流苏分散开的时候，能看出深色格纹是从哪里延伸下来的。想拍清楚的话，可以把这一段放在素色背景前。',
    '两端错开一点，可以避免流苏全部堆在同一个位置。我一般先拿住其中一端，另一端往下放一点再松手。',
    '如果外套下摆有很多装饰，可以把流苏收进前襟。也可以只露出一侧，给衣服下方的图案留点位置。',
    '对照一下标签和格纹的位置，挑一个自己喜欢的朝向。试戴前先看一下两面，决定把哪面朝向镜头。'
  ]],
  ['穿搭场景', /通勤|周末|拍照|场合|出门/, 'wear', [
    '早上通勤的时候，试试把围巾搭在素色外套里面。扣好外套只留上面一小截，拿包的时候更方便。',
    '周末穿浅色针织衫出门，可以把格纹展开一点。如果想让针织的纹路也露出来，就把外沿往回折一指宽。',
    '站在浅色背景前拍照，可以把深棕色宽条留在肩头。让那一块深色落在靠近背景的一侧，肩膀的轮廓就更清楚了。',
    '室内脱下外套以后，可以把围巾从绕颈改成搭肩。把背后的那一段放宽，前面只留窄窄的两条。',
    '背单肩包时，先把肩带放好，再让流苏垂到另一边。试着把包拿下来再背一次，看看哪边不容易被带跑。',
    '如果喜欢简单的配色，鞋子或者包选一种棕色就够了。例如今天已经背了棕色小包，鞋子就可以选素色。',
    '想突出一件亮色上衣，可以只在领口露一点浅驼色。先把上衣的正面留出来，再决定围巾露多宽。',
    '坐下时可以把两端理到同一侧，起身前再把流苏抖开。不妨先看看椅背的位置，别把一端压在背后。'
  ]],
  ['选择与回顾', /选择|对比|格纹|格子/, 'hold', [
    '如果只看第一眼，你先注意到的是驼色底，还是深棕格纹？把画面缩小一点看看，第一眼看到的往往就是你想保留的部分。',
    '喜欢线条利落一点，可以让一条宽格竖着垂在外套正面。用前襟的直线做参照，稍微偏一点也能看出变化。',
    '偏爱柔和的感觉，就把驼色的区域摊开，让深色留在下面。把两边叠起来一些，外面就能留出一整块浅色。',
    '想看细节时，先从格子交叉的地方找起，再顺着它看向流苏。用手指沿着一条线往下比一比，就能看出它的走向。',
    '试戴和三维画面方便看围法，核对格纹细节还得看商品原图。挑的时候把两种画面分开看，先选位置，再核对颜色。',
    '比较两种围法时，让外套保持不变，只换围巾两端的长度。拍两张正面照放在一起，就知道自己更喜欢哪一种比例了。',
    '从自己的衣柜里挑一件最常穿的大衣，想想哪一面适合放在领口。如果常常把大衣扣起来，就按扣好以后的样子试搭。',
    '如果想再看一次，可以问我格纹、流苏或者标签在哪里。也可以告诉我你常穿的外套颜色，我们一起挑个搭法。'
  ]]
]
// Extra angles only for fast voiced sessions, in the original topic order.
const extras = [
  ['选一个格子的角当起点，沿横向找到下一个角。展开时看间距，折起来看两层能不能对齐。',
   '把围巾一半放在浅色衣服旁，一半放到深外套边。比较一下哪一侧的边缘更清楚。',
   '拿手机拍张半身照再缩小，先看看哪一块颜色最抓眼。试着把它移到另一边再拍一张。',
   '把围巾靠近脸的一侧翻到背面，另一侧照旧。两边露出的颜色不同，正好做个对照。',
   '顺着中间的深条往上找，看看它经过了几个浅色块。把宽条放到肩膀外侧再看，轮廓更明显。',
   '挑一件和围巾明暗接近的上衣，看看交界处清不清楚。觉得太接近就换成深色内搭。'],
  ['有帽子的外套，可以先把帽子理到后面。把正面这一层铺平，再把两端顺着拉链放下来。',
   '衬衫领尖可以留在外面。围巾往下搭一点，两边领尖就能露出来，正面看有个小三角。',
   '如果外套有很宽的翻边，可以只搭一侧。空出另一边，看看和两边都搭上相比有什么变化。',
   '想戴长项链时，把围巾搭在衣服外面。两端各往旁边让一点，让吊坠留在正中间。',
   '扎起头发以后，试试把后面那层摊开。放下头发再看一次，看看哪一种更显利落。',
   '拉链外套可以先拉到胸口。把围巾较短的一头放进去，再把外面那一层整理平整。'],
  ['把围巾对折后留一个小圈，两端一起穿过去。先别拉紧，看看结落在哪里再做调整。',
   '可以把围巾当小披肩试试。中间对准后背，往两边展开，再把左右两端搭到手臂前面。',
   '试试把两端交叉后藏进外套里。扣上第一颗扣子，看看胸前露出来的形状是不是你喜欢的。',
   '让短的一端从长的一端下面穿出来。先把前面的结放松，再慢慢朝肩膀方向挪一点。',
   '对着镜子只调左边的长度，右边先别动。等短端刚好落在胸前，再看看整体的比例。',
   '如果不想打结，可以用外套的前襟压住其中一端。另一端顺着肩头自然放下就好。'],
  ['下摆也能用来做参照。把两端并在一起，看最下方的线束有没有对齐，再轻轻分开。',
   '如果想拍清楚末端，就把手机横过来。画面下边留一点空白，让整排穗子都能看见。',
   '把一端搭在手臂上，可以看清交接的边缘。保持这一端不动，再把另一端往上提一点。',
   '想让边缘更清楚，可以把浅色的末端搭在深色衣服上。拍照前把重叠的部分拨开。',
   '下摆往里面折一小段，另一边照常垂着。对比一下露出一点穗子和完全藏住的样子。',
   '围好以后先看看两侧的边缘。把折进去的小角轻轻挑出来，再整理一下外侧的线束。'],
  ['穿风衣出门时，可以先系好腰带，再让两端自然放在腰带外。走动时记得看一下侧面。',
   '坐在桌边时，试着把长的一端往肩后搭。手边就能空出来，起身时再顺到前面。',
   '和朋友合照时，可以把有花纹的那头搭在外侧。两个人靠近一点，画面中间就能留出空白。',
   '准备开车的时候先取下围巾。把两端对齐折好，到了目的地再按喜欢的方式围上。',
   '穿长外套拍全身照时，把围巾放在身体一侧。转过一点角度，看下摆和外套的长短关系。',
   '换成双肩包时，我会先把两根肩带都调整好。最后再把两端拨到前面，避免压在肩带下面。'],
  ['如果你最常穿的是短夹克，可以对着镜子试两次。一次把两端收进去，一次留在外面，看整体比例。',
   '选一张你喜欢的试戴照，先看围巾放在哪里，再看衣服露出多少。照着这两点试搭就够了。',
   '最后可以把今天最想试的搭法记下来。下次换一件外套，只调整松紧，看看是不是还适合。',
   '想比较展开和折窄的效果，可以先固定两端的长度。把露在外面的面积减一半，再看脸旁边的变化。',
   '如果最在意围起来的层次，就看肩膀附近。把最外面的一层往下拨一点，让里面那层也能看见。',
   '试完不妨选一张正面照和一张侧面照。把喜欢的搭法留下来，下次换衣服可以直接照着试。']
]

const sensitive = /价格|卖价|价钱|售价|到手价|多少钱|几元|多钱|下单|购买|库存|折扣|优惠|链接|发货|包邮|真假|真伪|正品|保真|品牌|牌子|商标|材质|面料|羊毛|羊绒|纯棉|真丝|涤纶|成分|长宽|多长|多宽|尺寸|洗涤|水洗|怎么洗|保暖|起球|售后|退货/
// Only a complete, unambiguous viewing request can use a local answer.
// Additional questions, negation and product claims stay with the regular planner.
export function requestedShot(question) {
  if (!question) return null
  const text = question.replace(/[\s？?！!。]/gu,'')
    .replace(/^(?:请|麻烦)?(?:可以|能不能|能|帮我|给我)?/u,'').replace(/(?:吗|么|吧)$/u,'')
  if (/^(?:展开|摊开)(?:看看|看一下|一下)?$/.test(text)) return 'hold'
  if (/^转(?:一|个)圈(?:看看|看一下)?$/.test(text)) return 'model'
  if (/^(?:看一下|看看|看)?(?:标签|吊牌)(?:在哪儿?|在哪里|呢)?$/.test(text)) return 'label'
  if (text === '流苏是什么颜色') return 'source'
  if (/^(?:看一下|看看|看)?(?:流苏|下摆)(?:在哪儿?|在哪里|呢)?$/.test(text)) return 'source'
  return null
}

// Name comes from Studio's viewer selector. Only speak curated paraphrases,
// never an arbitrary chat message, contact detail or instruction.
export function replyLead(name, question, group = false) {
  const who = group ? '好几位宝宝' : name ? name + '宝宝' : '有宝宝'
  const view = requestedShot(question)
  if (view === 'label') return who + '问，标签在哪儿呀？'
  if (view === 'hold') return who + '想看展开的样子。'
  if (view === 'model') return who + '想看侧面，咱们转一圈。'
  if (view === 'source') return who + (/颜色/.test(question) ? '问，流苏是什么颜色？' : '想看流苏。')
  const neutral = group ? '好几位宝宝都问到了，咱们一起看。'
    : name ? name + '宝宝，看到你的问题啦。' : '再看一个问题。'
  if (question.length > 32 || /不问|不想|不要|别|不用|不是|先不|不看|无需|[，,。；;？?].+[^？?！!]/.test(question)) return neutral
  if (/价格|价钱|多少钱|售价/.test(question)) return who + '问价格。'
  if (/材质|面料|成分|羊绒|羊毛/.test(question)) return who + '问，这条是什么材质？'
  if (/尺寸|多长|多宽/.test(question)) return who + '在问围巾的尺寸。'
  if (/水洗|洗涤|怎么洗/.test(question)) return who + '问，围巾怎么洗？'
  if (!sensitive.test(question)) {
    if (/红线|红色细线/.test(question)) return who + '问到那条红线了。'
    if (/怎么围|怎么戴|围法/.test(question)) return who + '问，这条怎么围好看？'
    const coat = question.match(/(?:黑色?|深灰色?|米白色?|驼色?|白色?)?(?:大衣|毛衣|外套|针织衫)/)?.[0]
    if (coat && /搭|配|穿|适合/.test(question)) return who + '问，' + coat + '怎么搭？'
    if (/格子|格纹|条纹/.test(question)) return who + '问到格纹了。'
    if (/颜色|配色/.test(question)) return who + '在问配色。'
    if (/怎么搭|搭配/.test(question)) return who + '问，平时怎么搭？'
  }
  return neutral
}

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

// Short invitations alternate across the room, not once per viewer.
const returns = {
  '配色观察':'咱们接着看这条围巾的配色。',
  '领口搭配':'咱们接着看领口怎么搭。',
  '围法比较':'咱们接着试试刚才的围法。',
  '流苏与下摆':'咱们再回到围巾的下摆。',
  '穿搭场景':'咱们接着聊平时怎么穿。',
  '选择与回顾':'咱们接着挑挑适合自己的搭法。',
  '雪屋开场':'咱们接着看刚才的搭配。'
}
const invitations = [
  '宝宝们，有问题就发在弹幕里，我看到就来答。',
  '还想看哪儿，宝宝们在弹幕里告诉我呀。'
]
const briefReturns = ['好，咱们接着看。','来，咱们接着往下聊。']
export const returnClips = [...invitations,...Object.values(returns),...briefReturns]

// Restrict written replies to facts visible in this room's catalog.
export function cabinAnswer(key) {
  const q = key.replace(/^请问/,'').replace(/^(?:这条|这款)?围巾/,'')
  if (/^(标签|吊牌)(在哪儿?|在哪里|呢)$/.test(q)) return '看围巾右下方，流苏上面有两枚小标签。'
  if (/^(流苏|下摆)(在哪儿?|在哪里|呢)$/.test(q)) return '流苏就在围巾两端，顺着格纹看到下摆就能找到。'
  if (/^流苏(是什么颜色|什么颜色|有几种颜色)$/.test(q)) return '流苏以驼色为主，中间能看到几缕深色。'
  if (/^(是什么颜色|什么颜色|底色是什么|底色是什么颜色|什么配色|是什么配色)$/.test(q)) return '这条围巾是驼色底，有深浅格纹和细红线。'
  if (/^(有红线吗|红线在哪儿?|红线在哪里)$/.test(q)) return '有细红线，沿着深色格纹旁边找就能看到。'
  if (/^(怎么围|怎么戴|怎么围好看)$/.test(q)) return '可以把一端留长，松松绕一圈，再让两端自然垂在身前。'
  return null
}

export function cabinHost(scene) {
  return {
    ...scene, id:'cabin-host', title:'雪屋 · 十分钟自主试播',
    goal:'用十分钟讲清驼色格纹围巾的配色、围法和日常搭配。优先回答观众，未知参数不猜测。',
    helperAnswer:cabinAnswer,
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
    this.points = new PointMemory()
    this.alternatives = 0
    this.opened = false
    this.pending = null
    this.intro = null
    this.introDone = false
    this.resume = false
    this.invitedAt = -Infinity
    this.invitations = this.shortReturns = 0
  }

  returnLine(time) {
    if (this.ended(time/1000) || time >= 596000) return ''
    const topic = this.intro && !this.introDone ? '雪屋开场' : this.order[this.index][0]
    if (time-this.invitedAt < 90000 || time >= 590000) {
      return {lead:'',text:briefReturns[this.shortReturns++ % briefReturns.length]}
    }
    this.invitedAt = time
    return {lead:invitations[this.invitations++ % invitations.length],text:returns[topic]}
  }

  replyLead(name,question,group) {
    return replyLead(name,question,group)
  }

  prioritize(text,position) {
    const n = this.order.indexOf(pick(text))
    if (n > position) this.order.splice(position,0,...this.order.splice(n,1))
  }

  facts(item) {
    return this.count >= item[3].length ? extras[sections.indexOf(item)] : item[3]
  }

  // Project completion onto a copy. Interruptions must never commit the queued beat.
  preview(turn, end, goal, plan) {
    const next = Object.assign(Object.create(Host.prototype),this,{
      order:this.order.slice(),recent:this.recent.slice(),points:new PointMemory(this.points)
    })
    next.heard(turn,turn.letters.join(''))
    next.completed(turn,end)
    if (next.ended(end/1000)) return null
    const draft = next.propose({time:end/1000,goal,plan,messages:[]})
    return {next,draft}
  }

  ended(seconds) {
    return seconds >= 600 || this.index >= this.order.length
  }

  get memory() {
    const seen = [...this.points.last.keys()]
    return seen.length ? '已讲过 · ' + seen.join('、') : ''
  }

  heard(turn,spoken) {
    if (turn.returning) return
    // Repeating the question does not count as explaining its selling point.
    this.points.heard(spoken.slice(turn.lead?.length || 0),this.recent.length)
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
    this.points.used.add(this.fact)
    this.recent.push(this.pending?.original || turn.letters.join(''))
    this.pending = null
    this.count++
    const limit = item[3].length + (this.continuous ? extras[sections.indexOf(item)].length : 0)
    if (time < (this.index+1)*100000 && this.count < limit) return false
    this.index++
    this.count = 0
    return true
  }

  // Reject an overused aside before TTS, without spending a second model request.
  chooseLine(text, fallback, duplicate) {
    if (duplicate || this.points.repeats(text,this.fact,this.recent)) {
      this.alternatives++
      return fallback
    }
    return text
  }

  propose(input) {
    const action = (summary,...calls) => ({summary,calls})
    const question = input.messages[0]
    const query = question?.text || ''
    const view = requestedShot(query)
    const lookup = view ? query.replace(/\s/gu,'') : query
    const reply = this.scene.replies.find(([pattern])=>pattern.test(lookup))?.[1]
    const section = this.order[this.index]
    // Fast speech leaves room for viewers. A message wakes the host immediately.
    const gap = this.index*100 + this.count*12.5 - input.time
    if (!this.continuous && !question && gap > 0 && !this.resume) {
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
    const fact = question ? null : this.points.select(this.facts(section),this.recent.length)
    const angle = pick(query)
    let text
    if (question) {
      text = reply || (angle ? angle[3][0] : this.scene.fallback)
      if (sensitive.test(query) && !this.scene.replies.slice(0,3).some(([pattern])=>pattern.test(query))) {
        text = '这个信息还没有核实，请以商品说明或销售方的确认为准。'
      }
    } else {
      this.fact = fact
      const opening = !this.opened && !this.resume ? '大家好，今天一起试试这条驼色格纹围巾。' : ''
      text = opening + fact
    }
    calls.push({name:'speak',text,step,reply_to:question?.ids || []})
    const result = action(question ? '优先回答围巾提问' : '继续'+step,...calls)
    if (input.time < 600 && !sensitive.test(query) && !(reply && view)) {
      result.brief = {goal:input.goal, focus:step || '回答观众', question:query,
        detail:question ? reply || angle?.[3][0] || '' : this.points.brief(fact,this.recent.length),
        previous:this.recent.slice(-3), resume:this.resume}
    }
    return result
  }
}

export function readingQuestion(turn, spoken) {
  return !!turn?.lead && spoken.length <= turn.lead.length
}

export function hostShot(current, spoken, withDetails = false) {
  if (current?.returning || readingQuestion(current,spoken)) return 'wear'
  if (current?.lead) spoken = spoken.slice(current.lead.length)
  if (!current) return 'wear'
  const requested = current.isReply && requestedShot(current.question)
  if (requested) return requested
  // Keep the context shot steady while the inset shows the actual product.
  if (withDetails) {
    if (current.step === '围法比较') return 'model'
    if (current.step === '流苏与下摆') return 'source'
    return current.step === '配色观察' ? 'hold' : 'wear'
  }
  if (/标签|吊牌/.test(spoken)) return 'label'
  if (/流苏|下摆|商品原图/.test(spoken)) return 'source'
  if (/绕|围法|三维/.test(spoken)) return 'model'
  if (/展开|红线|格子|格纹/.test(spoken)) return 'hold'
  return sections.find(row=>row[0]===current.step)?.[2] || 'wear'
}
