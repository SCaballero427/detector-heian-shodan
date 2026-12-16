// La vista de cámara (pantalla p-camara): abrir la cámara, el bucle que busca el esqueleto en cada imagen, los avisos
// sobre la imagen y el cambio entre sus pasos. Cada paso está en su archivo: camara_nivel.js (paso 3), camara_marca.js
// (paso 4) y camara_kata.js (la kata).
import { detectar, dibujarEsqueleto, iniciarPose } from '../pose.js';
import * as cam from '../camara.js';
import { Historial, encuadre } from '../guia.js';
import { decir, desbloquearAudio, estaHablando, olvidarUltimo } from '../voz.js';
import * as alm from '../almacen.js';
import { $, ICONO } from '../util.js';
import { modeloListo } from '../estado.js';
import { actual, ir, salir, volver } from '../navegacion.js';
import { entrarKata, frameKata } from './camara_kata.js';
import { entrarMarca, frameMarca } from './camara_marca.js';
import { entrarCamara, frameCamara } from './camara_nivel.js';

// ============================================================================ teléfono: abrir la cámara
$('btn-abrir-camara').onclick = async () => {
  desbloquearAudio();
  cam.activarNivel();
  cam.pantallaHorizontal();
  $('error-camara').hidden = true;
  try {
    await abrirVistaCamara('camara');
  } catch (e) {
    cam.salirPantallaCompleta();  // no se abrió la cámara: la pantalla vuelve a girar normal
    $('error-camara').hidden = false;
    $('error-camara').textContent = errorCamara(e);
  }
};
export function errorCamara(e) {
  if (!window.isSecureContext) return 'La cámara solo funciona en una página segura (https). Abre la dirección https que muestra servir_app.py.';
  if (e?.name === 'NotAllowedError') return 'No tenemos permiso para usar la cámara. Actívalo en los ajustes del navegador (el icono junto a la dirección) y vuelve a intentarlo.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'No encontramos ninguna cámara en este dispositivo.';
  return `No se pudo abrir la cámara (${e?.message || e}).`;
}

// ============================================================================ vista de cámara
export const V = {
  paso: null, video: $('cam-video'), lienzo: $('cam-lienzo'), ctx: $('cam-lienzo').getContext('2d'),
  ultimo: null, enc: { hay: false }, hist: new Historial(5), bucle: false, camaras: [], sub: {},
  luz: null, luzT: 0, uiT: 0, luzLienzo: document.createElement('canvas'),
  pasosAnteriores: [],  // para la flecha de volver al paso anterior
  espejo: false,        // cámara delantera: se enseña como un espejo
};
export const FLECHA_ATRAS = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';

/** La delantera se enseña en espejo (moverse a la derecha mueve la imagen a la derecha). El video grabado y el
 *  análisis usan la imagen sin girar, igual que con la trasera. */
export function ponerEspejo() {
  V.espejo = cam.camaraDelantera();
  $('cam-escenario').classList.toggle('espejo', V.espejo);
}
export let G = null;  // grabación en curso (la crea camara_kata.js con ponerGrabacion)
export function ponerGrabacion(g) { G = g; }

export async function abrirVistaCamara(paso) {
  const ajustes = alm.leerAjustes();
  const stream = await cam.abrirCamara(ajustes.camaraId || null).catch(async (e) => {
    if (ajustes.camaraId && e?.name === 'OverconstrainedError') return cam.abrirCamara(null);
    throw e;
  });
  V.video.srcObject = stream;
  V.camaras = await cam.listarCamaras().catch(() => []);
  // la primera vez, si hay gran angular, se usa esa
  if (!ajustes.camaraId && V.camaras[0]?.gran && cam.idCamaraActual() !== V.camaras[0].id) {
    V.video.srcObject = await cam.abrirCamara(V.camaras[0].id);
  }
  alm.guardarAjustes({ ...alm.leerAjustes(), camaraId: cam.idCamaraActual() || ajustes.camaraId || null });
  ponerEspejo();
  await V.video.play().catch(() => {});
  ir('p-camara');
  cam.mantenerPantallaEncendida();
  V.paso = null;
  V.pasosAnteriores = [];
  irPaso(paso);
  $('cam-cargando').hidden = false;
  await Promise.all([iniciarPose(), modeloListo]);
  $('cam-cargando').hidden = true;
  if (!V.bucle) { V.bucle = true; bucleCamara(); }
}

salir['p-camara'] = () => {
  V.bucle = false;
  if (G?.grabadora?.activa()) G.grabadora.detener();
  G = null;
  cam.cerrarCamara();
  V.video.srcObject = null;
  clearTimeout(V.sub.temporizador);
  clearInterval(V.sub.intervalo);
};

function ajustarEscenario() {
  const kata = $('p-camara').classList.contains('modo-kata');
  const aspecto = V.video.videoWidth && V.video.videoHeight ? V.video.videoWidth / V.video.videoHeight : 16 / 9;
  const libreAncho = window.innerWidth - (kata ? 151 : 150);
  let alto = window.innerHeight, ancho = alto * aspecto;
  if (ancho > libreAncho) { ancho = libreAncho; alto = ancho / aspecto; }
  const esc = $('cam-escenario');
  esc.style.width = `${ancho}px`;
  esc.style.height = `${alto}px`;
  esc.style.alignSelf = 'center';
  const dpr = window.devicePixelRatio || 1;
  V.lienzo.width = Math.round(ancho * dpr);
  V.lienzo.height = Math.round(alto * dpr);
  V.escala = dpr;
}
window.addEventListener('resize', () => { if (actual === 'p-camara') ajustarEscenario(); });
V.video.addEventListener('loadedmetadata', ajustarEscenario);

function bucleCamara() {
  const v = V.video;
  const paso = () => {
    if (!V.bucle) return;
    if (v.readyState >= 2 && v.videoWidth) {
      const ahora = performance.now();
      let r = null;
      try { r = detectar(v, ahora); } catch (e) { console.error(e); }
      V.ultimo = r;
      V.enc = encuadre(r?.img);
      V.hist.agregar(ahora / 1000, V.enc);
      if (G?.grabando) G.muestras.push({ t: (ahora - G.inicio) / 1000, r });
      dibujarCamara();
      try { pasoCamara(ahora / 1000); } catch (e) { console.error(e); }
    }
    v.requestVideoFrameCallback ? v.requestVideoFrameCallback(paso) : requestAnimationFrame(paso);
  };
  v.requestVideoFrameCallback ? v.requestVideoFrameCallback(paso) : requestAnimationFrame(paso);
}

function dibujarCamara() {
  const { ctx, lienzo } = V, W = lienzo.width, H = lienzo.height, s = V.escala || 1;
  ctx.clearRect(0, 0, W, H);
  if (V.paso === 'camara') {
    ctx.setLineDash([8 * s, 8 * s]);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (V.ultimo) {
    ctx.save();
    if (V.espejo) { ctx.translate(W, 0); ctx.scale(-1, 1); }  // encima del video en espejo
    dibujarEsqueleto(ctx, V.ultimo.img, W, H, { grosor: (G?.grabando ? 2 : 3) * s });
    ctx.restore();
  }
}

// ---------------------------------------------------------------- textos de la vista
export function aviso(color, texto, { sub = '', pie = '', icono = null } = {}) {
  const a = $('cam-aviso');
  if (!texto) { a.hidden = true; return; }
  a.hidden = false;
  a.className = `aviso ${color}`;
  // Las flechas izq/der señalan hacia donde se ve a la persona en la pantalla: con el espejo, al revés.
  if (V.espejo && (icono === 'izq' || icono === 'der')) icono = icono === 'izq' ? 'der' : 'izq';
  $('cam-aviso-texto').textContent = texto;
  $('cam-aviso-sub').textContent = sub;
  $('cam-aviso-pie').textContent = pie;
  $('cam-aviso-icono').innerHTML = icono ? ICONO[icono] : '';
  $('cam-aviso-icono').hidden = !icono;
}
export function chip(id, html) { const c = $(id); c.hidden = !html; if (html) c.innerHTML = html; }
/** Corrige en voz alta solo si la misma instrucción se mantiene un momento, no se está diciendo nada y hace al menos
 *  8 s de la última corrección: la guía no debe hablar mucho ni cortarse a sí misma. */
export function hablarEstable(texto, t, { espera = 0.8 } = {}) {
  if (!texto) { V.sub.candidato = null; return; }
  if (V.sub.candidato !== texto) { V.sub.candidato = texto; V.sub.candidatoT = t; return; }
  if (t - V.sub.candidatoT < espera || t - (V.ultimaCorreccion ?? -1e9) < 8 || estaHablando()) return;
  V.ultimaCorreccion = t;
  decir(texto, { repetirTras: 0 });
}

export function irPaso(paso, { atras = false } = {}) {
  clearTimeout(V.sub.temporizador);
  clearInterval(V.sub.intervalo);
  if (G?.grabadora?.activa()) G.grabadora.detener();  // p. ej. volver atrás durante la cuenta atrás
  G = null;
  if (!atras && V.paso && V.paso !== paso) {
    // si el paso ya estaba en el camino, se recorta hasta él
    const i = V.pasosAnteriores.indexOf(paso);
    if (i >= 0) V.pasosAnteriores.length = i; else V.pasosAnteriores.push(V.paso);
  }
  V.paso = paso;
  V.sub = {};
  V.hist.limpiar();
  olvidarUltimo();
  $('p-camara').classList.toggle('modo-kata', paso === 'kata');
  ['cam-chip-izq', 'cam-chip-der', 'cam-cuenta', 'cam-cuenta-pie', 'cam-rec', 'cam-horizonte', 'cam-checks'].forEach((id) => { $(id).hidden = true; });
  $('cam-tiempo-izq').textContent = '';
  aviso(null);
  ajustarEscenario();
  ({ camara: entrarCamara, marca: entrarMarca, kata: entrarKata })[paso]();
  if ($('cam-atras')) $('cam-atras').onclick = pasoAnterior;
}
/** Flecha de volver: al paso anterior de la cámara o, desde el primero, a la pantalla de antes. */
export function pasoAnterior() {
  const p = V.pasosAnteriores.pop();
  if (p) irPaso(p, { atras: true }); else volver();
}
export const cabeceraPaso = (texto) => `<div class="cab-paso"><button class="atras-riel" id="cam-atras" aria-label="Paso anterior">${FLECHA_ATRAS}</button><span class="paso">${texto}</span></div>`;
function pasoCamara(t) {
  ({ camara: frameCamara, marca: frameMarca, kata: frameKata })[V.paso]?.(t);
}
