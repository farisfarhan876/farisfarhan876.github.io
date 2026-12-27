// Well log QC in the browser. A JavaScript version of the Python tool "wellqc":
// same eight checks, same limits, same scoring. Differences: the spike check also
// ignores peaks that build up over several samples (see peakBuild). Files logged
// upwards are turned round, small groups of odd samples are noted for a person to check, an API number counts as the well ID, and correctly
// labelled metric or percent curves are converted instead of marked as faults.
const WellQC = (() => {
  const CURVES = {
    GR:   { label: 'Gamma ray',           aliases: ['GR','GRC','SGR','CGR','GR_EDTC','GRD'], units: ['GAPI','API'], min: 0, max: 300 },
    RT:   { label: 'Deep resistivity',    aliases: ['RT','ILD','LLD','RDEP','RD','AT90','RES_DEEP','RT_HRLT','AHT90','AF90','AO90','RT90','RLA5','HLLD','RILD','IDPH','M2RX','P40H','A40H','RDEEP','RESD'], units: ['OHMM','OHM.M','OHM-M','OHM_M'], min: 0.1, max: 10000 },
    RHOB: { label: 'Bulk density',        aliases: ['RHOB','RHOZ','DEN','ZDEN','DENS'], units: ['G/CC','G/CM3','G/C3','GM/CC'], min: 1.5, max: 3.2 },
    NPHI: { label: 'Neutron porosity',    aliases: ['NPHI','TNPH','NPOR','NEU','CNC'], units: ['V/V','DEC','FRAC','M3/M3'], min: -0.15, max: 0.6 },
    DT:   { label: 'Compressional sonic', aliases: ['DT','DTC','DTCO','AC','DT24'], units: ['US/F','US/FT','USEC/FT'], min: 40, max: 240 },
  };
  const WELL_ID = ['UWI','API','APIN'];
  // Correct but different units: [what the file may say, multiply by, unit used here]
  const CONVERT = {
    RHOB: [/^KG?\/(M3|M\*\*3|CM)$/, 0.001, 'G/CC'],
    DT:   [/^(US|USEC|MICS)\/M$/, 0.3048, 'US/FT'],
    NPHI: [/^(%|PU|P\.U\.|PERCENT)$/, 0.01, 'V/V'],
  };
  const REQUIRED = { WELL:'ERROR', UWI:'ERROR', STRT:'ERROR', STOP:'ERROR', STEP:'WARNING', NULL:'ERROR', COMP:'WARNING', FLD:'WARNING' };
  const LOCATIONS = [['LATI','LONG'],['LAT','LON'],['LAT','LONG'],['LATITUDE','LONGITUDE'],['XCOORD','YCOORD'],['X','Y'],['XWELL','YWELL']];
  const EXTRA_NULLS = new Set([-999.25, -999, -9999, -99999, 999.25]);
  const T = { nullWarn: 0.05, nullError: 0.30, minNullGap: 2, gapFactor: 1.5, rangeError: 0.05, spikeSigma: 6, peakBuild: 0.5, groupSigma: 10, groupEdge: 0.25, groupMax: 5, groupLength: 1, flatMin: 3, headerTol: 0.5 };
  const PENALTY = { ERROR: 15, WARNING: 5, INFO: 0 };
  const GRADES = [[90,'A','Ready to load'],[75,'B','Minor fixes'],[50,'C','Needs review'],[0,'F','Reject or re-request']];

  const f1 = v => v.toFixed(1);
  const num = s => (s === undefined || String(s).trim() === '' || isNaN(s)) ? null : Number(s);
  const median = a => {
    if (!a.length) return NaN;
    const s = Float64Array.from(a).sort(), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const extent = a => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };

  // ---- Reading LAS ----
  function parseLAS(text, fileName = '') {
    const headers = {}, version = {}, curves = [];
    let section = '', rows = [], tokens = [], wrap = false, comma = false;
    for (const raw of text.split(/\r\n|\n|\r/)) {
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      if (line[0] === '~') {
        section = line[1]?.toUpperCase() || '';
        if (section === 'A') { wrap = /^Y/i.test(version.WRAP || ''); comma = /^COMMA/i.test(version.DLM || ''); }
        continue;
      }
      if (section === 'A') {
        const t = (comma ? line.split(',') : line.split(/\s+/)).map(x => x.trim() === '' ? NaN : Number(x));
        if (wrap) for (const v of t) tokens.push(v); else rows.push(t);
        continue;
      }
      if (!'VWC'.includes(section) || !section) continue;
      const m = line.match(/^([^.]*)\.(\S*)\s*(.*):(.*)$/) || line.match(/^([^.]*)\.(\S*)\s*(.*)()$/);
      if (!m) continue;
      const key = m[1].trim().toUpperCase(), unit = m[2].trim(), value = m[3].trim(), descr = m[4].trim();
      if (section === 'V') version[key] = value;
      if (section === 'W') {
        // LAS 1.2 puts the value after the colon, except for the depth items
        const swapped = parseFloat(version.VERS) < 2 && !['STRT','STOP','STEP','NULL'].includes(key);
        headers[key] = swapped ? descr : value;
      }
      if (section === 'C') {
        let name = key, n = 2;
        while (curves.some(c => c.name === name)) name = `${key}:${n++}`;
        curves.push({ name, unit: unit.toUpperCase() });
      }
    }
    if (!curves.length) throw new Error('No curve list was found. Is this a LAS 1.2 or 2.0 file?');
    if (wrap) for (let i = 0; i + curves.length <= tokens.length; i += curves.length) rows.push(tokens.slice(i, i + curves.length));
    rows = rows.filter(r => Number.isFinite(r[0]));
    if (!rows.length) throw new Error('No depth samples were found in the data section.');
    // Many logs are recorded while pulling the tool up, so the deepest sample comes first
    const upwards = rows[rows.length - 1][0] < rows[0][0];
    if (upwards) rows.reverse();
    const nul = num(headers.NULL);
    const data = {}, units = {};
    curves.slice(1).forEach((c, j) => {
      data[c.name] = Float64Array.from(rows, r => { const v = r[j + 1]; return v === undefined || v === nul ? NaN : v; });
      units[c.name] = c.unit;
    });
    const well = buildWell(headers.WELL || fileName.replace(/\.las$/i, '') || 'Unnamed well', headers, Float64Array.from(rows, r => r[0]), data, units, curves[0].unit);
    return convert(Object.assign(well, { upwards }));
  }

  // A declared unit is only believed when the values agree with it, so a wrong label is still caught
  function convert(w) {
    w.converted = [];
    for (const s in CONVERT) {
      const c = w.map[s], [says, by, to] = CONVERT[s];
      if (!c || !says.test(w.units[c])) continue;
      const med = median(good(w.data[c])) * by;
      if (!(med >= (s === 'NPHI' ? 0.01 : CURVES[s].min) && med <= CURVES[s].max)) continue;
      w.converted.push([s, c, w.units[c], to]);
      w.data[c] = w.data[c].map(v => v * by); w.units[c] = to;
    }
    return w;
  }

  function buildWell(name, headers, depth, data, units, depthUnit = 'M') {
    const map = {};
    for (const k in data) data[k] = Float64Array.from(data[k], v => EXTRA_NULLS.has(v) ? NaN : v);
    for (const s in CURVES) { const a = CURVES[s].aliases.find(x => x in data); if (a) map[s] = a; }
    return { name, headers, depth, data, units, depthUnit, map };
  }

  // ---- Helpers ----
  function intervals(depth, mask) {
    const out = []; let start = -1;
    for (let i = 0; i <= depth.length; i++) {
      if (i < depth.length && mask[i]) { if (start < 0) start = i; }
      else if (start >= 0) { out.push([depth[start], depth[i - 1]]); start = -1; }
    }
    return out;
  }
  function nominalStep(d) {
    const s = []; for (let i = 1; i < d.length; i++) if (d[i] - d[i - 1] > 0) s.push(d[i] - d[i - 1]);
    return s.length ? median(s) : 0;
  }
  // Two to five samples that leave and come back in one step each way. A tool smears a real bed
  // edge over several samples, so sharp edges on both sides are suspicious, but not proof.
  function groups(v, depth, k, longest) {
    const out = [];
    for (let i = 2; i < v.length - 3; i++) {
      const up = v[i] - v[i - 1], sign = Math.sign(up);
      if (!(Math.abs(up) > k)) continue;
      for (let j = i + 1; j < i + T.groupMax && j < v.length - 2 && depth[j] - depth[i] <= longest; j++) {
        const back = (v[j] - v[j + 1]) * sign;
        if (!(back > k)) continue;
        const h = Math.min(Math.abs(up), back), quiet = (p, q) => Math.abs(v[p] - v[q]) < T.groupEdge * h;
        if (!quiet(j + 1, i - 1) || !quiet(i - 1, i - 2) || !quiet(j + 1, j + 2)) continue;
        if (!v.subarray(i, j + 1).every(x => (x - v[i - 1]) * sign > 0.6 * h)) continue;
        out.push([depth[i], depth[j]]); i = j; break;
      }
    }
    return out;
  }
  const issue = (severity, check, curve, message, iv = []) => ({ severity, check, curve, message, intervals: iv });
  const good = a => a.filter(v => !isNaN(v));
  const du = w => (w.depthUnit || '').toLowerCase();

  // ---- The eight checks ----
  const CHECKS = {
    header(w) {
      const out = [], h = w.headers, nul = h.NULL ?? '', has = k => (h[k] ?? '') !== '' && h[k] !== nul;
      for (const k in REQUIRED) if (k === 'NULL' ? !nul : k === 'UWI' ? !WELL_ID.some(has) : !has(k)) out.push(issue(REQUIRED[k], 'Header', 'HEADER', k === 'UWI' ? 'No well ID found (UWI or API number).' : `Required header '${k}' is missing or blank.`));
      if (!LOCATIONS.some(([a, b]) => has(a) && has(b))) out.push(issue('WARNING', 'Header', 'HEADER', 'No well coordinates found (expected LATI/LONG or X/Y). The well cannot be placed on a map.'));
      const [lo, hi] = extent(w.depth);
      for (const [k, actual, verb] of w.upwards ? [['STRT', hi, 'starts'], ['STOP', lo, 'ends']] : [['STRT', lo, 'starts'], ['STOP', hi, 'ends']]) {
        const d = num(h[k]);
        if (d !== null && Math.abs(d - actual) > T.headerTol) out.push(issue('WARNING', 'Header', 'HEADER', `Header ${k} = ${f1(d)} but data actually ${verb} at ${f1(actual)}.`));
      }
      return out;
    },
    inventory(w) {
      const out = [];
      for (const s in CURVES) {
        const c = w.map[s];
        if (!c) { out.push(issue('WARNING', 'Inventory', s, `${CURVES[s].label} (${s}) curve not found in the file.`)); continue; }
        if (c !== s) out.push(issue('INFO', 'Inventory', s, `Mapped '${c}' to standard name ${s}.`));
        if (!good(w.data[c]).length) out.push(issue('ERROR', 'Inventory', s, `${s} curve exists but contains no data.`));
      }
      return out;
    },
    units(w) {
      const out = (w.converted || []).map(([s, c, from, to]) => issue('INFO', 'Units', s, `${c} is in ${from}. Shown and checked here in ${to}.`));
      for (const s in w.map) {
        const c = w.map[s], u = w.units[c] || '', med = median(good(w.data[c]));
        if (s === 'NPHI' && med > 1) out.push(issue('ERROR', 'Units', s, `${c} looks like percent porosity (median ${f1(med)}) but should be v/v. Divide by 100 before use.`));
        else if (!u) out.push(issue('WARNING', 'Units', s, `${c} has no unit declared.`));
        else if (!CURVES[s].units.includes(u)) out.push(issue('WARNING', 'Units', s, `${c} unit is '${u}', expected one of ${CURVES[s].units.join(', ')}.`));
      }
      return out;
    },
    depth(w) {
      const d = w.depth, out = [];
      if (d.length < 2) return [issue('ERROR', 'Depth', 'DEPTH', 'File has fewer than two depth samples.')];
      const step = nominalStep(d), bad = [], gaps = [];
      for (let i = 0; i < d.length - 1; i++) {
        const s = d[i + 1] - d[i];
        if (s <= 0) bad.push([d[i], d[i + 1]]);
        if (s > T.gapFactor * step) gaps.push([d[i], d[i + 1]]);
      }
      if (bad.length) out.push(issue('ERROR', 'Depth', 'DEPTH', `Depth is not strictly increasing at ${bad.length} sample(s) (duplicates or reversals), first at ${f1(bad[0][0])}.`, bad.slice(0, 20)));
      if (gaps.length) out.push(issue('ERROR', 'Depth', 'DEPTH', `${gaps.length} gap(s) in the depth index totalling ${f1(gaps.reduce((t, g) => t + g[1] - g[0], 0))} ${du(w)} of unrecorded section.`, gaps));
      const h = num(w.headers.STEP);
      if (h && Math.abs(Math.abs(h) - step) > 0.01 * step) out.push(issue('WARNING', 'Depth', 'DEPTH', `Header STEP = ${h} but the data is sampled every ${step.toFixed(4)}.`));
      return out;
    },
    // Nulls above and below a curve are normal. Only holes inside its logged interval count.
    nulls(w) {
      const out = [];
      for (const c in w.data) {
        const v = w.data[c]; let a = 0, b = v.length - 1;
        while (a < v.length && isNaN(v[a])) a++;
        if (a === v.length) continue;
        while (isNaN(v[b])) b--;
        const mask = Array.from(v.subarray(a, b + 1), isNaN), frac = mask.filter(Boolean).length / mask.length;
        if (!frac) continue;
        const gaps = intervals(w.depth.subarray(a, b + 1), mask).filter(([t, e]) => e - t >= T.minNullGap);
        const sev = frac >= T.nullError ? 'ERROR' : frac >= T.nullWarn || gaps.length ? 'WARNING' : null;
        if (sev) out.push(issue(sev, 'Missing data', c, `${(frac * 100).toFixed(1)}% of ${c} is missing inside its logged interval (${f1(w.depth[a])}-${f1(w.depth[b])})` + (gaps.length ? `, including ${gaps.length} gap(s) of ${T.minNullGap}+ ${du(w)}.` : '.'), gaps));
      }
      return out;
    },
    ranges(w) {
      const out = [];
      for (const s in w.map) {
        const c = w.map[s], v = w.data[c], r = CURVES[s], valid = good(v);
        if (!valid.length || (s === 'NPHI' && median(valid) > 1)) continue;
        const mask = Array.from(v, x => x < r.min || x > r.max), n = mask.filter(Boolean).length;
        if (!n) continue;
        const iv = intervals(w.depth, mask), frac = n / valid.length;
        out.push(issue(frac >= T.rangeError ? 'ERROR' : 'WARNING', 'Range', s, `${n} ${c} value(s) (${(frac * 100).toFixed(2)}%) outside the physical range ${r.min}-${r.max} in ${iv.length} interval(s).`, iv));
      }
      return out;
    },
    // A bed boundary is a step. A spike jumps away from both neighbours in the same direction.
    // A natural peak builds up: the sample before (or after) has already moved at least half as far the same way.
    spikes(w) {
      const out = [];
      for (const s in w.map) {
        const c = w.map[s], v = s === 'RT' ? w.data[c].map(x => x > 0 ? Math.log10(x) : NaN) : w.data[c], steps = [];
        for (let i = 1; i < v.length; i++) { const d = v[i] - v[i - 1]; if (!isNaN(d)) steps.push(d); }
        if (steps.length < 10) continue;
        const m = median(steps), sigma = 1.4826 * median(steps.map(x => Math.abs(x - m)));
        if (!sigma) continue;
        const k = T.spikeSigma * sigma;
        const mask = Array.from(v, (x, i) => { const up = x - v[i - 1], dn = x - v[i + 1]; return Math.sign(up) === Math.sign(dn) && Math.abs(up) > k && Math.abs(dn) > k
          && !((v[i - 1] - v[i - 2]) / up >= T.peakBuild) && !((v[i + 1] - v[i + 2]) / dn >= T.peakBuild); });
        const n = mask.filter(Boolean).length;
        if (n) out.push(issue('WARNING', 'Spikes', s, `${n} spike(s) detected in ${c} (jumps over ${T.spikeSigma}x the normal noise level).`, intervals(w.depth, mask)));
        const g = groups(v, w.depth, T.groupSigma * sigma, /^F/i.test(w.depthUnit) ? T.groupLength / 0.3048 : T.groupLength);
        if (g.length) out.push(issue('INFO', 'Spikes', s, `Please check ${g.length} place(s) where 2 to ${T.groupMax} ${c} samples together jump away and come straight back. It could be bad data or a real thin bed, so no points are taken off.`, g));
      }
      return out;
    },
    flatlines(w) {
      const out = [];
      for (const s in w.map) {
        const c = w.map[s], v = w.data[c], flat = new Array(v.length).fill(false);
        for (let i = 1; i < v.length; i++) if (Math.abs(v[i] - v[i - 1]) <= 1e-9) flat[i] = flat[i - 1] = true;
        const runs = intervals(w.depth, flat).filter(([t, b]) => b - t >= T.flatMin);
        if (runs.length) out.push(issue('WARNING', 'Flatline', s, `${c} is stuck at a constant value over ${runs.length} interval(s), longest ${f1(Math.max(...runs.map(([t, b]) => b - t)))} ${du(w)}. Possible tool failure.`, runs));
      }
      return out;
    },
  };

  function run(w) {
    const rank = { ERROR: 0, WARNING: 1, INFO: 2 };
    const issues = Object.values(CHECKS).flatMap(c => c(w)).sort((a, b) => rank[a.severity] - rank[b.severity]);
    const score = Math.max(0, 100 - issues.reduce((t, i) => t + PENALTY[i.severity], 0));
    const [, grade, meaning] = GRADES.find(g => score >= g[0]);
    return { issues, score, grade, meaning };
  }
  return { CURVES, CHECKS, parseLAS, buildWell, intervals, extent, run };
})();
if (typeof module !== 'undefined') module.exports = WellQC;
