// Step 4. Runs in an empty page of the site. Before it come WORLD (the folder of the 3D world), LOW (the flattest angle of the
// area, in degrees: 30 in South Lebanon, 40 in the others) and A = {world, houses}.
// Looks at every house from 12 sides at three angles and asks the 3D world itself what is in the middle of the picture.
// Prints "R number ok", or where it failed: angle/side/another building or the ground
(async()=>{const out=m=>webkit.messageHandlers.out.postMessage(String(m));const wait=ms=>new Promise(r=>setTimeout(r,ms));
const fr3=()=>new Promise(r=>{let n=3;const f=()=>n--?requestAnimationFrame(f):r();f()});document.body.innerHTML='<iframe style="position:fixed;left:0;top:0;width:400px;height:400px;border:0"></iframe>';const fr=document.querySelector('iframe');
fr.src=`${WORLD}/?embed=1&roofs=1&set=${A.world.set}&photo=${A.world.photo}&nophoto=1`;let W;while(!(W=fr.contentWindow.droneWorld))await wait(300);W.setSensor('off',{});const D=Math.PI/180;let first=true;
for(const b of A.houses){const[lat,lon]=b.t,k=111320*Math.cos(lat*D);
const on=p=>{let c=false,near=1e9;const q=b.poly.map(([a,o])=>[(o-p.lon)*k,(a-p.lat)*111320]);for(let i=0,j=q.length-1;i<q.length;j=i++){const[x1,y1]=q[j],[x2,y2]=q[i],dx=x2-x1,dy=y2-y1,L=dx*dx+dy*dy;if((y1>0)!==(y2>0)&&0<(x2-x1)*(0-y1)/(y2-y1)+x1)c=!c}return c};
const look=(s,d)=>W.setView({lat:lat+Math.cos(s)*2000/111320,lon:lon+Math.sin(s)*2000/k,height:b.h+2000*Math.tan(d),heading:s+Math.PI,pitch:-d,fov:.1});
W.setArea(lat,lon);look(0,45*D);await wait(first?6000:40);for(let i=0;i<300&&W.getProgress()<.97;i++)await wait(50);if(first)await wait(3000);first=false;
let bad='';for(const down of [LOW,50,72]){for(let s=0;s<12&&!bad;s++){look(s*Math.PI/6+.13,down*D);let met=false,p;await fr3();for(let n=0;n<14&&!met;n++){await wait(18);p=W.pick();met=!!(p?.onBuilding&&on(p))}if(!met)bad=`${down}/${s}/${p?.onBuilding?'other':'ground'}`}if(bad)break}
out(`R ${b.n} ${bad||'ok'}`)}out('DONE')})()
