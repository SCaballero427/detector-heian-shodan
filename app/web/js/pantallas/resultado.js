// Pantalla p-resultado: la puntuación, el error de cada movimiento y la rejilla de los 21 movimientos.
import { describir } from '../modelo.js';
import * as cam from '../camara.js';
import { desbloquearAudio } from '../voz.js';
import * as alm from '../almacen.js';
import { $, esc, fechaCorta } from '../util.js';
import { entrar, ir } from '../navegacion.js';
import { dialogo } from '../dialogo.js';
import { VIVOS, pintarCompartir } from '../subidas.js';
import { abrirVistaCamara, errorCamara } from './camara_vista.js';
import { abrirRepeticion } from './repeticion.js';

// ============================================================================ resultado
export let INT = null;
export function mostrarResultado(intento) {
  INT = VIVOS.get(intento.id) || intento;  // si se está subiendo, el mismo objeto que la subida
  ir('p-resultado');
}
entrar['p-resultado'] = () => {
  cam.salirPantallaCompleta();
  cam.soltarPantalla();
  const r = INT.resultado;
  $('res-fecha').textContent = `Heian Shodan · ${fechaCorta(INT.fecha)}${INT.nombre ? ` · ${INT.nombre}` : ''}`;
  $('res-anillo').setAttribute('stroke-dasharray', `${(r.puntuacion / 100) * 339.3} 339.3`);
  $('res-anillo-svg').setAttribute('aria-label', `Puntuación ${r.puntuacion} de 100`);
  $('res-numero').textContent = r.puntuacion;
  $('res-etiqueta').textContent = r.etiqueta;
  $('res-correctos').textContent = `${r.cuenta.bien} de 21 movimientos bien`;
  $('res-detalle').textContent = '';

  // el error de cada movimiento, sin más explicación
  const conError = r.movimientos.filter((m) => m.estado !== 'bien');
  $('res-principal').classList.toggle('verde-claro', !conError.length);
  $('res-errores').innerHTML = conError.length ? conError.map((m) => `<span class="mov">Mov. ${m.numero}</span><span>${
    m.estado === 'no' ? 'No reconocido' : m.problemas.map((p) => esc(describir(p.articulacion, p.dif).error)).join('<br>')}</span>`).join('')
    : '<span>Ninguno</span>';
  $('btn-res-ver').textContent = conError.length ? 'Verlo en el video →' : 'Ver la repetición →';
  $('btn-res-ver').onclick = () => abrirRepeticion(conError[0]?.numero || 1);

  const rej = $('res-rejilla');
  rej.innerHTML = '';
  const textoEstado = { bien: 'bien', una: 'una articulación a revisar', varias: 'varias articulaciones a revisar', no: 'no reconocido' };
  for (const m of r.movimientos) {
    const b = document.createElement('button');
    b.className = `m-${m.estado}`;
    b.textContent = m.numero;
    b.setAttribute('aria-label', `Movimiento ${m.numero}: ${textoEstado[m.estado]}`);
    b.onclick = () => abrirRepeticion(m.numero);
    rej.append(b);
  }
  pintarCompartir();
};
$('btn-ver-repeticion').onclick = () => {
  const m = INT.resultado.movimientos.find((x) => x.estado !== 'bien') || INT.resultado.movimientos[0];
  abrirRepeticion(m.numero);
};
$('btn-repetir').onclick = async () => {
  desbloquearAudio();
  if (INT?.origen !== 'camara' || !alm.leerAjustes().marca) { ir('p-espacio'); return; }
  cam.activarNivel();
  cam.pantallaHorizontal();
  try { await abrirVistaCamara('kata'); } catch (e) { await dialogo('No se pudo abrir la cámara', errorCamara(e)); }
};
