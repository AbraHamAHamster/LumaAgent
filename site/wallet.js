// Read-only wallet connection. No key generation or signing methods are used.
export async function mainnet(method,params){
  const res=await fetch('https://solana-rpc.publicnode.com',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(9000)})
  if(!res.ok)throw Error('RPC unavailable')
  const data=await res.json()
  if(data.error||data.result==null)throw Error('Mainnet read failed')
  return data.result
}
const get=s=>document.querySelector(s)
const validAddress=value=>{
  const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
  if(typeof value!=='string'||value.length<32||value.length>44)return false
  let n=0n
  for(const c of value){
    const i=alphabet.indexOf(c)
    if(i<0)return false
    n=n*58n+BigInt(i)
  }
  return n>0n&&Math.ceil(n.toString(2).length/8)+value.match(/^1*/)[0].length===32
}
let provider,address,display,version=0
const open=()=>get('#info').open&&get('#wallet')
function reset(){
  version++
  provider?.removeListener?.('accountChanged',changed)
  provider?.removeListener?.('disconnect',reset)
  provider=null;address=null
  get('.walletlink').textContent='[ Connect wallet ]'
  if(open())wallet(display)
}
function changed(key){
  const next=key?.toString()
  if(!validAddress(next)){reset();return}
  version++
  address=next
  get('.walletlink').textContent='[ '+address.slice(0,5)+'…'+address.slice(-5)+' ]'
  if(open())wallet(display)
}
function providerFor(name){
  if(name==='Phantom'){
    const p=window.phantom?.solana||window.solana
    if(p?.isPhantom)return p
  }else if(window.solflare?.isSolflare)return window.solflare
}
async function connect(name){
  const p=providerFor(name),note=get('#walletnote')
  if(!p){
    note.textContent='Open this site in the '+name+' app or install its browser extension, then connect again.'
    return
  }
  const attempt=++version
  get('#wallet').querySelectorAll('button').forEach(b=>b.disabled=true)
  note.textContent='Approve the connection in '+name+'. No signature is required.'
  try{
    const result=await p.connect()
    if(attempt!==version)return
    const pub=p.publicKey||result?.publicKey
    if(!validAddress(pub?.toString()))throw Error('No active account')
    provider=p
    provider.on?.('accountChanged',changed)
    provider.on?.('disconnect',reset)
    changed(pub)
  }catch{
    note.textContent='Wallet was not connected. Unlock your wallet or try again.'
    if(open())get('#wallet').querySelectorAll('button').forEach(b=>b.disabled=false)
  }
}
export function wallet(show){
  display=show
  if(!address){
    show('My wallet','<div id="wallet"><p>Connect your own Solana wallet or create one with a provider below. Each account has its own address. You control the funds.</p>'+
      [['Phantom','https://phantom.com/download'],['Solflare','https://www.solflare.com/download/']].map(([name,url])=>'<div class="walletrow"><button class="focus">Connect '+name+'</button><a target="_blank" rel="noopener noreferrer" href="'+url+'">Get '+name+' ↗</a></div>').join('')+
      '<h3>Solana Mainnet · Receive only</h3><p id="walletnote">Your public address is sent to PublicNode to check your balance. LUMA never asks for a recovery phrase, transaction, or signature. You can run the model without SOL.</p></div>')
    get('#wallet').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>connect(i?'Solflare':'Phantom'))
    return
  }
  if(provider.publicKey?.toString()!==address){reset();if(!open())wallet(display);return}
  const addr=address
  show('Receive SOL','<div id="wallet"><p class="focus">Solana Mainnet · Your own wallet</p><div class="walletrow">Balance <strong id="balance">Checking…</strong><button id="refresh">Refresh</button></div><div id="qr"></div><code id="address"></code><div class="actions"><button id="copy">Copy address</button><a target="_blank" rel="noopener" href="https://explorer.solana.com/address/'+addr+'">Explorer ↗</a><button id="unlink">Disconnect</button></div><h3>Before you send</h3><p>Check the entire address against your wallet’s Receive screen. Only send SOL over Solana Mainnet. Transfers are irreversible. Funding is optional and does not pay LUMA.</p></div>')
  get('#address').textContent=addr
  const qr=get('#qr'),balance=get('#balance'),copy=get('#copy')
  import('./qr.js').then(({default:make})=>{
    const code=make(0,'M')
    code.addData(addr);code.make()
    qr.innerHTML=code.createSvgTag({cellSize:5,margin:20,scalable:true})
    qr.setAttribute('aria-label','Solana receive address QR code')
  }).catch(()=>qr.remove())
  async function refresh(){
    if(provider?.publicKey?.toString()!==addr){reset();return}
    balance.textContent='Checking…'
    try{
      const {value}=await mainnet('getBalance',[addr,{commitment:'confirmed'}])
      if(!Number.isSafeInteger(value))throw Error()
      balance.textContent=(value/1e9).toLocaleString('en-US',{maximumFractionDigits:9})+' SOL'
    }catch{balance.textContent='Check Explorer'}
  }
  get('#refresh').onclick=refresh
  copy.onclick=async()=>{
    if(provider?.publicKey?.toString()!==addr){reset();return}
    try{await navigator.clipboard.writeText(addr);copy.textContent='Copied'}catch{copy.textContent='Select the address above'}
  }
  get('#unlink').onclick=async()=>{const p=provider;reset();try{await p.disconnect()}catch{}}
  refresh()
}
window.addEventListener('focus',()=>{if(provider&&address!==provider.publicKey?.toString())changed(provider.publicKey)})
