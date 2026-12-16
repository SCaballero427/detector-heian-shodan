// Pantalla p-prof (sensei): las grabaciones compartidas, por calificar, a medias y calificadas.
import * as cam from '../camara.js';
import * as nube from '../nube.js';
import { $, esc, fechaCorta, mmss } from '../util.js';
import { EJERCICIO, PERFIL } from '../estado.js';
import { actual, entrar } from '../navegacion.js';
import { abrirCalificar, reintentarCalificaciones } from './sensei_calificar.js';

// ============================================================================ sensei: grabaciones para calificar
const PL = { lista: [], filtro: 'por' };
const MINIATURA = '<div class="miniatura"><svg width="26" height="36" viewBox="0 0 40 54" aria-hidden="true"><g stroke="#7DD3A8" stroke-width="3" stroke-linecap="round" fill="none"><circle cx="20" cy="7" r="4.5"/><path d="M20 12v18M20 16l-9-8M20 16l10 6M20 30l-11 10-2 11M20 30l9 9 6 12"/></g></svg></div>';
const grupoProf = (g) => (g.calificados === 0 ? 'por' : g.calificados >= 21 ? 'hechas' : 'medias');
entrar['p-prof'] = () => { cam.soltarPantalla(); cargarListaProf(); };
async function cargarListaProf() {
  const aviso = (texto) => { $('prof-aviso').hidden = !texto; $('prof-aviso').textContent = texto || ''; };
  aviso('');
  if (PERFIL && !PERFIL.aprobado) {
    aviso('Este dispositivo aún no está aprobado como sensei. Cuando lo esté, aquí verás las grabaciones.');
    $('prof-lista').innerHTML = '';
    return;
  }
  reintentarCalificaciones();
  if (!PL.lista.length) $('prof-lista').innerHTML = '<p class="vacio">Cargando…</p>';
  try {
    PL.lista = await nube.grabacionesParaCalificar();
  } catch (e) {
    aviso(nube.textoError(e));
  }
  if (actual === 'p-prof') pintarListaProf();
}
function pintarListaProf() {
  const delEjercicio = PL.lista.filter((g) => g.kata === EJERCICIO);
  const n = { por: 0, medias: 0, hechas: 0 };
  for (const g of delEjercicio) n[grupoProf(g)]++;
  const nombres = { por: 'Por calificar', medias: 'A medias', hechas: 'Calificadas' };
  document.querySelectorAll('[data-filtro]').forEach((b) => {
    b.textContent = `${nombres[b.dataset.filtro]} · ${n[b.dataset.filtro]}`;
    b.setAttribute('aria-pressed', String(b.dataset.filtro === PL.filtro));
  });
  const caja = $('prof-lista');
  caja.innerHTML = '';
  const filas = delEjercicio.filter((g) => grupoProf(g) === PL.filtro);
  if (!filas.length) {
    caja.innerHTML = `<p class="vacio">${PL.filtro === 'por' ? 'No hay grabaciones nuevas por calificar.' : 'Ninguna por ahora.'}</p>`;
    return;
  }
  for (const g of filas) {
    const b = document.createElement('button');
    b.className = 'fila-prof';
    const [etq, clase] = g.calificados === 0 ? ['Nueva', 'nueva'] : g.calificados >= 21 ? ['Calificada', 'compartida'] : [`${g.calificados} de 21`, 'error'];
    b.innerHTML = `${MINIATURA}<div><b>${esc(g.estudiante)}</b><span class="gris">${fechaCorta(g.grabada)} · ${mmss(g.duracion || 0)}</span></div>
      <span class="estado-nube ${clase}">${etq}</span>`;
    b.onclick = () => abrirCalificar(g.id);
    caja.append(b);
  }
}
document.querySelectorAll('[data-filtro]').forEach((b) => { b.onclick = () => { PL.filtro = b.dataset.filtro; pintarListaProf(); }; });
$('btn-prof-actualizar').onclick = cargarListaProf;
