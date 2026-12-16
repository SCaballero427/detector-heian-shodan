// Pantalla p-calificar (sensei): calificar cada movimiento de una grabación (nota, errores, comentario y tramo).
// Los tiempos (tramos, esqueleto) van en segundos del video original; en el video compartido son t + C.A.
import { describir, prepararEsqueleto } from '../modelo.js';
import { describirMovimiento } from '../kata.js';
import { dibujarEsqueleto, iniciarPose } from '../pose.js';
import * as nube from '../nube.js';
import { esqueletoDeAnalisis } from '../compartir.js';
import { $, esc, fechaCorta, mmss } from '../util.js';
import { M, modeloListo } from '../estado.js';
import { actual, ir, salir, volver } from '../navegacion.js';
import { desfaseVideo } from '../analisis.js';

// ============================================================================ sensei: calificar una grabación
// Los tiempos (tramos, esqueleto) van en segundos del video original; en el video compartido son t + C.A.
const ERRORES = ['Postura / base', 'Altura de cadera', 'Brazo / técnica', 'Kime', 'Mirada', 'Equilibrio', 'Ritmo', 'Lado o técnica equivocada'];
const NOTAS = ['Mal', 'Flojo', 'Aceptable', 'Bien', 'Excelente'];
const totalMovimientos = 21;

// Estado compartido de la pantalla de calificación
const C = {
  g: null,           // grabación actual
  sel: 1,            // movimiento que se está editando (1..totalMovimientos)
  notas: {},         // { [numero]: { nota, errores, comentario, inicio_s, fin_s } }
  E: null,           // esqueleto preparado
  A: 0,              // desfase del video (segundos)
  D: 1,              // duración del video
  bucle: false,      // requestAnimationFrame activo
  esqueleto: true,   // mostrar esqueleto en el canvas
  repetir: false,    // repetir tramo en bucle (desactivado por defecto)
  corrigiendo: false,// cuadro de corregir tramo abierto
  comentario: false, // campo de comentario abierto
  arrastrando: false,// el usuario arrastra el cabezal
  evaluando: false,  // modo "seleccionar punto en slider" activo
  esperandoSeleccion: true, // true: el sensei debe hacer click en el slider para definir el movimiento
  movimientosDefinidos: {}, // { [numero]: timestamp } movimientos que ya tienen punto en el slider
};
const CAL_PENDIENTES = new Map();  // `${grabación}:${movimiento}` -> {temporizador, grabacion, movimiento, datos}
const CAL_FALLIDAS = new Map();    // lo que no se pudo guardar (sin conexión): se reintenta
let calGuardando = 0;

const cv = $('cal-video'), calCtx = $('cal-lienzo').getContext('2d');
const segundos = (s) => s.toFixed(2).replace('.', ',');
const marcasPosiciones = $('cal-marcas'); // contenedor de puntos en el slider

/** Las grabaciones subidas antes de medir el desfase de la copia lo traen mal (el esqueleto va por delante de la
 *  persona): se mide aquí, igual que al grabar, y se recuerda en este dispositivo para no repetirlo. */
async function sincronizarCal(g, id) {
  try {
    const [video] = await Promise.all([fetch(g.videoUrl).then((r) => r.blob()), iniciarPose()]);
    const a = await desfaseVideo(video, esqueletoDeAnalisis(g.analisis));
    if (a == null) return;
    localStorage.setItem(`kata.adelanto.${id}`, String(a));
    if (C.g === g) { C.A = a; pintarCalificar(); }
  } catch (e) { console.warn(e); }
}

export async function abrirCalificar(id) {
  ir('p-calificar');
  // Reset de estado de UI
  $('cal-inicio-eval').hidden = false;
  $('cal-eval-contenido').hidden = true;

  Object.assign(C, { g: null, sel: 1, notas: {}, E: null, A: 0, D: 1, repetir: false, comentario: false, evaluando: false, esperandoSeleccion: true, movimientosDefinidos: {} });
  $('btn-cal-tramo').setAttribute('aria-pressed', 'false');
  $('btn-cal-lento').setAttribute('aria-pressed', 'false');
  cv.playbackRate = 1;

  // El botón "Iniciar evaluación" solo aparece una vez al principio
  $('btn-cal-comenzar').onclick = () => {
    C.evaluando = true;
    C.esperandoSeleccion = true;
    $('cal-inicio-eval').hidden = true;
    $('cal-eval-contenido').hidden = false;
    pintarCalificar(true);
  };

  $('cal-cargando').hidden = false;
  $('cal-cargando').textContent = 'Cargando la grabación…';
  ['cal-nombre', 'cal-detalle', 'cal-hechos', 'cal-num', 'cal-mov', 'cal-desc', 'cal-tramo-texto', 'cal-escala-mov', 'cal-escala-fin'].forEach((x) => { $(x).textContent = ''; });
  $('cal-modelo').innerHTML = '';
  $('cal-celdas').innerHTML = '';
  estadoGuardado();
  cv.removeAttribute('src');
  cv.load();
  try {
    const [g] = await Promise.all([nube.abrirParaCalificar(id), modeloListo]);
    if (actual !== 'p-calificar') return;
    C.g = g;
    for (const [n, c] of Object.entries(g.calificaciones)) {
      C.notas[n] = { nota: c.nota, errores: c.errores || [], comentario: c.comentario || '', inicio_s: c.inicio_s, fin_s: c.fin_s };
      // Si ya tiene nota, se considera definido (punto en el slider)
      if (c.nota != null) C.movimientosDefinidos[c.n ? c.n : parseInt(n)] = c.inicio_s != null ? c.inicio_s : null;
    }
    C.A = g.analisis?.adelanto_video || 0;
    const medirDesfase = !g.analisis?.adelanto_medido;
    if (medirDesfase && Number.isFinite(parseFloat(localStorage.getItem(`kata.adelanto.${id}`)))) {
      C.A = parseFloat(localStorage.getItem(`kata.adelanto.${id}`));
    }
    try { C.E = prepararEsqueleto(M, esqueletoDeAnalisis(g.analisis)); } catch (e) { console.warn(e); }
    C.D = Math.max(g.duracion || 0, 1);
    $('cal-nombre').textContent = g.estudiante;
    $('cal-detalle').textContent = `Heian Shodan · ${fechaCorta(g.grabada)} · ${mmss(g.duracion || 0)}`;
    // Empezar con el primer movimiento sin nota
    C.sel = (g.resultado.movimientos.find((m) => C.notas[m.numero]?.nota == null) || g.resultado.movimientos[0]).numero;
    $('cal-cargando').textContent = 'Cargando el video…';
    cv.src = g.videoUrl;
    await new Promise((ok) => { cv.onloadedmetadata = ok; cv.onerror = ok; setTimeout(ok, 20000); });
    if (cv.error) throw new Error('No se pudo cargar el video.');
    if (cv.duration === Infinity) {  // los webm del grabador no traen la duración
      cv.currentTime = 1e9;
      await new Promise((ok) => { cv.ondurationchange = ok; setTimeout(ok, 3000); });
    }
    if (Number.isFinite(cv.duration) && cv.duration > 0) C.D = Math.max(C.D, cv.duration - C.A);
    if (actual !== 'p-calificar' || C.g !== g) return;
    $('cal-cargando').hidden = true;
    pintarCalificar(true);
    estadoGuardado();
    if (!C.bucle) { C.bucle = true; requestAnimationFrame(bucleCalificar); }
    if (medirDesfase && localStorage.getItem(`kata.adelanto.${id}`) == null) sincronizarCal(g, id);
    // NO reproducir tramo automáticamente al abrir
  } catch (e) {
    console.warn(e);
    $('cal-cargando').textContent = `No se pudo abrir: ${nube.textoError(e)}`;
  }
}

salir['p-calificar'] = () => { C.bucle = false; C.arrastrando = false; cv.pause(); guardarCalificacionesYa(); };

const movCal = (n) => C.g.resultado.movimientos[n - 1];
function tramoModelo(n) {
  const m = movCal(n), k = m.momento ?? ((n - 0.5) / totalMovimientos) * C.D;
  return [m.inicio ?? k - 0.3, m.fin ?? k + 0.3];
}
function tramoCal(n) {
  const [a, b] = tramoModelo(n), c = C.notas[n];
  return [c?.inicio_s ?? a, c?.fin_s ?? b];
}
const corregido = (n) => C.notas[n]?.inicio_s != null || C.notas[n]?.fin_s != null;
const calificados = () => Object.values(C.notas).filter((c) => c.nota != null).length;
const pctLinea = (t) => `${(100 * Math.min(Math.max(t, 0), C.D)) / C.D}%`;

/** Lo que dijo el modelo de un movimiento: lo mismo que ve el estudiante en su repetición. */
function dichoModelo(m) {
  if (m.estado === 'no') return ['<span class="signo no">?</span>No reconocido'];
  if (!m.problemas?.length) return ['<span class="signo ok">✓</span>Bien'];
  return m.problemas.map((p) => `<span class="signo">✗</span>${esc(describir(p.articulacion, p.dif).error)}`);
}

function reproducirTramo() {
  cv.currentTime = Math.max(0, tramoCal(C.sel)[0] - 0.2 + C.A);
  cv.play().catch(() => {});
}

/** Dibuja los puntos numerados en el slider para los movimientos ya definidos */
function renderizarMarcasSlider() {
  marcasPosiciones.innerHTML = '';
  const D = C.D || 1;
  const barraRect = $('cal-barra').getBoundingClientRect();
  // Movimientos ya definidos (tienen nota o punto manual)
  for (let n = 1; n <= totalMovimientos; n++) {
    const t = C.movimientosDefinidos[n] ?? (C.notas[n]?.inicio_s ?? null);
    if (t == null) continue;
    const pct = (100 * Math.min(Math.max(t, 0), D)) / D;
    const punto = document.createElement('div');
    punto.className = 'cal-marca-punto';
    punto.style.left = `${pct}%`;
    punto.textContent = n;
    punto.title = `Movimiento ${n} en ${segundos(t)}s`;
    // Si es el movimiento actual, destacar
    if (n === C.sel) punto.classList.add('actual');
    marcasPosiciones.appendChild(punto);
  }
}

/** Texto de instrucción cuando está esperando selección de punto */
function textoSeleccion() {
  const m = movCal(C.sel);
  const d = describirMovimiento(M.movimientos[C.sel - 1], m.posicion);
  return `Selecciona en el slider el punto en el video en el que se ejecuta la posición "${d.nombre}"`;
}

function pintarCalificar(saltar = false) {
  if (!C.g) return;
  const n = C.sel, m = movCal(n), c = C.notas[n] || {}, movs = C.g.resultado.movimientos;
  const [a, b] = tramoCal(n);

  // Línea de tiempo: barra de progreso general
  $('cal-barra-tramo').style.left = pctLinea(a);
  $('cal-barra-tramo').style.width = `${(100 * Math.max(b - a, 0)) / C.D}%`;
  $('cal-escala-mov').textContent = `En naranja, el movimiento ${n}`;
  $('cal-escala-fin').textContent = mmss(C.D);

  // Renderizar puntos numerados en el slider (movimientos definidos previamente)
  renderizarMarcasSlider();

  // Los 21 movimientos: la nota del sensei y marca si el modelo vio un error
  const celdas = $('cal-celdas');
  celdas.innerHTML = '';
  for (const mm of movs) {
    const nota = C.notas[mm.numero]?.nota;
    const el = document.createElement('button');
    el.className = mm.numero === n ? 'elegido' : nota != null ? 'hecho' : '';
    const marca = mm.estado === 'no' ? '<em class="marca-modelo no" aria-hidden="true">?</em>'
      : mm.estado !== 'bien' ? '<em class="marca-modelo" aria-hidden="true">✗</em>' : '';
    el.innerHTML = `<span>${mm.numero}</span><b>${nota ?? ''}</b>${marca}`;
    const modelo = mm.estado === 'no' ? ', el modelo no lo reconoció' : mm.estado !== 'bien' ? ', el modelo vio un error' : '';
    el.setAttribute('aria-label', `Movimiento ${mm.numero}${nota != null ? `: nota ${nota}` : ''}${modelo}`);
    el.onclick = () => elegirCal(mm.numero, true);
    celdas.append(el);
  }
  if (saltar && celdas.scrollWidth > celdas.clientWidth) {
    const r = celdas.children[n - 1].getBoundingClientRect(), rc = celdas.getBoundingClientRect();
    celdas.scrollBy({ left: r.left - rc.left - (rc.width - r.width) / 2, behavior: 'smooth' });
  }

  // Nombre y descripción del movimiento actual
  const d = describirMovimiento(M.movimientos[n - 1], m.posicion);
  $('cal-num').textContent = `Movimiento ${n} de ${totalMovimientos}`;
  $('cal-mov').textContent = d.nombre;
  $('cal-desc').textContent = d.descripcion;

  // Según la lógica: si está esperando selección, mostrar instrucción y ocultar nota/errores/comentario
  if (C.esperandoSeleccion) {
    $('cal-modelo').innerHTML = `<span class="sobre">Selecciona el momento</span><div class="dicho">${textoSeleccion()}</div>`;
    $('cal-notas').innerHTML = '';
    $('cal-errores').innerHTML = '';
    $('cal-caja-comentario').hidden = true;
    $('btn-cal-comentario').hidden = true;
    $('btn-cal-siguiente').hidden = true; // no hay siguiente hasta definir el punto
    $('btn-cal-anterior').disabled = n === 1;
    $('btn-cal-siguiente-mov').disabled = n === totalMovimientos;
    $('cal-tramo-texto').textContent = '';
    $('cal-tramo').hidden = true;
    $('btn-cal-corregir').hidden = true;
    $('btn-cal-deshacer').hidden = true;
    return;
  }

  // Ya seleccionó el punto: mostrar evaluación completa
  $('cal-modelo').innerHTML = `<span class="sobre">Según el modelo</span>${dichoModelo(m).map((x) => `<div class="dicho">${x}</div>`).join('')}`;
  const notas = $('cal-notas');
  notas.innerHTML = '';
  NOTAS.forEach((etq, i) => {
    const el = document.createElement('button');
    el.setAttribute('aria-pressed', String(c.nota === i + 1));
    el.innerHTML = `<b>${i + 1}</b><span>${etq}</span>`;
    el.onclick = () => cambiarCal({ nota: c.nota === i + 1 ? null : i + 1 });
    notas.append(el);
  });
  const errores = $('cal-errores');
  errores.innerHTML = '';
  for (const e of ERRORES) {
    const on = (c.errores || []).includes(e);
    const el = document.createElement('button');
    el.setAttribute('aria-pressed', String(on));
    el.textContent = e;
    el.onclick = () => cambiarCal({ errores: on ? c.errores.filter((x) => x !== e) : [...(c.errores || []), e] });
    errores.append(el);
  });
  const caja = $('cal-comentario'), deQuien = `${C.g.id}:${n}`;
  if (caja.dataset.mov !== deQuien || document.activeElement !== caja) {
    caja.value = c.comentario || '';
    caja.dataset.mov = deQuien;
  }
  const conComentario = C.comentario || !!c.comentario;
  $('cal-caja-comentario').hidden = !conComentario;
  $('btn-cal-comentario').hidden = conComentario;
  const hechos = calificados();
  $('cal-hechos').textContent = `${hechos} de ${totalMovimientos} calificados`;
  $('cal-progreso').style.width = `${(100 * hechos) / totalMovimientos}%`;
  $('btn-cal-siguiente').textContent = n < totalMovimientos ? 'Siguiente movimiento →' : 'Volver a la lista';
  $('btn-cal-anterior').disabled = n === 1;
  $('btn-cal-siguiente-mov').disabled = n === totalMovimientos;
  const origen = corregido(n) ? 'corregido' : m.aprox ? 'aproximado' : 'marcado por el modelo';
  $('cal-tramo-texto').textContent = `Tramo ${segundos(a)}–${segundos(b)} s · ${origen}`;
  $('cal-tramo').hidden = !C.corrigiendo;
  $('btn-cal-corregir').textContent = C.corrigiendo ? 'Cerrar' : 'Corregir tramo';
  $('btn-cal-corregir').setAttribute('aria-expanded', String(C.corrigiendo));
  $('btn-cal-deshacer').hidden = !corregido(n);
  if (saltar) { cv.pause(); cv.currentTime = Math.max(0, a + C.A); }
}

function elegirCal(n, saltar = false) {
  const nuevo = Math.min(totalMovimientos, Math.max(1, n));
  if (nuevo !== C.sel) {
    C.comentario = false;
    // Al cambiar de movimiento, volver a esperar selección de punto
    C.esperandoSeleccion = true;
  }
  C.sel = nuevo;
  pintarCalificar(saltar);
  // NO reproducir tramo automáticamente al cambiar de movimiento
}

function cambiarCal(cambios) {
  const n = C.sel;
  C.notas[n] = { nota: null, errores: [], comentario: '', inicio_s: null, fin_s: null, ...C.notas[n], ...cambios };
  const clave = `${C.g.id}:${n}`;
  clearTimeout(CAL_PENDIENTES.get(clave)?.temporizador);
  const p = { grabacion: C.g.id, movimiento: n, datos: { ...C.notas[n] } };
  p.temporizador = setTimeout(() => guardarCal(clave), 700);
  CAL_PENDIENTES.set(clave, p);
  estadoGuardado();
  pintarCalificar();
}

async function guardarCal(clave) {
  const p = CAL_PENDIENTES.get(clave) || CAL_FALLIDAS.get(clave);
  if (!p) return;
  clearTimeout(p.temporizador);
  CAL_PENDIENTES.delete(clave);
  calGuardando++;
  estadoGuardado();
  try {
    await nube.guardarCalificacion(p.grabacion, p.movimiento, p.datos);
    if (CAL_FALLIDAS.get(clave) === p) CAL_FALLIDAS.delete(clave);
  } catch (e) {
    console.warn(e);
    if (!CAL_PENDIENTES.has(clave)) CAL_FALLIDAS.set(clave, p);
  } finally {
    calGuardando--;
    estadoGuardado();
    // Guardar el punto definido en el slider (inicio_s)
    if (p.datos.inicio_s != null) {
      C.movimientosDefinidos[p.movimiento] = p.datos.inicio_s;
      renderizarMarcasSlider();
    }
  }
}

function guardarCalificacionesYa() { for (const clave of [...CAL_PENDIENTES.keys()]) guardarCal(clave); }
export function reintentarCalificaciones() { for (const clave of [...CAL_FALLIDAS.keys()]) guardarCal(clave); }

function estadoGuardado() {
  const el = $('cal-guardado');
  const fallo = CAL_FALLIDAS.size > 0;
  el.classList.toggle('error', fallo);
  el.textContent = calGuardando || CAL_PENDIENTES.size ? 'Guardando…' : fallo ? 'No se guardó · reintentar' : C.g ? '✓ Guardado' : '';
}

$('cal-guardado').onclick = () => { if (CAL_FALLIDAS.size) reintentarCalificaciones(); };

$('cal-comentario').addEventListener('input', (e) => { if (C.g) cambiarCal({ comentario: e.target.value.slice(0, 2000) }); });

$('btn-cal-comentario').onclick = () => {
  if (!C.g) return;
  C.comentario = true;
  pintarCalificar();
  $('cal-comentario').focus();
};

// ---------------------------------------------------------------- corregir el tramo del movimiento
$('btn-cal-corregir').onclick = () => { C.corrigiendo = !C.corrigiendo; pintarCalificar(); };
$('btn-cal-deshacer').onclick = () => { if (C.g) cambiarCal({ inicio_s: null, fin_s: null }); };

/** «Empieza aquí» / «Termina aquí»: el borde pasa al fotograma que se ve. Si queda al revés, se mueve el otro. */
function marcarBorde(inicio) {
  if (!C.g) return;
  cv.pause();
  const t = Math.min(Math.max(cv.currentTime - C.A, 0), C.D);
  let [a, f] = tramoCal(C.sel);
  const largo = Math.max(f - a, 0.3);
  if (inicio) { a = t; if (f < a + 0.08) f = Math.min(C.D, a + largo); } else { f = t; if (a > f - 0.08) a = Math.max(0, f - largo); }
  cambiarCal({ inicio_s: Math.round(a * 100) / 100, fin_s: Math.round(f * 100) / 100 });
  // Marcar como definido en el slider
  C.movimientosDefinidos[C.sel] = Math.round(a * 100) / 100;
  renderizarMarcasSlider();
}
$('btn-cal-empieza').onclick = () => marcarBorde(true);
$('btn-cal-termina').onclick = () => marcarBorde(false);

document.querySelectorAll('[data-ajuste]').forEach((b) => {
  b.onclick = () => {
    if (!C.g) return;
    const paso = Number(b.dataset.paso), inicio = b.dataset.ajuste === 'inicio';
    let [a, f] = tramoCal(C.sel);
    if (inicio) a = Math.min(Math.max(0, a + paso), f - 0.08); else f = Math.max(Math.min(C.D, f + paso), a + 0.08);
    a = Math.round(a * 100) / 100;
    f = Math.round(f * 100) / 100;
    cambiarCal({ inicio_s: a, fin_s: f });
    C.movimientosDefinidos[C.sel] = a;
    renderizarMarcasSlider();
    cv.pause();
    cv.currentTime = Math.max(0, (inicio ? a : f) + C.A);  // se ve el fotograma del borde que se movió
  };
});

// ---------------------------------------------------------------- video
$('btn-cal-anterior').onclick = () => elegirCal(C.sel - 1, true);
$('btn-cal-siguiente-mov').onclick = () => elegirCal(C.sel + 1, true);
$('btn-cal-siguiente').onclick = () => { if (C.sel < totalMovimientos) elegirCal(C.sel + 1, true); else volver(); };

$('btn-cal-play').onclick = () => {
  if (!C.g) return;
  if (cv.paused) { if (cv.ended) cv.currentTime = 0; cv.play().catch(() => {}); } else cv.pause();
};

const ICONO_PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
const ICONO_PAUSA = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
cv.addEventListener('play', () => { $('btn-cal-play').innerHTML = ICONO_PAUSA; $('btn-cal-play').setAttribute('aria-label', 'Pausa'); });
cv.addEventListener('pause', () => { $('btn-cal-play').innerHTML = ICONO_PLAY; $('btn-cal-play').setAttribute('aria-label', 'Reproducir'); });

$('btn-cal-tramo').onclick = (e) => {
  if (!C.g) return;
  C.repetir = !C.repetir;
  e.currentTarget.setAttribute('aria-pressed', String(C.repetir));
  if (C.repetir) reproducirTramo();
};

$('btn-cal-lento').onclick = (e) => {
  const lento = cv.playbackRate !== 0.5;
  cv.playbackRate = lento ? 0.5 : 1;
  e.currentTarget.setAttribute('aria-pressed', String(lento));
};

$('btn-cal-esqueleto').onclick = (e) => {
  C.esqueleto = !C.esqueleto;
  e.currentTarget.textContent = `Esqueleto: ${C.esqueleto ? 'sí' : 'no'}`;
  e.currentTarget.setAttribute('aria-pressed', String(C.esqueleto));
};

// línea de tiempo: tocar o arrastrar para ir a cualquier momento
const calBarra = $('cal-barra');
function buscarCal(e) {
  const r = calBarra.getBoundingClientRect();
  cv.currentTime = Math.max(0, Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * C.D + C.A);
}

calBarra.addEventListener('pointerdown', (e) => {
  if (!C.g) return;
  C.arrastrando = true;
  calBarra.setPointerCapture(e.pointerId);
  buscarCal(e);
});

calBarra.addEventListener('pointermove', (e) => { if (C.arrastrando) buscarCal(e); });

calBarra.addEventListener('pointerup', (e) => {
  C.arrastrando = false;
  // Si está esperando selección, al hacer click en el slider definimos el punto de este movimiento
  if (!C.g) return;
  if (C.esperandoSeleccion) {
    const r = calBarra.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * C.D + C.A);
    // Redondear a 2 decimales
    const tRedondeado = Math.round(t * 100) / 100;
    C.movimientosDefinidos[C.sel] = tRedondeado;
    // Crear nota vacía con el inicio definido
    C.notas[C.sel] = { nota: null, errores: [], comentario: '', inicio_s: tRedondeado, fin_s: null };
    C.esperandoSeleccion = false;
    renderizarMarcasSlider();
    // Ahora mostrar la evaluación (nota, errores, comentario)
    pintarCalificar();
  }
});

calBarra.addEventListener('pointercancel', () => { C.arrastrando = false; });

calBarra.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') cv.currentTime += 1;
  if (e.key === 'ArrowLeft') cv.currentTime = Math.max(0, cv.currentTime - 1);
});

function bucleCalificar() {
  if (!C.bucle) return;
  if (C.g) {
    const t = cv.currentTime - C.A;
    $('cal-cabezal').style.left = pctLinea(t);
    $('cal-barra-hecha').style.width = pctLinea(t);
    $('cal-tiempo').textContent = `${mmss(Math.max(0, t))} / ${mmss(C.D)}`;
    if (C.repetir && !cv.paused && !C.arrastrando) {
      const [a, b] = tramoCal(C.sel);
      if (t > b + 0.25 || t < a - 0.6) cv.currentTime = Math.max(0, a - 0.2 + C.A);
    }
    const caja = $('cal-caja'), lienzo = $('cal-lienzo'), dpr = window.devicePixelRatio || 1;
    const W = Math.round(caja.clientWidth * dpr), H = Math.round(caja.clientHeight * dpr);
    if (lienzo.width !== W || lienzo.height !== H) { lienzo.width = W; lienzo.height = H; }
    calCtx.clearRect(0, 0, W, H);
    const E = C.E;
    if (C.esqueleto && E?.T) {
      const i = Math.round((t - E.t[0]) * M.fps);
      if (i >= 0 && i < E.T && E.hay[i]) {
        const aspecto = (cv.videoWidth || 16) / (cv.videoHeight || 9);
        let w = W, h = W / aspecto;
        if (h > H) { h = H; w = H * aspecto; }
        calCtx.save();
        calCtx.translate((W - w) / 2, (H - h) / 2);
        dibujarEsqueleto(calCtx, E.img.subarray(i * 99, i * 99 + 99), w, h, { grosor: 2 * dpr });
        calCtx.restore();
      }
    }
  }
  requestAnimationFrame(bucleCalificar);
}
