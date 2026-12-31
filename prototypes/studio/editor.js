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
    } catch { report('无法保存到本机，请导出 JSON',true) }
  }
  get('programLoad').onclick = ()=>{
    try {
      const data = Rundowns.validate(JSON.parse(localStorage.getItem(prefix+saved.value)))
      fill(data)
      report('已打开《'+data.title+'》')
    } catch { report('无法读取本机节目，当前内容已保留',true) }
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
        return {title:value(panel,'title'),lines,back:value(panel,'back'),
          card:Object.values(card).some(Boolean) ? card : undefined}
      }),
      questions:[...faq.children].map(panel=>({
        ask:value(panel,'ask'),answer:value(panel,'answer'),written:panel.querySelector('[name=written]').checked
      }))
    })
  }

  get('programEdit').onclick = ()=>{
    fill(selected() || Rundowns.example)
    refreshLibrary(get('programTitle').value)
    dialog.showModal()
  }
  get('programClose').onclick = ()=>dialog.close()
  dialog.onclose = ()=>generation++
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
      const file = new Blob([JSON.stringify(read(),null,2)],{type:'application/json'})
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = 'openlive-program.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
      report('已导出节目单')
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
      fill(Rundowns.validate(JSON.parse(raw)))
    } catch (error) {
      if (ticket===generation) report(error instanceof SyntaxError ? '无法解析 JSON，请检查格式' : error.message,true)
    }
  }
}
