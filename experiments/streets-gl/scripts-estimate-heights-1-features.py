import sys,json,math,io,os,urllib.request,numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from scipy.ndimage import gaussian_filter,map_coordinates
from scipy.spatial import cKDTree
Z=18;W=40075016.68;T=W/2**Z;PX=T/256;R=6378137
def mc(la,lo): return R*math.radians(lo),R*math.log(math.tan(math.pi/4+math.radians(la)/2))
a=mc(33.825,35.473);b=mc(33.908,35.545)
X0,X1=int((a[0]+W/2)/T),int((b[0]+W/2)/T)+1;Y0,Y1=int((W/2-b[1])/T),int((W/2-a[1])/T)+1
print('tiles',(X1-X0)*(Y1-Y0),flush=True)
if not os.path.exists('bei.npy'):
    im=np.zeros(((Y1-Y0)*256,(X1-X0)*256),np.uint8)
    def get(k):
        x,y=k
        for _ in range(3):
            try:
                im[(y-Y0)*256:(y-Y0+1)*256,(x-X0)*256:(x-X0+1)*256]=np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{Z}/{y}/{x}',timeout=30).read())).convert('L'));return 0
            except Exception: pass
        return 1
    with ThreadPoolExecutor(8) as ex: print('failed',sum(ex.map(get,[(x,y) for x in range(X0,X1) for y in range(Y0,Y1)])))
    np.save('bei.npy',im)
im=np.load('bei.npy').astype(np.float32);g=gaussian_filter(im,1);gy,gx=np.gradient(g);loc=gaussian_filter(im,60)
B=json.load(open('beirut-every.json'));x0=X0*T-W/2;y0=W/2-Y0*T
S=lambda A,x,y:map_coordinates(A,[y,x],order=1,mode='nearest')
rows=[];
hs=np.arange(3,66,3.);ts=np.arange(2,62,3.)
dirs=[(math.sin(math.radians(q)),-math.cos(math.radians(q))) for q in range(0,360,15)]
LE=np.array([.18,-.23])
H=[];F=[];C=[];ID=[]
sc=math.cos(math.radians(33.87))
for i,b in enumerate(B):
    q=np.array(b['r']);c=q[:-1].mean(0);q=np.c_[(q[:,0]-x0)/PX,(y0-q[:,1])/PX]
    if q.min()<130 or q[:,0].max()>im.shape[1]-130 or q[:,1].max()>im.shape[0]-130: continue
    P=[];N=[]
    ar=.5*np.sum(q[:-1,0]*q[1:,1]-q[1:,0]*q[:-1,1]);s=1 if ar>0 else -1
    for u,v in zip(q[:-1],q[1:]):
        d=v-u;L=np.hypot(*d)
        if L<3: continue
        t=np.arange(1,L,2)/L;P.append(u+t[:,None]*d);N.append(np.tile([d[1]/L*s,-d[0]/L*s],(len(t),1)))
    if not P: continue
    P=np.concatenate(P);N=np.concatenate(N);f=[]
    m=abs(ar)*PX*PX*sc*sc;wh=np.ptp(q,0)*PX*sc;per=np.hypot(*np.diff(q,axis=0).T).sum()*PX*sc
    l0=S(loc,P[:,0],P[:,1]).mean()
    # lean: gradient along the outline moved as a roof of height h
    off=(LE[None]*hs[:,None])/PX
    xx=P[:,0]+off[:,:1];yy=P[:,1]+off[:,1:]
    e=np.abs(S(gx,xx,yy)*N[:,0]+S(gy,xx,yy)*N[:,1]).mean(1);f+=list((e-e.mean())/(e.std()+.3))
    # brightness just outside the walls, in every direction (shadow)
    br=[]
    for dx,dy in dirs:
        k=N[:,0]*dx+N[:,1]*dy>.35
        if k.sum()<3: br.append(np.full(len(ts),np.nan));continue
        p=P[k];br.append((S(g,p[:,0]+ts[:,None]*dx/PX/sc,p[:,1]+ts[:,None]*dy/PX/sc).mean(1)-l0)/20)
    F.append((f,np.array(br),[math.sqrt(m),max(wh),min(wh),4*math.pi*m/per**2,len(q)-1,l0]));H.append(b['h']);C.append(c);ID.append(i)
np.savez('hmfeat.npz',lean=np.array([f[0] for f in F]),br=np.array([f[1] for f in F]),geo=np.array([f[2] for f in F]),h=np.array(H),c=np.array(C),id=np.array(ID));print(len(H),(np.array(H)>0).sum())
h=np.array(H);br=np.array([f[1] for f in F]);k=(h>0)
for j in range(24):
    print(j*15,[round(float(np.nanmean(br[k&(h>35),j,t])-np.nanmean(br[k&(h>3)&(h<9),j,t])),2) for t in (1,4,7,10,14,18)])
