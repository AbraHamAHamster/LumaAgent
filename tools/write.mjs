// Mainnet only. The private file holds the fee payer, never a website asset.
import fs from 'node:fs'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {file,genesis,rpc,plan,signed,readPages,progress,newPages,sleep} from './chain.mjs'
import {unpackFiles} from './restore.mjs'
import {sha,decodePart} from './pack.mjs'

const [keyFile,action,approvedRoot,limitSOL]=process.argv.slice(2)
if(!keyFile||!['--estimate','--publish-mainnet'].includes(action))throw Error('Pass payer file path and --estimate or --publish-mainnet')
const payer=Keypair.fromSecretKey(Uint8Array.from(file(keyFile)))
const owner=payer.publicKey.toBase58()
if(await rpc('getGenesisHash')!==genesis)throw Error('Mainnet required')
const release=file('release/pieces.json')
const logPath='release/network.json'
const secrets=keyFile+'.'+release.root+'.pages'
const keys=fs.existsSync(secrets)?file(secrets).map(a=>Keypair.fromSecretKey(Uint8Array.from(a))):newPages()
const addresses=keys.map(k=>k.publicKey.toBase58())
const log=fs.existsSync(logPath)?file(logPath):{root:release.root,addresses,tx:{},setup:{},locks:{}}
if(log.root!==release.root||addresses.join()!==log.addresses.join())throw Error('Choose the original key files and release. Use a clean release folder for a new deployment.')
const save=()=>{
  fs.writeFileSync(logPath+'.next',JSON.stringify(log))
  fs.renameSync(logPath+'.next',logPath)
}
const plans=addresses.map((_,i)=>plan(release,owner,addresses,i))
const mock=plans.map((p,i)=>({root:release.root,authority:null,fields:Object.fromEntries(p.parts.map(t=>[t.key,t.data]))}))
unpackFiles(mock,release.root)
const rents=[]
for(const p of plans){
  for(const part of p.parts){
    if(sha(decodePart(part.data))!==part.hash)throw Error('Part hash mismatch')
    signed(p.write(part),payer,addresses[0])
  }
  rents.push(await rpc('getMinimumBalanceForRentExemption',[p.size]))
}
const current=(await readPages(addresses,'confirmed')).pages
const state=progress(release,addresses,current)
const needed=rents.reduce((s,v,i)=>s+(current[i]?0:v),0)+800000
const balance=(await rpc('getBalance',[owner])).value
console.log('Mainnet only',owner,'balance',balance/1e9,'needed including fee buffer',needed/1e9)
if(action==='--estimate'||state.sealed)process.exit(0)
if(approvedRoot!==release.root||!Number.isFinite(+limitSOL)||+limitSOL*1e9<needed)throw Error('Mainnet costs real SOL. Supply the exact manifest SHA-256 and a sufficient SOL budget after the publish flag.')
if(balance<needed)throw Error('Insufficient test SOL')
if(!fs.existsSync(secrets))fs.writeFileSync(secrets,JSON.stringify(keys.map(k=>[...k.secretKey])),{flag:'wx',mode:0o600})
save()
async function send(ixs,key,group,index){
  const {blockhash}= (await rpc('getLatestBlockhash',[{commitment:'confirmed'}])).value
  const wire=signed(ixs,payer,blockhash,key)
  const signature=bs58.encode(wire.subarray(1,65))
  const funds=(await rpc('getBalance',[owner,{commitment:'confirmed'}])).value
  const overhead=(group==='setup'?rents[index]:0)+10000
  if(balance-funds+overhead>+limitSOL*1e9)throw Error('Publisher budget exceeded')
  const result=await rpc('sendTransaction',[wire.toString('base64'),{preflightCommitment:'confirmed',encoding:'base64',maxRetries:6}])
  if(result!==signature)throw Error('Wrong signature')
  log[group][index]={signature}
  save()
  for(let n=0;n<55;n++){
    await sleep(900)
    const [s]=(await rpc('getSignatureStatuses',[[signature]])).value
    if(s?.err)throw Error(JSON.stringify(s.err))
    if(['confirmed','finalized'].includes(s?.confirmationStatus)){
      log[group][index].slot=s.slot
      save()
      console.log(group,index,s.slot,signature)
      return
    }
  }
  throw Error('Confirmation timed out. Check transaction before resuming.')
}
for(let i=0;i<plans.length;i++){
  if(!current[i])await send(plans[i].create(rents[i]),keys[i],'setup',i)
  else if(current[i].authority && current[i].authority!==owner)throw Error('Unexpected authority')
}
for(const p of plans){
  for(const part of p.parts){
    if(!state.done.includes(part.id))await send(p.write(part),null,'tx',part.id)
  }
}
async function finalized(seal){
  for(let n=0;n<35;n++){
    const {pages}=await readPages(addresses)
    const check=progress(release,addresses,pages)
    if(check.done.length===65&&(!seal||check.sealed))return pages
    await sleep(1600)
  }
  throw Error('Waiting for finalization. Run again to resume.')
}
const ready=await finalized(false)
for(let i=4;i>=0;i--)if(ready[i].authority)await send(plans[i].seal,null,'locks',i)
unpackFiles(await finalized(true),release.root)
console.log('Locked and verified',addresses[0],release.root)
