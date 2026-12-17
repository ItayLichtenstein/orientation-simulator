# Gaza after: which buildings were already destroyed on the day each part of the aerial photo was taken
import json,numpy as np
from matplotlib.path import Path
D=json.load(open('../data/gaza-destroyed-by-date.json'));Z=json.load(open('../data/photo-scenes.json'))['gaza']
last=np.array(D['11']);early={tuple(p) for p in D['10']};old=np.zeros(len(last),bool)
for z in Z:
    if z['date']<'20250101':
        m=np.zeros(len(last),bool)
        for r in z['rings']: m^=Path(r).contains_points(last)
        old|=m
keep=[p for p,o in zip(last.tolist(),old) if not o or tuple(p) in early]
f='variants/gaza-after/misc/heights.json';d=json.load(open(f));print('in 2024 photos',old.sum(),'of',len(last),'-> kept',len(keep));d['destroyed']=keep;d['rubble']=True;json.dump(d,open(f,'w'),separators=(',',':'))
