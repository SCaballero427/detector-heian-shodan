// Pantalla p-admin (solo con el enlace ?admin): marca en cada grabación el segundo del video en que se hace cada una de
// las posiciones del kata y la aprueba para que los senseis la califiquen. La contraseña va en el código: es una
// plataforma de pruebas, no una protección real.
import * as nube from '../nube.js';
import { $, esc, fechaCorta, mmss } from '../util.js';
import { M, modeloListo } from '../estado.js';
import { entrar } from '../navegacion.js';
import { describirMovimiento } from '../kata.js';
import { videoParaCompartir } from '../compartir.js';
import { tituloGrabacion } from '../nombre_grabacion.js';
import { iniciarPose } from '../pose.js';
import { abrirVideo, detectarFotogramas, empaquetar } from '../analisis.js';

const CLAVE = 'kata-admin-2026';
const KATAS = { heian_shodan: { nombre: 'Heian Shodan', posiciones: 21 } };
const VISTAS = ['adm-acceso', 'adm-lista-vista', 'adm-etiquetar-vista'];
const AD = { acceso: false, kata: null, total: 0, lista: [], g: null, pos: [], sel: 1, guardando: false, rehaciendo: false };
const cv = $('adm-video');
const barra = $('adm-barra');

const completo = () => AD.pos.every((p) => p != null);
const marcadas = () => AD.pos.filter((p) => p != null).length;
const duracion = () => (Number.isFinite(cv.duration) && cv.duration > 0 ? cv.duration : AD.g?.duracion || 1);
const pct = (t) => `${(100 * Math.min(Math.max(t, 0), duracion())) / duracion()}%`;
const seg = (s) => s.toFixed(2).replace('.', ',');

function mostrar(vista) { for (const v of VISTAS) $(v).hidden = v !== vista; }
function aviso(texto) { $('adm-aviso').hidden = !texto; $('adm-aviso').textContent = texto || ''; }
function mensaje(texto, ok = false) {
  $('adm-msg').hidden = !texto;
  $('adm-msg').textContent = texto || '';
  $('adm-msg').classList.toggle('ok', ok);
}

entrar['p-admin'] = () => { if (AD.acceso) cargarLista(); else mostrar('adm-acceso'); };

$('adm-form').onsubmit = (e) => {
  e.preventDefault();
  if ($('adm-clave').value !== CLAVE) { $('adm-error').hidden = false; return; }
  $('adm-error').hidden = true;
  AD.acceso = true;
  cargarLista();
};

$('adm-kata').onchange = () => {
  AD.kata = $('adm-kata').value || null;
  AD.total = AD.kata ? KATAS[AD.kata].posiciones : 0;
  cargarLista();
};

async function cargarLista() {
  mostrar('adm-lista-vista');
  aviso('');
  if (!AD.kata) {
    AD.lista = [];
    $('adm-lista').innerHTML = '<p class="vacio">Elige el kata para ver sus grabaciones.</p>';
    return;
  }
  $('adm-lista').innerHTML = '<p class="vacio">Cargando…</p>';
  try {
    await nube.entrarAdmin();
    AD.lista = await nube.listaParaEtiquetar(AD.kata);
  } catch (e) {
    console.warn(e);
    aviso(nube.textoError(e));
    AD.lista = [];
  }
  pintarLista();
}

function pintarLista() {
  const caja = $('adm-lista');
  caja.innerHTML = '';
  if (!AD.lista.length) { caja.innerHTML = '<p class="vacio">No hay grabaciones de este kata.</p>'; return; }
  for (const g of AD.lista) {
    const n = g.posiciones.filter((p) => p != null).length;
    const [etq, clase] = g.aprobada ? ['Aprobada', 'compartida'] : n === AD.total ? ['Lista para aprobar', 'nueva'] : n ? [`${n} de ${AD.total}`, 'error'] : ['Sin etiquetar', 'nueva'];
    const b = document.createElement('button');
    b.className = 'fila-prof adm-grabacion';
    b.innerHTML = `<div><b>${esc(tituloGrabacion(g))}</b><span class="gris">${esc(g.estudiante)} · ${fechaCorta(g.grabada)} · ${mmss(g.duracion || 0)}</span></div>
      <span class="estado-nube ${clase}">${etq}</span>`;
    b.onclick = () => abrirEtiquetar(g.id);
    caja.append(b);
  }
}

async function abrirEtiquetar(id) {
  mostrar('adm-etiquetar-vista');
  cv.pause();
  cv.removeAttribute('src');
  cv.load();
  mensaje('');
  $('adm-quien').textContent = 'Cargando…';
  try {
    const [g] = await Promise.all([nube.abrirParaEtiquetar(id), modeloListo]);
    AD.g = g;
    AD.pos = Array.from({ length: AD.total }, (_, i) => g.posiciones[i] ?? null);
    AD.sel = Math.max(1, AD.pos.findIndex((p) => p == null) + 1);
    $('adm-quien').textContent = `${tituloGrabacion(g)} · ${g.estudiante} · ${fechaCorta(g.grabada)}`;
    cv.src = g.videoUrl;
    await new Promise((ok) => { cv.onloadedmetadata = ok; cv.onerror = ok; setTimeout(ok, 20000); });
    if (cv.error) throw new Error('No se pudo cargar el video.');
    if (cv.duration === Infinity) {
      cv.currentTime = 1e9;
      await new Promise((ok) => { cv.ondurationchange = ok; setTimeout(ok, 3000); });
      cv.currentTime = 0;
    }
    pintar();
  } catch (e) {
    console.warn(e);
    mensaje(`No se pudo abrir: ${nube.textoError(e)}`);
  }
}

function pintar() {
  const n = AD.sel, p = AD.pos[n - 1];
  const d = describirMovimiento(M.movimientos[n - 1], AD.g.movimientos[n - 1]);
  $('adm-num').textContent = `Posición ${n} de ${AD.total}`;
  $('adm-nombre').textContent = d.nombre;
  $('adm-marca-texto').textContent = p == null ? 'Sin marcar. Pon el video en el momento en que se hace y pulsa «Marcar aquí».' : `Marcada en ${seg(p)} s`;
  $('adm-marcar').textContent = p == null ? 'Marcar aquí' : 'Mover marca aquí';
  $('adm-quitar').disabled = p == null;
  $('adm-ant').disabled = n === 1;
  $('adm-sig').disabled = n === AD.total;
  $('adm-cuenta').textContent = `${marcadas()} de ${AD.total} marcadas`;
  $('adm-estado').textContent = AD.g.aprobada ? 'Aprobada' : 'Sin aprobar';
  $('btn-adm-guardar').disabled = AD.guardando;
  $('btn-adm-aprobar').disabled = AD.guardando || !completo();
  const marcas = $('adm-marcas');
  marcas.innerHTML = '';
  AD.pos.forEach((t, i) => {
    if (t == null) return;
    const punto = document.createElement('div');
    punto.className = `cal-marca-punto${i + 1 === n ? ' actual' : ''}`;
    punto.style.left = pct(t);
    punto.textContent = i + 1;
    punto.title = `Posición ${i + 1} en ${seg(t)} s`;
    punto.onpointerdown = (e) => e.stopPropagation();
    punto.onclick = () => irA(i + 1);
    marcas.append(punto);
  });
  pintarTiempo();
}

function pintarTiempo() {
  const t = cv.currentTime;
  $('adm-cabezal').style.left = pct(t);
  $('adm-hecha').style.width = pct(t);
  $('adm-tiempo').textContent = `${mmss(t)} / ${mmss(duracion())}`;
}

function bucle() {
  if (AD.g && !$('adm-etiquetar-vista').hidden) pintarTiempo();
  requestAnimationFrame(bucle);
}
requestAnimationFrame(bucle);

function irA(n) {
  AD.sel = Math.min(AD.total, Math.max(1, n));
  cv.pause();
  const p = AD.pos[AD.sel - 1];
  if (p != null) cv.currentTime = p;
  pintar();
}

$('adm-ant').onclick = () => irA(AD.sel - 1);
$('adm-sig').onclick = () => irA(AD.sel + 1);
$('adm-marcar').onclick = () => {
  AD.pos[AD.sel - 1] = Math.round(cv.currentTime * 100) / 100;
  if (AD.sel < AD.total) AD.sel++;
  mensaje('');
  pintar();
};
$('adm-quitar').onclick = () => { AD.pos[AD.sel - 1] = null; mensaje(''); pintar(); };

$('adm-play').onclick = () => { if (cv.paused) cv.play().catch(() => {}); else cv.pause(); };
cv.addEventListener('play', () => { $('adm-play').textContent = 'Pausa'; });
cv.addEventListener('pause', () => { $('adm-play').textContent = 'Reproducir'; });
$('adm-atras-paso').onclick = () => { cv.pause(); cv.currentTime = Math.max(0, cv.currentTime - 0.1); };
$('adm-adelante-paso').onclick = () => { cv.pause(); cv.currentTime = Math.min(duracion(), cv.currentTime + 0.1); };

const buscar = (e) => {
  const r = barra.getBoundingClientRect();
  cv.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * duracion();
};
barra.addEventListener('pointerdown', (e) => {
  if (!AD.g) return;
  barra.setPointerCapture(e.pointerId);
  buscar(e);
});
barra.addEventListener('pointermove', (e) => { if (barra.hasPointerCapture(e.pointerId)) buscar(e); });

async function guardar(aprobar) {
  if (AD.guardando || (aprobar && !completo())) return;
  AD.guardando = true;
  const antes = AD.g.aprobada;
  const aprobada = aprobar || (antes && completo());
  try {
    await nube.guardarPosiciones(AD.g.id, AD.pos, aprobada);
    AD.g.posiciones = [...AD.pos];
    AD.g.aprobada = aprobada;
    if (aprobar) mensaje('Aprobada: los senseis ya pueden calificarla.', true);
    else if (antes && !aprobada) mensaje('Guardado. Como faltan posiciones, ya no está aprobada.');
    else mensaje('Guardado.', true);
  } catch (e) {
    console.warn(e);
    mensaje(nube.textoError(e));
  } finally {
    AD.guardando = false;
    pintar();
  }
}
$('btn-adm-guardar').onclick = () => guardar(false);
$('btn-adm-aprobar').onclick = () => guardar(true);

$('btn-adm-rehacer').onclick = () => $('adm-archivo').click();
$('adm-archivo').onchange = () => {
  const archivo = $('adm-archivo').files[0];
  $('adm-archivo').value = '';
  if (archivo) rehacerCensura(archivo);
};

function duracionDe(archivo) {
  return new Promise((ok, mal) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { ok(v.duration); URL.revokeObjectURL(v.src); };
    v.onerror = () => mal(new Error('No se pudo leer ese video.'));
    v.src = URL.createObjectURL(archivo);
  });
}

async function rehacerCensura(archivo) {
  if (AD.rehaciendo || !AD.g) return;
  AD.rehaciendo = true;
  $('btn-adm-rehacer').disabled = true;
  cv.pause();
  try {
    const medida = await duracionDe(archivo);
    if (!Number.isFinite(medida) || Math.abs(medida - AD.g.duracion) > 1.5) {
      throw new Error(`Ese video dura ${seg(medida)} s y la grabación ${seg(AD.g.duracion)} s: no parece el mismo.`);
    }
    mensaje('Detectando la persona en el video…');
    await Promise.all([iniciarPose(), modeloListo]);
    const v = document.createElement('video');
    await abrirVideo(v, archivo);
    const muestras = await detectarFotogramas(v, v.duration, (p) => mensaje(`Detectando la persona… ${Math.round(100 * p)} %`));
    const crudo = empaquetar(muestras);
    const { video } = await videoParaCompartir({ video: archivo, crudo, duracion: AD.g.duracion },
      (p) => mensaje(`Pixelando la cara… ${Math.round(100 * p)} %`));
    mensaje('Subiendo el video…');
    await nube.reemplazarVideo(AD.g.videoPath, video);
    cv.src = await nube.urlVideo(AD.g.videoPath);
    cv.load();
    mensaje('Censura rehecha. Las posiciones y la aprobación no han cambiado.', true);
  } catch (e) {
    console.warn(e);
    mensaje(nube.textoError(e));
  } finally {
    AD.rehaciendo = false;
    $('btn-adm-rehacer').disabled = false;
  }
}

$('btn-adm-lista').onclick = () => { cv.pause(); cargarLista(); };
$('btn-adm-actualizar').onclick = cargarLista;
