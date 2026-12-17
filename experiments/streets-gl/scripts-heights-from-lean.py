# Can the lean of the roofs in the photo tell how tall a building is? Checked against Beirut buildings with known heights.
import sys,json,importlib.util,numpy as np
f,folder=sys.argv[1],sys.argv[2];sys.argv=sys.argv[:1]
s=importlib.util.spec_from_file_location('l','scripts-roof-lean.py');l=importlib.util.module_from_spec(s);s.loader.exec_module(l)
B=[(b['h'],b['r']) for b in json.load(open(f))]
for lon,lat in ((35.4950,33.8930),(35.5130,33.8800)):
    im,x0,y0=l.load(lon,lat,10);g=l.gaussian_filter(np.asarray(im.convert('L'),float),1);gy,gx=np.gradient(g)
    P,N,H,I=l.samples(B,x0,y0,2560);k,c,a,b=l.fit(gx,gy,P,N,H);n=I.max()+1;cnt=np.bincount(I,minlength=n);h=np.bincount(I,H,n)/np.maximum(cnt,1);ok=cnt>12
    hs=np.arange(3,75,1.);sc=[]
    for t in hs:
        best=np.zeros(n)
        for d in (-2,0,2):   # small drawing error across the lean
            u=np.array([-k[1],k[0]])/np.hypot(*k)*d
            x=P[:,0]+(c[0]+k[0]*t)/l.PX+u[0];y=P[:,1]+(c[1]+k[1]*t)/l.PX+u[1]
            v=np.abs(l.map_coordinates(gx,[y,x],order=1)*N[:,0]+l.map_coordinates(gy,[y,x],order=1)*N[:,1]);best=np.maximum(best,np.bincount(I,v,n)/np.maximum(cnt,1))
        sc.append(best)
    sc=np.array(sc);z=(sc-sc.mean(0))/(sc.std(0)+1e-6);conf=z.max(0);A=np.bincount(I,minlength=n)
    for name,pr in (('no prior',0),('prior around 20',.5)):
        e=hs[(z-pr*((hs[:,None]-20)/15)**2).argmax(0)]
        for lab,m in (('all',ok),('clear half',ok&(conf>np.median(conf[ok]))),('tall 30+',ok&(h>30))):
            print(f'{lon} lean {np.hypot(*k):.2f} {name:16s} {lab:10s} n={m.sum():4d} mean error {np.abs(e-h)[m].mean():5.1f} (uniform 20: {np.abs(20-h)[m].mean():.1f}) median {np.median(np.abs(e-h)[m]):.1f} corr {np.corrcoef(e[m],h[m])[0,1]:.2f}')
