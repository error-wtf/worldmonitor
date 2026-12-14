// osm-serve.mjs — OSM relay (port 46133): Nominatim search + Overpass POIs, cached.
// Keyless, free (OSM ODbL). Retry chain across Overpass instances.
import { readFileSync } from 'node:fs';
import http from 'node:http';

const UA = 'WorldMonitor/1.0 (https://exit-matrix.net; mail@error.wtf)';
const OVERPASS_HOSTS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://lambert.openstreetmap.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const cache = new Map(); // key -> {at, body}

function cacheGet(key, maxAgeMs) {
  const e = cache.get(key);
  if (e && Date.now() - e.at < maxAgeMs) return e.body;
  return null;
}
function cacheSet(key, body) {
  cache.set(key, { at: Date.now(), body });
  if (cache.size > 200) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
}

async function fetchWithTimeout(url, opts = {}, ms = 30000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
  } finally { clearTimeout(t); }
}

// wget-Adapter: node-fetch wird von Overpass-Endpunkten geflamed (504 nach wenigen
// Sekunden), wget mit identischer Query laeuft durch (bewiesen 2026-10-08).
import { execFile } from 'child_process';
function wgetOverpass(host, query, timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile('wget', ['-qO-', '--timeout=' + String(Math.round((timeoutMs || 290000) / 1000)), '--header=Accept: application/json',
      '--user-agent=WorldMonitor/1.0', '--post-data=data=' + query, host],
      { maxBuffer: 128 * 1024 * 1024, timeout: 310000 }, (err, stdout) => {
        if (err) { reject(new Error(`${host}: ${String(err.message || err).slice(0, 80)}`)); return; }
        try { resolve(JSON.parse(stdout)); } catch { reject(new Error(`${host}: non-json`)); }
      }, { timeout: (timeoutMs || 290000) + 8000, killSignal: 'SIGKILL' }) // LOCAL-PATCH r37k: harter execFile-Deadline gegen Zombie-wgets (mail.ru-Stalls);
  });
}
async function overpassQuery(query, opts = {}) {
  const hosts = opts.hosts || OVERPASS_HOSTS;
  const timeoutMs = opts.timeoutMs;
  let lastErr = null;
  for (const host of hosts) {
    try {
      return await wgetOverpass(host, query, timeoutMs);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('all overpass hosts failed');
}


// Wikidata SPARQL fallback (zuverlaessig wenn Overpass-Dispatcher ueberlastet).
// WD_CLASS_MAP: profile -> QID (instance-of-Klasse)
const WD_CLASS_MAP = {
  power:    null,        // wd hat keine direkte Klasse mit P625 — Overpass only
  nuclear:  'Q134447',   // nuclear power plant
  airports: 'Q62447',    // international airport
  dams:     'Q12323',    // dam
  ports:    'Q44782',   // seaport
  military: 'Q245016',   // military base
  hospitals:'Q16917',    // hospital
  refugee:  null,
  stadiums:   'Q483110', // stadium (14k)
  radio:      'Q14350', // radio broadcaster (28k)
  lighthouses:'Q39715', // lighthouse (wd 0, overpass gut befuellt)
  shopping:   'Q11315',  // shopping mall (wd-Test lief 0? q132310; Q11315 = shopping mall weit gefasst)
  research:   'Q31855', // research institute? (wd? fallback)
  antennas:   'Q1440300', // broadcast antenna (388)
};

async function wikidataQuery(qid, limit = 300) {
  const q = `SELECT ?item ?itemLabel ?coord WHERE {
    ?item wdt:P31/wdt:P279* wd:${qid} .
    ?item wdt:P625 ?coord .
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,de,fr,it,es". }
  } LIMIT ${limit}`;
  const url = 'https://query.wikidata.org/sparql?' + new URLSearchParams({ query: q, format: 'json' }).toString();
  const r = await fetchWithTimeout(url, {}, 90000);
  if (!r.ok) throw new Error(`wikidata ${r.status}`);
  const d = await r.json();
  return (d.results?.bindings || []).map(b => {
    const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord.value) || [];
    return { lat: +m[2], lon: +m[1], name: b.itemLabel?.value || '' };
    // Q-Code-Namen (Item ohne nutzbaren Label) sind fuer die Anzeige unbrauchbar:
  }).filter(e => e.lat && e.lon && e.name && !/^Q\d+$/.test(e.name));
}

// POI-Profile: curated Overpass-Abfragen (global relevant, begrenzt)
const POI_PROFILES = {
  power: {
    label: 'Kraftwerke',
    query: '[out:json][timeout:120];(node["power"="plant"]["name"];);out center 120;',
  },
  hospitals: {
    label: 'Krankenhaeuser',
    // Nur NAMENSCHEMA-Krankenhaeuser: unbenannte Objekte waeren nutzlose Punkte.
    // Global-Scan (ohne BBox) brechen oeffentliche Overpass-Instanzen nach
    // ~300s ab (rc:8, bewiesen 26.10.) -> 7 Kontinent-Chunks, dedupe via id.
    query: '[out:json][timeout:240];(node["amenity"="hospital"][name](BBOX);way["amenity"="hospital"][name](BBOX););out center 1500;',
    bboxes: [
      [35, -10, 72, 40],     // Europa
      [12, 35, 42, 63],      // Naher Osten
      [-35, -18, 37, 52],    // Afrika
      [-11, 45, 55, 180],    // Asien
      [7, -180, 72, -50],    // Nordamerika
      [-56, -82, 13, -34],   // Suedamerika
      [-48, 110, -10, 180],  // Ozeanien
    ],
  },
  refugee: {
    label: 'Fluechtlingslager',
    query: '[out:json][timeout:120];(node["social_facility"~"shelter|refugee"];node["amenity"="refugee_camp"];);out center 200;',
  },
  military: {
    label: 'Militaer-Basen',
    query: '[out:json][timeout:120];(way["military"="base"];way["landuse"="military"]["military"!="no"];);out center 300;',
  },
  airports: {
    label: 'Flughaefen',
    query: '[out:json][timeout:120];(node["aeroway"="aerodrome"]["aerodrome:type"!="military"];way["aeroway"="aerodrome"]["aerodrome:type"!="military"];);out center 300;',
  },
  ports: {
    label: 'Haefen',
    query: '[out:json][timeout:120];(node["man_made"="pier"]["seamark:type"];way["harbour"];way["man_made"="quay"];);out center 250;',
  },
  dams: {
    label: 'Staudaemme',
    query: '[out:json][timeout:120];(node["waterway"="dam"];way["waterway"="dam"];node["power"="generator"]["generator:source"="hydro"];way["power"="generator"]["generator:source"="hydro"];);out center 250;',
  },
  nuclear: {
    label: 'Nuklearanlagen',
    query: '[out:json][timeout:120];(node["power"="plant"]["plant:source"="nuclear"];way["power"="plant"]["plant:source"="nuclear"];node["military"="nuclear_site"];way["military"="nuclear_site"];);out center 120;',
  },
  stadiums: {
    label: 'Stadien',
    query: '[out:json][timeout:120];(node["leisure"="stadium"];way["leisure"="stadium"];);out center 200;',
  },
  radio: {
    label: 'Rundfunkstationen',
    query: '[out:json][timeout:120];(node["building"="radio_studio"];way["building"="radio_studio"];node["man_made"="mast"]["man_made:mast"="radio"];way["man_made"="mast"]["man_made:mast"="radio"];);out center 200;',
  },
  shopping: {
    label: 'Einkaufszentren',
    query: '[out:json][timeout:120];(node["shop"="mall"];way["shop"="mall"];);out center 200;',
  },
  lighthouses: {
    label: 'Leuchttürme',
    query: '[out:json][timeout:120];(node["man_made"="lighthouse"];way["man_made"="lighthouse"];);out center 250;',
  },
  universities: {
    label: 'Universitäten',
    query: '[out:json][timeout:120];(node["amenity"="university"];);out center 250;',
  },
  research: {
    label: 'Forschungsinstitute',
    query: '[out:json][timeout:120];(node["amenity"="research_institute"];node["building"="government"]["government"="research"];);out center 200;',
  },
  pipelines: {
    label: 'Pipelines (Öl/Gas)',
    query: '[out:json][timeout:120];(way["man_made"="pipeline"]["substance"~"oil|gas|lng"];);out center 200;',
  },
  border: {
    label: 'Grenzübergänge',
    query: '[out:json][timeout:120];(node["barrier"="border_control"];way["barrier"="border_control"];);out center 250;',
  },

};

async function fetchProfile(profile) {
  try {
    // 28.10. (Lino: 'nicht alle krankenhaeuser weltweit'): hospitals kommt
    // aus dem vollstaendigen seed (seed-hospitals-full.mjs, rekursive
    // subdivision) als statische datei — die alten 7-chunks mit out center
    // 1500 + [name]-filter schnitten still ~80% weg.
    if (profile === 'hospitals') {
      try {
        const full = JSON.parse(readFileSync('/opt/worldmonitor/deployment/data/hospitals-full.json', 'utf8'));
        if (full.hospitals && full.hospitals.length > 0) {
          return {
            label: POI_PROFILES.hospitals.label,
            count: full.hospitals.length,
            elements: full.hospitals.map(h => ({
              id: h.id,
              lat: h.lat,
              lon: h.lon,
              name: h.name || POI_PROFILES.hospitals.label,
              kind: 'hospitals',
              source: 'overpass',
              extra: { beds: h.beds || '', country: h.country || '' },
            })),
          };
        }
      } catch (eHF) {
        console.warn('[osm-serve] hospitals fast-path miss:', eHF.message);
        // fallthrough: live-overpass wie gehabt
      }
    }
    const spec = POI_PROFILES[profile];
    const rawQueries = spec.bboxes
      ? spec.bboxes.map(b => spec.query.replace(/BBOX/g, b.join(',')))
      : [spec.query];
    const seen = new Set();
    let rawElements = [];
    for (const q of rawQueries) {
      const data = await overpassQuery(q);
      for (const e of (data.elements || [])) {
        const key = `${e.type}/${e.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rawElements.push(e);
      }
    }
    const elements = rawElements.map(e => ({
      id: `${e.type}/${e.id}`,
      lat: e.lat ?? e.center?.lat,
      lon: e.lon ?? e.center?.lon,
      name: e.tags?.name || e.tags?.['name:en'] || e.tags?.operator || POI_PROFILES[profile].label,
      kind: profile,
      source: 'overpass',
      extra: {
        source: e.tags?.['power:source'] || e.tags?.['plant:source'] || e.tags?.operator || '',
        capacity: e.tags?.['plant:output:electricity'] || '',
        country: e.tags?.['addr:country'] || e.tags?.['is_in:country_code'] || '',
      },
    })).filter(e => e.lat && e.lon);
    if (elements.length) return { label: POI_PROFILES[profile].label, count: elements.length, elements };
    throw new Error('overpass empty');
  } catch (e) {
    // Wikidata-Fallback: ohne OSM-Tags, aber reliable
    const qid = WD_CLASS_MAP[profile];
    if (!qid) throw e;
    const rows = await wikidataQuery(qid);
    return {
      label: POI_PROFILES[profile].label,
      count: rows.length,
      elements: rows.map(r => ({
        id: 'wd/' + r.name,
        lat: r.lat, lon: r.lon,
        name: r.name, kind: profile, source: 'wikidata',
        extra: {},
      })),
    };
  }
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('Access-Control-Allow-Origin', 'https://exit-matrix.net');

  if (u.pathname === '/status') {
    return send(res, 200, { ok: true, hosts: OVERPASS_HOSTS.length, cached: cache.size });
  }

  // /search?q=... — Nominatim (1 req/s policy: aggressive cache)
  if (u.pathname === '/search') {
    const q = (u.searchParams.get('q') || '').trim();
    if (q.length < 3) return send(res, 200, { results: [] });
    const ck = 'nom:' + q.toLowerCase();
    const hit = cacheGet(ck, 6 * 3600 * 1000);
    if (hit) return send(res, 200, hit);
    try {
      const r = await fetchWithTimeout(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=de&q=${encodeURIComponent(q)}`,
        {}, 20000);
      if (!r.ok) return send(res, 502, { error: `nominatim ${r.status}` });
      const j = await r.json();
      const out = j.map(x => ({ name: x.name || x.display_name.split(',')[0], display: x.display_name, lat: +x.lat, lon: +x.lon, type: x.type, class: x.class, importance: x.importance }));
      cacheSet(ck, { results: out });
      return send(res, 200, { results: out });
    } catch (e) {
      return send(res, 502, { error: e.message });
    }
  }

  // /pois?profile=power|hospitals|... — Overpass mit Retry-Kette, 6h cache
  if (u.pathname === '/pois') {
    const profile = u.searchParams.get('profile') || 'power';
    if (!POI_PROFILES[profile]) return send(res, 400, { error: 'unknown profile', available: Object.keys(POI_PROFILES) });
    const ck = 'poi:' + profile;
    const hit = cacheGet(ck, 6 * 3600 * 1000);
    if (hit) return send(res, 200, hit);
    try {
      const out = await fetchProfile(profile);
      const body = { generatedAt: Date.now(), profile, ...out };
      if ((out.elements || []).length > 0) cacheSet(ck, body); // keine leeren Antworten 6h cachen
      else console.log("pois: profile", profile, "empty — not cached, client can retry");
      return send(res, 200, body);
    } catch (e) {
      return send(res, 503, { error: e.message });
    }
  }


  // /interpreter — generischer Overpass-Passthrough (r37e, GEV OSM-Orte).
  // Nur loopback (server.listen 127.0.0.1); GEV sanitized + cached selbst
  // (24h RAM / 7d Disk) und rate-limited — hier nur Retry-Kette + Cache.
  let ovInFlight = 0;
  if (u.pathname === '/interpreter') {
    let q = u.searchParams.get('data') || '';
    if (!q && req.method === 'POST') {
      let body = '';
      await new Promise((resolve) => {
        let size = 0;
        req.on('data', (c) => { size += c.length; if (size > 262144) { resolve(); req.destroy(); } else body += c; });
        req.on('end', resolve); req.on('error', resolve);
      });
      if (body.startsWith('data=')) { try { q = decodeURIComponent(body.slice(5).replace(/\+/g, ' ')); } catch { q = ''; } }
      else q = body;
    }
    q = (q || '').trim();
    if (q.length < 10 || q.length > 100000) return send(res, 400, { error: 'query size out of range' });
    const ck = 'ov:' + q.slice(0, 4000);
    const hit = cacheGet(ck, 6 * 3600 * 1000);
    if (hit) return send(res, 200, hit);
    if (ovInFlight >= 3) return send(res, 503, { error: 'busy' });
    ovInFlight++;
    try {
      // Interaktiv: schnelle Spiegel zuerst, kurzes wget-Timeout (GEV bricht
      // bei 22s ab — worst case 2x15s). /pois bleibt unveraendert (290s/5 Hosts).
      const out = await overpassQuery(q, {
        hosts: ['https://lambert.openstreetmap.de/api/interpreter', 'https://overpass-api.de/api/interpreter'],
        timeoutMs: 15000,
      });
      if ((out.elements || []).length > 0) cacheSet(ck, out);
      return send(res, 200, out);
    } catch (e) {
      return send(res, 503, { error: e.message });
    } finally {
      ovInFlight--;
    }
  }


  // /adsb/aircraft.json — VRS acList -> dump1090 (r37f, GEV Local ADS-B).
  // Quelle: Linos VRS-Tunnel 8082 (Feed 10 = Antenne+adsb.lol, ~13k ac).
  // GEV-Regeln erfuellt: loopback, Pfad endet aircraft.json, kein Query.
  if (u.pathname === '/adsb/aircraft.json') {
    const ck = 'adsb:vrs';
    const hit = cacheGet(ck, 3000);
    if (hit) return send(res, 200, hit);
    try {
      const r = await fetchWithTimeout('http://127.0.0.1:8082/VirtualRadar/AircraftList.json', {}, 8000);
      if (!r.ok) return send(res, 502, { error: 'vrs ' + r.status });
      const vrs = await r.json();
      const nowSec = Math.floor(Date.now() / 1000);
      const nowMs = nowSec * 1000;
      const aircraft = [];
      for (const a of (vrs.acList || [])) {
        if (typeof a.Lat !== 'number' || typeof a.Long !== 'number') continue;
        const seen = a.PosTime ? Math.min(300, Math.max(0, (nowMs - a.PosTime) / 1000)) : 90;
        aircraft.push({
          hex: String(a.Icao || '').replace(/^[~]/, '').toLowerCase(),
          flight: a.Reg || a.Call || undefined,
          r: a.Reg || undefined,
          t: a.CTyp || undefined,
          lat: a.Lat,
          lon: a.Long,
          alt_baro: a.Gnd === true ? 'ground' : (typeof a.Alt === 'number' ? a.Alt : undefined),
          gs: typeof a.Spd === 'number' ? a.Spd : undefined,
          track: typeof a.Trak === 'number' ? a.Trak : undefined,
          baro_rate: typeof a.VRate === 'number' ? a.VRate : undefined,
          squawk: a.Sqk || undefined,
          seen: seen,
          seen_pos: seen,
        });
      }
      const out = { now: nowSec, aircraft };
      if (aircraft.length > 0) cacheSet(ck, out);
      return send(res, 200, out);
    } catch (e) {
      return send(res, 502, { error: e.message });
    }
  }

  send(res, 404, { error: 'not found' });
});

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' });
  res.end(body);
}

server.listen(46133, '127.0.0.1', () => console.log('osm-serve on 46133 (nominatim+overpass, retry-chain)'));
