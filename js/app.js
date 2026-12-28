/* Page state and rendering. */
(function () {
  const $ = id => document.getElementById(id), H = Src.H;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem('kk.' + k)); return v == null ? d : v; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('kk.' + k, JSON.stringify(v)); } catch (e) { } } };
  const MODELS = [{ id: 'yr', name: 'Yr', short: 'Yr', url: 'https://www.yr.no' }, { id: 'fmi', name: 'Ilmatieteen laitos', nameEn: 'FMI', short: 'IL', shortEn: 'FMI' }];
  const nm = m => I18N.lang === 'en' && m.nameEn || m.name, sh = m => I18N.lang === 'en' && m.shortEn || m.short;

  const S = { lat: 60.1, lon: 24.9, name: '', cur: Src.hourFloor(Date.now()), range: store.get('range', innerWidth < 700 ? 2 : 5), favs: store.get('favs', []), hidden: {}, d: {}, err: {}, mode: null, day: '', open: new Set(), stn: null, naming: false, loaded: 0 };
  let token = 0;

  /* Nearest value to time t in a list of {t, v}, within limit hours. */
  function at(pts, t, lim) { let b = null, bd = (lim || 3) * H + 1; for (const p of pts) { if (p.v == null) continue; const d = Math.abs(p.t - t); if (d < bd) { bd = d; b = p; } } return b; }
  const col = (rows, k) => rows ? rows.map(r => ({ t: r.t, v: r[k] })) : [];
  const during = (rows, t) => rows && rows.find(r => r.t <= t && t < r.t + r.h * H);
  window.App = { at };

  const view = () => { const now = Src.hourFloor(Date.now()), past = S.range === 2 ? 24 : 72; return { t0: now - past * H, t1: now + S.range * 24 * H, now: Date.now(), cur: S.cur }; };
  // Cards sit in two columns when there is room; "full" cards span both.
  const width = full => { const c = $('charts').clientWidth, pad = c < 560 ? 32 : 48, two = c >= 860; return Math.max(240, two && !full ? (c - 20) / 2 - pad : c - pad); };
  const value = (id, k, t) => {
    const rows = id === 'obs' ? S.d.obs && S.d.obs.rows : S.d[id] && S.d[id].rows; if (!rows) return null;
    if (id === 'obs' && k === 'sym') { const q = t !== Src.hourFloor(Date.now()) && rows.find(x => x.t === t); return q ? q.sym : t === Src.hourFloor(Date.now()) ? S.d.obs.sym : null; }
    if (k === 'rain' || k === 'pop' || k === 'sym') { const r = during(rows, t); return r ? r[k] : null; }
    const p = at(col(rows, k), t, id === 'obs' ? .5 : 3); return p ? p.v : null;
  };

  /* ---------- loading ---------- */
  async function load() {
    const me = ++token, { lat, lon } = S; S.d = {}; S.err = {}; S.mode = null; S.loaded = Date.now(); render();
    const jobs = { yr: () => Src.yr(lat, lon), fmi: () => Src.fmi(lat, lon), obs: () => Src.observed(lat, lon, S.stn), wave: () => Src.waveForecast(lat, lon), sea: () => Src.seaLevel(lat, lon), buoy: () => Src.buoys(lat, lon), lake: () => Src.lakes(lat, lon) };
    await Promise.all(Object.keys(jobs).map(k => jobs[k]().then(v => { if (me === token) S.d[k] = v || { empty: true }; }, e => { if (me === token) { S.err[k] = true; console.warn(k, e); } }).then(() => { if (me === token) render(); })));
  }
  function go(lat, lon, name, zoom) {
    lat = +lat.toFixed(4); lon = +lon.toFixed(4); if (lat < 53 || lat > 72 || lon < 4 || lon > 33) return;
    Object.assign(S, { lat, lon, name: name || '', naming: false, stn: null }); MapView.move(lat, lon, zoom);
    const now = Src.hourFloor(Date.now()); if (S.cur < now) S.cur = now; // forecasts start now, so a new place must not open on a past hour
    history.replaceState(null, '', '#' + lat + ',' + lon); store.set('last', { lat, lon, name: S.name }); load();
  }

  /* ---------- pieces ---------- */
  const autoMode = () => { const w = S.d.wave, g = S.d.sea && S.d.sea.gauge; if (w && !w.empty) return 'sea'; if (g && g.d < 20) return 'sea'; return (S.d.wave || S.err.wave) && (S.d.sea || S.err.sea) ? 'lake' : null; };
  const title = () => S.name || (S.d.fmi && S.d.fmi.place) || S.lat.toFixed(3).replace('.', I18N.lang === 'fi' ? ',' : '.') + ' N, ' + S.lon.toFixed(3).replace('.', I18N.lang === 'fi' ? ',' : '.') + ' E';
  const isFav = () => S.favs.findIndex(f => Math.abs(f.lat - S.lat) < 2e-4 && Math.abs(f.lon - S.lon) < 2e-4);
  const wait = keys => keys.some(k => S.err[k]) ? `<p class="msg">${T('failed')}. <button type="button" class="link" data-act="retry">${T('retry')}</button></p>` : `<p class="msg wait">${T('loading')}</p>`;

  function renderSpot() {
    const f = S.d.fmi, near = f && f.place && f.place !== title() ? T('near', { n: f.place + (f.region && f.region !== f.place ? ', ' + f.region : '') }) : f && f.region && f.region !== title() ? f.region : S.lat.toFixed(3) + '° N ' + S.lon.toFixed(3) + '° E';
    $('spot').innerHTML = `<div><h2>${esc(title())}</h2><p>${esc(near)}</p></div>${S.naming ? `<form id="nameform"><label class="vh" for="nm">${T('spotName')}</label><input id="nm" maxlength="40" value="${esc(title())}"><button class="pri">${T('confirm')}</button><button type="button" data-act="cancel">${T('cancel')}</button></form>` : `<button type="button" class="${isFav() >= 0 ? '' : 'pri'}" data-act="fav" ${isFav() >= 0 ? 'disabled' : ''}>${T(isFav() >= 0 ? 'saved' : 'save')}</button>`}`;
  }
  /* Everything the nearest (or chosen) weather station measures. Tiles without data are left out. */
  function renderStation() {
    const o = S.d.obs, box = $('station'); if (!o) { box.innerHTML = `<div class="card now">${wait(['obs'])}</div>`; return; }
    if (!o.wind) { box.innerHTML = `<div class="card now"><p class="msg">${T('noStation')}</p></div>`; return; }
    const l = o.latest, v = k => l[k] ? l[k].v : null, tile = (label, val, unit, foot, cls, extra) => `<div class="card tile ${cls || ''}"><h3>${label}</h3><p class="val">${val}<span>${unit}</span></p>${extra || ''}<p class="foot">${foot || ''}</p></div>`;
    const day = col(o.rows, 'temp').filter(p => p.v != null && p.t > Date.now() - 24.5 * H).map(p => p.v), t = l.t2m || l.ws_10min || Object.values(l)[0];
    if (v('t2m') != null) day.push(v('t2m'));
    let h = `<div class="card now"><div class="nowtop"><div><h3>${T('station')}</h3><select id="stn" aria-label="${T('stationPick')}">${o.list.map(s => `<option value="${esc(s.fmisid)}" ${s.fmisid === o.wind.fmisid ? 'selected' : ''}>${esc(s.name)}, ${Fmt.num(s.d)} km</option>`).join('')}</select></div>${o.sym ? Charts.icon(o.sym, dark(Date.now())) : ''}</div>
      <p class="temp">${Fmt.num(v('t2m'), 1)}<span>°</span></p><p class="cond">${o.sym ? symText(o.sym) : ''}</p><p class="foot">${day.length > 3 ? T('dayRange', { a: Fmt.num(Math.min(...day), 1), b: Fmt.num(Math.max(...day), 1) }) + '<br>' : ''}${t ? T('measuredAt', { t: Fmt.time(t.t) }) : ''}</p></div>`;
    if (v('ws_10min') != null) h += `<div class="card tile windt"><div><h3>${T('wind')}</h3><p class="val">${Fmt.num(v('ws_10min'), 1)}<span>m/s</span></p><p class="foot">${v('wg_10min') != null ? T('gustOf', { v: Fmt.num(v('wg_10min'), 1) }) + '<br>' : ''}${v('wd_10min') != null ? T('fromDir', { v: Fmt.dir(v('wd_10min')) }) + ' ' + Math.round(v('wd_10min')) + '°' : ''}</p></div>${Charts.compass(v('wd_10min'))}</div>`;
    if (v('p_sea') != null) { const p = pressure(); h += tile(T('pres'), Fmt.num(v('p_sea'), 1), 'hPa', (p && p.d3 != null ? T('c3h', { v: Fmt.signed(p.d3, 1) }) : '') + (o.pres.fmisid !== o.wind.fmisid ? '<br>' + T('pFrom', { n: esc(o.pres.name) }) : ''), 'prest', p ? `<div class="ptr">${trendArrow(p.d3 == null ? 0 : p.d3, 1, T(p.word))}</div>` : ''); }
    if (v('rh') != null) h += tile(T('hum'), Fmt.num(v('rh')), '%', v('td') != null ? T('dew', { v: Fmt.num(v('td'), 1) }) : '');
    if (v('vis') != null) { const k = v('vis') / 1000; h += tile(T('vis'), k >= 50 ? T('over', { v: 50 }) : Fmt.num(k, k < 10 ? 1 : 0), 'km', T(k < 4 ? 'visPoor' : k < 10 ? 'visMod' : 'visGood')); }
    if (v('r_1h') != null || o.rain24 != null) h += tile(T('rain1'), Fmt.num(v('r_1h'), 1), 'mm', o.rain24 != null ? T('rain24', { v: Fmt.num(o.rain24, 1) }) : '');
    if (v('n_man') != null && v('n_man') <= 8) h += tile(T('cloud'), Fmt.num(v('n_man') / 8 * 100), '%', T('okta', { v: Fmt.num(v('n_man')) }));
    if (v('snow_aws') > 0) h += tile(T('snow'), Fmt.num(v('snow_aws')), 'cm');
    box.innerHTML = h;
    const small = [...box.querySelectorAll('.tile:not(.windt):not(.prest)')], n = small.length, wide = n % 3 === 1 ? Math.min(4, n) : n % 3 === 2 ? 2 : 0; // no gaps in the last row
    small.slice(n - wide).forEach(e => { e.style.setProperty('--sp', n === 1 ? 6 : 3); }); if (n % 2) small[n - 1].classList.add('odd');
  }
  function renderFavs() {
    $('favs').setAttribute('aria-label', T('favs'));
    $('favs').hidden = !S.favs.length; $('favs').innerHTML = S.favs.map((f, i) => `<span class="fav${isFav() === i ? ' on' : ''}"><button type="button" data-fav="${i}">${esc(f.name)}</button><button type="button" class="x" data-del="${i}" aria-label="${esc(T('remove', { n: f.name }))}">×</button></span>`).join('');
  }
  function renderCtl() {
    const st = m => S.err[m.id] ? T('failed') : S.d[m.id] ? T('updated', { t: Fmt.time(S.d[m.id].updated) }) : T('loading');
    $('ctl').innerHTML = `<div class="keys">${MODELS.map(m => `<button type="button" class="key k-${m.id}" data-src="${m.id}" aria-pressed="${!S.hidden[m.id]}" title="${esc(T('hide', { n: nm(m) }))}"><i></i><span>${nm(m)}<small>${st(m)}</small></span></button>`).join('')}<span class="key k-obs"><i></i><span>${T('measured')}<small>${S.d.obs ? S.d.obs.wind ? esc(S.d.obs.wind.name) : '–' : S.err.obs ? T('failed') : T('loading')}</small></span></span></div>
    <div class="seg" role="group" aria-label="${T('range')}">${[2, 5, 10].map(r => `<button type="button" data-range="${r}" aria-pressed="${S.range === r}">${T('d' + r)}</button>`).join('')}</div>`;
  }
  const trendArrow = (v, lim, text) => { const k = Math.abs(v) < lim ? 0 : v > 0 ? 1 : -1; return `<span class="trend"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="${k > 0 ? 'M3 14L14 4M7 4H14V11' : k < 0 ? 'M3 4L14 14M7 14H14V7' : 'M2 9H15M11 5L15 9L11 13'}"/></svg>${text}</span>`; };
  const symText = s => s ? T('w_' + (s.thunder ? 'thunder' : s.wet ? (s.lvl === 1 ? 'l' : s.lvl === 3 ? 'h' : '') + s.wet : s.sky)) : '–';
  const arrow = d => d == null ? '' : `<svg class="ar" width="16" height="16" viewBox="-9 -9 18 18" aria-hidden="true"><path transform="rotate(${Math.round(d + 180)})" d="M0 8V-7M-5-1L0-7L5-1"/></svg>`;
  /* ---- Hour by hour: both forecasts for one whole day, each hour opens to the full comparison ---- */
  const IDS = ['yr', 'fmi'], thisHour = () => Src.hourFloor(Date.now());
  const FULL = [['weather', 'sym'], ['wind', 'wind', 1, 'm/s'], ['gust', 'gust', 1, 'm/s'], ['dir', 'dir'], ['pres', 'pres', 1, 'hPa'], ['temp', 'temp', 1, '°C'], ['rain', 'rain', 1, 'mm/h'], ['pop', 'pop', 0, '%'], ['hum', 'hum', 0, '%'], ['cloud', 'cloud', 0, '%']];
  /* Is the sun below the horizon? Good to a few minutes, enough to choose between a sun and a moon. */
  function dark(t) { const d = t / 864e5 - 10957.5, r = Math.PI / 180, g = (357.529 + .98560028 * d) * r, l = (280.459 + .98564736 * d + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, e = 23.439 * r, dec = Math.asin(Math.sin(e) * Math.sin(l)), ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), ha = ((18.697374558 + 24.06570982441908 * d) * 15 + S.lon) * r - ra; return Math.sin(S.lat * r) * Math.sin(dec) + Math.cos(S.lat * r) * Math.cos(dec) * Math.cos(ha) < -.0145; }
  function details(t) {
    const now = thisHour(), ids = t < now ? ['obs'] : t === now ? [...IDS, 'obs'] : IDS, both = t >= now; // hours gone by have measurements only, hours ahead forecasts only
    const body = FULL.filter(q => both || value('obs', q[1], t) != null).map(([lab, k, dec, unit]) => {
      const c = ids.map(id => {
        const v = value(id, k, t); if (v == null) return '<td class="na">–</td>';
        if (k === 'sym') return `<td class="sym">${Charts.icon(v, dark(t + H / 2))}<small>${symText(v)}</small></td>`;
        if (k === 'dir') return `<td>${arrow(v)} <span class="nb">${Math.round(v)}°</span><small>${Fmt.dir(v)}</small></td>`;
        return `<td class="n">${Fmt.num(v, dec)}</td>`;
      });
      const v = IDS.map(id => value(id, k, t)).filter(x => x != null); let sp = '';
      if (v.length > 1 && k === 'dir') { const d = Math.abs(v[0] - v[1]) % 360; sp = Math.round(Math.min(d, 360 - d)) + '°'; }
      else if (v.length > 1 && k !== 'sym') sp = Fmt.num(Math.abs(v[0] - v[1]), dec);
      return `<tr><th scope="row">${T(lab)}${unit ? ` <small>${unit}</small>` : ''}</th>${c.join('')}${both ? `<td class="n sp">${sp}</td>` : ''}</tr>`;
    }).join('');
    return `<table class="cmp"><thead><tr><td></td>${!both ? '' : MODELS.map(m => `<th scope="col"><i class="sw k-${m.id}"></i><span class="lng">${nm(m)}</span><span class="srt">${m.id === 'fmi' && I18N.lang === 'fi' ? 'Ilmat. laitos' : nm(m)}</span></th>`).join('')}${ids.includes('obs') ? `<th scope="col"><i class="sw k-obs"></i>${T('measured')}</th>` : ''}${both ? `<th scope="col" class="spc">${T('spread')}</th>` : ''}</tr></thead><tbody>${body}</tbody></table>`;
  }
  /* Wind speed in a ring whose tip points the way the wind blows. */
  const ring = (v, d) => v == null ? '' : `<svg class="ring w${v >= 20.5 ? 3 : v >= 13.5 ? 2 : v >= 7.5 ? 1 : 0}" width="38" height="38" viewBox="-19 -19 38 38" aria-hidden="true">${d == null ? '' : `<path transform="rotate(${Math.round(d + 180)})" d="M0 -18.500L6.500 -11H-6.500z"/>`}<circle r="13"/><text y="5" text-anchor="middle">${Math.round(v)}</text></svg>`;
  const deg = v => v == null ? '–' : (Math.round(v) > 0 ? '+' : '') + Fmt.num(v) + '°';
  const mm = v => v == null ? '' : (v < .05 ? '0' : Fmt.num(v, 1)) + ' mm';
  const DROP = '<svg class="drop" width="10" height="13" viewBox="0 0 10 13" aria-hidden="true"><path d="M5 1C5 1 1 6 1 8.500a4 4 0 0 0 8 0C9 6 5 1 5 1z"/></svg>';
  function brief(id, t) {
    if (!S.d[id]) return `<span class="hc none">${S.err[id] ? T('failed') : ''}</span>`;
    const te = value(id, 'temp', t); if (te == null) return '<span class="hc none">–</span>';
    const w = value(id, 'wind', t), d = value(id, 'dir', t), p = value(id, 'pop', t), q = value(id, 'rain', t), y = value(id, 'sym', t), row = during(S.d[id].rows, t);
    return `<span class="hc${row && row.h > 1 ? ' wide' : ''}"><span class="hi">${Charts.icon(y, dark(t + H / 2))}</span><b>${deg(te)}</b>${ring(w, d)}<span class="hr">${DROP}${p == null ? '' : Math.round(p) + '%'}${p != null && q != null ? '<i></i>' : ''}${mm(q)}</span><span class="vh">${symText(y)}, ${T('wind').toLowerCase()} ${Fmt.num(w)} m/s ${Fmt.dir(d)}</span></span>`;
  }
  function past(t) { // forecasts are not available for hours gone by, so show what was measured, laid out like a forecast
    const v = k => value('obs', k, t), te = v('temp'), w = v('wind'), g = v('gust'), q = v('rain'), hu = v('hum'), y = v('sym'); if (te == null && w == null) return '<span class="hc none">–</span><span></span>';
    return `<span class="hc"><span class="hi">${Charts.icon(y, dark(t))}</span><b>${deg(te)}</b>${ring(w, v('dir')) || '<span></span>'}<span class="hr">${q == null ? '' : DROP + mm(q)}</span><span class="vh">${symText(y)}, ${T('wind').toLowerCase()} ${Fmt.num(w)} m/s ${Fmt.dir(v('dir'))}</span></span><span class="hx">${g == null ? '' : `<span>${T('gustOf', { v: Fmt.num(g) })}</span>`}${hu == null ? '' : `<span>${T('hum')} ${Math.round(hu)} %</span>`}</span>`;
  }
  function hourRow(t) {
    const now = thisHour(), open = S.open.has(t);
    return `<li class="hour-row${t < now ? ' gone' : t === now ? ' cur-h' : ''}${open ? ' open' : ''}" data-t="${t}"><button type="button" data-hour="${t}" aria-expanded="${open}"><time>${Fmt.time(t)}${t === now ? `<small>${T('now')}</small>` : t < now ? `<small class="ms">${T('measured')}</small>` : ''}</time>${t < now ? past(t) : IDS.map(id => brief(id, t)).join('')}<svg class="chev" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4"/></svg></button>${open ? `<div class="more-h">${details(t)}</div>` : ''}</li>`;
  }
  /* ---- Phones: the same hours side by side, scrolled sideways. The chosen hour opens below. ---- */
  const phone = matchMedia('(max-width: 620px)');
  function hourCol(t) {
    const now = thisHour(), gone = t < now, pct = v => v == null ? '–' : Math.round(v) + '%';
    const part = id => {
      const v = k => value(id, k, t), te = v('temp'), row = S.d[id] && during(S.d[id].rows, t);
      return `<span class="hs${id !== 'obs' && row && row.h > 1 ? ' wide' : ''}"><span class="hi">${Charts.icon(v('sym'), dark(t + (gone ? 0 : H / 2)))}</span><b>${deg(te)}</b>${ring(v('wind'), v('dir')) || '<span class="ring"></span>'}<span class="p">${id === 'obs' ? '' : pct(v('pop'))}</span><span class="q">${mm(v('rain')) || '–'}</span><span class="vh">${symText(v('sym'))}, ${T('wind').toLowerCase()} ${Fmt.num(v('wind'))} m/s ${Fmt.dir(v('dir'))}</span></span>`;
    };
    const extra = () => { const g = value('obs', 'gust', t), h = value('obs', 'hum', t); return `<span class="hs ex"><small>${T('gust')}</small><b>${Fmt.num(g)}</b><small>m/s</small><small class="sep">${T('hum')}</small><b>${h == null ? '–' : Math.round(h)}</b><small>%</small></span>`; };
    return `<button type="button" class="hcol${t === now ? ' cur-h' : ''}${S.open.has(t) ? ' open' : ''}" data-hour="${t}" aria-expanded="${S.open.has(t)}"><time>${Fmt.time(t)}<small class="${gone ? 'ms' : ''}">${t === now ? T('now') : gone ? T('measured') : ''}</small></time>${gone ? part('obs') + extra() : IDS.map(part).join('')}</button>`;
  }
  function strip(hours) {
    const now = thisHour(), group = (list, a, b) => list.length ? `<div class="hg">${[a, b].map((x, i) => `<div class="hl l${i}" aria-hidden="true"><span>${x}</span></div>`).join('')}${list.map(hourCol).join('')}</div>` : '', open = hours.find(t => S.open.has(t));
    return `<div class="hstrip scroll" tabindex="-1">${group(hours.filter(t => t < now), `<i class="sw k-obs"></i>${T('measured')}`, '')}${group(hours.filter(t => t >= now), ...MODELS.map(m => `<i class="sw k-${m.id}"></i>${nm(m)}`))}</div>${open ? `<div class="more-h below"><h3>${Fmt.day(open)} ${Fmt.time(open)}</h3>${details(open)}</div>` : ''}`;
  }
  let stripAt = ''; // start today from the current hour, other days from midnight
  function showHour() { const p = document.querySelector('.hstrip'); if (!p) { stripAt = ''; return; } if (stripAt === S.day) return; stripAt = S.day; const c = p.querySelector('.cur-h'); p.scrollLeft = c ? c.getBoundingClientRect().left - p.getBoundingClientRect().left + p.scrollLeft - 38 : 0; }
  phone.addEventListener('change', () => { stripAt = ''; if (phone.matches && S.open.size > 1) S.open = new Set([[...S.open].pop()]); renderCompare(); showDay(); showHour(); });
  function renderCompare() {
    const now = thisHour(), today = Fmt.iso(now), days = []; for (let q = now, e = view().t1; q <= e; q += H) { const d = Fmt.iso(q); if (!days.length || days[days.length - 1].d !== d) days.push({ d, q }); }
    if (!days.some(x => x.d === S.day)) { S.day = today; S.open.clear(); }
    const dayRow = days.map(x => `<button type="button" data-day="${x.d}" aria-pressed="${x.d === S.day}">${x.d === today ? T('today') : `<b>${Fmt.wday(x.q)}</b> ${Fmt.date(x.q)}`}</button>`).join('');
    const hours = []; for (let q = now - 25 * H, e = view().t1 + 25 * H; q <= e; q += H) if (Fmt.iso(q) === S.day) hours.push(q);
    const place = S.d.fmi && S.d.fmi.region, all = IDS.every(i => S.err[i]), wide = IDS.some(id => S.d[id] && hours.some(t => { const r = during(S.d[id].rows, t); return r && r.h > 1; }));
    const head = `<div class="hh${hours[0] < now ? ' mid' : ''}" aria-hidden="true"><span></span>${MODELS.map(m => `<span><i class="sw k-${m.id}"></i>${nm(m)}</span>`).join('')}<span></span></div>`;
    $('compare').innerHTML = `<div class="h"><h2>${T('compare')}</h2><span class="dname">${Fmt.full(hours[12] || hours[0])}</span></div>
      <div class="scroll days" role="group" aria-label="${T('pickDay')}">${dayRow}</div>
      ${all ? `<p class="msg">${T('offline')} <button type="button" class="link" data-act="retry">${T('retry')}</button></p>` : ''}
      <div class="card hours">${phone.matches ? strip(hours) : `${hours[0] < now ? `<div class="hh"><span></span><span class="mh"><i class="sw k-obs"></i>${T('measured')}<small>${S.d.obs && S.d.obs.wind ? esc(S.d.obs.wind.name) : ''}</small></span></div><ul>${hours.filter(t => t < now).map(hourRow).join('')}</ul>` : ''}${head}<ul>${hours.filter(t => t >= now).map(hourRow).join('')}</ul>`}
      <p class="note">${phone.matches ? T('swipeNote') + ' ' : ''}${T('hoursNote')}${wide ? ' ' + T('wideNote') : ''}</p>
      <p class="foreca"><a href="https://www.foreca.fi/${place ? 'Finland/' + encodeURIComponent(place.replace(/ /g, '_')) : ''}" target="_blank" rel="noopener">${esc(T('foreca', { n: place || 'foreca.fi' }))}</a> <span>${T('forecaNote')}</span></p></div><p class="hint">${T('dragHint')}</p>`;
  }
  const visible = () => MODELS.filter(m => !S.hidden[m.id] && S.d[m.id]);
  const stamp = () => `<time>${Fmt.wday(S.cur)} ${Fmt.time(S.cur)}</time>`; // the moment the values beside it belong to
  const read = (list, k, dec, unit) => `<span class="read">${stamp()}${list.map(id => { const v = value(id, k, S.cur); return v == null ? '' : `<span><i class="sw k-${id}"></i>${Fmt.num(v, dec)}</span>`; }).join('')}<small>${unit}</small></span>`;
  function chart(k, unit, o) {
    const ids = visible().filter(m => S.d[m.id].rows.some(r => r[k] != null)).map(m => m.id), ser = ids.map(id => ({ id, pts: col(S.d[id].rows, k) }));
    if (S.d.obs) ser.push({ id: 'obs', pts: col(S.d.obs.rows, k) });
    const g = ser.length ? Charts.line(ser, view(), width(o.full), Object.assign({ name: T(k) }, o)) : '';
    return `<div class="card ch${o.full ? ' full' : ''}"><div class="h"><h3>${T(k)}</h3>${read([...ids, 'obs'], k, 1, unit)}</div>${o.pre || ''}<div class="plot" data-plot="${k}" tabindex="0">${g || (MODELS.every(m => S.err[m.id]) ? '' : wait([]))}</div>${o.post || ''}</div>`;
  }
  function pressure() {
    const o = S.d.obs; if (!o || !o.pres) return null; const p = col(o.rows, 'pres').filter(x => x.v != null), l = p[p.length - 1]; if (!l) return null;
    const d = h => { const q = at(p, l.t - h * H, .6); return q ? l.v - q.v : null; }, a = d(3);
    return { v: l.v, d3: a, d24: d(24), d72: d(71), word: a == null || Math.abs(a) < 1 ? 'pSteady' : a > 0 ? a >= 3.5 ? 'pUpFast' : 'pUp' : a <= -3.5 ? 'pDownFast' : 'pDown' };
  }
  function pressureText() { const p = pressure(); return p ? `<p class="lead">${T('pChange', { a: Fmt.signed(p.d3, 1), b: Fmt.signed(p.d24, 1), c: Fmt.signed(p.d72, 1) })}</p>` : ''; }
  function renderCharts() {
    const v = view(), vis = visible(), list = vis.map(m => ({ id: m.id, short: sh(m), rows: S.d[m.id].rows }));
    const dirs = S.d.obs && S.d.obs.rows.length ? [...list, { id: 'obs', short: I18N.lang === 'fi' ? 'Mit.' : 'Obs.', rows: S.d.obs.rows }] : list;
    const all = list.flatMap(r => r.rows.filter(x => x.t >= v.t0 && x.t < v.t1).map(x => x.rain || 0)), max = Math.max(1, Math.ceil(Math.max(0, ...all)));
    const arrows = dirs.length ? `<div class="plot" data-plot="dir">${Charts.arrows(dirs, v, width(true), { name: T('dir') })}</div><p class="note">${T('dirNote')}</p>` : '';
    $('charts').innerHTML = chart('wind', 'm/s', { full: true, zero: true, span: 8, h: 180, post: arrows }) + chart('gust', 'm/s', { zero: true, span: 8, h: 150 }) + chart('pres', 'hPa', { span: 10, h: 150, pre: pressureText() })
      + (list.length ? `<div class="card ch"><div class="h"><h3>${T('rain')}</h3>${read(vis.map(m => m.id), 'rain', 1, 'mm/h')}</div><div class="plot" data-plot="rain">${Charts.bars(list, v, width(), { max, name: T('rain') })}</div><p class="note">${T('rainNote', { m: Fmt.num(max) })}</p></div>` : '') + chart('temp', '°C', { span: 6, h: 150 });
  }

  const trendMark = (v, lim) => { const k = Math.abs(v) < lim ? 'steady' : v > 0 ? 'rising' : 'falling'; return { k, h: `<span class="trend t-${k}"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="${k === 'rising' ? 'M3 14L14 4M7 4H14V11' : k === 'falling' ? 'M3 4L14 14M7 14H14V7' : 'M2 9H15M11 5L15 9L11 13'}"/></svg>${T(k)}</span>` }; };
  function seaHtml() {
    const v = view(), w = width(), g = S.d.sea, wv = S.d.wave, b = S.d.buoy; let s = '';
    s += `<div class="card ch"><h3>${T('level')}</h3>`;
    if (!g) s += wait(['sea']);
    else if (!g.gauge || !g.obs.length) s += `<p class="msg">${T('noLevel')}</p>`;
    else {
      const l = g.obs[g.obs.length - 1], p = at(g.obs, l.t - 3 * H, .6), ch = p ? l.v - p.v : null, tr = ch == null ? null : trendMark(ch, 2), f0 = at(g.fc, Src.hourFloor(Date.now()), 1), f1 = f0 && at(g.fc, f0.t + 12 * H, 1);
      s += `<p class="big"><strong>${Fmt.signed(l.v)} cm</strong> ${tr ? tr.h : ''} <span>${ch == null ? '' : T('in3h', { v: Fmt.signed(ch) })}</span></p><p class="sub">${esc(g.gauge.name)}, ${Fmt.num(g.gauge.d)} km, ${Fmt.day(l.t)} ${Fmt.time(l.t)}${f1 ? '. ' + T('lvlFc', { w: T(trendMark(f1.v - f0.v, 2).k), v: Fmt.signed(f1.v - f0.v) }) : ''}</p>`;
      s += `<div class="h rd"><span class="read">${stamp()}<span><i class="sw k-obs"></i>${T('measured')} ${(q => q ? Fmt.signed(q.v) : '–')(at(g.obs, S.cur, .6))}</span><span><i class="sw k-fmi"></i>${T('model')} ${(q => q ? Fmt.signed(q.v) : '–')(at(g.fc, S.cur, .6))}</span><small>cm</small></span></div>`;
      s += `<div class="plot" data-plot="level" tabindex="0">${Charts.line([{ id: 'fmi', pts: g.fc }, { id: 'obs', pts: g.obs }], v, w, { span: 20, h: 140, name: T('level') })}</div><p class="note">${T('lvlRef')}</p>`;
    }
    s += `</div><div class="card ch"><div class="h"><h3>${T('waves')}</h3>`;
    if (!wv) s += `</div>${wait(['wave'])}`;
    else if (wv.empty) s += `</div><p class="msg">${T('noWave')}</p>`;
    else {
      const c = at(col(wv.rows, 'hs'), S.cur, .6), r = c && wv.rows.find(x => x.t === c.t);
      s += `<span class="read">${c ? `${stamp()}<span><i class="sw k-fmi"></i>${Fmt.num(c.v, 1)} m</span><small>${r.period ? T('period', { v: Fmt.num(r.period) }) : ''}</small>${r.dir != null ? `<span>${arrow(r.dir)}</span>` : ''}` : ''}</span></div>`;
      s += `<div class="plot" data-plot="wave" tabindex="0">${Charts.line([{ id: 'fmi', pts: col(wv.rows, 'hs') }], v, w, { zero: true, span: 1, h: 120, name: T('waves') })}</div><p class="note">${wv.d < .5 ? T('waveHere') : T('waveAt', { d: Fmt.num(wv.d) })}. ${T('waveNote')}</p>`;
    }
    s += `</div><div class="card ch"><h3>${T('buoys')}</h3>`;
    const hs = b && !b.empty ? b.filter(x => x.hs != null) : [];
    if (!b) s += wait(['buoy']); else if (!hs.length) s += `<p class="msg">${T('noBuoy')}</p>`;
    else s += `<div class="scroll"><table class="lst"><thead><tr><th>${T('place')}</th><th class="n">${T('dist')}</th><th class="n">${T('height')}</th><th>${T('wdir')}</th><th>${T('when')}</th></tr></thead><tbody>${hs.slice(0, 3).map(x => `<tr><th scope="row">${esc(x.name.replace(/ aaltopoiju$/, ''))}</th><td class="n">${Fmt.num(x.d)} km</td><td class="n">${Fmt.num(x.hs, 1)} m</td><td>${arrow(x.dir)} ${Fmt.dir(x.dir)}</td><td>${Fmt.time(x.t)}</td></tr>`).join('')}</tbody></table></div>`;
    const tm = [...(g && g.temps || []), ...(b && !b.empty ? b.filter(x => x.temp != null).map(x => ({ name: x.name, d: x.d, v: x.temp, t: x.tt })) : [])].sort((a, c) => a.d - c.d).slice(0, 4);
    s += `</div><div class="card ch"><h3>${T('wtemp')}</h3>${tm.length ? tempTable(tm, x => Fmt.time(x.t)) : g ? `<p class="msg">${T('noTemp')}</p>` : wait(['sea'])}</div>`;
    return s;
  }
  const tempTable = (l, when) => `<div class="scroll"><table class="lst"><tbody>${l.map(x => `<tr><th scope="row">${esc(x.name)}</th><td class="n">${Fmt.num(x.d)} km</td><td class="n"><strong>${Fmt.num(x.v, 1)} °C</strong></td><td>${when(x)}</td></tr>`).join('')}</tbody></table></div>`;
  const stName = x => esc(x.name) + (x.lake && !x.name.toLowerCase().includes(x.lake.toLowerCase()) ? `<small>${esc(x.lake)}</small>` : '');
  function lakeHtml() {
    const l = S.d.lake; if (!l) return `<div class="card ch full">${wait(['lake'])}</div>`;
    let s = `<div class="card ch full"><h3>${T('level')}</h3>`;
    if (!l.levels.length) s += `<p class="msg">${T('noLake')}</p>`;
    else s += `<div class="scroll"><table class="lst"><thead><tr><th>${T('place')}</th><th class="n">${T('dist')}</th><th>${T('trend')}</th><th class="n">${T('ch1')}</th><th class="n">${T('ch7')}</th><th>${T('d30')}</th><th class="n">${T('reading')}</th></tr></thead><tbody>${l.levels.map(x => { const p = x.pts, e = p[p.length - 1], c = d => { const q = at(p, e.t - d * 24 * H, d > 1 ? 30 : 6); return q && q !== e ? e.v - q.v : null; }, c7 = c(7); return `<tr><th scope="row">${stName(x)}</th><td class="n">${Fmt.num(x.d)} km</td><td>${c7 == null ? '–' : trendMark(c7, 1).h}</td><td class="n">${Fmt.signed(c(1))}${c(1) == null ? '' : ' cm'}</td><td class="n">${Fmt.signed(c7)}${c7 == null ? '' : ' cm'}</td><td>${Charts.spark(p, 90, 26)}</td><td class="n">${Fmt.num(e.v)} cm<small>${Fmt.date(e.t)}</small></td></tr>`; }).join('')}</tbody></table></div><p class="note">${T('lakeRef')}</p>`;
    const lv = x => { const e = x.pts[x.pts.length - 1]; return Object.assign({}, x, { v: e.v, t: e.t }); };
    s += `</div><div class="card ch"><h3>${T('wtemp')}</h3>${l.temps.length ? tempTable(l.temps.map(lv), x => Fmt.date(x.t)) : `<p class="msg">${T('noTemp')}</p>`}</div>`;
    const m = new Date().getMonth();
    if (l.ice.length || m > 9 || m < 5) s += `<div class="card ch"><h3>${T('ice')}</h3>${l.ice.length ? `<div class="scroll"><table class="lst"><tbody>${l.ice.map(lv).map(x => `<tr><th scope="row">${stName(x)}</th><td class="n">${Fmt.num(x.d)} km</td><td class="n"><strong>${Fmt.num(x.v)} cm</strong></td><td>${Fmt.date(x.t)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="msg">${T('noIce')}</p>`}<p class="note warn">${T('iceWarn')}</p></div>`;
    return s;
  }
  function renderWater() {
    const m = S.mode || autoMode();
    $('water').innerHTML = `<div class="h sec"><h2>${T('water')}</h2><div class="seg" role="group" aria-label="${T('water')}">${['sea', 'lake'].map(k => `<button type="button" data-mode="${k}" aria-pressed="${m === k}">${T(k)}</button>`).join('')}</div></div><div class="grid2">${m === 'sea' ? seaHtml() : m === 'lake' ? lakeHtml() : `<div class="card full">${wait([])}</div>`}</div>`;
  }
  let skyKey = '';
  async function renderSky() {
    const day = Fmt.iso(S.cur), key = [S.lat, S.lon, day, I18N.lang].join(); if (key === skyKey) return; skyKey = key; const t = S.cur;
    let h; try {
      const d = await Src.sky(S.lat, S.lon, t); if (key !== skyKey) return;
      const c = x => x == null ? null : Fmt.time(x), ph = d.phase, i = ph < 7 || ph > 353 ? 0 : ph < 83 ? 1 : ph < 97 ? 2 : ph < 173 ? 3 : ph < 187 ? 4 : ph < 263 ? 5 : ph < 277 ? 6 : 7, len = d.rise && d.set ? d.set - d.rise : null;
      h = `<dl class="card"><div><dt>${T('sunrise')}</dt><dd>${c(d.rise) || T(d.up ? 'polarDay' : 'polarNight')}</dd></div><div><dt>${T('sunset')}</dt><dd>${c(d.set) || T(d.up ? 'polarDay' : 'polarNight')}</dd></div>${len ? `<div><dt>${T('dayLen')}</dt><dd>${Math.floor(len / H)} h ${Math.round(len % H / 6e4)} min</dd></div>` : ''}<div><dt>${T('moonrise')}</dt><dd>${c(d.mrise) || T('none')}</dd></div><div><dt>${T('moonset')}</dt><dd>${c(d.mset) || T('none')}</dd></div><div class="mn">${Charts.moon(ph)}<div><dt>${T('m' + i)[0].toUpperCase() + T('m' + i).slice(1)}</dt><dd>${T('lit', { v: Math.round((1 - Math.cos(ph * Math.PI / 180)) * 50) })}</dd></div></div></dl>`;
    } catch (e) { if (key !== skyKey) return; skyKey = ''; h = `<p class="msg">${T('failed')}.</p>`; }
    $('sky').innerHTML = `<div class="h sec"><h2>${T('sky')}</h2><span>${Fmt.day(t)}</span></div>${h}`;
  }
  function renderFoot() {
    const a = (u, n) => `<a href="${u}" target="_blank" rel="noopener">${n}</a>`, cc = a('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0');
    $('foot').innerHTML = `<p>${T('disclaimer')} ${a(I18N.lang === 'fi' ? 'https://www.ilmatieteenlaitos.fi/varoitukset' : 'https://en.ilmatieteenlaitos.fi/warnings', T('warnings'))}.</p><p>${T('footer', { l: [a('https://api.met.no/', 'MET Norway (Yr)'), a('https://www.ilmatieteenlaitos.fi/avoin-data', I18N.lang === 'fi' ? 'Ilmatieteen laitos' : 'Finnish Meteorological Institute'), a('https://www.syke.fi/', 'Syke')].join(', ') + ' (' + cc + '), ' + a('https://open-meteo.com/', 'Open-Meteo') + ', ' + a('https://www.geonames.org/', 'GeoNames') })}</p>`;
  }
  function marks() {
    const l = [], o = S.d.obs, g = S.d.sea, b = S.d.buoy, k = S.d.lake;
    if (o) [o.wind, o.pres].forEach(s => s && l.push({ kind: 'wx', name: s.name, lat: s.lat, lon: s.lon, text: T('weather') }));
    if (g && g.gauge) l.push({ kind: 'lvl', name: g.gauge.name, lat: g.gauge.lat, lon: g.gauge.lon, text: T('level') });
    if (b && !b.empty) b.forEach(x => l.push({ kind: 'buoy', name: x.name, lat: x.lat, lon: x.lon, text: [x.hs != null && Fmt.num(x.hs, 1) + ' m', x.temp != null && Fmt.num(x.temp, 1) + ' °C'].filter(Boolean).join(', ') }));
    if (k) { k.levels.forEach(x => l.push({ kind: 'lvl', name: x.name, lat: x.lat, lon: x.lon, text: T('level') })); k.ice.forEach(x => l.push({ kind: 'ice', name: x.name, lat: x.lat, lon: x.lon, text: T('ice') + ': ' + x.pts[x.pts.length - 1].v + ' cm (' + Fmt.date(x.pts[x.pts.length - 1].t) + ')' })); }
    MapView.mark(l);
  }

  /* ---------- render ---------- */
  function keepScroll(fn) { const f = document.activeElement, i = f && f.hasAttribute && f.hasAttribute('data-plot') ? [...document.querySelectorAll('[data-plot]')].indexOf(f) : -1, sc = [...document.querySelectorAll('.scroll')].map(e => e.scrollLeft); fn(); document.querySelectorAll('.scroll').forEach((e, k) => { e.scrollLeft = sc[k] || 0; }); if (i >= 0) { const p = document.querySelectorAll('[data-plot]')[i]; if (p) p.focus({ preventScroll: true }); } }
  /* Keep the chosen day visible in the day row. */
  function showDay() { const b = document.querySelector('.days [aria-pressed=true]'), p = b && b.parentNode; if (!p) return; const l = b.offsetLeft - p.offsetLeft; if (l < p.scrollLeft + 8) p.scrollLeft = l - 40; else if (l + b.offsetWidth > p.scrollLeft + p.clientWidth - 8) p.scrollLeft = l + b.offsetWidth - p.clientWidth + 40; }
  /* The same hour on another day, or the nearest hour that day has. */
  function toDay(d) { const v = view(), h = Fmt.hour(S.cur); let best = null, gap = 99; for (let t = v.t0; t <= v.t1; t += H) if (Fmt.iso(t) === d) { const g = Math.abs(Fmt.hour(t) - h); if (g < gap) { gap = g; best = t; } } if (best != null) setCur(best); }
  function renderTime() { keepScroll(() => { renderCharts(); if ((S.mode || autoMode()) === 'sea' || !$('water').innerHTML) renderWater(); }); renderSky(); }
  function render() { if (!S.naming || !$('nameform')) renderSpot(); renderFavs(); renderCtl(); renderStation(); keepScroll(() => { renderCompare(); renderCharts(); renderWater(); }); showHour(); renderSky(); marks(); }
  function texts() {
    document.documentElement.lang = I18N.lang; document.title = T('title');
    document.querySelectorAll('[data-t]').forEach(e => { e.textContent = T(e.dataset.t); });
    document.querySelectorAll('[data-ph]').forEach(e => { e.placeholder = T(e.dataset.ph); e.setAttribute('aria-label', T(e.dataset.ph)); });
    $('lang').setAttribute('aria-label', T('langAria')); document.querySelectorAll('[data-aria]').forEach(e => { e.setAttribute('aria-label', T(e.dataset.aria)); e.title = T(e.dataset.aria); });
    renderFoot();
  }

  /* ---------- events ---------- */
  function setCur(t) { const v = view(); t = Math.min(v.t1, Math.max(v.t0, Math.round(t / H) * H)); if (t === S.cur) return; S.cur = t; if (!setCur.q) { setCur.q = true; requestAnimationFrame(() => { setCur.q = false; renderTime(); showTip(); }); } }
  /* The box beside the pointer: which forecast says what at this moment. */
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; tip.setAttribute('aria-hidden', 'true'); document.body.append(tip);
  let hand = null, drag = false, tipTimer = 0; // hand: the chart being read and where the pointer is
  const plots = () => [...document.querySelectorAll('[data-plot]')];
  function tipRows(k) {
    const row = (id, name, val) => `<li><i class="sw k-${id}"></i><span>${name}</span><b>${val}</b></li>`, deg = v => `${arrow(v)} ${Math.round(v)}° <small>${Fmt.dir(v)}</small>`, u = x => ` <small>${x}</small>`;
    if (k === 'level') { const g = S.d.sea, o = at(g.obs, S.cur, .6), f = at(g.fc, S.cur, .6); return [o && row('obs', T('measured'), Fmt.signed(o.v) + u('cm')), f && row('fmi', T('model'), Fmt.signed(f.v) + u('cm'))]; }
    if (k === 'wave') { const r = S.d.wave.rows.find(x => x.t === S.cur); return r && r.hs != null ? [row('fmi', T('model'), Fmt.num(r.hs, 1) + u('m')), r.period ? `<li class="more">${T('period', { v: Fmt.num(r.period) })}</li>` : '', r.dir != null ? `<li class="more">${T('fromDir', { v: Fmt.dir(r.dir) })}</li>` : ''] : []; }
    const unit = { wind: 'm/s', gust: 'm/s', pres: 'hPa', temp: '°C', rain: 'mm/h' }[k], list = visible().map(m => [m.id, nm(m)]); if (k !== 'rain') list.push(['obs', T('measured')]);
    return list.map(([id, name]) => { const v = value(id, k, S.cur); return v == null ? '' : row(id, name, k === 'dir' ? deg(v) : Fmt.num(v, 1) + u(unit)); });
  }
  function showTip() {
    const p = hand && plots()[hand.i], k = p && p.dataset.plot; if (!p || !p.querySelector('svg')) { tip.hidden = true; return; }
    const li = tipRows(k).filter(Boolean).join(''); tip.innerHTML = `<p>${Fmt.long(S.cur)}</p>${li ? `<ul>${li}</ul>` : ''}`; tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight, W = document.documentElement.clientWidth, top = document.querySelector('.top').offsetHeight + 6;
    let x = hand.touch ? hand.x - w / 2 : hand.x + 18, y = hand.touch ? hand.y - h - 34 : hand.y - h - 12;
    if (!hand.touch && x + w > W - 8) x = hand.x - w - 18; if (y < top) { y = hand.touch ? top : hand.y + 22; if (hand.touch && y + h > hand.y - 20) x = hand.x > W / 2 ? hand.x - w - 34 : hand.x + 34; } // never under the finger
    tip.style.transform = `translate(${Math.round(Math.max(8, Math.min(W - w - 8, x)))}px,${Math.round(y)}px)`;
  }
  function hideTip() { clearTimeout(tipTimer); hand = null; tip.hidden = true; }
  function point(e, i) {
    const p = plots()[i]; if (!p) return hideTip(); clearTimeout(tipTimer); hand = { i, x: e.clientX, y: e.clientY, sy: scrollY, touch: e.pointerType !== 'mouse' };
    const r = p.getBoundingClientRect(), v = view(), w = (p.querySelector('svg') || p).clientWidth || r.width; setCur(v.t0 + (e.clientX - r.left - Charts.L) / (w - Charts.L - Charts.R) * (v.t1 - v.t0)); if (!setCur.q) showTip();
  }
  // Listeners sit on the column, because the charts themselves are redrawn while dragging.
  const D = document.querySelector('.data');
  D.addEventListener('pointerdown', e => { const p = e.target.closest('[data-plot]'); if (!p) return hideTip(); drag = true; if (e.pointerType !== 'mouse') try { D.setPointerCapture(e.pointerId); } catch (x) { } point(e, plots().indexOf(p)); });
  D.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') { if (drag && hand) point(e, hand.i); return; } const p = e.target.closest('[data-plot]'); if (p) point(e, plots().indexOf(p)); else hideTip(); });
  D.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hideTip(); });
  addEventListener('pointerup', e => { drag = false; if (e.pointerType !== 'mouse' && hand) { clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 1800); } }); // time to read it after lifting the finger
  addEventListener('pointercancel', () => { drag = false; hideTip(); });
  // Redrawing the charts can nudge the scroll position by itself, so only a real scroll closes the box.
  addEventListener('scroll', () => { if (hand && !drag && Math.abs(scrollY - hand.sy) > 6) hideTip(); }, { passive: true });
  D.addEventListener('keydown', e => { if (e.target.hasAttribute('data-plot') && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); setCur(S.cur + (e.key === 'ArrowLeft' ? -H : H)); } });
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.fav) { const f = S.favs[d.fav]; go(f.lat, f.lon, f.name); }
    else if (d.del) { S.favs.splice(d.del, 1); store.set('favs', S.favs); renderFavs(); renderSpot(); }
    else if (d.src) { S.hidden[d.src] = !S.hidden[d.src]; renderCtl(); renderTime(); const n = document.querySelector(`[data-src="${d.src}"]`); n && n.focus(); }
    else if (d.range) { S.range = +d.range; store.set('range', S.range); const v = view(); if (S.cur < v.t0 || S.cur > v.t1) S.cur = Src.hourFloor(Date.now()); renderCtl(); keepScroll(renderCompare); showDay(); showHour(); renderTime(); const n = document.querySelector(`[data-range="${d.range}"]`); n && n.focus(); }
    else if (d.day) { S.day = d.day; S.open.clear(); keepScroll(renderCompare); showDay(); showHour(); toDay(d.day); const n = document.querySelector(`[data-day="${d.day}"]`); n && n.focus({ preventScroll: true }); }
    else if (d.hour && phone.matches) {
      const t = +d.hour, was = S.open.has(t); S.open.clear(); if (!was) S.open.add(t); keepScroll(renderCompare); const n = document.querySelector(`[data-hour="${t}"]`); n && n.focus({ preventScroll: true });
      const m = document.querySelector('.more-h.below'); if (m) { const hid = m.getBoundingClientRect().top + 230 - innerHeight; if (hid > 0) scrollBy({ top: hid, behavior: 'smooth' }); } setCur(t); // bring the start of the details into view
    }
    else if (d.hour) { const t = +d.hour, li = b.parentNode; if (!S.open.delete(t)) S.open.add(t); li.insertAdjacentHTML('afterend', hourRow(t)); const n = li.nextSibling; li.remove(); n.firstChild.focus({ preventScroll: true }); setCur(t); }
    else if (d.mode) { S.mode = d.mode; renderWater(); const n = document.querySelector(`[data-mode="${d.mode}"]`); n && n.focus(); }
    else if (d.act === 'fav') { S.naming = true; renderSpot(); $('nm').focus(); $('nm').select(); }
    else if (d.act === 'cancel') { S.naming = false; renderSpot(); }
    else if (d.act === 'retry') load();
  });
  D.addEventListener('submit', e => { if (e.target.id !== 'nameform') return; e.preventDefault(); const n = $('nm').value.trim() || title(); S.name = n; S.naming = false; S.favs.push({ name: n, lat: S.lat, lon: S.lon }); store.set('favs', S.favs); store.set('last', { lat: S.lat, lon: S.lon, name: n }); renderSpot(); renderFavs(); });

  document.addEventListener('change', async e => { // another station: only measurements change
    if (e.target.id !== 'stn') return; const me = token, id = e.target.value; S.stn = id;
    try { const v = await Src.observed(S.lat, S.lon, id); if (me === token && S.stn === id) { S.d.obs = v; render(); $('stn') && $('stn').focus(); } } catch (x) { if (me === token) { S.err.obs = true; S.d.obs = null; render(); } }
  });

  let hits = [], sTimer, sTok = 0; const list = $('hits');
  const closeHits = () => { list.hidden = true; sTok++; };
  async function doSearch() {
    const q = $('q').value.trim(), me = ++sTok; if (q.length < 2) return closeHits();
    let html; try { hits = await Src.search(q); html = hits.length ? hits.map((h, i) => `<li><button type="button" data-hit="${i}">${esc(h.name)}<small>${esc(h.area)}</small></button></li>`).join('') : `<li class="msg">${T('searchNone')}</li>`; } catch (e) { hits = []; html = `<li class="msg">${T('searchErr')}</li>`; }
    if (me !== sTok) return; list.innerHTML = html; list.hidden = false;
  }
  const choose = h => { closeHits(); $('q').value = ''; $('q').blur(); go(h.lat, h.lon, h.name, 10); };
  $('q').addEventListener('input', () => { clearTimeout(sTimer); sTimer = setTimeout(doSearch, 300); });
  $('search').addEventListener('submit', async e => { e.preventDefault(); clearTimeout(sTimer); await doSearch(); if (hits[0] && !list.hidden) choose(hits[0]); });
  $('search').addEventListener('keydown', e => { if (e.key === 'Escape') closeHits(); const b = [...list.querySelectorAll('button')], i = b.indexOf(document.activeElement); if (e.key === 'ArrowDown' && b.length) { e.preventDefault(); b[Math.min(i + 1, b.length - 1)].focus(); } if (e.key === 'ArrowUp' && i >= 0) { e.preventDefault(); (b[i - 1] || $('q')).focus(); } });
  list.addEventListener('click', e => { const b = e.target.closest('[data-hit]'); if (b) choose(hits[b.dataset.hit]); });
  document.addEventListener('click', e => { if (!e.target.closest('#search')) closeHits(); });

  $('locate').onclick = () => { const b = $('locate'), bad = () => { b.disabled = false; alert(T('locateErr')); }; if (!navigator.geolocation) return bad(); b.disabled = true; navigator.geolocation.getCurrentPosition(p => { b.disabled = false; go(p.coords.latitude, p.coords.longitude, '', 10); }, bad, { timeout: 15000, maximumAge: 6e5 }); };
  $('lang').onclick = () => { I18N.lang = I18N.lang === 'fi' ? 'en' : 'fi'; store.set('lang', I18N.lang); S.naming = false; texts(); MapView.labels(); render(); };
  $('theme').onclick = () => { const r = document.documentElement, dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; r.dataset.theme = dark ? 'light' : 'dark'; store.set('theme', r.dataset.theme); };
  let lastW = 0; new ResizeObserver(() => { const w = width(); if (w !== lastW) { lastW = w; keepScroll(() => { renderCharts(); renderWater(); }); } }).observe($('charts'));
  // Refresh when the page has been open for a while and is looked at again.
  const stale = () => { if (document.hidden || S.naming || Date.now() - S.loaded < 20 * 6e4) return; const atNow = Math.abs(S.cur - S.loaded) < H; if (atNow) S.cur = Src.hourFloor(Date.now()); if (S.day < Fmt.iso(Date.now())) S.day = ''; const m = S.mode; Src.clear(); load(); S.mode = m; MapView.refresh(); };
  document.addEventListener('visibilitychange', stale); setInterval(stale, 6e4);

  /* ---------- start ---------- */
  I18N.lang = store.get('lang', /^(fi|sv)/.test(navigator.language || 'fi') ? 'fi' : 'en');
  const h = location.hash.slice(1).split(',').map(Number), l = store.get('last', null);
  if (h.length === 2 && h[0] > 53 && h[0] < 72 && h[1] > 4 && h[1] < 33) { S.lat = h[0]; S.lon = h[1]; if (l && l.lat === h[0] && l.lon === h[1]) S.name = l.name; }
  else if (l) Object.assign(S, l);
  MapView.init(S.lat, S.lon, (a, b) => go(a, b)); texts(); load();
})();
