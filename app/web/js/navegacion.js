// Navegación entre pantallas: ir, volver, el camino de vuelta y el botón «atrás» de Android.
// Cada pantalla de js/pantallas/ registra aquí lo que hace al entrar y al salir: entrar['p-...'] y salir['p-...'].
import * as cam from './camara.js';
import { $ } from './util.js';
import { casa } from './estado.js';

// ============================================================================ navegación
const pila = [];
export let actual = null;
const RAICES = new Set(['p-rol']);  // primera pantalla: sin flecha de volver
export const entrar = {}, salir = {};
/** `reemplazar`: la pantalla actual no queda en el camino de vuelta (p. ej. la de escribir el nombre). */
export function ir(id, { atras = false, reemplazar = false } = {}) {
  if (actual === id) { entrar[id]?.(); return; }
  if (actual) {
    $(actual).hidden = true;
    salir[actual]?.(id);
    const k = pila.indexOf(id);
    if (k >= 0) pila.length = k;  // ya estaba en el camino (p. ej. «Inicio» desde el resultado): se vuelve hasta ella
    else if (!atras && !reemplazar && !RAICES.has(id)) pila.push(actual);
  }
  if (RAICES.has(id)) pila.length = 0;
  actual = id;
  // Horizontal solo mientras se ve la cámara; en el resto de pantallas el teléfono gira como siempre.
  if (id === 'p-camara') cam.pantallaHorizontal(); else cam.salirPantallaCompleta();
  $(id).hidden = false;
  window.scrollTo(0, 0);
  entrar[id]?.();
}
export function volver() { ir(pila.pop() || casa(), { atras: true }); }
/** Botón «atrás» del teléfono dentro del APK (carpeta android/): hace lo mismo que el botón de volver de cada pantalla.
 *  Devuelve false si ya está en una pantalla principal (entonces se cierra la app). */
window.atrasAndroid = () => {
  if (!$('dialogo').hidden || actual === 'p-fin') return true;  // no se interrumpe una pregunta ni el análisis
  if (RAICES.has(actual)) return false;
  if (actual === 'p-camara') {
    if ($('cam-parar')) return true;  // grabando: se para en yame o con su botón, no por un toque sin querer
    if ($('cam-atras')) $('cam-atras').click(); else volver();  // igual que la flecha del paso
    return true;
  }
  if (actual === 'p-analizar') { $('btn-an-cancelar').click(); return true; }
  const boton = $(actual).querySelector('.barra-sup [data-volver], .barra-sup [data-ir]');
  if (boton) boton.click(); else volver();
  return true;
};
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-ir]');
  if (a) { e.preventDefault(); ir(a.dataset.ir); return; }
  if (e.target.closest('[data-volver]')) { e.preventDefault(); volver(); }
});
