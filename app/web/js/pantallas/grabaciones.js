// Pantalla p-grabaciones (seito): las grabaciones de este dispositivo y las que siguen en la nube.
import * as alm from '../almacen.js';
import * as nube from '../nube.js';
import { $, esc, fechaCorta, megas, mmss } from '../util.js';
import { PERFIL, puedeCompartir } from '../estado.js';
import { actual, entrar } from '../navegacion.js';
import { dialogo } from '../dialogo.js';
import { VIVOS, compartir, estadoNube, htmlAvance, retirar, subir } from '../subidas.js';
import { mostrarResultado } from './resultado.js';

// ============================================================================ mis grabaciones
const PAPELERA = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5B6170" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
const ETIQUETA_NUBE = { no: ['Solo en este dispositivo', ''], pendiente: ['Pendiente', 'error'], error: ['Pendiente', 'error'], subiendo: ['Subiendo', 'subiendo'], compartida: ['Compartida', 'compartida'] };
let turnoGrabaciones = 0;
entrar['p-grabaciones'] = async () => {
  const turno = ++turnoGrabaciones;
  $('grab-quien').textContent = PERFIL?.nombre || '';
  const lista = (await alm.listarIntentos()).map((x) => VIVOS.get(x.id) || x);
  let enNube = null;
  if (puedeCompartir()) {
    try { enNube = await nube.misGrabaciones(); } catch (e) { console.warn(e); }  // sin conexión: solo lo del teléfono
  }
  if (turno !== turnoGrabaciones || actual !== 'p-grabaciones') return;
  if (enNube) {  // compartidas que ya no están en la nube (p. ej. se borraron desde el panel de Supabase)
    const ids = new Set(enNube.map((g) => g.id));
    for (const x of lista) {
      if (x.nube?.estado === 'compartida' && !ids.has(x.nube.id)) { x.nube = { estado: 'no' }; await alm.guardarIntento(x); }
    }
  }
  const enTelefono = new Set(lista.map((x) => x.nube?.id).filter(Boolean));
  const soloNube = (enNube || []).filter((g) => !enTelefono.has(g.id));
  const caja = $('lista-grabaciones');
  caja.innerHTML = '';
  if (!lista.length && !soloNube.length) {
    caja.innerHTML = '<p class="vacio">Aún no tienes grabaciones.<br>Pulsa «Grabar Heian Shodan».</p>';
    return;
  }
  for (const x of lista) caja.append(filaGrabacion(x));
  for (const g of soloNube) caja.append(filaSoloNube(g));
};
function filaGrabacion(x) {
  const fila = document.createElement('div');
  fila.className = 'grabacion con-acciones';
  const r = x.resultado, estado = estadoNube(x);
  const conNube = puedeCompartir() && !!x.video;
  const [etq, clase] = ETIQUETA_NUBE[estado] || ETIQUETA_NUBE.no;
  fila.innerHTML = `<span class="nota">${r.puntuacion}</span>
    <button class="info"><b>${fechaCorta(x.fecha)}</b><span>${mmss(x.duracion)} · ${r.cuenta.bien} de 21 bien${x.origen === 'archivo' ? ` · ${esc(x.nombre || 'video')}` : ''}</span>
    <span>${x.video ? megas(x.video.size) : 'sin video guardado'}</span></button>
    ${conNube ? `<span class="estado-nube ${clase}">${etq}</span>` : ''}
    <button class="icono-btn borrar" aria-label="Borrar esta grabación de este dispositivo" ${estado === 'subiendo' ? 'disabled' : ''}>${PAPELERA}</button>
    <div class="pie-grabacion"></div>`;
  fila.querySelector('.info').onclick = () => mostrarResultado(x);
  fila.querySelector('.borrar').onclick = async () => {
    const compartida = estado === 'compartida';
    const si = await dialogo('¿Borrar esta grabación de este dispositivo?', compartida
      ? 'Se borra de este dispositivo y no se puede deshacer. La copia compartida sigue en la nube: la verás en esta lista y puedes retirarla cuando quieras.'
      : 'Se borra de este dispositivo y no se puede deshacer.', [{ texto: 'Cancelar', valor: false }, { texto: 'Borrar', clase: 'primario', valor: true }]);
    if (si) { await alm.borrarIntento(x.id); entrar['p-grabaciones'](); }
  };
  const pie = fila.querySelector('.pie-grabacion');
  if (conNube && estado === 'subiendo') pie.innerHTML = htmlAvance(x.id);
  else if (conNube && estado === 'compartida') {
    pie.innerHTML = '<div class="acciones-fila"><button class="btn-chico peligro">Retirar y borrar de la nube</button></div>';
    pie.querySelector('button').onclick = () => retirar(x);
  } else if (conNube && (estado === 'error' || estado === 'pendiente')) {
    pie.innerHTML = `<span class="gris">${esc(x.nube.error || 'La subida se cortó.')}</span>
      <div class="acciones-fila"><button class="btn-chico verde">Reintentar</button><button class="btn-chico">No compartir</button></div>`;
    const [reintentar, cancelar] = pie.querySelectorAll('button');
    reintentar.onclick = () => subir(x);
    cancelar.onclick = () => retirar(x, { preguntar: false });
  } else if (conNube && x.video) {
    pie.innerHTML = '<div class="acciones-fila"><button class="btn-chico verde">Compartir</button></div>';
    pie.querySelector('button').onclick = () => compartir(x);
  } else pie.remove();
  return fila;
}
function filaSoloNube(g) {
  const fila = document.createElement('div');
  fila.className = 'grabacion con-acciones';
  fila.innerHTML = `<span class="nota">${g.puntuacion ?? '—'}</span>
    <div class="info"><b>${fechaCorta(g.grabada)}</b><span>${mmss(g.duracion || 0)} · ${g.bien ?? '—'} de 21 bien</span><span>Ya no está en este dispositivo</span></div>
    <span class="estado-nube ${g.lista ? 'compartida' : 'error'}">${g.lista ? 'Compartida' : 'Incompleta'}</span>
    <div class="pie-grabacion"><div class="acciones-fila"><button class="btn-chico peligro">Retirar y borrar de la nube</button></div></div>`;
  fila.querySelector('.btn-chico').onclick = () => retirar({ id: null, nube: { id: g.id } });
  return fila;
}
