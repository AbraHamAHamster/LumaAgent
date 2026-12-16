import {terminal} from './terminal.js'
import {wallet,mainnet} from './wallet.js'

const $=s=>document.querySelector(s)
const modal=$('#info'),content=$('#content'),tip=$('#tip')
const number=n=>n.toLocaleString('en-US')
const two=n=>String(n).padStart(2,'0')
const hosted=document.querySelector('meta[name="luma-api"]')
let files=[],pieces=[],root,total,states=[],selected=0,chain={},last=0,round=0
const labels={done:'Verified',pending:'Pending',wait:'Checking',bad:'Mismatch'}
const groups=[
  ['Model','the weights and the tokenizer',['Model']],
  ['Training texts','the songs and answers LUMA learned from',['Training data']],
  ['Code','the trainer, model spec, C runner, and browser player',['Code']],
  ['Tests and tools','the tests, packer, publisher, and verifier',['Tools']],
  ['Tracker and manifest','the interface and file hashes',['Website','Manifest']]
]
async function json(url){
  const r=await fetch(url,{cache:'no-store'})
  if(!r.ok)throw Error('Failed to read release')
  return r.json()
}
function show(title,html){
  tip.hidden=true
  $('#title').textContent=title
  content.innerHTML=html
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
$('.close').onclick=()=>modal.close()
modal.onclick=e=>{
  const r=modal.getBoundingClientRect()
  if(e.target===modal&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))modal.close()
}
function inspect(f){
  const href='/files/'+f.name
  show(f.name,'<p>'+f.title+' · '+number(f.size)+' bytes · '+f.count+' pieces</p><h3>File SHA-256</h3><code>'+f.hash+'</code>'+
    (f.members?'<pre>'+f.members.join('\n')+'</pre>':f.name!=='weights.bin'?'<pre>Loading…</pre>':'')+
    '<div class="actions"><a href="'+href+'" download>Download file</a><button data-open="list">All files</button></div>')
  const pre=content.querySelector('pre')
  if(pre&&!f.members)fetch(href).then(r=>r.text()).then(s=>pre.textContent=f.name==='manifest.json'?JSON.stringify(JSON.parse(s),null,2):s).catch(()=>pre.textContent='File unavailable.')
}
function select(id){
  const p=pieces[id-1],f=files.find(f=>f.name===p.file)
  selected=id
  const tx=chain.tx?.[id]
  const receipt=tx?'<a href="https://explorer.solana.com/tx/'+tx.signature+'" target="_blank" rel="noopener">View transaction ↗</a>':chain.addresses?'Awaiting transaction':'Local release · No Mainnet transaction'
  $('#selection').innerHTML='<strong>Piece '+two(id)+'</strong> · <button data-open="'+p.file+'">'+p.file+'</button> · Part '+p.part+' of '+f.count+' · '+p.bytes+' bytes · '+labels[states[id-1]]+'<br>'+receipt+'<code>SHA-256  '+p.hash+'</code>'
  $('.piece.selected')?.classList.remove('selected')
  $('#piece'+id).classList.add('selected')
}
function build(){
  for(const [i,[label,note,categories]] of groups.entries()){
    const names=files.filter(f=>categories.includes(f.group)).map(f=>f.name)
    const parts=pieces.filter(p=>names.includes(p.file))
    $('#pieces').insertAdjacentHTML('beforeend','<div class="groupHead"><strong>'+label+'</strong><b id="g'+i+'"></b><span>'+note+'</span></div><div class="tiles">'+parts.map((p,j)=>'<button class="piece" style="--mix:'+Math.round((j/Math.max(1,parts.length-1))**1.85*100)+'%" id="piece'+p.id+'" data-id="'+p.id+'"></button>').join('')+'</div>')
    groups[i][3]=parts.map(p=>p.id-1)
  }
  for(const b of document.querySelectorAll('.piece')){
    const id=+b.dataset.id,p=pieces[id-1]
    b.onclick=()=>select(id)
    b.onpointerenter=e=>{
      if(e.pointerType!=='mouse')return
      const r=b.getBoundingClientRect()
      tip.textContent='#'+two(id)+' · '+p.file+' · '+p.bytes+' B'
      tip.hidden=false
      tip.style.left=Math.max(5,Math.min(innerWidth-tip.offsetWidth-6,r.left+r.width/2-tip.offsetWidth/2))+'px'
      tip.style.top=Math.max(3,r.top-tip.offsetHeight-8)+'px'
    }
    b.onpointerleave=()=>tip.hidden=true
  }
  window.addEventListener('scroll',()=>tip.hidden=true)
  $('#filelist').innerHTML=files.map(f=>{
    const ids=pieces.filter(p=>p.file===f.name).map(p=>two(p.id))
    return '<tr><td>'+ids[0]+(ids.length>1?'–'+ids.at(-1):'')+'</td><td><button data-open="'+f.name+'">'+f.name+'</button></td><td>'+f.title+'</td><td>'+number(f.size)+'</td></tr>'
  }).join('')
}
function draw(){
  const done=states.filter(s=>s==='done').length
  const waiting=states.filter(s=>s==='wait').length
  const size=pieces.reduce((n,p,i)=>n+(states[i]==='done'?p.bytes:0),0)
  $('#verified').textContent=$('#done').textContent=done
  $('#checking').textContent=waiting
  $('#pending').textContent=65-done-waiting
  $('#size').textContent=number(size)+' of '+number(total)+' packed bytes '+(chain.addresses?'on Solana':'verified locally')
  const pct=+(100*size/total).toFixed(2)
  $('.meter>div').setAttribute('aria-valuenow',pct)
  $('.meter>div>div').style.width=pct+'%'
  const bad=states.includes('bad')
  $('#status').textContent=bad?'Verification failed':chain.addresses?(chain.sealed?'All on Solana':'Publishing on Solana'):done===65?'Ready to run in your browser':'Checking the release'
  $('#detail').textContent=bad?'A piece differs from the expected SHA-256 hash. Reload before running LUMA.':chain.addresses?'Only matching bytes in finalized Solana accounts light up. Select a square for its transaction.':(done===65?'All 65 pieces match their hashes.':'Your browser is verifying the packed files.')+' This release has not been published to Solana Mainnet.'
  $('#replay').hidden=!!chain.addresses
  if(chain.addresses){
    $('#units').textContent='pieces on Solana'
    $('#doneLabel').textContent='on Solana'
    $('#checkLabel').textContent='confirming'
  }
  groups.forEach((g,i)=>$('#g'+i).textContent=g[3].filter(j=>states[j]==='done').length+' of '+g[3].length)
  pieces.forEach((p,i)=>{
    const b=$('#piece'+p.id)
    if(b.dataset.state===states[i])return
    b.dataset.state=states[i]
    b.className='piece '+states[i]+(selected===p.id?' selected':'')
    b.ariaLabel='Piece '+p.id+', '+p.file+', '+labels[states[i]]
    if(selected===p.id)select(selected)
  })
}
async function verify(){
  const ticket=++round
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
  states=pieces.map(()=> 'pending')
  $('#replay').disabled=true
  try{
    for(const [i,p] of pieces.entries()){
      if(round!==ticket)return
      states[i]='wait';draw()
      const raw=Uint8Array.from(atob(p.payload),c=>c.charCodeAt(0))
      const sum=await crypto.subtle.digest('SHA-256',raw)
      if(!reduce)await new Promise(r=>setTimeout(r,23))
      if(round!==ticket)return
      if(Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('')!==p.hash){states[i]='bad';break}
      states[i]='done'
    }
  }catch{states[states.indexOf('wait')]='bad'}
  $('#replay').disabled=false;draw()
}
function runner(){
  if(!files.length||states.includes('bad'))return
  modal.close()
  terminal(files,chain.sealed)
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-open]')
  if(!btn)return
  const name=btn.dataset.open
  if(name==='wallet')return wallet(show)
  if(name==='runner')return runner()
  if(name==='list'){modal.close();$('.files').scrollIntoView();return}
  const f=files.find(f=>f.name===(name==='manifest'?'manifest.json':name))
  if(f)inspect(f)
})
function renderChain(){
  if(!chain.addresses||!pieces.length)return
  round++
  states=pieces.map(p=>chain.done.includes(p.id)?'done':chain.submitted.includes(p.id)?'wait':'pending')
  draw()
}
async function poll(){
  try{
    if(hosted){chain=await json('/api/state');renderChain()}
    else chain.slot=await mainnet('getSlot',[{commitment:'finalized'}])
    if(!Number.isInteger(chain.slot)||chain.offline)throw Error()
    $('#slot').textContent='Slot '+number(chain.slot)
    last=Date.now()
    $('#age').textContent='· just checked'
    $('.dot').classList.remove('off')
  }catch{
    $('.dot').classList.add('off')
    $('#slot').textContent='Slot unavailable'
    $('#age').textContent='';last=0
  }
  setTimeout(poll,last?12000:45000)
}
setInterval(()=>{if(last)$('#age').textContent='· checked '+Math.floor((Date.now()-last)/1000)+'s ago'},1000)
async function start(){
  try{
    const data=await json(hosted?'/api/pieces':'/files/index.json')
    ;({pieces,files,root}=data)
    total=pieces.reduce((s,p)=>s+p.bytes,0)
    chain=data.status||{}
    build()
    $('#replay').onclick=verify
    if(chain.addresses)renderChain()
    else verify()
    if(location.hash==='#terminal'||location.pathname==='/terminal')runner()
  }catch(e){$('#status').textContent='Release unavailable';$('#detail').textContent='Reload to try again.';console.error(e)}
  poll()
}
start()
