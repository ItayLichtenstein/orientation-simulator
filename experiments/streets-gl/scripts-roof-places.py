# Finds the roof of every building in the photo. Outlines alone often lock on the front of a building, where the windows
# make straight lines too. So a small model first learns from the photo what a roof looks like and what a front or a street
# looks like: most buildings are already marked well, and it learns from them. It never judges a tile it learned from.
# Then every outline is put where it is full of roof, with something else around it, close to where the lean of the photo
# puts a building of that height, and not on the roof of a neighbour.
# Usage: python3 scripts-roof-places.py <photo cache> osm.json <work folder> <set> <first tile x> <last tile x> [write]
import json,glob,os,sys,math,pickle,importlib,multiprocessing as mp
import numpy as np
from scipy import ndimage as nd
from scipy.signal import fftconvolve
from PIL import Image,ImageDraw
CACHE,OSM,OUT,DS=sys.argv[1:5]; X0,X1=int(sys.argv[5]),int(sys.argv[6]); WRITE='write' in sys.argv; AGAIN='again' in sys.argv # again: with the roofs that were already learned
T=importlib.import_module('scripts-tall-roofs'); T.CACHE,T.OSM=CACHE,OSM
PX,TILE,M,SRC=T.PX,T.TILE,T.M,T.SRC; N=(4+2*M)*256
def tiles(): return sorted('/'.join(f[:-5].split('/')[-2:]) for f in glob.glob(f'{SRC}/{DS}/16/*/*.json') if X0<=int(f.split('/')[-2])<=X1)
def buildings(k,osm):
    d=json.load(open(f'{SRC}/{DS}/16/{k}.json')); o=osm.get(k,[]); ad=d.get('added') or []; ol=d.get('outline') or {}; sh=np.array(d['shift'],float).reshape(-1,2); out=[]
    for i,h in enumerate(d['height']):
        if h<0 or str(i) in d['rubble']: continue
        r=o[i]['r'] if i<len(o) else ad[i-len(o)] if i-len(o)<len(ad) else None
        if r and isinstance(r[0][0],list): r=r[0]
        if i<len(o) and not h: h=o[i]['h'] or (o[i]['l'] or 1)*4
        if not r or len(r)<4: continue
        q=ol.get(str(i)) or r
        if q and isinstance(q[0][0],list): q=q[0]
        out.append(dict(i=i,h=float(h),r=np.array(r,float),q=np.array(q,float),s=sh[i].copy()))
    return out
def rel(k): return '64776' if DS=='cities' and 39000<=int(k.split('/')[0])<=39060 else 'now'
def fit_lean(P):
    """P: rows of x,y,h,sx,sy,weight. Robust shift = c + L*h"""
    w=P[:,5].copy()
    for _ in range(12):
        A=np.stack([np.ones(len(P)),P[:,2]],1)*np.sqrt(w)[:,None]; R=np.diag([.3,30.])
        z=np.linalg.solve(A.T@A+R,A.T@(P[:,3:5]*np.sqrt(w)[:,None])); e=np.hypot(*(P[:,3:5]-np.stack([np.ones(len(P)),P[:,2]],1)@z).T); w=P[:,5]/(1+(e/1.5)**2)
    return z
def leans(B):
    """For every tile: c and L from the buildings within about a kilometre"""
    al=np.array([[*(np.array(list(map(int,k.split('/'))))*TILE+b['r'].mean(0)),b['h'],*b['s'],b.get('w',1)*min(b['h'],30)/30] for k in B for b in B[k]]); out={}
    for k in B:
        c=(np.array(list(map(int,k.split('/'))))+.5)*TILE; d=np.hypot(*(al[:,:2]-c).T); m=d<1100
        if m.sum()<40: m=d<2500
        out[k]=fit_lean(np.column_stack([al[m,:5],al[m,5]*np.exp(-(d[m]/600)**2)]))
    return out
def features(k,L):
    im=np.asarray(T.photo(rel(k),*map(int,k.split('/')))).astype(np.float32); g=nd.gaussian_filter(im,(.8,.8,0)); l=g@np.array([.3,.59,.11],np.float32)
    mean=nd.gaussian_filter(l,45)+12; sd=np.sqrt(nd.gaussian_filter((l-mean)**2,45))+6; n=(l-mean)/sd; q=np.hypot(*L[1]); u=L[1]/q if q>.03 else np.array([0.,-1.]); v=np.array([-u[1],u[0]]); C=slice(M*256,(M+4)*256)
    gx,gy=nd.sobel(n,1)/8,nd.sobel(n,0)/8; gu,gv=np.abs(gx*u[0]+gy*u[1]),np.abs(gx*v[0]+gy*v[1]); F=[]
    def at(a,du,dv): x,y=(u*du+v*dv)/PX; x,y=round(x),round(y); return a[C.start+y:C.stop+y,C.start+x:C.stop+x]
    s=im.sum(2)+20; F+=[n[C,C],((im[...,0]-im[...,2])/s*3)[C,C],((2*im[...,1]-im[...,0]-im[...,2])/s*3)[C,C]]; n2=nd.gaussian_filter(n,1.6); var=np.sqrt(np.maximum(0,nd.gaussian_filter(n*n,3)-nd.gaussian_filter(n,3)**2))
    for a in (-20,-15,-11,-8,-5.5,-3.5,-1.8,1.8,3.5,5.5,8,11,15,20): F.append(at(n2,a,0))
    for b in (-9,-5,-2.5,2.5,5,9): F.append(at(n2,0,b))
    U=[nd.gaussian_filter(gu,z) for z in (1.5,4)]; V=[nd.gaussian_filter(gv,z) for z in (1.5,4)]
    for a in (-12,-6,0,6,12): F+=[at(U[1],a,0),at(V[1],a,0),at(var,a,0)]
    F+=[U[0][C,C],V[0][C,C],np.full((1024,1024),q)]
    return np.stack([f.astype(np.float32) for f in F],-1)
def paint(bl,key='s',size=N):
    im=Image.new('L',(size,size)); d=ImageDraw.Draw(im)
    for b in bl: d.polygon([tuple(p) for p in (b['q']+b[key])/PX+M*256],fill=1)
    return np.asarray(im)
def sample(a):
    k,bl,L,seed=a; F=features(k,L); y=paint(bl); r=np.random.default_rng(seed); m=slice(M*256,(M+4)*256); F=F.reshape(-1,F.shape[-1]); y=y[m,m].ravel()
    near=nd.binary_dilation(y.reshape(1024,1024),iterations=24).ravel(); a=np.flatnonzero(y); b=np.flatnonzero((y==0)&near); c=np.flatnonzero((y==0)&~near)
    i=np.concatenate([r.choice(g,min(len(g),z),replace=False) for g,z in ((a,3500),(b,3000),(c,600))]); return F[i],y[i]
def place(a):
    k,z,model=a
    f=f'{OUT}/p_{DS}_{k.replace("/","_")}.npy'
    F=features(k,z)[::2,::2]; P=model.predict_proba(F.reshape(-1,F.shape[-1]))[:,1].reshape(512,512); np.save(f,(np.repeat(np.repeat(P,2,0),2,1)*255).astype(np.uint8)) # every metre is enough
def roofs(k):
    tx,ty=map(int,k.split('/')); P=np.full((3*1024,3*1024),.4,np.float32)
    for i in range(3):
        for j in range(3):
            f=f'{OUT}/p_{DS}_{tx+i-1}_{ty+j-1}.npy'
            if os.path.exists(f): P[j*1024:(j+1)*1024,i*1024:(i+1)*1024]=np.load(f)/255
    c=1024-M*256; return P[c:c+N,c:c+N].copy()
def neighbours(B,Z):
    """Houses of one block were drawn on the map together, so what is left after the lean is alike. Sets b['near']"""
    from scipy.spatial import cKDTree
    al=[(k,b) for k in B for b in B[k]]; C=np.array([np.array(list(map(int,k.split('/'))))*TILE+b['r'].mean(0) for k,b in al]); D=np.array([b['s']-Z[k][0]-Z[k][1]*b['h'] for k,b in al]); w=np.array([b.get('w',0) for _,b in al])**2; H=np.array([b['h'] for _,b in al])
    d,j=cKDTree(C).query(C,12)
    for n,(k,b) in enumerate(al):
        m=j[n][1:]; v=w[m]*np.exp(-(d[n][1:]/28)**2)*np.exp(-((H[m]-b['h'])/8)**2); b['near']=(v[:,None]*D[m]).sum(0)/(v.sum()+.35)
def solve(a):
    k,bl,z,others=a; P=roofs(k)
    L=np.asarray(T.photo(rel(k),*map(int,k.split('/')))).astype(np.float32)@np.array([.3,.59,.11],np.float32); L=nd.gaussian_filter(L,.6); gx,gy=nd.sobel(L,1)/8,nd.sobel(L,0)/8; near=np.sqrt(nd.gaussian_filter(gx*gx+gy*gy,14))*2.2+2.5; G=(gx/near,gy/near)
    q=np.hypot(*z[1]); u=z[1]/q if q>.03 else np.array([0.,-1.]); res=[]
    claim=np.zeros((N,N),np.float32); idx=np.zeros((N,N),np.int32)
    if others is not None:
        for n,(poly,w) in enumerate(others):
            im=Image.new('L',(N,N)); pts=poly/PX+M*256; x0,y0=np.floor(pts.min(0)).astype(int); x1,y1=np.ceil(pts.max(0)).astype(int)+1; x0,y0=max(x0,0),max(y0,0); x1,y1=min(x1,N),min(y1,N)
            if x1<=x0 or y1<=y0: continue
            im=Image.new('L',(x1-x0,y1-y0)); ImageDraw.Draw(im).polygon([tuple(p-[x0,y0]) for p in pts],fill=1); m=np.asarray(im).astype(np.float32)*w; claim[y0:y1,x0:x1]+=m
    for b in bl:
        e=z[0]+z[1]*b['h']+b.get('near',0); R=int(min(M*256-8,(12+np.hypot(*e)+.45*q*b['h'])/PX)); pts=b['q']/PX; lo=np.floor(pts.min(0)).astype(int)-5; hi=np.ceil(pts.max(0)).astype(int)+5; w,h=hi-lo
        im=Image.new('L',(int(w),int(h))); ImageDraw.Draw(im).polygon([tuple(p-lo) for p in pts],fill=1); m=np.asarray(im).astype(np.float32)
        if m.sum()<12: res.append((b['i'],*b['s'],0.,0.,0.)); continue
        ring=nd.binary_dilation(m>0,iterations=4).astype(np.float32)-nd.binary_dilation(m>0,iterations=1); x0,y0=lo+M*256-R; W=slice(y0,y0+h+2*R),slice(x0,x0+w+2*R)
        if x0<0 or y0<0 or x0+w+2*R>N or y0+h+2*R>N: res.append((b['i'],*b['s'],0.,0.,0.)); continue
        Q=P[W]
        if others is not None:
            own=Image.new('L',Q.shape[::-1]); ImageDraw.Draw(own).polygon([tuple(p+M*256-[x0,y0]) for p in (b['q']+b['s'])/PX],fill=1); C=np.clip(claim[W]-np.asarray(own)*b.get('w',0),0,1); Q=Q*(1-.8*C)
        kern=m/m.sum()-.75*ring/ring.sum(); S=fftconvolve(Q,kern[::-1,::-1],'valid')
        s=T.scoremap(G,b['q'],max(b['h'],(R*PX)/.75)); E=np.zeros_like(S)
        if s: r=min(s[1],R); E[R-r:R+r+1,R-r:R+r+1]=s[0][s[1]-r:s[1]+r+1,s[1]-r:s[1]+r+1]
        yy,xx=np.mgrid[-R:R+1,-R:R+1]*PX; dx,dy=xx-e[0],yy-e[1]; A=dx*u[0]+dy*u[1]; B=-dx*u[1]+dy*u[0]
        big=min(1,m.sum()*PX*PX/120) # a small roof says little, so it follows the lean more
        pen=((A/(3+.26*q*b['h']))**2+(B/(2.6+.07*b['h']))**2)*(.05+.06*(1-big)); V=1.5*S+.6*E-pen; j=np.unravel_index(V.argmax(),V.shape); V2=V.copy(); V2[(np.hypot(xx-xx[j],yy-yy[j])<3.5)]=-9
        oy,ox=np.clip(np.rint(b['s'][::-1]/PX).astype(int)+R,0,2*R); keep=V[oy,ox]>V[j]-.012 and np.hypot(xx[j]-b['s'][0],yy[j]-b['s'][1])<2.5 # no reason to move
        if keep: j=(oy,ox)
        res.append((b['i'],*(b['s'] if keep else (xx[j],yy[j])),float(V[j]-V2.max()),float(S[j]),float(V[j]-V[oy,ox])))
    return k,res
def main():
    from sklearn.ensemble import HistGradientBoostingClassifier as H
    osm=json.load(open(OSM)); K=tiles(); B={k:buildings(k,osm) for k in K}; K=[k for k in K if B[k]]; B={k:B[k] for k in K}; del osm
    fold=lambda k:(int(k.split('/')[0])//2+int(k.split('/')[1])//2)%2; pool=mp.get_context('spawn').Pool(3)
    for b in (b for k in K for b in B[k]): b['s0']=b['s'].copy()
    for turn in ([1] if AGAIN else range(2)):
        Z=leans(B); cs=[] if AGAIN else [k for k in K if len(B[k])>15]; rng=np.random.default_rng(turn); models=[]
        for f in (() if AGAIN else (0,1)):
            t=[k for k in cs if fold(k)!=f]; rng.shuffle(t); t=t[:60]; D=pool.map(sample,[(k,[b for b in B[k] if b.get('w',1)>.25],Z[k],n) for n,k in enumerate(t)]); X=np.concatenate([d[0] for d in D]); y=np.concatenate([d[1] for d in D]); del D
            models.append(H(max_iter=220,learning_rate=.09,max_leaf_nodes=48,l2_regularization=2,min_samples_leaf=60,random_state=1).fit(X,y))
            print('turn',turn,'fold',f,len(t),'tiles',len(y),'rows',flush=True); del X,y
        for k in () if AGAIN else K: place((k,Z[k],models[fold(k)]))
        for step in range(2 if turn==0 else 4):
            oth={}
            if turn or step:
                for k in K:
                    tx,ty=map(int,k.split('/')); oth[k]=[(b['q']+b['s']+np.array([x-tx,y-ty])*TILE,b.get('w',0)) for x in (tx-1,tx,tx+1) for y in (ty-1,ty,ty+1) for b in B.get(f'{x}/{y}',())]
            Z=leans(B)
            if turn or step: neighbours(B,Z)
            for k,r in pool.imap_unordered(solve,[(k,B[k],Z[k],oth.get(k)) for k in K]):
                for b,(i,x,y,sure,fit,gain) in zip(B[k],r): b['s']=np.array([x,y]); b['w']=float(np.clip(fit*1.6,0.05,1)); b['fit']=fit; b['sure']=sure; b['gain']=gain
            al=[b for k in K for b in B[k]]; mv=np.array([np.hypot(*(b['s']-b['s0'])) for b in al]); h=np.array([b['h'] for b in al]); print('turn',turn,step,'roof fit %.3f'%np.mean([b['fit'] for b in al]),'moved >3m',(mv>3).sum(),'of',len(al),'| tall',(mv[h>=18]>3).sum(),'of',(h>=18).sum(),flush=True)
    moves={k:[(b['i'],float(b['s'][0]),float(b['s'][1])) for b in B[k] if np.hypot(*(b['s']-b['s0']))>.8] for k in K}
    json.dump(moves,open(f'{OUT}/moves_{DS}_{X0}.json','w')); print('lean',{k:np.round(Z[k],2).tolist() for k in K[::max(1,len(K)//6)]})
    if WRITE: print('not written to targets:',[x for x in pool.imap_unordered(T.write,[(DS,k,v) for k,v in moves.items() if v]) if x])
if __name__=='__main__': main()
