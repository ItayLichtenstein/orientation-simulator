#!/usr/bin/env python3
"""Step 1 of the daily houses: every house of a fair size and shape in the map data of all the areas.
Usage: candidates.py pool.json"""
import json, math, pathlib, random, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import build_world_areas as B

def measure(poly,t):
    k=math.cos(math.radians(t[0]))*111320; p=[((lo-t[1])*k,(la-t[0])*111320) for la,lo in poly]
    area=abs(sum(x1*y2-x2*y1 for (x1,y1),(x2,y2) in zip(p,p[1:]+p[:1])))/2; best=None
    for i in range(0,90,3):
        c,s=math.cos(math.radians(i)),math.sin(math.radians(i)); xs=[x*c+y*s for x,y in p]; ys=[y*c-x*s for x,y in p]; w,h=max(xs)-min(xs),max(ys)-min(ys)
        if best is None or w*h<best[0]*best[1]: best=(w,h)
    return area,min(best),max(best)
out={}
for i,(name,region,lat,lon,radius,data,photo) in enumerate(B.WORLD):
    cx,cy=lon/180*B.K,math.asinh(math.tan(math.radians(lat)))/math.pi*B.K; sc=math.cos(math.radians(lat)); R=radius/sc; found=[]; al=0
    for tx in range(int((cx-R+B.K)/B.SIZE),int((cx+R+B.K)/B.SIZE)+1):
        for ty in range(int((B.K-cy-R)/B.SIZE),int((B.K-cy+R)/B.SIZE)+1):
            f=B.DATA/data/'targets'/str(tx)/f'{ty}.json'
            if not f.exists(): continue
            so=B.roof_shifts(B.DATA/data/'16'/str(tx)/f'{ty}.json')
            for b in json.loads(f.read_text()):
                r=[tuple(p) for p in b['ring']]; r=r[:-1] if r[0]==r[-1] else r
                if len(r)<3 or min(min(p) for p in r)<0 or max(max(p) for p in r)>B.SIZE: continue
                (e,s),sure=so(b['ring'],b['height']); X,Y=tx*B.SIZE-B.K,B.K-ty*B.SIZE; d,p=B.deep_point(r)
                if d*sc<4 or math.hypot(X+p[0]-cx,Y-p[1]-cy)>R: continue
                al+=1
                h={'t':B.to_ll(X+p[0],Y-p[1]),'poly':[B.to_ll(X+x,Y-y) for x,y in r],'h':b['height'],'mark':B.to_ll(X+p[0]+e,Y-p[1]-s)}
                a,n,l=measure(h['poly'],h['t'])
                if sure and 90<=a<=1500 and n>=8 and l<=60 and h['h']>=2.5: found.append(h)
    random.Random(7).shuffle(found)
    for n,h in enumerate(found): h['n']=n
    out[i]={'name':name,'world':{'set':data,'photo':photo},'houses':found}; print(i,name,al,len(found))
json.dump(out, open(sys.argv[1], 'w'), ensure_ascii=False)
