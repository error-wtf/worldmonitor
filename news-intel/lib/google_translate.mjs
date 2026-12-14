/**
 * Shared Google Translate integration for all EXIT-News HTML pages
 * (Portal pages, Intelligence Briefings, and /worldmapp/news.html).
 * Uses auto-detect pageLanguage by default so multilingual portals (/news, /world-news, etc.)
 * can translate every article into ANY of Google Translate's 130+ languages (including DE).
 */

export function renderGoogleTranslateHead() {
  return `
  <style id="exit-gtranslate-css">
    .exit-gt-box{
      display:inline-flex;align-items:center;gap:5px;
      padding:3px 8px;border-radius:7px;
      background:var(--bg-card,#101a24);
      border:1px solid var(--border,#2b3742);
      color:var(--text,#dce7ef);
      font-size:12px;line-height:1.2;
      max-width:210px;vertical-align:middle;
    }
    .exit-gt-box:hover{border-color:var(--accent,#5cd6b8)}
    .exit-gt-icon{font-size:13px;line-height:1;flex-shrink:0;user-select:none}
    #google_translate_element{display:inline-flex;align-items:center;min-width:0;max-width:155px}
    #google_translate_element .goog-te-gadget{
      font-family:inherit !important;font-size:0 !important;
      color:transparent !important;line-height:1 !important;
      display:inline-flex !important;align-items:center !important;margin:0 !important;
    }
    #google_translate_element .goog-te-gadget > span,
    #google_translate_element .goog-logo-link,
    .goog-te-gadget-icon{display:none !important}
    #google_translate_element .goog-te-gadget > div{display:inline-flex !important;align-items:center !important}
    #google_translate_element select.goog-te-combo{
      appearance:auto;
      background:transparent !important;
      color:var(--text,#dce7ef) !important;
      border:0 !important;outline:none !important;
      font-family:inherit !important;font-size:12px !important;font-weight:600 !important;
      padding:2px 2px !important;margin:0 !important;
      max-width:148px;cursor:pointer;
    }
    #google_translate_element select.goog-te-combo option{
      background:var(--bg-elev,#0d1620);
      color:var(--text,#dce7ef);
    }
    .exit-gt-reset{
      display:none;align-items:center;justify-content:center;
      width:18px;height:18px;padding:0;margin-left:2px;
      border:1px solid var(--border,#2b3742);border-radius:4px;
      background:transparent;color:var(--text-muted,#8ea5b8);
      font-size:11px;line-height:1;cursor:pointer;flex-shrink:0;
    }
    .exit-gt-reset:hover{color:var(--accent,#5cd6b8);border-color:var(--accent,#5cd6b8)}
    html.translated-ltr .exit-gt-reset,
    html.translated-rtl .exit-gt-reset{display:inline-flex}
    iframe.goog-te-banner-frame,
    .goog-te-banner-frame.skiptranslate,
    .VIpgJd-ZVi9od-ORHb-OEVmcd,
    #goog-gt-tt,
    .goog-te-balloon-frame,.VIpgJd-ZVi9od-aZ2wEe-wOHMyf,.VIpgJd-ZVi9od-aZ2wEe-OiiCO{display:none !important;visibility:hidden !important}
    body{top:0 !important}
    font[style]{background-color:transparent !important;box-shadow:none !important}
    @media(max-width:640px){
      .exit-gt-box{padding:3px 6px;max-width:165px}
      #google_translate_element{max-width:128px}
      #google_translate_element select.goog-te-combo{max-width:124px;font-size:11.5px !important}
    }
  </style>`;
}

export function renderGoogleTranslateWidget() {
  return `<div class="exit-gt-box notranslate" translate="no" title="Alle Inhalte übersetzen (Google Translate)"><span class="exit-gt-icon" aria-hidden="true">🌐</span><div id="google_translate_element"></div><button type="button" class="exit-gt-reset" id="exit-gt-reset" title="Original-Sprache wiederherstellen" aria-label="Original-Sprache wiederherstellen">✕</button></div>`;
}

export function renderGoogleTranslateScript(pageLanguage = '') {
  const safeLang = String(pageLanguage || '').replace(/[^a-zA-Z-]/g, '');
  return `
  <script>
    window.exitGoogleTranslateInit = function() {
      try {
        if (!window.google || !google.translate || !google.translate.TranslateElement) return;
        new google.translate.TranslateElement({
          pageLanguage: ${JSON.stringify(safeLang)},
          autoDisplay: false
        }, 'google_translate_element');
        var polish = function() {
          var sel = document.querySelector('#google_translate_element select.goog-te-combo');
          if (!sel) return false;
          sel.setAttribute('aria-label', 'Sprache wählen / Translate page');
          if (sel.options && sel.options.length && sel.options[0].value === '') {
            sel.options[0].textContent = 'Übersetzen…';
          }
          return true;
        };
        if (!polish()) {
          var tries = 0;
          var iv = setInterval(function() {
            if (polish() || ++tries > 30) clearInterval(iv);
          }, 200);
        }
      } catch (e) {}
    };
    (function() {
      var btn = document.getElementById('exit-gt-reset');
      if (btn) {
        btn.addEventListener('click', function() {
          try {
            var host = location.hostname;
            var parts = host.split('.');
            var rootDomain = parts.length >= 2 ? '.' + parts.slice(-2).join('.') : host;
            document.cookie = 'googtrans=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
            document.cookie = 'googtrans=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=' + host;
            document.cookie = 'googtrans=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=' + rootDomain;
          } catch (e) {}
          location.reload();
        });
      }
      var s = document.createElement('script');
      s.src = 'https://translate.google.com/translate_a/element.js?cb=exitGoogleTranslateInit';
      s.async = true;
      s.defer = true;
      s.onerror = function() {
        var box = document.querySelector('.exit-gt-box');
        if (box) box.style.display = 'none';
      };
      document.head.appendChild(s);
    })();
  </script>`;
}
