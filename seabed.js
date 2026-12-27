// Made-up seabed for the hazard map example. Nothing here comes from Inas Field or any real survey.
(function (root) {
  'use strict';
  const KM = [2.5, 2], TYPES = ['steep', 'soft', 'gas', 'fault', 'channel'];
  const NAMES = { steep: 'Steep seabed', soft: 'Soft sediment', gas: 'Shallow gas', fault: 'Fault', channel: 'Buried channel' };
  const bump = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2) / 2);
  const FAULTS = [[[1.62, 0.12], [1.78, 0.6], [1.86, 1.12], [2.02, 1.7]], [[2.16, 0.3], [2.24, 0.72], [2.3, 1.2]]];
  const scarp = x => 1.5 + 0.1 * Math.sin(3.1 * x) - 0.12 * x;
  const channelY = x => 0.62 + 0.2 * Math.sin(2.7 * x + 0.5) + 0.1 * x;
  // Water depth in metres. x runs east and y runs north, both in km.
  const depth = (x, y) => 84 + 2.6 * x - 1.2 * y + 15 * (1 + Math.tanh((scarp(x) - y) / 0.05)) / 2 * (0.25 + 0.75 * bump(x, 0, 0.75, 0, 0.5, 1))
    + 13 * bump(x, y, 1.3, 1.06, 0.062, 0.062) + 0.5 * Math.sin(4 * x + y) * Math.cos(3 * y);
  function slope(x, y) { const h = 0.004, a = (depth(x + h, y) - depth(x - h, y)) / (2000 * h), b = (depth(x, y + h) - depth(x, y - h)) / (2000 * h); return Math.atan(Math.hypot(a, b)) * 180 / Math.PI; }
  function away(line, x, y) {
    let best = 9;
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1], [bx, by] = line[i], dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return best;
  }
  // Where a fault crosses the west-east line at y, and how far it drops the layers to the east (m).
  const crossings = y => FAULTS.map((f, k) => {
    for (let i = 1; i < f.length; i++) { const [ax, ay] = f[i - 1], [bx, by] = f[i]; if (y >= ay && y <= by) { const s = f[0][1], e = f[f.length - 1][1]; return { x: ax + (y - ay) / (by - ay) * (bx - ax), drop: [9, -6][k] * Math.sin(Math.PI * (y - s) / (e - s)) }; } }
    return null;
  }).filter(Boolean);
  const wob = (x, y) => 1 + 0.13 * Math.sin(17 * x + 5 * y) * Math.cos(13 * y - 3 * x) + 0.07 * Math.sin(31 * y + 11 * x);
  const step = (v, mid, high) => v >= high ? 2 : v >= mid ? 1 : 0;
  // 0 safe, 1 moderate, 2 dangerous. A fault or channel is either there or not.
  const level = {
    steep: (x, y) => step(slope(x, y), 3.5, 7),
    soft: (x, y) => step(wob(x, y) * (0.95 * bump(x, y, 2.02, 1.02, 0.2, 0.27) + 0.72 * bump(x, y, 0.42, 0.42, 0.24, 0.12)), 0.45, 0.8),
    gas: (x, y) => step(wob(y, x) * (bump(x, y, 1.9, 0.92, 0.12, 0.2) + 0.8 * bump(x, y, 1.02, 0.55, 0.13, 0.09)), 0.35, 0.65),
    fault: (x, y) => FAULTS.some(f => away(f, x, y) < 0.022) ? 2 : 0,
    channel: (x, y) => Math.abs(y - channelY(x)) < 0.055 + 0.012 * Math.sin(5 * x) ? 2 : 0,
  };
  // Simple rule for this page: a spot is as bad as its worst hazard.
  const zone = (x, y, view = 'all') => view !== 'all' ? level[view](x, y) : Math.max(...TYPES.map(t => level[t](x, y)));
  const api = { KM, TYPES, NAMES, depth, slope, level, zone, crossings };
  if (typeof module !== 'undefined') { module.exports = api; return; }

  const $ = i => document.getElementById(i), cv = $('hmap'), WORD = ['Safe', 'Moderate', 'Dangerous'];
  let view = 'all', at = [1.05, 0.58], base = null, key = '', due = 0;
  const colour = v => { $('probe').style.color = `var(${v})`; return getComputedStyle($('probe')).color; };
  function paint(W, H, cols) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), im = g.createImageData(W, H), rgb = cols.map(s => s.match(/[\d.]+/g).map(Number));
    for (let j = 0, p = 0; j < H; j++) for (let i = 0; i < W; i++, p += 4) {
      const z = zone((i + 0.5) / W * KM[0], (1 - (j + 0.5) / H) * KM[1], view), x = (i + 0.5) / W * KM[0], y = (1 - (j + 0.5) / H) * KM[1],
        lit = 1 + Math.max(-0.42, Math.min(0.3, ((depth(x, y + 0.01) - depth(x, y)) - (depth(x + 0.01, y) - depth(x, y))) * 0.32)), // light from the north-west
        k = lit * (z === 2 && (i + j) % 9 < 2 ? 0.72 : 1); // stripes mark danger without colour
      im.data[p] = rgb[z][0] * k; im.data[p + 1] = rgb[z][1] * k; im.data[p + 2] = rgb[z][2] * k; im.data[p + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c;
  }
  function contours(g, W, H) {
    const nx = 125, ny = 100, z = [], X = i => i / nx * W, Y = j => H - j / ny * H;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) z.push(depth(i / nx * KM[0], j / ny * KM[1]));
    for (let lev = 80; lev <= 112; lev += 2) {
      g.beginPath();
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], pts = [];
        for (let k = 0; k < 4; k++) { const a = c[k], b = c[(k + 1) % 4], za = z[a[1] * (nx + 1) + a[0]], zb = z[b[1] * (nx + 1) + b[0]]; if (za < lev !== zb < lev) { const t = (lev - za) / (zb - za); pts.push([X(a[0] + t * (b[0] - a[0])), Y(a[1] + t * (b[1] - a[1]))]); } }
        for (let k = 0; k + 1 < pts.length; k += 2) { g.moveTo(...pts[k]); g.lineTo(...pts[k + 1]); }
      }
      g.lineWidth = lev % 10 ? 0.7 : 1.6; g.stroke();
    }
  }
  function draw() {
    due = 0; const W = cv.clientWidth, H = Math.round(W * KM[1] / KM[0]); if (!W) return;
    const d = Math.min(3, devicePixelRatio || 1), cols = ['--hz0', '--hz1', '--hz2'].map(colour), ink = colour('--ink'), bg = colour('--bg'), now = [W, view, ...cols].join();
    if (now !== key) { base = paint(W, H, cols); key = now; }
    cv.width = W * d; cv.height = H * d; cv.style.height = H + 'px';
    const g = cv.getContext('2d'), X = x => x / KM[0] * W, Y = y => H - y / KM[1] * H; g.scale(d, d); g.drawImage(base, 0, 0, W, H);
    g.strokeStyle = ink; g.globalAlpha = 0.55; contours(g, W, H); g.globalAlpha = 1;
    const tag = (t, x, y, al = 'left') => { g.font = '600 14px Archivo,Arial,sans-serif'; g.textAlign = al; g.textBaseline = 'middle'; const w = g.measureText(t).width + 10, l = al === 'right' ? x - w : x; g.fillStyle = bg; g.fillRect(l, y - 11, w, 22); g.fillStyle = ink; g.textAlign = 'left'; g.fillText(t, l + 5, y + 1); };
    if (view === 'all' || view === 'fault') { g.lineWidth = 2.5; for (const f of FAULTS) { g.beginPath(); f.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p[0]), Y(p[1]))); g.stroke(); } }
    const bar = X(0.5); tag('500 m', 10, H - 30); g.fillStyle = ink; g.fillRect(10, H - 14, bar, 4);
    tag('N', W - 36, 40); g.beginPath(); g.moveTo(W - 25, 8); g.lineTo(W - 17, 26); g.lineTo(W - 33, 26); g.closePath(); g.fill();
    const px = X(at[0]), py = Y(at[1]); g.lineWidth = 6; g.strokeStyle = bg;
    g.save(); g.setLineDash([7, 5]); g.lineWidth = 1.8; g.strokeStyle = ink; g.beginPath(); g.moveTo(0, py); g.lineTo(px - 18, py); g.moveTo(px + 18, py); g.lineTo(W, py); g.stroke(); g.restore();
    for (let k = 0; k < 2; k++) { g.beginPath(); g.arc(px, py, 10, 0, 7); g.moveTo(px - 16, py); g.lineTo(px - 4, py); g.moveTo(px + 4, py); g.lineTo(px + 16, py); g.moveTo(px, py - 16); g.lineTo(px, py - 4); g.moveTo(px, py + 4); g.lineTo(px, py + 16); g.stroke(); g.lineWidth = 2.5; g.strokeStyle = ink; }
  }
  // Side view along the west-east line through the marker.
  const cut = $('hcut');
  function drawCut() {
    const W = cut.clientWidth, H = cut.clientHeight; if (!W) return;
    const d = Math.min(3, devicePixelRatio || 1), g = cut.getContext('2d'), y = at[1], top = 92, z0 = 78, z1 = 158, bg = colour('--bg'), ink = colour('--ink'), red = colour('--hz2'), pale = colour('--hz1');
    cut.width = W * d; cut.height = H * d; g.scale(d, d); g.font = '600 14px Archivo,Arial,sans-serif'; g.textBaseline = 'middle';
    const X = x => x / KM[0] * W, Z = z => top + (z - z0) / (z1 - z0) * (H - top), xs = Array.from({ length: Math.ceil(W / 2) + 1 }, (_, i) => Math.min(KM[0], i * 2 / W * KM[0])), fl = crossings(y);
    const moved = x => fl.reduce((t, f) => t + (x > f.x ? f.drop : 0), 0), trend = x => 92 + 3 * x + 1.6 * Math.sin(2.2 * x + y), lay = (x, n) => Math.max(depth(x, y), trend(x) + 14 * n + (n ? moved(x) : 0));
    const fill = (a, b, c) => { g.beginPath(); xs.forEach(x => g.lineTo(X(x), a(x))); for (let i = xs.length; i--;) g.lineTo(X(xs[i]), b(xs[i])); g.fillStyle = c; g.fill(); };
    const sea = x => depth(x, y), sand = colour('--sand'), shale = colour('--shale');
    fill(() => top - 6, x => Z(sea(x)), 'color-mix(in srgb,' + colour('--blue') + ' 14%,' + bg + ')');
    for (let n = 0; n < 5; n++) fill(x => Z(n ? lay(x, n) : sea(x)), x => n === 4 ? H : Z(lay(x, n + 1)), n % 2 ? shale : sand);
    const tags = [], runs = (t, paintRun) => { let s = null; for (const x of [...xs, null]) { const l = x === null ? 0 : level[t](x, y); if (l && !s) s = { a: x, b: x, l }; else if (l) { s.b = x; s.l = Math.max(s.l, l); } else if (s) { if (X(s.b - s.a) > 3) { paintRun(s); tags.push([t, (s.a + s.b) / 2, s.l]); } s = null; } } };
    const blob = (s, up, dn, c) => { const m = (s.a + s.b) / 2, r = (s.b - s.a) / 2, zz = sea(m); g.beginPath(); g.ellipse(X(m), Z(zz + (up + dn) / 2), X(r), (Z(dn) - Z(up)) / 2, 0, 0, 7); g.fillStyle = c; g.fill(); g.lineWidth = 1.5; g.strokeStyle = ink; g.stroke(); };
    runs('soft', s => { g.save(); g.beginPath(); g.rect(X(s.a), 0, X(s.b - s.a), H); g.clip(); fill(x => Z(sea(x)), x => Z(sea(x) + 7), s.l === 2 ? red : pale); g.restore(); });
    runs('gas', s => blob(s, 20, 27, s.l === 2 ? red : pale));
    runs('channel', s => { const m = (s.a + s.b) / 2, r = (s.b - s.a) / 2, zz = sea(m) + 9; g.beginPath(); g.moveTo(X(s.a), Z(zz)); g.bezierCurveTo(X(m - r * 0.6), Z(zz + 12), X(m + r * 0.6), Z(zz + 12), X(s.b), Z(zz)); g.closePath(); g.fillStyle = red; g.fill(); g.lineWidth = 2; g.strokeStyle = ink; g.stroke(); });
    g.strokeStyle = ink; for (const f of fl) { g.lineWidth = 2.5; g.beginPath(); g.moveTo(X(f.x), Z(sea(f.x) + 2)); g.lineTo(X(f.x), H); g.stroke(); tags.push(['fault', f.x, 2]); }
    g.lineWidth = 2; g.beginPath(); xs.forEach(x => g.lineTo(X(x), Z(sea(x)))); g.stroke();
    runs('steep', s => { g.beginPath(); xs.filter(x => x >= s.a && x <= s.b).forEach(x => g.lineTo(X(x), Z(sea(x)))); g.lineWidth = 6; g.strokeStyle = s.l === 2 ? red : pale; g.stroke(); });
    const short = { steep: 'Steep', soft: 'Soft', gas: 'Gas', fault: 'Fault', channel: 'Channel' }, rows = [];
    g.strokeStyle = ink; g.lineWidth = 1;
    for (const [t, x] of tags.sort((a, b) => a[1] - b[1])) {
      const w = g.measureText(short[t]).width + 10, l = Math.max(0, Math.min(W - w, X(x) - w / 2)); let r = 0; while (rows[r] > l - 3) r++; if (r > 3) continue; rows[r] = l + w;
      const cy = 12 + r * 22; g.globalAlpha = 0.6; g.beginPath(); g.moveTo(X(x), cy + 10); g.lineTo(X(x), Z(sea(x))); g.stroke(); g.globalAlpha = 1; g.fillStyle = bg; g.fillRect(l, cy - 10, w, 21); g.fillStyle = ink; g.fillText(short[t], l + 5, cy + 1);
    }
    g.setLineDash([5, 4]); g.lineWidth = 2; g.beginPath(); g.moveTo(X(at[0]), top - 2); g.lineTo(X(at[0]), H); g.stroke(); g.setLineDash([]);
    g.fillStyle = bg; g.fillRect(0, H - 22, 48, 22); g.fillRect(W - 42, H - 22, 42, 22); g.fillStyle = ink; g.fillText('West', 6, H - 10); g.fillText('East', W - 36, H - 10);
  }
  function tell() {
    const z = zone(...at), bad = TYPES.map(t => [t, level[t](...at)]).filter(a => a[1]);
    $('hzone').textContent = WORD[z];
    $('hwhy').textContent = (bad.length ? bad.map(([t, l]) => NAMES[t] + (t === 'fault' || t === 'channel' ? '' : l === 2 ? ' (high)' : ' (medium)')).map((s, i) => i ? s.toLowerCase() : s).join(', ') : 'None of the five hazards here') + `. Water about ${Math.round(depth(...at))} m deep.`;
  }
  const later = () => { due = due || requestAnimationFrame(() => { draw(); drawCut(); }); };
  const move = (x, y) => { at = [Math.max(0, Math.min(KM[0], x)), Math.max(0, Math.min(KM[1], y))]; tell(); later(); };
  cv.addEventListener('click', e => { const r = cv.getBoundingClientRect(); move((e.clientX - r.left) / r.width * KM[0], (1 - (e.clientY - r.top) / r.height) * KM[1]); });
  cv.addEventListener('keydown', e => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (m) { e.preventDefault(); move(at[0] + m[0] * 0.05, at[1] + m[1] * 0.05); } });
  $('hviews').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; view = b.dataset.v; for (const o of $('hviews').children) o.setAttribute('aria-pressed', o === b); later(); });
  new ResizeObserver(later).observe(cv.parentElement);
  cut.addEventListener('click', e => { const r = cut.getBoundingClientRect(); move((e.clientX - r.left) / r.width * KM[0], at[1]); });
  new MutationObserver(later).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later);
  document.fonts?.ready.then(later); tell(); later();
})(this);
