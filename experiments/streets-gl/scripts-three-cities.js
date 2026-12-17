// Saves the map tiles of three cities and builds one heights file for them.
// Usage: node scripts-three-cities.js   (output: variants/cities/)
const Pbf=require('pbf'),fs=require('fs'),zlib=require('zlib');const {Tile}=require('./src/lib/tile-processing/vector/providers/pbf/vector_tile.js');
const W=40075016.68,N=65536,zz=n=>(n>>>1)^-(n&1),OUT='variants/cities';
const CITIES={telaviv:{b:[34.740,32.030,34.835,32.150],d:15},gaza:{b:[34.410,31.470,34.505,31.565],d:10},beirut:{b:[35.470,33.835,35.550,33.912],d:20}};
const tx=lo=>Math.floor((lo+180)/360*N),ty=la=>Math.floor((1-Math.log(Math.tan(la*Math.PI/180)+1/Math.cos(la*Math.PI/180))/Math.PI)/2*N);
const inside=(p,r)=>{let c=false;for(let i=0,j=r.length-1;i<r.length;j=i++)if((r[i][1]>p[1])!=(r[j][1]>p[1])&&p[0]<(r[j][0]-r[i][0])*(p[1]-r[i][1])/(r[j][1]-r[i][1])+r[i][0])c=!c;return c};
const get=async(u,n=3)=>{for(;;){try{const r=await fetch(u);if(r.status===404||r.status===204)return null;if(!r.ok)throw Error(r.status);return Buffer.from(await r.arrayBuffer())}catch(e){if(!n--)throw e;await new Promise(r=>setTimeout(r,1500))}}};
const CELL=60,key=(x,y)=>Math.floor(x/CELL)+','+Math.floor(y/CELL);
const grid=(items,box)=>{const g=new Map();for(const it of items){const [a,b,c,d]=box(it);for(let i=Math.floor(a/CELL);i<=Math.floor(c/CELL);i++)for(let j=Math.floor(b/CELL);j<=Math.floor(d/CELL);j++){const k=i+','+j;g.has(k)||g.set(k,[]);g.get(k).push(it)}}return g};
async function telavivPolygons(){const f='../data/telaviv-buildings.json';if(fs.existsSync(f))return JSON.parse(fs.readFileSync(f));const out=[];
 for(let o=0;;o+=2000){const q=new URLSearchParams({f:'json',where:'gova_simplex_2019>0',outSR:3857,outFields:'gova_simplex_2019,min_height,dsm_mean',resultOffset:o,resultRecordCount:2000,geometryPrecision:1,orderByFields:'oid_mivne'});
  const j=JSON.parse(await get('https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/513/query?'+q));if(j.error)throw Error(JSON.stringify(j.error));
  for(const z of j.features){const v=z.attributes,h=v.gova_simplex_2019,e=v.dsm_mean-v.min_height;const r=z.geometry&&z.geometry.rings&&z.geometry.rings[0];if(r)out.push({h:h>30&&e>0&&e<.4*h?e:h,r})}
  if(j.features.length<2000)break}
 fs.writeFileSync(f,JSON.stringify(out));return out}
(async()=>{const tlv=await telavivPolygons();console.log('tel aviv polygons',tlv.length);
 const tg=grid(tlv,p=>{const a=p.r.map(q=>q[0]),b=p.r.map(q=>q[1]);return[Math.min(...a),Math.min(...b),Math.max(...a),Math.max(...b)]});
 const pt=f=>grid(JSON.parse(fs.readFileSync(f)),p=>[p[0],p[1],p[0],p[1]]);
 const gz=pt('../data/gaza-floors-points.json'),be=pt('../data/beirut-points.json');
 const around=(g,x,y)=>{const o=[];for(let i=-1;i<2;i++)for(let j=-1;j<2;j++)o.push(...(g.get(key(x+i*CELL,y+j*CELL))||[]));return o};
 const b=[],stats={};
 // Tax Authority floor counts per parcel (over.org.il), for buildings outside the Tel Aviv municipality
 const R0=6378137,tm=([lo,la])=>[R0*lo*Math.PI/180,R0*Math.log(Math.tan(Math.PI/4+la*Math.PI/360))],pc=new Map();
 const parcels=(x,y)=>{const k=(x>>1)+'/'+(y>>1);if(!pc.has(k))pc.set(k,(async()=>{const f=`../data/floors-il/${k}.json`;if(fs.existsSync(f))return JSON.parse(fs.readFileSync(f));const r=await get(`https://www.over.org.il/api/buildings/floors/15/${k}.geojson`).catch(()=>null);const o=r?JSON.parse(r).features.flatMap(z=>(z.geometry.type==='Polygon'?[z.geometry.coordinates]:z.geometry.coordinates).map(q=>({f:z.properties.f,r:q[0].map(tm)}))):[];fs.mkdirSync(`../data/floors-il/${x>>1}`,{recursive:true});fs.writeFileSync(f,JSON.stringify(o));return o})());return pc.get(k)};
 for(const [n,{b:[w,s,e,no]}] of Object.entries(CITIES)){const st=stats[n]={tiles:0,raw:0,gz:0,buildings:0,osm:0,known:0};const jobs=[];
  for(let x=tx(w);x<=tx(e);x++)for(let y=ty(no);y<=ty(s);y++)jobs.push([x,y]);
  await Promise.all([0,1,2,3].map(async()=>{while(jobs.length){const [x,y]=jobs.pop(),file=`${OUT}/tiles/16/${x}/${y}`;
   let buf=fs.existsSync(file)?fs.readFileSync(file):await get(`https://tiles.streets.gl/vector/16/${x}/${y}`);if(!buf)continue;fs.mkdirSync(`${OUT}/tiles/16/${x}`,{recursive:true});fs.writeFileSync(file,buf);
   st.tiles++;st.raw+=buf.length;st.gz+=zlib.gzipSync(buf).length;
   const PL=n==='telaviv'?await parcels(x,y):[];const S=W/N,x0=x*S-W/2,y1=W/2-y*S;for(const l of Tile.read(new Pbf(buf)).layers)for(const f of l.features){if(f.type!==3)continue;const g={};for(let i=0;i<f.tags.length;i+=2)g[l.keys[f.tags[i]]]=l.values[f.tags[i+1]];if(!g.type||g.type.string_value!=='building')continue;
    let cx=0,cy=0,r=[],a=f.geometry,u=S/(l.extent-1);for(let i=0;i<a.length;){const c=a[i]&7,k=a[i]>>3;i++;if(c===7)break;for(let j=0;j<k;j++){cx+=zz(a[i++]);cy+=zz(a[i++]);r.push([x0+cx*u,y1-cy*u])}}
    const X=r.map(q=>q[0]),Y=r.map(q=>q[1]),p=[(Math.min(...X)+Math.max(...X))/2,(Math.min(...Y)+Math.max(...Y))/2];st.buildings++;if(g.height||g.levels)st.osm++;let h=null;
    if(n==='telaviv'){const hit=(tg.get(key(...p))||[]).filter(z=>inside(p,z.r));if(hit.length)h=Math.max(...hit.map(z=>z.h));else{const q=PL.find(z=>z.f&&inside(p,z.r));if(q){h=q.f*3.3+4.5;st.floors=(st.floors||0)+1}}}
    else{const near=around(n==='gaza'?gz:be,...p),ins=near.filter(q=>inside(q,r));let v=ins.length?Math.max(...ins.map(q=>q[2])):null;
     if(v===null){let d=15;for(const q of near){const t=Math.hypot(q[0]-p[0],q[1]-p[1]);if(t<d){d=t;v=q[2]}}}
     if(v!==null)h=n==='gaza'?v*3.1+1:v}
    if(h!==null){st.known++;b.push([+p[0].toFixed(1),+p[1].toFixed(1),+h.toFixed(1)])}}}}));
  console.log(n,JSON.stringify(st))}
 const R=6378137,mx=lo=>R*lo*Math.PI/180,my=la=>R*Math.log(Math.tan(Math.PI/4+la*Math.PI/360));
 fs.mkdirSync(OUT+'/misc',{recursive:true});fs.writeFileSync(OUT+'/misc/heights.json',JSON.stringify({factor:1,defaultHeight:15,overrideOSM:true,regions:Object.values(CITIES).map(c=>({box:[mx(c.b[0]),my(c.b[1]),mx(c.b[2]),my(c.b[3])].map(Math.round),h:c.d})),b}));
 const raw=fs.readFileSync(OUT+'/misc/heights.json');console.log('heights file',raw.length,'gz',zlib.gzipSync(raw).length)})()
