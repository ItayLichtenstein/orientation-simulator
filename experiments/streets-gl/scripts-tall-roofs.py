# Finds again where the roofs of tall buildings are in the photo. The general measurement follows the many low buildings,
# and a small error in the lean of the photo is many metres on top of a tower. Here the towers of a neighbourhood agree on
# the lean between them, and then each one finds its own place near it.
# Usage: python3 scripts-tall-roofs.py <photo cache> osm.json <out folder> [only tile x/y]   (reads ../world-data/data)
import json,glob,os,sys,math,collections,concurrent.futures as cf,multiprocessing as mp,urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage as nd
WORLD=40075016.68; PX=WORLD/2**18/256; TILE=WORLD/65536; SRC='../world-data/data'; MIN=24; M=2 # photo tiles of margin
CACHE,OSM,OUT=sys.argv[1:4] if len(sys.argv)>3 else ('','','')
def photo(rel,tx,ty):
    n=4+2*M; im=Image.new('RGB',(n*256,n*256))
    def g(p):
        x,y=tx*4-M+p[0],ty*4-M+p[1]; f=f'{CACHE}/{"" if rel=="now" else rel+"_"}18_{x}_{y}.jpg'
        if not os.path.exists(f):
            u=f'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{rel}/18/{y}/{x}' if rel!='now' else f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/{y}/{x}'
            for k in range(4):
                try: b=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}),timeout=40).read(); break
                except Exception:
                    if k==3: raise
            open(f+str(os.getpid()),'wb').write(b); os.replace(f+str(os.getpid()),f)
        return Image.open(f).convert('RGB')
    L=[(i,j) for i in range(n) for j in range(n)]
    with cf.ThreadPoolExecutor(6) as ex:
        for (i,j),t in zip(L,ex.map(g,L)): im.paste(t,(i*256,j*256))
    return im
def buildings(ds,k,osm):
    d=json.load(open(f'{SRC}/{ds}/16/{k}.json')); o=osm.get(k,[]); n0=len(o); ad=d.get('added') or []; sh=np.array(d['shift'],float).reshape(-1,2); out=[]
    for i,h in enumerate(d['height']):
        if h<0 or str(i) in d['rubble']: continue
        r=o[i]['r'] if i<n0 else ad[i-n0] if i-n0<len(ad) else None   # not the fitted outline: it was fitted at the old place
        if r and isinstance(r[0][0],list): r=r[0]
        if i<n0 and not h: h=o[i]['h'] or (o[i]['l'] or 1)*4
        if r and len(r)>3 and h>=MIN: out.append((i,h,np.array(r,float),sh[i]))
    return out
def scoremap(G,r,h):
    """How well the outline fits the photo's edges for every shift, in steps of a pixel. Returns the map and its middle"""
    n=np.roll(r,-1,0)-r; L=np.hypot(*n.T); P=[]
    for (x,y),(dx,dy),l in zip(r/PX+M*256,n/PX,L/PX):
        if l<3: continue
        t=np.arange(.5,l,1.2 if l<150 else 2.4); P.append(np.stack([x+dx*t/l,y+dy*t/l,np.full(len(t),dy/l),np.full(len(t),-dx/l)],1))
    if not P: return None
    P=np.concatenate(P); R=int(min(M*256-8,max(10,(.75*h+6)/PX)))
    if len(P)>400: P=P[::len(P)//400+1]
    s=np.arange(-R,R+1); out=np.zeros((2*R+1,2*R+1),np.float32); X=np.clip(np.rint(P[:,0]-.5).astype(int),R,G[0].shape[1]-R-1); Y=np.clip(np.rint(P[:,1]-.5).astype(int),R,G[0].shape[0]-R-1)
    for x,y,a,b in zip(X,Y,P[:,2],P[:,3]):
        out+=np.minimum(np.abs(G[0][y-R:y+R+1,x-R:x+R+1]*a+G[1][y-R:y+R+1,x-R:x+R+1]*b),1)
    return nd.gaussian_filter(out/len(X),.7),R
def job(a):
    ds,k,bl=a; tx,ty=map(int,k.split('/')); rel='64776' if ds=='cities' and 39000<=tx<=39060 else 'now'
    L=np.asarray(photo(rel,tx,ty)).astype(np.float32)@np.array([.3,.59,.11],np.float32); L=nd.gaussian_filter(L,.6); gx,gy=nd.sobel(L,1)/8,nd.sobel(L,0)/8
    # An edge counts by how it stands out around it, so that a tower in the shade is as good as one in the sun
    near=np.sqrt(nd.gaussian_filter(gx*gx+gy*gy,14))*2.2+2.5; G=(gx/near,gy/near); out=[]
    for i,h,r,s in bl:
        m=scoremap(G,r,h)
        if m: out.append((ds,k,i,h,r,s,(np.array([tx,ty])+.5)*TILE*0+np.array([tx,ty])*TILE+r.mean(0),*m))
    return out
def at(b,x,y):
    m,R=b[7],b[8]; return nd.map_coordinates(m,[np.atleast_1d(y)/PX+R,np.atleast_1d(x)/PX+R],order=1,mode='constant')
def solve(T):
    """T: towers of one set. Returns the new shift of each, and how sure it is"""
    C=np.array([b[6] for b in T]); H=np.array([b[3] for b in T]); g=np.arange(-.72,.721,.015); LX,LY=np.meshgrid(g,g,indexing='ij')
    Z=np.zeros((len(T),)+LX.shape,np.float32)
    for n,b in enumerate(T):
        v=at(b,(LX*b[3]).ravel(),(LY*b[3]).ravel()).reshape(LX.shape); Z[n]=(v-np.median(v))/(v.std()+1e-6)
    lean=np.zeros((len(T),2)); sure=np.zeros(len(T))
    for n in range(len(T)):
        d=np.hypot(*(C-C[n]).T); w=np.exp(-(d/450)**2)*np.clip(H/40,.5,2); w[d>1300]=0
        A=nd.gaussian_filter(np.tensordot(w,Z,1),1.0); k=np.unravel_index(A.argmax(),A.shape); lean[n]=g[k[0]],g[k[1]]; sure[n]=(A.max()-A.mean())/(A.std()+1e-6)
    # Each tower: along the lean it may differ (its height may be wrong), across it only a little
    out=np.zeros((len(T),2)); s=np.arange(-40,40.1,.6)
    for n,b in enumerate(T):
        l=lean[n]; q=np.hypot(*l); u=l/q if q>.02 else np.array([1.,0]); A,B=np.meshgrid(s,np.arange(-9,9.1,.6),indexing='ij')
        X=l[0]*b[3]+u[0]*A-u[1]*B; Y=l[1]*b[3]+u[1]*A+u[0]*B; v=at(b,X.ravel(),Y.ravel()).reshape(A.shape)
        p=.045*(A/(2.5+.22*q*b[3]))**2+.045*(B/(2+.02*b[3]))**2; w=v-p; k=np.unravel_index(w.argmax(),w.shape); out[n]=X[k],Y[k]
        if at(b,*b[5])[0]>v[k]*1.03: out[n]=b[5]   # the old place fits the photo better
    return out,lean,sure
def run(only=None):
    osm=json.load(open(OSM)); jobs=[]
    for ds in ('cities','gaza-after'):
        for f in sorted(glob.glob(f'{SRC}/{ds}/16/*/*.json')):
            k='/'.join(f[:-5].split('/')[-2:]); b=buildings(ds,k,osm)
            if b and (not only or k in only): jobs.append((ds,k,b))
    T=[]
    with mp.get_context('spawn').Pool(4) as p:
        for r in p.imap_unordered(job,jobs): T+=r
    T.sort(key=lambda b:b[:3]); res=[]
    for zone in (lambda b:b[0]=='gaza-after',lambda b:b[0]=='cities'): # the lean is only shared within 1.3 km anyway
        t=[b for b in T if zone(b)]
        if t: o,l,s=solve(t); res+=list(zip(t,o,l,s))
    return res
def write(a):
    """Puts the new places into one map tile, and fits the sides of the moved buildings to the photo there"""
    ds,k,moves=a; sys.argv=['',SRC,CACHE,OSM]; import importlib; R=importlib.import_module('scripts-refine-buildings')
    tx,ty=map(int,k.split('/')); f=f'{SRC}/{ds}/16/{k}.json'; d=json.load(open(f)); o=R.osm[k]; n0=len(o); ad=d.get('added') or []; outline=d.get('outline') or {}
    G=R.gradient(R.photo('64776' if ds=='cities' and 39000<=tx<=39060 else 'now',tx,ty)); sh=np.array(d['shift'],float).reshape(-1,2); px=lambda r:np.asarray(r)/PX+256; rings={}
    score=max(1.,np.mean([R.edge(G,*(R.samples(px(b['r'])+sh[i]/PX)[:,:4].T)).mean() for i,b in enumerate(o) if d['height'][i]>=0 and len(b['r'])>2 and len(R.samples(px(b['r'])))] or [1.]))
    for i,x,y in moves:
        sh[i]=x,y
        if i>=n0 or o[i]['p']: continue
        r=np.array(o[i]['r'],float); r=r[:-1] if np.hypot(*(r[0]-r[-1]))<.05 else r
        if abs(R.area(r))<40 or len(r)<3: continue
        q=(R.refine(G,px(r)+sh[i]/PX,score)-256)*PX-sh[i]; outline.pop(str(i),None)
        if np.abs(q-r).max()>.3: outline[str(i)]=R.close(q)
        rings[i]=outline.get(str(i)) or R.close(r)
    d['shift']=[round(float(v),1) for v in sh.ravel()]
    if outline: d['outline']=outline
    json.dump(d,open(f,'w'),separators=(',',':'))
    f=f'{SRC}/{ds}/targets/{k}.json'; T=json.load(open(f)); n=0
    for i,h in enumerate(d['height']): # the same order as in scripts-refine-buildings.py
        r=o[i]['r'] if i<n0 else ad[i-n0] if i-n0<len(ad) else []
        if r and isinstance(r[0][0],list): r=r[0]
        if h<0 or (i<n0 and o[i]['p']) or str(i) in d['rubble'] or len(outline.get(str(i)) or r)<3: continue
        if i in rings: T[n]['ring']=rings[i]
        n+=1
    if n!=len(T): return k,n,len(T)
    json.dump(T,open(f,'w'),separators=(',',':'))
if __name__=='__main__':
    res=run(sys.argv[4:]); move=[np.hypot(*(o-b[5])) for b,o,_,_ in res]
    print(len(res),'tall; moved by (m): median %.1f, 75%% %.1f, 90%% %.1f'%tuple(np.percentile(move,[50,75,90])),'| over 3 m:',sum(m>3 for m in move))
    json.dump([[b[0],b[1],b[2],b[3],*map(float,o),*map(float,l),float(s)] for b,o,l,s in res],open(f'{OUT}/tall.json','w'))
    by=collections.defaultdict(list)
    for (b,o,_,_),m in zip(res,move):
        if m>.8: by[b[:2]].append((b[2],float(o[0]),float(o[1])))
    with mp.get_context('spawn').Pool(4) as p: print('not written to targets:',[x for x in p.imap_unordered(write,[(*k,v) for k,v in by.items()]) if x])
