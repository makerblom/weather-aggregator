/* FMI radar network as raw data (GeoTIFF on AWS, open CORS), drawn here instead of using a ready-made picture.
   Close up: reflectivity on a 250 m grid. Zoomed out: FMI's 1 km rain rate, to keep downloads small.
   Both are kept as one byte per cell, (dBZ + 32) * 2, so colours match between them. Only the tiles in view are fetched. */
(function () {
  const S3 = 'https://fmi-opendata-radar-geotiff.s3.eu-west-1.amazonaws.com/';
  const KIND = { fine: { dir: 'finrad', re: /(\d{12})_finland_cappi_600_dbzh_finrad_qc\.tif$/ }, wide: { dir: 'finradfast', re: /(\d{12})_composite_cappi_600_rate_finradfast_qc\.tif$/ } };
  /* FMI's own relation between reflectivity and rain rate: Z = 223 R^1.53 */
  const toDbz = r => 10 * Math.log10(223 * Math.pow(r, 1.53));
  /* mm/h, red, green, blue, opacity. The light theme needs stronger colours to stand out from a pale map. */
  const COLOURS = {
    dark: [[.06, 170, 218, 255, 0], [.12, 150, 208, 255, .55], [.4, 84, 168, 248, .72], [1, 30, 112, 226, .8], [2.5, 28, 170, 130, .84], [5, 250, 212, 58, .88], [10, 246, 140, 34, .9], [25, 224, 48, 44, .92], [60, 158, 24, 140, .94]],
    light: [[.06, 130, 195, 250, 0], [.12, 118, 187, 249, .82], [.4, 66, 150, 242, .9], [1, 28, 104, 224, .93], [2.5, 0, 156, 108, .95], [5, 252, 194, 0, .96], [10, 246, 116, 0, .96], [25, 214, 24, 34, .97], [60, 146, 0, 126, .97]],
  };
  const theme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const table = S => {
    const o = new Uint32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const d = i / 8 - 32; let k = S.findIndex(s => toDbz(s[0]) > d); if (k === 0) continue;
      const a = S[(k < 0 ? S.length : k) - 1], b = k < 0 ? a : S[k], f = a === b ? 0 : (d - toDbz(a[0])) / (toDbz(b[0]) - toDbz(a[0])), m = j => a[j] + (b[j] - a[j]) * f;
      o[i] = (Math.round(m(4) * 255) << 24 | Math.round(m(3)) << 16 | Math.round(m(2)) << 8 | Math.round(m(1))) >>> 0;
    }
    return o;
  };
  const LUTS = { dark: table(COLOURS.dark), light: table(COLOURS.light) };
  /* Cubic B-spline weights for 64 positions inside a cell: smooth, with no visible squares. */
  const W = new Float32Array(65 * 4);
  for (let i = 0; i <= 64; i++) { const t = i / 64, u = 1 - t; W.set([u * u * u / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (3 * u * u * u - 6 * u * u + 4) / 6, t * t * t / 6], i * 4); }

  async function range(url, a, b) { const r = await fetch(S3 + url, { headers: { Range: `bytes=${a}-${b}` } }); if (!r.ok) throw new Error('radar ' + r.status); const x = await r.arrayBuffer(); return r.status === 206 ? x : x.slice(a, b + 1); }

  /* ---- Which images exist ---- */
  const two = n => String(n).padStart(2, '0'), stamp = t => { const d = new Date(t); return d.getUTCFullYear() + two(d.getUTCMonth() + 1) + two(d.getUTCDate()) + two(d.getUTCHours()) + two(d.getUTCMinutes()); };
  const time = s => Date.UTC(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12));
  let listed = null, listedAt = 0;
  async function list() {
    if (listed && Date.now() - listedAt < 6e4) return listed;
    const from = Date.now() - 3.6 * 36e5, days = [...new Set([from, Date.now()].map(t => stamp(t).slice(0, 8)))], by = new Map();
    await Promise.all(Object.keys(KIND).flatMap(k => days.map(async d => {
      const pre = `${d.slice(0, 4)}/${d.slice(4, 6)}/${d.slice(6)}/${KIND[k].dir}/`, r = await fetch(`${S3}?list-type=2&prefix=${pre}&start-after=${pre}${stamp(from)}`); if (!r.ok) throw new Error('radar ' + r.status);
      for (const e of new DOMParser().parseFromString(await r.text(), 'text/xml').getElementsByTagName('Key')) { const m = e.textContent.match(KIND[k].re); if (!m) continue; const t = time(m[1]); if (!by.has(t)) by.set(t, { t }); by.get(t)[k] = e.textContent; }
    })));
    listed = [...by.values()].filter(f => f.fine && f.wide).sort((a, b) => a.t - b.t); listedAt = Date.now(); if (!listed.length) { listed = null; throw new Error('no radar images'); }
    return listed;
  }
  /* The coarse 2 km grid of the whole country, for working out motion. */
  async function coarse(f) {
    const g = (await open(f.wide))[1], cols = Math.ceil(g.w / g.T), d = new Uint8Array(g.w * g.h), a = Math.min(...g.off), b = Math.max(...g.off.map((o, i) => o + g.len[i])), x = await range(f.wide, a, b - 1);
    g.off.forEach((o, i) => { const t = decode(new Uint8Array(x, o - a, g.len[i]), g), X = i % cols * g.T, Y = (i / cols | 0) * g.T; for (let r = 0; r < g.T && Y + r < g.h; r++) for (let c = 0; c < g.T && X + c < g.w; c++) { const v = t[r * g.T + c]; if (v > 73) d[(Y + r) * g.w + X + c] = v >> 1; } }); // weaker echoes than 5 dBZ only add noise
    return { d, w: g.w, h: g.h, x0: g.x0, y0: g.y0, res: g.res };
  }
  /* Motion from the newest image and those 15 and 30 minutes before it. Worked out once per image. */
  let moved = null;
  async function motion() {
    const l = await list(), end = l[l.length - 1].t; if (moved && moved.t === end) return moved.p;
    const three = [30, 15, 0].map(m => l.find(f => f.t === end - m * 6e4)), use = three[0] ? three : three.slice(1);
    const p = use.every(Boolean) ? Promise.all(use.map(coarse)).then(g => Nowcast.motion(g, 15)) : Promise.reject(new Error('radar gap')); moved = { t: end, p }; p.catch(() => { if (moved && moved.p === p) moved = null; }); return p;
  }
  /* The same view, asking for the rain that will have arrived by then. */
  function ahead(v, m, min) {
    const E = new Float64Array(v.E.length), N = new Float64Array(v.N.length); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < E.length; i++) { const q = Nowcast.origin(m, v.E[i], v.N[i], min); E[i] = q[0]; N[i] = q[1]; x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    return Object.assign({}, v, { E, N, box: [x0, x1, y0, y1] });
  }
  /* The newest image and up to 12 before it, step minutes apart. */
  async function frames(step) { const l = await list(), end = l[l.length - 1].t, by = new Map(l.map(f => [f.t, f])), out = []; for (let i = 12; i >= 0; i--) { const f = by.get(end - i * step * 6e4); if (f) out.push(f); } return out; }

  /* ---- GeoTIFF ---- */
  function parse(buf) {
    const d = new DataView(buf), le = d.getUint16(0) === 0x4949, u2 = o => d.getUint16(o, le), u4 = o => d.getUint32(o, le), out = []; let o = u4(4);
    while (o && o + 2 < buf.byteLength) {
      const n = u2(o), g = {};
      for (let i = 0; i < n; i++) {
        const e = o + 2 + i * 12, tag = u2(e), ty = u2(e + 2), c = u4(e + 4), sz = ty === 3 ? 2 : ty === 4 ? 4 : ty === 12 ? 8 : 0; if (!sz) continue; const p = c * sz > 4 ? u4(e + 8) : e + 8; if (p + c * sz > buf.byteLength) continue;
        g[tag] = Array.from({ length: c }, (_, k) => ty === 3 ? u2(p + 2 * k) : ty === 4 ? u4(p + 4 * k) : d.getFloat64(p + 8 * k, le));
      }
      if (g[324]) { const f = out[0]; out.push({ w: g[256][0], h: g[257][0], bpp: g[258][0] / 8, T: g[322][0], off: g[324], len: g[325], res: g[33550] ? g[33550][0] : f.res * f.w / g[256][0], x0: g[33922] ? g[33922][3] : f.x0, y0: g[33922] ? g[33922][4] : f.y0, tiles: new Map() }); }
      o = u4(o + 2 + n * 12);
    }
    if (!out.length) throw new Error('radar file'); return out;
  }
  function lzw(s, n) {
    const o = new Uint8Array(n), P = new Uint16Array(4097), C = new Uint8Array(4097), N = new Uint16Array(4097), tot = s.length * 8; let nx = 258, w = 9, bp = 0, op = 0, pv = -1, first = 0;
    for (let i = 0; i < 256; i++) { C[i] = i; N[i] = 1; }
    while (bp + w <= tot && op < n) {
      const y = bp >> 3, c = ((s[y] << 16 | (s[y + 1] || 0) << 8 | (s[y + 2] || 0)) >> (24 - (bp & 7) - w)) & ((1 << w) - 1); bp += w;
      if (c === 257) break; if (c === 256) { nx = 258; w = 9; pv = -1; continue; }
      if (pv < 0) { o[op++] = c; first = c; pv = c; continue; }
      let k = c, len = N[c]; if (c >= nx) { k = pv; len = N[pv] + 1; }
      let e = op + len - 1; if (c >= nx) o[e--] = first;
      while (k >= 258) { o[e--] = C[k]; k = P[k]; } o[e] = k; first = k; op += len;
      if (nx < 4096) { P[nx] = pv; C[nx] = first; N[nx] = N[pv] + 1; nx++; if (nx + 1 >= 1 << w && w < 12) w++; } pv = c;
    }
    return o;
  }
  function decode(raw, g) {
    const n = g.T * g.T, b = lzw(raw, n * g.bpp); if (g.bpp === 1) { for (let i = 0; i < n; i++) if (b[i] === 255) b[i] = 0; return b; }
    const v = new Int32Array(b.buffer), o = new Uint8Array(n); for (let i = 0; i < n; i++) if (v[i] > 0) o[i] = Math.max(0, Math.min(254, Math.round((toDbz(v[i] / 1000) + 32) * 2))); return o; // stored as 0.001 mm/h
  }
  const files = new Map();
  function open(url) { let p = files.get(url); if (!p) { p = range(url, 0, 8191).then(parse); p.catch(() => files.delete(url)); files.set(url, p); if (files.size > 60) files.delete(files.keys().next().value); } return p; }

  /* ---- A view: canvas size plus where each pixel falls on the radar grid ---- */
  function view(map, pad) {
    const s = map.getSize(), P = L.CRS.EPSG3857, a = map.containerPointToLatLng([-s.x * pad, s.y * (1 + pad)]), b = map.containerPointToLatLng([s.x * (1 + pad), -s.y * pad]), sw = P.project(a), ne = P.project(b);
    const w = Math.round(s.x * (1 + 2 * pad)), h = Math.round(s.y * (1 + 2 * pad)), Q = 16, nx = Math.ceil(w / Q) + 1, ny = Math.ceil(h / Q) + 1, E = new Float64Array(nx * ny), N = new Float64Array(nx * ny); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const ll = P.unproject(L.point(sw.x + (ne.x - sw.x) * i * Q / w, ne.y - (ne.y - sw.y) * j * Q / h)), q = Src.tm35(ll.lat, ll.lng), k = j * nx + i; E[k] = q.e; N[k] = q.n; if (q.e < x0) x0 = q.e; if (q.e > x1) x1 = q.e; if (q.n < y0) y0 = q.n; if (q.n > y1) y1 = q.n; }
    const mpp = 156543 * Math.cos(map.getCenter().lat * Math.PI / 180) / 2 ** map.getZoom();
    return { bounds: L.latLngBounds(a, b), w, h, Q, nx, E, N, box: [x0, x1, y0, y1], mpp, key: [a, b].join() };
  }
  /* Fetch and decode the tiles a view needs, then return them as one grid. */
  async function load(f, v) {
    const fine = v.mpp < 450, ifd = await open(fine ? f.fine : f.wide), g = ifd[fine ? 0 : Math.min(ifd.length - 1, v.mpp < 1400 ? 0 : v.mpp < 2800 ? 1 : 2)], url = fine ? f.fine : f.wide, cols = Math.ceil(g.w / g.T), rows = Math.ceil(g.h / g.T), cl = (x, m) => Math.max(0, Math.min(m, x));
    const c0 = cl(Math.floor(((v.box[0] - g.x0) / g.res - 2) / g.T), cols - 1), c1 = cl(Math.floor(((v.box[1] - g.x0) / g.res + 3) / g.T), cols - 1), r0 = cl(Math.floor(((g.y0 - v.box[3]) / g.res - 2) / g.T), rows - 1), r1 = cl(Math.floor(((g.y0 - v.box[2]) / g.res + 3) / g.T), rows - 1), jobs = [];
    for (let r = r0; r <= r1; r++) { // neighbours on a row lie next to each other in the file: one request
      let run = []; const flush = () => {
        if (!run.length) return; const ids = run; run = []; const a = Math.min(...ids.map(i => g.off[i])), b = Math.max(...ids.map(i => g.off[i] + g.len[i])), p = range(url, a, b - 1);
        ids.forEach(i => { const t = p.then(x => decode(new Uint8Array(x, g.off[i] - a, g.len[i]), g)); t.catch(() => g.tiles.delete(i)); g.tiles.set(i, t); });
      };
      for (let c = c0; c <= c1; c++) { const i = r * cols + c; if (g.tiles.has(i)) flush(); else run.push(i); } flush();
      for (let c = c0; c <= c1; c++) jobs.push([r, c, g.tiles.get(r * cols + c)]);
    }
    const w = (c1 - c0 + 1) * g.T, h = (r1 - r0 + 1) * g.T, d = new Uint8Array(w * h);
    for (const [r, c, p] of jobs) { const t = await p; for (let y = 0; y < g.T; y++) d.set(t.subarray(y * g.T, (y + 1) * g.T), ((r - r0) * g.T + y) * w + (c - c0) * g.T); }
    return { d, w, h, x0: g.x0 + c0 * g.T * g.res, y0: g.y0 - r0 * g.T * g.res, res: g.res };
  }
  function draw(cv, v, G) {
    cv.width = v.w; cv.height = v.h; const cx = cv.getContext('2d'), im = cx.createImageData(v.w, v.h), out = new Uint32Array(im.data.buffer), { d, w } = G, mx = G.w - 3, my = G.h - 3, Q = v.Q, LUT = LUTS[theme()];
    for (let y = 0; y < v.h; y++) {
      const j = y / Q | 0, fy = y / Q - j;
      for (let i = 0, x = 0; x < v.w; i++) {
        const k = j * v.nx + i, m = k + v.nx, ea = v.E[k] + (v.E[m] - v.E[k]) * fy, eb = v.E[k + 1] + (v.E[m + 1] - v.E[k + 1]) * fy, na = v.N[k] + (v.N[m] - v.N[k]) * fy, nb = v.N[k + 1] + (v.N[m + 1] - v.N[k + 1]) * fy;
        let gx = (ea - G.x0) / G.res - .5, gy = (G.y0 - na) / G.res - .5; const dx = (eb - ea) / G.res / Q, dy = (na - nb) / G.res / Q;
        for (let q = 0; q < Q && x < v.w; q++, x++, gx += dx, gy += dy) {
          const X = Math.floor(gx), Y = Math.floor(gy); if (X < 1 || Y < 1 || X > mx || Y > my) continue;
          const p = (Y - 1) * w + X - 1, a = (gx - X) * 64 + .5 << 2 & ~3, b = (gy - Y) * 64 + .5 << 2 & ~3; let s = 0;
          for (let r = 0, z = p; r < 4; r++, z += w) s += W[b + r] * (d[z] * W[a] + d[z + 1] * W[a + 1] + d[z + 2] * W[a + 2] + d[z + 3] * W[a + 3]);
          if (s > 30) out[y * v.w + x] = LUT[s * 4 | 0];
        }
      }
    }
    cx.putImageData(im, 0, 0);
  }
  const legend = () => { const a = toDbz(.12), z = toDbz(60), pos = r => (toDbz(r) - a) / (z - a) * 100; return { css: 'linear-gradient(90deg,' + COLOURS[theme()].slice(1).map(s => `rgb(${s[1]},${s[2]},${s[3]}) ${pos(s[0]).toFixed(1)}%`).join(',') + ')', ticks: [.3, 1, 2.5, 5, 10, 25].map(r => [r, pos(r)]) }; };
  window.Radar = { motion, ahead, frames, view, load, draw, legend };
})();
