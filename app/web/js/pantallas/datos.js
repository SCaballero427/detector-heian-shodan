// Pantalla p-datos: el nombre, la guía por voz y borrar datos (del dispositivo y del servidor).
import { callar, estaCallada } from '../voz.js';
import * as alm from '../almacen.js';
import * as nube from '../nube.js';
import { $, megas } from '../util.js';
import { PERFIL, esProfesor, ponerPerfil, puedeCompartir } from '../estado.js';
import { entrar, ir, salir } from '../navegacion.js';
import { dialogo, pedirTexto } from '../dialogo.js';
import { AVANCE } from '../subidas.js';

// ============================================================================ mis datos
entrar['p-datos'] = async () => {
  const prof = esProfesor();
  $('caja-cuenta').hidden = !PERFIL;
  if (PERFIL) {
    $('datos-nombre').textContent = PERFIL.nombre;
    $('datos-rol').textContent = prof ? (PERFIL.aprobado ? 'Sensei' : 'Sensei · sin aprobar') : 'Seito';
  }
  $('caja-sin-servidor').hidden = nube.configurada();
  $('caja-local').hidden = prof;
  $('fila-voz').parentElement.hidden = prof;  // la caja solo tiene la guía por voz, que el sensei no usa
  $('caja-compartido').hidden = !puedeCompartir();
  $('btn-borrar-cuenta').hidden = !PERFIL;
  $('btn-borrar-cuenta').textContent = prof ? 'Borrar mi nombre y mis calificaciones' : 'Borrar mi nombre y lo que compartí';
  $('sw-voz').checked = !estaCallada();
  if (!prof) {
    const lista = await alm.listarIntentos();
    const tam = lista.reduce((s, x) => s + (x.video?.size || 0), 0);
    $('datos-local').textContent = lista.length ? `${lista.length} grabaci${lista.length === 1 ? 'ón' : 'ones'} · ${megas(tam)}` : 'Ninguna grabación';
  }
  if (puedeCompartir()) {
    $('datos-compartidas').textContent = 'Consultando…';
    try {
      const n = (await nube.misGrabaciones()).filter((g) => g.lista).length;
      $('datos-compartidas').textContent = n ? `${n} grabaci${n === 1 ? 'ón' : 'ones'}` : 'Nada por ahora';
    } catch {
      $('datos-compartidas').textContent = 'Sin conexión: no se puede consultar ahora';
    }
  }
};
salir['p-datos'] = () => mensajeDatos('');
$('sw-voz').onchange = (e) => callar(!e.target.checked);
function mensajeDatos(texto) {
  $('datos-mensaje').hidden = !texto;
  $('datos-mensaje').textContent = texto;
}
const esperarSubidas = () => dialogo('Espera un momento', 'Se está subiendo una grabación. Hazlo cuando termine.');
$('btn-cambiar-nombre').onclick = async () => {
  const nombre = (await pedirTexto('Cambiar mi nombre', esProfesor() ? 'Es tu nombre como sensei en este dispositivo.'
    : 'Es el nombre que ven los senseis en las grabaciones que compartes.', PERFIL.nombre))?.replace(/\s+/g, ' ');
  if (!nombre || nombre === PERFIL.nombre) return;
  if (nombre.length < 2) { mensajeDatos('Ese nombre es demasiado corto.'); return; }
  try {
    await nube.cambiarNombre(nombre);
    ponerPerfil({ ...PERFIL, nombre });
    await entrar['p-datos']();
    mensajeDatos('Nombre cambiado.');
  } catch (e) { mensajeDatos(`No se pudo cambiar: ${nube.textoError(e)}`); }
};
$('btn-borrar-cuenta').onclick = async () => {
  if (AVANCE.size) return esperarSubidas();
  const prof = esProfesor();
  const si = await dialogo('¿Borrar tus datos del servidor?', prof ? 'Se borrarán tu nombre y todas tus calificaciones. No se puede deshacer.'
    : 'Se borrarán tu nombre y las grabaciones que compartiste, con sus calificaciones. No se puede deshacer. Las grabaciones de este dispositivo se quedan.',
  [{ texto: 'Cancelar', valor: false }, { texto: 'Borrar', clase: 'primario', valor: true }]);
  if (!si) return;
  try {
    await nube.borrarIdentidad();
  } catch (e) {
    mensajeDatos(`No se pudo borrar: ${nube.textoError(e)}`);
    return;
  }
  if (!prof) for (const x of await alm.listarIntentos()) if (x.nube && x.nube.estado !== 'no') { x.nube = { estado: 'no' }; await alm.guardarIntento(x); }
  ponerPerfil(null);
  ir('p-rol');
  dialogo('Datos borrados', prof ? 'Se borraron tu nombre y tus calificaciones.' : 'Se borraron tu nombre y lo que habías compartido.');
};
$('btn-borrar-local').onclick = async () => {
  if (AVANCE.size) return esperarSubidas();
  const lista = await alm.listarIntentos();
  if (!lista.length) return mensajeDatos('No hay grabaciones en este dispositivo.');
  const compartidas = lista.some((x) => x.nube?.estado === 'compartida');
  const si = await dialogo('¿Borrar todas las grabaciones?', `Se borrarán ${lista.length} grabaciones de este dispositivo. No se puede deshacer.`
    + (compartidas ? ' Lo que compartiste sigue en la nube: lo verás en Mis grabaciones.' : ''),
  [{ texto: 'Cancelar', valor: false }, { texto: 'Borrar', clase: 'primario', valor: true }]);
  if (!si) return;
  await alm.borrarIntentos();
  await entrar['p-datos']();
  mensajeDatos('Grabaciones borradas de este dispositivo.');
};
