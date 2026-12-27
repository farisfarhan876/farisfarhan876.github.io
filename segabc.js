// Recognises SEG-A, SEG-B (1967) and SEG-C (1972) field files, from the public SEG papers only.
// The three share one header, so they are told apart by the mark at the start of every time scan. Samples are not decoded.
(function (root) {
  'use strict';
  const { min, max } = Math;
  // Maker codes as printed in the 1967 paper
  const MAKER = { 1: 'Alpine Geophysical', 2: 'Applied Magnetics', 3: 'Digital Data Systems', 4: 'Dresser SIE', 5: 'Dyna-Tronics', 6: 'Electronic Instrumentation', 7: 'Electro-Technical Labs', 8: 'Fortune Electronics', 9: 'Geo Space', 10: 'Leach', 11: 'Metrix', 12: 'Redcor', 13: 'Sercel', 14: 'Scientific Data Systems', 15: 'Texas Instruments' };
  const GAIN = { 1: 'individual AGC', 2: 'ganged AGC', 4: 'programmed gain', 8: 'binary gain', 9: 'floating point gain' }, KIND = { 1: 'other', 2: 'test', 4: 'shot bridle', 8: 'shot' };
  const CHANNEL = { 1: 'seismic', 2: 'time break', 3: 'uphole', 4: 'water break', 5: 'time counter', 6: 'gain', 7: 'other' };
  const plural = (n, a) => `${n.toLocaleString('en')} ${a}${n === 1 ? '' : 's'}`;

  function head(u, o) {
    if (o + 24 > u.length) return null; const d = i => i % 2 ? u[o + (i >> 1)] & 15 : u[o + (i >> 1)] >> 4;
    const num = (i, n) => { let x = 0; for (let k = i; k < i + n; k++) { if (d(k) > 9) return NaN; x = x * 10 + d(k); } return x; }, hex = (i, n) => Array.from({ length: n }, (_, k) => d(i + k).toString(16).toUpperCase()).join('');
    const g = { o, file: num(0, 4), code: num(4, 4), id: hex(8, 12), scan: num(20, 3), dt: d(23), maker: num(24, 2), serial: hex(26, 6), len: num(32, 2), gain: d(34), kind: d(35), low: num(36, 2), high: num(40, 3) };
    return Number.isNaN(g.file + g.code + g.scan + g.maker) || !g.dt || g.dt > 9 ? null : g;
  }
  // Start of a scan. A and C: three bytes of all ones, then one that is not. B: the last bit is 1 in four bytes, then 0 in six set places
  const AC = (u, p) => u[p] === 255 && u[p + 1] === 255 && u[p + 2] === 255 && p + 3 < u.length && u[p + 3] !== 255;
  const B = (u, p) => p + 13 < u.length && (u[p] & u[p + 1] & u[p + 2] & u[p + 3] & 1) === 1 && !((u[p + 4] | u[p + 5] | u[p + 7] | u[p + 9] | u[p + 11] | u[p + 13]) & 1);
  const holds = (f, u, p, step, times) => { for (let k = 0; k < times; k++) if (!f(u, p + k * step)) return false; return true; };
  function find(f, u, from, to, step, times) { for (let p = from; p < to; p++) if (f(u, p) && holds(f, u, p, step, times)) return p; return -1; }
  // Finds the first scan and the distance between scans. The header should give the distance; if it's wrong, the data can still show it for A and C
  function scans(u, g) {
    const from = g.o + 16, to = min(u.length, from + 1e6);
    if (g.scan >= 16) { let p = find(AC, u, from, to, g.scan, 8); if (p >= 0) return { f: AC, p, step: g.scan, agrees: true }; p = find(B, u, from, to, g.scan, 16); if (p >= 0) return { f: B, p, step: g.scan, agrees: true }; }
    for (let p = from, tried = 0; p < to && tried < 50; p++) if (AC(u, p)) { tried++; for (let q = p + 16; q < p + 4096; q++) if (AC(u, q) && holds(AC, u, p, q - p, 8)) return { f: AC, p, step: q - p, agrees: false }; }
    return null;
  }

  // sure: 2 header and data agree, 1 only the data shows it, 0 only the header fits
  async function identify(src, size, name, FULL = 48e6) {
    if (size < 40) return null; const top = new Uint8Array(await src(0, min(size, 160))), starts = [0, 4, 8, 12, 16, 128].filter(o => head(top, o)); if (!starts.length) return null;
    // A quick look at the first part, so big files of other kinds are not read in full
    let u = new Uint8Array(await src(0, min(size, 1.1e6))), g = null, s = null; for (const o of starts) { const h = head(u, o), x = scans(u, h); if (x && (!s || x.agrees && !s.agrees)) { g = h; s = x; if (x.agrees) break; } }
    const plain = top.subarray(0, 24).every(b => b > 31 && b < 127); if (!s) { g = head(u, 0); if (!g || plain || top.subarray(0, 24).every(b => b === top[0]) || g.scan < 20 || ![1, 2, 4, 6, 8].includes(g.dt) || !g.maker || g.maker > 60 || !GAIN[g.gain] || !KIND[g.kind] || Number.isNaN(g.low + g.high)) return null; }
    const whole = size <= FULL; if (s) u = new Uint8Array(await src(0, min(size, FULL)));
    const res = { name, size, ok: true, sure: s ? s.agrees ? 2 : 1 : 0, issues: [], facts: [], lines: [], raw: true }, add = (level, text) => res.issues.push({ level, text, traces: [] }), fact = (key, label, value, sure = '', from = '') => res.facts.push({ key, name: label, value, sure: value ? sure : '', from });
    // ---------- which of the three ----------
    let type = '', step = g.scan, recs = [g], left = 0, tail = 0; const wrapped = g.o > 0;
    if (s) {
      step = s.step; let zero = s.f === AC; for (let k = 0; k < 8 && zero; k++) { const p = s.p + k * step; zero = u[p + 3] === 0 && u[p + 6] === 0 && u[p + 7] === 0; } type = s.f === B ? 'B' : zero && step % 4 === 0 && (step % 128 === 0 || g.gain === 9) ? 'C' : 'A';
      // ---------- follow the scans through every record ----------
      const like = (a, b) => { for (let o = a; o < b; o++) { const h = head(u, o); if (h && h.code === g.code && h.scan === g.scan && h.maker === g.maker && h.dt === g.dt && h.serial === g.serial && h.o + 16 <= b) return h; } return null; };
      let r = g, p = s.p; r.n = 0; r.breaks = []; r.data = p;
      for (;;) {
        while (s.f(u, p) && p + step <= u.length) { r.n++; p += step; } if (p >= u.length) break; if (s.f(u, p)) { left = u.length - p; break; }
        const q = find(s.f, u, p, u.length, step, 6); if (q < 0) { for (let i = p; i < u.length; i++) if (u[i]) { tail = u.length - p; break; } break; }
        const h = like(p, q); if (h) { r = h; r.n = 0; r.breaks = []; r.data = q; recs.push(h); } else r.breaks.push(r.n); p = q;
      }
    }
    // ---------- what it is ----------
    const H = 'main header', one = recs.length === 1, nums = recs.map(r => r.file), code = String(g.code).padStart(4, '0'), many = whole ? '' : ' or more';
    res.format = type ? `SEG-${type}` : 'Possibly SEG-A, B or C'; fact('format', 'Format', res.format, type ? 'Likely' : 'Possible', type ? `SEG-A, B and C share one header, so this comes from the mark at the start of each scan${s.agrees ? '' : ', though the header does not agree with it'}` : 'the header fits, but no scan marks were found');
    fact('ffid', one ? 'Field file number' : 'Field file numbers', one ? String(g.file) : `${min(...nums)} to ${max(...nums)}, ${recs.length.toLocaleString('en')}${many} records`, 'Found', H + (one ? '' : 's'));
    fact('id', 'Identification digits', /[^0]/.test(g.id) ? g.id : '', 'Found', /[^0]/.test(g.id) ? `${H}. The crew chose what these 12 digits mean, often date, line and reel. Check the observer’s log` : `${H} leaves them empty`);
    const own = 'this format has no fixed place for it. It may be in the identification digits'; fact('line', 'Line name', '', '', own); fact('dim', '2D or 3D', '', '', 'the header does not say'); fact('rec', 'Recording date', '', '', own);
    // A 16-byte header is allowed. What comes after it is then already data
    const short = s && s.p - g.o < 24, kind = short ? 0 : g.kind, test = kind === 2; fact('stage', 'Processing stage', test ? 'Test record' : 'Raw field records', test ? 'Found' : 'Likely', test ? `${H}, record type` : `SEG-A, B and C are field recording formats${KIND[kind] ? `, and the record type is “${KIND[kind]}”` : ''}`);
    fact('maker', 'Recorder', MAKER[g.maker] || (g.maker ? `Maker code ${g.maker}` : ''), 'Found', MAKER[g.maker] ? `${H}, maker code ${String(g.maker).padStart(2, '0')}${/[^0]/.test(g.serial) ? `, serial ${g.serial.replace(/^0+/, '')}` : ''}` : g.maker ? 'not in the 1967 list of makers' : `${H} leaves it empty`);
    const ch = !type ? 0 : type === 'A' ? (step - 4) / 2 : type === 'C' ? (step - 8) / 4 : (step - 14) / 10 * 4, fits = ch > 0 && Number.isInteger(ch); let groups = '';
    if (fits && type !== 'B' && !short) { const w = type === 'C' ? 4 : 2, c = {}; if (s.p - g.o >= 24 + w * ch) for (let i = 0; i < ch; i++) { const id = u[g.o + 24 + i * w] >> 5; if (id) c[CHANNEL[id]] = (c[CHANNEL[id]] || 0) + 1; } groups = Object.entries(c).map(([k, n]) => `${n} ${k}`).join(', '); }
    fact('sets', 'Channels', !fits ? '' : type === 'B' ? `${ch} seismic, 5 auxiliary` : groups || `${ch}, seismic and auxiliary together`, groups ? 'Found' : 'Likely', !type ? '' : fits ? groups ? 'channel codes in the header' : `worked out from ${step} bytes per scan` : `${step} bytes per scan does not divide evenly into channels`);
    const n = recs[0].n || 0, len = !short && g.len > 0 ? g.len : 0; fact('samples', 'Samples', `${n ? `${n.toLocaleString('en')} per trace, ` : ''}every ${g.dt} ms${n ? `, ${((n - 1) * g.dt).toLocaleString('en')} ms long` : len ? `, ${len} s long` : ''}`, 'Found', n ? `${H}, and scans counted${one ? '' : ' in the first record'}` : H);
    if (!short && GAIN[g.gain]) fact('gain', 'Gain control', GAIN[g.gain], 'Found', H);
    const f = [g.low && !Number.isNaN(g.low) ? `low cut ${g.low}` : '', g.high && !Number.isNaN(g.high) ? `high cut ${g.high}` : ''].filter(Boolean).join(', '); if (!short && f) fact('filter', 'Field filters', f, 'Found', `${H}. The header gives no unit; it is normally Hz`);
    fact('code', 'SEG format code', code, 'Found', `${H}. SEG gave one to each maker’s layout, so it does not say A, B or C`);
    // ---------- checks ----------
    if (!s) add('WARNING', 'No scan marks were found after the header. The file may be damaged, or it may not be SEG-A, B or C at all.'); else add('INFO', 'The samples are multiplexed, stored channel by channel at each time. This tool recognises the file and follows its scans, but does not draw or check the traces.');
    if (s && !s.agrees) add('WARNING', `The header says ${g.scan} bytes per scan, but the scans in the data are ${step} bytes apart.`);
    if (wrapped) add('WARNING', `The main header starts at byte ${g.o + 1}, so this file has extra tape wrapping.`);
    const few = a => a.slice(0, 5).join(', ') + (a.length > 5 ? ' and more' : ''), broken = recs.filter(r => r.breaks && r.breaks.length);
    if (broken.length && !wrapped) { const r = broken[0]; add('ERROR', `The scan marks are lost for a while in field file ${few(broken.map(b => b.file))}, first at ${(r.breaks[0] * g.dt).toLocaleString('en')} ms. Some samples there are damaged or missing.`); }
    if (left && whole) add('ERROR', `The file is not complete. It ends part way through a scan, at ${(recs[recs.length - 1].n * g.dt).toLocaleString('en')} ms of field file ${recs[recs.length - 1].file}.`);
    if (tail && !wrapped) add('WARNING', `${plural(tail, 'byte')} after the last scan could not be understood.`);
    if (test) add('WARNING', 'The main header marks this as a test, not a normal shot.');
    const cut = recs.filter((r, i) => len && r.len && r.n && !(i === recs.length - 1 && (left || !whole)) && r.n * g.dt < r.len * 1000 * 0.9); if (cut.length) add('WARNING', `Field file ${few(cut.map(r => r.file))} should be ${cut[0].len} s long, but holds only ${+(cut[0].n * g.dt / 1000).toFixed(2)} s.`);
    const twice = nums.filter((x, i) => nums.indexOf(x) < i), gaps = []; nums.forEach((x, i) => { if (i && x > nums[i - 1] + 1) gaps.push(x === nums[i - 1] + 2 ? String(x - 1) : `${nums[i - 1] + 1} to ${x - 1}`); });
    if (twice.length) add('WARNING', `Field file number ${few([...new Set(twice)])} is used more than once.`); if (gaps.length) add('WARNING', `Field file ${few(gaps)} ${gaps.length > 1 || / /.test(gaps[0]) ? 'are' : 'is'} missing from the sequence.`);
    if (s && !whole) add('INFO', 'This is a big file, so only the first part was read.');
    const rank = { ERROR: 0, WARNING: 1, INFO: 2 }; res.issues.sort((a, b) => rank[a.level] - rank[b.level]);
    return Object.assign(res, { ns: n, dt: g.dt * 1000, n: fits ? (ch + (type === 'B' ? 5 : 0)) * recs.length : 0, view: [], shown: '', checked: 0, amp: null });
  }

  // ---------- made-up samples ----------
  // Writes one record. data(channel, sample) gives a number between -1 and 1
  function write({ type = 'B', file = 19, code = 273, id = '000000000000', dt = 2, ch = 24, ns = 100, maker = 15, len = 0, gain = type === 'C' ? 9 : 8, kind = 8, bare = false, zeros = 0, data = (c, j) => Math.sin(c + j / 3) * 0.8 }) {
    const slots = type === 'A' ? ch : type === 'C' ? ch : ch / 4, step = type === 'A' ? 4 + 2 * ch : type === 'C' ? 8 + 4 * ch : 14 + 10 * slots, gains = type === 'C' ? 4 * ch : 2 * ch, H = bare ? 16 : 24 + gains, u = new Uint8Array(H + zeros + step * ns), v = new DataView(u.buffer);
    const put = (i, s) => { for (const c of String(s)) { u[i >> 1] |= +c << (i % 2 ? 0 : 4); i++; } }, pad = (x, n) => String(x).padStart(n, '0'); put(0, pad(file, 4)); put(4, pad(code, 4)); put(8, id); put(20, pad(step, 3)); put(23, dt); put(24, pad(maker, 2)); put(26, '004021');
    if (!bare) { put(32, pad(len, 2)); put(34, gain); put(35, kind); put(36, '08'); put(40, '124'); for (let c = 0; c < ch; c++) u[24 + c * (type === 'C' ? 4 : 2)] = (c < ch - 6 || type === 'B' ? 1 : 7) << 5; }
    const q15 = x => { const m = Math.round(Math.abs(x) * 16383); return ((x < 0 && m ? ~m & 32767 : m) << 1) & 65535; };
    for (let j = 0; j < ns; j++) {
      let p = H + zeros + j * step; if (type === 'B') { u.fill(1, p, p + 4); v.setUint16(p + 4, (j * dt * 2 & 32767) << 1 & 65278); for (let g = 0; g < slots; g++) { v.setUint16(p + 14 + g * 10, 0x3333); for (let k = 0; k < 4; k++) v.setUint16(p + 16 + g * 10 + k * 2, q15(data(g * 4 + k, j))); } }
      else { u.fill(255, p, p + 3); if (type === 'A') { u[p + 3] = 4 + j % 9; for (let c = 0; c < ch; c++) v.setUint16(p + 4 + c * 2, q15(data(c, j))); } else { v.setUint16(p + 4, j * dt * 2); for (let c = 0; c < ch; c++) { const x = data(c, j), m = Math.round(Math.abs(x) * 0xfffffe) & ~1; v.setUint32(p + 8 + c * 4, m ? ((x < 0 ? 0xc0 : 0x40) * 16777216 + m) >>> 0 : 0); } } }
    }
    return u.buffer;
  }
  const SAMPLES = [['Demo old field tape', 'demo_tape_0019.segb', () => {
    const parts = [19, 20, 22].map((file, k) => new Uint8Array(write({ file, id: '140778050712', len: 2, ns: 1000, data: (c, j) => Math.sin(j / 4 + c + k) * 0.7 * Math.exp(-j / 400) }))), out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
  }]];
  const api = { identify, write, SAMPLES };
  if (typeof module !== 'undefined') module.exports = api; else root.SegABC = api;
})(this);
