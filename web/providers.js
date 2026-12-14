// 页面和命令行共用同一份路由表。这里没有凭据，也不读取用户配置。
export const formats = {
  responses:['OpenAI Responses','responses','bearer','web_search'],
  chat:['OpenAI Chat Completions','chat/completions','bearer','web_search_options'],
  messages:['Anthropic Messages','messages','x-api-key','web_search_20250305'],
  gemini:['Gemini generateContent','models/{model}:generateContent','x-goog-api-key','google_search'],
  interactions:['Gemini Interactions','interactions','x-goog-api-key','google_search'],
  deepseek:['DeepSeek Responses','responses','bearer','按模型选择搜索工具'],
  zhipu:['智谱 Chat Completions','chat/completions','bearer','web_search'],
  router:['OpenRouter Chat','chat/completions','bearer','openrouter:web_search'],
  native:['Chat · 上游自带检索','chat/completions','bearer','由中转站提供联网引用']
}

function preset(name,format,base,hint='') {
  return {name,format,base,auth:formats[format][2],hint}
}
export const presets = {
  openai:preset('OpenAI','responses','https://api.openai.com/v1'),
  deepseek:preset('DeepSeek','deepseek','https://api.deepseek.com','deepseek-flash 或 deepseek-v4-pro'),
  anthropic:preset('Anthropic · Claude','messages','https://api.anthropic.com/v1'),
  gemini:preset('Google · Gemini','interactions','https://generativelanguage.googleapis.com/v1beta'),
  xai:preset('xAI · Grok','responses','https://api.x.ai/v1'),
  qwen:preset('阿里云百炼 · 通义千问','responses','https://dashscope.aliyuncs.com/compatible-mode/v1','北京通用地址，专属域名请用自定义 Responses'),
  doubao:preset('火山方舟 · 豆包','responses','https://ark.cn-beijing.volces.com/api/v3','支持联网的模型 ID 或推理接入点 ID'),
  zhipu:preset('智谱 · GLM','zhipu','https://open.bigmodel.cn/api/paas/v4'),
  perplexity:preset('Perplexity · Agent','responses','https://api.perplexity.ai/v1','例如 perplexity/sonar'),
  openrouter:preset('OpenRouter','router','https://openrouter.ai/api/v1','供应商/模型 ID')
}

export const isRelay=id=>typeof id==='string' && /^relay-[a-f0-9]{12}$/.test(id)
export const isProvider=id=>typeof id==='string' && (Object.hasOwn(presets,id)||isRelay(id))
export const validModel=id=>typeof id==='string' && /^[a-z0-9][a-z0-9._:/@+-]{0,159}$/i.test(id)
  && !/^(sk-|xai-[a-z0-9_-]{24,}|AIza|github_pat-|ghp_)/i.test(id)

export function relayConfig({name,base,format,auth,full}) {
  if (typeof name!=='string' || !/^[\p{L}\p{N} ._·()（）/-]{1,36}$/u.test(name) || !name.trim() ||
    typeof format!=='string' || !Object.hasOwn(formats,format) || typeof full!=='boolean' ||
    !['bearer','x-api-key','x-goog-api-key','api-key'].includes(auth))
    throw Error('请检查中转名称、协议和认证方式')
  if (typeof base!=='string' || base.length>512 ||
    !/^https?:\/\/[\w.:[\]-]+(?:\/[\w./:~-]*)?$/i.test(base) || /\/(?:\.{1,2})(?:\/|$)/.test(base) ||
    /(?:sk-|xai-|AIza|ghp_|github_pat-)[\w-]{10,}/i.test(name+' '+base))
    throw Error('地址不能含账户、密钥、参数或片段')
  let url
  try { url=new URL(base) } catch { throw Error('请填写有效的中转地址') }
  if (url.protocol!=='https:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname))
    throw Error('远程中转必须使用 HTTPS，HTTP 仅限本机')
  if (full && url.pathname==='/') throw Error('完整接口地址需要包含路径')
  return {name:name.trim(),base:full?url.href:url.href.replace(/\/+$/,''),format,auth,full}
}

export function endpoint({base,format,full},model) {
  if (full) return base
  const suffix=formats[format][1]
  if (format==='gemini' && model && !/^[a-z0-9][\w.-]*$/i.test(model)) throw Error('Gemini 模型请填写不带 models/ 的 ID')
  if (base.endsWith('/'+suffix) || (format==='gemini' && base.endsWith(':generateContent'))) return base
  // 自定义根域名使用常用版本路径，已有路径（包括 /v1、/api/v3 等）原样保留。
  const version=new URL(base).pathname==='/' && format!=='deepseek' ?
    (['gemini','interactions'].includes(format)?'/v1beta':'/v1'):''
  return base+version+'/'+suffix.replace('{model}',model||'{model}')
}
