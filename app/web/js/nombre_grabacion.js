/** Nombre original guardado en el resultado, si está disponible. */
export function archivoDeResultado(resultado) {
  const nombre = resultado?.archivo_origen;
  return typeof nombre === 'string' && nombre.trim() ? nombre.trim() : null;
}

/** Título para distinguir grabaciones, incluso si son antiguas. */
export function tituloGrabacion(grabacion) {
  return grabacion.archivo || 'Grabación ' + (String(grabacion.id || '').slice(0, 8) || 'sin nombre');
}
