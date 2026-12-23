'use strict';
// Geometría de las vistas. Coordenadas en cm, marco del transductor: x lateral, y profundidad.
// Cada vista devuelve formas (polígonos y líneas con material), flujos, rótulos y sitios tisulares.
const VIEWS = (() => {
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const mul = (a, k) => [a[0] * k, a[1] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const len = a => Math.hypot(a[0], a[1]), nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
  const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const sm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  const prof = (q, k = 2.2) => q <= 0 ? 0 : q >= 1 ? 1 : Math.pow(1 - Math.pow(1 - q, k), 1 / k);
  const deg = d => d * Math.PI / 180;
  const dirA = a => [Math.cos(a), Math.sin(a)];

  function chaikin(pts, it = 3, closed = true) {
    let p = pts;
    for (let k = 0; k < it; k++) {
      const q = [], n = p.length;
      if (!closed) q.push(p[0]);
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const a = p[i], b = p[(i + 1) % n];
        q.push(lerp(a, b, 0.25), lerp(a, b, 0.75));
      }
      if (!closed) q.push(p[n - 1]);
      p = q;
    }
    return p;
  }
  function offsetPoly(pts, d) {
    const n = pts.length, out = [];
    let area = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const s = area > 0 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[i], c = pts[(i + 1) % n];
      const t = nrm(sub(c, a)); out.push(add(b, mul([t[1] * s, -t[0] * s], d)));
    }
    return out;
  }
  function ellipse(c, rx, ry, ang = 0, n = 36) {
    const p = []; for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; p.push(add(c, rot([rx * Math.cos(a), ry * Math.sin(a)], ang))); } return p;
  }
  function quad(a, c, b, n = 10) {
    const p = []; for (let i = 0; i <= n; i++) { const t = i / n; p.push(add(add(mul(a, (1 - t) * (1 - t)), mul(c, 2 * t * (1 - t))), mul(b, t * t))); } return p;
  }
  // tubo a lo largo de una línea central con radios
  function tube(cl, radii) {
    const L = [], R = [];
    for (let i = 0; i < cl.length; i++) {
      const a = cl[Math.max(0, i - 1)], b = cl[Math.min(cl.length - 1, i + 1)], t = nrm(sub(b, a)), n = [-t[1], t[0]];
      L.push(add(cl[i], mul(n, radii[i]))); R.push(sub(cl[i], mul(n, radii[i])));
    }
    return L.concat(R.reverse());
  }
  const P = (pts, m, an) => ({ k: 'p', pts, m, an: an || { o: [0, 0], a: 0 } });
  const Ln = (pts, w, m, an) => ({ k: 'l', pts, w, m, an: an || { o: [0, 0], a: 0 } });
  const leaflet = (h, mid, tip, w, an) => Ln(quad(h, mid, tip, 8), w, 'valve', an);
  // ---------- curvas suaves y desplazamientos ----------
  function crOpen(pts, n = 8) {
    const out = [], N = pts.length;
    for (let i = 0; i < N - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(N - 1, i + 2)];
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t, c = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
        out.push([c(0), c(1)]);
      }
    }
    out.push(pts[N - 1]); return out;
  }
  function crClosed(pts, n = 8) {
    const out = [], N = pts.length;
    for (let i = 0; i < N; i++) {
      const p0 = pts[(i - 1 + N) % N], p1 = pts[i], p2 = pts[(i + 1) % N], p3 = pts[(i + 2) % N];
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t, c = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
        out.push([c(0), c(1)]);
      }
    }
    return out;
  }
  const areaOf = p => { let a = 0; for (let i = 0; i < p.length; i++) { const u = p[i], v = p[(i + 1) % p.length]; a += u[0] * v[1] - v[0] * u[1]; } return a / 2; };
  // desplazamiento de una línea abierta; side = +1/-1 elige el lado; th: número o función (punto, u)
  function offOpen(pts, th, side) {
    const n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], t = nrm(sub(b, a));
      const d = typeof th === 'function' ? th(pts[i], i / Math.max(1, n - 1)) : th;
      out.push(add(pts[i], mul([-t[1] * side, t[0] * side], d)));
    }
    return out;
  }
  // desplazamiento hacia afuera de un polígono cerrado
  function offClosed(pts, th) {
    const n = pts.length, s = areaOf(pts) > 0 ? 1 : -1, out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n], t = nrm(sub(b, a));
      const d = typeof th === 'function' ? th(pts[i], i / n) : th;
      out.push(add(pts[i], mul([t[1] * s, -t[0] * s], d)));
    }
    return out;
  }
  // franja entre una línea y su desplazamiento
  const strip = (line, out) => line.concat(out.slice().reverse());
  // rugosidad determinista del endocardio
  const rough = (u, amp, f = 1) => amp * (Math.sin(37 * u * f + 1.3) * 0.5 + Math.sin(83 * u * f + 0.4) * 0.3 + Math.sin(151 * u * f + 2.1) * 0.2);
  // valva de longitud fija que gira desde la bisagra
  function valveLeaf(h, dirC, dirO, L, o, bow, w, an, side) {
    const a0 = Math.atan2(dirC[1], dirC[0]); let a1 = Math.atan2(dirO[1], dirO[0]);
    while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI; while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI;
    const a = a0 + (a1 - a0) * o, d = [Math.cos(a), Math.sin(a)], tip = add(h, mul(d, L));
    const nmv = [-d[1] * side, d[0] * side], mid = add(add(h, mul(d, L * 0.5)), mul(nmv, bow));
    return { sh: Ln(quad(h, mid, tip, 10), w, 'valve', an), tip, mid };
  }

  // pared torácica / abdominal
  function chestWall(sub) {
    const W = 14, s = [];
    if (sub) {
      s.push(P([[-W, 0], [W, 0], [W, 0.9], [-W, 0.9]], 'chest'));
      s.push(Ln([[-W, 0.35], [W, 0.35]], 0.18, 'fat'), Ln([[-W, 0.85], [W, 0.85]], 0.12, 'fasc'));
    } else {
      s.push(P([[-W, 0], [W, 0], [W, 1.45], [-W, 1.45]], 'chest'));
      s.push(Ln([[-W, 0.45], [W, 0.5]], 0.2, 'fat'), Ln([[-W, 0.95], [W, 0.9]], 0.1, 'fasc'), Ln([[-W, 1.42], [W, 1.38]], 0.12, 'fasc'));
    }
    return s;
  }

  // ---------- paraesternal eje largo ----------
  // el corazón va 0,8 cm más profundo: en ecos reales la pared libre del VD queda a ~2,5 cm y la pared anterior de la aorta a ~5 cm
  function plax(S) {
    const V = place(plaxCore(S), 0, [0, 0.8]);
    V.shapes = chestWall(false).concat(V.shapes); V.depth = 16; V.box = { a0: -12, a1: 26, r0: 4.8, r1: 13.3 };
    return V;
  }
  function plaxCore(S) {
    const sh = [], fl = [], lab = [], ti = [], va = [];
    const Ap = [-6.6, 9.6];
    const S0 = [1.0, 5.45], J0 = [1.65, 7.45], H0 = [2.35, 10.35];
    const C00 = lerp(S0, H0, 0.5), ua0 = nrm(sub(Ap, C00)), up0 = [ua0[1], -ua0[0]];
    const upv = up0[1] < 0 ? up0 : mul(up0, -1);
    const Sb = add(add(S0, mul(ua0, 0.35 * S.dS)), mul(upv, 0.55 * S.psi));
    const J = add(add(J0, mul(ua0, 0.45 * S.dL)), mul(upv, 0.75 * S.psi));
    const Ph = add(add(H0, mul(ua0, 0.85 * S.dL)), mul(upv, 0.25 * S.psi));
    const C0 = lerp(Sb, Ph, 0.5), ua = nrm(sub(Ap, C0)), L = len(sub(Ap, C0));
    let up = [ua[1], -ua[0]]; if (up[1] > 0) up = mul(up, -1);
    const R = S.lvid / 2;
    const offS = dot(sub(Sb, C0), up), offP = -dot(sub(Ph, C0), up);
    const line = (Rr, offB, sign, Lx, wall, n = 26) => {
      const p = [];
      for (let i = 0; i <= n; i++) {
        const a = Lx * i / n, q = 1 - a / Lx;
        const wE = wall && sign > 0 ? wall + (0.3 - wall) * sm((1.3 - a) / 1.3) : wall;
        let o = (Rr + wE) * prof(q);
        o = o + (offB + wE - o) * sm((2.4 - a) / 2.4) * (a < 2.4 ? 1 : 0);
        if (!wall) o += rough(a / 12 + (sign > 0 ? 0 : 0.5), 0.03 + 0.05 * sm((a - Lx + 2.5) / 2.5));
        p.push(add(add(C0, mul(ua, a)), mul(up, sign * o)));
      }
      return p;
    };
    const sEndo = line(R, offS, 1, L, 0), pEndo = line(R, offP, -1, L, 0);
    const ivs = S.ivs, pw = S.pw;
    const sEpi = line(R, offS, 1, L + 0.9, ivs), pEpi = line(R, offP, -1, L + 0.9, pw);
    const anLV = { o: lerp(C0, Ap, 0.5), a: Math.atan2(ua[1], ua[0]) };
    // VD
    const phR = S.phiR;
    // raíz aórtica
    const Ac = lerp(Sb, J, 0.5), aou = rot(mul(ua, -1), -0.06), aup = [aou[1], -aou[0]][1] < 0 ? [aou[1], -aou[0]] : [-aou[1], aou[0]], adn = mul(aup, -1);
    const rs = [[0, 1.05], [0.6, 1.42], [1.3, 1.6], [2.4, 1.4], [3.0, 1.35], [4.5, 1.45], [9, 1.45]];
    const rAo = s => { for (let i = 1; i < rs.length; i++) if (s <= rs[i][0]) { const f = (s - rs[i - 1][0]) / (rs[i][0] - rs[i - 1][0]); return rs[i - 1][1] + (rs[i][1] - rs[i - 1][1]) * sm(f); } return 1.45; };
    const cl = s => add(Ac, mul(aou, s));
    const aoLine = (side, extra) => { const p = []; for (let s = 0; s <= 9; s += 0.25) p.push(add(cl(s), mul(side > 0 ? aup : adn, rAo(s) + extra))); return p; };
    const aoAnt = aoLine(1, 0), aoPost = aoLine(-1, 0), aoAntO = aoLine(1, 0.28), aoPostO = aoLine(-1, 0.28);
    aoAnt[0] = Sb; aoPost[0] = J; aoAntO[0] = sEpi[0]; aoAntO[1] = lerp(sEpi[0], aoAntO[3], 0.33); aoAntO[2] = lerp(sEpi[0], aoAntO[3], 0.67);
    const anAo = { o: Ac, a: Math.atan2(aou[1], aou[0]) };
    // VD: banda anterior paralela al tabique que se afina hacia el ápex y sigue como TSVD sobre la raíz aórtica
    const La = L + 0.55, HR = 1.95 + 0.45 * phR, thR = 0.36 + 0.14 * (1 - phR), yMin = 1.5;
    const hAt = a => HR * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, a) / La, 2.0)), 0.6);
    const rvIn = [], rvOut = [];
    // tramo sobre la aorta (de derecha a izquierda), luego sobre el tabique hasta el ápex
    for (let sA = 4.2; sA > 0; sA -= 0.35) {
      const b = add(cl(sA), mul(aup, rAo(sA) + 0.28)), h = HR * (1 - 0.06 * sA);
      rvIn.push(b.map((v, k) => v + aup[k] * h));
    }
    const sepIdx = [];
    for (let i = 0; i < sEpi.length; i++) {
      const a = (L + 0.9) * i / 26, h = hAt(a); if (h < 0.02) break;
      rvIn.push(add(sEpi[i], mul(up, h + rough(a / 12 + 0.3, 0.05 * sm((a - 2) / 2))))); sepIdx.push(i);
    }
    const iEnd = Math.min(sEpi.length - 1, sepIdx[sepIdx.length - 1] + 1);
    rvIn.push(sEpi[iEnd]);
    // la pared libre no sube más allá de la pared torácica
    for (const p of rvIn) if (p[1] < yMin) p[1] = yMin - 0.25 * (1 - Math.exp((p[1] - yMin) * 2));
    // suavizado (sin mover los extremos) para que la pared libre sea una curva continua
    for (let it = 0; it < 4; it++) for (let i = 1; i < rvIn.length - 1; i++) rvIn[i] = lerp(rvIn[i], lerp(rvIn[i - 1], rvIn[i + 1], 0.5), 0.6);
    const rvInS = crOpen(rvIn, 3);
    const rvO = offOpen(rvInS, (p, u) => thR * (0.15 + 0.85 * sm((1 - u) / 0.12)), 1);
    const rvF = offOpen(rvInS, (p, u) => (thR + 0.18) * (0.15 + 0.85 * sm((1 - u) / 0.12)), 1);
    // cavidad: pared libre → tabique (ápex a base) → pared anterior de la aorta → borde derecho
    const sepBack = []; for (let i = iEnd; i >= 0; i--) sepBack.push(sEpi[i]);
    const aoBack = []; for (let k = 1; k <= 17; k++) aoBack.push(aoAntO[k]);
    const rvPoly = rvInS.concat(sepBack, aoBack);
    // ápex anatómico: el borde externo del VD continúa sobre la punta del VI
    const tipE = add(C0, mul(ua, L + 0.9)), tipP = add(tipE, mul(ua, 0.28));
    // AI
    const laT = [], laB = [];
    for (let s = 0.15; s <= 4.5; s += 0.3) {
      const top = add(cl(s), mul(adn, rAo(s) + 0.3));
      const env = Math.pow(Math.max(0, 1 - Math.pow((s - 2.0) / 2.65, 2)), 0.35);
      laT.push(top); laB.push(add(top, mul(adn, S.la * env + 0.2)));
    }
    const laPoly = chaikin([J].concat(laT, [add(cl(4.75), mul(adn, rAo(4.5) + 0.3 + S.la * 0.45))], laB.reverse(), [Ph]), 2);
    const anLA = { o: add(cl(2), mul(adn, 3)), a: anAo.a };
    // pericardio posterior
    const peri = [tipP].concat(pEpi.map(p => add(p, mul(up, -0.22))).reverse());
    const laW = offsetPoly(laPoly, 0.28);
    // aorta descendente y seno coronario
    const dao = add(add(Ph, mul(adn, 2.15)), mul(aou, 1.5));
    // capas: aurícula, aorta descendente, VI, VD, aorta
    sh.push(P(laW, 'awall', anLA));
    sh.push(P(ellipse(dao, 1.33, 1.3), 'aowall', { o: dao, a: 0 }), P(ellipse(dao, 1.05, 1.02), 'b_dao', { o: dao, a: 0 }));
    sh.push(P(laPoly, 'b_la', anLA));
    const lvShell = sEpi.concat(pEpi.slice().reverse(), [Ph, J]);
    sh.push(P(aoAntO.concat(aoPostO.slice().reverse()), 'aowall', anAo));
    sh.push(Ln(rvF.concat([tipP]), 0.3, 'peri'), P(strip(rvInS, rvF), 'fat', { o: [0, 2], a: 0 }), P(strip(rvInS, rvO), 'myo', { o: [0, 2], a: 0.3 }));
    sh.push(P(lvShell, 'myo', anLV));
    sh.push(P([aoAntO[0], aoAntO[1], aoAntO[2], aoAnt[2], aoAnt[1], Sb], 'myo', anLV));
    const gC = add(add(Ph, mul(adn, 0.55)), mul(aou, 0.4));
    sh.push(P(ellipse(gC, 0.95, 0.75, anAo.a), 'fat', anAo));
    sh.push(P(rvPoly, 'b_rv', { o: [0, 3], a: 0 }));
    for (const f of [0.74, 0.84]) { const i = Math.round(f * (rvInS.length - 1)), p = rvInS[i], t = nrm(sub(rvInS[i + 1], rvInS[i - 1])), n = [-t[1], t[0]]; sh.push(Ln([p, add(p, mul(n[1] > 0 ? n : mul(n, -1), 0.25))], 0.1, 'mod', { o: [0, 3], a: 0 })); }
    sh.push(P(aoAnt.concat(aoPost.slice().reverse()), 'b_ao', anAo));
    const lvEndo = sEndo.concat(pEndo.slice().reverse(), [Ph, J, Sb]);
    sh.push(P(lvEndo, 'b_lv', anLV));
    sh.push(Ln(peri.concat([add(Ph, mul(adn, 0.6))], laB.map(p => add(p, mul(adn, 0.35)))), 0.28, 'peri'));
    const cs = add(add(Ph, mul(adn, 0.45)), mul(aou, 0.45));
    sh.push(P(ellipse(cs, 0.48, 0.42), 'b_cs', { o: cs, a: 0 }));
    // papilar posterior y cuerdas
    const papI = Math.round(26 * 0.5), papC = add(pEndo[papI], mul(up, 0.1));
    const papH = 0.48 * (1 + 0.35 * (1 - S.phi));
    sh.push(P(ellipse(papC, 1.05, papH, Math.atan2(ua[1], ua[0])), 'myo', anLV));
    const papTip = add(papC, mul(up, papH * 0.9));
    // válvula mitral
    const o = S.omv;
    const Cc = add(lerp(J, Ph, 0.62), mul(ua, 0.45));
    const aTipO = add(sEndo[Math.round(26 * 2.0 / L)], mul(up, -0.65)), pTipO = add(add(Ph, mul(ua, 1.15)), mul(up, -0.1));
    const aTip = lerp(Cc, aTipO, o), pTip = lerp(add(Cc, mul(ua, -0.05)), pTipO, o);
    const aMid = add(lerp(J, aTip, 0.5), mul(up, 0.1 - 0.25 * o)), pMid = add(lerp(Ph, pTip, 0.5), mul(up, 0.05));
    sh.push(Ln([papTip, lerp(aTip, pTip, 0.5)], 0.045, 'chord', anLV), Ln([add(papTip, mul(ua, -0.3)), pTip], 0.045, 'chord', anLV), Ln([add(papTip, mul(ua, 0.2)), aTip], 0.04, 'chord', anLV));
    sh.push(leaflet(J, aMid, aTip, 0.13, anAo), leaflet(Ph, pMid, pTip, 0.12, anAo));
    // válvula aórtica
    const oa = S.oav, cTip = cl(0.72);
    for (const sg of [1, -1]) {
      const h = sg > 0 ? add(Sb, mul(aou, 0.05)) : add(J, mul(aou, 0.05)), dv = sg > 0 ? aup : adn;
      const tipO = add(cl(1.5), mul(dv, 1.25)), midO = add(cl(0.75), mul(dv, 1.12));
      const tip = lerp(add(cTip, mul(dv, 0.04)), tipO, oa), mid = lerp(add(lerp(h, cTip, 0.5), mul(aou, 0.2)), midO, oa);
      sh.push(leaflet(h, mid, tip, 0.09, anAo));
    }
    // flujos
    const mtip = lerp(aTip, pTip, 0.5);
    fl.push({ t: 'jet', reg: 'lv', p0: mtip, dir: nrm(add(ua, mul(up, -0.25))), key: 'mit', sc: 1, w: 0.35 + 0.7 * o, len: 3.5, rc: 1 });
    fl.push({ t: 'jet', reg: 'lv', p0: Ac, dir: aou, key: 'lvot', sc: 1, w: 0.9, len: 1, rc: 4 });
    fl.push({ t: 'jet', reg: 'ao', p0: Ac, dir: aou, key: 'av', sc: 1, w: 1.5, len: 9, rc: 1 });
    fl.push({ t: 'jet', reg: 'la', p0: lerp(J, Ph, 0.5), dir: ua, key: 'mit', sc: 0.6, w: 1.0, len: 0.5, rc: 2.5 });
    fl.push({ t: 'jet', reg: 'la', p0: add(cl(4.4), mul(adn, rAo(4.4) + 0.3 + S.la * 0.5)), dir: mul(aou, -1), key: 'pv', sc: 0.8, w: 0.9, len: 3, rc: 1 });
    fl.push({ t: 'jet', reg: 'rv', p0: add(cl(3.6), mul(aup, rAo(3.6) + 0.28 + HR * 0.45)), dir: aou, key: 'pa', sc: 0.8, w: 1.2, len: 1, rc: 5 });
    ti.push({ h: Ph, u: mul(ua, -1), key: 'vL' }, { h: Sb, u: mul(ua, -1), key: 'vS' });
    va.push({ p: aTip, key: 'omv' }, { p: cl(0.7), key: 'oav' });
    lab.push({ t: 'VD', p: add(sEpi[8], mul(up, hAt((L + 0.9) * 8 / 26) * 0.5)) }, { t: 'VI', p: add(add(C0, mul(ua, 3.6)), mul(up, -0.3)) },
      { t: 'Ao', p: cl(3.4) }, { t: 'AI', p: add(cl(2.2), mul(adn, rAo(2.2) + 1.9)) },
      { t: 'SIV', p: add(add(C0, mul(ua, 4)), mul(up, R + ivs * 0.5)) }, { t: 'PP', p: add(add(C0, mul(ua, 4)), mul(up, -(R + pw * 0.5))) },
      { t: 'VM', p: add(mtip, mul(up, -0.9)) }, { t: 'Ao desc', p: add(dao, [0, 1.6]) });
    const presets = {
      m: [{ n: 'VI (cuerdas)', p: add(C0, mul(ua, 1.5)) }, { n: 'Válvula mitral', p: add(lerp(J, Ph, 0.3), mul(ua, 0.9)) }, { n: 'Ao / AI', p: cl(1.3) }],
      pw: [{ n: 'Tracto de salida VI', p: add(Ac, mul(ua, 0.6)) }, { n: 'Puntas mitrales', p: add(mtip, mul(nrm(add(ua, mul(up, -0.25))), 0.5)) }],
      cw: [{ n: 'Válvula mitral', p: mtip }],
      tdi: [{ n: 'Anillo posterior', p: add(Ph, mul(ua, 0.3)) }]
    };
    return { shapes: sh, flows: fl, labels: lab, tissue: ti, valves: va, presets, depth: 15, box: { a0: -12, a1: 26, r0: 4, r1: 12.5 } };
  }

  // ---------- 4 cámaras (marco local: ápex en 0,0; base hacia +y; VI hacia +x) ----------
  function fourCh(S, opt) {
    const sh = [], fl = [], lab = [], ti = [], va = [];
    const two = opt.two, five = opt.five;
    const per = [], fat = [], walls = [], cavA = [], root = [], cavV = [], inn = [];
    const phi = S.phi, phR = S.phiR, R = S.lvid / 2, ap = [0, -1];
    // anillo mitral: la base desciende hacia el ápex en sístole; el ápex casi no se mueve
    const ybS = 8.0 - S.dS * (two ? 1.1 : 1), ybL = 8.0 - S.dL * (two ? 0.85 : 1);
    let Ms = [-1.45, ybS], Ml = [1.55, ybL], Sa = Ms, J = Ms, Aoc = null, aou = null;
    if (five) { Ms = [-1.7, ybS]; Ml = [2.3, ybL]; Sa = Ms; J = [0.35, ybS + 0.12]; Aoc = lerp(Sa, J, 0.5); aou = nrm([-0.35, 1]); }
    const anLV = { o: [0, 4 - (S.dS + S.dL) / 4], a: Math.PI / 2 };
    // ---- endocardio del VI: un solo contorno desde la bisagra septal, por el ápex, hasta la bisagra lateral
    const wS = R * (two ? 1.0 : 0.94), wL = R * 1.03;
    const half = (y, yb, Rw, h) => { const yc = 0.6 * yb; if (y <= yc) { const u = (yc - y) / yc; return Rw * Math.sqrt(Math.max(0, 1 - u * u)); } return Rw + (h - Rw) * sm((y - yc) / (yb - yc)); };
    const NS = 44, endo = [];
    for (let i = 0; i <= NS; i++) { const y = ybS * (1 - i / NS); endo.push([-half(y, ybS, wS, -Ms[0]) - rough(y / 10, 0.03 + 0.07 * (1 - sm(y / 3.5))), y]); }
    for (let i = 1; i <= NS; i++) { const y = ybL * i / NS; endo.push([half(y, ybL, wL, Ml[0]) + rough(y / 10 + 0.5, 0.03 + 0.07 * (1 - sm(y / 3.5))), y]); }
    endo[0] = Ms; endo[endo.length - 1] = Ml;
    const tS = two ? S.pw : S.ivs, tL = S.pw;
    const thLV = p => { const lat = sm((p[0] + 0.6) / 1.2), yb = lat > 0.5 ? ybL : ybS; return (tS + (tL - tS) * lat) * (0.66 + 0.34 * sm((p[1] - 0.2) / 3.2)) * (1 - 0.32 * sm((p[1] - (yb - 0.9)) / 0.9)); };
    const lvOut = offOpen(endo, thLV, -1);
    walls.push(P(strip(endo, lvOut), 'myo', anLV));
    per.push(Ln(lvOut, 0.44, 'peri'));
    // línea epicárdica septal en función de la profundidad (cara derecha del tabique)
    const sepO = lvOut.slice(0, NS + 1).reverse();
    const sx = y => { if (y <= sepO[0][1]) return sepO[0][0]; for (let i = 1; i < sepO.length; i++) if (sepO[i][1] >= y) { const a = sepO[i - 1], b = sepO[i], f = (y - a[1]) / ((b[1] - a[1]) || 1); return a[0] + (b[0] - a[0]) * f; } return sepO[sepO.length - 1][0]; };
    // ---- tabique interauricular y aurículas
    const xI = (five ? -1.45 : Ms[0]) - 0.3, lx = xI + 0.17, rxI = xI - 0.17;
    const roofL = 12.2 - 0.62 * S.dL + 0.15 * S.psi, roofR = 11.9 - 0.6 * S.dR + 0.15 * S.psiR;
    const yF = (ybS + Math.min(roofL, roofR)) / 2 + 0.25;
    const xr = Ml[0] + 0.3 + 0.55 * S.psi;
    const laH = five ? J : Ms;
    const laC = two
      ? [Ms, [Ms[0] - 0.25, ybS + 0.7], [Ms[0] - 0.45, (ybS + roofL) / 2], [Ms[0] - 0.1, roofL - 0.35], [(Ms[0] + xr) / 2, roofL + 0.05], [xr - 0.35, roofL - 0.3], [xr + 0.05, roofL - 1.2], [xr, (ybL + roofL) / 2], [Ml[0] + 0.45, ybL + 0.8], Ml]
      : [laH, [lx + 0.05, ybS + 0.5], [lx, ybS + 1.2], [xI + 0.11, yF], [lx, roofL - 1.1], [lx + 0.45, roofL - 0.2], [(lx + xr) / 2, roofL + 0.05], [xr - 0.4, roofL - 0.25], [xr + 0.05, roofL - 1.2], [xr, (ybL + roofL) / 2], [Ml[0] + 0.45, ybL + 0.8], Ml];
    const laPoly = crOpen(laC, 7);
    const anLA = { o: [(lx + xr) / 2, 10], a: 0 };
    const laOut = offClosed(laPoly, 0.22);
    per.push(Ln(laOut.concat([laOut[0]]), 0.32, 'peri'));
    walls.push(P(laOut, 'awall', anLA));
    // venas pulmonares (derechas junto al tabique, izquierdas laterales)
    const pvR = [[lx + 0.6, roofL - 0.45], [lx + 0.3, roofL + 0.6], [lx - 0.15, roofL + 1.8]];
    const pvL = [[xr - 0.6, roofL - 0.45], [xr - 0.4, roofL + 0.6], [xr - 0.1, roofL + 1.8]];
    const pvT = [tube(pvR, [0.44, 0.42, 0.4]), tube(pvL, [0.42, 0.4, 0.38])];
    for (const t of pvT) { walls.push(P(offClosed(t, 0.14), 'awall', anLA)); cavA.push(P(t, 'b_la', anLA)); }
    cavA.unshift(P(laPoly, 'b_la', anLA));
    // aorta descendente detrás de la AI
    const dao = [xr + 1.55, roofL + 0.2];
    per.push(Ln(ellipse(dao, 1.32, 1.3), 0.2, 'peri'));
    walls.push(P(ellipse(dao, 1.27, 1.25), 'aowall', { o: dao, a: 0 })); cavA.push(P(ellipse(dao, 1.02, 1.0), 'b_dao', { o: dao, a: 0 }));
    // ---- VD, AD y válvula tricúspide
    let Ts = null, Tl = null, fw = null, rvPoly = null, raPoly = null, xRl = 0, Arv = null;
    const anRV = { o: [-3, 4], a: 0.3 }, anRA = { o: [-3.5, 10], a: 0 };
    if (!two) {
      const tsy = ybS - 0.85; Ts = [sx(tsy), tsy];
      Tl = [Ts[0] - 2.75 - 0.25 * phR, 8.1 - S.dR];
      // el VD termina junto al ápex del VI: su pared libre nace de la cara epicárdica apical
      const yA = 0.45, inb = 0.55 * (1 - phR);
      Arv = [sx(1.1) - 0.25, 1.1];
      const fwC = [[sx(yA), yA], [sx(1.4) - 0.55 + 0.1 * inb, 1.4], [sx(2.9) - 1.85 + 0.3 * inb, 2.9], [sx(4.8) - 3.2 + 0.85 * inb, 4.8], [Tl[0] - 0.8 + 0.7 * inb, (4.8 + Tl[1]) / 2 + 0.3], [Tl[0] - 0.25, Tl[1] - 0.55], Tl];
      fw = crOpen(fwC, 8);
      const sepL = []; for (let y = tsy; y > yA; y -= 0.25) sepL.push([sx(y) - rough(y / 9 + 0.2, 0.05) * sm((y - yA) / 1.2), y]);
      rvPoly = fw.concat(sepL);
      const thRV = (p, u) => (0.36 + 0.16 * (1 - phR)) * (0.12 + 0.88 * sm(u / 0.14)) * (1 - 0.2 * sm((u - 0.85) / 0.15));
      const rvO = offOpen(fw, thRV, 1), rvF = offOpen(fw, (p, u) => thRV(p, u) + 0.16 * sm(u / 0.2), 1);
      per.push(Ln(rvF, 0.44, 'peri'));
      fat.push(P(strip(fw, rvF), 'fat', anRV));
      walls.push(P(strip(fw, rvO), 'myo', anRV));
      cavV.push(P(rvPoly, 'b_rv', anRV));
      // AD
      xRl = Tl[0] - 0.25 - 0.3 * S.psiR;
      const raC = [Ts, [sx(Ts[1] + 0.45) + 0.02, Ts[1] + 0.45], [rxI - 0.05, ybS + 0.5], [rxI, ybS + 1.2], [xI - 0.11, yF], [rxI, roofR - 1.1], [rxI - 0.45, roofR - 0.2], [(rxI + xRl) / 2, roofR + 0.05], [xRl + 0.4, roofR - 0.3], [xRl - 0.05, roofR - 1.3], [xRl, (Tl[1] + roofR) / 2], [Tl[0] - 0.4, Tl[1] + 0.8], Tl];
      raPoly = crOpen(raC, 7);
      const raOut = offClosed(raPoly, 0.22);
      per.push(Ln(raOut.concat([raOut[0]]), 0.32, 'peri'));
      walls.push(P(raOut, 'awall', anRA));
      cavA.push(P(raPoly, 'b_ra', anRA));
      // surco AV derecho con la coronaria derecha
      const gR = add(Tl, [-0.5, 0.25]);
      fat.push(P(ellipse(gR, 0.42, 0.68, 0.2), 'fat', anRV)); per.push(Ln(ellipse(gR, 0.45, 0.7, 0.2), 0.26, 'peri'));
      inn.push(P(ellipse(add(gR, [-0.12, 0]), 0.16, 0.16), 'b_cs', { o: gR, a: 0 }));
    }
    // surco AV izquierdo (circunfleja) y seno coronario en 2C
    const gL = add(Ml, [tL * 0.55 + 0.2, 0.3]);
    fat.push(P(ellipse(gL, 0.42, 0.68, -0.2), 'fat', anLV)); per.push(Ln(ellipse(gL, 0.45, 0.7, -0.2), 0.26, 'peri'));
    inn.push(P(ellipse(add(gL, [0.12, 0]), 0.16, 0.16), 'b_cs', { o: gL, a: 0 }));
    let cs = null;
    if (two) {
      cs = add(Ms, [-(tS * 0.75 + 0.5), 0.35]);
      fat.push(P(ellipse(cs, 0.85, 0.9), 'fat', anLV)); per.push(Ln(ellipse(cs, 0.88, 0.93), 0.3, 'peri'));
      walls.push(P(ellipse(cs, 0.56, 0.52), 'awall', { o: cs, a: 0 })); inn.push(P(ellipse(cs, 0.4, 0.37), 'b_cs', { o: cs, a: 0 }));
      const laa = tube([add(Ml, [0.3, 0.9]), add(Ml, [1.25, 0.45]), add(Ml, [2.15, 0.3])], [0.5, 0.42, 0.24]);
      walls.push(P(offClosed(laa, 0.16), 'awall', anLA)); cavA.push(P(laa, 'b_la', anLA));
    }
    // ---- raíz aórtica en 5 cámaras
    if (five) {
      const rs = [1.05, 1.5, 1.58, 1.37, 1.38, 1.42];
      const clp = [0, 0.7, 1.3, 2.4, 3.4, 6].map(s => add(Aoc, mul(aou, s)));
      root.push(P(tube(clp, rs.map(r => r + 0.27)), 'aowall', { o: Aoc, a: 1.9 }), P(tube(clp, rs), 'b_ao', { o: Aoc, a: 1.9 }));
      per.push(Ln(tube(clp, rs.map(r => r + 0.3)), 0.2, 'peri'));
    }
    // cavidad del VI
    cavV.push(P(five ? endo.concat([J]) : endo, 'b_lv', anLV));
    // ---- músculos papilares, trabéculas y banda moderadora
    const papI = Math.round(NS + NS * 0.5);
    const pB = endo[papI], pT = nrm(sub(endo[papI + 2], endo[papI - 2]));
    const papC = add(pB, [-0.12, 0]), papH = 0.5 * (1 + 0.4 * (1 - phi));
    inn.push(P(ellipse(papC, 1.0, papH, Math.atan2(pT[1], pT[0])), 'myo', anLV));
    const papTip = add(papC, [-papH * 0.95, 0.35]);
    if (two) { const pB2 = endo[Math.round(NS * 0.5)]; inn.push(P(ellipse(add(pB2, [0.12, 0]), 0.95, papH, Math.PI / 2), 'myo', anLV)); }
    if (!two) {
      const sY = 3.3, mb0 = [sx(sY) + 0.05, sY];
      let k = 0; for (let i = 0; i < fw.length; i++) if (Math.abs(fw[i][1] - 4.0) < Math.abs(fw[k][1] - 4.0)) k = i;
      const mb1 = fw[k];
      inn.push(Ln(crOpen([mb0, add(lerp(mb0, mb1, 0.5), [0, 0.25]), mb1], 4), 0.32, 'mod', anRV));
      for (const f of [0.07, 0.16, 0.26]) { const i = Math.round(f * (fw.length - 1)), p = fw[i], t = nrm(sub(fw[i + 1], fw[i - 1 < 0 ? 0 : i - 1])), n = [t[1], -t[0]]; inn.push(Ln([p, add(add(p, mul(n, 0.38)), mul(t, 0.1))], 0.12, 'mod', anRV)); }
      const rpC = add(mb1, [0.25, 0.35]); inn.push(P(ellipse(rpC, 0.38, 0.6, 0.6), 'myo', anRV));
      var rvPapTip = add(rpC, [0.3, 0.45]);
    }
    // ---- válvula mitral: valvas de longitud fija que giran desde la bisagra
    const o = S.omv, mh = five ? J : Ms;
    const Cc = add(lerp(mh, Ml, 0.62), mul(ap, 0.5));
    const LA_ = two ? 1.7 : (five ? 2.0 : 2.25), LP_ = two ? 1.5 : 1.35;
    const aL = valveLeaf(mh, nrm(sub(add(Cc, mul(ap, 0.18)), mh)), nrm([0.28, -1]), LA_, o, 0.12 - 0.04 * o, 0.12, { o: lerp(mh, Ml, 0.5), a: 0 }, 1);
    const pL = valveLeaf(Ml, nrm(sub(add(Cc, mul(ap, 0.18)), Ml)), nrm([0.15, -1]), LP_, o, 0.08, 0.11, { o: lerp(mh, Ml, 0.5), a: 0 }, -1);
    const aTip = aL.tip, pTip = pL.tip, mtip = lerp(aTip, pTip, 0.5);
    inn.push(Ln([papTip, aTip], 0.045, 'chord', anLV), Ln([papTip, pTip], 0.045, 'chord', anLV), Ln([add(papTip, [0.1, 0.25]), pL.mid], 0.04, 'chord', anLV));
    inn.push(aL.sh, pL.sh);
    // ---- válvula tricúspide
    let tTip = null;
    if (!two) {
      const ot = S.otv, Ct = add(lerp(Ts, Tl, 0.42), mul(ap, 0.45));
      const sLf = valveLeaf(Ts, nrm(sub(add(Ct, mul(ap, 0.15)), Ts)), nrm([-0.12, -1]), 1.45, ot, 0.07, 0.1, { o: lerp(Ts, Tl, 0.5), a: 0 }, -1);
      const aLf = valveLeaf(Tl, nrm(sub(add(Ct, mul(ap, 0.15)), Tl)), nrm([0.42, -1]), 2.0, ot, 0.1, 0.11, { o: lerp(Ts, Tl, 0.5), a: 0 }, 1);
      inn.push(Ln([rvPapTip, aLf.tip], 0.045, 'chord', anRV), Ln([rvPapTip, sLf.tip], 0.04, 'chord', anRV));
      inn.push(sLf.sh, aLf.sh);
      tTip = lerp(sLf.tip, aLf.tip, 0.5);
      const tm = lerp(Ts, Tl, 0.5), td = nrm(sub(Arv, tm));
      fl.push({ t: 'jet', reg: 'rv', p0: tTip, dir: td, key: 'tri', sc: 1, w: 0.3 + 0.65 * ot, len: 4, rc: 1 });
      fl.push({ t: 'jet', reg: 'ra', p0: tm, dir: td, key: 'tri', sc: 1, w: 1.2, len: 0.5, rc: 3.5 });
      fl.push({ t: 'jet', reg: 'ra', p0: Ct, dir: nrm([0.1, 1]), key: 'tr', sc: 1, w: 0.2, len: 1.6, rc: 0.5 });
      fl.push({ t: 'jet', reg: 'ra', p0: [(rxI + xRl) / 2, roofR + 0.3], dir: [0, -1], key: 'hep', sc: 0.6, w: 1.0, len: 3, rc: 1 });
      ti.push({ h: Tl, u: [0, 1], key: 'vR' });
      va.push({ p: tTip, key: 'otv' });
    }
    // ---- válvula aórtica en 5 cámaras
    if (five) {
      const pr = [aou[1], -aou[0]];
      for (const sg of [1, -1]) {
        const h = sg > 0 ? Sa : J, dv = mul(pr, -sg), c = add(Aoc, mul(aou, 0.72));
        const tip = lerp(add(c, mul(dv, 0.04)), add(add(Aoc, mul(aou, 1.5)), mul(dv, 1.25)), S.oav);
        const mid = lerp(add(lerp(h, c, 0.5), mul(aou, 0.2)), add(add(Aoc, mul(aou, 0.75)), mul(dv, 1.1)), S.oav);
        inn.push(leaflet(add(h, mul(aou, 0.05)), mid, tip, 0.09, { o: Aoc, a: 0 }));
      }
      fl.push({ t: 'jet', reg: 'lv', p0: Aoc, dir: aou, key: 'lvot', sc: 1, w: 0.95, len: 1, rc: 4 });
      fl.push({ t: 'jet', reg: 'ao', p0: Aoc, dir: aou, key: 'av', sc: 1, w: 1.5, len: 8, rc: 1 });
      va.push({ p: add(Aoc, mul(aou, 0.7)), key: 'oav' });
    } else {
      fl.push({ t: 'jet', reg: 'lv', p0: add(Ms, [0.5, -0.4]), dir: nrm([-0.2, 1]), key: 'lvot', sc: 0.35, w: 0.7, len: 0.6, rc: 2.2 });
    }
    // ---- flujos de entrada
    fl.push({ t: 'jet', reg: 'lv', p0: mtip, dir: nrm([0.1, -1]), key: 'mit', sc: 1, w: 0.35 + 0.75 * o, len: 4.5, rc: 1 });
    fl.push({ t: 'jet', reg: 'la', p0: lerp(mh, Ml, 0.5), dir: [0, -1], key: 'mit', sc: 0.6, w: 1.0, len: 0.5, rc: 2.5 });
    fl.push({ t: 'jet', reg: 'la', p0: lerp(pvL[1], pvL[0], 0.2), dir: nrm(sub(pvL[0], pvL[1])), key: 'pv', sc: 1, w: 0.5, len: 3.4, rc: 0.6 });
    if (!two) fl.push({ t: 'jet', reg: 'la', p0: lerp(pvR[1], pvR[0], 0.2), dir: nrm(sub(pvR[0], pvR[1])), key: 'pv', sc: 1, w: 0.5, len: 3.4, rc: 0.6 });
    ti.push({ h: Ms, u: [0, 1], key: 'vS' }, { h: Ml, u: [0, 1], key: 'vL' });
    va.push({ p: aTip, key: 'omv' });
    // capas en orden: pericardio, grasa, paredes, sangre auricular, raíz aórtica, sangre ventricular, estructuras internas
    sh.push(...per, ...fat, ...walls, ...cavA, ...root, ...cavV, ...inn);
    // rótulos
    lab.push({ t: 'VI', p: [0.5, ybL * 0.55] }, { t: 'AI', p: [(lx + xr) / 2 + (two ? -0.4 : 0), (ybL + roofL) / 2 + 0.3] }, { t: 'VM', p: add(mtip, [0.9, 0.3]) });
    if (!two) lab.push({ t: 'VD', p: [sx(5) - 1.4, 5.0] }, { t: 'AD', p: [(rxI + xRl) / 2, (Ts[1] + roofR) / 2 + 0.4] }, { t: 'VT', p: add(tTip, [-0.9, 0.2]) }, { t: 'SIV', p: [sx(4) + 0.45, 3.6] });
    if (two) lab.push({ t: 'Inferior', p: [-2.6, 4.5] }, { t: 'Anterior', p: [2.7, 4.5] }, { t: 'OAI', p: add(Ml, [1.9, 0.0]) });
    if (five) lab.push({ t: 'Ao', p: add(Aoc, mul(aou, 3.2)) });
    if (!five && !two) lab.push({ t: 'Ao desc', p: add(dao, [0, 1.7]) });
    const presets = {
      m: [{ n: 'Anillo VD (TAPSE)', p: Tl ? add(Tl, [0, -0.2]) : Ml }, { n: 'Anillo mitral lateral', p: add(Ml, [0, -0.2]) }],
      pw: [{ n: 'Puntas mitrales', p: add(mtip, [0.05, -0.9]) }, { n: 'Vena pulmonar', p: lerp(pvL[1], pvL[0], 0.75) }],
      cw: [{ n: 'Válvula tricúspide', p: Ts ? lerp(Ts, Tl, 0.5) : mtip }, { n: 'Válvula mitral', p: mtip }],
      tdi: [{ n: "Anillo septal (e')", p: add(Ms, [-0.1, -0.25]) }, { n: "Anillo lateral (e')", p: add(Ml, [0.05, -0.25]) }].concat(Tl ? [{ n: "Anillo tricuspídeo (S')", p: add(Tl, [0.25, -0.3]) }] : [])
    };
    if (two) { presets.m = [{ n: 'Anillo mitral inferior', p: add(Ms, [0, -0.2]) }]; presets.cw = [{ n: 'Válvula mitral', p: mtip }]; presets.tdi = [{ n: 'Anillo inferior', p: add(Ms, [0, -0.25]) }, { n: 'Anillo anterior', p: add(Ml, [0, -0.25]) }]; }
    if (five) { presets.pw = [{ n: 'Tracto de salida VI', p: add(Aoc, mul(aou, -0.6)) }, { n: 'Puntas mitrales', p: add(mtip, [0.05, -0.9]) }]; presets.cw = [{ n: 'Válvula aórtica', p: add(Aoc, mul(aou, 0.6)) }, { n: 'Válvula mitral', p: mtip }]; }
    return { shapes: sh, flows: fl, labels: lab, tissue: ti, valves: va, presets };
  }
  function place(V, ang, off) {
    const T = p => add(rot(p, ang), off), R = d => rot(d, ang);
    for (const s of V.shapes) { s.pts = s.pts.map(T); s.an = { o: T(s.an.o), a: s.an.a + ang }; }
    for (const f of V.flows) { if (f.p0) f.p0 = T(f.p0); if (f.dir) f.dir = R(f.dir); if (f.cl) f.cl = f.cl.map(T); }
    for (const l of V.labels) l.p = T(l.p);
    for (const t of V.tissue) { t.h = T(t.h); t.u = R(t.u); }
    for (const v of V.valves) v.p = T(v.p);
    for (const k in V.presets) for (const p of V.presets[k]) p.p = T(p.p);
    return V;
  }
  function a4c(S) { const V = place(fourCh(S, {}), -0.12, [0.45, 2.4]); V.shapes = chestWall(false).concat(V.shapes); V.depth = 17; V.box = { a0: -14, a1: 22, r0: 3, r1: 14 }; return V; }
  function a5c(S) { const V = place(fourCh(S, { five: true }), -0.1, [0.35, 2.4]); V.shapes = chestWall(false).concat(V.shapes); V.depth = 17; V.box = { a0: -12, a1: 18, r0: 5, r1: 14 }; return V; }
  function a2c(S) { const V = place(fourCh(S, { two: true }), -0.04, [0.2, 2.4]); V.shapes = chestWall(false).concat(V.shapes); V.depth = 17; V.box = { a0: -14, a1: 16, r0: 3, r1: 14 }; return V; }

  function liverBase(sh) {
    sh.push(P([[-14, 0.9], [14, 0.9], [14, 24], [-14, 24]], 'liver', { o: [0, 5], a: 0 }));
  }
  function sc4c(S) {
    const V = place(fourCh(S, {}), 1.287, [5.6 - 0.3 * S.insp, 12.0 + 0.5 * S.insp]);
    const sh = chestWall(true);
    const lv = [];
    for (let x = -14; x <= 14; x += 0.5) lv.push([x, 7.05 + 0.03 * (x - 1) * (x - 1) + 0.5 * S.insp]);
    sh.push(P([[-14, 0.9], [14, 0.9]].concat(lv.slice().reverse()), 'liver', { o: [0, 4], a: 0 }));
    // vasos hepáticos
    const hv = tube([[-6, 2.4], [-3.4, 4.4], [-1.4, 6.6]], [0.32, 0.4, 0.48]);
    sh.push(P(hv, 'b_hv', { o: [0, 4], a: 0 }));
    const pt = tube([[2.5, 3.2], [4.6, 3.9], [7, 3.6]], [0.35, 0.32, 0.25]);
    sh.push(P(offsetPoly(pt, 0.12), 'aowall'), P(pt, 'b_pt'));
    sh.push(Ln(lv.map(p => [p[0], p[1] + 0.05]), 0.38, 'dia'));
    V.shapes = sh.concat(V.shapes);
    V.flows.push({ t: 'tube', reg: 'hv', cl: [[-6, 2.4], [-3.4, 4.4], [-1.4, 6.6]], r: 0.45, key: 'hep', sc: 1 });
    V.flows.push({ t: 'tube', reg: 'pt', cl: [[2.5, 3.2], [4.6, 3.9], [7, 3.6]], r: 0.35, key: 'one', sc: 0.2 });
    V.labels.push({ t: 'Hígado', p: [-3.5, 3.0] });
    V.depth = 20; V.box = { a0: -24, a1: 8, r0: 7, r1: 17 };
    V.presets.m = [{ n: 'Pared libre VD', p: [0.3, 8.0] }];
    return V;
  }
  function ivcView(S) {
    const sh = chestWall(true), fl = [], lab = [], ti = [], va = [];
    const sx = -0.7 * S.insp, sy = 0.25 * S.insp, T = p => [p[0] + sx, p[1] + sy];
    liverBase(sh);
    const d = S.ivc, ra = T([6.4, 7.0]);
    const clI = [[-10, 8.7], [-5, 8.6], [0, 8.4], [2.6, 8.05], [4.4, 7.55]].map(T);
    const rI = [0.92, 0.95, 1.0, 1.06, 1.25].map(k => k * d / 2);
    const clH = [[-5.2, 3.0], [-2.4, 5.2], [-0.2, 6.9], [1.6, 7.85]].map(T);
    const rH = [0.3, 0.38, 0.45, 0.5].map(k => k * (0.85 + 0.15 * d / 1.8));
    const pt = tube([[-7, 5.6], [-4.5, 6.4], [-2.2, 6.2]].map(T), [0.3, 0.33, 0.28]);
    sh.push(P(offsetPoly(pt, 0.13), 'aowall', { o: [0, 6], a: 0 }), P(pt, 'b_pt', { o: [0, 6], a: 0 }));
    sh.push(P(ellipse(ra, 2.35, 2.25), 'awall', { o: ra, a: 0 }), P(ellipse(ra, 2.05, 1.95 * (0.9 + 0.1 * S.psiR)), 'b_ra', { o: ra, a: 0 }));
    sh.push(P(tube(clI, rI.map(r => r + 0.11)), 'aowall', { o: [0, 8], a: 0 }), P(tube(clH, rH.map(r => r + 0.08)), 'fasc', { o: [0, 6], a: 0 }));
    sh.push(P(tube(clI, rI), 'b_ivc', { o: [0, 8], a: 0 }), P(tube(clH, rH), 'b_hv', { o: [0, 6], a: 0 }));
    sh.push(Ln([[1.4, 0.9], [2.4, 3.6], [2.95, 6.6]].map(T), 0.36, 'dia'), Ln([[3.4, 9.5], [4.3, 12.5], [6.3, 16.5]].map(T), 0.36, 'dia'));
    sh.push(P(ellipse(T([0.5, 13.2]), 2.6, 1.1), 'deep'));
    fl.push({ t: 'tube', reg: 'ivc', cl: clI, r: d / 2, key: 'hep', sc: 0.9 });
    fl.push({ t: 'tube', reg: 'hv', cl: clH, r: 0.45, key: 'hep', sc: 1.15 });
    fl.push({ t: 'tube', reg: 'pt', cl: [[-7, 5.6], [-4.5, 6.4], [-2.2, 6.2]].map(T), r: 0.3, key: 'one', sc: -0.18 });
    fl.push({ t: 'jet', reg: 'ra', p0: T([4.4, 7.55]), dir: nrm([1, -0.2]), key: 'hep', sc: 0.6, w: 0.9, len: 2.5, rc: 0.5 });
    lab.push({ t: 'VCI', p: T([-3, 9.9]) }, { t: 'AD', p: ra }, { t: 'Vena hepática', p: T([-4.6, 2.2]) }, { t: 'Hígado', p: T([-6, 12]) });
    const presets = {
      m: [{ n: 'VCI a 2 cm de la AD', p: T([1.2, 8.3]) }],
      pw: [{ n: 'Vena hepática', p: clH[1] }, { n: 'VCI', p: T([0.5, 8.4]) }],
      cw: [], tdi: []
    };
    return { shapes: sh, flows: fl, labels: lab, tissue: ti, valves: va, presets, depth: 16, box: { a0: -30, a1: 22, r0: 4, r1: 11 } };
  }

  // ---------- paraesternal eje corto ----------
  function psaxLV(S, level) {
    const sh = chestWall(false), fl = [], lab = [], ti = [], va = [];
    const per = [], fat = [], walls = [], cav = [], inn = [];
    const Lc = [0.3, 7.4], pm = level === 'pm';
    const rE = S.lvid / 2 * (pm ? 0.93 : 1.0);
    const an = { o: Lc, a: 0 };
    // grosor parietal: máximo en el tabique (235°), mínimo en la pared posterior
    const wallAt = th => { const w = Math.pow(Math.max(0, Math.cos(th - deg(238))), 1.4); return S.pw + (S.ivs - S.pw) * w; };
    const N = 96, endo = [], epi = [], rEpi = [];
    for (let i = 0; i < N; i++) {
      const th = i / N * 2 * Math.PI, u = i / N;
      // endocardio: algo más irregular en la cavidad del VI (trabéculas finas)
      const r = rE * (1 + 0.012 * Math.sin(5 * th + 1)) + rough(u, pm ? 0.06 : 0.035, 2);
      endo.push(add(Lc, mul(dirA(th), r)));
      const re = rE * (1 + 0.012 * Math.sin(5 * th + 1)) + wallAt(th);
      rEpi.push(re); epi.push(add(Lc, mul(dirA(th), re)));
    }
    // VD en semiluna, unido al VI en las uniones anterior e inferior
    const t1 = deg(160), t2 = deg(318), NR = 48;
    const H = (pm ? 0.8 : 1.0) + 0.45 * S.phiR, thRV = 0.34 + 0.14 * (1 - S.phiR);
    const rAt = th => rE * (1 + 0.012 * Math.sin(5 * th + 1)) + wallAt(th);
    const prof = k => Math.pow(Math.sin(Math.PI * k), 0.62) * (1 + 0.18 * Math.sin(Math.PI * k - 0.6));
    const sept = [], rvEndo = [], rvEpi = [];
    for (let i = 0; i <= NR; i++) {
      const k = i / NR, th = t1 + (t2 - t1) * k, d = dirA(th), b = rAt(th), h = H * prof(k);
      sept.push(add(Lc, mul(d, b)));
      rvEndo.push(add(Lc, mul(d, b + h + rough(k, 0.05 * Math.sin(Math.PI * k), 1.5))));
      rvEpi.push(add(Lc, mul(d, b + h + thRV * (0.5 + 0.5 * Math.sin(Math.PI * k)) + 0.06)));
    }
    // envolvente: máximo radial entre VI y VD
    const env = [];
    for (let i = 0; i < N; i++) {
      const th = i / N * 2 * Math.PI; let r = rEpi[i];
      let a = th; if (a < t1) a += 2 * Math.PI; const k = (a - t1) / (t2 - t1);
      if (k >= 0 && k <= 1) r = Math.max(r, rAt(th) + H * prof(k) + thRV * (0.5 + 0.5 * Math.sin(Math.PI * k)) + 0.06);
      // surcos interventriculares: la grasa rellena el ángulo entre VD y VI
      const kk = Math.min(Math.abs(k), Math.abs(k - 1));
      if (kk < 0.08) r = Math.max(r, rAt(th) + 0.35 * (1 - kk / 0.08));
      env.push(add(Lc, mul(dirA(th), r)));
    }
    const envF = offClosed(crClosed(env, 2), 0.14);
    per.push(Ln(envF.concat([envF[0]]), 0.34, 'peri'));
    fat.push(P(envF, 'fat', an));
    // surcos interventriculares anterior (DA) e inferior (DP) con su arteria
    for (const [th, nm] of [[t2, 'DA'], [t1, 'DP']]) {
      const g = add(Lc, mul(dirA(th), rAt(th) + 0.3));
      fat.push(P(ellipse(g, 0.42, 0.36, th), 'fat', an));
      inn.push(P(ellipse(g, 0.13, 0.13), 'b_cs', an));
    }
    // paredes y cavidades
    walls.push(P(epi, 'myo', an), P(strip(rvEndo, rvEpi), 'myo', { o: Lc, a: 0.5 }));
    cav.push(P(strip(rvEndo, sept), 'b_rv', { o: Lc, a: 0.5 }), P(endo, 'b_lv', an));
    // trabéculas del VD y, a nivel papilar, la banda moderadora en corte
    for (const k of [0.3, 0.52, 0.72]) {
      const i = Math.round(k * NR), p = rvEndo[i], q = lerp(p, sept[i], 0.22);
      inn.push(Ln([p, q], 0.16, 'myo', { o: Lc, a: 0.5 }));
    }
    if (pm) { const i = Math.round(0.45 * NR); inn.push(P(ellipse(lerp(rvEndo[i], sept[i], 0.45), 0.24, 0.2), 'mod', an)); }
    if (level === 'mv') {
      const o = S.omv, Mc = add(Lc, [0.15, 0.25 + 0.2 * (1 - o)]), ax = rE * 0.62 * (0.92 + 0.08 * o), ay = 0.06 + 0.95 * o * rE / 2.4;
      const ant = [], pos = [];
      for (let i = 0; i <= 20; i++) { const th = Math.PI + Math.PI * i / 20; ant.push(add(Mc, [ax * Math.cos(th), ay * Math.sin(th) - 0.12 * (1 - o) * Math.sin(Math.PI * i / 20)])); }
      for (let i = 0; i <= 20; i++) { const th = Math.PI * i / 20; pos.push(add(Mc, [ax * Math.cos(th), ay * Math.sin(th) * 0.85 - 0.12 * (1 - o) * Math.sin(Math.PI * i / 20)])); }
      // comisuras unidas al anillo: los extremos de ambas valvas convergen
      inn.push(Ln(ant, 0.17, 'valve', an), Ln(pos, 0.15, 'valve', an));
      for (const e of [ant[0], ant[20]]) inn.push(Ln([e, add(Lc, mul(nrm(sub(e, Lc)), rE - 0.02))], 0.12, 'valve', an));
      va.push({ p: add(Mc, [0, -ay]), key: 'omv' });
      fl.push({ t: 'jet', reg: 'lv', p0: Mc, dir: [0, -1], key: 'mit', sc: 0.25, w: ax, len: 2, rc: 1 });
      lab.push({ t: 'VM', p: add(Mc, [0, ay + 0.55]) });
    } else {
      // músculos papilares nacidos de la pared (anterolateral ~32°, posteromedial ~140°)
      for (const [a, sz] of [[deg(32), 1], [deg(140), 0.95]]) {
        const g = 1 + 0.18 * (1 - S.phi), base = add(Lc, mul(dirA(a), rE + 0.05)), c = add(Lc, mul(dirA(a), rE - 0.42 * g * sz));
        inn.push(P(ellipse(c, 0.44 * g * sz, 0.55 * sz * g, a), 'myo', an));
        inn.push(P([add(base, mul(dirA(a + Math.PI / 2), 0.55 * sz)), add(c, mul(dirA(a + Math.PI / 2), 0.45 * sz * g)), add(c, mul(dirA(a - Math.PI / 2), 0.45 * sz * g)), add(base, mul(dirA(a - Math.PI / 2), 0.55 * sz))], 'myo', an));
      }
      lab.push({ t: 'MPAL', p: add(Lc, mul(dirA(deg(10)), rE - 0.75)) }, { t: 'MPPM', p: add(Lc, mul(dirA(deg(165)), rE - 0.7)) });
    }
    sh.push(...per, ...fat, ...walls, ...cav, ...inn);
    lab.push({ t: 'VI', p: add(Lc, [0, pm ? -0.6 : -1.0]) }, { t: 'VD', p: add(Lc, mul(dirA(deg(245)), rE + wallAt(deg(245)) + H * 0.55)) }, { t: 'SIV', p: add(Lc, mul(dirA(deg(215)), rE + 0.45)) });
    const presets = {
      m: [{ n: 'VI', p: add(Lc, [0, 0.4]) }].concat(level === 'mv' ? [{ n: 'Válvula mitral', p: add(Lc, [0.15, 0]) }] : []),
      pw: [], cw: [], tdi: []
    };
    return { shapes: sh, flows: fl, labels: lab, tissue: ti, valves: va, presets, depth: 14, box: { a0: -18, a1: 18, r0: 3, r1: 11 } };
  }
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function psaxAV(S) {
    const sh = chestWall(false), fl = [], lab = [], ti = [], va = [];
    const per = [], fat = [], walls = [], cav = [], inn = [];
    const sy = -0.35 * S.psi;
    const Ac = [0.2, 6.4 + sy], ra0 = 1.35, rw = ra0 + 0.3;
    const an = { o: Ac, a: 0 }, R = p => add(Ac, p);
    // TSVD en semiluna por delante de la aorta
    const t1 = deg(163), t2 = deg(345), inner = [], outer = [], fw = [], fwF = [];
    const rOut = 4.25 - 0.3 * (1 - S.phiR), rIn = rw + 0.32;
    for (let i = 0; i <= 48; i++) {
      const th = t1 + (t2 - t1) * i / 48, k = Math.sin(Math.PI * i / 48), d = dirA(th);
      const ro = rOut - 0.45 * (1 - k) + rough(i / 48, 0.05);
      inner.push(add(Ac, mul(d, rIn))); outer.push(add(Ac, mul(d, ro)));
      fw.push(add(Ac, mul(d, ro + 0.42 + 0.12 * (1 - S.phiR)))); fwF.push(add(Ac, mul(d, ro + 0.6 + 0.12 * (1 - S.phiR))));
    }
    const pvC = add(Ac, mul(dirA(deg(345)), (rIn + rOut) / 2 + 0.05)), paDir = nrm([0.4, 1]);
    const paCl = [pvC, add(pvC, mul(paDir, 1.6)), add(pvC, [1.05, 3.0]), add(pvC, [1.35, 4.4])];
    const lpa = [add(pvC, [1.05, 3.0]), add(pvC, [2.2, 3.6]), add(pvC, [3.1, 4.4])];
    // AD a la izquierda y abajo, AI detrás de la aorta, tabique interauricular entre ambas
    const kR = 0.9 + 0.1 * S.psiR, kL = 0.9 + 0.12 * S.psi;
    const tS = add(Ac, mul(dirA(deg(150)), rw + 0.12)), tA = R([-4.05, 0.3]);
    const aoArc = (a0, a1, r, n) => { const p = []; for (let i = 0; i <= n; i++) p.push(add(Ac, mul(dirA(deg(a0 + (a1 - a0) * i / n)), r))); return p; };
    const raC = [tA, R([-4.7 * kR, 1.35]), R([-4.55 * kR, 2.9]), R([-3.4 * kR, 3.85]), R([-2.15, 3.75]), R([-1.42, 3.0]), R([-1.2, 2.2])];
    const raPoly = crOpen(raC, 7).concat(aoArc(118, 150, rw + 0.12, 5), [tS]);
    const laC = [R([-0.95, 2.15]), R([-1.12, 3.0]), R([-0.75, 4.25 * kL]), R([0.6, 4.75 * kL]), R([2.1, 4.1 * kL]), R([2.75, 2.75]), R([2.3, 1.7])];
    const laPoly = aoArc(28, 112, rw + 0.12, 8).concat(crOpen(laC, 7));
    const laa = tube([R([2.1, 1.85]), R([2.95, 1.35]), R([3.55, 1.55])], [0.55, 0.4, 0.22]);
    const anA = { o: R([0.35, 3.25]), a: 0 };
    // envolvente: grasa y tejido conectivo entre las estructuras
    const env = hull([].concat(fwF, tube(paCl, [1.6, 1.7, 1.6, 1.4]), tube(lpa, [1.2, 1.1, 1.0]), offClosed(laPoly, 0.4), offClosed(raPoly, 0.38)));
    const envS = crClosed(env, 4);
    per.push(Ln(envS.concat([envS[0]]), 0.4, 'peri'));
    fat.push(P(envS, 'fat', an));
    // paredes
    walls.push(P(strip(outer, fw), 'myo', { o: Ac, a: 0.4 }));
    walls.push(P(offClosed(raPoly, 0.22), 'awall', anA), P(offClosed(laPoly, 0.22), 'awall', anA), P(offClosed(laa, 0.16), 'awall', anA));
    walls.push(P(tube(paCl, [1.1, 1.18, 1.1, 0.95].map(r => r + 0.22)), 'aowall', { o: pvC, a: 0 }), P(tube(lpa, [0.85, 0.75, 0.65].map(r => r + 0.2)), 'aowall', { o: pvC, a: 0 }));
    walls.push(P(ellipse(Ac, rw, rw, 0, 48), 'aowall', an));
    // sangre
    cav.push(P(raPoly, 'b_ra', anA), P(laPoly, 'b_la', anA), P(laa, 'b_la', anA));
    cav.push(P(tube(lpa, [0.85, 0.75, 0.65]), 'b_pa', { o: pvC, a: 0 }), P(tube(paCl, [1.1, 1.18, 1.1, 0.95]), 'b_pa', { o: pvC, a: 0 }));
    cav.push(P(outer.concat(inner.slice().reverse()), 'b_rv', { o: Ac, a: 0.4 }));
    cav.push(P(ellipse(Ac, ra0, ra0, 0, 48), 'b_ao', an));
    // coronarias: tronco izquierdo hacia las 4, derecha hacia las 10
    inn.push(P(tube([add(Ac, mul(dirA(deg(20)), rw + 0.05)), add(Ac, mul(dirA(deg(16)), rw + 0.45)), add(Ac, mul(dirA(deg(10)), rw + 0.8))], [0.13, 0.12, 0.1]), 'b_cs', an));
    inn.push(P(tube([add(Ac, mul(dirA(deg(232)), rw + 0.05)), add(Ac, mul(dirA(deg(228)), rw + 0.4))], [0.12, 0.1]), 'b_cs', an));
    // cúspides aórticas
    const oa = S.oav, cm = [deg(-30), deg(-150), deg(90)].map(a => add(Ac, mul(dirA(a), ra0)));
    for (let i = 0; i < 3; i++) {
      const a = cm[i], b = cm[(i + 1) % 3], bis = nrm(sub(lerp(a, b, 0.5), Ac));
      const mid = lerp(Ac, add(Ac, mul(bis, ra0 * 0.7)), oa);
      inn.push(Ln(quad(a, mid, b, 10), 0.08, 'valve', an));
    }
    // válvula pulmonar
    const pp = [paDir[1], -paDir[0]], op = S.opv;
    for (const sg of [1, -1]) {
      const h = add(pvC, mul(pp, sg * 1.05)), c = add(pvC, mul(paDir, 0.55));
      const tip = lerp(add(c, mul(pp, sg * 0.03)), add(add(pvC, mul(paDir, 1.2)), mul(pp, sg * 0.95)), op);
      inn.push(leaflet(h, add(lerp(h, tip, 0.5), mul(paDir, 0.12)), tip, 0.09, { o: pvC, a: 0 }));
    }
    // válvula tricúspide
    const ot = S.otv, tc = add(lerp(tS, tA, 0.5), [0.1, -0.35]);
    const sLf = valveLeaf(tS, nrm(sub(tc, tS)), nrm([0.05, -1]), 1.4, ot, 0.06, 0.1, an, -1);
    const aLf = valveLeaf(tA, nrm(sub(tc, tA)), nrm([0.55, -1]), 1.9, ot, 0.08, 0.11, an, 1);
    inn.push(sLf.sh, aLf.sh);
    const tsT = sLf.tip, taT = aLf.tip;
    sh.push(...per, ...fat, ...walls, ...cav, ...inn);
    fl.push({ t: 'jet', reg: 'rv', p0: pvC, dir: paDir, key: 'pa', sc: 1, w: 1.0, len: 1, rc: 4.5 });
    fl.push({ t: 'tube', reg: 'pa', cl: paCl, r: 1.1, key: 'pa', sc: 1 });
    fl.push({ t: 'tube', reg: 'pa', cl: lpa, r: 0.8, key: 'pa', sc: 0.8 });
    fl.push({ t: 'jet', reg: 'rv', p0: lerp(tsT, taT, 0.5), dir: nrm([0.45, -1]), key: 'tri', sc: 1, w: 0.3 + 0.6 * ot, len: 3, rc: 2.5 });
    fl.push({ t: 'jet', reg: 'ra', p0: lerp(tS, tA, 0.5), dir: nrm([0.45, -1]), key: 'tri', sc: 1, w: 1.1, len: 0.5, rc: 3 });
    fl.push({ t: 'jet', reg: 'ra', p0: tc, dir: nrm([-0.35, 1]), key: 'tr', sc: 1, w: 0.2, len: 1.6, rc: 0.5 });
    va.push({ p: add(pvC, mul(paDir, 0.6)), key: 'opv' }, { p: lerp(tsT, taT, 0.5), key: 'otv' });
    lab.push({ t: 'Ao', p: Ac }, { t: 'TSVD', p: add(Ac, [0, -2.9]) }, { t: 'AP', p: add(pvC, [0.5, 1.8]) }, { t: 'AI', p: R([0.5, 3.4]) }, { t: 'AD', p: R([-3.0, 2.4]) }, { t: 'VT', p: add(tc, [-0.3, -1.5]) }, { t: 'VP', p: add(pvC, [-0.9, -0.5]) });
    const presets = {
      m: [{ n: 'Ao / AI', p: add(Ac, [0, 0.3]) }],
      pw: [{ n: 'Arteria pulmonar', p: add(pvC, mul(paDir, 1.0)) }, { n: 'Tracto de salida VD', p: add(pvC, mul(paDir, -0.6)) }],
      cw: [{ n: 'Válvula pulmonar', p: add(pvC, mul(paDir, 0.6)) }, { n: 'Válvula tricúspide', p: tc }],
      tdi: []
    };
    return { shapes: sh, flows: fl, labels: lab, tissue: ti, valves: va, presets, depth: 13, box: { a0: -10, a1: 34, r0: 3, r1: 11 } };
  }

  const LIST = [
    { id: 'plax', n: 'Paraesternal eje largo', s: 'PLAX', f: plax, probe: 'pe' },
    { id: 'psaxav', n: 'Eje corto, nivel aórtico', s: 'PSAX Ao', f: psaxAV, probe: 'pe' },
    { id: 'psaxmv', n: 'Eje corto, nivel mitral', s: 'PSAX VM', f: S => psaxLV(S, 'mv'), probe: 'pe' },
    { id: 'psaxpm', n: 'Eje corto, nivel papilares', s: 'PSAX MP', f: S => psaxLV(S, 'pm'), probe: 'pe' },
    { id: 'a4c', n: 'Apical 4 cámaras', s: 'A4C', f: a4c, probe: 'ap' },
    { id: 'a5c', n: 'Apical 5 cámaras', s: 'A5C', f: a5c, probe: 'ap' },
    { id: 'a2c', n: 'Apical 2 cámaras', s: 'A2C', f: a2c, probe: 'ap' },
    { id: 'sc4c', n: 'Subcostal 4 cámaras', s: 'SC 4C', f: sc4c, probe: 'sc' },
    { id: 'ivc', n: 'Subcostal vena cava inferior', s: 'VCI', f: ivcView, probe: 'sc' }
  ];
  return { LIST, place, util: { add, sub, mul, dot, len, nrm, lerp, rot, chestWall, chaikin } };
})();
