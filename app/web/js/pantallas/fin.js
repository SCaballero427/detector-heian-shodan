// Pantalla p-fin: después de grabar, sincroniza el video con el esqueleto, evalúa la kata y la guarda.
import { CONFIG } from '../config.js';
import { evaluar } from '../modelo.js';
import * as cam from '../camara.js';
import * as alm from '../almacen.js';
import { $, esperar, mmss } from '../util.js';
import { M, modeloListo } from '../estado.js';
import { entrar } from '../navegacion.js';
import { abrirVideo, desfaseVideo, detectarFotogramas, empaquetar, muestrasEscasas, nuevoIntento, recortarCrudo } from '../analisis.js';
import { mostrarResultado } from './resultado.js';

export async function procesarGrabacion(g, blob, ancho, alto) {
  let crudo = empaquetar(g.muestras);
  $('fin-duracion').textContent = `Grabación de ${mmss(crudo.t[crudo.t.length - 1] || 0)} guardada`;
  $('btn-ver-resultado').disabled = true;
  $('fin-estado').textContent = 'Sincronizando el video…';
  document.querySelector('#p-fin .fin-nota').textContent = '';
  $('fin-progreso').style.width = '15%';
  await esperar(60);
  await modeloListo;
  let desfase = 0;
  if (muestrasEscasas(crudo.t)) {
    // Se vuelve a buscar el esqueleto en el video grabado, imagen a imagen: tarda más, pero el resultado es fiable.
    const nota = document.querySelector('#p-fin .fin-nota');
    nota.textContent = 'Tu teléfono vio pocas imágenes en directo, así que reviso el video completo. Puede tardar unos minutos.';
    const v = document.createElement('video');
    try {
      await abrirVideo(v, blob);
      const duracion = Number.isFinite(v.duration) ? v.duration : crudo.t[crudo.t.length - 1];
      const muestras = await detectarFotogramas(v, duracion, (p, s) => {
        $('fin-progreso').style.width = `${Math.round(15 + 40 * p)}%`;
        $('fin-estado').textContent = `Revisando el video… ${mmss(s)} de ${mmss(duracion)}`;
      });
      crudo = empaquetar(muestras);
    } catch (e) {
      console.error(e);  // si no se puede abrir el video, se evalúa con lo que se vio en directo
    } finally {
      URL.revokeObjectURL(v.src);
      nota.textContent = '';
    }
  } else {
    desfase = (await desfaseVideo(blob, crudo)) ?? 0;
    for (let i = 0; i < crudo.t.length; i++) crudo.t[i] += desfase;
  }
  if (g.finKata) crudo = recortarCrudo(crudo, g.finKata + desfase);
  $('fin-estado').textContent = 'Analizando tus 21 movimientos…';
  $('fin-progreso').style.width = '55%';
  await esperar(60);
  let intento;
  try {
    const r = evaluar(M, crudo);
    intento = nuevoIntento({ origen: 'camara', crudo, video: blob, ancho, alto, r });
    intento.desfase = desfase;
    await alm.guardarIntento(intento);
    await alm.recortar(CONFIG.maxGrabaciones);
  } catch (e) {
    console.error(e);
    $('fin-estado').textContent = `No se pudo analizar: ${e.message}`;
    return;
  }
  $('fin-progreso').style.width = '100%';
  $('fin-estado').textContent = 'Listo.';
  $('btn-ver-resultado').disabled = false;
  $('btn-ver-resultado').onclick = () => mostrarResultado(intento);
}
entrar['p-fin'] = () => cam.mantenerPantallaEncendida();
