// Conexión con Supabase (ver supabase/LEEME.md y supabase/esquema.sql): grabaciones que comparten los seitos y
// calificaciones de los senseis. Quién puede ver o cambiar qué lo decide la base de datos, no la app.
// Sin cuentas: cada teléfono tiene una identidad anónima de Supabase para Seito y otra para Sensei (se crean la primera
// vez que se elige cada una, con el nombre que escribe la persona). Si se borra la app, el teléfono las pierde.
import { CONFIG } from './config.js';

const ALMACEN = 'grabaciones';   // carpeta («bucket») de Supabase con los videos y los análisis
const URL_BASE = (CONFIG.supabaseUrl || '').replace(/\/+$/, '');
const clientes = {};
let rolActual = 'estudiante';    // 'estudiante' (Seito) o 'profesor' (Sensei)

/** ¿La app tiene servidor? Sin él funciona igual, pero sin compartir ni calificar. */
export const configurada = () => !!(URL_BASE && CONFIG.supabaseClave && window.supabase?.createClient);

/** Con qué identidad de este teléfono se trabaja: la de Seito o la de Sensei. */
export function usarRol(rol) { rolActual = rol; }

function sb(rol = rolActual) {
  if (!configurada()) throw new Error('Esta versión de la app no está conectada a ningún servidor.');
  clientes[rol] ||= window.supabase.createClient(URL_BASE, CONFIG.supabaseClave, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: `kata.sesion.${rol}` },
  });
  return clientes[rol];
}

/** El error de Supabase o de la red, explicado en castellano. */
export function textoError(e) {
  const codigo = e?.code || e?.error_code || '';
  const m = String(e?.message || e || '').toLowerCase();
  if (codigo === 'anonymous_provider_disabled' || m.includes('anonymous sign-ins are disabled')) return 'El servidor aún no acepta dispositivos sin cuenta: falta activar el inicio anónimo en Supabase.';
  if (codigo.startsWith?.('over_') || m.includes('rate limit')) return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.';
  if (m.includes('failed to fetch') || m.includes('network') || m.includes('load failed') || m.includes('sin conexión')) return 'Sin conexión con el servidor. Revisa internet y vuelve a probar.';
  if (m.includes('jwt') || m.includes('sesión caducó') || codigo === 'PGRST301' || codigo === 'session_not_found') return 'Este dispositivo perdió su identidad en el servidor. Vuelve a elegir Sensei o Seito.';
  if (codigo === '42501' || m.includes('row-level security') || m.includes('permission denied')) return 'No tienes permiso para hacer esto.';
  if (m.includes('payload too large') || m.includes('maximum allowed size')) return 'El video es demasiado grande para subirlo.';
  return e?.message || 'Algo salió mal.';
}

// ------------------------------------------------------------------------------------------- identidad del teléfono
// Último perfil conocido de cada identidad, para poder usar la app sin conexión.
const clavePerfil = (rol) => `kata.perfil.${rol}`;
export function perfilGuardado(rol = rolActual) { try { return JSON.parse(localStorage.getItem(clavePerfil(rol))); } catch { return null; } }
function guardarPerfil(p, rol = rolActual) { if (p) localStorage.setItem(clavePerfil(rol), JSON.stringify(p)); else localStorage.removeItem(clavePerfil(rol)); }

/** {id, nombre, rol, aprobado} de la identidad de este teléfono, o null si aún no tiene. Sin conexión: el último
 *  conocido. */
export async function perfilActual(rol = rolActual) {
  if (!configurada()) return null;
  const { data, error } = await sb(rol).auth.getSession();
  const sesion = data?.session;
  if (!sesion) {
    if (error && perfilGuardado(rol)) return perfilGuardado(rol);  // no se pudo renovar la sesión (sin conexión)
    guardarPerfil(null, rol);
    return null;
  }
  try {
    const { data: p, error: e } = await sb(rol).from('perfiles').select('id, nombre, rol, aprobado').eq('id', sesion.user.id).maybeSingle();
    if (e) throw e;
    if (!p) return null;
    guardarPerfil(p, rol);
    return p;
  } catch (e) {
    const p = perfilGuardado(rol);
    if (p?.id === sesion.user.id) return p;
    throw e;
  }
}

/** Crea la identidad de este teléfono para el rol actual, sin correo ni contraseña, con el nombre de la persona. */
export async function crearIdentidad(nombre) {
  const { error } = await sb().auth.signInAnonymously({ options: { data: { nombre, rol: rolActual } } });
  if (error) throw error;
  return perfilActual();
}

/** Olvida la identidad en este teléfono (sin borrar nada del servidor). */
async function olvidar() {
  guardarPerfil(null);
  if (configurada()) await sb().auth.signOut({ scope: 'local' }).catch(() => {});
}

export async function cambiarNombre(nombre) {
  const p = await exigirPerfil();
  const { error } = await sb().from('perfiles').update({ nombre }).eq('id', p.id);
  if (error) throw error;
  guardarPerfil({ ...p, nombre });
}

/** Borra del servidor todo lo de esta identidad: primero los archivos subidos y luego la identidad, con sus
 *  grabaciones y calificaciones. */
export async function borrarIdentidad() {
  const p = await exigirPerfil();
  const { data: archivos, error } = await sb().storage.from(ALMACEN).list(p.id, { limit: 1000 });
  if (error) throw error;
  if (archivos?.length) {
    const { error: e } = await sb().storage.from(ALMACEN).remove(archivos.map((a) => `${p.id}/${a.name}`));
    if (e) throw e;
  }
  const { error: e2 } = await sb().rpc('borrar_mi_cuenta');
  if (e2) throw e2;
  await olvidar();
}

async function exigirPerfil(rol = rolActual) {
  const p = await perfilActual(rol);
  if (!p) throw new Error('Este dispositivo perdió su identidad en el servidor. Vuelve a elegir Sensei o Seito.');
  return p;
}

// ------------------------------------------------------------------------------------------- estudiante
/** Sube una grabación compartida. Primero la fila con el consentimiento, luego el análisis y el video, y al final la
 *  marca como lista (desde ese momento la ven los profesores). Si se corta, se puede repetir: continúa donde iba. */
export async function subirGrabacion({ id, grabada, duracion, resultado, consentimiento, versionModelo, video, analisis }, alProgresar = () => {}) {
  const p = await exigirPerfil('estudiante');
  const tipoVideo = (video.type || 'video/webm').split(';')[0];
  const rutaVideo = `${p.id}/${id}.${tipoVideo === 'video/mp4' ? 'mp4' : 'webm'}`, rutaAnalisis = `${p.id}/${id}.json`;
  const { error } = await sb('estudiante').from('grabaciones').insert({
    id, kata: 'heian_shodan', grabada, duracion_s: duracion, video: rutaVideo, analisis: rutaAnalisis,
    resultado, consentimiento, version_app: CONFIG.versionApp, version_modelo: versionModelo,
  });
  if (error && error.code !== '23505') throw error;  // 23505: ya existía (es un reintento)
  const total = analisis.size + video.size;
  await subirArchivo(rutaAnalisis, analisis, 'application/json', (b) => alProgresar(b / total));
  await subirArchivo(rutaVideo, video, tipoVideo, (b) => alProgresar((analisis.size + b) / total));
  const { error: e2 } = await sb('estudiante').from('grabaciones').update({ lista: true }).eq('id', id);
  if (e2) throw e2;
  alProgresar(1);
}

/** Subida con barra de progreso (la librería no la da): la misma petición que storage.upload con upsert. */
async function subirArchivo(ruta, blob, tipo, alProgresar) {
  const { data } = await sb('estudiante').auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Este dispositivo perdió su identidad en el servidor. Vuelve a elegir Sensei o Seito.');
  await new Promise((ok, mal) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${URL_BASE}/storage/v1/object/${ALMACEN}/${ruta}`);
    x.setRequestHeader('Authorization', `Bearer ${token}`);
    x.setRequestHeader('apikey', CONFIG.supabaseClave);
    x.setRequestHeader('x-upsert', 'true');
    x.setRequestHeader('Content-Type', tipo);
    x.upload.onprogress = (e) => { if (e.lengthComputable) alProgresar(e.loaded); };
    x.onload = () => {
      if (x.status < 300) return ok();
      let r = {};
      try { r = JSON.parse(x.responseText); } catch { /* sin cuerpo */ }
      mal(Object.assign(new Error(r.message || r.error || `El servidor respondió ${x.status}`), { code: r.code || String(r.statusCode || x.status) }));
    };
    x.onerror = () => mal(new Error('Failed to fetch'));
    x.send(blob);
  });
}

/** Retira una grabación compartida: borra el video, el análisis y la fila (con las calificaciones que tuviera). */
export async function retirarGrabacion(id) {
  const p = await exigirPerfil('estudiante');
  const { error } = await sb('estudiante').storage.from(ALMACEN).remove(['mp4', 'webm', 'json'].map((x) => `${p.id}/${id}.${x}`));
  if (error) throw error;
  const { error: e2 } = await sb('estudiante').from('grabaciones').delete().eq('id', id);
  if (e2) throw e2;
}

/** Las grabaciones que este seito tiene en la nube: [{id, lista, grabada, duracion, bien, puntuacion}]. */
export async function misGrabaciones() {
  const p = await exigirPerfil('estudiante');
  const { data, error } = await sb('estudiante').from('grabaciones')
    .select('id, lista, grabada, duracion_s, bien:resultado->cuenta->bien, puntuacion:resultado->puntuacion')
    .eq('estudiante', p.id).order('grabada', { ascending: false });
  if (error) throw error;
  return data.map((g) => ({ id: g.id, lista: g.lista, grabada: g.grabada, duracion: g.duracion_s, bien: g.bien, puntuacion: g.puntuacion }));
}

// ------------------------------------------------------------------------------------------- admin (?admin)
/** Entra como admin en este teléfono: identidad anónima con rol admin, creada la primera vez. */
export async function entrarAdmin() {
  const { data } = await sb('admin').auth.getSession();
  if (!data?.session) {
    const { error } = await sb('admin').auth.signInAnonymously({ options: { data: { nombre: 'Admin', rol: 'admin' } } });
    if (error) throw error;
  }
  const p = await perfilActual('admin');
  if (p?.rol !== 'admin') throw new Error('Esta identidad no tiene permiso de admin.');
  return p;
}

/** Las grabaciones compartidas con sus posiciones marcadas, de la más nueva a la más antigua. */
export async function listaParaEtiquetar(kata) {
  const { data, error } = await sb('admin').from('grabaciones')
    .select('id, grabada, duracion_s, aprobada, posiciones, perfiles!estudiante(nombre)')
    .eq('kata', kata).eq('lista', true).order('subida', { ascending: false }).limit(300);
  if (error) throw error;
  return data.map((g) => ({
    id: g.id, grabada: g.grabada, duracion: g.duracion_s, aprobada: g.aprobada, posiciones: g.posiciones || [],
    estudiante: g.perfiles?.nombre || '—',
  }));
}

/** Lo necesario para marcar una grabación: enlace temporal al video, sus posiciones y los nombres de los movimientos. */
export async function abrirParaEtiquetar(id) {
  const { data: g, error } = await sb('admin').from('grabaciones')
    .select('id, grabada, duracion_s, video, analisis, aprobada, posiciones, resultado, perfiles!estudiante(nombre)').eq('id', id).single();
  if (error) throw error;
  return {
    id: g.id, grabada: g.grabada, duracion: g.duracion_s, aprobada: g.aprobada, posiciones: g.posiciones || [],
    estudiante: g.perfiles?.nombre || '—', movimientos: g.resultado.movimientos.map((m) => m.posicion),
    videoPath: g.video, analisisPath: g.analisis, videoUrl: await urlVideo(g.video),
  };
}

/** Enlace temporal a un video del almacén. */
export async function urlVideo(ruta) {
  const { data, error } = await sb('admin').storage.from(ALMACEN).createSignedUrl(ruta, 4 * 3600);
  if (error) throw error;
  return data.signedUrl;
}

/** El análisis (esqueleto y evaluación) de una grabación compartida, para rehacer su censura sin volver a analizar. */
export async function analisisDeGrabacion(ruta) {
  const { data, error } = await sb('admin').storage.from(ALMACEN).download(ruta);
  if (error) throw error;
  return JSON.parse(await data.text());
}

/** Sustituye el video en su misma ruta: la fila, la evaluación, las posiciones y la aprobación no cambian. */
export async function reemplazarVideo(ruta, blob) {
  const { error } = await sb('admin').storage.from(ALMACEN).upload(ruta, blob, { upsert: true, contentType: blob.type || 'video/webm' });
  if (error) throw error;
}

/** Guarda las posiciones marcadas y si la grabación queda aprobada para los senseis. */
export async function guardarPosiciones(id, posiciones, aprobada) {
  const { data, error } = await sb('admin').from('grabaciones').update({ posiciones, aprobada }).eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('No se pudo guardar: falta el permiso de admin.');
}

// ------------------------------------------------------------------------------------------- sensei
/** Grabaciones compartidas, de la más nueva a la más antigua, con el nombre del seito y cuántos movimientos ha
 *  calificado este sensei (solo se ven sus propias calificaciones). */
export async function grabacionesParaCalificar() {
  const { data, error } = await sb('profesor').from('grabaciones')
    .select('id, kata, grabada, subida, duracion_s, perfiles!estudiante(nombre), calificaciones(movimiento, nota)')
    .eq('lista', true).order('subida', { ascending: false }).limit(300);
  if (error) throw error;
  return data.map((g) => ({
    id: g.id, kata: g.kata, grabada: g.grabada, duracion: g.duracion_s, estudiante: g.perfiles?.nombre || '—',
    calificados: (g.calificaciones || []).filter((c) => c.nota != null).length,
  }));
}

/** Todo lo necesario para calificar una grabación: enlace temporal al video, análisis y mis calificaciones. */
export async function abrirParaCalificar(id) {
  const p = await exigirPerfil('profesor');
  const { data: g, error } = await sb('profesor').from('grabaciones')
    .select('id, kata, grabada, duracion_s, video, analisis, resultado, posiciones, perfiles!estudiante(nombre)').eq('id', id).single();
  if (error) throw error;
  const [firmado, analisis, notas] = await Promise.all([
    sb('profesor').storage.from(ALMACEN).createSignedUrl(g.video, 4 * 3600),
    sb('profesor').storage.from(ALMACEN).download(g.analisis),
    sb('profesor').from('calificaciones').select('movimiento, nota, errores, comentario, inicio_s, fin_s').eq('grabacion', id).eq('profesor', p.id),
  ]);
  for (const r of [firmado, analisis, notas]) if (r.error) throw r.error;
  return {
    id: g.id, kata: g.kata, grabada: g.grabada, duracion: g.duracion_s, estudiante: g.perfiles?.nombre || '—',
    resultado: g.resultado, posiciones: g.posiciones || [], videoUrl: firmado.data.signedUrl, analisis: JSON.parse(await analisis.data.text()),
    calificaciones: Object.fromEntries(notas.data.map((c) => [c.movimiento, c])),
  };
}

/** Guarda la calificación de un movimiento (o la borra si quedó vacía). */
export async function guardarCalificacion(grabacion, movimiento, c) {
  const p = await exigirPerfil('profesor');
  const vacia = c.nota == null && !c.errores?.length && !c.comentario && c.inicio_s == null && c.fin_s == null;
  const { error } = vacia
    ? await sb('profesor').from('calificaciones').delete().match({ grabacion, profesor: p.id, movimiento })
    : await sb('profesor').from('calificaciones').upsert({
      grabacion, profesor: p.id, movimiento, nota: c.nota ?? null, errores: c.errores || [],
      comentario: c.comentario || null, inicio_s: c.inicio_s ?? null, fin_s: c.fin_s ?? null, actualizada: new Date().toISOString(),
    }, { onConflict: 'grabacion,profesor,movimiento' });
  if (error) throw error;
}
