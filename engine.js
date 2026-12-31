'use strict';
// Motor de imagen: tejido con speckle, muestreo polar, cadena de señal, conversión de barrido,
// Doppler color, espectral (PW, CW, tisular) y modo M. Unidades: cm, s, m/s.
const ENGINE = (() => {
  const PXCM = 32, WW = 768, WH = 768, X0 = 12, TN = 256;
  const REG = { lv: 1, la: 2, ao: 3, rv: 4, ra: 5, pa: 6, ivc: 7, hv: 8, dao: 9, cs: 10, pt: 11 };
  const MAT = {
    deep: { a: 0.16, sx: 2.6, sy: 1.5, band: 2 }, chest: { a: 0.40, sx: 2.4, sy: 1.3, band: 1 }, fat: { a: 0.24, sx: 2.6, sy: 1.3 },
    fasc: { a: 0.95, sx: 2.4, sy: 1.2 }, myo: { a: 0.36, sx: 2.3, sy: 1.4 }, awall: { a: 0.36, sx: 2.3, sy: 1.4 },
    peri: { a: 0.80, sx: 2.6, sy: 1.3 }, valve: { a: 1.0, sx: 1.4, sy: 1.2 }, chord: { a: 0.22, sx: 1.4, sy: 1.2 },
    aowall: { a: 0.52, sx: 2.2, sy: 1.3 }, mod: { a: 0.40, sx: 2.0, sy: 1.4 }, liver: { a: 0.24, sx: 1.9, sy: 1.5, band: 2 },
    dia: { a: 1.05, sx: 2.4, sy: 1.3 }, ias: { a: 0.30, sx: 2.3, sy: 1.4 }
  };
  // velos y cuerdas en tres niveles de brillo, del velo paralelo al haz al velo cruzado de frente. Se elige el nivel en vez
  // de dibujar con transparencia, porque la transparencia mezclaba la fase del velo con la del fondo. Los niveles quedan
  // cerca entre sí: el velo cruzado de frente ya brilla más por ser un reflector liso que suma en fase
  const LEAFA = [0.55, 0.60, 0.65];
  for (const m of ['valve', 'chord']) { MAT[m].leaf = 1; LEAFA.forEach((al, k) => { MAT[m + '_' + k] = { a: MAT[m].a * al * al, sx: MAT[m].sx, sy: MAT[m].sy, leaf: 1 }; }); }
  MAT.valvep = { a: MAT.valve.a * 0.55 * 0.55, sx: MAT.valve.sx, sy: MAT.valve.sy }; // velo visto de cara (banda): moteado normal, sin reflejo liso
  const leafMat = (m, al) => al < 0.65 ? m + '_0' : al < 0.85 ? m + '_1' : m + '_2';
  for (const r in REG) MAT['b_' + r] = { a: 0.010, sx: 2.0, sy: 1.4, reg: REG[r] };
  const PHV = 64, LEAFW = 0.42;
  const sm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  const THIN = { peri: 1, awall: 1, aowall: 1, ias: 1, fat: 1 };

  // ---------- generador pseudoaleatorio con semilla ----------
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + 0.5) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());

  // ---------- texturas de speckle: suma compleja de dispersores filtrada por la PSF ----------
  function blurWrap(a, N, sx, sy) {
    const tmp = new Float32Array(N * N), out = new Float32Array(N * N);
    const ker = s => { const r = Math.max(1, Math.ceil(2.5 * s)), k = []; let t = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * s * s)); k.push(v); t += v; } return { r, k: k.map(v => v / t) }; };
    const kx = ker(sx), ky = ker(sy);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let s = 0; for (let i = -kx.r; i <= kx.r; i++) s += a[y * N + ((x + i + N) % N)] * kx.k[i + kx.r]; tmp[y * N + x] = s;
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let s = 0; for (let i = -ky.r; i <= ky.r; i++) s += tmp[((y + i + N) % N) * N + x] * ky.k[i + ky.r]; out[y * N + x] = s;
    }
    return out;
  }
  const fieldCache = {};
  function speckleField(sx, sy) {
    const key = sx + ':' + sy; if (fieldCache[key]) return fieldCache[key];
    const N = TN, re = new Float32Array(N * N), im = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) { re[i] = gauss(); im[i] = gauss(); }
    const br = blurWrap(re, N, sx, sy), bi = blurWrap(im, N, sx, sy), m = new Float32Array(N * N);
    let t = 0; for (let i = 0; i < N * N; i++) { m[i] = Math.hypot(br[i], bi[i]); t += m[i]; }
    t /= N * N; for (let i = 0; i < N * N; i++) m[i] /= t;
    return (fieldCache[key] = m);
  }
  const tiles = {}, pats = {};
  function lowField(sig) {
    const N = TN, a = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) a[i] = gauss();
    const b = blurWrap(a, N, sig, sig); let m = 0, v = 0;
    for (let i = 0; i < N * N; i++) { m += b[i]; v += b[i] * b[i]; }
    m /= N * N; v = Math.sqrt(v / (N * N) - m * m) || 1;
    for (let i = 0; i < N * N; i++) b[i] = (b[i] - m) / v;
    return b;
  }
  function buildTextures(ctx) {
    seed = 777;
    const N = TN, phase = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) phase[i] = Math.floor(rnd() * 256);
    // velos y cuerdas son reflectores lisos: fase constante (PHV), que el formador de imagen reconoce y no gira haz por haz.
    // Con fase al azar, o girada distinta en cada haz, un velo paralelo al haz salía como una pila de rayas
    const het = lowField(5), het2 = lowField(14);
    for (const name in MAT) {
      const M = MAT[name], f = speckleField(M.sx, M.sy), amp = new Float32Array(N * N), smooth = new Float32Array(N * N);
      let band = null;
      if (M.band) { band = new Float32Array(N); let v = 0; for (let y = 0; y < N; y++) { v = 0.85 * v + 0.15 * gauss(); band[y] = v; } }
      const hk = M.reg ? 0.35 : name === 'myo' || name === 'awall' ? 0.30 : name === 'peri' || name === 'fat' ? 0.55 : name === 'deep' ? 0.45 : 0.18;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let a = M.a;
        const i = y * N + x;
        const bnd = M.band === 1 ? Math.max(0.45, 1 + 0.55 * band[y]) : M.band === 2 ? 1 + 0.12 * band[y] : 1;
        smooth[i] = a * bnd * Math.max(0.2, 1 + hk * het[i] + 0.12 * het2[i]);
        if (M.band === 1) a *= Math.max(0.25, 1 + 1.1 * band[y]);
        if (M.band === 2) a *= 1 + 0.25 * band[y];
        amp[i] = M.leaf ? a * (0.85 + 0.15 * f[i]) : a * f[i];
      }
      tiles[name] = amp;
      const c = document.createElement('canvas'); c.width = N; c.height = N;
      const cx = c.getContext('2d'), id = cx.createImageData(N, N);
      for (let i = 0; i < N * N; i++) {
        id.data[4 * i] = Math.round(255 * Math.sqrt(Math.min(1, smooth[i] / 2.5)));
        id.data[4 * i + 1] = M.reg || 0; id.data[4 * i + 2] = M.leaf ? PHV : phase[i]; id.data[4 * i + 3] = 255;
      }
      cx.putImageData(id, 0, 0);
      pats[name] = ctx.createPattern(c, 'repeat');
    }
  }

  // ---------- mundo (corte anatómico) ----------
  let wc = null, wctx = null, tc = null, tctx = null;
  function init() {
    wc = document.createElement('canvas'); wc.width = WW; wc.height = WH;
    wctx = wc.getContext('2d', { willReadFrequently: true });
    // mapa auxiliar del miocardio (blanco = músculo ventricular) para la anisotropía del eco
    tc = document.createElement('canvas'); tc.width = WW; tc.height = WH;
    tctx = tc.getContext('2d', { willReadFrequently: true });
    wctx.imageSmoothingEnabled = false;
    buildTextures(wctx);
  }
  function patFor(m, an) {
    const p = pats[m] || pats.deep;
    if (an.m) { const m = an.m; p.setTransform(new DOMMatrix([m[0], m[2], m[1], m[3], m[4], m[5]]).scale(1 / PXCM)); return p; }
    p.setTransform(new DOMMatrix().translate(an.o[0], an.o[1]).rotate(an.a * 180 / Math.PI).scale(1 / PXCM));
    return p;
  }
  function drawWorld(V) {
    const c = wctx;
    c.setTransform(PXCM, 0, 0, PXCM, X0 * PXCM, 0);
    c.fillStyle = patFor('deep', { o: [0, 0], a: 0 }); c.fillRect(-X0, 0, WW / PXCM, WH / PXCM);
    c.lineJoin = 'round'; c.lineCap = 'round';
    for (const s of V.shapes) {
      const p = s.pts; if (!p.length) continue;
      c.beginPath(); c.moveTo(p[0][0], p[0][1]);
      for (let i = 1; i < p.length; i++) c.lineTo(p[i][0], p[i][1]);
      const pt = patFor(s.m, s.an);
      if (s.rings) {
        c.beginPath();
        for (const r of s.rings) { c.moveTo(r[0][0], r[0][1]); for (let i = 1; i < r.length; i++) c.lineTo(r[i][0], r[i][1]); c.closePath(); }
        c.fillStyle = pt; c.fill('evenodd'); c.strokeStyle = pt; c.lineWidth = 0.05; c.stroke();
      } else if (s.k === 'p') { c.closePath(); c.fillStyle = s.m === 'valve' ? patFor('valvep', s.an) : pt; c.fill(); }
      else if (s.m === 'valve' || s.m === 'chord') {
        // velos finos: casi todo su eco es especular, así que brillan cuando el haz los cruza de frente y se
        // apagan cuando quedan paralelos al haz (p. ej., velos abiertos en las vistas apicales)
        // se dibuja como una cinta continua de ancho variable (más gruesa en la inserción, más fina en el borde libre);
        // con trazos de extremos redondos los vértices se superponían y el velo parecía un rosario de cuentas
        const n = p.length, nx = new Float32Array(n), ny = new Float32Array(n), hw = new Float32Array(n);
        for (let i = 0; i < n; i++) { const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)], tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty) || 1e-9;
          nx[i] = -ty / tl; ny[i] = tx / tl; hw[i] = (s.wp ? s.wp[i] : s.w) / 2; }
        // un solo relleno por velo: con un trozo por segmento, las juntas se sumaban y un velo paralelo al haz salía rayado
        let sa = 0, sl = 0;
        for (let i = 1; i < n; i++) {
          const a = p[i - 1], b = p[i], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, ml = Math.hypot(mx, my) || 1, ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1e-9;
          const sn = Math.abs(mx * ey - my * ex) / (ml * el); sa += (0.50 + 0.50 * sn * sn) * el; sl += el;
        }
        c.fillStyle = patFor(leafMat(s.m, sl > 0 ? sa / sl : 1), s.an); // el piso de 0,5 evita que los velos abiertos desaparezcan en las vistas apicales
        c.beginPath(); c.moveTo(p[0][0] + nx[0] * hw[0], p[0][1] + ny[0] * hw[0]);
        for (let i = 1; i < n; i++) c.lineTo(p[i][0] + nx[i] * hw[i], p[i][1] + ny[i] * hw[i]);
        for (let i = n - 1; i >= 0; i--) c.lineTo(p[i][0] - nx[i] * hw[i], p[i][1] - ny[i] * hw[i]);
        c.closePath(); c.fill();
      }
      else { c.strokeStyle = pt; c.lineWidth = s.w; c.stroke(); }
    }
    const data = c.getImageData(0, 0, WW, WH).data;
    // mismo dibujo en el mapa auxiliar, un canal por tipo de tejido: rojo = miocardio ventricular (anisotropía),
    // verde = fondo sin estructura (pulmón y mediastino alrededor del corazón), azul = paredes finas y pericardio
    const t = tctx; t.setTransform(PXCM, 0, 0, PXCM, X0 * PXCM, 0); t.fillStyle = '#0f0'; t.fillRect(-X0, 0, WW / PXCM, WH / PXCM);
    for (const s of V.shapes) {
      const p = s.pts; if (!p.length) continue;
      const col = s.m === 'myo' ? '#f00' : THIN[s.m] ? '#00f' : s.m === 'deep' ? '#0f0' : '#000';
      if (s.rings) { t.beginPath(); for (const r of s.rings) { t.moveTo(r[0][0], r[0][1]); for (let i = 1; i < r.length; i++) t.lineTo(r[i][0], r[i][1]); t.closePath(); } t.fillStyle = col; t.fill('evenodd'); }
      else { t.beginPath(); t.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) t.lineTo(p[i][0], p[i][1]);
        if (s.k === 'p') { t.closePath(); t.fillStyle = col; t.fill(); } else { t.strokeStyle = col; t.lineWidth = s.w; t.stroke(); } }
    }
    const td = t.getImageData(0, 0, WW, WH).data, tag = new Uint8Array(WW * WH), bgm = new Uint8Array(WW * WH), thin = new Uint8Array(WW * WH);
    for (let i = 0; i < tag.length; i++) { tag[i] = td[i << 2]; bgm[i] = td[(i << 2) + 1]; thin[i] = td[(i << 2) + 2]; }
    data.bg = bgm; data.thin = thin;
    data.tag = tag;
    return data;
  }

  // ---------- consulta analítica de un punto (modo M y espectral) ----------
  function prep(V) {
    if (V._bb) return;
    V._bb = V.shapes.map(s => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of s.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
      const e = s.k === 'l' ? s.w / 2 : 0;
      return [x0 - e, y0 - e, x1 + e, y1 + e];
    });
  }
  function inPoly(p, x, y) {
    let w = 0;
    for (let i = 0, n = p.length, j = n - 1; i < n; j = i++) {
      const a = p[j], b = p[i];
      if (a[1] <= y) { if (b[1] > y && (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]) > 0) w++; }
      else if (b[1] <= y && (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]) < 0) w--;
    }
    return w !== 0;
  }
  function nearLine(p, x, y, h) {
    const h2 = h * h;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1], ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey || 1e-9;
      let t = ((x - a[0]) * ex + (y - a[1]) * ey) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - a[0] - t * ex, dy = y - a[1] - t * ey;
      if (dx * dx + dy * dy <= h2) return true;
    }
    return false;
  }
  function tileAt(m, an, x, y) {
    const t = tiles[m] || tiles.deep;
    if (an.m) { const q = an.m, dt = q[0] * q[3] - q[1] * q[2] || 1, X = x - q[4], Y = y - q[5];
      let u = Math.floor((q[3] * X - q[1] * Y) / dt * PXCM) % TN, v = Math.floor((-q[2] * X + q[0] * Y) / dt * PXCM) % TN;
      if (u < 0) u += TN; if (v < 0) v += TN; return t[v * TN + u]; }
    const c = Math.cos(an.a), s = Math.sin(an.a), dx = x - an.o[0], dy = y - an.o[1];
    let u = Math.floor((c * dx + s * dy) * PXCM) % TN, v = Math.floor((-s * dx + c * dy) * PXCM) % TN;
    if (u < 0) u += TN; if (v < 0) v += TN;
    return t[v * TN + u];
  }
  const Q = { amp: 0, reg: 0 };
  const AN0 = { o: [0, 0], a: 0 };
  function query(V, x, y) {
    if (V.lab) {
      // modelo 4D: líneas finas y pared torácica por geometría; el resto, por el rótulo 3D del punto
      const q = V._q; prep(q);
      for (let i = q.shapes.length - 1; i >= 0; i--) {
        const b = q._bb[i]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        const s = q.shapes[i];
        if (s.k === 'p' ? inPoly(s.pts, x, y) : nearLine(s.pts, x, y, s.w / 2)) { Q.amp = tileAt(s.m, s.an, x, y); Q.reg = MAT[s.m] ? (MAT[s.m].reg || 0) : 0; return Q; }
      }
      const m = V.lab(x, y); Q.amp = tileAt(m, AN0, x, y); Q.reg = MAT[m] ? (MAT[m].reg || 0) : 0; return Q;
    }
    prep(V);
    const sh = V.shapes, bb = V._bb;
    for (let i = sh.length - 1; i >= 0; i--) {
      const b = bb[i]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      const s = sh[i];
      if (s.k === 'p' ? inPoly(s.pts, x, y) : nearLine(s.pts, x, y, s.w / 2)) {
        Q.amp = tileAt(s.m, s.an, x, y); Q.reg = MAT[s.m] ? (MAT[s.m].reg || 0) : 0; return Q;
      }
    }
    Q.amp = tileAt('deep', { o: [0, 0], a: 0 }, x, y); Q.reg = 0; return Q;
  }

  // ---------- campo de velocidades ----------
  function vel(V, S, x, y, reg, out) {
    let vx = 0, vy = 0;
    for (const f of V.flows) {
      if (REG[f.reg] !== reg) continue;
      const v = (S[f.key] || 0) * f.sc; if (!v) continue;
      if (f.t === 'jet') {
        const rx = x - f.p0[0], ry = y - f.p0[1], s = rx * f.dir[0] + ry * f.dir[1];
        if (s >= 0) {
          const perp = rx * f.dir[1] - ry * f.dir[0], we = f.w + 0.12 * s;
          const m = v * Math.exp(-(perp * perp) / (we * we)) * Math.exp(-Math.max(0, s - 1.0) / f.len) * (f.w / Math.max(f.w, we - 0.12));
          vx += m * f.dir[0]; vy += m * f.dir[1];
        } else {
          const d = Math.hypot(rx, ry);
          if (d < f.rc) {
            // f.dp: tramo aguas arriba con flujo en tapón (tracto de salida), donde la velocidad aún no decae
            const dq = f.dp ? Math.max(0, d - f.dp) : d, g = 1 - sm((d - 0.6 * f.rc) / (0.4 * f.rc)), m = v * f.w * f.w / (f.w * f.w + dq * dq) * g;
            vx -= m * rx / (d || 1); vy -= m * ry / (d || 1);
          }
        }
      } else {
        let best = 1e9, tx = 0, ty = 0;
        for (let i = 0; i < f.cl.length - 1; i++) {
          const a = f.cl[i], b = f.cl[i + 1], ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey || 1e-9;
          let t = ((x - a[0]) * ex + (y - a[1]) * ey) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = x - a[0] - t * ex, dy = y - a[1] - t * ey, d2 = dx * dx + dy * dy;
          if (d2 < best) { best = d2; const l = Math.sqrt(l2); tx = ex / l; ty = ey / l; }
        }
        const q = 1 - best / (f.r * f.r);
        if (q > 0) { const m = v * (0.12 + 0.88 * q); vx += m * tx; vy += m * ty; }
      }
    }
    out[0] = vx; out[1] = vy; return out;
  }
  function tissueVel(V, S, x, y, out) {
    let vx = 0, vy = 0, ax = 0, ay = 0, sw = 0;
    for (const t of V.tissue) {
      const dx = x - t.h[0], dy = y - t.h[1], v = S[t.key] || 0;
      if (t.ax) {
        // fuente anular (corazón 3D): el segmento basal se mueve con su anillo, así que el peso es parejo a lo largo del
        // eje largo (±1,6 cm) y estrecho a través de la pared; lejos del anillo la velocidad cae hacia la punta
        const da = Math.max(0, Math.abs(dx * t.ax[0] + dy * t.ax[1]) - 1.6), dc = Math.max(0, Math.abs(dx * t.ax[1] - dy * t.ax[0]) - 0.6);
        const w = t.k * Math.exp(-(da * da) / 2 - (dc * dc) / 0.72);
        ax -= w * t.u[0] * v; ay -= w * t.u[1] * v; sw += w;
      } else {
        const w = Math.exp(-(dx * dx + dy * dy) / (2 * 1.3 * 1.3));
        vx -= w * t.u[0] * v; vy -= w * t.u[1] * v;
      }
    }
    // donde se solapan dos anillos se promedia, no se suma
    if (sw > 1) { ax /= sw; ay /= sw; }
    out[0] = vx + ax; out[1] = vy + ay; return out;
  }

  // ---------- B-mode polar ----------
  // lóbulos laterales, alcance del ruido del campo cercano y reverberación: con valores mayores la sangre del VI se ve
    // gris en las vistas apicales y las paredes parecen más gruesas de lo que son
    // algo de ruido en las cavidades, creciente con la profundidad. Se probó subirlo hasta el gris de un estudio real
    // (CAMUS) junto con un entorno más brillante: en revisión a ciegas se perdía el contraste del miocardio y no sumaba
    const SLOBE = 0.0012, CLEN = 1.6, REVERB = 0.002, NOISE = 0.006, NDEP = 0.9;
  const NB = 160, NS = 400, HALF = 42 * Math.PI / 180;
  const beamAng = b => -HALF + 2 * HALF * b / (NB - 1);
  let polar = new Float32Array(NB * NS), polarPrev = new Float32Array(NB * NS);
  // ganancia por profundidad: atenuación de ida y vuelta 2,6 dB/cm, compensación base 2,4 dB/cm + TGC del usuario
  function gainCurve(depth, P, n) {
    const g = new Float32Array(n), tg = P.tgc;
    for (let s = 0; s < n; s++) {
      const r = depth * s / (n - 1), q = Math.min(3, Math.max(0, r / depth * 4 - 0.5)), i = Math.floor(q), f = q - i;
      const tgc = tg[Math.min(3, i)] + (tg[Math.min(3, i + 1)] - tg[Math.min(3, i)]) * f;
      g[s] = Math.pow(10, (-0.2 * r + tgc) / 20);
    }
    return g;
  }
  function compress(env, P) {
    const db = 20 * Math.log10(env + 1e-7) + P.gain, v = (db + P.dr) / P.dr;
    return v <= 0 ? 0 : v >= 1 ? 1 : Math.pow(v, 1.35);
  }
  // Modo B: cada muestra polar toma la reflectividad y la fase del dispersor del tejido; la suma
  // coherente con la PSF (axial fija, lateral que crece fuera del foco) forma el speckle. Se agregan
  // reflexión especular dependiente del ángulo, sombra acústica, reverberación de pared, lóbulos
  // laterales, ruido electrónico y apodización del borde del sector.
  const NBS = NB * NS, cI = new Float32Array(NBS), cQ = new Float32Array(NBS), tI = new Float32Array(NBS), tQ = new Float32Array(NBS);
  const RF = new Float32Array(NBS), EN = new Float32Array(NBS), SP = new Float32Array(NBS);
  const TM2 = new Float32Array(NBS), ANI = { m0: 0.48, m1: 0.90, t0: 0.28, t1: 1.05 }, LUNG = { floor: 0.30, len: 1.0, att: 0.10, d0: 0.5 };
  const TG = new Float32Array(NBS), BG = new Float32Array(NBS), TH = new Float32Array(NBS), GA = new Float32Array(NBS), GL = new Float32Array(NBS), TM = new Float32Array(NBS);
  const beamPh = new Float32Array(NB); { let sd = 99; for (let b = 0; b < NB; b++) { sd = (sd * 1664525 + 1013904223) >>> 0; beamPh[b] = sd / 4294967296 * 2 * Math.PI; } }
  const COS = new Float32Array(256), SIN = new Float32Array(256);
  // eco de campo cercano (reverberación de la pared torácica): campo fijo con grano propio
  const CLUT = new Float32Array(NBS); { let sd = 31337; const rr = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return (sd + 0.5) / 4294967296; };
    const tmp = new Float32Array(NBS); for (let i = 0; i < NBS; i++) tmp[i] = Math.sqrt(-2 * Math.log(rr()));
    for (let b = 0; b < NB; b++) for (let s = 0; s < NS; s++) { let t = 0, n = 0; for (let k = -2; k <= 2; k++) { const bb = b + k; if (bb < 0 || bb >= NB) continue; for (let q = -1; q <= 1; q++) { const ss = s + q; if (ss < 0 || ss >= NS) continue; t += tmp[bb * NS + ss]; n++; } } CLUT[b * NS + s] = t / n; } }
  // la fase se obtiene por tabla aleatoria: si el navegador interpola el canal, el valor intermedio
  // da otra fase al azar y no una fase promedio (que formaría patrones coherentes)
  { let sd = 4242; for (let i = 0; i < 256; i++) { sd = (sd * 1664525 + 1013904223) >>> 0; const a = sd / 4294967296 * 2 * Math.PI; COS[i] = Math.cos(a); SIN[i] = Math.sin(a); } }
  let kerKey = '', kerAx = null, kerLat = null;
  function kernels(depth) {
    const key = depth.toFixed(2); if (key === kerKey) return; kerKey = key;
    const ds = depth / (NS - 1), mk = sg => { const r = Math.max(1, Math.ceil(2.5 * sg)), k = []; let e = 0; for (let i = -r; i <= r; i++) { const v = Math.exp(-i * i / (2 * sg * sg)); k.push(v); e += v * v; } e = Math.sqrt(e); return { r, k: Float32Array.from(k.map(v => v / e)) }; };
    kerAx = mk(Math.max(0.55, 0.032 / ds));
    const dth = 2 * HALF / (NB - 1), focus = 0.55 * depth; kerLat = [];
    for (let i = 0; i < NS; i++) {
      const r = Math.max(0.25, depth * i / (NS - 1)), sl = 0.06 + 0.011 * Math.abs(r - focus) + 0.005 * r;
      kerLat.push(mk(Math.min(7, Math.max(0.6, sl / (r * dth)))));
    }
  }
  // promedio en caja normalizado sobre la malla polar (radio en cm en ambos ejes); deja el resultado en el mismo arreglo
  function smoothPolar(A, rad, ds, dth) {
    const ra = Math.max(1, Math.round(rad / ds));
    for (let b = 0; b < NB; b++) { const o = b * NS; let acc = 0, n = 0; for (let s = 0; s < NS + ra; s++) { if (s < NS) { acc += A[o + s]; n++; } if (s - 2 * ra - 1 >= 0) { acc -= A[o + s - 2 * ra - 1]; n--; } if (s - ra >= 0) TM[o + s - ra] = acc / n; } }
    for (let s = 0; s < NS; s++) { const r = Math.max(0.5, ds * s), rl = Math.max(1, Math.min(10, Math.round(rad / (r * dth)))); let acc = 0, n = 0;
      for (let b = 0; b < NB + rl; b++) { if (b < NB) { acc += TM[b * NS + s]; n++; } if (b - 2 * rl - 1 >= 0) { acc -= TM[(b - 2 * rl - 1) * NS + s]; n--; } if (b - rl >= 0) A[(b - rl) * NS + s] = acc / n; } }
  }
  function bmode(wd, depth, P, wd2, w2) {
    kernels(depth);
    const g = gainCurve(depth, P, NS), ds = depth / (NS - 1), dth = 2 * HALF / (NB - 1);
    const mix = wd2 && w2 > 0.01, a1 = mix ? Math.sqrt(1 - w2) : 1, a2 = mix ? Math.sqrt(w2) : 0;
    const t = polarPrev; polarPrev = polar; polar = t;
    // 1) muestreo del tejido
    for (let b = 0; b < NB; b++) {
      const th = beamAng(b), dx = Math.sin(th), dy = Math.cos(th), bp = beamPh[b];
      const cb = Math.cos(bp), sb = Math.sin(bp), hl = dth / 3;
      for (let s = 0; s < NS; s++) {
        const r = ds * s, x = r * dx, y = r * dy, i = b * NS + s;
        const px = ((x + X0) * PXCM) | 0, py = (y * PXCM) | 0;
        let re = 0, im = 0, rf = 0, reC = 0;
        if (px >= 0 && px < WW && py >= 0 && py < WH) {
          const o = (py * WW + px) << 2;
          let R = wd[o] / 255, A = R * R * 2.5, ph = wd[o + 2];
          if (ph === PHV) { reC = a1 * A * LEAFW; } else { re = a1 * A * COS[ph]; im = a1 * A * SIN[ph]; } rf = a1 * a1 * A;
          const q = o >> 2;
          let tg = wd.tag ? a1 * a1 * wd.tag[q] / 255 : 0, bg = wd.bg ? a1 * a1 * wd.bg[q] / 255 : 0, tn = wd.thin ? a1 * a1 * wd.thin[q] / 255 : 0;
          if (mix) { R = wd2[o] / 255; A = R * R * 2.5; ph = wd2[o + 2]; if (ph === PHV) { reC += a2 * A * LEAFW; } else { re += a2 * A * COS[ph]; im += a2 * A * SIN[ph]; } rf += a2 * a2 * A;
            if (wd2.tag) tg += a2 * a2 * wd2.tag[q] / 255; if (wd2.bg) bg += a2 * a2 * wd2.bg[q] / 255; if (wd2.thin) tn += a2 * a2 * wd2.thin[q] / 255; }
          TG[i] = tg; BG[i] = bg; TH[i] = tn;
        } else { re = 0.075; rf = 0.075; TG[i] = 0; BG[i] = 1; TH[i] = 0; }
        // un velo más fino que la separación entre haces caía entre dos haces a intervalos regulares y salía rayado:
        // cada haz suma también, con peso decreciente, el velo que pasa a un tercio y a dos tercios de separación a cada lado
        if (s > 0) for (let k = -2; k <= 2; k++) { if (!k) continue; const wk = 1 - Math.abs(k) / 3;
          const qx = ((x + k * hl * r * dy + X0) * PXCM) | 0, qy = ((y - k * hl * r * dx) * PXCM) | 0;
          if (qx < 0 || qx >= WW || qy < 0 || qy >= WH) continue;
          const o2 = (qy * WW + qx) << 2;
          if (wd[o2 + 2] === PHV) { const R2 = wd[o2] / 255; reC += wk * a1 * R2 * R2 * 2.5 * LEAFW; }
          if (mix && wd2[o2 + 2] === PHV) { const R2 = wd2[o2] / 255; reC += wk * a2 * R2 * R2 * 2.5 * LEAFW; }
        }
        cI[i] = re * cb - im * sb + reC; cQ[i] = re * sb + im * cb; RF[i] = rf;
      }
    }
    // 1b) anisotropía del miocardio: las fibras devuelven más eco cuando el haz las cruza de frente (pared
    // perpendicular al haz) y menos cuando corre a lo largo de la pared (p. ej., pared lateral y septo en las
    // vistas apicales). La orientación de la pared sale del tensor de estructura del mapa del miocardio.
    // Las paredes finas (pericardio, pared auricular, tabique interauricular, pared aórtica) son casi solo especulares:
    // se apagan más todavía cuando quedan paralelas al haz, como la pared lateral que se pierde en las vistas apicales.
    {
      // el mapa se suaviza antes de derivar (±0,2 cm): el borde escalonado de los cortes no debe contar como pared horizontal
      const TS = TM2; for (let i = 0; i < NBS; i++) TS[i] = Math.max(TG[i], TH[i]);
      smoothPolar(TS, 0.2, ds, dth);
      for (let b = 0; b < NB; b++) for (let s = 1; s < NS - 1; s++) {
        const i = b * NS + s, r = Math.max(0.3, ds * s), ga = (TS[i + 1] - TS[i - 1]) / (2 * ds);
        const bl = b > 0 ? b - 1 : b, br = b < NB - 1 ? b + 1 : b, gl = (TS[br * NS + s] - TS[bl * NS + s]) / ((br - bl || 1) * r * dth);
        GA[i] = ga * ga; GL[i] = gl * gl;
      }
      // los extremos de cada haz no tienen derivada axial: se dejan en cero en cada cuadro (si no, el promedio en caja
      // los acumula de un cuadro al siguiente hasta desbordar)
      for (let b = 0; b < NB; b++) { const o = b * NS; GA[o] = GL[o] = GA[o + NS - 1] = GL[o + NS - 1] = 0; }
      const RA = Math.max(2, Math.round(0.45 / ds));
      const box = (A) => { // promedio en caja: axial ±RA muestras; lateral ±0,45 cm
        for (let b = 0; b < NB; b++) { const o = b * NS; let acc = 0; for (let s = 0; s < NS + RA; s++) { if (s < NS) acc += A[o + s]; if (s - 2 * RA - 1 >= 0) acc -= A[o + s - 2 * RA - 1]; if (s - RA >= 0) TM[o + s - RA] = acc; } }
        for (let s = 0; s < NS; s++) { const r = Math.max(0.5, ds * s), RL = Math.max(1, Math.min(12, Math.round(0.45 / (r * dth)))); let acc = 0;
          for (let b = 0; b < NB + RL; b++) { if (b < NB) acc += TM[b * NS + s]; if (b - 2 * RL - 1 >= 0) acc -= TM[(b - 2 * RL - 1) * NS + s]; if (b - RL >= 0) A[(b - RL) * NS + s] = acc; } }
      };
      box(GA); box(GL);
      for (let i = 0; i < NBS; i++) { const t = TG[i], h = TH[i]; if (t <= 0.02 && h <= 0.02) continue; const g2 = GA[i] + GL[i]; if (g2 < 1e-6) continue;
        const c2 = GA[i] / g2, f = Math.max(0.15, 1 - t * (1 - (ANI.m0 + ANI.m1 * c2)) - h * (1 - (ANI.t0 + ANI.t1 * c2))); cI[i] *= f; cQ[i] *= f; RF[i] *= f * f; }
    }
    // 2) PSF axial
    const ka = kerAx;
    for (let b = 0; b < NB; b++) {
      const o = b * NS;
      for (let s = 0; s < NS; s++) {
        let si = 0, sq = 0;
        for (let k = -ka.r; k <= ka.r; k++) { const ss = s + k; if (ss < 0 || ss >= NS) continue; const w = ka.k[k + ka.r]; si += w * cI[o + ss]; sq += w * cQ[o + ss]; }
        tI[o + s] = si; tQ[o + s] = sq;
      }
    }
    // 3) PSF lateral (más ancha fuera del foco y en profundidad) y envolvente
    for (let s = 0; s < NS; s++) {
      const kl = kerLat[s];
      for (let b = 0; b < NB; b++) {
        let si = 0, sq = 0;
        for (let k = -kl.r; k <= kl.r; k++) { let bb = b + k; if (bb < 0) bb = -bb; else if (bb >= NB) bb = 2 * NB - 2 - bb; const w = kl.k[k + kl.r], j = bb * NS + s; si += w * tI[j]; sq += w * tQ[j]; }
        EN[b * NS + s] = si * si + sq * sq;
      }
    }
    // 4) reflexión especular: crece cuando la interfaz es perpendicular al haz. La orientación de la interfaz se lee de la
    // reflectividad suavizada (±0,15 cm), para que el borde escalonado del corte no brille como si fuera horizontal;
    // la intensidad sale del salto local.
    const RS = TM2; RS.set(RF); smoothPolar(RS, 0.15, ds, dth);
    for (let b = 0; b < NB; b++) for (let s = 1; s < NS - 1; s++) {
      const i = b * NS + s, r = Math.max(0.3, ds * s);
      const bl = b > 0 ? b - 1 : b, br = b < NB - 1 ? b + 1 : b, w = (br - bl || 1) * r * dth;
      const ga = (RF[i + 1] - RF[i - 1]) / (2 * ds), gl = (RF[br * NS + s] - RF[bl * NS + s]) / w, g2 = ga * ga + gl * gl;
      if (g2 < 1e-6) { SP[i] = 0; continue; }
      const sa = (RS[i + 1] - RS[i - 1]) / (2 * ds), sl = (RS[br * NS + s] - RS[bl * NS + s]) / w, s2 = sa * sa + sl * sl;
      const c2 = s2 > 1e-9 ? sa * sa / s2 : ga * ga / g2;
      SP[i] = Math.sqrt(g2) * ds * c2 * c2 * 0.8;
    }
    // 5) sombra acústica, reverberación, lóbulos laterales, ruido y compresión
    const side = new Float32Array(NB + 1);
    for (let b = 0; b < NB; b++) {
      let att = 1, dbg = LUNG.d0;
      const edge = Math.min(1, 0.45 + 0.55 * Math.min(b, NB - 1 - b) / 7);
      for (let s = 0; s < NS; s++) {
        const i = b * NS + s, rf = RF[i], bg = BG[i];
        if (rf > 1.0) att *= Math.exp(-1.6 * (rf - 1.0) * ds);
        // Fuera del corazón no hay tejido que devuelva eco propio: tras la interfaz con el pulmón queda una cola de
        // reverberación que se apaga en 1 a 2 cm, y lo que está más atrás llega atenuado. dbg = camino recorrido en el fondo.
        if (bg > 0.5) dbg += ds; else dbg = 0;
        const fb = 1 - bg * (1 - (LUNG.floor + (1 - LUNG.floor) * Math.exp(-dbg / LUNG.len)));
        att *= Math.exp(-LUNG.att * bg * ds);
        const sp = s > 0 && s < NS - 1 ? 0.25 * SP[i - 1] + 0.5 * SP[i] + 0.25 * SP[i + 1] : SP[i];
        let I = (EN[i] + sp * sp) * att * att * fb * fb;
        const r = ds * s;
        if (s > 1) I += REVERB * EN[b * NS + (s >> 1)] * Math.exp(-r / 4);
        EN[i] = I * edge;
      }
    }
    // suavizado incoherente leve (equivale a compuesto de frecuencias del equipo)
    for (let s = 0; s < NS; s++) { let p = EN[s]; for (let b = 1; b < NB - 1; b++) { const i = b * NS + s, c = EN[i]; EN[i] = 0.6 * c + 0.2 * (p + EN[i + NS]); p = c; } }
    for (let s = 0; s < NS; s++) {
      side[0] = 0; for (let b = 0; b < NB; b++) side[b + 1] = side[b] + EN[b * NS + s];
      const W = 14;
      for (let b = 0; b < NB; b++) {
        const i = b * NS + s, lo = Math.max(0, b - W), hi = Math.min(NB, b + W + 1);
        const lobe = (side[hi] - side[lo]) / (hi - lo);
        const n = NOISE * (1 + NDEP * s / NS) * Math.sqrt(-2 * Math.log(Math.random())); // el ruido electrónico pesa más en profundidad
        const amp = Math.sqrt(EN[i] + SLOBE * lobe) + 0.05 * Math.exp(-ds * s) + P.clut * CLUT[i] * Math.exp(-ds * s / CLEN) * (0.6 + 0.4 * Math.sin(0.07 * b + 0.9));
        const v = compress((amp + n) * g[s], P);
        polar[i] = P.pers * polarPrev[i] + (1 - P.pers) * v;
      }
    }
    return polar;
  }
  function regAt(wd, x, y) {
    const px = ((x + X0) * PXCM) | 0, py = (y * PXCM) | 0;
    if (px < 0 || px >= WW || py < 0 || py >= WH) return 0;
    return wd[((py * WW + px) << 2) + 1];
  }

  // ---------- Doppler color ----------
  const CB = 80, CS = 133;
  let cpol = new Float32Array(CB * CS).fill(NaN), cfil = new Float32Array(CB * CS).fill(NaN);
  const vtmp = [0, 0];
  const cTmpC = new Float32Array(CB * CS), cTmpS = new Float32Array(CB * CS), cTmpN = new Float32Array(CB * CS);
  function colorFlow(wd, V, S, depth, P) {
    const box = P.cbox, nyq = P.cnyq;
    for (let b = 0; b < CB; b++) {
      const th = beamAng(b * 2 + 0.5), dg = th * 180 / Math.PI, dx = Math.sin(th), dy = Math.cos(th);
      for (let s = 0; s < CS; s++) {
        const r = depth * (s * 3 + 1) / (NS - 1), i = b * CS + s;
        if (dg < box.a0 || dg > box.a1 || r < box.r0 || r > box.r1) { cpol[i] = NaN; continue; }
        const x = r * dx, y = r * dy, reg = regAt(wd, x, y);
        if (!reg) { cpol[i] = NaN; continue; }
        vel(V, S, x, y, reg, vtmp);
        const mag = Math.hypot(vtmp[0], vtmp[1]);
        let ax = -(vtmp[0] * dx + vtmp[1] * dy);
        // estimador de autocorrelación: el error crece con la velocidad y con la profundidad
        ax += (0.025 * nyq + 0.06 * mag) * (1 + r / 20) * gauss();
        // filtro de pared y umbral de potencia: el flujo lento o débil no se colorea
        if (Math.abs(ax) < 0.07 * nyq + 0.04 || Math.random() > Math.min(1, P.cgain + 0.3 + mag * 2)) { cpol[i] = NaN; continue; }
        ax = ((ax + nyq) % (2 * nyq) + 2 * nyq) % (2 * nyq) - nyq;
        cpol[i] = ax / nyq;
      }
    }
    // promedio espacial con fase (respeta el aliasing) y relleno de huecos aislados
    for (let i = 0; i < CB * CS; i++) { const f = cpol[i]; if (f === f) { cTmpC[i] = Math.cos(Math.PI * f); cTmpS[i] = Math.sin(Math.PI * f); cTmpN[i] = 1; } else { cTmpC[i] = cTmpS[i] = cTmpN[i] = 0; } }
    for (let b = 0; b < CB; b++) for (let s = 0; s < CS; s++) {
      let c = 0, sn = 0, n = 0;
      for (let db = -1; db <= 1; db++) { const bb = b + db; if (bb < 0 || bb >= CB) continue; for (let d = -1; d <= 1; d++) { const ss = s + d; if (ss < 0 || ss >= CS) continue; const j = bb * CS + ss, w = db === 0 && d === 0 ? 4 : 1; c += w * cTmpC[j]; sn += w * cTmpS[j]; n += w * cTmpN[j]; } }
      const i = b * CS + s;
      cfil[i] = n >= 5.5 ? Math.atan2(sn, c) / Math.PI : NaN;
    }
    return cfil;
  }
  function bart(f) {
    // BART: velocidades bajas en rojo o azul oscuro, altas hacia amarillo o celeste cerca del límite de Nyquist
    const a = Math.min(1, Math.pow(Math.abs(f), 0.75) * 1.15), hi = Math.max(0, (Math.abs(f) - 0.62) / 0.38);
    if (f > 0) return [Math.round(70 + 185 * a), Math.round(12 * a + 205 * hi * hi), Math.round(8 + 50 * hi * hi)];
    return [Math.round(8 + 40 * hi * hi), Math.round(20 * a + 195 * hi * hi), Math.round(80 + 175 * a)];
  }

  // ---------- conversión de barrido ----------
  function makeLUT(W, H, ax, ay, R) {
    const pix = [], bi = [], si = [];
    const x0 = Math.max(0, Math.floor(ax - R * Math.sin(HALF)) - 1), x1 = Math.min(W - 1, Math.ceil(ax + R * Math.sin(HALF)) + 1);
    const y1 = Math.min(H - 1, Math.ceil(ay + R));
    for (let Y = Math.max(0, Math.floor(ay)); Y <= y1; Y++) for (let X = x0; X <= x1; X++) {
      const dx = X + 0.5 - ax, dy = Y + 0.5 - ay, r = Math.hypot(dx, dy), th = Math.atan2(dx, dy);
      if (r > R || Math.abs(th) > HALF || dy < 0) continue;
      pix.push(Y * W + X); bi.push((th + HALF) / (2 * HALF) * (NB - 1)); si.push(r / R * (NS - 1));
    }
    return { pix: Int32Array.from(pix), bi: Float32Array.from(bi), si: Float32Array.from(si), ax, ay, R, W, H };
  }
  const GRAY = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { const r = Math.round(i * 0.97 + 2), g = Math.round(i * 0.985 + 1), b = i; GRAY[i] = (255 << 24) | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r); }
  const CMAP = new Uint32Array(201);
  for (let i = 0; i <= 200; i++) { const c = bart(i / 100 - 1); CMAP[i] = (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]; }
  function scanConvert(buf32, L, pol, col) {
    const { pix, bi, si } = L;
    for (let k = 0; k < pix.length; k++) {
      const b = bi[k], s = si[k], b0 = b | 0, s0 = s | 0, fb = b - b0, fs = s - s0;
      const b1 = b0 < NB - 1 ? b0 + 1 : b0, s1 = s0 < NS - 1 ? s0 + 1 : s0;
      const v = (pol[b0 * NS + s0] * (1 - fs) + pol[b0 * NS + s1] * fs) * (1 - fb) + (pol[b1 * NS + s0] * (1 - fs) + pol[b1 * NS + s1] * fs) * fb;
      if (col && v < 0.42) {
        const fbx = Math.max(0, Math.min(CB - 1.001, b / 2 - 0.25)), fsx = Math.max(0, Math.min(CS - 1.001, (s - 1) / 3));
        const c0 = fbx | 0, r0 = fsx | 0, u = fbx - c0, w = fsx - r0;
        const q00 = col[c0 * CS + r0], q01 = col[c0 * CS + r0 + 1], q10 = col[(c0 + 1) * CS + r0], q11 = col[(c0 + 1) * CS + r0 + 1];
        let c = NaN;
        if (q00 === q00 && q01 === q01 && q10 === q10 && q11 === q11) {
          const w00 = (1 - u) * (1 - w), w01 = (1 - u) * w, w10 = u * (1 - w), w11 = u * w;
          const cc = w00 * Math.cos(Math.PI * q00) + w01 * Math.cos(Math.PI * q01) + w10 * Math.cos(Math.PI * q10) + w11 * Math.cos(Math.PI * q11);
          const ss = w00 * Math.sin(Math.PI * q00) + w01 * Math.sin(Math.PI * q01) + w10 * Math.sin(Math.PI * q10) + w11 * Math.sin(Math.PI * q11);
          c = Math.atan2(ss, cc) / Math.PI;
        } else c = col[Math.round(fbx) * CS + Math.round(fsx)];
        if (c === c) { buf32[pix[k]] = CMAP[Math.round((c + 1) * 100)]; continue; }
      }
      buf32[pix[k]] = GRAY[(v * 255) | 0];
    }
  }

  // ---------- columnas de trazado ----------
  // modo M: consulta analítica a lo largo del cursor
  function mColumn(V, th, depth, P, H, out) {
    const g = gainCurve(depth, P, H), dx = Math.sin(th), dy = Math.cos(th);
    for (let j = 0; j < H; j++) {
      const r = depth * j / (H - 1), q = query(V, r * dx, r * dy);
      const n = 0.0035 * Math.sqrt(-2 * Math.log(Math.random()));
      out[j] = compress((q.amp + 0.05 * Math.exp(-r) + n) * g[j], P);
    }
    return out;
  }
  // espectro Doppler: devuelve potencia por fila (fila 0 = velocidad máxima)
  function spectral(kind, V, S, Sprev, th, rg, P, H, out) {
    const dx = Math.sin(th), dy = Math.cos(th), vmax = P.snyq * (1 + P.base), vmin = -P.snyq * (1 - P.base);
    const span = vmax - vmin, cosA = Math.cos(P.angle * Math.PI / 180) || 1;
    out.fill(0);
    let aliasV = 0, bP = 0, bN = 0, tP = 0, tN = 0;
    const add = (v, w, sig, blood) => {
      if (blood && w >= 0.4) {
        if (Math.abs(v) + sig > P.snyq * 1.02 && kind !== 'cw') aliasV = Math.max(aliasV, Math.abs(v));
        if (v > bP) bP = v; if (v < bN) bN = v;
      }
      for (let c = -1; c <= 1; c++) {
        if (kind === 'cw' && c) continue;
        const vv = v + c * 2 * P.snyq;
        const j0 = (vmax - vv) / span * (H - 1), sj = sig / span * (H - 1) + 0.6, r = Math.ceil(3 * sj);
        const a = Math.max(0, Math.floor(j0 - r)), b = Math.min(H - 1, Math.ceil(j0 + r));
        for (let j = a; j <= b; j++) { const z = (j - j0) / sj; out[j] += w * Math.exp(-0.5 * z * z); }
      }
    };
    const pts = [];
    if (kind === 'cw') { for (let r = 0.4; r < P.depth; r += 0.12) pts.push([r, 0]); }
    else { const gt = P.gate; for (let i = 0; i < 5; i++) for (let l = -1; l <= 1; l++) pts.push([rg + (i / 4 - 0.5) * gt, l * 0.14]); }
    for (const [r, l] of pts) {
      const x = r * dx + l * dy, y = r * dy - l * dx, q = query(V, x, y);
      if (kind === 'tdi') {
        if (q.reg) continue;
        tissueVel(V, S, x, y, vtmp);
        const v = -(vtmp[0] * dx + vtmp[1] * dy) / cosA;
        add(v, q.amp * 12, 0.004 + 0.07 * Math.abs(v));
        if (v > tP) tP = v; if (v < tN) tN = v;
        continue;
      }
      if (!q.reg) {
        tissueVel(V, S, x, y, vtmp);
        const vt = -(vtmp[0] * dx + vtmp[1] * dy) / cosA;
        add(Math.max(-0.5, Math.min(0.5, vt)), q.amp * 3, 0.02, kind === 'tdi');
        continue;
      }
      vel(V, S, x, y, q.reg, vtmp);
      const v = -(vtmp[0] * dx + vtmp[1] * dy) / cosA;
      if (Math.abs(v) < 0.005) { add(0, 0.3, 0.03); continue; }
      const sg = (kind === 'cw' ? 0.035 : 0.02) + 0.05 * Math.abs(v);
      add(v, 1, sg, true); add(v * 0.88, 0.45, sg); add(v * 0.7, 0.18, sg * 1.4);
    }
    // filtro de pared
    const wall = kind === 'tdi' ? 0.01 : P.wall;
    for (let j = 0; j < H; j++) {
      const v = vmax - span * j / (H - 1), hp = 1 - Math.exp(-(v * v) / (wall * wall));
      out[j] *= hp;
    }
    // envolvente (sin speckle) y speckle espectral
    let mx = 0; for (let j = 0; j < H; j++) if (out[j] > mx) mx = out[j];
    let eP = 0, eN = 0;
    const thr = Math.max(0.25, mx * 0.02);
    for (let j = 0; j < H; j++) if (out[j] > thr) { const v = vmax - span * j / (H - 1); if (v > eP) eP = v; if (v < eN) eN = v; }
    // chasquidos valvulares
    if (kind !== 'tdi') {
      for (const va of V.valves) {
        const d = kind === 'cw' ? distLine(va.p, dx, dy) : Math.hypot(va.p[0] - rg * dx, va.p[1] - rg * dy);
        if (d > 1.0) continue;
        const rate = Math.abs((S[va.key] || 0) - (Sprev[va.key] || 0)) / Math.max(1e-4, S.s - Sprev.s);
        if (rate < 18) continue;
        const k = Math.min(1, (rate - 18) / 30) * (1 - d) * 2;
        for (let j = 0; j < H; j++) { const v = vmax - span * j / (H - 1); out[j] += k * Math.exp(-0.5 * Math.pow(v / (0.5 * P.snyq), 2)); }
      }
    }
    for (let j = 0; j < H; j++) {
      const e = -0.5 * (Math.log(Math.random()) + Math.log(Math.random()));
      out[j] = out[j] * e + 0.0015 * -Math.log(Math.random());
    }
    // la envolvente que se mide es la velocidad del flujo (o del tejido, en Doppler tisular: velocidad modal), no el borde
    // de la banda ensanchada
    if (kind !== 'tdi') { eP = bP > wall * 1.5 ? bP : 0; eN = bN < -wall * 1.5 ? bN : 0; }
    else { eP = tP > 0.01 ? tP : 0; eN = tN < -0.01 ? tN : 0; }
    out.envP = eP; out.envN = eN; out.alias = aliasV;
    return out;
  }
  function distLine(p, dx, dy) { const t = p[0] * dx + p[1] * dy; return t < 0 ? 1e9 : Math.abs(p[0] * dy - p[1] * dx); }
  function specToGray(out, P, dst) {
    for (let j = 0; j < out.length; j++) {
      const db = 10 * Math.log10(out[j] + 1e-9) + P.sgain, v = (db + 38) / 38;
      dst[j] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(255 * Math.pow(v, 1.15));
    }
  }

  return {
    init, drawWorld, bmode, colorFlow, makeLUT, scanConvert, mColumn, spectral, specToGray, query, vel, tissueVel,
    NB, NS, HALF, beamAng, REG, MAT, PXCM, X0, WW, WH, GRAY, CMAP, bart, compress, gainCurve
  };
})();
