# Finds the tree crowns again on the photo, without the shadows of buildings (dark and bluish, while a crown is yellowish).
# Same method as findTrees.ts, with the roofs where they stand now. Run it after scripts-roof-places.py was written.
# python3 scripts-trees.py <photo cache> osm.json <set> <x0> <x1> [out folder]; with an out folder world-data does not change
# The word "under" at the end: keep the trees as they are, and only take away those under a roof (where the old trees were right, as in Gaza 2021)
import json,math,os,sys,glob,importlib,multiprocessing as mp
import numpy as np
from PIL import Image,ImageDraw
from scipy import ndimage as nd
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
av=sys.argv; sys.argv=['x']; T=importlib.import_module('scripts-tall-roofs'); sys.argv=av
CACHE,OSM,SET=av[1],av[2],av[3]; T.CACHE=CACHE; ROOT=os.path.join(HERE,'../world-data/data',SET,'16'); PX,TT=T.PX,T.TILE
MARGIN=512; MINR,MAXR,SOLID=4,9,22; SMOOTH=6
rel=lambda x:'64776' if SET=='cities' and 39000<=x<=39060 else 'now'
osm=None
def rings(k):
    f=f'{ROOT}/{k}.json'
    if not os.path.exists(f): return
    q=json.load(open(f)); o=osm.get(k,[]); ad=q.get('added') or []; ol=q.get('outline') or {}
    for i,h in enumerate(q['height']):
        if h<0 or str(i) in q['rubble']: continue
        r=ol.get(str(i)) or (o[i]['r'] if i<len(o) else ad[i-len(o)] if i-len(o)<len(ad) else None)
        if r: yield (r[0] if isinstance(r[0][0],list) else r),q['shift'][2*i:2*i+2]
def under(k):
    """Only takes away the trees that stand on a roof in its present place"""
    tx,ty=map(int,k.split('/')); roof=roofs(tx,ty,(1536,1536)); n=lambda v:int(v/PX)+MARGIN-256; t=json.load(open(f'{ROOT}/{k}.json'))['trees']
    size=roof.shape[0]; ok=lambda x,y:not(0<=n(x)<size and 0<=n(y)<size and roof[n(y),n(x)])
    return k,[v for i in range(0,len(t),3) if ok(t[i],t[i+1]) for v in t[i:i+3]]
def roofs(tx,ty,size,margin=256):
    roof=Image.new('1',size); D=ImageDraw.Draw(roof)
    for x in range(tx-1,tx+2):
        for y in range(ty-1,ty+2):
            for ring,s in rings(f'{x}/{y}'):
                c=[(((x-tx)*TT+X+s[0])/PX+margin,((y-ty)*TT+Y+s[1])/PX+margin) for X,Y in ring]
                if len(c)>2: D.polygon(c,fill=1)
    return np.asarray(roof)
def crowns(k):
    tx,ty=map(int,k.split('/')); im=T.photo(rel(tx),tx,ty); a=np.asarray(im).astype(np.float32)
    R,G,B=(nd.gaussian_filter(a[...,c],1.6) for c in range(3)); m=np.minimum(G-R,G-B); br=.3*R+.59*G+.11*B
    green=(m>5)&(m/(R+G+B+1)>.03)&(br>18)&(br<115)
    # A shadow has the tone of the sky, and that tone differs between photos: yellowness is measured from the dark spots of this one.
    # Judged on a wider spot, because one leaf in the shade says little
    r,g,b=(nd.gaussian_filter(a[...,c],2.5) for c in range(3)); l=.3*r+.59*g+.11*b; e=2*g-r-b; dark=(l>25)&(l<40)
    sky=min(2.,float(np.percentile((r-b)[dark],20))) if dark.sum()>2000 else 2.; blue=sky<-5; yellow=r-b-sky
    leaf=(R-B-sky>4)&(2*G-R-B>(20 if blue else 13))&(yellow>4.5)
    sure=((e>24) if blue else (e/(r+g+b+1)>.13))&(yellow>5.5); clear=(e>29) if blue else (e/(r+g+b+1)>.17)
    # Nearly black crowns: far greener than a shadow of the same darkness, where the shadows are bluish
    if sky<-3: deep=(l<32)&(e>17)&(g-b>5.5)&(e/(r+g+b+1)>.38); leaf|=deep; green|=deep; sure|=deep; clear|=deep; yellow=np.where(deep,9,yellow)
    mask=nd.binary_opening(green&leaf,iterations=2); d=nd.distance_transform_edt(mask)
    whole=nd.distance_transform_edt(nd.binary_opening(green,iterations=2))>SOLID
    # Grass and water are smooth, a group of trees is not
    L=a@np.array([.3,.59,.11],np.float32); rough=nd.uniform_filter(np.sqrt(np.maximum(nd.uniform_filter(L*L,9)-nd.uniform_filter(L,9)**2,0)),31); whole&=rough<SMOOTH
    # A small green spot at the edge of a big shadow is the edge, not a tree
    shade=nd.uniform_filter(((br<62)&(yellow<4)).astype(np.float32),27); sure&=(d>=5.6)|((shade<.15)&clear)
    roof=roofs(tx,ty,im.size,MARGIN); lawn=nd.distance_transform_edt(~whole)<34 if whole.any() else np.zeros_like(roof)
    n=round(TT/PX); d=np.where(sure&~roof&~lawn,d,0); ys,xs=np.nonzero((d==nd.maximum_filter(d,5))&(d>=MINR-.6)); o=np.argsort(-d[ys,xs]); used={}; out=[]; scale=1/math.cosh((1-2*(ty+.5)/65536)*math.pi)
    for y,x in zip(ys[o],xs[o]):
        q=min(d[y,x],MAXR); cx,cy=x//20,y//20
        if any(math.hypot(x-u,y-v)<.8*(q+w) for i in (-1,0,1) for j in (-1,0,1) for u,v,w in used.get((cx+i,cy+j),())): continue
        used.setdefault((cx,cy),[]).append((x,y,q)); e,s=x-MARGIN,y-MARGIN
        if 0<=e<n and 0<=s<n: out+=[round(float(e*PX),1),round(float(s*PX),1),round(float(min(3+(q+1.5)*2*PX*scale*.75,13)),1)]
    return k,out
def start():
    global osm
    osm=json.load(open(OSM))
if __name__=='__main__':
    x0,x1=int(av[4]),int(av[5]); out=next((v for v in av[6:] if v!='under'),None); keys=[f'{x}/{os.path.basename(f)[:-5]}' for x in range(x0,x1+1) for f in sorted(glob.glob(f'{ROOT}/{x}/*.json'))]
    only=os.environ.get('ONLY'); keys=[k for k in keys if not only or k in only.split(',')]; was=now=0
    with mp.Pool(3,start) as p:
        for k,t in p.imap_unordered(under if 'under' in av else crowns,keys):
            f=f'{ROOT}/{k}.json'; q=json.load(open(f)); was+=len(q['trees'])//3; now+=len(t)//3; q['trees']=t; g=f'{out}/{SET}/16/{k}.json' if out else f
            os.makedirs(os.path.dirname(g),exist_ok=True); json.dump(q,open(g+'.tmp','w'),separators=(',',':')); os.replace(g+'.tmp',g)
    print(SET,x0,x1,len(keys),'tiles, trees',was,'->',now)
