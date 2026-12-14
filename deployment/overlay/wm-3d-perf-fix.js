/* wm-3d-perf-fix.js v20261214-1 — 3D Globe Glitch Fix & Performance Boost
 * Fixes:
 *  1) Eliminates 1000ms flying/glitching marker transitions (htmlTransitionDuration -> 0)
 *  2) Clean back-side occlusion via htmlElementVisibilityModifier (display:none for occluded markers)
 *  3) Prevents floating/overlapping OSM & hover labels from glitching into the 3D frame:
 *     - Hides OSM inline text labels when zoomed out (altitude > 0.55); crisp pill labels when zoomed in
 *     - Immediately hides .float-tooltip-kap on drag/wheel/rotate so tooltips never stick/glitch
 *  4) Smooth zero-lag rotation: pauses CSS pulse animations & hit-testing during drag (.wm-3d-dragging),
 *     enables CSS containment (contain: layout style), enables OrbitControls damping, caps Auto DPR <= 1.5
 *  5) Caps total live 3D CSS2D DOM markers around camera POV so heavy layers (AIS/flights/fires) stay 60fps
 */
(function () {
  'use strict';
  if (window.__wm3dPerfFix) return;
  window.__wm3dPerfFix = true;

  var style = document.createElement('style');
  style.id = 'wm-3d-perf-style';
  style.textContent = [
    '.map-container.globe-mode .scene-container { contain: layout style; overflow: hidden !important; }',
    '.map-container.globe-mode .scene-container > div:last-child { contain: layout style; }',
    '.map-container.globe-mode .scene-container.wm-3d-dragging > div:last-child { pointer-events: none !important; }',
    '.map-container.globe-mode .scene-container.wm-3d-dragging > div:last-child * { animation-play-state: paused !important; transition: none !important; }',
    '.map-container.globe-mode .scene-container.wm-3d-dragging .float-tooltip-kap { display: none !important; opacity: 0 !important; }',
    '.map-container.globe-mode .float-tooltip-kap { max-width: 240px !important; pointer-events: none !important; z-index: 90 !important; transition: none !important; }',
    /* Hide noisy OSM inline text labels when zoomed out; crisp non-glitching pills when zoomed in */
    '.map-container.globe-mode .scene-container.wm-3d-far span[style*="left:7px"] { display: none !important; }',
    '.map-container.globe-mode .scene-container:not(.wm-3d-far) span[style*="left:7px"] { max-width: 120px; overflow: hidden; text-overflow: ellipsis; background: rgba(8,12,18,0.78); padding: 1px 4px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.12); }',
    /* Prevent GPU thrash from oversized box-shadow / pulse on hundreds of DOM nodes */
    '.map-container.globe-mode .scene-container > div:last-child > div { contain: layout style; will-change: transform; }'
  ].join('\n');
  document.head.appendChild(style);

  var hookedGlobe = null;
  var dragTimer = null;
  var PRIORITY_KINDS = {
    hotspot: 1, conflictZone: 1, flash: 1, webcam: 1, 'webcam-cluster': 1,
    waterway: 1, newsLocation: 1, earthquake: 1, natural: 1, weather: 1,
    cableAdvisory: 1, repairShip: 1, aisDisruption: 1, imageryScene: 1,
    diseaseOutbreak: 1, notamRing: 1, cluster: 1
  };
  var BULK_CAPS = {
    aisVessel: 220,
    civilAircraft: 220,
    fire: 140,
    nuclearSite: 140,
    milbase: 140,
    satFootprint: 60,
    satellite: 80,
    osm: 160
  };
  var MAX_TOTAL_3D_MARKERS = 750;

  function trimMarkersFor3d(g, list) {
    if (!Array.isArray(list) || list.length <= MAX_TOTAL_3D_MARKERS) return list;
    var pov;
    try { pov = g.pointOfView && g.pointOfView(); } catch (e) { pov = null; }
    var pLat = ((pov && pov.lat) || 20) * Math.PI / 180;
    var pLng = ((pov && pov.lng) || 10) * Math.PI / 180;
    var sinP = Math.sin(pLat), cosP = Math.cos(pLat);

    function nearScore(m) {
      var la = (m && typeof m._lat === 'number' ? m._lat : 0) * Math.PI / 180;
      var ln = (m && typeof m._lng === 'number' ? m._lng : 0) * Math.PI / 180;
      return sinP * Math.sin(la) + cosP * Math.cos(la) * Math.cos(ln - pLng);
    }

    var buckets = Object.create(null);
    var priority = [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      var k = (m && m._kind) || 'other';
      if (PRIORITY_KINDS[k]) {
        priority.push(m);
      } else {
        (buckets[k] || (buckets[k] = [])).push(m);
      }
    }

    var kept = priority.slice();
    var remaining = Math.max(120, MAX_TOTAL_3D_MARKERS - kept.length);
    var keys = Object.keys(buckets);
    var perBulk = Math.max(40, Math.floor(remaining / Math.max(1, keys.length)));

    for (var j = 0; j < keys.length; j++) {
      var key = keys[j];
      var arr = buckets[key];
      var cap = Math.min(BULK_CAPS[key] || perBulk, perBulk + 60);
      if (arr.length <= cap) {
        for (var a = 0; a < arr.length; a++) kept.push(arr[a]);
      } else {
        var scored = arr.map(function (item) { return { item: item, s: nearScore(item) }; });
        scored.sort(function (x, y) { return y.s - x.s; });
        for (var b = 0; b < cap; b++) kept.push(scored[b].item);
      }
    }
    return kept;
  }

  function updateAltitudeClass(g, scene) {
    if (!g || !scene) return;
    try {
      var pov = g.pointOfView && g.pointOfView();
      var alt = pov && typeof pov.altitude === 'number' ? pov.altitude : 2.0;
      var isFar = alt > 0.55;
      if (scene.classList.contains('wm-3d-far') !== isFar) {
        scene.classList.toggle('wm-3d-far', isFar);
      }
    } catch (e) {}
  }

  function hideFloatTooltip(scene) {
    if (!scene) return;
    var tip = scene.querySelector('.float-tooltip-kap');
    if (tip) {
      tip.style.display = 'none';
      tip.textContent = '';
    }
  }

  function hookGlobe() {
    var host = window.__wmGlobeHost;
    var g = host && host.mapInstance;
    if (!g || g === hookedGlobe) return;
    hookedGlobe = g;

    try {
      /* 1) Eliminate 1000ms flying/glitching marker transitions */
      if (typeof g.htmlTransitionDuration === 'function') {
        g.htmlTransitionDuration(0);
      }

      /* 2) Clean back-side occlusion (display:none instead of CSS opacity/bleed) */
      if (typeof g.htmlElementVisibilityModifier === 'function') {
        g.htmlElementVisibilityModifier(function (el, isVisible) {
          if (!el) return;
          if (isVisible) {
            if (el.style.display === 'none') el.style.display = '';
          } else {
            if (el.style.display !== 'none') el.style.display = 'none';
          }
        });
      }

      /* 3) Wrap htmlElementsData to enforce smart 3D DOM cap & re-apply current data */
      if (typeof g.htmlElementsData === 'function' && !g.__wmPerfWrappedHtml) {
        var origHtmlData = g.htmlElementsData.bind(g);
        g.htmlElementsData = function (data) {
          if (arguments.length === 0) return origHtmlData();
          return origHtmlData(trimMarkersFor3d(g, data));
        };
        g.__wmPerfWrappedHtml = true;
        var cur = origHtmlData();
        if (Array.isArray(cur) && cur.length > MAX_TOTAL_3D_MARKERS) {
          origHtmlData(trimMarkersFor3d(g, cur));
        }
      }

      /* 4) Cap Auto DPR <= 1.5 for smooth 60fps fill rate (respects explicit Hoch/Ultra) */
      if (typeof g.renderer === 'function') {
        var ren = g.renderer();
        if (ren && typeof ren.setPixelRatio === 'function' && !window.__wmQuality) {
          var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          if (ren.getPixelRatio && ren.getPixelRatio() > dpr) {
            ren.setPixelRatio(dpr);
          }
        }
      }

      /* 5) Smooth damping + drag-state CSS optimization + instant tooltip hide on drag */
      var scene = document.querySelector('.map-container.globe-mode .scene-container') || document.querySelector('.scene-container');
      if (scene) {
        updateAltitudeClass(g, scene);
        var setDragging = function (on) {
          if (dragTimer) { clearTimeout(dragTimer); dragTimer = null; }
          if (on) {
            scene.classList.add('wm-3d-dragging');
            hideFloatTooltip(scene);
          } else {
            dragTimer = setTimeout(function () {
              scene.classList.remove('wm-3d-dragging');
              updateAltitudeClass(g, scene);
            }, 120);
          }
        };
        scene.addEventListener('pointerdown', function () { hideFloatTooltip(scene); }, { passive: true });
        scene.addEventListener('wheel', function () {
          setDragging(true);
          setDragging(false);
        }, { passive: true });

        if (typeof g.controls === 'function') {
          var ctrl = g.controls();
          if (ctrl) {
            ctrl.enableDamping = true;
            ctrl.dampingFactor = 0.08;
            if (typeof ctrl.addEventListener === 'function') {
              ctrl.addEventListener('start', function () { setDragging(true); });
              ctrl.addEventListener('end', function () { setDragging(false); });
            }
          }
        }
      }
    } catch (e) {
      console.warn('[wm-3d-perf-fix]', e);
    }
  }

  /* Hook immediately if globe is ready, and poll lightly for mode switches (2D <-> 3D) */
  hookGlobe();
  setInterval(function () {
    hookGlobe();
    var host = window.__wmGlobeHost;
    var g = host && host.mapInstance;
    var scene = document.querySelector('.map-container.globe-mode .scene-container');
    if (g && scene) updateAltitudeClass(g, scene);
  }, 1500);
})();
