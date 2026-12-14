#!/usr/bin/env node
/**
 * Autonomous Daily Full Refresh & Maintenance Runner for EXIT-MATRIX Global News Intelligence.
 * Executed automatically on the server via systemd timer (exit-news-daily-refresh.timer)
 * twice daily (03:15 UTC & 15:15 UTC, Persistent=true) — completely independent of any client.
 *
 * Actions:
 *   1. Health verification of exit-news-intel (:46140)
 *   2. Full fleet ingest pass (all due + retry of previously failed sources across 2,241 sources)
 *      + regional Google News sweep
 *   3. Staggered Weather, Marine (Ostsee/Nordsee/Sardinia/Italy/France/Spain) & PEGELONLINE refresh
 *   4. Fresh 15-Point Situation Reports across all 16 flagship regions (DE / IT / FR / ES)
 *   5. End-to-end verification of flagship portals, RSS 2.0 feeds, and OPML 2.0 directory
 *   6. SQLite 30-day archive pruning + PRAGMA wal_checkpoint(TRUNCATE) + PRAGMA optimize
 *   7. Persists daily refresh status report to /var/lib/worldmonitor/quality-reports/daily-refresh-latest.json
 */

import { mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const BASE = 'http://127.0.0.1:46140';
const DB_PATH = process.env.EXIT_NEWS_DB_PATH || '/var/lib/worldmonitor/exit-news.sqlite3';
const OUT_DIR = '/var/lib/worldmonitor/quality-reports';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchJson(url, opts = {}, timeoutMs = 30000) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.json();
}

async function main() {
  const startedAt = new Date().toISOString();
  mkdirSync(OUT_DIR, { recursive: true });

  // 1. Health check
  const healthBefore = await fetchJson(`${BASE}/api/news-intel/health`, {}, 15000);

  // 2. Trigger full fleet ingest + regional sweep (wait cleanly if one is already running)
  let waitCount = 0;
  while (waitCount++ < 12) {
    const h = await fetchJson(`${BASE}/api/news-intel/health`, {}, 10000);
    if (!h.ingestorRunning) break;
    await sleep(5000);
  }

  let fullIngest = null;
  try {
    fullIngest = await fetchJson(`${BASE}/api/news-intel/ingest`, { method: 'POST' }, 180000);
  } catch (e) {
    fullIngest = { error: e.message };
    // A client timeout does not stop the ingest on the server. Keep the batch slot.
    for (let i = 0; i < 180; i++) {
      const state = await fetchJson(BASE + '/api/news-intel/health', {}, 15000);
      if (!state.ingestorRunning) {
        if (state.lastIngest?.finishedAt >= startedAt) fullIngest = state.lastIngest;
        break;
      }
      await sleep(10000);
    }
  }

  // 3. Gently staggered Weather, Marine & PEGELONLINE warmup (avoids Open-Meteo burst 429)
  const weatherSlugs = [
    'berlin-news', 'stralsund-news', 'mecklenburg-vorpommern-news', 'ostsee-news',
    'hamburg-news', 'frankfurt-news', 'gg-news', 'basel-news',
    'italia-news', 'sardegna-news', 'cagliari-news', 'sassari-news', 'olbia-news', 'torino-news',
    'france-news', 'espana-news', 'wetter',
  ];
  const weatherChecks = {};
  for (const slug of weatherSlugs) {
    try {
      const wx = await fetchJson(`${BASE}/api/news-intel/weather/${slug}`, {}, 25000);
      weatherChecks[slug] = {
        ok: Boolean(wx?.current),
        temp: wx?.current?.temp ?? null,
        waveM: wx?.marine?.waveHeightM ?? null,
        coasts: (wx?.marine?.coasts || []).length,
        pegelOk: (wx?.pegel || []).filter(p => p.ok).length,
      };
    } catch (e) {
      weatherChecks[slug] = { ok: false, error: e.message };
    }
    await sleep(750);
  }

  // 4. Regenerate all 16 flagship 15-Point Situation Reports (DE / IT / FR / ES)
  const reportSlugs = [
    'news', 'berlin-news', 'german-news', 'europe-news', 'world-news',
    'stralsund-news', 'mecklenburg-vorpommern-news', 'ostsee-news',
    'hessen-news', 'gg-news', 'hamburg-news', 'basel-news',
    'italia-news', 'torino-news', 'sardegna-news', 'france-news', 'espana-news',
  ];
  const reportChecks = {};
  for (const slug of reportSlugs) {
    try {
      const rep = await fetchJson(`${BASE}/api/news-intel/report/${slug}`, {}, 25000);
      reportChecks[slug] = {
        ok: Boolean(rep?.situationSummary),
        lang: rep?.lang || 'de',
        items72h: rep?.timelineWindow?.totalItems72h ?? 0,
      };
    } catch (e) {
      reportChecks[slug] = { ok: false, error: e.message };
    }
    await sleep(250);
  }

  // 5. Verify flagship HTML portals, RSS 2.0 feeds & OPML 2.0
  const smokeSlugs = ['news', 'berlin-news', 'stralsund-news', 'italia-news', 'sardegna-news', 'france-news', 'espana-news', 'lageberichte', 'quellen', 'wetter'];
  const portalSmoke = {};
  for (const slug of smokeSlugs) {
    try {
      const [hr, rr] = await Promise.all([
        fetch(`${BASE}/${slug}`, { signal: AbortSignal.timeout(20000) }),
        fetch(`${BASE}/${slug}.rss`, { signal: AbortSignal.timeout(15000) }),
      ]);
      portalSmoke[slug] = { html: hr.status, rss: rr.status };
    } catch (e) {
      portalSmoke[slug] = { html: 0, rss: 0, error: e.message };
    }
  }
  let opmlStatus = 0;
  try {
    const op = await fetch(`${BASE}/news/feeds.opml`, { signal: AbortSignal.timeout(15000) });
    opmlStatus = op.status;
  } catch {}

  // 6. SQLite 30-day archive prune + WAL checkpoint + PRAGMA optimize
  let dbMaint = null;
  try {
    const db = new DatabaseSync(DB_PATH);
    const cutoff = Date.now() - 30 * 86400 * 1000;
    const pruned = db.prepare('DELETE FROM articles WHERE published_ts < ?').run(cutoff).changes;
    const prunedClusters = db.prepare('DELETE FROM clusters WHERE last_seen_ts < ?').run(cutoff).changes;
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    db.exec('PRAGMA optimize;');
    db.close();
    dbMaint = { ok: true, prunedArticles: pruned, prunedClusters };
  } catch (e) {
    dbMaint = { ok: false, error: e.message };
  }

  const healthAfter = await fetchJson(`${BASE}/api/news-intel/health`, {}, 15000);

  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    version: healthAfter.version,
    portals: healthAfter.portals,
    sourcesRegistered: healthAfter.sourcesRegistered,
    sourcesOk: healthAfter.stats?.sourcesOk,
    sourcesFailed: healthAfter.stats?.sourcesFailed,
    totalArticles: healthAfter.stats?.totalArticles,
    last24h: healthAfter.stats?.last24h,
    totalClusters: healthAfter.stats?.totalClusters,
    fullIngest,
    weatherOk: Object.values(weatherChecks).filter(x => x.ok).length,
    weatherTotal: weatherSlugs.length,
    reportsOk: Object.values(reportChecks).filter(x => x.ok).length,
    reportsTotal: reportSlugs.length,
    portalsOk: Object.values(portalSmoke).filter(x => x.html === 200 && x.rss === 200).length,
    portalsTotal: smokeSlugs.length,
    opmlStatus,
    dbMaint,
    details: { healthBefore: healthBefore.stats, weatherChecks, reportChecks, portalSmoke },
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(join(OUT_DIR, `daily-refresh-${stamp}.json`), JSON.stringify(summary, null, 2));
  writeFileSync(join(OUT_DIR, 'daily-refresh-latest.json'), JSON.stringify(summary, null, 2));

  // Retain last 14 daily refresh logs to protect disk space
  const files = readdirSync(OUT_DIR).filter(f => f.startsWith('daily-refresh-20') && f.endsWith('.json')).sort();
  while (files.length > 14) {
    const old = files.shift();
    try { unlinkSync(join(OUT_DIR, old)); } catch {}
  }

  console.log(JSON.stringify({
    ok: true,
    finishedAt: summary.finishedAt,
    totalArticles: summary.totalArticles,
    sourcesOk: summary.sourcesOk,
    weatherOk: `${summary.weatherOk}/${summary.weatherTotal}`,
    reportsOk: `${summary.reportsOk}/${summary.reportsTotal}`,
    portalsOk: `${summary.portalsOk}/${summary.portalsTotal}`,
    opmlStatus: summary.opmlStatus,
    dbMaint: summary.dbMaint,
  }));
}

main().catch(err => {
  console.error('[exit-news-daily-refresh] FATAL:', err);
  process.exit(1);
});
