export const topics = {
  '重大会议':['会议'],
  '人工智能':['人工智能','AI','大模型','GPT','智能体'],
  '芯片与算力':['芯片','半导体','算力','GPU','量子'],
  '机器人':['机器人','具身智能','自动驾驶'],
  '宏观经济':['宏观','物价','CPI','GDP','利率','货币政策','财政政策','内需'],
  '就业招聘':['就业','招聘','岗位','薪资','社保','求职'],
  '创业经营':['创业','小微企业','中小企业','个体户','商户','经营'],
  '外贸跨境':['外贸','跨境','出口','进口','关税','海关','出入境'],
  '交通出行':['地铁','公交','通勤','交通','车牌','铁路'],
  '住房民生':['住房','租房','房价','公积金','医保','养老','教育'],
  '公共安全':['预警','诈骗','台风','暴雨','公共安全','应急'],
  '产业政策':['产业政策','产业规划','产业扶持','产业升级','产业转型']
}
export const defaults = {regions:[],topics:[],keywords:[],online:false,home:'all',compact:false,showAI:true,
  scope:'full',hours:24,limit:15,levels:[],projects:[],lens:'',exclude:[],sites:[],sitesOnly:false}

export const fields = {
  '会议与政策':'新华社通稿、共产党员网、中央和部委官网，核对党代会、中央全会、政治局会议和重要工作会议',
  'AI 与产品':'模型厂商公告、开发者更新日志、产品版本与价格变更',
  '芯片与硬件':'半导体与算力、具身智能与 robotics、终端与通信设备',
  '科研进展':'高校与研究所成果、国际科研机构、期刊原始论文与验证数据',
  '宏观与金融':'统计发布、央行与金融监管、财政税收政策',
  '产业与外贸':'产业与市场监管、海关与贸易协定、企业与交易所公告'
}

// 按名称而非列表位置保存强度，增删或调整关注点顺序不会串用配置。
export function searchRows(settings) {
  const {scope,topics,regions,projects,keywords,online,sites,sitesOnly,levels=[]}=settings
  const saved=new Map(levels)
  const rows=[]
  function add(type,name,hint='') {
    const key=type+'/'+name
    const base=type==='领域'
    const level=saved.get(key)??2
    const target=(base?[0,1,3,5]:[0,1,2,4])[level]
    rows.push({type,name,key,hint,base,level,target})
  }
  if (scope==='full') for (const [name,hint] of Object.entries(fields)) add('领域',name,hint)
  for (const t of topics) add('主题',t,t==='重大会议'?fields['会议与政策']:'')
  for (const p of projects) add('专题',p.name,p.terms.join('、'))
  for (const r of regions) add('地区',r)
  if (online) for (const k of keywords) add('关键词',k)
  if (sitesOnly && scope==='focused' && !rows.length) for (const site of sites) add('网站',site)
  return rows
}

export function parseWords(input) {
  return [...new Set(input.normalize('NFKC').split(/[,，、;；\n]/).map(s=>s.trim()).filter(Boolean))]
}

export function siteName(raw) {
  if (typeof raw!=='string' || /[?#@\s\\]/u.test(raw)) throw Error('来源请填写公开网站域名')
  const name=raw.toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'')
  if (name.length>253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name) ||
    /\.(?:localhost|local|internal|test|invalid|example|onion)$/.test(name) ||
    /^(?:gov|com|org|edu|net|co|ac)\.[a-z]{2}$/.test(name))
    throw Error('请填写完整的公开机构域名，不含路径、端口或通配符')
  return name
}

export function checkPublicText(text) {
  if (/(?:sk-|xai-)[a-z0-9_-]{12,}|(?:api[_ -]?key\s*[:=]\s*|bearer\s+)[^\s]{8,}/i.test(text))
    throw Error('内容疑似包含密钥，请移除后再使用。密钥仅在「模型与 API」填写。')
}

export function validateFocus(value) {
  checkPublicText(JSON.stringify(value).normalize('NFKC'))
  const {scope,hours,limit}={...defaults,...value}
  if (!['full','focused'].includes(scope) || !Number.isInteger(hours) || hours<1 || hours>168 ||
    !Number.isInteger(limit) || limit<1 || limit>30) throw Error('回看范围为 1–168 小时，每轮上限为 1–30 条')
  const {regions=[],topics:chosen,keywords,online,home,compact,showAI} = value
  if (!Array.isArray(regions) || regions.length>5 ||
    !regions.every(r=>typeof r==='string' && r.trim()===r && /^\p{L}[\p{L}\p{M} ·-]{0,23}$/u.test(r)))
    throw Error('最多 5 个地区，每个名称限 24 字，请填写公开地名')
  if (!Array.isArray(chosen) || !chosen.every(t=>typeof t==='string' && Object.hasOwn(topics,t)) ||
    !['all','major','related'].includes(home) || ![online,compact,showAI].every(b=>typeof b==='boolean'))
    throw Error('设置选项无效')
  if (!Array.isArray(keywords) || keywords.length>20 ||
    !keywords.every(w=>typeof w==='string' && w.trim()===w && w.length>0 && w.length<=30 && !/[\p{C},，、;；]/u.test(w)))
    throw Error('最多 20 个关键词，每个不超过 30 个字符')
  if (online && keywords.some(w=>!/^[-\p{L}\p{N} .+#&]+$/u.test(w)))
    throw Error('联网关键词仅支持文字、数字、空格和 . + # & -')
  const {projects,lens,exclude,sites,sitesOnly}={...defaults,...value}
  const valid=(s,n)=>typeof s==='string' && s.trim()===s && s.length>0 && s.length<=n && !/[\p{C},，、;；]/u.test(s)
  if (!Array.isArray(projects) || projects.length>12 || !projects.every(p=>valid(p?.name,30) &&
    Array.isArray(p.terms) && p.terms.length<=12 && p.terms.every(s=>valid(s,40))) ||
    new Set(projects.map(p=>p.name.toLowerCase())).size!==projects.length)
    throw Error('专题名需唯一，限 30 字。最多 12 个专题，每个最多 12 个检索词，每词限 40 字')
  if (typeof lens!=='string' || lens.length>240 || /[\p{C}]/u.test(lens.replace(/\n/g,'')))
    throw Error('点评视角限 240 字')
  if (!Array.isArray(exclude) || exclude.length>20 || !exclude.every(s=>valid(s,30)))
    throw Error('排除词最多 20 个，每词限 30 字')
  if (!Array.isArray(sites) || sites.length>15 || typeof sitesOnly!=='boolean' || (sitesOnly && !sites.length))
    throw Error('最多 15 个来源，限定主来源时至少填写一个域名')
  if (scope==='focused' && !regions.length && !chosen.length && !(online && keywords.length) && !projects.length && !sitesOnly)
    throw Error('仅关注模式需要主题、专题、地区、联网关键词或限定主来源')
  const settings={regions:[...new Set(regions)],topics:[...new Set(chosen)],keywords:[...new Set(keywords)],online:online&&keywords.length>0,home,compact,showAI,scope,hours,limit,
    projects:projects.map(p=>({name:p.name,terms:[...new Set(p.terms)]})),lens:lens.trim(),exclude:[...new Set(exclude)],
    sites:[...new Set(sites.map(siteName))],sitesOnly}
  const levels=value.levels??[]
  if (!Array.isArray(levels) || levels.length>80 || !levels.every(pair=>Array.isArray(pair) && pair.length===2 &&
    typeof pair[0]==='string' && [0,1,2,3].includes(pair[1]) && (pair[1]!==0 || pair[0].startsWith('领域/'))))
    throw Error('检索强度无效')
  const rows=searchRows({...settings,levels})
  if (!rows.some(r=>r.target)) throw Error('请至少开启一个领域或添加联网关注点')
  if (scope==='focused') rows.push(...searchRows({...settings,scope:'full',levels}).filter(r=>r.base))
  settings.levels=rows.filter(r=>r.level!==2).map(r=>[r.key,r.level])
  return settings
}

export function searchable(item) {
  return [item.title,item.fact,item.comment,...Object.values(item.report||{}),...item.sources.flatMap(s=>[s.name,s.url])]
    .join(' ').normalize('NFKC').toLowerCase()
}
export function inProject(item,p) {
  const text=searchable(item)
  return [p.name,...p.terms].some(w=>text.includes(w.normalize('NFKC').toLowerCase()))
}
export function excluded(item,settings) {
  if (!settings.exclude.length) return false
  const text=searchable(item)
  return settings.exclude.some(w=>text.includes(w.normalize('NFKC').toLowerCase()))
}
export function fromSite(item,sites) {
  const host=new URL(item.sources[0].url).hostname
  return sites.some(d=>host===d || host.endsWith('.'+d))
}

export function matchRegion(item,focus) {
  const text=[item.title,item.fact,...item.sources.map(s=>s.name)].join(' ').normalize('NFKC').toLowerCase()
  return focus.regions.find(region=>text.includes(region.toLowerCase())) || ''
}

export const columns = {会议:'重要会议',科技:'科技前沿',经济:'经济动态',周边:'地区动态'}

// 旧记录没有多栏目标注，仅读标题和事实，避免 AI 点评或来源网址引入无关标签。
export function itemColumns(item,focus) {
  const region=matchRegion(item,focus)
  const tags=new Set([item.category,...(item.categories||[])])
  if (!item.categories) {
    const text=[item.title,item.fact].join(' ').normalize('NFKC')
    if (/科技|人工智能|大模型|智能体|芯片|半导体|算力|量子|机器人|自动驾驶|光钟|数字化|集成电路|\b(?:AI|GPU|GPT|API)\b/i.test(text)) tags.add('科技')
    if (/经济|财政|货币政策|利率|税率|消费税|投资|外贸|进出口|关税|贸易|就业|融资|物价|内需|零售|产业政策|\b(?:GDP|CPI|PPI)\b/i.test(text)) tags.add('经济')
    if (region) tags.add('周边')
  }
  if (!region && item.category!=='周边') tags.delete('周边')
  return [...tags]
}

export function inColumn(item,focus,tab) {
  if (item.category==='周边' && !matchRegion(item,focus)) return false
  return !tab || tab==='all' || itemColumns(item,focus).includes(tab)
}

export function matchFocus(item,focus) {
  const region=matchRegion(item,focus)
  if (item.category==='周边' || region) return region
  const project=focus.projects.find(p=>inProject(item,p))
  if (project) return project.name
  if (focus.sitesOnly && !focus.projects.length && !focus.topics.length && !focus.keywords.length &&
    !focus.regions.length && fromSite(item,focus.sites)) return '指定来源'
  if (!focus.topics.length && !focus.keywords.length) return ''
  const text=[item.title,item.fact,item.comment,...Object.values(item.report||{}),...item.sources.map(s=>s.name)].join(' ').normalize('NFKC').toLowerCase()
  const hit=word=>text.includes(word.toLowerCase())
  return focus.keywords.find(hit) || focus.topics.find(t=>t==='重大会议'?item.category==='会议':topics[t].some(hit)) || ''
}
