/* Map: spot picker, nautical chart, FMI rain radar animation, station markers. */
(function () {
  const WMS = 'https://openwms.fmi.fi/geoserver/Radar/wms?service=WMS&version=1.3.0&request=GetMap&layers=Radar:suomi_rr_eureffin&styles=&format=image/png&transparent=true&crs=EPSG:3857';
  const STEP = 10 * 6e4, N = 13;
  // "tries" is how many 5-minute steps the newest published image lags behind; it is learned from failed loads.
  let map, pin, stations, sea, frames = [], idx = N - 1, timer = null, on = true, base = 0, tries = 2, ctl, ttl;
  const $ = id => document.getElementById(id);

  function init(lat, lon, pick) {
    map = L.map('map', { zoomControl: false, minZoom: 4, maxZoom: 16 }).setView([lat, lon], 9);
    L.control.zoom({ position: 'topright' }).addTo(map);
    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'osm', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    sea = L.tileLayer('https://julkinen.traficom.fi/rasteripalvelu/wmts?service=WMTS&request=GetTile&version=1.0.0&layer=Traficom:Merikarttasarjat%20public&style=&format=image/png&tilematrixset=WGS84_Pseudo-Mercator&tilematrix=WGS84_Pseudo-Mercator:{z}&tilerow={y}&tilecol={x}', { minZoom: 9, maxZoom: 16, maxNativeZoom: 15, attribution: 'Merikartta © Traficom, CC BY 4.0' });
    stations = L.layerGroup().addTo(map);
    pin = L.marker([lat, lon], { draggable: true, icon: L.divIcon({ className: 'pin', html: '<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 39C15 39 28 23 28 14A13 13 0 0 0 2 14C2 23 15 39 15 39z"/><circle cx="15" cy="14" r="4.5"/></svg>', iconSize: [30, 40], iconAnchor: [15, 39] }) }).addTo(map);
    pin.on('dragend', () => { const p = pin.getLatLng(); pick(p.lat, p.lng); });
    map.on('click', e => pick(e.latlng.lat, e.latlng.lng));
    map.on('moveend', () => { stop(); frames.forEach(f => f.layer && f.layer.remove()); build(); });
    map.osm = osm; labels(); build();
    $('play').onclick = () => timer ? stop() : play();
    $('frame').oninput = e => { stop(); show(+e.target.value); };
    $('ron').onchange = e => { on = e.target.checked; stop(); $('radar').classList.toggle('off', !on); show(idx); };
    $('rlegend').innerHTML = [['#93e8f2', '0,1'], ['#6cbd93', '0,3'], ['#4f8f5a', '0,9'], ['#eeea68', '2,2'], ['#dcbd3a', '4'], ['#e0953a', '10'], ['#dc642c', '25'], ['#b82a1c', '']].map(c => `<i style="background:${c[0]}"></i><span>${c[1]}</span>`).join('') + '<b>mm/h</b>';
    new ResizeObserver(() => map.invalidateSize()).observe($('map'));
  }
  function labels() {
    if (ctl) ctl.remove();
    ctl = L.control.layers({ [T('mapBase')]: map.osm }, { [T('mapSea')]: sea, [T('mapStations')]: stations }, { position: 'topleft', collapsed: false }).addTo(map);
    pin.unbindTooltip(); pin.getElement() && pin.getElement().setAttribute('aria-label', T('mapTip'));
    btn();
  }
  const btn = () => { $('play').textContent = T(timer ? 'pause' : 'play'); $('frame').setAttribute('aria-label', T('radar')); };

  function build() {
    base = Math.floor((Date.now() - 4 * 6e4) / 3e5) * 3e5 - tries * 3e5;
    const s = map.getSize(), b = map.getBounds(), P = L.CRS.EPSG3857, a = P.project(b.getSouthWest()), c = P.project(b.getNorthEast());
    if (!s.x || !s.y) return;
    const u = `${WMS}&bbox=${[a.x, a.y, c.x, c.y].map(Math.round)}&width=${Math.min(s.x, 1200)}&height=${Math.min(s.y, 1200)}&time=`;
    frames = Array.from({ length: N }, (_, i) => { const t = base - (N - 1 - i) * STEP; return { t, url: u + new Date(t).toISOString().slice(0, 19) + 'Z', b, layer: null }; });
    show(idx);
  }
  function load(f) {
    if (f.layer) return f.layer;
    f.layer = L.imageOverlay(f.url, f.b, { opacity: 0, className: 'rr', zIndex: 300, attribution: '<a href="https://www.ilmatieteenlaitos.fi/avoin-data">FMI</a>' });
    f.done = new Promise(r => { f.layer.on('load', () => r(true)); f.layer.on('error', () => { f.bad = true; const el = f.layer.getElement(); if (el) el.style.display = 'none'; r(false); }); });
    f.layer.addTo(map); return f.layer;
  }
  function show(i) {
    idx = i; $('frame').value = i; const f = frames[i]; if (!f) return;
    if (on) {
      load(f).setOpacity(.7);
      f.done.then(ok => {
        if (ok) return;
        if (frames[idx] !== f) return;
        if (i === N - 1 && tries < 6) { tries++; frames.forEach(x => x.layer && x.layer.remove()); build(); } // the newest image is not out yet
        else $('rtime').textContent = T('radarErr');
      });
    }
    frames.forEach((x, k) => { if (x.layer && (k !== i || !on)) x.layer.setOpacity(0); });
    $('rtime').textContent = Fmt.time(f.t);
  }
  async function play() {
    timer = 1; btn(); const mine = frames; mine.forEach(load);
    await Promise.all(mine.map(f => f.done));
    if (!timer || mine !== frames) return;
    const tick = () => { if (!timer) return; let n = (idx + 1) % N; while (frames[n].bad && n < N - 1) n++; show(n); timer = setTimeout(tick, n === N - 1 ? 1400 : 420); };
    if (idx === N - 1) show(0); timer = setTimeout(tick, 420);
  }
  function stop() { clearTimeout(timer); timer = null; btn(); }
  function refresh() { if (!timer && map) { frames.forEach(f => f.layer && f.layer.remove()); tries = Math.max(0, tries - 1); build(); } }

  function move(lat, lon, zoom) { pin.setLatLng([lat, lon]); if (zoom || !map.getBounds().pad(-.08).contains([lat, lon])) map.setView([lat, lon], zoom ? Math.max(map.getZoom(), zoom) : map.getZoom()); }
  function mark(list) {
    stations.clearLayers(); const seen = new Set();
    list.forEach(s => { if (!s || !s.lat) return; const k = s.kind + s.name; if (seen.has(k)) return; seen.add(k); const d = document.createElement('div'); d.innerHTML = '<b></b><br><span></span>'; d.firstChild.textContent = s.name; d.lastChild.textContent = s.text; L.circleMarker([s.lat, s.lon], { radius: 6, weight: 2, className: 'stn k-' + s.kind, bubblingMouseEvents: false }).bindTooltip(d).addTo(stations); });
  }
  window.MapView = { init, move, mark, labels, refresh };
})();
