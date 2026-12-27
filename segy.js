// Reads SEG-Y files and says what they are, from the public SEG-Y standard only. No drawing here.
(function (root) {
  'use strict';
  const { abs, min, max, round, floor, sqrt } = Math;
  // ---------- numbers and text ----------
  const BYTES = { 1: 4, 2: 4, 3: 2, 4: 4, 5: 4, 6: 8, 7: 3, 8: 1, 9: 8, 10: 4, 11: 2, 12: 8, 15: 3, 16: 1 };
  const KIND = { 1: 'IBM float, 4 bytes', 2: 'Integer, 4 bytes', 3: 'Integer, 2 bytes', 4: 'Fixed point with gain, 4 bytes', 5: 'IEEE float, 4 bytes', 6: 'IEEE float, 8 bytes', 7: 'Integer, 3 bytes', 8: 'Integer, 1 byte', 9: 'Integer, 8 bytes', 10: 'Positive integer, 4 bytes', 11: 'Positive integer, 2 bytes', 12: 'Positive integer, 8 bytes', 15: 'Positive integer, 3 bytes', 16: 'Positive integer, 1 byte' };
  const ibm = u => { const m = u & 0xffffff; return m ? (u >>> 31 ? -1 : 1) * m * 2 ** (4 * ((u >>> 24 & 127) - 64) - 24) : 0; };
  function toIbm(v) { if (!v) return 0; const s = v < 0 ? 0x80000000 : 0; v = abs(v); let e = 64; while (v >= 1) { v /= 16; e++; } while (v < 1 / 16) { v *= 16; e--; } return (s | e << 24 | min(0xffffff, round(v * 0x1000000))) >>> 0; }
  const GET = {
    1: (d, o, l) => ibm(d.getUint32(o, l)), 2: (d, o, l) => d.getInt32(o, l), 3: (d, o, l) => d.getInt16(o, l), 5: (d, o, l) => d.getFloat32(o, l), 6: (d, o, l) => d.getFloat64(o, l),
    8: (d, o) => d.getInt8(o), 10: (d, o, l) => d.getUint32(o, l), 11: (d, o, l) => d.getUint16(o, l), 16: (d, o) => d.getUint8(o),
  };
  const E2A = new Array(256).fill('\uFFFD'); E2A[0] = E2A[0x40] = E2A[5] = E2A[0x15] = E2A[0x25] = E2A[0x0d] = ' ';
  [['ABCDEFGHI', 0xc1], ['JKLMNOPQR', 0xd1], ['STUVWXYZ', 0xe2], ['abcdefghi', 0x81], ['jklmnopqr', 0x91], ['stuvwxyz', 0xa2], ['0123456789', 0xf0], ['.<(+|&', 0x4b], ['!$*);^-/', 0x5a], [',%_>?', 0x6b], ['`:#@\'="', 0x79], ['[]', 0xba], ['{', 0xc0], ['}', 0xd0], ['\\', 0xe0], ['~', 0xa1]].forEach(([s, o]) => [...s].forEach((c, i) => { E2A[o + i] = c; }));
  const A2E = Object.fromEntries(E2A.map((c, i) => [c, i])); A2E[' '] = 0x40;
  const ascii = b => b === 0 || b === 9 || b === 10 || b === 13 ? ' ' : b > 31 && b < 127 ? String.fromCharCode(b) : '\uFFFD';
  // The text header may be EBCDIC or ASCII. Take the reading with fewer unreadable characters.
  function readText(u8) {
    const read = f => Array.from(u8, f).join(''), bad = s => (s.match(/\uFFFD/g) || []).length / s.length;
    const a = read(ascii), e = read(b => E2A[b]), letters = s => (s.match(/[A-Za-z0-9 ]/g) || []).length;
    const useA = bad(a) < bad(e) || (bad(a) === bad(e) && letters(a) >= letters(e)), s = useA ? a : e;
    return { lines: s.match(/[^]{1,80}/g), code: useA ? 'ASCII' : 'EBCDIC', bad: bad(s) };
  }
  // ---------- what the text header says ----------
  const strip = l => l.replace(/^C\s{0,2}\d{1,2}(?=\D|$)[.:]?/, '   ').replace(/\s+$/, '');
  const NOT = /^(AREA|MAP|ID|RANGE|SPACING|INTERVAL|DIRECTION|PREFIX|NUMBERS?|BYTES?|FROM|LOCATION|KM|LENGTH|IN|NAME|NO|CREW|COMPANY|CLIENT|REEL|DAY|OF|TYPE|SURVEY)$/i;
  function label(lines, word, digits, plain = word) {
    const withSign = new RegExp(`(?:^|[^A-Z\\-])(?<!\\bIN |\\bCROSS |\\bX)(?:${word})\\s*[:=#]\\s*(\\S.*?)(?=\\s{2,}|\\s+[A-Z][A-Z ./]{1,18}[:=]|[,;]|$)`, 'i');
    const bare = new RegExp(`(?:^|[^A-Z\\-])(?<!\\bIN |\\bCROSS |\\bX)(?:${plain})\\.?\\s+([A-Z0-9][\\w\\-/.]*)`, 'i');
    for (let i = 0; i < lines.length; i++) { const m = withSign.exec(lines[i]); if (m && !NOT.test(m[1])) return { value: m[1].trim(), line: i }; }
    for (let i = 0; i < lines.length; i++) { const m = bare.exec(lines[i]); if (m && !NOT.test(m[1]) && (!digits || /\d/.test(m[1])) && !/^[23]-?D$/i.test(m[1])) return { value: m[1].trim(), line: i }; }
    return null;
  }
  const MON = 'JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC';
  const DATE = new RegExp(`\\b(\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[-/. ](?:(?:${MON})[A-Z]*|\\d{1,2})[-/. ,]+\\d{2,4}|(?:${MON})[A-Z]*[-/. ,]+(?:\\d{1,2}[ ,]+)?\\d{4})\\b`, 'gi');
  // Some old reel numbers are the date and time the tape was written, as YYMMDDhhmmss. Trust that only if the year and day on the same line agree.
  function reel(lines) {
    for (let i = 0; i < lines.length; i++) { const m = /REEL\s*(?:NO|NUMBER)?\.?\s*[:=]?\s*(\d\d)(\d\d)(\d\d)\d{6}\b.*?DAY-?\s*START OF REEL\s+(\d{1,3}).*?YEAR\s+(\d{4})/i.exec(lines[i]); if (m && m[5].slice(2) === m[1] && +m[4] === +m[3] && +m[2] > 0 && +m[2] < 13) return { value: `${m[5]}-${m[2]}-${m[3]}`, line: i }; }
    return null;
  }
  // A text header may say that some bytes hold something other than the standard
  function otherUse(lines, lo, hi, ok) {
    for (let i = 0; i < lines.length; i++) for (const m of lines[i].matchAll(/BYTES?\s*(\d{1,3})\s*(?:-|TO)\s*(\d{1,3})\s*[:=]\s*(.*?)(?=\s{3,}|BYTES?\s*\d|$)/gi)) if (+m[1] <= hi && +m[2] >= lo && m[3] && !ok.test(m[3])) return i;
    return -1;
  }
  // Each date belongs to the last clue word written before it on its line
  function dates(lines) {
    const out = {};
    lines.forEach((l, i) => { for (const m of l.matchAll(DATE)) {
      const clue = [...l.slice(0, m.index).matchAll(/RECORD|ACQUI|\bSHOT\b|PROCESS|CREAT|OUTPUT|\bRUN\b|WRITTEN|REPROC|\bDATE\b/gi)].pop(); if (!clue) continue;
      const k = /RECORD|ACQUI|SHOT/i.test(clue[0]) || (/DATE/i.test(clue[0]) && /RECORD|ACQUI|SHOT/i.test(l.slice(0, m.index)) && !/PROCESS|CREAT|OUTPUT|RUN|WRITTEN/i.test(l.slice(0, m.index))) ? 'rec' : 'run';
      out[k] = out[k] || { value: m[1], line: i };
    } });
    return out;
  }
  function stageWords(lines) {
    const hit = (re, not) => { for (let i = 0; i < lines.length; i++) { const l = not ? lines[i].replace(not, ' ') : lines[i], m = re.exec(l); if (m) return { word: m[0].trim(), line: i }; } return null; };
    const noMig = /\b(UN-?MIGRATED|(NO|NOT|WITHOUT|BEFORE|PRIOR TO|PRE)[- ]+(MIGRATION|MIGRATED|MIG)|MIGRATION\s*[:=]?\s*(NONE|NO|N\/A))\b/gi;
    return {
      none: hit(noMig),
      mig: hit(/\b(PSTM|PSDM|RTM|KIRCHHOFF|(PRE|POST)-?\s?STACK (TIME|DEPTH) MIGRATION|MIGRATED|MIGRATION|MIG)\b/i, noMig),
      depth: hit(/\b(PSDM|RTM|DEPTH MIGRATION|DEPTH MIGRATED)\b/i, noMig),
      stack: hit(/\b(STACK(ED)?|STK)\b/i, /\b(PRE|POST|BEFORE|UN)[- ]?STACK(ED)?\b|\bSTACK(ING)? VELOCIT\w+/gi),
      raw: hit(/\b(RAW|UNPROCESSED|FIELD (RECORDS?|DATA|TAPES?)|SHOT (RECORDS?|GATHERS?))\b/i),
      gather: hit(/\b((CDP|CMP|CRP|CIP|NMO|IMAGE|ANGLE|OFFSET)[- ]GATHERS?|GATHERS?)\b/i),
    };
  }
  // ---------- reading the file ----------
  const plural = (n, a, b) => `${n.toLocaleString('en')} ${n === 1 ? a : b || a + 's'}`;
  function other(u8, name) {
    const s = String.fromCharCode(...u8.slice(0, 200)), code = u8.length > 4 ? (u8[2] >> 4) * 1000 + (u8[2] & 15) * 100 + (u8[3] >> 4) * 10 + (u8[3] & 15) : 0;
    if (/^\s*(#.*\n\s*)*~V/i.test(s)) return 'Looks like a LAS well log, not seismic';
    if (/^.{4}V\d\.\d\dRECORD/s.test(s)) return 'Looks like a DLIS well log, not seismic';
    if (s.startsWith('PK')) return 'This is a ZIP file. Unzip it first'; if (s.startsWith('%PDF')) return 'This is a PDF';
    if (u8[0] === 0x55 && u8[1] === 0x3a || u8[0] === 0x3a && u8[1] === 0x55) return 'Looks like SEG-2, not read here yet';
    if ([15, 22, 24, 36, 38, 42, 44, 48, 58].includes(code - 8000) || ([15, 22, 24, 36, 38, 42, 44, 48, 58].includes(code) && /seg-?d|\.sgd/i.test(name))) return `Looks like SEG-D (format code ${String(code).padStart(4, '0')}), but its main header could not be read`;
    return 'Unknown or proprietary format';
  }
  const uniq = a => new Set(a).size, span = a => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
  const mid = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

  // src(a, b) gives the bytes from a to b. FULL is the largest file read from end to end.
  async function identify(src, size, name, FULL = 48e6) {
    const u8 = new Uint8Array(await src(0, min(size, 128 + 3600))), res = { name, size, ok: false, issues: [], facts: [] };
    const label0 = u8.length > 137 && /^SY\d\.\d/.test(String.fromCharCode(...u8.slice(4, 9))) ? 128 : 0;
    const fail = why => { res.format = why; res.issues.push({ level: 'ERROR', text: why + '.' }); return res; };
    if (size < 3840) return fail(size ? other(u8, name) : 'The file is empty');
    const d = new DataView(u8.buffer, u8.byteOffset + label0), bin = (b, le) => d.getInt16(b - 1, le), big = d.getUint32(3296) === 16909060, small = d.getUint32(3296, true) === 16909060;
    const good = le => !!BYTES[bin(3225, le)];
    const le = small || (!big && !good(false) && good(true)); if (!good(le)) return fail(other(u8, name));
    const text = readText(u8.slice(label0, label0 + 3200)), code = bin(3225, le), bps = BYTES[code], swap = le && !u8[label0 + 3500] && u8[label0 + 3501] < 3, major = u8[label0 + 3500 + swap], minor = u8[label0 + 3501 - swap];
    // Random files can pass the checks above, so also ask for a readable header or a known revision
    if (text.bad > 0.3 && !(major <= 2 && d.getUint16(3216, le) >= 100 && d.getUint16(3216, le) <= 20000 && d.getUint16(3220, le) > 9)) return fail(other(u8, name));
    const lines = text.lines.map(strip), filled = lines.join('').replace(/[\s\uFFFD]/g, '').length, add = (level, t, traces) => res.issues.push({ level, text: t, traces });
    let ext = major ? max(0, bin(3505, le)) : 0; const more = major >= 2 ? d.getInt32(3506, le) : 0;
    if (major && bin(3505, le) < 0) { for (let i = 0; i < 50; i++) { const o = label0 + 3600 + i * 3200; if (o + 3200 > size) break; if (/SEG:\s*END\s*TEXT/i.test(readText(new Uint8Array(await src(o, o + 3200))).lines.join(''))) { ext = i + 1; break; } } }
    let start = label0 + 3600 + ext * 3200; if (start + 240 > size) { ext = 0; start = label0 + 3600; }
    const h0 = new DataView(await src(start, start + 240)); let ns = d.getUint16(3220, le) || (major >= 2 ? d.getUint32(3268, le) : 0); const nsHead = ns; ns = ns || h0.getUint16(114, le);
    const dtBin = d.getUint16(3216, le), dt = dtBin || h0.getUint16(116, le), sort = bin(3229, le), jobLine = d.getInt32(3204, le);
    if (!ns) return fail('SEG-Y, but the number of samples is missing everywhere, so the traces cannot be read');
    // Version 2 files may carry extra headers in front of every trace
    const wide = 240 * (1 + max(0, more)), H = more > 0 && more < 100 && (size - start) % (wide + ns * bps) === 0 ? wide : 240; if (more > 0 && H === 240) add('WARNING', 'This file says it has extra trace headers, but they do not fit its size, so the traces may be read wrongly.');
    const len = H + ns * bps, whole = size <= FULL, buf = whole ? await src(0, size) : null;
    let n = floor((size - start) / len), left = (size - start) % len, at = i => start + i * len, count = () => ns, offs = null;
    // Traces of different lengths: accept that only if walking from trace to trace lands exactly on the end of the file
    if (left && whole && H === 240) { const v = new DataView(buf), o = [], c = []; let p = start; while (p + 240 <= size) { const k = v.getUint16(p + 114, le); if (!k) break; o.push(p); c.push(k); p += 240 + k * bps; } if (p === size) { offs = o; n = o.length; left = 0; at = i => o[i]; count = i => c[i]; } }
    if (!n) { return fail('SEG-Y headers, but no complete trace after them'); }
    let list = []; if (whole) for (let i = 0; i < n; i++) list.push(i); else { const s = new Set(); for (let i = 0; i < min(n, 400); i++) s.add(i); for (let i = 0; i < 1200; i++) s.add(floor(i * (n - 1) / 1199)); list = [...s].sort((a, b) => a - b); }
    const T = []; const sample = GET[code];
    const readTrace = async i => { const a = at(i), b = a + H + count(i) * bps; return whole ? new DataView(buf, a, b - a) : new DataView(await src(a, b)); };
    for (let k = 0; k < list.length; k += 60) for (const [v, i] of await Promise.all(list.slice(k, k + 60).map(async i => [await readTrace(i), i]))) {
      const g = b => v.getInt32(b - 1, le), sc = v.getInt16(70, le), f = sc > 0 ? sc : sc < 0 ? -1 / sc : 1; let sq = 0, odd = 0, c = count(i), first = 0, flat = true;
      if (sample) for (let j = 0; j < c; j++) { const x = sample(v, H + j * bps, le); if (!Number.isFinite(x) || abs(x) > 1e30) odd++; else sq += x * x; if (!j) first = x; else if (x !== first) flat = false; }
      T.push({ i, ffid: g(9), cdp: g(21), kind: v.getInt16(28, le), off: g(37), sx: g(73) * f, sy: g(77) * f, ns: v.getUint16(114, le), dt: v.getUint16(116, le), year: v.getInt16(156, le), day: v.getInt16(158, le), x: g(181) * f, y: g(185) * f, il: g(189), xl: g(193), rms: sqrt(sq / c), odd, dead: !!sample && flat });
    }
    // ---------- layout ----------
    const xyUsed = otherUse(lines, 181, 188, /\b(X|Y|COORD\w*|EAST\w*|NORTH\w*|CDP|LAT\w*|LON\w*)\b(?!.*THIS TRACE)/i), ixUsed = otherUse(lines, 189, 196, /LINE|TRACE|IL|XL/i);
    if (xyUsed >= 0) { T.forEach(t => { t.x = t.y = 0; }); add('INFO', `Bytes 181 to 188 are not coordinates in this file. Text header line C${xyUsed + 1} gives them another use.`); }
    if (ixUsed >= 0) { T.forEach(t => { t.il = t.xl = 0; }); add('INFO', `Bytes 189 to 196 are not inline and crossline in this file. Text header line C${ixUsed + 1} gives them another use.`); }
    const some = f => T.some(f), offsets = uniq(T.map(t => t.off)), pre = offsets > 3 || (sort === 1 || sort === 5) && uniq(T.map(t => t.ffid)) < T.length / 3, post = !pre && (sort === 4 || uniq(T.map(t => t.cdp)) > T.length * 0.9 || uniq(T.map(t => t.il + ',' + t.xl)) > T.length * 0.9);
    let where = '189 and 193', il = T.map(t => t.il), xl = T.map(t => t.xl);
    if (!some(t => t.il) && !some(t => t.xl) && !pre && uniq(T.map(t => t.ffid)) > 1 && uniq(T.map(t => t.cdp)) > 1 && uniq(T.map(t => t.cdp)) < T.length * 0.7 && uniq(T.map(t => t.ffid + ',' + t.cdp)) > T.length * 0.95) { il = T.map(t => t.ffid); xl = T.map(t => t.cdp); where = '9 and 21'; add('INFO', 'Inline and crossline are empty in the standard place, but bytes 9 and 21 look like them, so those are used here.'); }
    T.forEach((t, k) => { t.il = il[k]; t.xl = xl[k]; });
    const nIl = uniq(il), nXl = uniq(xl), has = nIl > 1 || nXl > 1 || (il[0] && xl[0]);
    const says = r => { const i = lines.findIndex(l => r.test(l)); return i < 0 ? null : i; }, s3 = says(/\b3-?\s?D\b/i), s2 = says(/\b2-?\s?D\b/i), C = i => `text header line C${i + 1}`;
    const fact = (key, name, value, sure, from, line) => res.facts.push({ key, name, value, sure, from, line });
    // ---------- what it is ----------
    res.ok = true; res.format = `SEG-Y${major ? ` rev ${major}${minor >= 16 ? '.' + (minor >> 4) : minor ? '.' + minor : ''}` : ', 1975 version or not stated'}`;
    fact('format', 'Format', res.format, 'Found', major ? 'main header, byte 3501' : 'layout of the file; no version number in it');
    const ln = label(lines, 'LINE(?:\\s*(?:NAME|NO|NUMBER|ID))?', true);
    if (ln) fact('line', 'Line name', ln.value, 'Found', C(ln.line), ln.line); else if (jobLine > 0 && jobLine < 1e8) fact('line', 'Line name', String(jobLine), 'Likely', 'line number in the main header'); else fact('line', 'Line name', '', '', 'try the file name, or the paper label');
    const ar = label(lines, 'SURVEY(?:\\s*NAME)?|AREA|PROSPECT|PROJECT|FIELD(?:\\s*NAME)?|BLOCK', false, 'AREA|PROSPECT|(?:SURVEY|FIELD)\\s*NAME'); fact('area', 'Survey or area', ar ? ar.value : '', ar ? 'Found' : '', ar ? C(ar.line) : '', ar && ar.line);
    let dim = '', sure = '', from = '', dl = null;
    if (nIl > 1 && nXl > 1) { dim = '3D'; sure = where[0] === '1' ? 'Likely' : 'Possible'; from = `${plural(nIl, 'inline')} and ${plural(nXl, 'crossline')} in bytes ${where}`; if (s3 !== null) sure = 'Found', from += `, and ${C(s3)}`, dl = s3; }
    else if (s3 !== null && s2 === null) { dim = '3D'; sure = 'Likely'; from = C(s3) + (nIl === 1 && nXl > 1 ? ', this file holds one inline' : ''); dl = s3; }
    else if (s2 !== null && s3 === null) { dim = '2D'; sure = 'Likely'; from = C(s2) + (post ? ', and traces in a single row' : ''); if (post) sure = 'Found'; dl = s2; }
    else if (post) { dim = '2D'; sure = 'Possible'; from = 'traces in a single row; it could also be one line taken from a 3D'; }
    fact('dim', '2D or 3D', dim, sure, from || 'nothing clear in the headers', dl);
    const w = stageWords(lines); let st = '', by = null;
    if (w.mig) { by = w.mig; st = pre ? 'Migrated gathers' : 'Migrated'; const l = lines[w.mig.line], k = /\b(PSTM|PSDM|RTM)\b/i.exec(l), p = /PRE-?\s?STACK (TIME|DEPTH) MIGRATION/i.exec(l); if (k || p) st += ` (${k ? k[0].toUpperCase() : /TIME/i.test(p[1]) ? 'PSTM' : 'PSDM'})`; else if (w.depth) st += ' (depth)'; }
    else if (pre) { by = w.raw || w.gather; st = w.raw || (!w.gather && (sort === 1 || sort === 5)) ? 'Raw field records' : 'Gathers, before stack'; }
    else if (w.stack || sort === 4) { by = w.none || w.stack; st = w.none ? 'Stack, not migrated' : 'Stack, migration not stated'; }
    else if (w.raw && !post) { by = w.raw; st = 'Raw field records'; }
    const lay = pre ? (sort === 1 ? 'main header says as recorded, and ' : '') + 'many offsets in the trace headers' : sort === 4 ? 'main header says stacked' : post ? 'one trace at each position' : '';
    fact('stage', 'Processing stage', st, !st ? '' : by && lay ? 'Likely' : 'Possible', st ? [by && `“${by.word}” in ${C(by.line)}`, lay].filter(Boolean).join(', and ') : 'nothing clear in the headers', by && by.line);
    const dd = dates(lines), t0 = T.find(t => t.year > 0 && t.day > 0 && t.day < 367); let yr = t0 && t0.year; if (yr < 100) yr += yr < 50 ? 2000 : 1900;
    if (t0 && yr >= 1950 && yr <= 2100) { const day = new Date(Date.UTC(yr, 0, t0.day)); fact('rec', 'Recording date', day.toISOString().slice(0, 10), 'Found', `trace headers, day ${t0.day} of ${yr}`); }
    else fact('rec', 'Recording date', dd.rec ? dd.rec.value : '', dd.rec ? 'Found' : '', dd.rec ? C(dd.rec.line) + ', as written' : '', dd.rec && dd.rec.line);
    const rl = !dd.run && reel(lines); if (rl) fact('run', 'Processing or run date', rl.value, 'Likely', `the reel number in ${C(rl.line)}, which looks like the date the tape was written`, rl.line);
    else fact('run', 'Processing or run date', dd.run ? dd.run.value : '', dd.run ? 'Found' : '', dd.run ? C(dd.run.line) + ', as written' : '', dd.run && dd.run.line);
    const cl = label(lines, 'CLIENT|COMPANY|OPERATOR'), crs = says(/\b(WGS ?-?84|UTM|KERTAU|TIMBALAI|GDM ?2000|NAD ?(27|83)|ED ?50|GDA ?(94|2020)|EPSG)\b/i);
    if (cl) fact('client', 'Company', cl.value, 'Found', C(cl.line), cl.line);
    fact('traces', 'Traces', n.toLocaleString('en'), 'Found', whole ? 'counted' : 'worked out from the file size');
    const ms = v => +(v / 1000).toFixed(3); res.depth = !!w.depth;
    fact('samples', 'Samples', `${ns.toLocaleString('en')} per trace, every ${ms(dt)} ms, ${ms(dt * (ns - 1)).toLocaleString('en')} ms long`, 'Found', (dtBin ? 'main header' : 'first trace') + (w.depth ? '. This looks like depth data, so ms may really mean metres or feet' : ''));
    fact('code', 'Numbers stored as', KIND[code] + (le ? ', bytes in reverse order' : ''), 'Found', `format code ${code}`);
    if (has) { const a = span(il), b = span(xl); fact('grid', 'Inline and crossline', `${a[0]} to ${a[1]}, ${b[0]} to ${b[1]}`, whole ? 'Found' : 'Likely', `bytes ${where}` + (whole ? '' : ', from the traces checked')); }
    const real = (x, y) => some(t => t[x]) && some(t => t[y]), useS = !real('x', 'y') && real('sx', 'sy'); if (!useS && !real('x', 'y')) T.forEach(t => { t.x = t.y = 0; }); const P = T.map(t => useS ? [t.sx, t.sy] : [t.x, t.y]), set = P.filter(p => p[0] || p[1]);
    if (set.length) { const a = span(set.map(p => p[0])), b = span(set.map(p => p[1])), r = v => v.toFixed(abs(v) > 1000 ? 0 : 4); fact('xy', 'Coordinates', `X ${r(a[0])} to ${r(a[1])}, Y ${r(b[0])} to ${r(b[1])}`, 'Found', `bytes ${useS ? '73 and 77 (source)' : '181 and 185'}` + (crs !== null ? `. Map system: see ${C(crs)}` : '. No map system named in the text header'), crs); }
    // ---------- checks ----------
    const share = whole ? '' : ` of the ${T.length.toLocaleString('en')} checked`, no = a => a.slice(0, 5).map(t => t.i + 1).join(', ') + (a.length > 5 ? ' and more' : '');
    if (!offs && left) add('ERROR', whole ? `The file is not complete. It ends partway through trace ${n + 1}.` : 'The file size does not fit a whole number of traces. It is cut short, or the traces have different lengths.');
    if (text.bad > 0.05) add('WARNING', 'Parts of the text header cannot be read.'); if (filled < 200) add('WARNING', filled < 20 ? 'The text header is empty.' : 'The text header is almost empty, so the file does not describe itself.');
    if (!dt) add('ERROR', 'The sample interval is missing.'); else if (!dtBin) add('WARNING', 'The sample interval is missing from the main header. The one in the first trace is used.');
    if (!nsHead) add('WARNING', 'The number of samples is missing from the main header. The one in the first trace is used.');
    const badDt = T.filter(t => t.dt && dtBin && t.dt !== dtBin); if (badDt.length) add('WARNING', `${plural(badDt.length, 'trace')}${share} say the sample interval is ${ms(badDt[0].dt)} ms. The main header says ${ms(dtBin)} ms.`, badDt);
    if (offs) add('INFO', 'The traces have different lengths.'); else { const b = T.filter(t => t.ns && t.ns !== ns); if (b.length) add('WARNING', `${plural(b.length, 'trace')}${share} give a different number of samples from the main header.`, b); }
    lines.some((l, i) => { const m = /SAMPLE\s*(?:INTERVAL|RATE|INT)\.?\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(MS|MSEC|MILLI\w*|US|MICRO\w*)?/i.exec(l); if (!m) return false; const v = +m[1] * (/^(US|MICRO)/i.test(m[2] || '') || (!m[2] && +m[1] >= 100) ? 1 : 1000); if (dt && abs(v - dt) > 1) add('WARNING', `The text header (line C${i + 1}) says ${ms(v)} ms between samples. The main header says ${ms(dt)} ms.`); return true; });
    lines.some((l, i) => { const m = /BYTES\s*\/\s*SAMPLE\s*[:=]?\s*(\d)\b/i.exec(l); if (!m) return false; if (+m[1] !== bps) add('WARNING', `The text header (line C${i + 1}) says ${m[1]} bytes per sample. The main header says ${bps}${offs || !left ? ', and that fits the file size' : ''}.`); return true; });
    if (dim === '3D' && !has) add('WARNING', 'Inline and crossline numbers are missing from bytes 189 and 193.');
    if (dim === '2D' && nIl > 1 && nXl > 1) add('WARNING', 'The text header says 2D, but the trace numbering looks like 3D.');
    if (whole && post) { const seen = new Map(), rep = []; for (const t of T) { const k = dim === '3D' && has ? t.il + ',' + t.xl : t.cdp || (has ? t.il + ',' + t.xl : ''); if (k === '') continue; if (seen.has(k)) rep.push(t); else seen.set(k, 1); } if (rep.length) add('WARNING', `${plural(rep.length, 'position')} ${rep.length === 1 ? 'is' : 'are'} used more than once. See trace ${no(rep)}.`, rep);
      if (dim === '3D' && nIl > 1 && nXl > 1) { const step = a => { const s = [...new Set(a)].sort((x, y) => x - y); let m = Infinity; for (let i = 1; i < s.length; i++) m = min(m, s[i] - s[i - 1]); return m; }, a = span(il), b = span(xl), full = ((a[1] - a[0]) / step(il) + 1) * ((b[1] - b[0]) / step(xl) + 1), gap = full - seen.size; if (gap > 0 && full < 1e9) add('INFO', `${plural(gap, 'position')} in the grid ${gap === 1 ? 'has' : 'have'} no trace. That is normal if the survey is not a rectangle.`); } }
    if (!set.length) add('WARNING', 'There are no coordinates, so the data cannot be placed on a map.'); else if (set.length < P.length) add('WARNING', `${plural(P.length - set.length, 'trace')}${share} ${P.length - set.length === 1 ? 'has' : 'have'} no coordinates.`, T.filter((t, k) => !P[k][0] && !P[k][1]));
    if (dim === '2D' && whole && post && set.length > 9) { const step = P.map((p, i) => i && (p[0] || p[1]) && (P[i - 1][0] || P[i - 1][1]) ? Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), m = mid(step.filter(Boolean).length ? step.filter(Boolean) : [1]), j = T.filter((t, i) => step[i] > 20 * m); if (j.length) add('WARNING', `The coordinates jump suddenly at trace ${no(j)}.`, j); }
    if (!sample) add('INFO', 'The amplitudes use a number type that is not read here, so they were not checked.');
    const dead = T.filter(t => t.dead), odd = T.filter(t => t.odd), m = mid(T.filter(t => !t.dead && !t.odd).map(t => t.rms).concat(0).filter((v, i, a) => v || a.length === 1)) || 0, loud = T.filter(t => !t.odd && m && t.rms > 8 * m);
    if (dead.length) add(dead.length > T.length * 0.05 ? 'ERROR' : 'WARNING', `${plural(dead.length, 'trace')}${share} ${dead.length === 1 ? 'is' : 'are'} dead. See trace ${no(dead)}.`, dead); if (loud.length) add('WARNING', `${plural(loud.length, 'trace')}${share} ${loud.length === 1 ? 'is' : 'are'} more than 8 times stronger than normal. See trace ${no(loud)}.`, loud); if (odd.length) add('ERROR', `${plural(odd.length, 'trace')}${share} ${odd.length === 1 ? 'has' : 'have'} impossible values. The format code may be wrong.`, odd);
    if (!major) add('INFO', 'The file does not state a SEG-Y version. That is normal for older files.');
    if (!whole) add('INFO', `This is a big file, so ${T.length.toLocaleString('en')} of ${n.toLocaleString('en')} traces were checked, spread through the file.`);
    const rank = { ERROR: 0, WARNING: 1, INFO: 2 }; res.issues.sort((a, b) => rank[a.level] - rank[b.level]);
    const thin = s => s.length > 700 ? Array.from({ length: 700 }, (v, i) => s[floor(i * s.length / 700)]) : s;
    // The part of the file around one trace, used to show where a problem is
    res.around = t => { if (dim === '3D' && nIl > 1 && whole && !pre) return { traces: thin(T.filter(v => v.il === t.il)), text: `Inline ${t.il}` }; const k = T.indexOf(t), a = max(0, min(T.length - 480, k - 240)); return { traces: T.slice(a, a + 480), text: `The part of the file around trace ${t.i + 1}` }; };
    // The traces to draw: one inline from a 3D, the first gathers before stack, or an even spread along a 2D line
    let show = T; if (pre) show = T.slice(0, 480); else if (dim === '3D' && nIl > 1 && whole) { const keys = [...new Set(il)], k = keys[keys.length >> 1]; show = T.filter(t => t.il === k); res.shown = `Inline ${k}, from the middle of the survey`; }
    show = thin(show);
    res.shown = res.shown || (pre ? `The first ${plural(show.length, 'trace')}` : whole ? 'The whole line' : 'Traces spread through the file');
    Object.assign(res, { text, lines, ns, dt, n, view: show, checked: T.length, amp: sample ? async t => { const v = await readTrace(t.i), c = count(t.i), a = new Float32Array(c); for (let j = 0; j < c; j++) a[j] = sample(v, H + j * bps, le); return a; } : null });
    return res;
  }
  const value = (r, k) => (r.facts.find(f => f.key === k) || {}).value || '', num = (r, l) => r.issues.filter(i => i.level === l).length;
  const COLS = [['File', r => r.name], ['Format', r => r.format], ['Line name', 'line'], ['Field file number', 'ffid'], ['Survey or area', 'area'], ['2D or 3D', 'dim'], ['Processing stage', 'stage'], ['Recording date', 'rec'], ['Processing or run date', 'run'], ['Company', 'client'], ['Traces', r => r.n || ''], ['Samples per trace', r => r.ns || ''], ['Sample interval (ms)', r => r.dt ? r.dt / 1000 : ''], ['Inline and crossline', 'grid'], ['Coordinates', 'xy'], ['Errors', r => num(r, 'ERROR')], ['Warnings', r => num(r, 'WARNING')],
    ['How sure', r => ['line', 'dim', 'stage'].map(k => { const f = r.facts.find(v => v.key === k); return f && f.value ? `${f.name}: ${f.sure}, from ${f.from}` : ''; }).filter(Boolean).join('; ')], ['Notes', r => r.issues.map(i => i.text).join(' ')]];
  // Text starting with = + - @ is quoted, so a spreadsheet does not run it as a formula
  const cell = v => { let s = String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = rs => [COLS.map(c => c[0]), ...rs.map(r => COLS.map(([, f]) => typeof f === 'string' ? value(r, f) : f(r)))].map(r => r.map(cell).join(',')).join('\r\n');

  // ---------- made-up samples ----------
  function write({ text, code, ebcdic, rev, dt, ns, sort, traces, fixed = 1, le = false }) {
    const bps = BYTES[code], buf = new ArrayBuffer(3600 + traces.length * (240 + ns * bps)), d = new DataView(buf), u = new Uint8Array(buf);
    for (let i = 0; i < 40; i++) { const l = `C${String(i + 1).padStart(2)} ${text[i] || ''}`.padEnd(80).slice(0, 80); for (let j = 0; j < 80; j++) u[i * 80 + j] = ebcdic ? A2E[l[j]] ?? 0x40 : l.charCodeAt(j); }
    d.setUint16(3216, dt, le); d.setUint16(3220, ns, le); d.setInt16(3224, code, le); d.setInt16(3228, sort, le); d.setInt16(3254, 1, le); if (rev) { u[3500] = rev; d.setInt16(3502, fixed, le); }
    traces.forEach((t, i) => { const o = 3600 + i * (240 + ns * bps), s = (b, v) => d.setInt32(o + b - 1, v || 0, le), h = (b, v) => d.setInt16(o + b - 1, v || 0, le);
      s(1, i + 1); s(5, i + 1); s(9, t.ffid); s(13, t.chan); s(21, t.cdp); h(29, 1); s(37, t.off); h(71, -10); s(73, (t.sx || 0) * 10); s(77, (t.sy || 0) * 10); d.setUint16(o + 114, ns, le); d.setUint16(o + 116, t.dt || dt, le); h(157, t.year); h(159, t.day); s(181, (t.x || 0) * 10); s(185, (t.y || 0) * 10); s(189, t.il); s(193, t.xl);
      for (let j = 0; j < ns; j++) { const v = t.data[j], p = o + 240 + j * bps; if (code === 1) d.setUint32(p, toIbm(v), le); else if (code === 5) d.setFloat32(p, v, le); else d.setInt16(p, max(-32768, min(32767, round(v))), le); } });
    return buf;
  }
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const REFL = [[0.12, 0.9], [0.19, -0.5], [0.27, 0.7], [0.34, 1], [0.4, -0.8], [0.49, 0.6], [0.56, -0.45], [0.63, 1], [0.7, -0.7], [0.79, 0.5], [0.88, 0.6]];
  const wave = (data, at, amp, w = 3.2) => { for (let j = max(0, floor(at - 4 * w)); j < min(data.length, at + 4 * w); j++) { const a = ((j - at) / w) ** 2 / 2; data[j] += amp * (1 - 2 * a) * Math.exp(-a); } };
  function earth(u, ns, gain, shift = 0) { const d = new Float32Array(ns); REFL.forEach(([z, a], k) => { const deep = z > 0.3 ? 1 : 0.4, fold = -0.07 * deep * Math.exp(-(((u - 0.38) / 0.17) ** 2)), cut = u > 0.66 + (z - 0.5) * 0.22 ? 0.045 * deep : 0; wave(d, ns * (z + fold + cut + 0.02 * u + shift), a * gain * (k === 3 && abs(u - 0.38) < 0.12 ? 1.9 : 1)); }); for (let j = 0; j < ns; j++) d[j] += rnd() * 0.22 * gain; return d; }
  const SAMPLES = [
    ['Demo 2D line', 'demo_2d_line.sgy', () => { seed = 7; const ns = 500, traces = [];
      for (let i = 0; i < 360; i++) { let data = earth(i / 359, ns, 1000); if ([71, 72, 214].includes(i)) data = new Float32Array(ns); if (i === 300) data = data.map(v => v * 25); traces.push({ cdp: 101 + i, x: 500000 + i * 12.5, y: 450000 + i * 5, data }); }
      return write({ code: 1, ebcdic: true, rev: 1, dt: 4000, ns, sort: 4, traces, text: ['CLIENT: DEMO COMPANY          MADE-UP DATA, NOT A REAL SURVEY', 'LINE: DEMO-2D-01   AREA: DEMO BASIN   2D MARINE', 'RECORDED BY: DEMO CREW   DATE RECORDED: 14-MAR-1998', 'PROCESSED BY: DEMO CENTRE   PROCESSING DATE: 22-AUG-2004', 'SAMPLE INTERVAL: 4 MS   SAMPLES/TRACE: 500', 'PROCESSING: 1 REFORMAT  2 DECONVOLUTION  3 VELOCITY ANALYSIS', '4 PRE-STACK TIME MIGRATION (PSTM)  5 STACK  6 FILTER', 'CDP: BYTES 21-24   CDP X, Y: BYTES 181-188', 'WGS84 UTM ZONE 48N'] }); }],
    ['Demo 3D survey', 'demo_3d_survey.segy', () => { seed = 11; const ns = 300, traces = [];
      for (let a = 0; a < 14; a++) for (let b = 0; b < 120; b++) { const x = 510000 + b * 25, y = 460000 + a * 25; traces.push({ il: 1000 + a, xl: 2000 + b + (a === 9 && b === 60 ? -1 : 0), cdp: a * 120 + b + 1, x: a === 5 && b < 8 ? 0 : x, y: a === 5 && b < 8 ? 0 : y, data: earth(b / 119, ns, 1, a * 0.002) }); }
      return write({ code: 5, ebcdic: false, rev: 1, dt: 4000, ns, sort: 4, traces, text: ['CLIENT: DEMO COMPANY          MADE-UP DATA, NOT A REAL SURVEY', 'SURVEY: DEMO 3D 2011', '3D FULL STACK, BEFORE MIGRATION', 'OUTPUT DATE: 05 JUN 2012', 'SAMPLE INTERVAL: 2 MS', 'INLINE: BYTES 189-192   CROSSLINE: BYTES 193-196', 'COORDINATES: BYTES 181-188, SCALED BY BYTES 71-72'] }); }],
    ['Demo shot records', 'demo_shots_reel_07.sgy', () => { seed = 23; const ns = 400, traces = [];
      for (let s = 0; s < 6; s++) for (let c = 0; c < 60; c++) { const off = 100 + c * 50, data = new Float32Array(ns), t = v => sqrt(v * v + (off / 2300 / 0.004) ** 2); wave(data, off / 1700 / 0.004 + 5, 5000, 2.4); [90, 150, 205, 270, 330].forEach((z, k) => wave(data, t(z), 1400 - k * 160)); for (let j = 0; j < ns; j++) data[j] += rnd() * 420; traces.push({ ffid: 701 + s, chan: c + 1, off, cdp: 1 + s * 2 + c, sx: 300000 + s * 50, sy: 520000, year: 1987, day: 203, data }); }
      const b = write({ code: 3, ebcdic: true, rev: 0, dt: 4000, ns, sort: 1, traces, text: ['CLIENT                        COMPANY                       CREW NO', 'LINE            AREA                        MAP ID', 'REEL NO           DAY-START OF REEL     YEAR      OBSERVER'] }); return b.slice(0, b.byteLength - 700); }],
  ];
  const api = { identify, readText, label, dates, reel, otherUse, stageWords, strip, ibm, toIbm, write, csv, value, SAMPLES, A2E, earth, wave };
  if (typeof module !== 'undefined') module.exports = api; else root.Segy = api;
})(this);
