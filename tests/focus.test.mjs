import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync,mkdtempSync,readFileSync,rmSync,rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect } from '../store.mjs'
import { board } from '../server.mjs'
import { readFocus,saveFocus } from '../focus.mjs'
import { prompt,request,checkBatch } from '../ingest.mjs'
import { agentTask,plan,searchPlan } from '../web/plan.js'
import { defaults,matchFocus,parseWords,validateFocus } from '../web/focus.js'

test('未选关注点时不继承历史相关性，选中后按主题或关键词匹配',()=>{
  const item={title:'广州地铁',fact:'',comment:'',related:true,sources:[]}
  const focus={...defaults,topics:['人工智能'],keywords:parseWords(' 芯片，芯片、GPU\n')}
  assert.deepEqual(focus.keywords,['芯片','GPU'])
  assert.ok(!matchFocus(item,defaults))
  assert.ok(!matchFocus(item,focus))
  assert.ok(matchFocus({...item,related:false,report:{机遇:'gpu'}},focus))
  assert.ok(matchFocus({...item,title:'大模型'},focus))
  assert.throws(()=>validateFocus({...defaults,topics:['不存在']}))
  assert.throws(()=>validateFocus({...defaults,keywords:['甲'.repeat(31)]}))
})
test('仅订阅明确指定的地区，默认提示与推荐主题不指定地区',()=>{
  const item={title:'厦门地铁调整',category:'周边',fact:'公交接驳',comment:'',sources:[]}
  const other={...defaults,topics:['交通出行'],regions:['成都']}
  assert.ok(!matchFocus(item,other))
  assert.ok(!matchFocus(item,defaults))
  const own={...other,regions:['厦门','成都']}
  assert.equal(matchFocus(item,own),'厦门')
  assert.ok(matchFocus({...item,category:'会议',title:'成都会议'},own))
  assert.match(prompt(defaults),/未选择地区/)
  assert.doesNotMatch(prompt(defaults),/广州|广东|大湾区/)
  for (const provider of ['openai','anthropic','xai']) {
    const body=request(provider,'test','test',own)[1].body
    assert.match(body,/厦门/)
    assert.match(body,/成都/)
    assert.doesNotMatch(body,/广州|广东|大湾区/)
  }
  assert.throws(()=>validateFocus({...own,regions:['街道123号']}))
})
test('主题始终传入，关键词仅在主动开启后传给 Agent 和三家 API',()=>{
  const focus={...defaults,topics:['芯片与算力'],keywords:['本机模拟关键词']}
  for(const online of [true,false]){
    const input={...focus,online}
    const prompts=[prompt(input),...['openai','anthropic','xai'].map(p=>request(p,'test','test',input)[1].body)]
    for(const text of prompts) {
      assert.ok(text.includes('芯片与算力'))
      assert.equal(text.includes('本机模拟关键词'),online)
      assert.ok(text.includes('政治局'))
    }
  }
})
test('同一条 Agent 指令只引用本轮计划，API 复用网页预览的检索范围',t=>{
  const folder=mkdtempSync(join(tmpdir(),'zhichao-config-'))
  const path=join(folder,'focus.json')
  t.after(()=>{rmSync(path,{force:true});rmdirSync(folder)})
  const initial=readFocus(path)
  const input={...defaults,topics:['机器人'],scope:'focused',hours:12,limit:2,keywords:['仅供本地过滤']}
  saveFocus(input,initial.revision,path)
  const saved=readFocus(path)
  assert.match(agentTask,/node ingest.mjs brief/)
  assert.match(agentTask,/import - --auto/)
  assert.doesNotMatch(agentTask,/机器人|广州|24小时|[A-Z]:\\|科技|经济|政治局/)
  const preview=plan(saved.settings)
  assert.match(preview,/12 小时.*2 条/)
  assert.match(preview,/机器人/)
  assert.doesNotMatch(preview,/仅供本地过滤|政治局|宏观经济/)
  assert.ok(prompt(saved.settings).includes(preview))
  for (const p of ['openai','anthropic','xai']) {
    const body=JSON.parse(request(p,'test','test',saved.settings)[1].body)
    assert.ok((body.input??body.messages[0].content).includes(preview))
  }
  saveFocus(defaults,saved.revision,path)
  assert.doesNotMatch(prompt(readFocus(path).settings),/机器人/)
  assert.ok(!existsSync(path))
})
test('扩大默认覆盖并保留自选上限和仅关注范围',()=>{
  assert.equal(defaults.limit,15)
  assert.match(plan(defaults),/分开检索[\s\S]*去重后不足 15 条/)
  const focused=plan({...defaults,scope:'focused',topics:['就业招聘'],limit:4})
  assert.match(focused,/去重后不足 4 条/)
  assert.doesNotMatch(focused,/全球科技|会议、全球/)
})
test('检索强度跟随名称、范围和联网授权，不串项也不保存默认值',t=>{
  const folder=mkdtempSync(join(tmpdir(),'zc-coverage-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  const path=join(folder,'focus.json')
  const {rows,total,extra}=searchPlan(defaults)
  assert.deepEqual([rows.length,total,extra],[6,18,6])
  const off=rows.map(r=>[r.key,0])
  assert.throws(()=>validateFocus({...defaults,levels:off}))
  assert.throws(()=>validateFocus({...defaults,levels:[['领域/会议与政策',4]]}))
  const input={...defaults,regions:['厦门','成都'],projects:[{name:'电池',terms:['储能']}],
    keywords:['本地词'],levels:[['关键词/本地词',3],['地区/成都',1],['专题/电池',3],['领域/会议与政策',0]]}
  const saved=saveFocus(input,readFocus(path).revision,path)
  assert.doesNotMatch(plan(saved.settings),/政治局|本地词/)
  assert.equal(saved.settings.levels.length,3)
  const focus=validateFocus({...saved.settings,scope:'focused',regions:['成都','厦门']})
  assert.deepEqual(searchPlan(focus).rows.map(r=>[r.name,r.target]),[['电池',4],['厦门',2],['成都',1]])
  assert.doesNotMatch(plan({...focus,scope:'full'}),/政治局/)
  assert.match(plan({...focus,online:true}),/关键词\/本地词/)
  assert.throws(()=>checkBatch({items:[{title:'无关内容',fact:'',sources:[]}]},{...input,levels:off}))
  assert.ok(saveFocus({...defaults,levels:rows.map(r=>[r.key,2])},saved.revision,path))
  assert.equal(existsSync(path),false)
})
test('常规采集按检索计划设置搜索预算，历史填充不增加预算',()=>{
  const body=(config,window)=>JSON.parse(request('anthropic','test','test',config,window)[1].body)
  assert.equal(body(defaults).tools[0].max_uses,24)
  const custom={...defaults,scope:'focused',topics:['就业招聘']}
  assert.equal(body(custom).tools[0].max_uses,3)
  assert.equal(body(custom,{start:'2025-01-01',end:'2025-01-07'}).tools[0].max_uses,8)
})
test('仅关注模式拒绝空关注、超量、未订阅地区及仅本机关键词',()=>{
  const config={...defaults,scope:'focused',keywords:['私有词'],limit:1}
  assert.throws(()=>validateFocus(config))
  assert.throws(()=>validateFocus({...defaults,hours:0}))
  assert.throws(()=>validateFocus({...defaults,limit:31}))
  const focus=validateFocus({...config,topics:['机器人']})
  const item={title:'机器人',fact:'',comment:'',sources:[]}
  checkBatch({items:[item]},focus)
  checkBatch({items:[]},focus)
  assert.throws(()=>checkBatch({items:[item,item]},focus))
  assert.throws(()=>checkBatch({items:[{...item,title:'私有词'}]},focus))
  assert.throws(()=>checkBatch({items:[{...item,category:'周边'}]},focus))
})
test('只接受同源设置，保存后刷新 ETag，过期或无效写入保留已有设置',async t=>{
  const folder=mkdtempSync(join(tmpdir(),'zhichao-test-'))
  const path=join(folder,'focus.json')
  const db=connect(':memory:')
  const server=board(db,path)
  t.after(()=>{server.close();db.close();rmSync(path,{force:true});rmdirSync(folder)})
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const base='http://127.0.0.1:'+server.address().port
  const res=await fetch(base+'/api/board')
  const {revision}=await res.json()
  const put=(settings,origin=base,rev=revision)=>fetch(base+'/api/focus',{method:'PUT',headers:{origin,'content-type':'application/json'},body:JSON.stringify({settings,revision:rev})})
  const changed={...defaults,home:'related',regions:['厦门'],topics:['交通出行'],compact:true}
  assert.ok(!existsSync(path))
  assert.equal((await put(defaults)).status,200)
  assert.ok(!existsSync(path))
  assert.equal((await put(changed,'https://example.org')).status,403)
  assert.equal((await put(changed)).status,200)
  assert.deepEqual(JSON.parse(readFileSync(path,'utf8')),{home:'related',regions:['厦门'],topics:['交通出行'],compact:true})
  assert.equal((await put(defaults)).status,409)
  const next=await fetch(base+'/api/board',{headers:{'If-None-Match':res.headers.get('etag')}})
  assert.equal(next.status,200)
  const after=await next.json()
  assert.deepEqual(after.settings,changed)
  assert.equal((await put({...changed,home:'invalid'},base,after.revision)).status,400)
  assert.deepEqual(readFocus(path).settings,changed)
  assert.equal((await put(defaults,base,after.revision)).status,200)
  assert.deepEqual(readFocus(path).settings,defaults)
  assert.ok(!existsSync(path))
})
