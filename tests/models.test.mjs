import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync,mkdtempSync,readFileSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { connect } from '../store.mjs'
import { board } from '../server.mjs'
import { credentials,saveModel } from '../models.mjs'
import { request } from '../ingest.mjs'
import { defaults,validateFocus } from '../web/focus.js'
import { agentTask,fillCommand,temporaryTopic } from '../web/plan.js'
import { spawnSync } from 'node:child_process'
import { cpSync } from 'node:fs'

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'zhichao-models-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}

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
