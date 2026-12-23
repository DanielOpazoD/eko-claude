'use strict';
// Modelo fisiológico de un ciclo cardíaco sano.
// t = 0 en el pico de la onda R. Velocidades en m/s, distancias en cm.
// Tiempos sistólicos (PEP, LVET) según regresión sobre 106 registros de HeartCycle (PhysioNet).
const PHYS = (() => {
  const DT = 0.002;
  const P = {
    hr: 68, resp: true, tr: true,
    lvidd: 4.8, lvids: 3.1, ivsd: 0.9, pwd: 0.9, laMax: 3.4, laMin: 2.7,
    ao: 3.2, lvot: 2.2, E: 0.80, A: 0.55, dias: 0.08, sv: 66,
    avpk: 1.30, papk: 0.85, eT: 0.55, aT: 0.40, trv: 2.2,
    mapseS: 1.35, mapseL: 1.85, tapse: 2.3, ivcExp: 1.8, ivcInsp: 0.8, ivrt: 0.08,
    respPeriod: 4.0
  };
  const wrap = (t, T) => { t %= T; return t < 0 ? t + T : t; };
  function shape(u, p, a = 1.3, b = 1.15) {
    if (u <= 0 || u >= 1) return 0;
    return u < p ? Math.pow(Math.sin(Math.PI / 2 * u / p), a) : Math.pow(Math.cos(Math.PI / 2 * (u - p) / (1 - p)), b);
  }
  const pulse = (t, start, dur, p, T, a, b) => shape(wrap(t - start, T) / dur, p, a, b);
  const sm = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);

  let cache = null;
  function build(hr) {
    const T = 60 / hr, n = Math.round(T / DT);
    const pep = Math.max(0.03, (-0.888 * hr + 119.3) / 1000);
    const lvet = Math.max(0.17, (-1.158 * hr + 347.0) / 1000);
    const AVO = pep, AVC = pep + lvet, MVO = AVC + P.ivrt, MVC = 0.03;
    const PVO = AVO - 0.015, PVC = AVC + 0.025, TVO = MVO - 0.015, TVC = 0.04;
    const A0 = T - 0.10, ADUR = 0.13;
    const k = {};
    const names = ['mit', 'lvot', 'av', 'pa', 'tri', 'tr', 'pv', 'hep', 'ecg', 'oav', 'opv', 'omv', 'otv',
      'phi', 'psi', 'phiR', 'psiR', 'dS', 'dL', 'dR', 'vS', 'vL', 'vR'];
    for (const nm of names) k[nm] = new Float32Array(n + 1);
    const tt = i => i * DT;
    // flujo mitral (E, diastasis, A) y tricuspídeo
    for (let i = 0; i <= n; i++) {
      const t = tt(i);
      const inDia = wrap(t - MVO, T) < wrap(MVC - MVO, T);
      const e = P.E * pulse(t, MVO, 0.30, 0.28, T);
      const a = P.A * pulse(t, A0, ADUR, 0.45, T, 1.4, 1.6);
      const inA = wrap(t - A0, T) < ADUR;
      const d = P.dias * sm((wrap(t - MVO, T) - 0.12) / 0.06) * (inA ? 1 - sm(wrap(t - A0, T) / 0.04) : 1);
      k.mit[i] = inDia ? Math.max(e, d) + a : 0;
      const tIn = wrap(t - TVO, T) < wrap(TVC - TVO, T);
      const et = P.eT * pulse(t, TVO, 0.30, 0.30, T), at = P.aT * pulse(t, A0 - 0.01, ADUR + 0.01, 0.45, T, 1.4, 1.6);
      const dt2 = 0.06 * sm((wrap(t - TVO, T) - 0.14) / 0.06) * (inA ? 1 - sm(wrap(t - A0, T) / 0.04) : 1);
      k.tri[i] = tIn ? Math.max(et, dt2) + at : 0;
      const ut = wrap(t - TVC, T) / (TVO - 0.01 - TVC);
      k.tr[i] = ut < 1 ? P.trv * Math.pow(Math.sin(Math.PI * ut), 0.35) : 0;
      k.lvot[i] = pulse(t, AVO, lvet, 0.32, T, 1.2, 1.1);
      k.av[i] = P.avpk * pulse(t, AVO, lvet, 0.30, T, 1.15, 1.1);
      k.pa[i] = P.papk * pulse(t, PVO, PVC - PVO, 0.45, T, 1.1, 1.2);
      // venas pulmonares: S, D, Ar (negativa)
      k.pv[i] = 0.55 * pulse(t, 0.04, AVC + 0.06, 0.6, T) + 0.45 * pulse(t, MVO + 0.01, 0.28, 0.32, T) - 0.25 * pulse(t, A0 + 0.01, 0.12, 0.5, T);
      // venas hepáticas / VCI (positivo = hacia la aurícula derecha)
      k.hep[i] = 0.42 * pulse(t, 0.06, lvet, 0.5, T) + 0.28 * pulse(t, TVO, 0.22, 0.35, T) - 0.16 * pulse(t, A0, 0.11, 0.5, T) - 0.04 * pulse(t, AVC - 0.02, 0.08, 0.5, T);
      // apertura valvular
      const ow = (o, c, r) => sm(wrap(t - o, T) / r) * (wrap(t - o, T) < wrap(c - o, T) ? 1 : 0) * (1 - sm((wrap(t - o, T) - (wrap(c - o, T) - r)) / r));
      k.oav[i] = ow(AVO, AVC, 0.025) * (1 - 0.12 * Math.min(1, wrap(t - AVO, T) / lvet));
      k.opv[i] = ow(PVO, PVC, 0.03);
      // ECG por suma de gaussianas (R en t = 0)
      const g = (c, s, a) => { let x = wrap(t - c + T / 2, T) - T / 2; return a * Math.exp(-x * x / (2 * s * s)); };
      k.ecg[i] = g(-0.155, 0.022, 0.12) + g(-0.028, 0.008, -0.09) + g(0, 0.011, 1.0) + g(0.026, 0.009, -0.22) + g(AVC - 0.075, 0.045, 0.26);
    }
    // escalar LVOT para el volumen sistólico deseado
    let iL = 0; for (let i = 0; i < n; i++) iL += k.lvot[i] * DT;
    const areaLVOT = Math.PI * Math.pow(P.lvot / 2, 2);
    const lvotPk = P.sv / (areaLVOT * iL * 100);
    for (let i = 0; i <= n; i++) k.lvot[i] *= lvotPk;
    for (let i = 0; i <= n; i++) {
      k.omv[i] = Math.pow(Math.min(1, k.mit[i] / P.E), 0.7);
      k.otv[i] = Math.pow(Math.min(1, k.tri[i] / P.eT), 0.7);
    }
    // integración periódica: valor 0 en el índice de referencia
    function integ(fn, ref, out) {
      let acc = 0; const r = Math.round(ref / DT) % n;
      for (let j = 0; j < n; j++) { const i = (r + j) % n; out[i] = acc; acc += fn(i) * DT; }
      out[n] = out[0];
    }
    const sum = a => { let s = 0; for (let i = 0; i < n; i++) s += a[i] * DT; return s || 1; };
    const sMit = sum(k.mit), sLv = sum(k.lvot), sTri = sum(k.tri), sPa = sum(k.pa);
    let sPv = 0; for (let i = 0; i < n; i++) sPv += k.pv[i] * DT;
    let sHep = 0; for (let i = 0; i < n; i++) sHep += k.hep[i] * DT;
    const norm01 = (a, inv) => { let lo = 1e9, hi = -1e9; for (let i = 0; i <= n; i++) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); } for (let i = 0; i <= n; i++) a[i] = (a[i] - lo) / ((hi - lo) || 1); if (inv) for (let i = 0; i <= n; i++) a[i] = 1 - a[i]; };
    // VI: phi = 1 en fin de diástole, 0 en fin de sístole
    integ(i => k.lvot[i] / sLv - k.mit[i] / sMit, MVC, k.phi); norm01(k.phi, true);
    integ(i => k.pa[i] / sPa - k.tri[i] / sTri, TVC, k.phiR); norm01(k.phiR, true);
    integ(i => k.pv[i] / sPv - k.mit[i] / sMit, MVC, k.psi); norm01(k.psi);
    integ(i => k.hep[i] / sHep - k.tri[i] / sTri, TVC, k.psiR); norm01(k.psiR);
    // desplazamiento anular (hacia el ápex positivo) y velocidad tisular
    const sysP = i => pulse(tt(i), 0.035, lvet + pep - 0.02, 0.33, T, 1.1, 1.3);
    const eP = i => pulse(tt(i), MVO - 0.01, 0.16, 0.33, T, 1.2, 1.4);
    const aP = i => pulse(tt(i), A0 + 0.005, 0.12, 0.42, T, 1.2, 1.4);
    const sS = sum(Array.from({ length: n }, (_, i) => sysP(i))), sE = sum(Array.from({ length: n }, (_, i) => eP(i))), sA = sum(Array.from({ length: n }, (_, i) => aP(i)));
    const disp = (M, fe, out, vout) => {
      const f = i => M * (sysP(i) / sS - fe * eP(i) / sE - (1 - fe) * aP(i) / sA);
      integ(f, 0.035, out);
      let lo = 1e9; for (let i = 0; i <= n; i++) lo = Math.min(lo, out[i]); for (let i = 0; i <= n; i++) out[i] -= lo;
      for (let i = 0; i <= n; i++) vout[i] = f(i % n) / 100; // m/s
    };
    disp(P.mapseS, 0.70, k.dS, k.vS); disp(P.mapseL, 0.72, k.dL, k.vL); disp(P.tapse, 0.62, k.dR, k.vR);
    return { hr, T, n, k, AVO, AVC, MVO, MVC, PVO, PVC, TVO, TVC, A0, pep, lvet, lvotPk };
  }
  function cyc() {
    if (!cache || cache.hr !== P.hr) cache = build(P.hr);
    return cache;
  }
  // estado instantáneo para el tiempo absoluto s (segundos)
  function state(s) {
    const C = cyc(), T = C.T, t = wrap(s, T), x = t / DT, i = Math.floor(x), f = x - i, k = C.k;
    const o = { s, t, T, C };
    for (const nm in k) { const a = k[nm]; o[nm] = a[i] + (a[Math.min(i + 1, C.n)] - a[i]) * f; }
    const insp = P.resp ? 0.5 - 0.5 * Math.cos(2 * Math.PI * s / P.respPeriod) : 0;
    o.insp = insp; o.one = 1;
    o.mit *= 1 - 0.08 * insp; o.tri *= 1 + 0.18 * insp; o.otv = Math.min(1, o.otv * (1 + 0.1 * insp));
    o.hep *= 1 + 0.35 * insp;
    if (!P.tr) o.tr = 0;
    o.lvid = P.lvids + (P.lvidd - P.lvids) * o.phi;
    o.ivs = P.ivsd * (1 + 0.42 * (1 - o.phi));
    o.pw = P.pwd * (1 + 0.60 * (1 - o.phi));
    o.la = P.laMin + (P.laMax - P.laMin) * o.psi;
    const ivc = P.ivcExp - (P.ivcExp - P.ivcInsp) * insp;
    o.ivc = ivc * (1 + 0.04 * Math.sin(2 * Math.PI * t / T));
    return o;
  }
  return { P, state, cyc, DT, wrap };
})();
