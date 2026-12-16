import fs from 'node:fs'
import path from 'node:path'
import {gunzipSync,brotliDecompressSync} from 'node:zlib'
import {rpc,genesis,readPages,pageOf} from './chain.mjs'
import {sha,decodePart} from './pack.mjs'

export function unpackFiles(pages,root){
  if(pages.length!==5||pages.some(p=>!p||p.root!==root||p.authority)) throw Error('Unexpected or unsealed archive')
  const parts=Array(65).fill(null)
  pages.forEach((p,i)=>Object.entries(p.fields).forEach(([key,value])=>{
    if(key==='pages'&&i===0)return
    const [n,name]=key.split('/')
    const id=Number(n)
    if(!/^[0-9]{2}[/][a-z0-9.]+$/i.test(key)||id<1||id>65||pageOf(id)!==i||parts[id-1])throw Error('Bad key')
    parts[id-1]={name,data:decodePart(value)}
  }))
  if(parts.includes(null))throw Error('Missing piece')
  const get=name=>Buffer.concat(parts.filter(p=>p.name===name).map(p=>p.data))
  const limits={maxOutputLength:2**20}
  const manifest=gunzipSync(get('manifest.json'),limits)
  if(sha(manifest)!==root)throw Error('Wrong root')
  const output={'release/manifest.json':manifest}
  function put(name,data){
    if(!/^(site\/|tools\/|test\/|model\/)?[A-Za-z0-9_.-]+\.[a-z0-9]+$/.test(name)||name in output)throw Error('Unsafe path '+name)
    output[name]=data
  }
  let index=0
  for(const f of JSON.parse(manifest).files){
    const data=get(f.name)
    if(data.length!==f.length||!Number.isInteger(f.count)||f.count<1||f.count>65)throw Error('Invalid length')
    for(let i=0;i<f.count;i++)if(parts[index++].name!==f.name)throw Error('Incorrect ordering')
    const raw=(f.encoding==='br'?brotliDecompressSync:gunzipSync)(data,limits)
    if(raw.length!==f.size||sha(raw)!==f.hash)throw Error('Invalid file: '+f.name)
    if(f.members){
      const entries=JSON.parse(raw)
      if(JSON.stringify(Object.keys(entries))!==JSON.stringify(f.members))throw Error('Bundle mismatch')
      for(const [name,text] of Object.entries(entries))put(name,Buffer.from(text))
    }else put('model/'+f.name,raw)
  }
  if(index>=65||parts.slice(index).some(p=>p.name!=='manifest.json'))throw Error('Bad trailer')
  return output
}
export async function restore(address,root){
  if(await rpc('getGenesisHash')!==genesis)throw Error('Not Mainnet')
  const {pages:[first]}=await readPages([address])
  if(!first||first.root!==root)throw Error('Wrong root account')
  const addresses=[address,...first.fields.pages.split(',')]
  const {pages}=await readPages(addresses)
  return unpackFiles(pages,root)
}
if(import.meta.main){
  const [address,root,dir]=process.argv.slice(2)
  if(!root)throw Error('Pass first mint address, trusted SHA-256 and optional NEW output directory')
  const files=await restore(address,root)
  if(dir){
    fs.mkdirSync(dir)
    for(const [name,data] of Object.entries(files)){
      fs.mkdirSync(path.dirname(path.join(dir,name)),{recursive:true})
      fs.writeFileSync(path.join(dir,name),data,{flag:'wx'})
    }
  }
  console.log('Verified',Object.keys(files).length,'files',root)
}
