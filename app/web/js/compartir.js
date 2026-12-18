// Lo que se sube cuando un estudiante comparte una grabación (ver nube.js):
// - el video: copia con la cara pixelada, sin sonido y reducida (lado corto de 480 px, ~1 Mbps: unos 6 MB);
// - el análisis: el esqueleto sin los puntos de la cara y la evaluación automática de cada movimiento.
import { CONFIG } from './config.js';

const LADO_CORTO = 480, BITS = 1_000_000;

/** Id de la grabación en la nube (uuid). */
export function nuevoUuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function base64(tipado) {
  const b = new Uint8Array(tipado.buffer, tipado.byteOffset, tipado.byteLength);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Copia del esqueleto sin los puntos de la cara (0 a 10). */
function sinCara(arr) {
  const c = Float32Array.from(arr);
  for (let f = 0; f < c.length / 99; f++) c.fill(NaN, f * 99, f * 99 + 33);
  return c;
}

/** Evaluación automática por movimiento: lo que ve el profesor como punto de partida (columna «resultado»). */
export function resumenResultado(intento) {
  const r = intento.resultado;
  return {
    archivo_origen: intento.origen === 'archivo' ? intento.nombre || null : null,
    puntuacion: r.puntuacion, etiqueta: r.etiqueta, cuenta: r.cuenta,
    movimientos: r.movimientos.map((m) => ({
      numero: m.numero, posicion: m.posicion, estado: m.estado, aprox: !!m.aprox,
      momento: m.momento ?? m.momento_aprox ?? null, inicio: m.inicio ?? null, fin: m.fin ?? null,
      problemas: m.problemas.map((p) => ({ articulacion: p.articulacion, dif: p.dif })),
    })),
  };
}

/** JSON con el esqueleto (base64 de Float64/Float32, NaN donde no hay persona) y los datos del intento.
 *  Todos los tiempos (esqueleto, momentos, tramos) van en segundos del video original; en el video compartido
 *  son `t + adelanto_video`. adelanto_medido: si ese adelanto se midió en la copia (si no, se mide al calificar). */
export function analisisParaCompartir(intento, adelantoVideo = 0, adelantoMedido = false) {
  const { crudo } = intento;
  const datos = {
    formato: 'kata-analisis-1', kata: 'heian_shodan', app: CONFIG.versionApp, modelo: intento.resultado.version_modelo,
    grabada: intento.fecha, duracion: intento.duracion, ancho: intento.ancho, alto: intento.alto, desfase: intento.desfase || 0,
    adelanto_video: adelantoVideo, adelanto_medido: adelantoMedido,
    opiniones: intento.opiniones || {},  // lo que el estudiante dijo de la evaluación automática (¿acertada?)
    resultado: resumenResultado(intento),
    esqueleto: {
      puntos: 33, valores_por_punto: 3, sin_cara: true,
      t: base64(Float64Array.from(crudo.t)), mundo: base64(sinCara(crudo.mundo)), img: base64(sinCara(crudo.img)),
    },
  };
  return new Blob([JSON.stringify(datos)], { type: 'application/json' });
}

/** Lee el esqueleto de un análisis descargado: {t, mundo, img} como en el teléfono. */
export function esqueletoDeAnalisis(analisis) {
  const leer = (s, Tipo) => {
    const bin = atob(s), b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return new Tipo(b.buffer);
  };
  const e = analisis.esqueleto;
  return { t: leer(e.t, Float64Array), mundo: leer(e.mundo, Float32Array), img: leer(e.img, Float32Array) };
}

const mediana = (v) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

/** Caja de la cabeza en cada fotograma con persona: solo la cara (orejas, nariz, boca) con margen, para no tapar brazos
 *  ni tronco. La mediana de los fotogramas vecinos evita que una mano sobre la cara la mueva de golpe. */
function cajasCabeza(t, img, W, H) {
  const crudas = [];
  for (let j = 0; j < t.length; j++) {
    if (!Number.isFinite(img[j * 99])) continue;
    const xs = [], ys = [];
    for (let k = 0; k <= 10; k++) { xs.push(img[j * 99 + k * 3] * W); ys.push(img[j * 99 + k * 3 + 1] * H); }
    const orejas = Math.abs(img[j * 99 + 21] - img[j * 99 + 24]) * W;  // punto 7 (oreja izq.) y 8 (oreja der.)
    const ancho = Math.max(...xs) - Math.min(...xs);
    const w = Math.max(orejas * 1.5, ancho * 1.4, W * 0.04), h = w * 1.3;
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    crudas.push({ t: t[j], x: cx - w / 2, y: cy - h * 0.55, w, h });
  }
  return crudas.map((c, i) => {
    const v = crudas.slice(Math.max(0, i - 2), i + 3);
    return { t: c.t, x: mediana(v.map((q) => q.x)), y: mediana(v.map((q) => q.y)), w: mediana(v.map((q) => q.w)), h: mediana(v.map((q) => q.h)) };
  });
}

/** Caja de la cabeza en el instante tv: la del fotograma con persona más cercano. Si no hay ninguno en todo el video,
 *  se pixela el fotograma entero (nunca se sube una cara sin pixelar). */
function cajaEn(cajas, tv, W, H) {
  if (!cajas.length) return [0, 0, W, H];
  let lo = 0, hi = cajas.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cajas[m].t < tv) lo = m + 1; else hi = m; }
  const c = lo > 0 && tv - cajas[lo - 1].t < cajas[lo].t - tv ? cajas[lo - 1] : cajas[lo];
  return [c.x, c.y, c.w, c.h];
}

/** Copia del video con la cara pixelada, sin sonido y reducida. Tarda lo que dura el video (se reproduce entero).
 *  Devuelve {video, adelanto}: un instante t del original está en t + adelanto en la copia. */
export async function videoParaCompartir(intento, alProgresar = () => {}) {
  const fuente = document.createElement('video');
  fuente.src = URL.createObjectURL(intento.video);
  fuente.muted = true;
  fuente.playsInline = true;
  try {
    await new Promise((ok, mal) => { fuente.onloadedmetadata = ok; fuente.onerror = () => mal(new Error('No se pudo abrir el video')); });
    const W0 = fuente.videoWidth, H0 = fuente.videoHeight;
    const escala = Math.min(1, LADO_CORTO / Math.min(W0, H0));
    const W = Math.round((W0 * escala) / 2) * 2, H = Math.round((H0 * escala) / 2) * 2;
    const lienzo = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const ctx = lienzo.getContext('2d');
    const mini = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
    const mctx = mini.getContext('2d');
    const { t, img } = intento.crudo;
    const duracion = Number.isFinite(fuente.duration) && fuente.duration > 0 ? fuente.duration : intento.duracion;

    const cajas = cajasCabeza(t, img, W, H);
    const cabeza = (tv) => cajaEn(cajas, tv, W, H);

    const salida = lienzo.captureStream(25);
    const tipo = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp8', 'video/webm'].find((x) => MediaRecorder.isTypeSupported(x)) || '';
    const rec = new MediaRecorder(salida, { mimeType: tipo || undefined, videoBitsPerSecond: BITS });
    const trozos = [];
    rec.ondataavailable = (e) => e.data.size && trozos.push(e.data);
    const fin = new Promise((ok) => { rec.onstop = ok; });
    // La copia empieza a grabarse con el primer fotograma que se muestra de verdad, así sus tiempos coinciden con los
    // del original salvo ese primer instante, que se guarda en el análisis. Mientras el original no avanza (carga,
    // pausa o pantalla oculta, cuando el navegador deja de dar fotogramas) la grabación se pausa, para no desfasarse.
    let adelanto = 0;

    const pintar = (instante) => {
      if (rec.state === 'inactive') { rec.start(1000); adelanto = -instante; } else if (rec.state === 'paused') rec.resume();
      ctx.drawImage(fuente, 0, 0, W, H);
      const caja = cabeza(instante);
      if (caja) {
        mctx.drawImage(lienzo, ...caja, 0, 0, 8, 8);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(mini, 0, 0, 8, 8, ...caja);
        ctx.imageSmoothingEnabled = true;
      }
      alProgresar(Math.min(1, fuente.currentTime / duracion));
    };
    const parar = () => { if (rec.state === 'recording') rec.pause(); };
    const visibilidad = () => {
      if (document.hidden) fuente.pause();
      else if (!fuente.ended) fuente.play().catch(() => {});
    };
    fuente.onpause = parar;
    fuente.onwaiting = parar;
    document.addEventListener('visibilitychange', visibilidad);
    try {
      await fuente.play();
      await new Promise((ok) => {
        const conRvfc = !!fuente.requestVideoFrameCallback;
        let ultimo = -1;
        const paso = (_, meta) => {  // meta.mediaTime: instante exacto del fotograma que se está mostrando
          if (fuente.ended) return ok();
          const instante = conRvfc ? meta?.mediaTime : fuente.currentTime;
          // sin requestVideoFrameCallback solo se pinta cuando el video ha avanzado de verdad
          if (instante != null && !fuente.paused && instante !== ultimo) { pintar(instante); ultimo = instante; }
          if (conRvfc) fuente.requestVideoFrameCallback(paso); else requestAnimationFrame(paso);
        };
        if (conRvfc) fuente.requestVideoFrameCallback(paso); else requestAnimationFrame(paso);
        fuente.onended = ok;
      });
    } finally {
      document.removeEventListener('visibilitychange', visibilidad);
    }
    if (rec.state === 'inactive') throw new Error('No se pudo preparar el video');
    rec.stop();
    await fin;
    return {
      video: new Blob(trozos, { type: (rec.mimeType || tipo || 'video/webm').split(';')[0] }),
      adelanto: Math.max(-2, Math.min(2, adelanto)),
    };
  } finally {
    URL.revokeObjectURL(fuente.src);
  }
}
