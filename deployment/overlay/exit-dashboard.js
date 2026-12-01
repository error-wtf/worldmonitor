// Full native dashboard; companion data never hides or resizes its panels.
// Theme follows the app default (worldmonitor.app template) - no forced override.

// --- EXIT News als echter Tab in der Dashboard-Tab-Leiste ---
// Distro marks: Simple Icons (CC0 project); logos identify their respective projects.
function wmLinuxSimLinks(){
 const list=document.querySelector('.dashboard-tablist');
 if(!list||list.querySelector('#wm-linux-simulator-links'))return;
 const group=document.createElement('span');
 group.id='wm-linux-simulator-links';
 group.className='dashboard-tab-label';
 group.style.cssText='display:inline-flex;align-items:center;gap:2px;flex-shrink:0;padding:0';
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

function exitNewsTab(){
 wmLinuxSimLinks();
 if(document.getElementById('exit-news-tab'))return;
 const list=document.querySelector('.dashboard-tablist');
 if(!list)return;
 const tab=document.createElement('button');
 tab.id='exit-news-tab';
 tab.className='dashboard-tab-label';
 tab.type='button';
 tab.textContent='EXIT News';
 tab.title='EXIT News — Nachrichten, Krypto & Rechte';
 tab.addEventListener('click',()=>{
  const btn=document.getElementById('exit-companion-button');
  if(btn)btn.click();
  else if(window.__exitCompanionOpen)window.__exitCompanionOpen();
 });
 list.appendChild(tab);
 // Observer falls die tablist spaeter neu gerendert wird:
 new MutationObserver(()=>{if(!document.getElementById('exit-news-tab')&&list.isConnected){list.appendChild(tab);}}).observe(list,{childList:true});
}

function exitCompanion(){
 if(!document.body)return;
 const lang=(new URLSearchParams(location.search).get('lang')||document.documentElement.lang||'de').slice(0,2);
 const text=(de,it,en)=>({de,it,en}[lang]||de);
 if(document.getElementById('exit-companion-button'))return;
 const button=document.createElement('button');button.id='exit-companion-button';button.textContent=text('EXIT · News, Krypto & Rechte','EXIT · Notizie, cripto e diritti','EXIT · News, crypto & rights');button.setAttribute('aria-haspopup','dialog');
 const dialog=document.createElement('dialog');dialog.id='exit-companion';dialog.setAttribute('aria-label','Welt, Deutschland, Italien, Kryptokurse und Wetter');
 const close=document.createElement('button');close.id='exit-companion-close';close.textContent=text('Schließen ×','Chiudi ×','Close ×');
 const frame=document.createElement('iframe');frame.title='Nachrichten, Kryptokurse und Wetter';
 new MutationObserver(()=>{const l=document.documentElement.lang.slice(0,2);button.textContent=({de:'EXIT · News, Krypto & Rechte',it:'EXIT · Notizie, cripto e diritti',en:'EXIT · News, crypto & rights'}[l]||'EXIT · News');close.textContent=({de:'Schließen ×',it:'Chiudi ×',en:'Close ×'}[l]||'Close ×');if(frame.hasAttribute('src'))frame.src='/worldmapp/news.html?lang='+l;}).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 dialog.append(close,frame);document.body.append(button,dialog);
 document.addEventListener('click',event=>{
  const target=event.target instanceof Element?event.target:null;
  const liveDialog=document.getElementById('exit-companion');
  if(!(liveDialog instanceof HTMLDialogElement))return;
  if(target?.closest('#exit-companion-close')){liveDialog.close();return;}
  if(!target?.closest('#exit-companion-button'))return;
  const liveFrame=liveDialog.querySelector('iframe');
  if(liveFrame&&!liveFrame.getAttribute('src'))liveFrame.src='/worldmapp/news.html?lang='+(document.documentElement.lang||lang).slice(0,2);
  liveDialog.showModal();
 });
 exitNewsTab();
 // falls die tablist spaeter mountet:
 const tabObs=new MutationObserver(()=>{exitNewsTab();});
 tabObs.observe(document.body,{childList:true,subtree:true});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',exitCompanion,{once:true});else exitCompanion();
