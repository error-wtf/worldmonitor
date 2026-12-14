// Full native dashboard; companion data never hides or resizes its panels.
// Theme follows the app default (worldmonitor.app template) - no forced override.
// Updated 2026-12-08: Moved bottom EXIT-News button into top .dashboard-tablist right behind AfD-Verbotsverfahren as "NEWS".

function wmLinuxSimLinks(){
 if(document.getElementById('wm-linux-simulator-links'))return;
 const list=document.querySelector('.dashboard-tablist');
 if(!list)return;
 const group=document.createElement('span');
 group.id='wm-linux-simulator-links';
 group.className='dashboard-tab-label';
 group.style.cssText='display:inline-flex;align-items:center;align-self:center;gap:4px;flex-shrink:0;padding:0 4px;margin-left:6px;order:9999;';
 group.setAttribute('role','group');
 group.setAttribute('aria-label','Linux simulators on meuLinux');
 const ns='http://www.w3.org/2000/svg';
 for(const [slug,name,shape] of [["kali", "Kali Linux", "M12.778 5.943s-1.97-.13-5.327.92c-3.42 1.07-5.36 2.587-5.36 2.587s5.098-2.847 10.852-3.008zm7.351 3.095l.257-.017s-1.468-1.78-4.278-2.648c1.58.642 2.954 1.493 4.021 2.665zm.42.74c.039-.068.166.217.263.337.004.024.01.039-.045.027-.005-.025-.013-.032-.013-.032s-.135-.08-.177-.137c-.041-.057-.049-.157-.028-.195zm3.448 8.479s.312-3.578-5.31-4.403a18.277 18.277 0 0 0-2.524-.187c-4.506.06-4.67-5.197-1.275-5.462 1.407-.116 3.087.643 4.73 1.408-.007.204.002.385.136.552.134.168.648.35.813.445.164.094.691.43 1.014.85.07-.131.654-.512.654-.512s-.14.003-.465-.119c-.326-.122-.713-.49-.722-.511-.01-.022-.015-.055.06-.07.059-.049-.072-.207-.13-.265-.058-.058-.445-.716-.454-.73-.009-.016-.012-.031-.04-.05-.085-.027-.46.04-.46.04s-.575-.283-.774-.893c.003.107-.099.224 0 .469-.3-.127-.558-.344-.762-.88-.12.305 0 .499 0 .499s-.707-.198-.82-.85c-.124.293 0 .469 0 .469s-1.153-.602-3.069-.61c-1.283-.118-1.55-2.374-1.43-2.754 0 0-1.85-.975-5.493-1.406-3.642-.43-6.628-.065-6.628-.065s6.45-.31 11.617 1.783c.176.785.704 2.094.989 2.723-.815.563-1.733 1.092-1.876 2.97-.143 1.878 1.472 3.53 3.474 3.58 1.9.102 3.214.116 4.806.942 1.52.84 2.766 3.4 2.89 5.703.132-1.709-.509-5.383-3.5-6.498 4.181.732 4.549 3.832 4.549 3.832zM12.68 5.663l-.15-.485s-2.484-.441-5.822-.204C3.37 5.211 0 6.38 0 6.38s6.896-1.735 12.68-.717Z"], ["cachyos", "CachyOS", "M5.301 2.646 0 11.771l5.541 9.583h11.486l2.904-5.017H8.102l-2.56-4.429L8.067 7.54h6.063l2.83-4.893ZM20.058 4.12a.748.748 0 0 0 0 1.496.748.748 0 0 0 0-1.496m-1.983 4.303a1.45 1.45 0 0 0 0 2.9 1.45 1.45 0 0 0 0-2.9m4.02 3.98a1.904 1.904 0 0 0 0 3.809 1.904 1.904 0 0 0 0-3.81"], ["zorin", "Zorin OS", "M4 18.944L5.995 22.4h12.01L20 18.944H4zM24 12l-2.013 3.488H9.216l12.771-6.976L24 12zM0 12l2.013-3.488h12.771L2.013 15.488 0 12zm4-6.944L5.995 1.6h12.01L20 5.056H4z"]]){
  const link=document.createElement('a');
  link.href='https://meulinux.com/en/simulator/'+slug+'/';
  link.target='_blank';
  link.rel='noopener noreferrer';
  link.title=name+' · meuLinux ↗';
  link.setAttribute('aria-label',name+' · meuLinux');
  link.style.cssText='display:inline-grid;place-items:center;min-width:36px;min-height:36px;color:inherit';
  const icon=document.createElementNS(ns,'svg');
  icon.setAttribute('viewBox','0 0 24 24');
  icon.setAttribute('width','19');
  icon.setAttribute('height','19');
  icon.setAttribute('aria-hidden','true');
  const path=document.createElementNS(ns,'path');
  path.setAttribute('fill','currentColor');
  path.setAttribute('d',shape);
  icon.append(path);link.append(icon);group.append(link);
 }
 list.append(group);
}

function openExitNewsDialog(){
 const lang=(new URLSearchParams(location.search).get('lang')||document.documentElement.lang||'de').slice(0,2);
 const liveDialog=document.getElementById('exit-companion');
 if(!(liveDialog instanceof HTMLDialogElement))return;
 const liveFrame=liveDialog.querySelector('iframe');
 if(liveFrame&&!liveFrame.getAttribute('src'))liveFrame.src='/worldmapp/news.html?lang='+lang;
 if(!liveDialog.open)liveDialog.showModal();
}

function ensureNewsTopButton(){
 wmLinuxSimLinks();
 // Remove legacy duplicate tab & legacy floating bottom button if present
 const oldTab=document.getElementById('exit-news-tab');
 if(oldTab)oldTab.remove();
 const oldFloat=document.getElementById('exit-companion-button');
 if(oldFloat)oldFloat.remove();

 const list=document.querySelector('.dashboard-tablist');
 if(!list)return;
 let btn=document.getElementById('wm-news-tab-btn');
 if(!btn){
  btn=document.createElement('button');
  btn.id='wm-news-tab-btn';
  btn.type='button';
  btn.textContent='NEWS';
  btn.title='EXIT-News — Nachrichten, Krypto, Wetter & Portale';
  btn.setAttribute('aria-haspopup','dialog');
  btn.style.cssText='margin-left:6px;padding:4px 10px;border-radius:8px;border:1px solid #2c4557;' +
    'background:#10161d;color:#60dcb4;font:700 11px monospace;cursor:pointer;white-space:nowrap;flex-shrink:0;';
  btn.addEventListener('click',openExitNewsDialog);
 }
 // Keep NEWS directly behind AfD-Verbotsverfahren, and OS simulator links (#wm-linux-simulator-links) right behind NEWS at the very end!
 const afd=document.getElementById('wm-afd-tab-btn');
 if(afd&&afd.parentElement===list){
  if(afd.nextElementSibling!==btn)list.insertBefore(btn,afd.nextElementSibling);
 }else if(btn.parentElement!==list){
  list.appendChild(btn);
 }
 const osLinks=document.getElementById('wm-linux-simulator-links');
 if(osLinks){
  if(osLinks.parentElement!==list||list.lastElementChild!==osLinks)list.appendChild(osLinks);
 }
}

function exitCompanion(){
 if(!document.body)return;
 const lang=(new URLSearchParams(location.search).get('lang')||document.documentElement.lang||'de').slice(0,2);
 const text=(de,it,en)=>({de,it,en}[lang]||de);
 if(!document.getElementById('exit-companion')){
  const dialog=document.createElement('dialog');
  dialog.id='exit-companion';
  dialog.setAttribute('aria-label','EXIT-News · Welt, Deutschland, Italien, Frankreich, Spanien, Krypto und Wetter');
  const bar=document.createElement('div');
  bar.id='exit-companion-bar';
  const portalLink=document.createElement('a');
  portalLink.href='/news';
  portalLink.target='_blank';
  portalLink.rel='noopener';
  portalLink.textContent='⚡ Vollportal /news ↗';
  portalLink.style.cssText='color:#60dcb4;font:600 12px monospace;text-decoration:none;padding:4px 10px;border:1px solid #2c4a46;border-radius:6px;background:#10241f;';
  const close=document.createElement('button');
  close.id='exit-companion-close';
  close.type='button';
  close.textContent=text('Schließen ×','Chiudi ×','Close ×');
  bar.append(portalLink,close);
  const frame=document.createElement('iframe');
  frame.title='EXIT-News · Nachrichten, Kryptokurse und Wetter';
  new MutationObserver(()=>{
   const l=document.documentElement.lang.slice(0,2);
   close.textContent=({de:'Schließen ×',it:'Chiudi ×',en:'Close ×'}[l]||'Close ×');
   if(frame.hasAttribute('src'))frame.src='/worldmapp/news.html?lang='+l;
  }).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  dialog.append(bar,frame);
  document.body.append(dialog);
  document.addEventListener('click',event=>{
   const target=event.target instanceof Element?event.target:null;
   const liveDialog=document.getElementById('exit-companion');
   if(!(liveDialog instanceof HTMLDialogElement))return;
   if(target?.closest('#exit-companion-close')){liveDialog.close();return;}
   if(target===liveDialog){liveDialog.close();return;}
  });
 }
 window.__exitCompanionOpen=openExitNewsDialog;
 ensureNewsTopButton();
 setInterval(ensureNewsTopButton,2000);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',exitCompanion,{once:true});else exitCompanion();

// Custom 18px pointer-captured middle scrollbar for #panelsGrid (desktop split-view; never touches map!)
function initPanelsScrollbar(){
 if(window.__wmPanelsScrollbarInit)return;
 window.__wmPanelsScrollbarInit=true;
 const rail=document.createElement('div');
 rail.id='wm-panels-scrollbar';
 rail.className='is-hidden';
 rail.setAttribute('aria-label','Panels Scrollbar');
 const btnUp=document.createElement('button');
 btnUp.type='button';btnUp.className='wm-sb-btn';btnUp.textContent='▲';btnUp.title='Nach oben scrollen';
 const track=document.createElement('div');
 track.className='wm-sb-track';
 const thumb=document.createElement('div');
 thumb.className='wm-sb-thumb';
 track.appendChild(thumb);
 const btnDown=document.createElement('button');
 btnDown.type='button';btnDown.className='wm-sb-btn';btnDown.textContent='▼';btnDown.title='Nach unten scrollen';
 rail.append(btnUp,track,btnDown);
 document.body.appendChild(rail);

 let dragging=false,dragStartY=0,dragStartScroll=0,holdTimer=null;
 let boundGrid=null;

 function getGrid(){return document.getElementById('panelsGrid');}

 function sync(){
  const g=getGrid();
  if(!g||window.innerWidth<=768){rail.classList.add('is-hidden');return;}
  const r=g.getBoundingClientRect();
  const maxScroll=g.scrollHeight-g.clientHeight;
  if(r.width<120||r.height<120||maxScroll<=4){rail.classList.add('is-hidden');return;}
  rail.classList.remove('is-hidden');
  rail.style.left=Math.round(r.right-18)+'px';
  rail.style.top=Math.round(r.top)+'px';
  rail.style.height=Math.round(r.height)+'px';
  const trackH=Math.max(40,track.clientHeight||(r.height-40));
  const thumbH=Math.max(54,Math.min(trackH*0.5,Math.round((g.clientHeight/g.scrollHeight)*trackH)));
  const maxThumbTop=Math.max(1,trackH-thumbH);
  const ratio=Math.max(0,Math.min(1,g.scrollTop/maxScroll));
  thumb.style.height=thumbH+'px';
  thumb.style.top=Math.round(ratio*maxThumbTop)+'px';
  if(boundGrid!==g){
   boundGrid=g;
   g.addEventListener('scroll',sync,{passive:true});
  }
 }

 thumb.addEventListener('pointerdown',e=>{
  const g=getGrid();if(!g)return;
  e.preventDefault();e.stopPropagation();
  dragging=true;dragStartY=e.clientY;dragStartScroll=g.scrollTop;
  thumb.classList.add('is-dragging');
  try{thumb.setPointerCapture(e.pointerId);}catch{}
 });
 thumb.addEventListener('pointermove',e=>{
  if(!dragging)return;
  const g=getGrid();if(!g)return;
  const maxScroll=Math.max(1,g.scrollHeight-g.clientHeight);
  const trackH=Math.max(40,track.clientHeight);
  const thumbH=thumb.offsetHeight||54;
  const maxThumbTop=Math.max(1,trackH-thumbH);
  const dy=e.clientY-dragStartY;
  g.scrollTop=Math.max(0,Math.min(maxScroll,dragStartScroll+(dy/maxThumbTop)*maxScroll));
  sync();
 });
 const endDrag=e=>{
  if(!dragging)return;
  dragging=false;
  thumb.classList.remove('is-dragging');
  try{thumb.releasePointerCapture(e.pointerId);}catch{}
 };
 thumb.addEventListener('pointerup',endDrag);
 thumb.addEventListener('pointercancel',endDrag);

 track.addEventListener('pointerdown',e=>{
  if(e.target===thumb)return;
  const g=getGrid();if(!g)return;
  e.preventDefault();
  const tr=track.getBoundingClientRect();
  const thumbH=thumb.offsetHeight||54;
  const clickY=Math.max(0,Math.min(tr.height-thumbH,e.clientY-tr.top-thumbH/2));
  const ratio=clickY/Math.max(1,tr.height-thumbH);
  g.scrollTop=Math.round(ratio*(g.scrollHeight-g.clientHeight));
  sync();
 });

 function startStep(dir){
  const step=()=>{const g=getGrid();if(g){g.scrollTop+=dir*320;sync();}};
  step();
  clearInterval(holdTimer);
  holdTimer=setInterval(step,110);
 }
 function stopStep(){clearInterval(holdTimer);holdTimer=null;}
 btnUp.addEventListener('pointerdown',e=>{e.preventDefault();startStep(-1);});
 btnDown.addEventListener('pointerdown',e=>{e.preventDefault();startStep(1);});
 ['pointerup','pointerleave','pointercancel'].forEach(ev=>{
  btnUp.addEventListener(ev,stopStep);
  btnDown.addEventListener(ev,stopStep);
 });

 rail.addEventListener('wheel',e=>{
  const g=getGrid();if(!g)return;
  e.preventDefault();
  g.scrollTop+=e.deltaY;
  sync();
 },{passive:false});

 window.addEventListener('resize',sync);
 setInterval(sync,500);
 sync();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initPanelsScrollbar,{once:true});else initPanelsScrollbar();
