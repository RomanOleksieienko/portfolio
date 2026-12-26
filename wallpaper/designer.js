// "Designer" wallpaper: a design file that works on itself. One cursor draws and paints a Ghent house,
// another adjusts a button, a gap and a font weight, a motion curve plays on the right,
// and the dots of the canvas light up around the visitor's pointer.
window.designerWall=function(host,REDUCED){
  const COLORS=['#f24822','#0d99ff','#14ae5c','#9747ff','#ffb800'],GRID=24;
  const arrow=c=>`<svg viewBox="0 0 20 22" width="20" height="22"><path d="M2 1.500 17.500 11l-7 1.600L6.800 19z" fill="${c}" stroke="#fff" stroke-width="1.500" stroke-linejoin="round"/></svg>`;
  host.innerHTML=`<div class="wp-canvas dw"><canvas class="dw-dots"></canvas><div class="dw-items">
    <div class="dw-i dw-house"><svg viewBox="0 0 200 190" width="200" height="190">
      <clipPath id="dw-clip"><path class="out" d="M10 178V84H24V66H37V49H50V32H62V14H88V32H100V49H113V66H126V84H140V178Z"/></clipPath>
      <g clip-path="url(#dw-clip)"><rect class="fill" x="0" y="190" width="150" height="190"/></g>
      <g class="win">${[[66,44],[44,76],[66,76],[88,76],[30,108],[54,108],[78,108],[102,108]].map(([x,y])=>`<path d="M${x} ${y+18}V${y+6}a6 6 0 0 1 12 0V${y+18}Z"/>`).join('')}</g>
      <path class="line a" d="M10 178V84H24V66H37V49H50V32H62V14H88V32H100V49H113V66H126V84H140V178Z"/>
      <path class="line b" d="M60 178V152C60 134 90 134 90 152V178"/>
      <g class="hand"><path d="M60 152V128M90 152V128"/><circle cx="60" cy="128" r="3"/><circle cx="90" cy="128" r="3"/></g>
      <g class="pts">${[[10,178],[10,84],[24,84],[24,66],[37,66],[37,49],[50,49],[50,32],[62,32],[62,14],[88,14],[88,32],[100,32],[100,49],[113,49],[113,66],[126,66],[126,84],[140,84],[140,178]].map(([x,y])=>`<rect x="${x-3}" y="${y-3}" width="6" height="6"/>`).join('')}</g>
      <g class="sw">${COLORS.map((c,i)=>`<circle cx="180" cy="${40+i*30}" r="10" fill="${c}"/>`).join('')}<circle class="ring" cx="180" cy="40" r="14"/></g>
    </svg></div>
    <div class="dw-i dw-type"><b>Aa</b><span class="track"><i></i></span><small>Weight <em>300</em></small></div>
    <div class="dw-i dw-btn"><span class="comp"><svg viewBox="0 0 12 12"><path d="M6 1l2.200 2.200L6 5.400 3.800 3.200zM6 6.600l2.200 2.200L6 11 3.800 8.800zM3.200 3.800L5.400 6 3.200 8.200 1 6zM8.800 3.800L11 6 8.800 8.200 6.600 6z" fill="currentColor"/></svg>Button</span><span class="btn">View work</span><span class="sel"><i></i><i></i><i></i><i></i></span><span class="tag">Radius 6</span></div>
    <div class="dw-i dw-gap"><u></u><s><em>16</em></s><u></u><s><em>16</em></s><u></u></div>
    <div class="dw-i dw-note">Make it obvious.<br>Then make it beautiful.</div>
    <div class="dw-i dw-curve"><svg viewBox="0 0 120 100" width="120" height="100"><path class="ax" d="M10 10V90H110"/><path class="h1"/><path class="h2"/><path class="cv"/><circle class="c1" r="4"/><circle class="c2" r="4"/><circle class="dot" r="5"/></svg><div><small></small><span class="run"><i></i></span></div></div>
    <div class="dw-cur a">${arrow('#0d99ff')}</div><div class="dw-cur b">${arrow('#9747ff')}</div>
  </div></div>`;
  const $=s=>host.querySelector(s),$$=s=>[...host.querySelectorAll(s)];
  const root=$('.dw'),items=$('.dw-items'),dots=$('.dw-dots'),cx=dots.getContext('2d');
  const el={house:$('.dw-house'),type:$('.dw-type'),btn:$('.dw-btn'),gap:$('.dw-gap'),note:$('.dw-note'),curve:$('.dw-curve'),ca:$('.dw-cur.a'),cb:$('.dw-cur.b')};
  const la=$('.line.a'),lb=$('.line.b'),LA=la.getTotalLength(),LB=lb.getTotalLength(),pts=$$('.pts rect'),wins=$$('.win path'),hand=$('.hand'),fill=$('.fill'),ring=$('.ring'),sw=$('.sw');
  la.style.strokeDasharray=LA;lb.style.strokeDasharray=LB;
  // where along the outline each corner sits, so the points appear as the pen passes them
  let acc=0,prev=null;const at=pts.map(p=>{const q=[+p.getAttribute('x'),+p.getAttribute('y')];if(prev)acc+=Math.hypot(q[0]-prev[0],q[1]-prev[1]);prev=q;return acc/LA});
  const Aa=$('.dw-type b'),knob=$('.dw-type i'),wt=$('.dw-type em'),btn=$('.dw-btn .btn'),tag=$('.dw-btn .tag'),gaps=$$('.dw-gap s'),cv=$('.dw-curve .cv'),h1=$('.dw-curve .h1'),h2=$('.dw-curve .h2'),c1=$('.dw-curve .c1'),c2=$('.dw-curve .c2'),dot=$('.dw-curve .dot'),run=$('.dw-curve .run i'),lab=$('.dw-curve small');
  const clamp=v=>Math.max(0,Math.min(1,v)),seg=(t,a,b)=>{const k=clamp((t-a)/(b-a));return k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2},mix=(a,b,k)=>a+(b-a)*k;
  const box={};let W=0,H=0,dead=false,raf=0;
  const rect=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return r.width?r:null};
  // Everything sits in the free space around the desktop's own content; what does not fit is hidden.
  function layout(){
    W=innerWidth;H=innerHeight;const d=Math.min(2,devicePixelRatio||1);if(dots.width!==W*d||dots.height!==H*d){dots.width=W*d;dots.height=H*d}cx.setTransform(d,0,0,d,0,0);
    const text=[...document.querySelectorAll('.desktop-profile h1,.desktop-profile p,.profile-actions')].map(e=>e.getBoundingClientRect().right),wid=rect('.desktop-widgets'),head=rect('.desk-work-head'),work=rect('.desk-cases'),win=rect('.desk-case-win'),dock=rect('#dock');
    const put=(k,x,y,s,ok)=>{const e=el[k];box[k]=ok?{x,y,s}:null;e.style.display=ok?'':'none';if(ok)e.style.transform=`translate(${x}px,${y}px) scale(${s})`};
    if(!wid||!head||!work||!win)return ['house','type','btn','gap','note','curve'].forEach(k=>put(k,0,0,1,false));
    const l=Math.max(...text)+20,r=wid.left-20,top=58,bot=head.top-12,hs=Math.min(1.5,(r-l)/200,(bot-top)/190);
    put('house',l+(r-l-200*hs)/2,top+(bot-top-190*hs)/2,hs,hs>.62);
    const y0=win.bottom+26,y1=(dock?dock.top:H)-22,rs=Math.min(1.35,(y1-y0)/84),ok=rs>.78,mid=y0+(y1-y0)/2,x=k=>work.left+14+(work.width-28)*k;
if(ok||!dock){put('type',x(0),mid-42*rs,rs,ok);put('btn',x(.25),mid-35*rs,rs,ok);put('gap',x(.475),mid-23*rs,rs,ok);put('note',x(1)-196*rs,mid-42*rs,rs,ok)}
    else{ // a short window: use the space on both sides of the dock
      const s2=Math.min(1.2,(H-20-y0)/84,(dock.left-24-work.left)/270),m=y0+(H-20-y0)/2,right=wid.left-24-dock.right-24,fit=s2>.78;
      put('type',work.left+8,m-42*s2,s2,fit);put('btn',work.left+8+124*s2,m-35*s2,s2,fit);put('gap',dock.right+24,m-14*s2,s2,fit&&right>212*s2);put('note',0,0,1,false)}
    const ch=H-24-wid.bottom,cs=Math.min(1.25,(wid.width-8)/280,(ch-20)/100);put('curve',wid.left+4,wid.bottom+16+Math.max(0,(ch-16-100*cs)/2),cs,cs>.75);
  }
  const place=(c,k,x,y,o=1)=>{const b=box[k];if(!b){c.style.opacity=0;return}c.style.opacity=o;c.style.transform=`translate(${b.x+x*b.s}px,${b.y+y*b.s}px)`};
  const rip=[];const ripple=(x,y,color)=>{rip.push({x,y,color,t:performance.now()});if(rip.length>4)rip.shift()};
  let lastC=-1,filled=-1;
  function house(ms){
    const T=11,cyc=Math.floor(ms/1000/T),t=ms/1000%T,i=cyc%COLORS.length,p=seg(t,.3,3.9),q=seg(t,3.9,4.7),out=1-seg(t,10.2,10.9),y=40+i*30,go=seg(t,4.8,5.6);
    if(cyc!==lastC){lastC=cyc;layout();fill.style.fill=COLORS[i];ring.setAttribute('cy',y);ring.style.stroke=COLORS[i]}
    la.style.strokeDashoffset=LA*(1-p);lb.style.strokeDashoffset=LB*(1-q);
    pts.forEach((r,n)=>r.style.opacity=(p>=at[n]-.002&&t>.3?1:0)*(1-seg(t,5.6,6.1)));
    hand.style.opacity=q>.15?1-seg(t,4.8,5.2):0;
    fill.setAttribute('y',190*(1-seg(t,5.600,6.700)));ring.style.opacity=seg(t,5.5,5.7);
    wins.forEach((w,n)=>w.style.opacity=seg(t,6.500+n*.13,6.800+n*.13));
    el.house.style.opacity=out*seg(t,0,.3);
    let c=t<3.9?la.getPointAtLength(LA*p):lb.getPointAtLength(LB*q);
    if(t>4.8){c={x:mix(90,180,go),y:mix(178,y,go)};const bk=seg(t,7,8.2);c={x:mix(c.x,162,bk),y:mix(c.y,172,bk)}}
    place(el.ca,'house',c.x,c.y,out*seg(t,0,.3));
    if(t>5.6&&filled!==cyc){filled=cyc;const b=box.house;if(b)ripple(b.x+75*b.s,b.y+100*b.s,COLORS[i])}
  }
  function row(ms){
    const t=ms/1000%14;
    const rad=mix(mix(6,23,seg(t,.8,2.4)),6,seg(t,12.8,13.8)),gap=Math.round(mix(mix(16,36,seg(t,3.4,4.5)),16,seg(t,4.8,5.8))),w=Math.round(mix(mix(300,800,seg(t,6.8,8.4)),300,seg(t,8.7,9.9))/10)*10,n=seg(t,10.8,11.6)-seg(t,11.7,12.2);
    btn.style.borderRadius=rad+'px';tag.textContent='Radius '+Math.round(rad);
    gaps.forEach(g=>{g.style.width=gap+'px';g.firstElementChild.textContent=gap});
    Aa.style.fontWeight=w;wt.textContent=w;const kx=(w-300)/500*84;knob.style.transform=`translateX(${kx}px)`;
    el.note.style.rotate=(3-n*6)+'deg';
    const P={btn:[4+rad*.5,26+rad*.5],gap:[46+gap,30],type:[4+kx,75],note:[150,48-n*6]},path=[['btn',0,2.6],['gap',3.3,6],['type',6.7,10],['note',10.7,12.2],['btn',12.7,14]];
    for(let i=0;i<path.length;i++){const [k,a,b]=path[i],nx=path[i+1];
      if(t>=a&&t<=b)return place(el.cb,k,...P[k]);
      if(nx&&t>b&&t<nx[1]){const A=box[k],B=box[nx[0]],m=seg(t,b,nx[1]);if(!A||!B){el.cb.style.opacity=0;return}
        const X=mix(A.x+P[k][0]*A.s,B.x+P[nx[0]][0]*B.s,m),Y=mix(A.y+P[k][1]*A.s,B.y+P[nx[0]][1]*B.s,m)-Math.sin(m*Math.PI)*14;el.cb.style.opacity=1;el.cb.style.transform=`translate(${X}px,${Y}px)`;return}}
  }
  const EASE=[[.2,.8,.2,1],[.65,0,.35,1],[.3,1.35,.5,1]],bz=(a,b,k)=>3*a*k*(1-k)*(1-k)+3*b*k*k*(1-k)+k*k*k;
  function curve(ms){
    const T=3.4,s=ms/1000/T,i=Math.floor(s)%EASE.length,t=s%1*T,m=seg(t,0,.7),A=EASE[(i+EASE.length-1)%EASE.length],e=EASE[i].map((v,n)=>mix(A[n],v,m));
    const X=v=>10+v*100,Y=v=>90-v*70;h1.setAttribute('d',`M10 90L${X(e[0])} ${Y(e[1])}`);h2.setAttribute('d',`M110 20L${X(e[2])} ${Y(e[3])}`);
    cv.setAttribute('d',`M10 90C${X(e[0])} ${Y(e[1])} ${X(e[2])} ${Y(e[3])} 110 20`);[[c1,0],[c2,2]].forEach(([c,o])=>{c.setAttribute('cx',X(e[o]));c.setAttribute('cy',Y(e[o+1]))});
    const x=clamp((t-.9)/1.500);let lo=0,hi=1;for(let n=0;n<14;n++){const k=(lo+hi)/2;bz(e[0],e[2],k)<x?lo=k:hi=k}const y=bz(e[1],e[3],lo);
    dot.setAttribute('cx',X(x));dot.setAttribute('cy',Y(y));run.style.transform=`translateX(${y*92}px)`;run.style.opacity=dot.style.opacity=1-seg(t,3,3.3);
    lab.textContent=EASE[i].join(', ');
  }
  let mx=-999,my=-999,glow=0,want=0,dirty=false;
  function drawDots(now){
    glow+=(want-glow)*.12;const live=rip.filter(r=>now-r.t<1900);rip.length=0;rip.push(...live);
    if(glow<.01&&!live.length){if(dirty){cx.clearRect(0,0,W,H);dirty=false}return}
    cx.clearRect(0,0,W,H);dirty=true;const base='#0d99ff';
    const spot=(x,y,R,color,f)=>{cx.fillStyle=color;for(let gx=Math.max(0,Math.floor((x-R)/GRID))*GRID+12;gx<Math.min(W,x+R);gx+=GRID)for(let gy=Math.max(0,Math.floor((y-R)/GRID))*GRID+12;gy<Math.min(H,y+R);gy+=GRID){const k=f(Math.hypot(gx-x,gy-y));if(k<=.03)continue;cx.globalAlpha=k;cx.beginPath();cx.arc(gx,gy,1+k*2.4,0,7);cx.fill()}cx.globalAlpha=1};
    if(glow>=.01)spot(mx,my,150,base,d=>Math.pow(clamp(1-d/150),1.6)*glow);
    live.forEach(r=>{const a=(now-r.t)/1900,R=40+a*520;spot(r.x,r.y,R+50,r.color,d=>clamp(1-Math.abs(d-R)/46)*(1-a)*.9)});
  }
  const move=e=>{if(!host.isConnected)return;mx=e.clientX;my=e.clientY;want=1;clearTimeout(move.t);move.t=setTimeout(()=>want=0,900);
    items.style.transform=`translate(${(.5-mx/innerWidth)*12}px,${(.5-my/innerHeight)*12}px)`};
  const down=e=>{if(!e.target.closest('button,a,input,textarea,.win,#dock,.desk-ic,.desktop-widgets'))ripple(e.clientX,e.clientY,COLORS[Math.floor(Math.random()*5)])};
  const size=()=>{layout();if(REDUCED)still()};
  function still(){house(9000);row(3000);curve(2000);el.ca.style.opacity=el.cb.style.opacity=0;rip.length=0}
  let clock=0,last=0;
  function tick(now){if(dead)return;raf=requestAnimationFrame(tick);if(document.hidden){last=now;return}clock+=Math.max(0,Math.min(50,now-last));last=now;house(clock);row(clock);curve(clock);drawDots(now)}
  layout();addEventListener('resize',size);
  const timers=[600,1800,4000].map(ms=>setTimeout(size,ms));
  if(REDUCED)still();else{addEventListener('mousemove',move,{passive:true});addEventListener('pointerdown',down,{passive:true});last=performance.now();raf=requestAnimationFrame(tick)}
  return()=>{dead=true;cancelAnimationFrame(raf);timers.forEach(clearTimeout);removeEventListener('resize',size);removeEventListener('mousemove',move);removeEventListener('pointerdown',down)};
};
