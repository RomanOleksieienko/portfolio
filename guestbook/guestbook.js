// Guestbook: visitors draw and write on paper notes. A drawing travels as plain numbers, never as an image or markup:
// d = {p: paper, s: [[pen, size, x, y, x, y, …], …]} on a 400 × 300 sheet.
const GB_PAPERS=['#ffe27a','#ffc9d6','#c4ecd0','#c9e1ff','#fffdf6'],GB_PENS=['#22232a','#2457f5','#e5362b','#12915a','#8a3ffc'],GB_SIZES=[4,10];
const GB_PEN_NAMES=['black','blue','red','green','violet'],GB_PAPER_NAMES=['yellow','pink','green','blue','white'];
const gbPads={};let gbNotes=null,gbMine=[];

function gbPath(s){
  const n=s.slice(2).map(Number);let d=`M${n[0]} ${n[1]}`;
  if(n.length===2)return d+'h.1';
  for(let i=2;i<n.length-2;i+=2)d+=`Q${n[i]} ${n[i+1]} ${(n[i]+n[i+2])/2} ${(n[i+1]+n[i+3])/2}`;
  return d+`L${n[n.length-2]} ${n[n.length-1]}`;
}
const gbSvg=d=>`<svg viewBox="0 0 400 300" aria-hidden="true">${d.s.map(s=>`<path d="${gbPath(s)}" stroke="${GB_PENS[s[0]]||GB_PENS[0]}" stroke-width="${GB_SIZES[s[1]]||4}"/>`).join('')}</svg>`;
const gbTilt=ts=>((Number(ts)||0)%7-3)*.7;
function gbNote(e){
  const d=e.d&&Array.isArray(e.d.s)&&e.d.s.length?e.d:null,paper=GB_PAPERS[e.d?.p??(Number(e.ts)||0)%4]||GB_PAPERS[0];
  return `<article class="note${d?' has-pic':''}" style="--paper:${paper};--tilt:${gbTilt(e.ts)}deg">${d?gbSvg(d):''}${e.joke?`<p data-i18n="guestbook.joke${e.joke}"></p>`:e.message?`<p>${escapeHtml(e.message)}</p>`:''}${e.name?`<small>${escapeHtml(e.name)}</small>`:''}</article>`;
}

function gbHTML(suf){
  const dots=(kind,list,names,on)=>`<span class="gb-pick" role="radiogroup" data-i18n-attr="aria-label:guestbook.${kind}">${list.map((c,i)=>`<button type="button" role="radio" aria-checked="${i===on}" aria-label="${names[i]}" data-${kind}="${i}" style="--c:${c}"></button>`).join('')}</span>`;
  return `<div class="gb"><form class="gb-make" id="gb-form${suf}" novalidate>
    <div class="gb-paper" style="--paper:${GB_PAPERS[0]}"><canvas width="800" height="600" role="img" data-i18n-attr="aria-label:guestbook.draw"></canvas><span class="gb-hint" data-i18n="guestbook.draw"></span>
      <textarea id="gb-message${suf}" rows="2" maxlength="120" data-i18n-attr="placeholder:guestbook.messagePlaceholder;aria-label:guestbook.messagePlaceholder"></textarea>
      <input type="text" id="gb-name${suf}" maxlength="24" autocomplete="off" data-i18n-attr="placeholder:guestbook.namePlaceholder;aria-label:guestbook.namePlaceholder"></div>
    <input type="text" id="gb-hp${suf}" class="gb-hp" tabindex="-1" autocomplete="off" aria-hidden="true">
    <div class="gb-tools">${dots('pen',GB_PENS,GB_PEN_NAMES,0)}<button type="button" class="gb-size" aria-pressed="false" data-i18n-attr="aria-label:guestbook.thick;title:guestbook.thick"><i></i></button><button type="button" class="gb-undo" data-i18n="guestbook.undo"></button></div>
    <div class="gb-tools">${dots('paper',GB_PAPERS,GB_PAPER_NAMES,0)}<button type="submit" class="gb-send" id="gb-submit${suf}" data-i18n="guestbook.send"></button></div>
    <p class="gb-status" id="gb-status${suf}" role="status"></p></form>
  <div class="gb-wall" id="gb-list${suf}"></div></div>`;
}

function mountGuestbook(host,suf){
  host.innerHTML=gbHTML(suf);
  const form=host.querySelector('form'),paper=form.querySelector('.gb-paper'),cv=form.querySelector('canvas'),cx=cv.getContext('2d'),undo=form.querySelector('.gb-undo');
  const pad=gbPads[suf]={p:0,s:[],pen:0,size:0};let cur=null;cx.scale(2,2);cx.lineCap=cx.lineJoin='round';
  const redraw=()=>{cx.clearRect(0,0,400,300);pad.s.forEach(s=>{cx.strokeStyle=GB_PENS[s[0]];cx.lineWidth=GB_SIZES[s[1]];cx.stroke(new Path2D(gbPath(s)))});paper.classList.toggle('has-drawing',!!pad.s.length);undo.disabled=!pad.s.length};
  const at=e=>{const r=cv.getBoundingClientRect();return[Math.round(Math.max(0,Math.min(400,(e.clientX-r.left)/r.width*400))),Math.round(Math.max(0,Math.min(300,(e.clientY-r.top)/r.height*300)))]};
  const room=()=>pad.s.length<=120&&pad.s.reduce((n,s)=>n+s.length,0)<3900;
  cv.addEventListener('pointerdown',e=>{if(e.button||!room())return;e.preventDefault();cv.setPointerCapture(e.pointerId);cur=[pad.pen,pad.size,...at(e)];pad.s.push(cur);redraw()});
  cv.addEventListener('pointermove',e=>{if(!cur||!room())return;for(const m of e.getCoalescedEvents?.().length?e.getCoalescedEvents():[e]){const[x,y]=at(m),n=cur.length;if(Math.hypot(x-cur[n-2],y-cur[n-1])>=3&&n<800)cur.push(x,y)}redraw()});
  ['pointerup','pointercancel'].forEach(t=>cv.addEventListener(t,()=>cur=null));
  // the edge swipe that closes a phone screen must not start on the paper
  cv.addEventListener('touchstart',e=>e.stopPropagation(),{passive:true});
  const pick=(kind,set)=>form.querySelectorAll(`[data-${kind}]`).forEach(b=>b.onclick=()=>{set(+b.dataset[kind]);form.querySelectorAll(`[data-${kind}]`).forEach(x=>x.setAttribute('aria-checked',String(x===b)))});
  pick('pen',i=>pad.pen=i);pick('paper',i=>{pad.p=i;paper.style.setProperty('--paper',GB_PAPERS[i])});
  form.querySelector('.gb-size').onclick=e=>{pad.size=1-pad.size;e.currentTarget.setAttribute('aria-pressed',String(!!pad.size))};
  undo.onclick=()=>{pad.s.pop();redraw()};
  form.onsubmit=e=>submitGuestbook(e,suf,redraw);
  redraw();applyLangStatic();loadGuestbook(suf);
}

function gbWall(suf){
  const wall=document.getElementById('gb-list'+suf);if(!wall)return;
  const all=[...gbMine,...GB_JOKES,...(gbNotes||[])];
  wall.innerHTML=all.map(gbNote).join('')+(gbNotes?'':'<p class="gb-empty" data-i18n="guestbook.error"></p>');
  applyLangStatic();
}
// Roman's own notes: always on the wall, a few of them on the desk
const GB_JOKES=[3,2,1].map((p,i)=>({joke:i+1,name:'Roman',ts:i*3+1,d:{p,s:[]}}));
// The desk stays tidy: Roman's three notes and at most two short approved ones from guests; CSS shows fewer on small screens.
function gbDesk(){
  const guests=(gbNotes||[]).filter(e=>e.d?.s?.length||String(e.message||'').length<=60).slice(0,2),[a,b,c]=GB_JOKES,order=[a,guests[0],b,c,guests[1]].filter(Boolean);
  document.querySelectorAll('.sticky-rest').forEach(box=>{box.innerHTML=order.map(e=>gbNote(e).replace('class="note','class="sticky note')).join('')});
  applyLangStatic();
}
// stickers can be dragged around the desk; the new place lasts until the page is closed
document.addEventListener('pointerdown',e=>{
  const n=e.target.closest?.('#desktop .sticky');if(!n||e.button)return;
  const x=e.clientX-(+n.dataset.x||0),y=e.clientY-(+n.dataset.y||0),x0=e.clientX,y0=e.clientY;let moved=false;
  const move=m=>{if(!moved&&Math.hypot(m.clientX-x0,m.clientY-y0)<5)return;moved=true;n.classList.add('is-held');n.dataset.x=Math.max(20,Math.min(innerWidth-20,m.clientX))-x;n.dataset.y=Math.max(50,Math.min(innerHeight-20,m.clientY))-y;n.style.translate=`${n.dataset.x}px ${n.dataset.y}px`};
  const up=()=>{removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);n.classList.remove('is-held');
    if(moved){const eat=c=>{c.stopPropagation();c.preventDefault()};addEventListener('click',eat,{capture:true,once:true});setTimeout(()=>removeEventListener('click',eat,true),0)}else if(!n.matches('button'))openWin('win-guestbook')};
  addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',up);
});
function loadGuestbook(suf=''){
  if(suf===true)suf='-m';
  fetch(LIVE_API+'/guestbook').then(r=>r.json()).then(list=>{gbNotes=Array.isArray(list)?list:[]}).catch(()=>{}).finally(()=>{gbDesk();gbWall(suf)});
}
function submitGuestbook(e,suf,redraw){
  e.preventDefault();
  const $=id=>document.getElementById(id+suf),name=$('gb-name'),msg=$('gb-message'),btn=$('gb-submit'),status=$('gb-status'),pad=gbPads[suf];
  const note={name:name.value.trim(),message:msg.value.trim(),d:{p:pad.p,s:pad.s}};
  if(!note.message&&!pad.s.length){status.textContent=tr('guestbook.blank');msg.focus();return false}
  btn.disabled=true;status.textContent=tr('guestbook.sending');
  fetch(LIVE_API+'/guestbook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...note,hp:$('gb-hp').value})})
    .then(async r=>{if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||'failed');
      UISound.pop();trackEvent('guestbook_post');gbMine.unshift({...note,ts:Date.now()});msg.value='';pad.s=[];redraw();status.textContent=tr('guestbook.sent');gbWall(suf)})
    .catch(err=>{status.textContent=tr(err.message==='slow down'?'guestbook.slow':err.message==='day limit'?'guestbook.limit':err.message==='board is full'?'guestbook.full':err.message==='links are not allowed'?'guestbook.noLinks':'guestbook.sendError')})
    .finally(()=>{btn.disabled=false});
  return false;
}
