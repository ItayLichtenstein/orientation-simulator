# Finds the roof of every building in the photo. Outlines alone often lock on the front of a building, where the windows
# make straight lines too. So a small model first learns from the photo what a roof looks like and what a front or a street
# looks like: most buildings are already marked well, and it learns from them. It never judges a tile it learned from.
# Then every outline is put where it is full of roof, with something else around it, close to where the lean of the photo
# puts a building of that height, and not on the roof of a neighbour.
# Usage: python3 scripts-roof-places.py <photo cache> osm.json <work folder> <set> <first tile x> <last tile x> [write] [again] [keep=.04]
# keep: how much better a new place must be. More than the usual where the places are already good (Tel Aviv: .15)
import json,glob,os,sys,math,pickle,importlib,multiprocessing as mp
import numpy as np
from scipy import ndimage as nd
from scipy.signal import fftconvolve
from PIL import Image,ImageDraw
CACHE,OSM,OUT,DS=sys.argv[1:5]; X0,X1=int(sys.argv[5]),int(sys.argv[6]); WRITE='write' in sys.argv; KEEP=float(([a[5:] for a in sys.argv if a.startswith('keep=')] or [.04])[0]); AGAIN='again' in sys.argv # again: with the roofs that were already learned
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
    # The photo is made of pieces, and the lean changes between streets. So every building also has its own, from the 60 around it
    from scipy.spatial import cKDTree
    d,j=cKDTree(al[:,:2]).query(al[:,:2],min(60,len(al))); Z0=np.array([out[k] for k in B for _ in B[k]]); h=al[j,2]; S=al[j,3:5]; w0=al[j,5]*np.exp(-(d/260)**2); X=np.stack([np.ones_like(h),h],-1); Z=Z0.copy(); ridge=np.diag([2.,500.])
    for _ in range(12):
        e=np.linalg.norm(S-X@Z,axis=-1); w=w0/(1+(e/1.5)**2); A=np.einsum('nki,nk,nkj->nij',X,w,X)+ridge; b=np.einsum('nki,nk,nkj->nij',X,w,S)+ridge@Z0; Z=np.linalg.solve(A,b)
    n=0
    for k in B:
        for b in B[k]: b['z']=Z[n]; n+=1
        t=np.array([b['z'] for b in B[k]]); v=np.array([b['h'] for b in B[k]]); out[k]=(t*v[:,None,None]).sum(0)/v.sum()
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
    al=[(k,b) for k in B for b in B[k]]; C=np.array([np.array(list(map(int,k.split('/'))))*TILE+b['r'].mean(0) for k,b in al]); D=np.array([b['s']-b['z'][0]-b['z'][1]*b['h'] for k,b in al]); w=np.array([b.get('w',0) for _,b in al])**2; H=np.array([b['h'] for _,b in al])
    d,j=cKDTree(C).query(C,12)
    for n,(k,b) in enumerate(al):
        m=j[n][1:]; v=w[m]*np.exp(-(d[n][1:]/28)**2)*np.exp(-((H[m]-b['h'])/8)**2); b['near']=(v[:,None]*D[m]).sum(0)/(v.sum()+.35)
def groups(B):
    """The map often has one building twice, or a building and its parts. Those move as one. Sets b['lead'], b['kin'], b['touch']"""
    from scipy.spatial import cKDTree
    al=[(k,n,b) for k in B for n,b in enumerate(B[k])]; off=[np.array(list(map(int,k.split('/'))))*TILE for k,_,_ in al]; pts=[]; own=[]
    for m,(k,n,b) in enumerate(al):
        b['lead']=(k,n); b['kin']=set(); b['touch']=[]; r=np.vstack([b['q'],b['q'][:1]]); d=np.diff(r,axis=0); L=np.hypot(*d.T)
        for p,e,l in zip(r,d,L): t=np.arange(0,l,1.5)/max(l,1e-6); pts.append(off[m]+p+e*t[:,None]); own.append(np.full(len(t),m))
    P=np.concatenate(pts); O=np.concatenate(own); near=cKDTree(P).query_pairs(1.8,output_type='ndarray'); near=near[O[near[:,0]]!=O[near[:,1]]]
    u,c=np.unique(np.sort(np.stack([O[near[:,0]],O[near[:,1]]],1),1),axis=0,return_counts=True); C=np.array([o+b['q'].mean(0) for o,(_,_,b) in zip(off,al)]); R=np.array([np.hypot(*(b['q']-b['q'].mean(0)).T).max() for _,_,b in al]); T2=cKDTree(C); pairs={tuple(p):int(n) for p,n in zip(u,c)}
    for m in range(len(al)): # overlapping ones, also when one is well inside the other
        for j in T2.query_ball_point(C[m],R[m]+2):
            if j!=m: pairs.setdefault((min(m,j),max(m,j)),0)
    parent=list(range(len(al)))
    def top(i):
        while parent[i]!=i: i=parent[i]
        return i
    for (i,j),n in pairs.items():
        p,q=al[i][2]['q']+off[i],al[j][2]['q']+off[j]; lo=np.maximum(p.min(0),q.min(0)); hi=np.minimum(p.max(0),q.max(0))
        x=0.
        if (hi-lo).min()>1:
            o=np.minimum(p.min(0),q.min(0)); w,h=(np.ceil(np.maximum(p.max(0),q.max(0))-o)+1).astype(int)
            if w*h>4e6: continue
            def ras(v): im=Image.new('1',(int(w),int(h))); ImageDraw.Draw(im).polygon([tuple(z) for z in v-o],fill=1); return np.asarray(im)
            a,b=ras(p),ras(q); x=(a&b).sum()/max(1,min(a.sum(),b.sum())); iou=(a&b).sum()/max(1,(a|b).sum())
        hi_,hj=al[i][2]['h'],al[j][2]['h']
        if x>.12: # one stands on the other
            al[i][2]['kin'].add(al[j][:2]); al[j][2]['kin'].add(al[i][:2])
            if iou>.6 or (x>.7 and abs(hi_-hj)<3):
                a,b=top(i),top(j)
                if a!=b: parent[b]=a
        elif n>2: al[i][2]['touch'].append((al[j][:2],n)); al[j][2]['touch'].append((al[i][:2],n))
    size=np.array([abs(np.sum(b['q'][:,0]*np.roll(b['q'][:,1],-1)-b['q'][:,1]*np.roll(b['q'][:,0],-1)))/2 for _,_,b in al]); best={}
    for i in range(len(al)):
        t=top(i)
        if t not in best or size[i]>size[best[t]]: best[t]=i
    for i in range(len(al)):
        j=best[top(i)]; al[i][2]['lead']=al[j][:2]
        if j!=i: al[j][2]['h']=max(al[j][2]['h'],al[i][2]['h']) if size[i]>.6*size[j] else al[j][2]['h']; al[j][2]['kin']|=al[i][2]['kin']|{al[i][:2]}
def raster(q,shape,x0=0,y0=0):
    """Returns the filled outline and the part of the picture it is in"""
    p=q/PX+M*256-[x0,y0]; lo=np.maximum(np.floor(p.min(0)).astype(int),0); hi=np.minimum(np.ceil(p.max(0)).astype(int)+1,shape[::-1])
    if (hi<=lo).any(): return None
    im=Image.new('L',(int(hi[0]-lo[0]),int(hi[1]-lo[1]))); ImageDraw.Draw(im).polygon([tuple(v) for v in p-lo],fill=1); return np.asarray(im).astype(np.float32),slice(lo[1],hi[1]),slice(lo[0],hi[0])
def solve(a):
    """One building after the other finds its best place, the surest first, and sees where the others already are"""
    k,bl,others=a; P=roofs(k)
    L=np.asarray(T.photo(rel(k),*map(int,k.split('/')))).astype(np.float32)@np.array([.3,.59,.11],np.float32); L=nd.gaussian_filter(L,.6); gx,gy=nd.sobel(L,1)/8,nd.sobel(L,0)/8; near=np.sqrt(nd.gaussian_filter(gx*gx+gy*gy,14))*2.2+2.5; G=(gx/near,gy/near)
    D={}; free=np.zeros((N,N),np.float32)
    for key,o in others.items():
        g=raster(o['q'],free.shape)
        if g: free[g[1:]]=np.maximum(free[g[1:]],g[0]*(o['h']+1))
    for n,b in enumerate(bl):
        if b['lead']!=(k,n): continue
        z=b['z']; q=np.hypot(*z[1]); u=z[1]/q if q>.03 else np.array([0.,-1.]); e=z[0]+z[1]*b['h']+b.get('near',0); R=int((10+.42*q*b['h'])/PX); c=np.rint(e/PX).astype(int); pts=b['q']/PX; lo=np.floor(pts.min(0)).astype(int)-5; hi=np.ceil(pts.max(0)).astype(int)+5; w,h=hi-lo; x0,y0=lo+c+M*256-R
        if x0<0 or y0<0 or x0+w+2*R>N or y0+h+2*R>N: continue
        im=Image.new('L',(int(w),int(h))); ImageDraw.Draw(im).polygon([tuple(p-lo) for p in pts],fill=1); m=np.asarray(im).astype(np.float32)
        if m.sum()<12: continue
        ring=(nd.binary_dilation(m>0,iterations=5)^nd.binary_dilation(m>0,iterations=1)).astype(np.float32); full=ring.sum(); x1,y1=lo+M*256; ring*=free[y1:y1+h,x1:x1+w]<b['h']*.6 # a roof next door says nothing
        W=slice(y0,y0+h+2*R),slice(x0,x0+w+2*R); kern=m/m.sum()-.75*ring/full; S=fftconvolve(P[W],kern[::-1,::-1],'valid').astype(np.float32); E=np.zeros_like(S); s=T.scoremap(G,b['q']+c*PX,max(0,(R*PX-5)/.75))
        if s: r=min(s[1],R); E[R-r:R+r+1,R-r:R+r+1]=s[0][s[1]-r:s[1]+r+1,s[1]-r:s[1]+r+1]
        yy,xx=np.mgrid[-R:R+1,-R:R+1]*PX; xx=xx+c[0]*PX; yy=yy+c[1]*PX; dx,dy=xx-e[0],yy-e[1]; A=dx*u[0]+dy*u[1]; B=-dx*u[1]+dy*u[0]; big=min(1,m.sum()*PX*PX/120)
        pen=((A/(3+.26*q*b['h']))**2+(B/(2.6+.07*b['h']))**2)*(.05+.06*(1-big))
        D[n]=dict(V=(1.5*S+.9*E-pen).astype(np.float32),S=S,m=m,W=W,xx=xx,yy=yy,c=c,R=R)
    pos={key:np.array(o['s']) for key,o in others.items()}; claim=np.zeros((N,N),np.float32)
    def mark(key,v):
        o=others[key]
        if o['lead']!=key: return
        g=raster(o['q']+pos[key],claim.shape)
        if g: claim[g[1:]]+=g[0]*v*o['w']
    for key in others: mark(key,1)
    last={}
    for crowd in (.3,.7,1.1,1.1): # at first they may overlap, so that a whole row can move together
        for n in sorted(D,key=lambda n:-(D[n]['V'].max())*min(1,D[n]['m'].sum()/400)):
            b,d,key=bl[n],D[n],(k,n); mark(key,-1); kin=[x for x in b['kin'] if x in others and others[x]['lead']!=key]
            for x in kin: mark(x,-1)
            V=d['V']-crowd*fftconvolve(np.clip(claim[d['W']],0,1),(d['m']/d['m'].sum())[::-1,::-1],'valid')
            for x in kin: mark(x,1)
            for x,c in b['touch']: # what is joined on the ground stays joined
                x=others[x]['lead'] if x in others else x
                if x not in others or x==key: continue
                o=others[x]; t=pos[x]+b['z'][1]*(b['h']-o['h']); g=2+.2*abs(b['h']-o['h']); V=V-.05*min(1,c/8)*o['w']*np.minimum(((d['xx']-t[0])**2+(d['yy']-t[1])**2)/g**2,5)/max(1,len(b['touch'])**.5)
            j=np.unravel_index(V.argmax(),V.shape); R=d['R']; o=np.rint(b['s0'][::-1]/PX).astype(int)-d['c'][::-1]+R; was=V[tuple(o)] if (o>=0).all() and (o<=2*R).all() else -9.
            s=b['s0'] if was>V[j]-KEEP else np.array([d['xx'][j],d['yy'][j]]); i=tuple(o) if s is b['s0'] else j; pos[key]=np.array(s); others[key]['w']=float(np.clip(d['S'][i]*1.6,.05,1)); last[n]=(*s,float(d['S'][i]),float(V[j]-was)); mark(key,1)
    return k,[last.get(n) for n in range(len(bl))]
def main():
    from sklearn.ensemble import HistGradientBoostingClassifier as H
    osm=json.load(open(OSM)); K=tiles(); B={k:buildings(k,osm) for k in K}; K=[k for k in K if B[k]]; B={k:B[k] for k in K}; del osm
    fold=lambda k:(int(k.split('/')[0])//2+int(k.split('/')[1])//2)%2; pool=mp.get_context('spawn').Pool(3)
    for b in (b for k in K for b in B[k]): b['s0']=b['s'].copy()
    groups(B)
    print('moving together',sum(b['lead']!=(k,n) for k in K for n,b in enumerate(B[k])),flush=True)
    for turn in ([1] if AGAIN else range(2)):
        Z=leans(B); cs=[] if AGAIN else [k for k in K if len(B[k])>15]; rng=np.random.default_rng(turn); models=[]
        for f in (() if AGAIN else (0,1)):
            t=[k for k in cs if fold(k)!=f]; rng.shuffle(t); t=t[:60]; D=pool.map(sample,[(k,[b for b in B[k] if b.get('w',1)>.25],Z[k],n) for n,k in enumerate(t)]); X=np.concatenate([d[0] for d in D]); y=np.concatenate([d[1] for d in D]); del D
            models.append(H(max_iter=220,learning_rate=.09,max_leaf_nodes=48,l2_regularization=2,min_samples_leaf=60,random_state=1).fit(X,y))
            print('turn',turn,'fold',f,len(t),'tiles',len(y),'rows',flush=True); del X,y
        for k in () if AGAIN else K: place((k,Z[k],models[fold(k)]))
        for step in range(2 if turn==0 and not AGAIN else 3):
            Z=leans(B); neighbours(B,Z); jobs=[]
            for k in K:
                tx,ty=map(int,k.split('/')); o={}
                for x in (tx-1,tx,tx+1):
                    for y in (ty-1,ty,ty+1):
                        for n,b in enumerate(B.get(f'{x}/{y}',())):
                            t=np.array([x-tx,y-ty])*TILE
                            if (b['q'].min(0)+t<TILE+250).all() and (b['q'].max(0)+t>-250).all(): o[(f'{x}/{y}',n)]=dict(q=b['q']+t,h=b['h'],s=b['s'],w=b.get('w',.5),lead=b['lead'])
                jobs.append((k,B[k],o))
            for k,r in pool.imap_unordered(solve,jobs):
                for b,v in zip(B[k],r):
                    if v: b['s']=np.array(v[:2]); b['fit']=v[2]; b['w']=float(np.clip(v[2]*1.6,.05,1)); b['gain']=v[3]
            for k in K:
                for n,b in enumerate(B[k]):
                    t,m=b['lead']; l=B[t][m]
                    if l is not b: b['s'],b['w'],b['fit']=l['s'].copy(),l.get('w',.05),l.get('fit',0)
            al=[b for k in K for b in B[k]]; mv=np.array([np.hypot(*(b['s']-b['s0'])) for b in al]); h=np.array([b['h'] for b in al]); print('turn',turn,step,'roof fit %.3f'%np.mean([b.get('fit',0) for b in al]),'moved >3m',(mv>3).sum(),'of',len(al),'| tall',(mv[h>=18]>3).sum(),'of',(h>=18).sum(),flush=True)
    moves={k:[(b['i'],float(b['s'][0]),float(b['s'][1])) for b in B[k] if np.hypot(*(b['s']-b['s0']))>.8] for k in K}
    json.dump(moves,open(f'{OUT}/moves_{DS}_{X0}.json','w')); print('lean',{k:np.round(Z[k],2).tolist() for k in K[::max(1,len(K)//6)]})
    if WRITE: print('not written to targets:',[x for x in pool.imap_unordered(T.write,[(DS,k,v) for k,v in moves.items() if v]) if x])
if __name__=='__main__': main()
