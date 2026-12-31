// Operate on a draft until validation succeeds. No file paths, provider settings
// or imported strings are interpreted as markup, code or network locations.
function installProgramEditor(selected,apply) {
  const get = id=>document.getElementById(id)
  const dialog = get('programEditor'), status = get('programStatus')
  const topics = get('programTopics'), faq = get('programFaq')
  let generation = 0
  const prefix = 'openlive.program.v1.'
  const saved = get('programSaved')

  // One entry per title. Opening a saved run only replaces the editor draft.
  function refreshLibrary(title) {
    try {
      const names = Object.keys(localStorage).filter(k=>k.startsWith(prefix))
        .map(k=>k.slice(prefix.length)).filter(Boolean).sort()
      saved.replaceChildren(...names.map(name=>new Option(name,name)))
      if (names.includes(title)) saved.value = title
      get('programLibrary').hidden = !names.length
    } catch {
      get('programLibrary').hidden = true
    }
  }

  get('programSave').onclick = ()=>{
    let data
    try { data = read() }
    catch (error) { return report(error.message,true) }
    try {
      const key = prefix+data.title
      if (localStorage.getItem(key)!==null && !confirm('覆盖本机的《'+data.title+'》？')) return
      localStorage.setItem(key,JSON.stringify(data))
      refreshLibrary(data.title)
      report('已存到此浏览器')
    } catch { report('保存失败，请减少图片或检查浏览器存储空间',true) }
  }
  get('programLoad').onclick = async ()=>{
    const ticket = ++generation
    try {
      const data = Rundowns.validate(JSON.parse(localStorage.getItem(prefix+saved.value)))
      for (const row of data.topics) {
        for (const shot of row.shots || []) {
          if (!ProductShots.isPhoto(shot.image)) continue
          const img = new Image()
          img.src = shot.image
          await img.decode()
          if (ticket!==generation || !dialog.open) return
        }
      }
      fill(data)
      report('已打开《'+data.title+'》')
    } catch {
      if (ticket===generation) report('无法读取本机节目，当前内容已保留',true)
    }
  }
  get('programDelete').onclick = ()=>{
    if (!saved.value || !confirm('从本机删除《'+saved.value+'》？当前编辑内容会保留。')) return
    try {
      localStorage.removeItem(prefix+saved.value)
      refreshLibrary()
      report('已删除本机副本')
    } catch { report('无法删除本机副本',true) }
  }

  function field(parent,key,label,value='',multiline=false) {
    const row = document.createElement('label')
    row.textContent = label
    const input = document.createElement(multiline?'textarea':'input')
    input.name = key
    input.value = value
    if (multiline) input.rows = 4
    row.append(input)
    parent.append(row)
    return input
  }

  function report(message,error=false) {
    status.textContent = message
    status.classList.toggle('warning',error)
  }

  function counts() {
    report(topics.childElementCount+' 个主题 · '+faq.childElementCount+' 条问答')
    get('addTopic').disabled = topics.childElementCount >= 8
    get('addQuestion').disabled = faq.childElementCount >= 12
  }

  function block(list,label,open) {
    const panel = document.createElement('details')
    const summary = document.createElement('summary')
    summary.textContent = label
    const remove = document.createElement('button')
    remove.textContent = '移除'
    remove.onclick = ()=>{panel.remove(); counts()}
    panel.append(summary,remove)
    panel.open = open
    list.append(panel)
    counts()
    return panel
  }

  const pictures = new WeakMap()
  function shotControls(panel,row) {
    const intro = document.createElement('p')
    intro.textContent = '说到提示词时弹出商品图。点图片选放大位置，图片只保存在本机。'
    const list = document.createElement('div')
    list.className = 'shotList'
    const add = document.createElement('button')
    add.className = 'addShot'
    add.textContent = '＋ 添加商品图'
    panel.append(intro,list,add)
    function insert(saved) {
      const box = document.createElement('div')
      box.className = 'shotRow'
      list.append(box)
      add.disabled = list.childElementCount>=4
      const state = {image:saved?.image,x:saved?.x??50,y:saved?.y??50}
      pictures.set(box,state)
      const thumb = document.createElement('button')
      thumb.className = 'shotThumb'
      thumb.title = '点击图片设置放大位置，按方向键微调'
      thumb.setAttribute('aria-label',thumb.title)
      const file = document.createElement('input')
      file.type = 'file'
      file.accept = 'image/jpeg,image/png,image/webp,image/avif'
      file.hidden = true
      const choose = document.createElement('button')
      choose.className = 'pickShot'
      choose.textContent = '选图'
      const remove = document.createElement('button')
      remove.textContent = '移除'
      remove.className = 'removeShot'
      const config = document.createElement('div')
      box.append(thumb,config,file,choose,remove)
      const cue = field(config,'shotCue','图片提示词',saved?.cue || '')
      const label = field(config,'shotLabel','图片说明',saved?.label || '')
      cue.placeholder = '讲稿中的词'
      label.placeholder = '例如，袖口走线'
      const move = (x,y)=>{
        const bound = n=>Math.max(0,Math.min(100,Math.round(n)))
        state.x = bound(x)
        state.y = bound(y)
        thumb.style.setProperty('--x',state.x+'%')
        thumb.style.setProperty('--y',state.y+'%')
        thumb.setAttribute('aria-label',thumb.title+'，横向 '+state.x+'%，纵向 '+state.y+'%')
      }
      const preview = ()=>{
        ProductShots.draw(thumb,state)
        move(state.x,state.y)
        choose.textContent = '换图'
      }
      if (saved) preview()
      choose.onclick = ()=>file.click()
      thumb.onclick = event=>{
        if (!state.image) return file.click()
        if (!event.detail) return move(50,50)
        const rect = thumb.getBoundingClientRect()
        move((event.clientX-rect.left)*100/rect.width,(event.clientY-rect.top)*100/rect.height)
      }
      thumb.onkeydown = event=>{
        const offset = {ArrowLeft:[-5,0],ArrowRight:[5,0],ArrowDown:[0,5],ArrowUp:[0,-5]}[event.key]
        if (!offset || !state.image) return
        event.preventDefault()
        move(state.x+offset[0],state.y+offset[1])
      }
      remove.onclick = ()=>{box.remove(); add.disabled=false; counts()}
      file.onchange = async ()=>{
        const source = file.files[0]
        file.value = ''
        if (!source || state.loading) return
        state.loading = choose.disabled = true
        report('正在本机处理图片…')
        try {
          const image = await ProductShots.photo(source)
          if (!box.isConnected || !dialog.open) return
          Object.assign(state,{image,x:50,y:50})
          if (!cue.value && list.childElementCount===1) cue.value = panel.querySelector('[name=cue]').value
          if (!label.value) label.value = cue.value || panel.querySelector('[name=title]').value
          preview()
          report('已添加，点击图片可调整放大位置')
        } catch (error) {
          if (box.isConnected && dialog.open) report(error.message,true)
        } finally {
          state.loading = choose.disabled = false
          if (!state.image) { box.remove(); add.disabled=false }
        }
      }
      file.oncancel = ()=>{if (!state.image) {box.remove(); add.disabled=false}}
      if (!saved) file.click()
    }
    add.onclick = ()=>insert()
    row.shots?.forEach(insert)
  }

  function readShots(panel) {
    return [...panel.querySelectorAll('.shotRow')].map(box=>{
      const {loading,image,x,y} = pictures.get(box)
      if (loading) throw Error('图片仍在处理中，请稍候')
      if (!image) throw Error('请选图或移除空白图片')
      return {image,x,y,cue:box.querySelector('[name=shotCue]').value,label:box.querySelector('[name=shotLabel]').value}
    })
  }

  function topic(row={},open=true) {
    const panel = block(topics,row.title || '新主题',open)
    const title = field(panel,'title','主题名称',row.title)
    title.oninput = ()=>panel.firstChild.textContent = title.value || '新主题'
    field(panel,'lines','讲解内容 · 每行一段',row.lines?.join('\n'),true)
    field(panel,'back','回答弹幕后如何接回主题',row.back || '好，我们接着往下聊。')
    const group = document.createElement('div')
    group.className = 'cueFields'
    field(group,'cue','提示词（可选）',row.card?.cue)
    field(group,'heading','卡片标题',row.card?.heading)
    field(group,'note','卡片内容',row.card?.note)
    panel.append(group)
    shotControls(panel,row)
    return title
  }

  function question(row={},open=true) {
    const panel = block(faq,row.ask || '新问题',open)
    const ask = field(panel,'ask','观众问题',row.ask)
    ask.oninput = ()=>panel.firstChild.textContent = ask.value || '新问题'
    field(panel,'answer','主播回答',row.answer)
    const allowed = field(panel,'written','允许小助手文字补答')
    allowed.type = 'checkbox'
    allowed.checked = !!row.written
    return ask
  }

  function fill(data) {
    generation++
    get('programTitle').value = data.title
    get('programGoal').value = data.goal
    topics.replaceChildren()
    faq.replaceChildren()
    data.topics.forEach((item,i)=>topic(item,!i))
    data.questions.forEach(item=>question(item,false))
    dialog.querySelector('.editorBody').scrollTop = 0
    counts()
  }

  function read() {
    const value = (panel,k)=>panel.querySelector('[name='+k+']').value.trim()
    return Rundowns.validate({
      version:1,title:get('programTitle').value,goal:get('programGoal').value,
      topics:[...topics.children].map(panel=>{
        const card = {cue:value(panel,'cue'),heading:value(panel,'heading'),note:value(panel,'note')}
        const lines = value(panel,'lines').split('\n').filter(s=>s.trim())
        return {title:value(panel,'title'),lines,back:value(panel,'back'),shots:readShots(panel),
          card:Object.values(card).some(Boolean) ? card : undefined}
      }),
      questions:[...faq.children].map(panel=>({
        ask:value(panel,'ask'),answer:value(panel,'answer'),written:panel.querySelector('[name=written]').checked
      }))
    })
  }

  function open(data) {
    fill(data)
    refreshLibrary(get('programTitle').value)
    dialog.showModal()
  }
  get('programEdit').onclick = ()=>open(selected() || Rundowns.example)
  get('programClose').onclick = ()=>dialog.close()
  dialog.onclose = ()=>generation++
  dialog.oninput = ()=>generation++
  get('programNew').onclick = ()=>fill({title:'',goal:'',topics:[{}],questions:[]})
  get('programSample').onclick = ()=>fill(Rundowns.example)
  get('addTopic').onclick = ()=>topic().focus()
  get('addQuestion').onclick = ()=>question().focus()
  get('programApply').onclick = ()=>{
    try { apply(read()); dialog.close() }
    catch (error) { report(error.message,true) }
  }
  get('programExport').onclick = ()=>{
    try {
      const data = read()
      for (const row of data.topics) {
        if (row.shots) row.shots = row.shots.filter(s=>!ProductShots.isPhoto(s.image))
        if (!row.shots?.length) delete row.shots
      }
      const file = new Blob([JSON.stringify(data,null,2)],{type:'application/json'})
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = 'openlive-program.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
      report('已导出，不含本机照片')
    } catch (error) { report(error.message,true) }
  }
  get('programImport').onclick = ()=>get('programFile').click()
  get('programFile').onchange = async event=>{
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    const ticket = ++generation
    try {
      if (file.size>131072) throw Error('文件请控制在 128 KB 以内')
      const raw = await file.text()
      if (ticket!==generation || !dialog.open) return
      const data = Rundowns.validate(JSON.parse(raw))
      if (data.topics.some(row=>row.shots?.some(s=>ProductShots.isPhoto(s.image)))) {
        throw Error('请从本机选择照片，JSON 仅接受示例图')
      }
      fill(data)
    } catch (error) {
      if (ticket===generation) report(error instanceof SyntaxError ? '无法解析 JSON，请检查格式' : error.message,true)
    }
  }
  return open
}
