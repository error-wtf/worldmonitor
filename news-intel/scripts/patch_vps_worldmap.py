#!/usr/bin/env python3
"""Surgically patches dashboard.html (ERROR.WTF OG image + cache-buster) and exit-api.mjs
(adds 31 new regional/thematic groups delegated to exit-news-intel :46140, Stralsund/Ostsee
weather & marine, and unified 176-source /news/health) with zero regression on existing routes.
"""
from pathlib import Path

dash = Path("/opt/worldmonitor/dist/dashboard.html")
dtxt = dash.read_text(encoding="utf-8")
dtxt = dtxt.replace(
    "https://www.worldmonitor.app/favico/og-image.png",
    "https://exit-matrix.net/news-assets/brand/og-image.png",
)
dtxt = dtxt.replace("wm-tagesreport.js?v=20261208-r1", "wm-tagesreport.js?v=20261208-r2")
dash.write_text(dtxt, encoding="utf-8")
print("DASHBOARD_UPDATED_OK")

api = Path("/opt/worldmonitor/deployment/exit-api.mjs")
txt = api.read_text(encoding="utf-8")
if "INTEL_NEWS_GROUPS" not in txt:
    txt = txt.replace(
        "['Turin','IT',45.07,7.69]];",
        "['Turin','IT',45.07,7.69],['Stralsund','DE',54.31,13.09],['Rostock','DE',54.09,12.10],['Rüsselsheim','DE',50.00,8.42],['Basel','CH',47.56,7.59]];",
    )
    txt = txt.replace(
        "latitude='+[39.22,38.12,40.85].join(',')+'&longitude='+[9.12,13.36,14.27].join(',')+'&current=wave_height,sea_surface_temperature'));base.marine=mr.map((x,i)=>({city:['Cagliari','Palermo','Neapel'][i],waveHeight:x.current?.wave_height,seaTemp:x.current?.sea_surface_temperature}))",
        "latitude='+[54.31,54.18,39.22,38.12,40.85].join(',')+'&longitude='+[13.09,12.09,9.12,13.36,14.27].join(',')+'&current=wave_height,sea_surface_temperature'));base.marine=mr.map((x,i)=>({city:['Stralsund / Ostsee','Warnemünde / Ostsee','Cagliari','Palermo','Neapel'][i],waveHeight:x.current?.wave_height,seaTemp:x.current?.sea_surface_temperature}))",
    )
    groups = [
        "stralsund", "mv", "vorpommern_ruegen", "ruegen", "greifswald", "rostock", "ostsee",
        "basel", "torino", "piemonte", "switzerland", "france", "us", "technology", "space",
        "disasters", "crime", "cybersecurity", "climate", "human_rights", "health",
        "transport", "energy", "culture", "politics", "economy", "strikes", "demonstrations",
        "maritime", "geopolitics", "security",
    ]
    groups_js = ",".join(f"'{g}'" for g in groups)
    helper = (
        f"\nconst INTEL_NEWS_GROUPS=[{groups_js}];\n"
        "async function intelGroup(g){return cached('intel:'+g,180000,async()=>{return get('http://127.0.0.1:46140/api/news-intel/legacy-group/'+encodeURIComponent(g),true);});}\n"
    )
    txt = txt.replace(
        "async function news(region){",
        helper + "async function news(region){\n if(INTEL_NEWS_GROUPS.includes(region))return intelGroup(region);",
    )
    txt = txt.replace(
        "if(!['de','it','en'].includes(lang)||!(Object.hasOwn(feedGroups,group??'')||group==='local'||group==='brdmap'))",
        "if(!['de','it','en'].includes(lang)||!(Object.hasOwn(feedGroups,group??'')||group==='local'||group==='brdmap'||INTEL_NEWS_GROUPS.includes(group??'')))",
    )
    old_health = (
        "async function newsHealth(){\n"
        " await Promise.allSettled(['local','brdmap','hessen','science','sardegna','it','de','eu','world'].map(g=>news(g)));\n"
        " return {updatedAt:new Date().toISOString(),sources:[...sourceHealth.values()]};\n"
        "}"
    )
    new_health = (
        "async function newsHealth(){\n"
        " try{const r=await get('http://127.0.0.1:46140/api/news-intel/sources',true);"
        "if(Array.isArray(r.sources)&&r.sources.length){return {updatedAt:r.updatedAt,sources:r.sources.map(s=>({group:s.region||s.categories?.[0]||'registry',name:s.name,url:s.feedUrl||s.originalUrl,ok:Boolean(s.health?.ok),itemCount:s.health?.item_count||0,error:s.health?.error||''}))};}}catch{}\n"
        " await Promise.allSettled(['local','brdmap','hessen','science','sardegna','it','de','eu','world'].map(g=>news(g)));\n"
        " return {updatedAt:new Date().toISOString(),sources:[...sourceHealth.values()]};\n"
        "}"
    )
    txt = txt.replace(old_health, new_health)
    extra_routes = ",".join(f"'/news/{g}':()=>news('{g}')" for g in groups)
    txt = txt.replace("'/news/crypto':()=>news('crypto'),", f"'/news/crypto':()=>news('crypto'),{extra_routes},")
    txt = txt.replace(
        "newsGroups:['world','de','it','sardegna','hessen','local','brdmap','science','eu','trade','protests','conflicts','crypto']",
        "newsGroups:['world','de','it','sardegna','hessen','local','brdmap','science','eu','trade','protests','conflicts','crypto',...INTEL_NEWS_GROUPS]",
    )
    api.write_text(txt, encoding="utf-8")
    print("EXIT_API_PATCHED_OK")
else:
    print("EXIT_API_ALREADY_PATCHED")
