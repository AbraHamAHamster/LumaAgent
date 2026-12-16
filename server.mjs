import http from 'node:http'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {rpc,file,readPages,progress} from './tools/chain.mjs'
import {unpackFiles} from './tools/restore.mjs'
import {decodePart,sha} from './tools/pack.mjs'
import {brotliDecompressSync,gunzipSync} from 'node:zlib'
const release=file('release/pieces.json')
const {root,files,pieces}=release
const summary={root,files,pieces:pieces.map(({data,...info})=>({...info,payload:decodePart(data).toString('base64')}))}
const data=new Map()
for(const f of files){
  const packed=Buffer.concat(pieces.filter(p=>p.file===f.name).map(p=>decodePart(p.data)))
  const raw=(f.encoding==='br'?brotliDecompressSync:gunzipSync)(packed)
  if(sha(raw)!==f.hash)throw Error('Broken release: '+f.name)
  data.set(f.name,raw)
}
if(sha(data.get('manifest.json'))!==root)throw Error('Wrong release')
let status={done:[],submitted:[]},verified,refreshing
async function refresh(){
  try{
    if(!fs.existsSync('release/network.json')){
      const slot=await rpc('getSlot',[{commitment:'finalized'}])
      status={slot,done:[],submitted:[]}
      return
    }
    const network=file('release/network.json')
    if(network.root!==root)throw Error('Wrong deployment')
    const {addresses,tx}=network
    status={...status,addresses,tx,submitted:Object.keys(tx).map(Number)}
    if(verified){
      const slot=await rpc('getSlot',[{commitment:'finalized'}])
      status={...status,slot,offline:false}
      return
    }
    const {slot,pages}=await readPages(addresses)
    const check=progress(release,addresses,pages)
    if(check.sealed)verified=unpackFiles(pages,root)
    status={...status,...check,slot,offline:false}
  }catch{status={...status,offline:true}}
}
function poll(){
  if(!refreshing)refreshing=refresh().finally(()=>refreshing=null)
}
poll()
setInterval(poll,4200).unref()
const assets=['index.html','app.js','terminal.js','terminal.css','wallet.js','qr.js','mono.woff2','mono-bold.woff2','card.png','icon.svg','style.css','inter.woff2','mono-LICENSE.txt','qr-LICENSE.txt','inter-LICENSE.txt']
const mimes={png:'image/png',html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',woff2:'font/woff2',txt:'text/plain'}
const allowed=['package.json','package-lock.json','server.mjs','README.md','release/network.json','release/manifest.json','release/pieces.json',
  ...assets.map(f=>'site/'+f),...files.flatMap(f=>f.members||['model/'+f.name])]
http.createServer((req,res)=>{
  function send(body,type='application/json',code=200){
    res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'})
    res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body))
  }
  try{
    const path=new URL(req.url,'http://localhost').pathname
    if(path==='/player')return send(data.get('run.html'),mimes.html)
    if(path==='/api/state')return send(status)
    if(path==='/api/pieces')return send({...summary,status})
    if(path==='/api/model'){
      const model={source:verified?'mainnet':'local'}
      for(const n of ['weights.bin','vocab.txt'])model[n]=(verified?.['model/'+n]||data.get(n)).toString('base64')
      return send(model)
    }
    if(path==='/download/luma.zip'){
      const names=Array.from(new Set(allowed)).filter(n=>fs.existsSync(n))
      res.setHeader('Content-Disposition','attachment; filename="luma.zip"')
      return send(execFileSync('zip',['-q','-',...names]),'application/zip')
    }
    if(path.startsWith('/files/')&&data.has(path.slice(7))){
      const n=path.slice(7)
      if(n==='engine.js')return send(data.get(n),mimes.js)
      res.setHeader('Content-Disposition','attachment; filename="'+n+'"')
      return send(data.get(n),'application/octet-stream')
    }
    const name=['/','/live','/live/','/terminal'].includes(path)?'index.html':path.slice(1)
    if(name==='index.html')return send(fs.readFileSync('site/index.html','utf8').replace('<head>','<head><meta name="luma-api">'),mimes.html)
    if(assets.includes(name)&&fs.existsSync('site/'+name))return send(fs.readFileSync('site/'+name),mimes[name.split('.').pop()])
    send('Not found','text/plain',404)
  }catch{send('Unavailable','text/plain',500)}
}).listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Luma tracker ready'))
