// MediaPipe en el navegador: la misma versión (1.2.2) y el mismo modelo (pose_landmarker_full) que en Python.
import { FilesetResolver, PoseLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';
import { HUESOS, VERTICES } from './kata.js';

let detector = null;
let cargando = null;
let ultimoTs = 0;

export function iniciarPose() {
  if (detector) return Promise.resolve(detector);
  if (cargando) return cargando;
  cargando = (async () => {
    const archivos = await FilesetResolver.forVisionTasks(new URL('../vendor/mediapipe/wasm', import.meta.url).href);
    let error;
    for (const delegate of ['GPU', 'CPU']) {
      try {
        detector = await PoseLandmarker.createFromOptions(archivos, {
          baseOptions: { modelAssetPath: new URL('../modelo/pose_landmarker_full.task', import.meta.url).href, delegate: 'GPU' },
          runningMode: 'VIDEO', numPoses: 1,
          minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3, minTrackingConfidence: 0.3,
        });
        detector.delegado = delegate;
        return detector;
      } catch (e) { error = e; }
    }
    cargando = null;
    throw error;
  })();
  return cargando;
}

/** Esqueleto de una imagen de video: {img, mundo} (33 × [x, y, visibilidad] y 33 × [x, y, z] en metros) o null. */
export function detectar(fuente, tsMs) {
  const ts = Math.max(Math.round(tsMs), ultimoTs + 1);
  ultimoTs = ts;
  const r = detector.detectForVideo(fuente, ts);
  if (!r.landmarks?.length) return null;
  const L = r.landmarks[0], W = r.worldLandmarks[0];
  const img = new Float32Array(99), mundo = new Float32Array(99);
  for (let i = 0; i < 33; i++) {
    img[i * 3] = L[i].x; img[i * 3 + 1] = L[i].y; img[i * 3 + 2] = L[i].visibility ?? 0;
    mundo[i * 3] = W[i].x; mundo[i * 3 + 1] = W[i].y; mundo[i * 3 + 2] = W[i].z;
  }
  return { img, mundo };
}

/** Dibuja el esqueleto. img: 99 valores (x, y en 0-1). colores: 8 colores (codos, hombros, caderas, rodillas) o null. */
export function dibujarEsqueleto(ctx, img, ancho, alto, { colores = null, grosor = 3, destacar = [] } = {}) {
  if (!img || !Number.isFinite(img[33])) return;
  const P = (k) => [img[k * 3] * ancho, img[k * 3 + 1] * alto];
  ctx.lineCap = 'round';
  for (const [color, g] of [['rgba(0,0,0,0.55)', grosor + 2.5], ['#FFFFFF', grosor]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = g;
    ctx.beginPath();
    for (const [a, b] of HUESOS) {
      const [x1, y1] = P(a), [x2, y2] = P(b);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#FFFFFF';
  for (const k of [0, 15, 16, 27, 28]) {
    if (!Number.isFinite(img[k * 3])) continue;
    const [x, y] = P(k);
    ctx.beginPath(); ctx.arc(x, y, grosor + 1.5, 0, 7); ctx.fill();
  }
  if (colores) {
    VERTICES.forEach((k, i) => {
      if (!colores[i]) return;
      const [x, y] = P(k);
      const r = destacar.includes(i) ? grosor * 3.6 : grosor * 2.2;
      ctx.fillStyle = '#14161A';
      ctx.beginPath(); ctx.arc(x, y, r + 2, 0, 7); ctx.fill();
      ctx.fillStyle = colores[i];
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    });
  }
}
