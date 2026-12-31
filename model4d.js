'use strict';
// Modelo 4D: corazón sano en 3D que se mueve en el tiempo. Cada imagen es un corte del modelo por el plano del haz.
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
  // direcciones del cuerpo en el marco del corazón (eje largo hacia la derecha, atrás y arriba)
  const BODY = { sup: nrm([0, 0.752, 0.66]), post: nrm([0.799, -0.396, 0.45]), right: nrm([-0.599, -0.528, 0.6]) };
  BODY.inf = mul(BODY.sup, -1);
  const L0 = 8.3;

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

  // ---------- geometría instantánea ----------
  let gCache = null;
  function geom(S) {
    if (gCache && gCache.s === S.s && gCache.hr === S.T) return gCache;
    const g = { s: S.s, hr: S.T, S };
    g.ZbS = L0 - S.dS; g.ZbL = L0 - S.dL; g.zbR = x => { const m = Math.max(0.9 * S.dS, 0.72 * S.dR); return L0 - 0.85 - (m + (S.dR - m) * cl01((-x - 2.3) / 3.0)); }; g.ZbR = g.zbR(-3.81);
    // anillo tricuspídeo inclinado en sístole: el borde septal baja como el septo (≈MAPSE septal) y el lateral con el TAPSE
    g.R = S.lvid / 2; g.rLvot = PHYS.P.lvot / 2; g.Ram = 1.42 + 0.1 * S.phi; g.ivs = S.ivs; g.pw = S.pw;
    g.Cm = [0.46, -0.39];
    g.ua = nrm([-0.17, 0.2, 1]);
    // raíz aórtica: el anillo aórtico toca el anillo mitral anterior (continuidad mitroaórtica); el velo anterior
    // mitral y la pared posterior de la aorta se unen por la cortina fibrosa entre los velos no coronario e izquierdo
    { const d = [-0.766, 0.643], D = 2.42; g.Ca0 = [g.Cm[0] + d[0] * D, g.Cm[1] + d[1] * D, g.ZbS + 0.15]; g.dAS = [d[0], d[1], 0]; }
    // tracto de salida: el primer centímetro bajo el anillo sigue el eje de la aorta; más abajo el eje se inclina hacia
    // el centro de la cavidad (unos 30° con el eje largo, como el ángulo aortoseptal real). Así el canal conserva su
    // diámetro en sístole, cuando la cavidad se achica y el septo basal engruesa, en vez de quedar tapado por el septo.
    g.lvo1 = sub(g.Ca0, mul(g.ua, 1.0));
    g.lvo0 = [g.Cm[0] - 0.766 * 0.75, g.Cm[1] + 0.643 * 0.75, g.ZbS - 2.4];
    g.lvoP = [g.lvo0, g.lvo1, g.Ca0]; g.lvoL = len(sub(g.lvo1, g.lvo0));
    // VD: la pared libre se acerca al septo un tercio en sístole y el infundíbulo se contrae otro tanto; con el TAPSE
    // da un cambio de área de ~54 % en 4 cámaras y una fracción de eyección 3D de ~52 % (antes 67 % y 55 %)
    g.H0 = 3.0 * (0.68 + 0.32 * S.phiR); g.Hinf = 1.1 + 0.55 * (1 - S.phiR); g.trv = 0.33 + 0.15 * (1 - S.phiR);
    // aurículas
    // el techo auricular casi no se mueve: el anillo baja en sístole y la aurícula se alarga (llenado auricular)
    // tamaños según guías (AI máx. ~50 mL, mín. ~28 mL; AD algo menor); ambas comparten el tabique interauricular
    const roofL = L0 + 4.5 - 0.4 * S.dL, roofR = L0 - 0.85 + 4.0 - 0.4 * S.dR;
    // la raíz aórtica se apoya en la cara anterior de la AI y le quita parte del diámetro: la pared posterior se lleva
    // hacia atrás para que el anteroposterior medido detrás de la raíz (modo M) sea el de la tabla
    g.la = [2.05 + 0.75 * S.psi, S.la / 2 + 0.25 + LAP, (roofL - g.ZbL) / 2 + 0.05];
    g.Cla = [0.42, -0.85 - LAP, (roofL + g.ZbL) / 2];
    g.ra = [1.8 + 0.28 * S.psiR, 1.65 + 0.23 * S.psiR, (roofR - g.ZbR) / 2 + 0.05];
    // anillo tricuspídeo: se achica ~20 % en sístole; el borde septal queda fijo y el lateral se acerca al septo
    g.Rt = 1.62 * (0.86 + 0.14 * S.phiR); g.Ct = [-2.25 - g.Rt, -1.77, g.ZbR]; g.hIn = 1.9;
    g.Cra = [-3.9, -1.55, (roofR + g.ZbR) / 2];
    // los cuerpos auriculares se apoyan contra la raíz aórtica (la AI justo detrás, la AD a su derecha), de modo que
    // un plano apical inclinado hacia delante (5 cámaras) corta la raíz y las dos aurículas a la vez
    g.Cla0 = g.Cla.slice(); g.Cra0 = g.Cra.slice();
    { const k = [1.2, 0.8]; const mv = (C, kk) => { const d = [g.Ca0[0] - C[0], g.Ca0[1] - C[1]], l = Math.hypot(d[0], d[1]); C[0] += d[0] / l * kk; C[1] += d[1] / l * kk; }; mv(g.Cla, k[0]); mv(g.Cra, k[1]); }
    { const d = [g.Cla[0] - g.Cra[0], g.Cla[1] - g.Cra[1]], l = Math.hypot(d[0], d[1]);
      g.iasN = [d[0] / l, d[1] / l, 0]; g.iasM = [(g.Cla[0] * 1.02 + g.Cra[0] * 0.98) / 2 + 0.25, (g.Cla[1] + g.Cra[1]) / 2, 0];
      g.fo = [g.iasM[0], g.iasM[1] - 0.3, (g.Cla[2] + g.Cra[2]) / 2 - 0.2]; }
    // puntos fijos (no siguen al anillo): venas cavas y aorta descendente
    const CraF = [-3.9, -1.55, L0 - 0.85 + 2.2], ClaF = [0.42, -1.25, L0 + 2.25];
    // tracto de salida del VD alrededor de la raíz aórtica hasta la válvula pulmonar
    const caAt = z => add(g.Ca0, mul(g.ua, (z - g.Ca0[2]) / g.ua[2]));
    const arc = (a, r, z) => { const c = caAt(z), d = dirXY(a); return [c[0] + r * d[0], c[1] + r * d[1], z]; };
    // el infundíbulo pasa por delante de la raíz aórtica, de derecha a izquierda; la válvula pulmonar queda
    // delante, a la izquierda y más alta que la aórtica; el infundíbulo distal y la válvula pulmonar bajan menos que la
    // base en sístole (anclados al tronco pulmonar)
    g.rvot = [arc(176, 3.3, g.ZbR - 1.3), arc(150, 3.1, g.ZbS - 0.4), arc(122, 2.95, g.ZbS + 0.45 + 0.55 * S.dS), arc(100, 2.85, g.ZbS + 1.1 + 0.7 * S.dS), arc(86, 2.8, g.ZbS + 1.6 + 0.8 * S.dS)];
    { const k = 0.84 + 0.16 * S.phiR; g.rvotR = [1.25 * (0.6 + 0.4 * S.phiR), 1.2 * k, 1.15 * (0.92 + 0.08 * k), 1.1, 1.05]; }
    g.Cpv = g.rvot[4]; g.paD = nrm(add(nrm(sub(g.rvot[4], g.rvot[3])), [0.63, 0.16, 0.77]));
    g.Bpa = add(g.Cpv, mul(g.paD, 3.2));
    g.lpa = [g.Bpa, add(g.Bpa, mul(nrm([0.75, -0.55, 0.35]), 2.2))];
    g.rpa = [g.Bpa, add(g.Bpa, mul(nrm([-0.55, -0.75, -0.40]), 2.6))];   // rama derecha: pasa por detrás de la aorta, en el plano del eje corto de grandes vasos
    // venas
    g.pvs = [[-1.3, -1.0, 0.75], [-1.3, -1.0, -0.6], [1.5, -0.95, 0.75], [1.5, -0.95, -0.6]].map(o => {
      const a = add(g.Cla, [o[0] * g.la[0] / 2, o[1] * g.la[1] / 2, o[2] * g.la[2] / 2]);
      const d = nrm([Math.sign(o[0]) * 0.6, -0.75, 0.25]);
      return [a, add(a, mul(d, 2.0))];
    });
    // orejuela izquierda: nace de la cara anterolateral de la AI y se dirige hacia delante y abajo por el surco
    // auriculoventricular izquierdo, lateral al tronco pulmonar (se ve en 2 cámaras y en eje corto, no en 4 cámaras)
    g.laa0 = [g.Cla[0] + 0.3, g.Cla[1] + g.la[1] * 0.92, g.Cla[2] - g.la[2] * 0.3]; g.laaD = nrm([0.3, 0.85, -0.45]);
    // orejuela izquierda: dedo curvo que sale del borde anterolateral de la AI, se apoya en el surco AV y apunta hacia
    // abajo y adelante; cuello más angosto, cuerpo algo más ancho y punta roma
    { const p0 = g.laa0, p1 = add(p0, mul(g.laaD, 0.9)), d2 = nrm(add(g.laaD, [0.35, 0.1, -0.75])), p2 = add(p1, mul(d2, 0.85)), d3 = nrm(add(d2, [0.25, -0.2, -0.45])), p3 = add(p2, mul(d3, 0.6));
      g.laaP = [p0, p1, p2, p3]; }
    // orejuela derecha: ancha y triangular, sale de la cara anterior de la AD y abraza el lado derecho de la raíz aórtica
    g.raa0 = [g.Cra[0] + 0.6, g.Cra[1] + g.ra[1] * 0.8, g.Cra[2] + 0.2]; g.raaD = nrm([0.3, 0.9, -0.3]);
    g.ivc0 = add(CraF, mul(BODY.inf, 1.5)); g.ivc1 = add(g.ivc0, mul(BODY.inf, 8)); g.ivcR = S.ivc / 2;
    // vena cava inferior: no es un tubo recto ni de calibre uniforme. Se curva hacia atrás al alejarse del corazón (tramo
    // retrohepático), es algo más angosta al cruzar el diafragma, alcanza su calibre de referencia a 2 cm de la aurícula
    // (donde se mide) y se afina hacia caudal. El colapso inspiratorio es máximo en el sitio de medición.
    { const A0 = [0.77, -0.16, 0.62], A = nrm(sub(A0, mul(BODY.inf, dot(A0, BODY.inf)))); g.ivcA = A;
      g.ivcP = [[0, 0], [2.7, 0.12], [5.4, 0.5], [8, 1.1], [13.5, 2.9]].map(q => add(add(g.ivc0, mul(BODY.inf, q[0])), mul(A, q[1])));
      g.ivcE = PHYS.P.ivcExp / 2;
      // vena hepática media: desemboca en la cava justo bajo el diafragma, dentro del plano del eje largo de la cava
      const m0 = add(g.ivc0, mul(BODY.inf, 1.5)), um = nrm(add(mul(A, -0.82), mul(BODY.inf, 0.57)));
      { const m1 = add(m0, mul(um, 2.4)); g.hvm = [m0, m1, add(m1, mul(nrm(add(mul(um, 0.9), mul(BODY.inf, 0.42))), 2.8))]; }
      // rama portal: cruza el plano de la cava por delante de ella; pared brillante
      const n = nrm(cross(BODY.inf, A)), pc = add(add(g.ivc0, mul(BODY.inf, 5.3)), mul(A, -2.6));
      g.pvh = [sub(pc, mul(n, 2.5)), add(pc, mul(n, 2.5))]; }
    g.svc0 = add(CraF, mul(BODY.sup, 1.5)); g.svc1 = add(g.svc0, mul(BODY.sup, 4.5));
    g.ivcS = add(g.ivc0, mul(BODY.inf, 1.2)); g.svcS = add(g.svc0, mul(BODY.sup, 1.5));
    // vena hepática: nace en el hígado, por delante y a la derecha de la cava, y desemboca en ella 2 cm bajo la aurícula.
    // Queda fuera del plano sagital de la cava y entra en él al rotar unos 25° (vista subcostal de venas hepáticas).
    { const h0 = add(g.ivc0, mul(BODY.inf, 2.0)), u = nrm(add(add(mul(BODY.post, -0.78), mul(BODY.inf, 0.40)), mul(BODY.right, 0.36)));
      g.hv = [h0, add(h0, mul(u, 4.5))];
      // en el plano de las venas hepáticas (el que contiene la cava y esta vena) la vena se curva hacia caudal al
      // alejarse, y una segunda vena desemboca 1 cm más abajo con otro ángulo: las dos confluyen en la cava
      const d = nrm(sub(g.ivc1, g.ivc0)), h1 = add(h0, mul(u, 2.3)); g.hvP = [h0, h1, add(h1, mul(nrm(add(mul(u, 0.92), mul(d, 0.38))), 2.6))];
      const w = nrm(sub(u, mul(d, dot(u, d)))), b0 = add(h0, mul(d, 1.1)), u2 = nrm(add(mul(w, 0.62), mul(d, 0.78))), b1 = add(b0, mul(u2, 2.6));
      g.hv2 = [b0, b1, add(b1, mul(nrm(add(mul(w, 0.45), mul(d, 0.9))), 2.6))]; }
    g.daoC = add(ClaF, mul(BODY.post, S.la / 2 + 1.55 + 2 * LAP)); g.dao0 = add(g.daoC, mul(BODY.sup, 2.5)); g.dao1 = add(g.daoC, mul(BODY.sup, -11));
    const csPt = (a, dz) => { const d = dirXY(a); return [g.Cm[0] + 2.1 * d[0], g.Cm[1] + 2.1 * d[1], g.ZbL + dz]; };
    g.cs = [csPt(-10, 0.35), csPt(-45, 0.35), csPt(-80, 0.4), csPt(-110, 0.45), [-2.3, -2.2, g.ZbR + 0.65]];
    // músculos papilares (en coordenadas polares locales del VI)
    // Cada uno es un dedo de miocardio que nace de la pared en la unión del tercio apical con el medio y sube hacia la
    // base pegado al endocardio; solo la cabeza queda libre en la cavidad. Su posición se mide desde el endocardio local
    // (radio de la cavidad a esa altura y en esa fase), para que siga unido a la pared en todo el ciclo.
    g.pm = [{ th: 22, z: 0.44 * g.ZbL }, { th: 258, z: 0.42 * g.ZbS }].map(p => {
      const h = 1.3 * (0.9 + 0.1 * S.phi), k = 1.14 - 0.14 * S.phi, zt = p.z + 0.9 * h;
      const rT = g.R * prof(zt / ((g.ZbS + g.ZbL) / 2)) - pmD(0.9);
      return { th: p.th, z: p.z, h, a: 0.31 * k, b: 0.36 * k, tip: [Math.cos(p.th * D2R) * rT, Math.sin(p.th * D2R) * rT, zt] };
    });
    // banda moderadora: del septo (lado VD) a la pared libre
    // cruza el tercio apical casi en el plano de 4 cámaras, donde se ve como una banda y no como un punto
    { const zS = 2.9, zF = 2.3, tS = 205, tF = 204; const p1 = lvPolar(g, Math.cos(tS * D2R) * 5, Math.sin(tS * D2R) * 5, zS);
      const rS = p1.rc + p1.wt, rF = rS + rvH(g, tF, zF) * 1.02;
      g.mb = [[Math.cos(tS * D2R) * rS, Math.sin(tS * D2R) * rS, zS], [Math.cos(tF * D2R) * rF, Math.sin(tF * D2R) * rF, zF]]; }
    g.valves = valves(g, S);
    gCache = g; return g;
  }

  // ---------- coordenadas polares del VI ----------
  const LP = { Zb: 0, q: 0, r: 0, th: 0, rc: 0, wt: 0, rt: 0 };
  function lvPolar(g, x, y, z) {
    const Zb = g.ZbS + (g.ZbL - g.ZbS) * cl01(0.5 + x / 4), q = z / Zb;
    const cs = sm((q - 0.55) / 0.45), dx = x - 0.46 * cs, dy = y + 0.39 * cs;
    const r = Math.hypot(dx, dy);
    let th = Math.atan2(dy, dx) / D2R; if (th < 0) th += 360;
    let rc = 0;
    if (q > 0) { const b = sm((q - 0.86) / 0.14); rc = g.R * prof(q < 1 ? q : 1) * (1 - b) + g.Ram * b;
      const tr = 0.035 * Math.sin(7 * th * D2R + 9 * q) * Math.sin(3 * th * D2R + 2.1) + 0.08 * (1 - sm(q / 0.4)) * Math.max(0, Math.sin(13 * th * D2R + 17 * q));
      LP.rt = rc * (1 - tr * (1 - b)); } else LP.rt = 0;
    const ws = sm((-Math.cos(th * D2R) - 0.1) / 0.7);
    const wt = (g.pw + (g.ivs - g.pw) * ws) * (0.62 + 0.38 * sm(q / 0.4)) * (1 - 0.3 * sm((q - 0.88) / 0.12));
    LP.Zb = Zb; LP.q = q; LP.r = r; LP.th = th; LP.rc = rc; LP.wt = wt;
    return LP;
  }
  // profundidad del eje del papilar bajo el endocardio: de la base (w = -1) a la cabeza (w = 1)
  function pmD(w) { return 0.12 + 0.2 * (w + 1); }
  const TA = 105, TB = 248;
  function rvH(g, th, z) {
    if (th < TA || th > TB) return 0;
    const c = Math.pow(Math.sin(Math.PI * Math.pow((th - TA) / (TB - TA), 0.9)), 0.8);
    // por delante (cara anteroseptal, la que cortan el PLAX y el 3 cámaras) el VD se estrecha hacia el ápex y la pared
    // libre se junta con el septo a media altura; hacia la cara inferior (4 cámaras) llega cerca del ápex
    const w = 1 - sm((th - 150) / 45);
    const k = 0.5 * (1 - sm((z - (g.ZbR - 3.0)) / 2.2)), b = Math.max(0, 1 - Math.abs(th - 140) / 30), cb = 1 - k * b * b * (3 - 2 * b);
    // infundíbulo: por delante del septo basal y de la raíz aórtica la pared libre queda ~1 cm más lejos y casi no se
    // acerca en sístole, de modo que el tracto de salida del VD sigue abierto y unido al cuerpo en todo el ciclo
    const an = Math.max(0, 1 - Math.abs(th - 138) / 34), inf = g.Hinf * an * an * (3 - 2 * an) * sm((z - (g.ZbR - 2.1)) / 2.1);
    // forma triangular: el VD es más ancho en su tercio basal y se afina hacia el ápex
    const tri = 0.8 + 0.42 * cl01((z - 2.2) / (g.ZbR - 3.4));
    return g.H0 * tri * Math.pow(sm((z - 0.1 - 2.2 * w) / (4.0 + 1.6 * w)), 0.75 + 0.37 * w) * c * cb + inf;
  }

  // distancia de un punto a un segmento y posición a lo largo
  let segT = 0, SUBV = false, HIDE = {};
  function dSeg(p, a, b) {
    const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], l2 = ex * ex + ey * ey + ez * ez || 1e-9;
    let t = ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey + (p[2] - a[2]) * ez) / l2; segT = t; t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey, p[2] - a[2] - t * ez);
  }
  let plIdx = 0, plT = 0;
  // tubo de radio variable entre a y b (r0 en a, r1 en b): distancia con signo a su pared
  function dTap(p, a, b, r0, r1) {
    const ab = sub(b, a), t = cl01(dot(sub(p, a), ab) / dot(ab, ab));
    return len(sub(p, add(a, mul(ab, t)))) - (r0 + (r1 - r0) * t);
  }
  // radio de la cava inferior a s cm de la aurícula
  function ivcRad(g, s) {
    const k = 0.9 + 0.1 * sm(s / 2.2) - 0.2 * sm((s - 3) / 5), c = 0.55 + 0.45 * Math.exp(-((s - 2) / 1.6) * ((s - 2) / 1.6));
    return Math.max(0.12, g.ivcE * k - (g.ivcE - g.ivcR) * c);
  }
  function dIvc(p, g) {
    let best = 1e9, s0 = 0; const P = g.ivcP;
    for (let i = 0; i + 1 < P.length; i++) { const ab = sub(P[i + 1], P[i]), L = len(ab), t = cl01(dot(sub(p, P[i]), ab) / (L * L));
      const d = len(sub(p, add(P[i], mul(ab, t)))) - ivcRad(g, s0 + t * L); if (d < best) best = d; s0 += L; }
    return best;
  }
  function dPoly(p, pts) {
    let best = 1e9;
    for (let i = 0; i < pts.length - 1; i++) { const d = dSeg(p, pts[i], pts[i + 1]); if (d < best) { best = d; plIdx = i; plT = segT; } }
    return best;
  }
  const ell = (p, c, a) => { const x = (p[0] - c[0]) / a[0], y = (p[1] - c[1]) / a[1], z = (p[2] - c[2]) / a[2]; return x * x + y * y + z * z; };
  const ellW = (p, c, a, w) => ell(p, c, [a[0] + w, a[1] + w, a[2] + w]);
  // aurículas: el lado del tabique se alarga para que ambas se toquen y el tabique las separe
  const IAX = 1.4, LAP = 0.32, KCS = 0.1;
  // pericardio: una línea brillante de poco más de 1 mm; más grueso se suma a la pared y el miocardio parece de 2 cm
  const PER = 0.12;
  // aurícula en forma de pera: nace del anillo AV con su mismo diámetro y se ensancha sin cuello hacia la mitad,
  // de modo que su pared continúa la pared ventricular en el anillo (en vez de una esfera apoyada sobre él)
  const atr = (p, c, a, cA, rA, sd, w, fun) => {
    const H = 2 * a[2], z0 = c[2] - a[2], s = (p[2] - z0) / H;
    if (s < -w / H) return 9;
    const ss = Math.max(0, s);
    let q;
    if (ss < 0.5) { const q0 = Math.min(0.98, rA / (0.5 * (a[0] + a[1]))); q = q0 + (1 - q0) * Math.sin(Math.PI / 2 * Math.pow(ss / 0.5, fun ? 1.8 : 0.8)); }
    else { const u = (ss - 0.5) / (0.5 + w / H); q = u >= 1 ? 0 : Math.sqrt(1 - u * u); }
    const t = sm(ss / 0.55), cx = cA[0] + (c[0] - cA[0]) * t, cy = cA[1] + (c[1] - cA[1]) * t;
    // con embudo (aurícula derecha): junto al anillo la aurícula tiene su mismo ancho y recién más arriba se extiende
    // hacia el tabique; entre el borde septal del anillo y el tabique interauricular queda el septo auriculoventricular
    const ix = fun ? 1 + (IAX - 1) * sm(ss / 0.4) : IAX;
    const ax = (sd * (p[0] - cx) > 0 ? a[0] * ix : a[0]) * q + w, ay = a[1] * q + w;
    if (ax <= 1e-6 || ay <= 1e-6) return 9;
    const X = (p[0] - cx) / ax, Y = (p[1] - cy) / ay; return X * X + Y * Y;
  };
  const ellA = (p, c, a, sd, w) => { const ax = (sd * (p[0] - c[0]) > 0 ? a[0] * IAX : a[0]) + w, x = (p[0] - c[0]) / ax, y = (p[1] - c[1]) / (a[1] + w), z = (p[2] - c[2]) / (a[2] + w); return x * x + y * y + z * z; };

  // radio de la luz aórtica a una altura sA sobre el anillo (senos de Valsalva y unión sinotubular ~2 cm)
  const aoR = sA => sA < 2 ? 1.1 + 0.48 * Math.sin(Math.PI * Math.max(0, sA) / 2.25) : 1.29 + 0.16 * sm((sA - 2) / 1.5);

  // ---------- rótulo de un punto 3D ----------
  // en A3C el plano roza el VD/TSVD por delante del septo anterior; en la práctica no se ve: se rotula como
  // tejido extracardíaco (HIDE.rv)
  function lab3(g, p) { const c = lab3r(g, p); if (!HIDE.rv) return c; if (c === 13 || c === 7 || c === 9) return 0;
    // el pericardio y la grasa que cubren al VD oculto tampoco se dibujan (quedaba una línea suelta junto al septo)
    if (c === 4 || c === 5) { const r = Math.hypot(p[0], p[1]) || 1; for (const s of [0.15, 0.3, 0.5, 0.8, 1.2, 1.7, 2.3]) { const q = lab3r(g, [p[0] - p[0] / r * s, p[1] - p[1] / r * s, p[2]]); if (q === 7 || q === 13) return 0; if (q === 6 || q === 12) break; } }
    return c; }
  function lab3r(g, p) {
    const x = p[0], y = p[1], z = p[2], ZR = g.zbR(x);
    const lp = lvPolar(g, x, y, z), r = lp.r, th = lp.th, rc = lp.rc, wt = lp.wt, Zb = lp.Zb;
    const inCav = z > 0 && z < Zb && r < lp.rt;
    let inLVo = false;
    if (z <= 0) { const w0 = wt, wa = w0 * 1.15; inLVo = (r * r) / (w0 * w0) + (z * z) / (wa * wa) < 1; }
    else inLVo = z < Zb && r < rc + wt;
    // músculos papilares
    if ((inCav || inLVo) && !HIDE.pm) for (const m of g.pm) {
      const w = (z - m.z) / m.h; if (w <= -1 || w >= 1) continue;
      let dt = th - m.th; if (dt > 180) dt -= 360; else if (dt < -180) dt += 360;
      let v = dt * D2R * r / m.b; if (v > 2 || v < -2) continue;
      // cuerpo unido a la pared por una base más ancha; cabeza más fina y libre hacia las cuerdas
      const f = Math.pow(1 - w * w, 0.3) * (1 - 0.3 * Math.max(0, w)), dC = pmD(w), rho = rc - r; if (rho < -0.03) continue;
      let u; if (rho > dC) u = (rho - dC) / m.a; else if (w < 0.85) { u = 0; v /= 1 + 0.3 * (1 - rho / dC) * sm((0.85 - w) / 0.3); } else u = (dC - rho) / m.a;
      if (u * u + v * v < f * f) return 8;
    }
    // banda moderadora y trabéculas del VD
    const inner = rc + wt, H = z > 0.1 ? rvH(g, th, z) : 0;
    // trabéculas del VD: más gruesas hacia el ápex; se mueven con la pared
    const Hc = H * (1 - 0.16 * (1 - sm((z - 0.5) / 4.2)) * Math.max(0, Math.sin(9 * th * D2R + 4 * z)));
    // entrada del VD: bajo el anillo tricuspídeo la cavidad llega hasta el borde del anillo (una cúpula de 1,9 cm), de modo
    // que la pared libre del VD y la pared de la AD se encuentran en el anillo y se mueven con él en todo el ciclo
    let dIn = 9;
    { const sT = ZR - z; if (sT > -0.02 && sT < g.hIn) { const k = sT / g.hIn; dIn = Math.hypot(x - g.Ct[0], y - g.Ct[1]) - g.Rt * Math.sqrt(1 - k * k); } }
    const inRVb = (Hc > 0.04 && r > inner && r < inner + Hc && z < ZR) || (dIn < 0 && r > inner);
    if (inRVb && dSeg(p, g.mb[0], g.mb[1]) < 0.21) return 9;
    if (inCav) return 12;
    // TSVI: canal de diámetro constante (el de la tabla) desde el anillo hasta 1,6 cm más abajo; después se abre hacia la cavidad
    const dO = dPoly(p, g.lvoP), sO = plIdx === 1 ? 1.0 * (1 - cl01(plT)) : 1.0 + g.lvoL * (1 - cl01(plT));
    const topO = plIdx === 1 && plT > 1, enO = !topO && z > g.ZbS - 4.2;
    const rO = g.rLvot;
    if (enO && dO < rO) return 12;
    // unión suave entre el canal y la cavidad en el centímetro bajo el anillo: en el eje corto basal no queda una
    // escotadura entre ambos. Más abajo no se aplica, para no ensanchar la cavidad donde se mide el diámetro en modo M
    if (enO && z > Zb - 1.5 && z < Zb) { const d1 = r - lp.rt, d2 = dO - rO, k = 0.02 + 1.2 * cl01((z - (Zb - 1.5)) / 0.6), hh = cl01(0.5 + 0.5 * (d2 - d1) / k); if (d2 + (d1 - d2) * hh - k * hh * (1 - hh) < 0) return 12; }
    // septo alrededor del tracto de salida: membranoso (2,4 mm) bajo el anillo, muscular desde 1 cm; se continúa con
    // la pared anterior de la aorta. Nunca queda sangre del VD contra sangre del VI.
    const wSO = 0.24 + (g.ivs - 0.24) * sm((sO - 0.25) / 0.9);
    let septO = false;
    if (enO && dO < rO + wSO && sO < 2.6) {
      const ax = plIdx === 1 ? g.lvo1 : g.lvo0, bx = plIdx === 1 ? g.Ca0 : g.lvo1, t = cl01(plT);
      const side = (x - ax[0] - (bx[0] - ax[0]) * t) * g.dAS[0] + (y - ax[1] - (bx[1] - ax[1]) * t) * g.dAS[1];
      septO = side > -0.35;
    }
    if (septO && (z > Zb - 0.3 || r < rc + wt + 0.1 || sO < 2.2)) return 6;
    // aorta
    const pa0 = sub(p, g.Ca0), sA = dot(pa0, g.ua);
    if (sA > -0.15 && sA < 7.2) {
      const dA = len(sub(pa0, mul(g.ua, sA)));
      const ra = aoR(sA);
      if (sA > 0 && dA < ra) return 16;
      if (dA < ra + 0.22) return 11;
    }
    // VD: cuerpo y tracto de salida
    if (inRVb) return septO ? 6 : 13;
    // infundíbulo: por delante (θ 105° a 170°) la cavidad del VD sigue sobre el anillo tricuspídeo hasta el TSVD,
    // sin pared entre el cuerpo y el tracto de salida
    if (th > 105 && th < 175 && z >= ZR && z < g.ZbS + 1.2) {
      const ext = 2.0 * sm((th - 105) / 20) * (1 - sm((th - 160) / 15)), Hx = rvH(g, th, Math.min(z, ZR - 0.05));
      const zTop = ZR + ext;
      if (z < zTop && Hx > 0.04 && r > inner && r < inner + Hx * (1 - 0.35 * sm((z - ZR) / Math.max(0.3, ext)))) return septO ? 6 : 13;
    }
    const dR = dPoly(p, g.rvot), rR = (g.rvotR[plIdx] + (g.rvotR[plIdx + 1] - g.rvotR[plIdx]) * cl01(plT)) * (plIdx === 0 ? Math.sqrt(cl01(plT / 0.45)) : 1);
    const pastPV = (plIdx === g.rvot.length - 2 && plT > 1) || (plIdx === 0 && plT < 0);
    if (dR < rR && !pastPV) return septO ? 6 : 13;
    // arteria pulmonar
    const pp = sub(p, g.Cpv), sP = dot(pp, g.paD);
    if (sP > -0.1 && !HIDE.pa) {
      const dP = Math.min(sP < 3.6 ? len(sub(pp, mul(g.paD, sP))) : 1e9, dSeg(p, g.lpa[0], g.lpa[1]) + 0.25, dSeg(p, g.rpa[0], g.rpa[1]) + 0.3);
      if (sP > 0 && dP < 1.12) return 17;
      if (dP < 1.32) return 11;
    }
    if (dR < rR + g.trv && !pastPV) return 7;
    // aurícula izquierda (comunica con el VI solo por el anillo mitral)
    const sIA = (x - g.iasM[0]) * g.iasN[0] + (y - g.iasM[1]) * g.iasN[1];
    // tabique interauricular: 2 mm, con la fosa oval más delgada (1 mm)
    const fo = Math.hypot(y - g.fo[1], z - g.fo[2]) < 0.75, tIA = fo ? 0.075 : 0.11;
    const eL = sIA > tIA ? atr(p, g.Cla, g.la, g.Cm, g.Ram, -1, 0) : 9;
    const inMVr = Math.hypot(x - g.Cm[0], y - g.Cm[1]) < g.Ram && z > Zb - 0.02 && z < Zb + 0.6;
    if ((eL < 1 && z > Zb + 0.12) || inMVr) return 14;
    const sL = dot(sub(p, g.laa0), g.laaD);
    let dRaa = 1e9, rRaa = 0;
    { const sR = dot(sub(p, g.raa0), g.raaD); if (!HIDE.raa && sR > -0.3 && sR < 2.6) { dRaa = len(sub(sub(p, g.raa0), mul(g.raaD, sR))); rRaa = 0.95 - 0.55 * cl01(sR / 2.6); if (dRaa < rRaa && sR > 0) return 15; } }
    let dLaa = 1e9, rLaa = 0;
    if (!HIDE.laa && sL > -0.3 && Math.abs(p[2] - g.laaP[1][2]) < 3) {
      let sAcc = 0, sB = 0;
      for (let i = 0; i < 3; i++) {
        const A = g.laaP[i], B = g.laaP[i + 1], AB = sub(B, A), L2 = dot(AB, AB), L = Math.sqrt(L2);
        let t = dot(sub(p, A), AB) / L2; if (i === 0 && t < 0) { sAcc += L; continue; } t = cl01(t);
        const dd = len(sub(p, add(A, mul(AB, t)))); if (dd < dLaa) { dLaa = dd; sB = sAcc + t * L; } sAcc += L;
      }
      // perfil: cuello 1,1 cm, cuerpo 1,4 cm, punta roma
      rLaa = sB < 0.9 ? 0.55 + 0.15 * sm(sB / 0.9) : sB < 1.75 ? 0.7 - 0.12 * sm((sB - 0.9) / 0.85) : 0.58 - 0.3 * sm((sB - 1.75) / 0.6);
      if (dLaa < rLaa) return 14;
    }
    // aurícula derecha (comunica con el VD solo por el anillo tricuspídeo)
    const eR = sIA < -tIA ? atr(p, g.Cra, g.ra, g.Ct, g.Rt, 1, 0, 1) : 9;
    const inTVr = Math.hypot(x - g.Ct[0], y - g.Ct[1]) < g.Rt && z > ZR - 0.02 && z < ZR + 0.6;
    if ((eR < 1 && z > ZR + 0.12) || inTVr) return 15;
    if (Math.abs(sIA) <= tIA && ((z > Zb + 0.12 && atr(p, g.Cla, g.la, g.Cm, g.Ram, -1, 0) < 1) || (z > ZR + 0.12 && atr(p, g.Cra, g.ra, g.Ct, g.Rt, 1, 0, 1) < 1))) return 23;
    // venas
    let dPV = 1e9; if (!HIDE.pv) for (const v of g.pvs) dPV = Math.min(dPV, dSeg(p, v[0], v[1]));
    if (dPV < 0.55) return 18;
    const dI = SUBV ? Math.min(dIvc(p, g), HIDE.svc ? 9 : dSeg(p, g.svc0, g.svcS) - 0.85, dTap(p, g.hvP[0], g.hvP[1], 0.5, 0.36), dTap(p, g.hvP[1], g.hvP[2], 0.36, 0.2), dTap(p, g.hv2[0], g.hv2[1], 0.45, 0.33), dTap(p, g.hv2[1], g.hv2[2], 0.33, 0.18), dTap(p, g.hvm[0], g.hvm[1], 0.5, 0.36), dTap(p, g.hvm[1], g.hvm[2], 0.36, 0.2))
      : Math.min(dSeg(p, g.ivc0, g.ivcS) - g.ivcR, dSeg(p, g.svc0, g.svcS) - 0.85);
    if (dI < 0 && !HIDE.vc) return 19;
    const dPo = SUBV && !HIDE.vc ? dSeg(p, g.pvh[0], g.pvh[1]) - 0.4 : 9;
    if (dPo < 0) return 19;
    const dD = dSeg(p, g.dao0, g.dao1);
    if (dD < 0.88) return 20;
    const dC = dPoly(p, g.cs);
    // entre el seno coronario y la aurícula izquierda queda siempre pared auricular: sin ella, en 2 cámaras el seno se
    // fundía con la aurícula y parecía una orejuela (salvo en el corte que recorre el seno a lo largo, HIDE.csl)
    if (dC < 0.4 && !HIDE.csl && sIA > -tIA && z > Zb - 0.05 && atr(p, g.Cla, g.la, g.Cm, g.Ram, -1, 0.14) < 1) return 10;
    if (dC < 0.4) return 21;
    // miocardio
    if (inLVo) return 6;
    if (z > -0.1 && th > TA - 9 && th < TB + 9 && z < ZR + 0.24) {
      const tw = g.trv * sm((z + 0.3) / 0.9);
      if (r > inner - 0.02 && r < inner + H + tw) return 7;
    }
    if (dIn < g.trv && r > inner - 0.02) return 7;
    // paredes auriculares y vasculares
    if (atr(p, g.Cla, g.la, g.Cm, g.Ram, -1, 0.2) < 1 && z > Zb - 0.05 && sIA > -tIA) return 10;
    if (atr(p, g.Cra, g.ra, g.Ct, g.Rt, 1, 0.2, 1) < 1 && z > ZR - 0.05 && sIA < tIA) return 10;
    if (dLaa < rLaa + 0.15 || dRaa < rRaa + 0.15) return 10;
    if (dPV < 0.7 || (dI < 0.16 && !HIDE.vc) || dC < 0.52 || dPo < 0.2) return 10;
    if (dD < 1.02) return 11;
    // pericardio sobre los ventrículos y grasa alrededor de aurículas y grandes vasos
    if (z < Zb + 0.35) {
      if (z <= 0) { const w0 = wt + PER, wa = (wt * 1.15) + PER; if ((r * r) / (w0 * w0) + (z * z) / (wa * wa) < 1) return 4; }
      else if (r < inner + PER) return 4;
    }
    if (z > -0.1 && th > TA - 14 && th < TB + 14 && z < ZR + 0.45 && r < inner + H + g.trv + PER) return 4;
    if (dIn < g.trv + PER) return 4;
    if (atr(p, g.Cla, g.la, g.Cm, g.Ram, -1, 0.45) < 1 || atr(p, g.Cra, g.ra, g.Ct, g.Rt, 1, 0.45, 1) < 1) return 5;
    return 0;
  }

  // ---------- válvulas: superficies regladas desde el anillo ----------
  function valveDef(C, ax, R, o, leaf, opt) {
    const t0 = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u1 = nrm(cross(ax, t0)), u2 = cross(ax, u1);
    return { C, ax, R, o, leaf, u1, u2, ...opt };
  }
  function valves(g, S) {
    const zb = x => g.ZbS + (g.ZbL - g.ZbS) * cl01(0.5 + x / 4);
    const Cm3 = [g.Cm[0], g.Cm[1], (zb(g.Cm[0]))];
    const toAo = Math.atan2(g.Ca0[1] - g.Cm[1], g.Ca0[0] - g.Cm[0]) / D2R;
    // el plano del anillo mitral se toma perpendicular a z; las bisagras siguen la altura local del anillo (silla)
    const mv = { C: Cm3, ax: [0, 0, -1], R: g.Ram, o: S.omv, u1: [1, 0, 0], u2: [0, 1, 0], hz: zb, cd: 0.55, kap: 0.12, shift: mul(dirXY(toAo + 180), 0.4), rOut: 0.32, bow: 0.22,
      cl: { t0: toAo * D2R, s1: Math.sin(70 * D2R), h: 0.92 * g.Ram, w: dirXY(toAo + 90), d: dirXY(toAo), c: 0.4 }, wall: 12,
      leaf: [{ a0: toAo - 70, a1: toAo + 70, L: 2.2, Le: 0.85, rOut: 0.04, pw: 0.3 }, { a0: toAo + 70, a1: toAo + 290, L: 1.5, Le: 0.6, rOut: -0.12 }], key: 'omv' };
    mv.clLine = []; for (let q = -6; q <= 6; q++) { const sg = q / 6, u = Math.abs(sg), K = add(add(add(mv.C, mv.shift), mul(mv.cl.w, sg * mv.cl.h)), mul(mv.cl.d, mv.cl.c * u * u));
      K[2] = zb(mv.C[0]) - mv.cd * (1 - 0.45 * u * u); mv.clLine.push(K); }
    const tvC = g.Ct, toLV = Math.atan2(-tvC[1], -tvC[0]) / D2R;
    const tv = { C: tvC, ax: [0, 0, -1], R: g.Rt, o: S.otv, u1: [1, 0, 0], u2: [0, 1, 0], hz: x => g.zbR(x), cd: 0.5, kap: 0.12, shift: [0, 0, 0], rOut: 0.06, bow: 0.18, wall: 13,
      leaf: [{ a0: toLV - 55, a1: toLV + 60, L: 1.5, Le: 0.6 }, { a0: toLV + 60, a1: toLV + 185, L: 2.0, Le: 0.7 }, { a0: toLV + 185, a1: toLV + 305, L: 1.45, Le: 0.6 }], key: 'otv' };
    // aórtica: velo coronario derecho hacia delante (hacia el TSVD); no coronario hacia atrás y a la derecha (junto al
    // tabique interauricular), izquierdo hacia atrás y a la izquierda; ambos posteriores descansan sobre
    // la cortina mitroaórtica. Las bisagras forman una corona: nadir en el anillo, comisuras ~1,6 cm más arriba, en la unión sinotubular.
    const av = valveDef(g.Ca0, g.ua, 1.08, S.oav, [], { cd: 0.7, crown: 1.8, drop: 0.4, coap: 0.45, kap: 0.0, shift: [0, 0, 0], rOut: -0.2, bow: 0.16, key: 'oav', rh: aoR });
    { const v = dirXY(170), fA = Math.atan2(dot(v, av.u2), dot(v, av.u1)) / D2R;
      av.leaf = [0, 120, 240].map(k => ({ a0: fA + k - 59, a1: fA + k + 59, L: 1.25, Le: 1.0 })); }
    const pv = valveDef(g.Cpv, g.paD, 1.0, S.opv, [30, 150, 270].map(a => ({ a0: a + 2, a1: a + 118, L: 1.0, Le: 0.7 })), { cd: 0.58, crown: 0.9, drop: 0.25, coap: 0.35, kap: 0.0, shift: [0, 0, 0], rOut: 0.05, bow: 0.08, key: 'opv' });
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
            const h = add(V.C, mul(rad, V.R)); h[2] = V.hz(h[0]); const L = lf.Le + (lf.L - lf.Le) * Math.pow(Math.sin(Math.PI * f), lf.pw || 0.7);
            let ro = r0; for (let n = 0; n < 9; n++) { const dop = nrm(add(V.ax, mul(rad, ro)));
              if (ok(lab3r(g, add(add(h, mul(dop, L)), mul(rad, 0.4)))) && ok(lab3r(g, add(add(h, mul(dop, L * 0.55)), mul(rad, 0.3))))) break; ro -= 0.09; }
            roA.push(ro); }
          roA = roA.map((_, i) => { let m = 0, n = 0; for (let k = Math.max(0, i - 3); k <= Math.min(nu - 1, i + 3); k++) { m += roA[k]; n++; } return m / n; });
        }
        for (let i = 0; i < nu; i++) {
          const f = i / (nu - 1), phi = (lf.a0 + (lf.a1 - lf.a0) * f) * D2R;
          const rad = add(mul(V.u1, Math.cos(phi)), mul(V.u2, Math.sin(phi)));
          const cr = V.crown ? V.crown * (1 - Math.sin(Math.PI * f)) : 0;
          let h = add(V.C, mul(rad, V.rh ? V.rh(cr) * 0.98 : V.R)); if (V.hz) h[2] = V.hz(h[0]); if (cr) h = add(h, mul(V.ax, cr));
          // semilunares: el borde libre cerca de la comisura queda casi a la altura de la comisura
          let K = add(add(add(V.C, mul(V.ax, V.cd + (V.rh ? 0.55 * cr : 0))), mul(rad, V.R * V.kap)), V.shift);
          if (V.hz) K[2] = V.hz(V.C[0]) + V.ax[2] * V.cd;
          // mitral: los velos no cierran en un punto sino a lo largo de una línea curva de comisura a comisura, cóncava
          // hacia el velo anterior; cada bisagra cierra frente a su proyección sobre esa línea, y hacia las comisuras
          // la tienda es más baja. En eje corto la válvula cerrada se ve entonces como una línea y no como un anillo.
          if (V.cl) { const sn = Math.sin(phi - V.cl.t0), u = cl01(Math.abs(sn) / V.cl.s1), t = Math.sign(sn) * u * V.cl.h;
            K = add(add(add(V.C, V.shift), mul(V.cl.w, t)), mul(V.cl.d, V.cl.c * u * u));
            K[2] = V.hz(V.C[0]) + V.ax[2] * V.cd * (1 - 0.45 * u * u); }
          const L = V.rh ? len(sub(K, h)) * 1.03 : lf.Le + (lf.L - lf.Le) * Math.pow(Math.sin(Math.PI * f), lf.pw || 0.7);
          const dc = nrm(sub(K, h)), dop = nrm(add(V.ax, mul(rad, roA ? roA[i] : lf.rOut != null ? lf.rOut : V.rOut)));
          const d = nrm(mix(dc, dop, V.o));
          const bowD = mul(V.ax, -V.bow * (1 - V.o));
          const row = [];
          // velos auriculoventriculares cerrados: lo que sobra de velo más allá del punto de cierre baja hacia el ápex,
          // apoyado contra el velo opuesto (zona de coaptación), en vez de cruzarse con él
          const sK = V.rh ? 1e9 : len(sub(K, h)) * 0.97 + (L - len(sub(K, h)) * 0.97) * V.o, d2 = nrm(mix(V.ax, d, V.o));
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
      ch.push([add(pm.tip, mul(nrm(sub(tip, pm.tip)), 0.15)), tip, 'omv']);
    }
    const lpF = lvPolar(g, Math.cos(222 * D2R) * 5, Math.sin(222 * D2R) * 5, g.ZbR - 3.2);
    const rF = lpF.rc + lpF.wt + rvH(g, 222, g.ZbR - 3.2) * 0.8, tvPM = [Math.cos(222 * D2R) * rF, Math.sin(222 * D2R) * rF, g.ZbR - 3.2];
    // de las cuerdas tricuspídeas se ve solo el tramo vecino al velo: enteras, en la vista de entrada del VD forman una barra
    for (const gr of tv.grids) for (const i of [3, 7, 11]) { const tip = gr.P[i][gr.nv - 1]; ch.push([mix(tvPM, tip, 0.6), tip, 'otv']); }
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
    const g = REF, apex = [0.3, 0.1, -0.7];
    const through = (o, e0, P) => { const a = nrm(sub(P, o)); const e = nrm(sub(e0, mul(a, dot(e0, a)))); return { o, a, e }; };
    const atria = mix(g.Cla0, g.Cra0, 0.5);
    const oAp = add(apex, [0, 0, -1.9]);
    let p;
    switch (id) {
      case 'a4c': p = through(oAp, dirXY(20), add(atria, [0, 0, -2.5])); p.depth = 17; break;
      // A4C enfocada en el VD (Mukherjee 2025): ápex del VI en el vértice del sector, eje del haz llevado hacia el VD y
      // plano rotado hasta el mayor diámetro basal del VD sin acortar su eje largo (12° desde el plano de ambos anillos, conservando la aurícula izquierda)
      case 'a4crv': { const m3 = [g.Cm[0], g.Cm[1], g.ZbS], e0 = nrm(sub(m3, g.Ct));
        p = through(oAp, e0, add(mix(g.Ct, m3, 0.42), [0, 0, -2.0])); p.e = rotAx(p.e, p.a, -12 * D2R); p.depth = 16; p.hide = { pv: 1 }; break; }
      // A4C con angulación posterior (Mitchell 2019): el plano baja hacia la cara inferior hasta el surco
      // auriculoventricular; desaparece la mitral y aparece el seno coronario a lo largo, hasta la AD. El plano pasa
      // 2 mm por detrás del eje del seno en telediástole: como el surco sube hacia el ápex en sístole, el seno sigue
      // dentro del corte todo el ciclo y la aurícula izquierda queda fuera
      case 'a4ccs': { const b = basePose('a4c'), t = mix(mix(g.cs[1], g.cs[4], 0.5), mix(g.cs[2], g.cs[3], 0.5), 0.55);
        // el transductor queda 0,8 cm por delante del ápex: el plano cruza el eje del VI a media altura y la cavidad no se
        // cierra contra la pared inferior en sístole
        p = through(add(b.o, [0, 0.8, 0]), sub(g.cs[1], g.cs[4]), add(mix(t, add(atria, [0, 0, -2.5]), KCS), [0, -0.27, 0])); p.depth = 17; p.hide = { pv: 1, pm: 1, csl: 1 }; break; }
      case 'a5c': {
        // 5 cámaras: desde el 4C se rota ~12° y se inclina el haz hacia anterior hasta que el plano pasa por el centro de la
        // válvula aórtica, a la altura de la coaptación: el canal se ve con todo su diámetro, con los dos velos y la
        // aorta ascendente en el centro, y quedan a los lados la AI (bajo el velo anterior mitral) y la AD
        const b = basePose('a4c'), e0 = rotAx(b.e, b.a, 12 * D2R), Pt = add(g.Ca0, mul(g.ua, 0.8));
        const t4 = add(atria, [0, 0, -2.5]);
        p = through(oAp, e0, add(Pt, mul(e0, dot(sub(t4, Pt), e0))));
        // el plano pasa 3,5 mm por detrás del centro de la válvula: el canal conserva casi todo su diámetro y entra algo más de la
        // aurícula izquierda, que en este corazón queda por detrás y por fuera de la raíz
        { let n5 = nrm(cross(p.e, p.a)); if (dot(n5, sub(g.Cla0, Pt)) < 0) n5 = mul(n5, -1); const P2 = add(Pt, mul(n5, 0.35));
          p = through(oAp, e0, add(P2, mul(e0, dot(sub(t4, P2), e0)))); }
        p.depth = 16; p.hide = { vc: 1, pa: 1 }; break; }
      case 'a2c': p = through(oAp, dirXY(90), add(g.Cla0, [0, 0, -1.5])); p.depth = 17; p.hide = { pa: 1 }; break;
      case 'a3c': p = through(oAp, dirXY(140), mix(add(g.Ca0, mul(g.ua, 1.5)), g.Cla0, 0.5)); p.depth = 17; p.hide = { pv: 1, rv: 1 }; break;
      case 'plax': {
        // el haz entra por el borde esternal; la imagen se gira ~10° (base más profunda) para que la raíz aórtica quede
        // casi horizontal, en línea con el septo, como en el PLAX estándar
        const a0 = dirXY(-40), e0 = [0, 0, 1], t = -10 * D2R, a = nrm(sub(mul(a0, Math.cos(t)), mul(e0, Math.sin(t)))), e = nrm(add(mul(e0, Math.cos(t)), mul(a0, Math.sin(t))));
        const c = [0, 0, 7.0]; p = { o: sub(c, mul(a, 8.3)), a, e, hide: { pv: 1 } }; p.depth = 16; break; }
      case 'psaxmv': case 'psaxpm': case 'psaxap': {
        // eje corto mitral: el plano queda bajo el anillo mitral en todo el ciclo (la base baja ~1,4 cm en sístole) y se
        // inclina hacia el lado derecho, donde el anillo tricuspídeo es más apical y baja más: así se ven los velos
        // mitrales abiertos en diástole y cerrados en sístole, sin entrar en las aurículas
        const mv = id === 'psaxmv', z = mv ? 6.2 : id === 'psaxpm' ? 3.7 : 1.7, a = mv ? nrm(add(dirXY(-40), [0, 0, 0.08])) : dirXY(-40), c = [0, 0, z];
        const e0 = mv ? add(dirXY(50), [0, 0, 0.2]) : dirXY(50), e = nrm(sub(e0, mul(a, dot(e0, a))));
        p = { o: sub(c, mul(a, id === 'psaxap' ? 6.0 : 7.3)), a, e }; p.depth = 14; if (mv) p.hide = { tv: 1 }; break;
      }
      case 'psaxav': {
        const n = g.ua, c = add(g.Ca0, mul(n, 0.8)); // a la altura de la coaptación: signo de Mercedes con tres líneas
        let a = dirXY(-40); a = nrm(sub(a, mul(n, dot(a, n))));
        const e = nrm(cross(n, a)); const e2 = dot(e, dirXY(50)) > 0 ? e : mul(e, -1);
        // el plano se rota ~30° sobre el haz para que entren a la vez la tricúspide, el TSVD, la válvula pulmonar y el tronco
        const pv = sub(c, mul(a, 6.3)), e3 = rotAx(e2, a, 26 * D2R), a3 = a;
        p = { o: sub(pv, mul(a3, 0.3)), a: a3, e: e3 }; p.depth = 13; p.hide = { vc: 1, pv: 1, laa: 1 }; break;
      }
      // paraesternal del tracto de entrada del VD (foco en tricúspide): transductor un espacio intercostal más abajo que
      // el eje corto medio, con el haz dirigido hacia la tricúspide en un plano que contiene el eje de entrada del VD.
      // El anillo se desplaza dentro del plano: se ven VD, válvula y AD en todo el ciclo, y el chorro tricuspídeo queda
      // a unos 55° del haz (el Doppler continuo lo subestima; la mejor alineación sigue siendo la apical).
      // Se rota 8° y se inclina 3,5° desde el plano que pasa por el centro del anillo, para no perder la cavidad del VD en sístole.
      // El eje corto puro con foco en la tricúspide no sirve en este modelo: el anillo sale del corte en sístole.
      case 'rvin': { const b = basePose('psaxpm');
        // el transductor queda 1,8 cm más medial y el plano pasa 2 mm por dentro del centro tricuspídeo: así no roza el septo
        // en sístole y el VD se ve como una sola cámara triangular en todo el ciclo
        p = through(add(b.o, [-1.8, 0, -1.2]), [0, 0, 1], add(g.Ct, [-0.2, 0, -1.2]));
        const pv = add(p.o, mul(p.a, 0.3)), e = rotAx(p.e, p.a, 8 * D2R), a = rotAx(p.a, e, 3.5 * D2R);
        p = { o: sub(pv, mul(a, 0.3)), a, e }; p.depth = 13; p.hide = { vc: 1, pv: 1, laa: 1 }; break; }
      // eje corto de grandes vasos con foco en la pulmonar: desde el plano aórtico, 5° de inclinación y el haz angulado 20°
      // hacia la pulmonar; quedan al centro el tracto de salida del VD, la válvula y el tronco hasta la bifurcación
      case 'psaxpa': { const b = basePose('psaxav'), pv = add(b.o, mul(b.a, 0.3)), t = -20 * D2R;
        let a = rotAx(b.a, b.e, -5 * D2R), e = b.e; const n = nrm(cross(e, a)); a = rotAx(a, n, t); e = rotAx(e, n, t);
        p = { o: sub(pv, mul(a, 0.3)), a, e }; p.depth = 13; p.hide = { vc: 1, pv: 1, laa: 1 }; break; }
      case 'sc4c': {
        const b4 = basePose('a4c'), n4 = nrm(cross(b4.e, b4.a));
        let a = nrm([0.718, 0.261, 0.363]); a = nrm(sub(a, mul(n4, dot(a, n4))));
        let e = nrm(cross(n4, a)); if (e[2] > 0) e = mul(e, -1);
        const c = [-1.2, -0.6, 5.2];
        p = { o: sub(c, mul(a, 10.8)), a, e, sub: true, hide: { pv: 1 } }; p.depth = 17; break;
      }
      case 'ivc': {
        const d = nrm(sub(g.ivc1, g.ivc0)), c = add(g.ivc0, mul(d, 1.5));
        let a = nrm([0.77, -0.16, 0.62]); a = nrm(sub(a, mul(d, dot(a, d))));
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
    const Cm3 = [g.Cm[0], g.Cm[1], (g.ZbS + g.ZbL) / 2];
    const f = [
      { t: 'jet', reg: 'lv', p0: add(Cm3, [0.05, -0.05, -1.25]), dir: nrm([0.12, -0.1, -1]), key: 'mit', sc: 1, w: 0.35 + 0.7 * g.S.omv, len: 3.5, rc: 1 },
      { t: 'jet', reg: 'la', p0: add(Cm3, [0, 0, 0.55]), dir: [0, 0, -1], key: 'mit', sc: 0.6, w: 1.0, len: 0.5, rc: 2.5 },
      // TSVI y TSVD: flujo en tapón (pf, radio de la luz; dp, tramo bajo la válvula con la velocidad completa), para que el
      // Doppler pulsado a 0,5–1 cm de la válvula mida la velocidad con que se calcula el volumen sistólico
      { t: 'jet', reg: 'lv', p0: g.Ca0, dir: g.ua, key: 'lvot', sc: 1, w: 0.9, len: 1, rc: 4, pf: 1.02, dp: 1.0 },
      { t: 'jet', reg: 'ao', p0: g.Ca0, dir: g.ua, key: 'av', sc: 1, w: 1.4, len: 9, rc: 1 },
      { t: 'jet', reg: 'rv', p0: add(g.Ct, [0.2, 0, -0.8]), dir: nrm([0.35, -0.05, -1]), key: 'tri', sc: 1, w: 0.3 + 0.65 * g.S.otv, len: 4, rc: 1 },
      { t: 'jet', reg: 'ra', p0: add(g.Ct, [0, 0, 0.5]), dir: [0, 0, -1], key: 'tri', sc: 1, w: 1.2, len: 0.5, rc: 3.5 },
      // insuficiencia tricuspídea central: vuelve por el eje de entrada del VD (el mismo del llenado, en sentido contrario)
      { t: 'jet', reg: 'ra', p0: g.Ct, dir: nrm([-0.35, 0.05, 1]), key: 'tr', sc: 1, w: 0.2, len: 1.6, rc: 0.5 },
      { t: 'jet', reg: 'rv', p0: g.Cpv, dir: g.paD, key: 'pa', sc: 1, w: 1.0, len: 1, rc: 4.5, pf: 1.0, dp: 0.8 },
      { t: 'tube', reg: 'pa', cl: [g.Cpv, g.Bpa, g.lpa[1]], r: 1.1, key: 'pa', sc: 1 },
      { t: 'tube', reg: 'pa', cl: g.rpa, r: 0.85, key: 'pa', sc: 0.8 },
      { t: 'tube', reg: 'ivc', cl: [g.ivc1, g.ivc0, g.Cra], r: g.ivcR, key: 'hep', sc: 0.9 },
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
    const cortes = (C, R, zf) => {
      const o = []; let pp = null, dp = 0;
      for (let i = 0; i <= 72; i++) {
        const t = i * 5 * D2R, x = C[0] + R * Math.cos(t), y = C[1] + R * Math.sin(t), p = [x, y, zf(x)], d = dot(sub(p, P.o), P.n);
        if (pp && (dp < 0) !== (d < 0)) o.push(mix(pp, p, dp / (dp - d)));
        pp = p; dp = d;
      }
      return o;
    };
    const zb = x => g.ZbS + (g.ZbL - g.ZbS) * cl01(0.5 + x / 4);
    V.tissue = [];
    const anillos = [];   // { c: punto 3D del corte, n: nombre, lat: 1 si es el lado libre del tricuspídeo }
    if (ax) {
      const apx = to2(P, [0, 0, 0.4]);
      const fuente = (c, key, k, u) => { if (k > 0.02) V.tissue.push({ h: to2(P, c), u: u || uz, key, k, ax }); };
      for (const c of cortes(g.Cm, g.Ram, zb)) {
        // del lado septal manda la velocidad septal y del lado lateral la lateral; en 2C y 3C queda la mezcla
        const al = Math.atan2(c[1] - g.Cm[1], c[0] - g.Cm[0]) / D2R, dl = Math.abs(((al + 20 + 540) % 360) - 180), f = cl01((100 - dl) / 40);
        fuente(c, 'vL', f); fuente(c, 'vS', 1 - f);
        const q = ((al - 160 + 540) % 360) - 180;   // ángulo desde el punto septal del anillo
        anillos.push({ c, al, n: Math.abs(q) < 60 ? 'Anillo septal' : Math.abs(q) > 120 ? 'Anillo lateral' : q < 0 ? 'Anillo anterior' : 'Anillo inferior' });
      }
      if (!P.hide.rv) for (const c of cortes(g.Ct, g.Rt, g.zbR)) {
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
      const zED = a.lat ? L0 - 0.85 : L0, h = to2(P, [a.c[0], a.c[1], zED]), C2 = to2(P, a.lat ? [g.Ct[0], g.Ct[1], zED] : [g.Cm[0], g.Cm[1], zED]);
      let pe = [ax[1], -ax[0]]; if ((h[0] - C2[0]) * pe[0] + (h[1] - C2[1]) * pe[1] < 0) pe = [-pe[0], -pe[1]];
      const s = a.n === 'Anillo septal' ? 0.5 : 0.65;
      return to3(P, h[0] - ax[0] * 0.35 + pe[0] * s, h[1] - ax[1] * 0.35 + pe[1] * s);
    };
    for (const a of anillos) a.p = enPared(a);
    // cursor de modo M del TAPSE: fijo en el espacio, por el borde lateral del anillo tricuspídeo de fin de diástole y un
    // poco hacia dentro, para que cruce el anillo durante todo el ciclo aunque este se achique en sístole
    for (const a of anillos) if (a.lat) { const k = 1.62 / g.Rt, zED = L0 - 0.85, cE = [-2.25 - 1.62 + (a.c[0] - g.Ct[0]) * k, g.Ct[1] + (a.c[1] - g.Ct[1]) * k, zED];
      const h = to2(P, cE), C2 = to2(P, [-2.25 - 1.62, g.Ct[1], zED]), u = [C2[0] - h[0], C2[1] - h[1]], un = Math.hypot(u[0], u[1]) || 1;
      a.pm = to3(P, h[0] + u[0] / un * 0.22, h[1] + u[1] / un * 0.22); }
    V.valves = [];
    for (const v of g.valves) { const d = dot(sub(v.C, P.o), P.n); if (Math.abs(d) < 1.2) V.valves.push({ p: to2(P, v.C), key: v.key }); }
    // posiciones sugeridas para el cursor: solo las que caen cerca del plano
    const near = (p3, tol = 0.6) => Math.abs(dot(sub(p3, P.o), P.n)) < tol;
    const pr = { m: [], pw: [], cw: [], tdi: [] };
    const push = (k, n, p3, tol) => { if (near(p3, tol)) { const q = to2(P, p3); if (q[1] > 0.5 && q[1] < V.depth && Math.abs(Math.atan2(q[0], q[1])) < 40 * D2R) pr[k].push({ n, p: q }); } };
    const Cm3 = [g.Cm[0], g.Cm[1], (g.ZbS + g.ZbL) / 2], mvTip = add(Cm3, [0.05, 0, -1.1]);
    push('pw', 'Puntas mitrales', mvTip, 0.9); push('pw', 'Tracto de salida VI', sub(g.Ca0, mul(g.ua, 0.6)), 0.8);
    push('pw', 'Válvula tricúspide', add(g.Ct, [0.2, 0, -0.7]), 0.9); push('pw', 'Tracto de salida VD', sub(g.Cpv, mul(sub(g.rvot[4], g.rvot[3]), 0.3)), 0.9);
    if (!P.hide.pv) { push('pw', 'Vena pulmonar', mix(g.pvs[0][0], g.pvs[0][1], 0.15), 0.6); push('pw', 'Vena pulmonar', mix(g.pvs[2][0], g.pvs[2][1], 0.15), 0.6); }
    push('pw', 'Vena cava inferior', mix(g.ivc0, g.ivc1, 0.25), 0.7); push('pw', 'Vena hepática', mix(g.hv[0], g.hv[1], 0.4), 0.5);
    push('cw', 'Válvula aórtica', add(g.Ca0, mul(g.ua, 0.6)), 0.8); push('cw', 'Válvula mitral', mvTip, 0.9); push('cw', 'Válvula tricúspide', g.Ct, 0.9); push('cw', 'Válvula pulmonar', add(g.Cpv, mul(g.paD, 0.6)), 0.9);
    push('m', 'Valva mitral', add(Cm3, [-0.2, 0.15, -0.4]), 0.9); push('m', 'VI a nivel de cuerdas', [0, 0, 0.63 * L0], 1.2);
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
    const zb = x => g.ZbS + (g.ZbL - g.ZbS) * cl01(0.5 + x / 4);
    const hingeA = [g.Cm[0] - g.Ram * dot(dirXY(0), P.e) , 0, 0];
    // bisagras: intersección del anillo con el plano
    let best = [], prev = null;
    for (let k = 0; k <= 360; k += 2) {
      const d = dirXY(k), h = [g.Cm[0] + g.Ram * d[0], g.Cm[1] + g.Ram * d[1], 0]; h[2] = zb(h[0]);
      const s = dot(sub(h, P.o), P.n);
      if (prev && Math.sign(s) !== Math.sign(prev.s)) best.push(mix(prev.h, h, prev.s / (prev.s - s)));
      prev = { h, s };
    }
    if (best.length < 2) return null;
    const A2 = to2(P, [0, 0, 0]), m2 = mix(to2(P, best[0]), to2(P, best[1]), 0.5);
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

  return { view, pose, PLANES, SEG, LB, geom, lab3, iso, labelGrid, volume, disks, simpson, planeMask, to2, to3, BODY };
})();
