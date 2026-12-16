// Utilidades de las pantallas: buscar elementos, colores, formatos de tiempo y fecha, iconos.

export const $ = (id) => document.getElementById(id);
export const COLOR = { bien: '#1B7F63', una: '#F59F00', varias: '#C2410C', no: '#A6ACB8' };
// ============================================================================ utilidades
export const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function fechaCorta(iso) {
  const d = new Date(iso), hoy = new Date();
  const hora = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === hoy.toDateString()) return `hoy, ${hora}`;
  return `${d.toLocaleDateString('es', { day: 'numeric', month: 'short' })}, ${hora}`;
}
export const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const megas = (b) => `${(b / 1e6).toFixed(b > 1e7 ? 0 : 1)} MB`;
export const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const ICONO = {
  izq: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  der: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  atras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 13l6-6 6 6M6 19l6-6 6 6"/></svg>',
  adelante: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5l6 6 6-6M6 11l6 6 6-6"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  ojo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  alerta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 6v8M12 18.5v.5"/></svg>',
  persona: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.5"/><path d="M12 8v7M12 15l-3 6M12 15l3 6M7 11h10"/></svg>',
  voz: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8FD9B4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
};
export const marcaLista = (estado, texto) => {
  const icono = estado === 'si' ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#3DD6A3" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
    : estado === 'no' ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#FFC94D" stroke-width="3" stroke-linecap="round"><path d="M12 6v8M12 18.5v.5"/></svg>'
      : estado === 'actual' ? '<svg width="15" height="15" viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" fill="#FFC94D"/></svg>'
        : '<svg width="15" height="15" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5.5" fill="none" stroke="#6B7180" stroke-width="2"/></svg>';
  return `<span class="${estado}">${icono}${texto}</span>`;
};
