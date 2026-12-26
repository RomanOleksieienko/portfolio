// ── ANALYTICS (fire-and-forget, never blocks the UI) ────
// Shared by the desktop and the separate case pages. No cookies: a visit lives only while the page is open.
const LIVE_API='https://roman-portfolio-live.romanoleksieienko.workers.dev';
// ?notrack=1 once on your own devices → you're never counted again; ?notrack=0 undoes it.
(function(){try{const q=new URLSearchParams(location.search);if(q.get('notrack')==='1')localStorage.setItem('notrack','1');if(q.get('notrack')==='0')localStorage.removeItem('notrack')}catch(e){}})();
const TRACK_OFF=(()=>{try{return location.hostname!=='oleksieienko.com'&&location.hostname!=='www.oleksieienko.com'||localStorage.getItem('notrack')==='1'||navigator.webdriver}catch(e){return false}})();
// where the visit came from: ?ref=cv / ?ref=linkedin … wins over the browser referrer
const TRACK_REF=(()=>{try{const q=new URLSearchParams(location.search);const tag=q.get('ref')||q.get('utm_source');if(tag)return 'tag:'+tag.slice(0,40);return document.referrer?new URL(document.referrer).hostname:''}catch(e){return ''}})();
const VISIT=(()=>{try{return crypto.randomUUID()}catch(e){return ''}})();
function trackEvent(event,meta){
  if(window.__trackLog)window.__trackLog.push([event,meta||{}]);
  if(TRACK_OFF)return;
  try{
    const payload=JSON.stringify({event,meta:meta||{},lang:typeof LANG==='string'?LANG:'en',ref:TRACK_REF,visit:VISIT});
    // sendBeacon always sends credentials, which the worker's CORS rejects — fetch without them.
    fetch(LIVE_API+'/track',{method:'POST',headers:{'Content-Type':'application/json'},body:payload,keepalive:true,credentials:'omit'}).catch(()=>{});
  }catch(e){}
}
// How long each case was really read and how far down. caseNow() returns {key, el: the scrolling element} or null.
// A minute without a move, scroll or key does not count.
function trackReading(caseNow){
  const reads={};let last='',active=Date.now();
  const send=k=>{const r=reads[k];if(!r||r.s<2||r.sent===r.s)return;r.sent=r.s;trackEvent('case_read',{key:k,s:r.s,p:Math.round(r.p*100)})};
  ['pointermove','pointerdown','scroll','wheel','keydown','touchmove'].forEach(e=>addEventListener(e,()=>{active=Date.now()},{passive:true,capture:true}));
  setInterval(()=>{
    const now=document.hidden?null:caseNow(),key=now?now.key:'';
    if(key!==last){send(last);last=key}
    if(!key||Date.now()-active>60000)return;
    const r=reads[key]||(reads[key]={s:0,p:0}),el=now.el;
    r.s++;r.p=Math.max(r.p,Math.min(1,(el.scrollTop+el.clientHeight)/Math.max(1,el.scrollHeight)));
  },1000);
  const flush=()=>send(last);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()});addEventListener('pagehide',flush);
}
// how long the page was really looked at, and which links out were followed
(()=>{let from=document.hidden?0:Date.now(),sum=0;const stop=()=>{if(!from)return;sum+=Date.now()-from;from=0;trackEvent('time',{key:String(Math.round(sum/1000))})};
document.addEventListener('visibilitychange',()=>document.hidden?stop():from=Date.now());addEventListener('pagehide',stop)})();
document.addEventListener('click',e=>{
  const a=e.target.closest&&e.target.closest('a[href]');if(!a)return;
  if(a.protocol==='mailto:'||a.protocol==='tel:')trackEvent('link',{key:a.protocol.slice(0,-1)});
  else if(/^https?:$/.test(a.protocol)&&a.host!==location.host)trackEvent('link',{key:a.hostname.replace(/^www\./,'')});
},true);
// The mail link opens the mail app; not everyone has one, so the address is copied as well.
document.addEventListener('click',e=>{
  const a=e.target.closest&&e.target.closest('a[href^="mailto:"]');if(!a||!navigator.clipboard)return;
  navigator.clipboard.writeText(a.getAttribute('href').slice(7).split('?')[0]).then(()=>{
    document.getElementById('mail-copied')?.remove();
    const t=document.createElement('div'),lang=typeof LANG==='string'?LANG:'en';
    t.id='mail-copied';t.setAttribute('role','status');
    t.style.cssText='position:fixed;left:50%;bottom:max(104px,calc(env(safe-area-inset-bottom) + 28px));transform:translateX(-50%);z-index:100001;padding:12px 18px;border-radius:14px;background:#1d1d1f;color:#fff;font:600 14px/1.3 -apple-system,BlinkMacSystemFont,Inter,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.28);white-space:nowrap;pointer-events:none';
    document.body.append(t);t.textContent={ru:'Адрес почты скопирован',nl:'E-mailadres gekopieerd'}[lang]||'Email address copied';
    setTimeout(()=>t.remove(),2600);
  }).catch(()=>{});
});
