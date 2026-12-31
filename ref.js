// Paciente simulado y rangos de referencia del adulto sano.
// Fuente única: la usan la tabla de la página (app.js) y la prueba automática (tests/rangos.js).
// Guías: Lang 2015 (cuantificación de cámaras), Mukherjee 2025 (corazón derecho), Nagueh 2025 (función diastólica).
const REFS = (() => {
  // Paciente declarado. Para cambiarlo basta editar esta línea: sexo 'H' o 'M', edad en años, talla en cm, peso en kg.
  // Los rangos que dependen del sexo o de la edad se eligen solos.
  const PATIENT = { sexo: 'H', edad: 40, talla: 175, peso: 72 };
  const sc = () => Math.sqrt(PATIENT.talla * PATIENT.peso / 3600);   // superficie corporal (Mosteller), m²
  const fmt = (x, d) => (+x).toFixed(d).replace('.', ',').replace('-', '−');
  const SRC = {
    lang: 'Lang 2015', muk: 'Mukherjee 2025', nag: 'Nagueh 2025', hc: 'HeartCycle 2025',
    nag16: 'Nagueh 2016 (sin reverificar en 2025)', qui: 'Quiñones 2002 (sin reverificar)'
  };

  // ---- límites: cada uno sabe evaluarse y escribirse ----
  const bt = (a, b, d, u) => ({ ok: x => x >= a && x <= b, t: fmt(a, d) + '–' + fmt(b, d) + ' ' + u });
  const ge = (a, d, u) => ({ ok: x => x >= a, t: '≥ ' + fmt(a, d) + ' ' + u });
  const gt = (a, d, u) => ({ ok: x => x > a, t: '> ' + fmt(a, d) + ' ' + u });
  const le = (a, d, u) => ({ ok: x => x <= a, t: '≤ ' + fmt(a, d) + ' ' + u });
  const lt = (a, d, u) => ({ ok: x => x < a, t: '< ' + fmt(a, d) + ' ' + u });
  const sexo = (h, m) => { const l = PATIENT.sexo === 'M' ? m : h; return { ok: l.ok, t: l.t + (PATIENT.sexo === 'M' ? ' (mujer)' : ' (hombre)') }; };
  // e′ anormal según edad (Nagueh 2025): septal, lateral y promedio, en cm/s
  const ePrima = () => PATIENT.edad < 40 ? { s: 7, l: 10, p: 9, t: '20–39 años' } : PATIENT.edad <= 65 ? { s: 6, l: 8, p: 7, t: '40–65 años' } : { s: 6, l: 7, p: 6.5, t: '> 65 años' };

  // ---- valores del modelo que salen del ciclo (dependen de la frecuencia cardíaca) ----
  function doppler() {
    const P = PHYS.P, C = PHYS.cyc(), k = C.k, n = C.n, DT = PHYS.DT;
    let E = 0, iE = 0, A = 0;
    const iMVO = Math.round(C.MVO / DT), iA0 = Math.round(C.A0 / DT);
    for (let i = iMVO; i < iA0; i++) if (k.mit[i] > E) { E = k.mit[i]; iE = i; }
    for (let i = iA0; i < n; i++) A = Math.max(A, k.mit[i]);
    let i80 = -1, i40 = -1; for (let i = iE; i < iA0; i++) { if (i80 < 0 && k.mit[i] <= 0.8 * E) i80 = i; if (k.mit[i] <= 0.4 * E) { i40 = i; break; } }
    const dtE = E / ((k.mit[i80] - k.mit[i40]) / ((i40 - i80) * DT)) * 1000;
    const minIn = (a, i0, i1) => { let m = 1e9; for (let i = i0; i < i1; i++) m = Math.min(m, a[i]); return m; };
    const maxIn = (a, i0, i1) => { let m = -1e9; for (let i = i0; i < i1; i++) m = Math.max(m, a[i]); return m; };
    const eS = -minIn(k.vS, iMVO, iA0) * 100, eL = -minIn(k.vL, iMVO, iA0) * 100, sR = maxIn(k.vR, 0, iMVO) * 100;
    let vti = 0; for (let i = 0; i < n; i++) vti += k.lvot[i] * DT * 100;
    const sv = vti * Math.PI * (P.lvot / 2) ** 2;
    return { E, A, dtE, eS, eL, eP: (eS + eL) / 2, ee: E * 100 / ((eS + eL) / 2), sR, vti, sv, pep: C.pep, lvet: C.lvet };
  }

  // ---- valores medidos en el corazón 3D (no dependen de la frecuencia; se calculan una vez) ----
  // Dimensiones del VD en un corte: base = centro del anillo tricuspídeo, ápex = punto del VD más lejano.
  function vd(S, id) {
    const V = HEART4D.view(S, id, {}), G = HEART4D.labelGrid(V), B = HEART4D.to2(V._pose, V._g.Ct), cells = [];
    for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) if (G.L[j * G.nx + i] === 13) cells.push([-G.Xm + i * G.h, j * G.h]);
    if (!cells.length) return null;
    let A = cells[0], dm = 0; for (const c of cells) { const d = Math.hypot(c[0] - B[0], c[1] - B[1]); if (d > dm) { dm = d; A = c; } }
    const u = [(A[0] - B[0]) / dm, (A[1] - B[1]) / dm], v = [-u[1], u[0]], nb = Math.ceil(dm / G.h) + 1, lo = new Float32Array(nb).fill(1e9), hi = new Float32Array(nb).fill(-1e9);
    for (const c of cells) { const s = (c[0] - B[0]) * u[0] + (c[1] - B[1]) * u[1], w = (c[0] - B[0]) * v[0] + (c[1] - B[1]) * v[1], b = Math.max(0, Math.min(nb - 1, Math.round(s / G.h))); if (w < lo[b]) lo[b] = w; if (w > hi[b]) hi[b] = w; }
    const wd = b => hi[b] > lo[b] ? hi[b] - lo[b] + G.h : 0; let basal = 0; for (let b = 0; b < nb / 3; b++) basal = Math.max(basal, wd(b));
    return { largo: dm, basal, medio: wd(Math.round(nb / 2)), area: cells.length * G.h * G.h };
  }
  // Método de discos para una aurícula en un corte: eje desde el centro del anillo (B3) hasta el punto más lejano de la
  // cavidad, 20 discos perpendiculares. Es el método de la guía; el volumen 3D del modelo queda como valor verdadero.
  function discos(S, id, code, B3) {
    const V = HEART4D.view(S, id, { hide: { laa: 1, raa: 1, pv: 1 } }), G = HEART4D.labelGrid(V), B = HEART4D.to2(V._pose, B3), cells = [], nb = 20;   // sin orejuelas ni venas, como pide el trazado
    for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) if (G.L[j * G.nx + i] === code) cells.push([-G.Xm + i * G.h, j * G.h]);
    if (!cells.length) return null;
    let A = cells[0], L = 0; for (const c of cells) { const d = Math.hypot(c[0] - B[0], c[1] - B[1]); if (d > L) { L = d; A = c; } }
    const u = [(A[0] - B[0]) / L, (A[1] - B[1]) / L], w = [-u[1], u[0]], lo = new Float32Array(nb).fill(1e9), hi = new Float32Array(nb).fill(-1e9);
    for (const c of cells) { const s = (c[0] - B[0]) * u[0] + (c[1] - B[1]) * u[1], t = (c[0] - B[0]) * w[0] + (c[1] - B[1]) * w[1], b = Math.max(0, Math.min(nb - 1, Math.floor(s / L * nb))); if (t < lo[b]) lo[b] = t; if (t > hi[b]) hi[b] = t; }
    const D = Array.from(lo, (l, b) => hi[b] > l ? hi[b] - l + G.h : 0);
    return { L, D, area: cells.length * G.h * G.h };
  }
  const volDiscos = (a, b) => { if (!a) return NaN; const L = b ? Math.min(a.L, b.L) : a.L; let v = 0; for (let k = 0; k < 20; k++) v += Math.PI / 4 * a.D[k] * (b ? b.D[k] : a.D[k]) * L / 20; return v; };
  // Se calcula por pasos para que la página pueda repartirlos entre cuadros; modelo3d() los corre todos de una vez.
  let M3 = null;
  function pasos3d() {
    if (M3 || typeof HEART4D === 'undefined') return [];
    const P = PHYS.P, m = {}, sinResp = f => () => { const r = P.resp; P.resp = false; try { f(); } finally { P.resp = r; } };   // fin de espiración
    let ed, es, edR, esR, aiM, adM;
    const fases = () => {
      if (ed) return; const C = PHYS.cyc(), k = C.k; let dI = 0, sI = 0, dD = 0, sD = 0;
      let aI = 0, aD = 0;
      for (let i = 0; i < C.n; i++) { if (k.phi[i] > k.phi[dI]) dI = i; if (k.phi[i] < k.phi[sI]) sI = i; if (k.phiR[i] > k.phiR[dD]) dD = i; if (k.phiR[i] < k.phiR[sD]) sD = i; if (k.psi[i] > k.psi[aI]) aI = i; if (k.psiR[i] > k.psiR[aD]) aD = i; }
      ed = PHYS.state(dI * PHYS.DT); es = PHYS.state(sI * PHYS.DT); edR = PHYS.state(dD * PHYS.DT); esR = PHYS.state(sD * PHYS.DT);
      aiM = PHYS.state(aI * PHYS.DT); adM = PHYS.state(aD * PHYS.DT);   // volumen auricular máximo, justo antes de abrir la válvula AV
    };
    return [
      () => { fases(); m.vtd = HEART4D.simpson(HEART4D.disks(ed, 'a4c'), HEART4D.disks(ed, 'a2c')); },
      () => { fases(); m.vts = HEART4D.simpson(HEART4D.disks(es, 'a4c'), HEART4D.disks(es, 'a2c')); m.fe = 100 * (m.vtd - m.vts) / m.vtd; },
      () => { fases(); const g = HEART4D.geom(aiM), B = [g.Cm[0], g.Cm[1], (g.ZbS + g.ZbL) / 2];
        m.ai = HEART4D.volume(aiM, [14], [-4.8, 2.6, -3.2, 4.2, 5.4, 14.2]); m.aiD = volDiscos(discos(aiM, 'a4c', 14, B), discos(aiM, 'a2c', 14, B)); },
      () => { fases(); const g = HEART4D.geom(adM), d = discos(adM, 'a4c', 15, g.Ct);
        m.ad = HEART4D.volume(adM, [15], [-8.8, -0.8, -5.4, 4, 4.4, 13.2]); m.adD = volDiscos(d); m.adArea = d.area; },
      () => { fases(); const rd = vd(edR, 'a4crv'), rs = vd(esR, 'a4crv'); m.vdBasal = rd.basal; m.vdMedio = rd.medio; m.vdLargo = rd.largo; m.caf = 100 * (rd.area - rs.area) / rd.area; M3 = m; }
    ].map(sinResp);
  }
  function modelo3d() { for (const f of pasos3d()) f(); return M3; }

  // ---- tabla: una fila por parámetro. v = valores numéricos, lim = un límite por valor (null = sin rango) ----
  function rows() {
    const P = PHYS.P, D = doppler(), m = M3, bsa = sc(), e = ePrima(), fus = !isFinite(D.dtE);
    const R = (id, n, v, txt, lim, src, nota) => {
      const L = lim.filter(Boolean);
      return { id, n, v, txt, ref: nota || L.map(l => l.t).join(' · '), src, ok: L.length ? lim.every((l, i) => !l || l.ok(v[i])) : null };
    };
    const out = [
      R('lvidd', 'Diámetro diastólico VI', [P.lvidd], fmt(P.lvidd, 1) + ' cm', [sexo(bt(4.2, 5.8, 1, 'cm'), bt(3.8, 5.2, 1, 'cm'))], SRC.lang),
      R('lvids', 'Diámetro sistólico VI', [P.lvids], fmt(P.lvids, 1) + ' cm', [sexo(bt(2.5, 4.0, 1, 'cm'), bt(2.2, 3.5, 1, 'cm'))], SRC.lang),
      R('pared', 'Septum / pared posterior (diástole)', [P.ivsd, P.pwd], fmt(P.ivsd, 1) + ' / ' + fmt(P.pwd, 1) + ' cm', [sexo(bt(0.6, 1.0, 1, 'cm'), bt(0.6, 0.9, 1, 'cm')), sexo(bt(0.6, 1.0, 1, 'cm'), bt(0.6, 0.9, 1, 'cm'))], SRC.lang)
    ];
    out[2].ref = sexo(bt(0.6, 1.0, 1, 'cm'), bt(0.6, 0.9, 1, 'cm')).t;
    if (m) out.push(
      R('vtd', 'Volumen diastólico VI (Simpson biplano)', [m.vtd], fmt(m.vtd, 0) + ' ml', [sexo(bt(62, 150, 0, 'ml'), bt(46, 106, 0, 'ml'))], SRC.lang),
      R('vts', 'Volumen sistólico final VI (Simpson biplano)', [m.vts], fmt(m.vts, 0) + ' ml', [sexo(bt(21, 61, 0, 'ml'), bt(14, 42, 0, 'ml'))], SRC.lang),
      R('fe', 'Fracción de eyección (Simpson biplano)', [m.fe], fmt(m.fe, 0) + ' %', [sexo(bt(52, 72, 0, '%'), bt(54, 74, 0, '%'))], SRC.lang));
    out.push(R('ai', 'Aurícula izquierda (anteroposterior)', [P.laMax], fmt(P.laMax, 1) + ' cm', [sexo(bt(3.0, 4.0, 1, 'cm'), bt(2.7, 3.8, 1, 'cm'))], SRC.lang));
    if (m) out.push(R('aivi', 'Volumen AI indexado (discos biplano)', [m.aiD / bsa], fmt(m.aiD / bsa, 0) + ' ml/m² · 3D ' + fmt(m.ai / bsa, 0), [le(34, 0, 'ml/m²')], SRC.lang));
    out.push(
      R('tsvi', 'Tracto de salida VI', [P.lvot], fmt(P.lvot, 1) + ' cm', [bt(1.8, 2.4, 1, 'cm')], SRC.qui),
      R('itv', 'ITV del tracto de salida', [D.vti], fmt(D.vti, 1) + ' cm', [bt(18, 22, 0, 'cm')], SRC.qui),
      R('vs', 'Volumen sistólico / gasto', [D.sv], fmt(D.sv, 0) + ' ml · ' + fmt(D.sv * P.hr / 1000, 1) + ' l/min', [bt(60, 100, 0, 'ml')], SRC.qui),
      // con frecuencia alta las ondas E y A se fusionan: no hay pendiente de desaceleración y E/A no se interpreta
      R('ea', 'Onda E / onda A mitral · E/A', [D.E / D.A], fmt(D.E, 2) + ' / ' + fmt(D.A, 2) + ' m/s · ' + fmt(D.E / D.A, 2), [fus ? null : { ok: x => x > 0.8 && x < 2, t: 'E/A > 0,8 y < 2' }], SRC.nag, fus ? 'ondas E y A fusionadas a esta frecuencia' : ''),
      R('td', 'Tiempo de desaceleración de E', [D.dtE], fus ? 'no medible' : fmt(D.dtE, 0) + ' ms', [fus ? null : bt(140, 240, 0, 'ms')], SRC.nag16, fus ? 'ondas E y A fusionadas a esta frecuencia' : ''),
      R('triv', 'Tiempo de relajación isovolumétrica', [P.ivrt * 1000], fmt(P.ivrt * 1000, 0) + ' ms', [bt(60, 100, 0, 'ms')], SRC.nag16),
      R('ep', 'e′ septal / lateral / promedio', [D.eS, D.eL, D.eP], fmt(D.eS, 1) + ' / ' + fmt(D.eL, 1) + ' / ' + fmt(D.eP, 1) + ' cm/s', [ge(e.s, 0, ''), ge(e.l, 0, ''), ge(e.p, 1, '')], SRC.nag,
        'septal ≥ ' + fmt(e.s, 0) + ' · lateral ≥ ' + fmt(e.l, 0) + ' · promedio ≥ ' + fmt(e.p, e.p % 1 ? 1 : 0) + ' cm/s (' + e.t + ')'),
      R('ee', 'E/e′ promedio', [D.ee], fmt(D.ee, 1), [{ ok: x => x <= 14, t: '≤ 14' }], SRC.nag),
      R('tapse', 'TAPSE', [P.tapse * 10], fmt(P.tapse * 10, 0) + ' mm', [gt(17, 0, 'mm')], SRC.muk),
      R('sp', 'S′ tricuspídeo', [D.sR], fmt(D.sR, 1) + ' cm/s', [gt(9.5, 1, 'cm/s')], SRC.muk));
    if (m) out.push(
      R('vd', 'VD basal / medio (A4C enfocada en el VD)', [m.vdBasal, m.vdMedio], fmt(m.vdBasal, 1) + ' / ' + fmt(m.vdMedio, 1) + ' cm', [lt(4.1, 1, 'cm'), lt(3.5, 1, 'cm')], SRC.muk, 'basal < 4,1 cm · medio < 3,5 cm'),
      R('caf', 'Cambio de área fraccional del VD', [m.caf], fmt(m.caf, 0) + ' %', [gt(35, 0, '%')], SRC.muk),
      R('adA', 'Área de la aurícula derecha (A4C)', [m.adArea], fmt(m.adArea, 1) + ' cm²', [lt(19, 0, 'cm²')], SRC.muk),
      R('adV', 'Volumen AD indexado (discos en A4C)', [m.adD / bsa], fmt(m.adD / bsa, 0) + ' ml/m² · 3D ' + fmt(m.ad / bsa, 0), [lt(30, 0, 'ml/m²')], SRC.muk));
    out.push(
      R('vel', 'Velocidad aórtica / pulmonar máx.', [P.avpk, P.papk], fmt(P.avpk, 2) + ' / ' + fmt(P.papk, 2) + ' m/s', [bt(1.0, 1.7, 1, 'm/s'), bt(0.6, 0.9, 1, 'm/s')], SRC.qui, '1,0–1,7 / 0,6–0,9 m/s'),
      R('it', 'Insuficiencia tricuspídea fisiológica', [P.trv], fmt(P.trv, 1) + ' m/s · PSAP ≈ ' + fmt(4 * P.trv ** 2 + 3, 0) + ' mmHg', [lt(2.8, 1, 'm/s')], SRC.muk + ' · ' + SRC.nag),
      R('vci', 'Vena cava inferior', [P.ivcExp, (P.ivcExp - P.ivcInsp) / P.ivcExp * 100], fmt(P.ivcExp, 1) + ' cm · colapso ' + fmt((P.ivcExp - P.ivcInsp) / P.ivcExp * 100, 0) + ' %', [le(2.1, 1, 'cm'), ge(50, 0, '%')], SRC.muk, '≤ 2,1 cm con colapso ≥ 50 %'),
      R('ppe', 'Período preeyectivo / eyección (a esta FC)', [D.pep * 1000, D.lvet * 1000], fmt(D.pep * 1000, 0) + ' / ' + fmt(D.lvet * 1000, 0) + ' ms', [null, null], SRC.hc, 'regresión en 17 voluntarios sanos'));
    return out;
  }
  const paciente = () => (PATIENT.sexo === 'M' ? 'mujer' : 'hombre') + ' de ' + PATIENT.edad + ' años, ' + PATIENT.talla + ' cm, ' + PATIENT.peso + ' kg, superficie corporal ' + fmt(sc(), 2) + ' m²';
  return { PATIENT, SRC, sc, paciente, doppler, pasos3d, modelo3d, rows, vd, discos, volDiscos };
})();
