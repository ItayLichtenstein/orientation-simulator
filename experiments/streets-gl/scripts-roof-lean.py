# Measures how far roofs lean in the aerial photo, per meter of height.
# Usage: python3 scripts-roof-lean.py <buildings.json> <lon> <lat> <size in tiles> <photo: now | Wayback release> <out.json> [overlay.png]
# Output: the lean of the area, and a measured shift for every building (from scripts-outlines.js)
import sys,json,math,io,urllib.request,numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image,ImageDraw
from scipy.ndimage import gaussian_filter,map_coordinates
Z=18;W=40075016.68;T=W/2**Z;PX=T/256
PHOTO=sys.argv[5] if len(sys.argv)>5 else 'now'
def tile(x,y):
    u=f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{Z}/{y}/{x}' if PHOTO=='now' else f'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{PHOTO}/{Z}/{y}/{x}'
    return Image.open(io.BytesIO(urllib.request.urlopen(u,timeout=30).read())).convert('RGB')
def load(lon,lat,n):
    R=6378137;mx=R*math.radians(lon);my=R*math.log(math.tan(math.pi/4+math.radians(lat)/2))
    tx=int((mx+W/2)/T)-n//2;ty=int((W/2-my)/T)-n//2
    im=Image.new('RGB',(n*256,n*256))
    with ThreadPoolExecutor(8) as ex:
        for (i,j),t in zip([(i,j) for i in range(n) for j in range(n)],ex.map(lambda a:tile(tx+a[0],ty+a[1]),[(i,j) for i in range(n) for j in range(n)])): im.paste(t,(i*256,j*256))
    return im,tx*T-W/2,W/2-ty*T
def samples(blds,x0,y0,size):
    P,N,H,I=[],[],[],[]
    for b,(h,r) in enumerate(blds):
        q=np.array(r,float);q=np.c_[(q[:,0]-x0)/PX,(y0-q[:,1])/PX]
        if q.min()<40 or q.max()>size-40: continue
        for a,c in zip(q[:-1],q[1:]):
            d=c-a;L=np.hypot(*d)
            if L<6: continue
            t=np.arange(1,L-1,2)/L;P.append(a+t[:,None]*d);n=len(t)
            N.append(np.tile([-d[1]/L,d[0]/L],(n,1)));H.append(np.full(n,h));I.append(np.full(n,b))
    return [np.concatenate(v) for v in (P,N,H,I)]
def fit(gx,gy,P,N,H):
    def score(k,c):
        x=P[:,0]+c[0]+k[0]*H/PX;y=P[:,1]+c[1]+k[1]*H/PX
        g=map_coordinates(gx,[y,x],order=1)*N[:,0]+map_coordinates(gy,[y,x],order=1)*N[:,1]
        return np.abs(g).mean()
    k=np.zeros(2);c=np.zeros(2);base=score(k,c)
    best=base
    for ks,cs in ((.05,2),(.02,1),(.01,.5),(.01,.5)):
        for _ in range(2):
            s=[(score(k+ks*np.array(d),c),tuple(k+ks*np.array(d))) for d in np.ndindex(13,13) for d in [(d[0]-6,d[1]-6)]];best,kk=max(s);k=np.array(kk)
            s=[(score(k,c+cs*np.array(d)),tuple(c+cs*np.array(d))) for d in np.ndindex(7,7) for d in [(d[0]-3,d[1]-3)]];best,cc=max(s);c=np.array(cc)
    return k,c*PX,base,best
def refine(gx,gy,P,N,H,I,k,c):
    """Best small extra shift per building. Along the lean it may be large (wrong height), across it only a drawing error"""
    n=I.max()+1;cnt=np.bincount(I,minlength=n);h=np.bincount(I,H,n)/np.maximum(cnt,1)
    L=np.hypot(*k);u=k/L if L>.03 else np.array([1.,0.]);best=np.full(n,-1e9);D=np.zeros((n,2));R=14;zero=None
    sa=(1.5+.3*h*L)/PX;sb=1.5/PX
    for dx in range(-R,R+1):
        for dy in range(-R,R+1):
            if np.hypot(dx,dy)>R: continue
            x=P[:,0]+c[0]/PX+k[0]*H/PX+dx;y=P[:,1]+c[1]/PX+k[1]*H/PX+dy
            g=np.abs(map_coordinates(gx,[y,x],order=1)*N[:,0]+map_coordinates(gy,[y,x],order=1)*N[:,1])
            s=np.bincount(I,g,n)/np.maximum(cnt,1)
            if dx==dy==0: zero=s.copy()
            a=dx*u[0]+dy*u[1];b=-dx*u[1]+dy*u[0]
            s=s-1.2*((a/sa)**2+(b/sb)**2);m=s>best;best[m]=s[m];D[m]=(dx,dy)
    return D*PX,h,cnt,zero
if __name__=='__main__':
    f,lon,lat,n=sys.argv[1],float(sys.argv[2]),float(sys.argv[3]),int(sys.argv[4])
    blds=[(b['h'],b['r']) for b in json.load(open(f))]
    im,x0,y0=load(lon,lat,n);g=gaussian_filter(np.asarray(im.convert('L'),float),1);gy,gx=np.gradient(g)
    P,N,H,I=samples(blds,x0,y0,n*256)
    k,c,a,b=fit(gx,gy,P,N,H);print('buildings',len(set(I)),'lean east,south per m',k.round(3),'offset m',c.round(1),'score',round(a,2),'->',round(b,2),end=' ')
    D,h,cnt,zero=refine(gx,gy,P,N,H,I,k,c);ok=cnt>0;print('median extra shift m',np.median(np.hypot(*D[ok].T)).round(1))
    L=np.hypot(*k)
    if L>.15:
        hh=h+(D@(k/L))/L;print('height from photo vs data: corr',np.corrcoef(h[ok],hh[ok])[0,1].round(2),'median diff',np.median(hh[ok]-h[ok]).round(1))
    out=[]
    for i in np.where(ok)[0]:
        r=np.array(blds[i][1]);s=c+k*h[i]+D[i];out.append([round(float((r[:,0].min()+r[:,0].max())/2),1),round(float((r[:,1].min()+r[:,1].max())/2),1),round(float(s[0]),1),round(float(s[1]),1)])
    json.dump({'lean':[float(v) for v in k],'offset':[float(v) for v in c],'b':out},open(sys.argv[6],'w'))
    if len(sys.argv)>7:
        q=n*128-200;v=im.crop((q,q,q+400,q+400)).resize((1600,1600),3);d=ImageDraw.Draw(v)
        sh={i:c+k*h[i]+D[i] for i in np.where(ok)[0]}
        for i,(hh,r) in enumerate(blds):
            if i not in sh: continue
            z=[(((x-x0)/PX-q)*4,((y0-y)/PX-q)*4) for x,y in r];d.line(z,fill=(255,0,0),width=2);e=sh[i]/PX*4;d.line([(x+e[0],y+e[1]) for x,y in z],fill=(0,255,0),width=3)
        v.resize((1000,1000)).save(sys.argv[7])
