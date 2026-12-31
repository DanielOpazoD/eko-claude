'use strict';
// Interfaz: consola de ecocardiografía, mediciones y galería de registros reales.
(function () {
  const $ = id => document.getElementById(id);
  const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d).replace('.', ',').replace('-', '−') : '—');
  const CAMUS = { '4CH': { frames: 20, ed: 0, es: 19, w: 549, h: 389, mmpx: 0.308 }, '2CH': { frames: 18, ed: 0, es: 17, w: 549, h: 389, mmpx: 0.308 }, edv: 94.0, esv: 34.6, ef: 63.2, sex: 'F', age: 56 };
  const W = 960, H = 640;
  const SPLIT = { ax: 480, ay: 22, R: 272, sx: 60, sy: 318, sw: 860, sh: 262, ey: 590 };
  const FULL = { ax: 480, ay: 44, R: 552 };
  const MODES = [['2d', '2D', 'Bidimensional'], ['color', 'Color', 'Doppler color'], ['m', 'M', 'Modo M'], ['pw', 'Pulsado', 'Doppler pulsado'], ['cw', 'Continuo', 'Doppler continuo'], ['tdi', 'Tisular', 'Doppler tisular']];
  // la lista de vistas se agrupa por ventana; dentro de cada grupo el nombre corto ya no repite la ventana
  const VGROUPS = [['Paraesternal', ['plax', 'rvin']], ['Eje corto', ['psaxav', 'psaxpa', 'psaxmv', 'psaxpm', 'psaxap']], ['Apical', ['a4c', 'a4crv', 'a4ccs', 'a5c', 'a2c', 'a3c']], ['Subcostal', ['sc4c', 'ivc', 'schv']]];
  const VSHORT = { plax: 'Eje largo', rvin: 'Entrada VD', psaxav: 'Aórtico', psaxpa: 'Pulmonar', psaxmv: 'Mitral', psaxpm: 'Papilar', psaxap: 'Ápex', a4c: '4C', a4crv: '4C VD', a4ccs: '4C seno', a5c: '5C', a2c: '2C', a3c: '3C', sc4c: '4C', ivc: 'Cava', schv: 'V. hepáticas' };
  const VIEWDEF = {}, D4 = {}, HAS4D = typeof HEART4D !== 'undefined';
  for (const v of VIEWS.LIST) VIEWDEF[v.id] = v;
  if (HAS4D) for (const p of HEART4D.PLANES) D4[p.id] = { id: p.id, n: p.n, s: p.s, depth: HEART4D.pose(p.id).depth };
  const defs = () => st.src === '4d' ? D4 : VIEWDEF;

  // ---------- estado ----------
  const def = {
    view: 'plax', mode: '2d', gain: -3, dr: 48, depthAdj: 0, tgc: [0, 0, 0, 0], cscale: 0.65, cgain: 0.45,
    sscale: 1.4, base: 0, angle: 0, sgain: -12, gate: 0.4, sweep: 100, labels: true, hr: 68, resp: true, cur: {}, tool: 'cursor',
    probe: { ang: 0, slide: 0, tilt: 0, rot: 0 }, src: '4d', seg: false
  };
  const saved = (window.claude && window.claude.hot && window.claude.hot.data) || {};
  const st = Object.assign({}, def, saved.st || {});
  st.cur = Object.assign({}, st.cur);
  st.probe = Object.assign({ ang: 0, slide: 0, tilt: 0, rot: 0 }, st.probe || {});
  if (st.src === '4d' && !HAS4D) st.src = '2d';
  if (!defs()[st.view]) st.view = 'a4c';
  let frozen = false, tFreeze = 0, scrub = 0, simT = 0, speed = 1, last = performance.now();
  const meas = [];
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ st }));

  // ---------- lienzo ----------
  const cv = $('scr'), ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H), buf = new Uint32Array(img.data.buffer);
  ENGINE.init();
  let lut = null, lutKey = '';
  const strip = { gray: new Uint8Array(SPLIT.sw * SPLIT.sh), t: new Float64Array(SPLIT.sw).fill(NaN), ecg: new Float32Array(SPLIT.sw), eP: new Float32Array(SPLIT.sw), eN: new Float32Array(SPLIT.sw), al: new Float32Array(SPLIT.sw), x: 0, tNext: null, key: '' };
  const colBuf = new Float32Array(SPLIT.sh), colGray = new Uint8Array(SPLIT.sh);

  const isStrip = () => ['m', 'pw', 'cw', 'tdi'].includes(st.mode);
  const layout = () => isStrip() ? SPLIT : FULL;
  // ---------- transductor: angulación y deslizamiento en el plano; inclinación y rotación fuera del plano ----------
  // Fuera del plano, el haz tiene espesor (elevación): entre dos planos vecinos la imagen mezcla ambos
  // (volumen parcial) hasta que domina el plano siguiente.
  const NEI = {
    a4c: { tilt: [null, 'a5c'], rot: [null, 'a2c'] }, a5c: { tilt: ['a4c', null] }, a2c: { rot: ['a4c', null] },
    psaxav: { tilt: [null, 'psaxmv'] }, psaxmv: { tilt: ['psaxav', 'psaxpm'] }, psaxpm: { tilt: ['psaxmv', null] },
    sc4c: { rot: [null, 'ivc'] }, ivc: { rot: ['sc4c', null] }
  };
  const smooth01 = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  function blendInfo() {
    const n = st.src === '4d' ? {} : NEI[st.view] || {}; let best = { id2: null, w: 0 };
    for (const ax of ['tilt', 'rot']) {
      const x = st.probe[ax]; if (!x || !n[ax]) continue;
      const id2 = x < 0 ? n[ax][0] : n[ax][1]; if (!id2) continue;
      const w = smooth01((Math.abs(x) - 0.12) / 0.76); if (w > best.w) best = { id2, w };
    }
    return best;
  }
  function domId() { const b = blendInfo(); return b.w > 0.5 ? b.id2 : st.view; }
  // corazón 3D: el plano se corta del modelo; los cortes se guardan por fase del ciclo (64 por latido)
  const c4 = new Map();
  const adj4 = () => ({ ang: st.probe.ang, slide: st.probe.slide, tilt: st.probe.tilt * 35, rot: st.probe.rot * 90 });
  function view4d(id, S) {
    const a = adj4(), nb = 64, bin = Math.min(nb - 1, Math.floor(S.t / S.T * nb)), ib = Math.round(S.insp * 3);
    const key = [id, a.ang, a.slide, a.tilt, a.rot, bin, ib, S.T.toFixed(4)].join('|');
    let V = c4.get(key);
    if (!V) {
      if (c4.size > 320) c4.clear();
      V = HEART4D.view(PHYS.state(S.s - S.t + (bin + 0.5) * S.T / nb), id, a);
      if (a.ang) V.box = Object.assign({}, V.box, { a0: V.box.a0 - a.ang, a1: V.box.a1 - a.ang });
      c4.set(key, V);
    }
    return V;
  }
  function buildView(id, S) {
    if (st.src === '4d') return view4d(id, S);
    const V = VIEWDEF[id].f(S), a = st.probe.ang * Math.PI / 180;
    if (a || st.probe.slide) { VIEWS.place(V, a, [st.probe.slide, 0]); if (V.box) V.box = Object.assign({}, V.box, { a0: V.box.a0 - st.probe.ang, a1: V.box.a1 - st.probe.ang }); }
    return V;
  }
  function viewObj(t) { return buildView(domId(), PHYS.state(t)); }
  function tPhase(sys) { const C = PHYS.cyc(), a = sys ? C.k.lvot : C.k.mit; let im = 0; for (let i = 0; i < C.n; i++) if (a[i] > a[im]) im = i; return Math.floor(simT / C.T) * C.T + im * PHYS.DT; }
  function depth() { return (st.src === '4d' ? D4[st.view].depth : depthBase[st.view]) + st.depthAdj; }
  const depthBase = {};
  for (const v of VIEWS.LIST) depthBase[v.id] = v.f(PHYS.state(0)).depth;

  function presets(kind) {
    // posiciones sugeridas tomadas en la fase en que se mide: diástole para el flujo de entrada, sístole para la salida
    const d = viewObj(tPhase(false)).presets[kind] || [], sy = viewObj(tPhase(true)).presets[kind] || [];
    return d.map((p, i) => /tracto|aórt|pulmonar|aorta|arteria/i.test(p.n) && sy[i] ? sy[i] : p);
  }
  function ensureCursor() {
    const k = st.mode === 'm' ? 'm' : st.mode === 'tdi' ? 'tdi' : st.mode === 'cw' ? 'cw' : 'pw';
    const key = st.view + ':' + k;
    if (!st.cur[key]) {
      const p = presets(k)[0] || presets('m')[0] || { p: [0, depth() * 0.5] };
      st.cur[key] = { th: Math.atan2(p.p[0], p.p[1]), r: Math.hypot(p.p[0], p.p[1]), n: p.n || '' };
    }
    return st.cur[key];
  }
  function nyqMax(r) { return 0.1647 / Math.max(0.02, r / 100); }
  function specScale() {
    if (st.mode === 'cw') return st.sscale * 4;
    if (st.mode === 'tdi') return 0.2 * st.sscale;
    const c = ensureCursor(); return Math.min(nyqMax(c.r), st.sscale);
  }
  function params() {
    const V = viewObj(simT), b = V.box;
    return {
      gain: st.gain, dr: st.dr, tgc: st.tgc, clut: 0.07, pers: frozen ? 0 : 0.3, depth: depth(),
      cbox: { a0: Math.max(-42, b.a0), a1: Math.min(42, b.a1), r0: b.r0, r1: Math.min(b.r1, depth()) },
      cnyq: Math.min(st.cscale, nyqMax(b.r1)), cgain: st.cgain,
      snyq: specScale(), base: st.mode === 'cw' || st.mode === 'tdi' ? st.base : st.base, angle: st.angle,
      wall: st.mode === 'cw' ? 0.12 : 0.06, sgain: st.sgain, gate: st.gate
    };
  }

  // ---------- trazado (modo M y espectral) ----------
  function stripKey() { const c = isStrip() ? ensureCursor() : {}; return [st.src, st.view, domId(), st.probe.ang, st.probe.slide, st.probe.tilt, st.probe.rot, st.mode, st.sweep, st.depthAdj, st.sscale, st.base, st.angle, c.th, c.r].join('|'); }
  function resetStrip() { strip.gray.fill(0); strip.t.fill(NaN); strip.x = 0; strip.tNext = null; strip.key = stripKey(); }
  function stripColumns(tNow) {
    if (strip.key !== stripKey()) resetStrip();
    const pxs = st.sweep * 3.2, dt = 1 / pxs;
    if (strip.tNext === null) strip.tNext = tNow;
    const P = params(), c = ensureCursor(), Hh = SPLIT.sh;
    let n = 0;
    while (strip.tNext <= tNow && n < 40) {
      const tc = strip.tNext; strip.tNext += dt; n++;
      const S = PHYS.state(tc), V = buildView(domId(), S);
      if (st.mode === 'm') {
        ENGINE.mColumn(V, c.th, P.depth, P, Hh, colBuf);
        for (let j = 0; j < Hh; j++) colGray[j] = colBuf[j] * 255;
        strip.eP[strip.x] = 0; strip.eN[strip.x] = 0; strip.al[strip.x] = 0;
      } else {
        const S0 = PHYS.state(tc - 0.004);
        ENGINE.spectral(st.mode, V, S, S0, c.th, c.r, P, Hh, colBuf);
        ENGINE.specToGray(colBuf, P, colGray);
        strip.eP[strip.x] = colBuf.envP; strip.eN[strip.x] = colBuf.envN; strip.al[strip.x] = colBuf.alias || 0;
      }
      const x = strip.x;
      for (let j = 0; j < Hh; j++) strip.gray[j * SPLIT.sw + x] = colGray[j];
      strip.t[x] = tc; strip.ecg[x] = S.ecg;
      for (let k = 1; k <= 6; k++) { const e = (x + k) % SPLIT.sw; strip.t[e] = NaN; for (let j = 0; j < Hh; j++) strip.gray[j * SPLIT.sw + e] = 0; }
      strip.x = (x + 1) % SPLIT.sw;
    }
    if (n >= 40) strip.tNext = tNow;
  }

  // ---------- render ----------
  let lastRenderT = -1, lastRenderKey = '';
  function render(t) {
    const L = layout(), P = params(), D = P.depth;
    const key = [L.ax, L.ay, L.R].join(',');
    if (key !== lutKey) { lut = ENGINE.makeLUT(W, H, L.ax, L.ay, L.R); lutKey = key; }
    const rk = stripKey() + JSON.stringify(st.probe) + st.gain + st.dr + st.tgc.join() + st.cscale + st.cgain + st.labels + st.sgain + st.seg + st.src;
    const need2D = !frozen || t !== lastRenderT || rk !== lastRenderKey;
    buf.fill(0xff000000);
    if (need2D || !frozen) {
      const S = PHYS.state(t), bi = blendInfo();
      let V = buildView(st.view, S), wd = ENGINE.drawWorld(V), wd2 = null;
      if (bi.w > 0.01) {
        const V2 = buildView(bi.id2, S); wd2 = ENGINE.drawWorld(V2);
        if (bi.w > 0.5) { const tv = V; V = V2; V2._o = tv; const tw = wd; wd = wd2; wd2 = tw; }
      }
      const pol = ENGINE.bmode(wd, D, P, wd2, bi.w > 0.5 ? 1 - bi.w : bi.w);
      const col = st.mode === 'color' ? ENGINE.colorFlow(wd, V, S, D, P) : null;
      V._blend = bi.w > 0.5 ? 1 - bi.w : bi.w;
      render.cache = { pol: pol.slice(), col: col ? col.slice() : null, V, seg: null };
      if (st.seg && typeof SEGM !== 'undefined') render.cache.seg = SEGM.run(render.cache.pol, wd, D, [st.src, st.view, JSON.stringify(st.probe), st.depthAdj, L.R].join('|'));
      lastRenderT = t; lastRenderKey = rk;
    }
    ENGINE.scanConvert(buf, lut, render.cache.pol, render.cache.col);
    if (st.seg && render.cache.seg) { SEGM.paint(buf, lut, render.cache.seg, W); segReport(render.cache.seg); }
    if (isStrip()) blitStrip();
    ctx.putImageData(img, 0, 0);
    overlay(t, L, P, render.cache.V);
  }
  function blitStrip() {
    const { sx, sy, sw, sh } = SPLIT, G = ENGINE.GRAY, tint = st.mode === 'm';
    for (let j = 0; j < sh; j++) {
      const row = (sy + j) * W + sx, src = j * sw;
      for (let x = 0; x < sw; x++) {
        const v = strip.gray[src + x];
        buf[row + x] = tint ? G[v] : (255 << 24) | (Math.min(255, v + 4) << 16) | (v << 8) | v;
      }
    }
  }
  const pxcm = L => L.R / depth();
  const w2s = (L, p) => [L.ax + p[0] * pxcm(L), L.ay + p[1] * pxcm(L)];
  const s2w = (L, X, Y) => [(X - L.ax) / pxcm(L), (Y - L.ay) / pxcm(L)];

  function overlay(t, L, P, V) {
    const c = ctx, D = P.depth, k = pxcm(L), HALF = ENGINE.HALF;
    c.save();
    c.font = '13px system-ui, sans-serif'; c.textBaseline = 'middle';
    // marcador de orientación y escala de profundidad
    c.fillStyle = '#9fd8c8';
    const mx = L.ax + 14 * Math.sin(HALF) + 8, my = L.ay + 14 * Math.cos(HALF) - 10;
    c.beginPath(); c.arc(mx + 6, my, 4, 0, 7); c.fill();
    c.strokeStyle = 'rgba(220,226,232,.7)'; c.fillStyle = 'rgba(220,226,232,.85)'; c.lineWidth = 1;
    const ex = L.ax + L.R * Math.sin(HALF) + 10;
    for (let d = 1; d <= D; d++) {
      const y = L.ay + d * k * Math.cos(0); if (y > L.ay + L.R) break;
      const xx = Math.min(W - 30, ex + 6);
      c.beginPath(); c.moveTo(xx, y); c.lineTo(xx + (d % 5 ? 4 : 9), y); c.stroke();
      if (d % 5 === 0) c.fillText(String(d), xx + 12, y);
    }
    // rótulos anatómicos
    if (st.labels && V && !(V._blend > 0.25)) {
      c.font = '12px system-ui, sans-serif'; c.textAlign = 'center';
      for (const lb of V.labels) {
        const [X, Y] = w2s(L, lb.p), r = Math.hypot(lb.p[0], lb.p[1]), th = Math.atan2(lb.p[0], lb.p[1]);
        if (r > D - 0.3 || Math.abs(th) > HALF - 0.03) continue;
        c.fillStyle = 'rgba(0,0,0,.55)'; const w = c.measureText(lb.t).width + 8; c.fillRect(X - w / 2, Y - 9, w, 18);
        c.fillStyle = '#cfe9e1'; c.fillText(lb.t, X, Y);
      }
      c.textAlign = 'left';
    }
    // caja de color
    if (st.mode === 'color') {
      const b = P.cbox, a0 = b.a0 * Math.PI / 180, a1 = b.a1 * Math.PI / 180;
      c.strokeStyle = 'rgba(235,235,235,.6)'; c.setLineDash([4, 4]); c.beginPath();
      c.arc(L.ax, L.ay, b.r0 * k, Math.PI / 2 - a0, Math.PI / 2 - a1, true);
      c.arc(L.ax, L.ay, b.r1 * k, Math.PI / 2 - a1, Math.PI / 2 - a0, false); c.closePath(); c.stroke(); c.setLineDash([]);
      // barra de color
      const bx = 22, by = 70, bh = 150;
      for (let i = 0; i < bh; i++) { const f = 1 - 2 * i / (bh - 1), col = ENGINE.bart(f); c.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; c.fillRect(bx, by + i, 14, 1); }
      c.fillStyle = '#dfe5ea'; c.fillText('+' + fmt(P.cnyq * 100, 0), bx + 18, by + 4); c.fillText('−' + fmt(P.cnyq * 100, 0), bx + 18, by + bh - 4); c.fillText('cm/s', bx + 18, by + bh / 2);
    }
    // cursor de modo M / volumen de muestra
    if (isStrip()) {
      const cu = ensureCursor(), dx = Math.sin(cu.th), dy = Math.cos(cu.th);
      c.strokeStyle = 'rgba(160,230,210,.85)'; c.setLineDash([3, 4]);
      c.beginPath(); c.moveTo(L.ax, L.ay); c.lineTo(L.ax + dx * D * k, L.ay + dy * D * k); c.stroke(); c.setLineDash([]);
      if (st.mode === 'pw' || st.mode === 'tdi') {
        const g0 = (cu.r - st.gate / 2) * k, g1 = (cu.r + st.gate / 2) * k, px = dy * 7, py = -dx * 7;
        c.lineWidth = 2;
        for (const g of [g0, g1]) { const X = L.ax + dx * g, Y = L.ay + dy * g; c.beginPath(); c.moveTo(X - px, Y - py); c.lineTo(X + px, Y + py); c.stroke(); }
        if (st.angle) { const X = L.ax + dx * cu.r * k, Y = L.ay + dy * cu.r * k, a = cu.th + st.angle * Math.PI / 180; c.beginPath(); c.moveTo(X - Math.sin(a) * 18, Y - Math.cos(a) * 18); c.lineTo(X + Math.sin(a) * 18, Y + Math.cos(a) * 18); c.stroke(); }
        c.lineWidth = 1;
      }
      if (st.mode === 'cw') { const X = L.ax + dx * cu.r * k, Y = L.ay + dy * cu.r * k; c.fillStyle = '#a0e6d2'; c.beginPath(); c.arc(X, Y, 3, 0, 7); c.fill(); }
      drawStripAxes(c, P);
    } else drawEcgFull(c, t);
    // texto de cabecera
    c.fillStyle = '#e4e9ed'; c.font = '13px system-ui, sans-serif';
    { const bi = blendInfo(), d = domId(); let tx = defs()[d].n; if (st.src === '4d') { tx += ' · corazón 3D'; if (st.probe.tilt) tx += ` · inclinación ${fmt(st.probe.tilt * 35, 0)}°`; if (st.probe.rot) tx += ` · rotación ${fmt(st.probe.rot * 90, 0)}°`; }
      if (bi.w > 0.04 && bi.w < 0.96) tx += ` · entre planos (${VIEWDEF[st.view].s} / ${VIEWDEF[bi.id2].s})`; if (st.probe.ang) tx += ` · angulación ${st.probe.ang > 0 ? '+' : '−'}${Math.abs(st.probe.ang)}°`; c.fillText(tx, 14, 16); }
    c.fillStyle = '#aab5bd';
    c.fillText(`Prof. ${fmt(D, 0)} cm   Gan. ${fmt(st.gain, 0)} dB   RD ${st.dr} dB   2,0 MHz`, 14, 34);
    c.textAlign = 'right';
    c.fillText(`FC ${st.hr} lpm${st.resp ? '   resp.' : ''}`, W - 14, 16);
    c.fillText(frozen ? 'PAUSA' + (scrub < -0.004 ? ' ' + fmt(scrub, 2) + ' s' : '') : speed === 1 ? 'Tiempo real' : 'Cámara lenta ×' + fmt(speed, 2), W - 14, 34);
    if (st.mode === 'pw' || st.mode === 'tdi') { const cu = ensureCursor(); c.fillText(`Volumen de muestra a ${fmt(cu.r, 1)} cm · Nyquist ${fmt(P.snyq * 100, 0)} cm/s`, W - 14, 52); }
    c.textAlign = 'left';
    drawCalipers(c, L);
    c.restore();
  }
  function drawEcgFull(c, t) {
    const x0 = 60, x1 = 900, y = 612, span = 3.0;
    c.strokeStyle = '#7fd6a8'; c.lineWidth = 1.4; c.beginPath();
    for (let x = x0; x <= x1; x++) { const tt = t - span + (x - x0) / (x1 - x0) * span, e = PHYS.state(tt).ecg; const Y = y - e * 22; if (x === x0) c.moveTo(x, Y); else c.lineTo(x, Y); }
    c.stroke(); c.lineWidth = 1;
    c.fillStyle = '#7fd6a8'; c.beginPath(); c.arc(x1, y - PHYS.state(t).ecg * 22, 3, 0, 7); c.fill();
  }
  function drawStripAxes(c, P) {
    const { sx, sy, sw, sh, ey } = SPLIT;
    c.strokeStyle = 'rgba(200,210,215,.35)'; c.strokeRect(sx - 0.5, sy - 0.5, sw + 1, sh + 1);
    c.fillStyle = '#c9d3d9'; c.font = '11px system-ui, sans-serif';
    if (st.mode === 'm') {
      const D = P.depth;
      for (let d = 0; d <= D; d++) { const y = sy + d / D * (sh - 1); c.fillRect(sx + sw + 2, y, d % 5 ? 3 : 7, 1); if (d % 5 === 0) c.fillText(String(d), sx + sw + 10, y); }
      c.fillText('cm', sx + sw + 8, sy - 8);
    } else {
      const vmax = P.snyq * (1 + P.base), vmin = -P.snyq * (1 - P.base), span = vmax - vmin;
      const yv = v => sy + (vmax - v) / span * (sh - 1);
      const step = st.mode === 'tdi' ? 0.05 : span > 5 ? 1 : span > 2 ? 0.5 : 0.2;
      for (let v = Math.ceil(vmin / step) * step; v <= vmax + 1e-9; v += step) { const y = yv(v); c.fillRect(sx + sw + 2, y, 5, 1); c.fillText(st.mode === 'tdi' ? fmt(v * 100, 0) : fmt(v, 1), sx + sw + 10, y); }
      c.fillText(st.mode === 'tdi' ? 'cm/s' : 'm/s', sx + sw + 6, sy - 8);
      c.strokeStyle = 'rgba(160,230,210,.7)'; c.beginPath(); c.moveTo(sx, yv(0)); c.lineTo(sx + sw, yv(0)); c.stroke();
    }
    // marcas de tiempo cada 0,2 s y ECG
    c.fillStyle = 'rgba(200,210,215,.7)';
    for (let x = 1; x < sw; x++) { const a = strip.t[x - 1], b = strip.t[x]; if (a === a && b === b && Math.floor(a / 0.2) !== Math.floor(b / 0.2)) c.fillRect(sx + x, sy - 6, 1, Math.floor(b / 1) !== Math.floor(a / 1) ? 6 : 3); }
    c.strokeStyle = '#7fd6a8'; c.lineWidth = 1.3; c.beginPath(); let pen = false;
    for (let x = 0; x < sw; x++) { if (strip.t[x] !== strip.t[x]) { pen = false; continue; } const Y = ey + 22 - strip.ecg[x] * 20; if (!pen) { c.moveTo(sx + x, Y); pen = true; } else c.lineTo(sx + x, Y); }
    c.stroke(); c.lineWidth = 1;
    if (frozen) { // marcador de cine
      const tt = tFreeze + scrub; let bx = -1, bd = 1e9; for (let x = 0; x < sw; x++) { const d = Math.abs(strip.t[x] - tt); if (d < bd) { bd = d; bx = x; } }
      if (bx >= 0 && bd < 0.02) { c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(sx + bx, sy, 1, sh); }
    }
  }

  // ---------- calibradores ----------
  let drag = null;
  function stripVal(x, y) {
    const P = params(), { sx, sy, sh } = SPLIT, xi = Math.max(0, Math.min(SPLIT.sw - 1, Math.round(x - sx)));
    const t = strip.t[xi];
    if (st.mode === 'm') return { t, d: (y - sy) / (sh - 1) * P.depth };
    const vmax = P.snyq * (1 + P.base), vmin = -P.snyq * (1 - P.base);
    return { t, v: vmax - (y - sy) / (sh - 1) * (vmax - vmin) };
  }
  function inStrip(X, Y) { const { sx, sy, sw, sh } = SPLIT; return isStrip() && X >= sx && X < sx + sw && Y >= sy && Y < sy + sh; }
  function describe(m) {
    if (m.kind === '2d') { const d = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]); return `Distancia 2D: ${fmt(d, 2)} cm`; }
    const a = stripVal(m.a[0], m.a[1]), b = stripVal(m.b[0], m.b[1]), dt = Math.abs(b.t - a.t) * 1000;
    if (m.kind === 'm') return `Modo M: ${fmt(Math.abs(b.d - a.d), 2)} cm · ${fmt(dt, 0)} ms`;
    const u = st.mode === 'tdi' ? 100 : 1, un = st.mode === 'tdi' ? 'cm/s' : 'm/s';
    const v1 = Math.abs(a.v), v2 = Math.abs(b.v);
    let s = `Doppler: ${fmt(a.v * u, 2)} y ${fmt(b.v * u, 2)} ${un} · Δt ${fmt(dt, 0)} ms`;
    if (st.mode !== 'tdi') s += ` · gradiente máx. ${fmt(4 * Math.max(v1, v2) ** 2, 1)} mmHg`;
    if (Math.abs(b.v - a.v) > 0.05 && dt > 5 && st.mode !== 'tdi') s += ` · pendiente ${fmt(Math.abs(b.v - a.v) / (dt / 1000), 1)} m/s²`;
    return s;
  }
  function drawCalipers(c, L) {
    const list = drag ? meas.concat([drag]) : meas;
    c.strokeStyle = '#ffe38a'; c.fillStyle = '#ffe38a'; c.lineWidth = 1.3;
    for (const m of list) {
      if (m.view !== st.view || m.mode !== (m.kind === '2d' ? m.mode : st.mode)) continue;
      const A = m.kind === '2d' ? w2s(L, m.a) : m.a, B = m.kind === '2d' ? w2s(L, m.b) : m.b;
      c.setLineDash([5, 4]); c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0], B[1]); c.stroke(); c.setLineDash([]);
      for (const p of [A, B]) { c.beginPath(); c.moveTo(p[0] - 6, p[1]); c.lineTo(p[0] + 6, p[1]); c.moveTo(p[0], p[1] - 6); c.lineTo(p[0], p[1] + 6); c.stroke(); }
    }
    c.lineWidth = 1;
  }
  function canvasXY(e) { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; }
  cv.addEventListener('pointerdown', e => {
    const [X, Y] = canvasXY(e), L = layout();
    if (st.tool === 'cal') {
      cv.setPointerCapture(e.pointerId);
      if (inStrip(X, Y)) drag = { kind: st.mode === 'm' ? 'm' : 'd', a: [X, Y], b: [X, Y], view: st.view, mode: st.mode };
      else { const p = s2w(L, X, Y); drag = { kind: '2d', a: p, b: p, view: st.view, mode: st.mode }; }
      return;
    }
    // cursor / volumen de muestra / caja de color
    const p = s2w(L, X, Y), r = Math.hypot(p[0], p[1]), th = Math.atan2(p[0], p[1]);
    if (p[1] <= 0 || Math.abs(th) > ENGINE.HALF || r > depth()) return;
    if (isStrip()) { const cu = ensureCursor(); cu.th = th; cu.r = r; cu.n = ''; setPresetsUI(); }
  });
  cv.addEventListener('pointermove', e => { if (!drag) return; const [X, Y] = canvasXY(e); drag.b = drag.kind === '2d' ? s2w(layout(), X, Y) : [X, Y]; });
  cv.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag.kind === '2d' ? Math.hypot(drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]) : Math.hypot(drag.b[0] - drag.a[0], drag.b[1] - drag.a[1]);
    if (d > (drag.kind === '2d' ? 0.05 : 3)) { drag.text = describe(drag); meas.push(drag); renderMeas(); }
    drag = null;
  });
  function renderMeas() {
    $('meas').innerHTML = meas.length ? meas.slice(-8).map(m => `<li>${m.text}</li>`).join('') : '<li class="mut">Sin mediciones. Elija «Calibrador» y arrastre sobre la imagen o el trazado.</li>';
  }

  // ---------- medición automática sobre el último latido ----------
  function autoMeasure() {
    if (!isStrip() || st.mode === 'm') { $('auto').textContent = 'La medición automática funciona en Doppler pulsado, continuo y tisular.'; return; }
    const T = PHYS.cyc().T, n = SPLIT.sw, idx = [];
    for (let x = 0; x < n; x++) if (strip.t[x] === strip.t[x]) idx.push(x);
    idx.sort((a, b) => strip.t[a] - strip.t[b]);
    if (idx.length < 50) { $('auto').textContent = 'Espere a que el trazado tenga al menos un latido completo.'; return; }
    const tEnd = strip.t[idx[idx.length - 1]], kB = Math.floor(tEnd / T), tA = (kB - 1) * T, tB = kB * T;
    const sel = idx.filter(x => strip.t[x] >= tA && strip.t[x] < tB);
    if (sel.length < 20) { $('auto').textContent = 'Espere a que el trazado tenga al menos un latido completo.'; return; }
    const dtc = 1 / (st.sweep * 3.2);
    if (sel.some(x => strip.al[x] > 0)) { $('auto').textContent = 'Hay aliasing (la velocidad supera el límite de Nyquist): aumente la escala, baje la línea base o use Doppler continuo, y espere un latido nuevo.'; return; }
    const pos = sel.map(x => strip.eP[x]), neg = sel.map(x => -strip.eN[x]);
    const sp = Math.max(...pos), sn = Math.max(...neg);
    const u = st.mode === 'tdi' ? 100 : 1, un = st.mode === 'tdi' ? 'cm/s' : 'm/s';
    const out = [];
    const peaks = arr => { const pk = []; for (let i = 3; i < arr.length - 3; i++) { const v = arr[i]; if (v > 0.06 * (u === 100 ? 0.05 : 1) && v >= Math.max(...arr.slice(i - 3, i + 4))) { if (!pk.length || i - pk[pk.length - 1] > 12) pk.push(i); else if (v > arr[pk[pk.length - 1]]) pk[pk.length - 1] = i; } } return pk; };
    if (st.mode === 'tdi') {
      const ppk = peaks(pos), npk = peaks(neg);
      if (ppk.length) out.push(`s′ ${fmt(Math.max(...ppk.map(i => pos[i])) * u, 1)} cm/s`);
      const nn = npk.filter(i => neg[i] > 0.02);
      if (nn.length >= 2) { const e = neg[nn[nn.length - 2]] * u, a = neg[nn[nn.length - 1]] * u; out.push(`e′ ${fmt(e, 1)} cm/s`, `a′ ${fmt(a, 1)} cm/s`, `e′/a′ ${fmt(e / a, 2)}`); }
    } else {
      const useP = sp >= sn, arr = useP ? pos : neg, dir = useP ? 'hacia el transductor' : 'alejándose del transductor';
      const vti = arr.reduce((s, v) => s + Math.max(0, v), 0) * dtc * 100;
      out.push(`Vmáx ${fmt(Math.max(...arr), 2)} m/s (${dir})`, `gradiente máx. ${fmt(4 * Math.max(...arr) ** 2, 1)} mmHg`, `ITV del latido ${fmt(vti, 1)} cm`);
      const pk = peaks(arr).filter(i => arr[i] > 0.25 * Math.max(...arr));
      const pn = st.mode === 'pw' ? (ensureCursor().n || '') : '';
      if (/vena pulmonar/i.test(pn) && pk.length >= 2 && useP) {
        const S = arr[pk[0]], D = arr[pk[1]], ar = Math.max(...neg);
        out.push(`S ${fmt(S, 2)} m/s`, `D ${fmt(D, 2)} m/s`, `S/D ${fmt(S / D, 2)}`);
        if (ar > 0.08) out.push(`Ar ${fmt(ar, 2)} m/s`);
      } else if (!/vena|VCI|tracto|arteria/i.test(pn) && pk.length >= 2 && useP && pk.length <= 4) {
        const iA = pk[pk.length - 1], iE = pk.slice(0, -1).reduce((b, i) => arr[i] > arr[b] ? i : b);
        pk.length = 0; pk.push(iE, iA);
        const E = arr[pk[0]], A = arr[pk[1]];
        let i80 = -1, i40 = -1; for (let i = pk[0]; i < pk[1]; i++) { if (i80 < 0 && arr[i] <= 0.8 * E) i80 = i; if (i40 < 0 && arr[i] <= 0.4 * E) { i40 = i; break; } }
        const slope = i40 > i80 && i80 > 0 ? (arr[i80] - arr[i40]) / ((i40 - i80) * dtc) : NaN;
        out.push(`E ${fmt(E, 2)} m/s`, `A ${fmt(A, 2)} m/s`, `E/A ${fmt(E / A, 2)}`);
        if (slope > 0) out.push(`tiempo de desaceleración ${fmt(E / slope * 1000, 0)} ms`);
      }
    }
    $('auto').textContent = 'Último latido completo: ' + out.join(' · ');
  }

  // ---------- controles ----------
  function seg(el, items, get, set, all) {
    if (!all) el.innerHTML = '';
    const bs = all || [];
    for (const [id, label, title] of items) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.dataset.id = id; if (title) b.title = title;
      b.setAttribute('aria-pressed', String(get() === id));
      b.onclick = () => { set(id); for (const o of bs) o.setAttribute('aria-pressed', String(o.dataset.id === get())); };
      el.appendChild(b); bs.push(b);
    }
    return bs;
  }
  // vistas agrupadas por ventana: una fila por grupo, con el nombre completo en el título de cada botón
  let viewBtns = [];
  function viewsUI() {
    const box = $('views'), D = defs(), left = new Set(Object.keys(D)); box.innerHTML = ''; viewBtns = [];
    const pick = id => { st.view = id; $('viewname').textContent = D[id].n; probeUI(); setPresetsUI(); sums(); };
    const group = (name, ids) => {
      if (!ids.length) return;
      const g = document.createElement('div'), h = document.createElement('span'), r = document.createElement('div');
      g.className = 'grp'; h.textContent = name; r.className = 'seg'; g.appendChild(h); g.appendChild(r); box.appendChild(g);
      seg(r, ids.map(id => [id, VSHORT[id] || D[id].s, D[id].n]), () => st.view, pick, viewBtns);
    };
    for (const [name, ids] of VGROUPS) { const here = ids.filter(id => D[id]); here.forEach(id => left.delete(id)); group(name, here); }
    group('Otras', Array.from(left));
    $('viewname').textContent = D[st.view].n;
  }
  viewsUI();
  if (HAS4D) seg($('src'), [['4d', 'Corazón 3D (4D)'], ['2d', 'Vistas dibujadas']], () => st.src, id => {
    st.src = id; if (!defs()[st.view]) st.view = 'a4c'; viewsUI(); probeUI(); setPresetsUI(); $('volbox').hidden = st.src !== '4d'; sums();
  });
  else $('srcbox').hidden = true;
  seg($('modes'), MODES, () => st.mode, id => { st.mode = id; syncPanels(); setPresetsUI(); });
  seg($('tool'), [['cursor', 'Cursor'], ['cal', 'Calibrador']], () => st.tool, id => { st.tool = id; });
  function slider(id, key, out, f = v => v, idx) {
    const el = $(id); el.value = idx === undefined ? st[key] : st[key][idx];
    const upd = () => { const v = parseFloat(el.value); if (idx === undefined) st[key] = v; else st[key][idx] = v; if (out) $(out).textContent = f(v); onParam(key); };
    el.addEventListener("input", upd); if (out) $(out).textContent = f(parseFloat(el.value));
  }
  slider('gain', 'gain', 'gainv', v => fmt(v, 0) + ' dB');
  slider('dr', 'dr', 'drv', v => fmt(v, 0) + ' dB');
  slider('dep', 'depthAdj', 'depv', v => (v > 0 ? '+' : '') + fmt(v, 0) + ' cm');
  for (let i = 0; i < 4; i++) slider('tgc' + i, 'tgc', null, null, i);
  slider('cscale', 'cscale', 'cscalev', v => fmt(v * 100, 0) + ' cm/s');
  slider('cgain', 'cgain', 'cgainv', v => fmt(v * 100, 0) + ' %');
  slider('sscale', 'sscale', 'sscalev', v => '×' + fmt(v, 2));
  slider('base', 'base', 'basev', v => fmt(v * 100, 0) + ' %');
  slider('angle', 'angle', 'anglev', v => fmt(v, 0) + '°');
  slider('sgain', 'sgain', 'sgainv', v => fmt(v, 0) + ' dB');
  slider('gate', 'gate', 'gatev', v => fmt(v * 10, 0) + ' mm');
  slider('sweep', 'sweep', 'sweepv', v => fmt(v, 0) + ' mm/s');
  slider('hr', 'hr', 'hrv', v => fmt(v, 0) + ' lpm');
  slider('pang', 'probe', 'pangv', v => (v > 0 ? '+' : '') + fmt(v, 0) + '°', 'ang');
  slider('pslide', 'probe', 'pslidev', v => (v > 0 ? '+' : '') + fmt(v, 1) + ' cm', 'slide');
  const outOfPlane = (ax, v) => { if (st.src === '4d') return v ? (v > 0 ? '+' : '−') + fmt(Math.abs(v) * (ax === 'tilt' ? 35 : 90), 0) + '°' : '0°'; const n = (NEI[st.view] || {})[ax]; if (!v || !n) return 'en el plano'; const id = v < 0 ? n[0] : n[1]; return id ? `hacia ${VIEWDEF[id].s} ${fmt(Math.abs(v) * 100, 0)} %` : 'en el plano'; };
  slider('ptilt', 'probe', 'ptiltv', v => outOfPlane('tilt', v), 'tilt');
  slider('prot', 'probe', 'protv', v => outOfPlane('rot', v), 'rot');
  function probeUI() {
    const n = NEI[st.view] || {};
    if (st.src === '4d') { for (const id of ['ptilt', 'prot']) { const el = $(id); el.min = -1; el.max = 1; el.disabled = false; el.value = 0; $(id + 'v').textContent = '0°'; } st.probe.tilt = 0; st.probe.rot = 0; return; }
    for (const [ax, id] of [['tilt', 'ptilt'], ['rot', 'prot']]) {
      const el = $(id), pr = n[ax] || [null, null];
      el.min = pr[0] ? -1 : 0; el.max = pr[1] ? 1 : 0; el.disabled = !pr[0] && !pr[1];
      st.probe[ax] = 0; el.value = 0; $(id + 'v').textContent = el.disabled ? 'sin plano vecino aquí' : 'en el plano';
    }
  }
  probeUI();
  $('preset0').onclick = () => { st.probe.ang = 0; st.probe.slide = 0; $('pang').value = 0; $('pslide').value = 0; $('pangv').textContent = '0°'; $('pslidev').textContent = '0 cm'; probeUI(); sums(); };
  $('resp').checked = st.resp; $('resp').onchange = e => { st.resp = e.target.checked; PHYS.P.resp = st.resp; sums(); };
  $('labels').checked = st.labels; $('labels').onchange = e => { st.labels = e.target.checked; };
  $('segchk').checked = st.seg; $('segchk').onchange = e => { st.seg = e.target.checked; $('segout').hidden = !st.seg; if (!st.seg) $('segout').innerHTML = ''; };
  $('segout').hidden = !st.seg; $('volbox').hidden = st.src !== '4d';
  let segT = 0;
  function segReport(res) {
    const now = performance.now(); if (now - segT < 300) return; segT = now;
    const rows = res.stats.filter(o => o.ref >= 1.2 || o.auto >= 1.2).map(o => { const c = SEGM.CLS[o.id][1];
      return `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:rgb(${c[0]},${c[1]},${c[2]})"></span>${o.n}</td><td>${fmt(o.auto, 1)}</td><td>${fmt(o.ref, 1)}</td><td>${fmt(o.dice, 2)}</td></tr>`; }).join('');
    $('segout').innerHTML = `<table><thead><tr><th>Estructura</th><th>Automática cm²</th><th>Modelo cm²</th><th>Dice</th></tr></thead><tbody>${rows}</tbody></table><p class="note">Relleno: segmentación automática sobre la imagen. Línea clara: borde real de la cavidad en el modelo.</p>`;
  }
  $('volbtn').onclick = () => {
    $('volout').textContent = 'Calculando…';
    setTimeout(() => {
      const C = PHYS.cyc(), ed = PHYS.state(tPhaseX(true)), es = PHYS.state(tPhaseX(false));
      const box = [-8.8, 5, -6, 5, -1.5, 14.2], v = (S, c) => HEART4D.volume(S, [c], box);
      const lvd = v(ed, 12), lvs = v(es, 12), rvd = v(ed, 13), rvs = v(es, 13), lad = v(ed, 14), las = v(es, 14);
      const sd = HEART4D.simpson(HEART4D.disks(ed, 'a4c'), HEART4D.disks(ed, 'a2c')), ss = HEART4D.simpson(HEART4D.disks(es, 'a4c'), HEART4D.disks(es, 'a2c'));
      $('volout').innerHTML = `<table><thead><tr><th></th><th>Diástole mL</th><th>Sístole mL</th><th>FE %</th></tr></thead><tbody>
        <tr><td>VI, volumen 3D real del modelo</td><td>${fmt(lvd, 0)}</td><td>${fmt(lvs, 0)}</td><td>${fmt(100 * (lvd - lvs) / lvd, 0)}</td></tr>
        <tr><td>VI, Simpson biplano (A4C + A2C)</td><td>${fmt(sd, 0)}</td><td>${fmt(ss, 0)}</td><td>${fmt(100 * (sd - ss) / sd, 0)}</td></tr>
        <tr><td>VD, volumen 3D</td><td>${fmt(rvd, 0)}</td><td>${fmt(rvs, 0)}</td><td>${fmt(100 * (rvd - rvs) / rvd, 0)}</td></tr>
        <tr><td>AI, volumen 3D</td><td>${fmt(lad, 0)}</td><td>${fmt(las, 0)}</td><td></td></tr></tbody></table>`;
    }, 30);
  };
  function tPhaseX(mx) { const C = PHYS.cyc(); let im = 0; for (let i = 0; i < C.n; i++) if (mx ? C.k.phi[i] > C.k.phi[im] : C.k.phi[i] < C.k.phi[im]) im = i; return Math.floor(simT / C.T) * C.T + im * PHYS.DT; }
  function onParam(k) { if (k === 'hr') { PHYS.P.hr = st.hr; modelTable(); } sums(); }
  // resumen de cada sección plegada: se lee el ajuste sin abrirla
  function sums() {
    if (!$('simg')) return;
    $('simg').textContent = `${fmt(st.gain, 0)} dB · RD ${fmt(st.dr, 0)} · ${fmt(depth(), 0)} cm`;
    const pr = st.probe, mv = [];
    if (pr.ang) mv.push(`ang. ${pr.ang > 0 ? '+' : '−'}${fmt(Math.abs(pr.ang), 0)}°`);
    if (pr.slide) mv.push(`desl. ${pr.slide > 0 ? '+' : '−'}${fmt(Math.abs(pr.slide), 1)} cm`);
    if (pr.tilt) mv.push('inclinado'); if (pr.rot) mv.push('rotado');
    $('sprobe').textContent = mv.length ? mv.join(' · ') : 'centrado';
    $('spat').textContent = `${fmt(st.hr, 0)} lpm${st.resp ? ' · respira' : ''}`;
  }
  PHYS.P.hr = st.hr; PHYS.P.resp = st.resp;
  function syncPanels() {
    $('pcolor').hidden = st.mode !== 'color';
    $('pspec').hidden = !['pw', 'cw', 'tdi'].includes(st.mode);
    $('pstrip').hidden = !isStrip();
    $('autobtn').hidden = !['pw', 'cw', 'tdi'].includes(st.mode);
    $('gatebox').hidden = !['pw', 'tdi'].includes(st.mode);
    $('anglebox').hidden = !['pw', 'cw'].includes(st.mode);
  }
  function setPresetsUI() {
    const el = $('presets'); el.innerHTML = '';
    if (!isStrip()) { el.innerHTML = '<span class="mut">Elija modo M o Doppler para colocar el cursor.</span>'; return; }
    const k = st.mode === 'm' ? 'm' : st.mode;
    const list = presets(k);
    if (!list.length) { el.innerHTML = '<span class="mut">Sin posiciones sugeridas en esta vista; toque la imagen para colocar el cursor.</span>'; return; }
    for (const p of list) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = p.n;
      b.onclick = () => { const cu = ensureCursor(); cu.th = Math.atan2(p.p[0], p.p[1]); cu.r = Math.hypot(p.p[0], p.p[1]); cu.n = p.n; };
      el.appendChild(b);
    }
  }
  // ---------- reproducción: pausa, cuadro a cuadro, cine y velocidad ----------
  const ICON = { play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z"/></svg>', pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3" height="11"/><rect x="9.5" y="2.5" width="3" height="11"/></svg>' };
  const FRAME = 1 / 30, CINE = 3;
  function syncTransport() {
    const b = $('play'); b.innerHTML = frozen ? ICON.play : ICON.pause;
    b.title = (frozen ? 'Reproducir' : 'Pausa') + ' (barra espaciadora)'; b.setAttribute('aria-label', frozen ? 'Reproducir' : 'Pausa');
    $('cine').value = frozen ? scrub : 0;
    $('cinev').textContent = !frozen ? 'En vivo' : scrub < -0.004 ? fmt(scrub, 2) + ' s' : 'Pausa';
  }
  function setPaused(p) { if (p === frozen) return; frozen = p; if (frozen) tFreeze = simT; scrub = 0; syncTransport(); }
  // un cuadro atrás recorre el cine guardado (hasta 3 s); un cuadro adelante vuelve por él y, al llegar al final, avanza el corazón
  function step(d) {
    if (!frozen) setPaused(true);
    if (d < 0) scrub = Math.max(-Math.min(CINE, tFreeze), scrub - FRAME);
    else if (scrub < -FRAME / 2) scrub = Math.min(0, scrub + FRAME);
    else { scrub = 0; simT += FRAME; tFreeze = simT; if (isStrip()) stripColumns(simT); }
    syncTransport();
  }
  $('play').onclick = () => setPaused(!frozen);
  $('stepb').onclick = () => step(-1);
  $('stepf').onclick = () => step(1);
  $('cine').addEventListener('input', e => { if (!frozen) setPaused(true); scrub = Math.max(-Math.min(CINE, tFreeze), parseFloat(e.target.value)); syncTransport(); });
  seg($('speed'), [['0.25', '¼', 'Un cuarto de la velocidad real'], ['0.5', '½', 'La mitad de la velocidad real'], ['1', '1×', 'Velocidad real']], () => String(speed), id => { speed = parseFloat(id); });
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const tn = e.target && e.target.tagName;
    if (tn === 'INPUT' || tn === 'TEXTAREA' || tn === 'SELECT') return;
    if (e.key === ' ' || e.code === 'Space') { if (tn === 'BUTTON' || tn === 'SUMMARY') return; e.preventDefault(); setPaused(!frozen); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  });
  syncTransport();
  $('clear').onclick = () => { meas.length = 0; renderMeas(); };
  $('autobtn').onclick = autoMeasure;
  syncPanels(); setPresetsUI(); renderMeas(); sums();

  // ---------- valores del modelo ----------
  function modelTable() {
    const rows = REFS.rows(), est = r => r.ok === null ? '—' : r.ok ? 'en rango' : '<strong>fuera de rango</strong>';
    $('model').innerHTML = rows.map(r => `<tr><th scope="row">${r.n}</th><td>${r.txt}</td><td>${r.ref}</td><td>${est(r)}</td><td class="src">${r.src}</td></tr>`).join('');
    $('paciente').textContent = 'Paciente simulado: ' + REFS.paciente() + '.';
  }
  modelTable();
  // las filas que se miden en el corazón 3D (Simpson, aurículas, VD) se calculan por pasos después de la primera imagen
  if (HAS4D) { const pasos = REFS.pasos3d(); const sig = () => { const f = pasos.shift(); if (f) { f(); setTimeout(sig, 60); } else modelTable(); }; setTimeout(sig, 1200); }

  // ---------- bucle ----------
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!frozen) simT += dt * speed;
    const t = frozen ? tFreeze + scrub : simT;
    if (isStrip() && !frozen) stripColumns(simT);
    render(t);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------- registros reales HeartCycle ----------
  const gcv = $('gcv'), gctx = gcv.getContext('2d');
  let gsel = HC_STRIPS[0], gimg = new Image(), gmeas = [], gdrag = null;
  function gLoad(s) {
    gsel = s; gmeas = []; gimg = new Image(); gimg.onload = gDraw; gimg.src = 'real/' + s.id + '.jpg';
    $('ginfo').textContent = `${s.title}. Voluntario ${s.subject}. ${s.mode === 'M' ? 'Calibre por puntos de profundidad (1 cm).' : 'Escala de velocidad leída de la pantalla.'}`;
    $('gout').textContent = 'Arrastre sobre la imagen para medir.';
  }
  function gDraw() {
    const s = gsel; gcv.width = s.w; gcv.height = s.h;
    gctx.drawImage(gimg, 0, 0);
    const tx = t => (t - s.t0) / s.dt;
    gctx.font = '11px system-ui, sans-serif';
    gctx.fillStyle = 'rgba(127,214,168,.9)';
    for (const r of s.rpeaks || []) { const x = tx(r); gctx.fillRect(x, 0, 1, 10); gctx.fillText('R', x + 2, 9); }
    const valid = a => (a || []).filter(v => v > 0.01);
    gctx.fillStyle = 'rgba(255,227,138,.9)';
    for (const r of valid(s.avo)) { const x = tx(r); gctx.fillRect(x, 12, 1, 8); }
    gctx.fillStyle = 'rgba(255,160,140,.9)';
    for (const r of valid(s.avc)) { const x = tx(r); gctx.fillRect(x, 12, 1, 8); }
    gctx.strokeStyle = '#ffe38a'; gctx.lineWidth = 1.3;
    for (const m of gdrag ? gmeas.concat([gdrag]) : gmeas) { gctx.setLineDash([5, 4]); gctx.beginPath(); gctx.moveTo(m.a[0], m.a[1]); gctx.lineTo(m.b[0], m.b[1]); gctx.stroke(); gctx.setLineDash([]); }
  }
  function gVal(m) {
    const s = gsel, dt = Math.abs(m.b[0] - m.a[0]) * s.dt * 1000;
    if (s.mode === 'M') return `${fmt(Math.abs(m.b[1] - m.a[1]) / s.pxcm, 2)} cm · ${fmt(dt, 0)} ms`;
    const v = y => (s.base_row - y) / s.pxms;
    return `${fmt(v(m.a[1]), 2)} y ${fmt(v(m.b[1]), 2)} m/s · Δt ${fmt(dt, 0)} ms`;
  }
  const gXY = e => { const r = gcv.getBoundingClientRect(); return [(e.clientX - r.left) * gcv.width / r.width, (e.clientY - r.top) * gcv.height / r.height]; };
  gcv.addEventListener('pointerdown', e => { gcv.setPointerCapture(e.pointerId); const p = gXY(e); gdrag = { a: p, b: p }; });
  gcv.addEventListener('pointermove', e => { if (!gdrag) return; gdrag.b = gXY(e); $('gout').textContent = gVal(gdrag); gDraw(); });
  gcv.addEventListener('pointerup', () => { if (gdrag) { gmeas = [gdrag]; $('gout').textContent = gVal(gdrag); gdrag = null; gDraw(); } });
  seg($('gsel'), HC_STRIPS.map(s => [s.id, s.mode === 'M' ? 'Modo M · ' + s.subject : (s.id.startsWith('cw') ? 'Doppler 4 m/s · ' : 'Doppler 1,5 m/s · ') + s.subject]), () => gsel.id, id => gLoad(HC_STRIPS.find(s => s.id === id)));
  gLoad(HC_STRIPS[0]);

  // ---------- gráfico PEP / LVET ----------
  (function chart() {
    const rows = HC_STATS.rows, Wc = 560, Hc = 300, m = { l: 52, r: 14, t: 16, b: 40 };
    const x = v => m.l + (v - 50) / 50 * (Wc - m.l - m.r), y = v => Hc - m.b - v / 400 * (Hc - m.t - m.b);
    let s = `<svg viewBox="0 0 ${Wc} ${Hc}" role="img" aria-label="Período preeyectivo y tiempo de eyección frente a frecuencia cardíaca en HeartCycle">`;
    for (let v = 0; v <= 400; v += 100) s += `<line x1="${m.l}" x2="${Wc - m.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    for (let v = 50; v <= 100; v += 10) s += `<text x="${x(v)}" y="${Hc - m.b + 18}" text-anchor="middle">${v}</text>`;
    s += `<text x="${(Wc + m.l) / 2}" y="${Hc - 6}" text-anchor="middle">Frecuencia cardíaca (lpm)</text><text x="14" y="${(Hc - m.b) / 2}" transform="rotate(-90 14 ${(Hc - m.b) / 2})" text-anchor="middle">ms</text>`;
    for (const r of rows) s += `<circle cx="${x(r[0])}" cy="${y(r[2])}" r="3" class="p1"/><circle cx="${x(r[0])}" cy="${y(r[1])}" r="3" class="p2"/>`;
    s += `<line x1="${x(50)}" y1="${y(-1.158 * 50 + 347)}" x2="${x(100)}" y2="${y(-1.158 * 100 + 347)}" class="f1"/><line x1="${x(50)}" y1="${y(-0.888 * 50 + 119.3)}" x2="${x(100)}" y2="${y(-0.888 * 100 + 119.3)}" class="f2"/>`;
    s += `<text x="${x(88)}" y="${y(262)}" class="l1">eyección</text><text x="${x(88)}" y="${y(60)}" class="l2">preeyectivo</text></svg>`;
    $('chart').innerHTML = s;
  })();

  // ---------- CAMUS ----------
  const ccv = $('ccv'), cctx = ccv.getContext('2d');
  let cv_ = '4CH', cframes = [], cgt = {}, cplay = true, cidx = 0, cdir = 1, clast = 0, cshow = true, cdrag = null, cmeas = null;
  function cLoad(v) {
    cv_ = v; const M = CAMUS[v]; cframes = []; cidx = 0; cdir = 1; cmeas = null;
    for (let i = 0; i < M.frames; i++) { const im = new Image(); im.src = `camus/${v}_${String(i).padStart(2, '0')}.jpg`; cframes.push(im); }
    cgt = { ED: new Image(), ES: new Image() }; cgt.ED.src = `camus/${v}_ED_gt.png`; cgt.ES.src = `camus/${v}_ES_gt.png`;
    ccv.width = M.w; ccv.height = M.h;
  }
  function cDraw(now) {
    const M = CAMUS[cv_];
    if (cplay && now - clast > 45) { clast = now; cidx += cdir; if (cidx >= M.frames - 1 || cidx <= 0) cdir = -cdir; cidx = Math.max(0, Math.min(M.frames - 1, cidx)); }
    const im = cframes[cidx];
    if (im && im.complete && im.naturalWidth) {
      cctx.drawImage(im, 0, 0);
      if (cshow && (cidx === M.ed || cidx === M.es)) { const g = cidx === M.ed ? cgt.ED : cgt.ES; if (g.complete && g.naturalWidth) cctx.drawImage(g, 0, 0); }
      cctx.fillStyle = '#e4e9ed'; cctx.font = '13px system-ui, sans-serif';
      cctx.fillText(`${cv_ === '4CH' ? 'Apical 4 cámaras' : 'Apical 2 cámaras'} · cuadro ${cidx + 1}/${M.frames}${cidx === M.ed ? ' · fin de diástole' : cidx === M.es ? ' · fin de sístole' : ''}`, 10, 18);
      const m = cdrag || cmeas;
      if (m) { cctx.strokeStyle = '#ffe38a'; cctx.setLineDash([5, 4]); cctx.beginPath(); cctx.moveTo(m.a[0], m.a[1]); cctx.lineTo(m.b[0], m.b[1]); cctx.stroke(); cctx.setLineDash([]); }
    }
    requestAnimationFrame(cDraw);
  }
  const cXY = e => { const r = ccv.getBoundingClientRect(); return [(e.clientX - r.left) * ccv.width / r.width, (e.clientY - r.top) * ccv.height / r.height]; };
  const cTxt = m => `${fmt(Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) * CAMUS[cv_].mmpx / 10, 2)} cm`;
  ccv.addEventListener('pointerdown', e => { ccv.setPointerCapture(e.pointerId); const p = cXY(e); cdrag = { a: p, b: p }; });
  ccv.addEventListener('pointermove', e => { if (!cdrag) return; cdrag.b = cXY(e); $('cout').textContent = cTxt(cdrag); });
  ccv.addEventListener('pointerup', () => { if (cdrag) { cmeas = cdrag; $('cout').textContent = cTxt(cdrag); cdrag = null; } });
  seg($('csel'), [['4CH', 'Apical 4 cámaras'], ['2CH', 'Apical 2 cámaras']], () => cv_, cLoad);
  $('cplay').onclick = () => { cplay = !cplay; $('cplay').textContent = cplay ? 'Pausa' : 'Reproducir'; };
  $('cprev').onclick = () => { cplay = false; $('cplay').textContent = 'Reproducir'; cidx = Math.max(0, cidx - 1); };
  $('cnext').onclick = () => { cplay = false; $('cplay').textContent = 'Reproducir'; cidx = Math.min(CAMUS[cv_].frames - 1, cidx + 1); };
  $('cgt').onchange = e => { cshow = e.target.checked; };
  $('cinfo').textContent = `Paciente 1 de CAMUS: mujer de ${CAMUS.age} años, calidad de imagen buena. Volúmenes del VI de referencia (biplano): fin de diástole ${fmt(CAMUS.edv, 0)} ml, fin de sístole ${fmt(CAMUS.esv, 1)} ml, FE ${fmt(CAMUS.ef, 1)} %. El cine cubre medio ciclo, de fin de diástole a fin de sístole, y se reproduce de ida y vuelta.`;
  cLoad('4CH'); requestAnimationFrame(cDraw);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { cplay = false; $('cplay').textContent = 'Reproducir'; }
})();
