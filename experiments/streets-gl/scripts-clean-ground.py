# The photo was taken from the side, so a building in it covers the street and the low houses behind it. The place of
# every roof and of its base is known, and so is the ground between them. For each dot there this finds another place in
# the same photo, close by, that shows the same kind of ground (a road for a road). The engine takes the picture from there.
# The result holds no photo, only distances: data/<set>/ground/<x>/<y>.png, red and green = how far east and south to look
# (pixels of this map, 128 = none), blue = how much of it to use.
# A low roof can also be behind the front of a tall building. Such a roof gets its picture from a similar roof nearby: roofFrom in
# data/<set>/16/<x>/<y>.json, in the same units as shift.
# Usage: python3 scripts-clean-ground.py <photo cache> osm.json roads.json <roof maps> <set> <first tile x> <last tile x> [out folder]
import json,os,sys,importlib,multiprocessing as mp
import numpy as np
from scipy import ndimage as nd
from PIL import Image,ImageDraw
CACHE,OSM,ROADS,MAPS,DS=sys.argv[1:6]; X0,X1=int(sys.argv[6]),int(sys.argv[7])
A=sys.argv; sys.argv=['',CACHE,OSM,MAPS,DS,str(X0),str(X1)]; R=importlib.import_module('scripts-roof-places'); sys.argv=A
OUT=A[8] if len(A)>8 else f'{R.SRC}/{DS}/ground'
T,TILE,PX=R.T,R.TILE,R.PX; S=512; C=TILE/S; G=128; N=S+2*G # the map has a dot for 1.2 m, and 128 of them around the tile are also looked at
def paint(im,q,v=1,op=None): ImageDraw.Draw(im).polygon([tuple(p) for p in q/C+G],fill=v,outline=v)
def around(k,f):
    tx,ty=map(int,k.split('/'))
    for x in (tx-1,tx,tx+1):
        for y in (ty-1,ty,ty+1): yield np.array([x-tx,y-ty])*TILE,f.get(f'{x}/{y}',())
def hidden_roofs(k,B,im,P):
    """For every roof that is mostly behind something taller: the place to take its picture from"""
    from scipy.signal import fftconvolve
    al=[(o,b,n if n2==k else None) for n2,o,bl in ((n2,o,bl) for n2,(o,bl) in zip(near(k),around(k,B))) for n,b in enumerate(bl)]; steps=[]
    for m,(o,b,_) in enumerate(al):
        d=b['s']-b['z'][0]; n=int(np.hypot(*d)/C)+2; steps+=[(t*b['h'],m,b['q']+o+b['z'][0]+d*t) for t in np.linspace(0,1,n)]
    Z=Image.new('F',(N,N)); who=Image.new('I',(N,N),-1)
    for h,m,q in sorted(steps,key=lambda v:v[0]): paint(Z,q,h); paint(who,q,m)
    Z,who=np.array(Z),np.array(who); tops=Image.new('1',(N,N))
    for o,b,_ in al: paint(tops,b['q']+o+b['s'])
    H=np.array([b['h'] for _,b,_ in al]+[0.]); clear=nd.binary_erosion(np.array(tops)&(Z>H[who]-.5)&(P>.5)); out={}; l=im.mean(2)
    for m,(o,b,n) in enumerate(al):
        if n is None: continue
        im1=Image.new('1',(N,N)); paint(im1,b['q']+b['s']); M=np.array(im1); ys,xs=np.nonzero(M)
        if len(ys)<12 or ys.max()-ys.min()>110 or xs.max()-xs.min()>110: continue
        over=M&(Z>b['h']+2.5)&(who!=m); same=np.unique(who[over])
        for j in same: # the same house, twice on the map
            if np.hypot(*(al[j][1]['s']-b['s']))<.3: over&=who!=j
        share=over.sum()/M.sum()
        if share<.3: continue
        y0,x0=ys.min(),xs.min(); m0=M[y0:ys.max()+1,x0:xs.max()+1].astype(np.float32); r=60; a,c=max(0,y0-r),max(0,x0-r); w=slice(a,min(N,y0+m0.shape[0]+r)),slice(c,min(N,x0+m0.shape[1]+r)); seen=M&~over
        cost=(~clear[w]).astype(np.float32)+(np.clip(np.abs(im[w]-im[seen].mean(0)).mean(2)/60,0,1)*.3 if seen.sum()>.2*M.sum() else np.clip(l[w]-190,0,60)/60*.3); v=fftconvolve(cost,m0[::-1,::-1]/m0.sum(),'valid'); yy,xx=np.mgrid[:v.shape[0],:v.shape[1]]; v=v+np.hypot(yy+a-y0,xx+c-x0)*.002
        j=np.unravel_index(v.argmin(),v.shape)
        if v[j]<min(.45,share): out[b['i']]=[round(float(b['s'][0]+(j[1]+c-x0)*C),1),round(float(b['s'][1]+(j[0]+a-y0)*C),1)]
    return out
def near(k): tx,ty=map(int,k.split('/')); return [f'{x}/{y}' for x in (tx-1,tx,tx+1) for y in (ty-1,ty,ty+1)]
def job(a):
    k,B,roads=a; tx,ty=map(int,k.split('/')); rng=np.random.default_rng(1)
    im=np.asarray(T.photo(R.rel(k),tx,ty).resize((8*256//2,8*256//2),Image.BOX)).astype(np.float32); c=512-S//2 # two photo tiles of margin = 256 dots
    im=im[c-G:c-G+N,c-G:c-G+N]; l=im@np.array([.3,.59,.11],np.float32); P=R.roofs(k); P=np.asarray(Image.fromarray(P).resize((1024,1024),Image.BOX))[c-G:c-G+N,c-G:c-G+N]
    cover=Image.new('1',(N,N)); roof=Image.new('1',(N,N)); base=Image.new('1',(N,N)); road=Image.new('1',(N,N))
    for o,bl in around(k,B):
        for b in bl:
            q=b['q']+o; m=q.mean(0)
            if (m<-G*C-60).any() or (m>TILE+G*C+60).any(): continue
            e0=b['z'][0]; paint(base,q); paint(roof,q+b['s']); d=b['s']-e0; n=int(np.hypot(*d)/C)+2
            for t in np.linspace(0,1,n): paint(cover,q+e0+d*t)
    for o,rl in around(k,roads):
        d=ImageDraw.Draw(road)
        for r in rl:
            p=[tuple(v) for v in (np.array(r['r'],float)+o)/C+G]; w=r['w']*1.2/C
            if max(v[0] for v in p)<0 or min(v[0] for v in p)>N or max(v[1] for v in p)<0 or min(v[1] for v in p)>N: continue
            d.line(p,fill=1,width=max(2,round(w)))
            for v in p: d.ellipse([v[0]-w/2,v[1]-w/2,v[0]+w/2,v[1]+w/2],fill=1)
    cover,roof,base,road=(np.array(v) for v in (cover,roof,base,road))
    hidden=nd.binary_dilation(cover|roof,iterations=1); sea=nd.uniform_filter(l,9)<-1
    green=(2*im[...,1]-im[...,0]-im[...,2])/(im.sum(2)+20); seen=~nd.binary_dilation(hidden,iterations=1)&(P<.62)
    # What ground of this kind usually looks like here, a little to the sunny side, because the engine makes its own shadows.
    # Deep shade, a bright sheet and a lawn are bad examples
    def usual(m):
        def mean(m): w=nd.gaussian_filter(m.astype(np.float32),50)+1e-4; return np.dstack([nd.gaussian_filter(im[...,c]*m,50)/w for c in range(3)])
        a=mean(m); return .6*a+.4*mean(m&(l>a@np.array([.3,.59,.11])))
    bad={}
    for kind,m in ((1,seen&road),(0,seen&~road)):
        u=usual(m) if m.sum()>400 else np.broadcast_to(im[seen].mean(0) if seen.any() else im.mean((0,1)),im.shape); t=np.abs(im-np.clip(u,40,105)).mean(2)
        cost=(~m).astype(np.float32)*1.6+np.clip(t/45,0,1.2)*.8+np.clip(green*6-.2,0,1)*.6; bad[kind]=nd.uniform_filter(cost,7,mode='nearest')
    need=nd.binary_dilation(hidden,iterations=2)&~nd.binary_erosion(base,iterations=3); ys,xs=np.nonzero(need); kind=road[ys,xs].astype(int); Q=np.stack([bad[0],bad[1]])
    # Every dot tries the places its neighbours use, and some of its own, and keeps the best (PatchMatch)
    F=np.zeros((N,N,2),np.int16); best=np.full((N,N),9.,np.float32); RMAX=120
    def cost(dx,dy):
        x,y=xs+dx,ys+dy; ok=(x>=3)&(y>=3)&(x<N-3)&(y<N-3)&(np.abs(dx)<=RMAX)&(np.abs(dy)<=RMAX); v=np.full(len(xs),9.,np.float32); v[ok]=Q[kind[ok],y[ok],x[ok]]; return v+.0025*np.hypot(dx,dy)
    # Places are offered to blocks of dots, so that a whole piece of ground comes from one place
    H=N//8+1; by,bx=ys//8,xs//8; cur=cost(F[ys,xs,0].astype(int),F[ys,xs,1].astype(int))
    BF=np.zeros((2,H,H,2),int); BC=np.full((2,H,H),9.,np.float32); cnt=np.zeros((2,H,H)); np.add.at(cnt,(kind,by,bx),1)
    def offer(cand):
        v=cost(cand[kind,by,bx,0],cand[kind,by,bx,1]); s=np.zeros((2,H,H)); np.add.at(s,(kind,by,bx),v); s=s/np.maximum(cnt,1); rough=sum(np.minimum(np.abs(cand-np.roll(BF,r,a)).sum(-1),4)*(np.roll(BC,r,a)<9) for r,a in ((1,1),(-1,1),(1,2),(-1,2)))*.03; return s+rough
    for it in range(90):
        if it%3==0 or it<30: rad=RMAX*(.93**it) if it>=30 else RMAX; c=(BF if it>=30 else 0)+rng.integers(-int(max(rad,3)),int(max(rad,3))+1,(2,H,H,2))
        else: r,ax=((1,1),(-1,1),(1,2),(-1,2))[it%4]; c=np.roll(BF,r,ax)
        c=np.clip(c,-RMAX,RMAX); v=offer(c); w=v<BC-1e-6; BF[w]=c[w]; BC[w]=v[w]
        if it%10==9: BC=offer(BF); BC[cnt==0]=9
    F[ys,xs]=BF[kind,by,bx]; F=F[G:-G,G:-G]
    use=nd.gaussian_filter(nd.binary_dilation(hidden,iterations=1).astype(np.float32),.8); use=np.clip(use*1.25-.12,0,1)[G:-G,G:-G]*need[G:-G,G:-G]
    v=np.dstack([F[...,0]+128,F[...,1]+128,np.rint(use*255)]).astype(np.uint8); v[v[...,2]==0]=(128,128,0)
    f=f'{OUT}/{k}.png'; os.makedirs(os.path.dirname(f),exist_ok=True); Image.fromarray(v).save(f,optimize=True); return k,os.path.getsize(f),float((use>.5).mean()),float(np.mean(BC[cnt>0])),hidden_roofs(k,B,im,P)
def main():
    osm=json.load(open(OSM)); roads=json.load(open(ROADS)); K=R.tiles(); B={k:R.buildings(k,osm) for k in K}; R.leans({k:v for k,v in B.items() if v}); jobs=[]
    if os.environ.get('ONLY'): K=os.environ['ONLY'].split(',')
    for k in K:
        tx,ty=map(int,k.split('/')); near=[f'{x}/{y}' for x in (tx-1,tx,tx+1) for y in (ty-1,ty,ty+1)]
        if B[k]: jobs.append((k,{n:B[n] for n in near if n in B},{n:roads.get(n,[]) for n in near}))
    with mp.get_context('spawn').Pool(int(os.environ.get('WORKERS',3))) as p: r=list(p.imap_unordered(job,jobs))
    have=[f'{x}/{f[:-4]}' for x in sorted(os.listdir(OUT)) if x.isdigit() for f in sorted(os.listdir(f'{OUT}/{x}'))]; json.dump(have,open(f'{OUT}/index.json','w'))
    for k,*_,roofs in r if len(A)<=8 or 'roofs' in A else (): # a trial in another folder changes nothing here
        f=f'{R.SRC}/{DS}/16/{k}.json'; d=json.load(open(f)); d.pop('roofFrom',None)
        if roofs: d['roofFrom']=roofs
        json.dump(d,open(f,'w'),separators=(',',':'))
    print('hidden roofs',sum(len(x[4]) for x in r),'of',sum(len(B[x[0]]) for x in r))
    print(len(r),'tiles, MB',round(sum(x[1] for x in r)/1e6,1),'| covered %.2f'%np.mean([x[2] for x in r]),'| cost %.2f'%np.mean([x[3] for x in r]))
if __name__=='__main__': main()
