/* EXIT-MATRIX Global News Intelligence System — Shared Interactive Portal Client v2.0 */
(() => {
  'use strict';
  const BOOT = window.__EXIT_PORTAL__ || {};
  const SLUG = BOOT.slug || 'news';
  const T = BOOT.i18n || {};
  const LOCALE = T.locale || 'de-DE';
  const fmtT = (str, vars = {}) => {
    let out = String(str || '');
    for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v ?? ''));
    return out;
  };
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];

  // 1. Dark / Light Theme Persistence
  const savedTheme = localStorage.getItem('exit-news-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
  const themeBtn = $('#btn-theme');
  if (themeBtn) {
    const syncLbl = () => {
      const cur = document.documentElement.getAttribute('data-theme');
      themeBtn.textContent = cur === 'light' ? (T.dark || '🌙 Dark') : (T.light || '☀️ Light');
    };
    syncLbl();
    themeBtn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('exit-news-theme', next);
      syncLbl();
    });
  }

  // 2. Mega-Menu Portal Switcher
  const mega = $('#megamenu');
  const megaBtn = $('#btn-megamenu');
  const megaClose = $('#btn-megamenu-close');
  const megaSearch = $('#megamenu-search');
  if (mega && megaBtn) {
    megaBtn.addEventListener('click', () => {
      mega.classList.toggle('open');
      if (mega.classList.contains('open') && megaSearch) megaSearch.focus();
    });
    megaClose?.addEventListener('click', () => mega.classList.remove('open'));
    mega.addEventListener('click', e => { if (e.target === mega) mega.classList.remove('open'); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { mega.classList.remove('open'); $('#modal')?.classList.remove('open'); } });
    megaSearch?.addEventListener('input', () => {
      const q = megaSearch.value.trim().toLowerCase();
      $$('.megamenu-links a', mega).forEach(a => {
        a.style.display = !q || a.textContent.toLowerCase().includes(q) || a.getAttribute('href').toLowerCase().includes(q) ? '' : 'none';
      });
    });
  }

  // 3. Weather Interactive Charts + Lazy Radar Embed
  const wxData = BOOT.weather || null;
  function renderWxSvg(mode) {
    const box = $('#wx-chart-svg-wrap');
    if (!box || !wxData || !Array.isArray(wxData.hourly) || !wxData.hourly.length) return;
    const slice = mode === '72h' ? wxData.hourly.slice(0, 72) : wxData.hourly.slice(0, 24);
    const W = 640, H = 155, padL = 34, padR = 14, padT = 18, padB = 24;
    const iw = W - padL - padR, ih = H - padT - padB;

    let vals, unit, color, bars = null;
    if (mode === 'wind') {
      vals = slice.map(h => h.gusts ?? h.wind ?? 0);
      bars = slice.map(h => h.wind ?? 0);
      unit = 'km/h'; color = '#5cb8ff';
    } else {
      vals = slice.map(h => h.temp ?? 0);
      bars = slice.map(h => h.pop ?? 0);
      unit = '°C'; color = '#5cd6b8';
    }

    const minV = Math.min(...vals, mode === 'wind' ? 0 : Math.min(...vals) - 1);
    const maxV = Math.max(...vals, minV + 2);
    const xAt = i => padL + (i / Math.max(1, slice.length - 1)) * iw;
    const yAt = v => padT + ih - ((v - minV) / (maxV - minV)) * ih;

    const pts = vals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
    const area = `${padL},${padT + ih} ${pts} ${xAt(vals.length - 1).toFixed(1)},${padT + ih}`;

    let barSvg = '';
    if (bars) {
      const bw = Math.max(2, (iw / slice.length) * 0.65);
      const maxBar = mode === 'wind' ? maxV : 100;
      barSvg = bars.map((b, i) => {
        const bh = Math.max(0, (b / Math.max(1, maxBar)) * ih * 0.75);
        return `<rect x="${(xAt(i) - bw / 2).toFixed(1)}" y="${(padT + ih - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${mode === 'wind' ? 'rgba(92,184,255,0.28)' : 'rgba(92,184,255,0.25)'}" rx="1"/>`;
      }).join('');
    }

    const step = Math.max(1, Math.floor(slice.length / 6));
    let labels = '';
    for (let i = 0; i < slice.length; i += step) {
      const t = slice[i].time || '';
      const lbl = mode === '72h' ? `${t.slice(8, 10)}. ${t.slice(11, 13)}h` : `${t.slice(11, 16)}`;
      labels += `<text x="${xAt(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="#8ea5b8" font-size="10" font-family="monospace">${lbl}</text>`;
    }

    box.innerHTML = `<svg class="wx-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Weather ${mode}">
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#1f3142" stroke-dasharray="3,3"/>
      <line x1="${padL}" y1="${padT + ih / 2}" x2="${W - padR}" y2="${padT + ih / 2}" stroke="#1f3142" stroke-dasharray="3,3"/>
      <line x1="${padL}" y1="${padT + ih}" x2="${W - padR}" y2="${padT + ih}" stroke="#2d465c"/>
      <text x="4" y="${padT + 4}" fill="#8ea5b8" font-size="10" font-family="monospace">${maxV.toFixed(0)}${unit}</text>
      <text x="4" y="${padT + ih}" fill="#8ea5b8" font-size="10" font-family="monospace">${minV.toFixed(0)}${unit}</text>
      ${barSvg}
      <polygon points="${area}" fill="${color}" fill-opacity="0.13"/>
      <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>
      ${labels}
    </svg>`;
  }

  $$('[data-wx-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('[data-wx-mode]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderWxSvg(btn.dataset.wxMode);
    });
  });

  const radarBtn = $('#btn-radar');
  const radarBox = $('#radar-box');
  if (radarBtn && radarBox && wxData) {
    radarBtn.addEventListener('click', () => {
      radarBox.classList.toggle('open');
      if (radarBox.classList.contains('open') && !radarBox.dataset.loaded) {
        radarBox.dataset.loaded = '1';
        radarBox.innerHTML = `<iframe title="Live Weather Radar" loading="lazy" src="${wxData.radarEmbedUrl}" referrerpolicy="no-referrer"></iframe>`;
      }
    });
  }

  // 4. Interactive News Search, Facets, Timeframe, View Mode & Live Archive Query
  const state = {
    q: '',
    category: 'all',
    hours: 168,
    sourceId: '',
    lang: '',
    view: 'cards',
    offset: 0,
    limit: 48,
  };

  const feedEl = $('#news-feed');
  const statusEl = $('#feed-status');
  const searchInput = $('#news-search');
  const timeSelect = $('#filter-hours');
  const langSelect = $('#filter-lang');
  const sourceSelect = $('#filter-source');

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDt = iso => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

  function renderArticleCard(it) {
    const isOff = it.verification === 'OFFICIAL_AUTHORITY' || it.verification === 'OFFICIAL_MEASUREMENT';
    const badgeCls = it.brdmapUrl ? 'brdmap' : (isOff ? 'official' : (it.verification === 'SCIENTIFIC_SOURCE' ? 'science' : ''));
    const tags = (it.categories || []).slice(0, 4).map(c => `<span class="tag">${esc(c)}</span>`).join('');
    const brdLink = it.brdmapUrl ? `<a class="btn btn-sm" href="${esc(it.brdmapUrl)}" target="_blank" rel="noopener">BRDMap ↗</a>` : '';
    const dossierBtn = it.clusterId ? `<button class="btn btn-sm" data-open-cluster="${esc(it.clusterId)}">${esc(T.dossierBtn || 'Dossier')}</button>` : '';
    return `<article class="card">
      <div class="card-top">
        <span class="badge ${badgeCls}">${esc(it.source)}</span>
        <span class="card-time">${esc(fmtDt(it.publishedAt))} · ${esc((it.lang || T.lang || 'de').toUpperCase())}</span>
      </div>
      <h3><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a></h3>
      ${it.summary ? `<p class="summary">${esc(it.summary.slice(0, 290))}${it.summary.length > 290 ? ' …' : ''}</p>` : ''}
      <div class="card-foot">
        <div class="card-tags">${tags}</div>
        <div style="display:flex;gap:5px;align-items:center">
          ${dossierBtn}${brdLink}
          <a class="btn btn-sm btn-accent" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(T.sourceLink || 'Quelle ↗')}</a>
        </div>
      </div>
    </article>`;
  }

  function renderClusterCard(cl) {
    const srcs = (cl.sources || []).slice(0, 6).map(s => `<span class="tag">${esc(s)}</span>`).join('');
    return `<article class="card">
      <div class="card-top">
        <span class="badge dossier">${esc(fmtT(T.dossierMeta || '📁 Dossier · {srcs} Quellen · {arts} Meldungen', { srcs: cl.sourceCount, arts: cl.articleCount }))}</span>
        <span class="card-time">${esc(T.update || 'Update')} ${esc(fmtDt(cl.lastSeenAt))}</span>
      </div>
      <h3><a href="${esc(cl.leadUrl || '#')}" target="_blank" rel="noopener noreferrer">${esc(cl.title)}</a></h3>
      ${cl.summary ? `<p class="summary">${esc(cl.summary.slice(0, 320))}</p>` : ''}
      <div class="card-foot">
        <div class="card-tags">${srcs}</div>
        <button class="btn btn-sm btn-accent" data-open-cluster="${esc(cl.clusterId)}">${esc(T.compareAll || 'Alle Quellen vergleichen →')}</button>
      </div>
    </article>`;
  }

  async function refreshFeed() {
    if (!feedEl) return;
    statusEl && (statusEl.textContent = T.searching || 'Suche & filtere Archiv …');
    try {
      if (state.view === 'dossiers') {
        const params = new URLSearchParams({ portal: SLUG, hours: String(state.hours), limit: '35' });
        if (state.category !== 'all') params.set('category', state.category);
        const r = await fetch('/api/news-intel/clusters?' + params);
        const d = await r.json();
        feedEl.className = 'cards-grid';
        feedEl.innerHTML = (d.clusters || []).length
          ? d.clusters.map(renderClusterCard).join('')
          : `<p class="panel-meta">${esc(T.noDossiers || 'Keine mehrfach bestätigten Ereignis-Dossiers für diesen Filter im Zeitfenster.')}</p>`;
        statusEl && (statusEl.textContent = fmtT(T.dossiersStatus || '{n} Ereignis-Dossiers (Zeitfenster {h}h)', { n: (d.clusters || []).length, h: state.hours }));
        return;
      }

      const params = new URLSearchParams({
        portal: SLUG,
        hours: String(state.hours),
        limit: String(state.limit),
        offset: String(state.offset),
      });
      if (state.q) params.set('q', state.q);
      if (state.category !== 'all') params.set('category', state.category);
      if (state.lang) params.set('lang', state.lang);
      if (state.sourceId) params.set('source', state.sourceId);

      const r = await fetch('/api/news-intel/search?' + params);
      const d = await r.json();
      const items = d.items || [];
      feedEl.className = state.view === 'timeline' ? 'cards-grid list-view' : 'cards-grid';
      feedEl.innerHTML = items.length
        ? items.map(renderArticleCard).join('')
        : `<div class="side-box"><p>${esc(T.noArticles || 'Keine Meldungen für diesen Filter gefunden.')}</p></div>`;
      statusEl && (statusEl.textContent = fmtT(T.feedStatus || '{shown} von {total} Meldungen angezeigt (Archiv-Suche aktiv)', { shown: items.length, total: d.total ?? items.length }));
    } catch (e) {
      statusEl && (statusEl.textContent = T.filterError || 'Filter-Abfrage fehlgeschlagen — gespeicherte Ansicht bleibt sichtbar.');
    }
  }

  let debounceT = null;
  searchInput?.addEventListener('input', () => {
    clearTimeout(debounceT);
    debounceT = setTimeout(() => { state.q = searchInput.value.trim(); state.offset = 0; refreshFeed(); }, 280);
  });
  timeSelect?.addEventListener('change', () => { state.hours = Number(timeSelect.value); state.offset = 0; refreshFeed(); });
  langSelect?.addEventListener('change', () => { state.lang = langSelect.value; state.offset = 0; refreshFeed(); });
  sourceSelect?.addEventListener('change', () => { state.sourceId = sourceSelect.value; state.offset = 0; refreshFeed(); });

  $$('[data-subcat]').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('[data-subcat]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.category = btn.dataset.subcat;
      state.offset = 0;
      refreshFeed();
    });
  });

  $$('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('[data-view]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.view = btn.dataset.view;
      refreshFeed();
    });
  });

  // 5. Modal: Event Dossier Comparison & Full Briefing Export
  const modal = $('#modal');
  const modalBody = $('#modal-body');
  const modalTitle = $('#modal-title');
  $('#btn-modal-close')?.addEventListener('click', () => modal?.classList.remove('open'));
  modal?.addEventListener('click', e => { if (e.target === modal) modal.classList.remove('open'); });

  document.addEventListener('click', async e => {
    const clBtn = e.target.closest?.('[data-open-cluster]');
    if (clBtn && modal && modalBody) {
      const cid = clBtn.dataset.openCluster;
      modalTitle.textContent = T.dossierModalTitle || '📁 Ereignis-Dossier · Quellenvergleich';
      modalBody.innerHTML = `<p class="panel-meta">${esc(T.dossierLoading || 'Lade alle verknüpften Originalquellen …')}</p>`;
      modal.classList.add('open');
      try {
        const r = await fetch('/api/news-intel/cluster/' + encodeURIComponent(cid));
        const d = await r.json();
        modalBody.innerHTML = `<div class="mini-list">${(d.articles || []).map(a => `
          <div class="mini-item">
            <span class="badge">${esc(a.source)}</span> <span class="card-time">${esc(fmtDt(a.publishedAt))}</span>
            <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer" style="margin-top:4px">${esc(a.title)} ↗</a>
            ${a.summary ? `<p class="summary" style="margin-top:3px">${esc(a.summary)}</p>` : ''}
          </div>
        `).join('')}</div>`;
      } catch {
        modalBody.innerHTML = `<p>${esc(T.dossierError || 'Dossier konnte nicht geladen werden.')}</p>`;
      }
    }
  });

  $$('[data-briefing-fmt]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const fmt = btn.dataset.briefingFmt;
      if (!modal || !modalBody) return;
      modalTitle.textContent = fmtT(T.briefingModalTitle || '📋 Vollständiges Briefing · {title} ({fmt})', { title: BOOT.title || SLUG, fmt: fmt.toUpperCase() });
      modalBody.innerHTML = `<p class="panel-meta">${esc(T.briefingLoading || 'Erstelle vollständiges Briefing aus Live-Daten …')}</p>`;
      modal.classList.add('open');
      try {
        const r = await fetch(`/api/news-intel/briefing/${encodeURIComponent(SLUG)}?format=${encodeURIComponent(fmt)}`);
        const text = await r.text();
        modalBody.innerHTML = `<p class="panel-meta">${esc(T.directApi || 'Direkt-API:')} <a href="/api/news-intel/briefing/${encodeURIComponent(SLUG)}?format=${encodeURIComponent(fmt)}" target="_blank">/api/news-intel/briefing/${esc(SLUG)}?format=${esc(fmt)} ↗</a></p><pre>${esc(text)}</pre>`;
      } catch {
        modalBody.innerHTML = `<p>${esc(T.briefingError || 'Briefing konnte nicht geladen werden.')}</p>`;
      }
    });
  });

  // 6. Special Widgets for /krypto and /autoritarismus
  const cryptoBox = $('#live-crypto-widget');
  if (cryptoBox) {
    fetch('/worldmapp/exit-api/crypto').then(r => r.json()).then(d => {
      if (!d?.quotes?.length) return;
      cryptoBox.innerHTML = `<div class="wx-metrics">${d.quotes.map(q => `
        <div class="wx-m">
          <span>${esc(q.name)} (${esc(q.symbol)})</span>
          <strong>${Number(q.eur).toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: q.eur < 10 ? 4 : 2 })}</strong>
          <span style="color:${q.change24h >= 0 ? 'var(--ok)' : 'var(--danger)'}">${q.change24h >= 0 ? '+' : ''}${Number(q.change24h || 0).toFixed(2)}% (24h)</span>
        </div>
      `).join('')}</div>`;
    }).catch(() => {});
  }

  const baroBox = $('#live-barometer-widget');
  if (baroBox) {
    fetch('/worldmapp/exit-api/barometer').then(r => r.json()).then(d => {
      const top = (d.countries || []).filter(c => ['DE', 'IT', 'CH', 'FR', 'US', 'HU', 'PL', 'RU', 'CN', 'TR', 'IL', 'UA'].includes(c.iso2));
      baroBox.innerHTML = `<div class="cards-grid">${top.map(c => `
        <div class="card">
          <div class="card-top"><span class="badge">${esc(c.iso2)}</span><strong>${esc(c.name)}</strong></div>
          <div class="panel-meta">Mitsprache & Rechenschaft: ${c.voice ? c.voice.value.toFixed(1) + '/100 (' + c.voice.year + ')' : '—'}</div>
          <div class="panel-meta">Rechtsstaatlichkeit: ${c.ruleOfLaw ? c.ruleOfLaw.value.toFixed(1) + '/100 (' + c.ruleOfLaw.year + ')' : '—'}</div>
        </div>
      `).join('')}</div>`;
    }).catch(() => {});
  }

  // Initial weather SVG render
  if (wxData?.hourly?.length) renderWxSvg('24h');
})();
