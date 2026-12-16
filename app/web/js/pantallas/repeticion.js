// Pantalla p-repeticion: el video con el esqueleto encima y la línea de tiempo con los 21 movimientos y sus errores.
import { describir, prepararEsqueleto } from '../modelo.js';
import { describirMovimiento } from '../kata.js';
import { dibujarEsqueleto } from '../pose.js';
import * as alm from '../almacen.js';
import { $, COLOR, esc, mmss } from '../util.js';
import { M, modeloListo } from '../estado.js';
import { ir, salir } from '../navegacion.js';
import { INT } from './resultado.js';

// ============================================================================ repetición
const R = { video: $('rep-video'), lienzo: $('rep-lienzo'), ctx: $('rep-lienzo').getContext('2d'), sel: 1, E: null, url: null, bucle: false, esqueleto: true };
export async function abrirRepeticion(n) {
  ir('p-repeticion');
  R.sel = n;
  R.E = R.E?.id === INT.id ? R.E : { id: INT.id, ...prepararEsqueleto(M || (await modeloListo), INT.crudo) };
  if (R.url) URL.revokeObjectURL(R.url);
  R.url = INT.video ? URL.createObjectURL(INT.video) : null;
  R.video.src = R.url || INT.videoUrl || '';
  R.video.playbackRate = 1;
  $('btn-rep-lento').setAttribute('aria-pressed', 'false');
  await new Promise((ok) => { R.video.onloadedmetadata = ok; R.video.onerror = ok; setTimeout(ok, 3000); });
  if (R.video.duration === Infinity) {  // los webm de MediaRecorder no traen la duración: se fuerza a calcularla
    R.video.currentTime = 1e9;
    await new Promise((ok) => { R.video.ondurationchange = ok; setTimeout(ok, 2000); });
  }
  pintarMarcas();
  elegir(n, true);
  if (!R.bucle) { R.bucle = true; requestAnimationFrame(bucleRepeticion); }
}
salir['p-repeticion'] = () => { R.bucle = false; R.video.pause(); };
const duracionRep = () => (Number.isFinite(R.video.duration) && R.video.duration > 0 ? R.video.duration : INT.duracion || 1);
const momentoDe = (m) => (m.momento ?? m.momento_aprox ?? 0);

function pintarMarcas() {
  const caja = $('rep-marcas');
  caja.innerHTML = '';
  for (const m of INT.resultado.movimientos) {
    const b = document.createElement('button');
    b.className = 'marca-mov';
    b.style.left = `${(100 * momentoDe(m)) / duracionRep()}%`;
    b.style.background = COLOR[m.estado];
    b.setAttribute('aria-label', `Movimiento ${m.numero}`);
    b.onclick = (e) => { e.stopPropagation(); elegir(m.numero, true); };
    caja.append(b);
  }
}
function elegir(n, saltar = false) {
  R.sel = n;
  const m = INT.resultado.movimientos[n - 1];
  if (saltar) { R.video.pause(); R.video.currentTime = Math.max(0, momentoDe(m)); }
  [...$('rep-marcas').children].forEach((b, i) => b.classList.toggle('elegida', i === n - 1));
  const d = describirMovimiento(M.movimientos[n - 1], m.posicion);
  $('rep-chip-num').textContent = `${n} / 21`;
  $('btn-rep-anterior').disabled = n <= 1;
  $('btn-rep-siguiente').disabled = n >= INT.resultado.movimientos.length;
  $('rep-num').textContent = `MOVIMIENTO ${n}${m.aprox ? ' · MOMENTO APROXIMADO' : ''}`;
  $('rep-nombre').textContent = d.nombre;
  $('rep-desc').textContent = '';
  $('rep-desc').hidden = true;
  let html = '';
  if (m.estado === 'no') {
    html = '<div class="problema"><span class="signo" style="background:#A6ACB8;color:#14161A">?</span><div><b>No reconocido</b></div></div>';
  } else if (!m.problemas.length) {
    html = '<div class="problema"><span class="signo ok">✓</span><div><b>Bien</b></div></div>';
  } else {
    for (const p of m.problemas) html += `<div class="problema"><span class="signo">✗</span><div><b>${esc(describir(p.articulacion, p.dif).error)}</b></div></div>`;
  }
  $('rep-problemas').innerHTML = html;
  document.querySelectorAll('[data-opinion]').forEach((b) => b.setAttribute('aria-pressed', String(INT.opiniones?.[n] === b.dataset.opinion)));
}
function bucleRepeticion() {
  if (!R.bucle) return;
  const v = R.video, caja = $('rep-caja'), dpr = window.devicePixelRatio || 1;
  const W = Math.round(caja.clientWidth * dpr), H = Math.round(caja.clientHeight * dpr);
  if (R.lienzo.width !== W || R.lienzo.height !== H) { R.lienzo.width = W; R.lienzo.height = H; }
  const ctx = R.ctx;
  ctx.clearRect(0, 0, W, H);
  const dur = duracionRep(), t = v.currentTime;
  $('rep-tiempo').innerHTML = `${mmss(t)} <span class="gris">/ ${mmss(dur)}</span>`;
  $('rep-hecha').style.width = `${(100 * t) / dur}%`;
  $('rep-cabezal').style.left = `${(100 * t) / dur}%`;
  // movimiento elegido: mientras se reproduce, el último que ya pasó
  if (!v.paused) {
    const movs = INT.resultado.movimientos;
    let n = 1;
    for (const m of movs) if (momentoDe(m) <= t + 0.05) n = m.numero;
    if (n !== R.sel) elegir(n);
  }
  const E = R.E;
  if (R.esqueleto && E && E.T) {
    const i = Math.round((t - E.t[0]) * M.fps);
    if (i >= 0 && i < E.T && E.hay[i]) {
      const aspecto = (v.videoWidth || 16) / (v.videoHeight || 9);
      let w = W, h = W / aspecto;
      if (h > H) { h = H; w = H * aspecto; }
      ctx.save();
      ctx.translate((W - w) / 2, (H - h) / 2);
      const m = INT.resultado.movimientos[R.sel - 1];
      let colores = null, destacar = [];
      if (m && m.momento !== null && Math.abs(t - m.momento) < 0.35) {
        destacar = m.problemas.map((p) => p.articulacion);
        colores = [...Array(8).keys()].map((k) => (destacar.includes(k) ? COLOR.varias : COLOR.bien));
      }
      dibujarEsqueleto(ctx, E.img.subarray(i * 99, i * 99 + 99), w, h, { colores, destacar, grosor: 2.2 * dpr });
      ctx.restore();
    }
  }
  requestAnimationFrame(bucleRepeticion);
}
$('btn-rep-play').onclick = () => {
  if (R.video.paused) {
    if (R.video.ended) R.video.currentTime = 0;
    R.video.play().catch(() => {});
  } else R.video.pause();
};
R.video.addEventListener('play', () => { $('btn-rep-play').innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>'; $('btn-rep-play').setAttribute('aria-label', 'Pausa'); });
R.video.addEventListener('pause', () => { $('btn-rep-play').innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>'; $('btn-rep-play').setAttribute('aria-label', 'Reproducir'); });
$('btn-rep-lento').onclick = (e) => {
  const lento = R.video.playbackRate !== 0.5;
  R.video.playbackRate = lento ? 0.5 : 1;
  e.currentTarget.setAttribute('aria-pressed', String(lento));
};
$('btn-rep-esqueleto').onclick = (e) => {
  R.esqueleto = !R.esqueleto;
  e.currentTarget.textContent = `Esqueleto: ${R.esqueleto ? 'sí' : 'no'}`;
  e.currentTarget.setAttribute('aria-pressed', String(R.esqueleto));
};
/** Las flechas recorren los 21 movimientos uno a uno, estén bien o no. */
function saltarMovimiento(dir) {
  const n = R.sel + dir;
  if (n >= 1 && n <= INT.resultado.movimientos.length) elegir(n, true);
}
$('btn-rep-anterior').onclick = () => saltarMovimiento(-1);
$('btn-rep-siguiente').onclick = () => saltarMovimiento(1);
function buscarEnLinea(e) {
  const caja = $('rep-linea').getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - caja.left) / caja.width));
  R.video.currentTime = x * duracionRep();
}
$('rep-linea').addEventListener('pointerdown', (e) => { if (e.target.classList.contains('marca-mov')) return; buscarEnLinea(e); });
$('rep-linea').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') R.video.currentTime = Math.min(duracionRep(), R.video.currentTime + 1);
  if (e.key === 'ArrowLeft') R.video.currentTime = Math.max(0, R.video.currentTime - 1);
});
document.querySelectorAll('[data-opinion]').forEach((b) => {
  b.onclick = async () => {
    INT.opiniones = { ...(INT.opiniones || {}), [R.sel]: b.dataset.opinion };
    await alm.guardarIntento(INT);
    elegir(R.sel);
  };
});
