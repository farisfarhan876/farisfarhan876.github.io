// Made-up ground sections: drill boreholes and see how good the picture between them is. No ECRL or client data.
(function (root) {
  'use strict';
  const { sin, exp, max, min, tanh, abs, round } = Math, hump = (x, c, w) => exp(-(((x - c) / w) ** 2) / 2);
  // Each site: length and heights in metres, the ground surface, and the bottom of each layer as a height. The last layer has no bottom.
  const SITES = {
    tunnel: {
      len: 800, lo: 10, hi: 170, start: [90, 330, 700], follow: true, crown: 50, invert: 40,
      ground: x => 60 + 95 * exp(-(((x - 400) / 210) ** 2)) + 3 * sin(x / 45),
      layers: [['Residual soil', 'soil'], ['Highly weathered granite', 'weak'], ['Moderately weathered granite', 'mid'], ['Fresh granite', 'granite']],
      bottoms: x => { const g = SITES.tunnel.ground(x), f = hump(x, 520, 17), a = 7 + 2 * sin(x / 80) + 14 * f, b = a + 9 + 3 * sin(x / 55 + 1) + 66 * f, c = b + 8 + 2 * sin(x / 40) + 6 * f; return [g - a, g - b, g - c]; },
    },
    bridge: {
      len: 240, lo: -56, stop: 8, hi: 16, start: [14, 226], piers: [30, 85, 158, 210], water: 2,
      ground: x => 6 - 5.5 * (tanh((x - 88) / 7) - tanh((x - 142) / 7)) + 0.4 * sin(x / 9),
      layers: [['Soft clay', 'clay'], ['Sand', 'sand'], ['Stiff residual soil', 'weak'], ['Hard weathered sandstone and shale', 'hard']],
      bottoms: x => { const f = hump(x, 160, 15); return [-9 + 1.6 * sin(x / 28) - 3 * f, -15 + 1.5 * sin(x / 24 + 1) - 13 * f, -21 + 2.4 * sin(x / 38) - 15 * f]; },
    },
    embankment: {
      len: 300, lo: -30, stop: 3, hi: 16, start: [50, 265], crest: 9,
      ground: x => 3 + 0.3 * sin(x / 20),
      layers: [['Soft clay', 'clay'], ['Stiff clay', 'stiff'], ['Very dense sand', 'sand']],
      bottoms: x => { const f = hump(x, 172, 24); return [-2 + 0.9 * sin(x / 33) - 11 * f, -14 + 1.5 * sin(x / 47) - 5 * f]; },
    },
  };
  // The picture drawn from boreholes only: straight lines between them, carried on level outside them.
  // Weathering follows the hill, so the tunnel uses depth below ground. The others use height.
  function guess(name, holes) {
    const s = SITES[name], h = [...holes].sort((a, b) => a - b), at = h.map(x => s.bottoms(x).map(v => s.follow ? v - s.ground(x) : v));
    return x => {
      let i = h.findIndex(v => v >= x), v;
      if (i === 0) v = at[0]; else if (i < 0) v = at[h.length - 1];
      else { const t = (x - h[i - 1]) / (h[i] - h[i - 1]); v = at[i].map((b, k) => at[i - 1][k] + t * (b - at[i - 1][k])); }
      const g = s.ground(x); let last = g; return v.map(b => last = min(last, s.follow ? b + g : b));
    };
  }
  // The answer each structure needs from a picture of the ground
  function answer(name, f) {
    const s = SITES[name];
    if (name === 'tunnel') { let n = 0; for (let x = 0.5; x < s.len; x++) if (f(x)[1] < s.crown) n++; return n; }
    if (name === 'bridge') return s.piers.map(x => s.ground(x) - f(x)[2]);
    let best = 0, where = 0; for (let x = 0; x <= s.len; x++) { const t = s.ground(x) - f(x)[0]; if (t > best) { best = t; where = x; } } return [best, where];
  }
  // When to stop drilling. Tunnel: 1.5 tunnel heights below the floor. Others: an SPT every 1.5 m until enough hard results (N above 50) in a row.
  const STEP = 1.5;
  function tests(name, x) {
    const s = SITES[name], out = []; if (!s.stop) return out;
    const g = s.ground(x), top = s.bottoms(x)[s.layers.length - 2];
    for (let i = 1, n = 0; n < s.stop; i++) { const z = g - i * STEP, hard = z < top; if (hard) n++; out.push({ z, hard }); }
    return out;
  }
  // The last SPT is driven 0.45 m
  const holeBase = (name, x) => { const s = SITES[name]; return s.stop ? tests(name, x).pop().z - 0.45 : s.invert - 1.5 * (s.crown - s.invert); };
  const api = { SITES, guess, answer, holeBase, tests };
  if (typeof module !== 'undefined') { module.exports = api; return; }

  const $ = i => document.getElementById(i), cv = $('gcut'), MAX = 8;
  let name = 'tunnel', truth = false, due = 0; const holes = Object.fromEntries(Object.entries(SITES).map(([k, s]) => [k, [...s.start]]));
  const colour = v => { $('probe').style.color = v; return getComputedStyle($('probe')).color; };
  const box = () => { const W = cv.clientWidth, H = cv.clientHeight, s = SITES[name], l = 40, b = 26; return { W, H, l, b, s, X: x => l + x / s.len * (W - l), Y: z => 26 + (s.hi - z) / (s.hi - s.lo) * (H - b - 26) }; };
  // Marks as well as colour, so layers can be told apart without it
  function marks(g, kind, W, H, ink) {
    g.strokeStyle = g.fillStyle = ink; g.globalAlpha = 0.34; g.lineWidth = 1; g.beginPath();
    for (let r = 0, y = 6; y < H; y += 13, r++) for (let x = r % 2 ? 4 : 13; x < W; x += 18) {
      if (kind === 'sand' || kind === 'soil') g.rect(x, y, 1.6, 1.6);
      else if (kind === 'clay' || kind === 'stiff') { g.moveTo(x, y); g.lineTo(x + (kind === 'clay' ? 6 : 10), y); }
      else if (kind === 'hard') { g.moveTo(x - 9, y + 6); g.lineTo(x + 9, y + 6); g.moveTo(x, y - 7); g.lineTo(x, y + 6); }
      else if (kind === 'weak') { g.moveTo(x, y + 3); g.lineTo(x + 5, y - 3); }
      else { g.moveTo(x - 3, y); g.lineTo(x + 3, y); g.moveTo(x, y - 3); g.lineTo(x, y + 3); }
    }
    g.stroke(); g.fill(); g.globalAlpha = 1;
  }
  function draw() {
    due = 0; const { W, H, l, b, s, X, Y } = box(); if (!W) return;
    const d = min(3, devicePixelRatio || 1), g = cv.getContext('2d'), hs = holes[name], ink = colour('var(--ink)'), bg = colour('var(--bg)'), red = colour('var(--err)'), C = Object.fromEntries(s.layers.map(([, k]) => [k, colour(`var(--g-${k})`)]));
    cv.width = W * d; cv.height = H * d; g.scale(d, d); g.fillStyle = bg; g.fillRect(0, 0, W, H); g.font = '14px Archivo,Arial,sans-serif'; g.textBaseline = 'middle';
    const xs = []; for (let p = l; p <= W; p += 2) xs.push((p - l) / (W - l) * s.len); const f = hs.length ? guess(name, hs) : null, show = truth ? s.bottoms : f, base = H - b;
    const area = (a, z) => { g.beginPath(); xs.forEach(x => g.lineTo(X(x), min(base, Y(a(x))))); for (let i = xs.length; i--;) g.lineTo(X(xs[i]), min(base, z ? Y(z(xs[i])) : base)); g.closePath(); };
    if (s.water !== undefined) { area(() => s.water, x => min(s.water, s.ground(x))); g.fillStyle = colour('color-mix(in srgb,var(--blue) 32%,var(--bg))'); g.fill(); }
    if (show) s.layers.forEach(([, k], i) => { area(x => i ? show(x)[i - 1] : s.ground(x), i < s.layers.length - 1 ? x => show(x)[i] : null); g.fillStyle = C[k]; g.fill(); g.save(); g.clip(); marks(g, k, W, H, ink); g.restore(); });
    else { area(s.ground, null); g.fillStyle = colour('color-mix(in srgb,var(--ink) 12%,var(--bg))'); g.fill(); g.fillStyle = ink; g.textAlign = 'center'; g.fillText('Tap to drill a borehole', (W + l) / 2, H * 0.7); g.textAlign = 'left'; }
    // Further from a borehole, the picture is less sure, so it fades
    if (f && !truth) { g.save(); area(s.ground, null); g.clip(); g.fillStyle = bg; for (const x of xs) { g.globalAlpha = 0.72 * min(1, min(...hs.map(h => abs(h - x))) / s.len * 4); g.fillRect(X(x) - 1, 0, 2, base); } g.restore(); }
    if (f && truth) { g.strokeStyle = ink; g.lineWidth = 2; g.setLineDash([7, 5]); for (let i = 0; i < s.layers.length - 1; i++) { g.beginPath(); xs.forEach(x => g.lineTo(X(x), Y(f(x)[i]))); g.stroke(); } g.setLineDash([]); }
    // The structure
    const solid = colour('var(--ink)');
    if (name === 'tunnel') {
      const t = Y(s.crown), h = Y(s.invert) - t; g.fillStyle = bg; g.fillRect(l, t, W - l, h);
      if (show) { g.fillStyle = red; for (const x of xs) if (show(x)[1] < s.crown) g.fillRect(X(x) - 1, t, 2.2, h); }
      g.fillStyle = solid; g.fillRect(l, t - 1.5, W - l, 3); g.fillRect(l, t + h - 1.5, W - l, 3);
    } else if (name === 'bridge') {
      g.fillStyle = solid; g.fillRect(l, Y(12), W - l, 7);
      s.piers.forEach(x => { g.fillStyle = solid; g.fillRect(X(x) - 11, Y(s.ground(x)) - 5, 22, 5); g.fillRect(X(x) - 5, Y(12), 10, Y(s.ground(x)) - Y(12)); if (!f) return; const toe = f(x)[2], miss = truth && toe - s.bottoms(x)[2] > 1; g.fillStyle = miss ? red : solid; for (const o of [-11, 8]) g.fillRect(X(x) + o, Y(s.ground(x)), 3, Y(toe - 1) - Y(s.ground(x))); });
    } else { area(() => s.crest, s.ground); g.fillStyle = colour('var(--g-fill)'); g.fill(); g.strokeStyle = solid; g.lineWidth = 2; g.stroke(); }
    g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); xs.forEach(x => g.lineTo(X(x), Y(s.ground(x)))); g.stroke();
    // Boreholes show the real layers, because they were drilled
    hs.forEach((x, i) => {
      const w = W < 480 ? 9 : 12, px = max(l + w / 2 + 1, min(W - w / 2 - 1, X(x))), top = s.ground(x), end = holeBase(name, x), bt = s.bottoms(x); let z = top;
      s.layers.forEach(([, k], j) => { const e = max(end, j < bt.length ? bt[j] : end); if (e < z) { g.fillStyle = C[k]; g.fillRect(px - w / 2, Y(z), w, Y(e) - Y(z)); z = e; } });
      g.strokeStyle = bg; g.lineWidth = 4; g.strokeRect(px - w / 2 - 1, Y(top), w + 2, Y(end) - Y(top)); g.strokeStyle = ink; g.lineWidth = 1.8; g.strokeRect(px - w / 2, Y(top), w, Y(end) - Y(top));
      g.fillStyle = ink; for (const t of tests(name, x)) if (t.hard) { g.beginPath(); g.arc(px, Y(t.z), 2.4, 0, 7); g.fill(); } else g.fillRect(px - 2.5, Y(t.z) - 0.5, 5, 1);
      const y = name === 'tunnel' ? Y(top) - 15 : 13, label = 'BH' + (i + 1), tw = g.measureText(label).width, tx = max(l, min(W - tw - 2, px - tw / 2)); g.fillStyle = ink; g.textAlign = 'left'; g.fillText(label, tx, y);
    });
    // Position the slider is on
    const p = X(+$('gpos').value); g.fillStyle = colour('var(--blue)'); g.beginPath(); g.moveTo(p, base); g.lineTo(p - 8, H - b + 11); g.lineTo(p + 8, H - b + 11); g.fill();
    g.fillStyle = bg; g.fillRect(0, 0, l - 1, H); g.fillStyle = ink; g.textAlign = 'right'; const st = name === 'tunnel' ? 40 : 10;
    for (let z = Math.ceil(s.lo / st) * st; z <= s.hi - st * 0.3; z += st) if (Y(z) < base - 4) { g.fillText(z, l - 8, Y(z)); g.fillRect(l - 5, Y(z), 4, 1); }
    g.textAlign = 'left'; g.fillText('m', 4, 13); const far = s.len / 4; for (let x = far; x < s.len; x += far) { if (abs(X(x) - p) < 34) continue; g.textAlign = 'center'; g.fillText(x + ' m', X(x), H - 11); }
  }
  const m = v => round(v) + ' m', list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const ASK = {
    tunnel: 'A tunnel through a mountain. Fresh granite can hold itself up well. Soil and highly weathered granite need much more support, and water can come in.',
    bridge: 'One example of a bridge, over a river. Soft clay cannot carry the load, so the piles pass it on to a hard layer below. We need to know how deep that is under every pier.',
    embankment: 'An embankment on flat, low ground. Soft clay squeezes slowly under the weight, so the track can sink. If it is thick, the ground may need treatment first.',
  };
  const RULE = {
    tunnel: 'Example rule: drill to 1.5 times the tunnel size below its floor. This tunnel is 10 m, so that is 15 m.',
    bridge: 'Example rule: do an SPT every 1.5 m and stop after 8 hard results in a row. Dots are hard results, with an SPT value above 50. Short lines are softer ones.',
    embankment: 'Example rule: do an SPT every 1.5 m and stop after 3 hard results in a row. Dots are hard results, with an SPT value above 50. Short lines are softer ones.',
  };
  function tell() {
    const s = SITES[name], hs = holes[name], n = hs.length, real = answer(name, s.bottoms), drilled = hs.reduce((t, x) => t + s.ground(x) - holeBase(name, x), 0);
    $('gask').textContent = ASK[name]; $('grule').textContent = RULE[name]; $('gcount').textContent = `${n} ${n === 1 ? 'borehole' : 'boreholes'}, ${m(drilled)} drilled.` + (n >= MAX ? ' That is the limit here.' : '');
    $('gdrill').disabled = n >= MAX; $('gundo').disabled = !n;
    if (!n) { $('gbig').textContent = 'Not known yet'; $('gsay').textContent = 'Drill a borehole to start.'; return; }
    const a = answer(name, guess(name, hs));
    if (name === 'tunnel') { $('gbig').textContent = `${m(a)} in weak ground`; $('gsay').textContent = truth ? `In truth it is ${m(real)} of the ${s.len} m. ` + (real - a > 15 ? 'The boreholes missed weak ground around 520 m, where a fault let the weathering go deep.' : a - real > 15 ? 'The boreholes make the weak zone look wider than it is. More boreholes close to it would narrow it down.' : 'The boreholes gave a good picture.') : `That is the guess for the ${s.len} m of tunnel, from the boreholes so far. It is shown in red.`; }
    else if (name === 'bridge') {
      $('gbig').textContent = `Piles ${m(min(...a))} to ${m(max(...a))} long`; const bad = a.map((v, i) => [i + 1, real[i] - v]).filter(v => v[1] > 1), long = a.map((v, i) => [i + 1, v - real[i]]).filter(v => v[1] > 2);
      $('gsay').textContent = truth ? (bad.length ? `The piles at ${bad.length === 1 ? 'pier' : 'piers'} ${list(bad.map(v => v[0]))} would stop short of the hard layer, by ${bad.length === 1 ? 'about' : 'up to'} ${max(1, round(max(...bad.map(v => v[1]))))} m. ` : 'Every pile reaches the hard layer. ') + (bad.length && bad.some(v => v[0] === 3) ? 'An old river channel is buried there.' : long.length ? `The piles at ${long.length === 1 ? 'pier' : 'piers'} ${list(long.map(v => v[0]))} are longer than needed.` : '') : `The depth to the hard layer at piers 1 to 4 looks like ${list(a.map(v => round(v)))} m, from the boreholes so far.`;
    } else { $('gbig').textContent = `Up to ${m(a[0])} of soft clay`; $('gsay').textContent = truth ? `In truth it is up to ${m(real[0])}, at about ${round(real[1] / 10) * 10} m along the line. ` + (real[0] - a[0] > 2 ? 'The boreholes missed the deepest part, where the embankment would sink the most.' : 'The boreholes found the deep part.') : 'That is the thickest it looks, from the boreholes so far.'; }
  }
  const later = () => { due = due || requestAnimationFrame(draw); }, go = () => { tell(); later(); };
  function drill(x) { const hs = holes[name]; x = max(0, min(SITES[name].len, round(x))); $('gpos').value = x; pos(); if (hs.length >= MAX || hs.some(h => abs(h - x) < SITES[name].len / 100)) return later(); hs.push(x); go(); }
  const pos = () => { $('gposo').textContent = $('gpos').value + ' m along'; };
  const show = t => { truth = t; $('gtruth').setAttribute('aria-pressed', t); $('gtruth').textContent = t ? 'Hide the true ground' : 'Show the true ground'; };
  function site(k) {
    name = k; show(false); for (const b of $('gsites').children) b.setAttribute('aria-pressed', b.dataset.v === k); const s = SITES[k]; $('gpos').max = s.len; $('gpos').value = round(s.len / 2); pos();
    $('gkey').replaceChildren(...[...s.layers, ...(k === 'embankment' ? [['Embankment', 'fill']] : [])].map(([t, c]) => { const e = document.createElement('span'), i = document.createElement('i'); i.className = 'sw'; i.style.background = `var(--g-${c})`; e.append(i, t); return e; })); go();
  }
  cv.addEventListener('click', e => { const { W, l, s } = box(), r = cv.getBoundingClientRect(); drill((e.clientX - r.left - l) / (W - l) * s.len); });
  $('gsites').addEventListener('click', e => { const b = e.target.closest('button'); if (b) site(b.dataset.v); });
  $('gpos').oninput = () => { pos(); later(); }; $('gdrill').onclick = () => drill(+$('gpos').value); $('gundo').onclick = () => { holes[name].pop(); go(); };
  $('gtruth').onclick = () => { show(!truth); go(); };
  new ResizeObserver(later).observe(cv); new MutationObserver(later).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later); document.fonts?.ready.then(later); site('tunnel');
})(this);
