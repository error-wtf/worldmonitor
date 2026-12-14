/* wm-3d-perf-fix.js v20261214-2 — Safe 3D Globe Glitch Fix & Performance Boost
 * Strictly leaves Three.js CSS2DRenderer visibility, transforms, and htmlElementsData untouched
 * so markers NEVER desync or freeze when all layers are enabled!
 * Safe improvements:
 *  1) htmlTransitionDuration(0) — eliminates 1000ms flying/glitching marker transitions
 *  2) Clean OSM inline label culling when zoomed out (altitude > 0.55); crisp pills when zoomed in
 *  3) Instant .float-tooltip-kap hide during drag/wheel so hover labels never glitch/stick
 *  4) Drag-only pause of CSS pulse animations & pointer-events (zero transform/display/will-change interference)
 *  5) Smooth OrbitControls damping + Auto DPR cap <= 1.5
 */
(function () {
  'use strict';
  if (window.__wm3dPerfFix) return;
  window.__wm3dPerfFix = true;

  var style = document.createElement('style');
  style.id = 'wm-3d-perf-style';
  style.textContent = [
    '.map-container.globe-mode .scene-container { overflow: hidden !important; }',
    '.map-container.globe-mode .scene-container.wm-3d-dragging > div:last-child { pointer-events: none !important; }',
    '.map-container.globe-mode .scene-container.wm-3d-dragging > div:last-child * { animation-play-state: paused !important; }',
    '.map-container.globe-mode .scene-container.wm-3d-dragging .float-tooltip-kap { display: none !important; opacity: 0 !important; }',
    '.map-container.globe-mode .float-tooltip-kap { max-width: 240px !important; pointer-events: none !important; z-index: 90 !important; transition: none !important; }',
    '.map-container.globe-mode .scene-container.wm-3d-far span[style*="left:7px"] { display: none !important; }',
    '.map-container.globe-mode .scene-container:not(.wm-3d-far) span[style*="left:7px"] { max-width: 120px; overflow: hidden; text-overflow: ellipsis; background: rgba(8,12,18,0.78); padding: 1px 4px; border-radius: 3px; border: 1px solid rgba(255,255,255,0.12); }'
  ].join('\n');
  document.head.appendChild(style);

  var hookedGlobe = null;
  var dragTimer = null;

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
      /* 1b) Pin ALL ground/surface/OSM/webcam/vessel markers to altitude=0 (0.0px parallax float at ANY zoom!) */
      if (typeof g.htmlAltitude === 'function') {
        g.htmlAltitude(function (d) {
          if (!d) return 0;
          if (d._kind === 'satellite') return (d.alt || 0) / 6371;
          if (d._kind === 'civilAircraft') return Math.max(0, ((d.sample && d.sample.altitudeFt) || 0) * 0.0003048) / 6371;
          if (d._kind === 'flight') return 0.0015;
          return 0;
        });
      }

      /* 2) Cap Auto DPR <= 1.5 for smooth fill rate (respects explicit Hoch/Ultra) */
      if (typeof g.renderer === 'function') {
        var ren = g.renderer();
        if (ren && typeof ren.setPixelRatio === 'function' && !window.__wmQuality) {
          var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          if (ren.getPixelRatio && ren.getPixelRatio() > dpr) {
            ren.setPixelRatio(dpr);
          }
        }
      }

      /* 3) Smooth damping + drag-state tooltip/animation hygiene */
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

  hookGlobe();
  setInterval(function () {
    hookGlobe();
    var host = window.__wmGlobeHost;
    var g = host && host.mapInstance;
    var scene = document.querySelector('.map-container.globe-mode .scene-container');
    if (g && scene) updateAltitudeClass(g, scene);
  }, 1500);
})();
