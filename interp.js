// Draws the two interpretation tools: the open hole quick-look and the cased hole demo. The maths is in petro.js.
{
const $ = id => document.getElementById(id), P = Petro;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const css = v => { $('probe').style.color = `var(${v})`; return getComputedStyle($('probe')).color; };
const font = (g, bold, s = 13) => { g.font = `${bold ? '640 ' : ''}${s}px Archivo,Arial`; };

// ---- Shared plot: a depth axis and columns. Each column has a width, header lines and a draw function ----
function board(cv, cols, D, a, b, unit, cursor) {
  const r = Math.min(devicePixelRatio || 1, 2), W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  cv.width = W * r; cv.height = H * r; const g = cv.getContext('2d'); g.scale(r, r);
  const st = getComputedStyle(cv), ink = st.color, axis = W < 480 ? 42 : 56, sum = cols.reduce((t, c) => t + c.w, 0);
  // Header: the scale goes beside the name if it fits, or on a line of its own under it
  for (const c of cols) {
    const w = c.w / sum * (W - axis); c.rows = [];
    c.head.forEach(([name, col, lo, hi], n) => {
      font(g, true); const nm = g.measureText(name).width > w - 4 && c.short?.[n] || name, nw = g.measureText(nm).width; font(g);
      const need = lo === undefined ? 0 : 2 * Math.max(g.measureText(lo).width, g.measureText(hi).width) + 14, s = need ? [lo, hi] : null;
      if (need && nw + need > w) c.rows.push([nm, col], ['', col, ...s]); else c.rows.push([nm, col, ...(s || [])]);
    });
  }
  const hd = 14 + 19 * Math.max(...cols.map(c => c.rows.length));
  const Y = d => hd + (d - a) / (b - a) * (H - hd);
  g.fillStyle = st.backgroundColor; g.fillRect(0, 0, W, H);
  let i0 = 0, i1 = D.length - 1; while (i0 < i1 && D[i0 + 1] < a) i0++; while (i1 > i0 && D[i1 - 1] > b) i1--;
  let x = axis; g.textBaseline = 'middle';
  const raw = (b - a) / 8, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * p).find(k => k >= raw), ticks = [];
  for (let d = Math.ceil(a / step) * step; d <= b; d += step) ticks.push(d);
  for (const c of cols) {
    const w = c.w / sum * (W - axis), X = f => x + 2 + Math.max(0, Math.min(1, f)) * (w - 4);
    g.save(); g.beginPath(); g.rect(x, hd, w, H - hd); g.clip();
    if (!c.solid) { g.fillStyle = ink; g.globalAlpha = .16; for (const d of ticks) g.fillRect(x, Y(d), w, 1); g.globalAlpha = 1; }
    c.draw({ g, x, w, X, Y, D, i0, i1, a, b, hd, H, ink }); g.restore();
    c.rows.forEach(([name, col, lo, hi], n) => {
      const y = 15 + 19 * n; g.fillStyle = col || ink; font(g, true); g.textAlign = 'center'; g.fillText(name, x + w / 2, y, w - 4);
      if (lo !== undefined) { font(g); const a = g.measureText(lo).width, b = g.measureText(hi).width, k = Math.min(1, (w - 11) / (a + b)); g.textAlign = 'left'; g.fillText(lo, x + 3, y, a * k); g.textAlign = 'right'; g.fillText(hi, x + w - 3, y, b * k); } // a narrow column squeezes its range, never hides it
    });
    g.fillStyle = ink; g.globalAlpha = .35; g.fillRect(x, 0, 1, H); g.globalAlpha = 1; x += w;
  }
  g.fillStyle = ink; font(g); g.textAlign = 'right';
  for (const d of ticks) if (Y(d) > hd + 8 && Y(d) < H - 8) g.fillText(+d.toFixed(2), axis - 6, Y(d));
  g.textAlign = 'center'; g.fillText(unit, axis / 2, hd - 14); g.fillRect(0, hd - 1, W, 1.5);
  if (cursor !== null && cursor >= a && cursor <= b) g.fillRect(0, Y(cursor), W, 1.5);
  cv.head = hd;
}
// A curve; f turns a value into a position from 0 to 1. Large files keep the lowest and highest sample of each group.
function line(c, v, f, col, dash = [], width = 1.3) {
  const { g, X, Y, D, i0, i1, hd, H } = c, every = Math.max(1, Math.floor((i1 - i0) / ((H - hd) * 4))), jump = (D[Math.min(i0 + 1, D.length - 1)] - D[i0]) * 1.6 * every + 1e-6; let last = -1;
  g.beginPath();
  for (let i = i0; i <= i1; i += every) {
    let lo = -1, hi = -1; for (let j = i; j < i + every && j <= i1; j++) { if (isNaN(v[j])) continue; if (lo < 0 || v[j] < v[lo]) lo = j; if (hi < 0 || v[j] > v[hi]) hi = j; }
    if (lo < 0) { last = -1; continue; }
    for (const k of lo === hi ? [lo] : [Math.min(lo, hi), Math.max(lo, hi)]) { last >= 0 && D[k] - D[last] <= Math.max(jump, 1) ? g.lineTo(X(f(v[k])), Y(D[k])) : g.moveTo(X(f(v[k])), Y(D[k])); last = k; }
  }
  g.strokeStyle = col; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.setLineDash([]);
}
// Side-by-side fractions as solid colour, one pixel row at a time, averaging the samples in each row
function stack(c, parts) {
  const { g, x, w, D, i0, i1, a, b, hd, H } = c, per = (b - a) / (H - hd); let i = i0;
  for (let y = hd; y < H; y++) {
    const d0 = a + (y - hd) * per; while (i < i1 && D[i] < d0) i++;
    let j = i, n = 0; const s = parts.map(() => 0);
    do { if (!isNaN(parts[0][0][j])) { n++; parts.forEach((p, k) => { s[k] += p[0][j]; }); } j++; } while (j <= i1 && D[j] < d0 + per);
    if (!n || D[i] < d0 - 1 || D[i] - d0 > 1) continue;
    let px = x + 1; parts.forEach((p, k) => { const ww = s[k] / n * (w - 1); g.fillStyle = p[1]; g.fillRect(px, y, ww + .4, 1.2); px += ww; });
  }
}
const nearest = (D, d) => { let lo = 0, hi = D.length - 1; while (hi - lo > 1) { const m = lo + hi >> 1; D[m] < d ? lo = m : hi = m; } return Math.abs(D[lo] - d) < Math.abs(D[hi] - d) ? lo : hi; };
const slider = (id, on) => { $(id).oninput = on; };
const later = f => { let q = 0; return () => { q ||= requestAnimationFrame(() => { q = 0; f(); }); }; };
const press = (ids, on) => ids.forEach(i => $(i).setAttribute('aria-pressed', i === on));
const pc = x => Math.round(x * 100) + '%';

// ---- Open hole quick-look ----
let q = null, r = null, a = 0, b = 1, cur = null, drag = null, want = '';
const lin = (lo, hi) => v => (v - lo) / (hi - lo), ohm = v => (Math.log10(v) + .7) / 3; // 0.2 to 200 ohmm
const qdraw = later(() => {
  if (!r) return; const c = { sh: css('--shale'), sd: css('--sand'), w: css('--blue'), o: css('--oil'), rho: css('--err'), neu: css('--blue') };
  const top = q.p.shale > 160 ? 300 : 150, n = q.depth.length, m = f => Float64Array.from({ length: n }, (_, i) => f(i));
  board($('qlog'), [
    { w: 1, head: [['Gamma ray', null, 0, top]], short: ['GR'], draw: k => {
      line(k, q.gr, lin(0, top), k.ink); for (const v of [q.p.clean, q.p.shale]) { k.g.fillStyle = k.ink; k.g.globalAlpha = .55; for (let y = k.hd; y < k.H; y += 9) k.g.fillRect(k.X(v / top), y, 1.5, 5); k.g.globalAlpha = 1; } } },
    { w: 1, head: [['Resistivity', null, .2, 200]], short: ['RT'], draw: k => line(k, q.rt, ohm, k.ink) },
    { w: 1, head: [['Density', c.rho, 1.95, 2.95], ...(q.neu ? [['Neutron', c.neu, .45, -.15]] : [])], short: ['RHOB', 'NPHI'], draw: k => { line(k, q.rho, lin(1.95, 2.95), c.rho); if (q.neu) line(k, q.neu, lin(.45, -.15), c.neu, [5, 3]); } },
    { w: 1.5, solid: true, head: [['Rock and fluids', null, 0, 1]], short: ['Rock'], draw: k => stack(k, [[r.vsh, c.sh], [m(i => 1 - r.vsh[i] - r.phi[i]), c.sd], [m(i => r.phi[i] * r.sw[i]), c.w], [m(i => r.phi[i] * (1 - r.sw[i])), c.o]]) },
    { w: 1, head: [['Water sat.', c.w, 1, 0]], short: ['Sw'], draw: k => { line(k, m(i => r.res[i] ? r.sw[i] : NaN), v => 1 - v, c.w); k.g.fillStyle = k.ink; k.g.globalAlpha = .55; for (let y = k.hd; y < k.H; y += 9) k.g.fillRect(k.X(1 - q.p.cutS), y, 1.5, 5); k.g.globalAlpha = 1; } },
    { w: .42, head: [['Pay', null]], draw: k => { k.g.fillStyle = c.o; for (let i = k.i0; i <= k.i1; i++) if (r.pay[i]) k.g.fillRect(k.x + 3, k.Y(q.depth[i]), k.w - 5, Math.max(1, k.Y(q.depth[i] + r.thick[i]) - k.Y(q.depth[i])) + .4); } },
  ], q.depth, a, b, q.unit, cur);
});
const ends = () => [q.depth[0], q.depth[q.depth.length - 1]];
function qview(t, e) { const [lo, hi] = ends(), s = Math.max(Math.min(e - t, hi - lo), Math.min(2, hi - lo)); t = Math.max(lo, Math.min(t, hi - s)); a = t; b = t + s; qdraw(); }
const RW = v => 10 ** (v / 100); // the Rw slider is logarithmic
function qset() {
  const p = q.p, put = (id, v, t) => { $(id).value = v; $(id + 'o').textContent = t; };
  put('qclean', p.clean, p.clean + ' API'); put('qshale', p.shale, p.shale + ' API'); put('qrw', Math.round(100 * Math.log10(p.rw)), +p.rw.toPrecision(2) + ' ohmm');
  put('qcv', p.cutV * 100, pc(p.cutV)); put('qcp', p.cutP * 100, pc(p.cutP)); put('qcs', p.cutS * 100, pc(p.cutS));
  $('qma').value = p.ma; $('qvm').value = p.vsh; $('qsm').value = p.sw;
}
function qrun() {
  r = P.quicklook(q, q.p); const s = r.sum, u = q.unit;
  $('qpay').textContent = s.pay.toFixed(1); $('qpayl').textContent = `${/^f/.test(u) ? 'feet' : 'metres'} of possible pay`; $('qpays').textContent = `${q.name}, ${s.logged.toFixed(0)} ${u} interpreted`;
  const row = (k, v) => { const t = el('tr'); t.append(el('th', '', k), el('td', '', v)); t.firstChild.scope = 'row'; return t; };
  $('qsum').replaceChildren(row('Reservoir rock', `${s.res.toFixed(1)} ${u}, ${s.logged ? pc(s.res / s.logged) : '0%'} of the log`), row('Porosity in the pay', s.pay ? pc(s.phi) : 'none'), row('Water saturation in the pay', s.pay ? pc(s.sw) : 'none'), row('Shale density and resistivity', `${r.p.rhosh.toFixed(2)} g/cc, ${+r.p.rsh.toPrecision(2)} ohmm, read from this well`));
  $('qzones').replaceChildren(...r.zones.map(z => { const t = el('tr'), x = el('button', '', `${z.top.toFixed(1)} to ${z.base.toFixed(1)}`), c = el('td'); x.setAttribute('aria-label', `Show ${x.textContent} on the log`); c.append(x);
    x.onclick = () => { const h = Math.max((z.base - z.top) * .6, 6); qview(z.top - h, z.base + h); if (innerWidth < 941) $('qlog').scrollIntoView({ block: 'start' }); };
    t.append(c, el('td', '', z.pay.toFixed(1)), el('td', '', pc(z.phi)), el('td', '', pc(z.sw))); return t; }));
  $('qztab').hidden = !r.zones.length; $('qnone').hidden = !!r.zones.length; qdraw();
}
function qopen(w) {
  const d = P.inputs(w); d.p = P.suggest(d); q = d; $('qclean').max = $('qshale').max = Math.max(200, Math.ceil(d.p.shale * 1.3 / 10) * 10);
  cur = null; [a, b] = ends(); $('qread').textContent = 'Move over the log, or tap it, to read values.'; qset(); qrun();
}
function qchange() {
  const p = q.p, v = id => +$(id).value;
  let c = v('qclean'), s = v('qshale'); if (s <= c) this === $('qclean') ? c = s - 1 : s = c + 1;
  Object.assign(p, { clean: c, shale: s, ma: v('qma'), vsh: $('qvm').value, sw: $('qsm').value, cutV: v('qcv') / 100, cutP: v('qcp') / 100, cutS: v('qcs') / 100 });
  if (this === $('qrw')) p.rw = RW(v('qrw')); qset(); qrun();
}
for (const id of ['qclean', 'qshale', 'qrw', 'qma', 'qvm', 'qsm', 'qcv', 'qcp', 'qcs']) $(id).oninput = function () { if (q) qchange.call(this); };
$('qreset').onclick = () => { if (q) { q.p = P.suggest(q); qset(); qrun(); } };
const qnames = { 'DEMO-01': 'clean', 'DEMO-02': 'vendor errors' };
const qmark = n => { for (const x of $('qwells').querySelectorAll('button')) x.setAttribute('aria-pressed', x.dataset.n === n); };
function qsample(n) {
  want = n; qmark(n); $('qmsg').textContent = '';
  const go = () => { if (want === n) qopen(WellQC.parseLAS(window.LAS_SAMPLES[n])); };
  if (window.LAS_SAMPLES?.[n]) return go();
  const s = el('script'); s.src = `samples/${n.toLowerCase()}.js`; s.onload = go; s.onerror = () => { $('qmsg').textContent = `The demo well ${n} didn't load. Reload the page to try again.`; }; document.head.append(s);
}
$('qwells').prepend(...Object.keys(qnames).map(n => { const x = el('button', '', `${n}, ${qnames[n]}`); x.dataset.n = n; x.onclick = () => qsample(n); return x; }));
$('qfile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; const mine = want = 'file ' + f.name; $('qmsg').textContent = '';
  try { const w = WellQC.parseLAS(await f.text(), f.name); if (want !== mine) return; qopen(w); qmark(''); } catch (x) { $('qmsg').textContent = `Couldn't interpret ${f.name}. ${x.message}`; }
};
$('qlog').onpointermove = e => {
  if (!r) return; const cv = $('qlog'), y = e.clientY - cv.getBoundingClientRect().top - cv.head, s = (b - a) / (cv.clientHeight - cv.head);
  if (drag) { cur = null; return qview(drag.a - (e.clientY - drag.y) * s, drag.b - (e.clientY - drag.y) * s); }
  if (y < 0) return; const i = nearest(q.depth, a + y * s); cur = q.depth[i];
  $('qread').textContent = `${cur.toFixed(1)} ${q.unit}: ` + (isNaN(r.vsh[i]) ? 'a reading is missing or impossible, so this depth is left out' : `shale ${pc(r.vsh[i])}, porosity ${pc(r.phi[i])}` + (r.res[i] ? `, water saturation ${pc(r.sw[i])}. ${r.pay[i] ? 'Possible pay' : 'Reservoir, but too wet'}` : '. Not reservoir')); qdraw();
};
$('qlog').onpointerdown = e => { if (r && e.pointerType === 'mouse' && e.button === 0) { drag = { y: e.clientY, a, b }; $('qlog').setPointerCapture(e.pointerId); } else $('qlog').onpointermove(e); };
$('qlog').onpointerup = $('qlog').onpointercancel = () => { drag = null; }; $('qlog').onpointerleave = () => { cur = null; qdraw(); };
const qzoom = f => { if (!q) return; const m = (a + b) / 2, s = (b - a) * f / 2; qview(m - s, m + s); }, qmove = f => { if (q) qview(a + (b - a) * f, b + (b - a) * f); };
$('qin').onclick = () => qzoom(.5); $('qout').onclick = () => qzoom(2); $('qup').onclick = () => qmove(-.5); $('qdown').onclick = () => qmove(.5); $('qall').onclick = () => { if (q) qview(...ends()); };
$('qcopy').onclick = async () => {
  if (!r) return; const p = r.p, s = r.sum, t = [`${q.name}: ${s.pay.toFixed(1)} ${q.unit} possible pay, ${s.res.toFixed(1)} ${q.unit} reservoir, ${s.logged.toFixed(1)} ${q.unit} interpreted`,
    `Settings: GR ${p.clean}/${p.shale}, shale volume ${p.vsh}, matrix ${p.ma} g/cc, ${p.sw}, Rw ${+p.rw.toPrecision(2)} ohmm, a ${p.a}, m ${p.m}, n ${p.n}, cut-offs Vsh ${p.cutV} porosity ${p.cutP} Sw ${p.cutS}`, 'top,base,pay,porosity,sw', ...r.zones.map(z => [z.top.toFixed(2), z.base.toFixed(2), z.pay.toFixed(2), z.phi.toFixed(3), z.sw.toFixed(3)].join(','))].join('\n');
  try { await navigator.clipboard.writeText(t); $('qcopy').textContent = 'Copied'; } catch { $('qcopy').textContent = 'Copy was blocked'; } setTimeout(() => { $('qcopy').textContent = 'Copy results'; }, 1800);
};

// ---- Cased hole demo ----
let c = null, method = 'co', well = 'oil', comp = 'single', oh = true, scale = false, view = 'fluids', truth = false, ccur = null;
const cdraw = later(() => {
  if (!c) return; const R = P.rock, k3 = { w: css('--blue'), o: css('--oil'), g: css('--err'), sh: css('--shale'), y: css('--gasx'), p: css('--phie'), pt: css('--phiet'), gy: css('--phit') }, n = R.depth.length, small = $('clog').clientWidth < 480;
  const fl = f => [[f.sw, k3.w], [f.so, k3.o], [f.sg, k3.g]].map(([v, col]) => [Float64Array.from({ length: n }, (_, i) => P.isSand(i) ? v[i] : NaN), col]);
  const fluid = (name, short, f, extra) => ({ w: 1.25, solid: true, head: [[name, null, 0, 1]], short: [short], draw: k => { k.g.fillStyle = k3.sh; k.g.fillRect(k.x, k.hd, k.w, k.H); stack(k, fl(f)); extra?.(k); } });
  const mark = (k, z, t, col) => { k.g.fillStyle = k.ink; for (let x = k.x; x < k.x + k.w; x += 10) k.g.fillRect(x, k.Y(z) - 1, 6, 2); };
  const wellT = { w: .55, solid: true, head: [['Well', null]], draw: k => { // tubing, casing, cement and perforations
    const m = k.x + k.w / 2, h = Math.min(k.w * .2, 13), two = comp === 'double', steel = (o, s) => { k.g.fillStyle = k.ink; k.g.fillRect(m - o - s, k.hd, s, k.H); k.g.fillRect(m + o, k.hd, s, k.H); }, out = two ? h + 5 : h;
    k.g.fillStyle = k3.sh; k.g.globalAlpha = .45; k.g.fillRect(m - out - 7, k.hd, 2 * out + 14, k.H); k.g.globalAlpha = 1;
    steel(h, 2.5); if (two) steel(h + 5, 2.5); if (comp !== 'single') steel(Math.max(2, h * .4), 1.5);
    for (let z = P.PERF[0]; z <= P.PERF[1]; z += .8) for (const s of [-1, 1]) { k.g.beginPath(); k.g.moveTo(m + s * h, k.Y(z) - 3); k.g.lineTo(m + s * (out + 11), k.Y(z)); k.g.lineTo(m + s * h, k.Y(z) + 3); k.g.fillStyle = k3.g; k.g.fill(); } } };
  const first = k => { if (well === 'oil') mark(k, P.GOC0); mark(k, P.OWC0); };
  // Shade between two positions, where the test is true
  const shade = (k, f0, f1, col, when) => { k.g.fillStyle = col; const h = k.Y(k.D[1]) - k.Y(k.D[0]) + .7; for (let i = k.i0; i <= k.i1; i++) if (when(i)) { const p = k.X(f0(i)), q = k.X(f1(i)); k.g.fillRect(Math.min(p, q), k.Y(k.D[i]) - h / 2, Math.abs(p - q), h); } };
  const L = c.logs, top = 150, phiX = v => 1 - v / .5, nv = v => .14 + v * 3, cnt = v => v * 1.2, sigX = v => 1 - v / 45, rhoX = lin(1.85, 2.85), nX = v => (.45 - v) / .6, cut = P.GASCUT;
  const grT = { w: 1.2, head: [['GR open hole', null, 0, top], ['GR N-Vision', k3.g, 0, top], ['GR C/O', k3.o, 0, top], ['GR sigma', k3.w, 0, top]], short: ['GR OH', 'GR NV', 'GR C/O', 'GR sig'], draw: k => { line(k, c.gr.nv, lin(0, top), k3.g, [], 1); line(k, c.gr.co, lin(0, top), k3.o, [], 1); line(k, c.gr.sigma, lin(0, top), k3.w, [], 1); line(k, R.gr, lin(0, top), k.ink, [], 1.6); } };
  const openT = [
    { w: 1, head: [['Density', k3.g, 1.85, 2.85], ['Neutron', k3.w, .45, -.15]], short: ['RHOB', 'NPHI'], draw: k => { shade(k, i => rhoX(c.rho[i]), i => nX(c.nphi[i]), k3.y, i => rhoX(c.rho[i]) < nX(c.nphi[i])); line(k, c.rho, rhoX, k3.g); line(k, c.nphi, nX, k3.w, [5, 3]); } },
    { w: .8, head: [['Resistivity', null, .2, 200]], short: ['RES'], draw: k => { line(k, c.res, ohm, k.ink); first(k); } },
    { w: .8, head: [['PHIE', k3.pt, .5, 0], ['PHIT', null, .5, 0]], draw: k => { shade(k, i => phiX(R.phit[i]), i => phiX(R.phi[i]), k3.gy, () => true); shade(k, i => phiX(R.phi[i]), () => 1, k3.p, () => true); line(k, R.phit, phiX, k.ink, [], 1); } },
    { w: .7, head: [['Shale volume', null, 0, 1]], short: ['VSH'], draw: k => { shade(k, () => 0, i => R.vsh[i], k3.sh, () => true); line(k, R.vsh, v => v, k.ink, [], 1); } }];
  const caseT = [
    { w: .9, head: [['C/O near', null, 1.1, 1.3], ['C/O far', k3.o, 1, 1.3]], draw: k => { const on = method === 'co' ? 1.6 : 1; line(k, L.coFar, v => .1 + v * 3.4, k3.o, [], on); line(k, L.coNear, v => .1 + v * 3.4, k.ink, [], on); } },
    { w: .9, head: [['NV burst', null, 90, 0], ['NV capture', k3.w, 50, 10]], short: ['Burst', 'Capt.'], draw: k => { shade(k, () => nv(0), i => nv(L.burst[i]), k3.g, i => L.burst[i] > .03); line(k, L.capture, nv, k3.w, [], 1.2); line(k, L.burst, nv, k.ink, [], 1.2); } },
    { w: .9, head: [['Near counts', k3.w, 450, 11000], ['Far counts', k3.g, 0, 1400]], short: ['Near', 'Far'], draw: k => { shade(k, i => cnt(L.near[i]), i => cnt(L.far[i]), k3.y, i => L.far[i] > L.near[i] + .02); line(k, L.near, cnt, k3.w, [], 1.2); line(k, L.far, cnt, k3.g, [], 1.2); } },
    { w: .9, head: [['Sigma', null, 45, 0]], draw: k => { shade(k, () => sigX(cut), i => sigX(L.sig[i]), k3.g, i => L.sig[i] < cut); k.g.fillStyle = k.ink; k.g.fillRect(k.X(sigX(cut)), k.hd, 1, k.H); line(k, L.sig, sigX, k.ink, [], method === 'sigma' ? 1.8 : 1.1); } }];
  const drilled = fluid('When drilled', 'Before', c.first, first), fin = [fluid('Now, from the log', 'Now', c.est, k => { if (truth) { if (well === 'oil') mark(k, c.goc); mark(k, c.owc); } }), ...(truth ? [fluid('True answer', 'True', c.truth)] : [])];
  $('cview').hidden = !small; // a phone shows one set of columns at a time
  const sets = { fluids: [wellT, grT, drilled, ...fin], case: [wellT, ...caseT, fin[0]], open: [grT, ...openT] };
  board($('clog'), small ? sets[view] : [grT, ...openT, wellT, ...caseT, drilled, ...fin], R.depth, P.TOP, P.BASE, 'm', ccur);
});
function crun() {
  const years = +$('cyr').value, kppm = +$('csal').value; c = P.cased({ years, kppm, method, well, comp, oh, scale }); const gas = well === 'gas';
  $('cyro').textContent = years === 0 ? 'just drilled' : years + (years === 1 ? ' year' : ' years'); $('csalo').textContent = (kppm * 1000).toLocaleString('en') + ' ppm';
  press(['cfresh', 'csalty', 'cgas'], gas ? 'cgas' : method === 'co' && kppm === 15 ? 'cfresh' : method === 'sigma' && kppm === 150 ? 'csalty' : '');
  const e = Math.round(c.err); $('cerr').textContent = e; $('cerrl').textContent = `saturation ${e === 1 ? 'point' : 'points'} off the true answer, on average`; $('cerrs').textContent = `${method === 'sigma' ? 'Sigma' : 'Carbon/oxygen'} with N-Vision, water at ${$('csalo').textContent}`;
  const gap = c.sigmaW - P.SIG.oil;
  $('csay').textContent = gas ? (method === 'sigma' ? `In a gas well the question is gas or water. N-Vision answers it, and sigma backs it up: water reads ${c.sigmaW.toFixed(0)} capture units and gas about ${P.SIG.gas}. It assumes there is no oil.` : 'The full investigation. Carbon/oxygen also checks for oil. There is none in this well, so any green is noise.') : (method === 'sigma' ? (e <= 4 ? `Sigma works well here. The high-salinity water reads ${c.sigmaW.toFixed(0)} capture units and oil about ${P.SIG.oil}, so they are easy to tell apart.` : e <= 9 ? `Usable, but noisy. Water reads ${c.sigmaW.toFixed(0)} capture units and oil about ${P.SIG.oil}, which is close.` : `Don't trust this one. Water reads ${c.sigmaW.toFixed(0)} capture units, almost the same as oil at about ${P.SIG.oil}. Try carbon/oxygen.`)
    : `Salinity doesn't change this answer, because the method counts carbon in the oil against oxygen in the water. It is weakest in the thin low-porosity sand at 2,030 to 2,035 m.` + (c.sigmaW < 35 ? ' At this low salinity, sigma would struggle.' : gap > 40 ? ' At this high salinity, sigma does better.' : ''));
  $('ccsay').textContent = { single: 'One casing and its cement. The reading is fairly direct.', tubing: 'The signal also crosses the tubing and the fluid around it, so the log is noisier.', double: 'Tubing, two casings and two layers of cement. This is the hardest case, so the log is much noisier.' }[comp];
  const withOh = oh ? c.err : P.cased({ years, kppm, method, well, comp }).err, e0 = withOh.toFixed(0), e1 = c.err.toFixed(0);
  $('cohsay').textContent = oh ? 'Porosity and shale volume come from the open hole logs.' : 'One guess is now used for the whole well: 25% porosity and 10% shale. ' + (c.err > withOh + 1 ? `The answer is ${e1} points off instead of ${e0}.` : `Here the noise from the completion hides the difference: ${e1} points off, against ${e0} with the open hole data.`) + ' The open hole columns stay on the plot so you can compare.';
  $('cscsay').textContent = !scale ? 'All the gamma ray curves use the same 0 to 150 scale. Steel and cement weaken the gamma ray, so the cased hole curves sit to the left of open hole.' : years ? 'Scale has built up where the well makes water, so the gamma ray jumps at the perforations. It is not shale. The scale stays at 0 to 150, so a curve that reads higher stops at the right edge. Point at it, or tap it, to see the number.' : 'The well has not produced yet, so no radioactive scale has built up. Move the years of production.';
  const w = P.contacts(years); $('cnow').textContent = years ? `After ${$('cyro').textContent}, water has risen from ${P.OWC0.toLocaleString('en')} m, the original contact in the open hole logs, to ${Math.round(w.owc).toLocaleString('en')} m${gas ? '' : ` and gas has come down ${(w.goc - P.GOC0).toFixed(1).replace('.0', '')} m`}. ` + (w.owc <= P.PERF[0] ? 'All of the perforations are now in water.' : w.owc < P.PERF[1] ? 'Water has reached the lower perforations.' : `The perforations are still in ${well}.`) + ` At the perforations, ${well} has gone from ${pc(P.atPerf(gas ? c.first.sg : c.first.so))} to ${pc(P.atPerf(gas ? c.est.sg : c.est.so))}, from the log.` : `Before production, the ${gas ? 'gas' : 'gas, oil'} and water sit where they started.`;
  $('coil').textContent = `Sand that is still at least half ${well}: ${(gas ? c.gas : c.oil).toFixed(0)} m from the log, ${(gas ? c.gasTrue : c.oilTrue).toFixed(0)} m in truth.`; cdraw();
}
slider('cyr', crun); slider('csal', crun);
const cway = m => { method = m; press(['csig', 'cco'], m === 'sigma' ? 'csig' : 'cco'); crun(); };
const cex = (m, salt, w = 'oil') => { well = w; $('csal').value = salt; $('cwl').textContent = w === 'gas' ? 'Method, with N-Vision' : 'Method for oil and water'; cway(m); };
$('cgas').onclick = () => cex('sigma', 30, 'gas');
$('cfresh').onclick = () => cex('co', 15); $('csalty').onclick = () => cex('sigma', 150);
$('ccomp').onchange = () => { comp = $('ccomp').value; crun(); };
$('coh').onclick = () => { oh = !oh; $('coh').setAttribute('aria-pressed', oh); $('coh').textContent = oh ? 'Using open hole data' : 'Open hole data is off'; crun(); };
$('cscale').onclick = () => { scale = !scale; $('cscale').setAttribute('aria-pressed', scale); $('cscale').textContent = scale ? 'Remove the radioactive scale' : 'Add radioactive scale'; crun(); };
for (const v of ['fluids', 'case', 'open']) $('cv' + v).onclick = () => { view = v; press(['cvfluids', 'cvcase', 'cvopen'], 'cv' + v); cdraw(); };
$('csig').onclick = () => cway('sigma'); $('cco').onclick = () => cway('co');
$('ctrue').onclick = () => { truth = !truth; $('ctrue').setAttribute('aria-pressed', truth); $('ctrue').textContent = truth ? 'Hide the true answer' : 'Show the true answer'; if (truth) $('cvfluids').click(); cdraw(); };
$('clog').onpointermove = $('clog').onpointerdown = e => {
  const cv = $('clog'), y = e.clientY - cv.getBoundingClientRect().top - cv.head; if (!c || y < 0) return;
  const i = nearest(P.rock.depth, P.TOP + y / (cv.clientHeight - cv.head) * (P.BASE - P.TOP)), f = x => `water ${pc(x.sw[i])}, oil ${pc(x.so[i])}, gas ${pc(x.sg[i])}`; ccur = P.rock.depth[i];
  $('cread').textContent = `${ccur.toFixed(1)} m: gamma ray ${P.rock.gr[i].toFixed(0)} open hole, ${c.gr.nv[i].toFixed(0)} N-Vision, ${c.gr.co[i].toFixed(0)} C/O, ${c.gr.sigma[i].toFixed(0)} sigma. ` + (P.isSand(i) ? `Sand, PHIE ${pc(P.rock.phi[i])}, PHIT ${pc(P.rock.phit[i])}, resistivity ${+c.res[i].toPrecision(2)} ohmm. From the log: ${f(c.est)}.` + (truth ? ` True: ${f(c.truth)}.` : '') : 'Shale.'); cdraw();
};
$('clog').onpointerleave = () => { ccur = null; cdraw(); };

const all = () => { qdraw(); cdraw(); };
const ro = new ResizeObserver(all); ro.observe($('qlog')); ro.observe($('clog'));
new MutationObserver(all).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', all); document.fonts?.ready.then(all);
crun(); qsample('DEMO-01');
}
