# deployment/nginx — Original-Embed-Proxys (BRD / UNREST / WINDY)

`offline-embed-proxies.conf` ist das Produktions-Snippet (VPS `snippets/worldmonitor.conf`
und lokaler Offline-Fallback :8090), das die Embed-Modi aus
`deployment/overlay/wm-embed-maps.js` (`BRD`, `UNREST`, `WINDY`) ueberhaupt erst traffict:
ohne diese Locations liefert nginx fuer `/worldmapp/embed/<name>/…` nur 404.

## Install (nativ, nginx)

    install -o root -g root -m 644 offline-embed-proxies.conf /etc/nginx/snippets/offline-embed-proxies.conf
    # im server{}-Block der Worldmap (z.B. sites-available/offline-fallback):
    #     include /etc/nginx/snippets/offline-embed-proxies.conf;
    nginx -t && systemctl reload nginx

## Was drin ist (Stand r55, 29.11.2026)

- r54: brdmap.de unter `/worldmapp/embed/brdmap/` mit exakten `sub_filter`-Literalen
  (href/src/fetch/url('/events?/'/wetter/'/vendor/maplibre/', Navigation-Array) auf
  `text/html text/css text/javascript application/javascript application/json`; vendor-
  Bundles byte-identisch; Root-Spiegel `/karte/`, `/vendor/maplibre/`, `/fonts/Barlow…`,
  `/fonts/JetBrainsMono` fuer Assets, die upstream nur wurzelabsolut referenziert.
- r55: Root-Spiegel `/kacheln/` (Wetterpanel-Ebene *Starkregen*,
  `L.tileLayer('/kacheln/starkregen/<agw|extrem>/{z}/{x}/{y}.png')`) und Filter `'/z?`
  (Beacon). Vorher 25 Kachel-Requests = 25x 404 (headless-Chromium bewiesen), nachher 25x 200.

## Pruefen (headless, Same-Origin-iframe wie in Produktion)

    python3 probe_sameorigin.py https://<host>/worldmapp/embed/brdmap/   #Plain Load: 0 Antworten >= 400
    # Wettermodus + Ebene Starkregen: Kopf des Snippets Dokumentation im Skill exit-matrix-worldmap

Pflicht: `/kacheln/`, `/karte/`, `/vendor/maplibre/` und die Font-Praefixe duerfen am Root
des eigenen Servers nicht anderweitig belegt sein (vor `include` pruefen: `grep -rn <praefix> /etc/nginx/`).
