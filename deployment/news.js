/* Upgraded EXIT-News client (v20261208-2):
 * - Preserves ALL existing functionality (translation, crypto ticker, barometer, weather, brief, sourcehealth)
 * - Uses data-tab keyed labels (never corrupts injected tabs like satire!)
 * - Supports all 29+ regional & thematic tabs + instant search filter + standalone portal deep links + BRDMap/Worldmap links
 */
const requested=new URLSearchParams(location.search).get('lang') || localStorage.getItem('wm-locale-explicit') || document.documentElement.lang;
const lang=['de','it','en'].includes(requested?.slice(0,2))?requested.slice(0,2):'de';
const locale={de:'de-DE',it:'it-IT',en:'en-GB'}[lang];
document.documentElement.lang=lang;
const L=(de,it,en)=>({de,it,en})[lang];
const words={
"Zeit nicht angegeben":["Orario non indicato", "Time not provided"],
"Quelle momentan nicht erreichbar. Der nächste Abruf erfolgt automatisch.":["Fonte temporaneamente non disponibile. Nuovo tentativo automatico.", "Source temporarily unavailable. Retrying automatically."],
"EUR derzeit nicht verfügbar":["EUR al momento non disponibile", "EUR currently unavailable"],
"EUR-Änderung nicht verfügbar":["Variazione EUR non disponibile", "EUR change unavailable"],
"VERALTET · ":["NON AGGIORNATO · ", "STALE · "],
"Daten werden abgerufen …":["Caricamento dati …", "Loading data …"],
"VERALTETER ZWISCHENSPEICHER · ":["CACHE NON AGGIORNATA · ", "STALE CACHE · "],
"Abruf ":["Aggiornamento ", "Retrieved "],
"Open-Meteo · Wetterdaten (CC BY 4.0)":["Open-Meteo · Meteo (CC BY 4.0)", "Open-Meteo · Weather data (CC BY 4.0)"],
"DWD-Warnungen":["Avvisi DWD", "DWD warnings"],
"Wettercode ":["Codice meteo ", "Weather code "],
" · gefühlt ":[" · percepita ", " · feels like "],
" °C\nWind ":[" °C\nVento ", " °C\nWind "],
" km/h · Niederschlag ":[" km/h · Precipitazioni ", " km/h · Precipitation "],
" °C · Regen ":[" °C · Pioggia ", " °C · Rain "],
"Lokale KI · ":["IA locale · ", "Local AI · "],
" · automatisch aus Überschriften, bitte an den Quellen prüfen.":[" · generato dai titoli: verificare le fonti.", " · generated from headlines: verify against the sources."],
"Derzeit ohne Abruf: ":["Fonti attualmente non disponibili: ", "Currently unavailable: "],
"Klar":["Sereno", "Clear"],
"Überwiegend klar":["Prevalentemente sereno", "Mainly clear"],
"Teilweise bewölkt":["Parzialmente nuvoloso", "Partly cloudy"],
"Bedeckt":["Coperto", "Overcast"],
"Nebel":["Nebbia", "Fog"],
"Nieselregen":["Pioviggine", "Drizzle"],
"Regen":["Pioggia", "Rain"],
"Starker Regen":["Pioggia forte", "Heavy rain"],
"Schnee":["Neve", "Snow"],
"Starker Schnee":["Neve intensa", "Heavy snow"],
"Schauer":["Rovesci", "Showers"],
"Starke Schauer":["Forti rovesci", "Heavy showers"],
"Gewitter":["Temporale", "Thunderstorm"],
"Gewitter mit Hagel":["Temporale con grandine", "Thunderstorm with hail"],
};
const tr=x=>lang==='de'?x:(words[x]?.[lang==='it'?0:1]??x);
const $=s=>document.querySelector(s), feed=$('#feed');let tab='world',generation=0;
const fmt=(v,c='EUR')=>new Intl.NumberFormat(locale,{style:'currency',currency:c,maximumFractionDigits:v<10?4:2}).format(v);
const time=x=>x&&!Number.isNaN(Date.parse(x))?new Date(x).toLocaleString(locale,{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):tr('Zeit nicht angegeben');
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}

const PORTAL_LINK_MAP = {
  world: ['/world-news', 'World-News'],
  de: ['/german-news', 'German-News'],
  berlin: ['/berlin-news', 'Berlin-News (Hauptstadt)'],
  stralsund: ['/stralsund-news', 'Stralsund-News'],
  mv: ['/mecklenburg-vorpommern-news', 'Mecklenburg-Vorpommern-News'],
  hessen: ['/hessen-news', 'Hessen-News'],
  local: ['/gg-news', 'Groß-Gerau / Rüsselsheim-News'],
  brdmap: ['/brdmap', 'BRDMap Portal'],
  it: ['/italia-news', 'Italia-News'],
  sardegna: ['/sardegna-news', 'Sardegna-News'],
  torino: ['/torino-news', 'Torino-News'],
  basel: ['/basel-news', 'Basel-News'],
  eu: ['/europe-news', 'Europe-News'],
  us: ['/us-news', 'US-News'],
  science: ['/science-news', 'Science-News'],
  space: ['/raumfahrt', 'Raumfahrt-Portal'],
  cybersecurity: ['/cybersecurity', 'Cybersecurity-Portal'],
  climate: ['/klima', 'Klima-Portal'],
  disasters: ['/katastrophen', 'Katastrophen-Portal'],
  crime: ['/kriminalitaet', 'Polizei & Kriminalität'],
  protests: ['/proteste', 'Proteste-Portal'],
  strikes: ['/streiks', 'Streiks-Portal'],
  conflicts: ['/konflikte', 'Konflikte-Portal'],
  human_rights: ['/menschenrechte', 'Menschenrechte-Portal'],
  trade: ['/handel', 'Handel-Portal'],
  crypto: ['/krypto', 'Krypto-Portal'],
  weather: ['/wetter', 'Vollständiges Wetter-Dashboard'],
  brief: ['/lageberichte', '15-Punkte-Lageberichte'],
  barometer: ['/autoritarismus', 'Autoritarismus-Barometer'],
  sourcehealth: ['/quellen', 'Source Registry & Status'],
};

const TAB_LABELS = {
  world:['Welt','Mondo','World'],
  de:['DE','DE','DE'],
  berlin:['Berlin','Berlino','Berlin'],
  stralsund:['Stralsund / Ostsee','Stralsund / Baltico','Stralsund / Baltic'],
  mv:['MV','MV','MV'],
  hessen:['Hessen','Assia','Hesse'],
  local:['Lokal / GG','Locale / GG','Local / GG'],
  brdmap:['BRDMap','BRDMap','BRDMap'],
  it:['IT','IT','IT'],
  sardegna:['Sardinien','Sardegna','Sardinia'],
  torino:['Torino','Torino','Turin'],
  basel:['Basel / CH','Basilea / CH','Basel / CH'],
  eu:['Europa','Europa','Europe'],
  us:['US','US','US'],
  science:['Wissen','Scienza','Science'],
  space:['Raumfahrt','Spazio','Space'],
  cybersecurity:['Cyber','Cyber','Cyber'],
  climate:['Klima','Clima','Climate'],
  disasters:['Katastrophen','Disastri','Disasters'],
  crime:['Polizei/Krim.','Polizia/Cronaca','Police/Crime'],
  protests:['Proteste','Proteste','Protests'],
  strikes:['Streiks','Scioperi','Strikes'],
  conflicts:['Konflikte','Conflitti','Conflicts'],
  human_rights:['Menschenrechte','Diritti umani','Human Rights'],
  trade:['Handel','Commercio','Trade'],
  crypto:['Krypto','Cripto','Crypto'],
  weather:['Wetter','Meteo','Weather'],
  brief:['Überblick','Sintesi','Briefing'],
  barometer:['Autoritarismus','Autoritarismo','Authoritarianism'],
  sourcehealth:['Quellen','Fonti','Sources'],
};

async function api(path){const r=await fetch('/worldmapp/exit-api/'+path,{cache:path.startsWith('translate?')?'no-store':'default'});if(!r.ok){const data=await r.json().catch(()=>({}));throw Object.assign(Error(tr('Quelle momentan nicht erreichbar. Der nächste Abruf erfolgt automatisch.')),{code:data.code,status:r.status});}return r.json();}

async function translateCard(button,output,url,group){
 button.disabled=true;button.setAttribute('aria-busy','true');output.hidden=false;
 output.textContent=L('Übersetzung läuft …','Traduzione in corso …','Translating …');
 try{
  const r=await api('translate?'+new URLSearchParams({group,url,lang}));
  if(typeof r.text!=='string'||!r.text.trim())throw Error('Empty translation');
  output.textContent=L('Maschinelle Übersetzung · ','Traduzione automatica · ','Machine translation · ')+r.text;
 }catch(e){
  if(e.code==='TRANSLATION_QUEUE_FULL'||e.code==='TRANSLATION_QUEUE_TIMEOUT')output.textContent=L('Alle Übersetzungsplätze sind belegt. Bitte kurz erneut versuchen. Original bleibt sichtbar.','Traduttori occupati. Riprova tra poco. L’originale resta visibile.','Translation slots are busy. Please try again shortly. Original remains visible.');
  else if(e.code==='TRANSLATION_QUOTA')output.textContent=L('Übersetzungslimit für diese Stunde erreicht. Original bleibt sichtbar.','Limite orario di traduzioni raggiunto. L’originale resta visibile.','Hourly translation limit reached. Original remains visible.');
  else if(e.code==='TRANSLATION_SOURCE_EXPIRED')output.textContent=L('Nachricht nicht mehr im aktuellen Feed. Bitte Nachrichten neu laden. Original bleibt sichtbar.','Notizia non più nel feed corrente. Ricarica le notizie. L’originale resta visibile.','Story no longer in the current feed. Please reload the news. Original remains visible.');
  else output.textContent=L('Übersetzungsdienst derzeit nicht verfügbar. Bitte erneut versuchen. Original bleibt sichtbar.','Servizio di traduzione non disponibile. Riprova. L’originale resta visibile.','Translation service unavailable. Please try again. Original remains visible.');
  button.disabled=false;
 }finally{button.setAttribute('aria-busy','false');}
}

async function ticker(){try{const d=await api('crypto'),n=$('#ticker');n.replaceChildren();for(const q of d.quotes){const box=el('div',undefined,'quote');box.append(el('div',q.symbol,'symbol'));const p=el('div');p.append(el('div',Number.isFinite(q.eur)?fmt(q.eur):tr('EUR derzeit nicht verfügbar'),'price'),el('div',fmt(q.usd,'USD'),'usd'));box.append(p,el('div',(Number.isFinite(q.change24h)?(q.change24h>=0?'+':'')+q.change24h.toFixed(2)+'% · 24h EUR':tr('EUR-Änderung nicht verfügbar')),'change '+(q.change24h>=0?'up':'down')));n.append(box)}n.append(el('span',(d.stale?tr('VERALTET · '):'')+'CoinPaprika · '+time(d.quotes.map(x=>x.updatedAt).sort()[0]),'ticker-time'));}catch(e){if(!$('#ticker .quote'))$('#ticker').textContent=e.message;}}

const codes={0:tr('Klar'),1:tr('Überwiegend klar'),2:tr('Teilweise bewölkt'),3:tr('Bedeckt'),45:tr('Nebel'),48:tr('Nebel'),51:tr('Nieselregen'),53:tr('Nieselregen'),55:tr('Nieselregen'),61:tr('Regen'),63:tr('Regen'),65:tr('Starker Regen'),71:tr('Schnee'),73:tr('Schnee'),75:tr('Starker Schnee'),80:tr('Schauer'),81:tr('Schauer'),82:tr('Starke Schauer'),95:tr('Gewitter'),96:tr('Gewitter mit Hagel'),99:tr('Gewitter mit Hagel')};

function addPortalBanner(tKey) {
  const info = PORTAL_LINK_MAP[tKey];
  const bar = el('div', undefined, 'portal-banner');
  if (info) {
    const a = el('a', `↗ Vollportal öffnen: ${info[1]}`);
    a.href = info[0]; a.target = '_top';
    bar.append(a);
  }
  const hub = el('a', '⚡ /news Zentralportal');
  hub.href = '/news'; hub.target = '_top';
  const brd = el('a', '🚨 BRDMap.de ↗');
  brd.href = tKey === 'stralsund' || tKey === 'mv' ? 'https://brdmap.de/kreis/vorpommern-rugen/' : (tKey === 'local' ? 'https://brdmap.de/kreis/gross-gerau/' : (tKey === 'hessen' ? 'https://brdmap.de/bundesland/hessen/' : 'https://brdmap.de/'));
  brd.target = '_blank'; brd.rel = 'noopener';
  bar.append(hub, brd);
  feed.append(bar);
}

async function render(){
  const my=++generation;
  if(tab==='barometer'){await renderBarometer(my);return;}
  if(tab==='sourcehealth'){await renderSourceHealth(my);return;}
  feed.replaceChildren(el('p',tr('Daten werden abgerufen …'),'meta'));
  try{
    const d=await api(tab==='weather'?'weather':tab==='brief'?'brief?lang='+lang:'news/'+tab);
    if(my!==generation)return;
    feed.replaceChildren(el('div',(d.stale?tr('VERALTETER ZWISCHENSPEICHER · '):'')+tr('Abruf ')+time(d.updatedAt),'meta'));
    addPortalBanner(tab);
    if(tab==='weather'){
      const a=el('a',tr('Open-Meteo · Wetterdaten (CC BY 4.0)'),'meta');a.href='https://open-meteo.com/';a.target='_blank';a.rel='noopener';feed.append(a);
      const alerts=el('p',undefined,'meta');
      for(const [label,url] of [[tr('DWD-Warnungen'),'https://www.dwd.de/DE/wetter/warnungen/warnWetter_node.html'],['PEGELONLINE Ostsee/Flüsse','https://www.pegelonline.wsv.de/'],['BSH Ostsee','https://wasserstand-ostsee.bsh.de/'],['Protezione Civile','https://www.protezionecivile.gov.it/it/']]){const x=el('a',label+' ↗ ');x.href=url;x.target='_blank';x.rel='noopener';alerts.append(x)}
      feed.append(alerts);
      for(const c of d.cities){const w=el('div',undefined,'weather-card');w.append(el('h3',c.name+' · '+c.country),el('div',c.current.temperature_2m+' °C','temp'),el('div',(codes[c.current.weather_code]??tr('Wettercode ')+c.current.weather_code)+tr(' · gefühlt ')+c.current.apparent_temperature+tr(' °C\nWind ')+c.current.wind_speed_10m+tr(' km/h · Niederschlag ')+c.current.precipitation+' mm','weather-details'));for(let i=0;i<3;i++)w.append(el('div',new Date(c.daily.time[i]).toLocaleDateString(locale,{weekday:'short'})+'  '+c.daily.temperature_2m_min[i]+'–'+c.daily.temperature_2m_max[i]+tr(' °C · Regen ')+c.daily.precipitation_probability_max[i]+'%','forecast'));feed.append(w);}
      const aq=d.airQuality||[];const mr=d.marine||[];
      if(mr.length){const box=el('div',undefined,'weather-card');box.append(el('h3',L('See: Wellen & Wassertemperatur (Ostsee & Mittelmeer)','Mare: onde e temperatura','Sea: waves & water temp')));for(const m of mr){box.append(el('div',(m.city||'?')+': '+m.waveHeight+' m · '+m.seaTemp+' °C'))}feed.append(box)}
      if(aq.length){const box=el('div',undefined,'weather-card');box.append(el('h3',L('Luftqualität (EU-Index)','Qualità dell aria (indice UE)','Air quality (EU index)')));for(const a of aq){box.append(el('div',(a.city||'?')+': AQI '+(a.aqi??'—')+' · PM2.5 '+(a.pm25??'—')+' µg/m³'))}feed.append(box)}
    }else if(tab==='brief'){
      feed.append(el('p',tr('Lokale KI · ')+d.model+tr(' · automatisch aus Überschriften, bitte an den Quellen prüfen.'),'meta'),el('div',d.text,'brief'));
      for(const x of d.sources){const a=el('a',x.source+': '+x.title,'article');a.href=x.url;a.target='_blank';a.rel='noopener';feed.append(a)}
    }else{
      const search=el('input',undefined,'feed-search');
      search.type='search';
      search.placeholder=L('In diesem Tab filtern …','Filtra in questa scheda …','Filter this tab …');
      feed.append(search);
      const srcLine=el('div',(d.sources||[]).filter(x=>x.ok).map(x=>x.name).join(' · '),'meta');
      feed.append(srcLine);
      const missing=(d.sources||[]).filter(x=>!x.ok);
      if(missing.length)feed.append(el('p',tr('Derzeit ohne Abruf: ')+missing.map(x=>x.name).join(', '),'meta'));
      const list=el('div');feed.append(list);
      const drawItems=()=>{
        const q=search.value.trim().toLowerCase();
        list.replaceChildren();
        for(const x of (d.items||[])){
          if(q&&!(String(x.title||'')+' '+String(x.summary||'')+' '+String(x.source||'')).toLowerCase().includes(q))continue;
          const a=el('a',undefined,'article');a.href=x.url;a.target='_blank';a.rel='noopener';
          a.append(el('span',x.source,'source'),el('h3',x.title));
          if(x.summary)a.append(el('p',x.summary,'meta'));
          a.append(el('time',time(x.published)));
          const card=el('div');card.append(a);
          if(x.brdmapUrl){const bl=el('a','BRDMap ↗ ','meta');bl.href=x.brdmapUrl;bl.target='_blank';bl.rel='noopener';card.append(bl);}
          const translate=el('button',L('Übersetzen','Traduci','Translate'));
          const output=el('p',undefined,'meta');output.hidden=true;output.setAttribute('aria-live','polite');
          const group=tab;translate.onclick=()=>translateCard(translate,output,x.url,group);
          card.append(translate,output);
          list.append(card);
        }
      };
      search.oninput=drawItems;
      drawItems();
    }
  }catch(e){if(my===generation)feed.replaceChildren(el('p',e.message,'error'));}
}

document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-selected',String(x===b))});render()});
setInterval(()=>{$('#clock').textContent=new Date().toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'})},1000);
ticker();render();setInterval(ticker,60000);setInterval(()=>{if(tab!=='brief')render()},600000);

// Keyed by data-tab so injected tabs (like satire) are NEVER overwritten!
const langIdx = lang === 'de' ? 0 : (lang === 'it' ? 1 : 2);
document.querySelectorAll('[data-tab]').forEach(b => {
  const lbl = TAB_LABELS[b.dataset.tab];
  if (lbl && lbl[langIdx]) b.textContent = lbl[langIdx];
});

const choose=document.createElement('select');choose.setAttribute('aria-label','Language / Sprache / Lingua');
for(const [id,name] of [['de','Deutsch'],['it','Italiano'],['en','English']]){const o=document.createElement('option');o.value=id;o.textContent=name;o.selected=id===lang;choose.append(o)}
choose.onchange=()=>{localStorage.setItem('wm-locale-explicit',choose.value);const u=new URL(location.href);u.searchParams.set('lang',choose.value);location.href=u};
document.querySelector('header').append(choose);

async function renderSourceHealth(my){
 feed.replaceChildren(el('p',tr('Daten werden abgerufen …'),'meta'));
 try{
  const d=await api('news/health');if(my!==generation)return;
  feed.replaceChildren(el('h2',L('Zentrales Source Registry & Status','Stato delle fonti','Source Health & Coverage')),el('div',tr('Abruf ')+time(d.updatedAt)+' · '+(d.sources||[]).filter(s=>s.ok).length+'/'+(d.sources||[]).length+' OK','meta'));
  addPortalBanner('sourcehealth');
  for(const s of (d.sources||[])){const box=el('article',undefined,'article');box.append(el('span',(s.ok?'OK':'FEHLER')+' · '+(s.group||s.region||'registry'),s.ok?'source':'error'),el('h3',s.name),el('div',(s.itemCount||0)+' Meldungen'+(s.error?' · '+s.error:''),'meta'));feed.append(box)}
 }catch(e){if(my===generation)feed.replaceChildren(el('p',e.message,'error'))}
}

async function renderBarometer(my){
 feed.replaceChildren(el('p',tr('Daten werden abgerufen …'),'meta'));
 try{
  const d=await api('barometer');if(my!==generation)return;
  feed.replaceChildren();
  addPortalBanner('barometer');
  feed.append(el('h2',L('Autoritarismus & demokratische Rechte','Autoritarismo e diritti democratici','Authoritarianism & democratic rights')));
  feed.append(el('p',L('Länderprofil: Weltbank WGI. Höhere Werte bedeuten stärkere Mitsprache bzw. Rechtsstaatlichkeit. Jahresdaten, keine Echtzeitmessung und kein Faschismus-Index.','Profilo paese: WGI Banca Mondiale.','Country profile: World Bank WGI.'),'meta'));
  const source=el('a','World Bank · WGI · '+time(d.updatedAt));source.href=d.sourceUrl;source.target='_blank';source.rel='noopener';feed.append(source);
  const search=el('input',undefined,'feed-search');search.type='search';search.placeholder=L('Land suchen …','Cerca paese …','Search country …');feed.append(search);
  const list=el('div');feed.append(list);
  const names=new Intl.DisplayNames([locale],{type:'region'});
  function draw(){list.replaceChildren();for(const c of d.countries.filter(c=>(names.of(c.iso2)+' '+c.name).toLowerCase().includes(search.value.toLowerCase())).sort((a,b)=>Number(b.iso2==='DE')-Number(a.iso2==='DE')||Number(b.iso2==='IT')-Number(a.iso2==='IT')||names.of(a.iso2).localeCompare(names.of(b.iso2),locale))){
  const card=el('article',undefined,'article');card.append(el('h3',names.of(c.iso2)));
  for(const [key,label] of [['voice',L('Mitsprache & Rechenschaft','Partecipazione e responsabilità','Voice & accountability')],['ruleOfLaw',L('Rechtsstaatlichkeit','Stato di diritto','Rule of law')]]){const v=c[key];card.append(el('div',label+': '+(v?Number(v.value).toLocaleString(locale,{minimumFractionDigits:1,maximumFractionDigits:1})+'/100 · '+v.year:'—')));if(v){const meter=el('meter');meter.min=0;meter.max=100;meter.value=v.value;meter.setAttribute('aria-label',label);card.append(meter)}}
  for(const e of d.events.filter(e=>e.country===c.iso2)){card.append(el('strong',L('WARNSTUFE: HOCH · redaktionelle Einordnung','ALLERTA: ALTA','ALERT: HIGH'),'error'),el('p',e.title[lang]),el('p',e.description[lang]))}
  list.append(card)}}
  search.oninput=draw;draw();
 }catch(e){if(my===generation)feed.replaceChildren(el('p',e.message,'error'))}
}
