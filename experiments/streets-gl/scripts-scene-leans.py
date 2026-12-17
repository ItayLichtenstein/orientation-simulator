# Measures the roof lean of every satellite image in the three cities, on a few sample squares.
# Needs: scripts-photo-scenes.py, and outlines of each city from scripts-outlines.js
# Usage: python3 scripts-scene-leans.py <folder with telaviv-all.json, gaza-all.json, beirut-all.json>
import sys,json,math,importlib.util,numpy as np
from matplotlib.path import Path
folder=sys.argv[1];sys.argv=sys.argv[:1]
s=importlib.util.spec_from_file_location('l','scripts-roof-lean.py');l=importlib.util.module_from_spec(s);s.loader.exec_module(l)
R=6378137;T=l.T;n=6
def ll(x,y): return math.degrees(x/R),math.degrees(2*math.atan(math.exp(y/R))-math.pi/2)
def rdp(p,t):
    p=np.array(p);keep=np.zeros(len(p),bool);keep[[0,len(p)//2,-1]]=True;st=[(0,len(p)//2),(len(p)//2,len(p)-1)]
    while st:
        a,b=st.pop()
        if b-a<2: continue
        d=p[b]-p[a];L=np.hypot(*d) or 1;q=p[a+1:b]-p[a];e=np.abs(d[0]*q[:,1]-d[1]*q[:,0])/L;i=e.argmax()
        if e[i]>t: keep[a+1+i]=True;st+=[(a,a+1+i),(a+1+i,b)]
    return p[keep].round(0).astype(int).tolist()
def inside(rings,c):
    m=np.zeros(len(c),bool)
    for r in rings: m^=Path(r).contains_points(c)
    return m
scenes=json.load(open('../data/photo-scenes.json'));out={}
def measure(B,C,mask,used,label):
    """Picks the square with the most buildings of this image that is far from squares already used"""
    key=np.floor(C[mask]/(T*n)).astype(int);u,cnt=np.unique(key,axis=0,return_counts=True)
    for a in cnt.argsort()[::-1]:
        if tuple(u[a]) in used: continue
        used.add(tuple(u[a]));break
    else: return None
    if cnt[a]<25: return None
    cx,cy=(u[a]+.5)*T*n;im,x0,y0=l.load(*ll(cx,cy),n);g=l.gaussian_filter(np.asarray(im.convert('L'),float),1);gy,gx=np.gradient(g)
    sel=[B[i] for i in np.where(mask&(np.abs(C-[cx,cy]).max(1)<T*n*.8))[0]]
    try: P,N,H,I=l.samples(sel,x0,y0,n*256)
    except ValueError: return None
    k,c,a0,b0=l.fit(gx,gy,P,N,H);m=int(len(set(I)));print(label,'at',[round(v,4) for v in ll(cx,cy)],'buildings',m,'lean',k.round(2),'offset',c.round(1),f'{a0:.1f}->{b0:.1f}',flush=True)
    return dict(lean=k.round(3).tolist(),offset=c.round(1).tolist(),n=m,gain=b0/a0)
for city,S in scenes.items():
    B=[(b['h'],b['r']) for b in json.load(open(f'{folder}/{city}-all.json'))];C=np.array([np.array(r)[:-1].mean(0) for _,r in B]);out[city]=[]
    for z in S:
        mask=inside(z['rings'],C);used=set();m=[q for q in (measure(B,C,mask,used,f"{city} {z['date']} {z['sat']} {z['id']}") for _ in range(2)) if q]
        out[city].append(dict(id=z['id'],date=z['date'],buildings=int(mask.sum()),samples=m,rings=[r for r in (rdp(r,4) for r in z['rings']) if len(r)>3]))
        print('  ->',z['id'],'buildings in image',int(mask.sum()))
    if city=='gaza':
        l.PHOTO='64776';used=set();out['gaza-2023']=[q for q in (measure(B,C,np.ones(len(C),bool),used,'gaza 2023') for _ in range(4)) if q]
json.dump(out,open('../data/scene-leans.json','w'))
