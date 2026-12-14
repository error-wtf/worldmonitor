#!/usr/bin/env node
/**
 * Controlled Continuous Quality Monitor for EXIT-MATRIX Global News Intelligence.
 * Runs via systemd timer (exit-news-monitor.timer) every 6 hours:
 *   - Audits all 176 sources, 73 canonical portals (82 routes), weather/PEGELONLINE/DWD/BRDMap
 *   - Archives timestamped quality report in /var/lib/worldmonitor/quality-reports/
 *   - Triggers a single bounded retry ingest if failed sources > 10% (controlled self-healing)
 */
import { mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const OUT_DIR = '/var/lib/worldmonitor/quality-reports';
const BASE = 'http://127.0.0.1:46140';

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const qr = await (await fetch(`${BASE}/api/news-intel/quality-report`, { signal: AbortSignal.timeout(20000) })).json();

  // Controlled self-repair: if error rate > 10% or any non-exempt portal is empty, run one fresh ingest
  let retrySummary = null;
  if ((qr.errorRatePercent > 10 || (qr.emptyPortals && qr.emptyPortals.length > 0)) && !qr.ingestorRunning) {
    try {
      const r = await fetch(`${BASE}/api/news-intel/ingest`, { method: 'POST', signal: AbortSignal.timeout(90000) });
      retrySummary = await r.json();
    } catch (e) {
      retrySummary = { error: e.message };
    }
  }

  // Probe critical endpoints across DE, IT, FR, ES, RSS & hub portals
  const criticalSlugs = [
    'news', 'berlin-news', 'stralsund-news', 'mecklenburg-vorpommern-news', 'ostsee-news',
    'gg-news', 'hamburg-news', 'basel-news', 'italia-news', 'sardegna-news', 'torino-news',
    'france-news', 'espana-news', 'Proteste', 'sience-news', 'wetter', 'brdmap', 'lageberichte', 'quellen',
  ];
  const routeChecks = {};
  for (const s of criticalSlugs) {
    try {
      const r = await fetch(`${BASE}/${s}`, { signal: AbortSignal.timeout(15000) });
      const html = await r.text();
      routeChecks[s] = {
        status: r.status,
        bytes: html.length,
        hasErrorWtfLogo: html.includes('/news-assets/brand/error-wtf-logo.png'),
        hasWorldmapLink: html.includes('/worldmapp/dashboard'),
        hasBrdmapLink: html.includes('brdmap.de'),
      };
    } catch (e) {
      routeChecks[s] = { status: 0, error: e.message };
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const full = { auditedAt: new Date().toISOString(), qualityReport: qr, retrySummary, routeChecks };
  writeFileSync(join(OUT_DIR, `audit-${stamp}.json`), JSON.stringify(full, null, 2));
  writeFileSync(join(OUT_DIR, 'latest.json'), JSON.stringify(full, null, 2));

  // Keep only last 14 audit files to protect disk space
  const files = readdirSync(OUT_DIR).filter(f => f.startsWith('audit-') && f.endsWith('.json')).sort();
  while (files.length > 14) {
    const old = files.shift();
    try { unlinkSync(join(OUT_DIR, old)); } catch {}
  }

  console.log(JSON.stringify({
    auditedAt: full.auditedAt,
    sourcesOk: qr.sourcesOk,
    sourcesFailed: qr.sourcesFailed,
    emptyPortals: qr.emptyPortals?.length || 0,
    routesPassed: Object.values(routeChecks).filter(x => x.status === 200 && x.hasErrorWtfLogo && x.hasWorldmapLink && x.hasBrdmapLink).length,
    routesTotal: criticalSlugs.length,
  }));
}

main().catch(err => { console.error(err); process.exit(1); });
