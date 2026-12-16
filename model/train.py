"""Run with NumPy 2.3.5. Full-batch Adam, cross-entropy, int8 export."""
import os
os.environ['OPENBLAS_NUM_THREADS'] = '1'
import numpy as np
from pathlib import Path
import struct

root = Path(__file__).resolve().parent
lines = (root/'songs.txt').read_text().splitlines()
answers = [s.split('|')[1] for s in (root/'topics.txt').read_text().splitlines()]
words = ['<pad>', '<end>'] + sorted(set(' '.join(lines+answers).split()))
words += ['@'+str(i) for i in range(len(answers))]
(root/'vocab.txt').write_text('\n'.join(words)+'\n')
C, E, H, V = 4, 8, 26, len(words)
samples = []
for line in lines:
    seq = [0]*C + [words.index(w) for w in line.split()] + [1]
    samples += [seq[i:i+C+1] for i in range(len(seq)-C)]
# In chat mode the first input ID holds the topic for the whole turn.
for k, answer in enumerate(answers):
    seq = [0]*3+[words.index(w) for w in answer.split()]+[1]
    samples += [[words.index('@'+str(k))]+seq[i:i+4] for i in range(len(seq)-3)]*2
x, y = np.array(samples)[:,:C], np.array(samples)[:,C]
n = len(y)
rng = np.random.default_rng(314159)
params = [rng.normal(0, .15, size=shape) for shape in
          [(V,E),(C*E,H),(H,),(H,V),(V,)]]
m = [np.zeros_like(p) for p in params]
v = [np.zeros_like(p) for p in params]
W,A,a,B,b = params
for t in range(1, 401):
    u = W[x].reshape(n, C*E)
    z = np.tanh(u@A+a)
    logits = z@B+b
    p = np.exp(logits-logits.max(1, keepdims=True))
    p /= p.sum(1, keepdims=True)
    if t in (1, 100, 200, 400):
        print(t, 'training loss', -np.log(p[np.arange(n),y]).mean())
    p[np.arange(n),y] -= 1
    p /= n
    d = (p@B.T)*(1-z*z)
    dw = np.zeros_like(W)
    np.add.at(dw, x, (d@A.T).reshape(n,C,E))
    for i,g in enumerate([dw, u.T@d, d.sum(0), z.T@p, p.sum(0)]):
        m[i] = .9*m[i]+.1*g
        v[i] = .999*v[i]+.001*g*g
        params[i] -= .035*m[i]/(1-.9**t)/(np.sqrt(v[i]/(1-.999**t))+1e-8)
with (root/'weights.bin').open('wb') as out:
    out.write(struct.pack('<4s4H', b'LUM1', C,E,H,V))
    for tensor in params:
        scale = np.max(np.abs(tensor))/127
        out.write(struct.pack('<f', scale))
        out.write(np.rint(tensor/scale).astype('i1').tobytes())
print(sum(p.size for p in params), 'parameters,', V, 'tokens')
