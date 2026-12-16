// Pantalla p-analizar: evaluar un video que ya existe (un archivo del dispositivo o el enlace ?analizar=).
import { CONFIG } from '../config.js';
import { evaluar } from '../modelo.js';
import { iniciarPose } from '../pose.js';
import * as cam from '../camara.js';
import * as alm from '../almacen.js';
import { $, esperar, mmss } from '../util.js';
import { M, modeloListo } from '../estado.js';
import { ir } from '../navegacion.js';
import { dialogo } from '../dialogo.js';
import { detectarFotogramas, empaquetar, nuevoIntento } from '../analisis.js';
import { mostrarResultado } from './resultado.js';

// ============================================================================ analizar un video que ya existe
let cancelarAnalisis = false;
$('btn-an-cancelar').onclick = () => { cancelarAnalisis = true; };
export async function analizarVideo(fuente, nombre) {
  cancelarAnalisis = false;
  ir('p-analizar');
  $('an-titulo').textContent = 'Analizando el video…';
  $('an-progreso').style.width = '0%';
  $('an-detalle').textContent = 'Cargando el video…';
  cam.mantenerPantallaEncendida();  // la sueltan el resultado y el inicio
  // Se copia el archivo a la memoria: si la app pasa a segundo plano, Android puede dar el archivo por «modificado»
  // (ERR_UPLOAD_FILE_CHANGED) y el video deja de poder leerse a mitad del análisis. Si no cabe, se lee del archivo.
  if (typeof fuente !== 'string') {
    try { fuente = new Blob([await fuente.arrayBuffer()], { type: fuente.type || 'video/mp4' }); } catch { /* muy grande */ }
  }
  $('an-detalle').textContent = 'Cargando la detección…';
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = typeof fuente === 'string' ? fuente : URL.createObjectURL(fuente);
  try {
    await Promise.all([iniciarPose(), modeloListo,
      new Promise((ok, mal) => { v.onloadeddata = ok; v.onerror = () => mal(new Error('No se pudo abrir el video')); })]);
    const muestras = await detectarFotogramas(v, v.duration, (p, s) => {
      $('an-progreso').style.width = `${Math.round(100 * p)}%`;
      $('an-detalle').textContent = `${mmss(s)} de ${mmss(v.duration)}`;
    }, () => cancelarAnalisis);
    if (!muestras) { ir('p-inicio'); return; }
    $('an-detalle').textContent = 'Evaluando los 21 movimientos…';
    await esperar(30);
    const crudo = empaquetar(muestras);
    const r = evaluar(M, crudo);
    const intento = nuevoIntento({ origen: 'archivo', nombre, crudo, video: typeof fuente === 'string' ? null : fuente, videoUrl: typeof fuente === 'string' ? fuente : null, ancho: v.videoWidth, alto: v.videoHeight, r });
    await alm.guardarIntento(intento);
    await alm.recortar(CONFIG.maxGrabaciones);
    mostrarResultado(intento);
  } catch (e) {
    console.error(e);
    await dialogo('No se pudo analizar', e.message || String(e));
    ir('p-inicio');
  }
}
