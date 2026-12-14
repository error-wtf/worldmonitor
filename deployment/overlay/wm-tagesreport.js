/* wm-tagesreport.js v1 (2026-12-08)
 * EXIT News · Tagesreport-Panel für die WorldMonitor-Dashboards.
 * Quelle: https://exit-matrix.net/tagesreport-news.json (redigierte Inhalte der
 * Bingsi-Tagesreport-Pipeline — volle Zusammenfassungen, gruppiert nach Region).
 * Regeln (Skill exit-matrix-worldmap): ein Dateiname, Version nur ueber ?v=;
 * Akkordeons OFFEN gerendert (Lino: alle Meldungen sofort sichtbar); Panel darf
 * niemals das Dashboard crashen; kein Eingriff in bestehende Panels.
 */
(() => {
  'use strict';
  if (window.__wmTagesreport) return;
  window.__wmTagesreport = true;

  const FEED_URL = '/tagesreport-news.json';
  const REFRESH_MS = 10 * 60 * 1000;
  const RETRY_MS = 60 * 1000;
  const style = document.createElement('style');
  style.textContent = [
    '#wm-tagesreport .wm-tr-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}',
    '#wm-tagesreport .wm-tr-asof{color:#9baab8;font-size:11px;font-weight:400}',
    '#wm-tagesreport .wm-tr-status{padding:4px 10px 8px;color:#9baab8;font-size:11px}',
    '#wm-tagesreport .wm-tr-group{border-top:1px solid #ffffff18}',
    '#wm-tagesreport .wm-tr-group:first-of-type{border-top:none}',
    '#wm-tagesreport .wm-tr-ghead{width:100%;display:flex;justify-content:space-between;align-items:center;',
    'gap:8px;background:none;border:none;color:#a9ddca;font:600 13px/1.3 inherit;padding:10px 10px 6px;cursor:pointer;text-align:left}',
    '#wm-tagesreport .wm-tr-ghead .wm-tr-count{color:#9baab8;font-weight:400;font-size:11px}',
    '#wm-tagesreport .wm-tr-items{padding:0 10px 8px}',
    '#wm-tagesreport .wm-tr-items.is-closed{display:none}',
    '#wm-tagesreport .wm-tr-item{padding:8px 0;border-bottom:1px solid #ffffff12}',
    '#wm-tagesreport .wm-tr-item:last-child{border-bottom:none}',
    '#wm-tagesreport .wm-tr-item a{color:#a9ddca;text-decoration:none;font-weight:600;font-size:13.5px;line-height:1.4}',
    '#wm-tagesreport .wm-tr-item p{margin:4px 0 0;color:#c9d4dd;font-size:12.5px;line-height:1.5;white-space:pre-line}',
    '#wm-tagesreport .wm-tr-meta{display:block;color:#9baab8;font-size:11px;margin-top:3px}',
    '#wm-tagesreport .wm-tr-more{display:inline-block;margin:2px 10px 10px;color:#a9ddca;font-size:12px}',
  ].join('');
  document.head.append(style);

  let cache = null;
  let pending = false;
  let lastAttempt = 0;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function itemsHtml(div, items) {
    div.replaceChildren();
    for (const it of items) {
      const row = el('div', 'wm-tr-item');
      let url = null;
      try { url = new URL(it.url); } catch { url = null; }
      if (url && ['https:', 'http:'].includes(url.protocol)) {
        const a = el('a');
        a.href = url.href; a.target = '_blank'; a.rel = 'noopener noreferrer';
        a.textContent = it.title || url.hostname;
        row.append(a);
      } else {
        row.append(el('strong', null, it.title || ''));
      }
      if (it.summary) row.append(el('p', null, it.summary));
      const bits = [it.source, it.published].filter(Boolean);
      if (bits.length) row.append(el('span', 'wm-tr-meta', bits.join(' · ')));
      div.append(row);
    }
  }

  function render(data) {
    const panel = document.getElementById('wm-tagesreport');
    if (!panel) return;
    const body = panel.querySelector('.wm-tr-body');
    body.replaceChildren();
    let total = 0;
    for (const g of data.groups || []) {
      if (!g.items || !g.items.length) continue;
      total += g.items.length;
      const sec = el('div', 'wm-tr-group');
      const head = el('button', 'wm-tr-ghead');
      head.type = 'button';
      head.append(el('span', null, g.label), el('span', 'wm-tr-count', String(g.items.length)));
      const items = el('div', 'wm-tr-items');
      itemsHtml(items, g.items);
      head.addEventListener('click', () => items.classList.toggle('is-closed'));
      sec.append(head, items);
      body.append(sec);
    }
    if (!total) {
      body.append(el('p', 'wm-tr-status', 'Keine Meldungen im heutigen Tagesreport.'));
    }
    const more = el('a', 'wm-tr-more', 'Alle Tagesreports ↗');
    more.href = 'https://exit-matrix.net/hessen-news';
    more.target = '_blank'; more.rel = 'noopener noreferrer';
    body.append(more);
    const asof = panel.querySelector('.wm-tr-asof');
    const when = data.asof ? new Date(data.asof) : null;
    asof.textContent = when && Number.isFinite(when.getTime())
      ? 'Stand ' + when.toLocaleString('de-DE') : '';
    panel.querySelector('.wm-tr-status').textContent =
      total + ' redigierte Meldungen · automatisch zusammengestellt · Refresh alle 10 min';
    panel.dataset.renderedAsof = String(data.asof || '');
  }

  async function update() {
    if (pending) return;
    if (cache && Date.now() - lastAttempt < REFRESH_MS) return;
    if (!cache && Date.now() - lastAttempt < RETRY_MS) return;
    lastAttempt = Date.now();
    pending = true;
    try {
      const res = await fetch(FEED_URL, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.groups)) throw new Error('ungueltiges Format');
      cache = data;
      if (document.getElementById('wm-tagesreport')) render(data);
    } catch (err) {
      const panel = document.getElementById('wm-tagesreport');
      if (panel) {
        panel.querySelector('.wm-tr-status').textContent =
          (cache ? 'Letzter Stand bleibt sichtbar. ' : '') + 'Abruf fehlgeschlagen — neuer Versuch folgt.';
      }
    } finally {
      pending = false;
    }
  }

  function tick() {
    const anchor = document.getElementById('exit-gnews-de')
      || document.querySelector('[data-panel="telegram-intel"], [data-panel="x-intel"]')?.parentElement;
    const grid = anchor?.parentElement || document.querySelector('.panels-grid');
    if (!grid) return;
    let panel = document.getElementById('wm-tagesreport');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'wm-tagesreport';
      panel.className = 'panel span-2';
      panel.dataset.tagesreport = '1';
      const header = el('div', 'panel-header');
      const title = el('h2', 'panel-title', 'EXIT News · Tagesreport');
      title.style.fontSize = '14px';
      const asof = el('span', 'wm-tr-asof');
      title.append(' ', asof);
      header.append(title);
      const status = el('div', 'wm-tr-status', 'Tagesreport wird geladen …');
      status.setAttribute('role', 'status');
      const body = el('div', 'wm-tr-body');
      panel.append(header, status, body);
      grid.insertBefore(panel, anchor && anchor.parentElement === grid ? anchor : grid.firstChild);
    }
    if (cache) {
      if (panel.dataset.renderedAsof !== String(cache.asof || '')) render(cache);
    }
    update();
  }

  tick();
  setInterval(tick, 5000);
})();
