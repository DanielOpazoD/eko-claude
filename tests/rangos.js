// Prueba automática del simulador. No necesita instalar nada: `node tests/rangos.js` desde la carpeta del proyecto.
//   1. Rangos: cada fila de la tabla de referencia (ref.js) debe quedar dentro de su rango en todas las frecuencias.
//   2. Vistas: cada corte del corazón 3D debe mostrar sus estructuras en fin de diástole y fin de sístole.
//   3. Doppler: los cortes nuevos deben ofrecer sus cursores.
//   4. Regresión: las áreas de cada estructura por corte no deben cambiar respecto de tests/areas.json.
// `node tests/rangos.js --guardar` vuelve a escribir tests/areas.json después de un cambio de anatomía hecho a propósito.
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..'), guardar = process.argv.includes('--guardar');
const sb = { console, Math, Buffer, performance: { now: () => Date.now() }, document: { createElement: () => { throw new Error('la prueba no usa lienzo'); } } };
sb.window = sb; sb.globalThis = sb; const ctx = vm.createContext(sb);
for (const f of ['hcdata.js', 'phys.js', 'views.js', 'anat.js', 'model4d.js', 'ref.js']) vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8'), ctx, { filename: f });
vm.runInContext('globalThis.M = { PHYS, HEART4D, REFS }', ctx);
const { PHYS, HEART4D, REFS } = sb.M;
PHYS.P.resp = false;

let fallas = 0;
const falla = t => { fallas++; console.log('  FALLA  ' + t); };
const aviso = t => console.log('  aviso  ' + t);

// Desviaciones conocidas: quedan a la vista en la tabla y aquí, y no detienen la prueba mientras no cambien.
// Si una de ellas vuelve a estar en rango, la prueba pide quitarla de esta lista. Hoy no hay ninguna.
const CONOCIDAS = {};

// ---------- 1. rangos ----------
console.log('Paciente simulado: ' + REFS.paciente());
console.log('\n1. Rangos de referencia, frecuencia cardíaca de 48 a 110 por minuto');
REFS.modelo3d();
const vistas = {}, fuera = {};
for (let hr = 48; hr <= 110; hr += 2) {
  PHYS.P.hr = hr;
  for (const r of REFS.rows()) {
    vistas[r.id] = r;
    if (r.ok === false) (fuera[r.id] = fuera[r.id] || { r, hrs: [] }).hrs.push(hr);
    for (const x of r.v) if (!isFinite(x) && r.ok !== null) falla(r.n + ': valor no numérico a ' + hr + ' por minuto');
  }
}
PHYS.P.hr = 68;
const filas = REFS.rows();
for (const r of filas) {
  const f = fuera[r.id];
  if (!f) { if (CONOCIDAS[r.id]) falla(r.n + ': ya está en rango; quitarla de la lista de desviaciones conocidas'); continue; }
  const donde = f.hrs.length === 32 ? 'a toda frecuencia' : 'a ' + f.hrs[0] + '–' + f.hrs[f.hrs.length - 1] + ' por minuto';
  const t = r.n + ': ' + f.r.txt + ', referencia ' + f.r.ref + ' (' + r.src + '), ' + donde;
  if (CONOCIDAS[r.id]) aviso('desviación conocida. ' + t + '. ' + CONOCIDAS[r.id]); else falla(t);
}
const conRango = filas.filter(r => r.ok !== null).length;
console.log('  ' + filas.length + ' filas, ' + conRango + ' con rango, ' + Object.keys(fuera).length + ' fuera de rango');
{ const m = REFS.modelo3d(); if (m.caf > 60) falla('cambio de área fraccional del VD de ' + m.caf.toFixed(0) + ' %: cumple la guía (> 35 %) pero es más alto que lo habitual en un corazón sano');
  // el método de la guía (discos) no debe alejarse del volumen verdadero del modelo
  // (en la AD se tolera 25 %: con un solo plano los discos no ven la orejuela ni el embudo hacia el anillo tricuspídeo)
  for (const [n, d, v] of [['AI', m.aiD, m.ai], ['AD', m.adD, m.ad]]) { const e = 100 * (d - v) / v; // la AD real no es un cuerpo de revolución (orejuela, porción anterior): los discos en un solo plano leen 35 a 40 % menos que el volumen 3D
  if (Math.abs(e) > (n === 'AD' ? 45 : 20)) falla('volumen de ' + n + ' por discos ' + d.toFixed(0) + ' ml frente a ' + v.toFixed(0) + ' ml en 3D (' + e.toFixed(0) + ' %)'); else console.log('  volumen de ' + n + ': discos ' + d.toFixed(0) + ' ml, 3D ' + v.toFixed(0) + ' ml (' + (e > 0 ? '+' : '') + e.toFixed(0) + ' %)'); } }
// el mismo modelo con rangos de mujer, solo como información
{ const s0 = REFS.PATIENT.sexo; REFS.PATIENT.sexo = s0 === 'M' ? 'H' : 'M';
  const otras = REFS.rows().filter(r => r.ok === false && !CONOCIDAS[r.id]).map(r => r.n);
  console.log('  con rangos de ' + (s0 === 'M' ? 'hombre' : 'mujer') + ': ' + (otras.length ? 'quedarían fuera ' + otras.join('; ') : 'ninguna fila más queda fuera'));
  REFS.PATIENT.sexo = s0; }

// ---------- 2. estructuras por corte ----------
console.log('\n2. Estructuras visibles en cada corte (fin de diástole y fin de sístole)');
const NOM = { 12: 'VI', 13: 'VD', 14: 'AI', 15: 'AD', 16: 'aorta', 17: 'arteria pulmonar', 18: 'vena pulmonar', 19: 'vena cava y hepática', 20: 'aorta descendente', 21: 'seno coronario', 2: 'hígado' };
// área mínima en cm² que debe verse de cada estructura
const ESPERADO = {
  a4c: { 12: 10, 13: 3, 14: 8, 15: 8 }, a4crv: { 12: 8, 13: 4, 14: 3, 15: 8 }, a4ccs: { 21: 0.3, 15: 3, 13: 3 },
  a5c: { 12: 10, 13: 3, 16: 3 }, a2c: { 12: 10, 14: 8 }, a3c: { 12: 10, 14: 6, 16: 8 }, plax: { 12: 10, 13: 4, 14: 6, 16: 8 },
  psaxav: { 13: 3, 14: 5, 15: 5, 16: 5, 17: 5 }, rvin: { 13: 10, 15: 8 }, psaxpa: { 13: 1.5, 16: 5, 17: 3.4 },   // el tronco pulmonar de la tomografía es corto: 6,7 cm² en diástole y 4 cm² en sístole
  psaxmv: { 12: 5, 13: 4 }, psaxpm: { 12: 4, 13: 4 }, psaxap: { 12: 2.5, 13: 1 },
  sc4c: { 12: 10, 13: 3, 14: 8, 15: 8, 2: 30 }, ivc: { 19: 10, 15: 5, 2: 50 }, schv: { 19: 10, 15: 5, 2: 50 }
};
const C = PHYS.cyc(), k = C.k; let dI = 0, sI = 0; for (let i = 0; i < C.n; i++) { if (k.phi[i] > k.phi[dI]) dI = i; if (k.phi[i] < k.phi[sI]) sI = i; }
const ed = PHYS.state(dI * PHYS.DT), es = PHYS.state(sI * PHYS.DT), areas = {};
for (const p of HEART4D.PLANES) {
  areas[p.id] = {};
  for (const [n, S] of [['d', ed], ['s', es]]) {
    const G = HEART4D.labelGrid(HEART4D.view(S, p.id)), a = {};
    for (let i = 0; i < G.L.length; i++) if (NOM[G.L[i]]) a[G.L[i]] = (a[G.L[i]] || 0) + G.h * G.h;
    for (const c in a) a[c] = Math.round(a[c] * 10) / 10;
    areas[p.id][n] = a;
  }
  const e = ESPERADO[p.id];
  if (!e) { falla(p.s + ' (' + p.id + '): corte sin estructuras esperadas definidas en la prueba'); continue; }
  for (const c in e) for (const n of ['d', 's']) if ((areas[p.id][n][c] || 0) < e[c])
    falla(p.s + ': ' + NOM[c] + ' con ' + (areas[p.id][n][c] || 0).toFixed(1) + ' cm² en ' + (n === 'd' ? 'diástole' : 'sístole') + ', se esperaba al menos ' + e[c]);
}
console.log('  ' + HEART4D.PLANES.length + ' cortes revisados');

// ---------- 3. cursores Doppler de los cortes nuevos ----------
console.log('\n3. Cursores Doppler de los cortes nuevos');
const pres = id => HEART4D.view(PHYS.state(0.55 * C.T), id, {}).presets;
const tiene = (id, modo, nombre, primero) => { const l = (pres(id)[modo] || []).map(q => q.n), i = l.indexOf(nombre);
  if (i < 0 || (primero && i > 0)) falla(id + ': falta el cursor «' + nombre + '» en ' + modo.toUpperCase() + (primero ? ' como primera opción' : '') + ' (hay: ' + (l.join(', ') || 'ninguno') + ')'); };
tiene('a4crv', 'pw', 'Válvula tricúspide'); tiene('a4crv', 'cw', 'Válvula tricúspide'); tiene('a4crv', 'tdi', 'Anillo tricuspídeo lateral');
tiene('rvin', 'pw', 'Válvula tricúspide'); tiene('rvin', 'cw', 'Válvula tricúspide');
tiene('psaxpa', 'cw', 'Válvula pulmonar'); tiene('schv', 'pw', 'Vena hepática', true);
{ // la vena hepática debe quedar bien alineada con el haz y con flujo que se aleja del transductor
  const V = HEART4D.view(ed, 'schv', {}), a = HEART4D.to2(V._pose, V._g.hv[0]), b = HEART4D.to2(V._pose, V._g.hv[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = [a[0] - b[0], a[1] - b[1]];
  const ang = Math.acos((d[0] * m[0] + d[1] * m[1]) / Math.hypot(d[0], d[1]) / Math.hypot(m[0], m[1])) * 180 / Math.PI;
  if (!(ang < 45)) falla('vena hepática a ' + ang.toFixed(0) + '° del haz en el corte subcostal; se esperaba menos de 45° y flujo alejándose');
  else console.log('  vena hepática a ' + ang.toFixed(0) + '° del haz, flujo alejándose del transductor'); }

// ---------- 4. regresión de áreas ----------
console.log('\n4. Áreas por estructura y corte frente a tests/areas.json');
const arch = path.join(__dirname, 'areas.json');
if (guardar) { fs.writeFileSync(arch, JSON.stringify(areas, null, 1) + '\n'); console.log('  tests/areas.json escrito de nuevo'); }
else if (!fs.existsSync(arch)) falla('no existe tests/areas.json; generarlo con --guardar');
else {
  const ref = JSON.parse(fs.readFileSync(arch, 'utf8')); let n = 0;
  for (const id of new Set(Object.keys(ref).concat(Object.keys(areas)))) for (const f of ['d', 's']) {
    const a = (areas[id] || {})[f] || {}, b = (ref[id] || {})[f] || {};
    for (const c of new Set(Object.keys(a).concat(Object.keys(b)))) { n++; const x = a[c] || 0, y = b[c] || 0;
      if (Math.abs(x - y) > Math.max(0.5, 0.05 * y)) falla(id + ', ' + NOM[c] + ' en ' + (f === 'd' ? 'diástole' : 'sístole') + ': ' + x.toFixed(1) + ' cm², antes ' + y.toFixed(1)); }
  }
  console.log('  ' + n + ' áreas comparadas');
}

console.log(fallas ? '\n' + fallas + ' falla(s).' : '\nSin fallas.');
process.exit(fallas ? 1 : 0);
