// Builds heights.json from measured data: Tel Aviv municipality (polygons) + Beirut dataset (points given as argv[2])
const Pbf=require('pbf'),fs=require('fs');const {Tile}=require('./src/lib/tile-processing/vector/providers/pbf/vector_tile.js');
const W=40075016.68,zz=n=>(n>>>1)^-(n&1);
const inside=(p,rs)=>{let c=false;for(const r of rs)for(let i=0,j=r.length-1;i<r.length;j=i++)if((r[i][1]>p[1])!=(r[j][1]>p[1])&&p[0]<(r[j][0]-r[i][0])*(p[1]-r[i][1])/(r[j][1]-r[i][1])+r[i][0])c=!c;return c};
(async()=>{const out=JSON.parse(fs.readFileSync(process.argv[2]));let n=0,miss=0;
for(let x=39097;x<=39102;x++)for(let y=26596;y<=26601;y++){
 const s=W/65536,x0=x*s-W/2,y1=W/2-y*s;
 const t=Tile.read(new Pbf(await (await fetch(`https://tiles.streets.gl/vector/16/${x}/${y}`)).arrayBuffer()));
 const q=new URLSearchParams({f:'json',where:'gova_simplex_2019>0',geometry:[x0,y1-s,x0+s,y1].join(),geometryType:'esriGeometryEnvelope',inSR:3857,outSR:3857,outFields:'gova_simplex_2019,min_height,dsm_mean'});
 const m=(await (await fetch('https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/513/query?'+q)).json()).features||[];
 for(const l of t.layers)for(const f of l.features){if(f.type!==3)continue;const g={};for(let i=0;i<f.tags.length;i+=2)g[l.keys[f.tags[i]]]=l.values[f.tags[i+1]];
  if(!g.type||g.type.string_value!=='building')continue;
  let cx=0,cy=0,xs=[],ys=[],a=f.geometry;for(let i=0;i<a.length;){const c=a[i]&7,k=a[i]>>3;i++;if(c===7)break;for(let j=0;j<k;j++){cx+=zz(a[i++]);cy+=zz(a[i++]);xs.push(cx);ys.push(cy)}}
  const u=s/(l.extent-1),p=[x0+(Math.min(...xs)+Math.max(...xs))/2*u,y1-(Math.min(...ys)+Math.max(...ys))/2*u];
  const hit=m.filter(z=>inside(p,z.geometry.rings)).map(z=>{const v=z.attributes,h=v.gova_simplex_2019,e=v.dsm_mean-v.min_height;return h>30&&e>0&&e<.4*h?e:h});
  if(hit.length){out.push([+p[0].toFixed(1),+p[1].toFixed(1),+Math.max(...hit).toFixed(1)]);n++}else miss++}}
console.log('tel aviv',n,'no measurement',miss,'total',out.length);
fs.writeFileSync('heights-measured.json',JSON.stringify({factor:1,defaultHeight:15,overrideOSM:true,b:out}));})()
