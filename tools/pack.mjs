import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {gzipSync,brotliCompressSync} from 'node:zlib'

export const sha=data=>createHash('sha256').update(data).digest('hex')
const read=p=>fs.readFileSync(p)
const text=p=>read(p).toString()
export const CHUNK=840
// Pack 8-bit bytes into seven-bit code units with NUL escaped as U+0080.
// Metadata is read as length-prefixed binary, never as a C string.
export function encode(input){
  let bits=0,n=0,text=''
  for(const b of input){
    bits=(bits<<8)|b;n+=8
    while(n>=7)text+=String.fromCharCode((bits>>(n-=7))&127)
  }
  if(n)text+=String.fromCharCode((bits<<(7-n))&127)
  return text.replaceAll(String.fromCharCode(0),String.fromCharCode(128))
}
export function decodePart(text){
  let bits=0,n=0,out=[]
  for(const c of text){
    bits=(bits<<7)|(c.charCodeAt(0)&127);n+=7
    if(n>=8)out.push((bits>>(n-=8))&255)
  }
  if(encode(out)!==text)throw Error('Corrupt metadata encoding')
  return Buffer.from(out)
}

export function build(){
  fs.mkdirSync('release',{recursive:true})
  const files=[],sources=new Map()
  const player=text('model/player.html').replace('/*ENGINE*/',text('model/engine.js').replace('export function','function'))
  fs.writeFileSync('model/run.html',player)
  function add(name,group,title,bytes=read('model/'+name),members=null){
    const br=name!=='manifest.json'
    fs.mkdirSync('site/files',{recursive:true})
    fs.writeFileSync('site/files/'+name,bytes)
    const data=br?brotliCompressSync(bytes):gzipSync(bytes,{level:9})
    files.push({name,group,title,size:bytes.length,hash:sha(bytes),encoding:br?'br':'gz',length:data.length,count:Math.ceil(data.length/CHUNK),...(members?{members}:{} )})
    sources.set(name,data)
  }
  add('weights.bin','Model','Model weights')
  add('vocab.txt','Model','Tokenizer vocabulary')
  add('songs.txt','Training data','Signal songs')
  add('topics.txt','Training data','Chat topics')
  add('train.py','Code','Training script')
  add('engine.js','Code','Inference engine')
  add('run.c','Code','C runner')
  add('SPEC.md','Code','Model specification')
  add('run.html','Code','Offline player')
  function bundle(name,group,title,paths){
    const data=Object.fromEntries(paths.map(p=>[p,text(p)]))
    add(name,group,title,Buffer.from(JSON.stringify(data)),paths)
  }
  bundle('tools.json','Tools','Publisher, verifier & tests',['package.json','tools/pack.mjs','tools/chain.mjs','tools/restore.mjs','tools/write.mjs','test/release.test.mjs','model/player.html'])
  bundle('tracker.json','Website','Tracker & terminal',['server.mjs','site/index.html','site/style.css','site/app.js','site/wallet.js','site/terminal.js','site/terminal.css','site/icon.svg'])
  const manifest=()=>Buffer.from(JSON.stringify({version:1,wire:'7bit-msb',model:'Luma',parameters:14893,pieces:65,files}))
  while(true){
    const parts=files.reduce((s,f)=>s+f.count,0)+Math.ceil(gzipSync(manifest(),{level:9}).length/CHUNK)
    if(parts>65) throw Error('Release needs '+parts+' pieces. '+JSON.stringify(files.map(x=>[x.name,x.length,x.count])))
    if(parts===65)break
    files.filter(f=>f.name!=='weights.bin').sort((a,b)=>b.length/b.count-a.length/a.count)[0].count++
  }
  const bytes=manifest(),root=sha(bytes)
  fs.writeFileSync('release/manifest.json',bytes)
  add('manifest.json','Manifest','Release manifest',bytes)
  const pieces=[]
  for(const file of files){
    const data=sources.get(file.name)
    for(let i=0;i<file.count;i++){
      const part=data.subarray(Math.floor(i*data.length/file.count),Math.floor((i+1)*data.length/file.count))
      const id=pieces.length+1
      if(part.length>CHUNK || part.length===0)throw Error('Invalid split')
      pieces.push({id,file:file.name,part:i+1,key:String(id).padStart(2,'0')+'/'+file.name,bytes:part.length,hash:sha(part),data:encode(part)})
    }
  }
  if(pieces.length!==65)throw Error('Bad piece count')
  fs.writeFileSync('release/pieces.json',JSON.stringify({root,files,pieces}))
  fs.writeFileSync('site/files/index.json',JSON.stringify({root,files,pieces:pieces.map(({data,...p})=>({...p,payload:decodePart(data).toString('base64')}))}))
  console.table(files.map(f=>({name:f.name,bytes:f.size,packed:f.length,pieces:f.count})))
  console.log(root,pieces.reduce((n,p)=>n+p.bytes,0),'packed bytes')
}
if(import.meta.main)build()
