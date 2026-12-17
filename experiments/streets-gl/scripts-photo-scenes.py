# Which satellite images make up the Esri photo of each city: outlines, dates. Output: ../data/photo-scenes.json (Web Mercator)
import json,urllib.request,urllib.parse
from concurrent.futures import ThreadPoolExecutor
C={'telaviv':(34.740,32.030,34.835,32.150),'gaza':(34.410,31.470,34.505,31.565),'beirut':(35.470,33.835,35.550,33.912)}
U='https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/identify?'
def q(p,geom=False):
    a=dict(f='json',geometry=f'{p[0]},{p[1]}',geometryType='esriGeometryPoint',sr=4326,layers='all:0',tolerance=0,mapExtent=f'{p[0]-.01},{p[1]-.01},{p[0]+.01},{p[1]+.01}',imageDisplay='800,800,96',returnGeometry=str(geom).lower())
    for i in range(4):
        try: return [r for r in json.load(urllib.request.urlopen(U+urllib.parse.urlencode(a),timeout=40))['results'] if r['layerId']==0]
        except Exception as e:
            if i==3: raise
import math
R=6378137;merc=lambda x,y:[round(R*math.radians(x),1),round(R*math.log(math.tan(math.pi/4+math.radians(y)/2)),1)]
out={}
for n,(w,s,e,t) in C.items():
    N=16;P=[(w+(i+.5)*(e-w)/N,s+(j+.5)*(t-s)/N) for i in range(N) for j in range(N)]
    with ThreadPoolExecutor(5) as ex: res=list(ex.map(q,P))
    seen={}
    for p,r in zip(P,res):
        for a in r: seen.setdefault(a['attributes']['OBJECTID'],[]).append(p)
    out[n]=[]
    for o,ps in seen.items():
        r=[x for x in q(ps[0],True) if x['attributes']['OBJECTID']==o][0];A=r['attributes'];g=r['geometry'];wk=g.get('spatialReference',{}).get('wkid')
        rings=[[merc(*p[:2]) if wk==4326 else [round(p[0],1),round(p[1],1)] for p in ring] for ring in g['rings']]
        out[n].append(dict(id=o,date=A['DATE (YYYYMMDD)'],sat=A['DESCRIPTION'],level=A['MaxMapLevel'],points=len(ps),rings=rings));print(n,o,A['DATE (YYYYMMDD)'],A['DESCRIPTION'],A['MaxMapLevel'],'points',len(ps),'rings',len(rings),sum(map(len,rings)),wk)
json.dump(out,open('../data/photo-scenes.json','w'))
