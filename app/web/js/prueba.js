// Compara la app con Python usando app/modelo/prueba_paridad.json (lo deja 5_exportar_modelo_app.py).
import { cargarModelo, prepararEsqueleto, detectar, evaluar } from './modelo.js';

const $ = (id) => document.getElementById(id);
const b64 = (s, Tipo) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Tipo(u.buffer); };

try {
  const M = await cargarModelo();
  const d = await (await fetch('modelo/prueba_paridad.json')).json();
  const crudo = { t: b64(d.t, Float64Array), mundo: b64(d.mundo, Float32Array), img: b64(d.img, Float32Array) };
  const E = d.esperado;

  const t0 = performance.now();
  const e = prepararEsqueleto(M, crudo);
  const { pred, P } = detectar(M, e);
  const r = evaluar(M, crudo);
  const ms = performance.now() - t0;

  const filas = [];
  const fallos = [];
  if (e.T !== E.T) fallos.push(`Fotogramas: app ${e.T}, Python ${E.T}`);
  const Pp = b64(E.prob, Float64Array);
  let difMax = 0;
  for (let i = 0; i < Math.min(P.length, Pp.length); i++) difMax = Math.max(difMax, Math.abs(P[i] - Pp[i]));
  const distintas = pred.filter((p, i) => p !== E.pred[i]).length;
  if (difMax > 1e-6) fallos.push(`Probabilidades: diferencia máxima ${difMax.toExponential(2)}`);
  if (distintas) fallos.push(`Posición detectada distinta en ${distintas} de ${pred.length} fotogramas`);

  const estadoPy = (texto) => (texto === 'correcta' ? 'bien' : texto.startsWith('no ') ? 'no' : 'revisar');
  for (const py of E.movimientos) {
    const js = r.movimientos[py.numero - 1];
    const nombresJs = js.problemas.map((p) => M.articulaciones[p.articulacion]);
    const igual = (py.momento === null ? js.momento === null : js.momento !== null && Math.abs(js.momento - py.momento) < 1e-6)
      && JSON.stringify(nombresJs) === JSON.stringify(py.problemas)
      && estadoPy(py.texto) === (js.estado === 'una' || js.estado === 'varias' ? 'revisar' : js.estado);
    if (!igual) fallos.push(`Movimiento ${py.numero} distinto`);
    filas.push(`<tr><td>${py.numero}</td><td>${M.posicion_de[py.numero - 1]}</td><td>${py.momento?.toFixed(2) ?? '—'}</td>`
      + `<td>${js.momento?.toFixed(2) ?? '—'}</td><td>${py.problemas.join(', ') || py.texto}</td>`
      + `<td>${nombresJs.join(', ') || js.estado}</td><td class="${igual ? 'ok' : 'mal'}">${igual ? 'igual' : 'DISTINTO'}</td></tr>`);
  }
  $('estado').innerHTML = fallos.length
    ? `<span class="mal">Hay diferencias:</span> ${fallos.join(' · ')}`
    : `<span class="ok">Igual que Python.</span> ${d.video}: ${e.T} fotogramas, probabilidades con diferencia máxima `
      + `${difMax.toExponential(1)}, ${r.cuenta.bien} de 21 correctas. Tiempo en este equipo: ${Math.round(ms)} ms.`;
  $('detalle').innerHTML = `<table><tr><th>#</th><th>Posición</th><th>Momento Python</th><th>Momento app</th>`
    + `<th>Python</th><th>App</th><th></th></tr>${filas.join('')}</table>`;
  window.resultadoPrueba = { ok: !fallos.length, fallos, difMax, ms };
} catch (err) {
  $('estado').innerHTML = `<span class="mal">Error:</span> ${err.message}`;
  window.resultadoPrueba = { ok: false, error: String(err) };
  console.error(err);
}
