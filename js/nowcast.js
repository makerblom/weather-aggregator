/* Rain forecast for the next hour. Compares the latest radar images, works out how the rain areas are moving
   and carries the newest image forward along that motion. It cannot see rain that forms or dies out on the way. */
(function () {
  const half = (g, w, h) => { const W = w >> 1, H = h >> 1, o = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 2 * y * w + 2 * x; o[y * W + x] = (g[i] + g[i + 1] + g[i + w] + g[i + w + 1] + 2) >> 2; } return o; };
  /* How alike two square windows are, -1 to 1. (ax, ay) and (bx, by) are their top left corners. */
  function alike(a, b, w, h, ax, ay, bx, by, n, st) {
    if (ax < 0 || ay < 0 || bx < 0 || by < 0 || ax + n > w || ay + n > h || bx + n > w || by + n > h) return -1;
    let s = 0, t = 0, ss = 0, tt = 0, st2 = 0, c = 0;
    for (let y = 0; y < n; y += st) for (let i = (ay + y) * w + ax, j = (by + y) * w + bx, e = i + n; i < e; i += st, j += st) { const p = a[i], q = b[j]; s += p; t += q; ss += p * p; tt += q * q; st2 += p * q; c++; }
    const va = ss - s * s / c, vb = tt - t * t / c; return va < 40 * c || vb < 40 * c ? -1 : (st2 - s * t / c) / Math.sqrt(va * vb);
  }
  const G = 8, N1 = 20, R1 = 9, pause = () => new Promise(r => setTimeout(r, 0));
  /* a, b: older and newer grid (2 km cells, one byte each). Returns motion in cells per image pair on a 32 km grid. */
  async function match(a, b, w, h) {
    const a2 = half(a, w, h), b2 = half(b, w, h), W = w >> 1, H = h >> 1, nx = Math.floor(W / G), ny = Math.floor(H / G), out = []; let clock = performance.now();
    for (let j = 0; j < ny; j++) {
      if (performance.now() - clock > 20) { await pause(); clock = performance.now(); }
      for (let i = 0; i < nx; i++) {
        const bx = i * G + G / 2 - N1 / 2, by = j * G + G / 2 - N1 / 2; if (bx < 0 || by < 0 || bx + N1 > W || by + N1 > H) continue;
        let wet = 0; for (let y = 0; y < N1; y += 2) for (let x = 0; x < N1; x += 2) wet += b2[(by + y) * W + bx + x] > 0; if (wet < 8) continue;
        let best = -1, dx = 0, dy = 0; for (let v = -R1; v <= R1; v++) for (let u = -R1; u <= R1; u++) { const c = alike(a2, b2, W, H, bx - u, by - v, bx, by, N1, 2); if (c > best) { best = c; dx = u; dy = v; } }
        if (best < .35) continue;
        const n = N1 * 2, X = bx * 2, Y = by * 2, at = (u, v) => alike(a, b, w, h, X - u, Y - v, X, Y, n, 2); let f = -1, fx = 0, fy = 0;
        for (let v = 2 * dy - 2; v <= 2 * dy + 2; v++) for (let u = 2 * dx - 2; u <= 2 * dx + 2; u++) { const c = at(u, v); if (c > f) { f = c; fx = u; fy = v; } }
        if (f < .35) continue;
        const peak = (l, r) => { const d = l + r - 2 * f; return l < -.9 || r < -.9 || d > -1e-4 ? 0 : Math.max(-.5, Math.min(.5, (l - r) / (2 * d))); };
        out.push({ i, j, u: fx + peak(at(fx - 1, fy), at(fx + 1, fy)), v: fy + peak(at(fx, fy - 1), at(fx, fy + 1)), c: f });
      }
    }
    return { nx, ny, out };
  }
  const median = l => { l = l.slice().sort((x, y) => x - y); return l[l.length >> 1]; };
  /* Drop vectors that disagree with their surroundings, then fill and smooth the field. */
  function smooth(nx, ny, vec) {
    const U = new Float32Array(nx * ny), V = new Float32Array(nx * ny); if (vec.length < 3) return { U, V, n: 0 };
    const mu = median(vec.map(q => q.u)), mv = median(vec.map(q => q.v));
    const good = vec.filter(q => { const near = vec.filter(p => Math.abs(p.i - q.i) <= 3 && Math.abs(p.j - q.j) <= 3), u = near.length > 5 ? median(near.map(p => p.u)) : mu, v = near.length > 5 ? median(near.map(p => p.v)) : mv; return Math.hypot(q.u - u, q.v - v) < 3; });
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let s = .02, u = mu * s, v = mv * s; for (const q of good) { const d = (q.i - i) ** 2 + (q.j - j) ** 2; if (d > 60) continue; const k = q.c * q.c * Math.exp(-d / 9); s += k; u += k * q.u; v += k * q.v; } U[j * nx + i] = u / s; V[j * nx + i] = v / s; }
    return { U, V, n: good.length };
  }
  /* grids: three images, oldest first, dt minutes apart, each {d, w, h, x0, y0, res}. */
  async function motion(grids, dt) {
    const all = []; let nx, ny; for (let k = 1; k < grids.length; k++) { const m = await match(grids[k - 1].d, grids[k].d, grids[k].w, grids[k].h); nx = m.nx; ny = m.ny; all.push(...m.out); }
    const g = grids[grids.length - 1], f = smooth(nx, ny, all), cell = G * 2 * g.res, k = g.res / dt;
    /* metres per minute east and north at a TM35FIN point */
    const at = (e, n) => { const x = Math.max(0, Math.min(nx - 1.001, (e - g.x0) / cell - .5)), y = Math.max(0, Math.min(ny - 1.001, (g.y0 - n) / cell - .5)), i = x | 0, j = y | 0, a = x - i, b = y - j, p = j * nx + i, m = F => (F[p] * (1 - a) + F[p + 1] * a) * (1 - b) + (F[p + nx] * (1 - a) + F[p + nx + 1] * a) * b; return [m(f.U) * k, -m(f.V) * k]; };
    return { at, n: f.n };
  }
  /* Where the rain that reaches (e, n) in t minutes is now. */
  function origin(m, e, n, t) { const s = Math.ceil(t / 15), h = t / s; for (let i = 0; i < s; i++) { const a = m.at(e, n), b = m.at(e - a[0] * h / 2, n - a[1] * h / 2); e -= b[0] * h; n -= b[1] * h; } return [e, n]; }
  window.Nowcast = { motion, origin };
})();
