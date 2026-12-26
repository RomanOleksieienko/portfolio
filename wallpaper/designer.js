// "Designer" wallpaper: a quiet dotted canvas with one slow cursor. It changes one thing at a time (a font weight,
// a button corner, a gap), then rests. The dots light up around the visitor's pointer, a click sends a soft wave.
window.designerWall=function(host,REDUCED){
  const COLORS=['#f24822','#0d99ff','#14ae5c','#9747ff','#ffb800'],GRID=24;
  const arrow=c=>`<svg viewBox="0 0 20 22" width="20" height="22"><path d="M2 1.500 17.500 11l-7 1.600L6.800 19z" fill="${c}" stroke="#fff" stroke-width="1.500" stroke-linejoin="round"/></svg>`;
  host.innerHTML=`<div class="wp-canvas dw"><canvas class="dw-dots"></canvas><div class="dw-items">
    <div class="dw-i dw-type"><b>Aa</b><span class="track"><i></i></span><small>Weight <em>300</em></small></div>
    <div class="dw-i dw-btn"><span class="comp"><svg viewBox="0 0 12 12"><path d="M6 1l2.200 2.200L6 5.400 3.800 3.200zM6 6.600l2.200 2.200L6 11 3.800 8.800zM3.200 3.800L5.400 6 3.200 8.200 1 6zM8.800 3.800L11 6 8.800 8.200 6.600 6z" fill="currentColor"/></svg>Button</span><span class="btn">View work</span><span class="sel"><i></i><i></i><i></i><i></i></span><span class="tag">Radius 6</span></div>
    <div class="dw-i dw-gap"><u></u><s><em>16</em></s><u></u><s><em>16</em></s><u></u></div>
    <div class="dw-cur">${arrow('#9747ff')}</div>
  </div></div>`;
  const $=s=>host.querySelector(s),dots=$('.dw-dots'),cx=dots.getContext('2d'),cur=$('.dw-cur'),el={type:$('.dw-type'),btn:$('.dw-btn'),gap:$('.dw-gap')};
  const Aa=$('.dw-type b'),knob=$('.dw-type i'),wt=$('.dw-type em'),btn=$('.dw-btn .btn'),tag=$('.dw-btn .tag'),gaps=[...host.querySelectorAll('.dw-gap s')];
  const clamp=v=>Math.max(0,Math.min(1,v)),mix=(a,b,k)=>a+(b-a)*k,seg=(t,a,b)=>{const k=clamp((t-a)/(b-a));return .5-Math.cos(k*Math.PI)/2};
  const box={};let W=0,H=0,mx=0,my=0,glow=0,want=0,raf=0,timer=0,dead=false,dirty=false,waves=[],clock=0,last=0;
  // The row sits in the free space under the cards, or beside the dock in a short window; what does not fit is hidden.
  function layout(){
    W=innerWidth;H=innerHeight;const d=Math.min(2,devicePixelRatio||1);dots.width=W*d;dots.height=H*d;cx.setTransform(d,0,0,d,0,0);
    const rect=s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r?.width?r:null},work=rect('.desk-cases'),win=rect('.desk-case-win'),dock=rect('#dock'),wid=rect('.desktop-widgets');
    const put=(k,x,y,s,ok)=>{box[k]=ok?{x,y,s}:null;el[k].style.display=ok?'':'none';if(ok)el[k].style.transform=`translate(${x}px,${y}px) scale(${s})`};
    if(!work||!win||!dock||!wid)return Object.keys(el).forEach(k=>put(k,0,0,1,false));
    const y0=win.bottom+30,y1=dock.top-26,s=Math.min(1.2,(y1-y0)/84),m=(y0+y1)/2;
    if(s>.78){put('type',work.left+8,m-42*s,s,true);put('btn',work.left+work.width/2-69*s,m-35*s,s,true);put('gap',work.right-214*s,m-23*s,s,true);return}
    const z=Math.min(1.1,(H-20-y0)/84,(dock.left-24-work.left)/270),c=y0+(H-20-y0)/2;
    put('type',work.left+8,c-42*z,z,z>.78);put('btn',work.left+8+124*z,c-35*z,z,z>.78);put('gap',0,0,1,false);
  }
  const LOOP=34;
  function row(ms){
    const t=ms/1000%LOOP,w=Math.round(mix(mix(300,800,seg(t,1.5,5)),300,seg(t,LOOP-4,LOOP-.5))),rad=mix(mix(6,23,seg(t,9.5,13)),6,seg(t,LOOP-4,LOOP-.5)),gap=Math.round(mix(mix(16,34,seg(t,18,21)),16,seg(t,23,26)));
    Aa.style.fontWeight=w;wt.textContent=Math.round(w/10)*10;const kx=(w-300)/500*84;knob.style.transform=`translateX(${kx}px)`;
    btn.style.borderRadius=rad+'px';tag.textContent='Radius '+Math.round(rad);gaps.forEach(g=>{g.style.width=gap+'px';g.firstElementChild.textContent=gap});
    const P={type:[4+kx,75],btn:[4+rad*.5,26+rad*.5],gap:[46+gap,30]},stops=[['type',0,6.5],['btn',9,15],['gap',17.5,26.5]].filter(s=>box[s[0]]);
    const at=k=>[box[k].x+P[k][0]*box[k].s,box[k].y+P[k][1]*box[k].s];
    cur.style.opacity=stops.length?Math.min(seg(t,.2,1.2),1-seg(t,27,28.2)):0;
    for(let i=0;i<stops.length;i++){const [k,a,b]=stops[i],n=stops[i+1];
      if(t<=b||!n){const p=at(k);cur.style.transform=`translate(${p[0]}px,${p[1]}px)`;return}
      if(t<n[1]){const A=at(k),B=at(n[0]),m=seg(t,b,n[1]);cur.style.transform=`translate(${mix(A[0],B[0],m)}px,${mix(A[1],B[1],m)-Math.sin(m*Math.PI)*12}px)`;return}}
  }
  function spot(x,y,R,color,f){
    cx.fillStyle=color;
    for(let gx=Math.max(0,Math.floor((x-R)/GRID))*GRID+12;gx<Math.min(W,x+R);gx+=GRID)for(let gy=Math.max(0,Math.floor((y-R)/GRID))*GRID+12;gy<Math.min(H,y+R);gy+=GRID){
      const k=f(Math.hypot(gx-x,gy-y));if(k<=.03)continue;cx.globalAlpha=k;cx.beginPath();cx.arc(gx,gy,1+k*2.4,0,7);cx.fill()}
    cx.globalAlpha=1;
  }
  function light(now){
    glow+=(want-glow)*.08;waves=waves.filter(w=>now-w.t<3200);const on=glow>.01||waves.length;if(!on&&!dirty)return;
    cx.clearRect(0,0,W,H);dirty=!!on;
    if(glow>.01)spot(mx,my,150,'#0d99ff',d=>Math.pow(clamp(1-d/150),1.6)*glow);
    waves.forEach(w=>{const a=clamp((now-w.t)/3200),R=40+a*460;spot(w.x,w.y,R+50,w.color,d=>clamp(1-Math.abs(d-R)/46)*(1-a)*.8)});
  }
  const move=e=>{mx=e.clientX;my=e.clientY;want=1;clearTimeout(timer);timer=setTimeout(()=>want=0,900)};
  const down=e=>{if(e.target.closest('button,a,input,textarea,.win,#dock,.desktop-widgets'))return;waves.push({x:e.clientX,y:e.clientY,color:COLORS[Math.floor(Math.random()*COLORS.length)],t:performance.now()});waves=waves.slice(-3)};
  const still=()=>{row(16000);cur.style.opacity=0},size=()=>{layout();if(REDUCED)still()};
  function tick(now){if(dead)return;raf=requestAnimationFrame(tick);if(document.hidden){last=now;return}clock+=Math.max(0,Math.min(50,now-last));last=now;row(clock);light(now)}
  size();addEventListener('resize',size);const timers=[600,1800,4000].map(ms=>setTimeout(size,ms));
  if(!REDUCED){addEventListener('mousemove',move,{passive:true});addEventListener('pointerdown',down,{passive:true});last=performance.now();raf=requestAnimationFrame(tick)}
  return()=>{dead=true;cancelAnimationFrame(raf);clearTimeout(timer);timers.forEach(clearTimeout);removeEventListener('resize',size);removeEventListener('mousemove',move);removeEventListener('pointerdown',down)};
};
