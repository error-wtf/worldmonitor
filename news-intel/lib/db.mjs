/**
 * Unified SQLite (WAL + FTS5) Storage & Query Engine for EXIT-MATRIX News Intelligence.
 * Uses Node.js 24 built-in `node:sqlite` (zero native compile dependencies).
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export class NewsDB {
  constructor(dbPath = '/var/lib/worldmonitor/exit-news.sqlite3') {
    mkdirSync(dirname(dbPath), { recursive: true });
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA busy_timeout = 8000;');
    this.db.exec('PRAGMA temp_store = MEMORY;');
    this.db.exec('PRAGMA cache_size = -16000;'); // 16MB cache
    this._statsCache = null;
    this._statsCacheAt = 0;
    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sources_state (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        ok INTEGER NOT NULL DEFAULT 0,
        http_status INTEGER,
        item_count INTEGER NOT NULL DEFAULT 0,
        last_checked_at TEXT,
        last_success_at TEXT,
        last_failure_at TEXT,
        latency_ms INTEGER,
        error TEXT DEFAULT '',
        consecutive_failures INTEGER NOT NULL DEFAULT 0,
        quality_score REAL NOT NULL DEFAULT 1.0
      );

      CREATE TABLE IF NOT EXISTS articles (
        id TEXT PRIMARY KEY,
        url TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        title_de TEXT,
        summary TEXT DEFAULT '',
        source_id TEXT NOT NULL,
        source_name TEXT NOT NULL,
        source_type TEXT DEFAULT 'media',
        lang TEXT DEFAULT 'de',
        country TEXT DEFAULT 'DE',
        regions TEXT DEFAULT '[]',
        portals TEXT DEFAULT '[]',
        categories TEXT DEFAULT '[]',
        published_at TEXT NOT NULL,
        published_ts INTEGER NOT NULL,
        event_at TEXT,
        fetched_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        is_republished INTEGER NOT NULL DEFAULT 0,
        brdmap_url TEXT,
        brdmap_state TEXT,
        brdmap_city TEXT,
        lat REAL,
        lon REAL,
        severity INTEGER DEFAULT 1,
        verification TEXT DEFAULT 'MEDIA_REPORT',
        cluster_id TEXT,
        relevance REAL DEFAULT 1.0
      );

      CREATE INDEX IF NOT EXISTS idx_articles_pub ON articles(published_ts DESC);
      CREATE INDEX IF NOT EXISTS idx_articles_source ON articles(source_id, published_ts DESC);
      CREATE INDEX IF NOT EXISTS idx_articles_cluster ON articles(cluster_id);
      CREATE INDEX IF NOT EXISTS idx_articles_brdmap_state ON articles(brdmap_state, published_ts DESC);

      CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
        id UNINDEXED,
        title,
        summary,
        source_name,
        regions,
        categories,
        tokenize = 'unicode61 remove_diacritics 2'
      );

      CREATE TABLE IF NOT EXISTS clusters (
        cluster_id TEXT PRIMARY KEY,
        canonical_title TEXT NOT NULL,
        summary TEXT DEFAULT '',
        first_seen_ts INTEGER NOT NULL,
        last_seen_ts INTEGER NOT NULL,
        source_count INTEGER NOT NULL DEFAULT 1,
        article_count INTEGER NOT NULL DEFAULT 1,
        sources_json TEXT DEFAULT '[]',
        regions_json TEXT DEFAULT '[]',
        portals_json TEXT DEFAULT '[]',
        categories_json TEXT DEFAULT '[]',
        max_severity INTEGER DEFAULT 1,
        lead_url TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_clusters_last ON clusters(last_seen_ts DESC);

      CREATE TABLE IF NOT EXISTS situation_reports (
        slug TEXT PRIMARY KEY,
        generated_at TEXT NOT NULL,
        report_json TEXT NOT NULL,
        prev_digest TEXT,
        digest TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS weather_cache (
        cache_key TEXT PRIMARY KEY,
        updated_at INTEGER NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS system_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    this._stmts = {
      upsertSource: this.db.prepare(`
        INSERT INTO sources_state (id, name, ok, http_status, item_count, last_checked_at, last_success_at, last_failure_at, latency_ms, error, consecutive_failures, quality_score)
        VALUES (@id, @name, @ok, @http_status, @item_count, @last_checked_at,
          CASE WHEN @ok = 1 THEN @last_checked_at ELSE NULL END,
          CASE WHEN @ok = 0 THEN @last_checked_at ELSE NULL END,
          @latency_ms, @error,
          CASE WHEN @ok = 1 THEN 0 ELSE 1 END,
          @quality_score)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          ok = CASE
            WHEN excluded.ok = 1 THEN 1
            WHEN sources_state.ok = 1 AND sources_state.item_count > 0 AND sources_state.consecutive_failures < 1 THEN 1
            ELSE 0
          END,
          http_status = excluded.http_status,
          item_count = CASE WHEN excluded.ok = 1 THEN excluded.item_count ELSE sources_state.item_count END,
          last_checked_at = excluded.last_checked_at,
          last_success_at = CASE WHEN excluded.ok = 1 THEN excluded.last_checked_at ELSE sources_state.last_success_at END,
          last_failure_at = CASE WHEN excluded.ok = 0 THEN excluded.last_checked_at ELSE sources_state.last_failure_at END,
          latency_ms = excluded.latency_ms,
          error = CASE
            WHEN excluded.ok = 1 THEN ''
            WHEN sources_state.ok = 1 AND sources_state.item_count > 0 AND sources_state.consecutive_failures < 1 THEN ''
            ELSE excluded.error
          END,
          consecutive_failures = CASE WHEN excluded.ok = 1 THEN 0 ELSE sources_state.consecutive_failures + 1 END,
          quality_score = excluded.quality_score
      `),
      upsertArticle: this.db.prepare(`
        INSERT INTO articles (
          id, url, title, title_de, summary, source_id, source_name, source_type,
          lang, country, regions, portals, categories,
          published_at, published_ts, event_at, fetched_at, updated_at,
          is_republished, brdmap_url, brdmap_state, brdmap_city, lat, lon,
          severity, verification, cluster_id, relevance
        ) VALUES (
          @id, @url, @title, @title_de, @summary, @source_id, @source_name, @source_type,
          @lang, @country, @regions, @portals, @categories,
          @published_at, @published_ts, @event_at, @fetched_at, @updated_at,
          @is_republished, @brdmap_url, @brdmap_state, @brdmap_city, @lat, @lon,
          @severity, @verification, @cluster_id, @relevance
        )
        ON CONFLICT(url) DO UPDATE SET
          summary = CASE WHEN length(excluded.summary) > length(articles.summary) THEN excluded.summary ELSE articles.summary END,
          regions = excluded.regions,
          portals = excluded.portals,
          categories = excluded.categories,
          updated_at = excluded.updated_at,
          cluster_id = COALESCE(excluded.cluster_id, articles.cluster_id),
          severity = MAX(articles.severity, excluded.severity),
          relevance = MAX(articles.relevance, excluded.relevance),
          brdmap_url = COALESCE(excluded.brdmap_url, articles.brdmap_url)
      `),
      getArticleRowid: this.db.prepare('SELECT rowid FROM articles WHERE id = ?'),
      sameFts: this.db.prepare(`SELECT 1 AS ok FROM articles_fts
        WHERE rowid=? AND id IS ? AND title IS ? AND summary IS ? AND source_name IS ? AND regions IS ? AND categories IS ?`),
      deleteFtsRowid: this.db.prepare('DELETE FROM articles_fts WHERE rowid = ?'),
      insertFtsRowid: this.db.prepare(`
        INSERT INTO articles_fts (rowid, id, title, summary, source_name, regions, categories)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `),
      upsertCluster: this.db.prepare(`
        INSERT INTO clusters (cluster_id, canonical_title, summary, first_seen_ts, last_seen_ts, source_count, article_count, sources_json, regions_json, portals_json, categories_json, max_severity, lead_url)
        VALUES (@cluster_id, @canonical_title, @summary, @first_seen_ts, @last_seen_ts, @source_count, @article_count, @sources_json, @regions_json, @portals_json, @categories_json, @max_severity, @lead_url)
        ON CONFLICT(cluster_id) DO UPDATE SET
          canonical_title = excluded.canonical_title,
          summary = CASE WHEN length(excluded.summary) > length(clusters.summary) THEN excluded.summary ELSE clusters.summary END,
          first_seen_ts = MIN(clusters.first_seen_ts, excluded.first_seen_ts),
          last_seen_ts = MAX(clusters.last_seen_ts, excluded.last_seen_ts),
          source_count = excluded.source_count,
          article_count = excluded.article_count,
          sources_json = excluded.sources_json,
          regions_json = excluded.regions_json,
          portals_json = excluded.portals_json,
          categories_json = excluded.categories_json,
          max_severity = MAX(clusters.max_severity, excluded.max_severity),
          lead_url = excluded.lead_url
      `),
    };
  }

  recordSourceHealth(rec) {
    this._stmts.upsertSource.run({
      id: rec.id,
      name: rec.name,
      ok: rec.ok ? 1 : 0,
      http_status: rec.httpStatus ?? null,
      item_count: rec.itemCount ?? 0,
      last_checked_at: rec.checkedAt || new Date().toISOString(),
      latency_ms: rec.latencyMs ?? null,
      error: String(rec.error || '').slice(0, 240),
      quality_score: rec.qualityScore ?? (rec.ok ? 1.0 : 0.2),
    });
  }

  upsertArticlesBatch(rows) {
    if (!rows.length) return 0;
    let count = 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        const existed = this._stmts.getArticleRowid.get(r.id);
        this._stmts.upsertArticle.run(r);
        const cur = existed || this._stmts.getArticleRowid.get(r.id);
        if (cur?.rowid != null) {
          if (existed && this._stmts.sameFts.get(cur.rowid, r.id, r.title, r.summary || '', r.source_name, r.regions, r.categories)) {
            count++;
            continue;
          }
          if (existed) this._stmts.deleteFtsRowid.run(cur.rowid);
          this._stmts.insertFtsRowid.run(cur.rowid, r.id, r.title, r.summary || '', r.source_name, r.regions, r.categories);
        }
        count++;
      }
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return count;
  }

  upsertClustersBatch(clusters) {
    if (!clusters.length) return 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const c of clusters) this._stmts.upsertCluster.run(c);
      this.db.exec('COMMIT');
    } catch (err) {
      try { this.db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return clusters.length;
  }

  _hydrateArticle(row) {
    if (!row) return null;
    return {
      id: row.id,
      url: row.url,
      title: row.title,
      titleDe: row.title_de,
      summary: row.summary || '',
      sourceId: row.source_id,
      source: row.source_name,
      sourceType: row.source_type,
      lang: row.lang,
      country: row.country,
      regions: safeJson(row.regions, []),
      portals: safeJson(row.portals, []),
      categories: safeJson(row.categories, []),
      publishedAt: row.published_at,
      publishedTs: row.published_ts,
      eventAt: row.event_at,
      fetchedAt: row.fetched_at,
      isRepublished: Boolean(row.is_republished),
      brdmapUrl: row.brdmap_url,
      brdmapState: row.brdmap_state,
      brdmapCity: row.brdmap_city,
      lat: row.lat,
      lon: row.lon,
      severity: row.severity,
      verification: row.verification,
      clusterId: row.cluster_id,
      relevance: row.relevance,
    };
  }

  queryArticles({
    portal = null,
    region = null,
    category = null,
    sourceId = null,
    lang = null,
    country = null,
    verification = null,
    q = null,
    hours = 168,
    limit = 60,
    offset = 0,
    minSeverity = null,
    onlyBrdmap = false,
    brdmapState = null,
    includeTotal = true,
  } = {}) {
    const conds = [];
    const params = [];
    const safeLimit = Math.min(250, Math.max(1, Number(limit) || 60));
    const safeOffset = Math.max(0, Number(offset) || 0);

    if (hours && Number(hours) > 0) {
      const cutoff = Date.now() - Number(hours) * 3600 * 1000;
      conds.push('a.published_ts >= ?');
      params.push(cutoff);
      conds.push('a.published_ts <= ?');
      params.push(Date.now() + 600_000);
    }
    if (portal && portal !== 'news') {
      conds.push('a.portals LIKE ?');
      params.push(`%"${portal}"%`);
    } else if (portal === 'news') {
      conds.push("a.source_type NOT IN ('event-calendar', 'dev-blog')");
    }
    if (region) {
      conds.push('a.regions LIKE ?');
      params.push(`%"${region}"%`);
    }
    if (category && category !== 'all') {
      conds.push('a.categories LIKE ?');
      params.push(`%"${category}"%`);
    }
    if (sourceId) {
      conds.push('a.source_id = ?');
      params.push(sourceId);
    }
    if (lang) {
      conds.push('a.lang = ?');
      params.push(lang);
    }
    if (country) {
      conds.push('a.country = ?');
      params.push(country.toUpperCase());
    }
    if (verification) {
      conds.push('a.verification = ?');
      params.push(verification);
    }
    if (minSeverity && Number(minSeverity) > 1) {
      conds.push('a.severity >= ?');
      params.push(Number(minSeverity));
    }
    if (onlyBrdmap) {
      conds.push("(a.brdmap_url IS NOT NULL OR a.source_id LIKE 'brdmap_%')");
    }
    if (brdmapState) {
      conds.push('a.brdmap_state = ?');
      params.push(brdmapState.toUpperCase());
    }

    let sql;
    const cleanQ = (q || '').trim().replace(/["*(){}:^]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleanQ) {
      const ftsTokens = cleanQ.split(' ').filter(t => t.length >= 2).slice(0, 8).map(t => `"${t}"*`).join(' AND ');
      if (ftsTokens) {
        conds.push('a.id IN (SELECT id FROM articles_fts WHERE articles_fts MATCH ?)');
        params.push(ftsTokens);
      }
    }

    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const countSql = `SELECT COUNT(*) AS cnt FROM articles a ${where}`;
    const total = includeTotal ? (this.db.prepare(countSql).get(...params)?.cnt || 0) : null;

    // Editorial diversity & anti-BRDMap-flooding for general portal feeds:
    // Never let BRDMap/police or any single prolific feed drown out Politics, Economy, Science & Regional News!
    const isSecurityView = onlyBrdmap || ['brdmap', 'kriminalitaet', 'katastrophen', 'sicherheit'].includes(portal) || ['police', 'crime', 'brdmap', 'disasters', 'security'].includes(category);
    const shouldBalance = !isSecurityView && !sourceId && !cleanQ && safeOffset === 0;

    if (shouldBalance) {
      const poolLimit = Math.min(500, safeLimit * 9);
      const nativePortalLang = {
        'italia-news': 'it', 'sardegna-news': 'it', 'cagliari-news': 'it', 'sassari-news': 'it', 'olbia-news': 'it',
        'torino-news': 'it', 'piemonte-news': 'it',
        'france-news': 'fr',
        'espana-news': 'es',
      }[portal] || null;
      const orderExpr = (!lang && nativePortalLang)
        ? `CASE WHEN a.lang = '${nativePortalLang}' THEN 0 ELSE 1 END ASC, a.published_ts DESC`
        : 'a.published_ts DESC';
      const rawRows = this.db.prepare(`SELECT a.* FROM articles a ${where} ORDER BY ${orderExpr} LIMIT ?`).all(...params, poolLimit);
      const hydrated = rawRows.map(r => this._hydrateArticle(r));
      const maxPolice = Math.max(1, Math.min(3, Math.floor(safeLimit * 0.06))); // <=6% police/BRDMap in main editorial feed (never in top 8!)
      const maxPerSource = Math.max(2, Math.ceil(safeLimit / 18)); // true multi-source diversity

      const picked = [];
      const overflow = [];
      let policeCount = 0;
      const srcCounts = new Map();
      const seenTitles = new Set();

      const isPoliceItem = (it) =>
        it.sourceType === 'police-official' ||
        it.sourceType === 'fire-official' ||
        it.sourceId.startsWith('brdmap_') ||
        (it.brdmapUrl && it.sourceType === 'official-api') ||
        (it.source || '').startsWith('BRDMap') ||
        (it.source || '').toLowerCase().includes('polizei');

      // Pass 1: Pure editorial journalism, politics, economy, science, culture (zero BRDMap/police in top 8!)
      for (const it of hydrated) {
        const normT = String(it.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 38);
        if (normT && seenTitles.has(normT)) continue;
        const policeLike = isPoliceItem(it);
        if (policeLike && (picked.length < 8 || policeCount >= maxPolice)) {
          overflow.push(it);
          continue;
        }
        const sc = srcCounts.get(it.sourceId) || 0;
        if (sc >= maxPerSource) {
          overflow.push(it);
          continue;
        }
        picked.push(it);
        srcCounts.set(it.sourceId, sc + 1);
        if (normT) seenTitles.add(normT);
        if (policeLike) policeCount++;
        if (picked.length >= safeLimit) break;
      }

      if (picked.length < safeLimit) {
        for (const it of overflow) {
          const normT = String(it.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 38);
          if (normT && seenTitles.has(normT)) continue;
          const policeLike = isPoliceItem(it);
          if (policeLike && policeCount >= Math.max(maxPolice + 1, Math.floor(safeLimit * 0.12))) continue;
          picked.push(it);
          if (normT) seenTitles.add(normT);
          if (policeLike) policeCount++;
          if (picked.length >= safeLimit) break;
        }
      }

      return {
        total,
        limit: safeLimit,
        offset: safeOffset,
        balanced: true,
        items: picked,
      };
    }

    sql = `SELECT a.* FROM articles a ${where} ORDER BY a.published_ts DESC LIMIT ? OFFSET ?`;
    const rows = this.db.prepare(sql).all(...params, safeLimit, safeOffset);

    return {
      total,
      limit: safeLimit,
      offset: safeOffset,
      balanced: false,
      items: rows.map(r => this._hydrateArticle(r)),
    };
  }

  /**
   * Dedicated Politics & Editorial Lead query: returns up to `limit` genuine Politics / Parliament /
   * Government / Policy / Diplomacy / Economy stories — strictly excluding BRDMap, police & traffic accidents.
   */
  queryPoliticsLead({ portal = 'news', hours = 168, limit = 6 } = {}) {
    const safeLimit = Math.min(12, Math.max(1, Number(limit) || 6));
    const cutoff = Date.now() - Math.max(24, Number(hours) || 168) * 3600 * 1000;
    const baseConds = [
      'a.published_ts >= ?',
      'length(a.title) >= 24',
      "a.source_type NOT IN ('police-official', 'fire-official', 'event-calendar', 'dev-blog')",
      "a.source_id NOT LIKE 'brdmap_%'",
      'a.brdmap_url IS NULL',
    ];
    const params = [cutoff];
    if (portal && portal !== 'news') {
      baseConds.push('a.portals LIKE ?');
      params.push(`%"${portal}"%`);
    }
    const dePortals = new Set([
      'news', 'politik', 'german-news', 'berlin-news', 'stralsund-news', 'mecklenburg-vorpommern-news',
      'vorpommern-ruegen-news', 'ruegen-news', 'greifswald-news', 'rostock-news', 'ostsee-news',
      'hessen-news', 'gg-news', 'ruesselsheim-news', 'gross-gerau-news', 'frankfurt-news', 'rhein-main-news',
      'marburg-news', 'giessen-news', 'hamburg-news', 'niedersachsen-news', 'winsen-news', 'harburg-news',
      'lueneburg-news', 'baden-wuerttemberg-news', 'loerrach-news', 'muellheim-news',
      'basel-news', 'dreilaendereck-news', 'oberrhein-news', 'switzerland-news',
    ]);
    const itPortals = new Set(['italia-news', 'sardegna-news', 'cagliari-news', 'sassari-news', 'olbia-news', 'torino-news', 'piemonte-news']);
    const frPortals = new Set(['france-news']);
    const esPortals = new Set(['espana-news']);
    const preferLang = itPortals.has(portal) ? 'it' : (frPortals.has(portal) ? 'fr' : (esPortals.has(portal) ? 'es' : (dePortals.has(portal) ? 'de' : null)));
    const tierOrder = `
      ${preferLang ? `CASE WHEN a.lang = '${preferLang}' THEN 0 ELSE 1 END ASC,` : ''}
      CASE
        WHEN a.source_type IN ('parliament-official', 'think-tank', 'watchdog', 'public-broadcaster', 'national-newspaper', 'news-agency', 'investigative') THEN 0
        WHEN a.source_type IN ('regional-newspaper', 'worldmonitor-feed', 'worldmonitor-api', 'specialist', 'media', 'magazine') THEN 1
        ELSE 2
      END ASC,
      a.published_ts DESC
    `;

    // Genuine political/policy headline check & strict exclusion of non-political accidents/trivia
    const TRUE_POL_RE = /\b(politik\w*|bundestag|bundesregierung|bundesrat|kabinett|kanzler|merz|scholz|minister\w*|koalition|landtag|senat|bürgerschaft|abgeordnetenhaus|stadtrat|kreistag|gemeinderat|bürgermeister|oberbürgermeister|wahl\w*|partei\w*|cdu|csu|spd|grüne\w*|fdp|afd|linke|bsw|fraktion|gesetz\w*|reform|haushalt|rente\w*|steuer\w*|tarif\w*|streik\w*|eu\b|eu-kommission|europaparlament|brüssel|nato\b|uno\b|diplomat\w*|gipfel|sanktion\w*|krieg|waffenruhe|ukraine|gaza|nahost|china|trump|congress|senate|white house|parliament|government|election|policy|minister|coalition|budget|treaty|gouvernement|assemblée|macron|sénat|politique|réforme|grève|élection|ministre|parlement|governo|parlamento|meloni|regione|comune|sindaco|bilancio|politica|senato|camera|decreto|manovra|elezioni|sciopero|gobierno|congreso|senado|sánchez|feijóo|moncloa|generalitat|parlamento|elecciones|ministro|presupuesto|reforma|política|huelga|sindicato|tribunal|constitucional|ayuntamiento|alcalde|psoe|vox\b|sumar|bundesrat|nationalrat|ständerat|verfassungsgericht|demokratie|menschenrecht\w*|klimapolitik|energiepolitik|verkehrspolitik|wirtschaftspolitik|ezb|zentralbank|zölle|tariffs)\b/i;
    const NON_POL_TRIVIA_RE = /\b(auffahrunfall|verkehrsunfall|rettungseinsatz|taschenlampe|eigentor|klobrille|spritpreise|urlaub machen|schuttcontainer|unfallflucht|einbruch|einbrüche|führerschein|vermisst|brennende|feuerwehr löscht|weihnachtsmarkt-tipps|kochen|rezept|horoskop|fußball|bundesliga|kicker|torwart|incidente stradale|serie a|calcio|ricetta|oroscopo|ligue 1|la liga|horóscopo|receta|fútbol)\b/i;

    const polRows = this.db.prepare(`
      SELECT a.* FROM articles a
      WHERE ${baseConds.join(' AND ')}
        AND (a.categories LIKE '%"politics"%' OR a.categories LIKE '%"geopolitics"%' OR a.source_type IN ('parliament-official', 'think-tank', 'watchdog'))
      ORDER BY ${tierOrder}
      LIMIT 220
    `).all(...params);

    const picked = [];
    const seenSrc = new Map();
    const seenUrls = new Set();
    const seenTitles = new Set();

    const addFrom = (rows, requireStrictPol = false) => {
      for (const r of rows) {
        if (picked.length >= safeLimit) break;
        if (seenUrls.has(r.url)) continue;
        const titleStr = String(r.title || '');
        if (NON_POL_TRIVIA_RE.test(titleStr)) continue;
        if (requireStrictPol) {
          const isPolSrc = ['parliament-official', 'think-tank', 'watchdog'].includes(r.source_type) || /politik|politica|política|politique|politics/i.test(r.source_name || '');
          if (!isPolSrc && !TRUE_POL_RE.test(titleStr)) continue;
        }
        const normT = titleStr.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 38);
        if (normT && seenTitles.has(normT)) continue;
        const sc = seenSrc.get(r.source_id) || 0;
        if (sc >= 1 && picked.length < safeLimit - 1) continue;
        picked.push(this._hydrateArticle(r));
        seenUrls.add(r.url);
        if (normT) seenTitles.add(normT);
        seenSrc.set(r.source_id, sc + 1);
      }
    };

    // Pass 1: STRICT genuine political headlines only!
    addFrom(polRows, true);
    // Pass 2: Broader politics/policy category if a small local town has <6 strict political headlines
    if (picked.length < safeLimit) addFrom(polRows, false);
    // Pass 3: Clean non-police, non-trivia regional journalism fallback
    if (picked.length < safeLimit) {
      const genRows = this.db.prepare(`
        SELECT a.* FROM articles a
        WHERE ${baseConds.join(' AND ')}
        ORDER BY ${tierOrder}
        LIMIT 80
      `).all(...params);
      addFrom(genRows, false);
    }
    return picked;
  }

  queryClusters({ portal = null, region = null, category = null, hours = 72, limit = 25 } = {}) {
    const conds = [];
    const params = [];
    if (hours && Number(hours) > 0) {
      conds.push('last_seen_ts >= ?');
      params.push(Date.now() - Number(hours) * 3600 * 1000);
    }
    if (portal && portal !== 'news') {
      conds.push('portals_json LIKE ?');
      params.push(`%"${portal}"%`);
    }
    if (region) {
      conds.push('regions_json LIKE ?');
      params.push(`%"${region}"%`);
    }
    if (category && category !== 'all') {
      conds.push('categories_json LIKE ?');
      params.push(`%"${category}"%`);
    }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const rows = this.db.prepare(`
      SELECT * FROM clusters ${where}
      ORDER BY (CASE WHEN source_count > 1 THEN 1 ELSE 0 END) DESC, max_severity DESC, last_seen_ts DESC
      LIMIT ?
    `).all(...params, Math.min(100, Number(limit) || 25));

    return rows.map(r => ({
      clusterId: r.cluster_id,
      title: r.canonical_title,
      summary: r.summary,
      firstSeenAt: new Date(r.first_seen_ts).toISOString(),
      lastSeenAt: new Date(r.last_seen_ts).toISOString(),
      sourceCount: r.source_count,
      articleCount: r.article_count,
      sources: safeJson(r.sources_json, []),
      regions: safeJson(r.regions_json, []),
      portals: safeJson(r.portals_json, []),
      categories: safeJson(r.categories_json, []),
      maxSeverity: r.max_severity,
      leadUrl: r.lead_url,
    }));
  }

  getClusterArticles(clusterId) {
    const rows = this.db.prepare('SELECT * FROM articles WHERE cluster_id = ? ORDER BY published_ts DESC LIMIT 20').all(clusterId);
    return rows.map(r => this._hydrateArticle(r));
  }

  queryBrdmap({ state = null, keywords = [], bbox = null, hours = 72, limit = 40 } = {}) {
    const cutoff = Date.now() - Math.max(1, Number(hours) || 72) * 3600 * 1000;
    const conds = ["(brdmap_url IS NOT NULL OR source_id LIKE 'brdmap_%' OR source_type = 'police-official')", 'published_ts >= ?'];
    const params = [cutoff];
    if (state) {
      conds.push('(brdmap_state = ? OR regions LIKE ?)');
      params.push(state.toUpperCase(), `%"${state.toLowerCase()}"%`);
    }
    const rows = this.db.prepare(`SELECT * FROM articles WHERE ${conds.join(' AND ')} ORDER BY published_ts DESC LIMIT 400`).all(...params);
    let items = rows.map(r => this._hydrateArticle(r));

    if (keywords.length || (Array.isArray(bbox) && bbox.length === 4)) {
      const kwLower = keywords.map(k => k.toLowerCase());
      const filtered = items.filter(it => {
        const hay = `${it.title} ${it.summary} ${it.brdmapCity || ''} ${it.source}`.toLowerCase();
        if (kwLower.some(k => hay.includes(k))) return true;
        if (bbox && typeof it.lat === 'number' && typeof it.lon === 'number') {
          const [latMin, latMax, lonMin, lonMax] = bbox;
          if (it.lat >= latMin && it.lat <= latMax && it.lon >= lonMin && it.lon <= lonMax) return true;
        }
        return false;
      });
      if (filtered.length > 0) {
        items = filtered;
      }
    }
    return items.slice(0, Math.min(100, Number(limit) || 40));
  }

  getSourcesHealth() {
    return this.db.prepare('SELECT * FROM sources_state ORDER BY ok DESC, item_count DESC, name ASC').all();
  }

  getWeatherCache(key, maxAgeMs) {
    const row = this.db.prepare('SELECT updated_at, payload_json FROM weather_cache WHERE cache_key = ?').get(key);
    if (!row) return null;
    const stale = (Date.now() - row.updated_at) > maxAgeMs;
    return { data: safeJson(row.payload_json, null), updatedAt: row.updated_at, stale };
  }

  setWeatherCache(key, data) {
    this.db.prepare(`
      INSERT INTO weather_cache (cache_key, updated_at, payload_json) VALUES (?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET updated_at = excluded.updated_at, payload_json = excluded.payload_json
    `).run(key, Date.now(), JSON.stringify(data));
  }

  getSituationReport(slug) {
    const row = this.db.prepare('SELECT * FROM situation_reports WHERE slug = ?').get(slug);
    if (!row) return null;
    return {
      slug: row.slug,
      generatedAt: row.generated_at,
      digest: row.digest,
      prevDigest: row.prev_digest,
      report: safeJson(row.report_json, null),
    };
  }

  saveSituationReport(slug, report, digest) {
    const prev = this.db.prepare('SELECT digest FROM situation_reports WHERE slug = ?').get(slug)?.digest || null;
    this.db.prepare(`
      INSERT INTO situation_reports (slug, generated_at, report_json, prev_digest, digest)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        generated_at = excluded.generated_at,
        report_json = excluded.report_json,
        prev_digest = CASE WHEN situation_reports.digest != excluded.digest THEN situation_reports.digest ELSE situation_reports.prev_digest END,
        digest = excluded.digest
    `).run(slug, new Date().toISOString(), JSON.stringify(report), prev, digest);
  }

  getStats() {
    // 15s in-memory cache: /health and every portal render call this; the COUNT(*) scans
    // over 258k articles otherwise block the event loop for seconds under load (504 fix).
    if (this._statsCache && (Date.now() - this._statsCacheAt) < 15000) return this._statsCache;
    const totalArticles = this.db.prepare('SELECT COUNT(*) AS c FROM articles').get().c;
    const last24h = this.db.prepare('SELECT COUNT(*) AS c FROM articles WHERE published_ts >= ?').get(Date.now() - 86400000).c;
    const totalClusters = this.db.prepare('SELECT COUNT(*) AS c FROM clusters').get().c;
    const multiSourceClusters = this.db.prepare('SELECT COUNT(*) AS c FROM clusters WHERE source_count >= 2').get().c;
    const srcOk = this.db.prepare('SELECT COUNT(*) AS c FROM sources_state WHERE ok = 1').get().c;
    const srcFail = this.db.prepare('SELECT COUNT(*) AS c FROM sources_state WHERE ok = 0').get().c;
    const newest = this.db.prepare('SELECT MAX(published_at) AS m FROM articles').get().m;
    this._statsCache = { totalArticles, last24h, totalClusters, multiSourceClusters, sourcesOk: srcOk, sourcesFailed: srcFail, newestArticleAt: newest };
    this._statsCacheAt = Date.now();
    return this._statsCache;
  }

  walCheckpoint() {
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {}
  }

  pruneOld(retentionDays = 30) {
    const cutoff = Date.now() - retentionDays * 86400 * 1000;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM articles_fts WHERE rowid IN (SELECT rowid FROM articles WHERE published_ts < ?)').run(cutoff);
      const del = this.db.prepare('DELETE FROM articles WHERE published_ts < ?').run(cutoff);
      this.db.prepare('DELETE FROM clusters WHERE last_seen_ts < ?').run(cutoff);
      this.db.exec('COMMIT');
      this.walCheckpoint();
      return del.changes || 0;
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch {}
      return 0;
    }
  }
}

function safeJson(str, fallback) {
  try { return JSON.parse(str); } catch { return fallback; }
}
