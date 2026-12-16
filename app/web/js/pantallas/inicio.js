// Pantallas del principio: ¿quién usa la app? (Sensei o Seito), el ejercicio, el nombre (la primera vez) y el inicio
// del seito.
import { iniciarPose } from '../pose.js';
import * as cam from '../camara.js';
import { desbloquearAudio } from '../voz.js';
import * as alm from '../almacen.js';
import * as nube from '../nube.js';
import { $ } from '../util.js';
import { EJERCICIO, PERFIL, ROL, casa, ponerEjercicio, ponerPerfil, ponerRol } from '../estado.js';
import { actual, entrar, ir, salir } from '../navegacion.js';
import { reanudarSubidas } from '../subidas.js';
import { analizarVideo } from './analizar.js';

// ---------------------------------------------------------------- ¿quién usa la app? y el ejercicio
entrar['p-cargar'] = () => { const v = $('ejemplo-video'); v.currentTime = 0; v.play().catch(() => {}); };
salir['p-cargar'] = () => $('ejemplo-video').pause();
entrar['p-rol'] = () => { cam.soltarPantalla(); ponerRol(null); ponerEjercicio(null); };
/** `ejercicio`: ya elegido (enlace directo ?sensei), así que no se pasa por «Elige el ejercicio». */
export function elegirRol(rol, ejercicio = null) {
  ponerRol(rol);
  ponerEjercicio(ejercicio);
  nube.usarRol(ROL);
  ponerPerfil(nube.configurada() ? nube.perfilGuardado() : null);
  // con servidor, la primera vez que se elige este rol en este teléfono se pide el nombre
  if (nube.configurada() && !PERFIL) { ir('p-cuenta'); return; }
  ir(EJERCICIO ? casa() : 'p-ejercicio');
  if (nube.configurada()) actualizarPerfil();
}
document.querySelectorAll('[data-elegir-rol]').forEach((b) => { b.onclick = () => elegirRol(b.dataset.elegirRol); });
/** Trae del servidor el perfil de este teléfono (p. ej. si ya se aprobó como sensei). Sin conexión, sigue el guardado. */
async function actualizarPerfil() {
  const rol = ROL;
  try {
    const p = await nube.perfilActual();
    if (ROL !== rol) return;  // mientras tanto se eligió otro rol
    ponerPerfil(p);
    if (!PERFIL) { ir('p-rol'); return; }  // la identidad ya no existe en el servidor: hay que empezar otra vez
    if (actual === 'p-inicio') entrar['p-inicio']();
    if (ROL === 'estudiante') reanudarSubidas();
  } catch (e) { console.warn(e); }
}
document.querySelectorAll('[data-ejercicio]').forEach((b) => {
  b.onclick = () => { ponerEjercicio(b.dataset.ejercicio); ir(casa()); };
});

entrar['p-inicio'] = async () => {
  cam.soltarPantalla();
  $('inicio-quien').textContent = PERFIL?.nombre || '';
  const n = (await alm.listarIntentos()).length;
  $('n-grabaciones').textContent = n ? ` (${n})` : '';
};
function empezarKata() {
  desbloquearAudio();
  iniciarPose().catch(() => {});
  ir('p-espacio');
}
$('btn-empezar').onclick = empezarKata;
$('btn-grab-grabar').onclick = empezarKata;
$('archivo-video').onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) analizarVideo(f, f.name);
};

// ---------------------------------------------------------------- nombre (la primera vez en este teléfono)
function avisoCuenta(id, texto = '') { $(id).hidden = !texto; $(id).textContent = texto; }
entrar['p-cuenta'] = () => {
  cam.soltarPantalla();
  avisoCuenta('cuenta-error');
};
$('form-cuenta').onsubmit = (e) => { e.preventDefault(); enviarNombre(); };
$('btn-cuenta').onclick = () => enviarNombre();
async function enviarNombre() {
  const nombre = $('cuenta-nombre').value.trim().replace(/\s+/g, ' ');
  avisoCuenta('cuenta-error');
  if (nombre.length < 2) return avisoCuenta('cuenta-error', 'Escribe tu nombre.');
  const btn = $('btn-cuenta');
  btn.disabled = true;
  btn.textContent = 'Un momento…';
  try {
    ponerPerfil(await nube.crearIdentidad(nombre));
    if (!PERFIL) throw new Error('No encontramos tu perfil. Escribe al responsable de la app.');
    $('cuenta-nombre').value = '';
    ir(EJERCICIO ? casa() : 'p-ejercicio', { reemplazar: true });
    if (ROL === 'estudiante') reanudarSubidas();
  } catch (e) {
    console.warn(e);
    avisoCuenta('cuenta-error', nube.textoError(e));
  } finally {
    btn.disabled = false;
    btn.textContent = 'Continuar';
  }
}
