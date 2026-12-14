import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { exportLibrary,fillPlan,fillWindows,searchLibrary } from './library.mjs'
import { connect, snapshot } from './store.mjs'
import { readFocus, saveFocus } from './focus.mjs'
import { modelStatus,saveModel } from './models.mjs'

const assets = new Map(Object.entries({
  '/focus.js':['focus.js','text/javascript'],
  '/plan.js':['plan.js','text/javascript'],
  '/providers.js':['providers.js','text/javascript'],
  '/':['index.html','text/html'], '/app.js':['app.js','text/javascript'], '/style.css':['style.css','text/css'],
  '/river.svg':['river.svg','image/svg+xml'], '/hall.svg':['hall.svg','image/svg+xml'], '/icon.svg':['icon.svg','image/svg+xml']
}).map(([path,[name,type]])=>[path,[readFileSync(new URL('./web/'+name,import.meta.url)),type]]))

export function board(db,focusFile) {
  const root=focusFile?dirname(focusFile):undefined
  return createServer(async (req,res)=>{
    const send = (status,body='',mime='text/plain')=>{
      res.writeHead(status,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
        'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
      res.end(body)
    }
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host||'')) return send(403)
    const path = req.url.split('?')[0]
    if ((path==='/api/focus' || path==='/api/models') && req.method==='PUT') {
      if (req.headers.origin!=='http://'+req.headers.host) return send(403)
      if (req.headers['content-type']!=='application/json') return send(415)
      const length=Number(req.headers['content-length'])
      if (!length || length>49152) return send(413)
      try {
        req.setEncoding('utf8')
        let body=''
        for await (const chunk of req) body+=chunk
        const input=JSON.parse(body)
        const saved=path==='/api/models'?saveModel(input,root):saveFocus(input.settings,input.revision,focusFile)
        if (!saved) return send(409,'设置已在其他页面更新，请刷新后重试')
        return send(200,JSON.stringify(saved),'application/json')
      } catch (err) {
        return err.code?send(503,'无法保存本地设置'):send(400,'设置格式错误')
      }
    }
    if (!['GET','HEAD'].includes(req.method)) return send(405)
    if (path==='/api/models') {
      try { return send(200,JSON.stringify(modelStatus(root)),'application/json') }
      catch { return send(503,'无法读取本机 API 配置') }
    }
    if (assets.has(path)) return send(200,...assets.get(path))
    if (path==='/api/fill-preview') {
      try {
        const topic=new URL(req.url,'http://localhost').searchParams.get('topic')
        if (!topic) return send(400)
        const job=fillPlan(readFocus(focusFile).settings,{topic},focusFile?dirname(focusFile):undefined)
        return send(200,JSON.stringify(job.window),'application/json')
      } catch {return send(400,'请检查临时专题')}
    }
    if (path==='/api/library') {
      try {
        const query=new URL(req.url,'http://localhost').searchParams
        return send(200,JSON.stringify(searchLibrary(db,readFocus(focusFile).settings,query)),'application/json')
      } catch {return send(400,'请检查本地检索条件')}
    }
    if (path==='/api/board') {
      try {
        const id = db.prepare('SELECT max(id) AS value FROM scans').get().value
        const focus=readFocus(focusFile)
        const fills=fillWindows(focus.settings,focusFile?dirname(focusFile):undefined)
        const total=db.prepare('SELECT count(*) AS n FROM events').get().n
        const tag = '"scan-'+(id||0)+'-'+focus.revision+'-'+fills.map(w=>w.batch).join('-')+'-'+total+'"'
        res.setHeader('ETag',tag)
        if (req.headers['if-none-match']===tag) return send(304)
        return send(200,JSON.stringify({...snapshot(db),...focus,fills,total}),'application/json')
      } catch { return send(503,'暂时无法读取') }
    }
    send(404)
  })
}

if (import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT||3190)
  const db=connect()
  exportLibrary(db)
  const server=board(db)
  server.on('error',err=>{
    console.error(err.code==='EADDRINUSE'?'端口已占用。请先检查已启动的看板，或设置 PORT 后重试。':err.message)
    process.exitCode=1
  })
  server.listen(port,'127.0.0.1',()=>{
    const url='http://127.0.0.1:'+server.address().port
    console.log('知潮  '+url+'  请保留此窗口，按 Ctrl+C 停止。')
    if (process.platform==='win32' && process.argv.includes('--open')) {
      spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}).on('error',()=>console.log('请在浏览器打开上述网址。'))
    }
  })
}
