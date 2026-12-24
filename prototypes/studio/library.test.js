const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const lib = require('./library.js')
const [keyboard, coffee] = require('./simulation.js').scenes.map(s => s.title)
const items = (topic, q) => lib.search(topic, q).map(hit => hit.product).filter(Boolean)

test('browser and Node export the same local catalog; returned objects are independent', () => {
  const browser = {}
  runInNewContext(readFileSync(require.resolve('./library.js'), 'utf8'), browser)
  for (const topic of [keyboard, coffee]) {
    const catalog = lib.products(topic)
    assert.equal(JSON.stringify(catalog), JSON.stringify(browser.StudioLibrary.products(topic)))
    assert.deepEqual(Object.keys(catalog), ['A','B','C','D','E','F'])
    for (const [id, text] of Object.entries(catalog)) {
      assert.match(text, /，模拟价 \d+ 元，/)
      assert.ok(text.length <= 85)
      const hit = lib.search(topic, text.split('，')[0])[0]
      assert.equal(hit.product, id)
      assert.equal(hit.text, text)
      hit.text = 'changed'
    }
    catalog.A = 'changed'
    assert.notEqual(lib.products(topic).A, 'changed')
  }
  assert.equal(lib.products(keyboard).A, '云雀 75，模拟价 269 元，静音线性轴，紧凑布局，无数字区')
  assert.equal(lib.products(coffee).B, '暮色，模拟价 99 元，陶瓷滤杯，适合两人份')
})

test('every topic card can be retrieved by title; first hit is stable and exactly that card', () => {
  for (const topic of [keyboard, coffee]) {
    const cards = lib.cards(topic)
    assert.ok(cards.length >= 6)
    assert.equal(cards.length, new Set(cards.map(card => card.title)).size)
    for (const card of cards) {
      assert.ok(card.title.length <= 30 && card.text.length <= 140)
      const hits = lib.search(topic, card.title)
      assert.ok(hits.length <= 3)
      assert.deepEqual(hits[0], card)
      hits[0].text = 'changed'
      assert.deepEqual(lib.search(topic, card.title)[0], card)
    }
  }
})

test('search handles specific product names, budgets, needs and comparisons', () => {
  assert.deepEqual(items(keyboard, 'A 和 B 比较'), ['A','B'])
  assert.deepEqual(items(keyboard, '云雀和松林有什么区别'), ['A','B'])
  assert.deepEqual(items(keyboard, '预算三百，需要安静的办公室键盘，哪款比较好？').slice(0,1), ['A'])
  assert.ok(!items(keyboard, '预算３００ 元的办公室键盘').includes('B'))
  assert.equal(items(keyboard, '便宜的有数字小键盘的键盘')[0], 'C')
  assert.equal(items(keyboard, '预算两百以内')[0], 'C')
  assert.equal(items(keyboard, '蓝牙便携双设备')[0], 'D')
  assert.equal(items(keyboard, '游戏磁轴 有线')[0], 'E')
  assert.equal(items(keyboard, '三模 热插拔')[0], 'F')
  assert.equal(items(coffee, '双人陶瓷滤杯，100元以内')[0], 'B')
  assert.equal(items(coffee, '露营用折叠滤杯')[0], 'C')
  assert.equal(items(coffee, '平底波纹滤纸')[0], 'D')
  assert.equal(items(coffee, '阀门浸泡')[0], 'E')
  assert.equal(items(coffee, '有分享壶的套装')[0], 'F')
  assert.deepEqual(items(coffee, '预算只有 30 元'), [])
})

test('technical questions, cooking quantities and layouts are not mistaken for prices', () => {
  assert.match(lib.search(keyboard, '茶轴和红轴手感')[0].title, /手感/)
  assert.match(lib.search(coffee, '15克粉的粉水比')[0].text, /225/)
  assert.match(lib.search(coffee, '喝起来太苦了')[0].title, /苦涩/)
  assert.ok(items(keyboard, '98配列有数字区吗？').includes('B'))
  assert.ok(items(coffee, '两人份陶瓷滤杯用 20 克粉').includes('B'))
})

test('no arbitrary fallbacks, prototype or cross-scene matches', () => {
  for (const q of [null, [], '', '\n\t', '你好', '你喜欢什么颜色', '查一下今天的天气', '陶瓷滤杯', '__proto__']) {
    assert.deepEqual(lib.search(keyboard, q), [])
  }
  assert.deepEqual(lib.search(coffee, '键盘轴体'), [])
  assert.deepEqual(lib.search('__proto__', '便携'), [])
  assert.deepEqual(lib.cards('unknown'), [])
  assert.deepEqual(lib.products('constructor'), {})
})
