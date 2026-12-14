import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { columns } from './web/focus.js'

export const data = fileURLToPath(new URL('./data/', import.meta.url))
export const sections = ['变化', '传导', '机遇', '边界']
export const domains = [
  'gov.cn','news.cn','xinhuanet.com','12371.cn','people.com.cn','cpcnews.cn',
  'cas.cn','edu.cn','gzmetro.com','szse.cn','sse.com.cn','hkex.com.hk','hkexnews.hk',
  'openai.com','anthropic.com','blog.google','deepmind.google','microsoft.com','apple.com',
  'nvidia.com','ai.meta.com','alibabagroup.com','tencent.com','huawei.com','deepseek.com',
  'wto.org','imf.org','worldbank.org','federalreserve.gov','bls.gov','europa.eu','whitehouse.gov',
  'nasa.gov','esa.int','home.cern','nist.gov','science.org','nature.com','arxiv.org',
  'aws.amazon.com','cloud.google.com','developer.android.com','developers.google.com',
  'github.blog','engineering.fb.com','amd.com','intel.com','tsmc.com'
]

export function connect(file) {
  if (!file) {
    mkdirSync(data,{recursive:true})
    file = data+'board.sqlite'
  }
  const db = new DatabaseSync(file, {timeout:5000})
  db.exec(`CREATE TABLE IF NOT EXISTS events(
    url TEXT PRIMARY KEY, published TEXT NOT NULL, body TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS by_time ON events(published DESC);
  CREATE TABLE IF NOT EXISTS scans(
    id INTEGER PRIMARY KEY, at TEXT NOT NULL, provider TEXT, status TEXT, count INTEGER
  );
  CREATE TABLE IF NOT EXISTS scan_quality(
    scan_id INTEGER PRIMARY KEY REFERENCES scans(id) ON DELETE CASCADE, body TEXT NOT NULL
  )`)
  return db
}

function check(ok, why) {
  if (!ok) throw Error(why)
}

function str(val, max, min=1) {
  check(typeof val === 'string' && val.trim().length >= min && val.length <= max &&
    !/[\u0000-\u0008\u202a-\u202e\u2066-\u2069]/.test(val), '字段缺失或长度不合规 '+min+'–'+max)
  return val.trim()
}

export function canonical(raw,extra=[]) {
  const url = new URL(str(raw,1024))
  check(url.protocol==='https:' && !url.username && !url.password && !url.port &&
    [...domains,...extra].some(d=>url.hostname===d || url.hostname.endsWith('.'+d)) &&
    url.pathname.length>1, '需要名单内机构的 HTTPS 原文链接')
  url.hash=''
  for (const k of [...url.searchParams.keys()]) if (/^(utm_|ref_aid|nav_crystal)/i.test(k)) url.searchParams.delete(k)
  return url.href
}

function validate(item, evidence, extra) {
  const {category,major,related,published} = item
  check(typeof category==='string' && Object.hasOwn(columns,category) && typeof major==='boolean' && typeof related==='boolean','分类或标记错误')
  check(typeof published==='string' && /^20\d\d-\d\d-\d\d(T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\+08:00)?$/.test(published) &&
    Number.isFinite(Date.parse(published)) && new Date(published.slice(0,10)).toISOString().startsWith(published.slice(0,10)) &&
    (published.length===10 ? Date.parse(published+'T00:00:00+08:00') : Date.parse(published)) <= Date.now(), '请使用北京时间的真实发布日期，不能晚于现在')
  check(Array.isArray(item.sources) && item.sources.length>=1 && item.sources.length<=8,'需要 1–8 个来源')
  const sources = item.sources.map(s=>{
    const url = canonical(s.url,extra)
    check(!evidence || evidence.has(url),'链接未出现在搜索证据中')
    return {name:str(s.name,42),url}
  })
  check(new Set(sources.map(s=>s.url)).size===sources.length,'来源重复')
  const title = str(item.title,95,5)
  const fact = str(item.fact,900,10)
  const comment = str(item.comment,400,10)
  if (/党代会|中央全会|中央委员会第.{1,4}次全体会议|政治局会议|政治局召开|中央.{0,8}工作会议|[省市]委.{0,10}全会|全国代表大会/.test(title))
    check(category==='会议','重要会议必须归为会议')
  const event = {category,major,related,published,title,fact,comment,sources}
  if (item.categories!==undefined) {
    const tags=item.categories
    check(Array.isArray(tags) && tags.length<=4 && tags.every(k=>typeof k==='string' && Object.hasOwn(columns,k)),'栏目标签无效')
    check(!tags.includes('会议') || category==='会议','重要会议必须归为会议')
    event.categories=[category,...Object.keys(columns).filter(k=>k!==category && tags.includes(k))]
  }
  if (category==='会议') {
    check(sources.length>=2 && /\.(gov\.cn|news\.cn|xinhuanet\.com|12371\.cn|people\.com\.cn|cpcnews\.cn)$/.test('.'+new URL(sources[0].url).hostname),'会议需有权威通稿和对照来源')
    event.report = Object.fromEntries(sections.map(k=>[k,str(item.report?.[k],2000,35)]))
    check(new Set(Object.values(event.report)).size===4,'报告段落不能重复')
  }
  return event
}

export function record(db,provider,status,count,quality) {
  const {lastInsertRowid}=db.prepare('INSERT INTO scans(at,provider,status,count) VALUES(?,?,?,?)').run(new Date().toISOString(),provider,status,count)
  if (quality) db.prepare('INSERT INTO scan_quality VALUES(?,?)').run(lastInsertRowid,JSON.stringify(quality))
  db.exec('DELETE FROM scans WHERE id <= (SELECT max(id)-168 FROM scans)')
}

export function ingest(db,batch,provider='Agent',evidence,{history=false,extra=[],skip,quality}={}) {
  check(['partial','ok'].includes(batch.status) && Array.isArray(batch.items) && batch.items.length<=30,'批次格式错误')
  const rows = batch.items.map(x=>validate(x,evidence,extra))
  check(new Set(rows.map(i=>i.sources[0].url)).size===rows.length,'批次内主来源重复')
  const find = db.prepare('SELECT published,body FROM events WHERE url=?')
  const write = db.prepare('INSERT OR REPLACE INTO events(url,published,body) VALUES(?,?,?)')
  let changed = 0
  const stats={...quality,submitted:rows.length,unchanged:0,excluded:0,updated:0,columns:Object.fromEntries(Object.keys(columns).map(k=>[k,0]))}
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const row of rows) {
      const url = row.sources[0].url
      const old = find.get(url)
      const body = JSON.stringify(row)
      if ((history && old) || old?.body===body) { stats.unchanged++; continue }
      if (skip?.(row)) { stats.excluded++; continue }
      if (old) {
        stats.updated++
        check(old.published.slice(0,10)===row.published.slice(0,10),'同一原文发布日期不可跨日修改')
        check(!JSON.parse(old.body).report || row.report,'不能覆盖已有深读')
      }
      write.run(url,row.published,body)
      for (const column of row.categories||[row.category]) stats.columns[column]++
      changed++
    }
    if (!history) record(db,provider,batch.status,changed,quality?stats:null)
    db.exec('COMMIT')
    return changed
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export function snapshot(db) {
  const scan=db.prepare('SELECT * FROM scans ORDER BY id DESC LIMIT 1').get() || null
  const quality=scan && db.prepare('SELECT body FROM scan_quality WHERE scan_id=?').get(scan.id)
  if (quality) scan.quality=JSON.parse(quality.body)
  return {
    scan,
    lastSuccess:db.prepare("SELECT at FROM scans WHERE status!='failed' ORDER BY id DESC LIMIT 1").get()?.at,
    items:db.prepare('SELECT body FROM events ORDER BY published DESC,url LIMIT 300').all().map(r=>JSON.parse(r.body))
  }
}
