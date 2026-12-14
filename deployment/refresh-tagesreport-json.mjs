#!/usr/bin/env node
import { writeFileSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const DB_PATH = '/var/lib/worldmonitor/exit-news.sqlite3';
const OUT = '/var/www/html/tagesreport-news.json';
const TMP = '/var/www/html/tagesreport-news.json.tmp';

const GROUPS = [
  { key: 'hessen', label: 'Hessen & Rhein-Main', slug: 'hessen-news', page: 'https://exit-matrix.net/hessen-news' },
  { key: 'gg', label: 'Groß-Gerau & Rüsselsheim', slug: 'gg-news', page: 'https://exit-matrix.net/gg-news' },
  { key: 'stralsund', label: 'Stralsund & MV / Ostsee', slug: 'stralsund-news', page: 'https://exit-matrix.net/stralsund-news' },
  { key: 'sardegna', label: 'Sardinien & Mittelmeer', slug: 'sardegna-news', page: 'https://exit-matrix.net/sardegna-news' },
  { key: 'italien', label: 'Italien', slug: 'italia-news', page: 'https://exit-matrix.net/italia-news' },
  { key: 'deutschland', label: 'Deutschland', slug: 'german-news', page: 'https://exit-matrix.net/german-news' },
  { key: 'europa', label: 'Europa', slug: 'europe-news', page: 'https://exit-matrix.net/europe-news' },
  { key: 'welt', label: 'Welt & Geopolitik', slug: 'world-news', page: 'https://exit-matrix.net/world-news' },
  { key: 'wissenschaft', label: 'Wissenschaft & Technik', slug: 'science-news', page: 'https://exit-matrix.net/science-news' },
  { key: 'us', label: 'USA & Amerika', slug: 'us-news', page: 'https://exit-matrix.net/us-news' },
];

const db = new DatabaseSync(DB_PATH, { readOnly: true });
db.exec('PRAGMA busy_timeout = 5000;');
const cutoff = Date.now() - 72 * 3600 * 1000;
const stmt = db.prepare(`
  SELECT COALESCE(NULLIF(title_de, ''), title) AS title, summary, source_name AS source, url, published_at AS published
  FROM articles
  WHERE published_ts >= ? AND portals LIKE ? AND title IS NOT NULL AND url IS NOT NULL
  ORDER BY published_ts DESC
  LIMIT 30
`);

const groups = [];
for (const g of GROUPS) {
  const rows = stmt.all(cutoff, `%"${g.slug}"%`);
  const seen = new Set();
  const items = [];
  for (const r of rows) {
    const title = String(r.title || '').trim();
    const k = title.toLowerCase().slice(0, 70);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    items.push({
      title,
      summary: String(r.summary || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 340),
      source: String(r.source || '').trim(),
      url: String(r.url || '').trim(),
      published: String(r.published || new Date().toISOString()),
    });
    if (items.length >= 12) break;
  }
  if (items.length) groups.push({ key: g.key, label: g.label, page: g.page, items });
}
db.close();

if (groups.length > 0) {
  const payload = { asof: new Date().toISOString(), groups };
  writeFileSync(TMP, JSON.stringify(payload, null, 2), 'utf8');
  renameSync(TMP, OUT);
  console.log(JSON.stringify({ ok: true, asof: payload.asof, groups: groups.length, items: groups.reduce((a, g) => a + g.items.length, 0) }));
} else {
  console.error('No groups extracted');
  process.exit(1);
}
