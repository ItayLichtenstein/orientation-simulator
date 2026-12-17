#!/usr/bin/env python3
"""Step 2 of the daily houses: keeps those whose roof is clear in the photo: bright, no tree or deep shadow on it, and real
edges along the outline. Usage: photo.py pool.json folder-of-tiles clear.json
The folder holds the zoom 18 tiles of the photo: 18_{x}_{y}.jpg for the photo of today, {photo}_18_{x}_{y}.jpg for the others."""
import json,math,os,sys,numpy as np
from functools import lru_cache
from multiprocessing import Pool
from PIL import Image,ImageDraw
from scipy import ndimage as nd
C=sys.argv[2] if len(sys.argv)>2 else 'tiles'; N=2**18
def px(la,lo): return (lo+180)/360*N*256,(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*N*256
@lru_cache(400)
def tile(rel,x,y):
    f=f'{C}/{"" if rel=="now" else rel+"_"}18_{x}_{y}.jpg'
    return np.asarray(Image.open(f).convert('RGB')) if os.path.exists(f) else None
def crop(rel,cx,cy,r):
    x0,y0=int(cx)-r,int(cy)-r; im=np.zeros((2*r,2*r,3),np.uint8)
    for x in range(x0//256,(x0+2*r)//256+1):
        for y in range(y0//256,(y0+2*r)//256+1):
            t=tile(rel,x,y)
            if t is None: return None,0,0
            a,b=x*256-x0,y*256-y0; xs,ys=max(a,0),max(b,0); xe,ye=min(a+256,2*r),min(b+256,2*r)
            if xe>xs and ye>ys: im[ys:ye,xs:xe]=t[ys-b:ye-b,xs-a:xe-a]
    return im,x0,y0
def feat(a):
    rel,h=a; la,lo=h['t']; ma,mo=h['mark']; cx,cy=px(ma,mo)
    im,x0,y0=crop(rel,cx,cy,90)
    if im is None: return None
    q=[px(p+ma-la,o+mo-lo) for p,o in h['poly']]; q=[(x-x0,y-y0) for x,y in q]
    S=3; m=Image.new('L',(180*S,180*S)); ImageDraw.Draw(m).polygon([(x*S,y*S) for x,y in q],fill=255); m=np.asarray(m.resize((180,180),Image.BOX))>127
    if m.sum()<60: return None
    f=im.astype(np.float32); L=f@np.array([.3,.59,.11],np.float32); g=np.minimum(f[...,1]-f[...,0],f[...,1]-f[...,2])
    inn=nd.binary_erosion(m,iterations=2); out=nd.binary_dilation(m,iterations=5)&~nd.binary_dilation(m,iterations=2)
    if inn.sum()<20: inn=m
    s=nd.gaussian_filter(L,1); gx,gy=nd.sobel(s,1)/8,nd.sobel(s,0)/8; e=[]
    for (x1,y1),(x2,y2) in zip(q,q[1:]+q[:1]):
        d=math.hypot(x2-x1,y2-y1)
        if d<4: continue
        nx,ny=(y2-y1)/d,-(x2-x1)/d; k=max(2,int(d)); t=np.linspace(.08,.92,k); X=x1+(x2-x1)*t; Y=y1+(y2-y1)*t
        best=0
        for o in (-1.5,0,1.5):
            v=abs(nd.map_coordinates(gx*nx+gy*ny,[Y+ny*o,X+nx*o],order=1)); best=max(best,float(np.mean(v>3)))
        e.append((d,best))
    w=sum(d for d,_ in e) or 1
    return [float(L[inn].mean()),float((L[inn]<55).mean()),float(((g>4)&(L<130))[inn].mean()),float(L[out].mean()),sum(d*b for d,b in e)/w,min([b for d,b in e if d>8] or [0]),float(L[inn].std()),float(m.sum())]
if __name__=='__main__':
    P=json.load(open(sys.argv[1]))
    for i,v in P.items():
        dense=int(i) in (2,6,7); ok=[] # Beirut and the photos of 2025 are darker
        with Pool(6) as p: F=p.map(feat,[(v['world']['photo'],h) for h in v['houses']],chunksize=40)
        for h,f in zip(v['houses'],F):
            if not f: continue
            light,dark,green,outside,edge,worst,spread,size=f
            if light>=(120 if dense else 140) and dark<=.10 and green<=.15 and light-outside>=25 and edge>=.9 and worst>=.7 and spread<=(64 if dense else 58) and size>=550: ok.append(h)
        print(i,v['name'],len(ok),'of',len(F)); v['houses']=ok
    json.dump(P,open(sys.argv[3],'w'),ensure_ascii=False)
