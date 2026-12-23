// Pantalla p-calificar (sensei): califica las 21 posiciones que el admin ya marcó en el video. Cada posición se
// reproduce como un tramo de unos 1 s centrado en su marca (hasta cambiar de posición); "Todo desde el inicio" reproduce el video completo.
import { prepararEsqueleto } from '../modelo.js';
import { describirMovimiento } from '../kata.js';
import { dibujarEsqueleto, iniciarPose } from '../pose.js';
import * as nube from '../nube.js';
import { esqueletoDeAnalisis } from '../compartir.js';
import { $, fechaCorta, mmss } from '../util.js';
import { M, modeloListo } from '../estado.js';
import { actual, ir, salir, volver } from '../navegacion.js';
import { desfaseVideo } from '../analisis.js';

// ============================================================================ sensei: calificar una grabación
const ERRORES = ['Postura / base', 'Altura de cadera', 'Brazo / técnica', 'Kime', 'Mirada', 'Equilibrio', 'Ritmo', 'Lado o técnica equivocada'];
const NOTAS = ['Mal', 'Flojo', 'Aceptable', 'Bien', 'Excelente'];
const totalMovimientos = 21;
const MEDIO_TRAMO = 0.5;  // segundos antes y después de la marca del admin

const C = {
  g: null,           // grabación actual
  sel: 1,            // posición que se está calificando (1..totalMovimientos)
  notas: {},         // { [numero]: { nota, errores, comentario, inicio_s, fin_s } }
  P: [],             // segundo del video de cada posición (lo marca el admin), o null
  E: null,           // esqueleto preparado
  A: 0,              // desfase del esqueleto respecto al video (segundos)
  bucle: false,      // requestAnimationFrame activo
  esqueleto: true,   // mostrar esqueleto en el canvas
  repetir: false,    // repetir el tramo de la posición en bucle
  comentario: false, // campo de comentario abierto
  limitar: true,     // true: la reproducción se para al final del tramo de la posición seleccionada
};
const CAL_PENDIENTES = new Map();  // `${grabación}:${movimiento}` -> {temporizador, grabacion, movimiento, datos}
const CAL_FALLIDAS = new Map();    // lo que no se pudo guardar (sin conexión): se reintenta
let calGuardando = 0;

const cv = $('cal-video'), calCtx = $('cal-lienzo').getContext('2d');
const calBarra = $('cal-barra');
const duracionVideo = () => (Number.isFinite(cv.duration) && cv.duration > 0 ? cv.duration : C.g?.duracion || 1);
const pctVideo = (t) => `${(100 * Math.min(Math.max(t, 0), duracionVideo())) / duracionVideo()}%`;
const movCal = (n) => C.g.resultado.movimientos[n - 1];
const calificados = () => Object.values(C.notas).filter((c) => c.nota != null).length;

function ventana(n) {
  const p = C.P[n - 1];
  if (p == null) return null;
  return { a: Math.max(0, p - MEDIO_TRAMO), b: Math.min(duracionVideo(), p + MEDIO_TRAMO) };
}

/** Posición cuya marca ya pasó más recientemente en el segundo t (null antes de la 1.ª marca). */
function posicionEnTiempo(t) {
  let mejor = null, mejorT = -Infinity;
  C.P.forEach((p, i) => {
    if (p != null && p <= t && p > mejorT) { mejorT = p; mejor = i + 1; }
  });
  return mejor;
}

/** Mide el desfase del esqueleto (una vez por dispositivo) y lo recuerda. */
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
  Object.assign(C, { g: null, sel: 1, notas: {}, P: [], E: null, A: 0, repetir: false, comentario: false, limitar: true });
  $('btn-cal-tramo').setAttribute('aria-pressed', 'false');
  $('btn-cal-lento').setAttribute('aria-pressed', 'false');
  cv.playbackRate = 1;

  $('cal-cargando').hidden = false;
  $('cal-cargando').textContent = 'Cargando la grabación…';
  ['cal-nombre', 'cal-detalle', 'cal-hechos', 'cal-num', 'cal-mov', 'cal-desc'].forEach((x) => { $(x).textContent = ''; });
  $('cal-celdas').innerHTML = '';
  $('cal-marcas').innerHTML = '';
  estadoGuardado();
  cv.removeAttribute('src');
  cv.load();
  try {
    const [g] = await Promise.all([nube.abrirParaCalificar(id), modeloListo]);
    if (actual !== 'p-calificar') return;
    C.g = g;
    for (const [n, c] of Object.entries(g.calificaciones)) {
      C.notas[n] = { nota: c.nota, errores: c.errores || [], comentario: c.comentario || '', inicio_s: c.inicio_s, fin_s: c.fin_s };
    }
    C.P = Array.from({ length: totalMovimientos }, (_, i) => g.posiciones[i] ?? null);
    C.A = g.analisis?.adelanto_video || 0;
    const medirDesfase = !g.analisis?.adelanto_medido;
    if (medirDesfase && Number.isFinite(parseFloat(localStorage.getItem(`kata.adelanto.${id}`)))) {
      C.A = parseFloat(localStorage.getItem(`kata.adelanto.${id}`));
    }
    try { C.E = prepararEsqueleto(M, esqueletoDeAnalisis(g.analisis)); } catch (e) { console.warn(e); }
    $('cal-nombre').textContent = g.estudiante;
    $('cal-detalle').textContent = `Heian Shodan · ${fechaCorta(g.grabada)} · ${mmss(g.duracion || 0)}`;
    C.sel = g.resultado.movimientos.find((m) => C.notas[m.numero]?.nota == null)?.numero ?? 1;
    $('cal-cargando').textContent = 'Cargando el video…';
    cv.src = g.videoUrl;
    await new Promise((ok) => { cv.onloadedmetadata = ok; cv.onerror = ok; setTimeout(ok, 20000); });
    if (cv.error) throw new Error('No se pudo cargar el video.');
    if (cv.duration === Infinity) {  // los webm del grabador no traen la duración
      cv.currentTime = 1e9;
      await new Promise((ok) => { cv.ondurationchange = ok; setTimeout(ok, 3000); });
      cv.currentTime = 0;
    }
    if (actual !== 'p-calificar' || C.g !== g) return;
    $('cal-cargando').hidden = true;
    irPosicion(C.sel, false);
    estadoGuardado();
    if (!C.bucle) { C.bucle = true; requestAnimationFrame(bucleCalificar); }
    if (medirDesfase && localStorage.getItem(`kata.adelanto.${id}`) == null) sincronizarCal(g, id);
  } catch (e) {
    console.warn(e);
    $('cal-cargando').textContent = `No se pudo abrir: ${nube.textoError(e)}`;
  }
}

salir['p-calificar'] = () => { C.bucle = false; cv.pause(); guardarCalificacionesYa(); };

/** Va a la posición n. Con `reproducir`, la reproduce una vez de principio a fin de su tramo. */
function irPosicion(n, reproducir = true) {
  C.sel = Math.min(totalMovimientos, Math.max(1, n));
  C.comentario = false;
  C.limitar = true;
  cv.pause();
  const v = ventana(C.sel);
  if (v) {
    cv.currentTime = v.a;
    if (reproducir) cv.play().catch(() => {});
  }
  pintarCalificar();
}

function bucleCalificar() {
  if (!C.bucle) return;
  if (C.g) {
    const t = cv.currentTime;
    $('cal-cabezal').style.left = pctVideo(t);
    $('cal-barra-hecha').style.width = pctVideo(t);
    $('cal-tiempo').textContent = `${mmss(t)} / ${mmss(duracionVideo())}`;
    const v = C.limitar && ventana(C.sel);
    if (v && !cv.paused && t >= v.b) {
      if (C.repetir) cv.currentTime = v.a;
      else cv.pause();
    }
    // Al reproducir el video completo, la posición a calificar sigue a la reproducción.
    if (!C.limitar && !cv.paused) {
      const n = posicionEnTiempo(t);
      if (n && n !== C.sel && document.activeElement !== $('cal-comentario')) {
        C.sel = n;
        pintarCalificar();
      }
    }
    const caja = $('cal-caja'), lienzo = $('cal-lienzo'), dpr = window.devicePixelRatio || 1;
    const W = Math.round(caja.clientWidth * dpr), H = Math.round(caja.clientHeight * dpr);
    if (lienzo.width !== W || lienzo.height !== H) { lienzo.width = W; lienzo.height = H; }
    calCtx.clearRect(0, 0, W, H);
    const E = C.E, tm = t - C.A;
    if (C.esqueleto && E?.T) {
      const i = Math.round((tm - E.t[0]) * M.fps);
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

// ---------------------------------------------------------------- línea de tiempo: el admin marca las posiciones
const buscarCal = (e) => {
  const r = calBarra.getBoundingClientRect();
  C.limitar = false;
  cv.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duracionVideo();
};
calBarra.addEventListener('pointerdown', (e) => {
  if (!C.g) return;
  calBarra.setPointerCapture(e.pointerId);
  buscarCal(e);
});
calBarra.addEventListener('pointermove', (e) => { if (calBarra.hasPointerCapture(e.pointerId)) buscarCal(e); });
calBarra.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') cv.currentTime += 1;
  if (e.key === 'ArrowLeft') cv.currentTime = Math.max(0, cv.currentTime - 1);
});

function renderizarMarcas(n) {
  const marcas = $('cal-marcas');
  marcas.innerHTML = '';
  C.P.forEach((t, i) => {
    if (t == null) return;
    const punto = document.createElement('div');
    punto.className = `cal-marca-punto${i + 1 === n ? ' actual' : ''}`;
    punto.style.left = pctVideo(t);
    punto.textContent = i + 1;
    punto.title = `Posición ${i + 1}`;
    punto.onpointerdown = (e) => e.stopPropagation();
    punto.onclick = () => irPosicion(i + 1);
    marcas.append(punto);
  });
}

function pintarCeldas(n) {
  const celdas = $('cal-celdas');
  celdas.innerHTML = '';
  for (let i = 1; i <= totalMovimientos; i++) {
    const nota = C.notas[i]?.nota;
    const el = document.createElement('button');
    el.className = i === n ? 'elegido' : nota != null ? 'hecho' : '';
    el.innerHTML = `<span>${i}</span><b>${nota ?? ''}</b>`;
    el.setAttribute('aria-label', `Posición ${i}${nota != null ? `: nota ${nota}` : ''}`);
    el.disabled = C.P[i - 1] == null;
    el.onclick = () => irPosicion(i);
    celdas.append(el);
  }
  celdas.children[n - 1]?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
}

function pintarCalificar() {
  if (!C.g) return;
  const n = C.sel, c = C.notas[n] || {}, p = C.P[n - 1], mov = movCal(n);
  const d = describirMovimiento(M.movimientos[n - 1], mov.posicion);
  $('cal-num').textContent = `Posición ${n} de ${totalMovimientos}`;
  $('cal-mov').textContent = d.nombre;
  $('cal-desc').textContent = d.descripcion;
  $('cal-escala-mov').textContent = p != null ? `Posición ${n} en ${mmss(p)}` : '';
  $('cal-escala-fin').textContent = mmss(duracionVideo());
  const v = ventana(n);
  $('cal-barra-tramo').style.left = v ? pctVideo(v.a) : '0%';
  $('cal-barra-tramo').style.width = v ? `${(100 * (v.b - v.a)) / duracionVideo()}%` : '0%';
  renderizarMarcas(n);
  pintarCeldas(n);
  $('btn-cal-anterior').disabled = n === 1;
  $('btn-cal-siguiente-mov').disabled = n === totalMovimientos;
  const hechos = calificados();
  $('cal-hechos').textContent = `${hechos} de ${totalMovimientos} calificados`;
  $('cal-progreso').style.width = `${(100 * hechos) / totalMovimientos}%`;
  $('cal-sin-marcar').hidden = p != null;
  $('cal-evaluacion').hidden = p == null;
  if (p == null) return;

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
  }
  const caja = $('cal-comentario'), deQuien = `${C.g.id}:${n}`;
  if (caja.dataset.mov !== deQuien || document.activeElement !== caja) {
    caja.value = c.comentario || '';
    caja.dataset.mov = deQuien;
  }
  const conComentario = C.comentario || !!c.comentario;
  $('cal-caja-comentario').hidden = !conComentario;
  $('btn-cal-comentario').hidden = conComentario;
  $('cal-siguiente-caja').hidden = c.nota == null;
  $('btn-cal-siguiente').textContent = n < totalMovimientos ? 'Siguiente posición →' : 'Volver a la lista';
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

// ---------------------------------------------------------------- navegación y video
$('btn-cal-anterior').onclick = () => irPosicion(C.sel - 1);
$('btn-cal-siguiente-mov').onclick = () => irPosicion(C.sel + 1);
$('btn-cal-siguiente').onclick = () => { if (C.sel < totalMovimientos) irPosicion(C.sel + 1); else volver(); };

$('btn-cal-play').onclick = () => {
  if (!C.g) return;
  if (!cv.paused) { cv.pause(); return; }
  const v = C.limitar && ventana(C.sel);
  if (v && (cv.currentTime < v.a || cv.currentTime >= v.b - 0.05)) cv.currentTime = v.a;
  else if (cv.ended) cv.currentTime = 0;
  cv.play().catch(() => {});
};
$('btn-cal-todo').onclick = () => {
  if (!C.g) return;
  C.limitar = false;
  cv.pause();
  cv.currentTime = 0;
  cv.play().catch(() => {});
};
cv.addEventListener('play', () => { $('btn-cal-play').innerHTML = ICONO_PAUSA; $('btn-cal-play').setAttribute('aria-label', 'Pausa'); });
cv.addEventListener('pause', () => { $('btn-cal-play').innerHTML = ICONO_PLAY; $('btn-cal-play').setAttribute('aria-label', 'Reproducir'); });
const ICONO_PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
const ICONO_PAUSA = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';

$('btn-cal-tramo').onclick = (e) => {
  if (!C.g) return;
  C.repetir = !C.repetir;
  e.currentTarget.setAttribute('aria-pressed', String(C.repetir));
  if (C.repetir && ventana(C.sel)) irPosicion(C.sel);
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
