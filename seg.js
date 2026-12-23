'use strict';
// Segmentación de cavidades sobre la imagen B.
// Referencia: la región de sangre de cada estructura en el modelo (la que generó la imagen).
// Automática: trabaja solo con la imagen. Suavizado, umbral de Otsu, cierre y apertura morfológicos,
// y crecimiento de regiones desde una semilla por cavidad. La semilla sale de un atlas: la posición
// esperada de cada cavidad en esa vista, tomada una vez del modelo al elegir la vista; los bordes los decide la imagen.
const SEGM = (function () {
  const CLS = { 1: ['VI', [235, 87, 87]], 4: ['VD', [80, 150, 255]], 2: ['AI', [242, 128, 214]], 5: ['AD', [170, 140, 255]], 3: ['Ao', [255, 170, 60]], 6: ['AP', [60, 210, 190]], 7: ['VC', [205, 205, 120]], 9: ['Ao desc', [255, 125, 125]] };
  const IDS = [1, 4, 2, 5, 3, 6, 7, 9];
  const E = ENGINE, NB = E.NB, NS2 = E.NS >> 1, N = NB * NS2, HALF = E.HALF;
  const I = new Float32Array(N), T = new Float32Array(N), gt = new Uint8Array(N), lab = new Uint8Array(N);
  const dk = new Uint8Array(N), tmp = new Uint8Array(N), Q = new Int32Array(N), dist = new Int32Array(N);
  const SN = new Float32Array(NB), CS = new Float32Array(NB);
  for (let b = 0; b < NB; b++) { const th = E.beamAng(b); SN[b] = Math.sin(th); CS[b] = Math.cos(th); }
  let atlas = null, atlasKey = '', dsA = 0.08, dthA = 2 * HALF / (NB - 1);
  const xy = i => { const b = (i / NS2) | 0, r = dsA * ((i % NS2) + 0.5); return [r * SN[b], r * CS[b]]; };

  function blur(src, dst, rb, rs) {
    for (let b = 0; b < NB; b++) { const o = b * NS2; let acc = 0, n = 0;
      for (let s = -rs; s < NS2 + rs; s++) {
        if (s + rs < NS2) { acc += src[o + s + rs]; n++; }
        if (s - rs - 1 >= 0) { acc -= src[o + s - rs - 1]; n--; }
        if (s >= 0 && s < NS2) T[o + s] = acc / n;
      } }
    for (let s = 0; s < NS2; s++) for (let b = 0; b < NB; b++) {
      let acc = 0, n = 0; for (let k = -rb; k <= rb; k++) { const bb = b + k; if (bb >= 0 && bb < NB) { acc += T[bb * NS2 + s]; n++; } }
      dst[b * NS2 + s] = acc / n;
    }
  }
  function morph(m, erode) { // 3 × 3
    for (let b = 0; b < NB; b++) for (let s = 0; s < NS2; s++) {
      let v = erode ? 1 : 0;
      for (let db = -1; db <= 1 && (erode ? v : !v); db++) for (let ds = -1; ds <= 1; ds++) {
        const bb = b + db, ss = s + ds; const x = bb < 0 || bb >= NB || ss < 0 || ss >= NS2 ? 0 : m[bb * NS2 + ss];
        if (erode && !x) { v = 0; break; } if (!erode && x) { v = 1; break; }
      }
      tmp[b * NS2 + s] = v;
    }
    m.set(tmp);
  }
  // semilla = punto más interior de cada región del modelo (erosiones sucesivas)
  function buildAtlas() {
    const seeds = [];
    for (const id of IDS) {
      const m = new Uint8Array(N); let n = 0, area = 0;
      for (let i = 0; i < N; i++) if (gt[i] === id) { m[i] = 1; n++; area += dsA * ((i % NS2) + 0.5) * dsA * dthA; }
      if (area < 1.2) continue;
      const pts = []; for (let i = 0; i < N; i++) if (m[i]) pts.push(i);
      const band = m.slice(); for (let k = Math.round(1.1 / dsA); k > 0; k--) morph(band, false);
      let last = -1;
      for (let it = 0; it < 60; it++) {
        let any = -1; for (let i = 0; i < N; i++) if (m[i]) { any = i; break; }
        if (any < 0) break; last = any;
        const cnt = (() => { let c = 0, sb = 0, ss = 0; for (let i = 0; i < N; i++) if (m[i]) { c++; sb += (i / NS2) | 0; ss += i % NS2; } return c ? [sb / c, ss / c] : null; })();
        if (cnt) { const ci = Math.round(cnt[0]) * NS2 + Math.round(cnt[1]); if (m[ci]) last = ci; }
        morph(m, true);
      }
      if (last >= 0) { const p0 = xy(last); let rm = 0; for (const i of pts) { const q = xy(i); rm = Math.max(rm, Math.hypot(q[0] - p0[0], q[1] - p0[1])); } seeds.push({ id, i: last, rmax: rm * 1.15 + 0.3, band }); }
    }
    return seeds;
  }

  function run(pol, wd, depth, key) {
    const ds = depth / (E.NS - 1) * 2, dth = 2 * HALF / (NB - 1), WW = E.WW, X0 = E.X0, PX = E.PXCM;
    for (let b = 0; b < NB; b++) for (let s = 0; s < NS2; s++) {
      const i = b * NS2 + s, j = b * E.NS + 2 * s; I[i] = 0.5 * (pol[j] + pol[j + 1]);
      const r = ds * (s + 0.25), px = ((r * SN[b] + X0) * PX) | 0, py = (r * CS[b] * PX) | 0;
      let g = 0; if (px >= 0 && px < WW && py >= 0 && py < E.WH) { g = wd[(py * WW + px) * 4 + 1]; if (!CLS[g]) g = 0; }
      gt[i] = g;
    }
    dsA = ds;
    if (key !== atlasKey || !atlas) { atlas = buildAtlas(); atlasKey = key; }
    // 1) suavizado del speckle
    blur(I, I, 1, 2); blur(I, I, 1, 2);
    // 2) umbral de Otsu de tres clases (sangre, tejido, pared brillante), global y por franjas de profundidad
    const s0 = Math.ceil(1.6 / ds), s1 = NS2 - 2;
    const otsu3 = (a, z) => {
      const H = new Float64Array(64); let tot = 0, sumA = 0;
      for (let b = 0; b < NB; b++) for (let s = a; s < z; s++) { const k = Math.min(63, (I[b * NS2 + s] * 64) | 0); H[k]++; tot++; sumA += k; }
      if (tot < 200) return NaN;
      const cw = new Float64Array(65), cm = new Float64Array(65);
      for (let k = 0; k < 64; k++) { cw[k + 1] = cw[k] + H[k]; cm[k + 1] = cm[k] + k * H[k]; }
      const mu = sumA / tot; let best = -1, thr = 16;
      for (let p = 1; p < 62; p++) for (let q = p + 1; q < 63; q++) {
        const w0 = cw[p], w1 = cw[q] - cw[p], w2 = tot - cw[q]; if (!w0 || !w1 || !w2) continue;
        const m0 = cm[p] / w0, m1 = (cm[q] - cm[p]) / w1, m2 = (sumA - cm[q]) / w2;
        const v = w0 * (m0 - mu) ** 2 + w1 * (m1 - mu) ** 2 + w2 * (m2 - mu) ** 2; if (v > best) { best = v; thr = p; }
      }
      return thr / 64;
    };
    const tg = otsu3(s0, s1), step = Math.round(2 / ds), half = Math.round(2.2 / ds), tb = [];
    for (let c = s0; c < s1 + step; c += step) { let v = otsu3(Math.max(s0, c - half), Math.min(s1, c + half)); if (!(v === v)) v = tg; tb.push([c, Math.max(0.7 * tg, Math.min(1.3 * tg, v))]); }
    const tAt = s => { if (s <= tb[0][0]) return tb[0][1]; for (let k = 1; k < tb.length; k++) if (s <= tb[k][0]) { const f = (s - tb[k - 1][0]) / (tb[k][0] - tb[k - 1][0]); return tb[k - 1][1] * (1 - f) + tb[k][1] * f; } return tb[tb.length - 1][1]; };
    const TS = new Float32Array(NS2); for (let s = 0; s < NS2; s++) TS[s] = tAt(s);
    const t = tg;
    for (let b = 0; b < NB; b++) for (let s = 0; s < NS2; s++) { const i = b * NS2 + s; dk[i] = s >= s0 && s < s1 && I[i] < TS[s] ? 1 : 0; }
    // 3) cierre (rellena puntos brillantes sueltos) y apertura (corta puentes finos)
    morph(dk, false); morph(dk, true); morph(dk, true); morph(dk, false);
    // 4) crecimiento de regiones simultáneo desde las semillas (frente geodésico)
    lab.fill(0); dist.fill(-1); let qh = 0, qt = 0; const sdOf = {};
    for (const sd of atlas) {
      let i = sd.i;
      if (!dk[i]) { const b0 = (i / NS2) | 0, s0_ = i % NS2; let bd = 1e9;
        for (let db = -5; db <= 5; db++) for (let dd = -8; dd <= 8; dd++) { const bb = b0 + db, ss = s0_ + dd; if (bb < 0 || bb >= NB || ss < 0 || ss >= NS2) continue; const k = bb * NS2 + ss; if (dk[k] && !lab[k]) { const d = db * db + dd * dd * 0.5; if (d < bd) { bd = d; i = k; } } }
        if (!dk[i]) continue; }
      if (lab[i]) continue;
      lab[i] = sd.id; dist[i] = 0; Q[qt++] = i; sdOf[sd.id] = { p: xy(sd.i), r: sd.rmax, band: sd.band };
    }
    const MAXD = Math.round(9 / ds);
    while (qh < qt) {
      const i = Q[qh++], b = (i / NS2) | 0, s = i - b * NS2, d = dist[i] + 1; if (d > MAXD) continue;
      const nb = [b > 0 ? i - NS2 : -1, b < NB - 1 ? i + NS2 : -1, s > 0 ? i - 1 : -1, s < NS2 - 1 ? i + 1 : -1];
      const so = sdOf[lab[i]];
      for (const k of nb) if (k >= 0 && dk[k] && !lab[k] && so.band[k]) { const q = xy(k); if (Math.hypot(q[0] - so.p[0], q[1] - so.p[1]) > so.r) continue; lab[k] = lab[i]; dist[k] = d; Q[qt++] = k; }
    }
    // 5) comparación con la referencia (áreas en cm², ponderadas por el radio)
    const st = {};
    for (const id of IDS) st[id] = { a: 0, g: 0, x: 0 };
    for (let b = 0; b < NB; b++) for (let s = 0; s < NS2; s++) {
      const i = b * NS2 + s, w = ds * (s + 0.5) * ds * dth, a = lab[i], g = gt[i];
      if (a) st[a].a += w; if (g) st[g].g += w; if (a && a === g) st[a].x += w;
    }
    const out = [];
    for (const id of IDS) { const o = st[id]; if (o.g < 0.3 && o.a < 0.3) continue; out.push({ id, n: CLS[id][0], auto: o.a, ref: o.g, dice: o.a + o.g > 0 ? 2 * o.x / (o.a + o.g) : 0 }); }
    return { lab, gt, stats: out, thr: t, NS2 };
  }

  // dibuja sobre la pantalla: relleno de la segmentación automática y contorno de la referencia
  const scr = { g: null };
  function paint(buf, L, res, W) {
    const { pix, bi, si } = L; if (!scr.g || scr.g.length !== buf.length) scr.g = new Uint8Array(buf.length);
    const G = scr.g; G.fill(0);
    for (let k = 0; k < pix.length; k++) {
      const b = Math.round(bi[k]), s = Math.min(NS2 - 1, Math.round(si[k] / 2)), i = b * NS2 + s, a = res.lab[i];
      G[pix[k]] = res.gt[i] || 255;
      if (a) { const c = CLS[a][1], p = buf[pix[k]], r = p & 255, g = (p >> 8) & 255, bl = (p >> 16) & 255, al = 0.38;
        buf[pix[k]] = 0xff000000 | (((bl * (1 - al) + c[2] * al) | 0) << 16) | (((g * (1 - al) + c[1] * al) | 0) << 8) | ((r * (1 - al) + c[0] * al) | 0); }
    }
    for (let k = 0; k < pix.length; k++) {
      const p = pix[k], v = G[p]; if (!v) continue;
      const l = G[p - 1], u = G[p - W];
      const edge = (l && l !== v && (v !== 255 || l !== 255)) || (u && u !== v && (v !== 255 || u !== 255));
      if (edge) { const id = v !== 255 ? v : (l !== 255 ? l : u), c = CLS[id] ? CLS[id][1] : [255, 255, 255];
        buf[p] = 0xff000000 | (Math.min(255, c[2] + 90) << 16) | (Math.min(255, c[1] + 90) << 8) | Math.min(255, c[0] + 90); }
    }
  }
  return { run, paint, CLS, IDS, reset: () => { atlas = null; atlasKey = ''; } };
})();
