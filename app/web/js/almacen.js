// Lo que se guarda en el teléfono: grabaciones (IndexedDB), ajustes y autorización (localStorage).
const BD = 'kata', VERSION = 1, TABLA = 'intentos';

function abrir() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(BD, VERSION);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLA, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}

async function op(modo, fn) {
  const db = await abrir();
  return new Promise((ok, mal) => {
    const tx = db.transaction(TABLA, modo);
    const res = fn(tx.objectStore(TABLA));
    tx.oncomplete = () => ok(res?.result);
    tx.onerror = () => mal(tx.error);
  });
}

export const guardarIntento = (x) => op('readwrite', (s) => s.put(x));
export const leerIntento = (id) => op('readonly', (s) => s.get(id));
export const borrarIntento = (id) => op('readwrite', (s) => s.delete(id));
export const borrarIntentos = () => op('readwrite', (s) => s.clear());
export async function listarIntentos() {
  const todos = (await op('readonly', (s) => s.getAll())) || [];
  return todos.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
}

/** Deja solo las `max` grabaciones más recientes. */
export async function recortar(max) {
  const todos = await listarIntentos();
  for (const x of todos.slice(max)) await borrarIntento(x.id);
}

export function nuevoId() {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

const leer = (clave, defecto) => { try { return JSON.parse(localStorage.getItem(clave)) ?? defecto; } catch { return defecto; } };
export const leerAjustes = () => leer('kata.ajustes', {});
export const guardarAjustes = (a) => localStorage.setItem('kata.ajustes', JSON.stringify(a));
export const leerConsentimiento = () => leer('kata.consentimiento', null);
export const guardarConsentimiento = (c) => localStorage.setItem('kata.consentimiento', JSON.stringify(c));
export function borrarTodoLocal() {
  ['kata.ajustes', 'kata.consentimiento', 'kata.callada'].forEach((k) => localStorage.removeItem(k));
}

/** Pide al navegador que no borre las grabaciones si le falta espacio. */
export function pedirAlmacenPersistente() { navigator.storage?.persist?.().catch(() => {}); }
