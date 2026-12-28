/* Everything that talks to a data service. Each function returns plain, unified data:
   times are UTC milliseconds, wind m/s, pressure hPa, temperature °C, rain mm/h, level cm, waves m. */
(function () {
  const H = 36e5, FMI = 'https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=';
  const SYKE = 'https://rajapinnat.ymparisto.fi/api/Hydrologiarajapinta/1.1/odata/';
  const hourFloor = t => Math.floor(t / H) * H;
  const iso = t => new Date(t).toISOString().slice(0, 19) + 'Z';
  const num = v => { const n = parseFloat(v); return isFinite(n) ? n : null; };

  function km(a, b, c, d) {
    const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y));
  }

  /* Small cache, so that switching between saved spots does not load the services needlessly. */
  const mem = new Map();
  async function cached(key, ttl, fn) {
    const hit = mem.get(key);
    if (hit && hit.until > Date.now()) return hit.p;
    const e = { until: Date.now() + ttl, p: null };
    e.p = Promise.resolve(fn(e)).catch(err => { mem.delete(key); throw err; });
    mem.set(key, e);
    return e.p;
  }
  /* One more try after a short wait if the network or the service hiccups. */
  async function get(url) { try { return await getOnce(url); } catch (e) { if (/^HTTP 4/.test(e.message)) throw e; await new Promise(r => setTimeout(r, 900)); return getOnce(url); } }
  async function getOnce(url) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 25000);
    try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return { r, text: await r.text() }; }
    finally { clearTimeout(t); }
  }

  /* ---- FMI: WFS "timevaluepair" answers to a list of series ---- */
  const tags = (n, name) => [...n.getElementsByTagNameNS('*', name)];
  async function fmi(query, ttl) {
    return cached(query, ttl || 10 * 6e4, async () => {
      const doc = new DOMParser().parseFromString((await get(FMI + query)).text, 'text/xml');
      return tags(doc, 'member').map(m => {
        const ts = tags(m, 'MeasurementTimeseries')[0]; if (!ts) return null;
        const pos = tags(m, 'pos')[0], names = tags(m, 'name'), code = s => { const e = names.find(n => (n.getAttribute('codeSpace') || '').endsWith(s)); return e ? e.textContent.trim() : ''; };
        const [lat, lon] = pos ? pos.textContent.trim().split(/\s+/).map(Number) : [];
        const id = tags(m, 'identifier').find(e => /fmisid$/.test(e.getAttribute('codeSpace') || ''));
        const run = tags(m, 'resultTime')[0], reg = tags(m, 'region')[0];
        return {
          param: (ts.getAttribute('gml:id') || '').replace(/^(mts|obs-obs)-\d+-\d+-/, ''), lat, lon,
          name: code('locationcode/name'), region: reg ? reg.textContent.trim() : '', fmisid: id ? id.textContent.trim() : '',
          run: run ? Date.parse(run.textContent.trim()) : null,
          pts: tags(ts, 'MeasurementTVP').map(p => ({ t: Date.parse(tags(p, 'time')[0].textContent), v: num(tags(p, 'value')[0].textContent) })),
        };
      }).filter(Boolean);
    });
  }
  const pt = (lat, lon) => lat.toFixed(4) + ',' + lon.toFixed(4);
  function rows(series, map) {
    const by = new Map();
    for (const s of series) { const k = map[s.param]; if (!k) continue; for (const p of s.pts) { if (p.v == null) continue; let r = by.get(p.t); if (!r) by.set(p.t, r = { t: p.t, h: 1 }); r[k] = p.v; } }
    return [...by.values()].sort((a, b) => a.t - b.t);
  }

  /* FMI stamps hourly rain with the end of the hour, Yr with the start. Move FMI rain to the start. */
  function rainToStart(r) { const by = new Map(r.map(x => [x.t, x.rain])); r.forEach(x => { x.rain = by.get(x.t + H); }); return r; }

  /* ---- Weather symbols, both services to one vocabulary: {sky, wet, lvl, thunder} ---- */
  function yrSym(c) {
    if (!c) return null;
    const s = { sky: /^clearsky/.test(c) ? 'clear' : /^(fair|partlycloudy)/.test(c) || /showers/.test(c) ? 'partly' : /^fog/.test(c) ? 'fog' : 'cloudy' };
    const wet = c.match(/rain|sleet|snow/); if (wet) { s.wet = wet[0]; s.lvl = /^light/.test(c) ? 1 : /^heavy/.test(c) ? 3 : 2; }
    if (/thunder/.test(c)) s.thunder = true;
    return s;
  }
  function fmiSym(n) {
    if (n == null) return null; n = Math.round(n);
    const d = Math.floor(n / 10), l = n % 10;
    if (n === 1) return { sky: 'clear' }; if (n === 2) return { sky: 'partly' }; if (n === 3) return { sky: 'cloudy' };
    if (d === 9) return { sky: 'fog' };
    if (d === 6) return { sky: l <= 2 ? 'partly' : 'cloudy', wet: 'rain', lvl: l % 2 ? 2 : 3, thunder: true };
    const wet = { 2: 'rain', 3: 'rain', 4: 'snow', 5: 'snow', 7: 'sleet', 8: 'sleet' }[d]; if (!wet) return null;
    return { sky: d === 2 || d === 4 || d === 7 ? 'partly' : 'cloudy', wet, lvl: l };
  }

  /* ---- Forecasts ---- */
  async function yr(lat, lon) {
    const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`;
    return cached(url, 30 * 6e4, async e => {
      const { r, text } = await get(url), p = JSON.parse(text).properties;
      const exp = Date.parse(r.headers.get('expires') || ''); if (exp > Date.now()) e.until = exp; // met.no asks clients not to repeat before this
      const ts = p.timeseries.map((x, i, a) => {
        const d = x.data.instant.details, n1 = x.data.next_1_hours, n6 = x.data.next_6_hours, n = n1 || n6 || {}, nd = n.details || {}, t = Date.parse(x.time);
        return { t, h: a[i + 1] ? (Date.parse(a[i + 1].time) - t) / H : 6, temp: d.air_temperature, wind: d.wind_speed, gust: d.wind_speed_of_gust, dir: d.wind_from_direction, pres: d.air_pressure_at_sea_level, cloud: d.cloud_area_fraction, hum: d.relative_humidity,
          rain: nd.precipitation_amount == null ? null : nd.precipitation_amount / (n1 ? 1 : 6), pop: nd.probability_of_precipitation, sym: yrSym(n.summary && n.summary.symbol_code) };
      });
      return { rows: ts, updated: Date.parse(p.meta.updated_at) };
    });
  }
  async function fmiForecast(lat, lon) {
    const t = hourFloor(Date.now());
    const s = await fmi(`fmi::forecast::edited::weather::scandinavia::point::timevaluepair&latlon=${pt(lat, lon)}&timestep=60&parameters=Temperature,WindSpeedMS,HourlyMaximumGust,WindDirection,Pressure,Precipitation1h,PoP,WeatherSymbol3,TotalCloudCover,Humidity&starttime=${iso(t)}&endtime=${iso(t + 240 * H)}`, 20 * 6e4);
    const r = rainToStart(rows(s, { Temperature: 'temp', WindSpeedMS: 'wind', HourlyMaximumGust: 'gust', WindDirection: 'dir', Pressure: 'pres', Precipitation1h: 'rain', PoP: 'pop', WeatherSymbol3: 'ws', TotalCloudCover: 'cloud', Humidity: 'hum' }));
    r.forEach(x => { x.sym = fmiSym(x.ws); });
    if (!r.length) throw new Error('empty');
    // Far out at sea the name is just coordinates, for a town itself the region is the country, and abroad there is no municipality.
    const place = /^[\d.,\s-]+$/.test(s[0].name) ? '' : s[0].name, reg = s[0].region, region = reg === 'Finland' ? place : /^(Sweden|Estonia|Norway|Russia|Latvia|Lithuania|Denmark|Germany|Poland)$/.test(reg) ? '' : reg;
    return { rows: r, updated: s[0].run, place, region };
  }

  /* ---- Measured weather: nearest station with wind, nearest with pressure, past three days ---- */
  const last = (s, maxAge) => { for (let i = s.pts.length - 1; i >= 0; i--) if (s.pts[i].v != null) return Date.now() - s.pts[i].t <= (maxAge || 1e15) ? s.pts[i] : null; return null; };
  const withDist = (list, lat, lon) => list.map(s => Object.assign({}, s, { d: km(lat, lon, s.lat, s.lon) })).sort((a, b) => a.d - b.d);
  /* Present weather code from automatic stations (WMO 4680), with cloud cover as the fallback. */
  function obsSym(w, okta) {
    const sky = okta == null || okta > 8 ? null : okta < 1.5 ? 'clear' : okta < 5.5 ? 'partly' : 'cloudy', wet = (k, lvl, x) => Object.assign({ sky: 'cloudy', wet: k, lvl }, x);
    if (w != null) {
      const l = w % 10;
      if (w >= 30 && w <= 35) return { sky: 'fog' };
      if (w >= 90) return wet('rain', 2, { thunder: true });
      if (w === 67 || w === 68) return wet('sleet', l === 8 ? 2 : 1);
      if ((w >= 70 && w <= 78) || (w >= 85 && w <= 87)) return wet('snow', w >= 85 ? w - 84 : Math.min(3, Math.max(1, l)));
      if (w >= 40 && w <= 42) return wet('rain', l === 2 ? 3 : 1);
      if (w >= 50 && w <= 58) return wet('rain', 1);
      if (w >= 60 && w <= 66) return wet('rain', l > 3 ? l - 3 : Math.max(1, l));
      if (w >= 80 && w <= 84) return wet('rain', Math.min(3, Math.max(1, l)));
    }
    return sky ? { sky } : null;
  }
  async function observed(lat, lon, id) {
    const now = hourFloor(Date.now()), bb = [lon - 1.3, lat - .6, lon + 1.3, lat + .6].map(v => v.toFixed(2)).join(',');
    const near = withDist(await fmi(`fmi::observations::weather::timevaluepair&bbox=${bb}&parameters=ws_10min,p_sea,t2m&timestep=60&starttime=${iso(now - 2 * H)}`), lat, lon).filter(s => last(s));
    const list = []; for (const s of near) if (s.param !== 'p_sea' && !list.some(x => x.fmisid === s.fmisid)) list.push(s);
    const w = list.find(s => s.fmisid === id) || near.find(s => s.param === 'ws_10min') || list[0]; if (!w) return { rows: [], list: [], latest: {} };
    const ps = near.filter(s => s.param === 'p_sea'), p = ps.find(s => s.fmisid === w.fmisid) || ps[0];
    const hist = i => fmi(`fmi::observations::weather::timevaluepair&fmisid=${i}&parameters=ws_10min,wg_10min,wd_10min,t2m,r_1h,p_sea,rh,n_man,wawa&timestep=60&starttime=${iso(now - 72 * H)}`);
    const recent = i => fmi(`fmi::observations::weather::timevaluepair&fmisid=${i}&parameters=t2m,ws_10min,wg_10min,wd_10min,rh,td,r_1h,ri_10min,snow_aws,p_sea,vis,n_man,wawa&starttime=${iso(now - 3 * H)}`, 5 * 6e4);
    const other = p && p.fmisid !== w.fmisid;
    const [a, b, c, d] = await Promise.all([hist(w.fmisid), other ? hist(p.fmisid) : null, recent(w.fmisid), other ? recent(p.fmisid) : null]);
    const pick = (x, y) => [...x.filter(s => s.param !== 'p_sea'), ...(y || x).filter(s => s.param === 'p_sea')];
    const raw = pick(a, b), rain = raw.find(s => s.param === 'r_1h'), wet = rain ? rain.pts.filter(q => q.v != null && q.t > now - 24 * H) : [];
    const rowsAll = rainToStart(rows(raw, { ws_10min: 'wind', wg_10min: 'gust', wd_10min: 'dir', t2m: 'temp', r_1h: 'rain', p_sea: 'pres', rh: 'hum', n_man: 'okta', wawa: 'wawa' }));
    rowsAll.forEach(r => { if (r.okta != null && r.okta <= 8) r.cloud = r.okta / 8 * 100; r.sym = obsSym(r.wawa, r.okta); });
    const latest = {}; for (const s of pick(c, d)) { const l = last(s, 100 * 6e4); if (l) latest[s.param] = l; }
    const code = latest.wawa && latest.wawa.v, ok = latest.n_man && latest.n_man.v;
    return { rows: rowsAll, wind: w, pres: p, list: list.slice(0, 8), latest, sym: obsSym(code, ok), rain24: wet.length > 20 ? wet.reduce((x, q) => x + q.v, 0) : null };
  }

  /* ---- Sea ---- */
  async function waveForecast(lat, lon) {
    // Among islands the wave model has no value, so look for its nearest open-water point.
    const pts = [[lat, lon]];
    for (const r of [5, 10, 17, 25, 35]) for (let a = 0; a < 360; a += 45) pts.push([lat + r / 111.2 * Math.cos(a * Math.PI / 180), lon + r / (111.2 * Math.cos(lat * Math.PI / 180)) * Math.sin(a * Math.PI / 180)]);
    const t = hourFloor(Date.now()), q = 'fmi::forecast::wam::point::timevaluepair&parameters=SigWaveHeight&timestep=60&';
    const probe = withDist(await fmi(q + pts.map(p => 'latlon=' + pt(p[0], p[1])).join('&') + `&starttime=${iso(t + 2 * H)}&endtime=${iso(t + 2 * H)}`, 60 * 6e4), lat, lon);
    const hit = probe.find(s => s.param === 'SigWaveHeight' && last(s)); if (!hit) return null;
    const s = await fmi(`fmi::forecast::wam::point::timevaluepair&latlon=${pt(hit.lat, hit.lon)}&timestep=60&starttime=${iso(t)}&endtime=${iso(t + 120 * H)}`, 30 * 6e4);
    return { rows: rows(s, { SigWaveHeight: 'hs', WavePeriod: 'period', WaveDirection: 'dir' }), d: hit.d, lat: hit.lat, lon: hit.lon, updated: s[0] && s[0].run };
  }
  async function seaLevel(lat, lon) {
    const now = hourFloor(Date.now());
    const all = withDist(await fmi(`fmi::observations::mareograph::timevaluepair&bbox=19,59,31,66&parameters=WATLEV,TW_PT1H_AVG&starttime=${iso(now - 4 * H)}`), lat, lon);
    const g = all.find(s => s.param === 'WATLEV' && last(s));
    const temps = all.filter(s => s.param === 'TW_PT1H_AVG' && last(s)).map(s => ({ name: s.name, d: s.d, lat: s.lat, lon: s.lon, t: last(s).t, v: last(s).v }));
    if (!g) return { gauge: null, temps };
    const [o, f] = await Promise.all([
      fmi(`fmi::observations::mareograph::timevaluepair&fmisid=${g.fmisid}&parameters=WATLEV&timestep=60&starttime=${iso(now - 72 * H)}`),
      fmi(`fmi::forecast::sealevel::point::timevaluepair&fmisid=${g.fmisid}&timestep=60&starttime=${iso(now)}&endtime=${iso(now + 120 * H)}`).catch(() => [])]);
    const ob = o.find(s => s.param === 'WATLEV'), fc = f.find(s => s.param === 'SeaLevel');
    return { gauge: g, temps, obs: ob ? ob.pts.filter(p => p.v != null).map(p => ({ t: p.t, v: p.v / 10 })) : [], fc: fc ? fc.pts.filter(p => p.v != null) : [] };
  }
  async function buoys(lat, lon) {
    const s = withDist(await fmi(`fmi::observations::wave::timevaluepair&bbox=17,58,31,66&parameters=WaveHs,ModalWDi,WTP,TWATER&starttime=${iso(hourFloor(Date.now()) - 6 * H)}`), lat, lon), by = new Map();
    for (const x of s) { const l = last(x); if (!l) continue; let b = by.get(x.fmisid); if (!b) by.set(x.fmisid, b = { name: x.name, d: x.d, lat: x.lat, lon: x.lon }); b[{ WaveHs: 'hs', ModalWDi: 'dir', WTP: 'period', TWATER: 'temp' }[x.param]] = l.v; if (x.param === 'WaveHs') b.t = l.t; if (x.param === 'TWATER') b.tt = l.t; }
    return [...by.values()];
  }

  /* ---- Lakes and rivers: SYKE hydrology ---- */
  function tm35(lat, lon) { // WGS84 to ETRS-TM35FIN
    const r = Math.PI / 180, a = 6378137, f = 1 / 298.257222101, n = f / (2 - f), k0 = .9996, A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
    const h = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240], e = Math.sqrt(f * (2 - f));
    const p = lat * r, l = (lon - 27) * r, q = Math.asinh(Math.tan(p)) - e * Math.atanh(e * Math.sin(p)), b = Math.atan(Math.sinh(q)), et = Math.atanh(Math.cos(b) * Math.sin(l)), xi = Math.asin(Math.sin(b) * Math.cosh(et));
    let N = xi, E = et; h.forEach((c, i) => { const m = 2 * (i + 1); N += c * Math.sin(m * xi) * Math.cosh(m * et); E += c * Math.cos(m * xi) * Math.sinh(m * et); });
    return { n: A * N * k0, e: A * E * k0 + 5e5 };
  }
  const odata = async (path, filter, extra, ttl) => cached(path + filter + extra, ttl, async () => JSON.parse((await get(SYKE + path + '?$filter=' + encodeURIComponent(filter) + (extra || ''))).text).value);
  const dms = s => { s = String(s || ''); return +s.slice(0, 2) + s.slice(2, 4) / 60 + s.slice(4, 6) / 3600; };
  async function lakes(lat, lon) {
    const c = tm35(lat, lon), R = 5e4, S = 'Paikka_Id,Nimi,JarviNimi,KoordErTmPohj,KoordErTmIta,KoordLat,KoordLong,Suure_Id';
    const box = (r, s) => `(${s}) and Tila_Id eq 1 and KoordErTmPohj ge ${Math.round(c.n - r)} and KoordErTmPohj le ${Math.round(c.n + r)} and KoordErTmIta ge ${Math.round(c.e - r)} and KoordErTmIta le ${Math.round(c.e + r)}`;
    const [lv, ot] = await Promise.all([odata('Paikka', box(R, 'Suure_Id eq 1'), '&$select=' + S, 864e5), odata('Paikka', box(1e5, 'Suure_Id eq 9 or Suure_Id eq 11'), '&$select=' + S, 864e5)]);
    const st = l => l.map(p => ({ id: p.Paikka_Id, q: p.Suure_Id, name: (p.Nimi || '').trim(), lake: (p.JarviNimi || '').replace(/\s*\(.*$/, '').trim(), lat: dms(p.KoordLat), lon: dms(p.KoordLong), d: Math.hypot(p.KoordErTmPohj - c.n, p.KoordErTmIta - c.e) / 1000 })).sort((a, b) => a.d - b.d);
    const since = d => `Aika ge datetime'${iso(Date.now() - d * 864e5).slice(0, 10)}T00:00:00'`, ids = l => '(' + l.map(s => 'Paikka_Id eq ' + s.id).join(' or ') + ')';
    const values = async (table, list, days) => {
      if (!list.length) return [];
      const v = await odata(table, ids(list) + ' and ' + since(days), '&$orderby=Aika', 36e5);
      return list.map(s => Object.assign({}, s, { pts: v.filter(x => x.Paikka_Id === s.id && num(x.Arvo) != null).map(x => ({ t: Date.parse(x.Aika + 'Z'), v: num(x.Arvo) })) })).filter(s => s.pts.length);
    };
    const O = st(ot), [L, I, W] = await Promise.all([values('Vedenkorkeus', st(lv).slice(0, 12), 31), values('Jaanpaksuus', O.filter(s => s.q === 9).slice(0, 12), 31), values('LampoPintavesi', O.filter(s => s.q === 11).slice(0, 12), 21)]);
    return { levels: L.slice(0, 5), ice: I.slice(0, 4), temps: W.slice(0, 3) };
  }

  /* ---- Sun and moon, place search ---- */
  async function sky(lat, lon, t) {
    const q = `lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}&date=${Fmt.iso(t)}&offset=${encodeURIComponent(Fmt.offset(t))}`;
    const g = b => cached(b + q, 12 * H, async () => JSON.parse((await get(`https://api.met.no/weatherapi/sunrise/3.0/${b}?${q}`)).text).properties);
    const [s, m] = await Promise.all([g('sun'), g('moon')]), ms = x => x && x.time ? Date.parse(x.time) : null;
    return { rise: ms(s.sunrise), set: ms(s.sunset), up: s.solarnoon.disc_centre_elevation > 0, mrise: ms(m.moonrise), mset: ms(m.moonset), phase: m.moonphase };
  }
  /* Place names from GeoNames, lakes from Syke, because GeoNames search leaves most lakes out. */
  async function search(q) {
    const places = cached('s' + I18N.lang + q, 36e5, async () => (JSON.parse((await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=${I18N.lang}&countryCode=FI`)).text).results || []).map(r => ({ name: r.name, area: r.admin3 && r.admin3 !== r.name ? r.admin3 : r.admin1 || '', lat: r.latitude, lon: r.longitude })));
    const e = q.replace(/'/g, "''"), waters = q.length < 3 ? [] : odata('Paikka', `(Suure_Id eq 1 or Suure_Id eq 9 or Suure_Id eq 11) and (substringof('${e}',JarviNimi) or substringof('${e}',Nimi))`, '&$select=Nimi,JarviNimi,KuntaNimi,KoordLat,KoordLong&$top=60', 864e5)
      .then(l => { const seen = new Set(); return l.map(p => ({ name: (p.JarviNimi || p.Nimi || '').replace(/\s*\(.*$/, '').trim(), area: p.KuntaNimi || '', lat: dms(p.KoordLat), lon: dms(p.KoordLong) })).filter(h => { const k = h.name + '|' + h.area; if (!h.name || !(h.lat > 53) || seen.has(k)) return false; seen.add(k); return true; }); });
    const [a, b] = await Promise.allSettled([places, waters]); if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
    const n = q.toLowerCase(), rank = h => { const x = h.name.toLowerCase(); return x === n ? 0 : x.startsWith(n) ? 1 : 2; };
    return [...(a.value || []), ...(b.value || [])].sort((x, y) => rank(x) - rank(y)).slice(0, 10);
  }

  window.Src = { yr, fmi: fmiForecast, observed, waveForecast, seaLevel, buoys, lakes, sky, search, tm35, hourFloor, H, clear: () => { for (const [k, e] of mem) if (e.until < Date.now()) mem.delete(k); } };
})();
