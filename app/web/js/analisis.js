// De las muestras de la cámara (o de un video) a lo que evalúa el modelo, y la sincronización con el video grabado.
import { detectar } from './pose.js';
import * as alm from './almacen.js';
import { esperar } from './util.js';
import { M } from './estado.js';

// ============================================================================ fin y análisis
export function empaquetar(muestras) {
  const N = muestras.length;
  const t = new Float64Array(N), mundo = new Float32Array(N * 99).fill(NaN), img = new Float32Array(N * 99).fill(NaN);
  muestras.forEach((m, i) => {
    t[i] = m.t;
    if (m.r) { mundo.set(m.r.mundo, i * 99); img.set(m.r.img, i * 99); }
  });
  return { t, mundo, img };
}

/** Segundos que hay que sumar a los tiempos de las muestras para que coincidan con el video grabado (null si no se
 *  puede medir). El grabador del navegador no empieza exactamente cuando avisa (medido: ~0,35 s), así que se mide: se
 *  busca el esqueleto en unos 24 fotogramas del video y se compara la posición de la cadera con la de las muestras. */
export async function desfaseVideo(blob, crudo) {
  const v = document.createElement('video');
  try {
    await abrirVideo(v, blob);
    const { t, img } = crudo, N = t.length;
    const fin = Math.min(Number.isFinite(v.duration) ? v.duration : t[N - 1], t[N - 1]);
    const cadera = (j) => [(img[j * 99 + 69] + img[j * 99 + 72]) / 2, (img[j * 99 + 70] + img[j * 99 + 73]) / 2];
    const puntos = [];
    for (let k = 0; k < 24 && fin > 4; k++) {
      v.currentTime = 1 + (k * (fin - 2)) / 23;
      await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 1500); });
      const d = detectar(v, performance.now() + 1e6);
      if (d) puntos.push([v.currentTime, (d.img[69] + d.img[72]) / 2, (d.img[70] + d.img[73]) / 2]);
    }
    if (puntos.length < 8) return null;
    let j = 0;
    const muestra = (tt) => {  // cadera en la muestra más cercana a tt (null si no hay persona cerca)
      while (j > 0 && t[j] > tt) j--;
      while (j < N - 1 && t[j + 1] <= tt) j++;
      const k = j < N - 1 && Math.abs(t[j + 1] - tt) < Math.abs(t[j] - tt) ? j + 1 : j;
      return Math.abs(t[k] - tt) < 0.12 && Number.isFinite(img[k * 99 + 69]) ? cadera(k) : null;
    };
    let mejor = 0, menor = Infinity;
    for (let d = -1.5; d <= 1.5001; d += 0.02) {
      let s = 0, n = 0;
      for (const [tv, x, y] of puntos) {
        const m = muestra(tv + d);
        if (m) { s += Math.abs(m[0] - x) + Math.abs(m[1] - y); n++; }
      }
      if (n >= puntos.length * 0.7 && s / n < menor) { menor = s / n; mejor = d; }
    }
    return menor < Infinity ? -mejor : null;
  } catch { return null; } finally { URL.revokeObjectURL(v.src); }
}

/** Carga un video grabado en `v`. Los del grabador a veces no dicen su duración hasta que se salta al final. */
export async function abrirVideo(v, blob) {
  v.muted = true;
  v.playsInline = true;
  v.src = URL.createObjectURL(blob);
  await new Promise((ok, mal) => { v.onloadeddata = ok; v.onerror = mal; setTimeout(mal, 6000); });
  if (!Number.isFinite(v.duration)) {
    v.currentTime = 1e9;
    await new Promise((ok) => { v.ondurationchange = ok; setTimeout(ok, 2000); });
    v.currentTime = 0;
  }
}

/** Esqueleto de un video fotograma a fotograma (a M.fps, como en Python). null si se cancela. */
export async function detectarFotogramas(v, duracion, alProgresar, cancelado = () => false) {
  const fps = M.fps, N = Math.floor(duracion * fps);
  const muestras = [];
  const base = performance.now() + 1000;
  for (let i = 0; i <= N; i++) {
    if (cancelado()) return null;
    v.currentTime = i / fps;
    await new Promise((ok) => { v.onseeked = ok; setTimeout(ok, 1500); });
    muestras.push({ t: i / fps, r: detectar(v, base + (i * 1000) / fps) });
    if (i % 10 === 0) { alProgresar(i / Math.max(N, 1), i / fps); await esperar(0); }
  }
  return muestras;
}

/** ¿El teléfono detectó pocas imágenes por segundo durante la grabación? Con menos de ~10 por segundo el modelo no
 *  reconoce los movimientos (en el emulador de Android salían ~2 por segundo y daba 0 de 100). */
export function muestrasEscasas(t) {
  const d = [];
  for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
  d.sort((a, b) => a - b);
  return d.length < 20 || d[d.length >> 1] > 0.1;
}

/** Quita lo que viene después de `tFin` (la persona yendo a pulsar Detener). */
export function recortarCrudo(crudo, tFin) {
  let n = crudo.t.length;
  while (n > 0 && crudo.t[n - 1] > tFin) n--;
  if (n < 20 || n === crudo.t.length) return crudo;
  return { t: crudo.t.slice(0, n), mundo: crudo.mundo.slice(0, n * 99), img: crudo.img.slice(0, n * 99) };
}

export function nuevoIntento({ origen, crudo, video, videoUrl = null, nombre = '', ancho, alto, r }) {
  return {
    id: alm.nuevoId(), fecha: new Date().toISOString(), origen, nombre, duracion: crudo.t[crudo.t.length - 1] || 0,
    video, videoUrl, tipoVideo: video?.type || '', ancho, alto, crudo,
    resultado: { puntuacion: r.puntuacion, etiqueta: r.etiqueta, cuenta: r.cuenta, principal: r.principal, movimientos: r.movimientos, version_modelo: r.version_modelo },
    nube: { estado: 'no' },  // compartir con los senseis (ver «compartir con los senseis»)
    opiniones: {},
  };
}
