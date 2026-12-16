// Ventanas de diálogo: una pregunta con botones o con un campo de texto.
import { $ } from './util.js';

/** Ventana con botones. Devuelve el `valor` del botón pulsado. */
export function dialogo(titulo, texto, botones = [{ texto: 'Entendido', clase: 'primario', valor: true }], { campo = null } = {}) {
  $('dialogo-titulo').textContent = titulo;
  $('dialogo-texto').textContent = texto;
  $('dialogo-campo').hidden = campo === null;
  if (campo !== null) { $('dialogo-entrada').value = campo; setTimeout(() => $('dialogo-entrada').focus(), 50); }
  const caja = $('dialogo-botones');
  caja.className = botones.length > 1 ? 'dos' : 'acciones';
  caja.innerHTML = '';
  $('dialogo').hidden = false;
  return new Promise((ok) => {
    for (const b of botones) {
      const el = document.createElement('button');
      el.className = `btn ${b.clase || 'secundario'}`;
      el.textContent = b.texto;
      el.onclick = () => { $('dialogo').hidden = true; ok(b.valor); };
      caja.append(el);
    }
  });
}
/** Diálogo con un campo de texto. Devuelve el texto o null si se cancela. */
export async function pedirTexto(titulo, texto, valor = '') {
  const ok = await dialogo(titulo, texto, [{ texto: 'Cancelar', valor: false }, { texto: 'Guardar', clase: 'primario', valor: true }], { campo: valor });
  return ok ? $('dialogo-entrada').value.trim() : null;
}
