import { renderGoogleTranslateHead, renderGoogleTranslateWidget, renderGoogleTranslateScript } from './google_translate.mjs';
/**
 * Shared SSR HTML Portal Renderer for all 74+ EXIT-MATRIX News Intelligence Portals.
 * Enforces:
 *   - Original ERROR.WTF logo exclusively (header, favicons, PWA manifest, OG image — NO mushroom icon!)
 *   - 100% Native Primary Language Localization (DE / IT / FR / ES) across UI, Weather, Marine,
 *     15-Point Situation Reports, Briefings, RSS/Atom, and interactive client widgets
 *   - Mandatory Worldmap + BRDMap links (regionalized per portal!)
 *   - Maximum-detail Weather Dashboard (current 16+ metrics, DWD warnings, PEGELONLINE gauges,
 *     Ostsee/Nordsee/Mediterranean/Atlantic marine telemetry, 24h/72h SVG charts, 14-day forecast, AQI/pollen, radar)
 *   - Overarching News Briefings + 15-Point Situation Report + Event Dossiers + Source Coverage & Health
 */

import {
  normLang,
  getLocale,
  t,
  translateWmo,
  translateCompass,
  translateSeaState,
  translateAqi,
  clientI18nBundle,
} from './i18n.mjs';

const BRAND_LOGO = '/news-assets/brand/error-wtf-logo.png';
const BRAND_OG = 'https://exit-matrix.net/news-assets/brand/og-image.png';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtDateTime(iso, lang = 'de') {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(getLocale(lang), { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function fmtDayShort(iso, lang = 'de') {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return iso.slice(5, 10);
  return d.toLocaleDateString(getLocale(lang), { weekday: 'short', day: '2-digit', month: '2-digit' });
}

function renderSsrSvg(hourly, lang = 'de') {
  const slice = (hourly || []).slice(0, 24);
  if (!slice.length) {
    const emptyMsg = lang === 'it' ? 'Andamento orario temporaneamente non disponibile.'
      : lang === 'fr' ? 'Évolution horaire temporairement indisponible.'
      : lang === 'es' ? 'Evolución horaria temporalmente no disponible.'
      : 'Stündlicher Verlauf aktuell nicht verfügbar.';
    return `<p class="panel-meta">${emptyMsg}</p>`;
  }
  const W = 640, H = 155, padL = 34, padR = 14, padT = 18, padB = 24;
  const iw = W - padL - padR, ih = H - padT - padB;
  const vals = slice.map(h => h.temp ?? 0);
  const minV = Math.min(...vals) - 1;
  const maxV = Math.max(...vals, minV + 2);
  const xAt = i => padL + (i / Math.max(1, slice.length - 1)) * iw;
  const yAt = v => padT + ih - ((v - minV) / (maxV - minV)) * ih;
  const pts = vals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
  const area = `${padL},${padT + ih} ${pts} ${xAt(vals.length - 1).toFixed(1)},${padT + ih}`;
  const bw = Math.max(3, (iw / slice.length) * 0.65);
  const bars = slice.map((h, i) => {
    const bh = Math.max(0, ((h.pop ?? 0) / 100) * ih * 0.72);
    return `<rect x="${(xAt(i) - bw / 2).toFixed(1)}" y="${(padT + ih - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="rgba(92,184,255,0.24)" rx="1"/>`;
  }).join('');
  return `<svg class="wx-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(t(lang, 'wxChart24'))}">
    <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#1f3142" stroke-dasharray="3,3"/>
    <line x1="${padL}" y1="${padT + ih}" x2="${W - padR}" y2="${padT + ih}" stroke="#2d465c"/>
    <text x="4" y="${padT + 4}" fill="#8ea5b8" font-size="10" font-family="monospace">${maxV.toFixed(0)}°C</text>
    <text x="4" y="${padT + ih}" fill="#8ea5b8" font-size="10" font-family="monospace">${minV.toFixed(0)}°C</text>
    ${bars}
    <polygon points="${area}" fill="#5cd6b8" fill-opacity="0.13"/>
    <polyline points="${pts}" fill="none" stroke="#5cd6b8" stroke-width="2.2" stroke-linejoin="round"/>
  </svg>`;
}

function renderWeatherPanel(wx, portal, lang = 'de') {
  if (!wx) return '';
  const c = wx.current;
  const aq = wx.airQuality;
  const m = wx.marine;
  const pegel = (wx.pegel || []).filter(p => p.ok);
  const warns = wx.dwdWarnings || [];

  const warnHtml = warns.length
    ? warns.slice(0, 4).map(w => `
        <div class="alert-banner">
          <strong>⚠️ AMTLICHE DWD-WARNUNG (Stufe ${esc(w.level)}): ${esc(w.headline)}</strong> · ${esc(w.regionName)}<br>
          <span>${esc(w.description)}</span>
          ${w.instruction ? `<br><small>${esc(w.instruction)}</small>` : ''}
        </div>`).join('')
    : '';

  const curCond = c ? translateWmo(c.weatherCode, lang, c.condition) : '';
  const curWindDir = c ? translateCompass(c.windCompass, lang) : '—';

  const metricsHtml = c ? `
    <div class="wx-metrics">
      <div class="wx-m"><span>${esc(t(lang, 'wxFeels'))}</span><strong>${c.feels ?? '—'} °C</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxHumidity'))}</span><strong>${c.humidity ?? '—'} %</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxPressure'))}</span><strong>${c.pressureMsl ?? '—'} hPa</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxDewPoint'))}</span><strong>${c.dewPoint ?? '—'} °C</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxWind'))}</span><strong>${c.windSpeed ?? '—'} km/h ${esc(curWindDir)}</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxGusts'))}</span><strong>${c.windGusts ?? '—'} km/h</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxClouds'))}</span><strong>${c.cloudCover ?? '—'} %</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxVisibility'))}</span><strong>${c.visibilityKm ?? '—'} km</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxPrecip'))}</span><strong>${c.precipitation ?? 0} mm</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxSnow'))}</span><strong>${c.snowfall ?? 0} cm / ${c.snowDepthCm ?? 0} cm</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxFrost'))}</span><strong>${c.frost ? esc(t(lang, 'wxFrostRisk')) : esc(t(lang, 'wxNoFrost'))}${c.glazeRisk ? ' ⚠️' : ''}</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxUvDaylight'))}</span><strong>UV ${c.uvMaxToday ?? '—'} · ${c.daylightHours ?? '—'} h</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxSun'))} ↑</span><strong>${esc(c.sunrise?.slice(11, 16) || '—')}</strong></div>
      <div class="wx-m"><span>${esc(t(lang, 'wxSun'))} ↓</span><strong>${esc(c.sunset?.slice(11, 16) || '—')}</strong></div>
    </div>` : '<p class="panel-meta">—</p>';

  const seaReg = portal.weather?.seaRegion || m?.seaRegion || wx.seaRegion || '';
  const isMed = seaReg === 'mediterranean';
  const isIntlSea = ['mediterranean', 'italy', 'france', 'spain'].includes(seaReg);

  const marineTitle = seaReg === 'mediterranean'
    ? t(lang, 'wxMarineTitleMed')
    : seaReg === 'italy'
      ? t(lang, 'wxMarineTitleIt')
      : seaReg === 'france'
        ? t(lang, 'wxMarineTitleFr')
        : seaReg === 'spain'
          ? t(lang, 'wxMarineTitleEs')
          : t(lang, 'wxMarineTitleDe');

  const marineLinksHtml = seaReg === 'mediterranean'
    ? '<a href="https://www.meteoam.it/it/meteomar" target="_blank" rel="noopener">Meteomar ↗</a> · <a href="https://www.sar.sardegna.it/" target="_blank" rel="noopener">ARPAS Sardegna ↗</a> · <a href="https://www.sardegnaambiente.it/protezionecivile/" target="_blank" rel="noopener">Protezione Civile ↗</a>'
    : seaReg === 'italy'
      ? '<a href="https://www.meteoam.it/it/meteomar" target="_blank" rel="noopener">Meteomar Italia ↗</a> · <a href="https://mappe.protezionecivile.gov.it/" target="_blank" rel="noopener">Protezione Civile ↗</a>'
      : seaReg === 'france'
        ? '<a href="https://meteofrance.com/meteo-marine" target="_blank" rel="noopener">Météo-France Marine ↗</a> · <a href="https://vigilance.meteofrance.fr/" target="_blank" rel="noopener">Vigilance ↗</a> · <a href="https://maree.shom.fr/" target="_blank" rel="noopener">SHOM ↗</a>'
        : seaReg === 'spain'
          ? '<a href="https://www.aemet.es/es/eltiempo/prediccion/maritima" target="_blank" rel="noopener">AEMET Marítima ↗</a> · <a href="https://portus.puertos.es/" target="_blank" rel="noopener">Puertos del Estado ↗</a>'
          : '<a href="https://wasserstand-ostsee.bsh.de/" target="_blank" rel="noopener">BSH Ostsee ↗</a> · <a href="https://www.dwd.de/DE/leistungen/seewetterbericht/seewetterbericht.html" target="_blank" rel="noopener">DWD Seewetter ↗</a>';

  const marineBox = m ? `
    <div class="wx-subbox">
      <h3>🌊 ${esc(marineTitle)}</h3>
      <div class="wx-metrics">
        <div class="wx-m"><span>${esc(t(lang, 'wxWaveHeight'))}</span><strong>${m.waveHeightM ?? '—'} m</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxSeaState'))}</span><strong>${esc(translateSeaState(m.waveHeightM, lang))}</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxWaveDir'))}</span><strong>${esc(translateCompass(m.waveDirection, lang))}</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxWavePeriod'))}</span><strong>${m.wavePeriodS ?? '—'} s</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxSeaTemp'))}</span><strong>${m.seaSurfaceTempC ?? '—'} °C</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxWindSwell'))}</span><strong>${m.windWaveHeightM ?? '—'} / ${m.swellWaveHeightM ?? '—'} m</strong></div>
      </div>
      ${(m.dailyMaxWaves && m.dailyMaxWaves.length) ? `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        ${m.dailyMaxWaves.map(dw => `<span class="tag">${esc(fmtDayShort(dw.date, lang))}: max ${dw.maxWaveM ?? '—'} m (${esc(translateCompass(dw.dir, lang))}, ${dw.maxPeriodS ?? '—'}s)</span>`).join('')}
      </div>` : ''}
      <div class="panel-meta" style="margin-top:6px">${esc(t(lang, 'wxMarineSource'))} · ${marineLinksHtml}</div>
    </div>` : '';

  const coastsTitle = seaReg === 'mediterranean'
    ? t(lang, 'wxCoastsTitleSardinia')
    : seaReg === 'italy'
      ? t(lang, 'wxCoastsTitleItaly')
      : seaReg === 'france'
        ? t(lang, 'wxCoastsTitleFrance')
        : seaReg === 'spain'
          ? t(lang, 'wxCoastsTitleSpain')
          : seaReg === 'nordsee'
            ? t(lang, 'wxCoastsTitleNordsee')
            : seaReg === 'multi'
              ? t(lang, 'wxCoastsTitleMulti')
              : t(lang, 'wxCoastsTitleOstsee');

  const coastsBox = (m?.coasts && m.coasts.length) ? `
    <div class="wx-subbox">
      <h3>${esc(coastsTitle)}</h3>
      <div class="pegel-list">
        ${m.coasts.map(ct => {
          const wCls = (ct.waveHeightM >= 2.5) ? 'danger' : ((ct.waveHeightM >= 1.25) ? 'warn' : '');
          return `<div class="pegel-item">
            <div><strong>${esc(ct.name)}</strong> <span class="panel-meta">(${esc(ct.water)})</span></div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              <span class="pegel-val">${ct.waveHeightM ?? '—'} m ${esc(translateCompass(ct.waveDirection, lang))}</span>
              <span class="panel-meta">${ct.wavePeriodS ?? '—'} s · 🌊 ${ct.seaSurfaceTempC ?? '—'} °C</span>
              ${ct.maxWaveTodayM != null ? `<span class="surge-badge ${wCls}">max ${ct.maxWaveTodayM} m</span>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="panel-meta" style="margin-top:6px">${esc(t(lang, 'wxCoastsFoot'))}</div>
    </div>` : '';

  const pegelBox = pegel.length ? `
    <div class="wx-subbox">
      <h3>${esc(t(lang, 'wxPegelTitle'))}</h3>
      <div class="pegel-list">
        ${pegel.map(p => {
          const sCls = p.stormSurgeLevel?.includes('STURMFLUT') ? 'danger' : (p.stormSurgeLevel?.includes('Erhöht') || p.stormSurgeLevel?.includes('Niedrig') ? 'warn' : '');
          return `<div class="pegel-item">
            <div><strong>${esc(p.name)}</strong> <span class="panel-meta">(${esc(p.water)})</span></div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">
              <span class="pegel-val">${esc(p.valueCm)} cm</span>
              <span class="panel-meta">${esc(p.trend)}</span>
              ${p.stormSurgeLevel ? `<span class="surge-badge ${sCls}">${esc(p.stormSurgeLevel)}${p.cmOverMean != null ? ` (${p.cmOverMean >= 0 ? '+' : ''}${p.cmOverMean} cm)` : ''}</span>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>
      <div class="panel-meta" style="margin-top:6px">${esc(t(lang, 'wxPegelFoot'))} · <a href="https://www.pegelonline.wsv.de/" target="_blank" rel="noopener">PEGELONLINE WSV ↗</a></div>
    </div>` : '';

  const aqBox = aq ? `
    <div class="wx-subbox">
      <h3>${esc(t(lang, 'wxAqTitle'))}</h3>
      <div class="wx-metrics">
        <div class="wx-m"><span>EU-AQI</span><strong>${aq.europeanAqi ?? '—'} (${esc(translateAqi(aq.europeanAqi, lang))})</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxPm25'))}</span><strong>${aq.pm25 ?? '—'} µg/m³</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxPm10'))}</span><strong>${aq.pm10 ?? '—'} µg/m³</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxNo2O3'))}</span><strong>${aq.no2 ?? '—'} / ${aq.ozone ?? '—'}</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxPollen1'))}</span><strong>${aq.pollen?.grass ?? 0} / ${aq.pollen?.birch ?? 0}</strong></div>
        <div class="wx-m"><span>${esc(t(lang, 'wxPollen2'))}</span><strong>${aq.pollen?.alder ?? 0} / ${aq.pollen?.mugwort ?? 0}</strong></div>
      </div>
    </div>` : '';

  const daysHtml = (wx.daily || []).slice(0, 10).map(d => `
    <div class="wx-day">
      <strong>${esc(fmtDayShort(d.date, lang))}</strong>
      <div class="d-ico">${d.icon}</div>
      <div class="d-t">${d.tempMin != null ? Math.round(d.tempMin) : '—'}° / ${d.tempMax != null ? Math.round(d.tempMax) : '—'}°</div>
      <div class="d-p">💧 ${d.popMax ?? 0}% (${d.precipSum ?? 0}mm)</div>
      <div class="d-p">💨 ${d.gustsMax != null ? Math.round(d.gustsMax) : '—'} km/h${d.frostRisk ? ' ❄️' : ''}</div>
    </div>`).join('');

  const statusChip = isMed
    ? t(lang, 'wxMedActive')
    : isIntlSea
      ? t(lang, 'wxSeaActive')
      : t(lang, 'wxDwdStatus', { val: warns.length ? t(lang, 'wxActiveCount', { n: warns.length }) : t(lang, 'wxNoneActive') });

  return `${warnHtml}
  <section class="weather-panel" id="wetter-dashboard">
    <div class="panel-head">
      <h2>${esc(t(lang, 'wxHeading'))}${portal.geo.coastal ? esc(isIntlSea ? t(lang, 'wxHeadingMed') : t(lang, 'wxHeadingSea')) : ''} · ${esc(wx.place)}</h2>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <span class="panel-meta">${esc(statusChip)} · ${esc(t(lang, 'wxUpdated', { dt: fmtDateTime(wx.updatedAt, lang) }))}</span>
        <button class="btn btn-sm btn-accent" id="btn-radar" type="button">${esc(isIntlSea ? t(lang, 'wxBtnMarineMap') : t(lang, 'wxBtnRadar'))}</button>
        ${(wx.externalLinks || []).slice(0, 3).map(l => `<a class="btn btn-sm" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>`).join('')}
      </div>
    </div>
    <div class="wx-grid">
      <div class="wx-hero">
        ${c ? `<div class="wx-temp-row">
          <div class="wx-icon">${c.icon}</div>
          <div>
            <div class="wx-temp">${c.temp ?? '—'} °C</div>
            <div class="wx-cond">${esc(curCond)}</div>
            <div class="wx-sub">${esc(wx.provenance.forecast)}</div>
          </div>
        </div>` : ''}
        ${metricsHtml}
      </div>
      <div class="wx-chart-wrap">
        <div class="wx-chart-tabs">
          <button class="pill active" type="button" data-wx-mode="24h">${esc(t(lang, 'wxChart24'))}</button>
          <button class="pill" type="button" data-wx-mode="72h">${esc(t(lang, 'wxChart72'))}</button>
          <button class="pill" type="button" data-wx-mode="wind">${esc(t(lang, 'wxChartWind'))}</button>
          <span class="panel-meta" style="margin-left:auto">${esc(t(lang, 'wxTrendNote'))}</span>
        </div>
        <div id="wx-chart-svg-wrap">${renderSsrSvg(wx.hourly, lang)}</div>
        <div class="wx-daily-strip">${daysHtml}</div>
      </div>
    </div>
    ${(marineBox || coastsBox || pegelBox || aqBox) ? `<div class="wx-marine-row">${marineBox}${coastsBox}${pegelBox}${aqBox}</div>` : ''}
    <div class="radar-box" id="radar-box"></div>
  </section>`;
}

function renderCardHtml(it, lang = 'de') {
  const isOff = it.verification === 'OFFICIAL_AUTHORITY' || it.verification === 'OFFICIAL_MEASUREMENT';
  const badgeCls = it.brdmapUrl ? 'brdmap' : (isOff ? 'official' : (it.verification === 'SCIENTIFIC_SOURCE' ? 'science' : ''));
  const tags = (it.categories || []).slice(0, 4).map(c => `<span class="tag">${esc(c)}</span>`).join('');
  return `<article class="card">
    <div class="card-top">
      <span class="badge ${badgeCls}">${esc(it.source)}</span>
      <span class="card-time">${esc(fmtDateTime(it.publishedAt, lang))} · ${esc((it.lang || lang || 'de').toUpperCase())}</span>
    </div>
    <h3><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a></h3>
    ${it.summary ? `<p class="summary">${esc(it.summary.slice(0, 290))}${it.summary.length > 290 ? ' …' : ''}</p>` : ''}
    <div class="card-foot">
      <div class="card-tags">${tags}</div>
      <div style="display:flex;gap:5px;align-items:center">
        ${it.clusterId ? `<button class="btn btn-sm" data-open-cluster="${esc(it.clusterId)}">${esc(t(lang, 'dossierBtn'))}</button>` : ''}
        ${it.brdmapUrl ? `<a class="btn btn-sm" href="${esc(it.brdmapUrl)}" target="_blank" rel="noopener">BRDMap ↗</a>` : ''}
        <a class="btn btn-sm btn-accent" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(t(lang, 'sourceLink'))}</a>
      </div>
    </div>
  </article>`;
}

function renderMegaMenu(allPortals, currentSlug, lang = 'de') {
  const groups = [
    ['mv-ostsee', t(lang, 'secMv')],
    ['germany', t(lang, 'secGermany')],
    ['italy', t(lang, 'secItaly')],
    ['ch-border', t(lang, 'secCh')],
    ['international', t(lang, 'secIntl')],
    ['tabs', t(lang, 'secTabs')],
  ];
  return `<div class="megamenu" id="megamenu" role="dialog" aria-label="${esc(t(lang, 'portalNetwork', { n: allPortals.length }))}">
    <div class="megamenu-panel">
      <div class="megamenu-head">
        <div style="display:flex;align-items:center;gap:10px">
          <img src="${BRAND_LOGO}" alt="ERROR.WTF" style="height:28px">
          <strong>${esc(t(lang, 'portalNetwork', { n: allPortals.length }))}</strong>
        </div>
        <input class="megamenu-search" id="megamenu-search" type="search" placeholder="${esc(t(lang, 'megaSearchPlaceholder'))}">
        <button class="btn" id="btn-megamenu-close" type="button">${esc(t(lang, 'close'))}</button>
      </div>
      <div class="megamenu-grid">
        ${groups.map(([sec, label]) => `
          <div class="megamenu-col">
            <h4>${esc(label)}</h4>
            <div class="megamenu-links">
              ${allPortals.filter(p => p.section === sec).map(p => `<a href="/${esc(p.slug)}" class="${p.slug === currentSlug ? 'current' : ''}">${p.emoji} ${esc(p.title)}</a>`).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  </div>`;
}

export function renderPortalPage({
  portal,
  allPortals,
  articlesRes,
  politicsLead = [],
  clusters,
  weather,
  brdmapEvents,
  situationReport,
  multiReports = [],
  overarchingBriefings,
  sourcesHealth,
  dbStats,
  registryTotal = 0,
  requestedSlug,
}) {
  const lang = normLang(portal.lang || 'de');
  const canonicalUrl = `https://exit-matrix.net/${portal.slug}`;
  const items = articlesRes.items || [];
  const activeSources = [...new Map(items.map(i => [i.sourceId, i.source])).entries()];
  const okTotal = (sourcesHealth || []).filter(s => s.ok).length;
  const failTotal = (sourcesHealth || []).filter(s => !s.ok).length;
  const portalSourcesCount = portal.slug === 'news' ? (registryTotal || (okTotal + failTotal)) : (portal.directSourcesCount || okTotal);

  const quickStripSlugs = lang === 'it'
    ? ['italia-news', 'sardegna-news', 'cagliari-news', 'sassari-news', 'olbia-news', 'torino-news', 'piemonte-news', 'europe-news', 'france-news', 'espana-news', 'world-news', 'science-news', 'news', 'berlin-news', 'politik', 'wirtschaft', 'wetter']
    : lang === 'fr'
      ? ['france-news', 'europe-news', 'italia-news', 'espana-news', 'world-news', 'science-news', 'switzerland-news', 'basel-news', 'dreilaendereck-news', 'news', 'berlin-news', 'german-news', 'politik', 'proteste', 'klima', 'wetter']
      : lang === 'es'
        ? ['espana-news', 'europe-news', 'france-news', 'italia-news', 'world-news', 'science-news', 'us-news', 'news', 'berlin-news', 'german-news', 'politik', 'wirtschaft', 'proteste', 'klima', 'wetter']
        : [
            'news', 'berlin-news', 'politik', 'german-news', 'europe-news', 'world-news', 'science-news', 'us-news',
            'stralsund-news', 'mecklenburg-vorpommern-news', 'ostsee-news',
            'hessen-news', 'gg-news', 'frankfurt-news', 'hamburg-news',
            'italia-news', 'sardegna-news', 'torino-news', 'france-news', 'espana-news', 'basel-news',
            'proteste', 'wirtschaft', 'katastrophen', 'konflikte', 'kriminalitaet', 'wetter', 'brdmap', 'cybersecurity',
          ];
  const bySlug = new Map(allPortals.map(p => [p.slug, p]));

  // Breadcrumb chain
  const crumbs = [];
  let cur = portal;
  let guard = 0;
  while (cur && guard++ < 6) {
    crumbs.unshift(cur);
    cur = cur.parent ? bySlug.get(cur.parent) : null;
  }

  // Special sections for /quellen, /lageberichte, /satire, /krypto, /autoritarismus
  let specialBlock = '';
  if (portal.slug === 'satire') {
    specialBlock = `<section class="weather-panel"><div class="panel-head"><h2>🎭 MAD-News (ERROR.WTF Satire-Portal)</h2><a class="btn btn-sm btn-accent" href="https://error.wtf/mad-news/" target="_blank" rel="noopener">Original öffnen ↗</a></div><iframe src="/mad-news/" title="MAD-News Satire" style="width:100%;height:72vh;border:1px solid var(--border);border-radius:8px;background:#fff"></iframe></section>`;
  } else if (portal.slug === 'krypto') {
    specialBlock = `<section class="weather-panel"><div class="panel-head"><h2>₿ Live-Kryptokurse (CoinPaprika · EUR)</h2></div><div id="live-crypto-widget"><p class="panel-meta">Lade Live-Kurse …</p></div></section>`;
  } else if (portal.slug === 'autoritarismus') {
    specialBlock = `<section class="weather-panel"><div class="panel-head"><h2>🧭 Weltbank WGI · Demokratische Rechte & Rechtsstaatlichkeit</h2><a class="btn btn-sm" href="/worldmapp/news.html" target="_blank">Vollansicht in EXIT-News ↗</a></div><div id="live-barometer-widget"><p class="panel-meta">Lade Weltbank-Indikatoren …</p></div></section>`;
  } else if (portal.slug === 'lageberichte') {
    specialBlock = `<section class="weather-panel">
      <div class="panel-head">
        <h2>📋 Live Multi-Region Lageberichts-Zentrale (${multiReports.length} Schlüsselregionen · 15-Punkte-Analyse)</h2>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <a class="btn btn-sm btn-accent" href="/news/feeds.opml" target="_blank">📡 Alle ${allPortals.length} Feeds (OPML) ↗</a>
          <a class="btn btn-sm" href="/api/news-intel/quality-report" target="_blank">Qualitätsbericht JSON ↗</a>
        </div>
      </div>
      <div class="briefing-grid">
        ${(multiReports || []).map(({ portal: rp, report: r, weather: rw }) => {
          const curW = rw?.current;
          const mar = rw?.marine;
          const wxChip = curW
            ? `${curW.temp}°C · ${translateWmo(curW.weatherCode, rp.lang || 'de', curW.condition)}${mar && mar.waveHeightM != null ? ` · 🌊 ${mar.waveHeightM}m (${mar.seaSurfaceTempC ?? '—'}°C)` : ''}`
            : 'Wetterdaten aktiv';
          return `<article class="side-box" style="margin:0;display:flex;flex-direction:column;justify-content:space-between;gap:8px">
            <div>
              <h3 style="margin:0 0 6px"><a href="/${esc(rp.slug)}">${rp.emoji} ${esc(rp.title)}</a> <span class="badge">${r?.timelineWindow?.totalItems72h ?? 0} / 72h</span></h3>
              <div class="panel-meta" style="margin-bottom:6px">${esc(wxChip)} · Dossiers: ${r?.corroboratedDossiers?.length ?? 0} · BRDMap: ${r?.backgroundAndFocus?.brdmapCount ?? 0}</div>
              <p style="font-size:12.5px;margin:0;color:var(--text);line-height:1.45">${esc(r?.situationSummary || '')}</p>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border)">
              <a class="btn btn-sm btn-accent" href="/${esc(rp.slug)}">Portal →</a>
              <a class="btn btn-sm" href="/api/news-intel/briefing/${esc(rp.slug)}?format=html" target="_blank" rel="noopener">HTML-Briefing ↗</a>
              <a class="btn btn-sm" href="/api/news-intel/briefing/${esc(rp.slug)}?format=markdown" target="_blank" rel="noopener">Markdown ↗</a>
              <a class="btn btn-sm" href="/api/news-intel/situation-report/${esc(rp.slug)}" target="_blank" rel="noopener">15-Pt JSON ↗</a>
              <a class="btn btn-sm" href="/${esc(rp.slug)}.rss" target="_blank" rel="noopener">📡 RSS</a>
            </div>
          </article>`;
        }).join('')}
      </div>
    </section>`;
  } else if (portal.slug === 'quellen') {
    const featuredFeeds = ['news', 'berlin-news', 'politik', 'german-news', 'europe-news', 'world-news', 'stralsund-news', 'ostsee-news', 'italia-news', 'sardegna-news', 'torino-news', 'france-news', 'espana-news', 'basel-news', 'hessen-news', 'gg-news', 'hamburg-news', 'proteste', 'space-news', 'cybersecurity', 'wetter'];
    specialBlock = `<section class="weather-panel" style="margin-bottom:14px">
      <div class="panel-head">
        <h2>📡 RSS 2.0, Atom 1.0 &amp; OPML 2.0 Feed-Verzeichnis (Alle ${allPortals.length} Portale)</h2>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <a class="btn btn-sm btn-accent" href="/news/feeds.opml" target="_blank">⬇️ Alle ${allPortals.length} Feeds als OPML importieren ↗</a>
          <a class="btn btn-sm" href="/news.rss" target="_blank">Zentral-RSS (/news.rss) ↗</a>
          <a class="btn btn-sm" href="/news/atom.xml" target="_blank">Zentral-Atom ↗</a>
        </div>
      </div>
      <p class="panel-meta" style="margin:0 0 10px">Jedes Portal unter <code>exit-matrix.net/&lt;portal&gt;</code> stellt vollautomatisch <code>/&lt;portal&gt;.rss</code>, <code>/&lt;portal&gt;/rss.xml</code> und <code>/&lt;portal&gt;/atom.xml</code> (inkl. Filter <code>?category=politics&amp;lang=de&amp;limit=80</code>) bereit.</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${featuredFeeds.map(slug => {
          const fp = bySlug.get(slug);
          return fp ? `<a class="btn btn-sm" href="/${esc(fp.slug)}.rss" target="_blank" rel="noopener">📡 ${fp.emoji} ${esc(fp.title)} (.rss)</a>` : '';
        }).join('')}
      </div>
    </section>
    <section class="weather-panel">
      <div class="panel-head">
        <h2>📡 Zentrales Source Registry · Live-Status (${okTotal} OK · ${failTotal} Fehler · ${registryTotal || (okTotal + failTotal)} registriert)</h2>
        <a class="btn btn-sm btn-accent" href="/api/news-intel/quality-report" target="_blank">JSON Qualitätsbericht ↗</a>
      </div>
      <div class="toolbar-row" style="margin-bottom:10px;gap:8px">
        <input class="search-input" id="source-health-filter" type="search" placeholder="Quelle suchen (z. B. Stralsund, Politik, Sardinien, España, France, DWD, WorldMonitor, BRDMap) …" aria-label="Quellen durchsuchen">
        <select class="filter-select" id="source-health-status" aria-label="Quellen-Status">
          <option value="all">Alle (${okTotal + failTotal})</option>
          <option value="ok">Nur aktiv OK (${okTotal})</option>
          <option value="fail">Nur Fehler/Leer (${failTotal})</option>
        </select>
        <span class="panel-meta" id="source-health-count">${(sourcesHealth || []).length} angezeigt</span>
      </div>
      <div class="health-grid" id="source-health-grid">
        ${(sourcesHealth || []).map(s => `
          <div class="health-card ${s.ok ? '' : 'fail'}" data-ok="${s.ok ? '1' : '0'}" data-name="${esc((s.name + ' ' + s.id + ' ' + (s.error || '')).toLowerCase())}">
            <div style="display:flex;justify-content:space-between;gap:6px"><strong>${esc(s.name)}</strong><span class="badge ${s.ok ? '' : 'brdmap'}">${s.ok ? 'OK' : 'FEHLER'}</span></div>
            <div class="panel-meta">${s.item_count} Meldungen · ${s.latency_ms ?? '—'} ms · ${esc(fmtDateTime(s.last_checked_at, lang))}</div>
            ${s.error ? `<div class="panel-meta" style="color:var(--danger)">${esc(s.error)}</div>` : ''}
          </div>
        `).join('')}
      </div>
      <script>
      (function(){
        var inp=document.getElementById('source-health-filter');
        var sel=document.getElementById('source-health-status');
        var cnt=document.getElementById('source-health-count');
        var cards=Array.from(document.querySelectorAll('#source-health-grid .health-card'));
        function apply(){
          var q=(inp&&inp.value||'').trim().toLowerCase();
          var st=sel?sel.value:'all';
          var shown=0;
          for(var i=0;i<cards.length;i++){
            var c=cards[i];
            var ok=c.getAttribute('data-ok')==='1';
            var nm=c.getAttribute('data-name')||'';
            var vis=(!q||nm.indexOf(q)!==-1)&&(st==='all'||(st==='ok'&&ok)||(st==='fail'&&!ok));
            c.style.display=vis?'':'none';
            if(vis)shown++;
          }
          if(cnt)cnt.textContent=shown+' von '+cards.length+' angezeigt';
        }
        if(inp)inp.addEventListener('input',apply);
        if(sel)sel.addEventListener('change',apply);
      })();
      </script>
    </section>`;
  }

  // Situation Report 15-point sidebar block
  const rep = situationReport;
  const reportHtml = rep ? `
    <section class="side-box">
      <h3>${esc(t(lang, 'reportHeading'))} <span class="panel-meta">${esc(fmtDateTime(rep.updatedAt, lang))}</span></h3>
      <p style="font-size:12.5px;margin:0 0 8px;color:var(--text)">${esc(rep.situationSummary)}</p>
      <details class="report-sec" open>
        <summary>${esc(t(lang, 'reportSec1'))}</summary>
        <div class="r-body">
          <div class="panel-meta" style="margin-bottom:5px">${esc(t(lang, 'reportSec1Meta', { off: rep.epistemicSeparation.confirmedOfficialFacts, warn: rep.epistemicSeparation.officialWarnings, med: rep.epistemicSeparation.journalisticReports }))}</div>
          ${(rep.keyDevelopments || []).slice(0, 5).map(d => `<div style="margin-bottom:5px">• <a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)}</a> <small>(${esc(d.source)})</small></div>`).join('')}
        </div>
      </details>
      <details class="report-sec">
        <summary>${esc(t(lang, 'reportSec2'))}</summary>
        <div class="r-body">
          <p style="margin:4px 0"><strong>${esc(t(lang, 'reportThemes'))}</strong> ${esc((rep.backgroundAndFocus?.dominantThemes || []).join(', ') || '—')}</p>
          <p style="margin:4px 0"><strong>${esc(t(lang, 'reportRegions'))}</strong> ${esc((rep.affectedRegions || []).join(' · '))}</p>
          <p style="margin:4px 0"><strong>${esc(t(lang, 'reportComparison'))}</strong> ${esc(rep.sourceComparison)}</p>
          <p style="margin:4px 0"><strong>${esc(t(lang, 'reportDelta'))}</strong> ${esc(rep.deltaVsPrevious)}</p>
        </div>
      </details>
      <details class="report-sec">
        <summary>${esc(t(lang, 'reportSec3'))}</summary>
        <div class="r-body">
          ${(rep.outlookWithUncertainty || []).map(x => `<p style="margin:4px 0">• ${esc(x)}</p>`).join('')}
          ${(rep.openQuestions || []).map(x => `<p style="margin:4px 0;color:var(--warn)">? ${esc(x)}</p>`).join('')}
        </div>
      </details>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
        <button class="btn btn-sm btn-accent" type="button" data-briefing-fmt="markdown">${esc(t(lang, 'reportBtnMd'))}</button>
        <button class="btn btn-sm" type="button" data-briefing-fmt="whatsapp">${esc(t(lang, 'reportBtnWa'))}</button>
        <a class="btn btn-sm" href="/api/news-intel/briefing/${esc(portal.slug)}?format=json" target="_blank">JSON ↗</a>
      </div>
    </section>` : '';

  // Overarching briefings strip
  const overHtml = (overarchingBriefings && overarchingBriefings.length) ? `
    <section class="briefing-strip">
      <div class="panel-head">
        <h2>${esc(t(lang, 'overHeading'))}</h2>
        <a class="btn btn-sm btn-accent" href="/news">${esc(t(lang, 'overCentralBtn'))}</a>
      </div>
      <div class="briefing-grid">
        ${overarchingBriefings.map(sec => `
          <div class="side-box">
            <h3><a href="/${esc(sec.slug)}">${esc(sec.title)}</a> <span class="panel-meta">${esc(t(lang, 'overCurrent', { n: sec.items.length }))}</span></h3>
            <div class="mini-list">
              ${sec.items.slice(0, 5).map(i => `
                <div class="mini-item">
                  <a href="${esc(i.url)}" target="_blank" rel="noopener noreferrer">${esc(i.title)}</a>
                  <div class="m-meta">${esc(i.source)} · ${esc(fmtDateTime(i.publishedAt, lang))}</div>
                </div>
              `).join('') || `<p class="panel-meta">${esc(t(lang, 'overUpdating'))}</p>`}
            </div>
          </div>
        `).join('')}
      </div>
    </section>` : '';

  const footerNote = lang === 'it'
    ? 'Tutte le notizie rimandano in modo trasparente alle fonti originali. Misurazioni ufficiali, fonti istituzionali e articoli giornalistici sono chiaramente distinti. Nessun dato inventato.'
    : lang === 'fr'
      ? 'Tous les articles renvoient de manière transparente vers leurs sources originales. Mesures officielles, communiqués institutionnels et articles de presse sont clairement distingués. Aucune donnée inventée.'
      : lang === 'es'
        ? 'Todas las noticias enlazan de forma transparente a sus fuentes originales. Mediciones oficiales, comunicados institucionales y reportajes periodísticos se presentan por separado. Sin datos inventados.'
        : 'Alle Meldungen verlinken transparent auf ihre Originalquellen. Amtliche Messwerte (PEGELONLINE, DWD, USGS), amtliche Behördenmeldungen (BRDMap, Polizei, BSI) und journalistische Berichte sind getrennt ausgewiesen. Keine erfundenen Daten.';

  // Client bootstrap payload (compact + native i18n bundle)
  const bootPayload = JSON.stringify({
    slug: portal.slug,
    title: portal.title,
    lang,
    i18n: clientI18nBundle(lang),
    weather: weather ? {
      place: weather.place,
      hourly: (weather.hourly || []).slice(0, 72),
      radarEmbedUrl: weather.radarEmbedUrl,
      windEmbedUrl: weather.windEmbedUrl,
    } : null,
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="${esc(lang)}" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(portal.title)} · EXIT-MATRIX Global News · ERROR.WTF</title>
  <meta name="description" content="${esc(portal.description)}">
  <link rel="canonical" href="${esc(canonicalUrl)}">
  <link rel="alternate" type="application/rss+xml" title="${esc(portal.title)} · RSS 2.0 Feed" href="https://exit-matrix.net/${esc(portal.slug)}.rss">
  <link rel="alternate" type="application/atom+xml" title="${esc(portal.title)} · Atom Feed" href="https://exit-matrix.net/${esc(portal.slug)}/atom.xml">
  <link rel="icon" type="image/x-icon" href="/news-assets/brand/favicon.ico">
  <link rel="icon" type="image/png" sizes="32x32" href="/news-assets/brand/favicon-32x32.png">
  <link rel="icon" type="image/png" sizes="16x16" href="/news-assets/brand/favicon-16x16.png">
  <link rel="apple-touch-icon" sizes="180x180" href="/news-assets/brand/apple-touch-icon.png">
  <link rel="manifest" href="/news-assets/brand/manifest.webmanifest">
  <meta property="og:title" content="${esc(portal.title)} · EXIT-MATRIX · ERROR.WTF">
  <meta property="og:description" content="${esc(portal.description)}">
  <meta property="og:image" content="${BRAND_OG}">
  <meta property="og:url" content="${esc(canonicalUrl)}">
  <link rel="stylesheet" href="/news-assets/portal.css?v=20261208-4">
  ${renderGoogleTranslateHead()}
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand-link" href="/news" title="EXIT-MATRIX Global News · ERROR.WTF">
        <img class="brand-logo" src="${BRAND_LOGO}" alt="ERROR.WTF Original Logo" width="38" height="36">
        <div class="brand-text">
          <strong>EXIT<span> / </span>MATRIX <span style="color:var(--text-muted)">NEWS</span></strong>
          <small>ERROR.WTF · GLOBAL INTELLIGENCE</small>
        </div>
      </a>
      <div class="top-actions">
        <button class="btn btn-accent" id="btn-megamenu" type="button">☰ ${esc(t(lang, 'allPortals', { n: allPortals.length }))}</button>
        <a class="btn" href="/${esc(portal.slug)}.rss" target="_blank" rel="noopener" title="${esc(t(lang, 'rssTitle', { title: portal.title }))}">📡 RSS</a>
        <a class="btn" href="${esc(portal.worldmapUrl)}" target="_blank" rel="noopener">🗺️ Worldmap ↗</a>
        <a class="btn btn-warn" href="${esc(portal.brdmap.url)}" target="_blank" rel="noopener">🚨 ${esc(portal.brdmap.label)} ↗</a>
        <a class="btn" href="https://brdmap.de/" target="_blank" rel="noopener">BRDMap.de ↗</a>
        <a class="btn" href="/worldmapp/news.html" target="_blank" rel="noopener">EXIT-News ↗</a>
        ${renderGoogleTranslateWidget()}
        <button class="btn" id="btn-theme" type="button">${esc(t(lang, 'jsLight'))}</button>
      </div>
    </div>
  </header>

  <nav class="portal-strip" aria-label="${esc(t(lang, 'quickNavAria'))}">
    <div class="portal-strip-inner">
      ${quickStripSlugs.map(s => {
        const p = bySlug.get(s);
        if (!p) return '';
        return `<a class="pill ${p.slug === portal.slug ? 'active' : ''}" href="/${esc(p.slug)}">${p.emoji} ${esc(p.title.replace('-News', ''))}</a>`;
      }).join('')}
    </div>
  </nav>

  ${renderMegaMenu(allPortals, portal.slug, lang)}

  <main class="container">
    <div class="breadcrumbs">
      <a href="/news">EXIT-MATRIX</a>
      ${crumbs.map(c => `<span class="sep">›</span><a href="/${esc(c.slug)}">${esc(c.title)}</a>`).join('')}
      ${requestedSlug && requestedSlug !== portal.slug ? `<span class="sep">·</span><span>${esc(t(lang, 'alias'))}: /${esc(requestedSlug)}</span>` : ''}
    </div>

    <section class="hero">
      <div>
        <h1>${portal.emoji} ${esc(portal.title)}</h1>
        <p class="hero-sub">${esc(portal.subtitle)}</p>
        <p class="hero-desc">${esc(portal.description)}</p>
      </div>
      <div class="hero-kpis">
        <div class="kpi"><strong>${articlesRes.total}</strong><small>${esc(t(lang, 'kpiArticles'))}</small></div>
        <div class="kpi"><strong>${portalSourcesCount}</strong><small>${portal.slug === 'news' ? esc(t(lang, 'kpiRegistry')) : esc(t(lang, 'kpiDirect', { n: portal.networkSourcesCount || portalSourcesCount }))}</small></div>
        <div class="kpi"><strong>${okTotal}</strong><small>${esc(t(lang, 'kpiLiveOk'))}</small></div>
        <div class="kpi"><strong>${clusters.length}</strong><small>${esc(t(lang, 'kpiDossiers'))}</small></div>
      </div>
    </section>

    ${specialBlock}
    ${portal.slug === 'wetter' ? renderWeatherPanel(weather, portal, lang) : ''}

    ${politicsLead && politicsLead.length ? `
    <section class="politics-lead" aria-label="${esc(t(lang, 'polLeadHeading', { title: portal.title }))}">
      <div class="panel-head" style="margin-bottom:10px">
        <h2>${esc(t(lang, 'polLeadHeading', { title: portal.title }))}</h2>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <a class="btn btn-sm btn-accent" href="/politik">${esc(t(lang, 'polAllBtn'))}</a>
          ${lang === 'it' ? '<a class="btn btn-sm" href="/italia-news">Italia →</a>'
            : lang === 'fr' ? '<a class="btn btn-sm" href="/france-news">France →</a>'
            : lang === 'es' ? '<a class="btn btn-sm" href="/espana-news">España →</a>'
            : `<a class="btn btn-sm" href="/berlin-news">${esc(t(lang, 'polBerlinBtn'))}</a>`}
          <a class="btn btn-sm" href="/europe-news">${esc(t(lang, 'polEuropeBtn'))}</a>
          <a class="btn btn-sm" href="/world-news">${esc(t(lang, 'polWorldBtn'))}</a>
        </div>
      </div>
      <div class="politics-lead-grid">
        ${politicsLead.slice(0, 6).map(it => `
          <article class="pol-card">
            <div class="pol-meta">
              <span class="badge ${it.verification === 'OFFICIAL_AUTHORITY' ? 'official' : ''}">${esc(it.source)}</span>
              <span>${esc(fmtDateTime(it.publishedAt, lang))}</span>
            </div>
            <h4><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${esc(it.title)}</a></h4>
          </article>
        `).join('')}
      </div>
    </section>` : ''}

    ${portal.slug !== 'wetter' ? renderWeatherPanel(weather, portal, lang) : ''}

    <div class="workspace">
      <section aria-label="${esc(t(lang, 'searchAria'))}">
        <div class="toolbar">
          <div class="toolbar-row">
            <input class="search-input" id="news-search" type="search" placeholder="${esc(t(lang, 'searchPlaceholder', { title: portal.title }))}" aria-label="${esc(t(lang, 'searchAria'))}">
            <select class="filter-select" id="filter-hours" aria-label="Timeframe">
              <option value="6">${esc(t(lang, 'h6'))}</option>
              <option value="24">${esc(t(lang, 'h24'))}</option>
              <option value="48">${esc(t(lang, 'h48'))}</option>
              <option value="168" selected>${esc(t(lang, 'h168'))}</option>
              <option value="720">${esc(t(lang, 'h720'))}</option>
              <option value="0">${esc(t(lang, 'h0'))}</option>
            </select>
            <select class="filter-select" id="filter-lang" aria-label="Language">
              <option value="">${esc(t(lang, 'allLangs'))}</option>
              <option value="it">${esc(t(lang, 'langIt'))}</option>
              <option value="fr">${esc(t(lang, 'langFr'))}</option>
              <option value="es">${esc(t(lang, 'langEs'))}</option>
              <option value="de">${esc(t(lang, 'langDe'))}</option>
              <option value="en">${esc(t(lang, 'langEn'))}</option>
            </select>
            <select class="filter-select" id="filter-source" aria-label="Source">
              <option value="">${esc(t(lang, 'allSources', { n: activeSources.length }))}</option>
              ${activeSources.slice(0, 40).map(([sid, sname]) => `<option value="${esc(sid)}">${esc(sname)}</option>`).join('')}
            </select>
          </div>
          <div class="toolbar-row" style="justify-content:space-between">
            <div class="subcat-bar">
              ${(portal.subcategories || []).map((sc, i) => `<button class="pill ${i === 0 ? 'active' : ''}" type="button" data-subcat="${esc(sc.id)}">${esc(sc.label)}</button>`).join('')}
            </div>
            <div style="display:flex;gap:5px">
              <button class="btn btn-sm btn-accent active" type="button" data-view="cards">${esc(t(lang, 'viewCards'))}</button>
              <button class="btn btn-sm" type="button" data-view="dossiers">${esc(t(lang, 'viewDossiers', { n: clusters.length }))}</button>
              <button class="btn btn-sm" type="button" data-view="timeline">${esc(t(lang, 'viewTimeline'))}</button>
            </div>
          </div>
          <div class="panel-meta" id="feed-status">${esc(t(lang, 'feedStatus', { shown: items.length, total: articlesRes.total, dbTotal: dbStats.totalArticles, multi: dbStats.multiSourceClusters }))}</div>
        </div>

        <div class="cards-grid" id="news-feed">
          ${items.length ? items.map(it => renderCardHtml(it, lang)).join('') : `<div class="side-box"><p>${esc(t(lang, 'emptyFeed'))}</p></div>`}
        </div>
      </section>

      <aside class="sidebar">
        <section class="side-box">
          <h3>${esc(t(lang, 'sideBrdmapTitle'))} <a class="btn btn-sm btn-warn" href="${esc(portal.brdmap.url)}" target="_blank" rel="noopener">${esc(t(lang, 'sideMapBtn'))}</a></h3>
          <div class="mini-list">
            ${brdmapEvents.length ? brdmapEvents.slice(0, 10).map(ev => `
              <div class="mini-item">
                <a href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">${esc(ev.title)}</a>
                <div class="m-meta">${esc(ev.source)} · ${esc(fmtDateTime(ev.publishedAt, lang))}${ev.brdmapUrl ? ` · <a href="${esc(ev.brdmapUrl)}" target="_blank" rel="noopener" style="display:inline;color:var(--warn)">BRDMap ↗</a>` : ''}</div>
              </div>
            `).join('') : `<p class="panel-meta">${esc(t(lang, 'sideBrdmapEmpty'))} <a href="${esc(portal.brdmap.url)}" target="_blank" rel="noopener" style="color:var(--accent)">${esc(t(lang, 'sideBrdmapCheck'))}</a></p>`}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px">
            <a class="btn btn-sm" href="https://brdmap.de/" target="_blank" rel="noopener">BRDMap.de ↗</a>
            <a class="btn btn-sm" href="https://brdmap.de/bundesland/berlin/" target="_blank" rel="noopener">BRDMap Berlin ↗</a>
            <a class="btn btn-sm" href="https://brdmap.de/bundesland/hessen/" target="_blank" rel="noopener">BRDMap Hessen ↗</a>
            <a class="btn btn-sm" href="https://brdmap.de/kreis/gross-gerau/" target="_blank" rel="noopener">BRDMap Kreis GG ↗</a>
            <a class="btn btn-sm" href="https://brdmap.de/bundesland/mecklenburg-vorpommern/" target="_blank" rel="noopener">BRDMap MV ↗</a>
          </div>
        </section>

        ${reportHtml}

        ${clusters.length ? `<section class="side-box">
          <h3>${esc(t(lang, 'dossiersHeading'))}</h3>
          <div class="mini-list">
            ${clusters.slice(0, 6).map(cl => `
              <div class="mini-item">
                <a href="${esc(cl.leadUrl || '#')}" target="_blank" rel="noopener noreferrer">${esc(cl.title)}</a>
                <div class="m-meta">${esc(t(lang, 'sourcesCount', { n: cl.sourceCount }))} (${esc((cl.sources || []).slice(0, 3).join(', '))}) · <button class="btn btn-sm" style="padding:1px 6px;font-size:10.5px" data-open-cluster="${esc(cl.clusterId)}">${esc(t(lang, 'compareBtn'))}</button></div>
              </div>
            `).join('')}
          </div>
        </section>` : ''}

        <section class="side-box">
          <h3>${esc(t(lang, 'connectedHeading'))}</h3>
          <div class="megamenu-links" style="margin-bottom:10px">
            ${(portal.children || []).concat(portal.related || []).map(s => {
              const rp = bySlug.get(s);
              return rp ? `<a href="/${esc(rp.slug)}">${rp.emoji} ${esc(rp.title)}</a>` : '';
            }).join('')}
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px">
            <a class="btn btn-sm btn-accent" href="${esc(portal.worldmapUrl)}" target="_blank" rel="noopener">🌍 Worldmap (${portal.geo.lat.toFixed(2)}, ${portal.geo.lon.toFixed(2)}) ↗</a>
            <a class="btn btn-sm" href="https://exit-matrix.net:8445" target="_blank" rel="noopener">👁️ God's Eye View ↗</a>
            <a class="btn btn-sm" href="https://exit-matrix.net:8443/map" target="_blank" rel="noopener">✊ UNREST Map ↗</a>
            <a class="btn btn-sm" href="https://cortege.neru.tv/" target="_blank" rel="noopener">📣 Cortège Demos ↗</a>
            <a class="btn btn-sm" href="https://pulse.climate.copernicus.eu/" target="_blank" rel="noopener">🌡️ Copernicus Pulse ↗</a>
            <a class="btn btn-sm" href="https://mafianeindanke.de/de/mapping-the-mafia/" target="_blank" rel="noopener">⚖️ Mafia-Map ↗</a>
            <a class="btn btn-sm" href="https://ocindex.net/" target="_blank" rel="noopener">📊 OCX Crime Index ↗</a>
            <a class="btn btn-sm" href="https://wid.world/world/" target="_blank" rel="noopener">📈 WID ↗</a>
            <a class="btn btn-sm" href="https://www.iceinmyarea.org/" target="_blank" rel="noopener">🇺🇸 ICE Map ↗</a>
            <a class="btn btn-sm" href="https://www.rainviewer.com/" target="_blank" rel="noopener">🌧️ RainViewer ↗</a>
            <a class="btn btn-sm" href="https://websdr.org/" target="_blank" rel="noopener">📻 WebSDR ↗</a>
            <a class="btn btn-sm" href="/quellen">${esc(t(lang, 'registryBtn', { n: okTotal }))}</a>
          </div>
        </section>
      </aside>
    </div>

    ${overHtml}
  </main>

  <div class="modal" id="modal" role="dialog" aria-modal="true">
    <div class="modal-card">
      <div class="megamenu-head">
        <strong id="modal-title">${esc(t(lang, 'modalDetails'))}</strong>
        <button class="btn btn-sm" id="btn-modal-close" type="button">${esc(t(lang, 'close'))}</button>
      </div>
      <div id="modal-body"></div>
    </div>
  </div>

  <footer class="site-footer">
    <div class="footer-inner">
      <div class="footer-brand">
        <div style="display:flex;align-items:center;gap:10px">
          <img src="${BRAND_LOGO}" alt="ERROR.WTF" style="height:30px">
          <div>
            <strong>EXIT-MATRIX Global News Intelligence System</strong> · ${esc(t(lang, 'footerProject'))} <a href="https://error.wtf/" target="_blank" rel="noopener" style="color:var(--accent)">ERROR.WTF</a>
          </div>
        </div>
        <div class="footer-links">
          <a href="/news">${esc(t(lang, 'footerCentral'))}</a>
          <a href="/italia-news">Italia-News</a>
          <a href="/france-news">France-News</a>
          <a href="/espana-news">España-News</a>
          <a href="/berlin-news">Berlin-News</a>
          <a href="/stralsund-news">Stralsund-News</a>
          <a href="/${esc(portal.slug)}.rss" target="_blank" rel="noopener">📡 RSS 2.0 (${esc(portal.slug)}.rss)</a>
          <a href="/${esc(portal.slug)}/atom.xml" target="_blank" rel="noopener">Atom Feed</a>
          <a href="/news/feeds.opml" target="_blank" rel="noopener">${esc(t(lang, 'footerOpml', { n: allPortals.length }))}</a>
          <a href="${esc(portal.worldmapUrl)}" target="_blank" rel="noopener">Worldmap ↗</a>
          <a href="${esc(portal.brdmap.url)}" target="_blank" rel="noopener">${esc(portal.brdmap.label)} ↗</a>
          <a href="/quellen">${esc(t(lang, 'footerRegistry'))}</a>
          <a href="https://error.wtf/impressum/" target="_blank" rel="noopener">${esc(t(lang, 'footerImprint'))}</a>
          <a href="https://error.wtf/datenschutz/" target="_blank" rel="noopener">${esc(t(lang, 'footerPrivacy'))}</a>
        </div>
      </div>
      <div class="panel-meta">${esc(footerNote)}</div>
    </div>
  </footer>

  <script>window.__EXIT_PORTAL__ = ${bootPayload};</script>
  <script defer src="/news-assets/portal.js?v=20261208-4"></script>
  ${renderGoogleTranslateScript('')}
</body>
</html>`;
}
