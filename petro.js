// Interpretation maths for two tools: the open hole quick-look and the cased hole demo.
const Petro = (() => {
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const pct = (a, f) => { const s = Float64Array.from(a).filter(x => !isNaN(x)).sort(); return s.length ? s[Math.round(f * (s.length - 1))] : NaN; };

  // ---- Open hole quick-look ----
  const igr = (gr, clean, shale) => clamp((gr - clean) / (shale - clean), 0, 1);
  const VSH = {
    linear: x => x,
    young: x => 0.083 * (2 ** (3.7 * x) - 1),   // Larionov, Tertiary rocks
    old: x => 0.33 * (2 ** (2 * x) - 1),        // Larionov, older rocks
  };
  const phiD = (rho, ma, fl) => (ma - rho) / (ma - fl);
  const archie = (rt, phi, p) => (p.a * p.rw / (phi ** p.m * rt)) ** (1 / p.n);
  // Simandoux with n = 2: 1/Rt = phi^m Sw^2 / (a Rw) + Vsh Sw / Rsh
  function simandoux(rt, phi, vsh, p) {
    const c = phi ** p.m / (p.a * p.rw), s = vsh / p.rsh;
    return (Math.sqrt(s * s + 4 * c / rt) - s) / (2 * c);
  }
  // Takes a well from WellQC and returns clean arrays in g/cc and ohmm, shallow to deep
  function inputs(w) {
    const need = { GR: 'gamma ray', RHOB: 'density', RT: 'deep resistivity' };
    const has = k => w.map[k] && w.data[w.map[k]].some(x => !isNaN(x));
    const miss = Object.keys(need).filter(k => !has(k)).map(k => need[k]);
    if (miss.length) throw new Error(`The interpretation needs gamma ray, density and deep resistivity. This file has no ${miss.join(' or ')}.`);
    const get = k => has(k) ? Float64Array.from(w.data[w.map[k]]) : null;
    const d = { name: w.name, unit: (w.depthUnit || 'm').toLowerCase(), depth: Float64Array.from(w.depth), gr: get('GR'), rt: get('RT').map(x => x > 0 ? x : NaN), rho: get('RHOB'), neu: get('NPHI') };
    if (pct(d.rho, .5) > 100) d.rho = d.rho.map(x => x / 1000);
    d.rho = d.rho.map(x => x >= 1.5 && x <= 3.2 ? x : NaN); // impossible density: washed-out hole or a bad tool
    if (d.neu && pct(d.neu, .5) > 1) d.neu = d.neu.map(x => x / 100);
    if (d.depth[0] > d.depth[d.depth.length - 1]) for (const k of ['depth', 'gr', 'rt', 'rho', 'neu']) d[k]?.reverse();
    const step = []; for (let i = 1; i < d.depth.length; i++) step.push(d.depth[i] - d.depth[i - 1]);
    d.step = pct(step, .5) || 0;
    return d;
  }
  const BASE = { a: 1, m: 2, n: 2, ma: 2.65, fl: 1, vsh: 'linear', sw: 'archie', cutV: .4, cutP: .1, cutS: .5 };
  // Shale values are read from the shaliest part of the well
  function shale(d, p) {
    const at = d.gr.map(g => igr(g, p.clean, p.shale)), pick = v => pct(v.filter((_, i) => at[i] > .8), .5);
    return { rhosh: pick(d.rho) || 2.45, rsh: pick(d.rt) || 3 };
  }
  // Water resistivity from the wettest clean, porous rock: Rwa = phi^m x Rt. Only right if the well has a water zone.
  function guessRw(d, p) {
    const q = { ...p, ...shale(d, p) };
    for (const lim of [.25, .5]) {
      const r = []; d.gr.forEach((g, i) => { const v = igr(g, p.clean, p.shale), f = phie(d.rho[i], v, q); if (v < lim && f > .12 && !isNaN(d.rt[i])) r.push(f ** p.m * d.rt[i] / p.a); });
      if (r.length > 20) return clamp(+pct(r, .1).toPrecision(2), .01, 2);
    }
    return .05;
  }
  const phie = (rho, v, p) => clamp(phiD(rho, p.ma, p.fl) - v * phiD(p.rhosh, p.ma, p.fl), 0, Math.min(.45, 1 - v));
  function suggest(d) {
    const p = { ...BASE, clean: Math.round(pct(d.gr, .05)), shale: Math.round(pct(d.gr, .95)) };
    if (p.shale <= p.clean) p.shale = p.clean + 1;
    p.rw = guessRw(d, p); return p;
  }
  function quicklook(d, p) {
    const q = { ...p, ...shale(d, p) }, n = d.depth.length, new_ = () => new Float64Array(n).fill(NaN);
    const o = { p: q, vsh: new_(), phi: new_(), sw: new_(), res: new Uint8Array(n), pay: new Uint8Array(n), thick: new Float64Array(n) };
    const t = { logged: 0, res: 0, pay: 0, phi: 0, sw: 0 };
    for (let i = 0; i < n; i++) {
      const h = o.thick[i] = i + 1 < n ? clamp(d.depth[i + 1] - d.depth[i], 0, d.step * 1.5) : d.step;
      if (isNaN(d.gr[i]) || isNaN(d.rho[i]) || isNaN(d.rt[i])) continue;
      const v = o.vsh[i] = clamp(VSH[p.vsh](igr(d.gr[i], p.clean, p.shale)), 0, 1), f = o.phi[i] = phie(d.rho[i], v, q);
      const s = o.sw[i] = f < .01 ? 1 : clamp(p.sw === 'archie' ? archie(d.rt[i], f, q) : simandoux(d.rt[i], f, v, q), 0, 1);
      t.logged += h;
      if (v <= p.cutV && f >= p.cutP) { o.res[i] = 1; t.res += h; if (s <= p.cutS) { o.pay[i] = 1; t.pay += h; t.phi += f * h; t.sw += f * s * h; } }
    }
    o.sum = { logged: t.logged, res: t.res, pay: t.pay, phi: t.pay ? t.phi / t.pay : NaN, sw: t.phi ? t.sw / t.phi : NaN }; // Sw weighted by porosity
    o.zones = zones(d, o); return o;
  }
  // Pay zones: runs of pay, joined across breaks thinner than half a metre
  function zones(d, o) {
    const gap = /^f/.test(d.unit) ? 1.6 : .5, out = []; let z = null;
    for (let i = 0; i < d.depth.length; i++) if (o.pay[i]) {
      if (z && d.depth[i] - z.base <= gap) { z.base = d.depth[i] + o.thick[i]; } else out.push(z = { top: d.depth[i], base: d.depth[i] + o.thick[i], pay: 0, pv: 0, wv: 0 });
      z.pay += o.thick[i]; z.pv += o.phi[i] * o.thick[i]; z.wv += o.phi[i] * o.sw[i] * o.thick[i];
    }
    return out.filter(z => z.pay >= gap).map(z => ({ top: z.top, base: z.base, pay: z.pay, phi: z.pv / z.pay, sw: z.wv / z.pv }));
  }

  // ---- Cased hole demo: a made-up producing well, logged through casing with a pulsed neutron tool ----
  // Capture cross sections in capture units. Water is worked out from its salt content:
  // chlorine and sodium add about 20.5 units per mole of salt per litre, on top of 22.2 for pure water.
  const SIG = { sand: 8, shale: 35, oil: 21, gas: 7 };
  function sigmaWater(kppm) { const rho = 1 + .00073 * kppm; return 22.2 * rho * (1 - kppm / 1000) + 20.5 * rho * kppm / 58.44; }
  // Atoms of carbon and oxygen, moles per cc: quartz and shale, water, 0.85 g/cc oil, 0.2 g/cc gas
  const OX = { rock: .088, water: .0556 }, CA = { oil: .061, gas: .0125 };
  const TOP = 2000, BASE_Z = 2080, STEP = .15, GOC0 = 2015, OWC0 = 2058, PERF = [2038, 2046];
  const contacts = yr => ({ goc: GOC0 + .5 * yr, owc: OWC0 - 1.1 * yr });
  // [base of layer, shale volume, porosity]
  const LAYERS = [[2007, .9, .03], [2030, .08, .27], [2035, .1, .11], [2049, .06, .25], [2051.5, .85, .03], [2070, .07, .24], [2073, .9, .03], [2080, .1, .22]];
  let seed; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  // Noise is made once, so the log doesn't flicker when a slider moves. Averaged over about 0.75 m, like a filtered log.
  function noise(n, s) { seed = s; const r = Array.from({ length: n + 4 }, gauss); return Float64Array.from({ length: n }, (_, i) => (r[i] + r[i + 1] + r[i + 2] + r[i + 3] + r[i + 4]) / Math.sqrt(5)); }
  const N = Math.round((BASE_Z - TOP) / STEP) + 1, depth = Float64Array.from({ length: N }, (_, i) => +(TOP + i * STEP).toFixed(2));
  const layer = z => LAYERS.find(l => z < l[0]) || LAYERS[LAYERS.length - 1];
  const rock = { depth, vsh: depth.map(z => layer(z)[1]), phi: depth.map(z => layer(z)[2]) };
  { const j = noise(N, 5), k = noise(N, 9); rock.vsh = rock.vsh.map((v, i) => clamp(v + .025 * j[i], 0, 1)); rock.phi = rock.phi.map((f, i) => clamp(f + .006 * k[i], .01, .35)); rock.gr = rock.vsh.map((v, i) => 22 + 105 * v + 2 * k[i]); }
  const NOISE = { sig: noise(N, 21), co: noise(N, 33), cof: noise(N, 37), gas: noise(N, 47), gasc: noise(N, 53) }, ERR = { sig: .35, co: .014, gas: .006 };
  const isSand = i => rock.vsh[i] < .4;
  // Rock quality changes from bed to bed, so the original water saturation wanders too (slow noise, about 2 m)
  const beds = (() => { const r = noise(N, 71), h = 7; return r.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - h); j <= Math.min(N - 1, i + h); j++) { s += r[j]; n++; } return s / Math.sqrt(n * 5); }); })();
  // When drilled: tighter rock holds more water (porosity x saturation is about 0.05),
  // and water increases downwards through a transition zone above the contact.
  function original(i) {
    const z = depth[i]; if (!isSand(i) || z >= OWC0) return 1;
    const irr = clamp(.05 / rock.phi[i] * (1 + .2 * beds[i]), .1, .7); return irr + (1 - irr) * Math.exp(-(OWC0 - z) / 1.6);
  }
  const front = (z, at, w) => 1 / (1 + Math.exp((z - at) / w)); // 1 above a contact, 0 below, smooth across it
  const nearPerf = z => front(-z, -PERF[0], .5) * front(z, PERF[1], .5);
  // True water, oil and gas in the pores after some years of production
  function fluids(yr, well = 'oil') {
    const c = contacts(yr), sw = new Float64Array(N).fill(1), so = new Float64Array(N), sg = new Float64Array(N), left = .25;
    // The well produces from the perforations, so oil or gas drops most there and water takes its place
    const drained = .55 * (1 - Math.exp(-yr / 7));
    const swept = (s, z) => { if (!yr || s <= left) return s; const x = left + (s - left) * front(z, c.owc, .35); return x - (x - left) * drained * nearPerf(z); };
    depth.forEach((z, i) => {
      const hc = 1 - original(i); if (hc <= 0) return;
      if (well === 'gas') sg[i] = swept(hc, z);
      else {
        const cap = front(z, GOC0, .15), gas = yr ? front(z, c.goc, .25) : cap, o = Math.min(.2, hc);
        sg[i] = hc * cap + (hc - o) * Math.max(0, gas - cap);                 // gas cap, and gas that has moved down leaving some oil
        so[i] = swept(hc * (1 - cap) - (hc - o) * Math.max(0, gas - cap), z);
      }
      sw[i] = 1 - so[i] - sg[i];
    });
    return { sw, so, sg };
  }
  // What the tool would read, simplified
  function measure(f, kppm, k = 1) {
    const w = sigmaWater(kppm), out = {}; for (const n of ['sig', 'co', 'coNear', 'coFar', 'gas', 'burst', 'capture', 'near', 'far']) out[n] = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const p = rock.phi[i], v = rock.vsh[i];
      out.sig[i] = (1 - p - v) * SIG.sand + v * SIG.shale + p * (f.sw[i] * w + f.so[i] * SIG.oil + f.sg[i] * SIG.gas) + k * ERR.sig * NOISE.sig[i];
      // Carbon/oxygen from two detectors. The far one counts less, so it is noisier; the answer uses 70% near and 30% far.
      const r = p * (f.so[i] * CA.oil + f.sg[i] * CA.gas) / ((1 - p) * OX.rock + p * f.sw[i] * OX.water);
      out.coNear[i] = r + k * 1.18 * ERR.co * NOISE.co[i]; out.coFar[i] = r + k * 1.88 * ERR.co * NOISE.cof[i]; out.co[i] = .7 * out.coNear[i] + .3 * out.coFar[i];
      // N-Vision has a burst and a capture ratio. Both are given here as gas volume, and the answer uses their average.
      const g = p * f.sg[i]; out.burst[i] = g + k * 1.41 * ERR.gas * NOISE.gas[i]; out.capture[i] = g + k * 1.41 * ERR.gas * NOISE.gasc[i]; out.gas[i] = (out.burst[i] + out.capture[i]) / 2;
      // Capture counts, scaled to lie together where there is no gas. Gas lets more neutrons reach the far detector.
      const base = .34 - .5 * (p + .11 * v); out.near[i] = base + .5 * g + .003 * NOISE.gas[i]; out.far[i] = base + 2.2 * g + .003 * NOISE.gasc[i];
    }
    return out;
  }
  // Back from the readings to saturations. Gas comes from the gas indicator, the oil-water split from sigma or carbon/oxygen.
  function solve(m, kppm, method, R = rock) {
    const w = sigmaWater(kppm), sw = new Float64Array(N).fill(1), so = new Float64Array(N), sg = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      if (!isSand(i)) continue;
      const p = R.phi[i], v = R.vsh[i], g = sg[i] = clamp(m.gas[i] / p, 0, 1);
      let s;
      if (method === 'sigma') s = ((m.sig[i] - (1 - p - v) * SIG.sand - v * SIG.shale) / p - (1 - g) * SIG.oil - g * SIG.gas) / (w - SIG.oil);
      else { const r = m.co[i]; s = (p * ((1 - g) * CA.oil + g * CA.gas) - r * (1 - p) * OX.rock) / (p * (r * OX.water + CA.oil)); }
      sw[i] = clamp(s, 0, 1 - g); so[i] = 1 - g - sw[i];
    }
    return { sw, so, sg };
  }
  // Gas well, N-Vision with sigma: take it that there is no oil, so both readings give gas against water.
  // They are averaged, with more weight on the one with less noise.
  function solveGas(m, kppm, R = rock) {
    const w = sigmaWater(kppm), sw = new Float64Array(N).fill(1), so = new Float64Array(N), sg = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      if (!isSand(i)) continue;
      const p = R.phi[i], v = R.vsh[i], k = p * (w - SIG.gas), a = m.gas[i] / p, b = (p * w - (m.sig[i] - (1 - p - v) * SIG.sand - v * SIG.shale)) / k;
      const wa = (p / ERR.gas) ** 2, wb = (k / ERR.sig) ** 2; sg[i] = clamp((a * wa + b * wb) / (wa + wb), 0, 1); sw[i] = 1 - sg[i];
    }
    return { sw, so, sg };
  }
  // Average difference from the truth in the sands, in saturation points, and the thickness that is still mostly oil
  function compare(est, truth) {
    let e = 0, n = 0, a = 0, b = 0, g = 0, h = 0;
    for (let i = 0; i < N; i++) if (isSand(i)) { n++; e += Math.abs(est.sw[i] - truth.sw[i]); if (est.so[i] >= .5) a += STEP; if (truth.so[i] >= .5) b += STEP; if (est.sg[i] >= .5) g += STEP; if (truth.sg[i] >= .5) h += STEP; }
    return { err: 100 * e / n, oil: a, oilTrue: b, gas: g, gasTrue: h };
  }
  // ---- Open hole logs, recorded before the casing was run ----
  // PHIT adds the water held in the shale. Resistivity is Simandoux turned round, with Rw from the salinity at about 88 degC.
  const rwAt = kppm => (.0123 + 3647.5 / (kppm * 1000) ** .955) * .416;
  rock.phit = rock.phi.map((f, i) => f + .11 * rock.vsh[i]);
  const openRes = (kppm, first) => { const rw = rwAt(kppm); return rock.phi.map((f, i) => 1 / (f * f * first.sw[i] ** 2 / rw + rock.vsh[i] * first.sw[i] / 3) * (1 + .04 * NOISE.co[i])); };
  // Density and neutron (limestone scale), with half of the original fluid still near the wall after mud filtrate has moved in
  function densNeut(first) {
    const rho = new Float64Array(N), nphi = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const p = rock.phi[i], v = rock.vsh[i], o = first.so[i] / 2, g = first.sg[i] / 2, w = 1 - o - g;
      rho[i] = (1 - p - v) * 2.65 + v * 2.55 + p * (w + .85 * o + .2 * g) + .008 * NOISE.sig[i]; nphi[i] = p * (w + o + .35 * g) + .33 * v - .04 * (1 - v) + .005 * NOISE.gasc[i];
    }
    return { rho, nphi };
  }
  // What stands between the tool and the rock: how much it adds to the noise, and how much gamma ray gets through
  const COMP = { single: { noise: 1, gr: .6 }, tubing: { noise: 1.6, gr: .5 }, double: { noise: 2.4, gr: .4 } };
  // Gamma ray from each cased hole pass: weaker through steel and cement. If radioactive scale has built up, it is much higher at the perforations.
  const PASS = { nv: noise(N, 83), co: noise(N, 91), sigma: noise(N, 97) };
  function casedGR(comp, yr, scale) {
    const out = {}; let up = 0;
    for (const k in PASS) { const add = up; up += 2; out[k] = rock.gr.map((g, i) => COMP[comp].gr * g + add + (scale ? (1 - Math.exp(-yr / 7)) * (10 + 280 * nearPerf(depth[i])) : 0) + 1.8 * PASS[k][i]); } // each later pass a little higher: the rock is still slightly activated
    return out;
  }
  const GUESS = { phi: new Float64Array(N).fill(.25), vsh: new Float64Array(N).fill(.1) }; // one guess for the whole well, when there is no open hole data
  const atPerf = v => { let s = 0, n = 0; depth.forEach((z, i) => { if (z >= PERF[0] && z <= PERF[1] && isSand(i)) { s += v[i]; n++; } }); return s / n; };
  function cased({ years, kppm, method, well = 'oil', comp = 'single', oh = true, scale = false }) {
    const truth = fluids(years, well), first = fluids(0, well), logs = measure(truth, kppm, COMP[comp].noise), R = oh ? rock : GUESS, est = well === 'gas' && method === 'sigma' ? solveGas(logs, kppm, R) : solve(logs, kppm, method, R);
    return { truth, first, logs, est, res: openRes(kppm, first), ...densNeut(first), gr: casedGR(comp, years, scale), sigmaW: sigmaWater(kppm), ...contacts(years), ...compare(est, truth) };
  }
  return { VSH, igr, phiD, archie, simandoux, inputs, suggest, guessRw, quicklook, pct, rock, sigmaWater, SIG, fluids, measure, solve, solveGas, atPerf, compare, cased, contacts, isSand, PERF, GOC0, OWC0, GASCUT: 12, TOP, BASE: BASE_Z };
})();
if (typeof module !== 'undefined') module.exports = Petro;
