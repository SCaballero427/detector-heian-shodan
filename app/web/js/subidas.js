// Compartir con los senseis: la cola de subidas, retirar de la nube y la tarjeta de la pantalla de resultado.
import { CONFIG } from './config.js';
import { iniciarPose } from './pose.js';
import * as alm from './almacen.js';
import * as nube from './nube.js';
import { analisisParaCompartir, nuevoUuid, resumenResultado, videoParaCompartir } from './compartir.js';
import { $, esc } from './util.js';
import { puedeCompartir } from './estado.js';
import { actual, entrar } from './navegacion.js';
import { dialogo } from './dialogo.js';
import { desfaseVideo } from './analisis.js';
import { INT } from './pantallas/resultado.js';

// ============================================================================ compartir con los senseis
// Estado en intento.nube: {estado: 'no' | 'pendiente' | 'error' | 'compartida', id (uuid en la nube), consentimiento, error}
export const VIVOS = new Map();   // grabaciones en la cola de subida: el mismo objeto en todas las pantallas
export const AVANCE = new Map();  // id -> {fase: 'cola' | 'preparando' | 'subiendo', p: 0-1}
let colaSubidas = Promise.resolve();
export const estadoNube = (x) => (AVANCE.has(x.id) ? 'subiendo' : x.nube?.estado || 'no');
const pctAvance = (a) => (a?.fase === 'preparando' ? 0.5 * a.p : a?.fase === 'subiendo' ? 0.5 + 0.5 * a.p : 0);
const textoAvance = (a) => (!a || a.fase === 'cola' ? 'En espera…'
  : a.fase === 'preparando' ? `Preparando el video (pixelando la cara)… ${Math.round(100 * a.p)} %` : `Subiendo… ${Math.round(100 * a.p)} %`);
export const htmlAvance = (id) => `<div class="avance" data-avance="${id}"><span class="texto-avance gris">${textoAvance(AVANCE.get(id))}</span>
  <div class="barra clara"><div style="width:${Math.round(100 * pctAvance(AVANCE.get(id)))}%"></div></div></div>`;

/** Pone una grabación en la cola de subida. Va una cada vez: preparar el video ocupa el teléfono lo que dura. */
export function subir(intento) {
  if (AVANCE.has(intento.id) || !intento.video || !intento.nube?.id || !puedeCompartir()) return;
  VIVOS.set(intento.id, intento);
  AVANCE.set(intento.id, { fase: 'cola', p: 0 });
  repintarNube(intento, true);
  colaSubidas = colaSubidas.then(() => subirAhora(intento));
}
async function subirAhora(intento) {
  const avanzar = (fase, p) => { AVANCE.set(intento.id, { fase, p }); repintarNube(intento); };
  try {
    avanzar('preparando', 0);
    const { video, adelanto } = await videoParaCompartir(intento, (p) => avanzar('preparando', p));
    // Tampoco el grabador de la copia empieza justo en su primer fotograma (medido: 0,1–0,25 s), y con ese desfase el
    // esqueleto iría por delante de la persona: se mide en la copia igual que en la grabación.
    const medido = await iniciarPose().then(() => desfaseVideo(video, intento.crudo)).catch(() => null);
    avanzar('subiendo', 0);
    await nube.subirGrabacion({
      id: intento.nube.id, grabada: intento.fecha, duracion: intento.duracion, resultado: resumenResultado(intento),
      consentimiento: intento.nube.consentimiento, versionModelo: intento.resultado.version_modelo,
      video, analisis: analisisParaCompartir(intento, medido ?? adelanto, medido != null),
    }, (p) => avanzar('subiendo', p));
    intento.nube = { ...intento.nube, estado: 'compartida', error: null, subida: new Date().toISOString() };
  } catch (e) {
    console.warn(e);
    intento.nube = { ...intento.nube, estado: 'error', error: nube.textoError(e) };
  } finally {
    AVANCE.delete(intento.id);
    VIVOS.delete(intento.id);
    await alm.guardarIntento(intento).catch(() => {});
    repintarNube(intento, true);
  }
}
/** Actualiza lo que se ve de una subida: solo la barra (completo = false) o la tarjeta y la lista enteras. */
function repintarNube(intento, completo = false) {
  if (completo) {
    if (actual === 'p-resultado' && INT?.id === intento.id) pintarCompartir();
    if (actual === 'p-grabaciones') entrar['p-grabaciones']();
    return;
  }
  const a = AVANCE.get(intento.id);
  document.querySelectorAll(`[data-avance="${intento.id}"]`).forEach((el) => {
    el.querySelector('.barra > div').style.width = `${Math.round(100 * pctAvance(a))}%`;
    el.querySelector('.texto-avance').textContent = textoAvance(a);
  });
}
export async function reanudarSubidas() {
  if (!puedeCompartir()) return;
  for (const x of await alm.listarIntentos()) if (['pendiente', 'error'].includes(x.nube?.estado)) subir(x);
}

/** Retira una grabación de la nube (con sus calificaciones). `x` es un intento del teléfono o {nube: {id}} si ya no está. */
export async function retirar(x, { preguntar = true } = {}) {
  if (AVANCE.has(x.id)) return false;
  if (preguntar) {
    const si = await dialogo('¿Retirar esta grabación?', 'Se borrará de la nube, con las calificaciones que tenga, y los senseis dejarán de verla.'
      + (x.id ? ' En este dispositivo se queda.' : ''), [{ texto: 'Cancelar', valor: false }, { texto: 'Retirar y borrar', clase: 'primario', valor: true }]);
    if (!si) return false;
  }
  try {
    await nube.retirarGrabacion(x.nube.id);
  } catch (e) {
    await dialogo('No se pudo retirar', nube.textoError(e));
    return false;
  }
  if (x.id) {
    x.nube = { estado: 'no' };
    await alm.guardarIntento(x);
    repintarNube(x, true);
  } else if (actual === 'p-grabaciones') entrar['p-grabaciones']();
  return true;
}

/** Tarjeta de la pantalla de resultado: compartir, progreso, compartida o error. */
export function pintarCompartir() {
  const caja = $('res-compartir');
  caja.className = '';
  caja.innerHTML = '';
  if (!puedeCompartir()) return;
  if (!INT.video) {
    caja.innerHTML = '<p class="pie">Este video no se puede compartir: no está guardado en este dispositivo.</p>';
    return;
  }
  caja.className = 'tarjeta-nube';
  const estado = estadoNube(INT);
  if (estado === 'subiendo') {
    caja.innerHTML = `<b>Compartiendo con los senseis</b>${htmlAvance(INT.id)}
      <span class="gris">Puedes seguir usando la app. Si la cierras, seguirá la próxima vez que la abras.</span>`;
  } else if (estado === 'compartida') {
    caja.innerHTML = `<div class="fila-entre"><b>Compartida con los senseis</b><span class="estado-nube compartida">Compartida</span></div>
      <span class="gris">La calificarán movimiento a movimiento. Esas calificaciones no se muestran aquí.</span>
      <div class="acciones-fila"><button class="btn-chico peligro" id="btn-res-retirar">Retirar y borrar de la nube</button></div>`;
    $('btn-res-retirar').onclick = () => retirar(INT);
  } else if (estado === 'error' || estado === 'pendiente') {
    caja.innerHTML = `<div class="fila-entre"><b>Aún no se ha compartido</b><span class="estado-nube error">Pendiente</span></div>
      <span class="gris">${esc(INT.nube.error || 'La subida se cortó.')} Se volverá a intentar al abrir la app.</span>
      <div class="acciones-fila"><button class="btn-chico verde" id="btn-res-reintentar">Reintentar ahora</button><button class="btn-chico" id="btn-res-cancelar">No compartir</button></div>`;
    $('btn-res-reintentar').onclick = () => subir(INT);
    $('btn-res-cancelar').onclick = () => retirar(INT, { preguntar: false });
  } else {
    caja.innerHTML = `<b>¿La compartes con tus senseis?</b>
      <span class="gris">La calificarán movimiento a movimiento y servirá para mejorar el modelo. Se sube con la cara pixelada.</span>
      <button class="btn primario" id="btn-res-compartir">Compartir esta grabación</button>`;
    $('btn-res-compartir').onclick = () => compartir(INT);
  }
}

/** Comparte la grabación con los senseis. La autorización ya la dieron antes, fuera de la app (la app solo se envía a
 *  personas conocidas). */
export async function compartir(intento) {
  intento.nube = {
    id: intento.nube?.id || nuevoUuid(), estado: 'pendiente', error: null,
    consentimiento: { tipo: 'previa', nota: 'Autorización dada antes, fuera de la app', fecha: new Date().toISOString(), version_app: CONFIG.versionApp },
  };
  await alm.guardarIntento(intento);
  subir(intento);
  repintarNube(intento, true);
}
