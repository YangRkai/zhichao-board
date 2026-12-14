import { readFileSync,writeFileSync,renameSync,mkdirSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { createHash,randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { data } from './store.mjs'
import { endpoint,isProvider,isRelay,relayConfig,validModel } from './web/providers.js'

const windows=process.platform==='win32'
const base=windows?(process.env.LOCALAPPDATA||join(homedir(),'AppData','Local')):join(homedir(),'.config')
const privateDir=join(base,'zhichao',createHash('sha256').update(data).digest('hex').slice(0,24))

// 密钥仅通过子进程的标准输入输出传递，不拼接到命令行或脚本。
function protect(value,decode=false) {
  if (!windows) return value
  const script=`$ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Security
    $inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
    $bytes=[Security.Cryptography.ProtectedData]::${decode?'Unprotect':'Protect'}($inputBytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    [Console]::Out.Write([Convert]::ToBase64String($bytes))`
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const result=spawnSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true,timeout:10000,encoding:'utf8',input:decode?value:Buffer.from(value).toString('base64')
  })
  if (result.status!==0 || !result.stdout) throw Object.assign(Error('无法使用当前 Windows 账户保护密钥'),{code:'EKEY'})
  return decode?Buffer.from(result.stdout,'base64').toString('utf8'):result.stdout
}

function readModels(root) {
  try {
    const models=JSON.parse(readFileSync(join(root,'api.json'),'utf8'))
    if (!models || typeof models!=='object' || Array.isArray(models)) throw Error()
    return models
  } catch (err) {
    if (err.code==='ENOENT') return {}
    throw Error('无法读取本机 API 配置')
  }
}

// 仅返回编辑所需的公开字段，禁止直接展开磁盘配置。
export function modelStatus(root=privateDir) {
  const models=readModels(root)
  return Object.fromEntries(Object.entries(models).filter(([p])=>isProvider(p)).map(([p,{model,revision,relay}])=>
    [p,{model,revision,...isRelay(p)?{relay:relayConfig(relay)}:{}}]))
}

export function saveModel({provider,model,key,revision,remove=false,relay},root=privateDir) {
  if (!isProvider(provider) || typeof remove!=='boolean') throw Error()
  const models=readModels(root)
  const old=models[provider]
  if (revision!==(old?.revision??null)) return null
  if (remove) {
    if (!old) throw Error()
    delete models[provider]
  } else {
    if (!validModel(model) || typeof key!=='string' || (!key && !old?.secret) ||
        (key && !/^[!-~]{1,4096}$/.test(key)) || (!isRelay(provider) && relay!==undefined)) throw Error()
    const route=isRelay(provider)?relayConfig(relay):undefined
    if (route) {
      endpoint(route,model)
      if (!key && ['base','full','format','auth'].some(k=>route[k]!==old.relay[k])) throw Error()
      if (Object.entries(models).some(([p,m])=>p!==provider && m.relay?.name===route.name)) throw Error()
    }
    if (key && [model,route?.name,route?.base].some(s=>s?.includes(key))) throw Error()
    models[provider]={model,relay:route,secret:key?protect(key):old.secret,revision:randomUUID()}
  }
  mkdirSync(root,{recursive:true,mode:0o700})
  const file=join(root,'api.json')
  if (Object.keys(models).length) {
    const temp=file+'.'+randomUUID()+'.tmp'
    try {
      writeFileSync(temp,JSON.stringify(models),{flag:'wx',mode:0o600})
      renameSync(temp,file)
    } finally { rmSync(temp,{force:true}) }
  } else rmSync(file,{force:true})
  return modelStatus(root)
}

export function credentials(provider,root=privateDir,env=process.env) {
  if (!isProvider(provider)) throw Error('请选择支持的供应商')
  const saved=readModels(root)[provider]
  if (isRelay(provider)) {
    if (!saved) throw Error('该中转配置不存在，请在模型与 API 中重新选择')
    return {model:saved.model,key:protect(saved.secret,true),relay:relayConfig(saved.relay)}
  }
  if (saved) return {model:saved.model,key:protect(saved.secret,true)}
  return {model:env.BOARD_MODEL,key:env[provider.toUpperCase()+'_API_KEY']}
}
