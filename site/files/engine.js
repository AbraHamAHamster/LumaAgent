// Quantized feed-forward language model. Input data is never executed.
export function loadModel(bytes, text) {
  const vocab=text.trim().split('\n')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const [c,e,h,v]=[4,6,8,10].map(i=>view.getUint16(i,true))
  if(view.getUint32(0)!==0x4c554d31 || c!==4 || e!==8 || h!==26 || v!==vocab.length || v>4096) throw Error('Bad model header')
  let offset=12
  function matrix(length) {
    const scale=view.getFloat32(offset,true)
    offset+=4
    return Float32Array.from({length},()=>scale*view.getInt8(offset++))
  }
  const W=matrix(v*e), A=matrix(c*e*h), a=matrix(h), B=matrix(h*v), b=matrix(v)
  if(offset!==bytes.length) throw Error('Bad model size')
  function next(context) {
    const z=Float64Array.from(a), out=Float64Array.from(b)
    for(let i=0;i<c*e;i++)
      for(let j=0;j<h;j++) z[j]+=W[context[Math.floor(i/e)]*e+i%e]*A[i*h+j]
    for(let j=0;j<h;j++) {
      const n=Math.tanh(z[j])
      for(let k=1;k<v;k++) out[k]+=n*B[j*v+k]
    }
    return vocab.map((word,id)=>({word,id,score:out[id]})).slice(1).sort((x,y)=>y.score-x.score)
  }
  function complete(prompt,temperature=.86,random=Math.random) {
    const ids=(prompt.toLowerCase().match(/[a-z]+/g)||[]).map(s=>Math.max(0,vocab.indexOf(s)))
    const context=[0,0,0,0,...ids].slice(-c), generated=[]
    for(let t=0;t<20;t++) {
      const top=next(context).slice(0,14)
      const dist=top.map(x=>Math.exp((x.score-top[0].score)/Math.max(.01,temperature)))
      let sample=temperature>0 ? random()*dist.reduce((a,b)=>a+b) : 0
      const pick=top.find((_,i)=>(sample-=dist[i])<=0)||top[0]
      if(pick.id===1) break
      generated.push(pick.word)
      context.shift()
      context.push(pick.id)
    }
    return generated.join(' ')
  }
  return {next,complete,vocab,parameters:bytes.length-32}
}
