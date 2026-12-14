import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync,mkdtempSync,readFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { connect } from '../store.mjs'
import { board } from '../server.mjs'
import { credentials,saveModel } from '../models.mjs'
import { request,parseSearch } from '../ingest.mjs'
import { presets,formats,relayConfig,endpoint } from '../web/providers.js'
import { defaults,validateFocus } from '../web/focus.js'
import { agentTask,fillCommand,temporaryTopic } from '../web/plan.js'
import { spawnSync } from 'node:child_process'
import { cpSync } from 'node:fs'

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'zhichao-models-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}

const relay={name:'测试网关',format:'responses',base:'https://relay.example.org/v1/',auth:'bearer',full:false}
const id='relay-123456789abc'
test('中转独立保存，改地址、认证或协议不得复用密钥，不继承环境密钥',t=>{
  const root=fixture(t)
  const first={provider:id,model:'test',key:'relay-secret-value',revision:null,relay}
  const saved=saveModel(first,root)
  const revision=saved[id].revision
  assert.doesNotMatch(JSON.stringify(saved),/relay-secret-value|secret/)
  const route=credentials(id,root)
  assert.equal(route.key,first.key)
  assert.equal(route.relay.base,'https://relay.example.org/v1')
  for (const patch of [{base:'https://other.example.org'},{auth:'api-key'},{format:'messages'},{full:true}])
    assert.throws(()=>saveModel({...first,key:'',revision,relay:{...relay,...patch}},root))
  assert.throws(()=>saveModel({...first,provider:'openai'},root))
  const other='relay-abcdef123456'
  assert.throws(()=>credentials(other,root,{OPENAI_API_KEY:first.key}))
  saveModel({...first,provider:other,key:'second-secret',relay:{...relay,name:'备用'}},root)
  const next=saveModel({...first,key:'',revision,model:'test2'},root)
  assert.equal(credentials(other,root).key,'second-secret')
  assert.equal(credentials(id,root).key,first.key)
  saveModel({provider:id,remove:true,revision:next[id].revision},root)
  assert.throws(()=>credentials(id,root))
  assert.equal(credentials(other,root).key,'second-secret')
})

test('中转校验、认证头、路径拼接与根域名版本规则',()=>{
  for (const base of ['http://remote.example.org','https://a:b@test.org','https://test.org/?key=abc','https://test.org/#key','file:///a','https://test.org/sk-123456789abcd','http://localhost.evil.com','https://test.org/../v1'])
    assert.throws(()=>relayConfig({...relay,base}))
  for (const [base,full,expected] of [
    ['http://127.0.0.1:15721',false,'http://127.0.0.1:15721/v1/responses'],
    ['https://test.org/api/v3/',false,'https://test.org/api/v3/responses'],
    ['https://test.org/v1/responses',false,'https://test.org/v1/responses'],
    ['https://test.org/gateway/v2',true,'https://test.org/gateway/v2']
  ]) assert.equal(endpoint(relayConfig({...relay,base,full}),'test'),expected)
  for (const format of Object.keys(formats)) {
    const [url,options]=request(id,'test','demo-credential',defaults,null,{...relay,format,auth:'api-key'})
    assert.equal(options.headers['api-key'],'demo-credential')
    assert.ok(!options.headers.Authorization)
    assert.equal(options.redirect,'error')
    assert.doesNotMatch(url+options.body,/demo-credential/)
  }
})

test('各预设生成联网请求并解析结构化来源，拒收只在正文中出现的链接',()=>{
  const url='https://www.news.cn/example',text=JSON.stringify({items:[]})
  const part={type:'output_text',text}
  const msg={type:'message',content:[part]}
  const chat={choices:[{finish_reason:'stop',message:{content:text}}]}
  const fixtures={
    openai:{output:[{type:'web_search_call',action:{sources:[{url}]}},msg]},
    anthropic:{stop_reason:'end_turn',content:[{type:'text',text,citations:[{url}]}]},
    xai:{citations:[url],output:[msg]},
    deepseek:{output:[{type:'web_search_call',action:{sources:[{url}]}},msg]},
    gemini:{steps:[{type:'model_output',content:[{type:'text',text,annotations:[{url}]}]}]},
    qwen:{output:[{type:'web_search_call',action:{sources:[{url}]}},msg]},
    doubao:{output:[{...msg,content:[{...part,annotations:[{url}]}]}]},
    zhipu:{...chat,web_search:[{link:url}]},
    perplexity:{output:[{type:'search_results',results:[{url}]},msg]},
    openrouter:{choices:[{finish_reason:'stop',message:{content:text,annotations:[{url_citation:{url}}]}}]}
  }
  for (const p of Object.keys(presets)) {
    const [address,opts]=request(p,'test','sample-key',defaults)
    assert.match(address,/^https:\/\//)
    assert.match(opts.body,/web_search|google_search/)
    assert.ok(!opts.body.includes('sample-key'))
    assert.ok(parseSearch(p,fixtures[p]).evidence.has(url))
  }
  for (const [model,tool] of [['deepseek-flash','deepseek_web_search'],['deepseek-v4-pro','web_search']]) {
    const [url,opts]=request('deepseek',model,'example',defaults)
    assert.equal(url,'https://api.deepseek.com/responses')
    assert.equal(JSON.parse(opts.body).tools[0].type,tool)
  }
  assert.ok(parseSearch(id,{candidates:[{finishReason:'STOP',content:{parts:[{text}]},groundingMetadata:{groundingChunks:[{web:{uri:url}}]}}]},[],{format:'gemini'}).evidence.has(url))
  assert.throws(()=>parseSearch(id,{choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[],url})}}]},[],{format:'native'}),/来源/)
})

test('Agent 任务、检索要求与进度不读取模型配置，不输出环境密钥',t=>{
  const root=fixture(t)
  for (const file of ['ingest.mjs','models.mjs','store.mjs','focus.mjs','library.mjs','web'])
    cpSync(new URL('../'+file,import.meta.url),join(root,file),{recursive:true})
  const key='sk-'+'sample'.repeat(4)
  const env={...process.env,LOCALAPPDATA:root,HOME:root,OPENAI_API_KEY:key}
  assert.throws(()=>validateFocus({...defaults,lens:key}),/密钥/)
  assert.throws(()=>temporaryTopic(key),/密钥/)
  for (const text of [agentTask,fillCommand({scope:'abc',rounds:1,limit:3,days:7})])
    assert.doesNotMatch(text,/\.env|api\.json|API_KEY/)
  for (const command of ['brief','task','fill','fill-task','status']) {
    const result=spawnSync(process.execPath,['ingest.mjs',command],{env,cwd:root,encoding:'utf8'})
    assert.equal(result.status,0)
    assert.ok(!(result.stdout+result.stderr).includes(key))
  }
})

test('三家模型独立保存，读取时优先使用当前供应商配置，移除后回退到环境变量',t=>{
  const root=fixture(t)
  const env={BOARD_MODEL:'fallback',OPENAI_API_KEY:'fallback-only'}
  for (const provider of ['openai','anthropic','xai']) {
    const model=provider+'-demo',key='test-only-'+provider
    saveModel({provider,model,key,revision:null},root)
    if (process.platform==='win32') assert.ok(!readFileSync(join(root,'api.json'),'utf8').includes(key))
    assert.deepEqual(credentials(provider,root,env),{model,key})
    const [,opts]=request(provider,model,key,defaults)
    assert.ok(Object.values(opts.headers).some(s=>s.includes(key)))
    assert.ok(!opts.body.includes(key))
  }
  const config=saveModel({provider:'openai',key:'not-used',model:'test',revision:null},root)
  assert.equal(config,null)
  assert.equal(credentials('openai',root,env).key,'test-only-openai')
  assert.ok(!existsSync(join(root,'focus.json')))
})

test('API 配置限同源写入，不回传密钥，支持保留、轮换和移除',async t=>{
  const root=fixture(t)
  const db=connect(':memory:')
  const server=board(db,join(root,'focus.json'))
  t.after(()=>{server.close();db.close()})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const base='http://127.0.0.1:'+server.address().port
  const endpoint=base+'/api/models'
  const put=(value,origin=base)=>fetch(endpoint,{method:'PUT',body:JSON.stringify(value),headers:{origin,'content-type':'application/json'}})
  const entry={provider:'openai',model:'demo',key:'test-only-value',revision:null}
  assert.deepEqual(await (await fetch(endpoint)).json(),{})
  assert.equal((await put(entry,'https://example.org')).status,403)
  for (const patch of [{provider:'__proto__'},{key:'x\ny'},{model:''},{key:''},{model:entry.key},{model:'xai-'+'a'.repeat(48)}])
    assert.equal((await put({...entry,...patch})).status,400)
  assert.ok(!existsSync(join(root,'api.json')))
  const res=await put(entry)
  assert.equal(res.status,200)
  const first=await res.json()
  assert.deepEqual(Object.keys(first.openai).sort(),['model','revision'])
  assert.equal((await put(entry)).status,409)
  for (const url of [endpoint,base+'/api/board',base+'/data/api.json']) {
    const response=await fetch(url)
    assert.ok(!(await response.text()).includes(entry.key))
    if (url.endsWith('api.json')) assert.equal(response.status,404)
  }
  const updated=await (await put({...entry,revision:first.openai.revision,model:'changed',key:''})).json()
  assert.deepEqual(credentials('openai',root,{}),{model:'changed',key:entry.key})
  const rotated=await (await put({...entry,revision:updated.openai.revision,key:'replacement'})).json()
  assert.equal(credentials('openai',root,{}).key,'replacement')
  assert.equal((await put({provider:'openai',revision:rotated.openai.revision,remove:true})).status,200)
  assert.ok(!existsSync(join(root,'api.json')))
  assert.deepEqual(credentials('openai',root,{BOARD_MODEL:'shell',OPENAI_API_KEY:'fallback'}),{model:'shell',key:'fallback'})
})
