// Local no-op stub for Vercel Analytics (/_vercel/insights/script.js)
// exit-matrix self-host: Analytics soll nichts senden, aber keine 404/JS-Fehler werfen.
(function () {
  if (window.__vercelInsightsStub) return;
  window.__vercelInsightsStub = true;
  window.va = window.va || function () { (window.vaq = window.vaq || []).push([].slice.call(arguments)); };
})();
