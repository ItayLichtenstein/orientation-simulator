// Dumps the OSM roads of all the prepared tiles, with their width, for scripts-clean-ground.py
// Usage: node scripts-osm-roads.js <out.json>
const Pbf=require('pbf'),fs=require('fs');const {Tile}=require('./src/lib/tile-processing/vector/providers/pbf/vector_tile.js');
const S=40075016.68/65536,zz=n=>(n>>>1)^-(n&1),DATA='../world-data/data/cities/16',TILES='variants/cities/tiles/16';
// Width with the sidewalks, in meters. Anything else is a path, and looks like the ground around it
const WIDTH={motorway:12,trunk:11,primary:11,secondary:10,tertiary:9,motorway_link:7,trunk_link:7,primary_link:7,secondary_link:7,tertiary_link:7,unclassified:8,residential:8,living_street:7,service:5,busway:7};
(async()=>{const out={};
for(const x of fs.readdirSync(DATA))for(const f of fs.readdirSync(`${DATA}/${x}`)){const y=f.slice(0,-5),p=`${TILES}/${x}/${y}`;let body;if(fs.existsSync(p))body=fs.readFileSync(p);else{const r=await fetch(`https://tiles.streets.gl/vector/16/${x}/${y}`);if(!r.ok){console.log('missing',x,y,r.status);continue}body=Buffer.from(await r.arrayBuffer())}
 const t=Tile.read(new Pbf(body)),list=[];
 for(const l of t.layers)for(const f of l.features){if(f.type!==2)continue;const g={};for(let i=0;i<f.tags.length;i+=2){const v=l.values[f.tags[i+1]];g[l.keys[f.tags[i]]]=Object.values(v).find(q=>q!==''&&q!==0&&q!==false&&q!==undefined)}
  if(g.type!=='path'||!WIDTH[g.pathType])continue;
  let cx=0,cy=0,r=[],a=f.geometry,u=S/(l.extent-1);const add=()=>{if(r.length>1)list.push({r,w:Math.max(WIDTH[g.pathType],(g.lanesForward||0)*3.5+(g.lanesBackward||0)*3.5)});r=[]};
  for(let i=0;i<a.length;){const c=a[i]&7,k=a[i]>>3;i++;if(c===1)add();for(let j=0;j<k;j++){cx+=zz(a[i++]);cy+=zz(a[i++]);r.push([+(cx*u).toFixed(1),+(cy*u).toFixed(1)])}}add()}
 out[x+'/'+y]=list}
fs.writeFileSync(process.argv[2],JSON.stringify(out));console.log(Object.keys(out).length,Object.values(out).flat().length)})()
