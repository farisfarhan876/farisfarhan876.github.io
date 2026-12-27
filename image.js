// Borehole image: dip maths and a synthetic image with known (planted) planes.
// Vertical hole. Depth in metres, positive down. Azimuth in degrees clockwise from north.
const DipImage = (() => {
  const RAD = Math.PI / 180, HOLE = 8.5 * .0254, R = HOLE / 2, TOP = 1530, BASE = 1536.5, COLS = 360, ROWS = 1625;

  // A plane dipping towards `dir` is deepest on that side of the hole, so the low point of the wave is the dip direction.
  const waveDepth = (p, az, r = R) => p.depth + r * Math.tan(p.dip * RAD) * Math.cos((az - p.dir) * RAD);
  const dipFromHalf = (half, r = R) => Math.atan(half / r) / RAD;            // half = centre to low point, metres
  const height = (dip, r = R) => 2 * r * Math.tan(dip * RAD);                  // full height of the wave
  const pole = p => [Math.sin(p.dip * RAD) * Math.sin(p.dir * RAD), Math.sin(p.dip * RAD) * Math.cos(p.dir * RAD), Math.cos(p.dip * RAD)];
  // Angle between two planes. Better than comparing directions, which mean little when a plane is nearly flat.
  const apart = (a, b) => { const u = pole(a), v = pole(b); return Math.acos(Math.min(1, Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) / RAD; };
  const compass = az => ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(az / 22.5) % 16];

  // Planted geology: shale over cross-bedded sandstone over shale
  const beds = [
    { depth: TOP,    dip: 12, dir: 140, rock: 'shale' },
    { depth: 1531.2, dip: 12, dir: 140, rock: 'sandstone', inner: { dip: 25, dir: 75 } },
    { depth: 1532.95, dip: 12, dir: 140, rock: 'shale' },
    { depth: 1535.31, dip: 12, dir: 140, rock: 'sandstone' },
  ];
  const fractures = [
    { depth: 1530.62, dip: 55, dir: 300, type: 'healed' },
    { depth: 1531.88, dip: 64, dir: 210, type: 'open' },
    { depth: 1532.52, dip: 70, dir: 35,  type: 'open' },
    { depth: 1533.45, dip: 48, dir: 190, type: 'open' },
  ];
  // A normal fault: the rock above it slid down the dip, so the rock below sits higher. Listed depths are for the rock above.
  const fault = { depth: 1532.97, dip: 62, dir: 110, type: 'fault', drop: .12, clay: .03 }; // clay: thickness of the crushed, clay-rich zone, metres
  // How much higher a layer sits below the fault. Sliding sideways across a dipping layer changes this a little.
  const lift = (b, f = fault) => f.drop - f.drop / Math.tan(f.dip * RAD) * Math.tan(b.dip * RAD) * Math.cos((b.dir - f.dir) * RAD);
  // Depth of a bed boundary around the hole, NaN where the fault has cut it out
  const boundary = (b, az) => { const d = waveDepth(b, az), f = waveDepth(fault, az), e = d - lift(b); return d <= f ? d : e >= f ? e : NaN; };
  const planes = [...fractures, fault];
  // Made by drilling, in pairs on opposite sides of the hole. In a vertical hole, induced fractures open along the
  // strongest horizontal stress and breakouts crumble at 90 degrees to it. Both here agree on 050/230.
  const marks = [{ type: 'breakout', top: 1534.1, base: 1534.95, dir: 140 }, { type: 'induced', top: 1535.4, base: 1536.2, dir: 50 }];
  const axial = (a, b) => ((b - a) % 180 + 270) % 180 - 90; // signed turn from a to b when opposite directions count as the same
  const zone = (z, az = 0) => { let k = 0; for (let i = 1; i < beds.length; i++) if (z >= waveDepth(beds[i], az) - (z > waveDepth(fault, az) ? lift(beds[i]) : 0)) k = i; return beds[k]; };
  const layering = z => { const b = zone(z, 50); return { depth: z, ...(b.inner || { dip: b.dip, dir: b.dir }) }; };

  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const sm = t => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  const n1 = (y, s) => { const i = Math.floor(y); return mix(hash(i, s), hash(i + 1, s), sm(y - i)); };
  const n2 = (x, y, p) => { const i = Math.floor(x), j = Math.floor(y), u = sm(x - i), v = sm(y - j), a = i % p, b = (i + 1) % p; return mix(mix(hash(a, j), hash(b, j), u), mix(hash(a, j + 1), hash(b, j + 1), u), v); };

  // Resistivity-style image, 0 dark (conductive) to 1 bright (resistive). NaN where there is no pad on the wall.
  function make(o = {}) {
    const { cols: C = COLS, rows: N = ROWS, top: T = TOP, base: B = BASE, r = R, beds: Bd = beds, fractures: Fr = o.beds ? [] : planes, marks: Mk = o.beds ? [] : marks, mud } = o, oil = mud === 'oil', Ft = Fr.find(f => f.type === 'fault');
    const v = new Float32Array(C * N), dz = (B - T) / N, w1 = 360 / C, cols = p => Float64Array.from({ length: C }, (_, x) => waveDepth(p, (x + .5) * w1, r));
    const inner = Bd.map(b => ({ depth: 0, ...(b.inner || { dip: b.dip, dir: b.dir }) })), top = Bd.map(cols), lay = inner.map(cols), cut = Fr.map(cols);
    const slip = Ft && cols(Ft), upTop = Bd.map(b => Ft ? lift(b, Ft) : 0), upLay = inner.map(b => Ft ? lift(b, Ft) : 0);
    for (let y = 0; y < N; y++) for (let x = 0; x < C; x++) {
      const z = T + (y + .5) * dz, i = y * C + x;
      if ((x * w1 + 8) % 45 < 7) { v[i] = NaN; continue; }
      const below = Ft && z > slip[x]; let k = 0; for (let j = 1; j < Bd.length; j++) if (z >= top[j][x] - (below ? upTop[j] : 0)) k = j;
      const sand = Bd[k].rock === 'sandstone';
      const flat = z + (below ? upLay[k] : 0) - lay[k][x] - 1500; // depth with the dip taken out
      let q = sand ? .56 + .26 * (n1(flat * 19, 1) - .5) + .16 * (n1(flat * 60, 2) - .5) : .27 + .34 * (n1(flat * 34, 3) - .5) + .2 * (n1(flat * 95, 4) - .5);
      q += .1 * (n2(x / C * 40, y / 7, 40) - .5) + .07 * (hash(x, y) - .5);
      for (let j = 0; j < Fr.length; j++) {
        const f = Fr[j], gap = Math.abs(z - cut[j][x]) * Math.cos(f.dip * RAD); if (gap > (f.type === 'fault' ? .02 : .015)) continue;
        if (f.clay && gap < f.clay / 2) q = Math.min(q, .13 + .1 * n2(x / C * 30, z * 60, 30));
        const w = (f.type === 'fault' ? .0055 : .0035) + .002 * n2(x / C * 24, f.depth * 9, 24), s = Math.exp(-((gap / w) ** 2));
        q = looks(f.type, mud) === 'healed' ? q + (.97 - q) * s : q * (1 - .95 * s);
      }
      for (const m of Mk) {
        if (z < m.top || z > m.base) continue;
        const turn = Math.abs(axial(m.dir + (m.type === 'induced' ? 4 * (n1(z * 5, 11) - .5) : 0), (x + .5) * w1)), end = Math.min(1, (z - m.top) / .06, (m.base - z) / .06);
        if (m.type === 'breakout') { const half = (13 + 9 * n1(z * 9, 12 + ((x + .5) * w1 > 230 ? 1 : 0)) + 5 * n1(z * 40, 14) + 14 * (n2(x / C * 60, z * 70, 60) - .5)) * sm(Math.max(0, end)); q = mix(q, (oil ? .9 : .04) + .05 * n2(x / C * 14, z * 12, 14), sm(Math.max(0, Math.min(1, (half - turn) / 4 + .5)))); }
        else if (turn < 8) { const s = .93 * Math.exp(-((turn / 1.7) ** 2)) * Math.max(0, end) * sm(Math.min(1, n1(z * 7, 15) * 4)); q = oil ? q + (.99 - q) * s : q * (1 - s); }
      }
      v[i] = Math.max(0, Math.min(.999, q));
    }
    return v;
  }
  // Gamma ray worked out from the rock: averaged around the hole, then over about 30 cm of depth, as the tool does.
  const GAPI = { shale: 112, sandstone: 44, clay: 220 };
  function gammaTable(f = fault) {
    const dz = .01, n = Math.round((BASE - TOP + 1) / dz), raw = new Float64Array(n), out = new Float64Array(n), W = 24, sd = 8;
    for (let i = 0; i < n; i++) { const z = TOP - .5 + i * dz; let sum = 0; for (let az = 0; az < 360; az += 5) {
      const zf = f ? waveDepth(f, az) : Infinity; let k = 0; for (let j = 1; j < beds.length; j++) if (z >= waveDepth(beds[j], az) - (z > zf ? lift(beds[j], f) : 0)) k = j;
      sum += f && Math.abs(z - zf) * Math.cos(f.dip * RAD) < f.clay / 2 ? GAPI.clay : GAPI[beds[k].rock]; } raw[i] = sum / 72; }
    for (let i = 0; i < n; i++) { let a = 0, b = 0; for (let k = -W; k <= W; k++) { const w = Math.exp(-(k * k) / (2 * sd * sd)); a += w * raw[Math.max(0, Math.min(n - 1, i + k))]; b += w; } out[i] = a / b; }
    return z => { const q = Math.max(0, Math.min(n - 1.001, (z - TOP + .5) / dz)), i = Math.floor(q); return mix(out[i], out[i + 1], q - i); };
  }
  let table; const gamma = z => (table ??= gammaTable())(z) + 14 * (n1(z * 16, 7) - .5);

  // Oil-based mud does not conduct, so an open fracture full of it looks resistive, the same as a healed one.
  const looks = (type, mud) => mud === 'oil' && type === 'open' ? 'healed' : type;

  // Compares a pick with what was planted there
  function check(p, mud) {
    if (p.type === 'bed') { // next to a boundary, the boundary itself is also a right answer
      const all = [layering(p.depth), ...beds.slice(1).filter(b => (b.depth < fault.depth + .1 && Math.abs(b.depth - p.depth) < .02) || (b.depth > fault.depth - .1 && Math.abs(b.depth - lift(b) - p.depth) < .02))];
      const truth = all.reduce((a, b) => apart(p, b) < apart(p, a) ? b : a); return { truth, off: apart(p, truth) };
    }
    if (p.type === 'breakout' || p.type === 'induced') {
      const miss = m => m.top > p.depth + p.len / 2 ? m.top - p.depth - p.len / 2 : m.base < p.depth - p.len / 2 ? m.base - p.depth + p.len / 2 : 0;
      const m = marks.reduce((a, b) => Math.abs(miss(b)) < Math.abs(miss(a)) ? b : a);
      return miss(m) ? { far: miss(m) } : { truth: m, turn: axial(p.dir, m.dir), type: m.type };
    }
    const near = planes.reduce((a, b) => Math.abs(b.depth - p.depth) < Math.abs(a.depth - p.depth) ? b : a);
    return Math.abs(near.depth - p.depth) > .06 ? { far: near.depth - p.depth } : { truth: near, off: apart(p, near), type: looks(near.type, mud) };
  }
  // ---- Wells that are not vertical ----
  // A wave on the picture gives a plane's angle to the hole, not to the ground. Angles around the hole run clockwise from
  // its top side, looking the way it was drilled. well: inc = degrees from vertical, az = compass direction.
  const axes = w => { const i = w.inc * RAD, a = w.az * RAD, s = Math.sin(a), c = Math.cos(a); return { h: [Math.sin(i) * s, Math.sin(i) * c, -Math.cos(i)], u: [Math.cos(i) * s, Math.cos(i) * c, Math.sin(i)], r: [c, -s, 0] }; };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], turn360 = a => (a / RAD + 360) % 360;
  function toHole(p, well) { const n = pole(p), { h, u, r } = axes(well), k = dot(n, h), a = -dot(n, u) / k, b = -dot(n, r) / k; return { depth: p.depth, dip: Math.atan(Math.hypot(a, b)) / RAD, dir: turn360(Math.atan2(b, a)) }; }
  function toTrue(p, well) {
    const { h, u, r } = axes(well), t = Math.tan(p.dip * RAD), a = -t * Math.cos(p.dir * RAD), b = -t * Math.sin(p.dir * RAD), n = [0, 1, 2].map(i => h[i] + a * u[i] + b * r[i]), s = (n[2] < 0 ? -1 : 1) / Math.hypot(...n);
    return { depth: p.depth, dip: Math.acos(Math.min(1, s * n[2])) / RAD, dir: turn360(Math.atan2(s * n[0], s * n[1])) };
  }
  // ---- Second demo: a horizontal well along a coal seam, with cleats. All made up. ----
  const coal = (() => {
    const well = { inc: 90, az: 145 }, TOP = 1210, BASE = 1216.5, r = 6 * .0254 / 2, seam = { depth: TOP, dip: 3, dir: 200 }, sn = pole(seam), ax = axes(well), ROOF = .211;
    // Height within the seam. The beds dip gently away, so the level well slowly climbs through them and meets the roof near the end.
    const kh = dot(sn, ax.h), ku = r * dot(sn, ax.u), kr = r * dot(sn, ax.r), level = (z, az) => (z - TOP) * kh + ku * Math.cos(az * RAD) + kr * Math.sin(az * RAD), roofAt = az => TOP + (ROOF - ku * Math.cos(az * RAD) - kr * Math.sin(az * RAD)) / kh;
    // Face cleats strike about 020/200 and run right across the hole. Butt cleats are at about 90 degrees to them, shorter and broken.
    const set = (list, kind) => list.map(([at, dip, dir, shut]) => ({ depth: TOP + at, dip, dir, type: 'cleat', kind, shut: !!shut }));
    const planes = [...set([[.35, 84, 112], [.92, 87, 288], [1.45, 82, 108], [1.98, 86, 113, 1], [2.7, 88, 291], [3.25, 83, 106], [4.05, 85, 110], [4.75, 87, 286], [5.6, 84, 109]], 'face'), ...set([[.63, 83, 22], [1.72, 86, 198], [2.35, 81, 17], [3.65, 87, 203], [5.2, 84, 20]], 'butt'),
      { depth: TOP + 1.2, dip: 52, dir: 318, type: 'open' }].map(p => ({ ...p, wave: toHole(p, well) })).sort((a, b) => a.depth - b.depth);
    function make({ mud, cols: C = COLS, rows: N = ROWS } = {}) {
      const v = new Float32Array(C * N), dz = (BASE - TOP) / N, w1 = 360 / C, cut = planes.map(p => Float64Array.from({ length: C }, (_, x) => waveDepth(p.wave, (x + .5) * w1, r)));
      for (let y = 0; y < N; y++) for (let x = 0; x < C; x++) {
        const z = TOP + (y + .5) * dz, i = y * C + x, az = (x + .5) * w1; if ((x * w1 + 8) % 45 < 7) { v[i] = NaN; continue; }
        const e = level(z, az) + 5, shale = e - 5 > ROOF;
        let q = shale ? .2 + .2 * (n1(e * 160, 23) - .5) : .62 + .3 * (n1(e * 70, 21) - .5) + .16 * (n1(e * 230, 22) - .5);
        q += .1 * (n2(x / C * 40, y / 7, 40) - .5) + .07 * (hash(x, y) - .5); if (!shale && Math.abs(e - 5 - ROOF) < .004) q = .1;
        if (!shale) planes.forEach((p, j) => { // cleats belong to the coal and stop at the roof
          const gap = Math.abs(z - cut[j][x]) * Math.cos(p.wave.dip * RAD); if (gap > .012) return;
          let s = Math.exp(-((gap / (.0024 + .0016 * n2(x / C * 24, p.depth * 9, 24))) ** 2));
          if (p.kind === 'butt') { const turn = Math.abs(((az - p.wave.dir + 540) % 360) - 180); s *= sm(Math.max(0, Math.min(1, (125 - turn) / 12))) * sm(Math.min(1, 3 * n2(x / C * 14, p.depth * 5, 14))); }
          q = p.shut || looks('open', mud) === 'healed' ? q + (.98 - q) * s : q * (1 - .94 * s);
        });
        v[i] = Math.max(0, Math.min(.999, q));
      }
      return v;
    }
    const share = z => { let n = 0; for (let k = -12; k <= 12; k++) for (let a = 0; a < 360; a += 10) n += level(z + k * .012, a) > ROOF; return n / 900; };
    const gamma = z => 24 + 92 * share(z) + 10 * (n1(z * 16, 27) - .5);
    // Compares a pick, given as its wave, with the nearest planted plane
    function check(p) { const near = planes.reduce((a, b) => Math.abs(b.depth - p.depth) < Math.abs(a.depth - p.depth) ? b : a), t = toTrue(p, well); return Math.abs(near.depth - p.depth) > .06 ? { far: near.depth - p.depth } : { truth: near, mine: t, off: apart(t, near) }; }
    return { well, TOP, BASE, r, planes, seam, roofAt, make, gamma, check };
  })();
  // ---- Reading an image saved as CSV: depth, then the readings around the hole ----
  const NULLS = new Set([-999.25, -999, -9999, -9999.25, -99999, -32768]);
  function parseCSV(text) {
    const head = [], rows = [], depth = []; let sep = null, n = 0, pos = 0, odd = 0;
    while (pos < text.length) {
      let end = text.indexOf('\n', pos); if (end < 0) end = text.length;
      const line = text.slice(pos, end).replace(/^\uFEFF/, '').replace(/\r$/, ''); pos = end + 1;
      if (!line.trim() || line[0] === '#') continue;
      sep ??= line.includes(';') ? ';' : line.includes('\t') ? '\t' : line.includes(',') ? ',' : /\s+/;
      const cells = (sep instanceof RegExp ? line.trim() : line).split(sep).map(c => c.trim().replace(/^"|"$/g, ''));
      const num = c => c === '' ? NaN : Number(sep === ';' ? c.replace(',', '.') : c), d = num(cells[0]);
      if (!Number.isFinite(d)) { if (!rows.length) head.push(cells); else odd++; if (head.length > 200) break; continue; }
      if (!n) {
        n = cells.length - 1;
        // A blank last cell is either a stray separator or a gap between pads. The heading row tells which; without one, images nearly always have an even count.
        const top = head.findLast(c => c.length > 16);
        if (cells[n] === '' && (top ? top.length - (top[top.length - 1] === '' ? 1 : 0) === n : n % 2)) n--;
        if (n < 16) throw new Error(`Only ${n} reading${n === 1 ? '' : 's'} per depth ${n === 1 ? 'was' : 'were'} found. An image needs at least 16 around the hole, one row per depth.`); }
      if (cells.length - 1 !== n) { if (cells.length - 1 < n / 2) { odd++; continue; } }
      const r = new Float32Array(n); for (let i = 0; i < n; i++) { const q = num(cells[i + 1] ?? ''); r[i] = NULLS.has(q) ? NaN : q; }
      depth.push(d); rows.push(r);
    }
    if (rows.length < 10) throw new Error('No image was found. The file needs one row per depth: the depth first, then the readings around the hole.');
    const order = depth.map((_, i) => i); let sorted = true; for (let i = 1; i < depth.length; i++) if (depth[i] < depth[i - 1]) { sorted = false; break; }
    if (!sorted) order.sort((a, b) => depth[a] - depth[b]);
    const v = new Float32Array(n * rows.length); order.forEach((o, i) => v.set(rows[o], i * n));
    const D = Float64Array.from(order, i => depth[i]), gaps = Array.from(D.subarray(1), (d, i) => d - D[i]).filter(g => g > 0).sort((a, b) => a - b);
    if (!gaps.length) throw new Error('Every row has the same depth, so the image has no height.');
    // Column headings that are evenly spaced directions tell us where the first column points
    const h = head.map(c => c.slice(1).map(x => parseFloat(x))).find(c => c.length === n && c.every((x, i) => Number.isFinite(x) && x >= 0 && x <= 360 && (!i || Math.abs(x - c[i - 1] - 360 / n) < .02 * 360 / n + .51 * (360 % n ? .1 : 0))));
    return { cols: n, depth: D, v: even(v), step: gaps[gaps.length >> 1], start: h ? h[0] : 0, known: !!h, feet: head.some(c => /(^|[^a-z])(ft|feet|f)([^a-z]|$)/i.test(c[0])), odd };
  }
  // Spreads the shades evenly over the readings, so any tool's units give a clear picture
  function even(v) {
    const pick = [], skip = Math.max(1, Math.floor(v.length / 200000)); for (let i = 0; i < v.length; i += skip) if (Number.isFinite(v[i])) pick.push(v[i]);
    pick.sort((a, b) => a - b); if (!pick.length || pick[0] === pick[pick.length - 1]) throw new Error('All the readings are the same or missing, so there is nothing to draw.');
    const q = Array.from({ length: 65 }, (_, i) => pick[Math.round(i / 64 * (pick.length - 1))]);
    return v.map(x => { if (!Number.isFinite(x)) return NaN; let lo = 0, hi = 64; while (hi - lo > 1) { const m = (lo + hi) >> 1; q[m] <= x ? lo = m : hi = m; } const f = q[hi] > q[lo] ? (x - q[lo]) / (q[hi] - q[lo]) : 0; return Math.max(0, Math.min(.999, (lo + Math.max(0, Math.min(1, f))) / 64)); });
  }
  return { coal, toHole, toTrue, marks, axial, gammaTable, fault, planes, lift, boundary, parseCSV, RAD, HOLE, R, TOP, BASE, COLS, ROWS, waveDepth, dipFromHalf, height, apart, compass, beds, fractures, layering, make, looks, gamma, check };
})();
if (typeof module !== 'undefined') module.exports = DipImage;
