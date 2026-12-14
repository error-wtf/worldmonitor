import http from 'node:http';
import { readFileSync } from 'node:fs';
import {
  OMNI_TOOLS,
  OMNI_RESOURCES,
  OMNI_RESOURCE_TEMPLATES,
  OMNI_PROMPTS,
  getFederatedTools,
  isFederatedToolName,
  runOmniTool,
  readOmniResource,
  buildOmniPrompt,
} from './mcp-omni-federation.mjs';

const allowedTools = new Set(JSON.parse(readFileSync(new URL('./mcp-read-tools.json', import.meta.url))));
const allowedMethods = new Set([
  'initialize', 'notifications/initialized', 'ping',
  'tools/list', 'tools/call', 'logging/setLevel',
  'prompts/list', 'prompts/get',
  'resources/list', 'resources/templates/list', 'resources/read',
]);
const allowedUiResources = new Set([
  'country-risk', 'world-brief', 'country-brief', 'market-radar',
  'chokepoint-monitor', 'news-intelligence', 'conflict-events',
  'natural-disasters', 'prediction-markets', 'forecasts',
].map(name => 'ui://worldmonitor/' + name + '.html'));

const LEGACY_GROUPS = ['world', 'de', 'it', 'sardegna', 'hessen', 'local', 'brdmap', 'science', 'eu', 'trade', 'protests', 'conflicts', 'crypto'];
const EXTENDED_GROUPS = [
  ...LEGACY_GROUPS,
  'berlin', 'hamburg', 'stralsund', 'mv', 'vorpommern_ruegen', 'ruegen', 'greifswald', 'rostock', 'ostsee',
  'basel', 'torino', 'piemonte', 'switzerland', 'france', 'us', 'technology', 'space',
  'disasters', 'crime', 'cybersecurity', 'climate', 'human_rights', 'health',
  'transport', 'energy', 'culture', 'politics', 'economy', 'strikes', 'demonstrations', 'maritime', 'geopolitics', 'security',
];

const INTEL_BASE = 'http://127.0.0.1:46140';
const EXIT_API_BASE = 'http://127.0.0.1:46124';
const SOCIAL_BASE = 'http://127.0.0.1:46142';
const RAIL_BASE = 'http://127.0.0.1:46132';
const OSM_BASE = 'http://127.0.0.1:46133';

const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };

async function redisGetJson(key, timeoutMs = 10000) {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const tok = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !tok) throw Error('Redis not configured');
  const r = await fetch(url + '/get/' + encodeURIComponent(key), {
    headers: { Authorization: 'Bearer ' + tok },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw Error('Redis HTTP ' + r.status);
  const d = await r.json();
  if (d.result == null) return null;
  if (typeof d.result === 'string') {
    try { return JSON.parse(d.result); } catch { return d.result; }
  }
  return d.result;
}

async function localJson(url, timeoutMs = 20000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw Error(`Upstream HTTP ${r.status}`);
  return r.json();
}

const customTools = [
  { name: 'get_exit_crypto_eur', description: 'Current XRP, Ethereum and Bitcoin prices in EUR, 24h EUR changes and provenance.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'get_exit_country_assessment', description: 'Country democratic-rights WGI assessment, verified warning events and optional AI prioritization. ISO2 required.', inputSchema: { type: 'object', properties: { country: { type: 'string', pattern: '^[A-Z]{2}$' }, lang: { type: 'string', enum: ['de', 'it', 'en'] }, include_ai: { type: 'boolean' } }, required: ['country'], additionalProperties: false } },
  { name: 'get_exit_news', description: 'Source-linked news for any EXIT-MATRIX group (world, de, it, sardegna, hessen, local, brdmap, science, eu, trade, protests, conflicts, crypto, stralsund, mv, ostsee, basel, torino, us, disasters, cybersecurity, climate, space, etc.).', inputSchema: { type: 'object', properties: { group: { type: 'string', enum: EXTENDED_GROUPS } }, required: ['group'], additionalProperties: false } },
  { name: 'get_astro_reference', description: 'Astronomical reference (SPICE-grade): UTC/TAI/TT/TDB epoch, JPL DE421 state vectors Sun/Earth/Moon, twilight bands, moon phase.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
].map(t => ({ ...t, annotations: READ_ANNOTATIONS }));

const articleExtractor = async (url) => {
  if (!/^https:\/\//.test(url) || /\.(mp3|mp4|m3u8|webm|ogg|wav|flac|avi|mkv|mov)(\?|$)/i.test(url)) {
    throw Error('URL rejected (audio/video or non-http)');
  }
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0', Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(20000),
    redirect: 'follow',
  });
  if (!r.ok) throw Error('Fetch failed: HTTP ' + r.status);
  const ct = (r.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('html') && !ct.includes('text/plain') && !ct.includes('xml')) throw Error('Content-Type not text: ' + ct);
  let html = await r.text();
  const titleM = html.match(/<title[^>]*>([^<]{1,300})<\/title>/i);
  html = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(noscript|svg|iframe|form|nav|footer|header|aside)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const main = html.match(/<(article|main)[^>]*>[\s\S]*?<\/(article|main)>/i);
  const body = main ? main[0] : html;
  let text = body
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&[a-z]+;/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
  if (text.length > 60000) text = text.slice(0, 60000) + '\n\n[TRUNCATED]';
  return { url, title: titleM ? titleM[1].trim() : null, length: text.length, text };
};

const allNews = async () => {
  const results = {};
  for (const g of LEGACY_GROUPS) {
    try {
      const r = await fetch(EXIT_API_BASE + '/news/' + g, { signal: AbortSignal.timeout(45000) });
      if (r.ok) { const d = await r.json(); results[g] = { updatedAt: d.updatedAt, count: (d.items || []).length, items: (d.items || []).slice(0, 20) }; }
      else results[g] = { error: 'HTTP ' + r.status };
    } catch (e) { results[g] = { error: String(e.message || e).slice(0, 120) }; }
  }
  return results;
};

const mkText = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
const mkErr = (msg) => ({ isError: true, content: [{ type: 'text', text: msg }] });

async function intelGet(path, timeoutMs = 25000) {
  const r = await fetch(INTEL_BASE + path, { signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw Error(`News-Intel HTTP ${r.status}`);
  return r.json();
}

function projectArticles(items, detail = 'standard') {
  if (detail === 'compact') {
    return items.map(i => ({ title: i.title, source: i.source, publishedAt: i.publishedAt, url: i.url, categories: i.categories?.slice(0, 3), brdmapUrl: i.brdmapUrl || undefined }));
  }
  if (detail === 'full') return items;
  return items.map(i => ({
    title: i.title, summary: (i.summary || '').slice(0, 320), source: i.source, lang: i.lang,
    publishedAt: i.publishedAt, url: i.url, brdmapUrl: i.brdmapUrl || undefined,
    categories: i.categories, regions: i.regions, verification: i.verification, clusterId: i.clusterId || undefined,
  }));
}

// Existing EXIT News-Intel tools + 12 NEW MAX v3.0.0 tools covering every self-hosted live feed
const customToolsExtra = [
  { name: 'get_exit_article', description: 'Extract full readable plain text of a news article web page (HTML only).', inputSchema: { type: 'object', properties: { url: { type: 'string', format: 'uri' } }, required: ['url'], additionalProperties: false } },
  { name: 'get_exit_all_news', description: 'All core EXIT news groups at once. Prefer search_exit_news or get_exit_portal_feed for targeted queries.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'list_exit_sources', description: 'EXIT Worldmap & News Intelligence inventory: all feed groups, 74 portals, 2482+ sources, live services, MCP resources, prompts and full tool catalog size.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  {
    name: 'search_exit_news',
    description: 'Unified full-text & filtered news search across all 2482+ EXIT-MATRIX sources (incl. progressive/left, investigative, regional & global press), 74 portals, cities, counties, countries, topics and archive. Use detail_level="compact" to save context.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Full-text search query (FTS5)' },
        portal: { type: 'string', description: 'Portal slug e.g. stralsund-news, gg-news, torino-news, basel-news, proteste, katastrophen, politik, quellen' },
        region: { type: 'string', description: 'Region tag e.g. stralsund, mv, ostsee, hessen, gg, sardegna, torino, basel, berlin' },
        category: { type: 'string', description: 'Topic e.g. maritime, police, disasters, politics, science, cybersecurity, protests, climate, transport, strikes, human_rights' },
        source: { type: 'string', description: 'Source ID from registry (use search_exit_registry to discover IDs e.g. pol_bundestag_gn, max_rainews_politica, max_mainspitze_gn, maj_cnn_world, left_jacobin_de)' },
        lang: { type: 'string', enum: ['de', 'en', 'it', 'fr', 'es', 'pt', 'nl', 'sv', 'no', 'da', 'ja'] },
        country: { type: 'string', description: 'ISO2 e.g. DE, IT, CH, FR, ES, UK, US, EU' },
        verification: { type: 'string', enum: ['OFFICIAL_AUTHORITY', 'OFFICIAL_MEASUREMENT', 'SCIENTIFIC_SOURCE', 'EDITORIAL_CURATED', 'MEDIA_REPORT'] },
        hours: { type: 'integer', minimum: 0, maximum: 2160, description: 'Lookback hours (0 = full archive, default 72)' },
        limit: { type: 'integer', minimum: 1, maximum: 80, description: 'Max results (default 20)' },
        offset: { type: 'integer', minimum: 0 },
        detail_level: { type: 'string', enum: ['compact', 'standard', 'full'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_portal_feed',
    description: 'Retrieve a complete regional or thematic EXIT-MATRIX portal (74 portals incl. stralsund-news, mv, ostsee, torino, basel, gg-news, proteste, katastrophen, quellen) with optional weather, BRDMap and situation report.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string', description: 'Portal slug or alias (e.g. stralsund-news, science-news, proteste, quellen)' },
        category: { type: 'string' },
        hours: { type: 'integer', minimum: 1, maximum: 720 },
        limit: { type: 'integer', minimum: 1, maximum: 60 },
        include_weather: { type: 'boolean' },
        include_brdmap: { type: 'boolean' },
        include_report: { type: 'boolean' },
        detail_level: { type: 'string', enum: ['compact', 'standard', 'full'] },
      },
      required: ['portal'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_event_dossiers',
    description: 'Retrieve multi-source event dossiers (clustered stories with corroboration counts) or inspect all original articles for one cluster_id.',
    inputSchema: {
      type: 'object',
      properties: {
        cluster_id: { type: 'string', description: 'Optional cluster ID to retrieve all corroborating source articles' },
        portal: { type: 'string' },
        region: { type: 'string' },
        category: { type: 'string' },
        hours: { type: 'integer', minimum: 1, maximum: 720 },
        limit: { type: 'integer', minimum: 1, maximum: 40 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_weather_intel',
    description: 'Comprehensive weather, 72h/14d forecast, official DWD warnings, PEGELONLINE water levels (Ostsee/Rhein/Main/Elbe), marine waves/water temp and EU-AQI for any portal slug or lat/lon.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string', description: 'Portal slug e.g. stralsund-news, ostsee-news, gg-news, hamburg-news, sardegna-news, basel-news, torino-news' },
        lat: { type: 'number' },
        lon: { type: 'number' },
        place: { type: 'string' },
        coastal: { type: 'boolean' },
        dwd_region: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_brdmap_intel',
    description: 'Live BRDMap & German police/fire/civil-protection events filtered by portal, state (MV, HE, HH, BE, NI, BW, ...), or keywords.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string', description: 'Portal slug e.g. stralsund-news, gg-news, marburg-news, hamburg-news' },
        state: { type: 'string', description: '2-letter German Bundesland code e.g. MV, HE, HH, BE, NI, BW' },
        keywords: { type: 'string', description: 'Comma-separated city/county keywords' },
        hours: { type: 'integer', minimum: 1, maximum: 336 },
        limit: { type: 'integer', minimum: 1, maximum: 60 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_situation_report',
    description: 'Structured 15-point Intelligence Situation Report (Lagebericht) separating official facts, warnings, corroborated dossiers, deltas and uncertainty for any EXIT-MATRIX portal.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string', description: 'Portal slug e.g. news, stralsund-news, ostsee-news, german-news, world-news, gg-news, basel-news, torino-news, katastrophen, cybersecurity' },
      },
      required: ['portal'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_briefing',
    description: 'Retrieve a complete multi-section regional briefing (incl. Stralsund-Briefing with German/World/Europe/Science/US + local/maritime/weather/BRDMap) in json, markdown, or whatsapp format.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string', description: 'Portal slug e.g. stralsund-news, gg-news, basel-news, torino-news, sardegna-news' },
        format: { type: 'string', enum: ['json', 'markdown', 'whatsapp'] },
      },
      required: ['portal'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_registry_health',
    description: 'Central Source Registry health & quality audit report: active/failed sources across all 2482+ sources, error rate, 74-portal coverage and SQLite archive stats.',
    inputSchema: {
      type: 'object',
      properties: {
        include_all_sources: { type: 'boolean', description: 'Set true to include full source list (larger output)' },
      },
      additionalProperties: false,
    },
  },
  // === MAX v3.0.0: 12 NEW LIVE SELF-HOSTED INTELLIGENCE TOOLS ===
  {
    name: 'get_exit_country_intel_brief',
    description: 'Enriched multi-source Country Intelligence Brief (2D/3D Map Lagebild): combines EXIT-News, BRDMap/unrest, weather, OC/CII risk, governance & live signals for any ISO2 country.',
    inputSchema: {
      type: 'object',
      properties: {
        country_code: { type: 'string', pattern: '^[A-Z]{2}$', description: 'ISO-3166-1 alpha-2 country code (e.g. DE, UA, US, FR, IT, IL, IR, CN)' },
        lang: { type: 'string', enum: ['de', 'en', 'it'], description: 'Briefing language (default de)' },
        context: { type: 'string', description: 'Optional focus context (e.g. protests, energy, maritime)' },
      },
      required: ['country_code'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_telegram_osint',
    description: 'Live Telegram OSINT early-signal feed from curated open-source intelligence & conflict/crisis channels.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional case-insensitive keyword filter' },
        channel: { type: 'string', description: 'Optional channel name filter' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max items (default 25)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_x_breaking_feed',
    description: 'Live X/Twitter OSINT & breaking-news early-signal feed with optional keyword or account filter.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional case-insensitive keyword filter' },
        account: { type: 'string', description: 'Optional handle/account filter' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max items (default 25)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_internet_disruptions',
    description: 'Live global internet disruptions, BGP/Ping/Darknet IODA outages and country connectivity anomalies from the self-hosted keyless telemetry seeder.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional country name or ISO2 filter' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max outage records (default 40)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_airport_ops_metar',
    description: 'Live global airport operational status across 112 international hubs (NOAA METAR weather delays), FAA US airport delays and NOTAM airspace closures.',
    inputSchema: {
      type: 'object',
      properties: {
        airport: { type: 'string', description: 'Optional IATA/ICAO code or city filter (e.g. FRA, EDDF, BER, JFK, LHR)' },
        delayed_only: { type: 'boolean', description: 'Return only airports with active delays/weather advisories' },
        include_notams: { type: 'boolean', description: 'Include active NOTAM airspace closures (default true)' },
        limit: { type: 'integer', minimum: 1, maximum: 150 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_trade_tariffs_wits',
    description: 'World Bank WITS/TRAINS tariffs, tariff-gap trade barriers, trade restrictions, customs revenue and UN Comtrade bilateral HS4 trade flows.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['overview', 'tariffs', 'barriers', 'restrictions', 'flows', 'customs', 'bilateral'], description: 'Dataset slice (default overview)' },
        country_iso2: { type: 'string', pattern: '^[A-Z]{2}$', description: 'Required for mode="bilateral" (e.g. DE, US, CN, FR, IT)' },
        country_numeric: { type: 'string', pattern: '^[0-9]{3}$', description: 'Optional UN M49 3-digit code for country tariffs (e.g. 276=DE, 840=US, 356=IN)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_osm_pois',
    description: 'Query self-hosted OpenStreetMap critical infrastructure POIs (hospitals, power plants, nuclear, military bases, airports, ports, pipelines, dams, protests, universities, borders) or geocode a place.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Place name to search/geocode (e.g. Stralsund, Frankfurt, Basel)' },
        bbox: { type: 'string', description: 'Bounding box "south,west,north,east" for POI lookup (e.g. "52.3,13.1,52.7,13.7")' },
        categories: { type: 'string', description: 'Comma-separated categories e.g. hospitals,power,nuclear,military,airports,ports,pipelines,protests' },
        limit: { type: 'integer', minimum: 1, maximum: 200 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_rail_delays_eu',
    description: 'Real-time Swiss/European cross-border rail delays & cancellations (CH/DE/IT/AT live feed).',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional country code filter e.g. CH, DE, IT' },
        min_delay_min: { type: 'integer', minimum: 0, maximum: 600, description: 'Minimum delay in minutes' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max delayed trips per country (default 25)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_wsb_trending',
    description: 'Live retail market & crypto trending ticker velocity feed (WallStreetBets + CoinGecko trending).',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_happy_progress',
    description: 'World Bank long-term human progress indicators (life expectancy, literacy, child mortality, clean water), global renewable energy share and positive science/conservation highlights.',
    inputSchema: {
      type: 'object',
      properties: {
        section: { type: 'string', enum: ['all', 'progress', 'renewables', 'highlights'], description: 'Which slice to return (default all)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_unrest_live',
    description: 'Live global protests, strikes, riots and civil unrest events aggregated from GDELT & regional feeds.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional country name filter' },
        query: { type: 'string', description: 'Optional keyword filter' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max events (default 30)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_world_snapshot',
    description: 'Executive one-call Global Situation Snapshot combining EXIT-News top corroborated dossiers, source health, live internet disruptions, aviation METAR/FAA delays, Telegram/X OSINT alerts, civil unrest hotspots and EUR crypto.',
    inputSchema: {
      type: 'object',
      properties: {
        focus: { type: 'string', enum: ['global', 'europe', 'dach'], description: 'Geographic emphasis (default global)' },
        include_osint: { type: 'boolean', description: 'Include top Telegram & X early signals (default true)' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_exit_politics_digest',
    description: 'Curated real-time politics & geopolitics digest across Bundestag, Bundesrat, BVerfG, European Parliament, SWP, DGAP, ECFR, Bruegel, Chatham House, CFR, SIPRI, ICG, major broadcasters (DLF, Tagesschau, ZDFheute, RaiNews, CNN, BBC, Corriere, FR, Main-Spitze) and progressive/labor press.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['all', 'de', 'eu', 'us', 'global', 'left'], description: 'Geographic or editorial scope (default all)' },
        hours: { type: 'integer', minimum: 1, maximum: 336, description: 'Lookback hours (default 48)' },
        limit: { type: 'integer', minimum: 1, maximum: 60, description: 'Max items (default 25)' },
        detail_level: { type: 'string', enum: ['compact', 'standard', 'full'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_exit_registry',
    description: 'Search & inspect the complete 2482+ EXIT-MATRIX source registry by keyword, country, language, portal, or health status to discover exact source IDs for targeted queries.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Keyword match on source name, ID or URL (e.g. rainews, corriere, main-spitze, deutschlandfunk, bundestag, cnn, jacobin)' },
        country: { type: 'string', description: 'ISO2 country filter e.g. DE, IT, CH, AT, FR, ES, GB, US, EU' },
        lang: { type: 'string', description: 'Language code e.g. de, en, it, fr, es' },
        status: { type: 'string', enum: ['all', 'ok', 'failed'], description: 'Health status filter (default all)' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max sources returned (default 30)' },
      },
      additionalProperties: false,
    },
  },
].map(t => ({ ...t, annotations: READ_ANNOTATIONS }));

async function buildWorldSnapshot(focus = 'global', includeOsint = true) {
  const portal = focus === 'europe' ? 'europe-news' : focus === 'dach' ? 'german-news' : 'news';
  const [health, dossiers, outages, anomalies, intlAv, faaAv, unrest, crypto, tg, xf] = await Promise.all([
    intelGet('/api/news-intel/health', 12000).catch(() => null),
    intelGet(`/api/news-intel/clusters?portal=${portal}&hours=48&limit=10`, 12000).catch(() => null),
    redisGetJson('infra:outages:v1', 8000).catch(() => null),
    redisGetJson('cf:radar:traffic-anomalies:v1', 8000).catch(() => null),
    redisGetJson('aviation:delays:intl:v3', 8000).catch(() => null),
    redisGetJson('aviation:delays:faa:v1', 8000).catch(() => null),
    localJson(SOCIAL_BASE + '/unrest-events', 10000).catch(() => null),
    localJson(EXIT_API_BASE + '/crypto', 10000).catch(() => null),
    includeOsint ? localJson(SOCIAL_BASE + '/telegram-feed', 10000).catch(() => null) : Promise.resolve(null),
    includeOsint ? localJson(SOCIAL_BASE + '/x-feed', 10000).catch(() => null) : Promise.resolve(null),
  ]);

  const rawOutages = outages?.data?.outages ?? outages?.outages ?? (Array.isArray(outages) ? outages : []);
  const rawAnom = anomalies?.data?.anomalies ?? anomalies?.anomalies ?? [];
  const outageList = rawOutages.length ? rawOutages : rawAnom;
  const intlList = intlAv?.data?.alerts ?? intlAv?.alerts ?? intlAv?.data?.delays ?? intlAv?.delays ?? (Array.isArray(intlAv) ? intlAv : []);
  const faaList = faaAv?.data?.alerts ?? faaAv?.alerts ?? faaAv?.data?.delays ?? faaAv?.delays ?? (Array.isArray(faaAv) ? faaAv : []);
  const unrestList = Array.isArray(unrest?.events) ? unrest.events : [];

  return {
    generatedAt: new Date().toISOString(),
    focus,
    newsIntel: health ? {
      portals: health.portals || 74,
      sourcesTotal: health.sourcesRegistered || health.sourcesTotal || health.totalSources,
      sourcesOk: health.stats?.sourcesOk ?? health.sourcesOk ?? health.okSources,
      articlesArchived: health.stats?.totalArticles ?? health.articlesTotal ?? health.totalArticles,
      articles24h: health.stats?.last24h ?? undefined,
      multiSourceClusters: health.stats?.multiSourceClusters ?? undefined,
    } : null,
    topDossiers: (dossiers?.clusters || dossiers || []).slice(0, 8).map(c => ({
      id: c.id,
      title: c.title || c.headline,
      sourcesCount: c.sourceCount || c.articleCount,
      updatedAt: c.latestAt || c.updatedAt,
    })),
    internetDisruptions: {
      total: outageList.length,
      top: outageList.slice(0, 8),
    },
    aviationOps: {
      intlAlertsCount: intlList.length,
      faaAlertsCount: faaList.length,
      topDelayed: [...faaList, ...intlList].slice(0, 10),
    },
    civilUnrest: {
      total: unrestList.length,
      top: unrestList.slice(0, 8).map(e => ({ title: e.title, country: e.country, type: e.eventType, time: e.occurredAt || e.time })),
    },
    osintEarlySignals: includeOsint ? {
      telegramCount: tg?.count || (tg?.items || []).length,
      telegramLatest: (tg?.items || []).slice(0, 6).map(i => ({ channel: i.channel, text: (i.text || i.title || '').slice(0, 220), time: i.timestamp || i.publishedAt })),
      xCount: xf?.count || (xf?.items || []).length,
      xLatest: (xf?.items || []).slice(0, 6).map(i => ({ author: i.author || i.channel, text: (i.text || i.title || '').slice(0, 220), time: i.timestamp || i.publishedAt })),
    } : undefined,
    cryptoEur: crypto || null,
  };
}

const runExtra = async (name, args = {}) => {
  if (name === 'get_exit_article') {
    if (!args.url || typeof args.url !== 'string') throw Error('url required');
    return mkText(await articleExtractor(args.url));
  }
  if (name === 'get_exit_all_news') {
    if (Object.keys(args).length) throw Error('No arguments accepted');
    return mkText(await allNews());
  }
  if (name === 'list_exit_sources') {
    if (Object.keys(args).length) throw Error('No arguments accepted');
    const allowed = JSON.parse(readFileSync(new URL('./mcp-read-tools.json', import.meta.url)));
    const health = await intelGet('/api/news-intel/health').catch(() => null);
    return mkText({
      version: '3.1.0',
      routes: {
        news: EXTENDED_GROUPS.map(g => '/news/' + g),
        other: ['/news/health', '/crypto', '/barometer', '/weather', '/brief', '/country-analysis', '/health'],
        intelApi: '/api/news-intel/*',
        liveBridges: ['/api/telegram-feed', '/api/x-feed', '/api/intelligence/v1/get-country-intel-brief', '/worldmapp/osm/*', '/worldmapp/ch-rail', '/worldmapp/wsb'],
      },
      newsIntel: health,
      mcpAllowedTools: allowed.length + customTools.length + customToolsExtra.length,
      mcpResources: EXIT_RESOURCES.length + allowedUiResources.size,
      mcpResourceTemplates: EXIT_RESOURCE_TEMPLATES.length,
      mcpPrompts: EXIT_PROMPTS.length,
      generatedAt: new Date().toISOString(),
    });
  }
  if (name === 'search_exit_news') {
    const sp = new URLSearchParams();
    for (const k of ['q', 'portal', 'region', 'category', 'source', 'lang', 'country', 'verification']) {
      if (args[k]) sp.set(k, String(args[k]));
    }
    sp.set('hours', String(args.hours ?? 72));
    sp.set('limit', String(Math.min(80, args.limit ?? 20)));
    if (args.offset) sp.set('offset', String(args.offset));
    const d = await intelGet('/api/news-intel/search?' + sp);
    return mkText({ updatedAt: d.updatedAt, total: d.total, limit: d.limit, offset: d.offset, items: projectArticles(d.items || [], args.detail_level || 'standard') });
  }
  if (name === 'get_exit_portal_feed') {
    const sp = new URLSearchParams();
    if (args.category) sp.set('category', args.category);
    sp.set('hours', String(args.hours ?? 72));
    sp.set('limit', String(Math.min(60, args.limit ?? 20)));
    sp.set('include_weather', args.include_weather ? '1' : '0');
    sp.set('include_brdmap', args.include_brdmap === false ? '0' : '1');
    sp.set('include_report', args.include_report ? '1' : '0');
    const d = await intelGet('/api/news-intel/portal/' + encodeURIComponent(args.portal) + '?' + sp);
    return mkText({
      portal: { slug: d.portal.slug, title: d.portal.title, url: 'https://exit-matrix.net/' + d.portal.slug, worldmapUrl: d.portal.worldmapUrl, brdmapUrl: d.portal.brdmap?.url },
      totalArticles: d.articles?.total || 0,
      items: projectArticles(d.articles?.items || [], args.detail_level || 'standard'),
      clusters: (d.clusters || []).slice(0, 8),
      brdmap: (d.brdmap || []).slice(0, 10),
      weather: d.weather ? { place: d.weather.place, current: d.weather.current, marine: d.weather.marine, pegel: d.weather.pegel, dwdWarnings: d.weather.dwdWarnings, daily7: (d.weather.daily || []).slice(0, 7) } : undefined,
      situationReport: d.situationReport || undefined,
    });
  }
  if (name === 'get_exit_event_dossiers') {
    if (args.cluster_id) {
      return mkText(await intelGet('/api/news-intel/cluster/' + encodeURIComponent(args.cluster_id)));
    }
    const sp = new URLSearchParams();
    for (const k of ['portal', 'region', 'category']) if (args[k]) sp.set(k, String(args[k]));
    sp.set('hours', String(args.hours ?? 72));
    sp.set('limit', String(Math.min(40, args.limit ?? 15)));
    return mkText(await intelGet('/api/news-intel/clusters?' + sp));
  }
  if (name === 'get_exit_weather_intel') {
    const sp = new URLSearchParams();
    if (args.lat != null) sp.set('lat', String(args.lat));
    if (args.lon != null) sp.set('lon', String(args.lon));
    if (args.place) sp.set('place', args.place);
    if (args.coastal) sp.set('coastal', '1');
    if (args.dwd_region) sp.set('dwd_region', args.dwd_region);
    const slugPath = args.portal ? '/' + encodeURIComponent(args.portal) : '';
    const d = await intelGet('/api/news-intel/weather' + slugPath + (sp.toString() ? '?' + sp : ''));
    return mkText({
      place: d.place, coords: d.coords, coastal: d.coastal, updatedAt: d.updatedAt, provenance: d.provenance,
      current: d.current, airQuality: d.airQuality, marine: d.marine, dwdWarnings: d.dwdWarnings, pegel: d.pegel,
      hourly24: (d.hourly || []).slice(0, 24), daily: d.daily, externalLinks: d.externalLinks,
    });
  }
  if (name === 'get_exit_brdmap_intel') {
    const sp = new URLSearchParams();
    for (const k of ['portal', 'state', 'keywords']) if (args[k]) sp.set(k, String(args[k]));
    sp.set('hours', String(args.hours ?? 72));
    sp.set('limit', String(Math.min(60, args.limit ?? 25)));
    return mkText(await intelGet('/api/news-intel/brdmap?' + sp));
  }
  if (name === 'get_exit_situation_report') {
    return mkText(await intelGet('/api/news-intel/report/' + encodeURIComponent(args.portal)));
  }
  if (name === 'get_exit_briefing') {
    const fmt = args.format || 'markdown';
    const r = await fetch(INTEL_BASE + '/api/news-intel/briefing/' + encodeURIComponent(args.portal) + '?format=' + encodeURIComponent(fmt), { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw Error('Briefing HTTP ' + r.status);
    if (fmt === 'json') return mkText(await r.json());
    return { content: [{ type: 'text', text: await r.text() }] };
  }
  if (name === 'get_exit_registry_health') {
    const q = await intelGet('/api/news-intel/health');
    if (args.include_all_sources) {
      const s = await intelGet('/api/news-intel/sources');
      return mkText({ quality: q, sources: s.sources });
    }
    return mkText(q);
  }
  // === MAX v3.0.0 HANDLERS ===
  if (name === 'get_exit_country_intel_brief') {
    const cc = String(args.country_code || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) throw Error('Valid ISO2 country_code required');
    const sp = new URLSearchParams({ country_code: cc, lang: args.lang || 'de' });
    if (args.context) sp.set('context', String(args.context));
    return mkText(await intelGet('/api/intelligence/v1/get-country-intel-brief?' + sp, 35000));
  }
  if (name === 'get_exit_telegram_osint') {
    const d = await localJson(SOCIAL_BASE + '/telegram-feed', 15000);
    let items = Array.isArray(d.items) ? d.items : [];
    if (args.channel) {
      const ch = String(args.channel).toLowerCase();
      items = items.filter(i => String(i.channel || '').toLowerCase().includes(ch));
    }
    if (args.query) {
      const q = String(args.query).toLowerCase();
      items = items.filter(i => (String(i.text || '') + ' ' + String(i.title || '')).toLowerCase().includes(q));
    }
    const lim = Math.min(50, Math.max(1, Number(args.limit) || 25));
    return mkText({ updatedAt: d.updatedAt, totalMatched: items.length, items: items.slice(0, lim) });
  }
  if (name === 'get_exit_x_breaking_feed') {
    const d = await localJson(SOCIAL_BASE + '/x-feed', 15000);
    let items = Array.isArray(d.items) ? d.items : [];
    if (args.account) {
      const acc = String(args.account).toLowerCase().replace(/^@/, '');
      items = items.filter(i => String(i.author || i.handle || i.channel || '').toLowerCase().includes(acc));
    }
    if (args.query) {
      const q = String(args.query).toLowerCase();
      items = items.filter(i => (String(i.text || '') + ' ' + String(i.title || '')).toLowerCase().includes(q));
    }
    const lim = Math.min(50, Math.max(1, Number(args.limit) || 25));
    return mkText({ updatedAt: d.updatedAt, totalMatched: items.length, items: items.slice(0, lim) });
  }
  if (name === 'get_exit_internet_disruptions') {
    const [outD, anomD, ddosD, metaD] = await Promise.all([
      redisGetJson('infra:outages:v1', 10000).catch(() => null),
      redisGetJson('cf:radar:traffic-anomalies:v1', 10000).catch(() => null),
      redisGetJson('cf:radar:ddos:v1', 10000).catch(() => null),
      redisGetJson('seed-meta:cf:radar:traffic-anomalies', 8000).catch(() => null),
    ]);
    let outages = outD?.data?.outages ?? outD?.outages ?? (Array.isArray(outD) ? outD : []);
    let anomalies = anomD?.data?.anomalies ?? anomD?.anomalies ?? [];
    if (args.country) {
      const c = String(args.country).toLowerCase();
      outages = outages.filter(o => JSON.stringify(o).toLowerCase().includes(c));
      anomalies = anomalies.filter(a => JSON.stringify(a).toLowerCase().includes(c));
    }
    const lim = Math.min(100, Math.max(1, Number(args.limit) || 40));
    return mkText({
      source: 'selfhost-ioda-keyless',
      fetchedAt: metaD?.fetchedAt || outD?._seed?.fetchedAt || null,
      anomaliesTotal: anomalies.length,
      outagesTotal: outages.length,
      anomalies: anomalies.slice(0, lim),
      outages: outages.slice(0, lim),
      ddosTelemetry: ddosD || null,
    });
  }
  if (name === 'get_exit_airport_ops_metar') {
    const [intl, faa, notams] = await Promise.all([
      redisGetJson('aviation:delays:intl:v3', 10000).catch(() => null),
      redisGetJson('aviation:delays:faa:v1', 10000).catch(() => null),
      args.include_notams === false ? Promise.resolve(null) : redisGetJson('aviation:notam:closures:v2', 10000).catch(() => null),
    ]);
    const filterList = (raw) => {
      let arr = Array.isArray(raw?.alerts) ? raw.alerts : (Array.isArray(raw?.delays) ? raw.delays : (Array.isArray(raw) ? raw : []));
      if (args.airport) {
        const a = String(args.airport).toLowerCase();
        arr = arr.filter(x => JSON.stringify(x).toLowerCase().includes(a));
      }
      if (args.delayed_only) {
        arr = arr.filter(x => x.delayed !== false && (x.delayMinutes > 0 || x.severity && x.severity !== 'normal' && x.severity !== 'none' || x.reason));
      }
      return arr;
    };
    const lim = Math.min(150, Math.max(1, Number(args.limit) || 60));
    const intlFiltered = filterList(intl);
    const faaFiltered = filterList(faa);
    return mkText({
      intlCount: intlFiltered.length,
      faaCount: faaFiltered.length,
      intl: intlFiltered.slice(0, lim),
      faa: faaFiltered.slice(0, lim),
      notams: args.include_notams === false ? undefined : notams,
    });
  }
  if (name === 'get_exit_trade_tariffs_wits') {
    const mode = args.mode || 'overview';
    if (mode === 'bilateral') {
      const cc = String(args.country_iso2 || '').toUpperCase();
      if (!/^[A-Z]{2}$/.test(cc)) throw Error('country_iso2 required for mode=bilateral');
      const data = await redisGetJson(`comtrade:bilateral-hs4:${cc}:v1`);
      if (!data) throw Error(`No UN Comtrade bilateral dataset cached for ${cc}`);
      return mkText({ mode, country: cc, data });
    }
    if (mode === 'tariffs') {
      const key = args.country_numeric ? `trade:tariffs:v2:${args.country_numeric}` : 'trade:tariffs:v1';
      return mkText({ mode, key, data: await redisGetJson(key) });
    }
    if (mode === 'barriers') return mkText({ mode, data: await redisGetJson('trade:barriers:v1:tariff-gap:50') });
    if (mode === 'restrictions') return mkText({ mode, data: await redisGetJson('trade:restrictions:v1:tariff-overview:50') });
    if (mode === 'flows') return mkText({ mode, data: await redisGetJson('trade:flows:v1') });
    if (mode === 'customs') return mkText({ mode, data: await redisGetJson('trade:customs-revenue:v1') });
    const [tariffs, barriers, restrictions, customs] = await Promise.all([
      redisGetJson('trade:tariffs:v1').catch(() => null),
      redisGetJson('trade:barriers:v1:tariff-gap:50').catch(() => null),
      redisGetJson('trade:restrictions:v1:tariff-overview:50').catch(() => null),
      redisGetJson('trade:customs-revenue:v1').catch(() => null),
    ]);
    return mkText({ mode: 'overview', tariffs, barriers, restrictions, customs });
  }
  if (name === 'get_exit_osm_pois') {
    if (args.query && !args.bbox) {
      const d = await localJson(OSM_BASE + '/search?q=' + encodeURIComponent(args.query), 20000);
      return mkText(d);
    }
    const sp = new URLSearchParams();
    if (args.bbox) sp.set('bbox', String(args.bbox));
    if (args.categories) sp.set('categories', String(args.categories));
    if (args.limit) sp.set('limit', String(args.limit));
    const url = sp.toString() ? `${OSM_BASE}/pois?${sp}` : `${OSM_BASE}/status`;
    return mkText(await localJson(url, 30000));
  }
  if (name === 'get_exit_rail_delays_eu') {
    const d = await localJson(RAIL_BASE + '/ch-rail', 20000);
    const lim = Math.min(100, Math.max(1, Number(args.limit) || 25));
    const minD = Number(args.min_delay_min) || 0;
    const out = {};
    for (const [cc, entry] of Object.entries(d.countries || {})) {
      if (args.country && cc.toUpperCase() !== String(args.country).toUpperCase()) continue;
      let delays = Array.isArray(entry.delays) ? entry.delays : [];
      if (minD > 0) delays = delays.filter(x => (Number(x.delayMin) || 0) >= minD);
      out[cc] = { total: entry.total, matched: delays.length, delays: delays.slice(0, lim) };
    }
    return mkText({ generatedAt: d.generatedAt, countries: out });
  }
  if (name === 'get_exit_wsb_trending') {
    const d = await localJson(RAIL_BASE + '/wsb', 15000);
    const lim = Math.min(50, Math.max(1, Number(args.limit) || 20));
    return mkText({ generatedAt: d.generatedAt, total: d.total, tickers: (d.tickers || []).slice(0, lim) });
  }
  if (name === 'get_exit_happy_progress') {
    const d = await localJson(SOCIAL_BASE + '/happy-bundle', 15000);
    const sec = args.section || 'all';
    if (sec === 'progress') return mkText({ updatedAt: d.updatedAt, progress: d.progress });
    if (sec === 'renewables') return mkText({ updatedAt: d.updatedAt, renewables: d.renewables });
    if (sec === 'highlights') return mkText({ updatedAt: d.updatedAt, highlights: d.highlights || d.news || d.items });
    return mkText(d);
  }
  if (name === 'get_exit_unrest_live') {
    const d = await localJson(SOCIAL_BASE + '/unrest-events', 15000);
    let events = Array.isArray(d.events) ? d.events : [];
    if (args.country) {
      const c = String(args.country).toLowerCase();
      events = events.filter(e => String(e.country || e.title || '').toLowerCase().includes(c));
    }
    if (args.query) {
      const q = String(args.query).toLowerCase();
      events = events.filter(e => JSON.stringify(e).toLowerCase().includes(q));
    }
    const lim = Math.min(100, Math.max(1, Number(args.limit) || 30));
    return mkText({ totalMatched: events.length, events: events.slice(0, lim) });
  }
  if (name === 'get_exit_world_snapshot') {
    return mkText(await buildWorldSnapshot(args.focus || 'global', args.include_osint !== false));
  }
  if (name === 'get_exit_politics_digest') {
    const scope = args.scope || 'all';
    const sp = new URLSearchParams();
    sp.set('hours', String(args.hours ?? 48));
    sp.set('limit', String(Math.min(60, args.limit ?? 25)));
    if (scope === 'de') { sp.set('portal', 'politik'); sp.set('country', 'DE'); }
    else if (scope === 'eu') { sp.set('portal', 'europe-news'); sp.set('category', 'politics'); }
    else if (scope === 'us') { sp.set('portal', 'us-news'); sp.set('category', 'politics'); }
    else if (scope === 'global') { sp.set('portal', 'geopolitik'); }
    else if (scope === 'left') { sp.set('portal', 'politik'); sp.set('q', 'Streik OR Gewerkschaft OR Sozial OR Tarif OR Demokratie OR Protest OR Miete OR Klima'); }
    else { sp.set('portal', 'politik'); }
    const [d, clusters] = await Promise.all([
      intelGet('/api/news-intel/search?' + sp),
      intelGet('/api/news-intel/clusters?portal=politik&hours=' + encodeURIComponent(String(args.hours ?? 48)) + '&limit=8').catch(() => null),
    ]);
    return mkText({
      scope,
      updatedAt: d.updatedAt,
      total: d.total,
      topClusters: (clusters?.clusters || clusters || []).slice(0, 8),
      items: projectArticles(d.items || [], args.detail_level || 'compact'),
    });
  }
  if (name === 'search_exit_registry') {
    const data = await intelGet('/api/news-intel/sources', 25000);
    let list = Array.isArray(data?.sources) ? data.sources : [];
    const totalRegistered = list.length;
    if (args.q) {
      const q = String(args.q).toLowerCase();
      list = list.filter(x => (String(x.id || '') + ' ' + String(x.name || '') + ' ' + String(x.feedUrl || '')).toLowerCase().includes(q));
    }
    if (args.country) {
      const c = String(args.country).toUpperCase();
      list = list.filter(x => String(x.country || '').toUpperCase() === c);
    }
    if (args.lang) {
      const l = String(args.lang).toLowerCase();
      list = list.filter(x => String(x.lang || '').toLowerCase() === l);
    }
    const isOk = x => { const v = x.health?.ok ?? x.ok; return v === true || v === 1; };
    if (args.status === 'ok') list = list.filter(isOk);
    else if (args.status === 'failed') list = list.filter(x => !isOk(x));
    const lim = Math.min(100, Math.max(1, Number(args.limit) || 30));
    return mkText({
      totalRegistered,
      matched: list.length,
      sources: list.slice(0, lim).map(x => ({
        id: x.id, name: x.name, ok: isOk(x), itemCount: x.health?.itemCount ?? x.health?.item_count ?? x.itemCount ?? x.item_count ?? 0,
        country: x.country, lang: x.lang, method: x.method, portals: x.portals?.slice(0, 5), error: (x.health?.error || x.error) || undefined,
      })),
    });
  }
  return null;
};

async function runCustom(name, args = {}) {
  if (name === 'get_astro_reference') {
    if (Object.keys(args).length) throw Error('No arguments accepted');
    const parsed = await redisGetJson('astro:reference:compact:v1', 15000);
    if (!parsed) throw Error('Astro reference not seeded');
    return mkText(parsed);
  }
  let path;
  if (name === 'get_exit_crypto_eur') { if (Object.keys(args).length) throw Error('No arguments accepted'); path = '/crypto'; }
  else if (name === 'get_exit_news') { if (!EXTENDED_GROUPS.includes(args.group) || Object.keys(args).some(k => k !== 'group')) throw Error('Invalid group'); path = '/news/' + args.group; }
  else {
    if (!/^[A-Z]{2}$/.test(args.country ?? '') || !['de', 'it', 'en'].includes(args.lang ?? 'de') || Object.keys(args).some(k => !['country', 'lang', 'include_ai'].includes(k)) || (args.include_ai !== undefined && typeof args.include_ai !== 'boolean')) throw Error('Invalid country arguments');
    path = args.include_ai ? '/country-analysis?' + new URLSearchParams({ country: args.country, lang: args.lang ?? 'de' }) : '/barometer';
  }
  const r = await fetch(EXIT_API_BASE + path, { signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw Error('Source unavailable');
  let data = await r.json();
  if (name === 'get_exit_country_assessment' && !args.include_ai) {
    data = { updatedAt: data.updatedAt, sourceUrl: data.sourceUrl, stale: data.stale ?? false, country: data.countries.find(c => c.iso2 === args.country) ?? null, events: data.events.filter(e => e.country === args.country) };
  }
  return mkText(data);
}

// === MCP RESOURCES & RESOURCE TEMPLATES ===
const EXIT_RESOURCES = [
  { uri: 'exit://snapshot', name: 'EXIT Global Situation Snapshot', description: 'Live executive multi-domain snapshot (dossiers, internet outages, aviation METAR, Telegram/X OSINT, unrest, crypto).', mimeType: 'application/json' },
  { uri: 'exit://health', name: 'EXIT Source Registry Health', description: 'Live status & quality report across all 2482+ sources and 74 portals.', mimeType: 'application/json' },
  { uri: 'exit://portals', name: 'EXIT 74-Portal Catalog', description: 'Complete list of all 74 regional & thematic EXIT-MATRIX news portals.', mimeType: 'application/json' },
  { uri: 'exit://osint/telegram', name: 'Live Telegram OSINT Feed', description: 'Latest 50 early-signal OSINT posts from Telegram.', mimeType: 'application/json' },
  { uri: 'exit://infra/internet', name: 'Live Internet Disruptions', description: 'Global IODA internet outages & connectivity anomalies.', mimeType: 'application/json' },
  { uri: 'exit://aviation/ops', name: 'Live Aviation METAR & FAA Ops', description: 'Real-time delays across 112 international hubs & US FAA airports.', mimeType: 'application/json' },
  { uri: 'exit://politics', name: 'EXIT Politics & Geopolitics Live Feed', description: 'Latest parliamentary, EU, global geopolitics, think-tank and major broadcaster politics stories.', mimeType: 'application/json' },
];

const EXIT_RESOURCE_TEMPLATES = [
  { uriTemplate: 'exit://portal/{slug}', name: 'EXIT Portal Feed', description: 'Live articles, clusters & metadata for any of the 74 EXIT-MATRIX portals (e.g. stralsund-news, politik, proteste, quellen).', mimeType: 'application/json' },
  { uriTemplate: 'exit://country/{iso2}', name: 'Country Intelligence Brief', description: 'Enriched multi-source Country Intelligence Brief for any ISO2 country code (e.g. DE, UA, US, FR, IT).', mimeType: 'application/json' },
  { uriTemplate: 'exit://weather/{slug}', name: 'Portal Weather & Marine Intel', description: 'Forecast, DWD warnings, PEGELONLINE water levels & marine conditions for any portal slug.', mimeType: 'application/json' },
];

async function readExitResource(uri) {
  let payload;
  if (uri === 'exit://snapshot') payload = await buildWorldSnapshot('global', true);
  else if (uri === 'exit://health') payload = await intelGet('/api/news-intel/health');
  else if (uri === 'exit://portals') payload = await intelGet('/api/news-intel/portals').catch(() => intelGet('/api/news-intel/health'));
  else if (uri === 'exit://politics') payload = await intelGet('/api/news-intel/portal/politik?limit=30');
  else if (uri === 'exit://osint/telegram') payload = await localJson(SOCIAL_BASE + '/telegram-feed');
  else if (uri === 'exit://infra/internet') {
    const [anomalies, outages, ddos] = await Promise.all([
      redisGetJson('cf:radar:traffic-anomalies:v1').catch(() => null),
      redisGetJson('infra:outages:v1').catch(() => null),
      redisGetJson('cf:radar:ddos:v1').catch(() => null),
    ]);
    payload = { source: 'selfhost-ioda-keyless', anomalies, outages, ddos };
  }
  else if (uri === 'exit://aviation/ops') {
    const [intl, faa] = await Promise.all([
      redisGetJson('aviation:delays:intl:v3').catch(() => null),
      redisGetJson('aviation:delays:faa:v1').catch(() => null),
    ]);
    payload = { intl, faa };
  } else {
    const mPortal = uri.match(/^exit:\/\/portal\/([a-z0-9_-]+)$/i);
    const mCountry = uri.match(/^exit:\/\/country\/([A-Z]{2})$/i);
    const mWeather = uri.match(/^exit:\/\/weather\/([a-z0-9_-]+)$/i);
    if (mPortal) payload = await intelGet('/api/news-intel/portal/' + encodeURIComponent(mPortal[1]) + '?limit=25');
    else if (mCountry) payload = await intelGet('/api/intelligence/v1/get-country-intel-brief?country_code=' + mCountry[1].toUpperCase() + '&lang=de', 35000);
    else if (mWeather) payload = await intelGet('/api/news-intel/weather/' + encodeURIComponent(mWeather[1]));
    else return null;
  }
  return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(payload) }] };
}

// === MCP PROMPTS ===
const EXIT_PROMPTS = [
  {
    name: 'global_situation_briefing',
    description: 'Executive multi-domain global intelligence briefing using live WorldMap + EXIT-News + OSINT + Infra + Aviation tools.',
    arguments: [{ name: 'focus', description: 'Optional geographic focus: global, europe, dach', required: false }],
  },
  {
    name: 'country_deep_dive',
    description: 'Comprehensive country intelligence dossier combining CII risk, enriched brief, unrest, bilateral trade and local press.',
    arguments: [
      { name: 'country_code', description: 'ISO2 country code (e.g. DE, UA, US, FR, IT)', required: true },
      { name: 'lang', description: 'Language (de, en, it)', required: false },
    ],
  },
  {
    name: 'europe_daily_intelligence',
    description: 'European & DACH daily press, politics, labor/protests, rail delays, BRDMap & weather briefing.',
    arguments: [{ name: 'focus_region', description: 'Optional region/portal e.g. stralsund-news, berlin-news, hessen-news, basel-news', required: false }],
  },
  {
    name: 'crisis_osint_sweep',
    description: 'Rapid cross-verification sweep across Telegram OSINT, X breaking feed, EXIT-News dossiers, civil unrest and internet disruptions.',
    arguments: [{ name: 'topic', description: 'Crisis keyword, city or country to investigate', required: true }],
  },
  {
    name: 'progressive_press_review',
    description: 'Curated left, progressive, labor, civil-rights & investigative press review across DE/EU/US/Global sources.',
    arguments: [
      { name: 'region', description: 'Optional region or topic focus', required: false },
      { name: 'hours', description: 'Lookback window in hours (default 48)', required: false },
    ],
  },
  {
    name: 'maritime_and_weather_watch',
    description: 'Coastal weather, DWD warnings, PEGELONLINE water levels, Baltic/maritime & chokepoint operational report.',
    arguments: [{ name: 'portal', description: 'Coastal portal slug (default stralsund-news)', required: false }],
  },
  {
    name: 'german_and_eu_politics_brief',
    description: 'Deep-dive German & EU politics briefing combining Bundestag/Bundesrat/BVerfG, European Parliament, SWP/DGAP/ECFR/Bruegel, trade unions and major DACH/EU press.',
    arguments: [{ name: 'hours', description: 'Lookback hours (default 48)', required: false }],
  },
];

function buildPromptResult(name, args = {}) {
  const focus = args.focus || 'global';
  const cc = (args.country_code || 'DE').toUpperCase();
  const lang = args.lang || 'de';
  const region = args.focus_region || args.region || 'german-news';
  const topic = args.topic || 'breaking';
  const hours = args.hours || '48';
  const portal = args.portal || 'stralsund-news';
  const map = {
    global_situation_briefing: `Create a structured executive global situation briefing (focus: ${focus}). Call get_exit_world_snapshot(focus="${focus}"), get_exit_event_dossiers(limit=10), and get_exit_internet_disruptions(limit=15). Separate verified official facts, corroborated multi-source dossiers, early-signal OSINT, infrastructure/aviation disruptions, and open uncertainties. Cite sources with URLs.`,
    country_deep_dive: `Build a deep-dive intelligence dossier for country ${cc} in language ${lang}. Call get_exit_country_intel_brief(country_code="${cc}", lang="${lang}"), get_exit_country_assessment(country="${cc}", lang="${lang}"), get_exit_unrest_live(country="${cc}"), get_exit_trade_tariffs_wits(mode="bilateral", country_iso2="${cc}"), and search_exit_news(country="${cc}", hours=72, detail_level="compact"). Synthesize political stability, security, unrest, economy/trade, and key media narratives.`,
    europe_daily_intelligence: `Compile today's European & DACH intelligence briefing (focus: ${region}). Call get_exit_portal_feed(portal="${region}", include_weather=true, include_brdmap=true, include_report=true), get_exit_rail_delays_eu(min_delay_min=15), and search_exit_news(portal="politik", hours=24, detail_level="compact"). Highlight politics, social movements/strikes, transport/weather alerts, and regional security.`,
    crisis_osint_sweep: `Run a rapid OSINT cross-verification sweep for "${topic}". Call get_exit_telegram_osint(query="${topic}"), get_exit_x_breaking_feed(query="${topic}"), search_exit_news(q="${topic}", hours=48, detail_level="standard"), get_exit_unrest_live(query="${topic}"), and get_exit_internet_disruptions(country="${topic}"). Clearly tag each claim as [CORROBORATED], [OFFICIAL], or [UNVERIFIED EARLY SIGNAL].`,
    progressive_press_review: `Prepare a progressive, labor, civil-rights and investigative press review (region/topic: ${region}, last ${hours}h). Use search_exit_news across categories politics, strikes, protests, human_rights, climate (hours=${hours}) and specifically check left/investigative sources (e.g. taz, nd-aktuell, Jacobin, Jungle World, Belltower.News, analyse & kritik, Le Monde diplomatique, Novara Media, Common Dreams, Truthout, 404 Media). Group by theme with source links.`,
    maritime_and_weather_watch: `Deliver a maritime, coastal weather and hydrological watch for ${portal}. Call get_exit_weather_intel(portal="${portal}", coastal=true), get_exit_portal_feed(portal="ostsee-news", hours=48, detail_level="compact"), and check chokepoint/maritime tools if relevant. Report DWD warnings, PEGELONLINE levels, wave/wind conditions, and port/shipping news.`,
    german_and_eu_politics_brief: `Produce a comprehensive German & EU politics briefing covering the last ${hours}h. Call get_exit_politics_digest(scope="de", hours=${hours}, detail_level="compact"), get_exit_politics_digest(scope="eu", hours=${hours}, detail_level="compact"), and get_exit_event_dossiers(portal="politik", hours=${hours}, limit=10). Synthesize Bundestag/Bundesrat/BVerfG decisions, EU Parliament/Commission developments, think-tank analyses (SWP, DGAP, ECFR, Bruegel), labor/union movements, and regional impacts (Berlin, Hessen/Rhein-Main, MV/Ostsee, Basel/CH, IT/FR).`,
  };
  if (!map[name]) return null;
  return {
    description: EXIT_PROMPTS.find(p => p.name === name)?.description || name,
    messages: [{ role: 'user', content: { type: 'text', text: map[name] } }],
  };
}

const budgets = new Map();
const upstream = 'https://exit-matrix.net/api/mcp';
const ALLOWED_ORIGINS = new Set(['https://exit-matrix.net', 'https://chatgpt.com', 'https://claude.ai', 'http://localhost', 'http://127.0.0.1']);

http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const fail = (status, message, id = null) => { res.writeHead(status); res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32600, message } })); };
  if (req.url !== '/mcp' || req.method !== 'POST') { res.setHeader('Allow', 'POST'); fail(405, 'Use MCP Streamable HTTP POST'); return; }
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) { fail(403, 'Origin not allowed'); return; }
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
  const now = Date.now();
  let budget = budgets.get(ip);
  if (!budget || now - budget.start > 60000) { budget = { start: now, count: 0 }; budgets.set(ip, budget); }
  if (++budget.count > 240) { res.setHeader('Retry-After', '60'); fail(429, 'Rate limit; retry later'); return; }
  if (budgets.size > 5000) { for (const [key, b] of budgets) if (now - b.start > 60000) budgets.delete(key); }

  let raw = '';
  try {
    for await (const part of req) { raw += part; if (Buffer.byteLength(raw) > 262144) { fail(413, 'Request too large'); return; } }
    const body = JSON.parse(raw);
    if (typeof body?.method === 'string' && /^[a-zA-Z/]+$/.test(body.method) && body.method.length < 60) console.info('MCP method', body.method);

    if (body?.jsonrpc === '2.0' && body.id === undefined && ['notifications/cancelled', 'notifications/progress', 'notifications/initialized'].includes(body.method)) {
      res.writeHead(202); res.end(); return;
    }
    if (!body || Array.isArray(body) || body.jsonrpc !== '2.0' || !allowedMethods.has(body.method)) { fail(400, 'Unsupported method', body?.id); return; }

    // Local fast-path for ping
    if (body.method === 'ping') { res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: {} })); return; }

    // Full MCP Resources support (EXIT live resources + upstream UI resources)
    if (body.method === 'resources/list') {
      const uiRes = [...allowedUiResources].map(uri => ({
        uri,
        name: 'WorldMonitor UI: ' + uri.replace('ui://worldmonitor/', '').replace('.html', ''),
        description: 'Interactive WorldMonitor visualization widget',
        mimeType: 'text/html',
      }));
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { resources: [...EXIT_RESOURCES, ...OMNI_RESOURCES, ...uiRes] } }));
      return;
    }
    if (body.method === 'resources/templates/list') {
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { resourceTemplates: [...EXIT_RESOURCE_TEMPLATES, ...OMNI_RESOURCE_TEMPLATES] } }));
      return;
    }
    if (body.method === 'resources/read') {
      const uri = String(body.params?.uri || '');
      if (uri.startsWith('exit://')) {
        try {
          const result = (await readExitResource(uri)) || (await readOmniResource(uri));
          if (!result) { fail(404, 'Unknown EXIT resource URI', body.id); return; }
          res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }));
        } catch (e) {
          fail(503, 'EXIT resource unavailable: ' + (e?.message || 'error'), body.id);
        }
        return;
      }
      if (!allowedUiResources.has(uri)) { fail(403, 'Unknown public UI resource', body.id); return; }
    }

    // Full MCP Prompts support (EXIT analyst prompts + upstream merge)
    if (body.method === 'prompts/get') {
      const localPrompt = buildPromptResult(body.params?.name, body.params?.arguments || {}) || buildOmniPrompt(body.params?.name, body.params?.arguments || {});
      if (localPrompt) {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: localPrompt }));
        return;
      }
    }

    // OMNI v4.0 Federation & Cross-API Tools (God's Eye View MCP + SSZ Physics MCP + Power Grid + Deep Redis + Fusion)
    if (body.method === 'tools/call' && (isFederatedToolName(body.params?.name) || OMNI_TOOLS.some(t => t.name === body.params?.name))) {
      try {
        const result = await runOmniTool(body.params.name, body.params.arguments);
        if (!result) throw Error('Unknown OMNI tool');
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }));
      } catch (e) {
        console.error('MCP OMNI tool error:', body.params?.name, e && e.message || e);
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: mkErr('OMNI tool failed: ' + (e && e.message || 'unknown')) }));
      }
      return;
    }
    // Custom & MAX tools
    if (body.method === 'tools/call' && customToolsExtra.some(t => t.name === body.params?.name)) {
      try {
        const result = await runExtra(body.params.name, body.params.arguments);
        if (!result) throw Error('Unknown extra tool');
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }));
      } catch (e) {
        console.error('MCP extra tool error:', e && e.message || e);
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: mkErr('Tool failed: ' + (e && e.message || 'unknown')) }));
      }
      return;
    }
    if (body.method === 'tools/call' && customTools.some(t => t.name === body.params?.name)) {
      try {
        const result = await runCustom(body.params.name, body.params.arguments);
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }));
      } catch (e) {
        console.error('MCP custom tool error:', e && e.message || e);
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError: true, content: [{ type: 'text', text: 'Invalid request or data source temporarily unavailable' }] } }));
      }
      return;
    }
    if (body.method === 'tools/call' && !allowedTools.has(body.params?.name)) { fail(403, 'Tool not in the reviewed read-only catalog', body.id); return; }

    // Upstream WorldMonitor MCP passthrough & enrichment
    const r = await fetch(upstream, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://exit-matrix.net', 'X-WorldMonitor-Key': process.env.WORLDMONITOR_MCP_OPERATOR_KEY },
      body: raw,
      signal: AbortSignal.timeout(100000),
    });
    if (r.status === 204 || r.status === 202) { res.writeHead(r.status); res.end(); return; }
    const data = await r.json();
    if (body.method === 'initialize' && data.result) {
      data.result.serverInfo = { name: 'exit-worldmap', version: '4.0.0' };
      data.result.capabilities = { tools: {}, resources: { listChanged: false }, prompts: { listChanged: false }, logging: {} };
      data.result.instructions = 'Self-hosted EXIT-MATRIX WorldMap OMNI-MCP v4.0.0 (160+ live tools unifying 3 MCP servers: WorldMap Core & EXIT-News 2,482 sources / 261k+ articles, God\'s Eye View OSINT Globe MCP [gev_*], SSZ Physics & Astrophysics RAG MCP [ssz_*], plus Stromnetz-Live DE/AT/CH & Fraunhofer ISE Energy-Charts EU power grids, WorldMonitor Deep Redis 101k+ keys [Resilience 196 countries, Supply Chain PortWatch, Gas Storage, Consumer Prices, LLM Forecasts, Story Tracker], ADSB.fi Military & VirtualRadar, Cortège EU Demos, GI-TOC OC-Index, NOAA Buoys, Radio/WebSDR, and 360-degree cross-domain fusion tools get_exit_omni_search, get_exit_omni_country_dossier, get_exit_omni_location_intel). Start broad queries with get_exit_federation_status, get_exit_omni_search, get_exit_omni_country_dossier, or get_exit_omni_location_intel.';
    }
    if (body.method === 'prompts/list' && data.result) {
      const upstreamPrompts = Array.isArray(data.result.prompts) ? data.result.prompts : [];
      const allLocalPrompts = [...EXIT_PROMPTS, ...OMNI_PROMPTS];
      const seen = new Set(allLocalPrompts.map(p => p.name));
      data.result.prompts = [...allLocalPrompts, ...upstreamPrompts.filter(p => !seen.has(p.name))];
    }
    if (body.method === 'tools/call' && data.result && !data.result.isError && Array.isArray(data.result.content) && !('structuredContent' in data.result)) {
      const t = (data.result.content.find(c => c && c.type === 'text') || {}).text;
      if (typeof t === 'string') { try { data.result.structuredContent = JSON.parse(t); } catch {} }
    }
    if (body.method === 'tools/list' && data.result?.tools) {
      const strip = t => { if (t && typeof t === 'object' && 'outputSchema' in t) { const { outputSchema, ...rest } = t; return rest; } return t; };
      const fedTools = await getFederatedTools();
      const merged = [...data.result.tools.filter(t => allowedTools.has(t.name)).map(strip), ...customTools, ...customToolsExtra, ...OMNI_TOOLS, ...fedTools];
      const seenTools = new Set();
      data.result.tools = merged.filter(t => { if (!t || !t.name || seenTools.has(t.name)) return false; seenTools.add(t.name); return true; });
    }
    res.writeHead(r.status); res.end(JSON.stringify(data));
  } catch { if (!res.headersSent) fail(503, 'Worldmap upstream unavailable; retry later'); else res.end(); }
}).listen(46126, '127.0.0.1');
