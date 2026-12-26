// ── LIVE WALLPAPERS ─────────────────────────────────────────────
// ghent:  real photos of the Ghent quays; day, blue hour or night, clear or cloudy, by the real
//         sun position and current weather in Ghent.
// canvas: a designer's Figma canvas with gentle mouse parallax.
// classic: the original gradient.
(function(){
  if(window.matchMedia('(max-width:900px)').matches)return;
  const desktop=document.getElementById('desktop');if(!desktop)return;
  const REDUCED=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const GHENT={lat:51.0543,lon:3.7174};
  const L={
    en:{title:'Wallpaper',ghent:'Live Ghent',canvas:'Designer',classic:'Classic',live:'Ghent, live'},
    ru:{title:'Обои',ghent:'Живой Гент',canvas:'Дизайнер',classic:'Классика',live:'Гент, сейчас'},
    nl:{title:'Achtergrond',ghent:'Live Gent',canvas:'Designer',classic:'Klassiek',live:'Gent, live'},
  };
  const lang=()=>{try{return L[LANG]?LANG:'en'}catch(e){return 'en'}};
  const t=k=>L[lang()][k];

  const host=document.createElement('div');host.id='wallpaper';host.setAttribute('aria-hidden','true');
  desktop.prepend(host);

  // ── sun position (suncalc formulas) ──
  function sun(date,lat,lon){
    const rad=Math.PI/180,d=date.valueOf()/86400000-.5+2440588-2451545,e=rad*23.4397;
    const M=rad*(357.5291+.98560028*d),C=rad*(1.9148*Math.sin(M)+.02*Math.sin(2*M)+.0003*Math.sin(3*M));
    const Lg=M+C+rad*102.9372+Math.PI,dec=Math.asin(Math.sin(e)*Math.sin(Lg)),ra=Math.atan2(Math.sin(Lg)*Math.cos(e),Math.cos(Lg));
    const H=rad*(280.16+360.9856235*d)-rad*-lon-ra,phi=rad*lat;
    const alt=Math.asin(Math.sin(phi)*Math.sin(dec)+Math.cos(phi)*Math.cos(dec)*Math.cos(H));
    const az=Math.atan2(Math.sin(H),Math.cos(H)*Math.sin(phi)-Math.tan(dec)*Math.cos(phi));
    return{alt:alt/rad,az:az/rad};
  }

  // Four real photos of the Graslei and Korenlei quays, from Wikimedia Commons.
  // They were cropped and given more sky; the credit in the corner is part of their licence.
  const PHOTOS={
    clear:{by:'Donar Reiskoffer',lic:'CC BY 3.0',url:'https://commons.wikimedia.org/wiki/File:20111023_Gent_(0064).jpg'},
    cloudy:{by:'Liza Knockaert',lic:'CC BY-SA 4.0',url:'https://commons.wikimedia.org/wiki/File:De_graslei.jpg'},
    dusk:{by:'Thomas Kindermans',lic:'CC BY-SA 3.0',url:'https://commons.wikimedia.org/wiki/File:Gent_Graslei_zonsondergang.JPG'},
    night:{by:'Martin de Lusenet',lic:'CC BY 2.0',url:'https://commons.wikimedia.org/wiki/File:Gent_(21686748856).jpg'},
  };
  const CLEAR=['clear','mostlyClear','partlyCloudy'];
  const weatherKey=()=>{try{return desktopWeatherState.ghent||null}catch(e){return null}};

  let mode='ghent',shown='',rain=null,rainRaf=0,lastKey='';

  function buildGhent(){
    host.innerHTML=`<div class="wp-ghent"><div class="wp-photos"></div><div class="wp-scrim"></div><canvas class="wp-rain"></canvas>
      <div class="wp-tag"><i></i><span class="wp-tag-text"></span><a class="wp-credit" target="_blank" rel="noopener"></a></div></div>`;
    rain=host.querySelector('.wp-rain');shown='';updateGhent(true);
  }
  // The new photo loads first and then fades in over the old one.
  function showPhoto(name){
    if(name===shown)return;shown=name;host.dataset.photo=name;
    const c=PHOTOS[name],credit=host.querySelector('.wp-credit');credit.href=c.url;credit.textContent=`Photo: ${c.by}, ${c.lic}`;
    const box=host.querySelector('.wp-photos'),img=new Image();img.alt='';img.src=`wallpaper/ghent/${name}.webp`;
    img.decode().catch(()=>{}).then(()=>{
      if(shown!==name||!box.isConnected)return;
      box.appendChild(img);void img.offsetWidth;img.classList.add('on');
      setTimeout(()=>{while(box.firstChild!==img&&box.contains(img))box.firstChild.remove()},REDUCED?0:1400);
    });
  }
  function startRain(intensity){
    cancelAnimationFrame(rainRaf);if(!rain)return;
    const c=rain.getContext('2d');
    if(!intensity||REDUCED){c.clearRect(0,0,rain.width,rain.height);return}
    const dpr=Math.min(2,devicePixelRatio||1);rain.width=innerWidth*dpr;rain.height=innerHeight*dpr;c.setTransform(dpr,0,0,dpr,0,0);
    const drops=Array.from({length:Math.round(140*intensity)},()=>({x:Math.random()*innerWidth,y:Math.random()*innerHeight,v:9+Math.random()*7,l:10+Math.random()*12}));
    const step=()=>{if(document.hidden){rainRaf=requestAnimationFrame(step);return}
      c.clearRect(0,0,innerWidth,innerHeight);c.strokeStyle='rgba(220,232,245,.55)';c.lineWidth=1;c.beginPath();
      for(const d of drops){c.moveTo(d.x,d.y);c.lineTo(d.x-2,d.y+d.l);d.y+=d.v;d.x-=1.2;if(d.y>innerHeight){d.y=-20;d.x=Math.random()*innerWidth}}
      c.stroke();rainRaf=requestAnimationFrame(step)};
    step();
  }
  function ghentTime(){return new Intl.DateTimeFormat(lang()==='en'?'en-GB':lang(),{timeZone:'Europe/Brussels',hour:'2-digit',minute:'2-digit'}).format(new Date())}

  function updateGhent(first){
    if(mode!=='ghent')return;
    const {alt}=sun(new Date(),GHENT.lat,GHENT.lon),key=weatherKey()||'partlyCloudy';
    autoTheme(alt);
    // Light shows the quay by day, Dark by night. Around sunrise and sunset Dark is the blue hour.
    showPhoto(desktop.dataset.theme==='dark'?(alt>-9&&alt<6?'dusk':'night'):CLEAR.includes(key)?'clear':'cloudy');
    const rainy=['drizzle','rain','thunderstorm'].includes(key)?(key==='drizzle'?.5:key==='rain'?1:1.3):0;
    if(first||key!==lastKey){startRain(rainy);lastKey=key}
    let cond='';try{cond=tr(`weather.condition.${key}`)}catch(e){}
    host.querySelector('.wp-tag-text').textContent=`${t('live')} · ${ghentTime()}${cond?' · '+cond:''}`;
  }

  // Theme follows the sun in Ghent unless the visitor flips it by hand this session.
  function manual(){try{return sessionStorage.getItem('themeManual')==='1'}catch(e){return false}}
  function autoTheme(alt){
    if(mode!=='ghent')return;
    const want=alt<2?'dark':'light';
    if(!manual()&&desktop.dataset.theme!==want&&typeof setDesktopTheme==='function')setDesktopTheme(want,false);
  }
  if(typeof toggleDesktopAppearance==='function'){
    const orig=toggleDesktopAppearance;
    window.toggleDesktopAppearance=function(b){try{sessionStorage.setItem('themeManual','1')}catch(e){}const r=orig(b);setTimeout(()=>updateGhent(),50);return r};
  }

  // ── Designer canvas ──
  function buildCanvas(){
    host.innerHTML=`<div class="wp-canvas">
      <div class="wpc-layer" data-depth="4"><div class="wpc wpc-frame"><span class="wpc-frame-label"></span></div></div>
      <div class="wpc-layer" data-depth="10">
        <div class="wpc wpc-swatches" style="left:60px;top:52vh">
          <div class="wpc-swatch"><b style="background:#0d99ff"></b>Blue 500</div>
          <div class="wpc-swatch"><b style="background:#1e1e1e"></b>Ink</div>
          <div class="wpc-swatch"><b style="background:#ffffff"></b>Paper</div>
          <div class="wpc-swatch"><b style="background:#f24822"></b>Coral</div>
          <div class="wpc-swatch"><b style="background:#9747ff"></b>Violet</div>
        </div>
        <div class="wpc wpc-type" style="left:8vw;bottom:118px">Aa<small>Inter · Bold · 96/86</small></div>
      </div>
      <div class="wpc-layer" data-depth="16">
        <svg class="wpc wpc-pen" style="left:calc(100vw - 342px - 250px);top:118px" width="220" height="190" viewBox="0 0 220 190">
          <path d="M14 160 C 40 40, 120 30, 150 90 S 200 170, 206 40"/>
          <path class="h" d="M14 160 L 40 40 M150 90 L 120 30 M150 90 L 180 150 M206 40 L 200 170"/>
          <circle cx="40" cy="40" r="3.5"/><circle cx="120" cy="30" r="3.5"/><circle cx="180" cy="150" r="3.5"/>
          <rect x="10" y="156" width="8" height="8"/><rect x="146" y="86" width="8" height="8"/><rect x="202" y="36" width="8" height="8"/>
        </svg>
        <div class="wpc" style="left:26vw;bottom:132px">
          <div class="wpc-comp" style="margin-bottom:8px"><svg viewBox="0 0 12 12"><path d="M6 1l2.2 2.2L6 5.4 3.8 3.2zM6 6.6l2.2 2.2L6 11 3.8 8.8zM3.2 3.8L5.4 6 3.2 8.2 1 6zM8.8 3.8L11 6 8.8 8.2 6.6 6z" fill="currentColor"/></svg>Button / Primary</div>
          <div style="position:relative;display:inline-block"><div class="wpc-btn">View work →</div><div class="wpc-sel"><i></i><i></i><i></i><i></i></div><div class="wpc-size">Hug × 44</div></div>
        </div>
        <div class="wpc wpc-spacing" style="left:46vw;bottom:150px"><div></div><span></span><div></div><span></span><div></div></div>
      </div>
      <div class="wpc-layer" data-depth="22">
        <div class="wpc wpc-note" style="right:calc(342px + 48px);bottom:112px">Make it obvious.<br>Then make it beautiful.<small>— sticky note on my monitor</small></div>
      </div></div>`;
    const lbl=host.querySelector('.wpc-frame-label');const setL=()=>{lbl.textContent=`Desktop — ${innerWidth}×${innerHeight}`};setL();
    window.addEventListener('resize',setL);
  }
  let px=0,py=0,praf=0;
  window.addEventListener('mousemove',e=>{
    if(mode!=='canvas'||REDUCED)return;px=e.clientX/innerWidth-.5;py=e.clientY/innerHeight-.5;
    if(praf)return;praf=requestAnimationFrame(()=>{praf=0;host.querySelectorAll('.wpc-layer').forEach(l=>{const d=+l.dataset.depth;l.style.transform=`translate(${-px*d}px,${-py*d}px)`})});
  },{passive:true});

  // ── switching ──
  function apply(next,persist){
    mode=next;cancelAnimationFrame(rainRaf);
    desktop.classList.toggle('has-wall',mode!=='classic');desktop.classList.toggle('wall-canvas',mode==='canvas');
    if(mode==='ghent')buildGhent();else if(mode==='canvas')buildCanvas();else host.innerHTML='';
    if(mode!=='ghent')delete host.dataset.photo;
    if(persist){try{localStorage.setItem('roman-wallpaper',mode)}catch(e){}}
    document.querySelectorAll('.wp-opt').forEach(o=>o.setAttribute('aria-checked',String(o.dataset.wall===mode)));
    if(typeof trackEvent==='function'&&persist)trackEvent('wallpaper',{key:mode});
  }
  let saved='ghent';try{saved=localStorage.getItem('roman-wallpaper')||'ghent'}catch(e){}
  apply(saved,false);
  setInterval(()=>{if(!document.hidden)updateGhent()},60000);
  document.addEventListener('visibilitychange',()=>host.classList.toggle('is-paused',document.hidden));
  // pick up the weather as soon as the widget has it
  let tries=0;const wait=setInterval(()=>{tries++;if(weatherKey()&&weatherKey()!==lastKey){updateGhent();clearInterval(wait)}else if(tries>40)clearInterval(wait)},1500);
  window.addEventListener('resize',()=>{if(mode==='ghent'){startRain(lastKey&&['drizzle','rain','thunderstorm'].includes(lastKey)?1:0)}});

  // ── picker in Control Center ──
  const picker=document.createElement('div');picker.className='wp-picker';picker.hidden=true;picker.setAttribute('role','dialog');
  const renderPicker=()=>{picker.setAttribute('aria-label',t('title'));picker.innerHTML=`<h3>${t('title')}</h3><div class="wp-picker-grid" role="radiogroup">${['ghent','canvas','classic'].map(k=>`<button type="button" class="wp-opt" role="radio" data-wall="${k}" aria-checked="${k===mode}"><b class="wp-thumb-${k}"></b><span>${t(k)}</span></button>`).join('')}</div>`;
    picker.querySelectorAll('.wp-opt').forEach(o=>o.addEventListener('click',()=>{apply(o.dataset.wall,true);if(typeof UISound!=='undefined')UISound.toggle?.()}))};
  desktop.appendChild(picker);
  const cc=document.querySelector('.mb-o-cc')?.closest('.mb-icon');
  if(cc){cc.setAttribute('role','button');cc.tabIndex=0;
    const toggle=e=>{e.stopPropagation();renderPicker();picker.hidden=!picker.hidden;if(!picker.hidden)picker.querySelector('[aria-checked="true"]')?.focus()};
    cc.addEventListener('click',toggle);cc.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle(e)}});}
  document.addEventListener('click',e=>{if(!picker.hidden&&!picker.contains(e.target))picker.hidden=true});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')picker.hidden=true});
  window.setWallpaper=m=>apply(m,true);
  window.__updateGhentWallpaper=()=>updateGhent();
})();
