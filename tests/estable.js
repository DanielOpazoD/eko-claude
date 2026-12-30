// Prueba de estabilidad del motor de imagen. No necesita instalar nada: `node tests/estable.js` desde la carpeta del proyecto.
// Arma un corte sintético (miocardio, sangre, entorno y una pared fina que va de la piel al fondo del sector), pide la imagen 2D
// cuarenta veces seguidas y exige que el último cuadro sea igual al primero salvo el ruido. Así un valor que se acumule
// de un cuadro al siguiente dentro del motor no puede rayar la imagen en silencio.
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..');
const lienzo = () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }), putImageData() {}, createPattern: () => ({}), imageSmoothingEnabled: false }) });
const sb = { console, Math, performance: { now: () => Date.now() }, document: { createElement: lienzo } };
sb.window = sb; sb.globalThis = sb; const ctx = vm.createContext(sb);
vm.runInContext(fs.readFileSync(path.join(raiz, 'engine.js'), 'utf8'), ctx, { filename: 'engine.js' });
vm.runInContext('globalThis.M = { ENGINE }', ctx);
const { ENGINE } = sb.M; ENGINE.init();

// mundo del motor: 768 × 768 puntos, 32 por cm, transductor en x = 12 cm
const N = 768, PX = 32, X0 = 12, D = 16;
const wd = new Uint8ClampedArray(4 * N * N); wd.tag = new Uint8Array(N * N); wd.bg = new Uint8Array(N * N); wd.thin = new Uint8Array(N * N);
let sem = 9; const azar = () => (sem = (sem * 1664525 + 1013904223) >>> 0) / 4294967296;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = i / PX - X0, y = j / PX, q = j * N + i, o = q << 2, r = Math.hypot(x, y - 8);
  let R = 150, tag = 0, bg = 1, thin = 0;                       // entorno, que llega hasta el fondo y los lados del sector
  if (r < 3) { R = 20; bg = 0; }                               // sangre
  else if (r < 4) { R = 170; tag = 1; bg = 0; }                // miocardio
  else if (r < 4.15) { R = 235; thin = 1; bg = 0; }            // pericardio
  if (Math.abs(x) < 0.08) { R = 220; thin = 1; tag = 0; bg = 0; }   // pared fina paralela al haz, de la piel al fondo
  wd[o] = R; wd[o + 1] = 0; wd[o + 2] = (azar() * 256) | 0; wd[o + 3] = 255;
  wd.tag[q] = 255 * tag; wd.bg[q] = 255 * bg; wd.thin[q] = 255 * thin;
}
const P = { gain: -3, dr: 48, tgc: [0, 0, 0, 0], clut: 0.07, pers: 0, depth: D };
const cuadro = () => Float32Array.from(ENGINE.bmode(wd, D, P, null, 0));
const primero = cuadro(); let ultimo = primero;
for (let k = 1; k < 40; k++) ultimo = cuadro();
let malos = 0, lejos = 0, suma = 0;
for (let i = 0; i < primero.length; i++) {
  const a = primero[i], b = ultimo[i];
  if (!Number.isFinite(a) || !Number.isFinite(b)) { malos++; continue; }
  const e = Math.abs(a - b); suma += e; if (e > 0.5) lejos++;
}
const medio = suma / primero.length;
console.log(`Estabilidad del motor: 40 cuadros, ${malos} valores no finitos, ${lejos} puntos que cambian más de 0,5, diferencia media ${medio.toFixed(4)}`);
if (malos || lejos > 5 || medio > 0.03) { console.log('FALLA: la imagen cambia de un cuadro al siguiente sin que cambie el corte.'); process.exit(1); }
console.log('Sin fallas.');
