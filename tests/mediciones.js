// Prueba de mediciones. No necesita instalar nada: `node tests/mediciones.js` desde la carpeta del proyecto.
// Mide sobre la imagen igual que lo haría quien usa la consola (cursor sugerido, envolvente del Doppler, bordes del
// modo M) y compara con el valor que declara la tabla de referencia. Si lo medido se aleja más que la tolerancia, falla:
// así un cambio de anatomía, de un plano o del motor no puede desajustar en silencio lo que el simulador enseña a medir.
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
// lienzo mínimo: el motor solo lo usa para sus texturas; las consultas de la prueba son analíticas
const lienzo = () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }), putImageData() {}, createPattern: () => ({}), imageSmoothingEnabled: false }) });
const sb = { console, Math, performance: { now: () => Date.now() }, document: { createElement: lienzo } };
sb.window = sb; sb.globalThis = sb; const ctx = vm.createContext(sb);
for (const f of ['hcdata.js', 'phys.js', 'views.js', 'engine.js', 'model4d.js', 'ref.js']) vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8'), ctx, { filename: f });
vm.runInContext('globalThis.M = { PHYS, HEART4D, REFS, ENGINE }', ctx);
const { PHYS, HEART4D, REFS, ENGINE } = sb.M;
const fc = +(process.argv.find(a => /^--fc=/.test(a)) || '--fc=68').slice(5);   // `--fc=80` repite la prueba a otra frecuencia
PHYS.P.resp = false; PHYS.P.hr = fc; ENGINE.init();

const TOL = 0.10;   // tolerancia declarada: 10 % del valor de la tabla
// Desviaciones conocidas (id → motivo): se muestran y no detienen la prueba; si una vuelve a quedar dentro de la
// tolerancia, la prueba pide quitarla de aquí.
const CONOCIDAS = {
  ai: 'la aurícula del modelo es más plana de adelante hacia atrás que lo que declara la tabla; corregirlo pide rehacer su forma'
};

const C = PHYS.cyc(), T = C.T, P = PHYS.P, D = REFS.doppler();
const argmax = a => { let im = 0; for (let i = 0; i < C.n; i++) if (a[i] > a[im]) im = i; return im * PHYS.DT; };
const tD = argmax(C.k.mit), tS = argmax(C.k.lvot);
// cursor sugerido, tomado como en la consola: en diástole para el llenado y el tejido, en sístole para la eyección
function cursor(id, modo, nombre) {
  const sis = /tracto|aórt|pulmonar|aorta|arteria/i.test(nombre), V = HEART4D.view(PHYS.state(sis ? tS : tD), id, {});
  const p = V.presets[modo].find(q => q.n === nombre); if (!p) return null;
  return { th: Math.atan2(p.p[0], p.p[1]), r: Math.hypot(p.p[0], p.p[1]) };
}
const cuadros = {};   // un latido por corte, compartido entre mediciones
function latido(id, dt) {
  const k = id + ':' + dt; if (cuadros[k]) return cuadros[k];
  const a = []; for (let t = T; t < 2 * T - 1e-9; t += dt) { const S = PHYS.state(t); a.push({ t: t - T, S, Sp: PHYS.state(t - 0.004), V: HEART4D.view(S, id, {}) }); }
  return cuadros[k] = a;
}
// envolvente del espectro en un latido, con los mismos parámetros que usa la consola
function envolvente(id, modo, nombre) {
  const c = cursor(id, modo, nombre); if (!c) return null;
  const snyq = modo === 'cw' ? 5.6 : modo === 'tdi' ? 0.28 : Math.min(0.1647 / Math.max(0.02, c.r / 100), 1.4);
  const par = { snyq, base: 0, angle: 0, wall: modo === 'cw' ? 0.12 : 0.06, sgain: -12, gate: 0.4, depth: HEART4D.pose(id).depth };
  const dt = 1 / 160, out = new Float32Array(262), pos = [], neg = [];
  for (const f of latido(id, dt)) { ENGINE.spectral(modo, f.V, f.S, f.Sp, c.th, c.r, par, 262, out); pos.push(out.envP); neg.push(-out.envN); }
  return { pos, neg, dt };
}
const maximo = a => a.reduce((m, v) => v > m ? v : m, 0);
const itv = (a, dt) => a.reduce((s, v) => s + Math.max(0, v), 0) * dt * 100;
// máximos locales de una envolvente, separados al menos 60 ms y sobre una fracción del mayor
function picos(a, dt, frac) {
  const n = Math.round(0.03 / dt), sep = Math.round(0.06 / dt), mx = maximo(a), pk = [];
  for (let i = n; i < a.length - n; i++) { const v = a[i]; if (v > frac * mx && v >= maximo(a.slice(i - n, i + n + 1))) { if (!pk.length || i - pk[pk.length - 1] > sep) pk.push(i); else if (v > a[pk[pk.length - 1]]) pk[pk.length - 1] = i; } }
  return pk;
}
// perfil a lo largo de un cursor: tramos de sangre (por cavidad) y de tejido (por material)
function perfil(V, th, prof) {
  const dx = Math.sin(th), dy = Math.cos(th), segs = []; let cur = null;
  for (let r = 0.5; r < prof; r += 0.01) { const m = V.lab(r * dx, r * dy); if (!cur || cur.m !== m) { cur = { m, a: r, b: r + 0.01 }; segs.push(cur); } else cur.b = r + 0.01; }
  return segs;
}
// tramo de una cavidad a lo largo del cursor, sin contar estructuras finas que lo cruzan (cuerdas, velos)
function tramo(segs, cav) {
  const s = segs.filter(x => x.m === 'b_' + cav && x.b - x.a > 0.05); if (!s.length) return null;
  return { a: s[0].a, b: s[s.length - 1].b, largo: s[s.length - 1].b - s[0].a, i: segs.indexOf(s[0]), j: segs.indexOf(s[s.length - 1]) };
}

const filas = [];
const fila = (id, nombre, medido, tabla, unidad, donde) => filas.push({ id, nombre, medido, tabla, unidad, donde });

// ---------- Doppler ----------
{ const e = envolvente('a4c', 'pw', 'Puntas mitrales'), pk = picos(e.pos, e.dt, 0.25);
  const iA = pk[pk.length - 1], iE = pk.slice(0, -1).reduce((b, i) => e.pos[i] > e.pos[b] ? i : b, pk[0]);
  fila('E', 'Onda E mitral', e.pos[iE], D.E, 'm/s', 'pulsado en puntas mitrales, 4 cámaras');
  fila('A', 'Onda A mitral', e.pos[iA], D.A, 'm/s', 'pulsado en puntas mitrales, 4 cámaras'); }
for (const [id, n] of [['a5c', '5 cámaras'], ['a3c', '3 cámaras']]) {
  const e = envolvente(id, 'pw', 'Tracto de salida VI');
  fila('itv_' + id, 'ITV del tracto de salida', itv(e.neg, e.dt), D.vti, 'cm', 'pulsado en el tracto de salida, ' + n); }
{ const e = envolvente('a3c', 'cw', 'Válvula aórtica'); fila('ao', 'Velocidad aórtica máxima', maximo(e.neg), P.avpk, 'm/s', 'continuo en 3 cámaras'); }
{ const e = envolvente('psaxpa', 'cw', 'Válvula pulmonar'); fila('pulm', 'Velocidad pulmonar máxima', maximo(e.neg), P.papk, 'm/s', 'continuo en eje corto con foco en la pulmonar'); }
for (const [id, n] of [['a4c', '4 cámaras'], ['a4crv', '4 cámaras enfocada en el VD']]) {
  const e = envolvente(id, 'cw', 'Válvula tricúspide'); fila('it_' + id, 'Insuficiencia tricuspídea', maximo(e.neg), P.trv, 'm/s', 'continuo en ' + n); }
for (const [nombre, ref, id] of [['Anillo septal', D.eS, 'eS'], ['Anillo lateral', D.eL, 'eL']]) {
  const e = envolvente('a4c', 'tdi', nombre), pk = picos(e.neg, e.dt, 0.15);
  fila(id, 'e′ ' + nombre.split(' ')[1], pk.length >= 2 ? e.neg[pk[pk.length - 2]] * 100 : NaN, ref, 'cm/s', 'tisular en 4 cámaras'); }
for (const [id, n] of [['a4c', '4 cámaras'], ['a4crv', '4 cámaras enfocada en el VD']]) {
  const e = envolvente(id, 'tdi', 'Anillo tricuspídeo lateral'); fila('sp_' + id, 'S′ tricuspídeo', maximo(e.pos) * 100, D.sR, 'cm/s', 'tisular en ' + n); }

// ---------- modo M y 2D ----------
{ const c = cursor('plax', 'm', 'VI a nivel de cuerdas'), prof = HEART4D.pose('plax').depth;
  let dd = null, ds = null;
  for (const f of latido('plax', 0.02)) {
    const segs = perfil(f.V, c.th, prof), lv = tramo(segs, 'lv'); if (!lv) continue;
    if (!dd || lv.largo > dd.lv.largo) dd = { lv, segs }; if (!ds || lv.largo < ds.lv.largo) ds = { lv, segs };
  }
  fila('lvidd', 'Diámetro diastólico VI', dd.lv.largo, P.lvidd, 'cm', 'modo M en eje largo, a nivel de cuerdas');
  fila('lvids', 'Diámetro sistólico VI', ds.lv.largo, P.lvids, 'cm', 'modo M en eje largo, a nivel de cuerdas');
  const sep = dd.segs[dd.lv.i - 1], pp = dd.segs[dd.lv.j + 1];
  fila('septo', 'Septum en diástole', sep && sep.m === 'myo' ? sep.b - sep.a : NaN, P.ivsd, 'cm', 'modo M en eje largo');
  fila('pp', 'Pared posterior en diástole', pp && pp.m === 'myo' ? pp.b - pp.a : NaN, P.pwd, 'cm', 'modo M en eje largo'); }
{ const c = cursor('plax', 'm', 'Raíz aórtica'), prof = HEART4D.pose('plax').depth; let mx = 0;
  for (const f of latido('plax', 0.02)) { const la = tramo(perfil(f.V, c.th, prof), 'la'); if (la && la.largo > mx) mx = la.largo; }
  fila('ai', 'Aurícula izquierda anteroposterior', mx, P.laMax, 'cm', 'modo M en eje largo, a nivel de la raíz aórtica'); }
for (const [id, n] of [['a4c', '4 cámaras'], ['a4crv', '4 cámaras enfocada en el VD']]) {
  // TAPSE: recorrido del borde del anillo, donde termina la cavidad del VD a lo largo del cursor
  const c = cursor(id, 'm', 'Anillo tricuspídeo lateral'), prof = HEART4D.pose(id).depth; let lo = 1e9, hi = -1e9;
  for (const f of latido(id, 0.02)) { const rv = tramo(perfil(f.V, c.th, prof), 'rv'); if (rv) { if (rv.b < lo) lo = rv.b; if (rv.b > hi) hi = rv.b; } }
  fila('tapse_' + id, 'TAPSE', (hi - lo) * 10, P.tapse * 10, 'mm', 'modo M en ' + n); }

// ---------- informe ----------
const f1 = (x, u) => !isFinite(x) ? 'sin medir' : (u === 'mm' || u === 'cm/s' || u === 'cm' && x > 10 ? x.toFixed(1) : x.toFixed(2)).replace('.', ',');
let fallas = 0;
console.log('Mediciones sobre la imagen comparadas con la tabla, a ' + P.hr + ' por minuto (tolerancia ' + TOL * 100 + ' %)\n');
for (const r of filas) {
  const dif = (r.medido - r.tabla) / r.tabla, fuera = !(Math.abs(dif) <= TOL), con = CONOCIDAS[r.id];
  let marca = '  bien   ';
  if (fuera && con) marca = '  aviso  '; else if (fuera) { marca = '  FALLA  '; fallas++; } else if (con) { marca = '  FALLA  '; fallas++; }
  console.log(marca + (r.nombre + ': ').padEnd(38) + (f1(r.medido, r.unidad) + ' ' + r.unidad).padEnd(12) + ' tabla ' + (f1(r.tabla, r.unidad) + ' ' + r.unidad).padEnd(12) +
    (isFinite(dif) ? ((dif >= 0 ? '+' : '−') + Math.abs(dif * 100).toFixed(0) + ' %').padEnd(7) : '       ') + r.donde +
    (fuera && con ? ' (conocida: ' + con + ')' : !fuera && con ? ' (ya está dentro de la tolerancia: quitar de CONOCIDAS)' : ''));
}
console.log(fallas ? '\n' + fallas + ' medición(es) fuera de la tolerancia' : '\nSin fallas');
process.exit(fallas ? 1 : 0);
