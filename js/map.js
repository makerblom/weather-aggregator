/* Map: spot picker, rain radar animation, station markers. */
(function () {
  /* An image overlay whose image is our own canvas, so Leaflet moves and zooms it for us. */
  const CanvasOverlay = L.ImageOverlay.extend({ _initImage() { const c = this._image = this._url; c.classList.add('leaflet-image-layer', 'rr'); if (this._zoomAnimated) c.classList.add('leaflet-zoom-animated'); c.onselectstart = c.onmousemove = L.Util.falseFn; } });
  const $ = id => document.getElementById(id), sleep = ms => new Promise(r => setTimeout(r, ms));
  let map, pin, stations, ctl, frames = [], idx = 0, nowAt = 0, step = 5, on = true, playing = 0, speed = 1, seq = 0, view = null, layers = [], front = 0, failed = false;

  function init(lat, lon, pick) {
    map = L.map('map', { zoomControl: false, minZoom: 5, maxZoom: 14 }).setView([lat, lon], 9);
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'osm', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    map.createPane('rain').style.zIndex = 350; // above the map, below the station markers
    layers = [0, 1].map(() => new CanvasOverlay(document.createElement('canvas'), map.getBounds(), { pane: 'rain', opacity: 0, attribution: '<a href="https://www.ilmatieteenlaitos.fi/avoin-data">FMI</a>' }).addTo(map));
    stations = L.layerGroup().addTo(map);
    pin = L.marker([lat, lon], { draggable: true, icon: L.divIcon({ className: 'pin', html: '<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 39C15 39 28 23 28 14A13 13 0 0 0 2 14C2 23 15 39 15 39z"/><circle cx="15" cy="14" r="4.5"/></svg>', iconSize: [30, 40], iconAnchor: [15, 39] }) }).addTo(map);
    pin.on('dragend', () => { const p = pin.getLatLng(); pick(p.lat, p.lng); });
    map.on('click', e => pick(e.latlng.lat, e.latlng.lng));
    map.on('moveend resize', () => { view = null; show(idx); });
    try { step = JSON.parse(localStorage.getItem('kk.step')) === 15 ? 15 : 5; } catch (e) { }
    try { const q = JSON.parse(localStorage.getItem('kk.speed')); if ([.5, 1, 2].includes(q)) speed = q; } catch (e) { }
    $('speed').onclick = () => { speed = { .5: 1, 1: 2, 2: .5 }[speed]; try { localStorage.setItem('kk.speed', speed); } catch (e) { } btn(); };
    $('play').onclick = () => playing ? stop() : play();
    $('frame').oninput = e => { stop(); show(+e.target.value); };
    $('ron').onchange = e => { on = e.target.checked; stop(); $('radar').classList.toggle('off', !on); if (on) show(idx); else layers.forEach(l => l.setOpacity(0)); };
    $('rstep').onclick = e => { const b = e.target.closest('[data-min]'); if (!b || +b.dataset.min === step) return; step = +b.dataset.min; try { localStorage.setItem('kk.step', step); } catch (x) { } labels(); const go = playing; stop(); build(true).then(() => { if (go) play(); }); };
    labels(); build(true);
    const recolour = () => { labels(); show(idx); }; new MutationObserver(recolour).observe(document.documentElement, { attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', recolour);
    new ResizeObserver(() => map.invalidateSize()).observe($('map'));
    setInterval(() => { if (!document.hidden && !playing) build(false); }, 12e4); // a new image comes every five minutes
  }
  function labels() {
    if (ctl) ctl.remove();
    ctl = L.control.layers(null, { [T('mapStations')]: stations }, { position: 'topleft', collapsed: false }).addTo(map);
    pin.getElement() && pin.getElement().setAttribute('aria-label', T('mapTip'));
    $('rstep').setAttribute('aria-label', T('rstep'));
    $('rstep').innerHTML = [5, 15].map(m => `<button type="button" data-min="${m}" aria-pressed="${m === step}">${m} min</button>`).join('');
    const g = Radar.legend(); $('rlegend').innerHTML = `<div class="ramp" style="background:${g.css}"></div><div class="rt">${g.ticks.map(t => `<span style="left:${t[1].toFixed(1)}%">${Fmt.num(t[0], t[0] % 1 ? 1 : 0)}</span>`).join('')}</div><b>mm/h</b>`;
    $('frame').setAttribute('aria-label', T('radar')); btn(); clock();
  }
  const ICON = { play: '<path d="M7 4.300v13.400a1 1 0 0 0 1.500.86l11-6.700a1 1 0 0 0 0-1.720l-11-6.700A1 1 0 0 0 7 4.300z"/>', pause: '<rect x="5" y="3.500" width="4.500" height="15" rx="1.400"/><rect x="12.500" y="3.500" width="4.500" height="15" rx="1.400"/>' };
  function btn(busy) {
    const b = $('play'), l = T(busy ? 'loading' : playing ? 'pause' : 'play'), k = playing ? 'pause' : 'play';
    b.innerHTML = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">${ICON[k]}</svg>`; b.setAttribute('aria-label', l); b.title = l; b.classList.toggle('busy', !!busy);
    $('speed').textContent = Fmt.num(speed, speed % 1 ? 1 : 0) + '×'; $('speed').setAttribute('aria-label', T('speed', { v: $('speed').textContent })); $('speed').title = T('speedT');
  }
  function clock() {
    const f = frames[idx]; $('rtime').textContent = f ? Fmt.time(f.t) : failed ? T('radarErr') : ''; if (!f) { $('rspan').textContent = ''; return; }
    $('rspan').textContent = T(f.min ? 'rFc' : idx === nowAt ? 'rNew' : 'rObs', { m: f.min }); $('radar').classList.toggle('isfc', !!f.min); $('frame').setAttribute('aria-valuetext', Fmt.time(f.t) + ' ' + $('rspan').textContent);
    $('rends').innerHTML = `<span>${Fmt.time(frames[0].t)}</span><span class="nowt" style="left:${nowAt / Math.max(1, frames.length - 1) * 100}%">${Fmt.time(frames[nowAt].t)}</span>${frames.length > nowAt + 1 ? `<span>${Fmt.time(frames[frames.length - 1].t)}</span>` : ''}`;
  }

  async function build(reset) {
    const atEnd = reset || idx === nowAt, old = frames[idx], me = step;
    try { const l = await Radar.frames(step); if (me !== step) return; failed = false; if (!reset && frames.length && l[l.length - 1].t === frames[nowAt].t) return; frames = l; nowAt = l.length - 1; } catch (e) { console.warn('radar', e); if (!frames.length) { failed = true; clock(); } return; }
    const k = atEnd ? -1 : frames.findIndex(f => f.t === old.t), base = frames[nowAt]; layout(); await show(k < 0 ? nowAt : k);
    // The forecast hour follows when the motion has been worked out.
    try {
      const m = await Radar.motion(); if (me !== step || frames[nowAt] !== base) return; if (m.n < 3) return;
      const more = []; for (let q = step; q <= 60; q += step) more.push({ t: base.t + q * 6e4, base, m, min: q }); frames = frames.slice(0, nowAt + 1).concat(more); layout(); clock();
      if (!atEnd && k < 0) { const j = frames.findIndex(f => f.t === old.t); if (j > nowAt) show(j); }
    } catch (e) { console.warn('radar forecast', e); }
  }
  /* Slider length, and the point on it where measured turns into forecast. */
  function layout() { const n = Math.max(1, frames.length - 1); $('frame').max = n; $('radar').style.setProperty('--now', nowAt / n); $('radar').classList.toggle('hasfc', frames.length > nowAt + 1); $('frame').value = idx; }
  const fetchFrame = (f, v) => { const w = f.min ? Radar.ahead(v, f.m, f.min) : v; return Radar.load(f.min ? f.base : f, w).then(g => ({ g, w })); };
  /* Draws a frame on the hidden canvas and fades it in. */
  async function show(i) {
    const f = frames[i]; if (!f) return false; idx = i; $('frame').value = i; clock(); if (!on) return false;
    const me = ++seq, v = view || (view = Radar.view(map, .12)); if (!v.w || !v.h) { view = null; return false; }
    let r; try { r = await fetchFrame(f, v); } catch (e) { if (me === seq) { console.warn('radar', e); $('rtime').textContent = T('radarErr'); } return false; }
    if (me !== seq || !on) return false;
    const back = layers[1 - front]; Radar.draw(back.getElement(), r.w, r.g); back.setBounds(v.bounds); back.setOpacity(1); layers[front].setOpacity(0); front = 1 - front; return true;
  }
  async function play() {
    const me = playing = Date.now(); btn(true); const v = view || (view = Radar.view(map, .12)); await Promise.allSettled(frames.map(f => fetchFrame(f, v))); if (playing !== me) return; btn();
    let i = idx >= frames.length - 1 || idx === nowAt ? 0 : idx;
    while (playing === me) { await Promise.all([show(i), sleep((i === frames.length - 1 ? 3000 : i === nowAt ? 2400 : step === 5 ? 1500 : 1800) / speed)]); i = (i + 1) % frames.length; }
  }
  function stop() { playing = 0; btn(); }
  function refresh() { if (map && !playing) build(false); }

  function move(lat, lon, zoom) { pin.setLatLng([lat, lon]); if (zoom || !map.getBounds().pad(-.08).contains([lat, lon])) map.setView([lat, lon], zoom ? Math.max(map.getZoom(), zoom) : map.getZoom()); }
  function mark(list) {
    stations.clearLayers(); const seen = new Set();
    list.forEach(s => { if (!s || !s.lat) return; const k = s.kind + s.name; if (seen.has(k)) return; seen.add(k); const d = document.createElement('div'); d.innerHTML = '<b></b><br><span></span>'; d.firstChild.textContent = s.name; d.lastChild.textContent = s.text; L.circleMarker([s.lat, s.lon], { radius: 6, weight: 2, className: 'stn k-' + s.kind, bubblingMouseEvents: false }).bindTooltip(d).addTo(stations); });
  }
  window.MapView = { init, move, mark, labels, refresh };
})();
