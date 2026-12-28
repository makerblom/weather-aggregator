/* Small SVG charts that share one time axis, so one cursor can cross them all. */
(function () {
  const L = 38, R = 6, H = 36e5;
  const n1 = v => v.toFixed(1);
  function step(span, n) { const r = span / n, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= r); }
  const X = (v, w) => t => L + (t - v.t0) / (v.t1 - v.t0) * (w - L - R);
  function frame(v, w, h, top, bottom, labels) {
    const x = X(v, w); let s = '';
    if (v.now > v.t0) s += `<rect class="past" x="${L}" y="${top}" width="${n1(x(v.now) - L)}" height="${bottom - top}"/>`;
    const px = (w - L - R) / ((v.t1 - v.t0) / H), every = [1, 2, 3, 6, 12].find(k => k * px >= 22) || 0, day = px * 24;
    for (let t = v.t0; t <= v.t1; t += H) {
      const hr = Fmt.hour(t), X0 = x(t);
      if (hr === 0) s += `<line class="day" x1="${n1(X0)}" x2="${n1(X0)}" y1="${top}" y2="${labels ? h - 2 : bottom}"/>`;
      else if (every && hr % every === 0) s += `<line class="hour" x1="${n1(X0)}" x2="${n1(X0)}" y1="${top}" y2="${bottom}"/>`;
      if (!labels) continue;
      if (every && hr % every === 0 && X0 > L + 5 && X0 < w - R - 5) s += `<text class="tick" text-anchor="middle" x="${n1(X0)}" y="${h - 20}">${String(hr).padStart(2, '0')}</text>`;
      if ((hr === 0 || t === v.t0) && day > 24) { let e = t + H; while (Fmt.hour(e) !== 0) e += H; const room = x(Math.min(e, v.t1)) - X0; if (room > (day > 74 ? 62 : 20)) s += `<text class="tick dayn" x="${n1(X0 + 5)}" y="${h - 4}">${day > 74 ? Fmt.day(t) : Fmt.wday(t)}</text>`; }
    }
    return s;
  }
const cursor = (v, w, top, bottom) => { const x = n1(X(v, w)(v.cur)); return `<line class="cur" x1="${x}" x2="${x}" y1="${top}" y2="${bottom}"/>`; };
  /* Day and clock time of the cursor, over the hour labels. */
  const flag = (v, w, h) => { const t = Fmt.wday(v.cur) + ' ' + Fmt.time(v.cur), W = 66, x = Math.min(w - R - W, Math.max(L, X(v, w)(v.cur) - W / 2)); return `<rect class="curp" x="${n1(x)}" y="${h - 34}" width="${W}" height="19" rx="9.5"/><text class="curt" text-anchor="middle" x="${n1(x + W / 2)}" y="${h - 20.5}">${t}</text>`; };

  function line(series, v, w, o) {
    const h = (o.h || 132) + 17, top = 8, bot = h - 37, x = X(v, w), vis = series.map(s => Object.assign({}, s, { pts: s.pts.filter(p => p.v != null && p.t >= v.t0 && p.t <= v.t1) }));
    const all = vis.flatMap(s => s.pts.map(p => p.v)); if (!all.length) return '';
    let lo = Math.min(...all), hi = Math.max(...all); if (o.zero) lo = 0;
    const need = o.span || 1; if (hi - lo < need) { if (o.zero) hi = need; else { const m = (hi + lo) / 2; lo = m - need / 2; hi = m + need / 2; } }
    const st = step(hi - lo, 4); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
    const y = q => bot - (q - lo) / (hi - lo) * (bot - top), dec = st % 1 ? 1 : 0;
    let s = frame(v, w, h, top, bot, true);
    for (let q = lo; q <= hi + st / 9; q += st) s += `<line class="grid" x1="${L}" x2="${w - R}" y1="${n1(y(q))}" y2="${n1(y(q))}"/><text class="tick" text-anchor="end" x="${L - 6}" y="${n1(y(q) + 4)}">${Fmt.num(q, dec)}</text>`;
    s += cursor(v, w, top, bot);
    for (const l of vis) {
      let d = '', prev = null; for (const p of l.pts) { d += (prev == null || p.t - prev > 13 * H ? 'M' : 'L') + n1(x(p.t)) + ' ' + n1(y(p.v)); prev = p.t; }
      s += `<path class="ln s-${l.id}" d="${d}"/>`;
      const c = App.at(l.pts, v.cur); if (c) s += `<circle class="dot s-${l.id}" cx="${n1(x(v.cur))}" cy="${n1(y(c.v))}" r="4"/>`;
    }
    return svg(w, h, s + flag(v, w, h), o.name);
  }
  /* One row of rain bars per source, common scale. */
  function bars(rowsBy, v, w, o) {
    const rh = 34, h = rowsBy.length * rh + 41, x = X(v, w); let s = frame(v, w, h, 4, h - 37, true);
    rowsBy.forEach((r, i) => {
      const base = 4 + (i + 1) * rh - 4;
      s += `<line class="grid" x1="${L}" x2="${w - R}" y1="${base}" y2="${base}"/><text class="tick" text-anchor="end" x="${L - 6}" y="${base - 6}">${r.short}</text>`;
      for (const p of r.rows) { if (!(p.rain > 0.04) || p.t < v.t0 || p.t >= v.t1) continue; const a = x(p.t), b = x(Math.min(p.t + p.h * H, v.t1)), bh = Math.max(1.5, Math.min(1, p.rain / o.max) * (rh - 9)); s += `<rect class="bar s-${r.id}" x="${n1(a)}" y="${n1(base - bh)}" width="${n1(Math.max(1, b - a - (b - a > 4 ? 1 : 0)))}" height="${n1(bh)}"/>`; }
    });
    return svg(w, h, s + cursor(v, w, 4, h - 37) + flag(v, w, h), o.name);
  }
  /* One row of wind arrows per source. */
  function arrows(rowsBy, v, w, o) {
    const rh = 24, h = rowsBy.length * rh + 4, x = X(v, w), px = (w - L - R) / ((v.t1 - v.t0) / H), gap = [1, 2, 3, 6, 12].find(k => k * px >= 17) || 24;
    let s = frame(v, w, h, 0, h, false) + cursor(v, w, 0, h);
    rowsBy.forEach((r, i) => {
      const cy = i * rh + rh / 2 + 2; s += `<text class="tick" text-anchor="end" x="${L - 6}" y="${cy + 4}">${r.short}</text>`;
      let lastX = -99;
      for (const p of r.rows) { if (p.dir == null || p.t < v.t0 || p.t > v.t1 || (p.t / H) % gap) continue; const cx = x(p.t); if (cx - lastX < 15 || cx > w - R - 4 || cx < L + 6) continue; lastX = cx; s += `<path class="arr s-${r.id}" transform="translate(${n1(cx)} ${cy}) rotate(${Math.round(p.dir + 180)})" d="M0 8V-7M-4-2L0-7L4-2"/>`; }
    });
    return svg(w, h, s, o.name);
  }
  function spark(pts, w, h) {
    if (pts.length < 2) return ''; const v = pts.map(p => p.v), lo = Math.min(...v), hi = Math.max(...v), sp = Math.max(hi - lo, 4), m = (hi + lo) / 2, a = pts[0].t, b = pts[pts.length - 1].t || 1;
    const P = pts.map(p => [3 + (p.t - a) / (b - a || 1) * (w - 8), h / 2 - (p.v - m) / sp * (h - 8)]), e = P[P.length - 1];
    return `<svg class="spark" width="${w}" height="${h}" aria-hidden="true"><path class="ln s-obs" d="M${P.map(q => n1(q[0]) + ' ' + n1(q[1])).join('L')}"/><circle class="dot s-obs" cx="${n1(e[0])}" cy="${n1(e[1])}" r="2.5"/></svg>`;
  }
  const svg = (w, h, s, name) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${name || ''}">${s}</svg>`;

  /* Weather icon and moon, drawn from the unified symbol. */
  function icon(s, night) {
    if (!s) return '';
    const sun = '<circle class="i-sun" cx="{x}" cy="{y}" r="{r}"/>', cloud = '<path class="i-cloud" d="M9 24a6 6 0 0 1 .6-12A8 8 0 0 1 25 13.500a5.300 5.300 0 0 1 0 10.500z"/>';
    let g = ''; const S = (x, y, r) => night ? `<path class="i-moon" transform="translate(${x} ${y}) scale(${r / 8})" d="M2.500 -8.500A8.500 8.500 0 1 0 8.500 3.500 7 7 0 0 1 2.500 -8.500z"/>` : sun.replace('{x}', x).replace('{y}', y).replace('{r}', r);
    if (s.sky === 'clear') g = S(16, 16, 8); else if (s.sky === 'fog') g = '<path class="i-line" d="M5 12h22M8 17h18M5 22h20"/>'; else g = (s.sky === 'partly' ? S(21, 10, 6) : '') + cloud;
    if (s.wet) for (let i = 0; i < s.lvl; i++) { const x = 17 + (i - (s.lvl - 1) / 2) * 6; g += s.wet === 'snow' || (s.wet === 'sleet' && i % 2) ? `<circle class="i-snow" cx="${x}" cy="28.500" r="1.700"/>` : `<path class="i-rain" d="M${x + 1} 26l-2 5"/>`; }
    if (s.thunder) g += '<path class="i-bolt" d="M17 15l-4 6h4l-2 6 6-8h-4l2-4z"/>';
    return `<svg class="wx" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">${g}</svg>`;
  }
  function moon(deg) {
    const p = (deg % 360) / 360, k = Math.cos(2 * Math.PI * p), wax = p < .5, r = 15;
    return `<svg class="moon" width="36" height="36" viewBox="-18 -18 36 36" aria-hidden="true"><circle class="m-dark" r="${r}"/><path class="m-lit" d="M0 ${-r}A${r} ${r} 0 0 ${wax ? 1 : 0} 0 ${r}A${n1(Math.abs(k) * r)} ${r} 0 0 ${(k > 0) === wax ? 0 : 1} 0 ${-r}z"/></svg>`;
  }
  function compass(deg) {
    let t = ''; for (let a = 0; a < 360; a += 15) t += `<line class="${a % 90 ? 'cm' : 'cM'}" x1="0" x2="0" y1="-46" y2="${a % 90 ? -42 : -39}" transform="rotate(${a})"/>`;
    const L4 = I18N.lang === 'fi' ? ['P', 'I', 'E', 'L'] : ['N', 'E', 'S', 'W'];
    const hidden = i => deg != null && Math.min((deg - i * 90 + 720) % 180, 180 - (deg - i * 90 + 720) % 180) < 28; // the needle would cover it
    t += [[0, -27], [31, 4], [0, 35], [-31, 4]].map((p, i) => hidden(i) ? '' : `<text class="cl" x="${p[0]}" y="${p[1]}" text-anchor="middle">${L4[i]}</text>`).join('');
    if (deg != null) t += `<g transform="rotate(${Math.round(deg + 180)})"><path class="ca" d="M0 34V-26"/><path class="ch-tip" d="M0 -38L7 -22L0 -26L-7 -22z"/><circle class="ct" cy="37" r="3.5"/></g>`;
    return `<svg class="compass" viewBox="-50 -50 100 100" aria-hidden="true">${t}</svg>`;
  }
  window.Charts = { line, compass, bars, arrows, spark, icon, moon, L, R };
})();
