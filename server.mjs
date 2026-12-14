import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { connect, snapshot } from './store.mjs'

const assets = new Map(Object.entries({
  '/':['index.html','text/html'], '/app.js':['app.js','text/javascript'], '/style.css':['style.css','text/css'],
  '/river.svg':['river.svg','image/svg+xml'], '/hall.svg':['hall.svg','image/svg+xml'], '/icon.svg':['icon.svg','image/svg+xml']
}).map(([path,[name,type]])=>[path,[readFileSync(new URL('./web/'+name,import.meta.url)),type]]))

export function board(db) {
  return createServer((req,res)=>{
    const send = (status,body='',mime='text/plain')=>{
      res.writeHead(status,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
        'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
      res.end(body)
    }
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host||'')) return send(403)
    if (!['GET','HEAD'].includes(req.method)) return send(405)
    const path = req.url.split('?')[0]
    if (assets.has(path)) return send(200,...assets.get(path))
    if (path==='/api/board') {
      try {
        const id = db.prepare('SELECT max(id) AS value FROM scans').get().value
        const tag = '"scan-'+(id||0)+'"'
        res.setHeader('ETag',tag)
        if (req.headers['if-none-match']===tag) return send(304)
        return send(200,JSON.stringify(snapshot(db)),'application/json')
      } catch { return send(503,'暂时无法读取') }
    }
    send(404)
  })
}

if (import.meta.url===pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT||3190)
  board(connect()).listen(port,'127.0.0.1',()=>console.log('知潮  http://127.0.0.1:'+port))
}
