// Estado que comparten las pantallas: el modelo cargado, quién usa la app y el ejercicio elegido.
// Los módulos que importan PERFIL, ROL o EJERCICIO solo pueden leerlos (así funcionan los módulos de JS): para
// cambiarlos están ponerPerfil, ponerRol y ponerEjercicio.
import { cargarModelo } from './modelo.js';
import * as nube from './nube.js';

// el modelo (modelo/detector.json): empieza a cargarse al abrir la app; lo usan las pantallas que evalúan
export let M = null;
export const modeloListo = cargarModelo().then((m) => (M = m));
// ============================================================================ quién usa la app
export let PERFIL = null;  // {id, nombre, rol, aprobado} de la identidad de este teléfono; null = aún no tiene (o no hay servidor)
export let ROL = null;        // quién usa la app: 'profesor' (Sensei) o 'estudiante' (Seito); se elige cada vez que se abre
export let EJERCICIO = null;  // por ahora solo 'heian_shodan'
export const esProfesor = () => (PERFIL ? PERFIL.rol : ROL) === 'profesor';
export const puedeCompartir = () => nube.configurada() && PERFIL?.rol === 'estudiante';
/** Pantalla principal según quién usa la app y el ejercicio elegido. */
export function casa() {
  if (!ROL || !EJERCICIO) return 'p-rol';
  return ROL === 'profesor' ? 'p-prof' : 'p-inicio';
}

export function ponerPerfil(p) { PERFIL = p; }
export function ponerRol(rol) { ROL = rol; }
export function ponerEjercicio(ejercicio) { EJERCICIO = ejercicio; }
