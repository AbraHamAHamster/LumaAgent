import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {LiteSVM, FailedTransactionMetadata} from 'litesvm'
import {getTransactionDecoder} from '@solana/kit'
import {Keypair} from '@solana/web3.js'
import {plan,signed,decode,newPages,progress,file} from '../tools/chain.mjs'
import {unpackFiles} from '../tools/restore.mjs'
import {loadModel} from '../model/engine.js'
import {sha} from '../tools/pack.mjs'

const release=file('release/pieces.json')
test('known greedy outputs',()=>{
  const model=loadModel(fs.readFileSync('model/weights.bin'),fs.readFileSync('model/vocab.txt','utf8'))
  assert.equal(model.parameters,14893)
  assert.equal(model.complete('the moon',0),'is a window we leave open at night')
  assert.equal(model.complete('solana is',0),'a river of blocks and signatures')
})
test('65 writes, locked metadata, recovery and tamper detection',()=>{
  const vm=new LiteSVM(), payer=Keypair.generate(), keys=newPages()
  const ids=keys.map(k=>k.publicKey.toBase58())
  vm.airdrop(payer.publicKey.toBase58(),1000000000n)
  const pages=[]
  let maxBytes=0
  function send(ixs,key,fail=false){
    const bytes=signed(ixs,payer,vm.latestBlockhash(),key)
    maxBytes=Math.max(maxBytes,bytes.length)
    const result=vm.sendTransaction(getTransactionDecoder().decode(bytes))
    if(fail)assert(result instanceof FailedTransactionMetadata)
    else if(result instanceof FailedTransactionMetadata)throw Error(result.meta().logs().join('\n'))
  }
  for(const [i,key] of keys.entries()){
    const p=plan(release,payer.publicKey,ids,i)
    send(p.create(Number(vm.minimumBalanceForRentExemption(BigInt(p.size)))),key)
    for(const piece of p.parts)send(p.write(piece))
    send(p.seal)
    send(p.write({...p.parts[0],data:'locked?'}),null,true)
    const a=vm.getAccount(ids[i])
    assert.equal(a.data.length,p.size)
    pages.push(decode(ids[i],{owner:a.programAddress,data:[Buffer.from(a.data).toString('base64')]}))
  }
  const state=progress(release,ids,pages)
  assert(state.sealed)
  assert.equal(state.done.length,65)
  const files=unpackFiles(pages,release.root)
  for(const [name,data] of Object.entries(files))assert.equal(sha(data),sha(fs.readFileSync(name)))
  console.log('Files restored:',Object.keys(files).length,'Max wire bytes:',maxBytes)
  pages[0].fields[release.pieces[0].key]='dGFtcGVy'
  assert.throws(()=>progress(release,ids,pages))
  assert.throws(()=>unpackFiles(pages,release.root))
})

test('all 25 chat topics have learned the example response',()=>{
  const m=loadModel(fs.readFileSync('model/weights.bin'),fs.readFileSync('model/vocab.txt','utf8'))
  const topics=fs.readFileSync('model/topics.txt','utf8').trim().split('\n')
  assert.equal(topics.length,25)
  topics.forEach((row,i)=>{
    const context=[m.vocab.indexOf('@'+i),0,0,0],words=[]
    for(let j=0;j<24;j++){
      const {word,id}=m.next(context)[0]
      if(id===1)break
      words.push(word)
      context.splice(1,1);context.push(id)
    }
    assert.equal(words.join(' '),row.split('|')[1])
  })
})

test('static website data and all 65 SHA-256 fingerprints match the release',()=>{
  const web=file('site/files/index.json')
  assert.equal(web.root,release.root)
  assert.equal(web.pieces.length,65)
  for(const p of web.pieces)assert.equal(sha(Buffer.from(p.payload,'base64')),release.pieces[p.id-1].hash)
  for(const f of web.files)assert.equal(sha(fs.readFileSync('site/files/'+f.name)),f.hash)
})
