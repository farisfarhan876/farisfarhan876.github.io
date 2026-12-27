// Reads SEG-D field files, versions 0 to 3, from the public SEG-D standards only. No drawing here.
(function (root) {
  'use strict';
  const Y = typeof module !== 'undefined' ? require('./segy.js') : root.Segy;
  const { abs, min, max, round, floor, ceil, sqrt } = Math;
  // format code (without the leading 8): bytes for a number of samples, and its name
  const CODE = { 15: [n => ceil(n / 4) * 10, '20-bit binary'], 22: [n => n, '8-bit quaternary'], 24: [n => n * 2, '16-bit quaternary'], 36: [n => n * 3, 'Integer, 3 bytes'], 38: [n => n * 4, 'Integer, 4 bytes'], 42: [n => n, '8-bit hexadecimal'], 44: [n => n * 2, '16-bit hexadecimal'], 48: [n => n * 4, '32-bit hexadecimal'], 58: [n => n * 4, 'IEEE float, 4 bytes'], 80: [n => n * 8, 'IEEE float, 8 bytes'] };
  const MAKER = { 1: 'Alpine Geophysical', 2: 'Applied Magnetics', 3: 'Western Geophysical', 4: 'SIE', 5: 'Dyna-Tronics', 6: 'Electronic Instrumentation', 7: 'Halliburton Geophysical', 8: 'Fortune Electronics', 9: 'Geo Space', 10: 'Leach', 11: 'Metrix', 12: 'Redcor', 13: 'Sercel', 14: 'Scientific Data Systems', 15: 'Texas Instruments', 17: 'GUS Manufacturing', 18: 'Input/Output', 19: 'Geco-Prakla', 20: 'Fairfield', 22: 'Geco-Prakla', 31: 'Japex Geoscience', 32: 'Halliburton Geophysical', 33: 'Compuseis', 34: 'Syntron', 35: 'Syntron Europe', 36: 'Opseis', 39: 'Grant Geophysical', 40: 'Geo-X', 41: 'PGS', 42: 'SeaMap', 43: 'Hydroscience', 44: 'Special Design Bureau for Seismic Instrumentation', 45: 'Fugro', 46: 'ProFocus', 47: 'Optoplan', 48: 'Wireless Seismic' };
  const TYPE = { 0: 'unused', 1: 'seismic', 2: 'time break', 3: 'uphole', 4: 'water break', 5: 'time counter', 6: 'external data', 7: 'other', 8: 'signature', 9: 'source signature' };
  const RECORD = { 1: 'Other', 2: 'Test record', 4: 'Parallel channel test', 6: 'Direct channel test', 8: 'Normal record' };
  const bcd = (v, o, n) => { let x = 0; for (let i = 0; i < n; i++) { const b = v.getUint8(o + (i >> 1)), d = i % 2 ? b & 15 : b >> 4; if (d > 9) return NaN; x = x * 10 + d; } return x; };
  const u24 = (v, o) => v.getUint8(o) * 65536 + v.getUint16(o + 1), s24 = (v, o) => { const x = u24(v, o); return x > 0x7fffff ? x - 0x1000000 : x; };
  const frac = (v, o) => s24(v, o) + v.getUint16(o + 3) / 65536, txt = (v, o, n) => { let s = ''; for (let i = 0; i < n; i++) { const b = v.getUint8(o + i); s += b > 31 && b < 127 ? String.fromCharCode(b) : ' '; } return s.trim(); };
  const plural = (n, a) => `${n.toLocaleString('en')} ${a}${n === 1 ? '' : 's'}`;

  // One trace of numbers, as stored. The three oldest types use one's complement or sign and size.
  function decode(code, v, o, n) {
    const a = new Float32Array(n), sg = (neg, x) => neg ? -x : x;
    for (let j = 0; j < n; j++) {
      if (code === 58) a[j] = v.getFloat32(o + j * 4); else if (code === 48) a[j] = Y.ibm(v.getUint32(o + j * 4)); else if (code === 38) a[j] = v.getInt32(o + j * 4); else if (code === 36) a[j] = s24(v, o + j * 3); else if (code === 80) a[j] = v.getFloat64(o + j * 8);
      else if (code === 15) { const g = o + (j >> 2) * 10, k = j & 3, e = v.getUint8(g + (k >> 1)), x = v.getUint16(g + 2 + k * 2), neg = x >> 15; a[j] = sg(neg, (neg ? ~x & 32767 : x) / 32768) * 2 ** (k % 2 ? e & 15 : e >> 4); }
      else if (code === 24) { const x = v.getUint16(o + j * 2), neg = x >> 15; a[j] = sg(neg, (neg ? ~x & 4095 : x & 4095) / 4096) * 4 ** (x >> 12 & 7); }
      else if (code === 22) { const x = v.getUint8(o + j), neg = x >> 7; a[j] = sg(neg, (neg ? ~x & 15 : x & 15) / 16) * 4 ** (x >> 4 & 7); }
      else if (code === 44) { const x = v.getUint16(o + j * 2); a[j] = sg(x >> 15, (x & 8191) / 8192) * 16 ** (x >> 13 & 3); }
      else if (code === 42) { const x = v.getUint8(o + j); a[j] = sg(x >> 7, (x & 31) / 32) * 16 ** (x >> 5 & 3); }
    }
    return a;
  }

  // The first 32 bytes of a record. Gives null unless every field makes sense, so other files are not taken for SEG-D.
  function first(v) {
    if (v.byteLength < 32) return null; const full = bcd(v, 2, 4), code = full % 1000, mux = full < 1000; if (!CODE[code] || (full !== code && full !== 8000 + code) || (mux && [36, 38, 80].includes(code))) return null;
    const b12 = v.getUint8(11), yy = bcd(v, 10, 2), day = (b12 & 15) * 100 + bcd(v, 12, 2), h = bcd(v, 13, 2), mi = bcd(v, 14, 2), se = bcd(v, 15, 2), base = v.getUint8(22);
    if (!((b12 & 15) < 4 && yy >= 0 && day <= 366 && h < 24 && mi < 60 && se <= 60) || (base !== 255 && ![1, 2, 4, 8, 16, 32, 64, 128].includes(base))) return null;
    const ff = o => v.getUint8(o) === 255 ? -1 : bcd(v, o, 2), g = { code, mux, yy, day, h, mi, se, base: base * 62.5, gh: b12 >> 4, file: v.getUint16(0) === 65535 ? -1 : bcd(v, 0, 4), maker: bcd(v, 16, 2), serial: bcd(v, 17, 4), kind: v.getUint8(25) >> 4, len: (v.getUint8(25) & 15) === 15 ? -1 : ((v.getUint8(25) & 15) * 10 + bcd(v, 26, 2) / 10) * 1024, st: bcd(v, 27, 2), cs: ff(28), sk: ff(29), ec: ff(30), ex: ff(31) };
    return Number.isNaN(g.file + g.st + g.cs + g.sk + g.ec + g.ex) || g.st < 1 || !g.cs ? null : g;
  }
  async function head(get, pos, size) {
    const g = first(await get(pos, pos + 32)); if (!g) return null; g.pos = pos; g.major = g.minor = g.trailer = 0; g.info = {};
    if (g.gh) {
      const v = await get(pos + 32, pos + 64); if (v.byteLength < 32) return null; g.major = v.getUint8(10); g.minor = v.getUint8(11); if (g.major < 1 || g.major > 3) return null; const r3 = g.major === 3;
      if (g.file < 0) g.file = u24(v, 0); if (g.cs < 0) g.cs = v.getUint16(3); if (g.ec < 0) g.ec = r3 ? u24(v, 5) : v.getUint16(5); if (g.ex < 0) g.ex = r3 ? u24(v, 27) : v.getUint16(7); if (g.sk < 0) g.sk = r3 ? v.getUint16(8) : 0;
      if (r3 && g.gh === 15) g.gh = v.getUint16(22); if (g.len < 0) g.len = r3 ? v.getUint32(16) / 1000 : u24(v, 14); g.trailer = r3 ? v.getUint32(12) : v.getUint16(12); if (g.trailer === 0xffffffff) g.trailer = 0; g.seq = v.getUint16(20); if (g.base === 255 * 62.5) g.base = r3 ? u24(v, 24) : 0;
      const more = await get(pos + 64, pos + 32 * (1 + min(g.gh, 200)));
      for (let o = 0; o + 32 <= more.byteLength; o += 32) {
        if (!r3) { const src = v3 => v3 === -1 ? 0 : v3, line = src(s24(more, o + 3)) + more.getUint16(o + 6) / 65536, pt = src(s24(more, o + 8)) + more.getUint16(o + 11) / 65536; if (!o && (line || pt) && more.getUint8(o + 18) === 3) g.source = [line, pt]; continue; }
        const t = more.getUint8(o + 31); if (t === 3) { const us = more.getInt32(o) * 4294967296 + more.getUint32(o + 4); if (us) g.stamp = new Date(Date.UTC(1980, 0, 6) + us / 1000); g.bytes = more.getUint32(o + 8) * 4294967296 + more.getUint32(o + 12); }
        const w = { 16: ['crew', 3, 28, 0, 3], 17: ['area', 0, 31], 18: ['client', 0, 31], 19: ['job', 5, 26, 0, 5], 20: ['line', 7, 24, 0, 7] }[t]; if (w) g.info[w[0]] = txt(more, o + w[1], w[2]) || (w[4] ? txt(more, o + w[3], w[4]) : '');
      }
    }
    if (g.sk < 0 || g.ec < 0 || g.ex < 0 || g.cs < 1) return null;
    const r3 = g.major === 3, L = r3 ? 96 : 32, block = g.cs * L + g.sk * 32, at = pos + 32 * (1 + g.gh); g.ext = at + g.st * block; g.data = g.ext + 32 * (g.ec + g.ex); if (g.data > size) { g.short = true; }
    g.sets = []; const v = await get(at, min(size, g.ext));
    for (let s = 0; s < g.st; s++) for (let c = 0; c < g.cs; c++) {
      const o = s * block + c * L; if (o + L > v.byteLength) break; const mp = v.getUint8(o + 7), e = ((mp & 127) * 256 + (g.major ? v.getUint8(o + 6) : 0)) / 1024;
      const x = r3 ? { st: bcd(v, o, 2), no: v.getUint16(o + 1), type: v.getUint8(o + 3) >> 4, t0: v.getInt32(o + 4), t1: v.getInt32(o + 8), ns: v.getUint32(o + 12), scale: v.getFloat32(o + 16), n: u24(v, o + 20), dt: u24(v, o + 23), fold: v.getUint8(o + 29) }
        : { st: bcd(v, o, 2), no: v.getUint8(o + 1) === 255 ? v.getUint16(o + 26) : bcd(v, o + 1, 2), type: v.getUint8(o + 10) >> 4, t0: v.getUint16(o + 2) * 2000, t1: v.getUint16(o + 4) * 2000, scale: 2 ** (mp >> 7 ? -e : e), n: bcd(v, o + 8, 4), dt: g.base / 2 ** (v.getUint8(o + 11) >> 4), fold: g.major ? v.getUint8(o + 29) : 0 };
      x.cable = g.major ? v.getUint8(o + 30) : 0; if (Number.isNaN(x.st + x.no + x.n)) return null; if (!(x.scale > 0) || !Number.isFinite(x.scale)) x.scale = 1; g.sets.push(x);
    }
    g.n = g.sets.reduce((a, s) => a + s.n, 0); return g;
  }
  const setNo = v => v.getUint8(3) === 255 ? v.getUint16(15) : bcd(v, 3, 2), fileNo = v => v.getUint16(0) === 65535 ? u24(v, 17) : bcd(v, 0, 4);
  // Steps through the traces of one record. With `fast` it jumps over each channel set after reading its first trace.
  async function walk(get, g, size, fast) {
    const size1 = CODE[g.code][0], out = []; let p = g.data, done = 0;
    while (done < g.n) {
      const v = await get(p, p + 84); if (v.byteLength < 20) { g.cut = done; break; } const no = setNo(v), s = g.sets.find(x => x.no === no && x.st === bcd(v, 2, 2) && x.n) || g.sets.find(x => x.no === no && x.n); if (!s) { g.lost = done; break; }
      const wide = g.major ? v.getUint8(9) : 0, H = 20 + 32 * wide, ext = wide && v.byteLength >= 52;
      if (s.read === undefined || s.H !== H) {
        const own = ext ? g.major === 3 ? v.getUint32(44) : u24(v, 27) : 0, span = s.dt ? round((s.t1 - s.t0) / s.dt) : 0, tries = [...new Set([own, s.ns, span, span + 1, span - 1].filter(x => x > 0 && x < 1e8))]; s.H = H; s.read = 0;
        for (const k of tries) { const q = p + H + size1(k), w = await get(q, q + 32); if (q === size || (w.byteLength >= 20 && w.getUint16(0) === v.getUint16(0) && w.getUint8(2) === v.getUint8(2) && g.sets.some(x => x.no === setNo(w))) || (done === g.n - 1 && (first(w) || q + g.trailer * 32 === size))) { s.read = k; break; } }
        s.read = s.read || tries[0] || 0; if (!s.read) { g.lost = done; break; }
      }
      const len = H + size1(s.read), many = fast ? min(s.n, g.n - done) : 1; if (p + len * many > size) { const ok = floor((size - p) / len); done += ok; p += ok * len; g.cut = done; break; }
      if (!fast) { let rl = 0, rp = 0; if (ext) { rl = u24(v, 20) === 0xffffff ? frac(v, 30) : s24(v, 20); rp = u24(v, 23) === 0xffffff ? frac(v, 35) : s24(v, 23); } const ch = v.getUint16(4) === 65535 && ext && g.major === 3 ? u24(v, 41) : bcd(v, 4, 4); out.push({ p: p + H, set: s, ns: s.read, ch, rl, rp, edit: g.major ? v.getUint8(11) : 0, ffid: fileNo(v), rec: g }); }
      p += len * many; done += many;
    }
    g.got = done; g.end = p + (g.cut === undefined && g.lost === undefined ? g.trailer * 32 : 0); return out;
  }

  // The same kind of answer as the SEG-Y reader gives, or null when the file is not SEG-D
  async function identify(src, size, name, FULL = 48e6, MOST = 500) {
    if (size < 96) return null; const whole = size <= FULL; let buf = null, pos = -1;
    const get = async (a, b) => { a = min(a, size); b = min(max(a, b), size); return buf ? new DataView(buf, a, b - a) : new DataView(await src(a, b)); };
    let g = null, tape = null; const top = await get(0, 128), SD = top.byteLength === 128 && /^SD\d\.\d/.test(txt(top, 4, 5));
    // Look first where the standard says, then a little further for files with extra tape wrapping
    for (const p of SD ? [128] : [0, 128]) if ((g = await head(get, p, size))) { pos = p; break; }
    if (!g) for (const p of [4, 8, 12, 16, 24, 32, 132, 136, 140, 144, 152, 160, 164]) if ((g = await head(get, p, size))) { pos = p; g.wrapped = true; break; }
    if (!g) return null; if (SD) tape = { date: txt(top, 39, 11), serial: txt(top, 50, 12), crew: txt(top, 80, 24) };
    if (whole) buf = await src(0, size);
    const res = { name, size, ok: true, issues: [], facts: [] }, add = (level, text, traces) => res.issues.push({ level, text, traces }), fact = (key, label, value, sure = '', from = '', line) => res.facts.push({ key, name: label, value, sure: value ? sure : '', from, line });
    const recs = [g], T = []; let more = false;
    if (!g.mux && !g.wrapped && !g.short) {
      T.push(...await walk(get, g, size, false)); let last = g;
      while (last.cut === undefined && last.lost === undefined && last.end < size) { if (recs.length >= MOST) { more = true; break; } const n = await head(get, last.end, size); if (!n || n.mux) { res.extra = size - last.end; break; } recs.push(n); if (n.short) { n.cut = 0; n.got = 0; break; } const t = await walk(get, n, size, !whole); if (whole) for (const x of t) T.push(x); last = n; }
    }
    // ---------- text in the external and extended headers ----------
    let lines = []; if (g.ec + g.ex && !g.short) { const v = await get(g.ext, min(g.data, g.ext + 64000)), u = new Uint8Array(v.buffer, v.byteOffset, v.byteLength), split = g.ec * 32, parts = [u.slice(split), u.slice(0, split)].filter(p => p.length); for (const p of parts) { const r = Y.readText(p), s = r.lines.join(''); if (r.bad < 0.1 && (s.match(/[A-Za-z0-9]/g) || []).length > 19) { res.text = { code: r.code }; lines = r.lines; if (r.code === 'ASCII' && p.includes(10)) lines = Array.from(p, b => b === 10 ? '\n' : b > 31 && b < 127 ? String.fromCharCode(b) : ' ').join('').split('\n').map(l => l.trimEnd()).filter(Boolean); break; } } }
    if (res.text) res.text.lines = lines;
    // ---------- what it is ----------
    const { major, minor } = g; res.format = major ? `SEG-D rev ${major}.${minor}` : 'SEG-D, first version'; const H = 'main header', from3 = 'general header blocks', inText = (w, d, p) => { const m = lines.length && Y.label(lines, w, d, p); return m || null; };
    fact('format', 'Format', res.format, 'Found', major ? 'second header block' : `${H}; it has no version number`);
    const nums = recs.map(r => r.file), one = recs.length === 1; fact('ffid', one ? 'Field file number' : 'Field file numbers', one ? String(g.file) : `${min(...nums)} to ${max(...nums)}, ${recs.length.toLocaleString('en')}${more ? ' or more' : ''} records`, 'Found', H + (one ? '' : 's'));
    const ln = g.info.line ? null : inText('LINE(?:\\s*(?:NAME|NO|NUMBER|ID))?', true); fact('line', 'Line name', g.info.line || (ln ? ln.value : ''), g.info.line ? 'Found' : 'Likely', g.info.line ? from3 : ln ? 'text in the external header' : major === 3 ? 'its block for a line name is missing or empty' : 'this version has no standard place for it. Try the observer’s log', ln ? ln.line : undefined);
    const ar = g.info.area ? null : inText('SURVEY(?:\\s*NAME)?|AREA|PROSPECT', false, 'AREA|PROSPECT'), area = g.info.area || g.info.job || (ar ? ar.value : ''); fact('area', 'Survey or area', area, g.info.area || g.info.job ? 'Found' : 'Likely', !area ? '' : ar && !g.info.job ? 'text in the external header' : from3, ar && !g.info.job ? ar.line : undefined);
    const seis = g.sets.filter(s => s.type === 1 && s.n), traces = T.filter(t => t.set.type === 1), mine = traces.filter(t => t.rec === g), rls = new Set(mine.filter(t => t.rl || t.rp).map(t => t.rl)), cables = new Set(seis.map(s => s.cable).filter(Boolean));
    let dim = '', sure = 'Possible', why = 'nothing clear in the headers'; if (rls.size > 1) { dim = '3D'; sure = 'Likely'; why = `${rls.size} receiver lines are live in the first record`; } else if (cables.size > 1) { dim = '3D'; sure = 'Likely'; why = `${cables.size} streamer cables in one record`; } else if (rls.size === 1 || cables.size === 1) { dim = '2D'; why = `only one ${rls.size ? 'receiver line' : 'streamer cable'} in the first record; it could also be a small part of a 3D`; }
    fact('dim', '2D or 3D', dim, sure, why);
    const fold = max(0, ...seis.map(s => s.fold)), test = [2, 4, 6].includes(g.kind); fact('stage', 'Processing stage', test ? 'Test record' : 'Raw field records', test ? 'Found' : 'Likely', test ? `${H}, record type` : `SEG-D is a field recording format${RECORD[g.kind] ? `, and the record type is “${RECORD[g.kind].toLowerCase()}”` : ''}${fold > 1 ? `. Each trace is a sum of ${fold} shots or sweeps` : ''}`);
    const when = r => { const year = r.stamp ? r.stamp.getUTCFullYear() : r.yy + (r.yy < 70 ? 2000 : 1900), near = r.stamp && year % 100 !== r.yy ? r.yy + (r.yy < 70 ? 2000 : 1900) : year; return Date.UTC(near, 0, r.day, r.h, r.mi, r.se); }, iso = ms => new Date(ms).toISOString(), t0 = when(g), d0 = g.day ? iso(t0).slice(0, 10) : '', dz = one || !recs[recs.length - 1].day ? d0 : iso(when(recs[recs.length - 1])).slice(0, 10);
    fact('rec', 'Recording date', d0 && dz !== d0 ? `${d0} to ${dz}` : d0, 'Found', d0 ? `${H}, day ${g.day} of year ${String(g.yy).padStart(2, '0')}` : `${H} says day 0`);
    fact('time', 'Recording time', iso(t0).slice(11, 19), 'Found', `${H}${major > 1 ? ', in UTC' : '. The time zone is not stated'}${one ? '' : ', first record'}`);
    const mk = MAKER[g.maker]; fact('maker', 'Recorder', mk || (g.maker ? `Maker code ${g.maker}` : ''), 'Found', mk ? `${H}, maker code ${String(g.maker).padStart(2, '0')}${g.serial ? `, serial ${g.serial}` : ''}` : g.maker ? 'not in the list of makers used here' : `${H} leaves it empty`);
    if (g.info.crew) fact('crew', 'Vessel or crew', g.info.crew, 'Found', from3); else if (tape && tape.crew) fact('crew', 'Vessel or crew', tape.crew, 'Found', 'tape label');
    if (tape) fact('tape', 'Tape', [tape.serial, tape.date].filter(Boolean).join(', '), 'Found', 'tape label');
    const cl = g.info.client ? null : inText('CLIENT|COMPANY|OPERATOR'); if (g.info.client || cl) fact('client', 'Company', g.info.client || cl.value, cl ? 'Likely' : 'Found', cl ? 'text in the external header' : from3, cl ? cl.line : undefined);
    // Navigation text often holds latitude then longitude as plain decimals
    let at = null, atLine; lines.some((l, i) => { const m = /(?:^|[^\d.])(-?\d{1,2}\.\d{4,})\s*[, ]\s*(-?\d{1,3}\.\d{4,})(?![\d.])/.exec(l); if (!m || abs(m[1]) > 90 || abs(m[2]) > 180 || !(+m[1] || +m[2])) return false; at = [+m[1], +m[2]]; atLine = i; return true; });
    if (at) fact('xy', 'Position', `${abs(at[0]).toFixed(5)}° ${at[0] < 0 ? 'S' : 'N'}, ${abs(at[1]).toFixed(5)}° ${at[1] < 0 ? 'W' : 'E'}`, 'Possible', `the first pair of numbers that looks like latitude and longitude in the external header${one ? '' : ', first record'}`, atLine);
    if (g.source) fact('source', 'Source position', `line ${+g.source[0].toFixed(3)}, point ${+g.source[1].toFixed(3)}`, 'Found', `third header block${one ? '' : ', first record'}`);
    const groups = {}; g.sets.forEach(s => { if (s.n) { const k = TYPE[s.type] || 'other'; groups[k] = (groups[k] || 0) + s.n; } }); fact('sets', 'Channels per record', Object.entries(groups).map(([k, c]) => `${c.toLocaleString('en')} ${k}`).join(', '), 'Found', `${plural(g.sets.filter(s => s.n).length, 'channel set')}`);
    const total = recs.reduce((a, r) => a + (r.got || 0), 0), ran = !!T.length; if (ran) fact('traces', 'Traces', total.toLocaleString('en') + (more ? ' or more' : ''), 'Found', whole ? 'counted' : 'worked out from the channel sets');
    const s0 = seis.find(s => s.read) || g.sets.find(s => s.read) || seis[0] || g.sets.find(s => s.n), ns = s0 ? s0.read || s0.ns || 0 : 0, dt = s0 ? s0.dt : g.base, ms = v => +(v / 1000).toFixed(4);
    fact('samples', 'Samples', dt ? `${ns ? `${ns.toLocaleString('en')} per trace, ` : ''}every ${ms(dt)} ms${ns ? `, ${ms(dt * (ns - 1)).toLocaleString('en')} ms long` : g.len > 0 ? `, ${+g.len.toFixed(0)} ms long` : ''}` : '', 'Found', seis.length ? 'channel set header' : H);
    fact('code', 'Numbers stored as', CODE[g.code][1] + (g.mux ? ', multiplexed' : ''), 'Found', `format code ${g.mux ? '00' : '80'}${g.code}`);
    // ---------- checks ----------
    const no = a => a.slice(0, 5).map(t => t.i + 1).join(', ') + (a.length > 5 ? ' and more' : ''), end = recs[recs.length - 1]; T.forEach((t, i) => { t.i = i; });
    if (g.wrapped) add('WARNING', `The main header starts at byte ${pos + 1}, so this file has extra tape wrapping. Only the main header was read, not the traces.`);
    if (g.mux) add('INFO', 'The samples are multiplexed, stored channel by channel at each time. The header was read, but the traces are not drawn or checked here.');
    if (g.short) add('ERROR', 'The file is not complete. It ends inside its own headers.'); else if (end.cut !== undefined) add('ERROR', `The file is not complete. Field file ${end.file} should have ${plural(end.n, 'trace')}, but the file ends after ${end.got.toLocaleString('en')}.`);
    if (end.lost !== undefined) add('ERROR', `The traces could not be followed after trace ${end.got.toLocaleString('en')} of field file ${end.file}. The headers and the data do not agree.`); if (res.extra) add('WARNING', `${plural(res.extra, 'byte')} after the last record could not be understood.`);
    if (test) add('WARNING', `The main header marks this as a test (${RECORD[g.kind].toLowerCase()}), not a normal shot.`); if (!g.day) add('WARNING', 'The recording date is missing.'); if (!seis.length) add('WARNING', 'No channel set is marked as seismic.');
    const twice = nums.filter((f, i) => nums.indexOf(f) < i), gaps = []; nums.forEach((f, i) => { if (i && f > nums[i - 1] + 1) gaps.push(f === nums[i - 1] + 2 ? String(f - 1) : `${nums[i - 1] + 1} to ${f - 1}`); }); const few = a => a.slice(0, 5).join(', ') + (a.length > 5 ? ' and more' : '');
    if (twice.length) add('WARNING', `Field file number ${few([...new Set(twice)])} is used more than once.`); if (gaps.length) add('WARNING', `Field file ${few(gaps)} ${gaps.length > 1 || / /.test(gaps[0]) ? 'are' : 'is'} missing from the sequence.`);
    const back = recs.filter((r, i) => i && r.day && recs[i - 1].day && when(r) < when(recs[i - 1])); if (back.length) add('WARNING', `Field file ${few(back.map(r => r.file))} has an earlier recording time than the one before it.`);
    if (g.stamp && g.day && abs(g.stamp - t0) > 864e5) add('WARNING', `The two recording dates in the headers do not agree: ${d0} and ${iso(+g.stamp).slice(0, 10)}.`);
    const other = T.filter(t => t.ffid !== t.rec.file); if (other.length) add('WARNING', `${plural(other.length, 'trace')} ${other.length === 1 ? 'carries' : 'carry'} a different field file number from the main header.`, other);
    const uneven = seis.filter(s => s.read && s.dt && s.t1 > s.t0 && abs((s.t1 - s.t0) / s.dt - s.read) > 1.5); if (uneven.length) add('WARNING', `Channel set ${uneven[0].no} should be ${ms(uneven[0].t1 - uneven[0].t0)} ms long, but its traces hold ${ms(uneven[0].read * uneven[0].dt)} ms.`);
    const amp = async t => { const v = await get(t.p, t.p + CODE[g.code][0](t.ns)), a = decode(t.rec.code, v, 0, t.ns); if (t.set.scale !== 1) for (let j = 0; j < a.length; j++) a[j] *= t.set.scale; return a; };
    for (const t of traces) { const a = await amp(t); let sq = 0, sum = 0, flat = true; t.odd = 0; for (let j = 0; j < a.length; j++) { if (Number.isFinite(a[j]) && abs(a[j]) < 1e30) { sq += a[j] * a[j]; sum += a[j]; } else t.odd++; if (a[j] !== a[0]) flat = false; } const mean = sum / a.length; t.rms = sqrt(max(0, sq / a.length - mean * mean)); t.shift = !flat && abs(mean) > 10 * t.rms; t.dead = flat; t.where = [t.rl || t.rp ? `receiver line ${+t.rl.toFixed(3)}, point ${+t.rp.toFixed(3)}` : `channel ${t.ch}`, `field file ${t.ffid}`].join(', '); }
    const meant = traces.filter(t => t.dead && (t.edit === 1 || t.edit === 2)), dead = traces.filter(t => t.dead && !meant.includes(t)), odd = traces.filter(t => t.odd), live = traces.filter(t => !t.dead && !t.odd).map(t => t.rms).sort((a, b) => a - b), m = live[live.length >> 1], loud = traces.filter(t => !t.odd && m && t.rms > 50 * m), part = whole || !ran ? '' : ' in the first record';
    if (dead.length) add(dead.length > traces.length * 0.05 ? 'ERROR' : 'WARNING', `${plural(dead.length, 'trace')}${part} ${dead.length === 1 ? 'is' : 'are'} dead. See trace ${no(dead)}.`, dead); if (meant.length) add('INFO', `${plural(meant.length, 'trace')}${part} ${meant.length === 1 ? 'was' : 'were'} zeroed on purpose by the recorder. See trace ${no(meant)}.`, meant);
    const shift = traces.filter(t => t.shift); if (shift.length) add('WARNING', `${plural(shift.length, 'trace')}${part} ${shift.length === 1 ? 'has' : 'have'} a constant offset, far bigger than the signal. See trace ${no(shift)}.`, shift);
    if (loud.length) add('WARNING', `${plural(loud.length, 'trace')}${part} ${loud.length === 1 ? 'is' : 'are'} more than 50 times stronger than normal. See trace ${no(loud)}.`, loud); if (odd.length) add('ERROR', `${plural(odd.length, 'trace')}${part} ${odd.length === 1 ? 'has' : 'have'} impossible values. The format code may be wrong.`, odd);
    if (!major) add('INFO', 'This is the first SEG-D version, from 1975. Its header has no version number.'); if (!whole && ran) add('INFO', 'This is a big file, so only the traces of the first record were checked.'); if (more) add('INFO', `Only the first ${MOST} records were read.`);
    const rank = { ERROR: 0, WARNING: 1, INFO: 2 }; res.issues.sort((a, b) => rank[a.level] - rank[b.level]);
    const thin = s => s.length > 700 ? Array.from({ length: 700 }, (_, i) => s[floor(i * s.length / 700)]) : s, title = r => `Field file ${r.file}, seismic channels`;
    res.around = t => ({ traces: thin(traces.filter(x => x.rec === t.rec)), text: title(t.rec) }); const show = mine.length ? mine : traces;
    return Object.assign(res, { raw: true, lines, ns, dt, n: total, view: thin(show), shown: title(g), checked: traces.length, amp: traces.length ? amp : null });
  }

  // ---------- made-up samples ----------
  function write({ major = 2, minor = 1, code = 58, dt = 4000, ns, file, yy, day, time = [8, 15, 30], maker = 13, kind = 8, sets, source, blocks = {}, ext = '', trailer = 0, wide = major ? 1 : 0, mp = 0 }) {
    const r3 = major === 3, L = r3 ? 96 : 32, names = Object.entries(blocks), gh = !major ? 0 : r3 ? 2 + names.length : source ? 2 : 1, ex = ceil(ext.length / 32), hd = 32 * (1 + gh) + sets.length * L + ex * 32, B = CODE[code][0](ns), H = 20 + 32 * wide, n = sets.reduce((a, s) => a + s.traces.length, 0), buf = new ArrayBuffer(hd + n * (H + B) + trailer * 32), v = new DataView(buf);
    const put = (o, x, d) => { for (let i = d - 1; i >= 0; i--) { const q = o + (i >> 1); v.setUint8(q, i % 2 ? (v.getUint8(q) & 240) | x % 10 : (v.getUint8(q) & 15) | (x % 10) << 4); x = floor(x / 10); } }, p24 = (o, x) => { v.setUint8(o, x >> 16 & 255); v.setUint16(o + 1, x & 65535); }, str = (o, s, k) => { for (let i = 0; i < k; i++) v.setUint8(o + i, i < s.length ? s.charCodeAt(i) : 32); };
    const big = file > 9999; if (big) v.setUint16(0, 65535); else put(0, file, 4); put(2, 8000 + code, 4); put(10, yy, 2); put(12, day % 100, 2); v.setUint8(11, gh << 4 | floor(day / 100)); time.forEach((x, i) => put(13 + i, x, 2)); put(16, maker, 2); put(17, 4021, 4); v.setUint8(22, dt / 62.5); v.setUint8(25, kind << 4 | 15); v.setUint8(26, 255); put(27, 1, 2); put(28, sets.length, 2); put(31, ex, 2);
    if (major) { p24(32, file); v.setUint8(42, major); v.setUint8(43, minor); if (r3) { v.setUint32(44, trailer); v.setUint32(48, ns * dt); v.setUint8(63, 2); const us = (Date.UTC((yy < 70 ? 2000 : 1900) + yy, 0, day, ...time) - Date.UTC(1980, 0, 6)) * 1000; v.setInt32(64, floor(us / 4294967296)); v.setUint32(68, us % 4294967296); v.setUint8(95, 3); names.forEach(([t, s], i) => { const o = 96 + i * 32; str(o, s, 31); v.setUint8(o + 31, +t); }); } else { v.setUint16(44, trailer); p24(46, ns * dt / 1000); v.setUint8(50, 2); if (source) { p24(64 + 3, source[0]); p24(64 + 8, source[1]); v.setUint8(64 + 18, 3); v.setUint8(64 + 19, 1); } } }
    sets.forEach((s, i) => { const o = 32 * (1 + gh) + i * L; put(o, 1, 2); if (r3) { v.setUint16(o + 1, i + 1); v.setUint8(o + 3, s.type << 4); v.setInt32(o + 8, ns * dt); v.setUint32(o + 12, ns); v.setFloat32(o + 16, 1); p24(o + 20, s.traces.length); p24(o + 23, dt); v.setUint8(o + 27, wide); v.setUint8(o + 29, 1); v.setUint8(o + 30, s.cable || 0); v.setUint8(o + 31, 48); v.setUint8(o + 63, 49); v.setUint8(o + 95, 50); } else { put(o + 1, i + 1, 2); v.setUint16(o + 4, ns * dt / 2000); v.setUint8(o + 7, mp); put(o + 8, s.traces.length, 4); v.setUint8(o + 10, s.type << 4); if (major) { v.setUint8(o + 28, wide); v.setUint8(o + 29, 1); v.setUint8(o + 30, s.cable || 0); } } });
    str(hd - ex * 32, ext, ex * 32); let p = hd;
    sets.forEach((s, i) => s.traces.forEach((t, k) => { if (big) { v.setUint16(p, 65535); p24(p + 17, file); } else put(p, file, 4); put(p + 2, 1, 2); put(p + 3, i + 1, 2); put(p + 4, k + 1, 4); v.setUint8(p + 9, wide); v.setUint8(p + 11, t.edit || 0); if (wide) { p24(p + 20, t.rl || 0); p24(p + 23, t.rp || 0); if (r3) { v.setUint32(p + 44, ns); v.setUint8(p + 51, 64); } else p24(p + 27, ns); } p += H;
      for (let j = 0; j < ns; j++) { const x = t.data[j] || 0; if (code === 58) v.setFloat32(p + j * 4, x); else if (code === 48) v.setUint32(p + j * 4, Y.toIbm(x)); else if (code === 38) v.setInt32(p + j * 4, round(x)); else if (code === 36) p24(p + j * 3, round(x) & 0xffffff); } p += B; }));
    return buf;
  }
  const SAMPLES = [['Demo field records', 'demo_field_0042.segd', () => {
    let s = 41; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5, ns = 500, parts = [[1042, 0], [1043, 1], [1045, 2]].map(([file, k]) => {
      const aux = Array.from({ length: 2 }, (_, a) => { const data = new Float32Array(ns); Y.wave(data, 8 + a * 14, 40, 3); return { data }; }), seis = [];
      for (let l = 0; l < 4; l++) for (let c = 0; c < 48; c++) { const off = sqrt(((c - 14 - k * 2) * 50) ** 2 + (l * 200 - 260) ** 2), data = new Float32Array(ns), t = z => sqrt(z * z + (off / 2400 / 0.004) ** 2), roll = !l && c < 2; if (!roll && !(k === 1 && l === 2 && c === 20)) { Y.wave(data, off / 1800 / 0.004 + 6, 30, 2.4); [95, 160, 215, 290, 370].forEach((z, i) => Y.wave(data, t(z), 9 - i)); for (let j = 0; j < ns; j++) data[j] += rnd() * 2.6; } seis.push({ rl: 201 + l, rp: 1001 + c, edit: roll ? 1 : 0, data }); }
      return write({ ns, file, yy: 11, day: 73, time: [8, 15 + k * 3, 30], source: [507, 2100 + k * 2], sets: [{ type: 7, traces: aux }, { type: 1, traces: seis }], ext: 'CLIENT: DEMO COMPANY   MADE-UP DATA, NOT A REAL SURVEY'.padEnd(80) + 'AREA: DEMO LAND 3D     LINE: DEMO-SL-507'.padEnd(80) });
    }), out = new Uint8Array(parts.reduce((a, b) => a + b.byteLength, 0)); let o = 0; for (const p of parts) { out.set(new Uint8Array(p), o); o += p.byteLength; } return out.buffer;
  }]];
  const api = { identify, decode, write, SAMPLES };
  if (typeof module !== 'undefined') module.exports = api; else root.Segd = api;
})(this);
