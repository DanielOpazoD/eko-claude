// Prueba por vista del simulador: `node tests/vistas.js` desde la carpeta del proyecto. No instala nada.
// Recorre los 16 cortes en ocho fases del ciclo y mide sobre el mismo mapa de estructuras que usa la imagen.
// Cada bloque corresponde a un punto del plan de mejoras de la auditoría por vista:
//   1. Unión del VD con la AD en el anillo tricuspídeo (4 cámaras y 4 cámaras enfocada en el VD).
//   2. Tracto de salida del VI abierto en todo el ciclo y velo anterior mitral separado del septo en el llenado.
//   3. VD como una sola cavidad en paraesternal largo.
//   4. Válvulas visibles en los ejes cortos.
//   5. Eje corto mitral sin aurícula y sin colapso del VD.
//   6. Músculos papilares unidos a la pared.
//   7. Aurícula izquierda, venas pulmonares y aorta descendente.
//   8. Vena cava inferior y venas hepáticas.
//   9. Cuatro cámaras con seno coronario: el VI sigue a la vista.
//  10. Estructuras esperadas presentes en las ocho fases de cada corte.
// `node tests/vistas.js --tabla` imprime además las medidas fase por fase.
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..'), tabla = process.argv.includes('--tabla');
const sb = { console, Math, Buffer, performance: { now: () => Date.now() }, document: { createElement: () => { throw new Error('la prueba no usa lienzo'); } } };
sb.window = sb; sb.globalThis = sb; const ctx = vm.createContext(sb);
for (const f of ['hcdata.js', 'phys.js', 'views.js', 'anat.js', 'model4d.js', 'ref.js']) vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8'), ctx, { filename: f });
vm.runInContext('globalThis.M = { PHYS, HEART4D, REFS }', ctx);
const { PHYS, HEART4D } = sb.M;
PHYS.P.resp = false; PHYS.P.hr = 68;
const T = PHYS.cyc().T, A0 = { ang: 0, slide: 0, tilt: 0, rot: 0 };
const FASES = [0.03, 0.12, 0.22, 0.32, 0.40, 0.55, 0.75, 0.95];

let fallas = 0;
const falla = t => { fallas++; console.log('  FALLA  ' + t); };
const f1 = v => v.toFixed(1).replace('.', ','), f2 = v => v.toFixed(2).replace('.', ',');
const linea = (t) => { if (tabla) console.log('         ' + t); };

// ---------- utilidades sobre el mapa de estructuras ----------
function mapa(id, t, conVelos) {
  const S = PHYS.state(t), V = HEART4D.view(S, id, A0), G0 = HEART4D.labelGrid(V), G = { L: Uint8Array.from(G0.L), nx: G0.nx, ny: G0.ny, Xm: G0.Xm, h: G0.h, V, S };
  if (conVelos) { // velos y cuerdas pintados como obstáculo (99)
    const marca = (x, y, r) => { const i0 = Math.round((x + G.Xm) / G.h), j0 = Math.round(y / G.h), rr = Math.ceil(r / G.h); for (let dj = -rr; dj <= rr; dj++) for (let di = -rr; di <= rr; di++) { const i = i0 + di, j = j0 + dj; if (i >= 0 && j >= 0 && i < G.nx && j < G.ny && (di * di + dj * dj) * G.h * G.h <= r * r + 1e-9) G.L[j * G.nx + i] = 99; } };
    for (const s of V.shapes) if ((s.m === 'valve' || s.m === 'chord') && s.pts) { const r = s.k === 'l' ? Math.max(G.h * 0.6, (s.w || 0.1) / 2) : G.h * 0.6, P = s.k === 'p' ? s.pts.concat([s.pts[0]]) : s.pts;
      for (let q = 0; q + 1 < P.length; q++) { const a = P[q], b = P[q + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (G.h * 0.5))); for (let k = 0; k <= n; k++) marca(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, r); } }
  }
  G.at = (x, y) => { const i = Math.round((x + G.Xm) / G.h), j = Math.round(y / G.h); return i < 0 || j < 0 || i >= G.nx || j >= G.ny ? -1 : G.L[j * G.nx + i]; };
  return G;
}
const celdas = (G, f) => { const o = []; for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) if (f(G.L[j * G.nx + i])) o.push([-G.Xm + i * G.h, j * G.h]); return o; };
const area = (G, l) => { let n = 0; for (let q = 0; q < G.L.length; q++) if (G.L[q] === l) n++; return n * G.h * G.h; };
// celdas de a que tienen una celda de b a no más de 1 + hueco celdas
function frontera(G, a, b, hueco = 0) { const o = [], r = 1 + hueco;
  for (let j = r; j < G.ny - r; j++) for (let i = r; i < G.nx - r; i++) { if (G.L[j * G.nx + i] !== a) continue; let ok = false; for (let dj = -r; dj <= r && !ok; dj++) for (let di = -r; di <= r; di++) if (G.L[(j + dj) * G.nx + i + di] === b) { ok = true; break; } if (ok) o.push([-G.Xm + i * G.h, j * G.h]); }
  return o; }
// eje principal de un conjunto de puntos
function eje(P) { let mx = 0, my = 0; for (const p of P) { mx += p[0]; my += p[1]; } mx /= P.length; my /= P.length; let a = 0, b = 0, c = 0; for (const p of P) { const x = p[0] - mx, y = p[1] - my; a += x * x; b += x * y; c += y * y; }
  const th = 0.5 * Math.atan2(2 * b, a - c), u = [Math.cos(th), Math.sin(th)]; let lo = 1e9, hi = -1e9; for (const p of P) { const t = (p[0] - mx) * u[0] + (p[1] - my) * u[1]; lo = Math.min(lo, t); hi = Math.max(hi, t); }
  return { c: [mx, my], u, n: [-u[1], u[0]], len: hi - lo }; }
// largo del tramo continuo de la estructura l que pasa por c (o lo más cerca, hasta `busca` cm) a lo largo de u
function tramo(G, c, u, l, busca = 0.6) { const st = G.h * 0.5; let t0 = null;
  for (let off = 0; off <= busca && t0 === null; off += st) for (const s of [1, -1]) if (G.at(c[0] + s * off * u[0], c[1] + s * off * u[1]) === l) { t0 = s * off; break; }
  if (t0 === null) return 0; let a = t0, b = t0; while (G.at(c[0] + (a - st) * u[0], c[1] + (a - st) * u[1]) === l) a -= st; while (G.at(c[0] + (b + st) * u[0], c[1] + (b + st) * u[1]) === l) b += st; return b - a + st; }
// componentes conexas de una estructura: lista de { a: área, q: celdas } de mayor a menor
function partes(G, l) { const visto = new Uint8Array(G.nx * G.ny), out = [];
  for (let q = 0; q < G.L.length; q++) { if (G.L[q] !== l || visto[q]) continue; const pila = [q], qs = []; visto[q] = 1;
    while (pila.length) { const p = pila.pop(); qs.push(p); const i = p % G.nx, j = (p / G.nx) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= G.nx || jj >= G.ny) continue; const r = jj * G.nx + ii; if (G.L[r] === l && !visto[r]) { visto[r] = 1; pila.push(r); } } }
    out.push({ a: qs.length * G.h * G.h, q: qs }); }
  return out.sort((a, b) => b.a - a.a); }
// ¿alguna celda de la componente toca (a no más de r celdas) la estructura l?
function toca(G, parte, l, r = 1) { for (const p of parte.q) { const i = p % G.nx, j = (p / G.nx) | 0; for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < G.nx && jj < G.ny && G.L[jj * G.nx + ii] === l) return true; } } return false; }
const velos = (G, vk, lf) => G.V.shapes.filter(s => s.m === 'valve' && s.vk === vk && (lf == null || s.lf === lf));
const largoVelos = sh => { let L = 0; for (const s of sh) if (s.k === 'l') for (let q = 0; q + 1 < s.pts.length; q++) L += Math.hypot(s.pts[q + 1][0] - s.pts[q][0], s.pts[q + 1][1] - s.pts[q][1]); return L; };

// ---------- 1. unión del VD con la AD ----------
console.log('1. Unión del VD con la AD en el anillo tricuspídeo');
for (const id of ['a4c', 'a4crv']) { let peor = 0, fil = [];
  for (const ph of FASES) { const G = mapa(id, ph * T), I = frontera(G, 13, 15, 2);
    if (I.length < 4) { falla(id + ', fase ' + f2(ph) + ': el VD y la AD no se tocan en el anillo'); continue; }
    const p = eje(I); let n = p.n; const vc = eje(celdas(G, c => c === 13)); if ((vc.c[0] - p.c[0]) * n[0] + (vc.c[1] - p.c[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const wv = tramo(G, [p.c[0] + 0.5 * n[0], p.c[1] + 0.5 * n[1]], p.u, 13), wa = tramo(G, [p.c[0] - 0.5 * n[0], p.c[1] - 0.5 * n[1]], p.u, 15), d = Math.abs(wa - wv);
    peor = Math.max(peor, d); fil.push(f2(ph) + ': VD ' + f1(wv) + ' AD ' + f1(wa));
    // en el corazón de la tomografía la base del VD es más ancha que la AD junto al anillo: 1,1 a 1,3 cm de diferencia en fin de diástole
    if (d > 1.4) falla(id + ', fase ' + f2(ph) + ': a 0,5 cm del anillo el VD mide ' + f1(wv) + ' cm y la AD ' + f1(wa) + ' cm (diferencia máxima aceptada 1,4 cm)');
    if (wv < 1.8) falla(id + ', fase ' + f2(ph) + ': base del VD de ' + f1(wv) + ' cm junto al anillo (mínimo 1,8)'); }
  console.log('  ' + id + ': diferencia máxima de ancho entre VD y AD junto al anillo ' + f1(peor) + ' cm'); linea(fil.join(' | ')); }

// ---------- 2. tracto de salida del VI ----------
console.log('\n2. Tracto de salida del VI');
function canal(id, ph, conVelos) { const G0 = mapa(id, ph * T, false), G = conVelos ? mapa(id, ph * T, true) : G0, I = frontera(G0, 12, 16);
  if (I.length < 4) return null; const p = eje(I); let n = p.n; const lv = eje(celdas(G0, c => c === 12)); if ((lv.c[0] - p.c[0]) * n[0] + (lv.c[1] - p.c[1]) * n[1] < 0) n = [-n[0], -n[1]];
  let mn = 9; for (let d = 0.2; d <= 1.51; d += 0.1) mn = Math.min(mn, tramo(G, [p.c[0] + d * n[0], p.c[1] + d * n[1]], p.u, 12)); return mn; }
// separación del punto E: distancia de la punta del velo anterior mitral (su punto más alejado de la AI) al miocardio
function sepE(id, ph) { const G = mapa(id, ph * T), sh = velos(G, 'omv', 0).filter(s => s.k === 'l'), ai = celdas(G, c => c === 14); if (!sh.length || !ai.length) return null;
  const c = eje(ai).c; let tip = null, far = -1; for (const s of sh) for (const q of s.pts) { const d = Math.hypot(q[0] - c[0], q[1] - c[1]); if (d > far) { far = d; tip = q; } }
  let mn = 9; for (const m of celdas(G, c => c === 6)) { const d = Math.hypot(m[0] - tip[0], m[1] - tip[1]); if (d < mn) mn = d; }
  return mn; }
for (const id of ['plax', 'a3c', 'a5c']) { let mnS = 9, mnT = 9, fil = [];
  for (const ph of [0.03, 0.08, 0.12, 0.18, 0.22, 0.28, 0.32, 0.40, 0.46, 0.55, 0.75, 0.95]) { const sv = canal(id, ph, false), sis = ph >= 0.08 && ph <= 0.40;
    if (sv == null) { falla(id + ', fase ' + f2(ph) + ': el VI no comunica con la aorta'); continue; }
    // con este método el corazón de la tomografía mide 1,8 cm en fin de diástole: se acepta que el canal se angoste hasta 0,3 cm en sístole
    mnT = Math.min(mnT, sv); if (sv < 1.5) falla(id + ', fase ' + f2(ph) + ': canal de salida de ' + f1(sv) + ' cm sin contar los velos (mínimo 1,5)');
    if (sis) { const cv = canal(id, ph, true); mnS = Math.min(mnS, cv); fil.push(f2(ph) + ': ' + f1(cv)); if (cv < 1.45) falla(id + ', fase ' + f2(ph) + ': en sístole los velos dejan un canal de ' + f2(cv) + ' cm (mínimo 1,45)'); } }
  let eMin = 9, eMax = 0; for (const ph of [0.52, 0.55, 0.58]) { const e = sepE(id, ph); if (e == null) continue; eMin = Math.min(eMin, e); eMax = Math.max(eMax, e); }
  if (eMin < 9) { if (eMin < 0.3) falla(id + ': el velo anterior mitral abierto queda a ' + f2(eMin) + ' cm del septo (mínimo 0,3)'); // la separación del punto E se mide en eje largo; en 5 cámaras el plano pasa por el centro de la válvula aórtica y corta
    // el velo anterior más cerca de la comisura, donde el borde queda algo más lejos del septo: ahí el máximo es 1,3 cm
    const eMax = id === 'a5c' ? 1.3 : 0.9;
    if (eMin > eMax) falla(id + ': el velo anterior mitral abierto queda a ' + f2(eMin) + ' cm del septo (máximo ' + f1(eMax) + ': más es separación aumentada del punto E)'); }
  console.log('  ' + id + ': canal mínimo ' + f1(mnT) + ' cm en el ciclo, ' + f1(mnS) + ' cm en sístole con los velos' + (eMin < 9 ? '; velo anterior abierto a ' + f1(eMin) + ' cm del septo' : '')); linea(fil.join(' | ')); }

// ---------- 3. VD en paraesternal largo ----------
console.log('\n3. VD en paraesternal largo');
{ let mnA = 99, mxA = 0; for (const ph of FASES) { const G = mapa('plax', ph * T), c = partes(G, 13), tot = c.reduce((s, x) => s + x.a, 0);
    if (!c.length) { falla('plax, fase ' + f2(ph) + ': no se ve el VD'); continue; }
    if (c[0].a < 0.97 * tot) falla('plax, fase ' + f2(ph) + ': el VD aparece partido en ' + c.length + ' cavidades (' + c.map(x => f1(x.a)).join(' y ') + ' cm²)');
    mnA = Math.min(mnA, tot); mxA = Math.max(mxA, tot); }
  if (mnA < 5) falla('plax: el VD baja a ' + f1(mnA) + ' cm² (mínimo 5)');
  console.log('  plax: una sola cavidad, de ' + f1(mxA) + ' a ' + f1(mnA) + ' cm²'); }

// ---------- 4. válvulas en los ejes cortos ----------
console.log('4. Válvulas en los ejes cortos');
{ const cuenta = (id, vk) => FASES.map(ph => velos(mapa(id, ph * T), vk).length > 0);
  const n = a => a.filter(Boolean).length, fases = a => FASES.filter((_, i) => a[i]).map(f2).join(' ');
  // aórtica cerrada: tres líneas que llegan al centro (signo de Mercedes) en diástole
  { const ao = cuenta('psaxav', 'oav'), pu = cuenta('psaxav', 'opv'), tr = cuenta('psaxav', 'otv');
    linea('psaxav: aórtica en ' + fases(ao) + '; pulmonar en ' + fases(pu) + '; tricúspide en ' + fases(tr));
    if (n(ao) < 7) falla('psaxav: la válvula aórtica se ve en ' + n(ao) + ' de 8 fases, se esperaban al menos 7');
    if (n(pu) < 7) falla('psaxav: la válvula pulmonar se ve en ' + n(pu) + ' de 8 fases, se esperaban al menos 7');
    if (n(tr) < 3) falla('psaxav: la válvula tricúspide se ve en ' + n(tr) + ' de 8 fases, se esperaban al menos 3');
    for (const ph of [0.75, 0.95]) { const G = mapa('psaxav', ph * T), C = celdas(G, c => c === 16); if (!C.length) { falla('psaxav, fase ' + f2(ph) + ': sin aorta'); continue; }
      const c = eje(C).c, R = Math.sqrt(C.length * G.h * G.h / Math.PI); let cerca = 0;
      const hojas = new Set(); for (const s of velos(G, 'oav')) { let dmin = 9; for (const q of s.pts) dmin = Math.min(dmin, Math.hypot(q[0] - c[0], q[1] - c[1])); if (dmin < 0.45 * R) { cerca++; hojas.add(s.lf); } }
      linea('psaxav ' + f2(ph) + ': ' + hojas.size + ' velos aórticos llegan al centro');
      if (hojas.size < 2) falla('psaxav, fase ' + f2(ph) + ': la válvula aórtica cerrada no forma la Y (velos que llegan al centro: ' + hojas.size + ')'); } }
  { const pu = cuenta('psaxpa', 'opv'); linea('psaxpa: pulmonar en ' + fases(pu)); if (n(pu) < 7) falla('psaxpa: la válvula pulmonar se ve en ' + n(pu) + ' de 8 fases'); }
  // mitral en eje corto: velos a la vista en todo el ciclo; abierta en el llenado (boca de pez) y cerrada en sístole
  { const mi = cuenta('psaxmv', 'omv'); linea('psaxmv: mitral en ' + fases(mi)); if (n(mi) < 6) falla('psaxmv: los velos mitrales se ven en ' + n(mi) + ' de 8 fases, se esperaban al menos 6');
    const ancho = ph => { const G = mapa('psaxmv', ph * T), P = []; for (const s of velos(G, 'omv')) for (const q of s.pts) P.push(q); if (P.length < 4) return 0; const e = eje(P); let lo = 1e9, hi = -1e9; for (const q of P) { const t = (q[0] - e.c[0]) * e.n[0] + (q[1] - e.c[1]) * e.n[1]; lo = Math.min(lo, t); hi = Math.max(hi, t); } return hi - lo; };
    const ab = ancho(0.55), ce = ancho(0.32); linea('psaxmv: apertura de la boca mitral ' + f1(ab) + ' cm en llenado y ' + f1(ce) + ' cm en sístole');
    if (ab < 1.5) falla('psaxmv: la boca mitral abre ' + f1(ab) + ' cm en el llenado, se esperaba al menos 1,5');
    if (ce > 0.6 * ab) falla('psaxmv: la mitral no se ve cerrada en sístole (' + f1(ce) + ' cm contra ' + f1(ab) + ' en llenado)'); }
}

// ---------- 5. eje corto mitral: sin aurícula y sin colapso del VD ----------
console.log('5. Planos de eje corto');
for (const id of ['psaxmv', 'psaxpm', 'psaxap']) { let au = 0, lo = 1e9, hi = 0;
  for (const ph of FASES) { const G = mapa(id, ph * T), tot = [12, 13, 14, 15].reduce((a, l) => a + area(G, l), 0), a = (area(G, 14) + area(G, 15)) / tot; au = Math.max(au, a);
    const v = area(G, 13); lo = Math.min(lo, v); hi = Math.max(hi, v); if (area(G, 12) < 1.5) falla(id + ', fase ' + f2(ph) + ': casi no se ve cavidad del VI'); }
  const cambio = hi > 0 ? (hi - lo) / hi : 0;
  console.log('  ' + id + ': aurícula hasta ' + Math.round(au * 100) + ' % de la sangre a la vista; VD de ' + f1(hi) + ' a ' + f1(lo) + ' cm² (cambio ' + Math.round(cambio * 100) + ' %)');
  if (au > 0.05) falla(id + ': aparece aurícula en el corte (' + Math.round(au * 100) + ' % de la sangre a la vista, tope 5 %)');
  if (id !== 'psaxap' && cambio > 0.5) falla(id + ': el área del VD cambia ' + Math.round(cambio * 100) + ' % en el ciclo, tope 50 %'); }

// ---------- 6. músculos papilares ----------
console.log('6. Músculos papilares');
for (const id of ['psaxpm', 'a2c', 'a3c', 'a4c', 'a5c', 'plax', 'sc4c']) { let sueltos = 0, vistos = 0, maxA = 0, suMax = 0; // en un corte largo la cabeza de un papilar puede verse aislada; lo que no debe haber es una masa grande suelta
  for (const ph of FASES) { const G = mapa(id, ph * T); for (const c of partes(G, 8)) { if (c.a < 0.08) continue; vistos++; maxA = Math.max(maxA, c.a); if (!toca(G, c, 6, 1)) { sueltos++; suMax = Math.max(suMax, c.a); linea(id + ' ' + f2(ph) + ': papilar suelto de ' + f2(c.a) + ' cm²'); } } }
  if (id === 'psaxpm') { for (const ph of FASES) { const n = partes(mapa(id, ph * T), 8).filter(c => c.a >= 0.08).length; if (n !== 2) falla('psaxpm, fase ' + f2(ph) + ': se ven ' + n + ' papilares, se esperaban 2'); }
    if (maxA > 1.6) falla('psaxpm: papilar de ' + f1(maxA) + ' cm² en el corte, tope 1,6'); }
  console.log('  ' + id + ': ' + vistos + ' cortes de papilar en el ciclo, ' + sueltos + ' sin contacto con la pared');
  if (sueltos > 0 && id === 'psaxpm') falla('psaxpm: ' + sueltos + ' papilares sin contacto con la pared');
  else if (vistos >= 4 && sueltos / vistos > 0.34) falla(id + ': ' + sueltos + ' de ' + vistos + ' cortes de papilar quedan sueltos en la cavidad');
  if (id !== 'psaxpm' && suMax > 0.6) falla(id + ': corte de papilar suelto de ' + f1(suMax) + ' cm², tope 0,6'); }

// ---------- 7. aurícula izquierda, venas pulmonares y aorta descendente ----------
console.log('7. Aurícula izquierda, venas pulmonares y aorta descendente');
for (const id of ['plax', 'a3c']) { let la = 1e9, da = 1e9, pegadas = 0;
  for (const ph of FASES) { const G = mapa(id, ph * T); la = Math.min(la, area(G, 14)); da = Math.min(da, area(G, 20)); pegadas += frontera(G, 14, 20, 1).length; }
  console.log('  ' + id + ': AI de al menos ' + f1(la) + ' cm² y aorta descendente de al menos ' + f1(da) + ' cm² en el ciclo');
  if (la < 7) falla(id + ': la AI baja a ' + f1(la) + ' cm², se esperaba al menos 7');
  if (da < 3) falla(id + ': la aorta descendente baja a ' + f1(da) + ' cm², se esperaba al menos 3');
  if (pegadas) falla(id + ': la sangre de la AI toca la de la aorta descendente, falta pared entre ambas'); }
{ let vp = 1e9, unida = 0; for (const ph of FASES) { const G = mapa('a4c', ph * T); vp = Math.min(vp, area(G, 18)); if (frontera(G, 18, 14, Math.round(0.3 / G.h)).length) unida++; } // a menos de 3 mm: la pared auricular del ostium puede quedar en el corte
  console.log('  a4c: vena pulmonar de al menos ' + f1(vp) + ' cm², unida a la AI en ' + unida + ' de 8 fases');
  if (vp < 1) falla('a4c: la vena pulmonar baja a ' + f1(vp) + ' cm², se esperaba al menos 1');
  if (unida < 8) falla('a4c: la vena pulmonar desemboca en la AI solo en ' + unida + ' de 8 fases'); }

// ---------- 8. vena cava inferior y venas hepáticas ----------
console.log('8. Vena cava inferior y venas hepáticas');
{ PHYS.P.resp = true; let te = 0, ti = 0, lo = 1e9, hi = 0; // momentos de espiración e inspiración máximas
  for (let t = 0; t < 12; t += 0.05) { const v = PHYS.state(t).ivc; if (v < lo) { lo = v; ti = t; } if (v > hi) { hi = v; te = t; } }
  const a2 = (P, p) => { const d = [p[0] - P.o[0], p[1] - P.o[1], p[2] - P.o[2]]; return [d[0] * P.e[0] + d[1] * P.e[1] + d[2] * P.e[2], d[0] * P.a[0] + d[1] * P.a[1] + d[2] * P.a[2], d[0] * P.n[0] + d[1] * P.n[1] + d[2] * P.n[2]]; };
  const mezcla = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (const id of ['ivc', 'schv']) { const cal = {};
    for (const [nom, t] of [['esp', te], ['insp', ti]]) { const G = mapa(id, t), P = G.V._pose, g = G.V._g, Q = g.ivcP;
      const en = s => { let acc = 0; for (let k = 0; k + 1 < Q.length; k++) { const L = Math.hypot(Q[k + 1][0] - Q[k][0], Q[k + 1][1] - Q[k][1], Q[k + 1][2] - Q[k][2]); if (s <= acc + L || k + 2 === Q.length) return { p: mezcla(Q[k], Q[k + 1], (s - acc) / L), d: [Q[k + 1][0] - Q[k][0], Q[k + 1][1] - Q[k][1], Q[k + 1][2] - Q[k][2]] }; acc += L; } };
      const ancho = s => { const q = en(s), c = a2(P, q.p), c1 = a2(P, [q.p[0] + q.d[0], q.p[1] + q.d[1], q.p[2] + q.d[2]]), u = [c1[0] - c[0], c1[1] - c[1]], m = Math.hypot(u[0], u[1]) || 1; let w = [-u[1] / m, u[0] / m]; const hA = a2(P, [q.p[0] - g.ivcA[0], q.p[1] - g.ivcA[1], q.p[2] - g.ivcA[2]]); if ((hA[0] - c[0]) * w[0] + (hA[1] - c[1]) * w[1] > 0) w = [-w[0], -w[1]];
        if (G.at(c[0], c[1]) !== 19) return 0; let t = 0; while (t < 3 && G.at(c[0] + (t + G.h * 0.5) * w[0], c[1] + (t + G.h * 0.5) * w[1]) === 19) t += G.h * 0.5; return 2 * t + G.h; }; // medio calibre hacia el lado sin venas hepáticas, por dos
      cal[nom] = { d2: ancho(2), d5: ancho(5), fuera: Math.abs(a2(P, en(2).p)[2]) };
      if (nom === 'esp') { const h = a2(P, mezcla(g.hvm[0], g.hvm[1], 0.6)); cal.hep = Math.abs(h[2]) < 0.3 ? G.at(h[0], h[1]) === 19 : null; } }
    console.log('  ' + id + ': cava a 2 cm de la AD ' + f1(cal.esp.d2) + ' cm en espiración y ' + f1(cal.insp.d2) + ' cm en inspiración (tabla ' + f1(PHYS.P.ivcExp) + ' y ' + f1(PHYS.P.ivcInsp) + '); a 5 cm, ' + f1(cal.esp.d5) + ' y ' + f1(cal.insp.d5) + ' cm');
    if (Math.abs(cal.esp.d2 - hi) > 0.2 * hi) falla(id + ': la cava en espiración mide ' + f1(cal.esp.d2) + ' cm a 2 cm de la AD, la tabla dice ' + f1(hi));
    if (Math.abs(cal.insp.d2 - lo) > 0.3) falla(id + ': la cava en inspiración mide ' + f1(cal.insp.d2) + ' cm a 2 cm de la AD, la tabla dice ' + f1(lo));
    if (cal.insp.d5 < 1.2 * cal.insp.d2) falla(id + ': la cava se colapsa parejo en inspiración (' + f1(cal.insp.d2) + ' cm a 2 cm y ' + f1(cal.insp.d5) + ' cm a 5 cm)');
    if (cal.hep === false) falla(id + ': no se ve la vena hepática media'); else if (cal.hep) linea(id + ': vena hepática media a la vista'); }
  PHYS.P.resp = false; }

// ---------- 9. cuatro cámaras con seno coronario ----------
console.log('9. Cuatro cámaras con seno coronario');
// El plano pasa por detrás de la mitral, junto al surco auriculoventricular: el seno coronario se ve a lo largo en las ocho
// fases, la aurícula izquierda casi no entra y el VI se corta cerca de la pared inferior (por eso su mínimo es menor que en 4 cámaras)
{ let vi = 1e9, sc = 1e9, ad = 1e9, ai = 0; for (const ph of FASES) { const G = mapa('a4ccs', ph * T); vi = Math.min(vi, area(G, 12)); sc = Math.min(sc, area(G, 21)); ad = Math.min(ad, area(G, 15)); ai = Math.max(ai, area(G, 14)); }
  console.log('  a4ccs: VI de al menos ' + f1(vi) + ' cm², seno coronario de al menos ' + f1(sc) + ' cm² y AD de al menos ' + f1(ad) + ' cm²');
  if (vi < 4) falla('a4ccs: el VI baja a ' + f1(vi) + ' cm², se esperaba al menos 4');
  if (ai > 3.5) falla('a4ccs: la aurícula izquierda llega a ' + f1(ai) + ' cm², se esperaba un corte por detrás de ella (máximo 3,5)');
  // el seno coronario de la tomografía rodea el surco y un plano solo lo sigue en un tramo: 1,0 cm² en fin de diástole
  if (sc < 0.8) falla('a4ccs: el seno coronario baja a ' + f1(sc) + ' cm², se esperaba al menos 0,8');
  // el transductor quedó 0,8 cm por delante del ápex para que el VI no se cierre en sístole: el corte toma algo menos de AD
  if (ad < 2.8) falla('a4ccs: la AD baja a ' + f1(ad) + ' cm², se esperaba al menos 2,8'); }

// ---------- 10. estructuras esperadas en las ocho fases ----------
console.log('10. Estructuras esperadas en cada corte');
{ const NOM = { 12: 'VI', 13: 'VD', 14: 'AI', 15: 'AD', 16: 'aorta', 17: 'arteria pulmonar', 19: 'vena cava', 20: 'aorta descendente', 21: 'seno coronario' };
  // mínimos de área por corte, medidos sobre la anatomía de la tomografía con un margen de 10 a 20 %
  const ESP = { plax: { 12: 12, 13: 5, 14: 7, 16: 8, 20: 3 }, rvin: { 13: 8, 15: 6 }, psaxav: { 13: 3.5, 14: 5, 15: 5, 16: 4, 17: 3.5 }, psaxpa: { 13: 2, 14: 5, 15: 3.5, 16: 4, 17: 3.4 },
    psaxmv: { 12: 6, 13: 9 }, psaxpm: { 12: 3, 13: 4.5 }, psaxap: { 12: 2, 13: 0.7 }, a4c: { 12: 9.5, 13: 4, 14: 8, 15: 6 }, a4crv: { 12: 8.5, 13: 4.5, 14: 6, 15: 7 },
    a4ccs: { 12: 4, 13: 4.5, 15: 2.8, 21: 0.8 }, a5c: { 12: 8, 13: 4, 16: 4.8 }, a2c: { 12: 9, 14: 9.5 }, a3c: { 12: 12, 14: 7, 16: 10 }, sc4c: { 12: 9.5, 13: 4.5, 14: 8.5, 15: 7 },
    ivc: { 15: 4, 19: 12 }, schv: { 15: 4, 19: 12 } };
  let n = 0, malas = 0;
  for (const id in ESP) for (const ph of FASES) { const G = mapa(id, ph * T); for (const l in ESP[id]) { n++; const a = area(G, +l); if (a < ESP[id][l]) { malas++; falla(id + ', fase ' + f2(ph) + ': ' + NOM[l] + ' con ' + f1(a) + ' cm², se esperaba al menos ' + f1(ESP[id][l]).replace(',0', '')); } } }
  console.log('  ' + (n - malas) + ' de ' + n + ' comprobaciones dentro de lo esperado en ' + Object.keys(ESP).length + ' cortes'); }

if (fallas) { console.log('\n' + fallas + ' falla' + (fallas > 1 ? 's' : '') + ' en la prueba por vista'); process.exit(1); }
console.log('\nPrueba por vista: sin fallas');
