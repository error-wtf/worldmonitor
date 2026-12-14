/**
 * EXIT-MATRIX WorldMap OMNI-MCP Federation Module (v4.0.0 OMNI-MAX)
 *
 * Unifies ALL server-side MCP servers, live APIs, and data stores into ONE
 * single reviewed read-only super-MCP endpoint (https://exit-matrix.net/worldmapp/mcp):
 *   - Peer MCP #1: God's Eye View OSINT MCP (http://127.0.0.1:4173/mcp — 28 read-only geospatial OSINT tools)
 *   - Peer MCP #2: SSZ Physics & Astrophysics RAG MCP (http://127.0.0.1:8766/mcp — 11 science/NICER/ALMA/ESO tools)
 *   - Direct APIs: Stromnetz-Live (DE/AT/CH), Fraunhofer ISE Energy-Charts (EU), Cortège (EU Demos),
 *                  ADSB.fi + VirtualRadar, GI-TOC OC-Index, NOAA Buoys, EU Road Traffic, Radio/WebSDR,
 *                  Nature/Biodiversity, Pinned/Windy Webcams, EXIT-News Intel (2,482 sources / 261k+ articles)
 *   - Direct Loopback Redis (127.0.0.1:6381 — 101,000+ keys): Resilience Index (196 countries),
 *                  Energy Deep Intel (Spine/Ember/JODI/Gas Storage/IEA), Supply Chain Deep (PortWatch/Chokepoints),
 *                  Consumer Prices, LLM Forecasts & Market Implications, Story Velocity Tracker
 *   - Cross-Domain OMNI Fusion: get_exit_omni_search, get_exit_omni_country_dossier,
 *                  get_exit_omni_location_intel, get_exit_federation_status
 */

import net from 'node:net';
import fs from 'node:fs';

const NEWS_BASE = 'http://127.0.0.1:46140';
const SOCIAL_BASE = 'http://127.0.0.1:46142';
const WM_API_BASE = 'http://127.0.0.1:46123';
const OSM_BASE = 'http://127.0.0.1:46133';
const CH_RAIL_BASE = 'http://127.0.0.1:46132';
const RADIO_STATIONS_FILE = '/opt/worldmonitor/src/config/radio-stations.ts';
const DATA_DIR = '/opt/worldmonitor/dist/data';
const REDIS_PORT = 6381;

const PEERS = {
  gev: {
    id: 'gev',
    prefix: 'gev_',
    label: "God's Eye View OSINT Globe MCP",
    url: 'http://127.0.0.1:4173/mcp',
    hostHeader: '127.0.0.1:4173',
    blockedTools: new Set(['show_in_gods_eye_view', 'panel_request']),
    sessionId: null,
    toolsCache: null,
    toolsCachedAt: 0,
  },
  ssz: {
    id: 'ssz',
    prefix: 'ssz_',
    label: 'SSZ Physics & Astrophysics RAG MCP',
    url: 'http://127.0.0.1:8766/mcp',
    hostHeader: '127.0.0.1:8766',
    blockedTools: new Set(['store_memory', 'export_scientific_paper']),
    sessionId: null,
    toolsCache: null,
    toolsCachedAt: 0,
  },
};

const memCache = new Map();
function cacheGet(key, ttlMs) {
  const hit = memCache.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.val;
  return null;
}
function cacheSet(key, val) {
  if (memCache.size > 400) {
    const oldest = memCache.keys().next().value;
    if (oldest !== undefined) memCache.delete(oldest);
  }
  memCache.set(key, { ts: Date.now(), val });
  return val;
}

function mkOk(obj) {
  return {
    content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }],
    ...(obj && typeof obj === 'object' ? { structuredContent: obj } : {}),
  };
}
function mkErr(msg) {
  return { isError: true, content: [{ type: 'text', text: String(msg) }] };
}

async function fetchJson(url, opts = {}, timeoutMs = 10000) {
  const r = await fetch(url, {
    ...opts,
    headers: {
      'User-Agent': 'EXIT-WorldMap-OMNI-MCP/4.0 (+https://exit-matrix.net)',
      Accept: 'application/json, */*',
      ...(opts.headers || {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}

function readLocalJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ============================================================================
// Zero-dependency Loopback Redis RESP Client (127.0.0.1:6381, read-only)
// ============================================================================
function encodeResp(args) {
  let out = `*${args.length}\r\n`;
  for (const a of args) {
    const b = Buffer.from(String(a), 'utf8');
    out += `$${b.length}\r\n${b.toString('utf8')}\r\n`;
  }
  return out;
}

function parseResp(buf, offset = 0) {
  if (offset >= buf.length) return null;
  const type = String.fromCharCode(buf[offset]);
  const nl = buf.indexOf('\r\n', offset);
  if (nl === -1) return null;
  if (type === '+' || type === '-') {
    const val = buf.slice(offset + 1, nl).toString('utf8');
    return { val: type === '-' ? new Error(val) : val, next: nl + 2 };
  }
  if (type === ':') {
    return { val: Number(buf.slice(offset + 1, nl).toString('utf8')), next: nl + 2 };
  }
  if (type === '$') {
    const len = Number(buf.slice(offset + 1, nl).toString('utf8'));
    if (len === -1) return { val: null, next: nl + 2 };
    const end = nl + 2 + len;
    if (buf.length < end + 2) return null;
    return { val: buf.slice(nl + 2, end).toString('utf8'), next: end + 2 };
  }
  if (type === '*') {
    const count = Number(buf.slice(offset + 1, nl).toString('utf8'));
    if (count === -1) return { val: null, next: nl + 2 };
    const arr = [];
    let cur = nl + 2;
    for (let i = 0; i < count; i++) {
      const p = parseResp(buf, cur);
      if (!p) return null;
      arr.push(p.val);
      cur = p.next;
    }
    return { val: arr, next: cur };
  }
  return { val: null, next: buf.length };
}

function redisPipeline(commands, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port: REDIS_PORT });
    let buf = Buffer.alloc(0);
    const results = [];
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        sock.destroy();
        reject(new Error('Redis timeout'));
      }
    }, timeoutMs);

    sock.on('connect', () => {
      let payload = '';
      for (const cmd of commands) payload += encodeResp(cmd);
      sock.write(payload);
    });
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      let offset = 0;
      while (results.length < commands.length) {
        const parsed = parseResp(buf, offset);
        if (!parsed) break;
        results.push(parsed.val);
        offset = parsed.next;
      }
      if (offset > 0) buf = buf.slice(offset);
      if (results.length >= commands.length && !done) {
        done = true;
        clearTimeout(timer);
        sock.end();
        resolve(results);
      }
    });
    sock.on('error', (err) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

async function redisCmd(args) {
  const [res] = await redisPipeline([args]);
  if (res instanceof Error) throw res;
  return res;
}

async function redisScanKeys(pattern, maxKeys = 250) {
  const found = [];
  let cursor = '0';
  let safety = 0;
  do {
    const res = await redisCmd(['SCAN', cursor, 'MATCH', pattern, 'COUNT', '500']);
    if (!Array.isArray(res) || res.length < 2) break;
    cursor = String(res[0]);
    if (Array.isArray(res[1])) {
      for (const k of res[1]) {
        found.push(k);
        if (found.length >= maxKeys) return found;
      }
    }
    safety++;
  } while (cursor !== '0' && safety < 250);
  return found;
}

async function redisMGetJson(keys) {
  if (!keys.length) return [];
  const raw = await redisCmd(['MGET', ...keys]);
  if (!Array.isArray(raw)) return [];
  return raw.map((v, i) => {
    if (typeof v !== 'string') return { key: keys[i], data: null };
    try {
      return { key: keys[i], data: JSON.parse(v) };
    } catch {
      return { key: keys[i], data: v };
    }
  });
}

// ============================================================================
// Dynamic Peer MCP Federation Client (God's Eye View + SSZ Physics RAG)
// ============================================================================
function parseMcpHttpBody(text) {
  if (!text) return null;
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed);
    } catch {}
  }
  let last = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('data: ')) {
      try {
        last = JSON.parse(line.slice(6));
      } catch {}
    }
  }
  return last;
}

async function peerRpcRaw(peer, payload, timeoutMs = 20000) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Host: peer.hostHeader,
  };
  if (peer.sessionId) headers['Mcp-Session-Id'] = peer.sessionId;
  const r = await fetch(peer.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const sid = r.headers.get('mcp-session-id');
  if (sid) peer.sessionId = sid;
  const text = await r.text();
  return { status: r.status, body: parseMcpHttpBody(text), raw: text };
}

async function ensurePeerSession(peer) {
  if (peer.sessionId) return peer.sessionId;
  const r = await peerRpcRaw(
    peer,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'exit-worldmap-omni', version: '4.0.0' },
      },
    },
    8000
  );
  if (r.status >= 400) throw new Error(`${peer.id} init HTTP ${r.status}`);
  // Send initialized notification (best-effort)
  peerRpcRaw(peer, { jsonrpc: '2.0', method: 'notifications/initialized', params: {} }, 4000).catch(() => {});
  return peer.sessionId;
}

async function callPeerMcp(peerKey, method, params = {}, timeoutMs = 25000) {
  const peer = PEERS[peerKey];
  if (!peer) throw new Error(`Unknown peer MCP: ${peerKey}`);
  await ensurePeerSession(peer);
  let r = await peerRpcRaw(peer, { jsonrpc: '2.0', id: Date.now() % 1000000, method, params }, timeoutMs);
  if (r.status === 400 || r.status === 404 || (r.body && r.body.error && /session/i.test(r.body.error.message || ''))) {
    peer.sessionId = null;
    await ensurePeerSession(peer);
    r = await peerRpcRaw(peer, { jsonrpc: '2.0', id: Date.now() % 1000000, method, params }, timeoutMs);
  }
  if (r.status >= 400) throw new Error(`${peer.id} HTTP ${r.status}: ${r.raw.slice(0, 160)}`);
  if (r.body && r.body.error) throw new Error(`${peer.id} RPC error: ${r.body.error.message || JSON.stringify(r.body.error)}`);
  return r.body ? r.body.result : null;
}

export async function getFederatedTools() {
  const all = [];
  const TTL = 300_000;
  for (const peer of Object.values(PEERS)) {
    if (peer.toolsCache && Date.now() - peer.toolsCachedAt < TTL) {
      all.push(...peer.toolsCache);
      continue;
    }
    try {
      const res = await callPeerMcp(peer.id, 'tools/list', {}, 8000);
      const list = Array.isArray(res?.tools) ? res.tools : [];
      const mapped = list
        .filter((t) => t && t.name && !peer.blockedTools.has(t.name))
        .map((t) => {
          const { outputSchema, ...rest } = t;
          return {
            ...rest,
            name: `${peer.prefix}${t.name}`,
            description: `[${peer.label}] ${t.description || t.name}`,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              idempotentHint: true,
              openWorldHint: true,
              ...(t.annotations || {}),
            },
          };
        });
      peer.toolsCache = mapped;
      peer.toolsCachedAt = Date.now();
      all.push(...mapped);
    } catch (e) {
      if (peer.toolsCache) all.push(...peer.toolsCache);
    }
  }
  return all;
}

export function isFederatedToolName(name) {
  return typeof name === 'string' && (name.startsWith('gev_') || name.startsWith('ssz_'));
}

async function runFederatedTool(name, args) {
  const peerKey = name.startsWith('gev_') ? 'gev' : name.startsWith('ssz_') ? 'ssz' : null;
  if (!peerKey) return null;
  const peer = PEERS[peerKey];
  const origName = name.slice(peer.prefix.length);
  if (peer.blockedTools.has(origName)) return mkErr('Tool is restricted in read-only federation mode');
  const result = await callPeerMcp(peerKey, 'tools/call', { name: origName, arguments: args || {} }, 35000);
  if (!result) return mkErr(`Empty response from ${peer.label}`);
  if (!('structuredContent' in result) && Array.isArray(result.content)) {
    const txt = (result.content.find((c) => c && c.type === 'text') || {}).text;
    if (typeof txt === 'string') {
      try {
        result.structuredContent = JSON.parse(txt);
      } catch {}
    }
  }
  return result;
}

// ============================================================================
// 20 Brand-New OMNI-API, Power-Grid, Deep-Redis & Cross-Domain Fusion Tools
// ============================================================================
const RO_ANN = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

export const OMNI_TOOLS = [
  {
    name: 'get_exit_power_grid_de',
    description: 'Live German/Austrian/Swiss power grid telemetry from Stromnetz-Live (MW generation mix by wind/solar/nuclear/coal/gas/hydro/biomass/storage, day-ahead spot price EUR/MWh, grid frequency Hz, CO2 intensity, cross-border flows). Optionally includes German power plants, datacenters, grid expansion projects, energy infrastructure, and 2026 electricity tariffs.',
    inputSchema: {
      type: 'object',
      properties: {
        include_infrastructure: { type: 'boolean', description: 'Include German power plants, datacenters, grid expansion & tariff datasets (default false)' },
        plant_filter: { type: 'string', description: 'Optional filter for power plant/project name, fuel type, or state' },
        limit: { type: 'integer', minimum: 5, maximum: 200, description: 'Max infrastructure items returned (default 40)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_energy_charts_eu',
    description: 'Live European electricity & renewable energy intelligence from Fraunhofer ISE Energy-Charts API for any European bidding zone/country (de, fr, it, es, ch, at, nl, be, pl, gb, no, se, dk, eu, etc.): live generation mix, renewable share %, day-ahead spot prices, grid traffic-light signal, and cross-border physical flows.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: '2-letter European country/zone code (default "de"; e.g. de, fr, it, es, ch, at, nl, pl, eu)' },
        bzn: { type: 'string', description: 'Bidding zone for day-ahead prices (default "DE-LU"; e.g. FR, IT-North, ES, CH, AT, NL, PL)' },
        include_series: { type: 'boolean', description: 'Include recent hourly points (default false, returns compact latest summary)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_energy_deep_intel',
    description: 'Deep global energy market intelligence from WorldMonitor Redis (101k+ keys): national energy spine, generation mix, Ember electricity transition data, EU/global natural gas storage levels, JODI oil/gas production, and IEA strategic oil stocks.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional ISO-2 country code (e.g. DE, IT, FR, US, CN, JP, HU, NL). Omit for multi-country overview.' },
        dataset: { type: 'string', enum: ['all', 'spine', 'gas_storage', 'ember', 'jodi_oil', 'jodi_gas', 'iea_stocks', 'mix'], description: 'Dataset slice (default "all")' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max countries/entries when country is omitted (default 15)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_cortege_demos',
    description: 'Live European & French demonstrations, rallies, strikes, and protest marches from Cortège (600+ live geolocated events). Supports keyword/city/type search and geographic radius filtering.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional search string for city, title, place, or protest type' },
        lat: { type: 'number', description: 'Optional latitude for proximity filter' },
        lon: { type: 'number', description: 'Optional longitude for proximity filter' },
        radius_km: { type: 'number', minimum: 1, maximum: 2000, description: 'Radius in km when lat/lon provided (default 150)' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Max events (default 50)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_ocindex_crime',
    description: 'Global Organized Crime Index (GI-TOC, ocindex.net) criminality and resilience scores across 193 countries. Query a specific country or rank highest/lowest criminality & resilience nations.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional ISO-2/ISO-3 code or country name (e.g. DE, IT, MX, CO, Italy)' },
        sort_by: { type: 'string', enum: ['criminality_desc', 'criminality_asc', 'resilience_desc', 'resilience_asc'], description: 'Sort order for global ranking (default "criminality_desc")' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max countries returned (default 25)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_live_aircraft_adsb',
    description: 'Live ADS-B aviation intelligence combining ADSB.fi global military aircraft feed (/v2/mil), geographic radius search (lat/lon/dist_nm), and local VirtualRadar aircraft feed.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['military', 'area', 'local_vrs'], description: 'Query mode: global "military", geo "area" (requires lat/lon), or "local_vrs" antenna (default "military")' },
        lat: { type: 'number', description: 'Center latitude for area mode' },
        lon: { type: 'number', description: 'Center longitude for area mode' },
        dist_nm: { type: 'integer', minimum: 5, maximum: 250, description: 'Radius in nautical miles for area mode (default 100)' },
        callsign_or_type: { type: 'string', description: 'Optional filter for callsign, registration, or aircraft type (e.g. RCH, B738, F16, C17)' },
        limit: { type: 'integer', minimum: 1, maximum: 150, description: 'Max aircraft returned (default 50)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_noaa_buoys_marine',
    description: 'Live ocean buoy observations (NOAA NDBC buoys: wave height, sea temperature, wind, pressure) combined with EXIT-News marine weather reports (Sardinia, Tyrrhenian/Mediterranean, Baltic/Ostsee, North Sea, Atlantic).',
    inputSchema: {
      type: 'object',
      properties: {
        lat: { type: 'number', description: 'Optional latitude to sort/filter nearest buoys' },
        lon: { type: 'number', description: 'Optional longitude to sort/filter nearest buoys' },
        radius_km: { type: 'number', minimum: 10, maximum: 10000, description: 'Optional max distance in km' },
        include_marine_weather: { type: 'boolean', description: 'Include EXIT-News marine weather bulletins for Sardinia/DE/IT/FR/ES (default true)' },
        limit: { type: 'integer', minimum: 1, maximum: 150, description: 'Max buoys returned (default 40)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_eu_road_traffic',
    description: 'Live European road traffic incidents, closures, and congestion from WorldMonitor EU Traffic seeder, optionally paired with Swiss/EU rail delay telemetry.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional filter by road, city, country, or description' },
        include_rail: { type: 'boolean', description: 'Include Swiss/EU rail delay summary (default true)' },
        limit: { type: 'integer', minimum: 1, maximum: 150, description: 'Max road incidents (default 40)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_radio_and_websdr',
    description: 'Complete EXIT-MATRIX curated Radio Stations & WebSDR catalog: German/European public broadcasters, progressive/left radio, international news radio, and shortwave WebSDR receivers.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional search by station name, country, genre, or language' },
        country: { type: 'string', description: 'Optional country filter (e.g. DE, IT, FR, ES, UK, US)' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Max stations (default 80)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_nature_biodiversity',
    description: 'Global nature reserves, conservation progress, and ecological hotspots dataset from WorldMonitor.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional filter by name, region, country, or category' },
        limit: { type: 'integer', minimum: 1, maximum: 150, description: 'Max entries (default 40)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_webcams_live',
    description: 'Live curated pinned webcams (cam-pins.json) and cached global Windy webcams from WorldMonitor Redis with coordinates, titles, and embed/snapshot metadata.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional search by city, country, or webcam title' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max webcams (default 40)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_consumer_prices',
    description: 'Global consumer price inflation baskets, retailer spreads, category price shifts (7d/30d/90d), and top price movers from WorldMonitor Consumer Prices engine.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional ISO-2 country code (e.g. us, de, uk, au, ca, fr, it, sa)' },
        window: { type: 'string', enum: ['7d', '30d', '90d'], description: 'Time window (default "30d")' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_resilience_index',
    description: 'National Resilience Index across 196 countries from WorldMonitor Redis (resilience:score:v28:*): composite resilience scores, domain breakdowns, confidence intervals, and global leaderboard.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional ISO-2 country code (e.g. DE, IT, US, UA, CH, JP) for full country detail including score trace & history' },
        sort_by: { type: 'string', enum: ['score_desc', 'score_asc'], description: 'Leaderboard sort order when country omitted (default "score_asc" to highlight most vulnerable)' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Max countries in leaderboard (default 25)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_supply_chain_deep',
    description: 'Deep global supply chain intelligence from WorldMonitor Redis: IMF PortWatch 175 ports, maritime chokepoint dependencies (Suez, Hormuz, Malacca, Bosphorus, Panama, Bab el-Mandeb, Cape of Good Hope), transit summaries, and national trade exposure.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'Optional ISO-2 country code for PortWatch ports & exposure' },
        chokepoint: { type: 'string', description: 'Optional chokepoint filter (e.g. hormuz, suez, malacca, bosphorus, panama, cape_of_good_hope)' },
        limit: { type: 'integer', minimum: 1, maximum: 80, description: 'Max entries (default 25)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_llm_forecasts',
    description: 'WorldMonitor AI/LLM geopolitical scenario forecasts, combined multi-model forecasts, market implications, and evidence ledger from Redis.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword filter across scenarios, tickers, countries, or topics' },
        kind: { type: 'string', enum: ['all', 'scenarios', 'combined', 'market_implications'], description: 'Forecast slice (default "all")' },
        limit: { type: 'integer', minimum: 1, maximum: 40, description: 'Max forecast items (default 15)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_story_tracker',
    description: 'Live narrative & breaking story tracker across 13,500+ tracked stories in WorldMonitor Redis: filter by keyword or retrieve top active/peaking multi-source narratives.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword filter for story headlines/entities' },
        limit: { type: 'integer', minimum: 1, maximum: 60, description: 'Max stories returned (default 25)' },
      },
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_omni_search',
    description: 'OMNI-SEARCH across ALL federated systems in ONE call: EXIT-News (261,000+ articles across 2,482 sources), BRDMap (Germany live incidents), Cortège (EU demonstrations), GDELT Unrest, UCDP Armed Conflicts, OSM POIs, WorldMonitor Redis LLM Forecasts/Stories, AND SSZ Physics RAG Corpus.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (person, city, country, crisis, power plant, topic, physics concept, etc.)' },
        include_physics: { type: 'boolean', description: 'Also query SSZ Physics RAG MCP (default true)' },
        limit_per_source: { type: 'integer', minimum: 1, maximum: 25, description: 'Max hits per source (default 8)' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_omni_country_dossier',
    description: 'ULTIMATE 360-DEGREE COUNTRY DOSSIER fusing ALL APIs & stores in ONE call: National Resilience Index, GI-TOC Organized Crime Score, live Power Grid (Stromnetz-Live DE/AT/CH & Fraunhofer Energy-Charts EU), Gas Storage, PortWatch Ports, Consumer Prices, EXIT-News latest articles & Weather, GDELT Unrest, UCDP Conflicts, and BRDMap/Cortège events.',
    inputSchema: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'ISO-2 country code (e.g. DE, IT, FR, ES, US, UA, IL, CN, RU, CH, AT, GB, PL)' },
        hours: { type: 'integer', minimum: 6, maximum: 168, description: 'News/event lookback window in hours (default 48)' },
      },
      required: ['country'],
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_omni_location_intel',
    description: 'ULTIMATE 360-DEGREE GEO-COORDINATE OSINT fusing God\'s Eye View MCP + WorldMap APIs in ONE call for (lat, lon, radius_km): live aircraft overhead (GEV + ADSB.fi), AIS vessels, satellites overhead, nearby CCTV cameras, military installations, terrain elevation, active fires, NOAA ocean buoys, BRDMap/Cortège/GDELT/UCDP events within radius.',
    inputSchema: {
      type: 'object',
      properties: {
        lat: { type: 'number', description: 'Latitude (-90..90)' },
        lon: { type: 'number', description: 'Longitude (-180..180)' },
        radius_km: { type: 'number', minimum: 5, maximum: 500, description: 'Search radius in km (default 80)' },
        include_cctv: { type: 'boolean', description: 'Include nearby CCTV cameras via GEV MCP (default true)' },
      },
      required: ['lat', 'lon'],
      additionalProperties: false,
    },
    annotations: RO_ANN,
  },
  {
    name: 'get_exit_federation_status',
    description: 'Complete live health, latency, tool inventory, and telemetry of the EXIT-MATRIX OMNI-MCP v4.0 federation: all 3 MCP servers (WorldMap, God\'s Eye View, SSZ Physics RAG), Redis (101k+ keys), EXIT-News SQLite (2,482 sources / 261k+ articles), local APIs, and all 22 WorldMap map modes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: RO_ANN,
  },
];

// ============================================================================
// Tool Execution Implementations
// ============================================================================
async function handlePowerGridDe(args = {}) {
  const ck = 'stromnetz:live';
  let live = cacheGet(ck, 60_000);
  if (!live) {
    live = await fetchJson('https://stromnetz-live.de/api/live', {}, 9000);
    cacheSet(ck, live);
  }
  let compactLive = live;
  if (!args.include_series && live && typeof live === 'object') {
    compactLive = {};
    for (const [k, v] of Object.entries(live)) {
      if (Array.isArray(v) && v.length > 24) {
        compactLive[k] = { points: v.length, latest: v[v.length - 1] };
      } else if (v && typeof v === 'object' && !Array.isArray(v)) {
        const sub = {};
        for (const [sk, sv] of Object.entries(v)) {
          if (Array.isArray(sv) && sv.length > 24) sub[sk] = { points: sv.length, latest: sv[sv.length - 1] };
          else sub[sk] = sv;
        }
        compactLive[k] = sub;
      } else {
        compactLive[k] = v;
      }
    }
  }
  const res = { source: 'stromnetz-live.de', fetchedAt: new Date().toISOString(), live: compactLive };
  if (args.include_infrastructure) {
    const limit = Math.min(200, Math.max(5, Number(args.limit) || 40));
    const q = String(args.plant_filter || '').trim().toLowerCase();
    const [plants, dcs, expansion, infra, tariffs] = await Promise.allSettled([
      fetchJson('https://stromnetz-live.de/static/plants_de.json', {}, 8000),
      fetchJson('https://stromnetz-live.de/static/rechenzentren_de.json', {}, 8000),
      fetchJson('https://stromnetz-live.de/static/ausbau_projekte_de.json', {}, 8000),
      fetchJson('https://stromnetz-live.de/static/energie_infra_de.json', {}, 8000),
      fetchJson('https://stromnetz-live.de/static/tarife_de_2026.json', {}, 8000),
    ]);
    const filt = (arr) => {
      if (!Array.isArray(arr)) return arr;
      const f = q ? arr.filter((x) => JSON.stringify(x).toLowerCase().includes(q)) : arr;
      return { total: f.length, items: f.slice(0, limit) };
    };
    res.infrastructure = {
      plants_de: plants.status === 'fulfilled' ? filt(plants.value) : null,
      datacenters_de: dcs.status === 'fulfilled' ? filt(dcs.value) : null,
      grid_expansion_de: expansion.status === 'fulfilled' ? filt(expansion.value) : null,
      energy_infra_de: infra.status === 'fulfilled' ? infra.value : null,
      tariffs_2026: tariffs.status === 'fulfilled' ? tariffs.value : null,
    };
  }
  return mkOk(res);
}

async function handleEnergyChartsEu(args = {}) {
  const country = String(args.country || 'de').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'de';
  const defaultBzn = country === 'de' ? 'DE-LU' : country === 'it' ? 'IT-North' : country.toUpperCase();
  const bzn = String(args.bzn || defaultBzn).replace(/[^A-Za-z0-9_-]/g, '');
  const includeSeries = Boolean(args.include_series);
  const ck = `ec:${country}:${bzn}:${includeSeries}`;
  const cached = cacheGet(ck, 180_000);
  if (cached) return mkOk(cached);

  const [pub, price, sig, ren] = await Promise.allSettled([
    fetchJson(`https://api.energy-charts.info/public_power?country=${country}`, {}, 9000),
    fetchJson(`https://api.energy-charts.info/price?bzn=${bzn}`, {}, 9000),
    fetchJson(`https://api.energy-charts.info/signal?country=${country}`, {}, 9000),
    fetchJson(`https://api.energy-charts.info/ren_share_forecast?country=${country}`, {}, 9000),
  ]);

  const summarizePublicPower = (d) => {
    if (!d || !Array.isArray(d.unix_seconds) || !Array.isArray(d.production_types)) return null;
    const idx = d.unix_seconds.length - 1;
    const latest = {};
    for (const pt of d.production_types) {
      if (!pt || !Array.isArray(pt.data)) continue;
      let val = null;
      for (let i = pt.data.length - 1; i >= Math.max(0, pt.data.length - 8); i--) {
        if (pt.data[i] != null) { val = pt.data[i]; break; }
      }
      if (val != null) latest[pt.name] = Math.round(val * 10) / 10;
    }
    return {
      timestampUtc: new Date(d.unix_seconds[idx] * 1000).toISOString(),
      unit: 'MW',
      latestBySource: latest,
      ...(includeSeries ? { last6Timestamps: d.unix_seconds.slice(-6) } : {}),
    };
  };

  const summarizePrice = (d) => {
    if (!d || !Array.isArray(d.unix_seconds) || !Array.isArray(d.price)) return null;
    const valid = d.price.filter((v) => typeof v === 'number');
    const nowSec = Math.floor(Date.now() / 1000);
    let currentIdx = d.unix_seconds.findIndex((t) => t >= nowSec);
    if (currentIdx <= 0) currentIdx = d.price.length - 1;
    else currentIdx = currentIdx - 1;
    return {
      biddingZone: bzn,
      unit: d.unit || 'EUR / MWh',
      currentPrice: d.price[currentIdx],
      currentHourUtc: new Date(d.unix_seconds[currentIdx] * 1000).toISOString(),
      minToday: valid.length ? Math.min(...valid) : null,
      maxToday: valid.length ? Math.max(...valid) : null,
      avgToday: valid.length ? Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100 : null,
      ...(includeSeries ? { last12Hours: d.unix_seconds.slice(-12).map((t, i) => ({ utc: new Date(t * 1000).toISOString(), price: d.price[d.price.length - 12 + i] })) } : {}),
    };
  };

  const summarizeSignal = (d) => {
    if (!d || !Array.isArray(d.unix_seconds)) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    let idx = d.unix_seconds.findIndex((t) => t >= nowSec);
    if (idx <= 0) idx = d.unix_seconds.length - 1;
    else idx = idx - 1;
    return {
      timestampUtc: new Date(d.unix_seconds[idx] * 1000).toISOString(),
      shareRenewablePct: d.share?.[idx] ?? null,
      trafficLightSignal: d.signal?.[idx] ?? null,
    };
  };

  const out = {
    source: 'api.energy-charts.info (Fraunhofer ISE)',
    country: country.toUpperCase(),
    fetchedAt: new Date().toISOString(),
    publicPower: pub.status === 'fulfilled' ? summarizePublicPower(pub.value) : { error: pub.reason?.message },
    dayAheadPrice: price.status === 'fulfilled' ? summarizePrice(price.value) : { error: price.reason?.message },
    gridSignal: sig.status === 'fulfilled' ? summarizeSignal(sig.value) : { error: sig.reason?.message },
    renShareForecastPoints: ren.status === 'fulfilled' && Array.isArray(ren.value?.ren_share) ? ren.value.ren_share.slice(-6) : null,
  };
  return mkOk(cacheSet(ck, out));
}

async function handleEnergyDeepIntel(args = {}) {
  const cc = args.country ? String(args.country).toUpperCase().replace(/[^A-Z]/g, '') : '';
  const ds = String(args.dataset || 'all');
  const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));

  const patterns = {
    spine: cc ? `energy:spine:v1:${cc}` : 'energy:spine:v1:*',
    gas_storage: cc ? `energy:gas-storage:v1:${cc}` : 'energy:gas-storage:v1:*',
    ember: cc ? `energy:ember:*:${cc}` : 'energy:ember:*',
    jodi_oil: cc ? `energy:jodi-oil:*:${cc}` : 'energy:jodi-oil:*',
    jodi_gas: cc ? `energy:jodi-gas:*:${cc}` : 'energy:jodi-gas:*',
    iea_stocks: cc ? `energy:iea-oil-stocks:*:${cc}` : 'energy:iea-oil-stocks:*',
    mix: cc ? `energy:mix:*:${cc}` : 'energy:mix:*',
  };
  const selected = ds === 'all' ? Object.keys(patterns) : [ds];
  const out = { source: 'worldmonitor-redis:6381', country: cc || 'GLOBAL', datasets: {} };
  for (const name of selected) {
    const keys = await redisScanKeys(patterns[name], cc ? 10 : limit);
    const items = await redisMGetJson(keys.slice(0, limit));
    out.datasets[name] = { count: items.length, items };
  }
  return mkOk(out);
}

async function handleCortegeDemos(args = {}) {
  const ck = 'cortege:events';
  let data = cacheGet(ck, 120_000);
  if (!data) {
    data = await fetchJson('https://cortege.neru.tv/live/events.json', {}, 9000);
    cacheSet(ck, data);
  }
  const arr = Array.isArray(data?.e) ? data.e : Array.isArray(data) ? data : [];
  const q = String(args.query || '').trim().toLowerCase();
  const hasGeo = typeof args.lat === 'number' && typeof args.lon === 'number';
  const radius = Number(args.radius_km) || 150;
  const limit = Math.min(200, Math.max(1, Number(args.limit) || 50));

  let items = arr.map((e) => {
    const lat = Number(e.lat ?? e.y);
    const lon = Number(e.lng ?? e.lon ?? e.x);
    const dist = hasGeo && Number.isFinite(lat) && Number.isFinite(lon) ? Math.round(haversineKm(args.lat, args.lon, lat, lon) * 10) / 10 : null;
    return { id: e.id, type: e.type, title: e.title || e.name, place: e.place, date: e.date || e.start, lat, lon, ...(dist !== null ? { distanceKm: dist } : {}) };
  });
  if (q) items = items.filter((x) => `${x.title || ''} ${x.place || ''} ${x.type || ''}`.toLowerCase().includes(q));
  if (hasGeo) items = items.filter((x) => x.distanceKm !== null && x.distanceKm <= radius).sort((a, b) => a.distanceKm - b.distanceKm);

  return mkOk({ source: 'cortege.neru.tv', totalAvailable: arr.length, matched: items.length, events: items.slice(0, limit) });
}

async function handleOcindexCrime(args = {}) {
  const raw = readLocalJson(`${DATA_DIR}/ocindex.json`);
  if (!raw || !raw.countries) return mkErr('ocindex.json unavailable');
  const entries = Object.entries(raw.countries).map(([code, v]) => ({ code, ...v }));
  if (args.country) {
    const q = String(args.country).trim().toLowerCase();
    const hits = entries.filter(
      (e) =>
        e.code.toLowerCase() === q ||
        String(e.iso2 || '').toLowerCase() === q ||
        String(e.iso3 || '').toLowerCase() === q ||
        String(e.name || e.country || '').toLowerCase().includes(q)
    );
    return mkOk({ source: raw.sourceName || 'GI-TOC OC-Index', year: raw.year, matched: hits.length, countries: hits });
  }
  const sortBy = String(args.sort_by || 'criminality_desc');
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
  const num = (v) => (typeof v === 'number' ? v : Number(v) || 0);
  entries.sort((a, b) => {
    if (sortBy === 'criminality_asc') return num(a.criminality ?? a.crim) - num(b.criminality ?? b.crim);
    if (sortBy === 'resilience_desc') return num(b.resilience ?? b.res) - num(a.resilience ?? a.res);
    if (sortBy === 'resilience_asc') return num(a.resilience ?? a.res) - num(b.resilience ?? b.res);
    return num(b.criminality ?? b.crim) - num(a.criminality ?? a.crim);
  });
  return mkOk({ source: raw.sourceName || 'GI-TOC OC-Index', year: raw.year, totalCountries: entries.length, sortBy, countries: entries.slice(0, limit) });
}

async function handleLiveAircraftAdsb(args = {}) {
  const mode = String(args.mode || 'military');
  const limit = Math.min(150, Math.max(1, Number(args.limit) || 50));
  const filt = String(args.callsign_or_type || '').trim().toLowerCase();

  let list = [];
  let source = '';
  if (mode === 'local_vrs') {
    source = 'local-virtualradar (127.0.0.1:8082)';
    const d = await fetchJson('http://127.0.0.1:8082/VirtualRadar/AircraftList.json', { headers: { Host: 'exit-matrix.net' } }, 8000);
    list = (d?.acList || []).map((a) => ({
      hex: a.Icao, callsign: (a.Call || '').trim(), reg: a.Reg, type: a.Type, model: a.Mdl,
      lat: a.Lat, lon: a.Long, altFt: a.Alt, speedKt: a.Spd, heading: a.Trak, mil: Boolean(a.Mil),
    }));
  } else if (mode === 'area') {
    if (typeof args.lat !== 'number' || typeof args.lon !== 'number') return mkErr('lat and lon required for area mode');
    const dist = Math.min(250, Math.max(5, Number(args.dist_nm) || 100));
    source = `opendata.adsb.fi/api/v2/lat/${args.lat.toFixed(3)}/lon/${args.lon.toFixed(3)}/dist/${dist}`;
    const d = await fetchJson(`https://opendata.adsb.fi/api/v2/lat/${args.lat.toFixed(3)}/lon/${args.lon.toFixed(3)}/dist/${dist}`, {}, 9000);
    list = (d?.aircraft || d?.ac || []).map((a) => ({
      hex: a.hex, callsign: (a.flight || '').trim(), reg: a.r, type: a.t, desc: a.desc,
      lat: a.lat, lon: a.lon, altFt: a.alt_baro ?? a.alt_geom, speedKt: a.gs, heading: a.track, squawk: a.squawk,
    }));
  } else {
    source = 'opendata.adsb.fi/api/v2/mil';
    const ck = 'adsbfi:mil';
    let d = cacheGet(ck, 30_000);
    if (!d) {
      d = await fetchJson('https://opendata.adsb.fi/api/v2/mil', {}, 9000);
      cacheSet(ck, d);
    }
    list = (d?.ac || d?.aircraft || []).map((a) => ({
      hex: a.hex, callsign: (a.flight || '').trim(), reg: a.r, type: a.t, desc: a.desc,
      lat: a.lat, lon: a.lon, altFt: a.alt_baro ?? a.alt_geom, speedKt: a.gs, heading: a.track, squawk: a.squawk,
    }));
  }
  if (filt) list = list.filter((a) => `${a.callsign || ''} ${a.reg || ''} ${a.type || ''} ${a.desc || ''} ${a.hex || ''}`.toLowerCase().includes(filt));
  return mkOk({ source, mode, total: list.length, aircraft: list.slice(0, limit) });
}

async function handleNoaaBuoysMarine(args = {}) {
  const buoysRaw = readLocalJson(`${DATA_DIR}/buoys.json`);
  const feats = Array.isArray(buoysRaw?.features) ? buoysRaw.features : Array.isArray(buoysRaw) ? buoysRaw : [];
  const hasGeo = typeof args.lat === 'number' && typeof args.lon === 'number';
  const radius = Number(args.radius_km) || 10000;
  const limit = Math.min(150, Math.max(1, Number(args.limit) || 40));

  let buoys = feats.map((f) => {
    const coords = f.geometry?.coordinates || [f.lon, f.lat];
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const dist = hasGeo && Number.isFinite(lat) && Number.isFinite(lon) ? Math.round(haversineKm(args.lat, args.lon, lat, lon)) : null;
    return { ...(f.properties || f), lat, lon, ...(dist !== null ? { distanceKm: dist } : {}) };
  });
  if (hasGeo) buoys = buoys.filter((b) => b.distanceKm !== null && b.distanceKm <= radius).sort((a, b) => a.distanceKm - b.distanceKm);

  const out = { source: 'NOAA NDBC Buoys + EXIT-News Marine', totalBuoys: buoys.length, buoys: buoys.slice(0, limit) };
  if (args.include_marine_weather !== false) {
    try {
      const w = await fetchJson(`${NEWS_BASE}/api/news-intel/weather`, {}, 6000);
      out.marineWeatherBulletins = w?.marine || w?.seewetter || w;
    } catch {}
  }
  return mkOk(out);
}

async function handleEuRoadTraffic(args = {}) {
  const raw = readLocalJson(`${DATA_DIR}/traffic-eu-roads.json`);
  const arr = Array.isArray(raw?.features)
    ? raw.features.map((f) => ({ ...(f.properties || {}), lon: f.geometry?.coordinates?.[0], lat: f.geometry?.coordinates?.[1] }))
    : Array.isArray(raw?.incidents) ? raw.incidents : Array.isArray(raw) ? raw : [];
  const q = String(args.query || '').trim().toLowerCase();
  const limit = Math.min(150, Math.max(1, Number(args.limit) || 40));
  const filtered = q ? arr.filter((x) => JSON.stringify(x).toLowerCase().includes(q)) : arr;
  const out = { source: 'worldmonitor-traffic-eu', totalIncidents: arr.length, matched: filtered.length, incidents: filtered.slice(0, limit) };
  if (args.include_rail !== false) {
    try {
      out.swissRail = await fetchJson(`${CH_RAIL_BASE}/worldmapp/ch-rail`, {}, 5000);
    } catch {}
  }
  return mkOk(out);
}

async function handleRadioAndWebsdr(args = {}) {
  const q = String(args.query || '').trim().toLowerCase();
  const country = String(args.country || '').trim().toLowerCase();
  const limit = Math.min(200, Math.max(1, Number(args.limit) || 80));

  let stations = cacheGet('radio:parsed', 600_000);
  if (!stations) {
    const src = fs.existsSync(RADIO_STATIONS_FILE) ? fs.readFileSync(RADIO_STATIONS_FILE, 'utf8') : '';
    const parsed = [];
    // Parse helper invocations: s('id', 'name', 'url', 'country', 'genre', 'lang'?)
    const callRe = /\bs\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'(?:\s*,\s*'([^']*)')?(?:\s*,\s*'([^']*)')?(?:\s*,\s*'([^']*)')?/g;
    let m;
    while ((m = callRe.exec(src)) !== null) {
      parsed.push({
        id: m[1],
        name: m[2],
        streamUrl: m[3],
        country: m[4] || 'DE',
        genre: m[5] || 'FM',
        language: m[6] || 'de',
      });
    }
    stations = cacheSet('radio:parsed', parsed);
  }
  let list = stations;
  if (country) list = list.filter((s) => String(s.country || '').toLowerCase().includes(country));
  if (q) list = list.filter((s) => JSON.stringify(s).toLowerCase().includes(q));
  return mkOk({
    source: 'EXIT-MATRIX Radio & WebSDR Catalog',
    totalStations: stations.length,
    matched: list.length,
    websdrEndpoint: 'https://exit-matrix.net/websdr/',
    radioRelayBase: 'https://exit-matrix.net/worldmapp/radio/',
    stations: list.slice(0, limit),
  });
}

async function handleNatureBiodiversity(args = {}) {
  const nature = readLocalJson(`${DATA_DIR}/nature.json`);
  const progress = readLocalJson(`${DATA_DIR}/nature-progress.json`);
  const arr = Array.isArray(nature?.features) ? nature.features : Array.isArray(nature?.items) ? nature.items : Array.isArray(nature) ? nature : [];
  const q = String(args.query || '').trim().toLowerCase();
  const limit = Math.min(150, Math.max(1, Number(args.limit) || 40));
  const filtered = q ? arr.filter((x) => JSON.stringify(x).toLowerCase().includes(q)) : arr;
  return mkOk({ source: 'worldmonitor-nature', progress, total: arr.length, matched: filtered.length, items: filtered.slice(0, limit) });
}

async function handleWebcamsLive(args = {}) {
  const pinned = readLocalJson(`${DATA_DIR}/cam-pins.json`);
  const q = String(args.query || '').trim().toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 40));

  const keys = await redisScanKeys('webcam:resp:*', 20);
  const rows = await redisMGetJson(keys.slice(0, 10));
  const seen = new Set();
  const cams = [];
  for (const r of rows) {
    const arr = Array.isArray(r.data?.webcams) ? r.data.webcams : Array.isArray(r.data) ? r.data : [];
    for (const c of arr) {
      const id = String(c.webcamId || c.id || '');
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      cams.push(c);
    }
  }
  const filtered = q ? cams.filter((c) => JSON.stringify(c).toLowerCase().includes(q)) : cams;
  return mkOk({ source: 'Windy Webcams Redis + cam-pins.json', pinnedCams: pinned, totalCached: cams.length, matched: filtered.length, webcams: filtered.slice(0, limit) });
}

async function handleConsumerPrices(args = {}) {
  const cc = args.country ? String(args.country).toLowerCase().replace(/[^a-z]/g, '') : '*';
  const win = String(args.window || '30d');
  const keys = await redisScanKeys(`consumer-prices:*:${cc}*`, 40);
  const prefer = keys.filter((k) => k.includes(win) || !/(7d|30d|90d)$/.test(k));
  const useKeys = (prefer.length ? prefer : keys).slice(0, 20);
  const items = await redisMGetJson(useKeys);
  return mkOk({ source: 'worldmonitor-consumer-prices (Redis)', country: cc, window: win, count: items.length, items });
}

async function handleResilienceIndex(args = {}) {
  if (args.country) {
    const cc = String(args.country).toUpperCase().replace(/[^A-Z]/g, '');
    const keys = [
      `resilience:score:v28:${cc}`,
      `resilience:intervals:v28:${cc}`,
      `resilience:score-trace:v28:${cc}`,
      `resilience:history:v28:${cc}`,
      `resilience:static:v28:${cc}`,
    ];
    const [score, intervals, trace, history, stat] = await redisMGetJson(keys);
    let scoreData = score?.data;
    if (!scoreData) {
      const scanK = await redisScanKeys(`resilience:score:*:${cc}`, 3);
      if (scanK.length) scoreData = (await redisMGetJson(scanK))[0]?.data;
    }
    return mkOk({
      source: 'worldmonitor-resilience (Redis, 196 countries)',
      country: cc,
      score: scoreData,
      intervals: intervals?.data || null,
      scoreTrace: trace?.data || null,
      history: history?.data || null,
      staticProfile: stat?.data || null,
    });
  }
  const sortBy = String(args.sort_by || 'score_asc');
  const limit = Math.min(100, Math.max(1, Number(args.limit) || 25));
  const keys = await redisScanKeys('resilience:score:*', 220);
  const rows = await redisMGetJson(keys);
  const list = rows
    .filter((r) => r.data && typeof r.data === 'object')
    .map((r) => {
      const cc = r.key.split(':').pop();
      const s = r.data.overallScore ?? r.data.score ?? r.data.composite ?? r.data.value ?? null;
      return { country: cc, score: typeof s === 'number' ? Math.round(s * 100) / 100 : s, level: r.data.level || r.data.tier || null, updatedAt: r.data.updatedAt || r.data.timestamp || null };
    })
    .filter((x) => typeof x.score === 'number');
  list.sort((a, b) => (sortBy === 'score_desc' ? b.score - a.score : a.score - b.score));
  return mkOk({ source: 'worldmonitor-resilience (Redis)', totalCountries: list.length, sortBy, countries: list.slice(0, limit) });
}

async function handleSupplyChainDeep(args = {}) {
  const cc = args.country ? String(args.country).toUpperCase().replace(/[^A-Z]/g, '') : '';
  const cp = args.chokepoint ? String(args.chokepoint).toLowerCase().replace(/[^a-z0-9_-]/g, '') : '';
  const limit = Math.min(40, Math.max(1, Number(args.limit) || 15));

  const compactObj = (item) => {
    const raw = item.data;
    if (!raw || typeof raw !== 'object') return item;
    const str = JSON.stringify(raw);
    if (str.length <= 4000) return item;
    if (Array.isArray(raw)) return { key: item.key, count: raw.length, sample: raw.slice(0, 8) };
    const summary = {};
    for (const [k, v] of Object.entries(raw)) {
      if (Array.isArray(v)) summary[k] = { count: v.length, sample: v.slice(0, 5) };
      else if (v && typeof v === 'object' && JSON.stringify(v).length > 1500) summary[k] = { keys: Object.keys(v).slice(0, 12) };
      else summary[k] = v;
    }
    return { key: item.key, summary };
  };

  const out = { source: 'worldmonitor-supply-chain (Redis)' };
  if (cc) {
    const [portsK, expK, vulnK] = await Promise.all([
      redisScanKeys(`supply_chain:portwatch-ports:*:${cc}`, 5),
      redisScanKeys(`supply-chain:exposure:*:${cc}*`, 5),
      redisScanKeys(`supply-chain:vulnerability:*:${cc}*`, 5),
    ]);
    const [ports, exp, vuln] = await Promise.all([redisMGetJson(portsK), redisMGetJson(expK), redisMGetJson(vulnK)]);
    out.country = cc;
    out.portwatchPorts = ports.map(compactObj);
    out.exposure = exp.map(compactObj);
    out.vulnerability = vuln.map(compactObj);
  }
  const cpPattern = cp ? `supply-chain:chokepoint-dependencies:*chokepoint:${cp}*` : 'supply-chain:chokepoint-dependencies:*chokepoint:*';
  const [cpKeys, transitKeys] = await Promise.all([
    redisScanKeys(cpPattern, limit),
    redisScanKeys('supply_chain:transit-summaries:*', 8),
  ]);
  out.chokepointDependencies = (await redisMGetJson(cpKeys.slice(0, limit))).map(compactObj);
  out.transitSummaries = (await redisMGetJson(transitKeys.slice(0, 8))).map(compactObj);
  return mkOk(out);
}

async function handleLlmForecasts(args = {}) {
  const q = String(args.query || '').trim().toLowerCase();
  const kind = String(args.kind || 'all');
  const limit = Math.min(40, Math.max(1, Number(args.limit) || 15));
  const patMap = {
    scenarios: 'forecast:llm-scenarios:*',
    combined: 'forecast:llm-combined:*',
    market_implications: 'forecast:llm-market-implications:*',
  };
  const kinds = kind === 'all' ? Object.keys(patMap) : [kind];
  const out = { source: 'worldmonitor-llm-forecasts (Redis)', forecasts: {} };
  for (const k of kinds) {
    const keys = await redisScanKeys(patMap[k], 50);
    const items = await redisMGetJson(keys);
    const filtered = q ? items.filter((it) => JSON.stringify(it.data).toLowerCase().includes(q)) : items;
    out.forecasts[k] = { total: items.length, matched: filtered.length, items: filtered.slice(0, limit) };
  }
  return mkOk(out);
}

async function handleStoryTracker(args = {}) {
  const q = String(args.query || '').trim().toLowerCase();
  const limit = Math.min(60, Math.max(1, Number(args.limit) || 25));
  const keys = await redisScanKeys('story:track:v1:*', q ? 250 : 80);
  if (!keys.length) return mkOk({ source: 'worldmonitor-story-tracker (Redis)', scanned: 0, matched: 0, stories: [] });
  const hashes = await redisPipeline(keys.map((k) => ['HGETALL', k]), 5000);
  let stories = [];
  for (let i = 0; i < keys.length; i++) {
    const arr = hashes[i];
    if (!Array.isArray(arr) || !arr.length) continue;
    const obj = { id: keys[i].split(':').pop().slice(0, 16) };
    for (let j = 0; j + 1 < arr.length; j += 2) {
      const fv = arr[j + 1];
      obj[arr[j]] = /^\d+(?:\.\d+)?$/.test(fv) ? Number(fv) : fv;
    }
    stories.push(obj);
  }
  if (q) stories = stories.filter((s) => JSON.stringify(s).toLowerCase().includes(q));
  stories.sort((a, b) => (Number(b.mentionCount || 0) - Number(a.mentionCount || 0)) || (Number(b.lastSeen || 0) - Number(a.lastSeen || 0)));
  return mkOk({ source: 'worldmonitor-story-tracker (Redis HASH, 13,500+ tracked stories)', scanned: keys.length, matched: stories.length, stories: stories.slice(0, limit) });
}

async function handleOmniSearch(args = {}) {
  const query = String(args.query || '').trim();
  if (!query) return mkErr('query is required');
  const limit = Math.min(25, Math.max(1, Number(args.limit_per_source) || 8));
  const ql = query.toLowerCase();
  const t0 = Date.now();

  const tasks = {
    exitNews: fetchJson(`${NEWS_BASE}/api/news-intel/search?q=${encodeURIComponent(query)}&limit=${limit}`, {}, 8000).catch(() => null),
    brdmap: fetchJson('https://brdmap.de/events-48h.json', {}, 8000)
      .then((arr) => (Array.isArray(arr) ? arr.filter((e) => JSON.stringify(e).toLowerCase().includes(ql)).slice(0, limit) : []))
      .catch(() => []),
    cortege: handleCortegeDemos({ query, limit })
      .then((r) => r.structuredContent?.events || [])
      .catch(() => []),
    unrestGdelt: fetchJson(`${SOCIAL_BASE}/unrest-events/events?days=7`, {}, 6000)
      .then((d) => (Array.isArray(d?.events) ? d.events.filter((e) => JSON.stringify(e).toLowerCase().includes(ql)).slice(0, limit) : []))
      .catch(() => []),
    ucdpConflicts: fetchJson(`${WM_API_BASE}/api/conflict/v1/list-ucdp-events?public=1`, {}, 7000)
      .then((d) => (Array.isArray(d?.events) ? d.events.filter((e) => JSON.stringify(e).toLowerCase().includes(ql)).slice(0, limit) : []))
      .catch(() => []),
    llmForecasts: handleLlmForecasts({ query, limit: Math.min(limit, 6) })
      .then((r) => r.structuredContent?.forecasts || null)
      .catch(() => null),
    stories: handleStoryTracker({ query, limit })
      .then((r) => r.structuredContent?.stories || [])
      .catch(() => []),
    ocindex: handleOcindexCrime({ country: query })
      .then((r) => r.structuredContent?.countries || [])
      .catch(() => []),
  };
  if (args.include_physics !== false) {
    tasks.sszPhysics = callPeerMcp('ssz', 'tools/call', { name: 'search_physics_corpus', arguments: { query, limit: Math.min(limit, 5) } }, 12000)
      .then((r) => r?.content?.[0]?.text || null)
      .catch(() => null);
  }

  const keys = Object.keys(tasks);
  const vals = await Promise.all(Object.values(tasks));
  const results = {};
  keys.forEach((k, i) => { results[k] = vals[i]; });

  return mkOk({
    omniSearch: query,
    elapsedMs: Date.now() - t0,
    sourcesQueried: keys,
    results,
  });
}

async function handleOmniCountryDossier(args = {}) {
  const cc = String(args.country || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!cc || cc.length !== 2) return mkErr('country must be a 2-letter ISO code (e.g. DE, IT, FR, US, UA)');
  const hours = Math.min(168, Math.max(6, Number(args.hours) || 48));
  const t0 = Date.now();

  const euSet = new Set(['DE', 'AT', 'CH', 'FR', 'IT', 'ES', 'NL', 'BE', 'PL', 'GB', 'NO', 'SE', 'DK', 'FI', 'CZ', 'HU', 'PT', 'GR', 'RO', 'BG', 'SK', 'SI', 'HR', 'IE', 'LT', 'LV', 'EE']);
  const portalMap = { DE: 'deutschland-news', IT: 'italia-news', FR: 'france-news', ES: 'espana-news', CH: 'switzerland-news', US: 'us-news' };

  const [resilience, ocindex, energyEu, powerDe, gasStorage, ports, news, unrest, ucdp, prices] = await Promise.all([
    handleResilienceIndex({ country: cc }).then((r) => r.structuredContent?.score || null).catch(() => null),
    handleOcindexCrime({ country: cc }).then((r) => r.structuredContent?.countries?.[0] || null).catch(() => null),
    euSet.has(cc) ? handleEnergyChartsEu({ country: cc.toLowerCase() }).then((r) => r.structuredContent).catch(() => null) : Promise.resolve(null),
    ['DE', 'AT', 'CH'].includes(cc) ? handlePowerGridDe({}).then((r) => r.structuredContent?.live || null).catch(() => null) : Promise.resolve(null),
    redisMGetJson([`energy:gas-storage:v1:${cc}`]).then((a) => a[0]?.data || null).catch(() => null),
    redisMGetJson([`supply_chain:portwatch-ports:v1:${cc}`]).then((a) => a[0]?.data || null).catch(() => null),
    (portalMap[cc]
      ? fetchJson(`${NEWS_BASE}/api/news-intel/portal/${portalMap[cc]}?hours=${hours}&limit=10`, {}, 7000)
      : fetchJson(`${NEWS_BASE}/api/news-intel/search?q=${encodeURIComponent(cc)}&limit=10`, {}, 7000)
    ).catch(() => null),
    fetchJson(`${SOCIAL_BASE}/unrest-events/events?days=7`, {}, 6000)
      .then((d) => (Array.isArray(d?.events) ? d.events.filter((e) => String(e.country || '').toUpperCase().includes(cc) || JSON.stringify(e).toUpperCase().includes(cc)).slice(0, 10) : []))
      .catch(() => []),
    fetchJson(`${WM_API_BASE}/api/conflict/v1/list-ucdp-events?public=1`, {}, 7000)
      .then((d) => (Array.isArray(d?.events) ? d.events.filter((e) => String(e.country || '').toUpperCase().includes(cc)).slice(0, 10) : []))
      .catch(() => []),
    handleConsumerPrices({ country: cc.toLowerCase() }).then((r) => r.structuredContent?.items?.slice(0, 3) || []).catch(() => []),
  ]);

  return mkOk({
    dossierType: 'EXIT-OMNI-COUNTRY-360',
    country: cc,
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    resilience,
    organizedCrimeIndex: ocindex,
    energyEuropeanGrid: energyEu,
    stromnetzLiveDach: powerDe,
    gasStorage,
    portwatchPorts: ports,
    consumerPrices: prices,
    unrestEventsGdelt: unrest,
    ucdpConflictEvents: ucdp,
    newsIntel: news,
  });
}

async function handleOmniLocationIntel(args = {}) {
  const lat = Number(args.lat);
  const lon = Number(args.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return mkErr('Valid lat (-90..90) and lon (-180..180) required');
  }
  const radiusKm = Math.min(500, Math.max(5, Number(args.radius_km) || 80));
  const distNm = Math.min(250, Math.max(5, Math.round(radiusKm / 1.852)));
  const dLat = radiusKm / 111.32;
  const dLon = radiusKm / (111.32 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)));
  const bbox = [
    Math.max(-180, Math.round((lon - dLon) * 1000) / 1000),
    Math.max(-90, Math.round((lat - dLat) * 1000) / 1000),
    Math.min(180, Math.round((lon + dLon) * 1000) / 1000),
    Math.min(90, Math.round((lat + dLat) * 1000) / 1000),
  ];
  const t0 = Date.now();

  const callGev = (tool, toolArgs) =>
    callPeerMcp('gev', 'tools/call', { name: tool, arguments: toolArgs }, 12000)
      .then((r) => {
        const txt = r?.content?.[0]?.text;
        try { return JSON.parse(txt); } catch { return txt; }
      })
      .catch((e) => ({ unavailable: e.message }));

  const [gevAircraft, gevVessels, gevSats, gevMil, gevTerrain, gevCctv, adsbArea, buoys, cortegeNear] = await Promise.all([
    callGev('aircraft_in_area', { area: { bbox } }),
    callGev('vessels_in_area', { area: { bbox } }),
    callGev('satellites_overhead', { location: { lat, lon } }),
    callGev('find_military_installations', { area: { bbox } }),
    callGev('get_terrain_height', { points: [{ lat, lon }] }),
    args.include_cctv !== false ? callGev('find_cctv_cameras', { area: { bbox } }) : Promise.resolve(null),
    handleLiveAircraftAdsb({ mode: 'area', lat, lon, dist_nm: distNm, limit: 30 }).then((r) => r.structuredContent).catch(() => null),
    handleNoaaBuoysMarine({ lat, lon, radius_km: Math.max(radiusKm, 300), include_marine_weather: false, limit: 8 }).then((r) => r.structuredContent?.buoys || []).catch(() => []),
    handleCortegeDemos({ lat, lon, radius_km: radiusKm, limit: 15 }).then((r) => r.structuredContent?.events || []).catch(() => []),
  ]);

  return mkOk({
    intelType: 'EXIT-OMNI-LOCATION-360',
    coordinates: { lat, lon, radiusKm, bbox },
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    godsEyeView: {
      aircraft: gevAircraft,
      vessels: gevVessels,
      satellitesOverhead: gevSats,
      militaryInstallations: gevMil,
      terrainHeight: gevTerrain,
      cctvCameras: gevCctv,
    },
    worldMap: {
      adsbFiArea: adsbArea,
      nearbyNoaaBuoys: buoys,
      nearbyCortegeDemos: cortegeNear,
    },
  });
}

async function handleFederationStatus() {
  const t0 = Date.now();
  const probe = async (fn) => {
    const s = Date.now();
    try {
      const val = await fn();
      return { ok: true, ms: Date.now() - s, detail: val };
    } catch (e) {
      return { ok: false, ms: Date.now() - s, error: e.message };
    }
  };

  const [gev, ssz, redis, news, stromnetz, energyCharts, social, chRail] = await Promise.all([
    probe(async () => {
      const r = await callPeerMcp('gev', 'tools/list', {}, 6000);
      return { tools: (r?.tools || []).length, endpoint: 'http://127.0.0.1:4173/mcp' };
    }),
    probe(async () => {
      const r = await callPeerMcp('ssz', 'tools/list', {}, 6000);
      return { tools: (r?.tools || []).length, endpoint: 'http://127.0.0.1:8766/mcp' };
    }),
    probe(async () => {
      const n = await redisCmd(['DBSIZE']);
      return { keys: n, port: REDIS_PORT };
    }),
    probe(async () => {
      const h = await fetchJson(`${NEWS_BASE}/api/news-intel/health`, {}, 5000);
      return { sources: h?.stats?.sourcesRegistered, articles: h?.stats?.totalArticles, portals: h?.stats?.portals };
    }),
    probe(async () => {
      const d = await fetchJson('https://stromnetz-live.de/api/live', {}, 6000);
      return { hasLiveData: Boolean(d) };
    }),
    probe(async () => {
      const d = await fetchJson('https://api.energy-charts.info/signal?country=de', {}, 6000);
      return { points: d?.unix_seconds?.length || 0 };
    }),
    probe(async () => {
      const d = await fetchJson(`${SOCIAL_BASE}/unrest-events/events?days=7`, {}, 5000);
      return { events: d?.events?.length || 0 };
    }),
    probe(async () => {
      const d = await fetchJson(`${CH_RAIL_BASE}/worldmapp/ch-rail`, {}, 5000);
      return { ok: Boolean(d) };
    }),
  ]);

  return mkOk({
    federation: 'EXIT-MATRIX WorldMap OMNI-MCP v4.0.0',
    endpoint: 'https://exit-matrix.net/worldmapp/mcp',
    checkedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    mcpServers: {
      worldmapCore: { ok: true, endpoint: 'http://127.0.0.1:46126/mcp', customOmniTools: OMNI_TOOLS.length },
      godsEyeView: gev,
      sszPhysicsRag: ssz,
    },
    dataStoresAndApis: {
      worldmonitorRedis: redis,
      exitNewsIntel: news,
      stromnetzLiveDe: stromnetz,
      energyChartsEu: energyCharts,
      socialUnrestBridge: social,
      swissRailRelay: chRail,
    },
    worldMapModes: [
      '2D', '3D', 'WETTER', 'WINDY', 'RADAR', 'PILZE', 'MAFIA', 'OCX',
      'CORTEGE', 'PROTEST', 'ICE', 'BRD', 'UNREST', 'ROUTE', 'SDR',
      'STROM', 'ENERGY', 'GRID', 'GODSEYE', 'TESSERA', 'WID', 'PULSE',
    ],
  });
}

export async function runOmniTool(name, args) {
  if (isFederatedToolName(name)) return runFederatedTool(name, args);
  switch (name) {
    case 'get_exit_power_grid_de': return handlePowerGridDe(args);
    case 'get_exit_energy_charts_eu': return handleEnergyChartsEu(args);
    case 'get_exit_energy_deep_intel': return handleEnergyDeepIntel(args);
    case 'get_exit_cortege_demos': return handleCortegeDemos(args);
    case 'get_exit_ocindex_crime': return handleOcindexCrime(args);
    case 'get_exit_live_aircraft_adsb': return handleLiveAircraftAdsb(args);
    case 'get_exit_noaa_buoys_marine': return handleNoaaBuoysMarine(args);
    case 'get_exit_eu_road_traffic': return handleEuRoadTraffic(args);
    case 'get_exit_radio_and_websdr': return handleRadioAndWebsdr(args);
    case 'get_exit_nature_biodiversity': return handleNatureBiodiversity(args);
    case 'get_exit_webcams_live': return handleWebcamsLive(args);
    case 'get_exit_consumer_prices': return handleConsumerPrices(args);
    case 'get_exit_resilience_index': return handleResilienceIndex(args);
    case 'get_exit_supply_chain_deep': return handleSupplyChainDeep(args);
    case 'get_exit_llm_forecasts': return handleLlmForecasts(args);
    case 'get_exit_story_tracker': return handleStoryTracker(args);
    case 'get_exit_omni_search': return handleOmniSearch(args);
    case 'get_exit_omni_country_dossier': return handleOmniCountryDossier(args);
    case 'get_exit_omni_location_intel': return handleOmniLocationIntel(args);
    case 'get_exit_federation_status': return handleFederationStatus();
    default: return null;
  }
}

// ============================================================================
// New OMNI Resources, Resource Templates & Prompts
// ============================================================================
export const OMNI_RESOURCES = [
  { uri: 'exit://federation/catalog', name: 'OMNI-MCP Federation Catalog & Health', description: 'Live status of all 3 federated MCPs, Redis 101k keys, EXIT-News 2,482 sources, and 22 WorldMap modes', mimeType: 'application/json' },
  { uri: 'exit://energy/europe-live', name: 'Live European & DE/AT/CH Power Grid', description: 'Combined Stromnetz-Live (DE/AT/CH) + Fraunhofer Energy-Charts (DE/FR/IT/ES) live generation, prices & renewable share', mimeType: 'application/json' },
  { uri: 'exit://unrest/unified-live', name: 'Unified Live Unrest & Conflict Feed', description: 'Combined GDELT Unrest + Cortège EU Demos + BRDMap DE live snapshot', mimeType: 'application/json' },
  { uri: 'exit://aviation/military-live', name: 'Global Military ADS-B Live Snapshot', description: 'Live global military aircraft from ADSB.fi', mimeType: 'application/json' },
  { uri: 'exit://resilience/global-leaderboard', name: 'Global National Resilience Leaderboard', description: 'Top 20 most vulnerable and top 20 most resilient countries from WorldMonitor Redis', mimeType: 'application/json' },
  { uri: 'exit://science/ssz-status', name: 'SSZ Physics & Astrophysics RAG Status', description: 'Live database & corpus inventory from federated SSZ Physics RAG MCP', mimeType: 'application/json' },
];

export const OMNI_RESOURCE_TEMPLATES = [
  { uriTemplate: 'exit://omni-country/{iso2}', name: '360° Sovereign Country Dossier', description: 'Full fused dossier (Resilience, OC-Index, Energy Grid, Gas Storage, Ports, Consumer Prices, Unrest, Conflicts, News) for any ISO-2 country', mimeType: 'application/json' },
  { uriTemplate: 'exit://energy/{country}', name: 'European Country Live Power Grid', description: 'Live Fraunhofer Energy-Charts generation mix, day-ahead price & renewable share for any EU country code (de, fr, it, es, ch, at, nl, pl)', mimeType: 'application/json' },
  { uriTemplate: 'exit://omni-location/{lat},{lon}', name: '360° Geo-Coordinate OSINT Snapshot', description: 'Fused God\'s Eye View + WorldMap OSINT snapshot (aircraft, vessels, satellites, military, terrain, buoys, demos) at lat,lon', mimeType: 'application/json' },
];

export async function readOmniResource(uri) {
  const wrap = (obj) => ({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(obj) }] });
  if (uri === 'exit://federation/catalog') return wrap((await handleFederationStatus()).structuredContent);
  if (uri === 'exit://energy/europe-live') {
    const [de, fr, it, es] = await Promise.all([
      handlePowerGridDe({}).then((r) => r.structuredContent).catch(() => null),
      handleEnergyChartsEu({ country: 'fr' }).then((r) => r.structuredContent).catch(() => null),
      handleEnergyChartsEu({ country: 'it' }).then((r) => r.structuredContent).catch(() => null),
      handleEnergyChartsEu({ country: 'es' }).then((r) => r.structuredContent).catch(() => null),
    ]);
    return wrap({ generatedAt: new Date().toISOString(), dachStromnetz: de, france: fr, italy: it, spain: es });
  }
  if (uri === 'exit://unrest/unified-live') {
    const [gdelt, cortege] = await Promise.all([
      fetchJson(`${SOCIAL_BASE}/unrest-events/events?days=7`, {}, 6000).catch(() => ({ events: [] })),
      handleCortegeDemos({ limit: 40 }).then((r) => r.structuredContent).catch(() => null),
    ]);
    return wrap({ generatedAt: new Date().toISOString(), gdeltCount: gdelt?.events?.length || 0, gdelt: (gdelt?.events || []).slice(0, 40), cortege });
  }
  if (uri === 'exit://aviation/military-live') return wrap((await handleLiveAircraftAdsb({ mode: 'military', limit: 60 })).structuredContent);
  if (uri === 'exit://resilience/global-leaderboard') {
    const [low, high] = await Promise.all([
      handleResilienceIndex({ sort_by: 'score_asc', limit: 20 }).then((r) => r.structuredContent),
      handleResilienceIndex({ sort_by: 'score_desc', limit: 20 }).then((r) => r.structuredContent),
    ]);
    return wrap({ generatedAt: new Date().toISOString(), mostVulnerable: low, mostResilient: high });
  }
  if (uri === 'exit://science/ssz-status') {
    const r = await callPeerMcp('ssz', 'tools/call', { name: 'database_status', arguments: {} }, 10000);
    return wrap({ source: 'SSZ Physics RAG MCP', status: r?.content?.[0]?.text || r });
  }
  const mCountry = uri.match(/^exit:\/\/omni-country\/([A-Za-z]{2})$/);
  if (mCountry) return wrap((await handleOmniCountryDossier({ country: mCountry[1] })).structuredContent);
  const mEnergy = uri.match(/^exit:\/\/energy\/([A-Za-z]{2,3})$/);
  if (mEnergy) return wrap((await handleEnergyChartsEu({ country: mEnergy[1] })).structuredContent);
  const mLoc = uri.match(/^exit:\/\/omni-location\/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
  if (mLoc) return wrap((await handleOmniLocationIntel({ lat: Number(mLoc[1]), lon: Number(mLoc[2]), radius_km: 80 })).structuredContent);
  return null;
}

export const OMNI_PROMPTS = [
  {
    name: 'omni_global_command_briefing',
    description: 'Executive 360° global command briefing combining WorldMap, EXIT-News (2,482 sources), God\'s Eye View OSINT, European Power Grids, Supply Chains, and Resilience Index',
    arguments: [{ name: 'focus', description: 'Optional region or crisis focus (e.g. Europe, Middle East, Energy, Germany)', required: false }],
  },
  {
    name: 'european_energy_grid_watch',
    description: 'Live European electricity & energy security assessment using Stromnetz-Live (DE/AT/CH), Fraunhofer ISE Energy-Charts (EU), Gas Storage, and JODI/IEA energy markets',
    arguments: [{ name: 'country', description: 'Primary ISO-2 country (default DE)', required: false }],
  },
  {
    name: 'geo_coordinate_osint_sweep',
    description: 'Full 360° geospatial OSINT sweep around exact coordinates combining God\'s Eye View (aircraft, vessels, satellites, CCTV, military, fires, terrain) with WorldMap feeds',
    arguments: [
      { name: 'lat', description: 'Latitude', required: true },
      { name: 'lon', description: 'Longitude', required: true },
      { name: 'radius_km', description: 'Radius in km (default 80)', required: false },
    ],
  },
  {
    name: 'astrophysics_and_space_intel_brief',
    description: 'Unified space & astrophysics intelligence brief fusing Skyfield DE421 Astro Reference, God\'s Eye View satellite passes & launches, and SSZ Physics/NICER/ALMA/ESO/Einstein Telescope archives',
    arguments: [{ name: 'topic', description: 'Research or space topic (e.g. neutron stars, gravitational waves, satellite passes)', required: false }],
  },
];

export function buildOmniPrompt(name, args = {}) {
  if (name === 'omni_global_command_briefing') {
    const focus = args.focus ? ` with special focus on ${args.focus}` : '';
    return {
      description: 'OMNI Global Command Briefing',
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Produce a structured 360-degree EXIT-MATRIX OMNI Global Command Briefing${focus}. Use: 1) get_exit_world_snapshot, 2) get_exit_power_grid_de + get_exit_energy_charts_eu, 3) get_exit_unrest_live + get_exit_cortege_demos + get_exit_brdmap_intel, 4) get_exit_live_aircraft_adsb (military) + gev_military_awareness, 5) get_exit_supply_chain_deep + get_exit_resilience_index, 6) get_exit_llm_forecasts. Clearly separate verified official telemetry from OSINT early signals.`,
        },
      }],
    };
  }
  if (name === 'european_energy_grid_watch') {
    const cc = String(args.country || 'DE').toUpperCase();
    return {
      description: `European Energy Grid Watch (${cc})`,
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Generate a live European Energy & Grid Watch focused on ${cc}. Call get_exit_power_grid_de (with include_infrastructure=true if DE/AT/CH), get_exit_energy_charts_eu(country="${cc.toLowerCase()}"), and get_exit_energy_deep_intel(country="${cc}"). Report generation mix (MW & renewable %), spot prices (EUR/MWh), grid stress/signal, gas storage levels, and cross-border risk.`,
        },
      }],
    };
  }
  if (name === 'geo_coordinate_osint_sweep') {
    return {
      description: 'Geo-Coordinate OSINT Sweep',
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Execute a 360° geospatial OSINT sweep at coordinates (${args.lat || 50.11}, ${args.lon || 8.68}) with radius ${args.radius_km || 80} km using get_exit_omni_location_intel, followed by targeted gev_* tools (e.g. gev_get_active_fires, gev_find_infrastructure, gev_get_weather_map) and get_exit_osm_pois. Summarize airspace, maritime, orbital, infrastructure, and civic activity.`,
        },
      }],
    };
  }
  if (name === 'astrophysics_and_space_intel_brief') {
    const topic = args.topic || 'gravitational waves and current orbital/space activity';
    return {
      description: 'Astrophysics & Space Intelligence Brief',
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Synthesize an astrophysics & space intelligence brief on "${topic}" by combining: 1) ssz_search_physics_corpus + ssz_get_einstein_telescope_resources + ssz_search_nicer_archive/ssz_search_alma_archive/ssz_search_eso_archive, 2) get_astro_reference, and 3) gev_get_recent_launches + gev_satellites_overhead.`,
        },
      }],
    };
  }
  return null;
}
