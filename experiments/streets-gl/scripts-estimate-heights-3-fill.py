import json,math,numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor as G
from sklearn.model_selection import GroupKFold
from scipy.spatial import cKDTree
out=[]
d=np.load('hmpred.npz');B=json.load(open('beirut-every.json'));R=6378137;n=0
def mid(r): r=np.array(r);return (r.min(0)+r.max(0))/2
for i,p,u in zip(d['id'],d['p'],d['u']):
    if u: out.append([*mid(B[i]['r']).round(1).tolist(),round(float(p),1)]);n+=1
m=lambda la,lo:(R*math.radians(lo),R*math.log(math.tan(math.pi/4+math.radians(la)/2)))
for nm,q in dict(dahiyeh=(33.852,35.51),haret=(33.847,35.508),burj=(33.845,35.50)).items():
    k=np.hypot(*(d['c']-m(*q)).T)<400;print(nm,k.sum(),np.percentile(d['p'][k],[10,25,50,75,90]).round(1))
print('beirut filled',n)
for city,dflt in (('telaviv',15),('gaza',10)):
    B=json.load(open(city+'-every.json'));h=np.array([b['h'] for b in B],float);C=np.array([mid(b['r']) for b in B]);ge=[]
    for b in B:
        q=np.array(b['r']);q=q-q[0];a=abs(.5*np.sum(q[:-1,0]*q[1:,1]-q[1:,0]*q[:-1,1]));w=np.ptp(q,0);per=np.hypot(*np.diff(q,axis=0).T).sum();ge.append([math.sqrt(a),max(w),min(w),a/(per*per+1e-6),len(q)])
    ge=np.array(ge);k=h>0;T=cKDTree(C[k]);hk=h[k];gk=ge[k,0]
    D,I=T.query(C,k=10);self_=D[:,0]<.01
    I=np.where(self_[:,None],I[:,1:],I[:,:9]);D=np.where(self_[:,None],D[:,1:],D[:,:9])
    X=np.c_[ge,D,hk[I],gk[I],np.median(hk[I],1)];Da,_=cKDTree(C).query(C,k=6);X=np.c_[X,Da[:,1:]]
    y=h[k];Xk=X[k];g=(C[k,0]//800).astype(int)*1000+(C[k,1]//800).astype(int);P=np.zeros(len(y));mk=lambda:G(loss='absolute_error',max_iter=400,learning_rate=.06,min_samples_leaf=30)
    for tr,te in GroupKFold(4).split(Xk,y,g): P[te]=mk().fit(Xk[tr],y[tr]).predict(Xk[te])
    b=np.median(hk[I],1)[k];b3=hk[I][k][:,0]
    print(city,'known',k.sum(),'missing',(~k).sum(),'| uniform',abs(y-dflt).mean().round(2),'neighbours median',abs(y-b).mean().round(2),'model',abs(y-P).mean().round(2),'median err',np.median(abs(y-P)).round(2))
    s=ge[k,0]<9;print('  small <80m2',s.sum(),'neigh',abs(y-b)[s].mean().round(2),'model',abs(y-P)[s].mean().round(2),'| missing: small share',(ge[~k,0]<9).mean().round(2),'known small share',s.mean().round(2))
    p=np.clip(mk().fit(Xk,y).predict(X[~k]),3,120);print('  filled',np.percentile(p,[5,25,50,75,95]).round(1))
    out+=[[round(float(a),1),round(float(b),1),round(float(v),1)] for (a,b),v in zip(C[~k],p)]
json.dump(out,open('../data/estimated-heights.json','w'),separators=(',',':'));print(len(out))
