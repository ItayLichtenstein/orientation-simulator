# Where OSM has almost no buildings (south Lebanon), takes outlines from Microsoft Building Footprints (ODbL).
# usage: scripts-added-buildings.py <lat> <lon> <radius m> <footprint files .gz>...   writes world-data/misc/added/<x>/<y>.json
import sys,json,gzip,math,pathlib,collections
lat,lon,R=map(float,sys.argv[1:4]);K=20037508.34;S=2*K/65536;OUT=pathlib.Path(__file__).resolve().parent.parent/'world-data/misc/added'
M=lambda lo,la:(lo/180*K,math.asinh(math.tan(math.radians(la)))/math.pi*K)
cx,cy=M(lon,lat);T=collections.defaultdict(list);seen=set()
for f in sys.argv[4:]:
    for line in gzip.open(f,'rt'):
        g=json.loads(line)['geometry'];r=[M(*p) for p in g['coordinates'][0]]
        x=sum(p[0] for p in r[:-1])/(len(r)-1);y=sum(p[1] for p in r[:-1])/(len(r)-1)
        if math.hypot(x-cx,y-cy)*math.cos(math.radians(lat))>R+700 or (round(x/3),round(y/3)) in seen: continue
        seen.add((round(x/3),round(y/3)));tx,ty=int((x+K)/S),int((K-y)/S)
        q=[[round(a+K-tx*S,1),round(K-b-ty*S,1)] for a,b in r]
        if sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(q,q[1:]))<0: q.reverse()
        T[tx,ty].append(q)
for (x,y),v in T.items():
    (OUT/str(x)).mkdir(parents=True,exist_ok=True);(OUT/str(x)/f'{y}.json').write_text(json.dumps(v,separators=(',',':')))
print(len(T),'tiles',sum(map(len,T.values())),'buildings')
