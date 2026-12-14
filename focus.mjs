import { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { defaults, validateFocus } from './web/focus.js'
import { data } from './store.mjs'

const file=data+'focus.json'
export function readFocus(path=file) {
  let settings=defaults
  try { settings=validateFocus({...defaults,...JSON.parse(readFileSync(path,'utf8'))}) }
  catch (error) { if (error.code!=='ENOENT') throw error }
  const revision=createHash('sha256').update(JSON.stringify(settings)).digest('hex')
  return {settings,revision}
}

export function saveFocus(input,revision,path=file) {
  const settings=validateFocus(input)
  if (readFocus(path).revision!==revision) return null
  const changes=Object.fromEntries(Object.entries(settings).filter(([key,value])=>
    Array.isArray(value)?value.length:value!==defaults[key]))
  if (!Object.keys(changes).length) {
    rmSync(path,{force:true})
    return readFocus(path)
  }
  mkdirSync(dirname(path),{recursive:true})
  const temp=path+'.'+process.pid+'.tmp'
  writeFileSync(temp,JSON.stringify(changes),{flag:'wx',mode:0o600})
  try { renameSync(temp,path) } finally { rmSync(temp,{force:true}) }
  return readFocus(path)
}
