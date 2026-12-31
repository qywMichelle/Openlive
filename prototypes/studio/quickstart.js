// Only the validated rundown goes into the host. Cloud rendering is per-launch opt-in.
const QuickStudio = (() => {
  const scarf = {
    version:1,title:'驼色格纹围巾',goal:'聊聊配色、围法和流苏的细节。',
    topics:[
      {title:'配色',back:'咱们接着看这条围巾的格纹。',
        lines:['欢迎大家，今天聊聊驼色格纹围巾。先看配色，底色是驼色，格子里还有几条很细的红线。',
          '要是平时爱穿深灰大衣，可以让这条红线露在领口，一点点颜色就很显眼。'],
        shots:[{image:'scarf',cue:'配色',label:'配色示意',x:42,y:35}]},
      {title:'围法',back:'好，咱们继续试试围法。',lines:[
        '想围得轻松一点，可以把一端留长，松松地绕一圈，再把两端放到身前。',
        '穿有翻领的外套时，先把领子理平，再让围巾两端沿着翻领垂下来。大家更喜欢哪一种？']},
      {title:'流苏',back:'好，咱们再看下摆。',lines:[
        '最后看一下流苏。把两端错开一点，让下面这一层也露出来，就能看出长短的层次了。'],
        shots:[{image:'scarf',cue:'流苏',label:'下摆示意',x:32,y:85}]}
    ],
    questions:[
      {ask:'这条围巾怎么搭？',answer:'可以配深灰色大衣。看看配色，把细红线留在领口外面。',written:true},
      {ask:'怎么围？',answer:'一端留长，松松绕一圈，然后把两端都放在身前。',written:true},
      {ask:'有流苏吗？',answer:'有，流苏在下摆，看看图里这一排细穗。',written:true}
    ]
  }

  function product(name,photo,notes) {
    name=name.trim()
    if (!name) throw Error('请填写商品名称')
    if (!photo) throw Error('请先选择商品图')
    const facts=notes.split('\n').map(s=>s.trim()).filter(Boolean)
    if (facts.length>3 || facts.some(s=>[...s].length>80)) throw Error('卖点最多 3 条，每条最多 80 字')
    if (new Set(facts).size!==facts.length) throw Error('请合并重复的卖点')
    const {image,x,y,colors=[]}=photo
    const palette=colors.length ? colors.join('和') : ''
    const focus=palette ? '这张图里能看到'+palette+'，咱们拉近看看颜色的深浅变化。'
      : '留意一下边缘的线条，放大以后，能看出哪些地方更显眼？'
    const topics=[{title:'第一眼',lines:[
      '欢迎大家，今天给大家看的是'+name+'。先看全貌，大家第一眼注意到哪里？',
      '再来看局部。'+focus
    ],back:'咱们回到刚才的画面。',shots:[
      {cue:'全貌',label:name,image,x:50,y:50},
      {cue:'局部',label:'细节放大',image,x,y}
    ]}]
    if (facts.length) topics.push({title:'商品要点',back:'好，继续聊这款商品。',lines:facts.map((fact,i)=>
      ['先说一个大家挑选时可以留意的地方。','另外，','还有一点也值得看。'][i]+fact)})
    topics.push({title:'看图答疑',back:'好，我们再回到这张图。',lines:[
      '还有想看的地方，可以直接在弹幕里问我。想再看一遍细节的朋友，打一句“能看细节吗”就行。']})
    const questions=[
      {ask:'今天讲什么？',answer:'今天介绍的是'+name+'，咱们再一起看一下全貌。'},
      {ask:'能看细节吗？',answer:'好，咱们再看一下局部。'+focus,written:true}
    ]
    if (facts.length) questions.push({ask:'有什么特点？',answer:facts[0]})
    return {version:1,title:name,goal:'展示'+name+'，围绕已提供的信息讲解。',topics,questions}
  }

  async function portrait(file,signal) {
    const image=await ProductShots.photo(file)
    signal.throwIfAborted()
    const bytes=Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0))
    const response=await fetch('./api/program/portrait',{
      mode:'same-origin',redirect:'error',method:'POST',
      headers:{'X-OpenLive':'studio','Content-Type':'image/jpeg'},
      body:bytes,signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])
    })
    if (!response.ok) throw Error('本机抠像失败，请换一张单人半身照')
    const original=new Image()
    original.src=image
    await original.decode()
    const mask=await createImageBitmap(await response.blob())
    const canvas=document.createElement('canvas')
    const w=canvas.width=original.naturalWidth,h=canvas.height=original.naturalHeight
    const ctx=canvas.getContext('2d')
    try { ctx.drawImage(mask,0,0,w,h) } finally { mask.close() }
    const matte=ctx.getImageData(0,0,w,h).data
    ctx.drawImage(original,0,0)
    const cut=ctx.getImageData(0,0,w,h)
    let count=0,left=w,right=0,top=h,bottom=0
    for (let i=0;i<w*h;i++) {
      const a=matte[i*4]
      cut.data[i*4+3]=a
      if (a<120) continue
      count++
      const x=i%w,y=Math.floor(i/w)
      left=Math.min(left,x); right=Math.max(right,x)
      top=Math.min(top,y); bottom=Math.max(bottom,y)
    }
    if (count<w*h*.025) throw Error('没有识别到清晰人物，请换一张单人半身照')
    const result=document.createElement('canvas')
    result.width=right-left+1
    result.height=bottom-top+1
    result.getContext('2d').putImageData(cut,-left,-top)
    return result.toDataURL('image/png')
  }

  function paint(node,{photo,background,size,left},vrm) {
    node.style.backgroundImage='url("'+background+'")'
    const img=node.querySelector('.quickSubject')
    img.style.left=left?left*100+'%':''
    img.hidden=!photo && !vrm
    if (img.hidden) img.removeAttribute('src')
    else img.src=photo || vrm
    img.classList.toggle('quickModel',!photo)
    img.style.height=(photo?size:100)+'%'
    img.style.top=photo && size>96 ? '4%' : 'auto'
  }
  async function composite({photo,background,size},left) {
    const canvas=document.createElement('canvas')
    canvas.width=1280
    canvas.height=720
    const ctx=canvas.getContext('2d',{alpha:false})
    const images=[background,photo].map(src=>Object.assign(new Image(),{src}))
    await Promise.all(images.map(img=>img.decode()))
    const [room,host]=images
    const scale=Math.max(1280/room.width,720/room.height)
    const w=room.width*scale,h=room.height*scale
    ctx.fillStyle='#292448'
    ctx.fillRect(0,0,1280,720)
    ctx.drawImage(room,(1280-w)/2,(720-h)/2,w,h)
    const height=720*size/100,width=height*host.width/host.height
    ctx.drawImage(host,1280*left-width/2,size>96?28.8:720-height,width,height)
    return canvas.toDataURL('image/jpeg',.93).split(',')[1]
  }

  async function generate(setup,script,signal,left) {
    const image=await composite(setup,left)
    signal.throwIfAborted()
    const lines=script.topics.flatMap(row=>row.lines).slice(0,6)
    const res=await fetch('./api/program/video',{
      method:'POST',mode:'same-origin',redirect:'error',
      headers:{'X-OpenLive':'studio','Content-Type':'application/json'},
      signal:AbortSignal.any([signal,AbortSignal.timeout(500000)]),
      body:JSON.stringify({image,lines,consent:true})
    })
    if (!res.ok) throw Error(res.status===409?'已有节目在生成':res.status===422?'请缩短讲解段落':'请检查 QS 连接和空闲显卡')
    const {clips}=await res.json()
    if (!clips?.length) throw Error('没有收到有效片段')
    return new Map(clips.map(({text,audio,video})=>{
      const bytes=Uint8Array.from(atob(video),c=>c.charCodeAt(0))
      return [text,{audio,movie:new Blob([bytes],{type:'video/mp4'})}]
    }))
  }

  function sync(node,sim,output) {
    const turn=sim.current
    const track=!sim.manual && !turn?.isReply && ['live','paused'].includes(sim.phase) && turn?.track
    const clip=track?.programClip
    const elapsed=clip && output ? output.context.currentTime-track.parts[0]?.start : NaN
    const active=elapsed>=0 && output.context.currentTime<track.parts.at(-1).until &&
      track.stoppedAt==null && !track.failed
    const time=elapsed+(clip?.offset || 0)
    if (node.track && (!active || node.track!==track)) {
      node.pause()
      node.hidden=true
      URL.revokeObjectURL(node.src)
      node.removeAttribute('src')
      node.load()
      node.track=null
    }
    if (!active) return
    if (!node.track) {
      node.track=track
      node.muted=true
      node.src=URL.createObjectURL(clip.movie)
    }
    if (node.readyState>=1 && Math.abs(node.currentTime-time)>.12 && !node.seeking)
      node.currentTime=Math.min(time,node.duration)
    node.hidden=node.readyState<2 || !!node.error
    if (sim.phase==='paused' || output.context.state!=='running') node.pause()
    else if (node.paused && !node.ended && !node.error) node.play().catch(()=>{})
  }
  return {product,scarf,portrait,paint,generate,sync,composite}
})()
if (typeof module!=='undefined') module.exports=QuickStudio

function installQuickStudio({snapshot,current,launch,cloud,audio}) {
  const get=id=>document.getElementById(id)
  const dialog=get('quickDialog'), status=get('quickStatus'),choice=get('quickChoice')
  const preview=get('quickPreview'),item=get('quickPreviewItem'),size=get('quickSize')
  const name=get('quickName'),facts=get('quickFacts')
  const setup={photo:null,background:'dusk.webp',size:96}
  const consent=get('quickConsent')
  let task,product,vrm,script,generating=false
  const enabled=()=>setup.photo && cloud() && consent.checked
  consent.onchange=()=>{ render(); message(enabled()?'预生成后自动试播，弹幕由本机回答':'使用本机讲稿，不调用在线模型') }
  function message(text,error=false) {
    status.textContent=text
    status.classList.toggle('warning',error)
  }
  function render() {
    for (const group of dialog.querySelectorAll('fieldset')) group.disabled=!!task
    QuickStudio.paint(preview,setup,vrm)
    for (const [key,on] of Object.entries({quickVRM:!setup.photo,quickPickHost:!!setup.photo,
      quickDusk:setup.background==='dusk.webp',quickNight:setup.background==='room.svg#backdrop',
      quickPickRoom:setup.background.startsWith('data:')})) {
      get(key).setAttribute('aria-pressed',String(on))
    }
    get('quickVRM').disabled=!vrm
    get('quickCloud').hidden=!setup.photo || !cloud()
    consent.disabled=!!task
    get('quickCancel').hidden=!generating
    get('quickGo').lastChild.textContent=generating?'生成中…':enabled()?'生成并试播':'立即试播'
    get('quickHostNote').textContent=enabled()?'讲解时跟随语音做口型，问答时切回照片。':setup.photo?'照片为静态抠像，配本机语音。点击可换照片。'
      :vrm?'3D 主播跟随语音做口型和手势。':'等待 3D 形象，或选择单人半身照。'
    get('quickSizeRow').hidden=!setup.photo
    get('quickCustom').hidden=choice.value!=='custom'
    item.replaceChildren()
    script=null
    let error=''
    try {
      const data=choice.value==='custom'?QuickStudio.product(name.value,product,facts.value)
        :choice.value==='scarf'?QuickStudio.scarf:choice.value==='current'?current():Rundowns.example
      script=Rundowns.validate(data)
      const shot=script.topics.find(t=>t.shots)?.shots[0]
      if (shot) ProductShots.draw(item,shot)
    } catch (e) { error=e.message }
    if (!item.firstChild && product && choice.value==='custom') ProductShots.draw(item,{image:product.image,label:'商品图'})
    get('quickTitle').textContent=script?.title || '等待选品'
    get('quickLine').textContent=script?.topics[0].lines[0] || error
    get('quickCount').textContent=script ? script.topics.length+' 个主题 · '+script.questions.length+' 条问答' : ''
    get('quickDetails').hidden=!script
    get('quickCopy').textContent=script ? [
      ...script.topics.map(row=>[row.title,...row.lines].join('\n')),
      ...script.questions.map(row=>row.ask+'\n'+row.answer)
    ].join('\n\n') : ''
    get('quickGo').disabled=get('quickLoad').disabled=!!task || !script || !(setup.photo || vrm)
  }
  function refresh() {
    consent.checked=false
    if (!task) message('使用本机讲稿，不调用在线模型')
    render()
  }
  get('quickOpen').onclick=()=>{
    if (dialog.open) return
    const active=current()
    let option=choice.querySelector('[value=current]')
    if (active) {
      if (!option) { option=new Option('','current'); choice.add(option) }
      option.textContent='当前节目 · '+active.title
    } else option?.remove()
    vrm=snapshot()
    get('quickDetails').open=false
    get('quickDusk').hidden=get('pickAvatar').hidden
    if (get('quickDusk').hidden && setup.background==='dusk.webp') setup.background='room.svg#backdrop'
    dialog.showModal()
    dialog.scrollTop=0
    refresh()
  }
  function cancel() {
    generating=false
    consent.checked=false
    task?.abort()
    task=null
  }
  dialog.onclose=()=>{ cancel(); vrm=null; preview.querySelector('img').removeAttribute('src') }
  get('quickCancel').onclick=()=>{cancel();render();message('已取消，可立即使用照片试播')}
  get('quickClose').onclick=()=>dialog.close()
  get('quickVRM').onclick=()=>{setup.photo=null;refresh()}
  get('quickNight').onclick=()=>{setup.background='room.svg#backdrop';refresh()}
  get('quickDusk').onclick=()=>{setup.background='dusk.webp';refresh()}
  size.oninput=()=>{setup.size=+size.value;refresh()}
  choice.onchange=name.oninput=facts.oninput=refresh
  for (const kind of ['Host','Room','Item']) {
    const input=get('quick'+kind)
    get('quickPick'+kind).onclick=()=>input.click()
    input.onchange=async()=>{
      const file=input.files[0]
      input.value=''
      if (!file) return
      cancel()
      const ticket=task=new AbortController()
      message(kind==='Host'?'正在本机提取人物…':kind==='Item'?'正在识别商品…':'正在处理背景…')
      render()
      try {
        const value=await (kind==='Host'?QuickStudio.portrait(file,ticket.signal):
          kind==='Room'?ProductShots.photo(file):PhotoDraft.inspect(file,ticket.signal))
        if (task!==ticket || !dialog.open) return
        if (kind==='Host') setup.photo=value
        else if (kind==='Room') setup.background=value
        else {
          if (product && product.image!==value.image) {
            if ((name.value.trim() || facts.value.trim()) &&
                !confirm('换成新商品？新图将替换旧图，并重置商品名称和卖点。取消可保留原商品。')) {
              message('已保留原商品')
              return
            }
            name.value=facts.value=''
          }
          product=value
          if (!name.value.trim()) name.value=value.kind?.name || ''
          get('quickPickItem').textContent='更换商品图'
        }
        message(kind==='Item'?'请核对名称、图中颜色和卖点后开播。':'已更新预览')
      } catch(e) {
        if (task===ticket) message(e.name==='TimeoutError'?'本机处理超时，请重试':e.message,true)
      } finally {
        if (task===ticket) {task=null;render()}
      }
    }
  }
  async function apply(play) {
    if (!dialog.open || !script || task || (!setup.photo && !vrm)) return
    const data=script,layout={...setup}
    let prepared
    if (play && enabled()) {
      const ticket=task=new AbortController()
      generating=true
      render()
      const since=Date.now()
      const update=()=>{
        const seconds=Math.floor((Date.now()-since)/1000)
        const elapsed=Math.floor(seconds/60)+'分'+String(seconds%60).padStart(2,'0')+'秒'
        message('正在准备语音和数字人 · '+elapsed+' · 预计约 3–5 分钟')
      }
      update()
      const timer=setInterval(update,1000)
      try {
        prepared=audio()
        layout.left=item.firstChild ? .36 : .5
        layout.clips=await QuickStudio.generate(layout,data,ticket.signal,layout.left)
        if (task!==ticket || !dialog.open) {prepared.dispose();return}
      } catch(e) {
        prepared?.dispose()
        if (task===ticket) {
          const reason=e.name==='TimeoutError'?'准备超时':e.message
          message('生成未完成，'+reason+'。可直接用照片试播。',true)
        }
        return
      } finally {
        clearInterval(timer)
        if (task===ticket) {cancel(); render()}
      }
    }
    dialog.close()
    launch(data,layout,play,prepared)
  }
  get('quickLoad').onclick=()=>apply(false)
  get('quickGo').onclick=()=>apply(true)
  return ()=>{ if (dialog.open) { vrm=snapshot();render() } }
}
