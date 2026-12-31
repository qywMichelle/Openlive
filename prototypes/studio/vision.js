// Mac Vision suggests a region and a category. OCR is a review aid, never a script source.
const PhotoDraft = (() => {
  const categories = [
    [/scarf|shawl|muffler/, '围巾', '折边'],
    [/bag|handbag|purse|backpack/, '包袋', '包身轮廓'],
    [/shoe|sneaker|footwear|boot/, '鞋履', '鞋面'],
    [/watch|clock/, '腕表与时钟', '表盘'],
    [/keyboard/, '键盘', '按键排列'],
    [/mug|cup|coffee/, '杯具与咖啡', '外观'],
    [/bottle/, '瓶装商品', '瓶身'],
    [/book/, '书籍', '封面'],
    [/headphone|earphone/, '耳机', '外形'],
    [/clothing|shirt|dress|jacket|trousers/, '服饰', '衣身线条'],
    [/textile|fabric|knitting/, '织物', '纹理'],
    [/box|package|carton/, '包装', '外包装']
  ]

  function category(labels) {
    for (const {id,score} of labels) {
      if (score<10) continue
      const names = id.toLowerCase().split(/[^a-z]+/)
      const found = categories.find(([pattern])=>names.some(name=>pattern.exec(name)?.[0]===name))
      if (found) return {name:found[1],detail:found[2]}
    }
    return null
  }

  function colorName(r,g,b) {
    const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min
    if (max<48) return '黑色'
    if (delta<22) return min>220?'白色':max>158?'浅灰色':max>92?'灰色':'深灰色'
    if (min>180 && r>b && g>b) return '米色'
    const h = ((max===r?(g-b)/delta:max===g?2+(b-r)/delta:4+(r-g)/delta)*60+360)%360
    if (h<14 || h>=344) return min>130?'粉色':max<140?'深红色':'红色'
    if (h<46) return max<185?'棕色':min>95?'浅棕色':'橙色'
    if (h<68) return '黄色'
    if (h<163) return '绿色'
    if (h<193) return '青色'
    if (h<253) return max<130?'深蓝色':'蓝色'
    if (h<310) return '紫色'
    return '粉色'
  }

  // Focus inside a 4:3 object-fit:contain frame, including the empty margins.
  function framePoint(x,y,width,height) {
    const aspect = width/height
    return {x:Math.round(50+(x-50)*Math.min(1,aspect*3/4)),
      y:Math.round(50+(y-50)*Math.min(1,4/3/aspect))}
  }

  function palette(pixels,x,y) {
    const bins = new Map()
    for(let i=0;i<64*64;i++) {
      const dx=(i%64)/63-x/100, dy=Math.floor(i/64)/63-y/100
      if (dx*dx+dy*dy>.115) continue
      const name=colorName(...pixels.subarray(i*4,i*4+3))
      const region = bins.get(name) || {name,count:0,x:0,y:0}
      region.count++
      region.x+=i%64
      region.y+=Math.floor(i/64)
      bins.set(name,region)
    }
    const sorted = [...bins.values()].sort((a,b)=>b.count-a.count)
    const total = sorted.reduce((sum,region)=>sum+region.count,0)
    const top = sorted.filter(region=>region.count>=total*.17).slice(0,2)
    const colors = top.map(region=>region.name)
    let direction = ''
    if (top.length===2) {
      const [a,b] = top
      const dx = a.x/a.count-b.x/b.count,dy = a.y/a.count-b.y/b.count
      if (Math.max(Math.abs(dx),Math.abs(dy))>10) {
        direction = Math.abs(dx)>Math.abs(dy) ? (dx<0?'左':'右') : (dy<0?'上':'下')
      }
    }
    return {colors,direction}
  }

  // Each picture gets its own independently editable topic, cue and focal point.
  function suggest(colors,kind,index,direction) {
    const [main,other]=colors
    const cue = index===0?'配色':kind?.detail || ['外观','局部','轮廓','细节','颜色','近景'][index]
    const start=['先看','咱们再看','接着看','换张图看','拉近看看','最后来看'][index]
    if (!main) return {cue,line:start+cue+'。这张图里的颜色比较丰富，咱们放大一点，看看局部和整体有什么不同。'}
    if (other && direction) {
      const opposite={左:'右',右:'左',上:'下',下:'上'}[direction]
      return {cue,line:start+cue+'。放大这块看，'+main+'偏'+direction+'，'+other+'偏'+opposite+'。大家可以对比一下，两种颜色哪一种更抢眼？'}
    }
    const observation = other
      ? ['在这张图里，'+main+'和'+other+'挨在一起，大家第一眼注意到哪一块？',
         '留意一下'+main+'和'+other+'交接的地方，放大后再看一遍。',
         '画面里既有'+main+'，也能看到'+other+'。你觉得哪边更显眼？'][index%3]
      : ['大家看放大的这一块，能看到的主要是'+main+'。咱们放大一点看。',
         '这张图里能看到一片'+main+'。从边缘看到中间，留意一下深浅变化。',
         '咱们把画面拉近一点，看看这块'+main+'在光线下是什么样子。'][index%3]
    return {cue,line:start+cue+'。'+observation}
  }

  function draft(title,rows) {
    const topics = rows.map(({cue,line,image,x,y},i)=>({
      title:(i+1)+' · '+cue,lines:[line],back:'好，回到刚才的'+cue+'。',
      shots:[{cue,label:cue,image,x,y}]
    }))
    return {version:1,title,goal:'按图片顺序讲解'+title+'，以画面中可见的细节为准。',topics,questions:[]}
  }

  async function inspect(file,signal) {
    const image = await ProductShots.photo(file)
    signal.throwIfAborted()
    if (location.hostname!=='127.0.0.1' || document.getElementById('visionOpen').hidden) {
      throw Error('当前没有可用的本机识别服务')
    }
    const bytes = Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0))
    const response = await fetch(location.origin+'/api/program/vision',{
      mode:'same-origin',
      method:'POST',headers:{'Content-Type':'image/jpeg','X-OpenLive':'studio'},
      body:bytes,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])
    })
    if (response.status===504) throw Error('本机识别超时，请重试')
    if (!response.ok) throw Error('本机识别失败，请换图或重试')
    const {labels,words,x,y,focused} = await response.json()
    const photo = new Image()
    photo.src = image
    await photo.decode()
    const canvas = document.createElement('canvas')
    canvas.width=canvas.height=64
    const ctx=canvas.getContext('2d')
    ctx.drawImage(photo,0,0,64,64)
    const {colors,direction}=palette(ctx.getImageData(0,0,64,64).data,x,y)
    return {image,...framePoint(x,y,photo.naturalWidth,photo.naturalHeight),focused,colors,direction,kind:category(labels),words}
  }

  return {category,colorName,palette,framePoint,suggest,draft,inspect}
})()
if (typeof module!=='undefined') module.exports=PhotoDraft

function installPhotoDraft(openEditor) {
  const get=id=>document.getElementById(id)
  const dialog=get('visionDialog'),list=get('visionList'),input=get('visionFiles')
  const title=get('visionTitle'),status=get('visionStatus'),apply=get('visionApply')
  let controller, rows=[], suggestedTitle=''

  function report(message,error=false) {
    status.textContent=message
    status.classList.toggle('warning',error)
  }
  function field(box,label,value,area=false) {
    const tag=document.createElement('label')
    tag.textContent=label
    const el=document.createElement(area?'textarea':'input')
    el.value=value
    el.maxLength=area?160:16
    if (area) el.rows=3
    tag.append(el)
    box.append(tag)
    return el
  }
  function render(result,index) {
    const {kind,colors,focused,words}=result
    const box=document.createElement('section')
    const image=document.createElement('div')
    image.className='shotThumb'
    ProductShots.draw(image,{...result,label:'商品图 '+(index+1)})
    image.style.setProperty('--x',result.x+'%')
    image.style.setProperty('--y',result.y+'%')
    const form=document.createElement('div')
    const summary=document.createElement('b')
    summary.textContent='图 '+(index+1)+' · '+(kind?'可能是'+kind.name:'类别待确认')+' · '+(colors.join('、') || '多色')+(focused?'':' · 居中展示')
    form.append(summary)
    if (words.length) {
      const copy=document.createElement('p')
      copy.textContent='识别文字（仅供核对） '+words.join(' / ')
      form.append(copy)
    }
    const proposal=PhotoDraft.suggest(colors,kind,index,result.direction)
    const cue=field(form,'图片提示词',proposal.cue)
    const line=field(form,'口播草稿 · 需包含提示词',proposal.line,true)
    box.append(image,form)
    list.append(box)
    return ()=>({image:result.image,x:result.x,y:result.y,cue:cue.value.trim(),line:line.value.trim()})
  }
  get('visionOpen').onclick=()=>{
    report(rows.length?'请核对图片和口播':'请选择 1 至 6 张商品图片')
    dialog.showModal()
  }
  get('visionPick').onclick=()=>input.click()
  get('visionClose').onclick=()=>dialog.close()
  dialog.onclose=()=>{
    controller?.abort()
    controller=null
    list.replaceChildren()
    title.value=suggestedTitle=''
    rows=[]
    apply.disabled=true
  }
  input.onchange=async()=>{
    const files=[...input.files]
    input.value=''
    if (!files.length) return
    if (files.length>6) return report('每次最多选 6 张图片',true)
    controller?.abort()
    const task=controller=new AbortController()
    apply.disabled=true
    const results=[]
    try {
      for (const file of files) {
        report('正在本机识别 '+(results.length+1)+' / '+files.length)
        results.push(await PhotoDraft.inspect(file,task.signal))
        if (controller!==task) return
      }
      list.replaceChildren()
      rows=results.map(render)
      const nextTitle=(results.find(r=>r.kind)?.kind.name || '商品')+'讲解'
      if (!title.value.trim() || title.value===suggestedTitle) title.value=nextTitle
      suggestedTitle=nextTitle
      report('已生成 '+rows.length+' 段，核对后可调整焦点和问答')
    } catch (e) {
      if (controller===task) report(e.name==='TimeoutError'?'本机识别超时，请重试':e.message,true)
    } finally {
      if (controller===task) apply.disabled=!rows.length
    }
  }
  apply.onclick=()=>{
    try {
      const data=Rundowns.validate(PhotoDraft.draft(title.value.trim(),rows.map(read=>read())))
      dialog.close()
      openEditor(data)
    } catch (e) { report(e.message,true) }
  }
}
