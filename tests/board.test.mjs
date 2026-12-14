import {test} from 'node:test'
import assert from 'node:assert/strict'
import {connect,ingest,snapshot,canonical,record,sections} from '../store.mjs'
import {parseSearch,request} from '../ingest.mjs'
import {board} from '../server.mjs'

const source={name:'测试机构',url:'https://www.stats.gov.cn/example'}
const item={category:'经济',major:true,related:false,published:'2025-04-01',
  title:'仅用于本地测试的标题',fact:'测试摘要没有任何真实信息。',comment:'测试用分析，不代表任何判断。',sources:[source]}
const batch=(...items)=>({status:'partial',items})
function memory(t) {
  const db=connect(':memory:')
  t.after(()=>db.close())
  return db
}

test('重复导入不增量，变更更新原记录，失败保留最后一次成功时间',t=>{
  const db=memory(t)
  assert.equal(ingest(db,batch(item)),1)
  assert.equal(ingest(db,batch(item)),0)
  const changed={...item,title:'同一原文更新后的新标题'}
  assert.equal(ingest(db,batch(changed)),1)
  record(db,'Agent','failed',0)
  assert.deepEqual(snapshot(db).items,[changed])
  assert.ok(snapshot(db).lastSuccess)
  assert.equal(snapshot(db).scan.status,'failed')
  for(let i=0;i<180;i++) ingest(db,batch())
  assert.equal(db.prepare('select count(*) as n from scans').get().n,168)
})
test('批次回滚，拒绝未来、非法日期和同批冲突',t=>{
  const db=memory(t)
  ingest(db,batch(item))
  const other={...item,sources:[{...source,url:source.url+'2'}]}
  assert.throws(()=>ingest(db,batch(other,{...item,published:'2025-04-02'})))
  assert.deepEqual(snapshot(db).items,[item])
  for(const published of ['2099-01-01','2025-02-30','2025-04-01T24:00:00+08:00'])
    assert.throws(()=>ingest(db,batch({...item,published})))
  assert.throws(()=>ingest(db,batch(item,item)))
})
test('只接受名单内机构，移除营销参数',()=>{
  assert.equal(canonical(source.url+'?utm_source=test#top'),source.url)
  for (const url of ['http://www.news.cn/a','https://gov.cn.fake.com/a','https://fake.com@news.cn/a','javascript:alert(1)','https://www.news.cn/']) assert.throws(()=>canonical(url))
})
test('会议强制双来源、四段分析，已有报告不可被普通条目覆盖',t=>{
  const db=memory(t)
  const title='中央经济工作会议测试记录'
  const meeting={...item,title,category:'会议',sources:[source,{name:'对照',url:'https://www.news.cn/example'}]}
  assert.throws(()=>ingest(db,batch({...item,title})))
  assert.throws(()=>ingest(db,batch(meeting)))
  meeting.report=Object.fromEntries(sections.map(s=>[s,s+'测试内容'.repeat(20)]))
  assert.throws(()=>ingest(db,batch({...meeting,sources:[source]})))
  assert.equal(ingest(db,batch(meeting)),1)
  assert.throws(()=>ingest(db,batch(item)))
})
for(const provider of ['openai','xai','anthropic']) test(provider+' 检索载荷及证据约束（模拟响应）',t=>{
  const db=memory(t)
  const [,opts]=request(provider,'test-model','test-only')
  assert.match(opts.body,/web_search/)
  assert.doesNotMatch(opts.body,/test-only/)
  const text=JSON.stringify(batch(item))
  const response=provider==='anthropic'?{stop_reason:'end_turn',content:[
    {type:'web_search_tool_result',content:[source]},{type:'text',text}
  ]}:{output:[{type:'message',content:[{type:'output_text',text}]}],
    ...provider==='xai'?{citations:[source.url]}:{output:[
      {type:'web_search_call',action:{sources:[source]}},{type:'message',content:[{type:'output_text',text}]}
    ]}}
  const parsed=parseSearch(provider,response)
  assert.equal(ingest(db,parsed.batch,provider,parsed.evidence),1)
  assert.throws(()=>ingest(db,parsed.batch,provider,new Set()))
  assert.throws(()=>parseSearch(provider,{output:[],stop_reason:'end_turn',content:[]}))
})
test('仅本机读取、不能写入或读取任意文件，扫描后 ETag 更新',async t=>{
  const db=memory(t)
  const server=board(db)
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const base='http://127.0.0.1:'+server.address().port
  const api=base+'/api/board'
  const res=await fetch(api)
  assert.equal(res.status,200)
  const headers={'If-None-Match':res.headers.get('etag')}
  assert.equal((await fetch(api,{headers})).status,304)
  ingest(db,batch(item))
  assert.equal((await (await fetch(api,{headers})).json()).items.length,1)
  assert.equal((await fetch(api,{method:'POST'})).status,405)
  assert.equal((await fetch(base+'/data/board.sqlite')).status,404)
})
