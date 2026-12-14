/**
 * EXIT-MATRIX Global News Intelligence System — Unified Server (Port 46140)
 * Serves:
 *   - All 73 canonical portals + aliases (83+ routes, case-insensitive, incl. /news, /stralsund-news, /Proteste, /sience-news)
 *   - Unified REST API (/api/news-intel/*) for Web, Worldmap, EXIT-API, MCP, and BINGSI² Briefings
 *   - Background tiered ingestion scheduler, weather prefetcher, situation report generator & daily DB pruner
 */
import http from 'node:http';
import { readFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { NewsDB } from './lib/db.mjs';
import { NewsIngestor } from './lib/ingest.mjs';
import { WeatherIntel } from './lib/weather.mjs';
import { ReportEngine } from './lib/reports.mjs';
import { CountryBriefEngine } from './lib/country_brief.mjs';
import { renderPortalPage } from './lib/render.mjs';
import { renderRss2, renderAtom1, renderOpml } from './lib/feeds.mjs';

const __dir = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.EXIT_NEWS_INTEL_PORT || 46140);
const DB_PATH = process.env.EXIT_NEWS_DB_PATH || '/var/lib/worldmonitor/exit-news.sqlite3';

const sourcesConfig = JSON.parse(readFileSync(join(__dir, 'config/sources.json'), 'utf8'));
const portalsConfig = JSON.parse(readFileSync(join(__dir, 'config/portals.json'), 'utf8'));

const allPortals = portalsConfig.portals;
const portalsBySlug = new Map();
const routeLookup = new Map(); // lowercase route -> canonical slug
for (const p of allPortals) {
  portalsBySlug.set(p.slug, p);
  routeLookup.set(p.slug.toLowerCase(), p.slug);
  for (const a of p.aliases || []) {
    routeLookup.set(a.toLowerCase(), p.slug);
  }
}

const db = new NewsDB(DB_PATH);
const ingestor = new NewsIngestor(db, sourcesConfig, portalsConfig);
const weather = new WeatherIntel(db);
const reports = new ReportEngine(db, weather, portalsBySlug);
const countryBrief = new CountryBriefEngine(db, weather, portalsBySlug);

// Legacy exit-api group -> portal/category mapping for zero-regression delegation
const LEGACY_MAP = {
  world: { portal: 'world-news' },
  de: { portal: 'german-news' },
  it: { portal: 'italia-news' },
  sardegna: { portal: 'sardegna-news' },
  hessen: { portal: 'hessen-news' },
  local: { portal: 'gg-news' },
  brdmap: { portal: 'brdmap' },
  science: { portal: 'science-news' },
  eu: { portal: 'europe-news' },
  trade: { portal: 'handel' },
  protests: { portal: 'proteste' },
  conflicts: { portal: 'konflikte' },
  crypto: { portal: 'krypto' },
  stralsund: { portal: 'stralsund-news' },
  berlin: { portal: 'berlin-news' },
  hamburg: { portal: 'hamburg-news' },
  mv: { portal: 'mecklenburg-vorpommern-news' },
  vorpommern_ruegen: { portal: 'vorpommern-ruegen-news' },
  ruegen: { portal: 'ruegen-news' },
  greifswald: { portal: 'greifswald-news' },
  rostock: { portal: 'rostock-news' },
  ostsee: { portal: 'ostsee-news' },
  basel: { portal: 'basel-news' },
  torino: { portal: 'torino-news' },
  piemonte: { portal: 'piemonte-news' },
  switzerland: { portal: 'switzerland-news' },
  france: { portal: 'france-news' },
  us: { portal: 'us-news' },
  technology: { portal: 'technology-news' },
  space: { portal: 'space-news' },
  disasters: { portal: 'katastrophen' },
  crime: { portal: 'kriminalitaet' },
  cybersecurity: { portal: 'cybersecurity' },
  climate: { portal: 'klima' },
  human_rights: { portal: 'menschenrechte' },
  health: { portal: 'gesundheit' },
  transport: { portal: 'verkehr' },
  energy: { portal: 'energie' },
  culture: { portal: 'kultur' },
  politics: { portal: 'politik' },
  economy: { portal: 'wirtschaft' },
  strikes: { portal: 'streiks' },
  demonstrations: { portal: 'demonstrationen' },
  maritime: { portal: 'maritim' },
  geopolitics: { portal: 'geopolitik' },
  security: { portal: 'sicherheit' },
};

// Micro-cache for SSR HTML pages (300s) to protect CPU under burst load.
// Portal content only changes on ingest cycles (12-30 min), so 45s was far too short
// and forced a full SSR rebuild (weather + report + DB) on nearly every request.
const htmlCache = new Map();
// Cache for the expensive aggregate worldmap-feed (21 portals x LIKE-scan over 258k articles).
// Dashboard clients poll this frequently; 60s in-memory cache avoids repeated full scans (504 fix).
const feedCache = new Map();

// --- 504 fixes (2026-12-13): never let a portal request wait on live weather/report builds ---
const reportInFlight = new Set();
function withTimeout(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise(resolve => setTimeout(() => resolve(fallback), ms)),
  ]);
}
// Serve the stored situation report immediately; if stale (>30 min), refresh it in the
// background (buildSituationReport persists itself via saveSituationReport).
function getCachedReport(slug, maxAgeMs = 30 * 60 * 1000) {
  const existing = db.getSituationReport(slug);
  if (!existing?.report) return null;
  if ((Date.now() - Date.parse(existing.generatedAt)) >= maxAgeMs && !reportInFlight.has(slug)) {
    reportInFlight.add(slug);
    reports.buildSituationReport(slug).catch(() => {}).finally(() => reportInFlight.delete(slug));
  }
  return existing.report;
}

function sendJson(res, obj, status = 200, cacheSec = 30) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': `public, max-age=${cacheSec}`,
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(obj));
}

function sendText(res, txt, contentType = 'text/plain; charset=utf-8', status = 200) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=60',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(txt);
}

function buildQualityReport() {
  const health = db.getSourcesHealth();
  const stats = db.getStats();
  const okSources = health.filter(s => s.ok);
  const failSources = health.filter(s => !s.ok);

  const portalCoverage = {};
  for (const p of allPortals) {
    const r = db.queryArticles({ portal: p.slug, hours: 168, limit: 1 });
    portalCoverage[p.slug] = { title: p.title, section: p.section, articles7d: r.total };
  }
  const emptyPortals = Object.entries(portalCoverage).filter(([slug, v]) => v.articles7d === 0 && !['satire', 'quellen', 'autoritarismus'].includes(slug)).map(([k]) => k);

  return {
    generatedAt: new Date().toISOString(),
    version: '4.0.0',
    registrySourcesTotal: sourcesConfig.count,
    sourcesChecked: health.length,
    sourcesOk: okSources.length,
    sourcesFailed: failSources.length,
    errorRatePercent: health.length ? +((failSources.length / health.length) * 100).toFixed(1) : 0,
    portalsCanonical: allPortals.length,
    routesTotalInclAliases: routeLookup.size,
    dbStats: stats,
    lastIngestSummary: ingestor.lastSummary,
    emptyPortals,
    failedSourcesList: failSources.slice(0, 80).map(f => ({ id: f.id, name: f.name, error: f.error, consecutiveFailures: f.consecutive_failures })),
    portalCoverage,
  };
}

async function handlePortalHtml(req, res, requestedSlug, canonicalSlug) {
  const portal = portalsBySlug.get(canonicalSlug);
  if (!portal) {
    sendText(res, 'Portal not found', 'text/plain', 404);
    return;
  }

  const cacheKey = `${canonicalSlug}:${requestedSlug}`;
  const cached = htmlCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 300_000) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'X-Exit-Portal': canonicalSlug,
    });
    res.end(cached.html);
    return;
  }

  let pending = portalBuilds.get(cacheKey);
  if (!pending) {
    pending = buildPortal(portal, requestedSlug, canonicalSlug, cacheKey)
      .finally(() => portalBuilds.delete(cacheKey));
    portalBuilds.set(cacheKey, pending);
  }
  const html = await pending;
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'X-Exit-Portal': canonicalSlug,
  });
  res.end(html);
}

const portalBuilds = new Map();
async function buildPortal(portal, requestedSlug, canonicalSlug, cacheKey) {
  const [wx, rep] = await Promise.all([
    withTimeout(weather.getFullWeather(portal.weather), 6000, null).catch(() => null),
    (async () => {
      const cachedReport = getCachedReport(portal.slug);
      if (cachedReport) return cachedReport;
      return withTimeout(reports.buildSituationReport(portal.slug), 8000, null).catch(() => null);
    })(),
  ]);

  const articlesRes = db.queryArticles({ portal: portal.slug === 'quellen' ? null : portal.slug, hours: 168, limit: 48 });
  const showPoliticsLead = !['satire', 'quellen', 'krypto', 'autoritarismus', 'brdmap', 'kriminalitaet'].includes(portal.slug);
  const politicsLead = showPoliticsLead ? db.queryPoliticsLead({ portal: portal.slug, hours: 168, limit: 6 }) : [];
  const clusters = db.queryClusters({ portal: portal.slug === 'quellen' ? null : portal.slug, hours: 168, limit: 12 });
  const brdmapEvents = db.queryBrdmap({
    state: portal.brdmap?.stateCode || null,
    keywords: portal.brdmap?.countyKeywords || [],
    bbox: portal.brdmap?.bbox || null,
    hours: 72,
    limit: 12,
  });

  // Regional & country portals include overarching briefing strip
  const showOverarching = ['mv-ostsee', 'germany', 'italy', 'ch-border'].includes(portal.section)
    || ['italia-news', 'france-news', 'espana-news'].includes(portal.slug);
  const overarchingBriefings = showOverarching
    ? (portal.briefingSections || ['german-news', 'world-news', 'europe-news', 'science-news', 'us-news']).map(s => {
        const sp = portalsBySlug.get(s);
        return {
          slug: s,
          title: sp ? `${sp.emoji} ${sp.title}` : s,
          items: db.queryArticles({ portal: s, hours: 72, includeTotal: false, limit: 5 }).items,
        };
      })
    : [];

  // Multi-region live situation reports for /lageberichte hub
  let multiReports = [];
  if (portal.slug === 'lageberichte') {
    const hubSlugs = [
      'berlin-news', 'german-news', 'europe-news', 'world-news',
      'stralsund-news', 'mecklenburg-vorpommern-news', 'ostsee-news',
      'hessen-news', 'gg-news', 'hamburg-news',
      'basel-news', 'italia-news', 'torino-news', 'sardegna-news',
      'france-news', 'espana-news',
    ];
    multiReports = await Promise.all(hubSlugs.map(async s => {
      const p = portalsBySlug.get(s);
      if (!p) return null;
      const [pWx, pRep] = await Promise.all([
        withTimeout(weather.getFullWeather(p.weather), 6000, null).catch(() => null),
        (async () => {
          const cachedReport = getCachedReport(p.slug);
          if (cachedReport) return cachedReport;
          return withTimeout(reports.buildSituationReport(p.slug), 8000, null).catch(() => null);
        })(),
      ]);
      return { portal: p, report: pRep, weather: pWx };
    }));
    multiReports = multiReports.filter(Boolean);
  }

  const html = renderPortalPage({
    portal,
    allPortals,
    articlesRes,
    politicsLead,
    clusters,
    weather: wx,
    brdmapEvents,
    situationReport: rep,
    multiReports,
    overarchingBriefings,
    sourcesHealth: db.getSourcesHealth(),
    dbStats: db.getStats(),
    registryTotal: sourcesConfig.count,
    requestedSlug,
  });

  if (htmlCache.size > 160) htmlCache.delete(htmlCache.keys().next().value);
  htmlCache.set(cacheKey, { at: Date.now(), html });

  return html;
}

let feedPending;
async function buildFeed() {
      const feedSlugs = [
        'berlin-news', 'german-news', 'europe-news', 'world-news', 'science-news', 'us-news',
        'stralsund-news', 'mecklenburg-vorpommern-news', 'ostsee-news',
        'hessen-news', 'gg-news', 'hamburg-news',
        'basel-news', 'torino-news', 'sardegna-news', 'italia-news', 'france-news', 'espana-news',
        'proteste', 'katastrophen', 'cybersecurity',
      ];
      const groups = [];
      for (const s of feedSlugs) {
        await new Promise(resolve => setImmediate(resolve));
        const p = portalsBySlug.get(s);
        const resA = db.queryArticles({ portal: s, hours: 72, includeTotal: false, limit: 12 });
        groups.push({
          key: s,
          label: `${p.emoji} ${p.title}`,
          page: `https://exit-matrix.net/${s}`,
          brdmapUrl: p.brdmap.url,
          items: resA.items.map(i => ({
            title: i.title,
            summary: i.summary,
            source: i.source,
            published: i.publishedAt,
            url: i.url,
            brdmapUrl: i.brdmapUrl,
          })),
        });
      }
      const feedBody = JSON.stringify({ asof: new Date().toISOString(), groups });
      feedCache.set('worldmap-feed', { at: Date.now(), body: feedBody });
  return feedBody;
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    const path = u.pathname.replace(/\/+$/, '') || '/';
    const sp = u.searchParams;

    // 1. Health & Diagnostics
    if (path === '/api/news-intel/health') {
      return sendJson(res, {
        ok: true,
        service: 'exit-news-intel',
        version: '4.3.0',
        portals: allPortals.length,
        routes: routeLookup.size,
        sourcesRegistered: sourcesConfig.count,
        ingestorRunning: ingestor.running,
        lastIngest: ingestor.lastSummary,
        stats: db.getStats(),
      }, 200, 15);
    }

    if (path === '/api/news-intel/quality-report') {
      return sendJson(res, buildQualityReport(), 200, 60);
    }

    if (path === '/api/news-intel/sources') {
      const healthMap = new Map(db.getSourcesHealth().map(h => [h.id, h]));
      const merged = sourcesConfig.sources.map(s => ({ ...s, health: healthMap.get(s.id) || null }));
      return sendJson(res, { count: merged.length, updatedAt: new Date().toISOString(), sources: merged }, 200, 60);
    }

    if (path === '/api/news-intel/portals') {
      return sendJson(res, { count: allPortals.length, routeCount: routeLookup.size, portals: allPortals }, 200, 300);
    }

    // 2. Unified Search & Articles API
    if (path === '/api/news-intel/search' || path === '/api/news-intel/articles') {
      const rawPortal = sp.get('portal');
      const resolvedPortal = rawPortal ? (routeLookup.get(rawPortal.toLowerCase()) || rawPortal) : null;
      const result = db.queryArticles({
        portal: resolvedPortal,
        region: sp.get('region') || null,
        category: sp.get('category') || null,
        sourceId: sp.get('source') || null,
        lang: sp.get('lang') || null,
        country: sp.get('country') || null,
        verification: sp.get('verification') || null,
        q: sp.get('q') || null,
        hours: sp.has('hours') ? Number(sp.get('hours')) : 168,
        limit: Number(sp.get('limit') || 50),
        offset: Number(sp.get('offset') || 0),
        minSeverity: sp.get('severity_min') ? Number(sp.get('severity_min')) : null,
        onlyBrdmap: sp.get('brdmap') === '1',
        brdmapState: sp.get('state') || null,
      });
      return sendJson(res, { updatedAt: new Date().toISOString(), ...result }, 200, 20);
    }

    // 3. Event Dossiers (Clusters)
    if (path === '/api/news-intel/clusters') {
      const rawPortal = sp.get('portal');
      const resolvedPortal = rawPortal ? (routeLookup.get(rawPortal.toLowerCase()) || rawPortal) : null;
      const clusters = db.queryClusters({
        portal: resolvedPortal,
        region: sp.get('region') || null,
        category: sp.get('category') || null,
        hours: Number(sp.get('hours') || 72),
        limit: Number(sp.get('limit') || 25),
      });
      return sendJson(res, { updatedAt: new Date().toISOString(), count: clusters.length, clusters }, 200, 30);
    }

    if (path.startsWith('/api/news-intel/cluster/')) {
      const cid = decodeURIComponent(path.slice('/api/news-intel/cluster/'.length));
      const articles = db.getClusterArticles(cid);
      return sendJson(res, { clusterId: cid, count: articles.length, articles }, 200, 30);
    }

    // 4. BRDMap Unified API
    if (path === '/api/news-intel/brdmap') {
      const portalParam = sp.get('portal');
      const p = portalParam ? portalsBySlug.get(routeLookup.get(portalParam.toLowerCase()) || portalParam) : null;
      const kwParam = sp.get('keywords') ? sp.get('keywords').split(',').map(x => x.trim()).filter(Boolean) : [];
      const items = db.queryBrdmap({
        state: sp.get('state') || p?.brdmap?.stateCode || null,
        keywords: kwParam.length ? kwParam : (p?.brdmap?.countyKeywords || []),
        bbox: p?.brdmap?.bbox || null,
        hours: Number(sp.get('hours') || 72),
        limit: Number(sp.get('limit') || 40),
      });
      return sendJson(res, {
        updatedAt: new Date().toISOString(),
        brdmapUrl: p?.brdmap?.url || 'https://brdmap.de/',
        count: items.length,
        items,
      }, 200, 30);
    }

    // 5. Comprehensive Weather / Marine / PEGELONLINE / DWD API
    if (path.startsWith('/api/news-intel/weather')) {
      const slugPart = path.slice('/api/news-intel/weather'.length).replace(/^\/+/, '');
      const canonical = slugPart ? routeLookup.get(slugPart.toLowerCase()) : null;
      const p = canonical ? portalsBySlug.get(canonical) : null;
      const lat = sp.get('lat') ? Number(sp.get('lat')) : (p?.weather?.lat ?? 52.520);
      const lon = sp.get('lon') ? Number(sp.get('lon')) : (p?.weather?.lon ?? 13.405);
      const wx = await weather.getFullWeather({
        place: sp.get('place') || p?.weather?.place || 'Berlin',
        lat, lon,
        coastal: sp.get('coastal') === '1' || Boolean(p?.weather?.coastal),
        dwdRegion: sp.get('dwd_region') || p?.weather?.dwdRegion || null,
        pegelStations: p?.weather?.pegelStations || [],
        marineLat: p?.weather?.marineLat ?? null,
        marineLon: p?.weather?.marineLon ?? null,
        seaRegion: p?.weather?.seaRegion ?? null,
        marineStations: p?.weather?.marineStations || [],
      });
      return sendJson(res, wx, 200, 120);
    }

    // 6. Situation Reports & Multi-Format Briefings
    if (path.startsWith('/api/news-intel/report/') || path.startsWith('/api/news-intel/situation-report/')) {
      const prefix = path.startsWith('/api/news-intel/situation-report/') ? '/api/news-intel/situation-report/' : '/api/news-intel/report/';
      const slugPart = decodeURIComponent(path.slice(prefix.length));
      const canonical = routeLookup.get(slugPart.toLowerCase()) || 'news';
      const report = await reports.buildSituationReport(canonical);
      return sendJson(res, report, 200, 120);
    }

    if (path.startsWith('/api/news-intel/briefing/')) {
      const slugPart = decodeURIComponent(path.slice('/api/news-intel/briefing/'.length));
      const canonical = routeLookup.get(slugPart.toLowerCase()) || 'berlin-news';
      const fmt = (sp.get('format') || 'json').toLowerCase();
      const b = await reports.buildFullBriefing(canonical);
      if (fmt === 'markdown' || fmt === 'md' || fmt === 'text') {
        return sendText(res, reports.formatBriefingMarkdown(b), 'text/markdown; charset=utf-8');
      }
      if (fmt === 'html') {
        return sendText(res, reports.formatBriefingHtml(b), 'text/html; charset=utf-8');
      }
      if (fmt === 'whatsapp' || fmt === 'wa') {
        const chunks = reports.formatWhatsAppChunks(b);
        return sendText(res, chunks.join('\n\n══════════════════════════════\n\n'), 'text/plain; charset=utf-8');
      }
      return sendJson(res, b, 200, 120);
    }

    // 6b. Unified Multi-Source Country Intelligence Brief (2D/3D Map Lagebilder)
    if (path === '/api/news-intel/country-brief' || path === '/api/intelligence/v1/get-country-intel-brief') {
      const cc = sp.get('country_code') || sp.get('country') || sp.get('code') || '';
      const lang = sp.get('lang') || 'de';
      const ctx = sp.get('context') || '';
      const payload = await countryBrief.buildCountryBrief(cc, lang, ctx);
      return sendJson(res, payload, 200, 60);
    }

    // 7. Worldmap Dashboard Feed (for wm-tagesreport.js)
    if (path === '/api/news-intel/worldmap-feed') {
      const cachedFeed = feedCache.get('worldmap-feed');
      if (cachedFeed && Date.now() - cachedFeed.at < 60_000) {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(cachedFeed.body);
        return;
      }
      if (!feedPending) feedPending = buildFeed().finally(() => { feedPending = null; });
      const feedBody = await feedPending;
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(feedBody);
      return;
    }

    // 8. Legacy EXIT-API Compatible Group Endpoint (for exit-api.mjs delegation)
    if (path.startsWith('/api/news-intel/legacy-group/')) {
      const grp = decodeURIComponent(path.slice('/api/news-intel/legacy-group/'.length)).toLowerCase();
      const map = LEGACY_MAP[grp];
      const targetSlug = map?.portal || routeLookup.get(grp) || routeLookup.get(grp + '-news') || null;
      if (!targetSlug) return sendJson(res, { error: 'Unknown group' }, 404, 10);
      const resA = db.queryArticles({ portal: targetSlug, hours: 168, limit: 70 });
      const srcHealth = db.getSourcesHealth();
      const srcSet = new Set(resA.items.map(i => i.sourceId));
      const sources = srcHealth.filter(s => srcSet.has(s.id)).map(s => ({ name: s.name, ok: Boolean(s.ok), count: s.item_count }));
      return sendJson(res, {
        updatedAt: new Date().toISOString(),
        portal: targetSlug,
        portalUrl: `https://exit-matrix.net/${targetSlug}`,
        sources,
        items: resA.items.map(i => ({
          title: i.title,
          summary: i.summary,
          url: i.url,
          brdmapUrl: i.brdmapUrl,
          source: i.source,
          published: i.publishedAt,
          category: i.categories?.[0] || grp,
          lat: i.lat,
          lon: i.lon,
          verification: i.verification,
        })),
      }, 200, 45);
    }

    // 9. Portal Full JSON API
    if (path.startsWith('/api/news-intel/portal/')) {
      const slugPart = decodeURIComponent(path.slice('/api/news-intel/portal/'.length));
      const canonical = routeLookup.get(slugPart.toLowerCase());
      if (!canonical) return sendJson(res, { error: 'Unknown portal' }, 404, 10);
      const p = portalsBySlug.get(canonical);
      const includeWx = sp.get('include_weather') !== '0';
      const includeBrd = sp.get('include_brdmap') !== '0';
      const includeRep = sp.get('include_report') === '1';
      const [wx, rep] = await Promise.all([
        includeWx ? withTimeout(weather.getFullWeather(p.weather), 10000, null).catch(() => null) : Promise.resolve(null),
        includeRep ? reports.buildSituationReport(canonical).catch(() => null) : Promise.resolve(null),
      ]);
      const articles = db.queryArticles({
        portal: canonical,
        category: sp.get('category') || null,
        hours: Number(sp.get('hours') || 168),
        limit: Number(sp.get('limit') || 40),
      });
      const brd = includeBrd ? db.queryBrdmap({
        state: p.brdmap?.stateCode || null,
        keywords: p.brdmap?.countyKeywords || [],
        bbox: p.brdmap?.bbox || null,
        hours: 72,
        limit: 15,
      }) : [];
      const politicsLead = db.queryPoliticsLead({ portal: canonical, hours: 168, limit: 8 });
      return sendJson(res, {
        portal: p,
        politicsLead,
        articles,
        clusters: db.queryClusters({ portal: canonical, hours: 72, limit: 10 }),
        weather: wx,
        brdmap: brd,
        situationReport: rep,
      }, 200, 30);
    }

    // 10. Manual Ingest Trigger (localhost only)
    if (path === '/api/news-intel/ingest' && req.method === 'POST') {
      const mode = sp.get('mode') || 'full';
      const gBatch = Number(sp.get('gnews_batch') || 90);
      const summary = await ingestor.runCycle({ concurrency: 5, gnewsBatchLimit: gBatch, mode });
      htmlCache.clear(); feedCache.clear();
      return sendJson(res, summary, 200, 0);
    }

    // 10b. OPML Master Feed List (all 73+ portals in one OPML 2.0 download)
    if (path === '/news/feeds.opml' || path === '/api/news-intel/feeds.opml' || path === '/feeds.opml') {
      const opml = renderOpml(allPortals);
      res.writeHead(200, {
        'Content-Type': 'text/x-opml; charset=utf-8',
        'Content-Disposition': 'inline; filename="exit-matrix-news-feeds.opml"',
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(opml);
      return;
    }

    // 10c. Per-Portal RSS 2.0 & Atom 1.0 Feeds (all 83+ routes incl. aliases!)
    // Supports: /<slug>.rss, /<slug>.xml, /<slug>/rss, /<slug>/rss.xml, /<slug>/feed, /<slug>/feed.xml,
    //           /<slug>.atom, /<slug>/atom, /<slug>/atom.xml, /api/news-intel/rss/<slug>, /api/news-intel/atom/<slug>
    const feedMatch =
      /^\/api\/news-intel\/(rss|atom)\/([^/]+)$/i.exec(path) ||
      /^\/([^/]+)\.(rss|xml|atom)$/i.exec(path) ||
      /^\/([^/]+)\/(rss(?:\.xml)?|feed(?:\.xml)?|atom(?:\.xml)?)$/i.exec(path);
    if (feedMatch) {
      const isApiForm = path.toLowerCase().startsWith('/api/news-intel/');
      const rawSlug = decodeURIComponent(isApiForm ? feedMatch[2] : feedMatch[1]);
      const fmtToken = (isApiForm ? feedMatch[1] : feedMatch[2]).toLowerCase();
      const isAtom = fmtToken.startsWith('atom');
      const canonical = routeLookup.get(rawSlug.toLowerCase());
      if (canonical) {
        const portal = portalsBySlug.get(canonical);
        const category = sp.get('category') || null;
        const lang = sp.get('lang') || null;
        const q = sp.get('q') || null;
        const hours = Number(sp.get('hours') || 168);
        const limit = Math.min(120, Math.max(5, Number(sp.get('limit') || 60)));
        const resArticles = db.queryArticles({ portal: canonical, category, lang, q, hours, limit });
        const selfUrl = `https://exit-matrix.net${path}${u.search || ''}`;
        const filterLabel = [category, lang, q].filter(Boolean).join(' · ');
        const body = isAtom
          ? renderAtom1(portal, resArticles.items, { selfUrl, filterLabel })
          : renderRss2(portal, resArticles.items, { selfUrl, filterLabel });
        res.writeHead(200, {
          'Content-Type': isAtom ? 'application/atom+xml; charset=utf-8' : 'application/rss+xml; charset=utf-8',
          'Cache-Control': 'public, max-age=120',
          'X-Content-Type-Options': 'nosniff',
          'X-Exit-Portal': canonical,
        });
        res.end(body);
        return;
      }
    }

    // 11. SSR Portal Route Resolution (ALL 83+ routes incl. /news, /berlin-news, /stralsund-news, /Proteste, /sience-news)
    const cleanSeg = path.replace(/^\/+/, '');
    if (cleanSeg && !cleanSeg.includes('/')) {
      const canonical = routeLookup.get(cleanSeg.toLowerCase());
      if (canonical) {
        return await handlePortalHtml(req, res, cleanSeg, canonical);
      }
    }

    sendJson(res, { error: 'Not found', path }, 404, 5);
  } catch (err) {
    console.error('[exit-news-intel] request error:', err);
    if (!res.headersSent) {
      sendJson(res, { error: 'Internal server error', detail: String(err?.message || err).slice(0, 180) }, 500, 0);
    }
  }
});

// Background Scheduler: delayed gentle boot ingest + staggered sweeps + 30d Pruning.
// 504 fix 2026-12-13: the old 4-min gnews sweep ran 150-230s (65-95% duty at concurrency 12-18
// in the serving process) and starved the event loop on this 2-vCPU host -> even /health timed out.
// Now: boot ingest delayed 90s at low concurrency, regional sweep every 12 min (batch 90),
// full refresh every 30 min at concurrency 5 (batch 90). Ingest still updates the DB throughout.
async function bootIngest() {
  console.log('[exit-news-intel] Starting v3.0.0 Tier-1 + Priority Regional boot ingest for', sourcesConfig.count, 'sources...');
  const s = await ingestor.runCycle({ concurrency: 6, gnewsBatchLimit: 120, mode: 'full' });
  htmlCache.clear(); feedCache.clear();
  console.log('[exit-news-intel] Boot ingest complete:', JSON.stringify(s));
  // Pre-warm key situation reports (Berlin as central capital city + DE/IT/FR/ES flagships)
  for (const slug of ['news', 'berlin-news', 'politik', 'german-news', 'world-news', 'europe-news', 'stralsund-news', 'mecklenburg-vorpommern-news', 'ostsee-news', 'hessen-news', 'gg-news', 'hamburg-news', 'basel-news', 'italia-news', 'torino-news', 'sardegna-news', 'france-news', 'espana-news']) {
    await reports.buildSituationReport(slug).catch(() => {});
  }
}

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[exit-news-intel] Listening on http://127.0.0.1:${PORT} (${allPortals.length} portals, ${routeLookup.size} routes, ${sourcesConfig.count} sources)`);
  const scheduled = { boot: bootIngest };
  // Gentle 12-minute staggered regional sweep for remaining unchecked regional topic/site feeds (avoids Google 429)
  scheduled.regional = async () => {
    if (ingestor.running) return;
    const s = await ingestor.runCycle({ concurrency: 3, gnewsBatchLimit: 90, mode: 'gnews_only' });
    if (!s.skipped && s.sourcesAttempted > 0) {
      htmlCache.clear(); feedCache.clear();
      console.log('[exit-news-intel] Regional sweep:', JSON.stringify(s));
    }
  };
  // Main 30-minute tiered refresh of all due primary + WorldMonitor + API + regional sources
  scheduled.full = async () => {
    if (ingestor.running) return;
    const s = await ingestor.runCycle({ concurrency: 5, gnewsBatchLimit: 90, mode: 'full' });
    if (!s.skipped) {
      htmlCache.clear(); feedCache.clear();
      console.log('[exit-news-intel] Scheduled ingest:', JSON.stringify(s));
    }
  };
  scheduled.prune = () => {
    const removed = db.pruneOld(30);
    if (removed) console.log('[exit-news-intel] Pruned old articles (>30d):', removed);
  };
  // systemd holds one batch slot until this local request completes.
  if (process.env.EXIT_NEWS_BATCH_SOCKET) {
    const path = process.env.EXIT_NEWS_BATCH_SOCKET;

    try { unlinkSync(path); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    let busy = false;
    http.createServer(async (req, res) => {
      const job = req.url.slice(1);
      if (req.method !== 'POST' || !Object.hasOwn(scheduled, job)) return res.writeHead(404).end();
      if (busy || ingestor.running) return res.writeHead(409).end();
      busy = true;
      try {
        await scheduled[job]();
        res.end('done');
      } catch (err) {
        console.error('[batch]', job, err.message);
        res.writeHead(500).end();
      } finally { busy = false; }
    }).listen(path);
  } else {
    setTimeout(scheduled.boot, 90000);
    setInterval(scheduled.regional, 720000);
    setInterval(scheduled.full, 1800000);
    setInterval(scheduled.prune, 43200000);
  }
});
