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
  scope:'full',hours:24,limit:6}

export function parseWords(input) {
  return [...new Set(input.normalize('NFKC').split(/[,，、;；\n]/).map(s=>s.trim()).filter(Boolean))]
}

export function validateFocus(value) {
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
  if (scope==='focused' && !regions.length && !chosen.length && !(online && keywords.length))
    throw Error('仅关注模式需要至少一个主题、地区或已开启联网的关键词')
  return {regions:[...new Set(regions)],topics:[...new Set(chosen)],keywords:[...new Set(keywords)],online:online&&keywords.length>0,home,compact,showAI,scope,hours,limit}
}

export function matchRegion(item,focus) {
  const text=[item.title,item.fact,...item.sources.map(s=>s.name)].join(' ').normalize('NFKC').toLowerCase()
  return focus.regions.find(region=>text.includes(region.toLowerCase())) || ''
}

export function matchFocus(item,focus) {
  const region=matchRegion(item,focus)
  if (item.category==='周边' || region) return region
  if (!focus.topics.length && !focus.keywords.length) return ''
  const text=[item.title,item.fact,item.comment,...Object.values(item.report||{}),...item.sources.map(s=>s.name)].join(' ').normalize('NFKC').toLowerCase()
  const hit=word=>text.includes(word.toLowerCase())
  return focus.keywords.find(hit) || focus.topics.find(t=>t==='重大会议'?item.category==='会议':topics[t].some(hit)) || ''
}
