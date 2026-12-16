import fs from 'node:fs'
import {Keypair, PublicKey, SystemProgram, Transaction} from '@solana/web3.js'
import {TOKEN_2022_PROGRAM_ID as programId, ExtensionType as Ext, getMintLen, getExtensionData,
   createInitializeMetadataPointerInstruction as pointer,createInitializeMint2Instruction as mint2,
   createSetAuthorityInstruction as authority,AuthorityType,unpackMint} from '@solana/spl-token'
import {createInitializeInstruction as init,createUpdateFieldInstruction as field,
  createUpdateAuthorityInstruction as lock,pack,unpack} from '@solana/spl-token-metadata'

export const genesis='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
export const file=p=>JSON.parse(fs.readFileSync(p,'utf8'))
export const endpoint=process.env.MAINNET_RPC || 'https://api.mainnet-beta.solana.com'
export const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export const pageOf=id=>Math.floor((id-1)/13)
export async function rpc(method,params=[]){
  const res=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(12000),body:JSON.stringify({jsonrpc:'2.0',method,params,id:1})})
  if(!res.ok)throw Error('RPC HTTP '+res.status)
  const json=await res.json()
  if(json.error)throw Error(JSON.stringify(json.error).slice(0,500))
  return json.result
}
export const newPages=()=>Array.from({length:5},()=>Keypair.generate())
export function plan(release,payer,addresses,i){
  const mint=new PublicKey(addresses[i]),owner=new PublicKey(payer)
  const space=getMintLen([Ext.MetadataPointer])
  const common={programId,metadata:mint,updateAuthority:owner}
  const meta={name:'LUMA archive '+(i+1)+'/5',symbol:'LUMA',uri:'urn:sha256:'+release.root}
  const parts=release.pieces.filter(p=>pageOf(p.id)===i)
  const links=addresses.slice(1).join(',')
  const fields=parts.map(p=>[p.key,p.data])
  if(i===0)fields.unshift(['pages',links])
  const size=space+4+pack({...meta,mint,updateAuthority:owner,additionalMetadata:fields}).length
  const update=(key,value)=>field({...common,field:key,value})
  return {size,parts,mint,
    create:lamports=>[
      SystemProgram.createAccount({fromPubkey:owner,newAccountPubkey:mint,lamports,space,programId}),
      pointer(mint,null,mint,programId),mint2(mint,0,owner,null,programId),
      init({...common,mint,mintAuthority:owner,...meta}),
      authority(mint,owner,AuthorityType.MintTokens,null,[],programId),
      ...(i===0?[update('pages',links)]:[])
    ],
    write:p=>[update(p.key,p.data)],
    seal:[lock({programId,metadata:mint,oldAuthority:owner,newAuthority:null})]}
}
export function signed(ixs,payer,blockhash,key){
  const tx=new Transaction({feePayer:payer.publicKey,recentBlockhash:blockhash}).add(...ixs)
  tx.sign(...(key?[payer,key]:[payer]))
  return tx.serialize()
}
export function decode(address,info){
  const key=new PublicKey(address)
  const mint=unpackMint(key,{owner:new PublicKey(info.owner),data:Buffer.from(info.data[0],'base64')},programId)
  if(mint.mintAuthority||mint.freezeAuthority||mint.supply!==0n)throw Error('Unexpected token authority or supply')
  const ptr=getExtensionData(Ext.MetadataPointer,mint.tlvData)
  if(!ptr || !ptr.subarray(0,32).equals(Buffer.alloc(32)) || !ptr.subarray(32).equals(key.toBuffer()))throw Error('Bad pointer')
  const meta=unpack(getExtensionData(Ext.TokenMetadata,mint.tlvData))
  if(!meta.mint.equals(key)||!/^urn:sha256:[0-9a-f]{64}$/.test(meta.uri))throw Error('Invalid metadata')
  return {root:meta.uri.slice(11),fields:Object.fromEntries(meta.additionalMetadata),authority:meta.updateAuthority?.toBase58()||null}
}
export async function readPages(addresses,commitment='finalized'){
  const {context,value}=await rpc('getMultipleAccounts',[addresses,{encoding:'base64',commitment}])
  return {slot:context.slot,pages:value.map((a,i)=>a&&decode(addresses[i],a))}
}
export function progress(release,addresses,pages){
  const done=[]
  pages.forEach((page,i)=>{
    if(!page)return
    if(page.root!==release.root||(!i&&page.fields.pages!==addresses.slice(1).join(',')))throw Error('Archive ID mismatch')
    const fields=Object.entries(page.fields).filter(([k])=>k!=='pages')
    for(const [key,value] of fields){
      const p=release.pieces.find(p=>p.key===key)
      if(!p||pageOf(p.id)!==i||p.data!==value)throw Error('Piece mismatch: '+key)
      done.push(p.id)
    }
    if(!page.authority&&fields.length!==13)throw Error('Sealed incomplete page')
  })
  return {done,sealed:pages.every(p=>p&&p.authority===null)&&done.length===65}
}
