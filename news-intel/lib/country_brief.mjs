/**
 * EXIT-MATRIX Multi-Source Country Intelligence Brief Engine (v1.0)
 * Fuses ALL live server data sources for 2D/3D Map Country Deep Dive ("Lagebilder"):
 *   1. EXIT-News 2,241-source SQLite DB (native portals + multi-language full-text search + event clusters)
 *   2. BRDMap live police / fire / civil-defense / DWD incident stream (for DE)
 *   3. Live Weather, DWD/Severe Warnings, Marine Waves & PEGELONLINE WSV River Gauges
 *   4. WorldMonitor Live APIs (:46125): Country Risk/CII & Sanctions, GDELT Unrest/Protests,
 *      USGS Seismology/Earthquakes, Energy Disruptions, Maritime Warnings, Energy Profile,
 *      Stock Index, Port Activity
 *   5. Verified GI-TOC Organized Crime Index 2025 (on-disk ocindex.json)
 *   6. Client context snapshot (infrastructure exposure, CII, signals)
 *
 * Output matches WorldMonitor GetCountryIntelBriefResponse contract 1:1
 * ({ countryCode, countryName, brief, model, generatedAt, sources, cached })
 * and formats sections for formatIntelBrief() with clickable [1]..[6] citations.
 */

import { existsSync, readFileSync } from 'node:fs';

const WM_API_BASE = process.env.WM_INTERNAL_API_BASE || 'http://127.0.0.1:46125';
const OCINDEX_PATHS = [
  '/opt/worldmonitor/dist/data/ocindex.json',
  '/opt/worldmonitor/public/data/ocindex.json',
  '/opt/worldmonitor/deployment/data/ocindex.json',
];

const COUNTRY_PROFILES = {
  DE: {
    portals: ['german-news', 'berlin-news', 'hessen-news', 'hamburg-news', 'mecklenburg-vorpommern-news', 'stralsund-news'],
    weatherPortal: 'german-news',
    terms: ['Deutschland', 'Germany', 'Berlin', 'Bundestag', 'Bundesregierung', 'München', 'Hamburg', 'Frankfurt', 'NRW', 'Bayern', 'Sachsen'],
    capital: { name: 'Berlin', lat: 52.52, lon: 13.405 },
    iso3: 'DEU',
    brdmap: true,
    seaKeywords: ['nordsee', 'ostsee', 'north sea', 'baltic', 'elbmündung', 'kiel', 'rostock', 'hamburg'],
  },
  IT: {
    portals: ['italia-news', 'sardegna-news', 'torino-news', 'piemonte-news', 'cagliari-news', 'sassari-news', 'olbia-news'],
    weatherPortal: 'italia-news',
    terms: ['Italia', 'Italy', 'Italien', 'Roma', 'Rome', 'Milano', 'Torino', 'Sardegna', 'Napoli', 'Meloni'],
    capital: { name: 'Roma', lat: 41.9028, lon: 12.4964 },
    iso3: 'ITA',
    seaKeywords: ['mediterranean', 'tyrrhenian', 'adriatic', 'sardinia', 'sicily', 'genoa', 'trieste'],
  },
  FR: {
    portals: ['france-news'],
    weatherPortal: 'france-news',
    terms: ['France', 'Frankreich', 'Paris', 'Macron', 'Lyon', 'Marseille', 'Assemblée', 'Élysée'],
    capital: { name: 'Paris', lat: 48.8566, lon: 2.3522 },
    iso3: 'FRA',
    seaKeywords: ['english channel', 'biscay', 'mediterranean', 'marseille', 'le havre', 'calais'],
  },
  ES: {
    portals: ['espana-news'],
    weatherPortal: 'espana-news',
    terms: ['España', 'Spain', 'Spanien', 'Madrid', 'Barcelona', 'Valencia', 'Andalucía', 'Sánchez'],
    capital: { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
    iso3: 'ESP',
    seaKeywords: ['gibraltar', 'alboran', 'balearic', 'canary', 'biscay', 'algeciras', 'barcelona'],
  },
  CH: {
    portals: ['switzerland-news', 'basel-news'],
    weatherPortal: 'switzerland-news',
    terms: ['Schweiz', 'Switzerland', 'Suisse', 'Zürich', 'Basel', 'Bern', 'Genf', 'Bundesrat'],
    capital: { name: 'Bern', lat: 46.948, lon: 7.4474 },
    iso3: 'CHE',
  },
  AT: {
    portals: ['europe-news', 'german-news'],
    terms: ['Österreich', 'Austria', 'Wien', 'Vienna', 'Graz', 'Salzburg', 'Tirol'],
    capital: { name: 'Wien', lat: 48.2082, lon: 16.3738 },
    iso3: 'AUT',
  },
  US: {
    portals: ['us-news'],
    weatherPortal: 'us-news',
    terms: ['United States', 'USA', 'U.S.', 'Washington', 'White House', 'Pentagon', 'Congress', 'New York', 'California', 'Trump'],
    capital: { name: 'Washington D.C.', lat: 38.9072, lon: -77.0369 },
    iso3: 'USA',
    seaKeywords: ['gulf of mexico', 'atlantic', 'pacific', 'uscg', 'norfolk', 'houston'],
  },
  GB: {
    portals: ['europe-news', 'world-news'],
    terms: ['United Kingdom', 'Britain', 'British', 'UK', 'London', 'Großbritannien', 'Westminster', 'Starmer'],
    capital: { name: 'London', lat: 51.5074, lon: -0.1278 },
    iso3: 'GBR',
    seaKeywords: ['english channel', 'north sea', 'dover', 'ukho', 'irish sea'],
  },
  UA: {
    portals: ['konflikte', 'europe-news', 'world-news'],
    terms: ['Ukraine', 'Kyiv', 'Kiew', 'Zelensky', 'Selenskyj', 'Kharkiv', 'Odesa', 'Donetsk', 'Crimea', 'Krim'],
    capital: { name: 'Kyiv', lat: 50.4501, lon: 30.5234 },
    iso3: 'UKR',
    seaKeywords: ['black sea', 'odesa', 'azov', 'kerch', 'crimea'],
  },
  RU: {
    portals: ['konflikte', 'world-news', 'geopolitik'],
    terms: ['Russia', 'Russland', 'Moscow', 'Moskau', 'Kremlin', 'Kreml', 'Putin', 'Siberia'],
    capital: { name: 'Moscow', lat: 55.7558, lon: 37.6173 },
    iso3: 'RUS',
    seaKeywords: ['black sea', 'baltic', 'barents', 'novorossiysk', 'murmansk'],
  },
  PL: {
    portals: ['europe-news', 'world-news'],
    terms: ['Poland', 'Polen', 'Warsaw', 'Warschau', 'Tusk', 'Gdansk', 'Krakow'],
    capital: { name: 'Warsaw', lat: 52.2297, lon: 21.0122 },
    iso3: 'POL',
    seaKeywords: ['baltic', 'gdansk', 'szczecin'],
  },
  IL: {
    portals: ['konflikte', 'world-news', 'geopolitik'],
    terms: ['Israel', 'Tel Aviv', 'Jerusalem', 'IDF', 'Netanyahu', 'Gaza', 'Haifa'],
    capital: { name: 'Jerusalem', lat: 31.7683, lon: 35.2137 },
    iso3: 'ISR',
    seaKeywords: ['eastern mediterranean', 'haifa', 'ashdod', 'red sea', 'eilat'],
  },
  IR: {
    portals: ['konflikte', 'world-news', 'geopolitik', 'energie'],
    terms: ['Iran', 'Tehran', 'Teheran', 'IRGC', 'Hormuz', 'Strait of Hormuz'],
    capital: { name: 'Tehran', lat: 35.6892, lon: 51.389 },
    iso3: 'IRN',
    seaKeywords: ['hormuz', 'persian gulf', 'gulf of oman', 'bandar abbas'],
  },
  CN: {
    portals: ['world-news', 'geopolitik', 'wirtschaft', 'handel'],
    terms: ['China', 'Beijing', 'Peking', 'Shanghai', 'Xi Jinping', 'PLA', 'Shenzhen', 'Taiwan Strait'],
    capital: { name: 'Beijing', lat: 39.9042, lon: 116.4074 },
    iso3: 'CHN',
    seaKeywords: ['south china sea', 'taiwan strait', 'east china sea', 'shanghai', 'ningbo'],
  },
  TW: {
    portals: ['world-news', 'geopolitik', 'konflikte'],
    terms: ['Taiwan', 'Taipei', 'TSMC', 'Taiwan Strait'],
    capital: { name: 'Taipei', lat: 25.033, lon: 121.5654 },
    iso3: 'TWN',
    seaKeywords: ['taiwan strait', 'kaohsiung', 'south china sea'],
  },
  TR: {
    portals: ['world-news', 'europe-news', 'geopolitik'],
    terms: ['Turkey', 'Türkiye', 'Türkei', 'Ankara', 'Istanbul', 'Erdogan', 'Bosporus'],
    capital: { name: 'Ankara', lat: 39.9334, lon: 32.8597 },
    iso3: 'TUR',
    seaKeywords: ['black sea', 'bosphorus', 'dardanelles', 'aegean', 'mediterranean'],
  },
  IN: {
    portals: ['world-news', 'wirtschaft'],
    terms: ['India', 'Indien', 'New Delhi', 'Mumbai', 'Modi', 'Bengaluru'],
    capital: { name: 'New Delhi', lat: 28.6139, lon: 77.209 },
    iso3: 'IND',
    seaKeywords: ['arabian sea', 'bay of bengal', 'indian ocean', 'mumbai'],
  },
  JP: {
    portals: ['world-news', 'wirtschaft', 'katastrophen'],
    terms: ['Japan', 'Tokyo', 'Tokio', 'Osaka', 'Okinawa'],
    capital: { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
    iso3: 'JPN',
    seaKeywords: ['sea of japan', 'pacific', 'tokyo bay', 'okinawa'],
  },
  KR: {
    portals: ['world-news', 'geopolitik', 'wirtschaft'],
    terms: ['South Korea', 'Südkorea', 'Seoul', 'Busan', 'Korean Peninsula'],
    capital: { name: 'Seoul', lat: 37.5665, lon: 126.978 },
    iso3: 'KOR',
    seaKeywords: ['yellow sea', 'korea strait', 'busan'],
  },
  BR: {
    portals: ['world-news', 'klima'],
    terms: ['Brazil', 'Brasilien', 'Brasil', 'Brasília', 'São Paulo', 'Rio de Janeiro', 'Amazon'],
    capital: { name: 'Brasília', lat: -15.7975, lon: -47.8919 },
    iso3: 'BRA',
  },
  NL: {
    portals: ['europe-news', 'world-news'],
    terms: ['Netherlands', 'Niederlande', 'Amsterdam', 'Rotterdam', 'The Hague', 'Den Haag'],
    capital: { name: 'Amsterdam', lat: 52.3676, lon: 4.9041 },
    iso3: 'NLD',
    seaKeywords: ['north sea', 'rotterdam', 'ijmuiden'],
  },
  SE: {
    portals: ['europe-news', 'ostsee-news'],
    terms: ['Sweden', 'Schweden', 'Stockholm', 'Gothenburg', 'Gotland'],
    capital: { name: 'Stockholm', lat: 59.3293, lon: 18.0686 },
    iso3: 'SWE',
    seaKeywords: ['baltic', 'gotland', 'kattegat'],
  },
  DK: {
    portals: ['europe-news', 'ostsee-news'],
    terms: ['Denmark', 'Dänemark', 'Copenhagen', 'Kopenhagen', 'Greenland', 'Grönland'],
    capital: { name: 'Copenhagen', lat: 55.6761, lon: 12.5683 },
    iso3: 'DNK',
    seaKeywords: ['baltic', 'kattegat', 'skagerrak', 'north sea', 'bornholm'],
  },
  NO: {
    portals: ['europe-news', 'energie'],
    terms: ['Norway', 'Norwegen', 'Oslo', 'Bergen', 'Svalbard', 'Equinor'],
    capital: { name: 'Oslo', lat: 59.9139, lon: 10.7522 },
    iso3: 'NOR',
    seaKeywords: ['north sea', 'norwegian sea', 'barents'],
  },
  EG: {
    portals: ['world-news', 'maritim', 'konflikte'],
    terms: ['Egypt', 'Ägypten', 'Cairo', 'Kairo', 'Suez', 'Suez Canal', 'Sinai'],
    capital: { name: 'Cairo', lat: 30.0444, lon: 31.2357 },
    iso3: 'EGY',
    seaKeywords: ['suez', 'red sea', 'mediterranean'],
  },
  YE: {
    portals: ['konflikte', 'maritim', 'world-news'],
    terms: ['Yemen', 'Jemen', 'Houthi', 'Sanaa', 'Aden', 'Bab el-Mandeb', 'Red Sea'],
    capital: { name: 'Sanaa', lat: 15.3694, lon: 44.191 },
    iso3: 'YEM',
    seaKeywords: ['red sea', 'aden', 'bab el-mandeb', 'bab al-mandab'],
  },
  SD: {
    portals: ['konflikte', 'world-news'],
    terms: ['Sudan', 'Khartoum', 'Darfur', 'RSF', 'Port Sudan'],
    capital: { name: 'Khartoum', lat: 15.5007, lon: 32.5599 },
    iso3: 'SDN',
    seaKeywords: ['red sea', 'port sudan'],
  },
  SY: {
    portals: ['konflikte', 'world-news'],
    terms: ['Syria', 'Syrien', 'Damascus', 'Damaskus', 'Aleppo', 'Idlib'],
    capital: { name: 'Damascus', lat: 33.5138, lon: 36.2765 },
    iso3: 'SYR',
  },
  LB: {
    portals: ['konflikte', 'world-news'],
    terms: ['Lebanon', 'Libanon', 'Beirut', 'Hezbollah', 'Hisbollah'],
    capital: { name: 'Beirut', lat: 33.8938, lon: 35.5018 },
    iso3: 'LBN',
  },
  SA: {
    portals: ['world-news', 'energie', 'geopolitik'],
    terms: ['Saudi Arabia', 'Saudi-Arabien', 'Riyadh', 'Riad', 'Aramco', 'Jeddah'],
    capital: { name: 'Riyadh', lat: 24.7136, lon: 46.6753 },
    iso3: 'SAU',
    seaKeywords: ['red sea', 'persian gulf', 'ras tanura'],
  },
  GR: {
    portals: ['europe-news', 'world-news'],
    terms: ['Greece', 'Griechenland', 'Athens', 'Athen', 'Crete', 'Aegean'],
    capital: { name: 'Athens', lat: 37.9838, lon: 23.7275 },
    iso3: 'GRC',
    seaKeywords: ['aegean', 'mediterranean', 'ionian', 'piraeus'],
  },
  CA: {
    portals: ['world-news', 'us-news'],
    terms: ['Canada', 'Kanada', 'Ottawa', 'Toronto', 'Vancouver', 'Montreal', 'Alberta'],
    capital: { name: 'Ottawa', lat: 45.4215, lon: -75.6972 },
    iso3: 'CAN',
  },
  AU: {
    portals: ['world-news'],
    terms: ['Australia', 'Australien', 'Canberra', 'Sydney', 'Melbourne'],
    capital: { name: 'Canberra', lat: -35.2809, lon: 149.13 },
    iso3: 'AUS',
  },
  MX: {
    portals: ['world-news', 'espana-news'],
    terms: ['Mexico', 'Mexiko', 'México', 'Ciudad de México', 'Sheinbaum'],
    capital: { name: 'Mexico City', lat: 19.4326, lon: -99.1332 },
    iso3: 'MEX',
  },
};

function safeDisplayName(lang, code) {
  try {
    const dn = new Intl.DisplayNames([lang], { type: 'region' });
    return dn.of(code) || code;
  } catch {
    return code;
  }
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function parseClientContext(rawContext) {
  const out = { infra: '', stock: '', ciiLine: '', rawSignals: {} };
  if (!rawContext || typeof rawContext !== 'string') return out;
  const lines = rawContext.split(/\r?\n/);
  for (const line of lines) {
    if (line.startsWith('Infrastructure exposure:')) out.infra = line.replace('Infrastructure exposure:', '').trim();
    else if (line.startsWith('Stock index:')) out.stock = line.replace('Stock index:', '').trim();
    else if (line.startsWith('CII:')) out.ciiLine = line.replace('CII:', '').trim();
    else if (line.startsWith('Signals:')) {
      const rest = line.replace('Signals:', '').trim();
      for (const pair of rest.split(',')) {
        const [k, v] = pair.split('=').map(x => x.trim());
        if (k && v != null && Number.isFinite(Number(v))) out.rawSignals[k] = Number(v);
      }
    }
  }
  return out;
}

const SPORTS_NOISE_RE = /\b(volleyball|champions league|bundesliga|fußball|fussball|handball|basketball|eishockey|tennis|formel 1|biathlon|skispringen|serie a|ligue 1|la liga|premier league|nfl|nba|nhl|torwart|trainerwechsel|horoskop|rezept|kantor|campingplatz)\b/i;

export class CountryBriefEngine {
  constructor(db, weather, portalsBySlug) {
    this.db = db;
    this.weather = weather;
    this.portalsBySlug = portalsBySlug;
    this.briefCache = new Map();
    this.globalCache = new Map();
    this.ocIndex = null;
    this._loadOcIndex();
  }

  _loadOcIndex() {
    for (const p of OCINDEX_PATHS) {
      try {
        if (existsSync(p)) {
          this.ocIndex = JSON.parse(readFileSync(p, 'utf8'));
          break;
        }
      } catch {}
    }
  }

  _findOcIndex(code, nameEn) {
    if (!this.ocIndex?.countries) return null;
    const prof = COUNTRY_PROFILES[code];
    if (prof?.iso3 && this.ocIndex.countries[prof.iso3]) {
      return { iso3: prof.iso3, ...this.ocIndex.countries[prof.iso3], year: this.ocIndex.year || 2025 };
    }
    const target = norm(nameEn);
    for (const [iso3, entry] of Object.entries(this.ocIndex.countries)) {
      if (norm(entry.name) === target || norm(entry.slug).replace(/-/g, ' ') === target) {
        return { iso3, ...entry, year: this.ocIndex.year || 2025 };
      }
    }
    return null;
  }

  async _fetchJsonCached(cacheKey, url, ttlMs = 120_000, timeoutMs = 2500) {
    const hit = this.globalCache.get(cacheKey);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'EXIT-CountryBrief/1.0' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return hit?.data || null;
      const data = await res.json();
      this.globalCache.set(cacheKey, { at: Date.now(), data });
      return data;
    } catch {
      return hit?.data || null;
    }
  }

  _collectExitNews(code, nameEn, nameDe, nameNative) {
    const prof = COUNTRY_PROFILES[code];
    const items = [];
    const seen = new Set();
    const seenTitle = new Set();

    const addItem = (a) => {
      if (!a || !a.title) return;
      const key = (a.url || a.title).toLowerCase().slice(0, 140);
      const tNorm = norm(a.title).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 56);
      if (seen.has(key) || (tNorm.length >= 16 && seenTitle.has(tNorm))) return;
      seen.add(key);
      if (tNorm.length >= 16) seenTitle.add(tNorm);
      items.push(a);
    };

    const countryTermsNorm = Array.from(new Set([
      ...(prof?.terms || []),
      nameDe,
      nameEn,
      nameNative,
    ].map(norm).filter(t => t.length >= 3 && t !== norm(code))));

    // 1. Mapped native portals first (strictly relevant to the country!)
    if (prof?.portals?.length) {
      for (const slug of prof.portals.slice(0, 3)) {
        try {
          const r = this.db.queryArticles({ portal: slug, hours: 72, limit: 16 });
          for (const a of (r.items || [])) {
            // For non-country thematic portals (konflikte/europe-news/world-news), require country keyword match!
            if (['konflikte', 'europe-news', 'world-news', 'geopolitik', 'wirtschaft', 'handel', 'energie', 'klima', 'katastrophen', 'maritim', 'ostsee-news'].includes(slug)) {
              const hay = norm(`${a.title} ${a.summary || ''}`);
              if (!countryTermsNorm.some(t => hay.includes(t))) continue;
            }
            addItem(a);
          }
        } catch {}
      }
    }

    // 2. Multi-language keyword search across ALL 2,241 sources / 35,000+ articles
    const searchTerms = Array.from(new Set([
      ...(prof?.terms || []),
      nameDe,
      nameEn,
      nameNative,
    ].filter(x => x && x.length >= 3 && x !== code))).slice(0, 5);

    for (const term of searchTerms) {
      if (items.length >= 42) break;
      try {
        const r = this.db.queryArticles({ q: term, hours: 72, limit: 16 });
        for (const a of (r.items || [])) addItem(a);
      } catch {}
    }

    // Score relevance so national/country-matching intelligence headlines beat sports/hyper-local/off-country noise
    const TIER1_RE = /tagesschau|zdf|spiegel|zeit|faz|sueddeutsche|handelsblatt|deutschlandfunk|ard|mdr|ndr|wdr|rbb|reuters|bbc|ap news|afp|politico|ansa|corriere|repubblica|il sole 24|agi|le monde|le figaro|france24|france info|el pais|el mundo|efe|rts|srf|nzz|dw|guardian|bloomberg|financial times|npr|associated press/i;
    const scoreArticle = (a) => {
      let s = 0;
      const t = norm(a.title || '');
      const hay = norm(`${a.title || ''} ${a.summary || ''}`);
      if (SPORTS_NOISE_RE.test(a.title || '')) s -= 80;
      if (countryTermsNorm.some(term => t.includes(term))) s += 40;
      else if (countryTermsNorm.some(term => hay.includes(term))) s += 15;
      if (TIER1_RE.test(a.source || '')) s += 20;
      const cats = a.categories || [];
      if (cats.some(c => /politik|konflikt|sicherheit|wirtschaft|energie|katastroph|protest|cyber|geopolitik|klima|maritim/i.test(c))) s += 12;
      // Recency bonus (0..10)
      const ageH = a.publishedAt ? Math.max(0, (Date.now() - Date.parse(a.publishedAt)) / 3600000) : 48;
      s += Math.max(0, 10 - ageH / 7.2);
      return s;
    };

    items.sort((a, b) => scoreArticle(b) - scoreArticle(a));

    // Category breakdown across matched articles
    const catCounts = {};
    for (const a of items) {
      for (const c of (a.categories || [])) {
        catCounts[c] = (catCounts[c] || 0) + 1;
      }
    }

    // Event clusters for primary native portal (if country has a dedicated regional portal)
    let clusters = [];
    if (prof?.portals?.[0] && !['konflikte', 'europe-news', 'world-news'].includes(prof.portals[0])) {
      try {
        clusters = this.db.queryClusters({ portal: prof.portals[0], hours: 72, limit: 5 }) || [];
      } catch {}
    }

    return { items, catCounts, clusters, searchTerms };
  }

  async buildCountryBrief(rawCode, rawLang = 'de', rawContext = '') {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) {
      return { countryCode: code, countryName: code, brief: '', model: 'exit-intel-fusion-v1', generatedAt: Date.now(), sources: [] };
    }
    const langBase = String(rawLang || 'de').toLowerCase().split('-')[0];
    const lang = ['de', 'it', 'fr', 'es', 'en'].includes(langBase) ? langBase : 'de';

    const cacheKey = `${code}:${lang}`;
    const cached = this.briefCache.get(cacheKey);
    if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
      return { ...cached.payload, cached: true };
    }

    const nameEn = safeDisplayName('en', code);
    const nameDe = safeDisplayName('de', code);
    const nameLocal = safeDisplayName(lang, code);
    const prof = COUNTRY_PROFILES[code] || null;
    const clientCtx = parseClientContext(rawContext);

    // 1. Synchronous local SQLite & OC-Index reads (<15ms)
    const exitNews = this._collectExitNews(code, nameEn, nameDe, nameLocal);
    const oc = this._findOcIndex(code, nameEn);
    const brdItems = prof?.brdmap ? (this.db.queryBrdmap({ hours: 48, limit: 35 }) || []) : [];

    // 2. Parallel async live data fusion (WorldMonitor APIs + Weather/Marine/DWD/PEGELONLINE)
    const wxPortal = prof?.weatherPortal ? this.portalsBySlug.get(prof.weatherPortal) : null;
    const weatherPromise = wxPortal?.weather
      ? this.weather.getFullWeather(wxPortal.weather).catch(() => null)
      : (prof?.capital
          ? this.weather.getFullWeather({ place: prof.capital.name, lat: prof.capital.lat, lon: prof.capital.lon }).catch(() => null)
          : Promise.resolve(null));

    const [
      riskData,
      energyData,
      stockData,
      portData,
      unrestAll,
      quakesAll,
      energyDisruptAll,
      maritimeAll,
      wxData,
    ] = await Promise.all([
      this._fetchJsonCached(`risk:${code}`, `${WM_API_BASE}/api/intelligence/v1/get-country-risk?country_code=${code}`, 120_000, 2200),
      this._fetchJsonCached(`energy:${code}`, `${WM_API_BASE}/api/intelligence/v1/get-country-energy-profile?country_code=${code}`, 600_000, 2200),
      this._fetchJsonCached(`stock:${code}`, `${WM_API_BASE}/api/market/v1/get-country-stock-index?country_code=${code}`, 300_000, 2200),
      this._fetchJsonCached(`port:${code}`, `${WM_API_BASE}/api/intelligence/v1/get-country-port-activity?country_code=${code}`, 300_000, 2200),
      this._fetchJsonCached('global:unrest', `${WM_API_BASE}/api/unrest/v1/list-unrest-events`, 180_000, 2500),
      this._fetchJsonCached('global:quakes', `${WM_API_BASE}/api/seismology/v1/list-earthquakes`, 180_000, 2500),
      this._fetchJsonCached('global:energy-disrupt', `${WM_API_BASE}/api/supply-chain/v1/list-energy-disruptions`, 300_000, 2500),
      this._fetchJsonCached('global:maritime', `${WM_API_BASE}/api/maritime/v1/list-navigational-warnings`, 300_000, 2500),
      weatherPromise,
    ]);

    // Match global WorldMonitor feeds strictly to this country
    const matchTerms = Array.from(new Set([
      nameEn, nameDe, nameLocal,
      ...(prof?.terms || []),
    ].map(norm).filter(t => t.length >= 3)));

    const matchCountryText = (txt) => {
      const h = norm(txt);
      return matchTerms.some(t => h.includes(t));
    };

    const countryUnrest = ((unrestAll && unrestAll.events) || []).filter(e =>
      norm(e.country) === norm(nameEn) || matchCountryText(`${e.country || ''} ${e.city || ''} ${e.title || ''}`)
    );

    const countryQuakes = ((quakesAll && quakesAll.earthquakes) || []).filter(q => {
      if (matchCountryText(q.place)) return true;
      if (prof?.capital && q.location && typeof q.location.latitude === 'number') {
        return haversineKm(prof.capital.lat, prof.capital.lon, q.location.latitude, q.location.longitude) <= 550;
      }
      return false;
    });

    const countryEnergyDisrupt = ((energyDisruptAll && energyDisruptAll.events) || []).filter(e =>
      matchCountryText(`${e.assetId || ''} ${e.shortDescription || ''} ${(e.affectedCountries || []).join(' ')}`)
    );

    const seaTerms = [...(prof?.seaKeywords || []), norm(nameEn), norm(nameDe)].filter(t => t.length >= 4);
    const countryMaritime = ((maritimeAll && maritimeAll.warnings) || []).filter(w => {
      const h = norm(`${w.area || ''} ${w.title || ''} ${w.text || ''} ${w.description || ''}`);
      return seaTerms.some(t => h.includes(t));
    });

    // Build clickable sources list (max 6 — WorldMonitor client caps at 6)
    const sources = [];
    const seenSrcUrl = new Set();
    const pushSource = (title, source, url, publishedAt = '') => {
      if (!title || !url || !/^https?:\/\//i.test(url)) return null;
      if (seenSrcUrl.has(url) || sources.length >= 6) return null;
      seenSrcUrl.add(url);
      sources.push({
        title: String(title).replace(/\s+/g, ' ').trim().slice(0, 180),
        source: String(source || 'EXIT-News').trim().slice(0, 80),
        url,
        publishedAt: publishedAt || new Date().toISOString(),
      });
      return sources.length; // 1-indexed citation number
    };

    // Reserve top 4-5 citations for real country-matched EXIT-News headlines (diverse sources)
    const usedPubs = new Set();
    const topNewsCited = [];
    for (const a of exitNews.items) {
      if (topNewsCited.length >= 4) break;
      const pubKey = norm(a.source || '');
      if (usedPubs.has(pubKey) && exitNews.items.length > 6) continue;
      const idx = pushSource(a.title, a.source, a.url, a.publishedAt);
      if (idx) {
        usedPubs.add(pubKey);
        topNewsCited.push({ item: a, idx });
      }
    }
    // Fill up to 4 even if same source
    if (topNewsCited.length < 4) {
      for (const a of exitNews.items) {
        if (topNewsCited.length >= 4) break;
        const idx = pushSource(a.title, a.source, a.url, a.publishedAt);
        if (idx) topNewsCited.push({ item: a, idx });
      }
    }

    // Add 1 citation for BRDMap or top Unrest or Earthquake if present
    let brdCite = null;
    if (brdItems.length > 0 && sources.length < 5) {
      brdCite = pushSource(
        `BRDMap Live-Lagebild Deutschland (${brdItems.length} aktuelle Einsätze/48h)`,
        'BRDMap · Polizei/Feuerwehr/DWD',
        'https://brdmap.de/dashboard/',
        brdItems[0]?.publishedAt || new Date().toISOString(),
      );
    } else if (countryUnrest.length > 0 && countryUnrest[0]?.sourceUrls?.[0] && sources.length < 5) {
      pushSource(
        countryUnrest[0].title || `${nameLocal} Unrest Event`,
        'GDELT Unrest',
        countryUnrest[0].sourceUrls[0],
      );
    } else if (countryQuakes.length > 0 && countryQuakes[0]?.sourceUrl && sources.length < 5) {
      pushSource(
        `M${countryQuakes[0].magnitude} ${countryQuakes[0].place}`,
        'USGS Seismology',
        countryQuakes[0].sourceUrl,
      );
    }

    // Add OC-Index 2025 citation as slot #6 (or #5)
    let ocCite = null;
    if (oc) {
      ocCite = pushSource(
        `OC-Index ${oc.year} — ${oc.name}: ${oc.criminality}/10 criminality; ${oc.resilience}/10 resilience`,
        'GI-TOC — Global Organized Crime Index',
        `https://ocindex.net/country/${oc.slug}`,
        `${oc.year}-01-01T00:00:00Z`,
      );
    }

    const isDe = lang === 'de';
    const isIt = lang === 'it';
    const isFr = lang === 'fr';
    const isEs = lang === 'es';

    const L = (de, en, it = en, fr = en, es = en) =>
      isDe ? de : isIt ? it : isFr ? fr : isEs ? es : en;

    const cii = riskData?.cii || null;
    const ciiScore = cii?.combinedScore;
    const ciiTrendRaw = String(cii?.trend || '').toLowerCase();
    const ciiTrend = ciiTrendRaw.includes('rising')
      ? L('steigend ↑', 'rising ↑', 'in aumento ↑', 'en hausse ↑', 'en aumento ↑')
      : ciiTrendRaw.includes('falling')
        ? L('fallend ↓', 'falling ↓', 'in calo ↓', 'en baisse ↓', 'en descenso ↓')
        : L('stabil →', 'stable →', 'stabile →', 'stable →', 'estable →');

    // === SECTION 1: SITUATION NOW ===
    const sitLines = [];
    const fmtDec = (v) => String(v).replace('.', ',');
    const wxQuick = wxData?.current ? (wxData.current.temp ?? wxData.current.tempC ?? wxData.current.temperature) : null;
    const overviewBits = [];
    if (ciiScore != null) overviewBits.push(`CII ${ciiScore}/100 (${ciiTrend})`);
    if (exitNews.items.length > 0) overviewBits.push(`${exitNews.items.length} EXIT-News (72h)`);
    if (countryUnrest.length > 0) overviewBits.push(`${countryUnrest.length} GDELT-${L('Unruhen', 'Unrest')}`);
    if (brdItems.length > 0) overviewBits.push(`${brdItems.length} BRDMap-${L('Einsätze', 'Incidents')}`);
    if (countryQuakes.length > 0) overviewBits.push(`${countryQuakes.length} USGS-${L('Beben', 'Quakes')}`);
    if (countryEnergyDisrupt.length > 0) overviewBits.push(`${countryEnergyDisrupt.length} ${L('Energie-Störungen', 'Energy Disruptions')}`);
    if (wxQuick != null) overviewBits.push(`${wxData.place?.split('·')[0]?.trim() || prof?.capital?.name || nameLocal} ${fmtDec(wxQuick)}°C${wxData.warnings?.length ? ` (${wxData.warnings.length} ${L('Warnungen', 'Warnings')})` : ''}`);
    if (oc) overviewBits.push(`OC-Index ${fmtDec(oc.criminality)}/10`);
    if (overviewBits.length > 0) {
      sitLines.push(`• **${L('Gesamtlage (Multi-Quellen)', 'Multi-Source Snapshot', 'Quadro multi-fonte', 'Synthèse multi-sources', 'Resumen multifuente')}:** ${overviewBits.join(' · ')}`);
    }

    if (topNewsCited.length > 0) {
      for (const { item, idx } of topNewsCited) {
        const cleanTitle = String(item.title || '').replace(/\s+/g, ' ').trim();
        const srcName = item.source ? ` (${item.source})` : '';
        sitLines.push(`• ${cleanTitle}${srcName} [${idx}]`);
      }
    } else if (countryUnrest.length > 0) {
      for (const ev of countryUnrest.slice(0, 3)) {
        sitLines.push(`• ${ev.title || ev.city || nameLocal} (GDELT · ${ev.severity || 'active'})`);
      }
    } else {
      sitLines.push(`• ${L(
        `Aktuell keine eskalierenden Einzelmeldungen für ${nameLocal} in den letzten 72h im EXIT-News-Index; strukturelle Risiko- und Infrastrukturdaten sind aktiv.`,
        `No escalating country-specific headlines for ${nameLocal} in the past 72h; structural risk and infrastructure feeds remain active.`,
        `Nessuna notizia critica specifica per ${nameLocal} nelle ultime 72h; i flussi strutturali e di rischio sono attivi.`,
        `Aucune actualité critique spécifique pour ${nameLocal} au cours des 72 dernières heures ; les flux structurels et de risque restent actifs.`,
        `Sin noticias críticas específicas para ${nameLocal} en las últimas 72h; los flujos estructurales y de riesgo siguen activos.`
      )}`);
    }

    if (exitNews.clusters.length > 0) {
      const topCluster = exitNews.clusters.find(c => !SPORTS_NOISE_RE.test(c.title || ''));
      if (topCluster?.title) {
        sitLines.push(`• **${L('Bestätigter Schwerpunkt (Multi-Quellen-Dossier)', 'Corroborated Multi-Source Cluster', 'Dossier multi-fonte', 'Dossier multi-sources', 'Dossier multifuente')}:** ${topCluster.title} (${topCluster.articleCount || topCluster.sourcesCount || 2}+ ${L('Quellen', 'sources', 'fonti', 'sources', 'fuentes')})`);
      }
    }

    // === SECTION 2: WHAT THIS MEANS FOR <COUNTRY> ===
    const impLines = [];
    if (ciiScore != null) {
      const comp = cii.components || {};
      impLines.push(`• **CII / ${L('Stabilitätslage', 'Instability Index', 'Indice di instabilità', 'Indice d’instabilité', 'Índice de inestabilidad')}:** ${ciiScore}/100 (${ciiTrend}) — ${L('Unruhen', 'Unrest', 'Disordini', 'Troubles', 'Disturbios')}: ${comp.ciiContribution ?? 0}, ${L('Konflikt', 'Conflict', 'Conflitto', 'Conflit', 'Conflicto')}: ${comp.geoConvergence ?? 0}, ${L('Militär', 'Military', 'Militare', 'Militaire', 'Militar')}: ${comp.militaryActivity ?? 0}, Info: ${comp.newsActivity ?? 0}${riskData?.sanctionsCount ? ` · ${L('Sanktionseinträge', 'Sanctions entries', 'Sanzioni', 'Sanctions', 'Sanciones')}: ${riskData.sanctionsCount}` : ''}`);
    }

    // Live Multi-Domain Signal Fusion Summary
    const activeDomainBits = [];
    if (exitNews.items.length > 0) activeDomainBits.push(`${exitNews.items.length} EXIT-News (72h)`);
    if (countryUnrest.length > 0) activeDomainBits.push(`${countryUnrest.length} ${L('GDELT-Proteste/Unruhen', 'GDELT unrest events', 'eventi GDELT', 'événements GDELT', 'eventos GDELT')}`);
    if (countryQuakes.length > 0) {
      const maxM = Math.max(...countryQuakes.map(q => Number(q.magnitude || 0)));
      activeDomainBits.push(`${countryQuakes.length} ${L('Erdbeben', 'earthquakes', 'terremoti', 'séismes', 'terremotos')} (max M${maxM.toFixed(1)})`);
    }
    if (countryMaritime.length > 0) activeDomainBits.push(`${countryMaritime.length} ${L('See-/Navigationswarnungen', 'maritime warnings', 'avvisi marittimi', 'avis maritimes', 'avisos marítimos')}`);
    if (countryEnergyDisrupt.length > 0) activeDomainBits.push(`${countryEnergyDisrupt.length} ${L('Energie-Störungen', 'energy disruptions', 'interruzioni energetiche', 'perturbations énergétiques', 'interrupciones energéticas')}`);
    if (brdItems.length > 0) activeDomainBits.push(`${brdItems.length} BRDMap-${L('Einsätze (48h)', 'incidents (48h)')}`);
    if (activeDomainBits.length > 0) {
      impLines.push(`• **${L('Erfasste Live-Signale', 'Active Live Signals', 'Segnali live rilevati', 'Signaux live détectés', 'Señales en vivo detectadas')}:** ${activeDomainBits.join(' · ')}`);
    }

    // BRDMap detail block for Germany
    if (brdItems.length > 0) {
      const brdCats = {};
      for (const b of brdItems) {
        const c = b.category || b.categories?.[0] || 'Einsatz';
        brdCats[c] = (brdCats[c] || 0) + 1;
      }
      const topCats = Object.entries(brdCats).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}: ${v}`).join(', ');
      const newestBrd = brdItems[0]?.title ? ` — ${L('Aktuell', 'Latest')}: ${String(brdItems[0].title).slice(0, 110)}` : '';
      impLines.push(`• **BRDMap (${L('Polizei / Feuerwehr / Katastrophenschutz', 'Police / Fire / Civil Defense')}):** ${brdItems.length} ${L('Meldungen (48h)', 'reports (48h)')} (${topCats})${newestBrd}${brdCite ? ` [${brdCite}]` : ''}`);
    }

    // Infrastructure, Energy, Ports & Stock Market
    if (clientCtx.infra) {
      impLines.push(`• **${L('Kritische Infrastruktur', 'Critical Infrastructure', 'Infrastrutture critiche', 'Infrastructures critiques', 'Infraestructura crítica')}:** ${clientCtx.infra}`);
    }
    if (energyData && (energyData.coalShare != null || energyData.gasShare != null || energyData.renewShare != null || energyData.nuclearShare != null)) {
      const parts = [];
      if (energyData.renewShare != null) parts.push(`${L('Erneuerbare', 'Renewables', 'Rinnovabili', 'Renouvelables', 'Renovables')} ${Number(energyData.renewShare).toFixed(1)}%`);
      if (energyData.gasShare != null) parts.push(`Gas ${Number(energyData.gasShare).toFixed(1)}%`);
      if (energyData.coalShare != null) parts.push(`${L('Kohle', 'Coal', 'Carbone', 'Charbon', 'Carbón')} ${Number(energyData.coalShare).toFixed(1)}%`);
      if (energyData.nuclearShare != null) parts.push(`${L('Kernkraft', 'Nuclear', 'Nucleare', 'Nucléaire', 'Nuclear')} ${Number(energyData.nuclearShare).toFixed(1)}%`);
      if (parts.length) impLines.push(`• **${L('Energiemix', 'Energy Mix', 'Mix energetico', 'Mix énergétique', 'Mix energético')}:** ${parts.join(' · ')}`);
    }
    if (stockData?.available && stockData.indexName) {
      const pctNum = Number(stockData.weekChangePercent);
      const pctStr = Number.isFinite(pctNum)
        ? `${pctNum >= 0 ? '+' : ''}${pctNum.toFixed(2).replace(/\.00$/, '')}%`
        : String(stockData.weekChangePercent || '').endsWith('%') ? stockData.weekChangePercent : `${stockData.weekChangePercent}%`;
      impLines.push(`• **${L('Leitindex / Finanzmarkt', 'Benchmark Market', 'Indice di borsa', 'Indice boursier', 'Índice bursátil')}:** ${stockData.indexName} ${stockData.price} (${pctStr} ${L('Woche', 'week', 'settimana', 'semaine', 'semana')})`);
    } else if (clientCtx.stock) {
      impLines.push(`• **${L('Leitindex / Finanzmarkt', 'Benchmark Market', 'Indice di borsa', 'Indice boursier', 'Índice bursátil')}:** ${clientCtx.stock}`);
    }
    if (portData?.ports?.length) {
      const pTop = portData.ports.slice(0, 3).map(p => `${p.name || p.portName || p.id}${p.congestionLevel ? ` (${p.congestionLevel})` : ''}`).join(', ');
      if (pTop) impLines.push(`• **${L('Hafen- & Seeverkehrsstatus', 'Port & Maritime Activity', 'Attività portuale', 'Activité portuaire', 'Actividad portuaria')}:** ${pTop}`);
    }

    // === SECTION 3: KEY RISKS ===
    const riskLines = [];
    if (countryUnrest.length > 0) {
      const topU = countryUnrest.slice(0, 2).map(e => `${e.city || e.country}: ${e.title || e.eventType}`).join(' · ');
      const evLabel = countryUnrest.length === 1
        ? L('aktives Ereignis', 'active event', 'evento attivo', 'événement actif', 'evento activo')
        : L('aktive Ereignisse', 'active events', 'eventi attivi', 'événements actifs', 'eventos activos');
      riskLines.push(`• **${L('Proteste & Unruhen (GDELT)', 'Unrest & Protests (GDELT)', 'Proteste e disordini', 'Manifestations et troubles', 'Protestas y disturbios')}:** ${countryUnrest.length} ${evLabel} — ${topU}`);
    }
    if (countryEnergyDisrupt.length > 0) {
      riskLines.push(`• **${L('Energie-/Versorgungsrisiko', 'Energy Disruption Risk', 'Rischio energetico', 'Risque énergétique', 'Riesgo energético')}:** ${countryEnergyDisrupt[0].shortDescription || countryEnergyDisrupt[0].assetId}`);
    }
    if (countryQuakes.length > 0) {
      const q0 = countryQuakes[0];
      riskLines.push(`• **${L('Seismische Aktivität (USGS)', 'Seismic Activity (USGS)', 'Attività sismica', 'Activité sismique', 'Actividad sísmica')}:** M${q0.magnitude} — ${q0.place} (${L('Tiefe', 'depth', 'profondità', 'profondeur', 'profundidad')} ${Math.round(q0.depthKm || 0)} km)`);
    }
    if (wxData) {
      const warns = wxData.warnings || [];
      if (warns.length > 0) {
        const wNames = warns.slice(0, 3).map(w => w.event || w.headline || w.title).filter(Boolean).join(' · ');
        riskLines.push(`• **${L('Amtliche Wetter-/Unwetterwarnungen', 'Official Weather Warnings', 'Allerte meteo ufficiali', 'Alertes météo officielles', 'Alertas meteorológicas oficiales')}:** ${warns.length} ${L('aktiv', 'active', 'attive', 'actives', 'activas')}${wNames ? ` — ${wNames}` : ''}`);
      }
      if (wxData.pegel?.length) {
        const highPegel = wxData.pegel.filter(g => g.ok && g.valueCm != null).slice(0, 3);
        if (highPegel.length) {
          riskLines.push(`• **PEGELONLINE WSV (${L('Pegelstände', 'River Gauges')}):** ${highPegel.map(g => `${g.name}: ${g.valueCm} cm`).join(' · ')}`);
        }
      }
    }
    if (oc) {
      const deltaStr = oc.variation != null ? `${oc.variation >= 0 ? '+' : ''}${Number(oc.variation).toFixed(2)}` : 'n/a';
      riskLines.push(`• **GI-TOC OC-Index ${oc.year}:** ${L('Kriminalität', 'Criminality', 'Criminalità', 'Criminalité', 'Criminalidad')} ${oc.criminality}/10 (${L('Rang', 'Rank', 'Rango', 'Rang', 'Rango')} ${oc.rank}/${oc.rankTotal}, Δ ${deltaStr}) · ${L('Resilienz', 'Resilience', 'Resilienza', 'Résilience', 'Resiliencia')} ${oc.resilience}/10 (${L('Rang', 'Rank', 'Rango', 'Rang', 'Rango')} ${oc.resilienceRank}/${oc.rankTotal})${ocCite ? ` [${ocCite}]` : ''}`);
    }
    if (!riskLines.length) {
      riskLines.push(`• ${L(
        `Keine akuten Hochrisiko-Anomalien (Erdbeben, Energie-Ausfälle, Unruhen) für ${nameLocal} in den aktuellen Live-Feeds gemeldet.`,
        `No acute high-risk anomalies (seismology, energy disruptions, unrest) reported for ${nameLocal} in current live feeds.`
      )}`);
    }

    // === SECTION 4: OUTLOOK (NEXT 24H / 48H / 72H) ===
    const wxCurrent = wxData?.current || null;
    const tempVal = wxCurrent ? (wxCurrent.temp ?? wxCurrent.tempC ?? wxCurrent.temperature) : null;
    const windVal = wxCurrent ? (wxCurrent.windKmh ?? wxCurrent.wind ?? wxCurrent.windSpeed) : null;
    const wxSummary = (wxCurrent && tempVal != null)
      ? `${wxData.place || prof?.capital?.name || nameLocal}: ${tempVal}°C${windVal != null ? `, ${L('Wind', 'Wind', 'Vento', 'Vent', 'Viento')} ${windVal} km/h` : ''}${wxData.marine?.waveHeightM != null ? `, ${L('Welle', 'Wave', 'Onda', 'Vague', 'Ola')} ${wxData.marine.waveHeightM} m` : ''}`
      : null;

    const outlook24 = wxSummary
      ? L(
          `Wetter-/Umweltlage (${wxSummary}); fortlaufendes Monitoring von ${exitNews.items.length} EXIT-News-Meldungen und Live-Kartenfeeds.`,
          `Weather/environment (${wxSummary}); continuous monitoring across ${exitNews.items.length} EXIT-News items and live map feeds.`,
          `Meteo/ambiente (${wxSummary}); monitoraggio continuo su ${exitNews.items.length} notizie EXIT-News e feed live.`,
          `Météo/environnement (${wxSummary}) ; suivi continu de ${exitNews.items.length} dépêches EXIT-News et flux carte.`,
          `Clima/entorno (${wxSummary}); seguimiento continuo de ${exitNews.items.length} noticias EXIT-News y flujos en vivo.`
        )
      : L(
          `Fortlaufende Auswertung von ${exitNews.items.length} länderspezifischen Meldungen, GDELT-Unruhen (${countryUnrest.length}) und Live-Sensoren.`,
          `Continuous tracking across ${exitNews.items.length} country-matched reports, GDELT unrest (${countryUnrest.length}), and live sensors.`
        );

    const outlook48 = L(
      `Beobachtung von Trendänderungen beim CII (${ciiScore != null ? `${ciiScore}/100, ${ciiTrend}` : 'aktiv'}), Energie-/Handelskorridoren und amtlichen Warnlagen.`,
      `Track shifts in CII (${ciiScore != null ? `${ciiScore}/100, ${ciiTrend}` : 'active'}), energy/trade corridors, and official advisories.`,
      `Monitoraggio delle variazioni CII (${ciiScore != null ? `${ciiScore}/100, ${ciiTrend}` : 'attivo'}), corridoi energetici e allerte ufficiali.`,
      `Suivi des évolutions du CII (${ciiScore != null ? `${ciiScore}/100, ${ciiTrend}` : 'actif'}), corridors énergétiques et alertes officielles.`,
      `Seguimiento de cambios del CII (${ciiScore != null ? `${ciiScore}/100, ${ciiTrend}` : 'activo'}), corredores energéticos y alertas oficiales.`
    );

    const outlook72 = L(
      `Abgleich neuer Multi-Quellen-Cluster aus 2.241 RSS/Atom-Quellen mit 2D/3D-Kartenlayern (Konflikte, Proteste, Schiffs-/Flugverkehr, Klima).`,
      `Cross-check emerging multi-source clusters from 2,241 RSS/Atom feeds against 2D/3D map layers (conflicts, protests, maritime/air traffic, climate).`,
      `Verifica incrociata dei nuovi cluster da 2.241 fonti con i layer 2D/3D (conflitti, proteste, traffico marittimo/aereo, clima).`,
      `Recoupement des nouveaux clusters issus de 2 241 sources avec les couches 2D/3D (conflits, manifestations, trafic maritime/aérien, climat).`,
      `Cruce de nuevos clústeres de 2.241 fuentes con las capas 2D/3D (conflictos, protestas, tráfico marítimo/aéreo, clima).`
    );

    // === SECTION 5: WATCH ITEMS ===
    const watchBits = [
      `EXIT-News (${exitNews.items.length} ${L('Treffer/72h aus 2.241 Quellen', 'matches/72h across 2,241 sources')})`,
      `GDELT Unrest (${countryUnrest.length})`,
      `USGS Quakes (${countryQuakes.length})`,
      `Maritime (${countryMaritime.length})`,
      ...(brdItems.length ? [`BRDMap (${brdItems.length})`] : []),
      ...(wxData ? [`Open-Meteo/DWD/Marine`] : []),
      ...(oc ? [`GI-TOC OC-Index ${oc.year}`] : []),
    ];

    const brief = [
      'SITUATION NOW',
      ...sitLines,
      '',
      `WHAT THIS MEANS FOR ${nameLocal.toUpperCase()}`,
      ...(impLines.length ? impLines : [`• ${L('Laufende Datenerfassung über WorldMonitor- und EXIT-News-Feeds aktiv.', 'Ongoing collection active across WorldMonitor and EXIT-News feeds.')}`]),
      '',
      'KEY RISKS',
      ...riskLines,
      '',
      'OUTLOOK',
      `NEXT 24H: ${outlook24}`,
      `NEXT 48H: ${outlook48}`,
      `NEXT 72H: ${outlook72}`,
      '',
      'WATCH ITEMS',
      watchBits.join(' · '),
    ].join('\n');

    const payload = {
      countryCode: code,
      countryName: nameLocal || nameEn,
      brief,
      model: 'exit-intel-fusion-v1 (2241-sources+WM-APIs+Weather+BRDMap+OCIndex)',
      generatedAt: Date.now(),
      sources,
      cached: false,
    };

    this.briefCache.set(cacheKey, { at: Date.now(), payload });
    return payload;
  }
}
