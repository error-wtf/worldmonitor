(function () {
  'use strict';
  if (window.__wmNewsTabs) return;
  window.__wmNewsTabs = true;
  var SCALE_KEY = 'wm-news-tab-scale-v1';
  var ORDER = [
    'world', 'de', 'berlin', 'hessen', 'local', 'stralsund', 'mv', 'brdmap',
    'it', 'sardegna', 'torino', 'basel', 'eu', 'us',
    'science', 'space', 'cybersecurity', 'climate', 'brief', 'weather',
    'disasters', 'crime', 'protests', 'strikes', 'conflicts', 'human_rights', 'barometer',
    'trade', 'crypto', 'satire', 'sourcehealth'
  ];
  var RANK = {}; ORDER.forEach(function (id, i) { RANK[id] = i; });

  function resort() {
    var list = document.querySelector('.tabs');
    if (!list) return;
    var btns = list.querySelectorAll('button[data-tab]');
    if (!btns.length) return;
    btns.forEach(function (b, i) {
      var r = RANK[b.getAttribute('data-tab')];
      b.style.order = String(r === undefined ? 90 + i : r);
    });
  }
  resort();
  setInterval(resort, 1200);

  var css = [
    '.tabs{gap:5px !important;flex-wrap:wrap !important;}',
    '.tabs button{flex:1 0 11% !important;font-size:calc(13px * var(--wm-ntab-scale,1.15)) !important;',
    ' padding:7px 12px !important;border-radius:7px !important;min-height:34px !important;}',
    '.aside-title{font-size:calc(13px * var(--wm-ntab-scale,1.15)) !important;}',
    '.wm-ntab-bar{display:flex;gap:6px;align-items:center;padding:4px 10px;}',
    '.wm-ntab-bar button{cursor:pointer;border:1px solid #2a3550;background:#101828;',
    ' color:#9fb3d1;border-radius:6px;font-size:13px;padding:3px 10px;}',
    '.wm-ntab-bar button:hover{color:#fff;border-color:#4cc9f0;}',
    '.wm-ntab-bar .lbl{color:#5b7089;font-size:11px;}',
    '@media(max-width:700px){.tabs{flex-wrap:nowrap !important;overflow-x:auto !important;-webkit-overflow-scrolling:touch;gap:6px !important;padding:6px 10px 8px !important;scrollbar-width:none;}.tabs::-webkit-scrollbar{display:none;}.tabs button{flex:0 0 auto !important;white-space:nowrap !important;font-size:12px !important;padding:6px 11px !important;min-height:32px !important;}.aside-title{font-size:10px !important;padding:8px 10px 4px !important;}.wm-ntab-bar{display:none !important;}}'
  ].join('');
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  function applyScale(s) {
    document.documentElement.style.setProperty('--wm-ntab-scale', String(s));
    try { localStorage.setItem(SCALE_KEY, String(s)); } catch (e) {}
  }
  var saved = 1.15;
  try { saved = parseFloat(localStorage.getItem(SCALE_KEY)) || 1.15; } catch (e) {}
  applyScale(Math.min(2.6, Math.max(0.8, saved)));

  document.addEventListener('wheel', function (e) {
    if (!e.ctrlKey) return;
    var tabs = e.target.closest && e.target.closest('.tabs');
    if (!tabs) return;
    e.preventDefault();
    var cur = parseFloat(localStorage.getItem(SCALE_KEY)) || 1.15;
    applyScale(Math.min(2.6, Math.max(0.8, cur + (e.deltaY < 0 ? 0.1 : -0.1))));
  }, { passive: false });

  function addBar() {
    if (document.querySelector('.wm-ntab-bar')) return;
    var tabs = document.querySelector('.tabs');
    if (!tabs || !tabs.parentElement) return;
    var bar = document.createElement('div');
    bar.className = 'wm-ntab-bar';
    var lbl = document.createElement('span'); lbl.className = 'lbl'; lbl.textContent = 'Tab-Größe:';
    var minus = document.createElement('button'); minus.textContent = '−'; minus.title = 'Tabs kleiner';
    var plus = document.createElement('button'); plus.textContent = '+'; plus.title = 'Tabs größer';
    minus.addEventListener('click', function () { applyScale(Math.min(2.6, Math.max(0.8, (parseFloat(localStorage.getItem(SCALE_KEY)) || 1.15) - 0.12))); });
    plus.addEventListener('click', function () { applyScale(Math.min(2.6, Math.max(0.8, (parseFloat(localStorage.getItem(SCALE_KEY)) || 1.15) + 0.12))); });
    bar.appendChild(lbl); bar.appendChild(minus); bar.appendChild(plus);
    tabs.parentElement.insertBefore(bar, tabs.nextSibling);
  }
  addBar();
  setInterval(addBar, 2000);
})();
