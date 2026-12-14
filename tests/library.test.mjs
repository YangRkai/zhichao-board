import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync,readFileSync,readdirSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { connect,ingest,snapshot } from '../store.mjs'
import { fillApi,fillOptions,saveBatch,prompt,parseSearch,coverageStats } from '../ingest.mjs'
import { fillPlan,fillWindows,exportLibrary,searchLibrary } from '../library.mjs'
import { defaults,validateFocus } from '../web/focus.js'
import { fillCommand } from '../web/plan.js'

function fixture(t) {
  const db=connect(':memory:')
  const root=mkdtempSync(join(tmpdir(),'zhichao-fill-'))
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true})})
  return {db,root}
}
const settings=validateFocus({...defaults,projects:[{name:'自动化',terms:['机器人']},{name:'算力',terms:['芯片']}],
  lens:'制造业采购视角',keywords:['私有检索词'],exclude:['仅本机排除'],sites:['https://lab.example.org/']})
const item=(published,id=1)=>({published,category:'科技',title:'机器人测试记录',fact:'这是完全虚构的本地测试数据。',
  major:true,related:true,comment:'仅供测试的点评，不是新闻。',sources:[{name:'测试机构',url:'https://www.news.cn/test/'+id}]})
const batch=(...items)=>({status:'partial',items})

test('采集端统计与实际变动分开核算，空批次、未达标和缺报可区分',t=>{
  const {db,root}=fixture(t)
  const config={...defaults,topics:['机器人'],scope:'focused',exclude:['过滤测试']}
  const row={...item('2025-04-01'),categories:['科技','经济']}
  const filtered={...item('2025-04-01',2),title:'机器人过滤测试'}
  const coverage={runs:[['主题/机器人',1,8]],duplicates:2,expired:1,unverified:2}
  const payload={...batch(row,filtered),coverage}
  const response={stop_reason:'end_turn',content:[{type:'web_search_tool_result',content:row.sources},
    {type:'text',text:JSON.stringify(payload)}]}
  assert.deepEqual(parseSearch('anthropic',response).batch.coverage,coverage)
  const write=b=>saveBatch(db,b,config,{root})
  assert.equal(write(payload),1)
  const q=snapshot(db).scan.quality
  assert.deepEqual(q.tasks,[{key:'主题/机器人',target:2,queries:1,candidates:8}])
  assert.deepEqual([q.reported,q.submitted,q.excluded,q.updated,q.other,q.columns.科技,q.columns.经济],[true,2,1,0,1,1,1])
  assert.equal(write(payload),0)
  assert.equal(snapshot(db).scan.quality.unchanged,1)
  assert.equal(write({...batch({...row,title:'机器人产品测试新版'}),coverage}),1)
  assert.equal(snapshot(db).scan.quality.updated,1)
  assert.equal(write({...batch(),coverage}),0)
  assert.equal(snapshot(db).scan.quality.candidates,8)
  for (const invalid of [null,{...coverage,duplicates:40},{...coverage,runs:[['其他',1,8]]},
    {...coverage,runs:[['主题/机器人',0,8]]},{...coverage,expired:-1}])
    assert.equal(coverageStats(config,{...payload,coverage:invalid}).reported,false)
  assert.equal(write(batch()),0)
  assert.equal(snapshot(db).scan.quality.reported,false)
  for(let i=0;i<170;i++) write(batch())
  assert.equal(db.prepare('SELECT count(*) n FROM scan_quality').get().n,168)
})

test('同一场会议跨栏目检索与导出只存一次，标签不能绕过来源、地区和报告校验',t=>{
  const {db,root}=fixture(t)
  const meeting={...item('2025-01-01'),category:'会议',title:'厦门试验会议模拟数据',
    categories:['经济','会议','科技','周边'],
    sources:[...item('2025-01-01').sources,{url:'https://www.gov.cn/test',name:'对照'}],
    report:Object.fromEntries(['变化','传导','机遇','边界'].map(k=>[k,k.repeat(22)]))}
  const local={...settings,regions:['厦门']}
  assert.throws(()=>saveBatch(db,batch(meeting),settings,{root}),/地区/)
  assert.throws(()=>saveBatch(db,batch({...meeting,category:'科技'}),local,{root}),/会议/)
  assert.throws(()=>saveBatch(db,batch({...meeting,categories:['伪造']}),local,{root}),/标签/)
  assert.equal(saveBatch(db,batch(meeting),local,{root}),1)
  assert.equal(saveBatch(db,batch({...meeting,categories:['会议','周边','科技','经济']}),local,{root}),0)
  for (const category of ['all','会议','经济','科技','周边'])
    assert.equal(searchLibrary(db,local,new URLSearchParams({category,q:'模拟'})).total,1)
  assert.equal(searchLibrary(db,settings,new URLSearchParams({category:'周边'})).total,0)
  assert.equal(readFileSync(join(root,'library','2025-01.jsonl'),'utf8').trim().split('\n').length,1)
  assert.equal(snapshot(db).items.length,1)
})
test('旧资料按标题和事实补栏目，不会由点评、网址或普通会议触发误判',t=>{
  const {db}=fixture(t)
  ingest(db,batch({...item('2025-01-01'),title:'芯片出口与贸易数据'},
    {...item('2025-01-01',2),title:'设备研发会议',comment:'仅在点评中提到贸易投资。'}))
  const count=category=>searchLibrary(db,settings,new URLSearchParams({category})).total
  assert.equal(count('经济'),1)
  assert.equal(count('会议'),0)
  assert.equal(count('科技'),2)
  assert.equal(count('all'),2)
})

test('分专题串行回填，跨月无重叠，过期批次、错误时间和其他专题不能推进进度',t=>{
  const {db,root}=fixture(t)
  const [,w,other]=fillWindows(settings,root)
  const options={scope:w.key,days:30}
  const plan=fillPlan(settings,options,root)
  const description=prompt(plan.scope,plan.window)
  assert.match(description,/机器人/)
  assert.match(description,/制造业采购视角/)
  assert.doesNotMatch(description,/芯片|私有检索词|仅本机排除|回看最近/)
  const run=b=>saveBatch(db,b,settings,{options,historyCode:plan.window.batch,root})
  assert.throws(()=>run(batch(item('2000-01-01'))),/日期/)
  assert.throws(()=>run(batch({...item(w.end),title:'芯片研究测试'})),/专题/)
  assert.equal(run(batch(item(w.end))),1)
  assert.throws(()=>run(batch()),/过期/)
  const next=fillPlan(settings,options,root).window
  assert.equal(Date.parse(next.end),Date.parse(plan.window.start)-86400000)
  assert.equal(next.added,1)
  assert.equal(fillWindows(settings,root)[2].batch,other.batch)
  assert.equal(snapshot(db).scan,null)
  assert.equal(saveBatch(db,batch(),settings,{options,historyCode:next.batch,root}),0)
  assert.equal(fillPlan(settings,options,root).window.rounds,2)
  assert.throws(()=>fillPlan(defaults,options,root),/检索范围/)
})

test('自动批次跳过排除词，历史不覆盖实时记录，AI 文件夹可重建且不导出偏好',t=>{
  const {db,root}=fixture(t)
  const w=fillPlan(settings,{},root).window
  const row=item(w.end)
  saveBatch(db,batch(row,{...item(w.end,2),title:'仅本机排除'}),settings,{root})
  const live=snapshot(db)
  assert.equal(live.items.length,1)
  const old={...row,title:'历史另一版机器人内容'}
  assert.equal(saveBatch(db,batch(old),settings,{root,historyCode:w.batch}),0)
  assert.deepEqual(snapshot(db),live)
  exportLibrary(db,root)
  const folder=join(root,'library')
  const file=w.end.slice(0,7)+'.jsonl'
  assert.deepEqual(readdirSync(folder).sort(),[file,'index.json'])
  assert.deepEqual(JSON.parse(readFileSync(join(folder,file),'utf8')),row)
  const index=JSON.parse(readFileSync(join(folder,'index.json'),'utf8'))
  assert.deepEqual(index.files,[{file,count:1}])
})

test('搜索超过首页 300 条，按专题、来源与分页查询',t=>{
  const {db}=fixture(t)
  for(let i=0;i<11;i++) ingest(db,batch(...Array.from({length:30},(_,j)=>item('2025-03-01',i*30+j))))
  ingest(db,batch({...item('2020-02-01',400),title:'芯片历史记录'}))
  assert.equal(snapshot(db).items.length,300)
  const find=opts=>searchLibrary(db,settings,new URLSearchParams(opts))
  assert.equal(find({topic:'算力',q:'news.cn/test/400'}).total,1)
  assert.equal(find({topic:'自动化',offset:320}).items.length,10)
  assert.equal(find({category:'科技',all:1}).items.length,331)
  assert.equal(find({category:'科技'}).items.length,20)
  assert.equal(find({category:'会议'}).total,0)
  assert.throws(()=>find({topic:'未知'}))
})

test('自选域名按主机边界生效，不能绕开会议来源和联网凭证约束',t=>{
  const {db,root}=fixture(t)
  const custom={...settings,sitesOnly:true}
  const row=item('2025-02-01')
  const make=url=>batch({...row,sources:[{name:'模拟来源',url}]})
  const url='https://sub.lab.example.org/article/123'
  assert.throws(()=>saveBatch(db,make(url),custom,{root,evidence:new Set()}),/证据/)
  assert.throws(()=>saveBatch(db,make('https://notlab.example.org/article'),custom,{root}))
  assert.throws(()=>saveBatch(db,make('https://lab.example.org.other.org/page'),custom,{root}))
  assert.throws(()=>saveBatch(db,make('http://lab.example.org/page'),custom,{root}))
  assert.equal(saveBatch(db,make(url),custom,{root,evidence:new Set([url])}),1)
  for (const domain of ['localhost','127.0.0.1','test.gov.cn/path','bad@host.org','*.org','com.cn'])
    assert.throws(()=>validateFocus({...settings,sites:[domain]}))
})

test('独立填充指令不写入偏好，单次参数有界，不包含个人内容',()=>{
  assert.ok(!Object.keys(settings).some(k=>k.startsWith('fill')))
  for(const arg of ['--rounds=0','--rounds=31','--days=8','--limit=100','--tokens=-100','--typo=1'])
    assert.throws(()=>fillOptions([arg],settings))
  const args=fillOptions(['--rounds=3','--days=30','--tokens=8000','--scope=abcd'],settings)
  assert.match(fillCommand(args,'openai'),/fill openai --scope=abcd --days=30 --rounds=3 --limit=15 --tokens=8000/)
  assert.match(fillCommand(fillOptions(['--limit=6'],settings),'openai'),/--limit=6\b/)
  assert.doesNotMatch(fillCommand(args),/采购|私有检索词|自动化|芯片/)
})

test('临时专题只影响本次任务，拒绝命令拼接，命中任一词即可续填',t=>{
  const {db,root}=fixture(t)
  const args=fillOptions(['--topic=光伏,储能','--days=30'],settings)
  const {scope,window:w}=fillPlan(settings,args,root)
  assert.match(prompt(scope,w),/光伏/)
  assert.doesNotMatch(prompt(scope,w),/机器人|私有检索词/)
  assert.match(fillCommand({...args,scope:w.key},'xai'),/"--topic=光伏,储能"/)
  for (const raw of ['--topic=','--topic=目标";echo','--topic=命令&test','--topic=ab$HOME','--topic=AA%PATH%'])
    assert.throws(()=>fillOptions([raw],settings))
  const row={...item(w.end),title:'储能历史记录'}
  assert.equal(saveBatch(db,batch(row),settings,{historyCode:w.batch,options:args,root}),1)
  assert.equal(fillPlan(settings,args,root).window.added,1)
  assert.equal(fillPlan(settings,{},root).window.rounds,0)
  assert.equal(settings.projects.length,2)
})

test('连续填充遇到 Token 预算、缺失用量、轮数上限或异常即停，扫描时间不变',async t=>{
  const {db,root}=fixture(t)
  const options=fillOptions(['--rounds=4','--tokens=1000'],settings)
  const run=tokens=>fillApi(db,'openai',options,{root,getSettings:()=>settings,log:()=>{},run:async()=>{
    if (tokens===-1) throw Error('模拟限流')
    return {batch:batch(),tokens}
  }})
  assert.equal((await run(600)).rounds,2)
  assert.equal((await run(undefined)).rounds,1)
  assert.equal((await run(100)).rounds,4)
  await assert.rejects(run(-1),/模拟限流/)
  assert.equal(fillPlan(settings,options,root).window.rounds,7)
  assert.equal(snapshot(db).scan,null)
})
