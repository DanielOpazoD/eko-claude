'use strict';
// Modelo 4D: corazón sano en 3D que se mueve en el tiempo. Cada imagen es un corte del modelo por el plano del haz.
// La forma del corazón sale de una tomografía (anat.js); este archivo la corta, la mueve y le agrega lo que falta.
// Marco del corazón (cm): z = eje largo del VI desde el ápex endocárdico (z = 0) hacia la base; x hacia la pared
// lateral del VI; y hacia la pared anterior. Ángulo θ alrededor de z: 0 lateral, 90 anterior, 180 septo, 270 inferior.
// El movimiento sale de PHYS.state: diámetros y espesores del VI, fase de volumen del VD, desplazamiento anular
// (MAPSE septal y lateral, TAPSE), volumen auricular y apertura de cada válvula.
const HEART4D = (() => {
  const D2R = Math.PI / 180;
  const sm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  const cl01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const nrm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  const dirXY = d => [Math.cos(d * D2R), Math.sin(d * D2R), 0];
  const rotAx = (v, k, t) => {
    const c = Math.cos(t), s = Math.sin(t), kv = cross(k, v), kd = dot(k, v);
    return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
  };
  const prof = q => q <= 0 ? 0 : q >= 1 ? 1 : Math.pow(1 - Math.pow(1 - q, 2.2), 1 / 2.2);
  // direcciones del cuerpo en el marco del corazón (eje largo hacia la izquierda, abajo y adelante), según la tomografía
  const AN = ANAT;
  const BODY = { sup: nrm(AN.body.sup), post: nrm(AN.body.post), right: nrm(AN.body.right) };
  BODY.inf = mul(BODY.sup, -1);

  // ---------- rótulos: material del motor y clase de segmentación ----------
  const SEG = {
    vi: { n: 'Cavidad del VI', c: '#ff6262' }, mvi: { n: 'Miocardio del VI', c: '#ffb04a' }, mp: { n: 'Músculos papilares', c: '#ffe066' },
    vd: { n: 'Cavidad del VD', c: '#4f9dff' }, mvd: { n: 'Pared del VD', c: '#86d4ff' }, bm: { n: 'Banda moderadora', c: '#b9ecff' },
    ai: { n: 'Aurícula izquierda', c: '#ff7ccf' }, ad: { n: 'Aurícula derecha', c: '#a58cff' }, ao: { n: 'Aorta', c: '#ff3d3d' },
    ap: { n: 'Arteria pulmonar', c: '#36d6c3' }, vp: { n: 'Venas pulmonares', c: '#ffa6dc' }, vc: { n: 'Venas cavas', c: '#c4b5ff' },
    sc: { n: 'Seno coronario', c: '#d7c9ff' }, aod: { n: 'Aorta descendente', c: '#ff8f8f' }, pw: { n: 'Pared auricular y vascular', c: '#c9cdd2' },
    vv: { n: 'Válvulas y cuerdas', c: '#ffffff' }, per: { n: 'Pericardio', c: '#eaeaa0' }, hig: { n: 'Hígado', c: '#b98a5c' }
  };
  const LB = [
    { m: null }, { m: 'chest' }, { m: 'liver', s: 'hig' }, { m: 'dia' }, { m: 'peri', s: 'per' }, { m: 'fat' },
    { m: 'myo', s: 'mvi' }, { m: 'myo', s: 'mvd' }, { m: 'myo', s: 'mp' }, { m: 'mod', s: 'bm' }, { m: 'awall', s: 'pw' },
    { m: 'aowall', s: 'pw' }, { m: 'b_lv', s: 'vi' }, { m: 'b_rv', s: 'vd' }, { m: 'b_la', s: 'ai' }, { m: 'b_ra', s: 'ad' },
    { m: 'b_ao', s: 'ao' }, { m: 'b_pa', s: 'ap' }, { m: 'b_la', s: 'vp' }, { m: 'b_ivc', s: 'vc' }, { m: 'b_dao', s: 'aod' },
    { m: 'b_cs', s: 'sc' }, { m: 'deep' }, { m: 'ias', s: 'pw' }
  ];
  // orden de pintado (los de atrás primero)
  const ORDER = [2, 3, 4, 5, 10, 23, 11, 6, 7, 20, 19, 21, 18, 14, 15, 16, 17, 13, 12, 8, 9];

  // ---------- anatomía real: campos de distancia en fin de diástole ----------
  // La forma de paredes y cavidades sale de la tomografía (ANAT). Para cada punto e instante se busca el punto que le
  // corresponde en fin de diástole (mapa inverso PB) y se lee ahí el tejido. Lo que la tomografía no trae (velos,
  // papilares, banda moderadora, venas más allá de su entrada, tronco pulmonar, aorta descendente, seno coronario,
  // vena cava inferior y venas hepáticas) se modela sobre los puntos de referencia reales.
  const NX = AN.dims[0], NY = AN.dims[1], NZ = AN.dims[2], GH = AN.h, GQ = AN.q, G0 = AN.lo, SBf = AN.SB, SMf = AN.SM, IDf = AN.ID, NYZ = NY * NZ;
  const FAR = 0.76;
  function fld(F, x, y, z) {
    const fx = (x - G0[0]) / GH, fy = (y - G0[1]) / GH, fz = (z - G0[2]) / GH;
    if (!(fx >= 0 && fy >= 0 && fz >= 0 && fx < NX - 1 && fy < NY - 1 && fz < NZ - 1)) return FAR;
    const ix = fx | 0, iy = fy | 0, iz = fz | 0, tx = fx - ix, ty = fy - iy, tz = fz - iz, i = (ix * NY + iy) * NZ + iz, j = i + NYZ;
    const a = F[i] + (F[i + 1] - F[i]) * tz, b = F[i + NZ] + (F[i + NZ + 1] - F[i + NZ]) * tz, c = F[j] + (F[j + 1] - F[j]) * tz, d = F[j + NZ] + (F[j + NZ + 1] - F[j + NZ]) * tz;
    const e = a + (b - a) * ty, f = c + (d - c) * ty;
    return (e + (f - e) * tx - 128) * GQ;
  }
  function idAt(x, y, z) {
    const ix = Math.round((x - G0[0]) / GH), iy = Math.round((y - G0[1]) / GH), iz = Math.round((z - G0[2]) / GH);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= NX || iy >= NY || iz >= NZ) return 0;
    return IDf[(ix * NY + iy) * NZ + iz];
  }
  const sbAt = p => fld(SBf, p[0], p[1], p[2]), smAt = p => fld(SMf, p[0], p[1], p[2]);
  // tablas polares alrededor de la línea central del VI: A endocardio, B epicardio (o cara derecha del septo),
  // W ancho de la cavidad del VD sobre el rayo, T espesor de su pared libre
  const TZ0 = AN.zs[0], TDZ = AN.zs[1], TNZ = AN.zs[2], NT = AN.nt, tA = AN.A, tB = AN.B, tW = AN.W, tT = AN.T, CEN = AN.cen, TWO_PI = 2 * Math.PI;
  const TQ = { A: 0, B: 0, W: 0, T: 0 };
  function tabs(z, th) {
    let fz = (z - TZ0) / TDZ; if (fz < 0) fz = 0; else if (fz > TNZ - 1.001) fz = TNZ - 1.001;
    let ft = th / TWO_PI * NT; ft -= Math.floor(ft / NT) * NT; if (ft >= NT) ft = 0;
    const iz = fz | 0, wz = fz - iz, it = ft | 0, wt = ft - it, a = iz * NT + it, b = iz * NT + (it + 1) % NT, c = a + NT, d = b + NT;
    let u = tA[a] + (tA[b] - tA[a]) * wt, v = tA[c] + (tA[d] - tA[c]) * wt; TQ.A = u + (v - u) * wz;
    u = tB[a] + (tB[b] - tB[a]) * wt; v = tB[c] + (tB[d] - tB[c]) * wt; TQ.B = u + (v - u) * wz;
    u = tW[a] + (tW[b] - tW[a]) * wt; v = tW[c] + (tW[d] - tW[c]) * wt; TQ.W = u + (v - u) * wz;
    u = tT[a] + (tT[b] - tT[a]) * wt; v = tT[c] + (tT[d] - tT[c]) * wt; TQ.T = u + (v - u) * wz;
  }
  let CX = 0, CY = 0;
  const CZ0 = CEN[0][0], CDZ = CEN[1][0] - CEN[0][0], CN = CEN.length;
  function cenAt(z) {
    let f = (z - CZ0) / CDZ; if (f <= 0) { CX = CEN[0][1]; CY = CEN[0][2]; return; } if (f >= CN - 1) { CX = CEN[CN - 1][1]; CY = CEN[CN - 1][2]; return; }
    const i = f | 0, w = f - i; CX = CEN[i][1] + (CEN[i + 1][1] - CEN[i][1]) * w; CY = CEN[i][2] + (CEN[i + 1][2] - CEN[i][2]) * w;
  }
  const cen3 = z => { cenAt(z); return [CX, CY, z]; };
  // punto en coordenadas polares del VI (grados, radio como fracción entre superficies) en fin de diástole
  const polED = (deg, z, f) => { cenAt(z); const cx = CX, cy = CY; tabs(z, deg * D2R); const r = f(TQ); return [cx + r * Math.cos(deg * D2R), cy + r * Math.sin(deg * D2R), z]; };

  // ---------- puntos de referencia fijos (fin de diástole) ----------
  const MVc = AN.mv.c, TVc = AN.tv.c, AVc = AN.av.c, PVc = AN.pv.c, axM = nrm(AN.mv.n), axT = nrm(AN.tv.n), uA = nrm(AN.av.n), uP = nrm(AN.pv.n);
  const L0 = MVc[2], APEX = [CEN[0][1], CEN[0][2], 0.05], LEFT = mul(BODY.right, -1);
  // plano de la base: pasa por los centros de las válvulas mitral, tricúspide y aórtica
  const ZP = (() => { const a = sub(TVc, MVc), b = sub(AVc, MVc), det = a[0] * b[1] - a[1] * b[0];
    const pa = (a[2] * b[1] - a[1] * b[2]) / det, pb = (a[0] * b[2] - a[2] * b[0]) / det; return [pa, pb, MVc[2] - pa * MVc[0] - pb * MVc[1]]; })();
  const ZTOP = 14.4;
  const zbAt = (x, y) => { const z = ZP[0] * x + ZP[1] * y + ZP[2]; return z < 6.8 ? 6.8 : z > 9.2 ? 9.2 : z; };
  // amplitud del movimiento radial según la altura: completa en los dos tercios apicales, menor hacia los anillos
  const tbAt = z => z < 5.5 ? 1 : z < 7.8 ? 1 - 0.7 * sm((z - 5.5) / 2.3) : 0.3 * (1 - sm((z - 7.8) / 1.4));
  // aurículas: ejes y tabique
  const CLA = AN.c.la, CRA = AN.c.ra;
  const nLR = (() => { const d = [CLA[0] - CRA[0], CLA[1] - CRA[1]], l = Math.hypot(d[0], d[1]); return [d[0] / l, d[1] / l]; })();
  // posición del tabique interauricular sobre la recta que une los centros de las aurículas
  const sIAS = (() => { const zz = (CLA[2] + CRA[2]) / 2, L = Math.hypot(CLA[0] - CRA[0], CLA[1] - CRA[1]); let best = L / 2;
    for (let s = 0; s < L; s += 0.05) { const x = CRA[0] + nLR[0] * s, y = CRA[1] + nLR[1] * s; if ((idAt(x, y, zz) & 15) === 7 || (fld(SBf, x, y, zz) > 0.02)) { let s1 = s; while (s1 < L && fld(SBf, CRA[0] + nLR[0] * s1, CRA[1] + nLR[1] * s1, zz) > 0) s1 += 0.05; best = (s + s1) / 2; break; } }
    return best; })();
  // centros de la escala auricular: cerca del tabique, para que este quede en su sitio y se muevan las paredes libres
  const CLAs = [CRA[0] + nLR[0] * (sIAS + 0.3 * (Math.hypot(CLA[0] - CRA[0], CLA[1] - CRA[1]) - sIAS)), CRA[1] + nLR[1] * (sIAS + 0.3 * (Math.hypot(CLA[0] - CRA[0], CLA[1] - CRA[1]) - sIAS))];
  const CRAs = [CRA[0] + nLR[0] * 0.7 * sIAS, CRA[1] + nLR[1] * 0.7 * sIAS];
  // dirección anteroposterior de la AI: de la raíz aórtica al centro de la aurícula, en el plano transversal
  const UAP = (() => { const d = [CLA[0] - AVc[0], CLA[1] - AVc[1]], n = Math.hypot(d[0], d[1]) || 1; return [d[0] / n, d[1] / n]; })();
  const AoL = AN.ao.perfil, AoCap = AN.ao.cap, AoEnd = add(AoCap, mul(nrm(AN.ao.n), 5.0)), AoR = 1.47;
  // escala transversal de las aurículas (la tomografía da aurículas mayores que las de la ecografía)
  // Calibración a los rangos de la ecografía: la tomografía da aurículas y VD más grandes que los valores de referencia de la
  // ecografía 2D (que subestima los volúmenes). Se achican el ancho de la cavidad del VD, el alto de ambas aurículas y su ancho
  // transversal (la AI conserva su diámetro anteroposterior, que es el que se mide en modo M).
  const SLA = 1.04, SLAm = 0.88, SRA = 0.85, SWRV = 0.76, SZAT = 0.86, LAr = PHYS.P.laMin / PHYS.P.laMax, RAr = 0.86;

  // ---------- mapa inverso: del instante actual a fin de diástole ----------
  const Q = { x: 0, y: 0, z: 0, r: 0, th: 0, a: 0, b: 0, zb: 0 };
  const C7 = (() => { cenAt(7.0); return [CX, CY]; })(), TH_AO = Math.atan2(AVc[1] - C7[1], AVc[0] - C7[0]), TH_SP = 148 * Math.PI / 180;
  // bloque basal rígido bajo la válvula aórtica (septo membranoso y continuidad mitroaórtica): baja con la base sin acortarse
  function hLvot(x, y) { const dx = x - C7[0], dy = y - C7[1], r = Math.hypot(dx, dy); if (r < 0.05) return 0;
    let dt = Math.abs(Math.atan2(dy, dx) - TH_AO); if (dt > Math.PI) dt = 2 * Math.PI - dt;
    return 2.0 * (1 - sm((dt - 0.7) / 0.8)) * sm(r / 0.9); }
  function dAt(g, x, y) {
    let d = x > -2.2 ? g.dS + (g.dL - g.dS) * sm((x + 2.2) / 3.2) : g.dS + (g.dR - g.dS) * sm((-2.2 - x) / 3.8) * (1 - sm((y - 0.4) / 2.4));   // el anillo tricuspídeo baja más que la pared anterior del VD
    return d * (1 - 0.45 * sm((y - 2.6) / 2.0));
  }
  function raiz(x, y, z, zq, C, u, dC, R) {
    const ux = x - C[0], uy = y - C[1], uz = z + dC - C[2], t = ux * u[0] + uy * u[1] + uz * u[2];
    if (t <= -0.8) return zq; const tt = t > 9 ? 9 : t, rr = Math.hypot(ux - u[0] * tt, uy - u[1] * tt, uz - u[2] * tt);
    const m = (1 - sm((rr - R) / 0.8)) * sm((t + 0.8) / 0.8); if (m <= 0) return zq;
    return zq + m * (z + dC * (1 - sm((t - 1.5) / 5.5)) - zq);
  }
  function PB(g, x, y, z) {
    // (A) longitudinal: el ápex queda fijo y la base baja hacia él; por encima de la base el desplazamiento se apaga
    // hacia el techo de las aurículas, que casi no se mueve
    const zb = zbAt(x, y); let zq = z;
    if (z > 0) { const d = dAt(g, x, y);
      if (d > 1e-4) { const h = hLvot(x, y); if (z < zb - d - h) zq = z * (zb - h) / (zb - h - d); else if (z < zb - d) zq = z + d;
        else { const Lh = ZTOP - zb, t = ZTOP - z; if (t > 0) zq = ZTOP - Lh * (Math.sqrt(Lh * Lh + 4 * d * t) - Lh) / (2 * d); }
        // las raíces de la aorta y de la pulmonar bajan con la base sin deformarse; el desplazamiento se apaga a lo largo del vaso
        zq = raiz(x, y, z, zq, AVc, uA, g.dAo, 1.7); zq = raiz(x, y, z, zq, PVc, uP, g.dPv, 1.5); } }
    // calibración del alto de las aurículas: todo lo que queda sobre el plano de la base se comprime hacia él, salvo las raíces
    // de la aorta y de la pulmonar
    if (zq > zb) { let m = 1;
      for (const [C, u, R] of [[AVc, uA, 1.7], [PVc, uP, 1.5]]) { const ux = x - C[0], uy = y - C[1], uz = zq - C[2]; let t = ux * u[0] + uy * u[1] + uz * u[2]; t = t < -0.8 ? -0.8 : t > 9 ? 9 : t;
        m *= sm((Math.hypot(ux - u[0] * t, uy - u[1] * t, uz - u[2] * t) - R) / 0.8); }
      zq += m * (zq - zb) * (1 / SZAT - 1); }
    // (B) radial, alrededor de la línea central del VI: la cavidad se achica, las paredes engruesan y la pared libre
    // del VD se acerca al septo
    cenAt(zq); const dx = x - CX, dy = y - CY, r = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    tabs(zq, th);
    // el tracto de salida (sector del septo basal que mira a la válvula aórtica) casi no cambia de calibre en el ciclo
    let tb = tbAt(zq); if (zq > 6.0 && tb > 0) { let dt = Math.abs(th - TH_AO); if (dt > Math.PI) dt = 2 * Math.PI - dt; tb *= 1 - 0.92 * sm((zq - 6.0) / 0.8) * (1 - sm((dt - 0.7) / 0.8)); }
    // calibración del septo anterior basal: en la malla de TC mide 1,2 a 1,3 cm porque incluye la inserción de la pared del VD;
    // se adelgaza hacia el lado derecho hasta el grosor de la tabla (0,9 a 1,0 cm), sin mover el endocardio del VI
    let fS = 1; if (zq > 4.2 && zq < 7.6 && TQ.W > 0.2) { let ds = Math.abs(th - TH_SP); if (ds > Math.PI) ds = 2 * Math.PI - ds;
      fS = 1 - 0.26 * (1 - sm((ds - 0.45) / 0.6)) * sm((zq - 4.2) / 1.0) * (1 - sm((zq - 6.8) / 0.8)) * sm((TQ.W - 0.2) / 0.5); }
    const A = TQ.A, B = TQ.B; let rq = r, a = A, b = B;
    if (B > 0 && (tb > 0 || fS < 1 || TQ.W > 0)) {
      const ws = sm((-Math.cos(th) - 0.1) / 0.7), kc = 1 - tb * (1 - g.k), tk = 1 + tb * (g.tkP + (g.tkS - g.tkP) * ws - 1);
      a = A * kc; b = a + (B - A) * tk * fS;
      if (r < a) rq = r / kc;
      else if (r < b) rq = A + (r - a) / (tk * fS);
      else { const W = TQ.W, T = TQ.T, kW = SWRV * (1 - tb * (1 - g.kRV)), e = a + (B - A) * tk + W * kW;
        if (r < e) rq = B + (r - b) * W / (e - b);
        else { const tkR = 1 + tb * (g.tkR - 1), f = e + T * tkR;
          if (r < f) rq = B + W + (r - e) / tkR;
          // fuera del corazón: una capa de 3 mm acompaña al epicardio (pericardio); más lejos el desplazamiento se apaga
          else { const o = r - f, D = B + W + T - f; rq = o < 0.3 ? r + D : r + D * Math.exp(-(o - 0.3) / 2.5); } } }
    }
    let s = r > 1e-6 ? rq / r : 1, xq = CX + dx * s, yq = CY + dy * s;
    // (C) aurículas: cambian de tamaño en sentido transversal alrededor de su eje; la raíz aórtica no participa
    if (zq > zb && (g.iL !== 0 || g.iR !== 0)) {
      const rz = sm((zq - zb - 0.3) / 2.4);
      // distancia al eje de la aorta ascendente
      const ax0 = AVc, ux = xq - ax0[0], uy = yq - ax0[1], uz = zq - ax0[2]; let t = ux * uA[0] + uy * uA[1] + uz * uA[2]; t = t < -0.5 ? -0.5 : t > 8 ? 8 : t;
      const dAo = Math.hypot(ux - uA[0] * t, uy - uA[1] * t, uz - uA[2] * t), mA = rz * sm((dAo - 1.75) / 0.9);
      if (mA > 0) {
        const lx = xq - CLAs[0], ly = yq - CLAs[1], rx = xq - CRAs[0], ry = yq - CRAs[1];
        const sd = (xq - CRA[0]) * nLR[0] + (yq - CRA[1]) * nLR[1] - sIAS, wL = sm(0.5 + sd / 1.6), wR = 1 - wL;
        const fL = wL * (1 - sm((Math.hypot(lx, ly) - 4.6) / 2.5)) * g.iL * mA, fR = wR * (1 - sm((Math.hypot(rx, ry) - 4.8) / 2.5)) * g.iR * mA;
        const ap = lx * UAP[0] + ly * UAP[1], fLm = fL * g.iLm / (g.iL || 1e-9);
        xq += fL * ap * UAP[0] + fLm * (lx - ap * UAP[0]) + fR * rx; yq += fL * ap * UAP[1] + fLm * (ly - ap * UAP[1]) + fR * ry;
      }
    }
    Q.x = xq; Q.y = yq; Q.z = zq; Q.r = r; Q.th = th; Q.a = a; Q.b = b; Q.zb = zb;
  }
  // mapa directo (de fin de diástole al instante actual) por punto fijo
  function fwd(g, q) {
    let x = q[0], y = q[1], z = q[2];
    for (let i = 0; i < 16; i++) { PB(g, x, y, z); x += q[0] - Q.x; y += q[1] - Q.y; z += q[2] - Q.z; }
    return [x, y, z];
  }

  // ---------- estructuras modeladas sobre los puntos de referencia reales ----------
  const pmD = w => 0.12 + 0.2 * (w + 1);   // profundidad del eje del papilar bajo el endocardio, de la base (w = -1) a la cabeza (w = 1)
  let segT = 0, SUBV = false, HIDE = {};
  function dSeg(p, a, b) {
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], l2 = ex * ex + ey * ey + ez * ez || 1e-9;
    let t = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey + (p[2] - a[2]) * ez) / l2; segT = t; t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey, p[2] - a[2] - t * ez);
  }
  let plIdx = 0, plT = 0;
  function dTap(p, a, b, r0, r1) {
    const ab = sub(b, a), t = cl01(dot(sub(p, a), ab) / dot(ab, ab));
    return len(sub(p, add(a, mul(ab, t)))) - (r0 + (r1 - r0) * t);
  }
  function dPoly(p, pts) {
    let best = 1e9;
    for (let i = 0; i < pts.length - 1; i++) { const d = dSeg(p, pts[i], pts[i + 1]); if (d < best) { best = d; plIdx = i; plT = segT; } }
    return best;
  }
  // radio de la cava inferior a s cm de la aurícula
  function ivcRad(g, s) {
    const k = 0.9 + 0.1 * sm(s / 2.2) - 0.2 * sm((s - 3) / 5), c = 0.55 + 0.45 * Math.exp(-((s - 2) / 1.6) * ((s - 2) / 1.6));
    return Math.max(0.12, g.ivcE * k - (g.ivcE - g.ivcR) * c);
  }
  function dIvc(p, g) {
    let best = 1e9, s0 = -ST.ivcIn; const P = g.ivcP;
    for (let i = 0; i + 1 < P.length; i++) { const ab = sub(P[i + 1], P[i]), L = len(ab), t = cl01(dot(sub(p, P[i]), ab) / (L * L));
      const d = len(sub(p, add(P[i], mul(ab, t)))) - ivcRad(g, Math.max(0, s0 + t * L)); if (d < best) best = d; s0 += L; }
    return best;
  }
  const PER = 0.12;
  const ST = (() => {
    const s = {};
    // venas pulmonares: tubos que continúan cada entrada real hacia fuera de la aurícula
    s.pvs = ['rspv', 'ripv', 'lspv', 'lipv'].map(k => { const v = AN[k], n = nrm(v.n); return { a: sub(v.c, mul(n, 0.35)), b: add(v.c, mul(n, 1.7)), r: Math.min(0.62, v.r * 0.92) }; });
    // orejuela izquierda: dedo curvo desde su entrada real, hacia delante y abajo por el surco auriculoventricular
    { const n = nrm(AN.laa.n), p0 = sub(AN.laa.c, mul(n, 0.3)), p1 = add(AN.laa.c, mul(n, 0.75)), d2 = nrm(add(n, [0.35, 0.1, -0.75])), p2 = add(p1, mul(d2, 0.85)), d3 = nrm(add(d2, [0.25, -0.2, -0.45])), p3 = add(p2, mul(d3, 0.6));
      s.laaP = [p0, p1, p2, p3]; s.laaR = AN.laa.r; }
    // vena cava superior
    { const n = nrm(AN.svc.n), p1 = add(AN.svc.c, mul(n, 1.0)); s.svc = [sub(AN.svc.c, mul(n, 0.4)), p1, add(p1, mul(nrm(add(n, mul(BODY.sup, 1.5))), 3.5))]; s.svcR = Math.min(0.85, AN.svc.r * 1.15); }
    // vena cava inferior: sale de la aurícula hacia abajo y atrás y sigue hacia caudal con una leve curva posterior
    // (tramo retrohepático). Se dibuja en el plano sagital del cuerpo que pasa por su entrada.
    { const n0 = nrm(AN.ivc.n), n = nrm(sub(n0, mul(BODY.right, dot(n0, BODY.right)))), inf = BODY.inf, A = nrm(sub(BODY.post, mul(inf, dot(BODY.post, inf))));
      const c = AN.ivc.c, J = sub(c, mul(n, 0.6)), K1 = add(c, mul(n, 0.7)), K2 = add(K1, mul(nrm(add(n, mul(inf, 1.3))), 1.5));
      const along = (d, o) => add(add(K2, mul(inf, d)), mul(A, o));
      s.ivcP = [J, K1, K2, along(2.7, 0.2), along(5.4, 0.7), along(11, 2.3)]; s.ivcIn = 0.6; s.ivcA = A; s.ivcD = inf;
      // punto de la cava a s cm de su entrada
      const at = sq => { let acc = -0.6; for (let i = 0; i + 1 < s.ivcP.length; i++) { const L = len(sub(s.ivcP[i + 1], s.ivcP[i])); if (sq <= acc + L || i + 2 === s.ivcP.length) return mix(s.ivcP[i], s.ivcP[i + 1], (sq - acc) / L); acc += L; } };
      s.ivcAt = at; s.ivc0 = at(0); s.ivc1 = at(8);
      // venas hepáticas: la media desemboca justo bajo el diafragma, en el plano de la cava; las otras dos, 2 y 3 cm bajo la
      // aurícula, por delante y a la derecha (entran en el plano al rotar unos 25°)
      const m0 = at(1.6), um = nrm(add(mul(A, -0.82), mul(inf, 0.57))), m1 = add(m0, mul(um, 2.4)); s.hvm = [m0, m1, add(m1, mul(nrm(add(mul(um, 0.9), mul(inf, 0.42))), 2.8))];
      const nn = nrm(cross(inf, A)), pc = add(add(at(5.3), mul(A, -2.6)), [0, 0, 0]); s.pvh = [sub(pc, mul(nn, 2.5)), add(pc, mul(nn, 2.5))];
      const h0 = at(2.0), u = nrm(add(add(mul(BODY.post, -0.78), mul(inf, 0.40)), mul(BODY.right, 0.36))); s.hv = [h0, add(h0, mul(u, 4.5))];
      const d = inf, h1 = add(h0, mul(u, 2.3)); s.hvP = [h0, h1, add(h1, mul(nrm(add(mul(u, 0.92), mul(d, 0.38))), 2.6))];
      const w = nrm(sub(u, mul(d, dot(u, d)))), b0 = add(h0, mul(d, 1.1)), u2 = nrm(add(mul(w, 0.62), mul(d, 0.78))), b1 = add(b0, mul(u2, 2.6));
      s.hv2 = [b0, b1, add(b1, mul(nrm(add(mul(w, 0.45), mul(d, 0.9))), 2.6))]; }
    // tronco pulmonar y ramas: la tomografía trae solo el primer centímetro sobre la válvula
    { const P0 = sub(AN.pa.cap, mul(uP, 0.35)), d1 = nrm(sub(AN.pa.cap, [AN.pa.perfil[0][1], AN.pa.perfil[0][2], AN.pa.perfil[0][3]])), P1 = add(AN.pa.cap, mul(d1, 1.3));
      const d2 = nrm(add(add(mul(BODY.sup, 0.45), mul(BODY.post, 0.85)), mul(LEFT, 0.2))), B = add(P1, mul(d2, 2.0));
      s.pa = [P0, P1, B]; s.Bpa = B;
      s.lpa = [B, add(B, mul(nrm(add(add(mul(LEFT, 0.75), mul(BODY.post, 0.6)), mul(BODY.sup, 0.1))), 2.4))];
      s.rpa = [B, add(B, mul(nrm(add(add(mul(BODY.right, 0.92), mul(BODY.post, 0.3)), mul(BODY.sup, -0.1))), 3.6))]; }
    // aorta descendente: detrás de la aurícula izquierda, paralela al eje del cuerpo
    { let t = 0; while (t < 7 && sbAt(add(CLA, mul(BODY.post, t))) < 0.35) t += 0.05;
      const c = add(add(CLA, mul(BODY.post, t + 1.25)), mul(LEFT, 0.6)); s.daoC = c; s.dao0 = add(c, mul(BODY.sup, 2.5)); s.dao1 = add(c, mul(BODY.sup, -11)); }
    // seno coronario: recorre el surco auriculoventricular posterior, por fuera del anillo mitral, hasta la aurícula derecha.
    // En cada punto se busca el lugar del surco más alejado de la sangre y del miocardio.
    { const rim = AN.mv.rim, pick = deg => { let b = null, bd = 1e9; for (const p of rim) { let d = Math.abs(Math.atan2(p[1] - MVc[1], p[0] - MVc[0]) / D2R - deg); if (d > 180) d = 360 - d; if (d < bd) { bd = d; b = p; } } return b; };
      s.cs = [-5, -40, -75, -105, -130].map(deg => { const p = pick(deg), v = sub(p, MVc), o = nrm(sub(v, mul(axM, dot(v, axM)))); let best = null, bm = -9;
        for (let out = 0.3; out <= 1.5; out += 0.1) for (let up = -0.2; up <= 1.0; up += 0.1) { const c = add(add(p, mul(o, out)), mul(axM, -up)), m = Math.min(sbAt(c) - 0.1, smAt(c)) - 0.04 * out; if (m > bm) { bm = m; best = c; } }
        return best; });
      // desembocadura en la aurícula derecha, junto al borde septal e inferior del anillo tricuspídeo
      let ost = null, bd = 1e9; for (const p of AN.tv.rim) { const d = len(sub(p, s.cs[4])); if (d < bd) { bd = d; ost = p; } }
      s.cs.push(add(mix(ost, CRA, 0.3), mul(axT, -0.3))); }
    // banda moderadora: del septo (lado VD) a la pared libre, en el tercio apical
    s.mb = [polED(205, 2.3, t => t.B + 0.02), polED(203, 1.75, t => t.B + t.W + 0.05)];
    // origen de las cuerdas tricuspídeas en la pared libre del VD
    s.tvPM = polED(222, 4.4, t => t.B + 0.8 * t.W);
    return s;
  })();

  // ---------- geometría instantánea ----------
  let gCache = null;
  const hingeTab = (rim, C, u1, u2) => {
    const pts = rim.map(p => { const v = sub(p, C); return { a: Math.atan2(dot(v, u2), dot(v, u1)), p }; }).sort((m, n) => m.a - n.a), n = pts.length, T = [];
    for (let k = 0; k < 72; k++) { const a = -Math.PI + k * TWO_PI / 72; let i = 0; while (i < n && pts[i].a < a) i++;
      const p1 = pts[i % n], p0 = pts[(i + n - 1) % n]; let a0 = p0.a, a1 = p1.a; if (i === 0) a0 -= TWO_PI; if (i === n) a1 += TWO_PI;
      T.push(mix(p0.p, p1.p, a1 > a0 ? (a - a0) / (a1 - a0) : 0)); }
    return phi => { let f = (phi + Math.PI) / TWO_PI * 72; f -= Math.floor(f / 72) * 72; const i = f | 0; return mix(T[i % 72], T[(i + 1) % 72], f - i); };
  };
  function geom(S) {
    if (gCache && gCache.s === S.s && gCache.hr === S.T) return gCache;
    const P0 = PHYS.P, g = { s: S.s, hr: S.T, S };
    g.dS = S.dS; g.dL = S.dL; g.dR = S.dR * 0.84; /* el cursor del TAPSE cruza la pared libre en diagonal y lee algo más que el descenso real del anillo */ g.k = S.lvid / P0.lvidd; g.tkS = S.ivs / P0.ivsd; g.tkP = S.pw / P0.pwd;
    g.dAo = dAt(g, AVc[0], AVc[1]); g.dPv = dAt(g, PVc[0], PVc[1]);
    g.kRV = 0.67 + 0.33 * S.phiR; g.tkR = 1 + 0.35 * (1 - S.phiR);
    g.iL = 1 / (SLA * (LAr + (1 - LAr) * S.psi)) - 1; g.iLm = 1 / (SLAm * (LAr + (1 - LAr) * S.psi)) - 1; g.iR = 1 / (SRA * (RAr + (1 - RAr) * S.psiR)) - 1;
    g.R = S.lvid / 2; g.rLvot = P0.lvot / 2; g.ivs = S.ivs; g.pw = S.pw;
    // anillos auriculoventriculares: los puntos reales del borde, llevados al instante actual
    const cenOf = R => mul(R.reduce(add, [0, 0, 0]), 1 / R.length), radOf = (R, C) => R.reduce((m, p) => m + len(sub(p, C)), 0) / R.length;
    g.mvRim = AN.mv.rim.map(q => fwd(g, q)); g.tvRim = AN.tv.rim.map(q => fwd(g, q));
    g.Cm3 = cenOf(g.mvRim); g.Cm = [g.Cm3[0], g.Cm3[1]]; g.Ram = radOf(g.mvRim, g.Cm3); g.Ct = cenOf(g.tvRim); g.Rt = radOf(g.tvRim, g.Ct);
    { let zs = 0, ns = 0, zl = 0, nl = 0; for (const p of g.mvRim) { const u = p[0] - g.Cm[0]; if (u < -0.5 * g.Ram) { zs += p[2]; ns++; } else if (u > 0.5 * g.Ram) { zl += p[2]; nl++; } } g.ZbS = zs / ns; g.ZbL = zl / nl; }
    { let sxx = 0, sxz = 0; for (const p of g.tvRim) { const u = p[0] - g.Ct[0]; sxx += u * u; sxz += u * (p[2] - g.Ct[2]); } const m = sxz / sxx, C = g.Ct; g.zbR = x => C[2] + m * (x - C[0]); g.ZbR = C[2]; }
    g.Ca0 = fwd(g, AVc); g.ua = uA; g.Cpv = fwd(g, PVc); g.paD = uP; g.Bpa = ST.Bpa; g.lpa = ST.lpa; g.rpa = ST.rpa;
    g.Cla0 = CLA; g.Cra0 = CRA; g.Cla = fwd(g, CLA); g.Cra = fwd(g, CRA);
    g.pvs = ST.pvs.map(v => [fwd(g, v.a), fwd(g, v.b)]); g.cs = ST.cs.map(q => fwd(g, q)); g.svc0 = ST.svc[1]; g.svc1 = ST.svc[2]; g.dao0 = ST.dao0; g.dao1 = ST.dao1;
    // vena cava inferior: su entrada sigue al piso de la aurícula derecha; lejos del corazón queda fija
    { const c0 = ST.ivcP[0], dl = sub(fwd(g, c0), c0); let acc = 0;
      g.ivcP = ST.ivcP.map((p, i) => { if (i) acc += len(sub(p, ST.ivcP[i - 1])); return add(p, mul(dl, Math.max(0, 1 - acc / 8.6))); });
      // las venas hepáticas y los puntos de referencia de la cava acompañan a la cava a la altura donde desembocan
      const sh = sq => mul(dl, Math.max(0, 1 - (sq + ST.ivcIn) / 8.6)), mv = (q, sq) => q.map(p => add(p, sh(sq)));
      g.ivcA = ST.ivcA; g.ivcR = S.ivc / 2; g.ivcE = P0.ivcExp / 2; g.ivc0 = add(ST.ivc0, sh(0)); g.ivc1 = add(ST.ivc1, sh(8));
      g.hv = mv(ST.hv, 2.0); g.hvP = mv(ST.hvP, 2.0); g.hv2 = mv(ST.hv2, 2.0); g.hvm = mv(ST.hvm, 1.6); g.pvh = mv(ST.pvh, 5.3); }
    // músculos papilares, en coordenadas polares del VI: nacen de la pared en la unión del tercio apical con el medio y
    // suben pegados al endocardio; su posición se mide desde el endocardio del momento, para que sigan unidos a la pared
    g.pm = [{ th: 346, z: 3.65 }, { th: 231, z: 3.5 }].map(p => {
      const h = 1.3, kk = 1.3 - 0.14 * S.phi, zt = p.z + 0.9 * h; cenAt(zt); const cx = CX, cy = CY; tabs(zt, p.th * D2R);
      const rT = TQ.A * (1 - tbAt(zt) * (1 - g.k)) - pmD(0.9), zb = zbAt(cx, cy), d = dAt(g, cx, cy);
      return { th: p.th, z: p.z, h, a: 0.27 * kk, b: 0.26 * kk, tip: [cx + Math.cos(p.th * D2R) * rT, cy + Math.sin(p.th * D2R) * rT, zt * (zb - d) / zb] };
    });
    g.mb = ST.mb; g.tvPM = fwd(g, ST.tvPM);
    g.valves = valves(g, S);
    gCache = g; return g;
  }

  // ---------- rótulo de un punto 3D ----------
  // en A3C el plano roza el VD/TSVD por delante del septo anterior; en la práctica no se ve: se rotula como
  // tejido extracardíaco (HIDE.rv)
  function lab3(g, p) { const c = lab3r(g, p); if (!HIDE.rv) return c; if (c === 13 || c === 7 || c === 9) return 0;
    // el pericardio y la grasa que cubren al VD oculto tampoco se dibujan (quedaba una línea suelta junto al septo)
    if (c === 4 || c === 5) { const r = Math.hypot(p[0], p[1]) || 1; for (const s of [0.15, 0.3, 0.5, 0.8, 1.2, 1.7, 2.3]) { const q = lab3r(g, [p[0] - p[0] / r * s, p[1] - p[1] / r * s, p[2]]); if (q === 7 || q === 13) return 0; if (q === 6 || q === 12) break; } }
    return c; }
  const qv = [0, 0, 0];
  function lab3r(g, p) {
    PB(g, p[0], p[1], p[2]);
    const x = Q.x, y = Q.y, z = Q.z, sb = fld(SBf, x, y, z), id = idAt(x, y, z), pool = id & 15;
    qv[0] = x; qv[1] = y; qv[2] = z;
    if (sb < 0) {
      if (pool === 1) {
        // músculos papilares
        if (!HIDE.pm && z > 1.8 && z < 5.4) { const r = Q.r, rc = Q.a; let th = Q.th / D2R; if (th < 0) th += 360;
          for (const m of g.pm) {
            const w = (z - m.z) / m.h; if (w <= -1 || w >= 1) continue;
            let dt = th - m.th; if (dt > 180) dt -= 360; else if (dt < -180) dt += 360;
            let v = dt * D2R * r / m.b; if (v > 2 || v < -2) continue;
            // cuerpo unido a la pared por una base más ancha; cabeza más fina y libre hacia las cuerdas
            const f = Math.pow(1 - w * w, 0.3) * (1 - 0.3 * Math.max(0, w)), dC = pmD(w), rho = rc - r;
            let u; if (rho > dC) u = (rho - dC) / m.a; else if (w < 0.85) { u = 0; v /= 1 + 0.3 * (1 - rho / dC) * sm((0.85 - w) / 0.3); } else u = (dC - rho) / m.a;
            if (u * u + v * v < f * f) return 8;
          } }
        // trabéculas: relieve fino del endocardio, más marcado hacia el ápex
        if (sb > -0.3 && z < 6.5) { const q = z / L0, th = Q.th, tr = (0.035 * Math.sin(7 * th + 9 * q) * Math.sin(3 * th + 2.1) + 0.08 * (1 - sm(q / 0.4)) * Math.max(0, Math.sin(13 * th + 17 * q))) * (1 - sm((z - 5) / 1.5));
          if (Q.r > Q.a * (1 - tr)) return 6; }
        return 12;
      }
      if (pool === 2) {
        if (dSeg(qv, ST.mb[0], ST.mb[1]) < 0.13) return 9;
        // ápex del VD: en la tomografía la cavidad llega casi tan abajo como la del VI; en el eco ese fondo está ocupado por
        // trabéculas y la cavidad visible termina antes. Se rellena el fondo con músculo, con borde irregular
        if (z < 1.6 + 0.22 * Math.sin(6 * Q.th + 2)) return 7;
        if (sb > -0.14 && z < 5 && (id >> 4) === 2 && sb > -0.14 * (1 - sm((z - 0.5) / 4.2)) * Math.max(0, Math.sin(9 * Q.th + 4 * z))) return 7;
        return 13;
      }
      if (pool === 3) return 14;
      if (pool === 4) return 15;
      if (pool === 5) return 16;
      if (pool === 6) { if (!HIDE.pa) return 17; } else return 14;
    }
    const smv = fld(SMf, x, y, z);
    if (smv < 0) return (id >> 4) === 2 ? 7 : 6;
    // ---- estructuras que siguen al corazón (se evalúan en fin de diástole) ----
    // aorta ascendente más allá del tramo que trae la tomografía
    const dA = dSeg(qv, AoCap, AoEnd), inA = segT > -0.06;
    if (inA && dA < AoR) return 16;
    // tronco pulmonar y ramas
    let dP = 9;
    if (!HIDE.pa) { dP = Math.min(dTap(qv, ST.pa[0], ST.pa[1], 1.16, 1.2), dTap(qv, ST.pa[1], ST.pa[2], 1.2, 1.1), dTap(qv, ST.lpa[0], ST.lpa[1], 0.95, 0.8), dTap(qv, ST.rpa[0], ST.rpa[1], 0.95, 0.8));
      if (dP < 0) return 17; }
    // venas pulmonares, orejuela izquierda y vena cava superior
    let dV = 9;
    if (!HIDE.pv) for (const v of ST.pvs) { const d = dSeg(qv, v.a, v.b) - v.r; if (d < dV) dV = d; }
    if (dV < 0) return 18;
    let dL = 9;
    if (!HIDE.laa) { const P = ST.laaP; let sAcc = 0, sB = 0, dm = 1e9;
      for (let i = 0; i < 3; i++) { const A = P[i], B = P[i + 1], AB = sub(B, A), L2 = dot(AB, AB), L = Math.sqrt(L2), t = cl01(dot(sub(qv, A), AB) / L2), dd = len(sub(qv, add(A, mul(AB, t)))); if (dd < dm) { dm = dd; sB = sAcc + t * L; } sAcc += L; }
      // perfil: boca del ancho de la entrada real, cuerpo algo más angosto y punta roma
      dL = dm - (sB < 1.0 ? ST.laaR * (0.95 - 0.1 * sm(sB / 1.0)) : sB < 1.9 ? ST.laaR * (0.85 - 0.15 * sm((sB - 1.0) / 0.9)) : ST.laaR * (0.7 - 0.2 * sm((sB - 1.9) / 0.6)));
      if (dL < 0) return 14; }
    let dS = 9;
    if (!HIDE.svc) { dS = Math.min(dSeg(qv, ST.svc[0], ST.svc[1]), dSeg(qv, ST.svc[1], ST.svc[2])) - ST.svcR; if (dS < 0) return 19; }
    // seno coronario: entre él y la aurícula izquierda queda siempre pared auricular (salvo en el corte que lo recorre a lo largo)
    const dC = dPoly(qv, ST.cs) - 0.38;
    if (dC < 0 && (sb > 0.09 || HIDE.csl || (plIdx === ST.cs.length - 2 && plT > 0.35))) return 21;
    // ---- estructuras fijas al cuerpo (se evalúan en el instante actual) ----
    let dI = 9, dPo = 9;
    if (!HIDE.vc) { dI = dIvc(p, g);
      if (SUBV) { dI = Math.min(dI, dTap(p, g.hvP[0], g.hvP[1], 0.5, 0.36), dTap(p, g.hvP[1], g.hvP[2], 0.36, 0.2), dTap(p, g.hv2[0], g.hv2[1], 0.45, 0.33), dTap(p, g.hv2[1], g.hv2[2], 0.33, 0.18), dTap(p, g.hvm[0], g.hvm[1], 0.5, 0.36), dTap(p, g.hvm[1], g.hvm[2], 0.36, 0.2));
        dPo = dSeg(p, g.pvh[0], g.pvh[1]) - 0.4; }
      if (dI < 0 || dPo < 0) return 19; }
    const dD = dSeg(p, ST.dao0, ST.dao1) - 0.88;
    if (dD < 0) return 20;
    // ---- paredes ----
    if (pool === 7 && sb < 0.32) return 23;
    if ((pool === 3 || pool === 4) && sb < 0.2) return 10;
    if (pool === 5 && sb < 0.22) return 11;
    if (pool === 6 && sb < 0.18 && !HIDE.pa) return 11;
    if ((pool === 1 || pool === 2) && sb < 0.15) return 10;
    if ((inA && dA < AoR + 0.22) || dP < 0.2 || dD < 0.14) return 11;
    if (dV < 0.15 || dL < 0.15 || dS < 0.15 || dC < 0.12 || dI < 0.16 || dPo < 0.2) return 10;
    // pericardio sobre los ventrículos y grasa alrededor de aurículas y grandes vasos
    if (smv < PER && z < Q.zb + 0.3) return 4;
    if (sb < 0.45 && pool >= 3) return 5;
    return 0;
  }

  // ---------- válvulas: superficies regladas desde el anillo ----------
  function valveDef(C, ax, R, o, leaf, opt) {
    const t0 = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u1 = nrm(cross(ax, t0)), u2 = cross(ax, u1);
    return { C, ax, R, o, leaf, u1, u2, ...opt };
  }
  // marco de una válvula auriculoventricular: u1 es la proyección del eje x sobre el plano del anillo y los ángulos
  // crecen como θ (de lateral a anterior)
  const avFrame = ax => { const u1 = nrm(sub([1, 0, 0], mul(ax, ax[0]))); return [u1, cross(u1, ax)]; };
  const avRh = s => 1.27 + 0.23 * sm(s / 0.7);
  function valves(g, S) {
    const [m1, m2] = avFrame(axM), radM = d => add(mul(m1, Math.cos(d * D2R)), mul(m2, Math.sin(d * D2R)));
    const vA = sub(g.Ca0, g.Cm3), toAo = Math.atan2(dot(vA, m2), dot(vA, m1)) / D2R;
    // las bisagras siguen el anillo real (en silla de montar), llevado al instante actual
    const mv = { C: g.Cm3, ax: axM, R: g.Ram, o: S.omv, u1: m1, u2: m2, hp: hingeTab(g.mvRim, g.Cm3, m1, m2), cd: 0.55, kap: 0.12, shift: mul(radM(toAo + 180), 0.4), rOut: 0.32, bow: 0.22,
      cl: { t0: toAo * D2R, s1: Math.sin(70 * D2R), h: 0.92 * g.Ram, w: radM(toAo + 90), d: radM(toAo), c: 0.4 }, wall: 12,
      leaf: [{ a0: toAo - 70, a1: toAo + 70, L: 2.2, Le: 0.85, rOut: 0.04, pw: 0.3 }, { a0: toAo + 70, a1: toAo + 290, L: 1.5, Le: 0.6, rOut: -0.12 }], key: 'omv' };
    mv.clLine = []; for (let q = -6; q <= 6; q++) { const sg = q / 6, u = Math.abs(sg);
      mv.clLine.push(add(add(add(add(mv.C, mv.shift), mul(mv.cl.w, sg * mv.cl.h)), mul(mv.cl.d, mv.cl.c * u * u)), mul(mv.ax, mv.cd * (1 - 0.45 * u * u)))); }
    const [t1, t2] = avFrame(axT), vL = sub(cen3(g.Ct[2] - 1), g.Ct), toLV = Math.atan2(dot(vL, t2), dot(vL, t1)) / D2R;
    const tv = { C: g.Ct, ax: axT, R: g.Rt, o: S.otv, u1: t1, u2: t2, hp: hingeTab(g.tvRim, g.Ct, t1, t2), cd: 0.5, kap: 0.12, shift: [0, 0, 0], rOut: 0.06, bow: 0.18, wall: 13,
      leaf: [{ a0: toLV - 55, a1: toLV + 60, L: 1.5, Le: 0.6 }, { a0: toLV + 60, a1: toLV + 185, L: 2.0, Le: 0.7 }, { a0: toLV + 185, a1: toLV + 305, L: 1.45, Le: 0.6 }], key: 'otv' };
    // aórtica: velo coronario derecho hacia delante (hacia el TSVD); no coronario hacia atrás y a la derecha (junto al
    // tabique interauricular), izquierdo hacia atrás y a la izquierda; ambos posteriores descansan sobre
    // la cortina mitroaórtica. Las bisagras forman una corona: nadir en el anillo, comisuras ~1,6 cm más arriba, en la unión sinotubular.
    const av = valveDef(g.Ca0, g.ua, 1.27, S.oav, [], { cd: 0.7, crown: 1.8, drop: 0.4, coap: 0.45, kap: 0.0, shift: [0, 0, 0], rOut: -0.2, bow: 0.16, key: 'oav', rh: avRh });
    { const v = sub(g.Ca0, g.Cm3), fA = Math.atan2(dot(v, av.u2), dot(v, av.u1)) / D2R;
      av.leaf = [0, 120, 240].map(k => ({ a0: fA + k - 59, a1: fA + k + 59, L: 1.25, Le: 1.0 })); }
    const pv = valveDef(g.Cpv, g.paD, 1.2, S.opv, [30, 150, 270].map(a => ({ a0: a + 2, a1: a + 118, L: 1.0, Le: 0.7 })), { cd: 0.58, crown: 0.9, drop: 0.25, coap: 0.35, kap: 0.0, shift: [0, 0, 0], rOut: 0.05, bow: 0.08, key: 'opv' });
    const out = [];
    for (const V of [mv, tv, av, pv]) {
      V.grids = [];
      for (const lf of V.leaf) {
        const nu = 15, nv = 7, P = [];
        if (V.crown) {
          // Válvulas semilunares. Cada velo cuelga de una bisagra en corona (nadir en el anillo, comisuras arriba). Cerrado,
          // su borde libre recorre los dos planos radiales de sus comisuras hasta el centro, y la franja vecina al borde
          // (zona de coaptación) se apoya en esos planos contra los velos vecinos; el resto es el vientre, que cuelga hacia
          // el ventrículo. Así un corte transversal por la coaptación da las tres líneas en Y, uno más bajo da tres arcos
          // y un corte longitudinal da dos líneas que suben de la pared al centro y una línea central corta.
          const gap = (120 - (lf.a1 - lf.a0)) / 2, cA = [(lf.a0 - gap) * D2R, (lf.a1 + gap) * D2R], Rc = (V.rh ? V.rh(V.crown) : V.R) * 0.98;
          for (let i = 0; i < nu; i++) {
            const f = i / (nu - 1), phi = (lf.a0 + (lf.a1 - lf.a0) * f) * D2R, rad = add(mul(V.u1, Math.cos(phi)), mul(V.u2, Math.sin(phi)));
            // bisagra en U: casi plana cerca del nadir y empinada hacia las comisuras
            const cr = V.crown * Math.pow(1 - Math.sin(Math.PI * f), 1.6), h = add(add(V.C, mul(rad, V.rh ? V.rh(cr) * 0.98 : V.R)), mul(V.ax, cr));
            const u = Math.abs(1 - 2 * f), pk = f < 0.5 ? cA[0] : cA[1], rk = add(mul(V.u1, Math.cos(pk)), mul(V.u2, Math.sin(pk)));
            const e = add(add(V.C, mul(V.ax, V.crown - V.drop * (1 - u))), mul(rk, Rc * u)), c = sub(e, mul(V.ax, V.coap * Math.sqrt(1 - u)));
            const Lt = len(sub(c, h)) + len(sub(e, c)), dop = nrm(add(V.ax, mul(rad, V.rOut))), row = [];
            for (let j = 0; j < nv; j++) { const v = j / (nv - 1);
              let q = j <= 4 ? add(mix(h, c, j / 4), mul(V.ax, -V.bow * 4 * (j / 4) * (1 - j / 4) * (1 - u))) : mix(c, e, (j - 4) / 2);
              row.push(mix(q, add(h, mul(dop, Lt * v)), V.o)); }
            P.push(row);
          }
          V.grids.push({ P, nu, nv, li: V.grids.length });
          continue;
        }
        // velos auriculoventriculares abiertos: la punta queda al menos a 4 mm de la pared (si la cavidad es estrecha,
        // el velo abre menos), para que se vea como una línea dentro de la sangre y no pegada al endocardio; la apertura
        // se calcula en cada bisagra y se suaviza a lo largo del velo para que la superficie no se pliegue
        let roA = null;
        if (V.wall && V.o > 0.02) {
          const ok = c => c === V.wall || c === 8 || c === 9, r0 = lf.rOut != null ? lf.rOut : V.rOut; roA = [];
          for (let i = 0; i < nu; i++) { const f = i / (nu - 1), phi = (lf.a0 + (lf.a1 - lf.a0) * f) * D2R, rad = add(mul(V.u1, Math.cos(phi)), mul(V.u2, Math.sin(phi)));
            const h = V.hp(phi), L = lf.Le + (lf.L - lf.Le) * Math.pow(Math.sin(Math.PI * f), lf.pw || 0.7);
            let ro = r0; for (let n = 0; n < 9; n++) { const dop = nrm(add(V.ax, mul(rad, ro)));
              if (ok(lab3r(g, add(add(h, mul(dop, L)), mul(rad, 0.4)))) && ok(lab3r(g, add(add(h, mul(dop, L * 0.55)), mul(rad, 0.3))))) break; ro -= 0.09; }
            roA.push(ro); }
          roA = roA.map((_, i) => { let m = 0, n = 0; for (let k = Math.max(0, i - 3); k <= Math.min(nu - 1, i + 3); k++) { m += roA[k]; n++; } return m / n; });
        }
        for (let i = 0; i < nu; i++) {
          const f = i / (nu - 1), phi = (lf.a0 + (lf.a1 - lf.a0) * f) * D2R;
          const rad = add(mul(V.u1, Math.cos(phi)), mul(V.u2, Math.sin(phi)));
          const h = V.hp(phi);
          let K = add(add(add(V.C, mul(V.ax, V.cd)), mul(rad, V.R * V.kap)), V.shift);
          // mitral: los velos no cierran en un punto sino a lo largo de una línea curva de comisura a comisura, cóncava
          // hacia el velo anterior; cada bisagra cierra frente a su proyección sobre esa línea, y hacia las comisuras
          // la tienda es más baja. En eje corto la válvula cerrada se ve entonces como una línea y no como un anillo.
          if (V.cl) { const sn = Math.sin(phi - V.cl.t0), u = cl01(Math.abs(sn) / V.cl.s1), t = Math.sign(sn) * u * V.cl.h;
            K = add(add(add(add(V.C, V.shift), mul(V.cl.w, t)), mul(V.cl.d, V.cl.c * u * u)), mul(V.ax, V.cd * (1 - 0.45 * u * u))); }
          const L = lf.Le + (lf.L - lf.Le) * Math.pow(Math.sin(Math.PI * f), lf.pw || 0.7);
          const dc = nrm(sub(K, h)), dop = nrm(add(V.ax, mul(rad, roA ? roA[i] : lf.rOut != null ? lf.rOut : V.rOut)));
          const d = nrm(mix(dc, dop, V.o));
          const bowD = mul(V.ax, -V.bow * (1 - V.o));
          const row = [];
          // velos auriculoventriculares cerrados: lo que sobra de velo más allá del punto de cierre baja hacia el ápex,
          // apoyado contra el velo opuesto (zona de coaptación), en vez de cruzarse con él
          const sK = len(sub(K, h)) * 0.97 + (L - len(sub(K, h)) * 0.97) * V.o, d2 = nrm(mix(V.ax, d, V.o));
          for (let j = 0; j < nv; j++) { const v = j / (nv - 1), sv = L * v;
            const q = sv <= sK ? add(h, mul(d, sv)) : add(add(h, mul(d, sK)), mul(d2, sv - sK));
            // abierto, el velo no es una varilla: el vientre se comba hacia su pared y la punta vuelve hacia el centro
            row.push(add(add(q, mul(bowD, 4 * v * (1 - v))), mul(rad, 0.16 * V.o * 4 * v * (1 - v)))); }
          P.push(row);
        }
        V.grids.push({ P, nu, nv, li: V.grids.length });
      }
      out.push(V);
    }
    // cuerdas tendinosas: de la punta de los papilares a los bordes libres mitrales; de la pared del VD a la tricúspide
    const ch = [];
    for (const gr of mv.grids) for (const i of [2, 5, 9, 12]) {
      const tip = gr.P[i][gr.nv - 1];
      const pm = len(sub(tip, g.pm[0].tip)) < len(sub(tip, g.pm[1].tip)) ? g.pm[0] : g.pm[1];
      ch.push([mix(pm.tip, tip, 0.6), tip, 'omv']); // solo el tramo vecino al velo: enteras, las cuerdas que caen en el plano forman una banda
    }
    // de las cuerdas tricuspídeas se ve solo el tramo vecino al velo: enteras, en la vista de entrada del VD forman una barra
    for (const gr of tv.grids) for (const i of [3, 7, 11]) { const tip = gr.P[i][gr.nv - 1]; ch.push([mix(g.tvPM, tip, 0.6), tip, 'otv']); }
    out.chords = ch;
    return out;
  }

  // ---------- marching squares con encadenado ----------
  // F: valores en una rejilla nx × ny (dentro si < 0). pad: cierra los contornos en el borde.
  // Devuelve polilíneas en coordenadas de índice fraccionario [i, j].
  function iso(F, nx, ny, pad, i0 = 0, j0 = 0, i1 = nx - 1, j1 = ny - 1) {
    const val = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? 1 : F[j * nx + i];
    const ex = new Map();
    const pts = new Map();
    const W = nx + 3;
    const key = (i, j, k) => ((j + 1) * W + (i + 1)) * 2 + k; // k 0: arista horizontal (i,j)-(i+1,j); 1: vertical (i,j)-(i,j+1)
    const pt = (i, j, k) => {
      const id = key(i, j, k); if (pts.has(id)) return id;
      const a = val(i, j), b = k ? val(i, j + 1) : val(i + 1, j), t = a === b ? 0.5 : a / (a - b);
      const ci = Math.max(0, Math.min(nx - 1, i)), cj = Math.max(0, Math.min(ny - 1, j));
      const ni = Math.max(0, Math.min(nx - 1, k ? i : i + 1)), nj = Math.max(0, Math.min(ny - 1, k ? j + 1 : j));
      pts.set(id, [ci + (ni - ci) * t, cj + (nj - cj) * t]); return id;
    };
    const link = (a, b) => { (ex.get(a) || ex.set(a, []).get(a)).push(b); (ex.get(b) || ex.set(b, []).get(b)).push(a); };
    const lo = pad ? -1 : 0;
    for (let j = Math.max(lo, j0 - 1); j < Math.min(pad ? ny : ny - 1, j1 + 1); j++) {
      for (let i = Math.max(lo, i0 - 1); i < Math.min(pad ? nx : nx - 1, i1 + 1); i++) {
        const a = val(i, j) < 0, b = val(i + 1, j) < 0, c = val(i + 1, j + 1) < 0, d = val(i, j + 1) < 0;
        const cfg = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
        if (cfg === 0 || cfg === 15) continue;
        const T = () => pt(i, j, 0), R = () => pt(i + 1, j, 1), B = () => pt(i, j + 1, 0), Lf = () => pt(i, j, 1);
        switch (cfg) {
          case 1: case 14: link(Lf(), T()); break;
          case 2: case 13: link(T(), R()); break;
          case 3: case 12: link(Lf(), R()); break;
          case 4: case 11: link(R(), B()); break;
          case 6: case 9: link(T(), B()); break;
          case 7: case 8: link(Lf(), B()); break;
          case 5: case 10: {
            const ctr = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 < 0;
            if ((cfg === 5) === ctr) { link(Lf(), B()); link(T(), R()); } else { link(Lf(), T()); link(R(), B()); }
            break;
          }
        }
      }
    }
    const used = new Set(), lines = [];
    const walk = s => {
      const line = [pts.get(s)]; used.add(s); let prev = -1, cur = s;
      for (;;) {
        const nb = ex.get(cur).filter(n => n !== prev && !used.has(n));
        if (!nb.length) break;
        prev = cur; cur = nb[0]; used.add(cur); line.push(pts.get(cur));
      }
      const closed = ex.get(cur).includes(s) && line.length > 2;
      return { line, closed };
    };
    for (const [id, nb] of ex) if (nb.length === 1 && !used.has(id)) lines.push(walk(id));
    for (const [id] of ex) if (!used.has(id)) lines.push(walk(id));
    return lines;
  }

  // ---------- planos del transductor ----------
  const REF = (() => { const S = { s: -1, T: -1, dS: 0, dL: 0, dR: 0, lvid: 4.8, phi: 1, ivs: 0.9, pw: 0.9, phiR: 1, psi: 0.5, psiR: 0.5, la: 3.0, ivc: 1.8, omv: 0, otv: 0, oav: 0, opv: 0 }; const g = geom(S); gCache = null; return g; })();
  const PLANES = [
    { id: 'a4c', s: 'A4C', n: 'Apical 4 cámaras' }, { id: 'a4crv', s: 'A4C VD', n: 'Apical 4 cámaras enfocada en el VD' },
    { id: 'a4ccs', s: 'A4C seno', n: 'Apical 4 cámaras, angulación posterior (seno coronario)' }, { id: 'a5c', s: 'A5C', n: 'Apical 5 cámaras' },
    { id: 'a2c', s: 'A2C', n: 'Apical 2 cámaras' }, { id: 'a3c', s: 'A3C', n: 'Apical 3 cámaras (eje largo)' },
    { id: 'plax', s: 'PLAX', n: 'Paraesternal eje largo' }, { id: 'psaxav', s: 'PSAX Ao', n: 'Eje corto, nivel aórtico' },
    { id: 'rvin', s: 'Entrada VD', n: 'Paraesternal, tracto de entrada del VD (foco en tricúspide)' }, { id: 'psaxpa', s: 'PSAX AP', n: 'Eje corto de grandes vasos, foco en pulmonar' },
    { id: 'psaxmv', s: 'PSAX VM', n: 'Eje corto, nivel mitral' }, { id: 'psaxpm', s: 'PSAX MP', n: 'Eje corto, nivel papilares' },
    { id: 'psaxap', s: 'PSAX ápex', n: 'Eje corto, nivel apical' }, { id: 'sc4c', s: 'SC 4C', n: 'Subcostal 4 cámaras' },
    { id: 'ivc', s: 'VCI', n: 'Subcostal vena cava inferior' }, { id: 'schv', s: 'V. hepáticas', n: 'Subcostal venas hepáticas' }
  ];
  function basePose(id) {
    const g = REF, apex = [APEX[0], APEX[1], -0.8];
    const through = (o, e0, P) => { const a = nrm(sub(P, o)); const e = nrm(sub(e0, mul(a, dot(e0, a)))); return { o, a, e }; };
    const atria = mix(g.Cla0, g.Cra0, 0.5);
    const oAp = add(apex, [0, 0, -1.9]);
    // direcciones de referencia del corazón real: del anillo tricuspídeo al mitral (plano de 4 cámaras), del mitral al
    // aórtico (plano de eje largo) y de la pared anterior del tórax hacia atrás, perpendicular al eje largo
    const e4 = nrm(sub(MVc, TVc)), eL = nrm(sub(AVc, MVc)), aP = Math.atan2(BODY.post[1], BODY.post[0]) / D2R, aL = Math.atan2(eL[1], eL[0]) / D2R;
    let p;
    switch (id) {
      // el plano se inclina apenas hacia la vena pulmonar inferior izquierda de la tomografía, para que desemboque en la AI dentro del corte
      case 'a4c': p = through(oAp, e4, mix(mix(mix(TVc, MVc, 0.5), atria, 0.6), mix(g.pvs[3][0], g.pvs[3][1], 0.4), 0.4)); p.depth = 17; break;
      // A4C enfocada en el VD (Mukherjee 2025): ápex del VI en el vértice del sector, eje del haz llevado hacia el VD y
      // plano rotado hasta el mayor diámetro basal del VD sin acortar su eje largo (12° desde el plano de ambos anillos, conservando la aurícula izquierda)
      case 'a4crv': { p = through(oAp, e4, add(mix(TVc, MVc, 0.42), [0, 0, -2.0])); p.e = rotAx(p.e, p.a, -12 * D2R); p.depth = 16; p.hide = { pv: 1 }; break; }
      // A4C con angulación posterior (Mitchell 2019): el plano baja hacia la cara inferior hasta el surco
      // auriculoventricular; desaparece la mitral y aparece el seno coronario a lo largo, hasta la AD
      case 'a4ccs': { const b = basePose('a4c'), t = mix(mix(g.cs[1], g.cs[4], 0.5), mix(g.cs[2], g.cs[3], 0.5), 0.78);
        const o = add(b.o, [-0.9, 0.8, 0]), e0 = sub(g.cs[1], g.cs[4]), smp = []; let tt = t;
        for (let i = 1; i + 1 < g.cs.length; i++) for (let k = 0; k < 6; k++) smp.push(mix(g.cs[i], g.cs[i + 1], k / 6));
        // el plano queda tangente al arco del seno, 1 mm por dentro de su punto más posterior, para cortarlo a lo largo
        for (let it = 0; it < 4; it++) { p = through(o, e0, tt); const n = nrm(cross(p.e, p.a)), sg = dot(sub(g.cs[2], MVc), n) > 0 ? 1 : -1; let mx = -9;
          for (const q of smp) mx = Math.max(mx, sg * dot(sub(q, o), n)); tt = add(tt, mul(n, sg * (mx - 0.1))); }
        p = through(o, e0, tt); p.depth = 17; p.hide = { pv: 1, pm: 1, csl: 1 }; break; }
      case 'a5c': {
        // 5 cámaras: desde el 4C se rota ~12° y se inclina el haz hacia anterior hasta que el plano pasa por el centro de la
        // válvula aórtica, a la altura de la coaptación: el canal se ve con todo su diámetro, con los dos velos y la
        // aorta ascendente en el centro, y quedan a los lados la AI (bajo el velo anterior mitral) y la AD
        const b = basePose('a4c'), e0 = rotAx(b.e, b.a, -14 * D2R), Pt = add(mix(g.Ca0, MVc, 0.2), mul(g.ua, 0.6));
        const t4 = add(atria, [0, 0, -2.5]);
        p = through(oAp, e0, add(Pt, mul(e0, dot(sub(t4, Pt), e0))));
        p.depth = 16; p.hide = { vc: 1, pa: 1, svc: 1 }; break; }
      case 'a2c': p = through(oAp, dirXY(aL - 52), mix(MVc, g.Cla0, 0.6)); p.depth = 17; p.hide = { pa: 1 }; break;
      case 'a3c': p = through(oAp, eL, add(mix(MVc, AVc, 0.5), [0, 0, 1])); p.depth = 17; p.hide = { pv: 1, rv: 1, svc: 1 }; break;
      case 'plax': {
        // el haz entra por el borde esternal; la imagen se gira ~10° (base más profunda) para que la raíz aórtica quede
        // casi horizontal, en línea con el septo, como en el PLAX estándar. El plano contiene el eje largo y los centros
        // de las válvulas mitral y aórtica
        const a0 = dirXY(aL + 180), e0 = [0, 0, 1], t = -22 * D2R, a = nrm(sub(mul(a0, Math.cos(t)), mul(e0, Math.sin(t)))), e = nrm(add(mul(e0, Math.cos(t)), mul(a0, Math.sin(t))));
        const m = mix(MVc, AVc, 0.5), c = [m[0], m[1], 8.0]; p = { o: sub(c, mul(a, 7.8)), a, e, hide: { pv: 1, svc: 1 } }; p.depth = 16; break; }
      case 'psaxmv': case 'psaxpm': case 'psaxap': {
        // eje corto mitral: el plano queda bajo el anillo mitral en todo el ciclo (la base baja ~1,4 cm en sístole) y se
        // inclina hacia el lado derecho, donde el anillo tricuspídeo es más apical y baja más: así se ven los velos
        // mitrales abiertos en diástole y cerrados en sístole, sin entrar en las aurículas
        const mv = id === 'psaxmv', z = mv ? 6.3 : id === 'psaxpm' ? 3.7 : 1.7, a = mv ? nrm(add(dirXY(aP), [0, 0, 0.08])) : dirXY(aP), c = cen3(z);
        const e0 = mv ? add(dirXY(aP + 90), [0, 0, 0.2]) : dirXY(aP + 90), e = nrm(sub(e0, mul(a, dot(e0, a))));
        p = { o: sub(sub(c, mul(a, id === 'psaxap' ? 6.8 : 8.0)), mul(e, 2.0)), a, e }; p.depth = 14; if (mv) p.hide = { tv: 1 }; break;
      }
      case 'psaxav': {
        const n = g.ua, c = add(g.Ca0, mul(n, 0.8)); // a la altura de la coaptación: signo de Mercedes con tres líneas
        let a = nrm(sub(BODY.post, mul(n, dot(BODY.post, n))));
        const e = nrm(cross(n, a)); const e2 = dot(e, dirXY(aP + 90)) > 0 ? e : mul(e, -1);
        // el plano se rota sobre el haz para que entren a la vez la tricúspide, el TSVD, la válvula pulmonar y el tronco
        const pv = sub(c, mul(a, 6.3)), e3 = rotAx(e2, a, 26 * D2R), a3 = a;
        p = { o: sub(pv, mul(a3, 0.3)), a: a3, e: e3 }; p.depth = 13; p.hide = { vc: 1, pv: 1, laa: 1 }; break;
      }
      // paraesternal del tracto de entrada del VD (foco en tricúspide): transductor un espacio intercostal más abajo que
      // el eje corto medio, con el haz dirigido hacia la tricúspide en un plano que contiene el eje de entrada del VD
      case 'rvin': { const b = basePose('psaxpm');
        p = through(add(b.o, [-1.8, 0, -1.2]), [0, 0, 1], add(g.Ct, [-0.2, 0, -1.2]));
        const pv = add(p.o, mul(p.a, 0.3)), e = rotAx(p.e, p.a, 8 * D2R), a = rotAx(p.a, e, 3.5 * D2R);
        p = { o: sub(pv, mul(a, 0.3)), a, e }; p.depth = 13; p.hide = { vc: 1, pv: 1, laa: 1 }; break; }
      // eje corto de grandes vasos con foco en la pulmonar: desde el plano aórtico, 5° de inclinación y el haz angulado 20°
      // hacia la pulmonar; quedan al centro el tracto de salida del VD, la válvula y el tronco hasta la bifurcación
      case 'psaxpa': { const b = basePose('psaxav'), pv = add(b.o, mul(b.a, 0.3)), t = -20 * D2R;
        let a = rotAx(b.a, b.e, -5 * D2R), e = b.e; const n = nrm(cross(e, a)); a = rotAx(a, n, t); e = rotAx(e, n, t);
        p = { o: sub(pv, mul(a, 0.3)), a, e }; p.depth = 13; p.hide = { vc: 1, pv: 1, laa: 1 }; break; }
      case 'sc4c': {
        // subcostal: el transductor queda bajo el apéndice xifoides y el haz sube hacia la izquierda y atrás, por el
        // mismo plano de las 4 cámaras
        const b4 = basePose('a4c'), n4 = nrm(cross(b4.e, b4.a));
        let a = nrm(add(add(mul(BODY.sup, 0.44), mul(BODY.post, 0.63)), mul(LEFT, 0.35))); a = nrm(sub(a, mul(n4, dot(a, n4))));
        let e = nrm(cross(n4, a)); if (e[2] > 0) e = mul(e, -1);
        const c = mix(mix(MVc, TVc, 0.5), [APEX[0] - 1.6, APEX[1], 3.2], 0.55);
        /* el plano roza la cabeza de un papilar, que quedaba como una mancha suelta en la cavidad: no se dibuja en este corte */
        p = { o: sub(c, mul(a, 10.8)), a, e, sub: true, hide: { pv: 1, pm: 1 } }; p.depth = 17; break;
      }
      case 'ivc': {
        const d = nrm(sub(g.ivc1, g.ivc0)), c = add(g.ivc0, mul(d, 1.5));
        let a = nrm(add(mul(BODY.sup, 0.29), mul(BODY.post, 0.957))); a = nrm(sub(a, mul(d, dot(a, d))));
        const e = mul(d, -1);
        p = { o: sub(c, mul(a, 8.5)), a, e, sub: true, hide: { pv: 1, svc: 1 } }; p.depth = 16; break;   // la cava superior queda en línea con la inferior y se omite: la AD es la cámara donde termina la cava
      }
      // subcostal de venas hepáticas: el plano de la cava rotado sobre su eje hasta contener la vena hepática,
      // con el transductor algo más caudal para que el haz quede casi paralelo a la vena (Doppler pulsado)
      case 'schv': { const d = nrm(sub(g.ivc1, g.ivc0)), u = nrm(sub(g.hv[1], g.hv[0])), a = nrm(mul(sub(u, mul(d, dot(u, d))), -1)), c = add(g.ivc0, mul(d, 2.6));
        p = { o: sub(c, mul(a, 8.5)), a, e: mul(d, -1), sub: true, hide: { pv: 1, svc: 1 } }; p.depth = 15; break; }
    }
    p.id = id;
    return p;
  }
  // ajustes del transductor: angulación en el plano, deslizamiento, inclinación (elevación) y rotación (grados)
  function pose(id, adj = {}) {
    const b = basePose(id);
    let { o, a, e } = b;
    const pivot = add(o, mul(a, 0.3));
    if (adj.rot) { const t = adj.rot * D2R; e = rotAx(e, a, t); }
    if (adj.tilt) { const t = adj.tilt * D2R; a = rotAx(a, e, t); }
    if (adj.ang) { const n = nrm(cross(e, a)), t = -adj.ang * D2R; a = rotAx(a, n, t); e = rotAx(e, n, t); }
    o = pivot; o = sub(o, mul(a, 0.3));
    if (adj.slide) o = add(o, mul(e, adj.slide));
    const n = nrm(cross(e, a));
    return { id, o, a, e, n, depth: b.depth, sub: !!b.sub, hide: adj.hide ? Object.assign({}, b.hide, adj.hide) : b.hide || {}, chestT: b.sub ? 0.9 : 1.45 };
  }

  // ---------- corte del modelo ----------
  const H = 0.11;
  const AN0 = { o: [0, 0], a: 0 };
  // diafragma de las vistas subcostales de cava y venas hepáticas: un solo arco, convexo hacia el corazón, como se ve
  // en un eco real. El hígado queda dentro del arco (campo cercano y lado caudal) y la cava lo cruza al entrar a la
  // aurícula derecha. Antes eran dos rectas con una esquina, que en la imagen se veían como un borde artificial.
  function bgAt(P, X, Y) {
    if (!P.sub) return 0;
    if (P.id === 'ivc' || P.id === 'schv') {
      const u = (X + 9) / 11.2, v = (Y - 3.5) / 10.2, d = (Math.sqrt(u * u + v * v) - 1) * 10.7;
      return d < -0.11 ? 2 : d < 0.11 ? 3 : 0;
    }
    const yd = 6.4 + 0.035 * X * X;
    if (Y < yd - 0.12) return 2;
    if (Y < yd + 0.1) return 3;
    return 0;
  }
  const to2 = (P, p) => { const d = sub(p, P.o); return [dot(d, P.e), dot(d, P.a)]; };
  const to3 = (P, X, Y) => [P.o[0] + P.e[0] * X + P.a[0] * Y, P.o[1] + P.e[1] * X + P.a[1] * Y, P.o[2] + P.e[2] * X + P.a[2] * Y];

  function labelGrid(V) {
    if (V._grid) return V._grid;
    const P = V._pose, g = V._g, D = V.depth;
    const Xm = D * Math.sin(42 * D2R) + 0.4, nx = Math.ceil(2 * Xm / H) + 1, ny = Math.ceil((D + 0.3) / H) + 1;
    const L = new Uint8Array(nx * ny);
    const p = [0, 0, 0]; SUBV = P.sub; HIDE = P.hide;
    for (let j = 0; j < ny; j++) {
      const Y = j * H;
      if (Y < P.chestT) continue;
      for (let i = 0; i < nx; i++) {
        const X = -Xm + i * H;
        if (Math.abs(X) > Y * 0.92 + 0.6) continue;
        p[0] = P.o[0] + P.e[0] * X + P.a[0] * Y; p[1] = P.o[1] + P.e[1] * X + P.a[1] * Y; p[2] = P.o[2] + P.e[2] * X + P.a[2] * Y;
        L[j * nx + i] = lab3(g, p) || bgAt(P, X, Y);
      }
    }
    V._grid = { L, nx, ny, Xm, h: H };
    return V._grid;
  }
  // textura anclada al tejido: el patrón de dispersores se deforma con el miocardio (acortamiento hacia el ápex,
  // engrosamiento radial; aurículas y raíz siguen al plano valvular), así el speckle se mueve con la pared como
  // en un eco real (base del seguimiento de speckle). La sangre cambia de patrón en cada cuadro.
  function anFor(V, c) {
    const P = V._pose, g = V._g; if (!P || !g) return AN0;
    if (c >= 12 && c <= 21) return { o: [Math.random() * 8, Math.random() * 8], a: 0 };
    let sx = 1, sz = 1, tz = 0;
    const sRL = (g.R + 0.5 * g.ivs) / (REF.R + 0.5 * REF.ivs), zl = (g.ZbS + g.ZbL) / (REF.ZbS + REF.ZbL);
    if (c === 6 || c === 8 || c === 4 || c === 5) { sx = sRL; sz = zl; }
    else if (c === 7 || c === 9) { sx = 1 - 0.5 * (1 - sRL); sz = g.ZbR / REF.ZbR; }
    else if (c === 10 || c === 23) tz = 0.5 * ((g.ZbS + g.ZbL) / 2 - (REF.ZbS + REF.ZbL) / 2) + 0.5 * (g.ZbR - REF.ZbR);
    else if (c === 11) tz = (g.ZbS - REF.ZbS);
    else return AN0;
    const D = v => [v[0] * sx, v[1] * sx, v[2] * sz], De = D(P.e), Da = D(P.a), Do = D(P.o); Do[2] += tz;
    const d0 = sub(Do, P.o);
    return { o: [0, 0], a: 0, m: [dot(De, P.e), dot(Da, P.e), dot(De, P.a), dot(Da, P.a), dot(d0, P.e), dot(d0, P.a)] };
  }
  function sliceShapes(V) {
    const G = labelGrid(V), { L, nx, ny, Xm } = G;
    const box = {}, cnt = {};
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = L[j * nx + i]; if (!c) continue;
      const b = box[c] || (box[c] = [i, j, i, j]); if (i < b[0]) b[0] = i; if (i > b[2]) b[2] = i; if (j < b[1]) b[1] = j; if (j > b[3]) b[3] = j;
      cnt[c] = (cnt[c] || 0) + 1;
    }
    const shapes = [], segLoops = {};
    const F = new Float32Array(nx * ny);
    for (const c of ORDER) {
      if (!box[c]) continue;
      const b = box[c];
      for (let j = Math.max(0, b[1] - 1); j <= Math.min(ny - 1, b[3] + 1); j++) for (let i = Math.max(0, b[0] - 1); i <= Math.min(nx - 1, b[2] + 1); i++) F[j * nx + i] = L[j * nx + i] === c ? -1 : 1;
      const lines = iso(F, nx, ny, true, b[0], b[1], b[2], b[3]);
      const rings = [];
      for (const ln of lines) {
        if (ln.line.length < 4) continue;
        let r = ln.line.map(q => [-Xm + q[0] * H, q[1] * H]);
        r = VIEWS.util.chaikin(r, 2, true);
        rings.push(r);
      }
      if (!rings.length) continue;
      shapes.push({ k: 'p', pts: rings[0], rings, m: LB[c].m, seg: LB[c].s, an: anFor(V, c), eo: true });
    }
    return shapes;
  }
  // intersección de las válvulas y cuerdas con el plano (banda de ±0,1 cm = espesor del haz)
  const SLAB = 0.3;
  function valveShapes(P, g) {
    const sh = [], yDone = new Set();
    // Corte transversal de una válvula semilunar cerrada. El haz tiene varios milímetros de espesor y la raíz sube y baja
    // con el ciclo, así que el corte exacto alterna entre la Y, tres arcos y nada. Mientras el plano cruce la raíz a la
    // altura de los velos se dibujan las tres líneas de coaptación, del centro a las comisuras (signo de Mercedes);
    // al abrir la válvula las líneas se retiran hacia las comisuras y aparece el corte real de los velos.
    for (const V of g.valves) { if (!V.crown || V.o > 0.45) continue; const an = dot(P.n, V.ax); if (Math.abs(an) < 0.7) continue;
      const k0 = dot(sub(P.o, V.C), P.n) / an; if (k0 < 0.15 || k0 > V.crown + 0.7) continue;
      if (V.o < 0.2) yDone.add(V);
      V.leaf.forEach((lf, li) => { const pk = (lf.a0 - (120 - (lf.a1 - lf.a0)) / 2) * D2R, rk = add(mul(V.u1, Math.cos(pk)), mul(V.u2, Math.sin(pk))), pts = [];
        for (let q = 0; q <= 6; q++) { const f = Math.min(1, V.o / 0.45) + (1 - Math.min(1, V.o / 0.45)) * q / 6;
          let t = k0, r = 0; for (let n = 0; n < 3; n++) { r = f * 0.97 * (V.rh ? V.rh(Math.min(V.crown, Math.max(0, t))) : V.R); t = dot(sub(P.o, add(V.C, mul(rk, r))), P.n) / an; }
          pts.push(to2(P, add(add(V.C, mul(rk, r)), mul(V.ax, t)))); }
        sh.push({ k: 'l', pts, w: 0.055, m: 'valve', seg: 'vv', an: AN0, vk: V.key, lf: li }); }); }
    // Mitral cerrada en eje corto: los velos se apoyan uno contra otro en una franja de varios milímetros bajo la línea de
    // cierre. Mientras el plano pase por esa franja se dibuja la línea de coaptación de comisura a comisura.
    for (const V of g.valves) { if (!V.clLine || V.o > 0.3) continue; const an = dot(P.n, V.ax); if (Math.abs(an) < 0.7) continue;
      const t0 = dot(sub(P.o, V.clLine[6]), P.n) / an; if (t0 < -0.3 || t0 > 1.8) continue; // hasta 1,8 cm bajo el cierre: zona de coaptación y cuerdas
      if (V.o < 0.12) yDone.add(V);
      sh.push({ k: 'l', pts: V.clLine.map(K => to2(P, add(K, mul(V.ax, dot(sub(P.o, K), P.n) / an)))), w: 0.12, m: 'valve', seg: 'vv', an: AN0, vk: V.key, lf: 0 }); }
    for (const V of g.valves) for (const gr of V.grids) {
      if (P.hide && P.hide.tv && V.key === 'otv') continue; // el plano inclinado del eje corto mitral corta la cúpula tricuspídea cerrada como un anillo
      if (yDone.has(V)) continue;
      const { P: Pg, nu, nv } = gr, F = new Float32Array(nu * nv), Fb = new Float32Array(nu * nv), bw = V.rh || V.key === 'opv' ? 0.03 : 0.1;
      let mn = 1e9;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const d = dot(sub(Pg[i][j], P.o), P.n); F[j * nu + i] = d; Fb[j * nu + i] = Math.abs(d) - bw; mn = Math.min(mn, Math.abs(d)); }
      // el corte tiene espesor (unos 6 mm en elevación): un velo que queda a menos de 3 mm del plano también se ve,
      // por su borde más cercano; sin esto las válvulas desaparecen del eje corto cuando la base se desplaza
      let lo = 1e9, hi = -1e9; for (let q = 0; q < F.length; q++) { if (F[q] < lo) lo = F[q]; if (F[q] > hi) hi = F[q]; }
      if (lo > SLAB || hi < -SLAB) continue;
      if (lo > 0 || hi < 0) { const c = lo > 0 ? lo + 0.04 : hi - 0.04; for (let q = 0; q < F.length; q++) { F[q] -= c; Fb[q] = Math.abs(F[q]) - bw; } }
      const map = q => { const i = Math.min(nu - 1.001, Math.max(0, q[0])), j = Math.min(nv - 1.001, Math.max(0, q[1])), i0 = Math.floor(i), j0 = Math.floor(j), fi = i - i0, fj = j - j0;
        const a = Pg[i0][j0], b = Pg[i0 + 1][j0], c = Pg[i0][j0 + 1], d = Pg[i0 + 1][j0 + 1];
        const p3 = mix(mix(a, b, fi), mix(c, d, fi), fj); return to2(P, p3); };
      // velos semilunares: 1 a 2 mm; los velos de dos cúspides vecinas que coaptan se ven como una sola línea
      const wv = V.rh || V.key === 'opv' ? 0.055 : 0.07;
      // Un plano de eje largo que roza el embudo abierto de una válvula auriculoventricular lo corta como un anillo o una C,
      // que en un eco real no se ve: el velo es una vela casi plana. Esos cortes enrollados se omiten.
      const lon = !V.rh && V.key !== 'opv' && Math.abs(dot(P.n, V.ax)) < 0.5;
      const roll = L => { if (!lon || L.length < 4) return false; let s = 0; for (let q = 1; q < L.length; q++) s += Math.hypot(L[q][0] - L[q - 1][0], L[q][1] - L[q - 1][1]);
        return s > 0.8 && Math.hypot(L[L.length - 1][0] - L[0][0], L[L.length - 1][1] - L[0][1]) < 0.6 * s; };
      const isoL = iso(F, nu, nv, false).filter(ln => ln.line.length > 1), lines = isoL.map(ln => ln.line.map(map));
      if (lines.some(roll)) continue;
      // el corte se suaviza (los velos son una malla de pocas filas y el corte salía quebrado) y su grosor baja de la
      // inserción al borde libre: 1,3 a 0,65 veces el nominal en las auriculoventriculares, 1,15 a 0,8 en las semilunares
      const semi = !!(V.rh || V.key === 'opv');
      isoL.forEach((ln, q) => { let pts = lines[q], wp = ln.line.map(g2 => { const jf = cl01(g2[1] / (nv - 1)); return wv * (semi ? 1.15 - 0.35 * jf : 1.3 - 0.65 * jf); });
        for (let it = 0; it < 2 && pts.length > 2; it++) { const np = [pts[0]], nw = [wp[0]];
          for (let k = 0; k < pts.length - 1; k++) { const A = pts[k], B = pts[k + 1];
            np.push([0.75 * A[0] + 0.25 * B[0], 0.75 * A[1] + 0.25 * B[1]], [0.25 * A[0] + 0.75 * B[0], 0.25 * A[1] + 0.75 * B[1]]); nw.push(0.75 * wp[k] + 0.25 * wp[k + 1], 0.25 * wp[k] + 0.75 * wp[k + 1]); }
          np.push(pts[pts.length - 1]); nw.push(wp[wp.length - 1]); pts = np; wp = nw; }
        sh.push({ k: 'l', pts, w: wv, wp, m: 'valve', seg: 'vv', an: AN0, vk: V.key, lf: gr.li }); });
      for (const ln of iso(Fb, nu, nv, true)) if (ln.line.length > 3) sh.push({ k: 'p', pts: ln.line.map(map), m: 'valve', seg: 'vv', an: AN0, vk: V.key, lf: gr.li });
    }
    for (const c of g.valves.chords) {
      const d0 = dot(sub(c[0], P.o), P.n), d1 = dot(sub(c[1], P.o), P.n), tau = 0.12;
      let t0 = 0, t1 = 1;
      if (Math.abs(d1 - d0) < 1e-6) { if (Math.abs(d0) > tau) continue; }
      else { let ta = (-tau - d0) / (d1 - d0), tb = (tau - d0) / (d1 - d0); if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(0, ta); t1 = Math.min(1, tb); if (t1 <= t0) continue; }
      if (P.hide && P.hide.pm && c[2] === 'omv') continue;
      sh.push({ k: 'l', pts: [to2(P, mix(c[0], c[1], t0)), to2(P, mix(c[0], c[1], t1))], w: 0.05, m: 'chord', seg: 'vv', an: AN0, vk: c[2] });
    }
    return sh;
  }

  // ---------- flujos, tejido y válvulas proyectados en el plano ----------
  function flows3(g) {
    const Cm3 = g.Cm3, dM = nrm(sub(cen3(3.2), Cm3)), dT = nrm(sub(mix(AN.c.rv, cen3(2.5), 0.25), g.Ct));
    // la sangre sale del VI hacia la válvula siguiendo el septo, no perpendicular al plano del anillo; el chorro de
    // insuficiencia tricuspídea vuelve desde la punta del VD
    const dL0 = nrm(sub(g.Ca0, cen3(1.0))), dLv = nrm(mix(dL0, g.ua, 0.2)), dAv = nrm(mix(dL0, g.ua, 0.3)), dTR = nrm(mix(mul(dT, -1), nrm(sub(g.Ct, cen3(0.3))), 0.85));
    const f = [
      { t: 'jet', reg: 'lv', p0: add(Cm3, mul(dM, 1.25)), dir: dM, key: 'mit', sc: 1, w: 0.35 + 0.7 * g.S.omv, len: 3.5, rc: 1 },
      { t: 'jet', reg: 'la', p0: sub(Cm3, mul(axM, 0.55)), dir: axM, key: 'mit', sc: 0.6, w: 1.0, len: 0.5, rc: 2.5 },
      // TSVI y TSVD: flujo en tapón (pf, radio de la luz; dp, tramo bajo la válvula con la velocidad completa), para que el
      // Doppler pulsado a 0,5–1 cm de la válvula mida la velocidad con que se calcula el volumen sistólico
      { t: 'jet', reg: 'lv', p0: g.Ca0, dir: dLv, key: 'lvot', sc: 1, w: 0.9, len: 1, rc: 4, pf: 1.02, dp: 1.0 },
      { t: 'jet', reg: 'ao', p0: g.Ca0, dir: dAv, key: 'av', sc: 1, w: 1.4, len: 9, rc: 1 },
      { t: 'jet', reg: 'rv', p0: add(g.Ct, mul(dT, 0.8)), dir: dT, key: 'tri', sc: 1, w: 0.3 + 0.65 * g.S.otv, len: 4, rc: 1 },
      { t: 'jet', reg: 'ra', p0: sub(g.Ct, mul(axT, 0.5)), dir: axT, key: 'tri', sc: 1, w: 1.2, len: 0.5, rc: 3.5 },
      // insuficiencia tricuspídea central: vuelve por el eje de entrada del VD (el mismo del llenado, en sentido contrario)
      { t: 'jet', reg: 'ra', p0: g.Ct, dir: dTR, key: 'tr', sc: 1, w: 0.3, len: 1.8, rc: 0.5 },
      { t: 'jet', reg: 'rv', p0: g.Cpv, dir: g.paD, key: 'pa', sc: 1, w: 1.0, len: 1, rc: 4.5, pf: 1.0, dp: 0.8 },
      { t: 'tube', reg: 'pa', cl: [g.Cpv, ST.pa[1], g.Bpa, g.lpa[1]], r: 1.1, key: 'pa', sc: 1 },
      { t: 'tube', reg: 'pa', cl: g.rpa, r: 0.85, key: 'pa', sc: 0.8 },
      { t: 'tube', reg: 'ivc', cl: [g.ivc1, ST.ivcAt(4), g.ivc0, g.Cra], r: g.ivcR, key: 'hep', sc: 0.9 },
      { t: 'tube', reg: 'ivc', cl: [g.svc1, g.svc0, g.Cra], r: 0.85, key: 'hep', sc: 0.6 },
      { t: 'tube', reg: 'ivc', cl: [g.hv[1], g.hv[0]], r: 0.45, key: 'hep', sc: 1.1 },
      { t: 'tube', reg: 'dao', cl: [g.dao0, g.dao1], r: 0.85, key: 'av', sc: 0.55 },
      { t: 'tube', reg: 'cs', cl: g.cs, r: 0.4, key: 'one', sc: 0.15 },
      { t: 'jet', reg: 'ra', p0: g.ivc0, dir: nrm(sub(g.Cra, g.ivc0)), key: 'hep', sc: 0.6, w: 0.9, len: 2.5, rc: 0.5 }
    ];
    for (const v of g.pvs) f.push({ t: 'jet', reg: 'la', p0: mix(v[0], v[1], 0.35), dir: nrm(sub(v[0], v[1])), key: 'pv', sc: 1, w: 0.5, len: 3, rc: 0.6 });
    return f;
  }
  function project(V) {
    const P = V._pose, g = V._g, fl = [];
    for (const f of flows3(g)) {
      if (f.t === 'jet') {
        // el corte tiene espesor (unos 3,5 mm a cada lado): un chorro fino que pasa a esa distancia del plano se ve entero
        const d = dot(sub(f.p0, P.o), P.n), dd = Math.max(0, Math.abs(d) - (f.pf ? 0.75 * f.pf : 0.35)), w = Math.exp(-(dd * dd) / (f.pf ? 0.12 : f.w * f.w + 0.25));
        const dir = [dot(f.dir, P.e), dot(f.dir, P.a)], inP = Math.hypot(dir[0], dir[1]);
        if (w < 0.05 || inP < 0.05) continue;
        fl.push({ t: 'jet', reg: f.reg, p0: to2(P, f.p0), dir: [dir[0] / inP, dir[1] / inP], key: f.key, sc: f.sc * inP * w, w: f.w, len: f.len, rc: f.rc, dp: f.dp || 0 });
      } else {
        let cur = [], rs = [];
        const flush = () => { if (cur.length > 1) fl.push({ t: 'tube', reg: f.reg, cl: cur, r: rs.reduce((a, b) => a + b, 0) / rs.length, key: f.key, sc: f.sc }); cur = []; rs = []; };
        for (let i = 0; i < f.cl.length - 1; i++) for (let k = 0; k <= 8; k++) {
          const p = mix(f.cl[i], f.cl[i + 1], k / 8), d = dot(sub(p, P.o), P.n);
          if (Math.abs(d) < f.r * 0.95) { cur.push(to2(P, p)); rs.push(Math.sqrt(f.r * f.r - d * d)); } else flush();
        }
        flush();
      }
    }
    V.flows = fl;
    // tejido: los anillos mitral y tricuspídeo se mueven a lo largo del eje largo (z) y arrastran el segmento basal.
    // Las fuentes de velocidad se ponen donde el plano corta cada anillo, de modo que el Doppler tisular mide en cada
    // vista la pared que de verdad se está viendo; uz es lo que el plano ve del eje largo (casi nada en un eje corto)
    const uz = [P.e[2], P.a[2]], uzn = Math.hypot(uz[0], uz[1]), ax = uzn > 0.15 ? [uz[0] / uzn, uz[1] / uzn] : null;
    const cortes = rim => {
      const o = [], n = rim.length;
      for (let i = 0; i < n; i++) { const p0 = rim[i], p1 = rim[(i + 1) % n], d0 = dot(sub(p0, P.o), P.n), d1 = dot(sub(p1, P.o), P.n);
        if ((d0 < 0) !== (d1 < 0)) o.push(mix(p0, p1, d0 / (d0 - d1))); }
      return o;
    };
    // posición de un punto del corazón en fin de diástole
    const enED = c => { PB(g, c[0], c[1], c[2]); return [Q.x, Q.y, Q.z]; };
    V.tissue = [];
    const anillos = [];   // { c: punto 3D del corte, n: nombre, lat: 1 si es el lado libre del tricuspídeo }
    if (ax) {
      const apx = to2(P, [APEX[0], APEX[1], 0.4]);
      const fuente = (c, key, k, u) => { if (k > 0.02) V.tissue.push({ h: to2(P, c), u: u || uz, key, k, ax }); };
      for (const c of cortes(g.mvRim)) {
        // del lado septal manda la velocidad septal y del lado lateral la lateral; en 2C y 3C queda la mezcla
        const al = Math.atan2(c[1] - g.Cm[1], c[0] - g.Cm[0]) / D2R, dl = Math.abs(((al - 20 + 540) % 360) - 180), f = cl01((100 - dl) / 40);
        fuente(c, 'vL', f); fuente(c, 'vS', 1 - f);
        const q = ((al - 200 + 540) % 360) - 180;   // ángulo desde el punto septal del anillo
        anillos.push({ c, al, n: Math.abs(q) < 60 ? 'Anillo septal' : Math.abs(q) > 120 ? 'Anillo lateral' : q < 0 ? 'Anillo anterior' : 'Anillo inferior' });
      }
      if (!P.hide.rv) for (const c of cortes(g.tvRim)) {
        const f = cl01(0.5 + (g.Ct[0] - c[0]) / (1.2 * g.Rt));
        // la base de la pared libre del VD se acorta hacia la punta del corazón, no paralela al eje del VI
        const h = to2(P, c), d = [h[0] - apx[0], h[1] - apx[1]], dn = Math.hypot(d[0], d[1]) || 1;
        fuente(c, 'vR', f, [d[0] / dn * uzn, d[1] / dn * uzn]); fuente(c, 'vS', 1 - f);
        if (f > 0.7) anillos.push({ c, n: 'Anillo tricuspídeo lateral', lat: 1, d: [d[0] / dn, d[1] / dn] });
      }
    }
    // volumen de muestra de cada anillo: fijo en el espacio (no sigue al anillo), un poco hacia la punta desde la posición
    // de fin de diástole y medio centímetro hacia fuera del orificio, donde hay tejido durante todo el ciclo (la base de
    // la pared mientras el anillo está por encima y el surco auriculoventricular cuando ya bajó)
    const enPared = a => {
      const h = to2(P, enED(a.c)), C2 = to2(P, a.lat ? TVc : MVc);
      let pe = [ax[1], -ax[0]]; if ((h[0] - C2[0]) * pe[0] + (h[1] - C2[1]) * pe[1] < 0) pe = [-pe[0], -pe[1]];
      const sp = a.n === 'Anillo septal', s = sp ? 1.3 : 0.65, ap = sp ? 0.9 : 0.35;   // bajo el anillo septal queda cavidad (tracto de salida): la muestra va más adentro del septo
      return to3(P, h[0] - ax[0] * ap + pe[0] * s, h[1] - ax[1] * ap + pe[1] * s);
    };
    for (const a of anillos) a.p = enPared(a);
    // cursor de modo M del TAPSE: fijo en el espacio, por el borde lateral del anillo tricuspídeo de fin de diástole y un
    // poco hacia dentro, para que cruce el anillo durante todo el ciclo aunque este se achique en sístole
    for (const a of anillos) if (a.lat) {
      const h = to2(P, enED(a.c)), C2 = to2(P, TVc), u = [C2[0] - h[0], C2[1] - h[1]], un = Math.hypot(u[0], u[1]) || 1;
      a.pm = to3(P, h[0] + u[0] / un * 0.22, h[1] + u[1] / un * 0.22); }
    V.valves = [];
    for (const v of g.valves) { const d = dot(sub(v.C, P.o), P.n); if (Math.abs(d) < 1.2) V.valves.push({ p: to2(P, v.C), key: v.key }); }
    // posiciones sugeridas para el cursor: solo las que caen cerca del plano
    const near = (p3, tol = 0.6) => Math.abs(dot(sub(p3, P.o), P.n)) < tol;
    const pr = { m: [], pw: [], cw: [], tdi: [] };
    const push = (k, n, p3, tol) => { if (near(p3, tol)) { const q = to2(P, p3); if (q[1] > 0.5 && q[1] < V.depth && Math.abs(Math.atan2(q[0], q[1])) < 40 * D2R) pr[k].push({ n, p: q }); } };
    const Cm3 = g.Cm3, mvTip = add(Cm3, mul(nrm(sub(cen3(3.2), Cm3)), 1.1));
    push('pw', 'Puntas mitrales', mvTip, 0.9); push('pw', 'Tracto de salida VI', sub(g.Ca0, mul(nrm(mix(nrm(sub(g.Ca0, cen3(1.0))), g.ua, 0.2)), 0.6)), 0.8);
    push('pw', 'Válvula tricúspide', add(g.Ct, mul(axT, 0.7)), 0.9); push('pw', 'Tracto de salida VD', sub(g.Cpv, mul(g.paD, 0.6)), 0.9);
    if (!P.hide.pv) { for (const v of g.pvs) { const q = mix(v[0], v[1], 0.3); if (pr.pw.every(x => x.n !== 'Vena pulmonar') && lab3(g, q) === 18) push('pw', 'Vena pulmonar', q, 0.45); } }
    push('pw', 'Vena cava inferior', mix(g.ivc0, g.ivc1, 0.25), 0.7); push('pw', 'Vena hepática', mix(g.hv[0], g.hv[1], 0.4), 0.5);
    push('cw', 'Válvula aórtica', add(g.Ca0, mul(g.ua, 0.6)), 0.8); push('cw', 'Válvula mitral', mvTip, 0.9); push('cw', 'Válvula tricúspide', add(g.Ct, [0, 0, 0.785 * (g.dR - 0.62 * PHYS.P.tapse)]), 0.9); push('cw', 'Válvula pulmonar', add(g.Cpv, mul(g.paD, 0.6)), 0.9);
    push('m', 'Valva mitral', add(add(Cm3, mul(axM, 0.4)), [-0.2, 0.15, 0]), 0.9); push('m', 'VI a nivel de cuerdas', cen3(0.63 * L0), 1.2);
    push('m', 'Raíz aórtica', add(g.Ca0, mul(g.ua, 0.8)), 0.9);
    // el Doppler tisular solo se ofrece donde el haz queda razonablemente alineado con el movimiento del anillo
    for (const a of anillos) {
      const q = to2(P, a.p), dm = a.d || ax, al = Math.abs(q[0] * dm[0] + q[1] * dm[1]) / (Math.hypot(q[0], q[1]) || 1);
      if (al < 0.7) continue;
      if (a.lat) push('m', a.n, a.pm, 0.9); push('tdi', a.n, a.p, 1.0);
    }
    pr.tdi.sort((x, y) => (y.n === 'Anillo septal') - (x.n === 'Anillo septal'));
    if (P.id === 'schv') pr.pw.sort((x, y) => (y.n === 'Vena hepática') - (x.n === 'Vena hepática'));
    V.presets = pr;
  }

  // rótulos automáticos: centroide de cada clase segmentada en el plano
  const SHORT = { 12: 'VI', 13: 'VD', 14: 'AI', 15: 'AD', 16: 'Ao', 17: 'AP', 20: 'Ao desc', 19: 'VC', 2: 'Hígado', 18: 'VP', 21: 'Seno cor.' };
  function autoLabels(V) {
    const G = labelGrid(V), { L, nx, ny, Xm } = G, acc = {};
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = L[j * nx + i]; if (!SHORT[c]) continue; const a = acc[c] || (acc[c] = [0, 0, 0]); a[0] += i; a[1] += j; a[2]++; }
    const out = [];
    for (const c in acc) { const a = acc[c]; if (a[2] * H * H < 1.5) continue; let i = Math.round(a[0] / a[2]), j = Math.round(a[1] / a[2]);
      if (L[j * nx + i] != c) { let best = 1e9; for (let jj = 0; jj < ny; jj += 2) for (let ii = 0; ii < nx; ii += 2) if (L[jj * nx + ii] == c) { const d = (ii - i) ** 2 + (jj - j) ** 2; if (d < best) { best = d; i = ii; j = jj; } } }
      out.push({ t: SHORT[c], p: [-Xm + i * H, j * H] }); }
    return out;
  }

  // ---------- vista ----------
  function view(S, planeId, adj) {
    const P = pose(planeId || 'a4c', adj || {}), g = geom(S);
    const V = { _pose: P, _g: g, depth: P.depth, box: { a0: -30, a1: 30, r0: 3, r1: P.depth - 2 }, four: true };
    const chest = VIEWS.util.chestWall(P.sub);
    const vsh = valveShapes(P, g);
    V._q = { shapes: chest.concat(vsh.filter(s => s.k === 'l')) };
    V.lab = (x, y) => { SUBV = P.sub; HIDE = P.hide; const c = lab3(g, to3(P, x, y)) || bgAt(P, x, y); return LB[c].m || 'deep'; };
    V.labCode = (x, y) => (SUBV = P.sub, HIDE = P.hide, lab3(g, to3(P, x, y)) || bgAt(P, x, y));
    project(V);
    let shp = null, lbs = null;
    Object.defineProperty(V, 'shapes', { get: () => shp || (shp = chest.concat(sliceShapes(V), vsh)) });
    Object.defineProperty(V, 'labels', { get: () => lbs || (lbs = autoLabels(V)) });
    return V;
  }

  // ---------- mediciones a partir de la segmentación ----------
  // volumen verdadero por integración de vóxeles (0,2 cm)
  function volume(S, codes, box) {
    const g = geom(S), h = 0.2, p = [0, 0, 0]; let n = 0; SUBV = false; HIDE = {};
    for (let z = box[4]; z < box[5]; z += h) for (let y = box[2]; y < box[3]; y += h) for (let x = box[0]; x < box[1]; x += h) { p[0] = x; p[1] = y; p[2] = z; if (codes.includes(lab3(g, p))) n++; }
    return n * h * h * h;
  }
  // área de una clase en un plano y método de discos (Simpson) a lo largo del eje ápex-anillo
  function planeMask(S, planeId, code) {
    const V = view(S, planeId), G = labelGrid(V);
    let area = 0; for (let k = 0; k < G.L.length; k++) if (G.L[k] === code) area++;
    return { V, G, area: area * G.h * G.h };
  }
  function disks(S, planeId) {
    const { V, G, area } = planeMask(S, planeId, 12), P = V._pose, g = geom(S);
    // eje: ápex endocárdico al punto medio del anillo mitral, en coordenadas del plano
    // bisagras: intersección del anillo con el plano
    const best = [], rim = g.mvRim;
    for (let i = 0; i < rim.length; i++) { const p0 = rim[i], p1 = rim[(i + 1) % rim.length], d0 = dot(sub(p0, P.o), P.n), d1 = dot(sub(p1, P.o), P.n);
      if ((d0 < 0) !== (d1 < 0)) best.push(mix(p0, p1, d0 / (d0 - d1))); }
    if (best.length < 2) return null;
    const A2 = to2(P, APEX), m2 = mix(to2(P, best[0]), to2(P, best[1]), 0.5);
    const ax = [m2[0] - A2[0], m2[1] - A2[1]], Lx = Math.hypot(ax[0], ax[1]), u = [ax[0] / Lx, ax[1] / Lx], v = [-u[1], u[0]];
    const D = [];
    for (let k = 0; k < 20; k++) {
      const c = [A2[0] + u[0] * Lx * (k + 0.5) / 20, A2[1] + u[1] * Lx * (k + 0.5) / 20];
      let lo = 0, hi = 0;
      for (let s = 0; s < 6; s += 0.05) { const q = [c[0] + v[0] * s, c[1] + v[1] * s]; if (G.L[gi(G, q)] === 12) hi = s; else if (s > hi + 0.3) break; }
      for (let s = 0; s < 6; s += 0.05) { const q = [c[0] - v[0] * s, c[1] - v[1] * s]; if (G.L[gi(G, q)] === 12) lo = s; else if (s > lo + 0.3) break; }
      D.push(lo + hi);
    }
    return { L: Lx, D, area };
  }
  const gi = (G, q) => { const i = Math.round((q[0] + G.Xm) / G.h), j = Math.round(q[1] / G.h); return (i < 0 || j < 0 || i >= G.nx || j >= G.ny) ? 0 : j * G.nx + i; };
  function simpson(a, b) {
    if (!a || !b) return NaN;
    const L = Math.max(a.L, b.L); let v = 0;
    for (let k = 0; k < 20; k++) v += Math.PI / 4 * a.D[k] * b.D[k] * L / 20;
    return v;
  }

  return { view, pose, PLANES, SEG, LB, geom, lab3, iso, labelGrid, volume, disks, simpson, planeMask, to2, to3, BODY, enED: (S, p) => { PB(geom(S), p[0], p[1], p[2]); return [Q.x, Q.y, Q.z]; }, fwd: (S, q) => fwd(geom(S), q) };
})();
