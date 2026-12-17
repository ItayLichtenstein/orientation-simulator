# Improves the prepared tiles after the engine's own preparation run:
#   1. Roof outlines are fitted to the photo, side by side of the building (works everywhere)
#   2. Tel Aviv: the municipality's measured outlines and heights replace the OSM ones
#   3. One high point inside a big low complex becomes a tower on top of it, not a complex of that height
#   4. Trees are found again: lawns, shade and big parks are told apart
# Usage: node scripts-osm-outlines.js osm.json; python3 scripts-refine-buildings.py <source data> <photo cache> osm.json [only tile x/y]
# The source must be the data as it was before this script ran. Writes to ../world-data/data
import json,os,sys,glob,math,urllib.request,urllib.parse,collections,concurrent.futures as cf,multiprocessing as mp
import numpy as np
from PIL import Image,ImageDraw
from scipy import ndimage as nd
SRC,CACHE,OSM=sys.argv[1:4]; OUT='../world-data/data'; WORLD=40075016.68; S=WORLD/65536; PX=WORLD/2**18/256; COS=.848
os.makedirs(CACHE,exist_ok=True)
def get(url,n=4):
    for i in range(n):
        try: return urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=40).read()
        except Exception:
            if i==n-1: raise
def photo(rel,tx,ty):
    """The map tile and one photo tile around it, zoom 18"""
    im=Image.new('RGB',(1536,1536)); L=[(i,j) for i in range(6) for j in range(6)]
    def g(p):
        x,y=tx*4-1+p[0],ty*4-1+p[1]; f=f'{CACHE}/{"" if rel=="now" else rel+"_"}18_{x}_{y}.jpg'
        if not os.path.exists(f):
            b=get(f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/{y}/{x}' if rel=='now' else f'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{rel}/18/{y}/{x}')
            open(f+str(os.getpid()),'wb').write(b); os.replace(f+str(os.getpid()),f)
        return Image.open(f).convert('RGB')
    with cf.ThreadPoolExecutor(6) as ex:
        for (i,j),t in zip(L,ex.map(g,L)): im.paste(t,(i*256,j*256))
    return im
def find_trees(im,roofs):
    """roofs: mask of roof pixels. Returns x, y, radius in pixels"""
    raw=np.asarray(im).astype(np.float32); a=np.stack([nd.gaussian_filter(raw[...,k],1.6) for k in range(3)],-1)
    R,G,B=a[...,0],a[...,1],a[...,2]; s=a.sum(-1)+1; br=a@np.array([.3,.59,.11],np.float32)
    margin=np.minimum(G-R,G-B)
    L=raw@np.array([.3,.59,.11],np.float32); hp=L-nd.gaussian_filter(L,4); rough=np.sqrt(nd.gaussian_filter(hp*hp,5))
    green=(margin>5)&(margin/s>np.interp(br,[25,50,70],[.075,.045,.032]))&(br>17)&(br<125)
    tone=nd.gaussian_filter(br,5)
    lawn=(rough/(tone+12)<.115)&(tone>52)      # smooth and light
    shade=(rough<3.2)&(tone<45)                 # smooth and dark
    mask=green&~lawn&~shade&~roofs
    mask=nd.binary_opening(mask,iterations=1)
    d=nd.distance_transform_edt(mask); top=nd.gaussian_filter(br,2.5)
    peak=((d==nd.maximum_filter(d,5))&(d>=3.8))|((top==nd.maximum_filter(top,7))&(d>=6))
    ys,xs=np.nonzero(peak); r=np.minimum(d[ys,xs],9); o=np.argsort(-(r+top[ys,xs]*.02)); grid={}; out=[]
    for k in o:
        x,y,q=int(xs[k]),int(ys[k]),float(r[k]); c=(x//20,y//20)
        if all((x-u)**2+(y-v)**2>(.8*(q+w))**2 for i in(-1,0,1) for j in(-1,0,1) for u,v,w in grid.get((c[0]+i,c[1]+j),())):
            grid.setdefault(c,[]).append((x,y,q)); out.append((x,y,q))
    return out

def gradient(im):
    L=np.asarray(im).astype(np.float32)@np.array([.3,.59,.11],np.float32)
    return nd.sobel(L,1)/8,nd.sobel(L,0)/8
def area(r):
    r=np.asarray(r); return .5*np.sum(np.roll(r[:,0],1)*r[:,1]-r[:,0]*np.roll(r[:,1],1))
def samples(r,step=1.5):
    """r in pixels. Points along the outline with the normals that point outwards"""
    r=np.asarray(r,float); n=np.roll(r,-1,0)-r; L=np.hypot(n[:,0],n[:,1]); s=np.sign(area(r)) or 1; out=[]
    for (x,y),(dx,dy),l,i in zip(r,n,L,range(len(r))):
        if l<3: continue
        t=np.arange(1,l-.5,step); out.append(np.stack([x+dx*t/l,y+dy*t/l,np.full(len(t),s*dy/l),np.full(len(t),-s*dx/l),np.full(len(t),i)],1))
    return np.concatenate(out) if out else np.zeros((0,5))
def bil(g,x,y): return nd.map_coordinates(g,[y-.5,x-.5],order=1,mode='constant')
def edge(G,x,y,nx,ny): return np.abs(bil(G[0],x,y)*nx+bil(G[1],x,y)*ny)
def find_lean(G,S,H):
    """S: all samples, H: height per sample. Shift of a roof = offset + lean * height, metres"""
    if len(S)>12000: k=np.random.RandomState(1).choice(len(S),12000,False); S,H=S[k],H[k]
    f=lambda l,o: edge(G,S[:,0]+(o[0]+l[0]*H)/PX,S[:,1]+(o[1]+l[1]*H)/PX,S[:,2],S[:,3]).mean()
    l=(0,0);o=(0,0);b=f(l,o)
    for R,q,w in[(14,.05,1),(4,.03,.7),(3,.015,.4)]:
        for which,rad,st in(('l',R,q),('o',3,w)):
            base=l if which=='l' else o
            for i in range(-rad,rad+1):
                for j in range(-rad,rad+1):
                    v=(base[0]+i*st,base[1]+j*st); c=f(v,o) if which=='l' else f(l,v)
                    if c>b:
                        b=c
                        if which=='l': l=v
                        else: o=v
    return l,o,b
def measure(G,rings,heights):
    """rings in pixels. Returns shifts in metres, lean, offset"""
    per=[samples(r) for r in rings]; S=np.concatenate(per); H=np.concatenate([np.full(len(p),h) for p,h in zip(per,heights)])
    l,o,score=find_lean(G,S,H); n=np.hypot(*l); u=(l[0]/n,l[1]/n) if n>.03 else (1,0)
    al=np.arange(-12,12.1,.5); ac=np.arange(-4,4.1,.5); A,C2=np.meshgrid(al,ac,indexing='ij'); A=A.ravel();C2=C2.ravel()
    mx=u[0]*A-u[1]*C2; my=u[1]*A+u[0]*C2; val=[]
    for p,h in zip(per,heights):
        if not len(p): val.append(None); continue
        if len(p)>250: p=p[::len(p)//250+1]
        v=edge(G,(p[:,0]+(o[0]+l[0]*h)/PX)[None]+mx[:,None]/PX,(p[:,1]+(o[1]+l[1]*h)/PX)[None]+my[:,None]/PX,p[:,2][None],p[:,3][None])
        val.append(v.mean(1)/score)
    cen=np.array([np.mean(r,0) for r in rings])*PX; start=np.zeros((len(rings),2))
    for round_ in range(2):
        ex=np.zeros((len(rings),2))
        for i,v in enumerate(val):
            if v is None: continue
            lim=1.5+.3*heights[i]*n; pen=((A-start[i,0])/lim)**2+((C2-start[i,1])/1.5)**2
            pen[np.abs(A)>max(8,lim*1.3)]=99
            k=np.argmax(v-.1*pen); ex[i]=A[k],C2[k]
        if round_==0:
            for i in range(len(rings)):
                near=np.hypot(*(cen-cen[i]).T)<120; start[i]=np.median(ex[near],0) if near.sum()>=5 else 0
    sh=np.array([[o[0]+l[0]*h+u[0]*a-u[1]*c,o[1]+l[1]*h+u[1]*a+u[0]*c] for h,(a,c) in zip(heights,ex)])
    return sh,l,o,score
def refine(G,r,score,lo=-4.5,hi=2.5,pen=.035,rounds=2):
    """Moves every side of the outline in or out (metres) to the nearest strong edge in the photo. r: shifted, pixels"""
    r=np.asarray(r,float); s=np.sign(area(r)) or 1; n=len(r); base=r.copy(); off=np.zeros(n)
    d=np.roll(r,-1,0)-r; L=np.hypot(d[:,0],d[:,1]); L[L==0]=1e-6; N=np.stack([s*d[:,1]/L,-s*d[:,0]/L],1); c=np.arange(lo,hi+.01,.25)/PX
    for i in range(n):
        if L[i]<5: continue
        t=np.arange(1.5,L[i]-1,1.); x=base[i,0]+d[i,0]/L[i]*t; y=base[i,1]+d[i,1]/L[i]*t
        gx=bil(G[0],x[None]+N[i,0]*c[:,None],y[None]+N[i,1]*c[:,None]); gy=bil(G[1],x[None]+N[i,0]*c[:,None],y[None]+N[i,1]*c[:,None])
        g=(gx*N[i,0]+gy*N[i,1]).mean(1); v=np.maximum(-g,.75*g)/score
        off[i]=c[np.argmax(v-pen*(c*PX)**2)]
    # parallel neighbours (pieces of one wall) and short sides follow the longer side next to them
    for i in range(n):
        if L[i]<5:
            off[i]=0
    P0=base+N*off[:,None]; out=[]
    for i in range(n):
        j=i-1; cr=d[j,0]*d[i,1]-d[j,1]*d[i,0]
        if abs(cr)<.2*L[i]*L[j]: out.append((base[i]+(N[j]*off[j]+N[i]*off[i])/2)); continue
        t=((P0[i,0]-P0[j,0])*d[i,1]-(P0[i,1]-P0[j,1])*d[i,0])/cr; q=P0[j]+d[j]*t
        out.append(q if np.hypot(*(q-base[i]))<9/PX*1.2 else base[i]+N[j]*off[j]+N[i]*off[i])
    out=np.array(out); a=area(out)/area(base)
    return out if .45<a<1.5 else base

def water(k):
    """The sea, ponds and pools, where nothing grows. Rings with a negative area are islands"""
    im=Image.new('1',(1536,1536)); dr=ImageDraw.Draw(im)
    for r in osm['water/'+k]: len(r)>2 and dr.polygon([tuple(p) for p in np.asarray(r)/PX+256],fill=int(area(r)>0))
    return nd.binary_dilation(np.asarray(im),iterations=5)
def mask(rings,size=1536,holes=()):
    im=Image.new('1',(size,size)); dr=ImageDraw.Draw(im)
    for r in rings: len(r)>2 and dr.polygon([tuple(p) for p in r],fill=1)
    for r in holes: len(r)>2 and dr.polygon([tuple(p) for p in r],fill=0)
    return np.asarray(im)
def simplify(r,tol=.45):
    """Douglas-Peucker on a closed ring"""
    r=np.asarray(r,float)
    if np.hypot(*(r[0]-r[-1]))<.05: r=r[:-1]
    if len(r)<5: return r
    def dp(p):
        if len(p)<3: return p
        a,b=p[0],p[-1]; d=b-a; l=np.hypot(*d) or 1e-9; e=np.abs(d[0]*(p[:,1]-a[1])-d[1]*(p[:,0]-a[0]))/l; k=int(e.argmax())
        return np.vstack([dp(p[:k+1])[:-1],dp(p[k:])]) if e[k]>tol else np.array([a,b])
    k=int(np.argmax(np.hypot(*(r-r[0]).T))); return np.vstack([dp(r[:k+1])[:-1],dp(np.vstack([r[k:],r[:1]]))[:-1]])
def close(r,outer=True):
    """Rounded, closed, in the direction the engine expects: outer rings with a positive area, holes the other way"""
    r=[[round(float(x),1),round(float(y),1)] for x,y in r]
    if (area(r)>0)!=outer: r=r[::-1]
    return r+r[:1]
def municipal():
    f='../data/telaviv-buildings-holes.json'
    if os.path.exists(f): return json.load(open(f))
    out=[]; o=0
    while True:
        q=urllib.parse.urlencode(dict(f='json',where='gova_simplex_2019>0',outSR=3857,outFields='gova_simplex_2019,min_height,dsm_mean',resultOffset=o,resultRecordCount=2000,geometryPrecision=2,orderByFields='oid_mivne'))
        j=json.loads(get('https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/513/query?'+q))['features']; o+=2000
        for z in j:
            v=z['attributes']; h=v['gova_simplex_2019']; e=(v['dsm_mean'] or 0)-(v['min_height'] or 0); h=e if h>30 and 0<e<.4*h else h; outer=[]
            for r in (z.get('geometry') or {}).get('rings') or []:
                if area(r)<0 or not outer: outer.append([r])   # Esri: outer rings are clockwise
                else: outer[-1].append(r)
            out+=[{'h':round(h,1),'r':r} for r in outer]
        if len(j)<2000: break
    json.dump(out,open(f,'w')); return out
osm=json.load(open(OSM)); towers=collections.defaultdict(list); city=collections.defaultdict(list)
def load():
    for b in municipal():
        r=[np.stack([(np.array(q)[:,0]+WORLD/2),(WORLD/2-np.array(q)[:,1])],1) for q in b['r']]; c=(r[0].min(0)+r[0].max(0))/2; t=(int(c[0]//S),int(c[1]//S))
        if b['h']<2.2 or abs(area(r[0]))*COS**2<14: continue
        lo,hi=(r[0].min(0)-30)//S,(r[0].max(0)+30)//S
        for x in range(int(lo[0]),int(hi[0])+1):
            for y in range(int(lo[1]),int(hi[1])+1): city[(x,y)].append((b['h'],[q-np.array([x,y])*S for q in r],(x,y)==t))
    for x,y,f in json.load(open('../data/gaza-floors-points.json')):
        x+=WORLD/2; y=WORLD/2-y; t=(int(x//S),int(y//S)); towers[t].append((x-t[0]*S,y-t[1]*S,f*3.1+1))
def job(a):
    ds,k=a; tx,ty=map(int,k.split('/')); d=json.load(open(f'{SRC}/{ds}/16/{k}.json')); rel='64776' if ds=='cities' and 39000<=tx<=39060 else 'now'
    im=photo(rel,tx,ty); G=gradient(im); px=lambda r:np.asarray(r)/PX+256; added=d.get('added') or []; n0=len(osm[k])
    H=d['height']; sh=np.array(d['shift'],float).reshape(-1,2); info=osm[k]+[{'r':r,'h':0,'l':0,'p':0,'m':0} for r in added]; rubble=d['rubble']; st=collections.Counter()
    mu=city.get((tx,ty),[]) ; new=[]; newh=[]; news=[]
    if len(mu)>3:
        M=mask([px(r[0]) for h,r,_ in mu]); top=np.zeros((1536,1536),np.float32)
        for h,r,_ in sorted(mu,key=lambda q:q[0]): top[mask([px(r[0])])]=h
        ms,ml,mo,msc=measure(G,[px(r[0]) for h,r,_ in mu],[h for h,r,_ in mu]); kept=np.zeros((1536,1536),bool)
        for i,b in enumerate(info):
            if H[i]<0 or len(b['r'])<3: continue
            m=mask([px(b['r'])])
            if not m.any() or (m&M).sum()/m.sum()<.3: continue
            tagged=b['h'] or b['l']*3.3
            if tagged>30 and tagged>2.2*top[m].max() and not b['p']: H[i]=round(tagged,1); kept|=m; st['new tower']+=1; continue   # built after the survey
            H[i]=-1; st['replaced']+=1
        for (h,r,mine),s in zip(mu,ms):
            if not mine: continue
            m=mask([px(r[0])])
            if m.any() and (m&kept).sum()/m.sum()>.5: continue
            q=[simplify(x) for x in r]; q=[x for x in q if len(x)>2 and abs(area(x))>12]
            if not q: continue
            new.append([close(q[0])]+[close(x,False) for x in q[1:]]); newh.append(h); news.append(s); st['municipal']+=1
    live=[i for i in range(len(info)) if H[i]>=0 and str(i) not in rubble and not info[i]['p'] and len(info[i]['r'])>2]; outline={}
    if live:
        score=max(1.,np.mean([edge(G,*(samples(px(info[i]['r'])+sh[i]/PX)[:,:4].T)).mean() for i in live if len(samples(px(info[i]['r'])))]or[1.]))
        for i in live:
            r=np.array(info[i]['r'],float)
            if np.hypot(*(r[0]-r[-1]))<.05: r=r[:-1]
            if abs(area(r))<40 or len(r)<3: continue
            h=H[i] or (info[i]['h'] or (info[i]['l'] or 1)*4)
            T=[t for t in towers.get((tx,ty),()) if 39000<=tx<=39060] if abs(area(r))*COS**2>500 else []
            f=(refine(G,px(r)+sh[i]/PX,score)-256)*PX-sh[i]
            if np.abs(f-r).max()>.3: outline[i]=close(f); st['fitted']+=1
            if T:
                m=mask([px(r)]); T=[t for t in T if 0<=t[0]<S and 0<=t[1]<S and m[int(t[1]/PX+256),int(t[0]/PX+256)]]
                v=[t[2] for t in T]
                if len(v)>1 and max(v)>1.7*np.median(v) and max(v)-np.median(v)>8:
                    H[i]=round(float(np.median(v)),1); t=max(T,key=lambda q:q[2]); a=np.roll(r,-1,0)-r; a=a[np.argmax(np.hypot(*a.T))]; a=a/np.hypot(*a)*12; b=np.array([-a[1],a[0]]); c=np.array(t[:2])
                    new.append([close([c-a-b,c+a-b,c+a+b,c-a+b])]); newh.append(round(t[2],1)); news.append(sh[i]); st['tower on complex']+=1
    A=[]
    for j,r in enumerate(added): A.append(outline.pop(n0+j,r))
    if A or new: d['added']=A+new
    d['height']=H+newh; d['shift']=[round(float(v),1) for v in np.concatenate([sh.ravel(),np.array(news,float).ravel()])]
    if outline: d['outline']=outline
    rings=[(new[i-len(info)][0] if i>=len(info) else outline.get(i) or (A[i-n0] if i>=n0 else info[i]['r'])) for i in range(len(d['height']))]
    S2=np.array(d['shift']).reshape(-1,2); hidden=[c for g in new for c in g[1:]]
    # Heights are needed for targets: untagged buildings use the tagged or usual height
    roofs=mask([px(r)+s/PX for r,s,h in zip(rings,S2,d['height']) if h>=0],holes=[px(c) for c in hidden])
    T=[(x,y,q) for x,y,q in find_trees(im,roofs|water(k)) if 256<=x<1280 and 256<=y<1280]
    d['trees']=[v for x,y,q in T for v in (round((x-256)*PX,1),round((y-256)*PX,1),round(min(3+(q+1.5)*2*PX*COS*.75,13),1))]; st['trees']=len(T)
    os.makedirs(f'{OUT}/{ds}/16/{tx}',exist_ok=True); json.dump(d,open(f'{OUT}/{ds}/16/{k}.json','w'),separators=(',',':'))
    parts=[i for i in range(len(info)) if info[i]['p']]
    T=[{'ring':[list(p) for p in r] if r[0]==r[-1] else [list(p) for p in r]+[list(r[0])],'height':h or (info[i]['h'] or (info[i]['l'] or 1)*4 if i<len(info) else 10)} for i,(r,h) in enumerate(zip(rings,d['height'])) if h>=0 and i not in parts and str(i) not in rubble and len(r)>2]
    json.dump(T,open(f'{OUT}/{ds}/targets/{k}.json','w'),separators=(',',':'))
    return st
if __name__=='__main__':
    municipal(); jobs=[(ds,'/'.join(f[:-5].split('/')[-2:])) for ds in('cities','gaza-after') for f in sorted(glob.glob(f'{SRC}/{ds}/16/*/*.json'))]
    if len(sys.argv)>4: jobs=[j for j in jobs if j[1] in sys.argv[4:]]
    total=collections.Counter()
    with mp.get_context('spawn').Pool(4,load) as p:
        for i,st in enumerate(p.imap_unordered(job,jobs)):
            total+=st
            if i%40==0: print(i,len(jobs),dict(total),flush=True)
    print('done',dict(total))
