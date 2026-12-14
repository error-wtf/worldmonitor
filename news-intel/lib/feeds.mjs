/**
 * Standards-compliant RSS 2.0, Atom 1.0, and OPML 2.0 Feed Generator
 * for all 73+ EXIT-MATRIX Global News Intelligence Portals.
 * Uses original ERROR.WTF branding exclusively and links transparently to original sources.
 */

import { t } from './i18n.mjs';

const BASE_URL = 'https://exit-matrix.net';
const BRAND_LOGO_URL = `${BASE_URL}/news-assets/brand/error-wtf-logo.png`;

function xmlEsc(str) {
  return String(str ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function rfc822(iso) {
  const d = iso ? new Date(iso) : new Date();
  return Number.isNaN(d.getTime()) ? new Date().toUTCString() : d.toUTCString();
}

function isoDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export function renderRss2(portal, items, { selfUrl = null, filterLabel = '' } = {}) {
  const portalUrl = `${BASE_URL}/${portal.slug}`;
  const feedUrl = selfUrl || `${BASE_URL}/${portal.slug}.rss`;
  const titleSuffix = filterLabel ? ` (${filterLabel})` : '';
  const channelTitle = `${portal.title}${titleSuffix} · EXIT-MATRIX · ERROR.WTF`;
  const lastBuild = items.length ? rfc822(items[0].publishedAt) : new Date().toUTCString();
  const srcLbl = t(portal.lang, 'rssSourceLabel');

  const itemsXml = items.map(it => {
    const link = it.url || portalUrl;
    const summaryParts = [];
    if (it.summary) summaryParts.push(it.summary);
    summaryParts.push(`${srcLbl}: ${it.source || 'EXIT-MATRIX'}`);
    if (it.brdmapUrl) summaryParts.push(`BRDMap: ${it.brdmapUrl}`);
    const desc = summaryParts.join(' · ');
    const catsXml = (it.categories || []).slice(0, 6).map(c => `      <category>${xmlEsc(c)}</category>`).join('\n');
    let srcHost = portalUrl;
    try {
      const u = new URL(link);
      srcHost = `${u.protocol}//${u.host}/`;
    } catch {}

    return `    <item>
      <title>${xmlEsc(it.title)}</title>
      <link>${xmlEsc(link)}</link>
      <guid isPermaLink="true">${xmlEsc(link)}</guid>
      <pubDate>${xmlEsc(rfc822(it.publishedAt))}</pubDate>
      <dc:creator>${xmlEsc(it.source || 'EXIT-MATRIX')}</dc:creator>
      <source url="${xmlEsc(srcHost)}">${xmlEsc(it.source || srcLbl)}</source>
${catsXml ? catsXml + '\n' : ''}      <description>${xmlEsc(desc)}</description>
    </item>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xmlEsc(channelTitle)}</title>
    <link>${xmlEsc(portalUrl)}</link>
    <description>${xmlEsc(portal.description || portal.subtitle || portal.title)}</description>
    <language>${xmlEsc(portal.lang || 'de')}</language>
    <lastBuildDate>${xmlEsc(lastBuild)}</lastBuildDate>
    <ttl>15</ttl>
    <generator>EXIT-MATRIX Global News Intelligence System v4.3 (ERROR.WTF)</generator>
    <atom:link href="${xmlEsc(feedUrl)}" rel="self" type="application/rss+xml" />
    <image>
      <url>${xmlEsc(BRAND_LOGO_URL)}</url>
      <title>${xmlEsc(channelTitle)}</title>
      <link>${xmlEsc(portalUrl)}</link>
    </image>
${itemsXml}
  </channel>
</rss>
`;
}

export function renderAtom1(portal, items, { selfUrl = null, filterLabel = '' } = {}) {
  const portalUrl = `${BASE_URL}/${portal.slug}`;
  const feedUrl = selfUrl || `${BASE_URL}/${portal.slug}/atom.xml`;
  const titleSuffix = filterLabel ? ` (${filterLabel})` : '';
  const feedTitle = `${portal.title}${titleSuffix} · EXIT-MATRIX · ERROR.WTF`;
  const updated = items.length ? isoDate(items[0].publishedAt) : new Date().toISOString();
  const srcLbl = t(portal.lang, 'rssSourceLabel');

  const entriesXml = items.map(it => {
    const link = it.url || portalUrl;
    const summaryParts = [];
    if (it.summary) summaryParts.push(it.summary);
    summaryParts.push(`${srcLbl}: ${it.source || 'EXIT-MATRIX'}`);
    if (it.brdmapUrl) summaryParts.push(`BRDMap: ${it.brdmapUrl}`);
    const catsXml = (it.categories || []).slice(0, 6).map(c => `    <category term="${xmlEsc(c)}" />`).join('\n');
    return `  <entry>
    <id>${xmlEsc(link)}</id>
    <title>${xmlEsc(it.title)}</title>
    <link href="${xmlEsc(link)}" rel="alternate" />
    <updated>${xmlEsc(isoDate(it.publishedAt))}</updated>
    <published>${xmlEsc(isoDate(it.publishedAt))}</published>
    <author><name>${xmlEsc(it.source || 'EXIT-MATRIX')}</name></author>
${catsXml ? catsXml + '\n' : ''}    <summary type="text">${xmlEsc(summaryParts.join(' · '))}</summary>
  </entry>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${xmlEsc(portalUrl)}</id>
  <title>${xmlEsc(feedTitle)}</title>
  <subtitle>${xmlEsc(portal.subtitle || portal.description || '')}</subtitle>
  <updated>${xmlEsc(updated)}</updated>
  <link href="${xmlEsc(portalUrl)}" rel="alternate" type="text/html" />
  <link href="${xmlEsc(feedUrl)}" rel="self" type="application/atom+xml" />
  <icon>${xmlEsc(BRAND_LOGO_URL)}</icon>
  <logo>${xmlEsc(BRAND_LOGO_URL)}</logo>
  <generator>EXIT-MATRIX Global News Intelligence System v4.1 (ERROR.WTF)</generator>
${entriesXml}
</feed>
`;
}

export function renderOpml(allPortals) {
  const sections = [
    ['central', 'EXIT-MATRIX Zentralportal'],
    ['mv-ostsee', 'Mecklenburg-Vorpommern & Ostsee'],
    ['germany', 'Deutschland Regional & Lokal'],
    ['italy', 'Italien & Regionen'],
    ['ch-border', 'Schweiz & Grenzregionen'],
    ['international', 'International & National'],
    ['tabs', 'EXIT-News Themen-Portale'],
  ];
  const groupsXml = sections.map(([sec, label]) => {
    const ps = allPortals.filter(p => p.section === sec && !['satire', 'quellen', 'autoritarismus'].includes(p.slug));
    if (!ps.length) return '';
    const outlines = ps.map(p =>
      `      <outline type="rss" text="${xmlEsc(p.title)}" title="${xmlEsc(p.title)} · EXIT-MATRIX" xmlUrl="${xmlEsc(`${BASE_URL}/${p.slug}.rss`)}" htmlUrl="${xmlEsc(`${BASE_URL}/${p.slug}`)}" />`
    ).join('\n');
    return `    <outline text="${xmlEsc(label)}" title="${xmlEsc(label)}">\n${outlines}\n    </outline>`;
  }).filter(Boolean).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>EXIT-MATRIX Global News Intelligence System — Alle ${allPortals.length} RSS-Feeds (ERROR.WTF)</title>
    <dateCreated>${xmlEsc(new Date().toUTCString())}</dateCreated>
    <ownerName>ERROR.WTF / EXIT-MATRIX</ownerName>
  </head>
  <body>
${groupsXml}
  </body>
</opml>
`;
}
