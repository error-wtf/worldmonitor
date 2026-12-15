from pathlib import Path
import json

bak = Path("/opt/worldmonitor/deployment/bak-20261215-search/search-manager-CdtHiLA2.js")
sm_path = Path("/opt/worldmonitor/dist/assets/search-manager-CdtHiLA2.js")
s = bak.read_text(encoding="utf-8")

# 1) Enrich existing native self-built panel entries (no duplicates!)
replacements = [
    (
        '{id:"panel:radio",keywords:["radio","sender","audio","livestream"],label:"Radio",icon:"📻",category:"panels"}',
        '{id:"panel:radio",keywords:["radio","live radio","webradio","sender","audio","livestream","musik","deutschlandfunk","dlf","radio player","nachrichtenradio"],label:"Radio (Live-Webradio)",icon:"📻",category:"panels"}'
    ),
    (
        '{id:"panel:websdr",keywords:["websdr","sdr","empfänger","kurzwelle","receiver"],label:"WebSDR",icon:"📡",category:"panels"}',
        '{id:"panel:websdr",keywords:["websdr","sdr","empfänger","kurzwelle","receiver","funk","amateurfunk","wasserfall","radio"],label:"WebSDR",icon:"📡",category:"panels"}'
    ),
    (
        '{id:"panel:radar",keywords:["radar","flugzeuge","adsb","live"],label:"Radar",icon:"🛩️",category:"panels"}',
        '{id:"panel:radar",keywords:["radar","flugzeuge","adsb","live","flightradar","flugverkehr","transponder"],label:"Radar",icon:"🛩️",category:"panels"}'
    ),
    (
        '{id:"panel:windy-webcams",keywords:["windy","weather cam","weather webcam","weather cameras"],label:"Panel: Live Weather Cams",icon:"📹",category:"panels"}',
        '{id:"panel:windy-webcams",keywords:["windy","windy webcam","windy webcams","windy live","weather cam","weather webcam","weather cameras","pinned cams","kameras"],label:"Panel: Windy Live Webcams",icon:"📹",category:"panels"}'
    ),
]
for old, new in replacements:
    assert s.count(old) == 1, f"Not found cleanly: {old[:60]}"
    s = s.replace(old, new, 1)

# 2) Add all 39 self-built EXIT-MATRIX WorldMap functions (custom panels, 22 map modes, overlays, topbar tools)
custom_commands = [
    # --- Custom DOM panels ---
    {"id": "exit:panel:wm-tagesreport", "keywords": ["tagesreport", "tagesbericht", "daily report", "exit news report", "lagebericht", "briefing", "zusammenfassung"], "label": "EXIT News · Tagesreport", "icon": "🗞️", "category": "panels"},
    {"id": "exit:panel:exit-wsb-tickers", "keywords": ["wsb", "wallstreetbets", "reddit", "ticker", "aktien", "meme stocks", "börse"], "label": "WSB Ticker Scanner (WallStreetBets)", "icon": "📈", "category": "panels"},
    {"id": "exit:panel:bingsi-rail-eu-panel", "keywords": ["bahn", "ch rail", "sbb", "db", "züge", "verspätungen", "schweiz", "eisenbahn", "rail", "trenitalia"], "label": "Bahn-Monitor (CH / DE / IT Verspätungen)", "icon": "🚆", "category": "panels"},
    {"id": "exit:panel:exit-gnews-de", "keywords": ["google news", "gnews", "deutschland news", "nachrichten deutschland", "de news"], "label": "Google News · Deutschland (DE)", "icon": "🇩🇪", "category": "panels"},
    {"id": "exit:panel:exit-gnews-en", "keywords": ["google news world", "gnews en", "weltnachrichten", "world gnews"], "label": "Google News · World (EN)", "icon": "🌐", "category": "panels"},
    {"id": "exit:panel:exit-gnews-it", "keywords": ["google news italia", "gnews it", "italien nachrichten", "italia news"], "label": "Google News · Italia (IT)", "icon": "🇮🇹", "category": "panels"},

    # --- All 22 self-built Map Modes (#mapDimensionToggle) ---
    {"id": "exit:map:2D", "keywords": ["2d", "flachkarte", "flat map", "karte 2d"], "label": "Karte: 2D Flachkarte", "icon": "🗺️", "category": "navigate"},
    {"id": "exit:map:3D", "keywords": ["3d", "globus", "globe", "3d karte", "weltkugel"], "label": "Karte: 3D Globus", "icon": "🌍", "category": "navigate"},
    {"id": "exit:map:GODSEYE", "keywords": ["godseye", "gods eye", "gottes auge", "überwachung", "surveillance", "kamera karte"], "label": "Karte: God's Eye", "icon": "👁️", "category": "navigate"},
    {"id": "exit:map:WETTER", "keywords": ["wetter", "wetterkarte", "weather", "regen", "temperatur", "sturm", "wolken"], "label": "Karte: Wetter", "icon": "🌦️", "category": "navigate"},
    {"id": "exit:map:WINDY", "keywords": ["windy", "wind", "windkarte", "wetterkarte", "sturm", "böen"], "label": "Karte: Windy (Wind & Wetter)", "icon": "💨", "category": "navigate"},
    {"id": "exit:map:PILZE", "keywords": ["pilze", "sporen", "fungi", "mushroom", "sporenradar", "pilzkarte"], "label": "Karte: Pilze / Sporen", "icon": "🍄", "category": "navigate"},
    {"id": "exit:map:OCX", "keywords": ["ocx", "ocindex", "organisierte kriminalität", "crime index", "kriminalität"], "label": "Karte: OCIndex (Organisierte Kriminalität)", "icon": "⚖️", "category": "navigate"},
    {"id": "exit:map:MAFIA", "keywords": ["mafia", "mafia karte", "kartelle", "clans", "ndrangheta", "camorra"], "label": "Karte: Mafia", "icon": "🕵️", "category": "navigate"},
    {"id": "exit:map:CORTEGE", "keywords": ["cortege", "cortège", "demo", "demonstration", "konvoi", "protestzug"], "label": "Karte: Cortège / Demos", "icon": "🚘", "category": "navigate"},
    {"id": "exit:map:PROTEST", "keywords": ["protest", "proteste", "demos", "unruhen", "protest karte", "protest live"], "label": "Karte: Protest-Livekarte", "icon": "✊", "category": "navigate"},
    {"id": "exit:map:ICE", "keywords": ["ice", "grenzen", "abschiebung", "migration", "ice karte"], "label": "Karte: ICE / Migration", "icon": "🧊", "category": "navigate"},
    {"id": "exit:map:BRD", "keywords": ["brd", "deutschland karte", "polizei", "lagekarte deutschland"], "label": "Karte: BRD Lagekarte", "icon": "🚨", "category": "navigate"},
    {"id": "exit:map:UNREST", "keywords": ["unrest", "aufstand", "unruhen", "ausschreitungen", "konflikt karte"], "label": "Karte: Unrest / Aufstände", "icon": "🔥", "category": "navigate"},
    {"id": "exit:map:RADAR", "keywords": ["radar karte", "flugzeuge karte", "adsb", "flightradar", "flugverkehr", "airspace"], "label": "Karte: Flug-Radar (ADS-B)", "icon": "📡", "category": "navigate"},
    {"id": "exit:map:SDR", "keywords": ["sdr karte", "websdr karte", "kurzwelle", "funkempfänger", "amateurfunk", "radio karte"], "label": "Karte: WebSDR-Empfänger", "icon": "📻", "category": "navigate"},
    {"id": "exit:map:ROUTE", "keywords": ["route", "routing", "postcard", "navigation", "routenplaner"], "label": "Karte: Route / Postcard", "icon": "🧭", "category": "navigate"},
    {"id": "exit:map:STROM", "keywords": ["strom", "stromkarte", "electricity", "electricity maps", "co2", "strommix", "kraftwerke"], "label": "Karte: Strom (Electricity Maps)", "icon": "⚡", "category": "navigate"},
    {"id": "exit:map:ENERGY", "keywords": ["energy", "energie", "energiekarte", "gas", "öl", "energienetz"], "label": "Karte: Energy / Energie", "icon": "🔌", "category": "navigate"},
    {"id": "exit:map:GRID", "keywords": ["grid", "stromnetz", "hochspannung", "leitungen", "blackout", "umspannwerk"], "label": "Karte: Grid / Stromnetz", "icon": "🗼", "category": "navigate"},
    {"id": "exit:map:TESSERA", "keywords": ["tessera karte", "satelliten embeddings", "geotessera", "erdbeobachtung"], "label": "Karte: Tessera (Satelliten-Embeddings)", "icon": "🛰️", "category": "navigate"},
    {"id": "exit:map:WID", "keywords": ["wid", "ungleichheit", "inequality", "vermögen", "einkommen", "world inequality"], "label": "Karte: WID (Welt-Ungleichheit)", "icon": "📊", "category": "navigate"},
    {"id": "exit:map:PULSE", "keywords": ["pulse", "weltpuls", "live pulse", "aktivität"], "label": "Karte: Pulse (Live-Weltpuls)", "icon": "💓", "category": "navigate"},

    # --- Self-built Map Overlays & Controls ---
    {"id": "exit:btn:wm-osm-toggle-btn", "keywords": ["osm", "openstreetmap", "poi", "punkte", "krankenhäuser", "kraftwerke", "radiosender", "bunker", "leuchttürme"], "label": "OSM OpenStreetMap POI-Layer", "icon": "📍", "category": "navigate"},
    {"id": "exit:btn:wm-satellite-btn", "keywords": ["satellit", "satellitenbild", "satellite", "luftbild", "basemap", "esri"], "label": "Satellitenbild umschalten (Esri Satellite)", "icon": "🛰️", "category": "navigate"},
    {"id": "exit:layer:wm-rain-cb", "keywords": ["regenradar", "rain", "regen", "niederschlag", "rainviewer"], "label": "Regenradar-Overlay umschalten", "icon": "🌧️", "category": "navigate"},
    {"id": "exit:layer:wm-aurora-cb", "keywords": ["aurora", "polarlicht", "nordlicht", "kp index", "sonnensturm"], "label": "Polarlicht / Aurora-Overlay umschalten", "icon": "🌌", "category": "navigate"},

    # --- Self-built Topbar Tools, Portals & Settings ---
    {"id": "exit:btn:wm-ddg-tab-btn", "keywords": ["websuche", "suchen", "duckduckgo", "ddg", "internet suche", "web search"], "label": "Websuche (DuckDuckGo)", "icon": "🔍", "category": "actions"},
    {"id": "exit:btn:wm-youtube-tab-btn", "keywords": ["youtube", "yt", "videos", "youtube suche", "livestreams youtube"], "label": "YouTube Tab öffnen", "icon": "▶️", "category": "actions"},
    {"id": "exit:btn:wm-rosstat-tab-btn", "keywords": ["rosstat", "rosstat leaks", "leaks", "kriegsopfer", "russland verluste", "combat deaths"], "label": "Rosstat-Leaks (Russische Kriegsopfer)", "icon": "📄", "category": "actions"},
    {"id": "exit:btn:wm-afd-tab-btn", "keywords": ["afd", "afd verbotsverfahren", "verbotsverfahren", "verbot", "rechtsextremismus", "forschungsportal"], "label": "AfD-Verbotsverfahren (Forschungsportal)", "icon": "⚖️", "category": "actions"},
    {"id": "exit:btn:wm-news-tab-btn", "keywords": ["exit news", "news portal", "nachrichtenportal", "zeitungen", "presse", "übersetzer", "74 portale"], "label": "EXIT-News Portal (74 Portale & Übersetzer)", "icon": "📰", "category": "actions"},
    {"id": "exit:btn:live-news-settings", "keywords": ["kanaleinstellungen", "tv einstellungen", "sender hinzufügen", "iptv", "live news settings", "kanäle verwalten", "tv sender"], "label": "Live-Nachrichten: Kanaleinstellungen (⚙ / IPTV)", "icon": "⚙️", "category": "actions"},
    {"id": "exit:btn:wm-quality-btn", "keywords": ["qualität", "grafik", "quality", "dpr", "performance", "auflösung", "3d qualität"], "label": "3D-Qualität / Grafikstufe umschalten", "icon": "🎛️", "category": "actions"},
]

old_ln = '{id:"panel:live-news",keywords:["news","live news","headlines"],label:"Panel: Live News",icon:"📰",category:"panels"}'
new_ln = (
    ",".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in custom_commands)
    + ',{id:"panel:live-news",keywords:["news","live news","live nachrichten","livestream","tv","fernsehen","tagesschau","sender","headlines"],label:"Panel: Live News",icon:"📰",category:"panels"}'
)
assert s.count(old_ln) == 1
s = s.replace(old_ln, new_ln, 1)

# 3) Raise max command matches 5 -> 12
assert s.count("const _t=5,Dt=24,Ht=5,") == 1
s = s.replace("const _t=5,Dt=24,Ht=5,", "const _t=12,Dt=24,Ht=5,", 1)

# 4) Allow "exit" prefix in isModalCommandVisible & isCommandExecutable!
old_vis = '["nav","country","time","view"].includes(e)'
new_vis = '["nav","country","time","view","exit"].includes(e)'
assert s.count(old_vis) == 1, f"isModalCommandVisible count={s.count(old_vis)}"
s = s.replace(old_vis, new_vis, 1)

old_exec = 'case"nav":case"country":return!0;'
new_exec = 'case"nav":case"country":case"exit":return!0;'
assert s.count(old_exec) == 1, f"isCommandExecutable count={s.count(old_exec)}"
s = s.replace(old_exec, new_exec, 1)

# 5) Add case "exit": executor inside applyCommand(t, e={})
old_switch = 'switch(n){case"nav":{'
new_switch = (
    'switch(n){case"exit":{'
    'const _p=r.indexOf(":");const _k=_p===-1?"":r.slice(0,_p);const _v=_p===-1?r:r.slice(_p+1);'
    'if(_k==="panel"){'
    'const _el=document.getElementById(_v)||document.querySelector(`[data-panel="${_v}"]`);'
    'if(_el){_el.scrollIntoView({behavior:"smooth",block:"center"});const _prev=_el.style.outline;_el.style.outline="2px solid #00e5ff";setTimeout(()=>{_el.style.outline=_prev},2200);return!0}'
    'return!1'
    '}else if(_k==="map"){'
    'const _bar=document.getElementById("mapDimensionToggle");'
    'const _btns=_bar?Array.from(_bar.querySelectorAll(".map-dim-btn")):[];'
    'const _b=_btns.find(x=>x.textContent.trim().toUpperCase()===_v.toUpperCase());'
    'if(_b){const _m=document.getElementById("mapSection")||_bar.closest(".map-section");_m&&_m.scrollIntoView({behavior:"smooth",block:"start"});_b.click();return!0}'
    'return!1'
    '}else if(_k==="btn"){'
    'const _b=_v==="live-news-settings"?document.querySelector(".live-news-settings-btn"):document.getElementById(_v);'
    'if(_b){_b.click();return!0}'
    'return!1'
    '}else if(_k==="layer"){'
    'const _cb=document.getElementById(_v);'
    'if(_cb){_cb.click();return!0}'
    'return!1'
    '}break}case"nav":{'
)
assert s.count(old_switch) == 1
s = s.replace(old_switch, new_switch, 1)

sm_path.write_text(s, encoding="utf-8")
print(f"Patched search-manager-CdtHiLA2.js cleanly ({len(custom_commands)} exit:* + 4 enriched native panels), len={len(s)}")
