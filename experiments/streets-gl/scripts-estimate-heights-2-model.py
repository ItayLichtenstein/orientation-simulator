import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor as G
from sklearn.model_selection import GroupKFold
from scipy.spatial import cKDTree
d=np.load('hmfeat.npz');h=d['h'];c=d['c'];geo=d['geo'];br=d['br'];J=[20,21,22,23,0,1,2,3,4,6]
D,I=cKDTree(c).query(c,k=13);nb=np.c_[D[:,[1,4,12]],geo[I[:,1:],0].mean(1),geo[I[:,1:],0].std(1),br[I[:,1:]][:,:,[22,23,0]].mean((1,2))[:,1:12:2]]
sh=br[:,J].reshape(len(h),-1)
sets=dict(geo=geo[:,:5],geo_nb=np.c_[geo,nb],shadow=sh,lean=d['lean'],all=np.c_[geo,nb,sh,d['lean']])
k=h>0;g=(c[:,0]//700).astype(int)*1000+(c[:,1]//700).astype(int)
mk=lambda:G(loss='absolute_error',max_iter=500,learning_rate=.05,min_samples_leaf=25,l2_regularization=1,max_leaf_nodes=31)
y=h[k];print('known',k.sum(),'uniform 20: MAE',abs(y-20).mean().round(2),'median const',abs(y-np.median(y)).mean().round(2))
for n,X in sets.items():
    P=np.zeros(k.sum())
    for tr,te in GroupKFold(5).split(X[k],y,g[k]): P[te]=mk().fit(X[k][tr],y[tr]).predict(X[k][te])
    print(n,'MAE',abs(P-y).mean().round(2),'median',np.median(abs(P-y)).round(2),'corr',np.corrcoef(P,y)[0,1].round(2))
for a,b in ((0,8),(8,15),(15,25),(25,35),(35,100)):
    m=(y>=a)&(y<b);print(a,b,m.sum(),'pred median',np.median(P[m]).round(1),'MAE',abs(P-y)[m].mean().round(1),'uniform',abs(20-y)[m].mean().round(1))
X=sets['all'];s=np.sort(c[k,1]);cut=s[len(s)//5];tr=k&(c[:,1]>cut);te=k&(c[:,1]<=cut);p=mk().fit(X[tr],h[tr]).predict(X[te]);print('southern strip unseen:',te.sum(),'MAE',abs(p-h[te]).mean().round(2),'uniform',abs(20-h[te]).mean().round(2),'corr',np.corrcoef(p,h[te])[0,1].round(2))
M=mk().fit(X[k],y);pa=M.predict(X);u=~k;print('unknown',u.sum(),np.percentile(pa[u],[5,25,50,75,95]).round(1))
np.savez('hmpred.npz',p=np.clip(pa,3,90),u=u,c=c,id=d['id'],cv=P,y=y)
