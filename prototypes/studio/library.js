// All item names, prices and specifications are fictional. No network or session state.
const StudioLibrary = (() => {
  const shelves = new Map([
    ['机械键盘选购指南', {
      items: {
        A: ['云雀 75，模拟价 269 元，静音线性轴，紧凑布局，无数字区', '静音 办公 小桌面 紧凑 线性轴 75配列'],
        B: ['松林 98，模拟价 329 元，静音段落轴，保留数字区', '静音 办公 段落轴 数字区 表格 98配列'],
        C: ['白桦 104，模拟价 199 元，有线红轴，全尺寸独立数字区和方向键，适合固定工位', '全尺寸 有线 表格 数字区 红轴 办公 104配列'],
        D: ['溪石 65，模拟价 239 元，蓝牙双设备切换，薄款便携，独立方向键，F 区需组合键', '便携 小桌面 无线 蓝牙 双设备 紧凑 65配列'],
        E: ['极光 87，模拟价 459 元，有线磁轴，可调触发行程，无数字区，适合游戏', '游戏 磁轴 触发 有线 87配列'],
        F: ['山雀 84，模拟价 389 元，支持蓝牙、接收器及有线连接，热插拔茶轴，保留 F 区', '茶轴 无线 蓝牙 有线 三模 热插拔 接收器 84配列']
      },
      notes: [
        ['红轴和茶轴的手感', '试着慢慢按下字母键。红轴一路顺滑，茶轴中途有个小停顿。再连打一行字，看看哪一种更容易把握按键节奏。', '红轴 茶轴 线性轴 段落轴 手感 轴体'],
        ['办公室静音怎么试', '分别敲字母、空格和回车，再录一段正常打字声。大键回弹和桌面的共振也会影响听感，静音轴仍会有声音。', '静音 办公 大键 共振 空格 回车 噪音'],
        ['配列与桌面空间', '先把鼠标放在习惯的位置，量一量键盘还能占多宽。常做表格可以留数字区，经常按 F 键也要核对它是否需要组合键。', '配列 数字区 表格 全尺寸 小桌面 方向键 布局 尺寸'],
        ['三种连接怎么选', '固定电脑可以选有线。想在平板和电脑间切换，先核对蓝牙能保存几台设备。用无线接收器时也要给它留一个接口。', '蓝牙 无线 有线 三模 接收器 双设备 连接'],
        ['游戏键盘的触发行程', '模拟演示时先保留默认设置，再只调一个常用按键。试试轻点、长按和连续点按，比较误触次数，再决定是否沿用。', '游戏 磁轴 触发 误触 延迟 行程'],
        ['换轴前的检查', '想换轴，先确认是否支持热插拔，再核对轴座和针脚。键帽也要看底部接口，尤其要留意空格和右侧 Shift 的长度。', '换轴 热插拔 键帽 轴座 兼容'],
        ['两款静音键盘怎么比', '云雀 75 给鼠标留出更多空间，松林 98 留有数字区。先想想一天会输入多少次数字，再比较线性和段落两种手感。', '比较 静音对比'],
        ['便携键盘试用清单', '带着日常使用的背包，试试键盘放进去还剩多少空间。再演示一次切换设备、调音量和按 F 键，确认常用操作顺手。', '便携 出差 F区 组合键']
      ]
    }],
    ['手冲咖啡入门', {
      items: {
        A: ['晨雾，模拟价 59 元，树脂滤杯，适合一人份', '树脂 一人份 入门 滤杯'],
        B: ['暮色，模拟价 99 元，陶瓷滤杯，适合两人份', '陶瓷 两人份 滤杯'],
        C: ['折云，模拟价 39 元，折叠硅胶滤杯，一人份，适配锥形滤纸，适合出行', '便携 硅胶 折叠 锥形 一人份 滤杯'],
        D: ['涟漪，模拟价 129 元，不锈钢平底滤杯，两人份，搭配波纹滤纸', '平底 不锈钢 波纹 两人份 滤杯'],
        E: ['静湖，模拟价 159 元，带阀门的浸泡式滤杯，先浸泡再放液，可做一至两人份', '阀门 浸泡 一人份 两人份 滤杯'],
        F: ['清野，模拟价 189 元，手冲入门套装，含玻璃滤杯、分享壶和锥形滤纸，适合两人份', '玻璃 锥形 两人份 分享壶 套装 入门 器具 滤纸']
      },
      notes: [
        ['粉水比换算', '先用 1 比 15 试冲。15 克粉配 225 克水，20 克粉配 300 克水。这里算的是倒进去的水量，粉层还会吸走一部分水。', '粉水比 比例 用量 多少克 1:15'],
        ['分段注水示范', '先轻晃滤杯，让粉床平整。第一次注水只为均匀润湿咖啡粉，稍等片刻，再从中央向外绕圈注水。', '注水 闷蒸 水流 分段 绕圈'],
        ['苦涩时先改一个变量', '保留同一包豆子、粉水比和水温，把研磨调粗一小格再冲一杯。等两杯温度接近时对照尝，记录苦涩感和浓度的变化。', '苦涩 太苦 发苦 太涩 研磨 粗细 过萃'],
        ['从酸味找到调整方向', '一杯偏酸时，先分清是喜欢的果香还是尖锐的酸感。试着只把研磨调细一小格，再比较余味和甜感。', '太酸 发酸 果香 浅烘 风味 萃取不足'],
        ['滤纸和滤杯的搭配', '展开滤纸看看底部形状。锥形杯与平底杯分别找匹配的滤纸。放好后先用清水试冲，确认边缘贴合、出水顺畅。', '滤纸 锥形 平底 波纹 润洗'],
        ['手冲和浸泡怎么选', '想练习控制水流，可以选滴滤。想把注意力放在浸泡时间上，可以试带阀门的滤杯。用同一款豆子比较两种做法。', '浸泡 滴滤 阀门 萃取方式'],
        ['树脂和陶瓷滤杯怎么比', '带出门时可以优先考虑树脂款。家里两个人喝，先确认一次能冲多少，再比较清洗和收纳。选好后也别忘了配套滤纸。', '比较 陶瓷 树脂 材质'],
        ['第一次冲咖啡的器具', '先备好滤杯、对应的滤纸和能接住咖啡的杯子。有厨房秤就用它记下用量，先练习让水流稳定，再考虑添置手冲壶。', '入门 器具 新手 手冲壶 分享壶 套装 设备'],
        ['如何比较两种水温', '浅烘和深烘的起始水温可以不同。试着给浅烘用稍热的水，深烘用稍凉的水，再固定豆子和研磨度调整水温做对照。', '水温 温度 几度 热水']
      ]
    }]
  ])

  function products(topic) {
    const items = shelves.get(topic)?.items || {}
    return Object.fromEntries(Object.entries(items).map(([id, [text]]) => [id, text]))
  }

  const guides = new Map([
    ['配列与桌面空间', 'https://www.keychron.com/blogs/news/keyboard-size-layout-buying-guide'],
    ['分段注水示范', 'https://bluebottlecoffee.com/brew-guides/pour-over'],
    ['如何比较两种水温', 'https://bluebottlecoffee.com/brew-guides/pour-over']
  ])

  function card(title, text) {
    return guides.has(title) ? { title, text, url: guides.get(title) } : { title, text }
  }

  function cards(topic) {
    return (shelves.get(topic)?.notes || []).map(([title, text]) => card(title, text))
  }

  function normalize(text) {
    return text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
      .replace(/安静|声音小|怕吵|会吵|噪声|吵不吵/g, '静音')
      .replace(/小键盘|数字键|数字盘/g, '数字区')
      .replace(/财务|excel|会计/g, '表格').replace(/打游戏|电竞|打瓦/g, '游戏')
      .replace(/旅行|露营|出差|随身/g, '便携')
      .replace(/对比|区别|差别|相比|哪个好|哪款好/g, '比较')
      .replace(/单人|一个人|一杯份/g, '一人份').replace(/双人|两个人|二人份/g, '两人份')
  }

  function budget(text) {
    if (typeof text !== 'string') return null
    // A model number, a layout range or a coffee recipe is not itself a budget.
    const digits = '零一二三四五六七八九'
    const digit = ch => ch ? digits.indexOf(ch) : 0
    const q = normalize(text.replace(/(\d)\s+(?=\d)/g, '$1,')).replace(/两百/g, '二百').replace(
      /([一二三四五六七八九])百(?:([一二三四五六七八九])十|零)?([一二三四五六七八九])?/g,
      (whole, h, t, u) => 100 * digit(h) + 10 * digit(t) + digit(u) * (t || whole.includes('零') ? 1 : 10)
    )
    const amounts = q.matchAll(/(?:预算(?:是|为|只有|改成|改为|大约|大概)?|不超过|最多|上限|¥)(\d{1,5})(?!\d)|(?<!\d)(\d{1,5})(?:元|块|以内|以下|够吗)/g)
    let cap = null
    for (const m of amounts) {
      if (m[0].endsWith('够吗') && m.index && !/[,。!?]/.test(q[m.index - 1])) continue
      const range = q.slice(m.index + m[0].length).match(/^(?:元|块)?(?:到|至|~|-)(\d{1,5})(?!\d)/)
      cap = Number(range?.[1] ?? m[1] ?? m[2])
    }
    return cap
  }

  // A price claim must be auditable against one SKU, never a best-effort search match.
  function validQuote(topic, question, answer) {
    if (typeof question !== 'string' || typeof answer !== 'string') return false
    const clean = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/[。.!！]+$/, '')
    const q = clean(question), line = clean(answer)
    const asksPrice = /多少钱|(?:多少|几)(?:元|块|圆)|售价|价格|什么价|怎么卖|价钱|卖多少|卖多贵|什么价位/.test(q)
    const quotesPrice = /价|¥|人民币|rmb|优惠|折扣|仅需|只需|(?:只要|仅售|卖|到手|售|只卖)[¥\d零一二三四五六七八九十百千两]|[\d零一二三四五六七八九十百千两](?:元|块|圆)/.test(line)
    if (!asksPrice && !quotesPrice) return true
    const items = Object.entries(products(topic))
    const matches = text => items.filter(([id, description]) =>
      text.includes(description.split(/[ ，]/)[0]) || text.includes(id.toLowerCase() + '款'))
    const asked = matches(q), mentioned = matches(line)
    if (asked.length > 1 || mentioned.length > 1 || (asksPrice && !asked.length)) return false
    const item = asked[0] || mentioned[0]
    if (!item || (mentioned.length && mentioned[0][0] !== item[0])) return false
    const [id, description] = item
    if (line === clean(description)) return true
    const [title, price] = description.split('，')
    const name = clean(title).replace(/\d+$/, '')
    const subject = line.replace(clean(title), '').replace(name, '').replace(id.toLowerCase() + '款', '')
    const quote = subject.match(/^(?:这款|该款)?[,、]?(?:的)?(?:模拟价|模拟价格|价格|售价|标价|价钱)?(?:是|为|卖|只要|仅售|仅需|只需)?[,:]?(?:¥|人民币)?(\d+)(?:\.00?)?(?:元|块钱?|圆)?(?:哦|哈|呢)?$/)
    return !!quote && Number(quote[1]) === Number(price.match(/\d+/)[0])
  }

  function ambiguousBudget(topic, text) {
    if (topic !== '机械键盘选购指南' || typeof text !== 'string' || budget(text) !== null) return false
    const q = normalize(text)
    return !/配列|键位|键数|咖啡|水温/.test(q) &&
      /(?:^|[^\d])\d{1,5}(?:-|~|至|到|–|—)\d{1,5}(?:左右|推荐|怎么选|可以吗)?[?。!]*$/.test(q)
  }

  function search(topic, query) {
    const shelf = shelves.get(topic)
    if (!shelf || typeof query !== 'string' || !query.trim()) return []
    const q = normalize(query)
    if (topic === '机械键盘选购指南' ? /咖啡|滤杯|滤纸/.test(q) : /键盘|键帽|轴体/.test(q)) return []
    if (ambiguousBudget(topic, query)) return []
    const cap = budget(query) ?? Infinity
    const shopping = cap !== Infinity || /价格|价钱|多少钱|便宜|比价|性价比|推荐|哪款|选购/.test(q)
    const compare = q.includes('比较') || q.includes('两款')
    const scored = []
    const required = cap === Infinity ? [] : ['静音', '蓝牙', '热插拔', '数字区', '便携'].filter(tag =>
      q.includes(tag) && !new RegExp('(?:不需要|不用|不要|无)' + tag).test(q))
    const weight = tags => [...new Set(tags.split(' ').map(normalize))].filter(tag => q.includes(tag)).length
    const specific = Object.values(shelf.items).some(([, tags]) => weight(tags))
    for (const [product, [text, tags]] of Object.entries(shelf.items)) {
      const title = text.split('，')[0]
      const price = Number(text.match(/模拟价 (\d+) 元/)[1])
      if (price > cap) continue
      if (required.some(tag => !tags.includes(tag))) continue
      const named = q.includes(normalize(title.split(' ')[0])) ||
        new RegExp('(?:^|[^a-z])' + product.toLowerCase() + '(?:$|[^a-z])').test(q)
      const matches = weight(tags)
      if (specific && !named && !matches) continue
      const score = (named ? 100 : 0) + 4 * matches + (shopping ? 2 : 0) + (compare && product <= 'B' ? 1 : 0)
      if (score) scored.push({ score, price, hit: { title, text, product } })
    }
    for (const [title, text, tags] of shelf.notes) {
      const exact = q.includes(normalize(title))
      const score = exact ? 200 : 5 * weight(tags)
      if (score) scored.push({ score, price: 0, hit: card(title, text) })
    }
    const cheapest = /便宜|低价|省钱/.test(q)
    scored.sort((a, b) => b.score - a.score || (cheapest ? a.price - b.price : 0))
    return scored.slice(0, 3).map(row => row.hit)
  }

  return { products, cards, search, budget, ambiguousBudget, validQuote }
})()

if (typeof module !== 'undefined') module.exports = StudioLibrary
else globalThis.StudioLibrary = StudioLibrary
