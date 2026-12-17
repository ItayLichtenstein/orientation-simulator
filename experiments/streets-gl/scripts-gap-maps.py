# Maps of what is known and what is guessed in every city. Usage: python3 scripts-gap-maps.py <folder with *-every.json> <output folder>
import sys,json,math,numpy as np,matplotlib;matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
from matplotlib.path import Path
from matplotlib.patches import Patch
from matplotlib.lines import Line2D
he=lambda t:t[::-1]
plt.rcParams['font.family']=['Arial Hebrew','Arial']
Z=json.load(open('../data/photo-scenes.json'));R=6378137
BOX={'telaviv':(34.740,32.030,34.835,32.150),'gaza':(34.410,31.470,34.505,31.565),'beirut':(35.470,33.835,35.550,33.912)}
mx=lambda o:R*math.radians(o);my=lambda a:R*math.log(math.tan(math.pi/4+math.radians(a)/2))
N={'telaviv':'תל אביב והסביבה','gaza':'עזה','beirut':'ביירות'}
fig,ax=plt.subplots(1,3,figsize=(21,10.5));fig.patch.set_facecolor('white')
dead=json.load(open('../data/gaza-destroyed-by-date.json'))['11']
grid={}
for p in dead: grid.setdefault((int(p[0]//50),int(p[1]//50)),[]).append(p)
def destroyed(r):
    q=np.array(r);a,b=q.min(0),q.max(0);c=(a+b)/2
    for i in range(int((a[0]-6)//50),int((b[0]+6)//50)+1):
        for j in range(int((a[1]-6)//50),int((b[1]+6)//50)+1):
            for p in grid.get((i,j),[]):
                if math.hypot(p[0]-c[0],p[1]-c[1])<6 or Path(q).contains_point(p): return True
    return False
for a,(n,(w,s,e,t)) in zip(ax,BOX.items()):
    B=json.load(open(f'{sys.argv[1]}/{n}-every.json'));g={'known':[],'guess':[],'dead':[]}
    for b in B: g['dead' if n=='gaza' and destroyed(b['r']) else 'known' if b['h'] else 'guess'].append(b['r'])
    print(n,{k:len(v) for k,v in g.items()})
    for k,c in (('known','#2f7ab8'),('guess','#f0a030'),('dead','#b02a2a')): a.add_collection(PolyCollection(g[k],facecolors=c,edgecolors=c,linewidths=.25))
    for z in Z[n]:
        for r in z['rings']:
            if len(r)>80 or n!='telaviv': q=np.array(r);a.plot(q[:,0],q[:,1],color='black',lw=1.4)
    a.set_xlim(mx(w),mx(e));a.set_ylim(my(s),my(t));a.set_aspect('equal');a.set_xticks([]);a.set_yticks([]);a.set_title(he(N[n]),fontsize=22)
fig.legend(handles=[Patch(color='#2f7ab8',label=he('יש נתון גובה')),Patch(color='#f0a030',label=he('אין נתון, גובה אחיד')),Patch(color='#b02a2a',label=he('הרוס')),Line2D([],[],color='black',label=he('גבול בין צילומי לוויין'))],loc='lower center',ncol=4,fontsize=17,frameon=False)
plt.tight_layout(rect=(0,.06,1,.95));plt.savefig(sys.argv[2]+'/gap-maps.png',dpi=80)
