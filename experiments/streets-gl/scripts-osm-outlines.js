// Dumps the OSM building outlines, and the sea and ponds, of all the prepared tiles, in the engine's order, for scripts-refine-buildings.py
// Usage: node scripts-osm-outlines.js <out.json>
const Pbf=require('pbf'),fs=require('fs');const {Tile}=require('./src/lib/tile-processing/vector/providers/pbf/vector_tile.js');
const S=40075016.68/65536,zz=n=>(n>>>1)^-(n&1),DATA='../world-data/data/cities/16';
(async()=>{const out={},jobs=[];
for(const x of fs.readdirSync(DATA))for(const f of fs.readdirSync(`${DATA}/${x}`))jobs.push([x,f.slice(0,-5)]);
await Promise.all([0,1,2,3].map(async()=>{while(jobs.length){const [x,y]=jobs.pop();const r=await fetch(`https://tiles.streets.gl/vector/16/${x}/${y}`);if(!r.ok){console.log('missing',x,y,r.status);continue}
 const t=Tile.read(new Pbf(Buffer.from(await r.arrayBuffer()))),list=[],water=[];
 for(const l of t.layers)for(const f of l.features){if(f.type!==3)continue;const g={};for(let i=0;i<f.tags.length;i+=2){const v=l.values[f.tags[i+1]];g[l.keys[f.tags[i]]]=Object.values(v).find(q=>q!==''&&q!==0&&q!==false&&q!==undefined)}
  if(g.type==='water'){let cx=0,cy=0,r=[],a=f.geometry,u=S/(l.extent-1);for(let i=0;i<a.length;){const c=a[i]&7,k=a[i]>>3;i++;if(c===7){water.push(r);r=[];continue}for(let j=0;j<k;j++){cx+=zz(a[i++]);cy+=zz(a[i++]);r.push([+(cx*u).toFixed(1),+(cy*u).toFixed(1)])}}continue}
  if(g.type!=='building')continue;
  let cx=0,cy=0,r=[],a=f.geometry,u=S/(l.extent-1),ring=[],rings=0;for(let i=0;i<a.length;){const c=a[i]&7,k=a[i]>>3;i++;if(c===7){rings++;if(rings===1)ring=r;continue}for(let j=0;j<k;j++){cx+=zz(a[i++]);cy+=zz(a[i++]);if(!rings)r.push([+(cx*u).toFixed(1),+(cy*u).toFixed(1)])}}
  list.push({r:ring.length?ring:r,h:g.height||0,l:g.levels||0,p:g.isPart?1:0,m:g.minHeight||g.minLevel||0})}
 out[x+'/'+y]=list;out['water/'+x+'/'+y]=water}}));
fs.writeFileSync(process.argv[2],JSON.stringify(out));console.log(Object.keys(out).length)})();
