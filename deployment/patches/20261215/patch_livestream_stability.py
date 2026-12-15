from pathlib import Path

# ==============================================================================
# 1) Patch /opt/worldmonitor/dist/assets/panels-news-DX2GzSsN.js
# ==============================================================================
pn_path = Path("/opt/worldmonitor/dist/assets/panels-news-DX2GzSsN.js")
pn = pn_path.read_text(encoding="utf-8")

# 1a) Reduce HLS cooldown from 300s -> 30s so transient failures can recover quickly
old_cd = 'l(this,"HLS_COOLDOWN_MS",300*1e3);'
new_cd = 'l(this,"HLS_COOLDOWN_MS",30*1e3);l(this,"_hlsWatchdog",null);l(this,"_hlsOnlineHandler",null);'
assert pn.count(old_cd) == 1, f"HLS_COOLDOWN_MS count={pn.count(old_cd)}"
pn = pn.replace(old_cd, new_cd, 1)

# 1b) Clean up HLS watchdog & online listener inside destroyPlayer()
old_dp = 'destroyPlayer(){this.clearBotCheckTimeout(),this.stopMuteSyncPolling(),'
new_dp = 'destroyPlayer(){this._hlsWatchdog&&(clearInterval(this._hlsWatchdog),this._hlsWatchdog=null),this._hlsOnlineHandler&&(window.removeEventListener("online",this._hlsOnlineHandler),this._hlsOnlineHandler=null),this.clearBotCheckTimeout(),this.stopMuteSyncPolling(),'
assert pn.count(old_dp) == 1, f"destroyPlayer count={pn.count(old_dp)}"
pn = pn.replace(old_dp, new_dp, 1)

# 1c) Disable 5-min Eco-Idle kill AND tab-hidden kill on Live-News!
#     Instead, when returning to tab (!document.hidden), gently resume native video if browser paused it and catch up to live edge.
old_idle = (
    'applyIdleMode(){if(this.alwaysOn){this.idleTimeout&&(clearTimeout(this.idleTimeout),this.idleTimeout=null),'
    'this.idleDetectionEnabled&&(te.forEach(e=>{document.removeEventListener(e,this.boundIdleResetHandler)}),this.idleDetectionEnabled=!1),'
    'this.startAlwaysOnPlaybackIfVisible();return}'
    'this.idleDetectionEnabled||(te.forEach(e=>{document.addEventListener(e,this.boundIdleResetHandler,{passive:!0})}),this.idleDetectionEnabled=!0),'
    'this.boundIdleResetHandler()}'
    'setupIdleDetection(){this.boundVisibilityHandler=()=>{document.hidden?(this.idleTimeout&&clearTimeout(this.idleTimeout),W("live-news","hidden")):this.applyIdleMode()},'
    'document.addEventListener("visibilitychange",this.boundVisibilityHandler),'
    'this.boundIdleResetHandler=()=>{this.alwaysOn||(this.idleTimeout&&clearTimeout(this.idleTimeout),this.resumeFromIdle(),this.idleTimeout=setTimeout(()=>this.pauseForIdle(),this.ECO_IDLE_PAUSE_MS))},'
    'this.applyIdleMode()}'
    'pauseForIdle(){this.wasPlayingBeforeIdle=this.isPlaying,this.isPlaying&&(this.isPlaying=!1,this.updateLiveIndicator()),W("live-news","idle")}'
)
new_idle = (
    'applyIdleMode(){this.idleTimeout&&(clearTimeout(this.idleTimeout),this.idleTimeout=null),'
    'this.idleDetectionEnabled&&(te.forEach(e=>{document.removeEventListener(e,this.boundIdleResetHandler)}),this.idleDetectionEnabled=!1),'
    'this.alwaysOn&&this.startAlwaysOnPlaybackIfVisible()}'
    'setupIdleDetection(){this.boundVisibilityHandler=()=>{if(!document.hidden){if(this.isPlaying&&this.nativeVideoElement){const v=this.nativeVideoElement;if(this.hlsInstance&&typeof this.hlsInstance.liveSyncPosition=="number"&&this.hlsInstance.liveSyncPosition>0&&Math.abs(this.hlsInstance.liveSyncPosition-v.currentTime)>25){try{v.currentTime=this.hlsInstance.liveSyncPosition}catch{}}v.paused&&v.play().catch(()=>{})}this.applyIdleMode()}},'
    'document.addEventListener("visibilitychange",this.boundVisibilityHandler),'
    'this.boundIdleResetHandler=()=>{},'
    'this.applyIdleMode()}'
    'pauseForIdle(){}'
)
assert pn.count(old_idle) == 1, f"idle block count={pn.count(old_idle)}"
pn = pn.replace(old_idle, new_idle, 1)

# 1d) Upgrade HLS player in LiveNewsPanel:
#     - lowLatencyMode: false + generous live buffer & retries (8x)
#     - automatic NETWORK_ERROR (startLoad + reloadSource) & MEDIA_ERROR (recoverMediaError + swapAudioCodec) recovery
#     - NEVER wipe i.hlsUrl = void 0 permanently on fallback
#     - 12s stall/ended self-healing watchdog + window "online" reconnect
old_hls = (
    'let a=!1;const r=()=>{a||(a=!0,console.warn("[LiveNews] HLS fatal error for",i.id,e),'
    'this.hlsInstance&&(this.hlsInstance.destroy(),this.hlsInstance=null),s.pause(),s.removeAttribute("src"),'
    'this.nativeVideoElement=null,this.hlsFailureCooldown.set(i.id,Date.now()),this.hlsFailureCooldown.set("srv:"+i.id,Date.now()),'
    'i.hlsUrl=void 0,this.ownsLiveMediaSession(i.id,t)&&(this.ensurePlayerContainer(),this.initializePlayer()))},'
    '{default:n}=await ae(async()=>{const{default:p}=await import("./hls-jw_vZdHi.js");return{default:p}},[]);'
    'if(!(!((c=this.element)!=null&&c.isConnected)||!this.ownsLiveMediaSession(i.id,t))){'
    'if(n.isSupported()){const p=new n({enableWorker:!0,lowLatencyMode:!0});this.hlsInstance=p,p.loadSource(e),p.attachMedia(s),'
    'p.on(n.Events.ERROR,(g,C)=>{C.fatal&&r()}),s.addEventListener("error",r)}'
    'else if(s.canPlayType("application/vnd.apple.mpegurl"))s.src=e,s.addEventListener("error",r);else{r();return}'
)
new_hls = (
    'let a=!1,_netErr=0,_medErr=0,_lastErrAt=0,_lastTime=-1,_stallTicks=0,_reloading=!1;'
    'const r=()=>{a||(a=!0,this._hlsWatchdog&&(clearInterval(this._hlsWatchdog),this._hlsWatchdog=null),'
    'this._hlsOnlineHandler&&(window.removeEventListener("online",this._hlsOnlineHandler),this._hlsOnlineHandler=null),'
    'console.warn("[LiveNews] HLS fatal error after retries for",i.id,e),'
    'this.hlsInstance&&(this.hlsInstance.destroy(),this.hlsInstance=null),s.pause(),s.removeAttribute("src"),'
    'this.nativeVideoElement=null,this.hlsFailureCooldown.set(i.id,Date.now()),this.hlsFailureCooldown.set("srv:"+i.id,Date.now()),'
    'this.ownsLiveMediaSession(i.id,t)&&(this.ensurePlayerContainer(),this.initializePlayer()))},'
    '{default:n}=await ae(async()=>{const{default:p}=await import("./hls-jw_vZdHi.js");return{default:p}},[]);'
    'if(!(!((c=this.element)!=null&&c.isConnected)||!this.ownsLiveMediaSession(i.id,t))){'
    'if(n.isSupported()){'
    'const p=new n({enableWorker:!0,lowLatencyMode:!1,backBufferLength:30,maxBufferLength:30,maxMaxBufferLength:60,liveSyncDurationCount:3,liveMaxLatencyDurationCount:10,manifestLoadingMaxRetry:8,manifestLoadingRetryDelay:1500,levelLoadingMaxRetry:8,levelLoadingRetryDelay:1500,fragLoadingMaxRetry:8,fragLoadingRetryDelay:1500,startFragPrefetch:!0});'
    'this.hlsInstance=p,p.loadSource(e),p.attachMedia(s);'
    'const _kick=(fullReload)=>{if(a||this.hlsInstance!==p||!this.ownsLiveMediaSession(i.id,t))return;try{if(fullReload){p.stopLoad();p.loadSource(e);p.startLoad(-1)}else{if(typeof p.liveSyncPosition=="number"&&p.liveSyncPosition>0){try{s.currentTime=p.liveSyncPosition}catch{}}p.startLoad(-1)}this.isPlaying&&s.play().catch(()=>{})}catch{}};'
    'p.on(n.Events.ERROR,(g,C)=>{if(!C.fatal||a||this.hlsInstance!==p)return;const now=Date.now();if(now-_lastErrAt>12e4){_netErr=0;_medErr=0}_lastErrAt=now;'
    'if(C.type===n.ErrorTypes.NETWORK_ERROR&&_netErr<6){_netErr++;const delay=Math.min(8e3,1500*_netErr);setTimeout(()=>_kick(_netErr>=3),delay);return}'
    'if(C.type===n.ErrorTypes.MEDIA_ERROR&&_medErr<4){_medErr++;try{_medErr===2&&p.swapAudioCodec();p.recoverMediaError();this.isPlaying&&s.play().catch(()=>{})}catch{r()}return}'
    'r()});'
    's.addEventListener("ended",()=>{if(!a&&this.isPlaying&&this.hlsInstance===p)_kick(!0)});'
    's.addEventListener("error",()=>{if(!a&&this.hlsInstance===p&&_medErr<4){_medErr++;try{p.recoverMediaError();_kick(!1);return}catch{}}r()});'
    'this._hlsOnlineHandler=()=>{if(!a&&this.isPlaying&&this.hlsInstance===p)_kick(!0)};'
    'window.addEventListener("online",this._hlsOnlineHandler);'
    'this._hlsWatchdog=setInterval(()=>{if(a||this.nativeVideoElement!==s||this.hlsInstance!==p||!this.ownsLiveMediaSession(i.id,t)){this._hlsWatchdog&&(clearInterval(this._hlsWatchdog),this._hlsWatchdog=null);return}'
    'if(!this.isPlaying){_stallTicks=0;_lastTime=s.currentTime;return}'
    'const ct=s.currentTime;if(!s.ended&&ct!==_lastTime&&ct>0){_lastTime=ct;_stallTicks=0;_reloading=!1;return}'
    '_stallTicks++;if(_stallTicks===2){_kick(!1)}else if(_stallTicks>=4&&!_reloading){_reloading=!0;_kick(!0);_stallTicks=1}},12e3)}'
    'else if(s.canPlayType("application/vnd.apple.mpegurl")){s.src=e;s.addEventListener("ended",()=>{this.isPlaying&&this.nativeVideoElement===s&&(s.src=e,s.play().catch(()=>{}))});s.addEventListener("error",r)}else{r();return}'
)
assert pn.count(old_hls) == 1, f"HLS block count={pn.count(old_hls)}"
pn = pn.replace(old_hls, new_hls, 1)

# 1e) Radio auto-reconnect on transient relay error / stall / ended (up to 6 retries, reset on playing)
old_radio = (
    'connectStation(e,t,s){this.disconnectSource();const i=this.attempt,a=e.format==="hls"||/\\.m3u8(?:\\?|$)/i.test(e.url);'
    'this.usingRelay=t||a||/^http:\\/\\//i.test(e.url);const r=this.usingRelay?`${location.origin}/worldmapp/radio/stream?station=${encodeURIComponent(e.id)}`:e.url;'
    'this.wantsPlayback=!0;const n=new Audio;this.audio=n,n.preload="none",n.volume=this.prefs.volume,n.dataset.stationId=e.id,n.className="radio-audio",n.hidden=!0,this.content.appendChild(n),'
    'this.sourceEvents=new AbortController;const c={signal:this.sourceEvents.signal},d=()=>this.attempt===i&&this.wantsPlayback,'
    'p=()=>{d()&&(this.usingRelay?this.halt("error"):this.connectStation(e,!0,s))},'
    'g=()=>{this.clearWatchdog(),this.watchdog=setTimeout(()=>{d()&&(s?this.halt("error"):this.connectStation(e,!0,!0))},15e3)};'
    'n.addEventListener("playing",()=>{d()&&(this.clearWatchdog(),this.setState("playing"))},c);'
)
new_radio = (
    'connectStation(e,t,s,rc=0){this.disconnectSource();const i=this.attempt,a=e.format==="hls"||/\\.m3u8(?:\\?|$)/i.test(e.url);'
    'this.usingRelay=t||a||/^http:\\/\\//i.test(e.url);const r=this.usingRelay?`${location.origin}/worldmapp/radio/stream?station=${encodeURIComponent(e.id)}`:e.url;'
    'this.wantsPlayback=!0;const n=new Audio;this.audio=n,n.preload="none",n.volume=this.prefs.volume,n.dataset.stationId=e.id,n.className="radio-audio",n.hidden=!0,this.content.appendChild(n),'
    'this.sourceEvents=new AbortController;const c={signal:this.sourceEvents.signal},d=()=>this.attempt===i&&this.wantsPlayback,'
    '_retry=()=>{if(!d())return;if(!this.usingRelay){this.connectStation(e,!0,s,0);return}if(rc>=6){this.halt("error");return}this.setState("buffering");this.clearWatchdog();const delay=Math.min(2e4,2e3*(rc+1));this.watchdog=setTimeout(()=>{d()&&this.connectStation(e,!0,!0,rc+1)},delay)},'
    'p=()=>{_retry()},'
    'g=()=>{this.clearWatchdog(),this.watchdog=setTimeout(()=>{d()&&_retry()},2e4)};'
    'n.addEventListener("playing",()=>{d()&&(rc=0,this.clearWatchdog(),this.setState("playing"))},c);'
)
assert pn.count(old_radio) == 1, f"Radio block count={pn.count(old_radio)}"
pn = pn.replace(old_radio, new_radio, 1)

pn_path.write_text(pn, encoding="utf-8")
print("Patched panels-news-DX2GzSsN.js successfully, len:", len(pn))

# ==============================================================================
# 2) Patch /opt/worldmonitor/dist/assets/panels-intel-D--FTrTX.js (Live Webcams)
#    Disable 5-min Eco-Idle teardown AND tab-hidden teardown so webcams stay live!
# ==============================================================================
pi_path = Path("/opt/worldmonitor/dist/assets/panels-intel-D--FTrTX.js")
pi = pi_path.read_text(encoding="utf-8")

old_wc_idle = (
    'setupIdleDetection(){this.boundVisibilityHandler=()=>{if(document.hidden){this.idleTimeout&&clearTimeout(this.idleTimeout),this.teardownPlayback("hidden");return}'
    'this.isIdle&&(this.isIdle=!1,this.isVisible&&this.render()),this.applyIdleMode()},'
    'document.addEventListener("visibilitychange",this.boundVisibilityHandler),'
    'this.boundIdleResetHandler=()=>{if(!this.alwaysOn){if(this.idleTimeout&&clearTimeout(this.idleTimeout),this.isIdle&&(this.isIdle=!1,this.isVisible)){'
    'const e=this.resumeFeedAfterIdleIds;this.resumeFeedAfterIdleIds=[];for(const t of e)z.some(s=>s.id===t)&&this.activeIframeFeedIds.add(t);this.render()}'
    'this.idleTimeout=setTimeout(()=>{this.isIdle=!0,this.teardownPlayback("idle"),this.setTrustedContent(I(`<div class="webcam-placeholder">${v(d("components.webcams.pausedIdle"))}</div>`,"legacy direct innerHTML migration"))},Ga)}},'
    'this.applyIdleMode()}'
)
new_wc_idle = (
    'setupIdleDetection(){this.boundVisibilityHandler=()=>{if(!document.hidden&&this.isIdle){this.isIdle=!1,this.isVisible&&this.render()}},'
    'document.addEventListener("visibilitychange",this.boundVisibilityHandler),'
    'this.boundIdleResetHandler=()=>{},'
    'this.idleTimeout&&(clearTimeout(this.idleTimeout),this.idleTimeout=null),this.isIdle=!1}'
)
assert pi.count(old_wc_idle) == 1, f"Webcams idle block count={pi.count(old_wc_idle)}"
pi = pi.replace(old_wc_idle, new_wc_idle, 1)

pi_path.write_text(pi, encoding="utf-8")
print("Patched panels-intel-D--FTrTX.js successfully, len:", len(pi))
