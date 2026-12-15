from pathlib import Path
import re

# --- 1) Patch panels-news-DX2GzSsN.js ---
p_path = Path("/opt/worldmonitor/dist/assets/panels-news-DX2GzSsN.js")
p = p_path.read_text(encoding="utf-8")

# 1a) Add 13 distinct missing Q channels into $ (before ],Qt=[)
extra_channels = (
    ',{id:"rainews24",name:"Rai News 24",handle:"@Rainews",youtubeChannelId:"UC1gTZRXKmkBwDN7cdh3EXnH",hlsUrl:"https://d3k8wzt41aflvx.cloudfront.net/RAINEWS24/Live.m3u8",externalStreamUrl:"https://www.rainews.it/dirette/diretta-rainews24"}'
    ',{id:"dw-deutsch",name:"DW Deutsch",handle:"@dwdeutsch",youtubeChannelId:"UCMIgOXM2JEQ2Pv2d0_PVfcg",hlsUrl:"https://dwamdstream101.akamaized.net/hls/live/2015524/dwstream101/master.m3u8"}'
    ',{id:"dw-en",name:"DW English",hlsUrl:"/worldmapp/exit-api/tv/stream?channel=dw-en"}'
    ',{id:"zdfinfo",name:"ZDFinfo",hlsUrl:"https://zdf-hls-17.akamaized.net/hls/live/2016500/de/high/master.m3u8"}'
    ',{id:"arte-de",name:"ARTE Deutsch",hlsUrl:"https://artesimulcast.akamaized.net/hls/live/2030993/artelive_de/index.m3u8"}'
    ',{id:"arte-fr",name:"ARTE Français",hlsUrl:"https://artesimulcast.akamaized.net/hls/live/2031003/artelive_fr/index.m3u8"}'
    ',{id:"euronews-en",name:"Euronews EN",hlsUrl:"/worldmapp/exit-api/tv/stream?channel=euronews-en"}'
    ',{id:"nex24",name:"NEX24",handle:"@nex24tv",youtubeChannelId:"UC4d0kr0krzovZYTqZW17BXQ"}'
    ',{id:"msnbc",name:"MSNBC",hlsUrl:"/worldmapp/exit-api/tv/stream?channel=msnbc"}'
    ',{id:"tyt",name:"TYT Live",handle:"@TheYoungTurks",youtubeChannelId:"UC1yBKRuGpC1tSM73A0ZjYjQ",hlsUrl:"https://tyt-samsungus.amagi.tv/playlist.m3u8"}'
    ',{id:"france24-es",name:"France 24 Español",handle:"@France24_es",youtubeChannelId:"UCUdOoVWuWmgo1wByzcsyKDQ",hlsUrl:"https://live.france24.com/hls/live/2037220-b/F24_ES_HI_HLS/master_2300.m3u8"}'
    ',{id:"france24-ar",name:"France 24 Arabic",handle:"@France24_ar",youtubeChannelId:"UCdTyuXgmJkG_O8_75eqej-w",hlsUrl:"https://live.france24.com/hls/live/2037222-b/F24_AR_HI_HLS/master_2300.m3u8"}'
    ',{id:"africanews-fr",name:"Africanews FR",hlsUrl:"/worldmapp/exit-api/tv/stream?channel=africanews-fr"}'
)

old_qt_anchor = "],Qt=["
assert p.count(old_qt_anchor) == 1, f"Expected 1 Qt anchor, got {p.count(old_qt_anchor)}"
p = p.replace(old_qt_anchor, extra_channels + "],Qt=[", 1)

# 1b) Update Qt regions to include the 13 extra channels and remove duplicate "the-guardian" from eu
old_qt = 'Qt=[{key:"na",labelKey:"components.liveNews.regionNorthAmerica",channelIds:["bloomberg","cnbc","yahoo","cnn","fox-news","newsmax","abc-news","cbs-news","nbc-news","cbc-news","ctv-news","reuters-tv","nasa"]},{key:"eu",labelKey:"components.liveNews.regionEurope",channelIds:["rainews24","sky","euronews","dw","france24","bbc-news","gb-news","the-guardian","france24-en","phoenix","rtp3","welt","rtve","trt-haber","ntv-turkey","cnn-turk","tv-rain","rt","rt-de","tvp-info","telewizja-republika","tagesschau24","euronews-fr","euronews-gr","skai-tv","ert-news","france24-fr","france-info","bfmtv","tv5monde-info","nrk1","aljazeera-balkans"]},{key:"latam",labelKey:"components.liveNews.regionLatinAmerica",channelIds:["cnn-brasil","jovem-pan","record-news","band-jornalismo","tn-argentina","c5n","milenio","noticias-caracol","ntn24","t13","dw-espanol","rt-espanol","cgtn-espanol"]},{key:"asia",labelKey:"components.liveNews.regionAsia",channelIds:["tbs-news","ann-news","ntv-news","cti-news","cgtn","wion","ndtv","cna-asia","nhk-world","arirang-news","india-today","abp-news"]},{key:"me",labelKey:"components.liveNews.regionMiddleEast",channelIds:["alarabiya","aljazeera","al-hadath","sky-news-arabia","trt-world","iran-intl","press-tv","cgtn-arabic","kan-11","i24-news","asharq-news","aljazeera-arabic","aljazeera-mubasher","alarabiya-business","al-qahera-news","dw-arabic","rt-arabic","rudaw"]},{key:"africa",labelKey:"components.liveNews.regionAfrica",channelIds:["africanews","channels-tv","ktn-news","enca","sabc-news","arise-news"]},{key:"oc",labelKey:"components.liveNews.regionOceania",channelIds:["abc-news-au"]}]'
new_qt = 'Qt=[{key:"na",labelKey:"components.liveNews.regionNorthAmerica",channelIds:["bloomberg","cnbc","yahoo","cnn","msnbc","tyt","fox-news","newsmax","abc-news","cbs-news","nbc-news","cbc-news","ctv-news","reuters-tv","nasa"]},{key:"eu",labelKey:"components.liveNews.regionEurope",channelIds:["tagesschau24","phoenix","dw","dw-deutsch","dw-en","welt","zdfinfo","arte-de","arte-fr","euronews","euronews-en","euronews-fr","euronews-gr","rt-de","rainews24","france24","france24-en","france24-fr","france-info","bfmtv","tv5monde-info","bbc-news","sky","gb-news","tv-rain","rt","rtp3","rtve","trt-haber","ntv-turkey","cnn-turk","tvp-info","telewizja-republika","skai-tv","ert-news","nrk1","aljazeera-balkans","nex24"]},{key:"latam",labelKey:"components.liveNews.regionLatinAmerica",channelIds:["cnn-brasil","jovem-pan","record-news","band-jornalismo","tn-argentina","c5n","milenio","noticias-caracol","ntn24","t13","dw-espanol","rt-espanol","cgtn-espanol","france24-es"]},{key:"asia",labelKey:"components.liveNews.regionAsia",channelIds:["tbs-news","ann-news","ntv-news","cti-news","cgtn","wion","ndtv","cna-asia","nhk-world","arirang-news","india-today","abp-news"]},{key:"me",labelKey:"components.liveNews.regionMiddleEast",channelIds:["alarabiya","aljazeera","al-hadath","sky-news-arabia","trt-world","iran-intl","press-tv","cgtn-arabic","kan-11","i24-news","asharq-news","aljazeera-arabic","aljazeera-mubasher","alarabiya-business","al-qahera-news","dw-arabic","rt-arabic","france24-ar","rudaw"]},{key:"africa",labelKey:"components.liveNews.regionAfrica",channelIds:["africanews","africanews-fr","channels-tv","ktn-news","enca","sabc-news","arise-news"]},{key:"oc",labelKey:"components.liveNews.regionOceania",channelIds:["abc-news-au"]}]'
assert p.count(old_qt) == 1, "Qt block not matched"
p = p.replace(old_qt, new_qt, 1)

# 1c) Unlock $e() so self-hosted users see all optional channels without geo-hiding
old_ge = 'function $e(u){if(!u)return $;const f=u.toUpperCase();return $.filter(e=>!e.geoAvailability||e.geoAvailability.includes(f))}'
new_ge = 'function $e(){return $}'
assert p.count(old_ge) == 1, "$e function not matched"
p = p.replace(old_ge, new_ge, 1)

# 1d) Update de() migration -> exit-live-curated-v20261215 + deduplication + strict 34 curated default on first load
old_de_mig = 'O==="full"&&!D("exit-live-curated-v20261214",!1)&&(f.splice(0,f.length,...Se.order),_(F.liveChannels,{...u,order:[...Se.order]}),_("exit-live-curated-v20261214",!0),_("exit-rainews24-added-v1",!0));'
new_de_mig = 'if(O!=="tech"&&O!=="happy"&&!D("exit-live-curated-v20261215",!1)){const _kc=(u.custom??[]).filter(r=>r&&r.id&&!String(r.id).startsWith("iptv-"));const _no=[...Se.order,..._kc.map(r=>r.id)];f.splice(0,f.length,..._no);_(F.liveChannels,{...u,order:_no,custom:_kc});_("exit-live-curated-v20261215",!0);_("exit-live-curated-v20261214",!0);_("exit-rainews24-added-v1",!0)}'
assert p.count(old_de_mig) == 1, "de migration not matched"
p = p.replace(old_de_mig, new_de_mig, 1)

old_de_push = 'const s=[];for(const r of f){const n=e.get(r);n&&s.push(n)}return s}'
new_de_push = 'const s=[],_seen=new Set;for(const r of f){if(_seen.has(r))continue;_seen.add(r);const n=e.get(r);n&&s.push(n)}return s}'
assert p.count(old_de_push) == 1, "de push loop not matched"
p = p.replace(old_de_push, new_de_push, 1)

# 1e) Fix insertLiveCountBadge to show active channel count (this.channels.length) instead of $.length (95)
old_badge_init = 'this.insertLiveCountBadge($.length),this.youtubeOrigin=I.resolveYouTubeOrigin(),this.playerElementId=`live-news-player-${Date.now()}`,this.channels=de(),this.channels.length===0&&(this.channels=oe());'
new_badge_init = 'this.youtubeOrigin=I.resolveYouTubeOrigin(),this.playerElementId=`live-news-player-${Date.now()}`,this.channels=de(),this.channels.length===0&&(this.channels=oe()),this.insertLiveCountBadge(this.channels.length);'
assert p.count(old_badge_init) == 1, "badge init not matched"
p = p.replace(old_badge_init, new_badge_init, 1)

# 1f) Sync header badge count in refreshChannelSwitcher()
old_refresh = 'refreshChannelSwitcher(){if(this.channelSwitcher){y(this.channelSwitcher,v("","legacy direct innerHTML migration"));for(const e of this.channels)this.channelSwitcher.appendChild(this.createChannelButton(e))}}'
new_refresh = 'refreshChannelSwitcher(){const _b=this.header&&this.header.querySelector(".panel-live-count");_b&&(_b.textContent=String(this.channels.length));if(this.channelSwitcher){y(this.channelSwitcher,v("","legacy direct innerHTML migration"));for(const e of this.channels)this.channelSwitcher.appendChild(this.createChannelButton(e))}}'
assert p.count(old_refresh) == 1, "refreshChannelSwitcher not matched"
p = p.replace(old_refresh, new_refresh, 1)

# 1g) Neutralize _fetchIptvChannels() so nothing can ever auto-dump IPTV channels onto first load
old_iptv = re.search(r'async _fetchIptvChannels\(\)\{try\{const r=await fetch\("/worldmapp/tv-channels\.json".*?\}catch\(e\)\{\}\}', p)
assert old_iptv is not None, "_fetchIptvChannels not matched"
p = p[:old_iptv.start()] + "async _fetchIptvChannels(){}" + p[old_iptv.end():]

p_path.write_text(p, encoding="utf-8")
print("Patched panels-news-DX2GzSsN.js successfully, len:", len(p))

# --- 2) Patch live-channels-window-BtM-Gzq-.js ---
w_path = Path("/opt/worldmonitor/dist/assets/live-channels-window-BtM-Gzq-.js")
w = w_path.read_text(encoding="utf-8")

# 2a) Default tab to Europe ("eu")
old_s = 'let S="na";'
assert w.count(old_s) == 1, "let S not matched"
w = w.replace(old_s, 'let S="eu";', 1)

# 2b) Keep region cards in sync when removing a channel via X button in top list
old_rm = 'd.addEventListener("click",a=>{a.stopPropagation(),i=i.filter(r=>r.id!==n.id),L(i),C(e)})'
new_rm = 'd.addEventListener("click",a=>{a.stopPropagation(),i=i.filter(r=>r.id!==n.id),L(i),C(e),U(e)})'
assert w.count(old_rm) == 1, "remove-x listener not matched"
w = w.replace(old_rm, new_rm, 1)

# 2c) Support a.label fallback in U(e) and render cards only for active tab (instant performance even with 700+ IPTV channels!)
old_u_label = 'const h=u(a.labelKey)??a.key.toUpperCase();'
new_u_label = 'const h=a.label??u(a.labelKey)??a.key.toUpperCase();'
assert w.count(old_u_label) == 1, "U label not matched"
w = w.replace(old_u_label, new_u_label, 1)

old_u_loop = 'for(const a of x){const r=document.createElement("div");r.className="live-news-manage-tab-content"+(a.key===S?" active":"");const l=document.createElement("div");l.className="live-news-manage-card-grid";let m=0;for(const c of a.channelIds){const h=E.get(c);if(!h||t&&!h.name.toLowerCase().includes(t)&&!((d=h.handle)!=null&&d.toLowerCase().includes(t)))continue;const v=s.has(c);l.appendChild(ee(h,v,e)),m++}if(m===0&&t){const c=document.createElement("div");c.className="live-news-manage-empty",c.textContent=(u("components.liveNews.noResults")??\'No channels found matching "{{term}}"\').replace("{{term}}",t),r.appendChild(c)}else r.appendChild(l);o.appendChild(r)}'
new_u_loop = 'for(const a of x){const r=document.createElement("div");r.className="live-news-manage-tab-content"+(a.key===S?" active":"");if(a.key!==S){o.appendChild(r);continue}const l=document.createElement("div");l.className="live-news-manage-card-grid";let m=0;const _lim=!t&&a.key==="iptv"?120:a.channelIds.length;for(const c of a.channelIds){const h=E.get(c);if(!h||t&&!h.name.toLowerCase().includes(t)&&!((d=h.handle)!=null&&d.toLowerCase().includes(t)))continue;if(m>=_lim)break;const v=s.has(c);l.appendChild(ee(h,v,e)),m++}if(m===0&&t){const c=document.createElement("div");c.className="live-news-manage-empty",c.textContent=(u("components.liveNews.noResults")??\'No channels found matching "{{term}}"\').replace("{{term}}",t),r.appendChild(c)}else{r.appendChild(l);if(!t&&a.key==="iptv"&&a.channelIds.length>_lim){const _hint=document.createElement("div");_hint.className="live-news-manage-empty";_hint.textContent=`Zeige ${_lim} von ${a.channelIds.length} IPTV-Sendern — oben suchen für alle Sender`;r.appendChild(_hint)}}o.appendChild(r)}'
assert w.count(old_u_loop) == 1, "U loop not matched"
w = w.replace(old_u_loop, new_u_loop, 1)

# 2d) Also call U(b) when clicking Restore defaults
old_restore = '(W=document.getElementById("liveChannelsRestoreBtn"))==null||W.addEventListener("click",()=>{const e=Y();e.length!==0&&(i=[...i,...e],L(i),C(b))})'
new_restore = '(W=document.getElementById("liveChannelsRestoreBtn"))==null||W.addEventListener("click",()=>{const e=Y();e.length!==0&&(i=[...i,...e],L(i),C(b),U(b))})'
assert w.count(old_restore) == 1, "restore listener not matched"
w = w.replace(old_restore, new_restore, 1)

# 2e) Lazily load /worldmapp/tv-channels.json ONLY inside Settings modal as an opt-in "IPTV Global" tab
old_init_end = 'K(b),C(b),U(b),'
new_init_end = 'K(b),C(b),U(b),(async()=>{try{const _r=await fetch("/worldmapp/tv-channels.json",{cache:"no-cache"});if(!_r.ok)return;const _j=await _r.json();const _seenNames=new Set(Array.from(E.values()).map(v=>v.name.toLowerCase()));const _ids=[];for(const _c of _j.channels||[]){if(_c.status!=="PLAYBACK_CONFIRMED"||!_c.url||!String(_c.url).startsWith("https://"))continue;const _nm=String(_c.name||"").replace(/\\s*\\(\\d+p\\)\\s*/gi,"").trim().slice(0,32);if(!_nm||_seenNames.has(_nm.toLowerCase()))continue;_seenNames.add(_nm.toLowerCase());const _id="iptv-"+Math.abs([..._c.url].reduce((a,ch)=>(a*33+ch.charCodeAt(0))>>>0,5381));if(E.has(_id))continue;E.set(_id,{id:_id,name:_nm,handle:_c.group||"IPTV",hlsUrl:_c.url,useFallbackOnly:!0});_ids.push(_id)}if(_ids.length&&!x.some(r=>r.key==="iptv")){x.push({key:"iptv",label:"IPTV Global",labelKey:"components.liveNews.regionIptv",channelIds:_ids});U(b)}}catch{}})(),'
assert w.count(old_init_end) == 1, "init_end not matched"
w = w.replace(old_init_end, new_init_end, 1)

w_path.write_text(w, encoding="utf-8")
print("Patched live-channels-window-BtM-Gzq-.js successfully, len:", len(w))
