import { renderGoogleTranslateHead, renderGoogleTranslateWidget, renderGoogleTranslateScript } from './google_translate.mjs';
/**
 * Structured 15-Point Intelligence Situation Reports (Lageberichte) & Multi-Format Briefings.
 * Generates source-grounded, non-hallucinated reports separating:
 *   - Official warnings & measurements (DWD, PEGELONLINE, BRDMap, Polizei, BSI, USGS, GDACS)
 *   - Multi-source corroborated journalistic reports (Event Dossiers)
 *   - Single-source reports & explicit uncertainty markers
 *
 * Also generates full regional briefings (incl. Stralsund-Briefing with German-News, World-News,
 * Europe-News, Science-News, US-News + all local/maritime/weather/BRDMap sections) in:
 *   JSON, Markdown, Plain Text, HTML, and numbered WhatsApp chunks!
 */
import { createHash } from 'node:crypto';
import { normLang, translateWmo, translateCompass, translateSeaState } from './i18n.mjs';

export class ReportEngine {
  constructor(db, weatherIntel, portalsBySlug) {
    this.db = db;
    this.weather = weatherIntel;
    this.portals = portalsBySlug;
  }

  async buildSituationReport(slug) {
    const portal = this.portals.get(slug) || this.portals.get('news');
    const lang = normLang(portal.lang || 'de');
    const nowIso = new Date().toISOString();

    const [articlesRes, clusters, wx, brdmap] = await Promise.all([
      Promise.resolve(this.db.queryArticles({ portal: portal.slug, hours: 72, limit: 60 })),
      Promise.resolve(this.db.queryClusters({ portal: portal.slug, hours: 72, limit: 15 })),
      this.weather.getFullWeather(portal.weather),
      Promise.resolve(
        portal.brdmap?.stateCode || portal.slug === 'brdmap' || portal.slug === 'kriminalitaet' || portal.slug === 'katastrophen'
          ? this.db.queryBrdmap({
              state: portal.brdmap?.stateCode || null,
              keywords: portal.brdmap?.countyKeywords || [],
              bbox: portal.brdmap?.bbox || null,
              hours: 72,
              limit: 20,
            })
          : []
      ),
    ]);

    const items = articlesRes.items || [];
    const official = items.filter(i => i.verification === 'OFFICIAL_AUTHORITY' || i.verification === 'OFFICIAL_MEASUREMENT');
    const media = items.filter(i => i.verification !== 'OFFICIAL_AUTHORITY' && i.verification !== 'OFFICIAL_MEASUREMENT');
    const corroborated = clusters.filter(c => c.sourceCount >= 2);
    const uniqueSources = [...new Set(items.map(i => i.source))];

    const prevEntry = this.db.getSituationReport(portal.slug);
    const prevTopUrls = new Set((prevEntry?.report?.concreteEvents || []).map(e => e.url));
    const newDevelopments = items.filter(i => !prevTopUrls.has(i.url)).slice(0, 8);

    const warnCount = (wx.dwdWarnings || []).length;
    const curCond = wx.current ? translateWmo(wx.current.weatherCode, lang, wx.current.condition) : '';
    const curDir = wx.current ? translateCompass(wx.current.windCompass, lang) : '—';
    const seaReg = portal.weather?.seaRegion || wx.marine?.seaRegion || wx.seaRegion || '';
    const mState = wx.marine ? translateSeaState(wx.marine.waveHeightM, lang) : '';
    const mDir = wx.marine ? translateCompass(wx.marine.waveDirection, lang) : '—';
    const pegelSummary = (wx.pegel || []).filter(p => p.ok).map(p => `${p.name}: ${p.valueCm} cm (${p.trend}${p.stormSurgeLevel ? ', ' + p.stormSurgeLevel : ''})`).join(' · ');

    const coastsJoin = (wx.marine?.coasts || []).map(c => `${c.name}: ${c.waveHeightM} m ${translateCompass(c.waveDirection, lang)} (${c.seaSurfaceTempC} °C)`).join(' · ');

    let situationSummary, reportTitle, sourceComparison, deltaVsPrevious, outlookWithUncertainty, openQuestions;
    const d1 = wx.daily?.[1];
    const d1Cond = d1 ? translateWmo(d1.weatherCode, lang, d1.label) : '';

    if (lang === 'it') {
      reportTitle = `Rapporto Situazionale · ${portal.title}`;
      const marineSummary = wx.marine
        ? `Meteo marino (${mState}): altezza onde ${wx.marine.waveHeightM ?? '—'} m (${mDir}), periodo ${wx.marine.wavePeriodS ?? '—'} s, temperatura mare ${wx.marine.seaSurfaceTempC ?? '—'} °C.${coastsJoin ? ' Coste: ' + coastsJoin + '.' : ''}`
        : null;
      situationSummary = [
        `Per ${portal.title} risultano attualmente ${articlesRes.total} notizie verificate da ${uniqueSources.length} fonti nelle ultime 72 ore (${official.length} fonti istituzionali/ufficiali, ${corroborated.length} dossier confermati da più fonti).`,
        wx.current ? `Meteo attuale (${wx.place}): ${wx.current.temp} °C (${curCond}, percepiti ${wx.current.feels} °C), vento ${wx.current.windSpeed} km/h (raffiche ${wx.current.windGusts} km/h) da ${curDir}, pressione ${wx.current.pressureMsl} hPa.` : 'Dati meteo temporaneamente non disponibili.',
        seaReg === 'mediterranean' ? 'Allerte ufficiali collegate tramite ARPAS Sardegna e Protezione Civile.' : 'Allerte ufficiali monitorate tramite Protezione Civile e MeteoAM.',
        marineSummary,
      ].filter(Boolean).join(' ');
      sourceComparison = corroborated.length
        ? `${corroborated.length} temi principali sono coperti da almeno due fonti indipendenti. I link originali restano accessibili nel relativo dossier per il confronto diretto.`
        : 'Al momento prevalgono segnalazioni da singole fonti regionali o specialistiche; la conferma incrociata è indicata per ciascuna notizia.';
      deltaVsPrevious = prevEntry
        ? `${newDevelopments.length} nuove notizie rispetto al rapporto precedente (${prevEntry.generatedAt}).`
        : 'Primo rapporto situazionale archiviato automaticamente per questa regione nel ciclo attuale.';
      outlookWithUncertainty = [
        d1 ? `Tendenza meteo (modello previsionale con normale margine d'incertezza): domani ${d1Cond}, ${d1.tempMin}–${d1.tempMax} °C, probabilità pioggia ${d1.popMax} %, raffiche fino a ${d1.gustsMax} km/h.` : null,
        'Monitoraggio continuo di allerte ufficiali tramite Protezione Civile, MeteoAM e fonti locali.',
        'Nota metodologica: dati ufficiali e istituzionali sono sempre distinti dagli articoli giornalistici e dai modelli meteorologici.',
      ].filter(Boolean);
      openQuestions = [
        corroborated.length < 2 ? 'Per alcune segnalazioni locali sono ancora attese conferme indipendenti da seconde fonti.' : null,
        portal.geo.coastal ? 'Meteo marino e traghetti: monitorare evoluzione di Maestrale/Scirocco e altezza onde sulle coste italiane e sarde nelle prossime 24–72 ore.' : null,
      ].filter(Boolean);
    } else if (lang === 'fr') {
      reportTitle = `Rapport de Situation · ${portal.title}`;
      const marineSummary = wx.marine
        ? `Météo marine (${mState}) : vagues ${wx.marine.waveHeightM ?? '—'} m (${mDir}), période ${wx.marine.wavePeriodS ?? '—'} s, température de l'eau ${wx.marine.seaSurfaceTempC ?? '—'} °C.${coastsJoin ? ' Façades : ' + coastsJoin + '.' : ''}`
        : null;
      situationSummary = [
        `Pour ${portal.title}, ${articlesRes.total} articles vérifiés issus de ${uniqueSources.length} sources sont recensés sur 72 heures (${official.length} sources officielles, ${corroborated.length} dossiers recoupés par plusieurs rédactions).`,
        wx.current ? `Météo actuelle (${wx.place}) : ${wx.current.temp} °C (${curCond}, ressenti ${wx.current.feels} °C), vent ${wx.current.windSpeed} km/h (rafales ${wx.current.windGusts} km/h) de ${curDir}, pression ${wx.current.pressureMsl} hPa.` : 'Modèle météo temporairement indisponible.',
        'Vigilances officielles suivies via Météo-France et les autorités françaises.',
        marineSummary,
      ].filter(Boolean).join(' ');
      sourceComparison = corroborated.length
        ? `${corroborated.length} sujets majeurs sont couverts par au moins deux sources indépendantes. Les liens originaux demeurent accessibles dans chaque dossier pour comparaison directe.`
        : 'Les informations actuelles proviennent principalement de sources individuelles ; le degré de recoupement est indiqué sur chaque dépêche.';
      deltaVsPrevious = prevEntry
        ? `${newDevelopments.length} nouvelles publications depuis le rapport précédent (${prevEntry.generatedAt}).`
        : 'Premier rapport de situation archivé automatiquement pour cette zone dans le cycle en cours.';
      outlookWithUncertainty = [
        d1 ? `Tendance météo (modèle avec incertitude habituelle) : demain ${d1Cond}, ${d1.tempMin}–${d1.tempMax} °C, risque de pluie ${d1.popMax} %, rafales jusqu'à ${d1.gustsMax} km/h.` : null,
        'Surveillance continue des vigilances officielles via Météo-France et les préfectures.',
        'Méthodologie : les données officielles sont systématiquement séparées des dépêches de presse et des prévisions modélisées.',
      ].filter(Boolean);
      openQuestions = [
        corroborated.length < 2 ? 'Certaines informations régionales attendent encore une confirmation indépendante.' : null,
        portal.geo.coastal ? 'Météo marine et façades maritimes : suivre l’évolution de la houle et des vents sur la Manche, l’Atlantique et la Méditerranée sur 24–72 h.' : null,
      ].filter(Boolean);
    } else if (lang === 'es') {
      reportTitle = `Informe de Situación · ${portal.title}`;
      const marineSummary = wx.marine
        ? `Tiempo marítimo (${mState}): oleaje ${wx.marine.waveHeightM ?? '—'} m (${mDir}), periodo ${wx.marine.wavePeriodS ?? '—'} s, temperatura del agua ${wx.marine.seaSurfaceTempC ?? '—'} °C.${coastsJoin ? ' Costas: ' + coastsJoin + '.' : ''}`
        : null;
      situationSummary = [
        `Para ${portal.title} se registran actualmente ${articlesRes.total} noticias verificadas de ${uniqueSources.length} fuentes en las últimas 72 horas (${official.length} fuentes oficiales/institucionales, ${corroborated.length} dossieres confirmados por múltiples medios).`,
        wx.current ? `Tiempo actual (${wx.place}): ${wx.current.temp} °C (${curCond}, sensación ${wx.current.feels} °C), viento ${wx.current.windSpeed} km/h (rachas ${wx.current.windGusts} km/h) de ${curDir}, presión ${wx.current.pressureMsl} hPa.` : 'Modelo meteorológico temporalmente no disponible.',
        'Avisos oficiales monitorizados a través de AEMET y Protección Civil.',
        marineSummary,
      ].filter(Boolean).join(' ');
      sourceComparison = corroborated.length
        ? `${corroborated.length} temas principales están cubiertos por al menos dos fuentes independientes. Los enlaces originales permanecen accesibles en cada dossier para contraste directo.`
        : 'Actualmente predominan informaciones de fuentes individuales; el nivel de verificación se muestra en cada noticia.';
      deltaVsPrevious = prevEntry
        ? `${newDevelopments.length} nuevas noticias añadidas desde el informe anterior (${prevEntry.generatedAt}).`
        : 'Primer informe de situación archivado automáticamente para España en el ciclo actual.';
      outlookWithUncertainty = [
        d1 ? `Tendencia meteorológica (modelo con margen habitual de incertidumbre): mañana ${d1Cond}, ${d1.tempMin}–${d1.tempMax} °C, probabilidad de lluvia ${d1.popMax} %, rachas de hasta ${d1.gustsMax} km/h.` : null,
        'Seguimiento continuo de avisos oficiales mediante AEMET, Puertos del Estado y Protección Civil.',
        'Metodología: los datos oficiales se distinguen estrictamente de las noticias periodísticas y los modelos meteorológicos.',
      ].filter(Boolean);
      openQuestions = [
        corroborated.length < 2 ? 'Algunas informaciones locales aún esperan confirmación independiente de una segunda fuente.' : null,
        portal.geo.coastal ? 'Estado del mar y puertos: vigilar la evolución del oleaje y el viento en el Mediterráneo, Estrecho y Cantábrico en las próximas 24–72 h.' : null,
      ].filter(Boolean);
    } else {
      reportTitle = `Lagebericht · ${portal.title}`;
      const marineSummary = wx.marine
        ? `Seewetter (${mState || 'Modell'}): Wellenhöhe ${wx.marine.waveHeightM ?? '—'} m (${mDir}), Periode ${wx.marine.wavePeriodS ?? '—'} s, Wassertemperatur ${wx.marine.seaSurfaceTempC ?? '—'} °C.${coastsJoin ? ' Küstenübersicht: ' + coastsJoin + '.' : ''}`
        : null;
      situationSummary = [
        `Für ${portal.title} liegen aktuell ${articlesRes.total} geprüfte Meldungen aus ${uniqueSources.length} Quellen im 72-Stunden-Fenster vor (${official.length} amtliche/behördliche Meldungen, ${corroborated.length} mehrfach bestätigte Ereignis-Dossiers).`,
        wx.current ? `Aktuelle Wetterlage (${wx.place}): ${wx.current.temp} °C (${curCond}, gefühlt ${wx.current.feels} °C), Wind ${wx.current.windSpeed} km/h (Böen ${wx.current.windGusts} km/h) aus ${curDir}, Luftdruck ${wx.current.pressureMsl} hPa.` : 'Wettermodell aktuell nicht verfügbar.',
        warnCount ? `AMTLICHE WETTERWARNUNG (DWD): ${warnCount} aktive Warnung(en) — ${wx.dwdWarnings[0].headline}.` : 'Keine aktive amtliche DWD-Unwetterwarnung für die Zielregion gemeldet.',
        marineSummary,
        pegelSummary ? `Amtliche Wasserstände (PEGELONLINE WSV): ${pegelSummary}.` : null,
        brdmap.length ? `Sicherheits- & Einsatzlage (BRDMap/Polizei): ${brdmap.length} aktuelle behördliche Meldungen im Berichtszeitraum.` : null,
      ].filter(Boolean).join(' ');
      sourceComparison = corroborated.length
        ? `${corroborated.length} Themenkomplexe werden derzeit von mindestens zwei unabhängigen Quellen abgedeckt. Originalformulierungen und Quellenlinks bleiben im jeweiligen Dossier zum direkten Vergleich erhalten.`
        : 'Derzeit liegen überwiegend Einzelmeldungen regionaler oder spezialisierter Originalquellen vor; eine unabhängige Zweitbestätigung ist je Meldung gekennzeichnet.';
      deltaVsPrevious = prevEntry
        ? `${newDevelopments.length} neu hinzugekommene Meldungen seit dem vorherigen Lagebericht (${prevEntry.generatedAt}).`
        : 'Erster automatisch archivierter Lagebericht für diese Region im aktuellen Speicherzyklus.';
      outlookWithUncertainty = [
        d1 ? `Wettertrend (Modellprognose mit üblicher Unsicherheit): Morgen ${d1Cond}, ${d1.tempMin}–${d1.tempMax} °C, Niederschlagswahrscheinlichkeit ${d1.popMax} %, Windböen bis ${d1.gustsMax} km/h.` : null,
        warnCount ? 'Amtliche DWD-Warnlage aktiv — weitere Verschärfungen oder Aufhebungen fortlaufend über DWD/BRDMap beobachten.' : 'Aktuell keine akuten amtlichen Wetterwarnungen; laufende Entwicklung über automatischen Abruf überwacht.',
        'Hinweis zur Quellenmethodik: Bestätigte behördliche Daten (Polizei, DWD, PEGELONLINE, BRDMap, BSI, USGS) sind ausdrücklich von journalistischen Einzelberichten und Modellprognosen getrennt.',
      ].filter(Boolean);
      openQuestions = [
        official.length === 0 ? 'Derzeit keine neuen behördlichen Pressemeldungen im 72h-Fenster — ruhige Lage oder Verzögerung bei Behörden-Feeds prüfen.' : null,
        corroborated.length < 2 ? 'Für Einzelmeldungen aus lokalen Quellen stehen teils noch unabhängige Zweitbestätigungen aus.' : null,
        portal.geo.coastal ? 'Küstenschutz & Wasserstände: Entwicklung von Windrichtung, Wellenhöhen und Ostsee-/Nordsee-Pegeln über die nächsten 24–72 Stunden im Auge behalten.' : null,
      ].filter(Boolean);
    }

    // Detect category distribution for background & relevance
    const catCounts = {};
    for (const it of items) {
      for (const c of it.categories || []) catCounts[c] = (catCounts[c] || 0) + 1;
    }
    const topCats = Object.entries(catCounts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} (${v})`);

    const report = {
      portal: portal.slug,
      lang,
      title: reportTitle,
      updatedAt: nowIso,
      rssUrl: `https://exit-matrix.net/${portal.slug}.rss`,
      atomUrl: `https://exit-matrix.net/${portal.slug}/atom.xml`,
      situationSummary,
      keyDevelopments: (newDevelopments.length ? newDevelopments : items.slice(0, 6)).map(i => ({
        title: i.title,
        summary: i.summary,
        source: i.source,
        publishedAt: i.publishedAt,
        verification: i.verification,
        url: i.url,
        brdmapUrl: i.brdmapUrl,
      })),
      concreteEvents: items.slice(0, 12).map(i => ({
        title: i.title,
        summary: i.summary,
        source: i.source,
        publishedAt: i.publishedAt,
        verification: i.verification,
        categories: i.categories,
        url: i.url,
        brdmapUrl: i.brdmapUrl,
      })),
      timelineWindow: {
        hours: 72,
        oldestEventAt: items.length ? items[items.length - 1].publishedAt : null,
        newestEventAt: items.length ? items[0].publishedAt : null,
        totalItems72h: articlesRes.total,
      },
      geographicContext: {
        region: portal.title,
        country: portal.geo.country,
        state: portal.geo.state,
        county: portal.geo.county,
        city: portal.geo.city,
        coords: { lat: portal.geo.lat, lon: portal.geo.lon },
        coastal: portal.geo.coastal,
        worldmapUrl: portal.worldmapUrl,
        brdmapUrl: portal.brdmap.url,
        rssUrl: `https://exit-matrix.net/${portal.slug}.rss`,
      },
      backgroundAndFocus: {
        dominantThemes: topCats,
        officialCount: official.length,
        mediaCount: media.length,
        brdmapCount: brdmap.length,
      },
      affectedRegions: [...new Set([portal.title, portal.geo.county, portal.geo.state, ...(portal.children || []), ...(portal.related || []).slice(0, 4)].filter(Boolean))],
      corroboratedDossiers: corroborated.slice(0, 8).map(c => ({
        clusterId: c.clusterId,
        title: c.title,
        sourceCount: c.sourceCount,
        sources: c.sources,
        firstSeenAt: c.firstSeenAt,
        lastSeenAt: c.lastSeenAt,
        leadUrl: c.leadUrl,
      })),
      sourceComparison,
      deltaVsPrevious,
      targetRegionRelevance: portal.description,
      outlookWithUncertainty,
      openQuestions,
      sourceLinks: items.slice(0, 15).map(i => ({ title: i.title, source: i.source, url: i.url, verification: i.verification })),
      epistemicSeparation: {
        confirmedOfficialFacts: official.length,
        officialWarnings: warnCount,
        journalisticReports: media.length,
        weatherModelForecasts: wx.available ? 1 : 0,
      },
    };

    const digest = createHash('sha256').update(JSON.stringify(report.concreteEvents.map(e => e.url))).digest('hex').slice(0, 16);
    this.db.saveSituationReport(portal.slug, report, digest);
    return report;
  }

  async buildFullBriefing(slug) {
    const portal = this.portals.get(slug) || this.portals.get('stralsund-news');
    const [report, wx, brdmap, localArticles] = await Promise.all([
      this.buildSituationReport(portal.slug),
      this.weather.getFullWeather(portal.weather),
      Promise.resolve(this.db.queryBrdmap({
        state: portal.brdmap?.stateCode || null,
        keywords: portal.brdmap?.countyKeywords || [],
        bbox: portal.brdmap?.bbox || null,
        hours: 48,
        limit: 12,
      })),
      Promise.resolve(this.db.queryArticles({ portal: portal.slug, hours: 72, limit: 24 })),
    ]);

    // Mandatory overarching sections (German-News, World-News, Europe-News, Science-News, US-News, etc.)
    const superSlugs = portal.briefingSections || ['german-news', 'world-news', 'europe-news', 'science-news', 'us-news'];
    const superSections = superSlugs.map(s => {
      const sp = this.portals.get(s);
      const res = this.db.queryArticles({ portal: s, hours: 72, limit: 8 });
      return {
        slug: s,
        title: sp ? `${sp.emoji} ${sp.title}` : s,
        portalUrl: `https://exit-matrix.net/${s}`,
        count: res.items.length,
        items: res.items,
      };
    });

    return {
      slug: portal.slug,
      lang: normLang(portal.lang || 'de'),
      title: `EXIT-MATRIX Intelligence Briefing · ${portal.title}`,
      generatedAt: new Date().toISOString(),
      portalUrl: `https://exit-matrix.net/${portal.slug}`,
      rssUrl: `https://exit-matrix.net/${portal.slug}.rss`,
      worldmapUrl: portal.worldmapUrl,
      brdmapUrl: portal.brdmap.url,
      brandLogoUrl: 'https://exit-matrix.net/news-assets/brand/error-wtf-logo.png',
      weather: wx,
      brdmapEvents: brdmap,
      regionalItems: localArticles.items,
      situationReport: report,
      overarchingSections: superSections,
    };
  }

  formatBriefingMarkdown(b) {
    const lang = normLang(b.lang || b.situationReport?.lang || 'de');
    const L = {
      de: { loc: 'de-DE', asOf: 'Stand', sec1: '## 1. Ausführliches Standort- & Seewetter', cur: 'Aktuell', feels: 'gefühlt', hum: 'Luftfeuchte', pres: 'Luftdruck', dew: 'Taupunkt', wind: 'Wind & Sicht', gusts: 'Böen', clouds: 'Bewölkung', vis: 'Sicht', prec: 'Niederschlag', sun: 'Sonne & UV', aq: 'Luftqualität', sea: 'Seewetter', wave: 'Wellenhöhe', per: 'Periode', swell: 'Dünung', water: 'Wassertemperatur', fc7: '7-Tage-Prognose', sec2: '## 2. Regionale Lage & Zusammenfassung', sec3: '## 3. Regionale & Lokale Meldungen', sec4: '## 4. Polizei, Feuerwehr, Katastrophenschutz & BRDMap', src: 'Quelle', foot: 'Vollständiges Webportal' },
      it: { loc: 'it-IT', asOf: 'Aggiornamento', sec1: '## 1. Meteo Dettagliato e Meteo Marino', cur: 'Attuale', feels: 'percepiti', hum: 'umidità', pres: 'pressione', dew: 'punto di rugiada', wind: 'Vento e Visibilità', gusts: 'raffiche', clouds: 'nuvolosità', vis: 'visibilità', prec: 'precipitazioni', sun: 'Sole e UV', aq: 'Qualità dell’aria', sea: 'Meteo marino', wave: 'Altezza onde', per: 'periodo', swell: 'onda lunga', water: 'temperatura mare', fc7: 'Previsioni 7 giorni', sec2: '## 2. Sintesi Situazionale', sec3: '## 3. Notizie Regionali e Locali', sec4: '## 4. Sicurezza, Protezione Civile e BRDMap', src: 'Fonte', foot: 'Portale completo' },
      fr: { loc: 'fr-FR', asOf: 'Mise à jour', sec1: '## 1. Météo Détaillée et Météo Marine', cur: 'Actuel', feels: 'ressenti', hum: 'humidité', pres: 'pression', dew: 'point de rosée', wind: 'Vent et Visibilité', gusts: 'rafales', clouds: 'nébulosité', vis: 'visibilité', prec: 'précipitations', sun: 'Soleil et UV', aq: 'Qualité de l’air', sea: 'Météo marine', wave: 'Hauteur des vagues', per: 'période', swell: 'houle', water: 'température eau', fc7: 'Prévisions 7 jours', sec2: '## 2. Synthèse de Situation', sec3: '## 3. Actualités Nationales et Régionales', sec4: '## 4. Sécurité, Police et BRDMap', src: 'Source', foot: 'Portail complet' },
      es: { loc: 'es-ES', asOf: 'Actualización', sec1: '## 1. Tiempo Detallado y Tiempo Marítimo', cur: 'Actual', feels: 'sensación', hum: 'humedad', pres: 'presión', dew: 'punto de rocío', wind: 'Viento y Visibilidad', gusts: 'rachas', clouds: 'nubosidad', vis: 'visibilidad', prec: 'precipitación', sun: 'Sol y UV', aq: 'Calidad del aire', sea: 'Tiempo marítimo', wave: 'Altura de olas', per: 'periodo', swell: 'mar de fondo', water: 'temperatura del agua', fc7: 'Previsión 7 días', sec2: '## 2. Resumen de Situación', sec3: '## 3. Noticias Nacionales y Regionales', sec4: '## 4. Seguridad, Protección Civil y BRDMap', src: 'Fuente', foot: 'Portal completo' },
    }[lang];

    const lines = [
      `# ${b.title}`,
      `*${L.asOf}: ${new Date(b.generatedAt).toLocaleString(L.loc, { timeZone: 'Europe/Berlin' })} · ERROR.WTF / EXIT-MATRIX*`,
      `Portal: ${b.portalUrl} | RSS: ${b.rssUrl || `${b.portalUrl}.rss`} | Worldmap: ${b.worldmapUrl} | BRDMap: ${b.brdmapUrl}`,
      '',
      L.sec1,
    ];
    const c = b.weather.current;
    if (c) {
      const cond = translateWmo(c.weatherCode, lang, c.condition);
      const wdir = translateCompass(c.windCompass, lang);
      lines.push(
        `- **${L.cur} (${b.weather.place}):** ${c.temp} °C (${L.feels} ${c.feels} °C), ${cond}, ${L.hum} ${c.humidity} %, ${L.pres} ${c.pressureMsl} hPa, ${L.dew} ${c.dewPoint} °C.`,
        `- **${L.wind}:** ${c.windSpeed} km/h ${wdir} (${L.gusts} ${c.windGusts} km/h), ${L.clouds} ${c.cloudCover} %, ${L.vis} ${c.visibilityKm ?? '—'} km, ${L.prec} ${c.precipitation} mm.`,
        `- **${L.sun}:** ${c.sunrise?.slice(11, 16) || '—'}–${c.sunset?.slice(11, 16) || '—'} · ${c.daylightHours ?? '—'} h · Max. UV ${c.uvMaxToday ?? '—'}.`,
      );
    }
    if (b.weather.airQuality) {
      const aq = b.weather.airQuality;
      lines.push(`- **${L.aq}:** EU-AQI ${aq.europeanAqi} · PM2.5 ${aq.pm25} µg/m³ · PM10 ${aq.pm10} µg/m³.`);
    }
    if (b.weather.marine) {
      const m = b.weather.marine;
      lines.push(`- **${L.sea}:** ${L.wave} ${m.waveHeightM ?? '—'} m (${translateCompass(m.waveDirection, lang)}, ${translateSeaState(m.waveHeightM, lang)}), ${L.per} ${m.wavePeriodS ?? '—'} s, ${L.swell} ${m.swellWaveHeightM ?? '—'} m, ${L.water} ${m.seaSurfaceTempC ?? '—'} °C.`);
      if ((m.coasts || []).length) {
        for (const z of m.coasts) {
          lines.push(`  - **${z.name}:** ${z.waveHeightM ?? '—'} m (${translateCompass(z.waveDirection, lang)}, ${translateSeaState(z.waveHeightM, lang)}), ${z.seaSurfaceTempC ?? '—'} °C, ${z.wavePeriodS ?? '—'} s.`);
        }
      }
    }
    for (const p of (b.weather.pegel || []).filter(x => x.ok)) {
      lines.push(`- **Pegel ${p.name} (${p.water}):** ${p.valueCm} cm (${p.trend}${p.stormSurgeLevel ? ' · ' + p.stormSurgeLevel : ''}) [PEGELONLINE].`);
    }
    if ((b.weather.dwdWarnings || []).length) {
      lines.push('- **⚠️ DWD:**');
      for (const w of b.weather.dwdWarnings.slice(0, 5)) {
        lines.push(`  - ⚠️ ${w.headline} (${w.regionName}): ${w.description.slice(0, 220)}`);
      }
    }
    if ((b.weather.daily || []).length) {
      lines.push(`- **${L.fc7}:**`);
      for (const d of b.weather.daily.slice(0, 7)) {
        lines.push(`  - ${d.date}: ${translateWmo(d.weatherCode, lang, d.label)}, ${d.tempMin}–${d.tempMax} °C, ${d.popMax} % (${d.precipSum} mm), ${d.gustsMax} km/h`);
      }
    }

    lines.push('', L.sec2, b.situationReport.situationSummary, '');
    lines.push(L.sec3);
    for (const it of (b.regionalItems || []).slice(0, 15)) {
      lines.push(`- **${it.title}** (${it.source}, ${it.publishedAt.slice(0, 16).replace('T', ' ')})`);
      if (it.summary) lines.push(`  ${it.summary.slice(0, 320)}`);
      lines.push(`  ${L.src}: ${it.url}`);
    }

    if (b.brdmapEvents.length) {
      lines.push('', L.sec4);
      for (const ev of b.brdmapEvents.slice(0, 10)) {
        lines.push(`- **${ev.title}** (${ev.source})`);
        if (ev.summary) lines.push(`  ${ev.summary.slice(0, 260)}`);
        lines.push(`  ${L.src}: ${ev.url}${ev.brdmapUrl ? ' | BRDMap: ' + ev.brdmapUrl : ''}`);
      }
    }

    for (const sec of b.overarchingSections || []) {
      lines.push('', `## ${sec.title} (${sec.portalUrl})`);
      for (const it of (sec.items || []).slice(0, 6)) {
        lines.push(`- **${it.title}** (${it.source})`);
        if (it.summary) lines.push(`  ${it.summary.slice(0, 240)}`);
        lines.push(`  ${L.src}: ${it.url}`);
      }
    }

    lines.push('', '---', `${L.foot}: ${b.portalUrl} · RSS: ${b.rssUrl || `${b.portalUrl}.rss`} · /news: https://exit-matrix.net/news · Worldmap: ${b.worldmapUrl} · BRDMap: ${b.brdmapUrl}`);
    return lines.join('\n');
  }

  formatWhatsAppChunks(b, maxChars = 3600) {
    const md = this.formatBriefingMarkdown(b).replace(/^#+\s*/gm, '▸ ').replace(/\*\*/g, '*');
    if (md.length <= maxChars) return [md];
    const blocks = md.split('\n\n');
    const chunks = [];
    let cur = [];
    let len = 0;
    for (const blk of blocks) {
      const add = blk.length + (cur.length ? 2 : 0);
      if (cur.length && len + add > maxChars) {
        chunks.push(cur.join('\n\n'));
        cur = [blk];
        len = blk.length;
      } else {
        cur.push(blk);
        len += add;
      }
    }
    if (cur.length) chunks.push(cur.join('\n\n'));
    return chunks.map((c, i) => `[${i + 1}/${chunks.length}]\n\n${c}`);
  }

  formatBriefingHtml(b) {
    const lang = normLang(b.lang || b.situationReport?.lang || 'de');
    const loc = { de: 'de-DE', it: 'it-IT', fr: 'fr-FR', es: 'es-ES' }[lang] || 'de-DE';
    const H = {
      de: { wx: 'Ausführliches Standortwetter', sea: 'Seewetter', sum: 'Lagezusammenfassung', reg: 'Regionale & Lokale Meldungen', sec: 'Polizei, Feuerwehr, Katastrophenschutz & BRDMap', zones: 'Seezonen', portal: 'Vollportal' },
      it: { wx: 'Meteo Dettagliato e Marino', sea: 'Meteo Marino', sum: 'Sintesi Situazionale', reg: 'Notizie Regionali e Locali', sec: 'Sicurezza, Protezione Civile e BRDMap', zones: 'Zone Marine', portal: 'Portale' },
      fr: { wx: 'Météo Détaillée et Marine', sea: 'Météo Marine', sum: 'Synthèse de Situation', reg: 'Actualités Nationales et Régionales', sec: 'Sécurité, Police et BRDMap', zones: 'Façades Maritimes', portal: 'Portail' },
      es: { wx: 'Tiempo Detallado y Marítimo', sea: 'Tiempo Marítimo', sum: 'Resumen de Situación', reg: 'Noticias Nacionales y Regionales', sec: 'Seguridad, Protección Civil y BRDMap', zones: 'Zonas Marítimas', portal: 'Portal' },
    }[lang];
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const c = b.weather?.current;
    const m = b.weather?.marine;
    const pegel = (b.weather?.pegel || []).filter(p => p.ok);
    const warns = b.weather?.dwdWarnings || [];
    const renderItems = (list, max = 12) => (list || []).slice(0, max).map(it => `
      <div style="padding:10px 0;border-bottom:1px solid #1f3142">
        <a href="${esc(it.url)}" style="color:#5cd6b8;font-weight:700;text-decoration:none;font-size:15px">${esc(it.title)} ↗</a>
        ${it.summary ? `<p style="margin:4px 0 0;color:#b8c8d6;font-size:13.5px;line-height:1.5">${esc(it.summary.slice(0, 340))}</p>` : ''}
        <div style="font-size:11.5px;color:#7e95a8;margin-top:4px">${esc(it.source)} · ${esc(String(it.publishedAt || '').slice(0, 16).replace('T', ' '))}${it.brdmapUrl ? ` · <a href="${esc(it.brdmapUrl)}" style="color:#f59e0b">BRDMap ↗</a>` : ''}</div>
      </div>`).join('');

    return `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(b.title)} · ERROR.WTF</title>
<link rel="icon" href="https://exit-matrix.net/news-assets/brand/favicon.ico">${renderGoogleTranslateHead()}</head>
<body style="margin:0;background:#080e14;color:#dce7ef;font:15px/1.55 Inter,Arial,sans-serif">
<table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:780px;margin:0 auto;background:#0d1620;border:1px solid #1f3142">
  <tr><td style="padding:18px 22px;background:#111c28;border-bottom:2px solid #5cd6b8">
    <img src="${esc(b.brandLogoUrl)}" alt="ERROR.WTF" style="height:44px;display:block;margin-bottom:8px">
    <div style="font-size:11px;letter-spacing:1.4px;color:#5cd6b8;text-transform:uppercase">ERROR.WTF · EXIT-MATRIX INTELLIGENCE BRIEFING</div>
    <h1 style="margin:6px 0 4px;font-size:24px;color:#fff">${esc(b.title)}</h1>
    <div style="font-size:12.5px;color:#8ea5b8">${esc(new Date(b.generatedAt).toLocaleString(loc, { timeZone: 'Europe/Berlin' }))} ·
      <a href="${esc(b.portalUrl)}" style="color:#5cd6b8">${esc(H.portal)} ↗</a> ·
      <a href="${esc(b.rssUrl || `${b.portalUrl}.rss`)}" style="color:#5cd6b8">📡 RSS ↗</a> ·
      <a href="https://exit-matrix.net/news" style="color:#5cd6b8">/news ↗</a> ·
      <a href="${esc(b.worldmapUrl)}" style="color:#5cd6b8">Worldmap ↗</a> ·
      <a href="${esc(b.brdmapUrl)}" style="color:#f59e0b">BRDMap ↗</a>
    </div>
    <div style="margin-top:10px">${renderGoogleTranslateWidget()}</div>
  </td></tr>
  <tr><td style="padding:16px 22px;border-bottom:1px solid #1f3142">
    <h2 style="margin:0 0 8px;font-size:17px;color:#5cd6b8">🌦️ ${esc(H.wx)} (${esc(b.weather?.place || '')})</h2>
    ${warns.length ? `<div style="background:#3b1419;border-left:4px solid #f87171;padding:10px;margin-bottom:10px;font-size:13px"><strong>⚠️ DWD:</strong> ${warns.slice(0, 3).map(w => esc(w.headline + ' (' + w.regionName + ')')).join(' · ')}</div>` : ''}
    ${c ? `<p style="margin:0 0 8px;font-size:13.5px">${c.temp} °C (${c.feels} °C), ${esc(translateWmo(c.weatherCode, lang, c.condition))} · ${c.humidity}% · ${c.pressureMsl} hPa · ${c.windSpeed} km/h ${esc(translateCompass(c.windCompass, lang))} (${c.windGusts} km/h) · ${c.precipitation} mm.</p>` : ''}
    ${m ? `<p style="margin:0 0 8px;font-size:13.5px"><strong>🌊 ${esc(H.sea)}:</strong> ${m.waveHeightM ?? '—'} m (${esc(translateCompass(m.waveDirection, lang))}, ${esc(translateSeaState(m.waveHeightM, lang))}), ${m.wavePeriodS ?? '—'} s, ${m.seaSurfaceTempC ?? '—'} °C.</p>` : ''}
    ${(m?.coasts || []).length ? `<p style="margin:0 0 8px;font-size:12.5px;color:#9ed0f0"><strong>🧭 ${esc(H.zones)}:</strong> ${m.coasts.map(z => `${esc(z.name)}: ${z.waveHeightM ?? '—'} m (${esc(translateCompass(z.waveDirection, lang))}), ${z.seaSurfaceTempC ?? '—'} °C`).join(' · ')}</p>` : ''}
    ${pegel.length ? `<p style="margin:0 0 8px;font-size:13.5px"><strong>📏 PEGELONLINE WSV:</strong> ${pegel.map(p => `${esc(p.name)}: ${p.valueCm} cm (${esc(p.trend)}${p.stormSurgeLevel ? ', ' + esc(p.stormSurgeLevel) : ''})`).join(' · ')}</p>` : ''}
    ${(b.weather?.daily || []).length ? `<p style="margin:0;font-size:12.5px;color:#9eb3c4">${b.weather.daily.slice(0, 7).map(d => `${esc(d.date.slice(5))}: ${d.tempMin}/${d.tempMax}°C (${d.popMax}%)`).join(' · ')}</p>` : ''}
  </td></tr>
  <tr><td style="padding:16px 22px;border-bottom:1px solid #1f3142">
    <h2 style="margin:0 0 8px;font-size:17px;color:#5cd6b8">📋 ${esc(H.sum)}</h2>
    <p style="margin:0;font-size:13.5px;color:#dce7ef">${esc(b.situationReport?.situationSummary || '')}</p>
  </td></tr>
  <tr><td style="padding:16px 22px;border-bottom:1px solid #1f3142">
    <h2 style="margin:0 0 8px;font-size:17px;color:#5cd6b8">📍 ${esc(H.reg)}</h2>
    ${renderItems(b.regionalItems, 16)}
  </td></tr>
  ${(b.brdmapEvents || []).length ? `<tr><td style="padding:16px 22px;border-bottom:1px solid #1f3142">
    <h2 style="margin:0 0 8px;font-size:17px;color:#f59e0b">🚨 ${esc(H.sec)}</h2>
    ${renderItems(b.brdmapEvents, 10)}
  </td></tr>` : ''}
  ${(b.overarchingSections || []).map(sec => `<tr><td style="padding:16px 22px;border-bottom:1px solid #1f3142">
    <h2 style="margin:0 0 8px;font-size:17px;color:#5cb8ff"><a href="${esc(sec.portalUrl)}" style="color:#5cb8ff;text-decoration:none">${esc(sec.title)} ↗</a></h2>
    ${renderItems(sec.items, 6)}
  </td></tr>`).join('')}
  <tr><td style="padding:14px 22px;background:#111c28;font-size:12px;color:#8ea5b8">
    <strong>ERROR.WTF · EXIT-MATRIX Global News Intelligence</strong> ·
    <a href="${esc(b.portalUrl)}" style="color:#5cd6b8">${esc(H.portal)} ↗</a> ·
    <a href="${esc(b.rssUrl || `${b.portalUrl}.rss`)}" style="color:#5cd6b8">📡 RSS ↗</a> ·
    <a href="https://exit-matrix.net/news" style="color:#5cd6b8">/news ↗</a> ·
    <a href="${esc(b.worldmapUrl)}" style="color:#5cd6b8">Worldmap ↗</a> ·
    <a href="${esc(b.brdmapUrl)}" style="color:#f59e0b">BRDMap ↗</a>
  </td></tr>
</table>${renderGoogleTranslateScript('')}</body></html>`;
  }
}
