/**
 * Unified News Processing Pipeline for EXIT-MATRIX Global News Intelligence System:
 *   Sources -> Polite Parallel Fetch -> Normalization -> Validation & Ad-Filtering ->
 *   URL Canonicalization -> Geo & Thematic Classification -> Multi-Source Event Clustering ->
 *   SQLite + FTS5 Storage -> Source Health Monitoring.
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { XMLParser } from 'fast-xml-parser';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ExitMatrixIntel/2.0';
const xmlParser = new XMLParser({
  ignoreAttributes: false,
  processEntities: true,
  trimValues: true,
  parseTagValue: false,
});

const AD_OR_NOISE_RE = /^(?:anzeige|sponsored|werbung|startseite|terminliste|sitzungen|zivilstandsamt|amt für|impressum|kontakt|datenschutz|kreuzworträtsel|sudoku)\b|karrierewelt|das perfekte dinner|tv digital|promiflash|gntm|cineplex|filmstart\w*|streaming-tipps?|adventskalender.*gewinnen|verlosung|horoskop|kreuzworträtsel|sudoku|offene führungen|newsletter des landkreises|presseportal des landes|in welcher stadt befindet sich|amex platinum.*credit|\|\s*startseite\b/i;
const SPORT_URL_RE = /\/sport(?:\/|$)|\/fussball(?:\/|$)|\/bundesliga(?:\/|$)|\/promis(?:\/|$)|\/boulevard(?:\/|$)|\/leute(?:\/|$)|\/raetsel(?:\/|$)|\/spiele(?:\/|$)/i;
const GTAIL_RE = /^(.{6,190}?)\s+-\s+([^-]{2,48})$/;

const TOPIC_RULES = [
  ['protests', /\b(protest\w*|kundgebung\w*|aufstand|uprising|manifestazion\w*|demo\b|demos\b|widerstand|blockade|sitzblockade)\b/i],
  ['demonstrations', /\b(demonstration\w*|kundgebung\w*|marsch|protestzug|versammlungsrecht|manifestazion\w*)\b/i],
  ['strikes', /\b(streik\w*|warnstreik\w*|tarifkonflikt|gewerkschaft\w*|ver\.di|ig metall|gdl|sciopero|grève|arbeitskampf|ausstand)\b/i],
  ['disasters', /\b(katastroph\w*|erdbeben|earthquake|sturmflut|hochwasser|überschwemm\w*|flood\w*|waldbrand|wildfire|vulkan|tsunami|unwetter\w*|großbrand|großeinsatz|evakuier\w*|orkan|tornado|hurricane|cyclone|katastrophenschutz|starkregen)\b/i],
  ['conflicts', /\b(krieg\w*|war\b|gefecht\w*|angriff\w*|raketen|drohnenangriff|waffenruhe|ceasefire|frontline|armee|militär|airstrike|bombard|gaza|ukraine|sudan|myanmar|nahost|konflikt\w*)\b/i],
  ['police', /\b(polizei\w*|pol-|polizeimeldung|festnahme|fahndung|ermittl\w*|staatsanwaltschaft|einsatzkräfte|streifenwagen|einbruch|raub|diebstahl|brandstiftung|unfallflucht|blaulicht|wasserschutzpolizei)\b/i],
  ['crime', /\b(kriminal\w*|mord|tötung|betrug|raub|einbruch|drogen|waffenfund|festgenommen|verurteilt|prozess|gericht|razzia|schmuggel|cybercrime|korruption)\b/i],
  ['cybersecurity', /\b(cyber\w*|ransomware|malware|phishing|zero-day|sicherheitslücke|vulnerability|cve-\d|bsi|cert-bund|datenleck|data breach|hacker\w*|ddos|botnet|datenschutz|überwachung)\b/i],
  ['human-rights', /\b(menschenrecht\w*|human rights|bürgerrecht\w*|pressefreiheit|asyl\w*|flüchtling\w*|amnesty|folter|meinungsfreiheit|diskriminierung|demokratie|rechtsstaat|verfassungsgericht|grundrecht\w*)\b/i],
  ['climate', /\b(klima\w*|climate|co2|emission\w*|erwärmung|umwelt\w*|ökologie|artenschutz|naturschutz|küstenschutz|meeresspiegel|ostseeökologie|algenblüte|mikroplastik|biodiversität)\b/i],
  ['weather', /\b(wetter\w*|unwetter|sturmflut|sturm\b|orkan|frost|glatteis|schnee\w*|hitzewelle|gewitter|hagel|regen|dwd|seewetter|pegel|wasserstand|wellenhöhe)\b/i],
  ['space', /\b(raumfahrt|weltraum|nasa|esa\b|eso\b|astronomie|astrophysik|rakete|satellit|mond\b|mars\b|exoplanet|teleskop|james webb|iss\b|spacex|ariane|kosmos|galaxie|sonnensturm|polarlicht)\b/i],
  ['science', /\b(wissenschaft\w*|forschung\w*|studie\b|universität|hochschule|max-planck|fraunhofer|helmholtz|physik|quanten|medizin|biologie|meeresforschung|iow\b|ozeaneum|nature\b|arxiv|forscher\w*)\b/i],
  ['technology', /\b(technolog\w*|künstliche intelligenz|\bki\b|\bai\b|llm\b|chip\b|halbleiter|software|open source|linux|robotik|quantencomputer|5g|glasfaser|rechens?zentrum|nvidia|amd|intel)\b/i],
  ['economy', /\b(wirtschaft\w*|konjunktur|inflation|ezb|zins\w*|bip\b|arbeitsmarkt|insolvenz|industrie|unternehmen|aktien|börse|haushalt|steuer\w*|export|import|werft|tourismus)\b/i],
  ['trade', /\b(handel\w*|welthandel|zoll\b|zölle|tariff\w*|sanktion\w*|lieferkette|supply chain|wto\b|container|frachter|seehandel|freihandel)\b/i],
  ['energy', /\b(energie\w*|strom\w*|windkraft|offshore|solar|photovoltaik|gas\b|lng\b|pipeline|akw|atomkraft|wasserstoff|fernwärme|stromnetz|energiewende)\b/i],
  ['transport', /\b(verkehr\w*|bahn\w*|deutsche bahn|zug\b|züge|s-bahn|u-bahn|öpnv|autobahn|baustelle|sperrung|stau\b|brücke|rügenbrücke|fähre|flughafen|flugverkehr|schienennetz|sbb\b|radweg)\b/i],
  ['maritime', /\b(ostsee|nordsee|hafen|häfen|schifffahrt|schiff\w*|fähre|fährverkehr|strelasund|rügenbrücke|werft|volkswerft|mukran|sassnitz|warnemünde|überseehafen|wasserschutzpolizei|seenotretter|küstenschutz|sturmflut|seewetter|meeresforschung|ozeaneum|fischerei|unterseekabel|baltic)\b/i],
  ['health', /\b(gesundheit\w*|krankenhaus|klinik|medizin|impf\w*|virus|infektion|who\b|rki\b|pflege|ärzte|medikament|epidemie|pandemie)\b/i],
  ['culture', /\b(kultur\w*|theater|museum|ausstellung|konzert|festival|literatur|kino|denkmal|unesco|welterbe|veranstaltung\w*|oper\b|kunst\b|musik\b)\b/i],
  ['politics', /\b(politik\w*|bundestag|bundesregierung|landtag|senat|bürgerschaft|gemeinderat|stadtrat|kreistag|bürgermeister|oberbürgermeister|wahl\w*|partei\w*|koalition|gesetz\w*|eu-kommission|parlament|minister\w*)\b/i],
  ['geopolitics', /\b(geopolitik|nato\b|eu\b|uno\b|diplomat\w*|gipfel|sanktion\w*|bündnis|außenpolitik|sicherheitspolitik|china|russland|usa\b|indopazifik|ostseeraum)\b/i],
  ['crypto', /\b(bitcoin|btc\b|ethereum|eth\b|xrp\b|krypto\w*|crypto\w*|blockchain|stablecoin|defi\b)\b/i],
  ['security', /\b(sicherheit\w*|katastrophenschutz|bevölkerungsschutz|feuerwehr|polizei|bundeswehr|geheimdienst|verfassungsschutz|terror\w*|sabotage|kritische infrastruktur|kritis)\b/i],
];

const STATE_NAME_MAP = {
  MV: 'mecklenburg-vorpommern', HE: 'hessen', HH: 'hamburg', BE: 'berlin',
  NI: 'niedersachsen', BW: 'baden-wuerttemberg', BY: 'bayern', NW: 'nordrhein-westfalen',
  SH: 'schleswig-holstein', BB: 'brandenburg', SN: 'sachsen', ST: 'sachsen-anhalt',
  TH: 'thueringen', RP: 'rheinland-pfalz', SL: 'saarland', HB: 'bremen',
};

function plain(x) {
  if (x == null) return '';
  const raw = typeof x === 'object' ? (x['#text'] ?? x['__cdata'] ?? '') : String(x);
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function asArr(x) {
  if (!x) return [];
  return Array.isArray(x) ? x : [x];
}

function canonicalUrl(rawUrl) {
  try {
    let s = String(rawUrl || '').trim();
    if (!s) return null;
    if (s.startsWith('http://www.ruesselsheim.de/')) s = 'https://' + s.slice(7);
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    for (const k of [...u.searchParams.keys()]) {
      if (k.startsWith('utm_') || k === 'fbclid' || k === 'gclid' || k === 'mc_cid') u.searchParams.delete(k);
    }
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

function sha16(str) {
  return createHash('sha256').update(String(str)).digest('hex').slice(0, 16);
}

function parseDateSafe(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s || s === '0') return null;
  // Support German "DD.MM. HH:MM" format from Bingsi tagesreport
  const deM = /^(\d{1,2})\.(\d{1,2})\.(?:(\d{4}))?\s+(\d{1,2}):(\d{2})/.exec(s);
  if (deM) {
    const now = new Date();
    const yr = deM[3] ? Number(deM[3]) : now.getUTCFullYear();
    const dt = new Date(Date.UTC(yr, Number(deM[2]) - 1, Number(deM[1]), Number(deM[4]) - 1, Number(deM[5])));
    if (Number.isFinite(dt.getTime())) return dt.getTime();
  }
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return null;
  const yr = new Date(ms).getUTCFullYear();
  if (yr < 2018 || yr > 2032) return null;
  const nowCap = Date.now() + 600_000;
  return ms > nowCap ? Date.now() : ms;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeWordRegexes(list) {
  return (list || []).filter(k => k && k.trim().length >= 3).map(k =>
    new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(k.trim())}(?=$|[^\\p{L}\\p{N}])`, 'iu')
  );
}

function tokenizeForCluster(title) {
  const stop = new Set([
    'der', 'die', 'das', 'und', 'oder', 'ein', 'eine', 'einer', 'einem', 'einen', 'ist', 'sind', 'war', 'wird',
    'werden', 'mit', 'von', 'für', 'auf', 'aus', 'bei', 'nach', 'über', 'unter', 'vor', 'zur', 'zum', 'dem', 'den',
    'des', 'nicht', 'auch', 'noch', 'sich', 'wie', 'was', 'wer', 'neu', 'neue', 'neuer', 'mehr', 'bis', 'als',
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'after', 'over', 'into', 'says', 'amid', 'new', 'are',
    'della', 'delle', 'degli', 'nella', 'per', 'con', 'che', 'non', 'una', 'uno', 'gli', 'sul', 'sulla', 'dal',
  ]);
  const words = String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 4 && !stop.has(w));
  return [...new Set(words)];
}

export class NewsIngestor {
  constructor(db, sourcesConfig, portalsConfig) {
    this.db = db;
    this.sources = sourcesConfig.sources || [];
    this.portals = portalsConfig.portals || [];
    this.running = false;
    this.lastRunAt = null;
    this.lastSummary = null;
    this.lastCheckedAt = new Map();
    this.gnewsCursor = 0;
    const saved = this.db.db?.prepare("SELECT value FROM system_meta WHERE key='ingest_schedule_v1'").get();
    if (saved) {
      const state = JSON.parse(saved.value);
      this.gnewsCursor = state.cursor;
      this.lastCheckedAt = new Map(state.times.filter(([, ts]) => ts > 0 && ts <= Date.now()));
    } else {
      for (const row of this.db.getSourcesHealth?.() || []) {
        const ts = Date.parse(row.last_success_at);
        if (ts > 0 && ts <= Date.now()) this.lastCheckedAt.set(row.id, ts);
      }
    }

    // Precompile Unicode word-boundary portal matchers for exact geo & topic routing
    this.portalMatchers = this.portals.map(p => ({
      slug: p.slug,
      matchRegions: new Set(p.matchRegions || []),
      matchCategories: new Set(p.matchCategories || []),
      keywordRes: makeWordRegexes(p.keywords || []),
      brdmapState: p.brdmap?.stateCode || null,
      brdmapKwRes: makeWordRegexes(p.brdmap?.countyKeywords || []),
      brdmapBbox: p.brdmap?.bbox || null,
      section: p.section,
    }));
  }

  _classify(item, sourceDef) {
    let urlPath = '';
    try { urlPath = new URL(item.url || '').pathname; } catch {}
    const text = `${item.title} ${item.summary} ${item.brdmapCity || ''} ${urlPath}`;

    const cats = new Set(sourceDef.categories || []);
    for (const [cat, re] of TOPIC_RULES) {
      if (re.test(text)) cats.add(cat);
    }

    const regions = new Set();
    if (sourceDef.region) regions.add(sourceDef.region);
    if (item.brdmapState) {
      regions.add(item.brdmapState.toLowerCase());
      if (STATE_NAME_MAP[item.brdmapState]) regions.add(STATE_NAME_MAP[item.brdmapState]);
      if (item.brdmapState === 'MV') regions.add('mv');
    }

    const portals = new Set(sourceDef.portals || []);

    // Word-boundary keyword & geo-based portal routing
    for (const pm of this.portalMatchers) {
      if (pm.slug === 'news' || pm.slug === 'quellen' || pm.slug === 'satire') continue;

      if (pm.section === 'tabs') {
        for (const c of pm.matchCategories) {
          if (cats.has(c)) { portals.add(pm.slug); break; }
        }
        continue;
      }

      // Check BRDMap county / state precision match
      if (item.brdmapState && pm.brdmapState) {
        if (item.brdmapState === pm.brdmapState) {
          if (!pm.brdmapKwRes.length && !pm.brdmapBbox) {
            portals.add(pm.slug);
          } else {
            const kwHit = pm.brdmapKwRes.some(re => re.test(text));
            let bboxHit = false;
            if (pm.brdmapBbox && typeof item.lat === 'number' && typeof item.lon === 'number') {
              const [la1, la2, lo1, lo2] = pm.brdmapBbox;
              bboxHit = item.lat >= la1 && item.lat <= la2 && item.lon >= lo1 && item.lon <= lo2;
            }
            if (kwHit || bboxHit) portals.add(pm.slug);
          }
        }
        continue;
      }

      // Check explicit regional word-boundary keyword hit for local & regional portals
      if (pm.keywordRes.length && pm.keywordRes.some(re => re.test(text))) {
        portals.add(pm.slug);
        if (pm.slug === 'stralsund-news') { regions.add('stralsund'); regions.add('vorpommern-ruegen'); regions.add('mv'); }
        if (pm.slug === 'vorpommern-ruegen-news') { regions.add('vorpommern-ruegen'); regions.add('mv'); }
        if (pm.slug === 'ruegen-news') { regions.add('ruegen'); regions.add('vorpommern-ruegen'); regions.add('mv'); }
        if (pm.slug === 'greifswald-news') { regions.add('greifswald'); regions.add('mv'); }
        if (pm.slug === 'rostock-news') { regions.add('rostock'); regions.add('mv'); }
        if (pm.slug === 'ostsee-news') { regions.add('ostsee'); }
        if (pm.slug === 'torino-news') { regions.add('torino'); regions.add('piemonte'); }
        if (pm.slug === 'basel-news') { regions.add('basel'); regions.add('oberrhein'); }
        if (pm.slug === 'berlin-news') { regions.add('berlin'); }
      }
    }

    // Remove state-wide BRDMap leakage from strict county portals
    if (item.sourceId === 'brdmap_api_all' || item.sourceId?.startsWith('brdmap_')) {
      for (const pm of this.portalMatchers) {
        if (pm.brdmapKwRes.length && portals.has(pm.slug)) {
          const kwHit = pm.brdmapKwRes.some(re => re.test(text));
          let bboxHit = false;
          if (pm.brdmapBbox && typeof item.lat === 'number' && typeof item.lon === 'number') {
            const [la1, la2, lo1, lo2] = pm.brdmapBbox;
            bboxHit = item.lat >= la1 && item.lat <= la2 && item.lon >= lo1 && item.lon <= lo2;
          }
          if (!kwHit && !bboxHit) portals.delete(pm.slug);
        }
      }
    }

    return {
      categories: [...cats],
      regions: [...regions],
      portals: [...portals],
    };
  }

  async _fetchSource(sourceDef) {
    const started = Date.now();
    const url = sourceDef.feedUrl || sourceDef.apiEndpoint;
    if (!url) return { source: sourceDef, ok: false, items: [], error: 'missing url', latencyMs: 0 };

    let status = null;
    try {
      const headersPrimary = {
        'User-Agent': UA,
        Accept: (sourceDef.method === 'api' || sourceDef.method === 'wm_api')
          ? 'application/json'
          : 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      };
      const reqTimeout = sourceDef.method === 'wm_api' ? 18000 : 16000;
      const headersAlt = {
        'User-Agent': 'ExitMatrixWorldmap/1.0 (+https://exit-matrix.net/worldmapp/)',
        Accept: (sourceDef.method === 'api' || sourceDef.method === 'wm_api')
          ? 'application/json'
          : 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      };
      let r = null;
      let lastFetchErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const hdrs = attempt === 1 ? headersAlt : headersPrimary;
          r = await fetch(url, { headers: hdrs, signal: AbortSignal.timeout(reqTimeout) });
          if (r.ok || r.status === 304) break;
          if (![403, 406, 429, 502, 503, 504].includes(r.status) || attempt === 2) break;
        } catch (err) {
          lastFetchErr = err;
          if (attempt === 2) throw err;
        }
        await new Promise(ok => setTimeout(ok, attempt === 0 ? 600 : 1400));
      }
      if (!r && lastFetchErr) throw lastFetchErr;
      status = r.status;
      if (r.status === 304) { const prev = this.db.db.prepare('SELECT item_count FROM sources_state WHERE id=?').get(sourceDef.id); this.db.recordSourceHealth({ id: sourceDef.id, name: sourceDef.name, ok: true, httpStatus: 304, itemCount: prev?.item_count || 1, latencyMs: Date.now() - started, error: '', qualityScore: 0.9 }); return { source: sourceDef, ok: true, items: [], latencyMs: Date.now() - started }; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const text = await r.text();
      if (text.length > 15_000_000) throw new Error('payload > 15MB');

      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      let rawItems = [];

      if (sourceDef.method === 'wm_api') {
        const data = JSON.parse(text);
        if (data?.categories && typeof data.categories === 'object') {
          // WorldMonitor /api/news/v1/list-feed-digest
          for (const [catName, bucket] of Object.entries(data.categories)) {
            const arr = Array.isArray(bucket) ? bucket : (Array.isArray(bucket?.items) ? bucket.items : []);
            for (const x of arr.slice(0, 18)) {
              const u = canonicalUrl(x.link || x.url);
              const title = plain(x.title);
              if (!u || !title || title.length < 18) continue;
              const pubMs = parseDateSafe(x.publishedAt || x.pubDate || x.isoDate) || nowMs;
              rawItems.push({
                url: u,
                title,
                summary: plain(x.summary || x.description || `[WorldMonitor · ${catName}]`).slice(0, 650),
                sourceName: plain(x.source || x.feedTitle || `WorldMonitor · ${catName}`),
                publishedTs: pubMs,
                publishedAt: new Date(pubMs).toISOString(),
                severity: x.isAlert ? 3 : 1,
                verification: 'MEDIA_REPORT',
              });
            }
          }
        } else if (Array.isArray(data?.items)) {
          // WorldMonitor :46131/gnews or /api/climate/v1/list-climate-news
          for (const x of data.items.slice(0, 22)) {
            const u = canonicalUrl(x.link || x.url || `https://exit-matrix.net/worldmapp/?item=${sha16(x.title || '')}`);
            let title = plain(x.title);
            if (!u || !title || title.length < 18) continue;
            const m = GTAIL_RE.exec(title);
            let srcName = plain(x.source || x.sourceName) || sourceDef.name;
            if (m && m[2].trim().toLowerCase() !== 'google news') {
              title = m[1].trim();
              if (!x.source || x.source === 'Google News') srcName = m[2].trim();
            }
            const pubMs = parseDateSafe(x.publishedAt || x.pubDate || x.date) || nowMs;
            rawItems.push({
              url: u,
              title,
              summary: plain(x.summary || x.description || '').slice(0, 650),
              sourceName: srcName,
              publishedTs: pubMs,
              publishedAt: new Date(pubMs).toISOString(),
              severity: 1,
              verification: 'MEDIA_REPORT',
            });
          }
        } else if (Array.isArray(data?.events)) {
          // WorldMonitor unrest, NASA EONET natural, material-events, energy-disruptions, tech-events, positive-geo-events
          for (const ev of data.events.slice(0, 24)) {
            const firstSrcUrl = Array.isArray(ev.sources) && ev.sources[0]?.url ? ev.sources[0].url : null;
            const u = canonicalUrl(ev.sourceUrl || ev.url || ev.link || firstSrcUrl || `https://exit-matrix.net/worldmapp/?ev=${sha16(ev.id || ev.title || ev.name || ev.assetId || JSON.stringify(ev).slice(0, 80))}`);
            const energyTitle = ev.assetId && ev.shortDescription
              ? `Energy Disruption (${String(ev.assetId).toUpperCase()} · ${ev.assetType || 'infra'}): ${ev.shortDescription}`
              : null;
            const title = plain(ev.title || ev.name || ev.headline || energyTitle || ev.summary || `${ev.eventType || ev.category || 'WorldMonitor Event'} — ${ev.country || ev.locationName || ev.region || ''}`).slice(0, 200);
            if (!u || !title || title.length < 14) continue;
            const rawTs = ev.occurredAt || ev.date || ev.startAt || ev.startDate || ev.publishedAt || ev.timestamp;
            const pubMs = Number(rawTs) > 1e11 ? Math.min(Number(rawTs), nowMs) : (parseDateSafe(rawTs) || nowMs);
            rawItems.push({
              url: u,
              title,
              summary: plain(ev.shortDescription || ev.summary || ev.description || `${ev.country || ''} ${ev.locationName || ev.location || ''} (${ev.category || ev.eventType || sourceDef.name})`).slice(0, 650),
              sourceName: plain(ev.sourceName || ev.source || (Array.isArray(ev.sources) && ev.sources[0]?.authority) || sourceDef.name),
              publishedTs: pubMs,
              publishedAt: new Date(pubMs).toISOString(),
              lat: typeof ev.location?.latitude === 'number' ? ev.location.latitude : (typeof ev.lat === 'number' ? ev.lat : null),
              lon: typeof ev.location?.longitude === 'number' ? ev.location.longitude : (typeof ev.lon === 'number' ? ev.lon : null),
              severity: 3,
              verification: 'OFFICIAL_MEASUREMENT',
            });
          }
        } else if (Array.isArray(data?.earthquakes)) {
          for (const eq of data.earthquakes.filter(e => Number(e.magnitude || 0) >= 4.5).slice(0, 20)) {
            const u = canonicalUrl(eq.sourceUrl || `https://earthquake.usgs.gov/earthquakes/eventpage/${eq.id || ''}`);
            if (!u) continue;
            const pubMs = Math.min(Number(eq.occurredAt) || nowMs, nowMs);
            rawItems.push({
              url: u,
              title: `Erdbeben M${Number(eq.magnitude).toFixed(1)} — ${plain(eq.place || 'Global')}`,
              summary: `Tiefe ${eq.depthKm ?? '?'} km · Quelle: WorldMonitor / USGS Seismology.`,
              sourceName: 'WorldMonitor · USGS Seismology',
              publishedTs: pubMs,
              publishedAt: new Date(pubMs).toISOString(),
              lat: eq.location?.latitude ?? null,
              lon: eq.location?.longitude ?? null,
              severity: eq.magnitude >= 6.0 ? 4 : 3,
              verification: 'OFFICIAL_MEASUREMENT',
            });
          }
        } else {
          // Universal WorldMonitor structured array extractor (all 34 internal WorldMonitor APIs)
          const listKey = ['outbreaks', 'advisories', 'alerts', 'signals', 'posts', 'shortages', 'chokepoints', 'tenders', 'patents', 'entries', 'policies', 'forecasts', 'observations', 'clusters', 'anomalies'].find(k => Array.isArray(data?.[k]));
          const arr = listKey ? data[listKey] : [];
          for (const rec of arr.slice(0, 20)) {
            const rawTitle = rec.title || rec.headline || rec.name || rec.summary || rec.disease || rec.countryName || rec.country || rec.airport || rec.chokepoint || rec.program || rec.question || '';
            const title = plain(
              listKey === 'anomalies' ? `Klima-Anomalie ${rec.zone || 'Global'}: ${rec.tempDelta >= 0 ? '+' : ''}${rec.tempDelta}°C (${String(rec.type || '').replace('ANOMALY_TYPE_', '')}, ${rec.period || '7T'})` :
              listKey === 'observations' ? `Strahlungsmessung ${rec.locationName || ''} (${rec.country || 'Global'}): ${rec.value} ${rec.unit || 'nSv/h'} (Baseline ${rec.baselineValue ?? '—'})` :
              listKey === 'clusters' ? `Thermal-/Brand-Cluster ${rec.countryName || rec.regionLabel || 'Global'}: ${rec.observationCount || '?'} Detektionen (max FRP ${rec.maxFrp ?? '?'} MW)` :
              listKey === 'outbreaks' ? `Health Alert: ${rec.disease || rec.title || 'Outbreak'} — ${rec.country || rec.location || 'Global'}` :
              listKey === 'advisories' ? `Reise-/Sicherheitswarnung ${rec.country || rec.countryCode || ''}: ${rec.title || rec.level || rec.summary || 'Update'}` :
              listKey === 'alerts' ? `Alert ${rec.airport || rec.station || rec.city || ''}: ${rec.reason || rec.title || rec.status || rec.category || 'Disruption'}` :
              listKey === 'chokepoints' ? `Maritime Chokepoint ${rec.name || rec.id}: Status ${rec.status || rec.riskLevel || 'Monitored'}` :
              listKey === 'shortages' ? `Fuel Shortage: ${rec.country || rec.region || ''} — ${rec.title || rec.summary || rec.fuelType || 'Alert'}` :
              listKey === 'policies' ? `Energy Policy (${rec.country || 'EU'}): ${rec.title || rec.measure || rec.description || ''}` :
              listKey === 'forecasts' ? `Intel Forecast: ${rec.title || rec.question || rec.region || ''}` :
              rawTitle
            ).slice(0, 200);
            if (!title || title.length < 16) continue;
            const u = canonicalUrl(rec.url || rec.sourceUrl || rec.link || `https://exit-matrix.net/worldmapp/?wm=${encodeURIComponent(sourceDef.id)}&h=${sha16(title)}`);
            if (!u) continue;
            const rawTs = rec.publishedAt || rec.updatedAt || rec.occurredAt || rec.lastDetectedAt || rec.observedAt || rec.date || rec.timestamp || data.fetchedAt;
            const pubMs = Number(rawTs) > 1e11 ? Math.min(Number(rawTs), nowMs) : (parseDateSafe(rawTs) || nowMs);
            rawItems.push({
              url: u,
              title,
              summary: plain(rec.summary || rec.description || rec.details || rec.notes || `${sourceDef.name} (${rec.zone || rec.country || rec.countryName || rec.regionLabel || 'Global'})`).slice(0, 650),
              sourceName: plain(rec.sourceName || sourceDef.name),
              publishedTs: pubMs,
              publishedAt: new Date(pubMs).toISOString(),
              severity: 2,
              verification: 'OFFICIAL_MEASUREMENT',
            });
          }
        }
      } else if (sourceDef.id === 'brdmap_api_all') {
        const arr = JSON.parse(text);
        for (const ev of Array.isArray(arr) ? arr : []) {
          const u = canonicalUrl(ev.external_url || `https://brdmap.de/?event=${ev.id}`);
          const title = plain(ev.title_de || ev.title);
          if (!u || !title) continue;
          const pubMs = parseDateSafe(ev.occurred_at || ev.ingested_at) || nowMs;
          rawItems.push({
            url: u,
            title,
            summary: plain(ev.summary_de || '').slice(0, 650),
            sourceName: `BRDMap · ${ev.source_display || 'Behörde'}`,
            publishedTs: pubMs,
            publishedAt: new Date(pubMs).toISOString(),
            eventAt: ev.occurred_at || null,
            brdmapUrl: `https://brdmap.de/?event=${ev.id}`,
            brdmapState: String(ev.geo_state || '').toUpperCase() || null,
            brdmapCity: ev.geo_city || null,
            lat: typeof ev.lat === 'number' ? ev.lat : null,
            lon: typeof ev.lon === 'number' ? ev.lon : null,
            severity: Number(ev.severity) || 2,
            verification: 'OFFICIAL_AUTHORITY',
          });
        }
      } else if (sourceDef.id === 'usgs_quakes') {
        const gj = JSON.parse(text);
        for (const f of (gj.features || []).slice(0, 30)) {
          const p = f.properties || {};
          const coords = f.geometry?.coordinates || [];
          const u = canonicalUrl(p.url);
          if (!u || !p.title) continue;
          const pubMs = Number(p.time) || nowMs;
          rawItems.push({
            url: u,
            title: `Erdbeben M${Number(p.mag || 0).toFixed(1)} — ${p.place || p.title}`,
            summary: `Magnitude ${p.mag}, Tiefe ${coords[2] ?? '?'} km · Quelle: USGS Earthquake Hazards Program.${p.tsunami ? ' Tsunami-Hinweis prüfen!' : ''}`,
            sourceName: 'USGS Earthquakes',
            publishedTs: pubMs,
            publishedAt: new Date(pubMs).toISOString(),
            eventAt: new Date(pubMs).toISOString(),
            lat: typeof coords[1] === 'number' ? coords[1] : null,
            lon: typeof coords[0] === 'number' ? coords[0] : null,
            severity: p.mag >= 6.5 ? 5 : (p.mag >= 5.5 ? 4 : 3),
            verification: 'OFFICIAL_MEASUREMENT',
          });
        }
      } else {
        const parsed = xmlParser.parse(text);
        const entries = asArr(
          parsed?.rss?.channel?.item ??
          parsed?.feed?.entry ??
          parsed?.['rdf:RDF']?.item
        );
        for (const x of entries.slice(0, 25)) {
          let link = '';
          if (typeof x.link === 'string') link = x.link;
          else {
            const links = asArr(x.link);
            link = links.find(l => l?.['@_rel'] === 'alternate')?.['@_href'] || links[0]?.['@_href'] || '';
          }
          const descRaw = typeof x.description === 'string' ? x.description : (typeof x.summary === 'string' ? x.summary : plain(x.description ?? x.summary ?? x['content:encoded'] ?? ''));
          let brdmapUrl = null;
          let brdmapState = null;
          if (sourceDef.id.startsWith('brdmap_')) {
            brdmapUrl = canonicalUrl(link);
            const origM = String(descRaw || '').match(/href="(https:\/\/[^"]+)"/);
            if (origM) link = origM[1];
            const stCode = sourceDef.id.split('_')[1]?.toUpperCase();
            if (stCode && stCode.length === 2) brdmapState = stCode;
          }

          const u = canonicalUrl(link);
          let title = plain(x.title);
          if (!u || !title || title.length < 18) continue;
          if (AD_OR_NOISE_RE.test(title) || SPORT_URL_RE.test(u)) continue;

          let srcName = sourceDef.name;
          if (sourceDef.method === 'gnews_rss') {
            const gSrc = plain(x.source);
            const m = GTAIL_RE.exec(title);
            if (m && m[2].trim().toLowerCase() !== 'google news') {
              title = m[1].trim();
              srcName = gSrc || m[2].trim();
            } else if (gSrc) {
              srcName = gSrc;
            }
            if (title.length < 18 || AD_OR_NOISE_RE.test(title)) continue;
          }

          let summary = plain(descRaw).slice(0, 650);
          if (sourceDef.id.startsWith('brdmap_')) {
            summary = summary.split(/Bundesland:/i)[0].trim();
          }
          // Avoid useless Google News summary that just repeats title + publisher
          if (sourceDef.method === 'gnews_rss' && summary.toLowerCase().startsWith(title.toLowerCase().slice(0, 35))) {
            summary = '';
          }

          const pubRaw = plain(x.pubDate ?? x.published ?? x.updated ?? x['dc:date']);
          const parsedPub = parseDateSafe(pubRaw);
          if (!parsedPub && sourceDef.method === 'gnews_rss') continue; // skip undated static directory pages
          const pubMs = parsedPub || (nowMs - 48 * 3600 * 1000);
          const ageDays = (nowMs - pubMs) / 86400000;
          const isRepublished = ageDays > 30 ? 1 : 0;

          const verification =
            sourceDef.type?.includes('official') || sourceDef.type?.includes('police') || sourceDef.type?.includes('cert') || sourceDef.type?.includes('space-agency')
              ? 'OFFICIAL_AUTHORITY'
              : (sourceDef.type === 'preprint-server' || sourceDef.type === 'scientific-journal' ? 'SCIENTIFIC_SOURCE' : 'MEDIA_REPORT');

          rawItems.push({
            url: u,
            title,
            summary,
            sourceName: srcName,
            publishedTs: pubMs,
            publishedAt: new Date(pubMs).toISOString(),
            eventAt: null,
            isRepublished,
            brdmapUrl,
            brdmapState,
            brdmapCity: null,
            lat: Number.isFinite(Number(x['geo:lat'])) ? Number(x['geo:lat']) : null,
            lon: Number.isFinite(Number(x['geo:long'])) ? Number(x['geo:long']) : null,
            severity: sourceDef.type === 'official-warning' || sourceDef.type === 'official-cert' ? 3 : 1,
            verification,
          });
        }
      }

      const latencyMs = Date.now() - started;
      const ok = rawItems.length > 0;
      const rows = rawItems.map(it => {
        const cls = this._classify({ ...it, sourceId: sourceDef.id }, sourceDef);
        return {
          id: sha16(it.url),
          url: it.url,
          title: it.title,
          title_de: sourceDef.lang === 'de' ? it.title : null,
          summary: it.summary || '',
          source_id: sourceDef.id,
          source_name: it.sourceName || sourceDef.name,
          source_type: sourceDef.type || 'media',
          lang: sourceDef.lang || 'de',
          country: sourceDef.country || 'DE',
          regions: JSON.stringify(cls.regions),
          portals: JSON.stringify(cls.portals),
          categories: JSON.stringify(cls.categories),
          published_at: it.publishedAt,
          published_ts: it.publishedTs,
          event_at: it.eventAt || null,
          fetched_at: nowIso,
          updated_at: nowIso,
          is_republished: it.isRepublished ? 1 : 0,
          brdmap_url: it.brdmapUrl || null,
          brdmap_state: it.brdmapState || null,
          brdmap_city: it.brdmapCity || null,
          lat: it.lat ?? null,
          lon: it.lon ?? null,
          severity: it.severity || 1,
          verification: it.verification || 'MEDIA_REPORT',
          cluster_id: null,
          relevance: sourceDef.primarySource ? 1.2 : 1.0,
        };
      });

      this.db.recordSourceHealth({
        id: sourceDef.id,
        name: sourceDef.name,
        ok,
        httpStatus: status,
        itemCount: rows.length,
        latencyMs,
        error: ok ? '' : 'empty feed',
        qualityScore: ok ? (sourceDef.primarySource ? 1.0 : 0.85) : 0.2,
      });

      return { source: sourceDef, ok, items: rows, latencyMs };
    } catch (e) {
      const latencyMs = Date.now() - started;
      this.db.recordSourceHealth({
        id: sourceDef.id,
        name: sourceDef.name,
        ok: false,
        httpStatus: status,
        itemCount: 0,
        latencyMs,
        error: e.message || String(e),
        qualityScore: 0.1,
      });
      return { source: sourceDef, ok: false, items: [], error: e.message, latencyMs };
    }
  }

  _ingestBingsiTagesreport() {
    const p = '/var/www/html/tagesreport-news.json';
    if (!existsSync(p)) return [];
    try {
      const data = JSON.parse(readFileSync(p, 'utf8'));
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();
      const mapPortal = {
        hessen: 'hessen-news', gg: 'gg-news', sardegna: 'sardegna-news',
        italien: 'italia-news', deutschland: 'german-news', europa: 'europe-news',
        welt: 'world-news', wissenschaft: 'science-news', us: 'us-news',
      };
      const rows = [];
      for (const g of data.groups || []) {
        const pSlug = mapPortal[g.key] || 'news';
        for (const it of g.items || []) {
          const u = canonicalUrl(it.url);
          if (!u || !it.title) continue;
          const pubMs = parseDateSafe(it.published) || nowMs;
          rows.push({
            id: sha16(u),
            url: u,
            title: plain(it.title),
            title_de: plain(it.title),
            summary: plain(it.summary).slice(0, 650),
            source_id: 'bingsi_tagesreport',
            source_name: `${it.source || 'Bingsi'} (Redigiert)`,
            source_type: 'editorial',
            lang: g.key === 'sardegna' ? 'it' : 'de',
            country: g.key === 'us' ? 'US' : (g.key === 'sardegna' || g.key === 'italien' ? 'IT' : 'DE'),
            regions: JSON.stringify([g.key]),
            portals: JSON.stringify([pSlug]),
            categories: JSON.stringify([g.key === 'wissenschaft' ? 'science' : 'general']),
            published_at: new Date(pubMs).toISOString(),
            published_ts: pubMs,
            event_at: null,
            fetched_at: nowIso,
            updated_at: nowIso,
            is_republished: 0,
            brdmap_url: null,
            brdmap_state: null,
            brdmap_city: null,
            lat: null,
            lon: null,
            severity: 2,
            verification: 'EDITORIAL_CURATED',
            cluster_id: null,
            relevance: 1.4,
          });
        }
      }
      return rows;
    } catch {
      return [];
    }
  }

  async _buildClusters(recentArticles) {
    // Group newest articles (last 48h, capped at 1,500) by token overlap (Jaccard >= 0.42 or >= 3 shared tokens)
    const cutoff = Date.now() - 48 * 3600 * 1000;
    const pool = recentArticles
      .filter(a => a.published_ts >= cutoff)
      .sort((x, y) => y.published_ts - x.published_ts)
      .slice(0, 1500);
    const buckets = [];
    // Inverted index preserves first-match order even as token sets grow.
    const postings = new Map();
    const indexToken = (token, b) => {
      if (!postings.has(token)) postings.set(token, []);
      postings.get(token).push(b);
    };
    let _clusterIdx = 0;
    for (const a of pool) {
      // Yield to the event loop periodically: this O(n*buckets) loop is synchronous and
      // otherwise blocks /health and portal requests for seconds (504 fix 2026-12-13).
      if ((++_clusterIdx & 255) === 0) await new Promise(ok => setImmediate(ok));
      const tokens = tokenizeForCluster(a.title);
      if (tokens.length < 2) continue;
      const tSet = new Set(tokens);
      let matched = null;
      const hits = new Map();
      for (const t of tSet) for (const b of postings.get(t) || [])
        hits.set(b, (hits.get(b) || 0) + 1);
      for (const [b, inter] of hits) {
        if (inter < 2 || (matched && b.pos > matched.pos)) continue;
        if (Math.abs(a.published_ts - b.lastTs) > 48 * 3600 * 1000) continue;
        const union = tSet.size + b.tokens.size - inter;
        const jaccard = union ? inter / union : 0;
        if (inter >= 3 || (inter >= 2 && jaccard >= 0.42)) {
          matched = b;
        }
      }
      if (matched) {
        matched.items.push(a);
        matched.firstTs = Math.min(matched.firstTs, a.published_ts);
        matched.lastTs = Math.max(matched.lastTs, a.published_ts);
        for (const t of tSet) if (matched.tokens.size < 20 && !matched.tokens.has(t)) {
          matched.tokens.add(t);
          indexToken(t, matched);
        }
      } else {
        buckets.push({
          pos: buckets.length,
          id: 'cl_' + sha16(tokens.slice(0, 5).sort().join('_') + '_' + Math.floor(a.published_ts / (48 * 3600000))),
          tokens: tSet,
          items: [a],
          firstTs: a.published_ts,
          lastTs: a.published_ts,
        });
        for (const t of tSet) indexToken(t, buckets.at(-1));
      }
    }

    const clusterRows = [];
    for (const b of buckets) {
      const lead = b.items.sort((x, y) => (y.summary.length - x.summary.length) || (y.published_ts - x.published_ts))[0];
      const sources = [...new Set(b.items.map(i => i.source_name))];
      const regions = [...new Set(b.items.flatMap(i => JSON.parse(i.regions || '[]')))];
      const portals = [...new Set(b.items.flatMap(i => JSON.parse(i.portals || '[]')))];
      const categories = [...new Set(b.items.flatMap(i => JSON.parse(i.categories || '[]')))];
      const maxSev = Math.max(...b.items.map(i => i.severity || 1));

      for (const i of b.items) i.cluster_id = b.id;

      if (sources.length >= 2 || maxSev >= 2 || b.items.length >= 2) {
        clusterRows.push({
          cluster_id: b.id,
          canonical_title: lead.title,
          summary: lead.summary || '',
          first_seen_ts: b.firstTs,
          last_seen_ts: b.lastTs,
          source_count: sources.length,
          article_count: b.items.length,
          sources_json: JSON.stringify(sources.slice(0, 12)),
          regions_json: JSON.stringify(regions),
          portals_json: JSON.stringify(portals),
          categories_json: JSON.stringify(categories),
          max_severity: maxSev,
          lead_url: lead.url,
        });
      }
    }
    return clusterRows;
  }

  async runCycle({ concurrency = 12, onlyIds = null, forceAll = false, gnewsBatchLimit = 120, mode = 'full' } = {}) {
    if (this.running) return { skipped: true, reason: 'already_running' };
    this.running = true;
    const t0 = Date.now();
    try {
      const now = Date.now();
      let pool = onlyIds ? this.sources.filter(s => onlyIds.includes(s.id)) : this.sources;

      // Split into fast primary/WorldMonitor/API sources vs rate-sensitive gnews_rss sources
      const isDue = (s) => {
        if (forceAll || onlyIds) return true;
        const last = this.lastCheckedAt.get(s.id) || 0;
        const refreshMs = Math.max(10, Number(s.refreshMinutes) || 20) * 60 * 1000;
        return (now - last) >= (refreshMs * 0.85);
      };

      const directDue = mode === 'gnews_only'
        ? []
        : pool.filter(s => s.method !== 'gnews_rss' && isDue(s));

      // Rotating batch for gnews_rss (prioritize never-checked & Politik/City feeds first, avoid Google 429!)
      const allGnews = pool.filter(s => s.method === 'gnews_rss');
      const gnewsDueAll = allGnews.filter(isDue);
      let gnewsBatch = [];
      if (gnewsDueAll.length && gnewsBatchLimit > 0) {
        // Never-checked first (with politik feeds prioritised), then round-robin
        const neverChecked = gnewsDueAll.filter(s => !this.lastCheckedAt.has(s.id));
        if (neverChecked.length) {
          neverChecked.sort((a, b) => {
            const ap = (a.categories || []).includes('politics') ? 0 : 1;
            const bp = (b.categories || []).includes('politics') ? 0 : 1;
            return ap - bp;
          });
          gnewsBatch = neverChecked.slice(0, gnewsBatchLimit);
        } else {
          const ordered = [];
          for (let i = 0; i < gnewsDueAll.length; i++) {
            ordered.push(gnewsDueAll[(this.gnewsCursor + i) % gnewsDueAll.length]);
          }
          gnewsBatch = ordered.slice(0, gnewsBatchLimit);
          this.gnewsCursor = (this.gnewsCursor + gnewsBatch.length) % Math.max(1, allGnews.length);
        }
      }

      // The HTTP server is outside the batch slice. Pace only background fetches.
      let level = 0, sampled = 0;
      const pace = async () => {
        if (Date.now() - sampled > 15000) {
          sampled = Date.now();
          try {
            const state = JSON.parse(readFileSync('/run/exit-budget/state.json','utf8'));
            level = sampled - state.at < 120000 ? state.level : 0;
          } catch { level = 0; }
        }
        if (level > 0) await new Promise(ok => setTimeout(ok, [0,50,125,300,550][level]));
      };
      const allRows = [];
      let okCount = 0;
      let failCount = 0;

      // 1. Bounded parallel pool for direct primary RSS/Atom + WorldMonitor APIs + BRDMap
      let idx = 0;
      const directWorkers = Array.from({ length: Math.min(concurrency, directDue.length) }, async () => {
        while (idx < directDue.length) {
          const s = directDue[idx++];
          this.lastCheckedAt.set(s.id, Date.now());
          await pace();
          const res = await this._fetchSource(s);
          if (res.ok) {
            okCount++;
            allRows.push(...res.items);
          } else {
            failCount++;
          }
        }
      });

      // 2. Polite low-concurrency paced pool for gnews_rss regional feeds (3 workers, 150ms spacing)
      let gIdx = 0;
      const gnewsWorkers = Array.from({ length: Math.min(3, gnewsBatch.length) }, async () => {
        while (gIdx < gnewsBatch.length) {
          const s = gnewsBatch[gIdx++];
          this.lastCheckedAt.set(s.id, Date.now());
          await pace();
          const res = await this._fetchSource(s);
          if (res.ok) {
            okCount++;
            allRows.push(...res.items);
          } else {
            failCount++;
          }
          await new Promise(ok => setTimeout(ok, 450));
        }
      });

      await Promise.all([...directWorkers, ...gnewsWorkers]);

      // Merge Bingsi curated tagesreport items
      if (mode !== 'gnews_only') {
        const bingsiRows = this._ingestBingsiTagesreport();
        allRows.push(...bingsiRows);
      }

      // Deduplicate by URL within batch
      const byUrl = new Map();
      for (const r of allRows) {
        const prev = byUrl.get(r.url);
        if (!prev) {
          byUrl.set(r.url, r);
        } else {
          const mergedPortals = [...new Set([...JSON.parse(prev.portals), ...JSON.parse(r.portals)])];
          const mergedRegions = [...new Set([...JSON.parse(prev.regions), ...JSON.parse(r.regions)])];
          const mergedCats = [...new Set([...JSON.parse(prev.categories), ...JSON.parse(r.categories)])];
          prev.portals = JSON.stringify(mergedPortals);
          prev.regions = JSON.stringify(mergedRegions);
          prev.categories = JSON.stringify(mergedCats);
          if (r.summary.length > prev.summary.length) prev.summary = r.summary;
          if (r.brdmap_url && !prev.brdmap_url) prev.brdmap_url = r.brdmap_url;
        }
      }
      const uniqueRows = [...byUrl.values()];
      const clusterRows = await this._buildClusters(uniqueRows);

      let stored = 0;
      for (let i = 0; i < uniqueRows.length; i += 300) {
        stored += this.db.upsertArticlesBatch(uniqueRows.slice(i, i + 300));
        await new Promise(ok => setImmediate(ok));
      }
      const storedClusters = this.db.upsertClustersBatch(clusterRows);
      this.db.db?.prepare("INSERT OR REPLACE INTO system_meta(key,value,updated_at) VALUES('ingest_schedule_v1',?,?)")
        .run(JSON.stringify({cursor:this.gnewsCursor,times:[...this.lastCheckedAt]}),new Date().toISOString());
      this.db.walCheckpoint();

      this.lastRunAt = new Date().toISOString();
      this.lastSummary = {
        finishedAt: this.lastRunAt,
        durationMs: Date.now() - t0,
        mode,
        sourcesRegistered: this.sources.length,
        sourcesAttempted: directDue.length + gnewsBatch.length,
        directAttempted: directDue.length,
        gnewsAttempted: gnewsBatch.length,
        sourcesOk: okCount,
        sourcesFailed: failCount,
        articlesStored: stored,
        clustersStored: storedClusters,
      };
      return this.lastSummary;
    } finally {
      this.running = false;
    }
  }
}
