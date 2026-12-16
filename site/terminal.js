import {loadModel} from './files/engine.js'

const panel=document.querySelector('#terminal')
const q=s=>panel.querySelector(s)
const all=s=>panel.querySelectorAll(s)
const words=s=>s.toLowerCase().match(/[a-z]+/g)||[]
const range=(id,label,min,max,step,value)=>'<label>'+label+'<input id="'+id+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"><span></span></label>'
const markup=`
<div class="thead"><img src="/icon.svg" alt="" width="28"><strong>LUMA</strong><span>v1 · browser test</span><b id="ready">Loading</b><button id="leave" aria-label="Close terminal">×</button></div>
<div class="workspace">
  <section class="console">
    <div class="consolehead"><span>luma@local</span><div><button data-tab="chat" aria-pressed="true">Chat</button><button data-tab="raw" aria-pressed="false">Raw</button></div></div>
    <div class="transcript" tabindex="0">
      <div class="splash"><div class="logotype">LUMA</div><small>v1</small></div>
      <div class="boot" id="boot">Loading weights…</div>
      <p id="explain"></p>
      <div class="presets"></div>
      <div id="log" aria-live="polite"></div>
    </div>
    <form class="prompt" autocomplete="off"><span>›</span><input id="line" aria-label="Message LUMA" maxlength="280" placeholder="Ask about Solana or type /help" disabled><button type="submit" disabled>Send ↵</button></form>
    <div class="commands"><button>/help</button><button>/new</button><button>/again</button><button>/seed</button><button>/raw</button><button>/chat</button></div>
  </section>
  <aside>
    <fieldset><legend>Sampler</legend>
      ${range('temp','Temp',0,1.6,.05,.7)}
      ${range('top','Top-p',.05,1,.05,.9)}
      ${range('rep','Repeat',1,1.6,.05,1.1)}
      ${range('len','Length',1,48,1,24)}
      <label>Seed<input aria-label="Seed" id="seed" type="number" min="0" max="4294967295" step="1" placeholder="Random each run"></label>
    </fieldset>
    <fieldset class="scores"><legend>Next token</legend><div class="step"></div><div id="probs"></div></fieldset>
    <fieldset><legend>Context</legend><div id="memory"></div></fieldset>
    <fieldset><legend>Model</legend><div id="model"></div></fieldset>
  </aside>
</div>`

function sample(ranked,seen,seed){
  const temp=+q('#temp').value, penalty=+q('#rep').value
  for(const x of ranked)if(seen.includes(x.id))x.score=x.score>0?x.score/penalty:x.score*penalty
  ranked.sort((a,b)=>b.score-a.score)
  let total=0
  for(const [i,x] of ranked.entries()){
    x.prob=temp?Math.exp((x.score-ranked[0].score)/temp):Number(!i)
    total+=x.prob
  }
  let mass=0
  for(const x of ranked){
    x.prob=mass>=+q('#top').value?0:x.prob/total
    mass+=x.prob
  }
  const roll=seed/4294967296
  let cumulative=0,pick
  for(const x of ranked){
    x.prob/=mass
    cumulative+=x.prob
    if(!pick&&roll<cumulative)pick=x
  }
  return {top:ranked.slice(0,6),pick:pick||ranked[0],roll}
}
function showStep(context,r,step,vocab){
  q('.step').textContent='Step '+step+'  ·  Roll '+r.roll.toFixed(4)
  q('#probs').replaceChildren()
  for(const x of r.top){
    const row=document.createElement('div')
    row.className='prob'+(r.pick.id===x.id?' chosen':'')
    const name=document.createElement('span')
    name.textContent=x.word
    const gauge=document.createElement('b')
    gauge.style.setProperty('--pct',x.prob*100+'%')
    row.append(name,gauge,(100*x.prob).toFixed(1)+'%')
    q('#probs').append(row)
  }
  q('#memory').replaceChildren(...context.map(id=>{
    const el=document.createElement('span')
    el.textContent=id===0?'·':vocab[id]
    el.title=id?'Token '+id:'Padding'
    return el
  }))
}
async function getData(files,onchain){
  const live=onchain?await (await fetch('/api/model')).json():null
  const [weights,vocab,examples]=await Promise.all(['weights.bin','vocab.txt','topics.txt'].map(async name=>{
    const bytes=live?.[name]?Uint8Array.from(atob(live[name]),c=>c.charCodeAt(0)):new Uint8Array(await (await fetch('/files/'+name)).arrayBuffer())
    const hash=await crypto.subtle.digest('SHA-256',bytes)
    if(Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')!==files.find(f=>f.name===name).hash)throw Error('Hash mismatch')
    return name==='weights.bin'?bytes:new TextDecoder().decode(bytes)
  }))
  const model=loadModel(weights,vocab)
  return {...model,topics:examples.trim().split('\n').map(l=>l.split('|')[0].split(' ')),size:weights.length}
}
function init(model){
  let mode='chat',busy=false,last='',lastSeed
  const log=q('#log'),input=q('#line'),send=q('.prompt button'),scroll=q('.transcript')
  const {vocab,topics}=model
  const stat=(name,value)=>'<div><span>'+name+'</span><b>'+value+'</b></div>'
  const params=model.parameters.toLocaleString('en-US')
  q('#model').innerHTML=stat('Parameters',params)+stat('Vocabulary',vocab.length)+stat('Precision','int8')+stat('Weights',(model.size/1000).toFixed(1)+' KB')+stat('Runtime','Browser CPU')
  q('#boot').textContent='✓  Weights verified  ·  '+params+' parameters  ·  '+vocab.length+' tokens'
  q('#ready').textContent='Ready'
  function bottom(){scroll.scrollTop=scroll.scrollHeight}
  function message(role,text){
    const row=document.createElement('div'),user=document.createElement('b'),body=document.createElement('span')
    row.className='message '+role
    user.textContent=role
    body.textContent=text
    row.append(user,body);log.append(row);bottom()
    return body
  }
  function setMode(value){
    mode=value
    const chat=mode==='chat'
    all('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===mode)))
    q('#explain').textContent=chat?'This small model knows 25 topics. Ask about Solana, the model, or the night sky. Each turn starts fresh and stays on this device.':'Start a line of verse. LUMA predicts each new word from the last four. Adjust the sampler or set a seed to repeat a run.'
    input.placeholder=chat?'Ask about Solana…':'Start a line…'
    q('.presets').replaceChildren(...(chat?['What is a blockchain?','Who are you?','How were you trained?']:['the moon','solana is','every star']).map(t=>{
      const b=document.createElement('button');b.textContent=t;b.onclick=()=>go(t);return b
    }))
    input.focus({preventScroll:true})
  }
  function idle(){
    if(!busy&&!last)showStep([0,0,0,0],sample(model.next([0,0,0,0]),[],0),0,vocab)
  }
  all('input[type=range]').forEach(el=>{
    el.oninput=()=>{el.nextElementSibling.textContent=Number(el.value).toFixed(el.id==='len'?0:2);idle()}
    el.oninput()
  })
  function control(s){
    const [cmd,arg]=s.split(/\s+/)
    if(cmd==='/raw'||cmd==='/chat'){setMode(cmd.slice(1));return}
    if(cmd==='/new'){log.replaceChildren();last='';idle();return}
    if(cmd==='/again'){if(last)go(last);else message('info','Send a prompt first.');return}
    if(cmd==='/seed'){
      q('#seed').value=arg==='random'?'':arg??lastSeed??''
      if(!q('#seed').checkValidity())q('#seed').value=''
      message('info',q('#seed').value?'Seed locked to '+q('#seed').value:'Random seed. Type /seed 42 to lock it.');return
    }
    message('info','/new clears the chat. /raw completes a phrase. /chat answers by topic. /again repeats your last prompt. Use /seed 42 or /seed random. Select a generated word to inspect its probabilities. Topics include '+topics.map(t=>t[0]).join(', ')+'.')
  }
  function topicId(tokens){
    const hits=topics.map((keys,i)=>({i,score:keys.filter(k=>tokens.includes(k)).length}))
    const phrase=tokens.join(' ')
    if(/who are you|your name/.test(phrase))return 0
    const best=hits.sort((x,y)=>y.score-x.score||tokens.findLastIndex(t=>topics[y.i].includes(t))-tokens.findLastIndex(t=>topics[x.i].includes(t)))[0]
    return best.score?best.i:-1
  }
  async function go(value){
    const prompt=value.trim()
    if(!prompt||busy)return
    input.value=''
    if(prompt.startsWith('/')){control(prompt);return}
    const chat=mode==='chat',tokens=words(prompt),topic=topicId(tokens)
    last=prompt
    message('you',prompt)
    if(chat&&topic===-1){message('info','I don’t know that topic. Try “What is Solana?” or type /help for topics.');return}
    const context=chat?[vocab.indexOf('@'+topic),0,0,0]:[0,0,0,0,...tokens.map(t=>Math.max(0,vocab.indexOf(t)))].slice(-4)
    const out=message('luma',chat?'':prompt+' ')
    const seed=q('#seed')
    let rng=lastSeed=seed.value!==''&&seed.checkValidity()?+seed.value:crypto.getRandomValues(new Uint32Array(1))[0]
    const emitted=[],limit=+q('#len').value
    let work=0,ended=false
    busy=true;send.textContent='Stop';q('#ready').textContent='Running'
    all('aside input,[data-tab],.presets button,.commands button').forEach(e=>e.disabled=true)
    for(let step=1;step<=limit&&busy;step++){
      rng=(Math.imul(1664525,rng)+1013904223)>>>0
      const t=performance.now(),r=sample(model.next(context),emitted,rng)
      work+=performance.now()-t
      if(r.pick.id===1){ended=true;break}
      const ctx=context.slice()
      const token=document.createElement('button')
      const w=r.pick.word
      token.textContent=chat&&(step===1||w==='solana'||w==='i')?w[0].toUpperCase()+w.slice(1):w==='luma'?'LUMA':w
      token.title='Show probabilities for step '+step
      token.onclick=()=>showStep(ctx,r,step,vocab)
      token.onclick()
      if(emitted.length)out.append(' ')
      out.append(token)
      emitted.push(r.pick.id)
      context.splice(chat?1:0,1);context.push(r.pick.id)
      bottom()
      await new Promise(resolve=>setTimeout(resolve,75))
    }
    out.append(emitted.length?(ended?'.':' …'):'[end of line]')
    const foot=document.createElement('small')
    foot.textContent='Seed '+lastSeed+' · '+emitted.length+' words · '+work.toFixed(1)+' ms compute'
    out.append(foot)
    busy=false;send.textContent='Send ↵';q('#ready').textContent='Ready'
    all('aside input,[data-tab],.presets button,.commands button').forEach(e=>e.disabled=false)
    input.focus({preventScroll:true});bottom()
  }
  panel.addEventListener('close',()=>{busy=false})
  all('[data-tab]').forEach(b=>b.onclick=()=>setMode(b.dataset.tab))
  all('.commands button').forEach(b=>b.onclick=()=>go(b.textContent))
  q('.prompt').onsubmit=e=>{e.preventDefault();if(busy)busy=false;else go(input.value)}
  input.disabled=send.disabled=false
  setMode('chat')
}
export async function terminal(files,onchain){
  if(panel.childElementCount){panel.showModal();q('#line').focus({preventScroll:true});return}
  panel.innerHTML=markup
  q('.splash').prepend(document.querySelector('.mast h1').cloneNode(true))
  panel.showModal()
  q('#leave').onclick=()=>panel.close()
  try{init(await getData(files,onchain))}catch{
    q('#ready').textContent='Error'
    q('#boot').textContent='Unable to verify the model files. Reload to try again.'
  }
}
