# Works out every multiplier by simulation. One unit U is the price's typical 15-second move.
import numpy as np, json
rng=np.random.default_rng(7);N=400_000;T=60;RTP=.95
s=rng.standard_normal((N,T+2));c=np.cumsum(s,1);p=(c[:,2:]+c[:,1:-1]+c[:,:-2])/3
d=p[:,15:]-p[:,:-15];U=d.std();x=(p-p[:,:1])/U   # x[:,k] = move k seconds after the open
x=np.concatenate([x,x[:,-1:]],1)[:,:T]
x=np.concatenate([x,-x]);n=len(x)
cap=lambda m,lo,hi:0 if m<lo else round(float(min(hi,m)),2) # 0 = not offered
hi=np.maximum.accumulate(x[:,:16],1)[:,-1];lo=-np.minimum.accumulate(x[:,:16],1)[:,-1]
K=np.arange(2,13)*.25
rng_t=[[cap(RTP/max(1e-9,((hi<u)&(lo<v)).mean()),1.05,20) for v in K] for u in K]
grid=[]
for r in range(0,5):
    row=[]
    for col in range(4):
        w=x[:,col*4:col*4+5];a=(r-.5)*.5;b=(r+.5)*.5
        P=((w.max(1)>=a)&(w.min(1)<=b)).mean();row.append(cap(RTP/P,1.05,25))
    grid.append(row)
brk=[]
for t in(.5,1.,2.):
    S=.5;w=x[:,:41];up=w>=t;dn=w<=-S
    fu=np.where(up.any(1),up.argmax(1),99);fd=np.where(dn.any(1),dn.argmax(1),99)
    win=(fu<fd).mean();ref=((fu==99)&(fd==99)).mean();brk.append([t,round((RTP-ref)/win,2),round(float(ref),3)])
print(json.dumps(dict(range=rng_t,grid=grid,brk=brk)));
