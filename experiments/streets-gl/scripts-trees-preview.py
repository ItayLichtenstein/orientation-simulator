# Tries the tree detection on one map tile per city and draws what it found (same method as findTrees.ts)
import math,io,sys,concurrent.futures as cf,urllib.request
import numpy as np
from PIL import Image,ImageDraw
from scipy import ndimage as nd
def photo(rel,lat,lon,n=3):
    z=18;N=2**z;x=int((lon+180)/360*N);y=int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*N)
    im=Image.new('RGB',(n*256,n*256))
    def g(a):
        i,j=a;u=f'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y+j}/{x+i}' if rel=='now' else f'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/{rel}/{z}/{y+j}/{x+i}'
        return a,Image.open(io.BytesIO(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}),timeout=30).read())).convert('RGB')
    with cf.ThreadPoolExecutor(8) as ex:
        for (i,j),t in ex.map(g,[(i,j) for i in range(n) for j in range(n)]): im.paste(t,(i*256,j*256))
    return im
def trees(im):
    a=np.asarray(im).astype(float);a=np.stack([nd.gaussian_filter(a[...,k],1.6) for k in range(3)],-1)
    s=a.sum(-1)+1;green=(2*a[...,1]-a[...,0]-a[...,2])/s;br=a@[.3,.59,.11]
    R,G,B=a[...,0],a[...,1],a[...,2]
    margin=np.minimum(G-R,G-B);print('margin',np.round(np.percentile(margin,[50,75,90,95,99]),1))
    mask=(margin>6.5)&(margin/s>.035)&(br<115)&(br>22)
    mask=nd.binary_opening(mask,iterations=2)
    d=nd.distance_transform_edt(mask);peak=(d==nd.maximum_filter(d,5))&(d>=2.5)
    ys,xs=np.nonzero(peak);o=np.argsort(-d[ys,xs]);out=[]
    for k in o:
        r=min(d[ys[k],xs[k]],9)
        if all((xs[k]-x)**2+(ys[k]-y)**2>(0.8*(r+q))**2 for x,y,q in out): out.append((xs[k],ys[k],r))
    return out
if __name__=='__main__':
    P=[('now',32.0575,34.767),('now',32.084,34.8338),('now',33.852,35.51),('64776',31.532,34.488)]
    W=Image.new('RGB',(1536,1536));ALL=[]
    for k,(r,la,lo) in enumerate(P):
        im=photo(r,la,lo);t=trees(im);print(la,len(t));D=ImageDraw.Draw(im)
        for x,y,q in t: D.ellipse([x-q,y-q,x+q,y+q],outline=(255,40,200))
        ALL.append(im);W.paste(im,((k%2)*768,(k//2)*768))
    W=Image.new("RGB",(1600,1600));[W.paste(I.crop((200,200,600,600)).resize((800,800)),((k%2)*800,(k//2)*800)) for k,I in enumerate(ALL)];W.save(sys.argv[1],quality=88)
