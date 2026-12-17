const Pbf=require('pbf'),fs=require('fs');const {Tile}=require('./src/lib/tile-processing/vector/providers/pbf/vector_tile.js');
const H=JSON.parse(fs.readFileSync('src/resources/misc/heights.json'));const W=40075016.68,R=6378137;
const zz=n=>(n>>>1)^-(n&1);const med=a=>a.sort((x,y)=>x-y)[a.length>>1];
(async()=>{for(const [n,x,y] of [['florentin',39098,26601],['lev-hair',39099,26598],['azrieli',39102,26597],['old-north',39100,26590]]){
 const s=W/65536,x0=x*s-W/2,y1=W/2-y*s;
 const t=Tile.read(new Pbf(await (await fetch(`https://tiles.streets.gl/vector/16/${x}/${y}`)).arrayBuffer()));
 const q=new URLSearchParams({f:'json',where:'gova_simplex_2019>0',geometry:[x0,y1-s,x0+s,y1].join(),geometryType:'esriGeometryEnvelope',inSR:3857,outSR:3857,outFields:'gova_simplex_2019'});
 const m=(await (await fetch('https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/513/query?'+q)).json()).features;
 const inside=(p,rs)=>{let c=false;for(const r of rs)for(let i=0,j=r.length-1;i<r.length;j=i++)if((r[i][1]>p[1])!=(r[j][1]>p[1])&&p[0]<(r[j][0]-r[i][0])*(p[1]-r[i][1])/(r[j][1]-r[i][1])+r[i][0])c=!c;return c};
 const near=H.b.filter(b=>b[0]>x0-50&&b[0]<x0+s+50&&b[1]<y1+50&&b[1]>y1-s-50);
 const E={osm:[],gba:[]};
 for(const l of t.layers)for(const f of l.features){if(f.type!==3)continue;const g={};for(let i=0;i<f.tags.length;i+=2)g[l.keys[f.tags[i]]]=l.values[f.tags[i+1]];
  if(!g.type||g.type.string_value!=='building')continue;
  let cx=0,cy=0,xs=[],ys=[],a=f.geometry,done=false;for(let i=0;i<a.length&&!done;){const c=a[i]&7,k=a[i]>>3;i++;if(c===7)break;for(let j=0;j<k;j++){cx+=zz(a[i++]);cy+=zz(a[i++]);xs.push(cx);ys.push(cy)}}
  const u=s/(l.extent-1),p=[x0+(Math.min(...xs)+Math.max(...xs))/2*u,y1-(Math.min(...ys)+Math.max(...ys))/2*u];
  const hit=m.filter(z=>inside(p,z.geometry.rings)).map(z=>z.attributes.gova_simplex_2019);if(!hit.length)continue;const T=Math.max(...hit);
  if(g.height||g.levels){E.osm.push([g.height?g.height.double_value:g.levels.sint_value*4,T]);continue}
  let b=null,bd=15,nb=[];for(const z of near){const d=Math.hypot(z[0]-p[0],z[1]-p[1]);if(d<50)nb.push(z[2]);if(d<bd){bd=d;b=z[2]}}
  if(b===null&&nb.length)b=med(nb);E.gba.push([b,T]);}
 const st=(e)=>e.length?`n${e.length} med ${med(e.map(([a,b])=>a-b)).toFixed(1)} mae ${(e.reduce((q,[a,b])=>q+Math.abs(a-b),0)/e.length).toFixed(1)}`:'-';
 const g=E.gba.filter(e=>e[0]!=null);
 console.log(n,'| osm',st(E.osm),'| missing',E.gba.length,'matched',g.length,'4m:',st(E.gba.map(([a,b])=>[4,b])),...[1,1.4,1.6,1.81].map(k=>`x${k}: `+st(g.map(([a,b])=>[a*k,b]))));
}})()
