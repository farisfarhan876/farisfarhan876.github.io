// The seismic file section of the page. Files are read here, in the browser, and go nowhere else.
(() => {
  'use strict';
  const $ = i => document.getElementById(i), cv = $('scut'), { min, max, round, floor, abs } = Math;
  const el = (t, c, s) => { const e = document.createElement(t); if (c) e.className = c; if (s !== undefined) e.textContent = s; return e; };
  let files = [], cur = null, view = [], amps = [], clip = 1, pic = null, marked = null, at = -1, job = 0, busy = false, due = 0;
  const colour = v => { $('probe').style.color = v; return getComputedStyle($('probe')).color; }, yes = n => n === 1 ? '' : 's';
  const box = () => ({ W: cv.clientWidth, H: cv.clientHeight, l: 52, t: 16, b: 26 });
  function draw() {
    due = 0; const { W, H, l, t, b } = box(); if (!W) return; const r = min(3, devicePixelRatio || 1), g = cv.getContext('2d'), ink = colour('var(--ink)'), red = colour('var(--err)');
    cv.width = W * r; cv.height = H * r; g.scale(r, r); g.fillStyle = colour('var(--bg)'); g.fillRect(0, 0, W, H); g.font = '14px Archivo,Arial,sans-serif'; g.fillStyle = ink; g.textBaseline = 'middle';
    if (!pic) { g.textAlign = 'center'; const words = (cur && !cur.ok ? 'No seismic to draw from this file' : cur && !cur.amp ? 'The traces in this file cannot be drawn here' : 'Reading the file'); g.fillText(words, W / 2, H / 2); return; }
    const w = W - l, h = H - t - b, n = view.length, X = i => l + i / n * w; g.imageSmoothingEnabled = n > w || pic.height > h * r; g.drawImage(pic, l, t, w, h);
    if (marked) { g.fillStyle = red; view.forEach((v, i) => { if (marked.has(v.i)) { const m = max(2, w / n); g.fillRect(X(i + 0.5) - m / 2, 0, m, t - 3); g.globalAlpha = 0.22; g.fillRect(X(i + 0.5) - m / 2, t, m, h); g.globalAlpha = 1; } }); }
    if (at >= 0) { g.fillStyle = colour('var(--blue)'); g.fillRect(X(at + 0.5) - 1, t, 2, h); }
    g.fillStyle = ink; g.textAlign = 'right'; const len = cur.dt / 1000 * (pic.most - 1) || pic.most, st = [1, 2, 5].flatMap(k => [1, 10, 100, 1000, 10000].map(m => k * m)).sort((x, y) => x - y).find(s => len / s < 7) || len;
    for (let z = 0; z <= len; z += st) { const y = t + z / len * h; if (y > H - b - 4 || (z && y < t + 12)) continue; g.fillText(z ? z : cur.dt ? '0 ms' : '0', l - 7, max(9, y)); g.fillRect(l - 5, y, 5, 1); }
    g.textAlign = 'center'; const k = max(1, floor(n / max(2, floor(w / 110)))); for (let i = floor(k / 2); i < n; i += k) { const s = String(view[i].i + 1), half = g.measureText(s).width / 2; g.fillText(s, min(W - half - 1, X(i + 0.5)), H - 11); g.fillRect(X(i + 0.5), H - b, 1, 5); }
    g.textAlign = 'left'; g.fillText('Trace', 3, H - 11);
  }
  const later = () => { due = due || requestAnimationFrame(draw); };
  // For viewing raw field records only: take away the average of the 50 ms around each sample, which removes offset and slow drift
  let still = true; const steady = a => { const w = max(3, round(25000 / (cur.dt || 1000))), n = a.length, c = new Float64Array(n + 1), o = new Float32Array(n); for (let j = 0; j < n; j++) c[j + 1] = c[j] + (Number.isFinite(a[j]) ? a[j] : 0); for (let j = 0; j < n; j++) { const p = max(0, j - w), q = min(n, j + w + 1); o[j] = a[j] - (c[q] - c[p]) / (q - p); } return o; };
  async function paint(traces) {
    const mine = ++job, r = cur; view = traces; pic = null; at = -1; later(); read(); if (!r || !r.amp || !view.length) return;
    const got = []; try { for (let i = 0; i < view.length; i += 40) got.push(...await Promise.all(view.slice(i, i + 40).map(r.amp))); } catch { if (mine === job) say('The file could not be read. It may have been moved or changed.'); return; } if (mine !== job) return;
    // Draw on one scale for every trace, set so that the strongest 2% are full black or white
    amps = got; const shown = r.raw && still ? got.map(steady) : got, H = min(1500, max(...got.map(a => a.length))), all = []; for (const a of shown) for (let j = 0; j < a.length; j += 7) if (Number.isFinite(a[j]) && a[j]) all.push(abs(a[j])); all.sort((x, y) => x - y); clip = all[floor(all.length * 0.98)] || 1;
    pic = document.createElement('canvas'); pic.width = got.length; pic.height = H; const c = pic.getContext('2d'), im = c.createImageData(got.length, H), most = max(...got.map(a => a.length)); pic.most = most;
    shown.forEach((a, i) => { for (let j = 0; j < H; j++) { const v = a[floor(j * most / H)], g = v === undefined ? 255 : 128 - 127 * max(-1, min(1, (v || 0) / clip)), o = (j * got.length + i) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = g; im.data[o + 3] = 255; } }); c.putImageData(im, 0, 0); later();
  }
  function read(j) {
    if (!cur || !cur.ok || !cur.amp) { $('sread').textContent = ''; return; } const t = view[at];
    $('sread').textContent = !t ? `${cur.shownNow}. Move over it to read a trace. Black is positive, white is negative.` : [`Trace ${t.i + 1}`, t.where, t.il || t.xl ? `inline ${t.il}, crossline ${t.xl}` : t.cdp ? `CDP ${t.cdp}` : '', t.off ? `offset ${t.off}` : '', t.ffid && !t.il && !t.where ? `field record ${t.ffid}` : '', t.dead ? 'dead' : '', j !== undefined && amps[at] ? `${+(j * cur.dt / 1000).toFixed(1)} ms, amplitude ${(+amps[at][j] || 0).toPrecision(3)}` : ''].filter(Boolean).join(', ');
  }
  const say = s => { $('smsg').textContent = s; };
  function pickIssue(i, btn) {
    const on = btn.getAttribute('aria-pressed') === 'true'; $('sissues').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false')); if (on) { marked = null; return later(); }
    btn.setAttribute('aria-pressed', 'true'); marked = new Set(i.traces.map(t => t.i));
    if (!view.some(t => marked.has(t.i))) { const v = cur.around(i.traces[0]); cur.shownNow = v.text; paint(v.traces); } else later();
  }
  function open(r) {
    cur = r; marked = null; $('srows').querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', files[i] === r)); const n = l => r.issues.filter(i => i.level === l).length, e = n('ERROR'), w = n('WARNING');
    $('sname').textContent = r.name; $('scount').textContent = `${e} error${yes(e)}, ${w} warning${yes(w)}`;
    $('sfacts').replaceChildren(...r.facts.map(f => { const tr = el('tr'), th = el('th', '', f.name), td = el('td'); th.scope = 'row'; td.append(el('b', f.value ? '' : 'none', f.value || 'Not found')); const s = f.value ? [f.sure, f.from].filter(Boolean).join(': ') : f.from; if (s) td.append(el('small', '', s)); tr.append(th, td); return tr; }));
    $('sissues').replaceChildren(...(r.issues.length ? r.issues : [{ level: 'INFO', text: 'No problems found in the checks made here.' }]).map(i => { const li = el('li', i.level), go = i.traces && i.traces.length && r.amp && i.traces.length < r.checked * 0.9, x = el(go ? 'button' : 'div'); x.append(el('span', 's', { ERROR: 'Error. ', WARNING: 'Warning. ', INFO: 'Note. ' }[i.level]), el('span', 'm', i.text)); if (go) { x.setAttribute('aria-pressed', 'false'); x.append(el('span', 'd', 'Show on the picture')); x.onclick = () => pickIssue(i, x); } li.append(x); return li; }));
    $('stext').hidden = !r.text; if (r.text) { const used = new Set(r.facts.map(f => f.line).filter(v => v !== undefined && v !== null)); $('scode').textContent = `Written in ${r.text.code}. The marked lines were used above.`; $('slines').replaceChildren(...r.text.lines.map((l, i) => el(used.has(i) ? 'mark' : 'span', '', l.replace(/\s+$/, '') + '\n'))); }
    cv.style.height = r.amp ? '' : '96px'; $('sdrift').hidden = !r.raw || !r.amp; r.shownNow = r.shown; paint(r.view || []);
  }
  function table() {
    $('srows').replaceChildren(...files.map(r => { const tr = el('tr'), v = k => Segy.value(r, k) || 'Not found', td = el('th'), b = el('button', '', r.name); td.scope = 'row'; b.onclick = () => { open(r); $('sbar').scrollIntoView({ block: 'start' }); }; td.append(b); const e = r.issues.filter(i => i.level === 'ERROR').length, w = r.issues.filter(i => i.level === 'WARNING').length;
      tr.append(td, ...(r.ok ? [r.format, v('line'), v('dim'), v('stage'), v('rec'), v('run'), String(r.n)] : [r.format, '', '', '', '', '', '']).map(s => el('td', s === 'Not found' ? 'none' : '', s)), el('td', '', `${e} error${yes(e)}, ${w} warning${yes(w)}`)); return tr; }));
    $('sfiles').textContent = `${files.length} file${yes(files.length)}`;
  }
  const readFile = async f => { const get = (a, b) => f.blob.slice(a, b).arrayBuffer(); const old = await SegABC.identify(get, f.blob.size, f.name); if (old && old.sure === 2) return old; const d = await Segd.identify(get, f.blob.size, f.name); if (d) return d; if (old && old.sure) return old; const y = await Segy.identify(get, f.blob.size, f.name); return y.ok || !old ? y : old; };
  async function load(list) {
    if (busy || !list.length) return; busy = true; say(''); const out = [];
    for (const [i, f] of list.entries()) { if (list.length > 1) $('sprog').textContent = `Reading file ${i + 1} of ${list.length}`; try { const r = await readFile(f); if (f.about) r.shown = f.about; out.push(r); } catch { out.push({ name: f.name, size: 0, ok: false, format: 'Could not be read', facts: [], issues: [{ level: 'ERROR', text: 'The file could not be read. It may be damaged, or it was moved.' }] }); } await new Promise(r => setTimeout(r)); }
    busy = false; $('sprog').textContent = ''; files = out; table(); open(files[0]);
  }
  // The real line is a bigger file, so it is fetched once, when it is needed. Without it the made-up files still open.
  let ask = 0, real = null; const getReal = () => real = real || new Promise(done => { const s = el('script'); s.src = 'samples/real-line.js'; s.onload = () => done(window.REAL_LINE ? [{ name: 'R_13ALT_part.sgy', about: 'Real seismic from Alaska, part of USGS line R-13ALT', blob: new Blob([Uint8Array.from(atob(window.REAL_LINE), c => c.charCodeAt(0))]) }] : []); s.onerror = () => { real = null; s.remove(); done([]); }; document.head.append(s); });
  const demos = async () => { if (busy) return; const me = ++ask; $('sprog').textContent = 'Loading a real seismic line'; const line = await getReal(); if (me !== ask) return; $('sprog').textContent = ''; await load([...line, ...[...Segy.SAMPLES, ...Segd.SAMPLES, ...SegABC.SAMPLES].map(([, name, make]) => ({ name, blob: new Blob([make()]) }))]); mode(true); }, mode = d => { $('sdemo').setAttribute('aria-pressed', d); };
  const mine = fs => { const a = [...fs].slice(0, 500); if (!a.length || busy) return; ask++; $('sprog').textContent = ''; load(a.map(f => ({ name: f.name, blob: f }))).then(() => { mode(false); if (fs.length > 500) say('Only the first 500 files were read.'); }); };
  $('sdrift').onclick = () => { still = !still; $('sdrift').setAttribute('aria-pressed', still); if (cur) paint(view); };
  $('sdemo').onclick = demos; $('segfile').onchange = e => { mine(e.target.files); e.target.value = ''; };
  $('scsv').onclick = () => { const a = el('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + Segy.csv(files)], { type: 'text/csv' })); a.download = 'seismic-index.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
  const drop = $('stool'); drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); }); drop.addEventListener('dragleave', () => drop.classList.remove('over')); drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); mine(e.dataTransfer.files); });
  cv.addEventListener('pointermove', e => { if (!pic) return; const { W, H, l, t, b } = box(), r = cv.getBoundingClientRect(), x = (e.clientX - r.left - l) / (W - l), y = (e.clientY - r.top - t) / (H - t - b); at = x < 0 || x >= 1 ? -1 : floor(x * view.length); read(at < 0 ? undefined : max(0, min(amps[at].length - 1, floor(y * max(...amps.map(a => a.length)))))); later(); });
  cv.addEventListener('pointerleave', () => { at = -1; read(); later(); });
  cv.addEventListener('keydown', e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!k || !pic) return; e.preventDefault(); at = max(0, min(view.length - 1, at < 0 ? 0 : at + k * (e.shiftKey ? 10 : 1))); read(); later(); });
  new ResizeObserver(later).observe(cv); new MutationObserver(later).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later);
  // Make the demo files only when the visitor gets near this section
  const io = new IntersectionObserver(e => { if (e.some(v => v.isIntersecting)) { io.disconnect(); if (!files.length) demos(); } }, { rootMargin: '900px' }); io.observe($('seismic'));
})();
