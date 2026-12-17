#!/usr/bin/env python3
"""Step 3 of the daily houses: pictures of 60 houses each, to look at them one by one. The yellow number is the place in picks.json.
Usage: sheets.py clear.json folder-of-tiles output-folder"""
import json,math,sys
from PIL import Image,ImageDraw,ImageFont
from photo import px,crop
P=json.load(open(sys.argv[1])); F=ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf',19); PICK={}
def far(a,b): return math.hypot((a[0]-b[0])*111320,(a[1]-b[1])*111320*math.cos(math.radians(a[0])))
for i,v in P.items():
    got=[]
    for h in v['houses']:
        if all(far(h['t'],g['t'])>=35 for g in got): got.append(h)
    print(i,len(got)); got=got[:600]; PICK[i]=[h['n'] for h in got]
    for p in range(0,len(got),60):
        S=Image.new('RGB',(2000,1200))
        for k,h in enumerate(got[p:p+60]):
            ma,mo=h['mark']; la,lo=h['t']; cx,cy=px(ma,mo); im,x0,y0=crop(v['world']['photo'],cx,cy,64)
            if im is None: continue
            z=198/128; c=Image.fromarray(im).resize((198,198),Image.LANCZOS); d=ImageDraw.Draw(c)
            q=[px(a+ma-la,o+mo-lo) for a,o in h['poly']]; q=[((x-x0)*z,(y-y0)*z) for x,y in q]; d.line(q+q[:1],fill=(255,0,0),width=1)
            d.text((3,1),str(p+k),font=F,fill=(255,255,0),stroke_width=2,stroke_fill=(0,0,0)); S.paste(c,(k%10*200,k//10*200))
        S.save(f'{sys.argv[3]}/{i}_{p//60}.jpg',quality=90)
json.dump(PICK,open(f'{sys.argv[3]}/picks.json','w'))
