import { defaults, topics, parseWords, matchFocus, columns as categories, itemColumns, inColumn, validateFocus, excluded, searchRows } from './focus.js'
import { agentTask, fillCommand, plan, temporaryTopic, searchPlan } from './plan.js'
import { presets,formats,endpoint,isRelay,relayConfig,validModel } from './providers.js'
const $ = id=>document.getElementById(id)
const paths = {
  star:'M12 2.5l2.94 6 6.6.96-4.78 4.66 1.13 6.58L12 17.6l-5.9 3.1 1.14-6.58-4.78-4.66 6.6-.96Z',
  settings:'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M12 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  search:'M17 17l5 5 M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  moon:'M21 13A9 9 0 0 1 11 3a9.3 9.3 0 1 0 10 10Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 4h1m3 0h1m3 0h1m-9 3h1m3 0h1',
  pin:'M12 22C-6 4 14-3 19 7q3 6-7 15ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
  copy:'M9 9h12v12H9zM15 6V3H3v12h3',
  right:'m9 6 6 6-6 6', arrow:'M3 12h17m-7-7 7 7-7 7',
  external:'M6 18 18 6M7 6h11v11',
  close:'m6 6 12 12M18 6 6 18',
  radio:'M9 8a5 5 0 0 0 0 8M6 5a9 9 0 0 0 0 14M15 8a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14M13 12a1 1 0 1 0-2 0 1 1 0 1 0 2 0',
  chart:'M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8a9 9 0 0 0-8-8Z',
  spark:'M10 3Q10 12 2 13q8 1 8 9 1-8 9-9-8-1-9-10ZM19 2v6m-3-3h6'
}
const icon = name=>`<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon))
const escape = s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const tabs = {all:'情报总览',...categories}
const filters = {all:'全部',major:'重大',related:'与我相关'}
let tab = 'all', filter = 'all', limit = 20, data={items:[],settings:defaults}, selected, etag, offline = false
let browse=false, results=[], searchTimer, queryId=0
const date = d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(d)
const short = x=>x.slice(5,10).replace('-','/')+(x.length>10?' '+x.slice(11,16):'')
const human = x=>x.slice(0,10)+(x.length>10?' '+x.slice(11,16):'')
function theme(dark) {
  document.documentElement.classList.toggle('dark',dark)
  $('theme').innerHTML=icon(dark?'sun':'moon')
  $('theme').setAttribute('aria-label',dark?'切换浅色模式':'切换深色模式')
}
theme(localStorage.theme==='dark')
$('theme').onclick=()=>{
  const dark=localStorage.theme!=='dark'
  if (dark) localStorage.theme='dark'
  else localStorage.removeItem('theme')
  theme(dark)
}

function controls(id,options,active,key) {
  $(id).innerHTML=Object.entries(options).map(([k,v])=>`<button data-${key}="${k}" aria-pressed="${active===k}">${v}</button>`).join('')
}
function choose(k,mode=data.settings.home) {
  tab=k
  filter=mode
  limit=20
  $('search').value=''
  browse=false
  $('starFilter').value='0'
  $('projectFilter').value=''
  draw()
  window.scrollTo(0,0)
}
$('nav').onclick=e=>{
  const key=e.target.dataset.tab
  if (!key) return
  tab=key
  limit=20
  draw()
  window.scrollTo(0,0)
}
$('modes').onclick=e=>{if(e.target.dataset.filter) {filter=e.target.dataset.filter;limit=20;draw()}}
$('search').oninput=()=>{limit=20;list(true)}
$('projectFilter').onchange=()=>{limit=20;list()}
$('browse').onclick=()=>{
  browse=!usingLibrary()
  if (!browse) { $('search').value=''; $('projectFilter').value=''; $('starFilter').value='0' }
  else filter='all'
  limit=20
  draw()
}
$('allReports').onclick=()=>choose('会议','all')
$('more').onclick=()=>{if (usingLibrary()) loadLibrary(queryId,results.length); else {limit+=20;list()}}
document.addEventListener('keydown',e=>{
  if (e.key==='/' && !document.querySelector('dialog[open]') && document.activeElement!==$('search')) {
    e.preventDefault()
    $('search').focus()
  }
})
const source = s=>`<a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">${escape(s.name)}${icon('external')}</a>`
const tags = i=>itemColumns(i,data.settings).map(k=>`<span class="tag" data-cat="${k}">${k==='周边'?'地区':k}</span>`).join('')+
  (i.major?'<span class="major">重大</span>':'')
const threshold=()=>Number($('starFilter').value)
const usingLibrary=()=>Boolean(browse || threshold() || $('search').value.trim() || $('projectFilter').value)
const starKey=item=>'zhichao.star.'+item.sources[0].url
function score(item) {
  const value=localStorage.getItem(starKey(item))
  // 兼容旧版五星记录，只在用户重新选择时写入。
  return /^[1-5]$/.test(value)?Math.min(3,Number(value)):0
}
function renderStar(button,item) {
  const slot=button.parentElement
  if (!button.dataset.stars) {
    // 右侧原位为一星，向左拖动逐级增加。
    button.dataset.stars='1'
    // 同一个画布内收放星形，避免切换星级时挤动旁边的复制按钮。
    button.innerHTML=icon('star')
    const svg=button.firstElementChild
    svg.append(svg.firstElementChild.cloneNode(),svg.firstElementChild.cloneNode())
    button.insertAdjacentHTML('beforebegin',[3,2].map(i=>
      `<button type="button" data-stars="${i}" inert>${icon('star')}</button>`).join(''))
  }
  button.dataset.score=score(item)
  collapseStars(slot)
  slot.onclick=e=>{
    const target=e.target.closest('button')
    if (!target) return
    if (!slot.classList.contains('expanded')) return rate(button)
    const value=Number(target.dataset.stars)
    saveRating(item,value===score(item)?0:value)
  }
  button.onpointerdown=e=>holdStar(e,button,item)
}
function saveRating(item,value) {
  closeStars(true)
  try {
    if (value) localStorage.setItem(starKey(item),String(value))
    else localStorage.removeItem(starKey(item))
  } catch {notify('浏览器存储不可用，未能保存星级');return}
  if (reader.open) renderStar($('rateArticle'),selected)
  for (const btn of $('items').querySelectorAll('[data-rate]')) {
    if (starKey(resolveItem(btn.dataset.rate))===starKey(item)) renderStar(btn,item)
  }
  if (threshold()) loadLibrary(++queryId,0,Math.max(20,results.length))
}
function collapseStars(slot) {
  slot.classList.remove('expanded')
  slot.removeAttribute('role')
  slot.removeAttribute('aria-label')
  const button=slot.lastElementChild
  const n=Number(button.dataset.score)
  button.ariaExpanded='false'
  button.title=button.ariaLabel=n?'调整星标，当前 '+n+' 星':'添加星标'
  for (const option of slot.children) {
    option.inert=option!==button
    option.removeAttribute('aria-pressed')
    option.classList.toggle('lit',Number(option.dataset.stars)<=n)
  }
}
function closeStars(restoreFocus=false) {
  const slot=document.querySelector('.starSlot.expanded')
  if (!slot) return
  collapseStars(slot)
  if (restoreFocus) slot.lastElementChild.focus({preventScroll:true})
}
function rate(button,drag=false) {
  closeStars()
  const slot=button.parentElement,n=Number(button.dataset.score)
  slot.classList.add('expanded')
  slot.setAttribute('role','group')
  slot.ariaLabel='选择星级，再选当前星级可取消'
  button.ariaExpanded='true'
  for (const option of slot.children) {
    const i=Number(option.dataset.stars)
    option.inert=false
    option.title=option.ariaLabel=i===n?'取消星标，当前 '+i+' 星':i+' 星'
    option.ariaPressed=String(i===n)
    option.classList.toggle('lit',i<=n)
  }
  if (!drag) slot.querySelector('[data-stars="'+(n||1)+'"]').focus({preventScroll:true})
  return slot
}
function holdStar(start,button,item) {
  if (!start.isPrimary || start.button!==0 || button.ariaExpanded==='true') return
  const slot=button.parentElement
  const controller=new AbortController()
  const options={signal:controller.signal}
  let picker,moved=false
  const timer=setTimeout(()=>{
    if (!button.isConnected || (reader.contains(button) && !reader.open)) return cancel()
    // 将后续事件交给固定位置的外层，避免松开时再次触发星标或相邻的复制按钮。
    slot.setPointerCapture(start.pointerId)
    picker=rate(button,true)
  },180)
  function cancel() {
    clearTimeout(timer)
    controller.abort()
    if (picker?.isConnected && picker.classList.contains('expanded')) closeStars()
  }
  function hit(e) {
    for (const option of picker.children) {
      const r=option.getBoundingClientRect()
      if (e.clientX>=r.left && e.clientX<r.right && e.clientY>=r.top && e.clientY<=r.bottom)
        return Number(option.dataset.stars)
    }
    return 0
  }
  document.addEventListener('pointermove',e=>{
    if (e.pointerId!==start.pointerId) return
    if (Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>5) moved=true
    if (!picker) {if (moved) cancel();return}
    if (!picker.isConnected || !picker.classList.contains('expanded')) return cancel()
    if (!moved) return
    const value=hit(e)
    for (const btn of picker.children) btn.classList.toggle('lit',Number(btn.dataset.stars)<=value)
  },options)
  document.addEventListener('pointerup',e=>{
    if (e.pointerId!==start.pointerId) return
    clearTimeout(timer)
    controller.abort()
    if (!picker?.isConnected || !picker.classList.contains('expanded') || !moved) return
    const value=hit(e)
    if (value) saveRating(item,value)
    else closeStars()
  },options)
  document.addEventListener('pointercancel',e=>{if(e.pointerId===start.pointerId) cancel()},options)
  window.addEventListener('blur',cancel,options)
}
function dismissStars(e) {
  if (!e.target.closest('.starSlot')) closeStars()
}
document.addEventListener('pointerdown',dismissStars)
document.addEventListener('focusin',dismissStars)
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && document.querySelector('.starSlot.expanded')) {
    e.preventDefault()
    closeStars(true)
  }
})
document.addEventListener('contextmenu',e=>{if (e.target.closest('.starSlot')) e.preventDefault()})
$('starFilter').onchange=()=>{limit=20;list()}
async function queryLibrary(offset=0,all=false,pageSize=20) {
  const min=threshold()
  const params=new URLSearchParams({q:$('search').value.trim(),topic:$('projectFilter').value,
    category:tab,mode:filter,offset:min?0:offset,all:min||all?1:0})
  const response=await fetch('/api/library?'+params,{signal:AbortSignal.timeout(30000)})
  if (!response.ok) throw Error()
  const page=await response.json()
  if (!min) return page
  const items=page.items.filter(i=>score(i)>=min).sort((a,b)=>score(b)-score(a))
  return {total:items.length,items:all?items:items.slice(offset,offset+pageSize)}
}
$('download').onclick=async()=>{
  $('download').disabled=true
  const focus=data.settings
  try {
    const {items}=await queryLibrary(0,true)
    if (!items.length) return notify('当前筛选没有可导出的资料')
    const lines=items.map(item=>JSON.stringify({...item,categories:itemColumns(item,focus),stars:score(item)})+'\n')
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob(lines,{type:'application/x-ndjson;charset=utf-8'}))
    link.download='知潮-'+date(Date.now()).slice(0,10)+'-'+items.length+'条.jsonl'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    notify('已生成 '+items.length+' 条 JSONL 资料')
  } catch {notify('导出失败，请检查本地服务后重试')}
  finally { $('download').disabled=false }
}
async function loadLibrary(id,offset=0,pageSize=20) {
  $('more').disabled=true
  try {
    const page=await queryLibrary(offset,false,pageSize)
    if (id!==queryId) return
    results=offset?results.concat(page.items):page.items
    $('feedTitle').textContent=(threshold()?'星标 · ':'本地库 · ')+page.total
    renderItems(results,true)
    $('more').hidden=results.length>=page.total
  } catch {
    if (id===queryId) $('items').innerHTML='<p class="empty">无法查询本地资料，请检查服务或刷新页面。</p>'
  } finally {if(id===queryId) $('more').disabled=false}
}
function list(delay=false) {
  const local=usingLibrary()
  $('starFilter').classList.toggle('active',!!threshold())
  const first=Boolean(data.revision && !data.total && !local && tab==='all' && !data.scan)
  $('welcome').hidden=!first
  $('stream').hidden=first
  $('browse').textContent=local?'返回动态':'本地库 · '+(data.total||0)+' 条'
  $('browse').ariaPressed=String(local)
  $('feedTitle').textContent=local?'本地库':'最新动态'
  clearTimeout(searchTimer)
  const id=++queryId
  $('more').disabled=false
  if (local) {
    $('more').hidden=true
    $('items').innerHTML='<p class="empty">正在查询本地库…</p>'
    searchTimer=setTimeout(()=>loadLibrary(id),delay?200:0)
    return
  }
  const shown=data.items.filter(i=>inColumn(i,data.settings,tab) &&
    (filter==='all'||(filter==='related'?matchFocus(i,data.settings):i.major)))
  renderItems(shown.slice(0,limit),false)
  $('more').hidden=shown.length<=limit
  const {regions,topics,keywords,projects,sitesOnly}=data.settings
  if (!offline && !shown.length && !regions.length) {
    if (tab==='周边') $('items').innerHTML='<p class="empty">尚未选择地区。<button class="setup">设置关注地区</button></p>'
    else if (filter==='related' && !topics.length && !keywords.length && !projects.length && !sitesOnly)
      $('items').innerHTML='<p class="empty">尚未设置关注点。<button class="setup">选择主题、地区或关键词</button></p>'
  }
}
function renderItems(rows,local) {
  $('items').innerHTML=rows.map((i,index)=>{
    const n=local?'L'+index:data.items.indexOf(i)
    return `<article>
      <div class="row"><div class="info">${tags(i)}<time>${local || i.published.slice(0,4)!==date(Date.now()).slice(0,4)?human(i.published):short(i.published)}</time><i></i>${source(i.sources[0])}</div>
      <div class="itemTools"><span class="starSlot"><button class="star" data-rate="${n}"></button></span>
      <button class="icon copy" aria-label="复制该条情报" title="复制该条情报" data-copy="${n}">${icon('copy')}</button></div></div>
      <button class="headline" data-read="${n}">${escape(i.title)}</button>
      <p class="comment"><b>${icon('spark')}AI 点评</b>${escape(i.comment)}</p>
    </article>`
  }).join('') || `<p class="empty">${data.items.length?'没有符合条件的情报。':offline?'无法连接本地服务。':data.scan?.status==='failed'?'采集失败，请检查采集终端。':data.scan?'扫描已完成，暂无符合条件的新情报。':'等待首次采集。'}</p>`
  $('items').querySelectorAll('[data-rate]').forEach((button,i)=>renderStar(button,rows[i]))
  if (!rows.length && local) $('items').innerHTML=threshold()?'<p class="empty">没有符合条件的星标。点击情报旁的星形按钮设置权重。</p>':'<p class="empty">本地库没有符合当前筛选条件的资料。</p>'
}
function reports() {
  const all=data.items.filter(i=>i.report)
  const lead=all[0]
  $('feature').innerHTML=lead?`<button class="cover" data-read="${data.items.indexOf(lead)}">
    <span>深度报告 <em>/</em> ${human(lead.published).slice(0,10).replaceAll('-','.')}</span>
    <strong>${escape(lead.title)}</strong><span class="read">阅读报告 ${icon('arrow')}</span></button>
    ${all.slice(1,3).map(i=>`<button class="extra" data-read="${data.items.indexOf(i)}"><time>${short(i.published).slice(0,5)}</time><span>${escape(i.title)}</span>${icon('right')}</button>`).join('')}`:'<p class="empty">暂无会议报告</p>'
}
function stats() {
  const start=date(Date.now()-6*86400000).slice(0,10)
  const week=data.items.filter(i=>i.published>=start && inColumn(i,data.settings,'all')).map(i=>itemColumns(i,data.settings))
  const total=week.reduce((sum,tags)=>sum+tags.length,0)
  let pos=0, ring='', keys=''
  for (const [k,v] of Object.entries(categories)) {
    const count=week.filter(tags=>tags.includes(k)).length
    const size=100*count/(total||1)
    ring+=`<circle data-cat="${k}" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="${Math.max(0,size-1)} 100" stroke-dashoffset="-${pos}" />`
    pos+=size
    keys+=`<div class="row"><span data-cat="${k}"></span>${v}<strong>${count}</strong></div>`
  }
  $('stats').innerHTML=`<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50"/>${ring}</svg><strong>${week.length}</strong>条情报</div><div class="keys">${keys}</div>`
}
function qualityView(scan) {
  if (scan.status==='failed') return ''
  const q=scan.quality
  if (!q) return '<p>本轮无检索明细</p>'
  const met=q.tasks.filter(t=>t.queries>=t.target).length
  const heading=q.reported?`<p>检索统计 <span>${q.searches} 次 · ${met}/${q.tasks.length} 项达标</span></p>
    <p>候选原文 <span>${q.candidates} 条 · 重复 ${q.duplicates+q.unchanged} 条</span></p>`
    :'<p>采集端未提供有效检索统计</p>'
  return heading+`<details id="quality" ${$('quality')?.open?'open':''}><summary>查看采集明细</summary>
    <p>本机入库 <span>新增 ${scan.count-q.updated} · 更新 ${q.updated}</span></p>
    <p>提交 ${q.submitted} 条 <span>未变 ${q.unchanged} · 排除 ${q.excluded}</span></p>
    <p>栏目变动（可重叠）</p>
    <div class="columnCounts">${Object.entries(q.columns).map(([k,n])=>`<span>${escape(k)} <b>${n}</b></span>`).join('')}</div>
    ${q.reported?`<p>采集端筛除</p><small>重复 ${q.duplicates} · 过期 ${q.expired} · 未核实 ${q.unverified} · 其他 ${q.other}</small>`:''}
    <div class="attempts"><small>领域</small><small>实查 / 目标</small><small>候选</small>
    ${q.tasks.map(t=>`<span>${escape(t.key.replace(/^领域\//,'').replace('/',' · '))}</span><span class="${t.queries<t.target?'short':''}">${t.queries??'—'} / ${t.target}</span><span>${t.candidates??'—'}</span>`).join('')}</div>
    <small>检索与候选由采集端上报，入库由本机核算。达标只表示达到检索次数。</small></details>`
}
function status() {
  const {scan,lastSuccess}=data
  $('date').textContent=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'full'}).format(new Date())
  const stale=!scan||Date.now()-Date.parse(scan.at)>90*60000
  const warn=offline||stale||scan.status==='failed'
  $('fresh').className=warn?'warn':''
  $('fresh').textContent=offline?'连接中断':!scan?'等待采集':scan.status==='failed'?'采集失败':stale?'暂无新扫描':date(new Date(scan.at)).slice(11)+' 已扫描'
  $('fresh').title=scan?'最近扫描 '+date(new Date(scan.at))+(scan.status==='partial'?' · 部分覆盖':''):''
  $('health').innerHTML=scan?`<p>最近扫描 <span>${date(new Date(scan.at))}</span></p>
    <p>采集方式 <span>${escape(scan.provider)}</span></p>
    <p>本轮结果 <span>${scan.status==='failed'?'失败，保留旧数据':(scan.status==='partial'?'部分覆盖 · ':'')+scan.count+' 条变动'}</span></p>
    ${qualityView(scan)}${lastSuccess&&scan.status==='failed'?`<p>上次成功 <span>${date(new Date(lastSuccess))}</span></p>`:''}`:'<p>尚无扫描记录</p>'
  if (!data.items.length && scan) $('health').insertAdjacentHTML('beforeend',
    scan.status==='failed'?'<p>请查看采集终端的错误提示。</p>':'<p>已完成扫描，暂无符合条件的新情报。</p>')
}
function draw() {
  const menu=$('projectFilter'),current=menu.value
  menu.replaceChildren(new Option('全部专题',''),...data.settings.projects.map(p=>new Option(p.name,p.name)))
  if (data.settings.projects.some(p=>p.name===current)) menu.value=current
  menu.hidden=!data.settings.projects.length
  document.body.classList.toggle('newBoard',!data.items.length)
  const regions=data.settings.regions
  $('regionLabel').textContent=regions.length>1?regions.length+' 个地区':regions[0]||'设置地区'
  $('location').title=regions.join('、')||'设置关注地区'
  $('location').disabled=!data.revision
  document.body.classList.toggle('compact',data.settings.compact)
  document.body.classList.toggle('noAI',!data.settings.showAI)
  $('title').textContent=tabs[tab]
  controls('nav',tabs,tab,'tab')
  controls('modes',filters,filter,'filter')
  list()
  reports()
  stats()
  status()
}
const blocks = i=>[['事实摘要',i.fact],['AI 点评',i.comment],...Object.entries(i.report||{})]
const questions={变化:'与上次相比，变了什么？',传导:'影响如何传递？',机遇:'谁可能受益？',边界:'哪些仍需验证？'}
const reader=$('article')
function paragraphs(value) {
  return value.split(/\r?\n+/).filter(s=>s.trim()).flatMap(line=>{
    const parts=[]
    while (line.length>160) {
      const pos=line.slice(84).search(/[。！？](?![”’」』])/)
      if (pos<0 || line.length-85-pos<30) break
      parts.push(line.slice(0,85+pos))
      line=line.slice(85+pos)
    }
    return [...parts,line]
  }).map(s=>'<p>'+escape(s)+'</p>').join('')
}
function chapterPosition(section) {
  return section.getBoundingClientRect().top-$('readerBar').getBoundingClientRect().bottom-14
}
function markChapter(active) {
  for(const button of $('chapters').children) {
    if (button.dataset.chapter===active) button.setAttribute('aria-current','location')
    else button.removeAttribute('aria-current')
  }
}
let jumped
reader.onscroll=()=>{
  if (!selected?.report) return
  if (jumped && Math.abs(reader.scrollTop-jumped.top)<2) return
  jumped=null
  const end=reader.scrollTop>0 && reader.scrollTop+reader.clientHeight>=reader.scrollHeight-2
  const current=[...$('detail').children].filter(s=>chapterPosition(s)<=2).at(-1)
  markChapter(end?'refs':current?.id||'summary')
}
$('chapters').onclick=e=>{
  const id=e.target.dataset.chapter
  if (!id) return
  const section=$(id)
  reader.scrollTop=id==='summary'?0:reader.scrollTop+chapterPosition(section)
  jumped={top:reader.scrollTop}
  markChapter(id)
  section.focus({preventScroll:true})
}
function reportContent(i) {
  const entries=Object.entries(i.report)
  const chapters=[['summary','概览'],...entries.map(([k],n)=>['part'+n,k]),['refs','来源']]
  $('chapters').innerHTML=chapters.map(([id,label])=>`<button data-chapter="${id}">${escape(label)}</button>`).join('')
  markChapter('summary')
  return `<section id="summary" tabindex="-1">
    <div class="byline">${tags(i)}<time>${human(i.published)}</time> · 北京时间<span>原文 ${i.sources.length} 份</span></div>
    <h2 id="headline">${i.title.split(/(?<=[，：？！])/).map(s=>`<span>${escape(s)}</span>`).join('')}</h2>
    <div class="takeaway"><h3>${icon('spark')}AI 核心判断</h3>${paragraphs(i.comment)}</div>
    <h3>事实摘要</h3>${paragraphs(i.fact)}
  </section>
  ${entries.map(([k,v],n)=>`<section class="analysis" id="part${n}" tabindex="-1">
    <h3><span>0${n+1}  ${escape(k)}</span>${escape(questions[k]||k)}</h3>${paragraphs(v)}</section>`).join('')}
  <section id="refs" tabindex="-1"><h3>原文与依据</h3>
    ${i.sources.map((s,n)=>`<a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer"><span>${['会议原文','对照资料'][n]||'补充资料'}</span><div>${escape(s.name)}<small>${escape(new URL(s.url).hostname)}</small></div>${icon('external')}</a>`).join('')}
    <p>分析由 AI 生成，具体表述以原文为准。</p>
  </section>`
}
function open(i) {
  selected=i
  renderStar($('rateArticle'),i)
  jumped=null
  reader.classList.toggle('deep',Boolean(i.report))
  $('chapters').hidden=!i.report
  $('kind').innerHTML=i.report?icon('book')+'会议深读':categories[i.category]
  $('detail').innerHTML=i.report?reportContent(i):`<div class="info">${tags(i)}<time>${human(i.published)}</time></div>
    <h2 id="headline">${escape(i.title)}</h2>
    ${blocks(i).map(([key,val])=>`<h3>${key}</h3><p>${escape(val)}</p>`).join('')}
    <h3>原文与依据</h3>${i.sources.map(s=>`<div class="ref">${source(s)}<small>${new URL(s.url).hostname}</small></div>`).join('')}`
  $('article').showModal()
  $('article').scrollTop=0
}
const prefs=$('preferences')
let editRevision,page='personal'
let levels=new Map(),levelMarkup=''
function showLevels(input) {
  const focused=input.scope==='focused'
  $('scopeHint').textContent=focused?'只查联网关注点。需要会议时，在「关注」中选重大会议。':'基础领域和个人关注点分开查。关闭基础领域仍会查单独添加的关注点。'
  const rows=searchRows(input).sort((a,b)=>a.base-b.base)
  const box=$('levels')
  const names=['关','轻量','常规','重点']
  const buttons=rows.map(r=>{
    const title=r.base?r.name:r.type+' · '+r.name
    return `<div class="levelRow" role="group" aria-label="${escape(title)}">
      <span>${escape(title)}<small>${r.target} 次</small></span>
      <div>${names.map((label,n)=>!r.base && !n?'':`<button type="button" data-level="${n}" data-key="${escape(r.key)}" aria-pressed="${r.level===n}">${label}</button>`).join('')}</div></div>`
  }).join('')
  if (levelMarkup!==buttons) {
    const index=[...box.querySelectorAll('button')].indexOf(document.activeElement)
    box.innerHTML=buttons
    levelMarkup=buttons
    if (index>=0) box.querySelectorAll('button')[index]?.focus({preventScroll:true})
  }
  const {total,extra}=searchPlan(input)
  $('scanBudget').textContent=total?'计划 '+total+' 次 · 补查最多 '+extra+' 次':'尚未选择'
}
$('levels').onclick=e=>{
  const button=e.target.closest('button')
  if (!button) return
  levels.set(button.dataset.key,Number(button.dataset.level))
  preview()
}
$('editFocus').onclick=()=>showPage('personal')
function addProject(project={name:'',terms:[]}) {
  const row=document.createElement('div')
  row.className='project'
  row.innerHTML='<div class="row"><input aria-label="专题名" maxlength="30" placeholder="专题名，如 智能制造"><button type="button" class="icon" aria-label="移除专题">'+icon('close')+'</button></div><input aria-label="专题检索词" placeholder="检索词，如 工业机器人、数字孪生">'
  const [name,terms]=row.querySelectorAll('input')
  name.value=project.name
  terms.value=project.terms.join('、')
  row.querySelector('button').onclick=()=>{row.remove();preview()}
  $('projects').append(row)
  return name
}
$('addProject').onclick=()=>{addProject().focus();preview()}
function projects() {
  return Array.from($('projects').children,row=>{
    const [name,terms]=row.querySelectorAll('input')
    return {name:name.value.trim(),terms:parseWords(terms.value)}
  })
}
const topicButtons=Object.keys(topics).map(name=>{
  const button=document.createElement('button')
  button.type='button'
  button.textContent=name
  button.onclick=()=>{
    button.ariaPressed=String(button.ariaPressed!=='true')
    preview()
  }
  $('topics').append(button)
  return button
})
function populate(settings) {
  levels=new Map(settings.levels)
  for (const b of topicButtons) b.ariaPressed=String(settings.topics.includes(b.textContent))
  $('regions').value=settings.regions.join('、')
  $('words').value=settings.keywords.join('、')
  $('home').value=settings.home
  $('projects').replaceChildren()
  settings.projects.forEach(addProject)
  for (const key of ['sites','exclude']) $(key).value=settings[key].join('、')
  for (const key of ['scope','hours','limit','lens']) $(key).value=settings[key]
  for (const key of ['online','compact','showAI','sitesOnly']) $(key).checked=settings[key]
  preview()
}
function draft() {
  const input={
    levels:[...levels],
    projects:projects(),lens:$('lens').value.trim(),exclude:parseWords($('exclude').value),
    sites:parseWords($('sites').value),sitesOnly:$('sitesOnly').checked,
    scope:$('scope').value,hours:$('hours').valueAsNumber,limit:$('limit').valueAsNumber,
    regions:parseWords($('regions').value),
    topics:topicButtons.filter(b=>b.ariaPressed==='true').map(b=>b.textContent),
    keywords:parseWords($('words').value),online:$('online').checked,
    home:$('home').value,compact:$('compact').checked,showAI:$('showAI').checked
  }
  if (page==='monitor') showLevels(input)
  return validateFocus(input)
}
function preview() {
  if (prefs.open && page==='models') return
  $('addProject').disabled=$('projects').childElementCount>=12
  $('prefError').textContent=''
  $('copyAgent').disabled=true
  try {
    const settings=draft()
    const dirty=JSON.stringify(settings)!==JSON.stringify(validateFocus(data.settings))
    $('copyAgent').disabled=dirty
    $('planText').textContent=plan(settings)
    const count=data.items.filter(i=>!excluded(i,settings) && matchFocus(i,settings)).length
    $('hits').textContent=settings.regions.length||settings.topics.length||settings.keywords.length||settings.projects.length||settings.sitesOnly?'近期匹配 '+count+' 条':'未设置关注点'
  } catch (error) {
    $('prefError').textContent=error.message
    $('planText').textContent='请先修正设置'
    $('hits').textContent=''
  }
}
let models,modelRequest=0
function providerOptions(menu,entries,selected) {
  menu.replaceChildren()
  function group(label) {
    const g=document.createElement('optgroup')
    g.label=label
    menu.append(g)
    return g
  }
  const official=group('供应商预设')
  for (const [id,p] of Object.entries(presets))
    official.append(new Option(p.name+(entries[id]?' · 已保存':''),id))
  const relays=group('自定义中转')
  for (const [id,p] of Object.entries(entries))
    if (isRelay(id)) relays.append(new Option(p.relay.name+' · '+p.model,id))
  if (menu.id==='apiProvider') relays.append(new Option('＋ 新增中转','new'))
  if (!relays.children.length) relays.remove()
  menu.value=selected
  if (!menu.value) menu.value=Object.keys(entries)[0]||'openai'
}
for (const [id,[name]] of Object.entries(formats)) $('apiFormat').add(new Option(name,id))
function currentRelay() {
  return relayConfig({name:$('relayName').value,base:$('apiBase').value.trim(),
    format:$('apiFormat').value,auth:$('apiAuth').value,full:$('fullUrl').checked})
}
function previewRoute() {
  const id=$('apiProvider').value,saved=models?.[id],preset=presets[id]
  const format=preset?.format||$('apiFormat').value,model=$('modelId').value.trim()
  const tool=format==='deepseek'?(/v4-pro/i.test(model)?'web_search':'deepseek_web_search'):formats[format][3]
  $('routeProtocol').textContent=formats[format][0]+' · '+tool
  const old=saved?.relay
  const changed=old && (old.base!==$('apiBase').value.trim() || old.format!==format ||
    old.auth!==$('apiAuth').value || old.full!==$('fullUrl').checked)
  $('apiStatus').textContent=!models?'读取中…':changed?'需要新密钥':saved?'本机已保存':'尚未配置'
  $('apiKey').placeholder=saved&&!changed?'留空保留已存密钥':'粘贴此配置专用的 API Key'
  $('keyHint').textContent=changed?'地址、协议或认证方式已更改，请重新输入密钥。':'密钥不会回显。切换配置或离开本页会清空输入框。'
  $('prefError').textContent=''
  try {
    const route=preset||relayConfig({name:'中转',base:$('apiBase').value.trim(),format,auth:$('apiAuth').value,full:$('fullUrl').checked})
    $('routeUrl').textContent='POST '+endpoint(route,validModel(model)?model:'')
  } catch(error) {
    $('routeUrl').textContent=$('apiBase').value.trim()?error.message:'输入地址后预览实际请求路径'
  }
}
function displayModel() {
  const provider=$('apiProvider').value,saved=models?.[provider],preset=presets[provider]
  const route=saved?.relay||preset
  $('relayFields').hidden=!!preset
  $('relayName').value=saved?.relay?.name||''
  $('apiBase').value=saved?.relay?.base||''
  $('apiFormat').value=route?.format||'responses'
  $('apiAuth').value=route?.auth||'bearer'
  $('fullUrl').checked=!!route?.full
  $('apiKey').value=''
  $('modelId').value=saved?.model||''
  $('modelId').placeholder=preset?.hint||'填写支持联网搜索的模型 ID'
  $('modelHints').replaceChildren(...(provider==='deepseek'?['deepseek-flash','deepseek-v4-pro']:[]).map(id=>new Option(id,id)))
  $('scanBox').hidden=provider==='new'
  $('scanText').textContent=provider==='new'?'':'node ingest.mjs scan '+provider
  $('removeApi').disabled=!saved
  previewRoute()
}
async function editModel(action='load') {
  const menu=$('apiProvider')
  const selected=menu.value,remove=action==='remove'
  const provider=selected==='new'?'relay-'+crypto.randomUUID().slice(-12):selected
  const revision=models?.[selected]?.revision??null
  let options={}
  if (action==='load') {
    models=null
    $('apiStatus').textContent='读取中…'
  } else {
    if (!models || $('apiFields').disabled) return
    const value={provider,revision,remove}
    if (remove) {
      if (!confirm('移除此配置在本机保存的模型和密钥？环境变量和供应商账户不受影响。')) return
    } else {
      try {
        const model=$('modelId').value.trim(),key=$('apiKey').value.trim()
        if (isRelay(provider)) {
          const relay=currentRelay()
          if (Object.entries(models).some(([id,p])=>id!==provider && p.relay?.name===relay.name)) throw Error('中转名称已存在')
          endpoint(relay,model)
          value.relay=relay
        }
        if (!validModel(model)) throw Error('请检查模型 ID，不能填写密钥或包含空格')
        if (!key && (!revision || (value.relay && ['base','format','auth','full'].some(k=>value.relay[k]!==models[selected].relay[k]))))
          throw Error('请填写此配置专用的 API Key')
        Object.assign(value,{model,key})
      } catch(e) { $('prefError').textContent=e.message; return }
    }
    options={method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)}
  }
  const id=++modelRequest
  $('apiFields').disabled=$('save').disabled=$('removeApi').disabled=true
  try {
    const res=await fetch('/api/models',{...options,signal:AbortSignal.timeout(12000)})
    if (!res.ok) throw Error(res.status===409?'配置已在其他页面更新，请重新打开此页':
      res.status===400?'请检查地址、协议、模型与密钥格式，切换地址需重新填写密钥':'无法访问本机 API 配置')
    const result=await res.json()
    if (id!==modelRequest) return
    models=result
    providerOptions(menu,models,remove?'':provider)
    displayModel()
    if (byApi && $('fill').open) {
      providerOptions($('provider'),models,action==='save'?provider:$('provider').value)
      showGoal()
    }
    if (action!=='load') notify(remove?'已移除本机配置':'已保存模型和密钥')
  } catch (error) {
    if (id!==modelRequest) return
    $('prefError').textContent=error.name==='Error'?error.message:'请检查本地服务后重试'
    if (!models) $('apiStatus').textContent='读取失败'
  } finally {
    if (id===modelRequest) {
      $('apiFields').disabled=$('save').disabled=!models
      $('removeApi').disabled=!models?.[menu.value]
    }
  }
}
function clearModelForm() {
  modelRequest++
  for (const id of ['apiKey','modelId','apiBase','relayName']) $(id).value=''
  $('apiProvider').replaceChildren()
  $('routeUrl').textContent=$('scanText').textContent=''
  models=null
}
prefs.addEventListener('close',clearModelForm)
$('apiProvider').onchange=displayModel
$('addRelay').onclick=()=>{ $('apiProvider').value='new'; displayModel(); $('relayName').focus() }
$('apiFormat').onchange=()=>{ $('apiAuth').value=formats[$('apiFormat').value][2]; previewRoute() }
$('relayFields').oninput=$('modelId').oninput=previewRoute
$('removeApi').onclick=()=>editModel('remove')
$('copyScan').onclick=()=>copyText($('scanText').textContent,'采集命令')
function showPage(key) {
  if (key===page && prefs.open) return
  if (page==='models' && prefs.open) clearModelForm()
  page=key
  for (const btn of $('prefPages').children) {
    const active=key===btn.dataset.page
    btn.ariaPressed=String(active)
    $(btn.dataset.page).hidden=!active
  }
  $('prefBody').scrollTop=0
  const editing=page==='models'
  $('reset').hidden=editing
  $('removeApi').hidden=!editing
  $('save').textContent=editing?'保存 API 配置':'保存设置'
  $('save').disabled=false
  if (editing) editModel()
  else preview()
}
$('prefPages').onclick=e=>{if(e.target.dataset.page) showPage(e.target.dataset.page)}
function openSettings(key='personal') {
  if (!data.revision) return
  editRevision=data.revision
  populate(data.settings)
  showPage(key)
  prefs.showModal()
  $('prefBody').scrollTop=0
}
$('settings').onclick=$('configure').onclick=()=>openSettings()
$('planLink').onclick=()=>openSettings('monitor')
$('startApi').onclick=()=>openSettings('models')
$('apiGuide').onclick=()=>showPage('models')
$('fillApiSettings').onclick=()=>{
  $('apiProvider').replaceChildren(new Option('读取中…',$('provider').value))
  openSettings('models')
}
$('copyAgent').onclick=$('startAgent').onclick=async()=>{
  try {await navigator.clipboard.writeText(agentTask);notify('已复制可复用的 Agent 指令')}
  catch {window.prompt('请手动复制 Agent 指令',agentTask)}
}
async function copyText(value,label) {
  try {await navigator.clipboard.writeText(value);notify('已复制'+label)}
  catch {window.prompt('请手动复制'+label,value)}
}
let byApi=false,previewId=0
async function showGoal() {
  const id=++previewId
  const temporary=$('fillTopic').value==='temp'
  $('quickGoal').hidden=!temporary
  const topic=temporary?$('tempTopic').value.trim():''
  let w=data.fills.find(w=>w.key===$('fillTopic').value)
  const days=Number($('fillDays').value),rounds=$('fillRounds').valueAsNumber,limit=$('fillLimit').valueAsNumber
  $('byApi').ariaPressed=String(byApi)
  $('byAgent').ariaPressed=String(!byApi)
  $('providerLabel').hidden=$('apiBudget').hidden=!byApi
  $('tokenBudget').disabled=!byApi
  $('cmdTitle').textContent=byApi?'查看终端命令':'查看目标指令'
  $('cmdAction').textContent=byApi?'复制连续填充命令':'复制目标指令'
  $('cmdHelp').textContent=byApi?'保存对应供应商的 API 配置后，在项目目录的终端执行命令。会产生费用，按 Ctrl+C 停止。':'交给项目目录下能联网的 Agent 执行。使用 Agent 额度，不调用模型 API。'
  const valid=$('fillForm').checkValidity()
  $('cmdText').textContent=$('fillStats').textContent=$('budget').textContent=''
  $('copyFill').disabled=true
  if (byApi && !$('provider').value) {
    $('nextFill').textContent='未选中 API 配置，请重新选择'
    return
  }
  if (temporary) {
    try {temporaryTopic(topic)} catch(error) { $('nextFill').textContent=error.message; return }
    $('nextFill').textContent='正在核对本地进度…'
    try {
      const res=await fetch('/api/fill-preview?'+new URLSearchParams({topic}),{signal:AbortSignal.timeout(5000)})
      if (!res.ok) throw Error()
      w=await res.json()
    } catch {if(id===previewId) $('nextFill').textContent='本地进度读取失败，请重试';return}
    if (id!==previewId) return
  }
  $('copyFill').disabled=!w || w.done || !valid
  if ($('copyFill').disabled) {
    $('nextFill').textContent=!w?'专题已变更，请重新打开填充模式':w.done?'当前范围已填充完毕':'轮数、条数限 1–30，Token 预算需为正整数'
    return
  }
  const start=new Date(Math.max(Date.UTC(2000,0,1),Date.parse(w.end)-(days*rounds-1)*86400000)).toISOString().slice(0,10)
  $('nextFill').textContent='从 '+w.end+' 向前检索至 '+start
  $('fillStats').textContent='此范围已完成 '+w.rounds+' 轮，累计新增 '+w.added+' 条。'
  $('budget').textContent='本次最多 '+rounds+' 轮、'+rounds*limit+' 条。重复原文跳过，失败即停止。'
  $('cmdText').textContent=fillCommand({scope:w.key,topic,days,rounds,limit,tokens:$('tokenBudget').valueAsNumber},byApi?$('provider').value:'')
}
$('fillLink').onclick=$('startFill').onclick=()=>{
  if (!data.fills) return
  $('fillForm').reset()
  $('fillTopic').replaceChildren(new Option('临时专题 · 仅本次','temp'),...data.fills.map(w=>new Option(w.topic||'按当前采集范围',w.key)))
  $('fillTopic').value=data.fills.find(w=>w.topic===$('projectFilter').value)?.key||data.fills[0].key
  $('fillLimit').value=data.settings.limit
  byApi=false
  showGoal()
  $('fill').showModal()
  $('fill').scrollTop=0
}
let fillRequest=0
function clearProviders() {
  fillRequest++
  byApi=false
  $('provider').replaceChildren()
}
$('fill').addEventListener('close',clearProviders)
$('byAgent').onclick=()=>{clearProviders();showGoal()}
$('byApi').onclick=async()=>{
  if (byApi && $('provider').value) return
  const id=++fillRequest
  byApi=true
  showGoal()
  $('nextFill').textContent='正在读取 API 配置…'
  try {
    const response=await fetch('/api/models',{signal:AbortSignal.timeout(6000)})
    if (!response.ok) throw Error()
    const entries=await response.json()
    if (id!==fillRequest) return
    providerOptions($('provider'),entries,'')
    showGoal()
  } catch {if (id===fillRequest) $('nextFill').textContent='请检查本地服务并重新选择 API 连续填充'}
}
$('fillForm').oninput=showGoal
$('fillForm').onsubmit=e=>e.preventDefault()
$('exitFill').onclick=()=>$('fill').close()
$('copyFill').onclick=()=>copyText($('cmdText').textContent,byApi?'终端命令':'目标指令')
$('copyFolder').onclick=()=>copyText('data/library/','项目内相对路径')
$('dismiss').onclick=()=>prefs.close()
$('location').onclick=()=>{ $('settings').click(); $('regions').focus() }
$('items').addEventListener('click',e=>{
  if (e.target.matches('.setup')) $(tab==='周边'?'location':'settings').click()
})
$('reset').onclick=()=>populate(defaults)
$('prefForm').oninput=preview
$('prefForm').noValidate=true
$('prefForm').onsubmit=async e=>{
  e.preventDefault()
  if (page==='models') return editModel('save')
  $('save').disabled=true
  try {
    const settings=draft()
    const res=await fetch('/api/focus',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({settings,revision:editRevision}),signal:AbortSignal.timeout(6000)})
    if (!res.ok) throw Error(res.status===409?'设置已被更新，请刷新页面后重试':'无法保存，请检查本地服务')
    const saved=await res.json()
    const next=await fetch('/api/board')
    if (!next.ok) throw Error('已保存，请刷新看板查看最新进度')
    data=await next.json()
    data.items=data.items.filter(i=>!excluded(i,data.settings))
    editRevision=saved.revision
    etag=next.headers.get('etag')
    if (page==='monitor') populate(data.settings)
    else prefs.close()
    choose(tab)
    notify('已保存设置')
  } catch (error) {
    $('prefError').textContent=error.name==='Error'?error.message:'无法保存，请检查本地服务'
  } finally { $('save').disabled=false }
}
let timeout
function notify(message) {
  const el=$('toast')
  const container=document.querySelector('dialog[open]')||document.body
  container.append(el)
  el.textContent=message
  el.hidden=false
  clearTimeout(timeout)
  timeout=setTimeout(()=>{el.hidden=true},2000)
}
async function copy(i) {
  const body=[i.title,human(i.published)+' 北京时间',...blocks(i).map(([k,v])=>k+'\n'+v),
    ...i.sources.map(s=>s.name+' '+s.url)].join('\n\n')
  try {await navigator.clipboard.writeText(body);notify('已复制全文和来源')}
  catch {notify('剪贴板不可用，请选择正文复制')}
}
const resolveItem=id=>id.startsWith('L')?results[Number(id.slice(1))]:data.items[id]
document.addEventListener('click',e=>{
  const button=e.target.closest('button')
  if (!button) return
  const d=button.dataset
  if ('read' in d) open(resolveItem(d.read))
  if ('copy' in d) copy(resolveItem(d.copy))
})
$('copyAll').onclick=()=>copy(selected)
$('close').onclick=()=>$('article').close()
reader.onclose=()=>{closeStars();if (reader.contains($('toast'))) $('toast').hidden=true}
$('article').onclick=e=>{if(e.target===$('article')) $('article').close()}
document.querySelector('.meta').insertAdjacentHTML('beforeend','<i></i><span id="fresh"></span>')
async function poll() {
  try {
    const response=await fetch('/api/board',{headers:etag?{'If-None-Match':etag}:{},signal:AbortSignal.timeout(8000)})
    if (response.status!==304) {
      if (!response.ok) throw Error()
      const next=await response.json()
      next.items=next.items.filter(i=>!excluded(i,next.settings))
      if (data.revision!==next.revision) filter=next.settings.home
      data=next
      if ($('fill').open) showGoal()
      if (prefs.open && editRevision===data.revision) preview()
      $('settings').disabled=!data.revision
      etag=response.headers.get('etag')
      draw()
    }
    offline=false
  } catch {offline=true;if(!etag)draw()}
  status()
  stats()
  setTimeout(poll,15000)
}
poll()
