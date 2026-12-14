import { defaults, topics, parseWords, matchFocus, matchRegion, validateFocus } from './focus.js'
import { agentTask, plan } from './plan.js'
const $ = id=>document.getElementById(id)
const paths = {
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
const categories = {会议:'重要会议',科技:'科技前沿',经济:'经济动态',周边:'地区动态'}
const tabs = {all:'情报总览',...categories}
const filters = {all:'全部',major:'重大',related:'与我相关'}
let tab = 'all', filter = 'all', limit = 20, data={items:[],settings:defaults}, selected, etag, offline = false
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
  draw()
  window.scrollTo(0,0)
}
$('nav').onclick=e=>{if(e.target.dataset.tab) choose(e.target.dataset.tab)}
$('modes').onclick=e=>{if(e.target.dataset.filter) {filter=e.target.dataset.filter;limit=20;draw()}}
$('search').oninput=()=>{limit=20;list()}
$('allReports').onclick=()=>choose('会议','all')
$('more').onclick=()=>{limit+=20;list()}
document.addEventListener('keydown',e=>{
  if (e.key==='/' && !document.querySelector('dialog[open]') && document.activeElement!==$('search')) {
    e.preventDefault()
    $('search').focus()
  }
})
const source = s=>`<a href="${escape(s.url)}" target="_blank" rel="noopener noreferrer">${escape(s.name)}${icon('external')}</a>`
const tags = i=>`<span class="tag" data-cat="${i.category}">${i.category}</span>${i.major?'<span class="major">重大</span>':''}`
function list() {
  const q=$('search').value.trim().toLowerCase()
  const first=Boolean(data.revision && !data.items.length && !q && tab==='all' && !data.scan)
  $('welcome').hidden=!first
  $('stream').hidden=first
  const shown=data.items.filter(i=>(q||i.category!=='周边'||matchRegion(i,data.settings)) &&
    (tab==='all'||tab===i.category) && (filter==='all'||(filter==='related'?matchFocus(i,data.settings):i.major)) &&
    (!q||[i.title,i.fact,i.comment,...Object.values(i.report||{}),...i.sources.map(s=>s.name)].join(' ').toLowerCase().includes(q)))
  $('items').innerHTML=shown.slice(0,limit).map(i=>{
    const n=data.items.indexOf(i)
    return `<article>
      <div class="row"><div class="info">${tags(i)}<time>${short(i.published)}</time><i></i>${source(i.sources[0])}</div>
      <button class="icon copy" aria-label="复制该条情报" title="复制该条情报" data-copy="${n}">${icon('copy')}</button></div>
      <button class="headline" data-read="${n}">${escape(i.title)}</button>
      <p class="comment"><b>${icon('spark')}AI 点评</b>${escape(i.comment)}</p>
    </article>`
  }).join('') || `<p class="empty">${data.items.length?'没有符合条件的情报。':offline?'无法连接本地服务。':data.scan?.status==='failed'?'采集失败，请检查采集终端。':data.scan?'扫描已完成，暂无符合条件的新情报。':'等待首次采集。'}</p>`
  $('more').hidden=shown.length<=limit
  const {regions,topics,keywords}=data.settings
  if (!offline && !q && !shown.length && !regions.length) {
    if (tab==='周边') $('items').innerHTML='<p class="empty">尚未选择地区。<button class="setup">设置关注地区</button></p>'
    else if (filter==='related' && !topics.length && !keywords.length)
      $('items').innerHTML='<p class="empty">尚未设置关注点。<button class="setup">选择主题、地区或关键词</button></p>'
  }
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
  const week=data.items.filter(i=>i.published>=start && (i.category!=='周边'||matchRegion(i,data.settings)))
  let pos=0, ring='', keys=''
  for (const [k,v] of Object.entries(categories)) {
    const count=week.filter(i=>i.category===k).length
    const size=100*count/(week.length||1)
    ring+=`<circle data-cat="${k}" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="${Math.max(0,size-1)} 100" stroke-dashoffset="-${pos}" />`
    pos+=size
    keys+=`<div class="row"><span data-cat="${k}"></span>${v}<strong>${count}</strong></div>`
  }
  $('stats').innerHTML=`<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50"/>${ring}</svg><strong>${week.length}</strong>条情报</div><div class="keys">${keys}</div>`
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
    ${lastSuccess&&scan.status==='failed'?`<p>上次成功 <span>${date(new Date(lastSuccess))}</span></p>`:''}`:'<p>尚无扫描记录</p>'
  if (!data.items.length && scan) $('health').insertAdjacentHTML('beforeend',
    scan.status==='failed'?'<p>请查看采集终端的错误提示。</p>':'<p>已完成扫描，暂无符合条件的新情报。</p>')
}
function draw() {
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
function open(i) {
  selected=i
  $('kind').textContent=i.report?'会议深读 · AI 分析报告':categories[i.category]
  $('detail').innerHTML=`<div class="info">${tags(i)}<time>${human(i.published)}</time></div>
    <h2 id="headline">${escape(i.title)}</h2>
    ${blocks(i).map(([key,val])=>`<h3>${key}</h3><p>${escape(val)}</p>`).join('')}
    <h3>原文与依据</h3>${i.sources.map(s=>`<div class="ref">${source(s)}<small>${new URL(s.url).hostname}</small></div>`).join('')}`
  $('article').showModal()
  $('article').scrollTop=0
}
const prefs=$('preferences')
let editRevision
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
  for (const b of topicButtons) b.ariaPressed=String(settings.topics.includes(b.textContent))
  $('regions').value=settings.regions.join('、')
  $('words').value=settings.keywords.join('、')
  $('home').value=settings.home
  for (const key of ['scope','hours','limit']) $(key).value=settings[key]
  for (const key of ['online','compact','showAI']) $(key).checked=settings[key]
  preview()
}
function draft() {
  return validateFocus({
    scope:$('scope').value,hours:$('hours').valueAsNumber,limit:$('limit').valueAsNumber,
    regions:parseWords($('regions').value),
    topics:topicButtons.filter(b=>b.ariaPressed==='true').map(b=>b.textContent),
    keywords:parseWords($('words').value),online:$('online').checked,
    home:$('home').value,compact:$('compact').checked,showAI:$('showAI').checked
  })
}
function preview() {
  $('prefError').textContent=''
  try {
    const settings=draft()
    $('planText').textContent=plan(settings)
    const count=data.items.filter(i=>matchFocus(i,settings)).length
    $('hits').textContent=settings.regions.length||settings.topics.length||settings.keywords.length?'当前匹配 '+count+' 条':'未设置关注点'
  } catch (error) {
    $('prefError').textContent=error.message
    $('planText').textContent='请先修正设置'
    $('hits').textContent=''
  }
}
function showPage(monitor) {
  $('personal').hidden=monitor
  $('monitor').hidden=!monitor
  $('monitorTab').ariaPressed=String(monitor)
  $('personalTab').ariaPressed=String(!monitor)
  prefs.scrollTop=0
}
$('personalTab').onclick=()=>showPage(false)
$('monitorTab').onclick=()=>showPage(true)
function openSettings(monitor=false) {
  editRevision=data.revision
  populate(data.settings)
  showPage(monitor)
  prefs.showModal()
  prefs.scrollTop=0
}
$('settings').onclick=$('configure').onclick=()=>openSettings()
$('planLink').onclick=()=>openSettings(true)
$('startApi').onclick=()=>{
  openSettings(true)
  $('apiGuide').open=true
  $('apiGuide').scrollIntoView({block:'center'})
}
$('copyAgent').onclick=$('startAgent').onclick=async()=>{
  try {await navigator.clipboard.writeText(agentTask);notify('已复制可复用的 Agent 指令')}
  catch {window.prompt('请手动复制 Agent 指令',agentTask)}
}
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
  $('save').disabled=true
  try {
    const settings=draft()
    const res=await fetch('/api/focus',{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({settings,revision:editRevision}),signal:AbortSignal.timeout(6000)})
    if (!res.ok) throw Error(res.status===409?'设置已被更新，请刷新页面后重试':'无法保存，请检查本地服务')
    Object.assign(data,await res.json())
    prefs.close()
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
document.addEventListener('click',e=>{
  const button=e.target.closest('button')
  if (!button) return
  const d=button.dataset
  if ('read' in d) open(data.items[d.read])
  if ('copy' in d) copy(data.items[d.copy])
})
$('copyAll').onclick=()=>copy(selected)
$('close').onclick=()=>$('article').close()
$('article').onclick=e=>{if(e.target===$('article')) $('article').close()}
document.querySelector('.meta').insertAdjacentHTML('beforeend','<i></i><span id="fresh"></span>')
async function poll() {
  try {
    const response=await fetch('/api/board',{headers:etag?{'If-None-Match':etag}:{},signal:AbortSignal.timeout(8000)})
    if (response.status!==304) {
      if (!response.ok) throw Error()
      const next=await response.json()
      if (data.revision!==next.revision) filter=next.settings.home
      data=next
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
