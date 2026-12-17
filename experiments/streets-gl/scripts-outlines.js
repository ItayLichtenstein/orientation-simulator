// Saves building outlines from our map tiles, with heights, for scripts-roof-lean.py
// Usage: node scripts-outlines.js <lon> <lat> <radius in tiles> <out.json> [variant]
const Pbf=require('pbf'),fs=require('fs');const {Tile}=require('./src/lib/tile-processing/vector/providers/pbf/vector_tile.js');
const [lo,la,rad,out,variant='cities']=process.argv.slice(2);const W=40075016.68,N=65536,S=W/N,zz=n=>(n>>>1)^-(n&1);
const X=Math.floor((+lo+180)/360*N),Y=Math.floor((1-Math.log(Math.tan(la*Math.PI/180)+1/Math.cos(la*Math.PI/180))/Math.PI)/2*N);
const D=JSON.parse(fs.readFileSync(`variants/${variant}/misc/heights.json`)),key=(x,y)=>Math.round(x*2)+','+Math.round(y*2),H=new Map(D.b.map(p=>[key(p[0],p[1]),p[2]]));const res=[];
for(let x=X-rad;x<=X+ +rad;x++)for(let y=Y-rad;y<=Y+ +rad;y++){const f0=`variants/cities/tiles/16/${x}/${y}`;if(!fs.existsSync(f0))continue;
 for(const l of Tile.read(new Pbf(fs.readFileSync(f0))).layers)for(const f of l.features){if(f.type!==3)continue;const g={};for(let i=0;i<f.tags.length;i+=2)g[l.keys[f.tags[i]]]=l.values[f.tags[i+1]];if(!g.type||g.type.string_value!=='building')continue;
  let cx=0,cy=0,r=[],a=f.geometry,u=S/(l.extent-1);for(let i=0;i<a.length;){const c=a[i]&7,k=a[i]>>3;i++;if(c===7)break;for(let j=0;j<k;j++){cx+=zz(a[i++]);cy+=zz(a[i++]);r.push([x*S-W/2+cx*u,W/2-y*S-cy*u])}}
  r.push(r[0]);const A=r.map(q=>q[0]),B=r.map(q=>q[1]),p=[(Math.min(...A)+Math.max(...A))/2,(Math.min(...B)+Math.max(...B))/2];let h;
  for(const dx of[0,-1,1])for(const dy of[0,-1,1]){const q=H.get((Math.round(+p[0].toFixed(1)*2)+dx)+','+(Math.round(+p[1].toFixed(1)*2)+dy));if(q!==undefined&&h===undefined)h=q}
  if(h||process.env.ALL)res.push({h:h||0,r})}}
fs.writeFileSync(out,JSON.stringify(res));console.log(out,res.length,'extent ok');
