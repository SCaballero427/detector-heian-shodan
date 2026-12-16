// Cámara, grabación, nivel del teléfono y pantalla encendida.
let flujo = null;
let simulador = null;   // <video> que hace de cámara en el modo de prueba (?simular=...)

export const simulacion = new URLSearchParams(location.search).get('simular');

const ES_DELANTERA = /front|frontal|delant|user|selfie|facetime/i;

/** Cámaras disponibles: las traseras (la gran angular primero) y después la delantera: [{id, nombre, gran, delantera}].
 *  Solo tienen nombre después de dar permiso. */
export async function listarCamaras() {
  if (simulacion) return [{ id: 'simulada', nombre: 'Video de prueba', gran: false }];
  const todas = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const traseras = todas.filter((d) => /back|rear|trase|environment|posterior|atr[aá]s/i.test(d.label));
  const delanteras = todas.filter((d) => ES_DELANTERA.test(d.label));
  // en Android se llaman «camera 0, facing back»…: la 0 es la principal, así que «Trasera 1» es la principal
  const numero = (d) => Number(/(\d+)/.exec(d.label)?.[1] ?? 99);
  traseras.sort((a, b) => numero(a) - numero(b));
  if (!traseras.length && !delanteras.length) return todas.map((d, i) => ({ id: d.deviceId, nombre: d.label || `Cámara ${i + 1}`, gran: false }));
  const lista = traseras.map((d, i) => {
    const gran = /ultra|0[.,]5|gran angular|wide angle/i.test(d.label) && !/dual|triple/i.test(d.label);
    let nombre = gran ? 'Gran angular 0.5×' : /tele/i.test(d.label) ? 'Teleobjetivo' : traseras.length > 1 ? `Trasera ${i + 1}` : 'Trasera';
    if (/dual|triple/i.test(d.label)) nombre = 'Automática';
    return { id: d.deviceId, nombre, gran, etiqueta: d.label };
  });
  lista.sort((a, b) => b.gran - a.gran);
  delanteras.forEach((d, i) => lista.push({ id: d.deviceId, nombre: i ? `Delantera ${i + 1}` : 'Delantera', gran: false, delantera: true, etiqueta: d.label }));
  return lista;
}

/** ¿La cámara abierta es la delantera? (entonces la imagen se enseña en espejo, como un selfie) */
export function camaraDelantera() {
  const pista = flujo?.getVideoTracks()[0];
  if (!pista || simulacion) return false;
  const modo = pista.getSettings?.().facingMode;
  return modo ? modo === 'user' : ES_DELANTERA.test(pista.label || '');
}

/** Abre una cámara (o la trasera por defecto). Devuelve el MediaStream. */
export async function abrirCamara(id = null) {
  cerrarCamara();
  if (simulacion) {
    simulador = document.createElement('video');
    simulador.src = simulacion;
    simulador.muted = true;
    simulador.playsInline = true;
    simulador.crossOrigin = 'anonymous';
    simulador.loop = true;  // si el video llegara al final durante la preparación, la «cámara» se quedaría en negro
    await simulador.play();
    flujo = simulador.captureStream ? simulador.captureStream() : simulador.mozCaptureStream();
    return flujo;
  }
  const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  if (id) video.deviceId = { exact: id };
  else video.facingMode = { ideal: 'environment' };
  flujo = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  return flujo;
}

/** En el modo de prueba: vuelve a poner el video desde el principio, a cámara lenta hasta el «Hajime» (así da
 *  tiempo a la cuenta atrás antes de que la persona del video empiece la kata). */
export function reiniciarSimulacion(alTerminar) {
  if (!simulador) return;
  simulador.loop = false;
  simulador.currentTime = 0;
  simulador.playbackRate = 0.2;
  simulador.onended = alTerminar || null;
  simulador.play();
}
export function velocidadSimulacion(v) { if (simulador) simulador.playbackRate = v; }

export function cerrarCamara() {
  flujo?.getTracks().forEach((t) => t.stop());
  flujo = null;
  if (simulador) { simulador.pause(); simulador.src = ''; simulador = null; }
}

export function idCamaraActual() {
  return flujo?.getVideoTracks()[0]?.getSettings().deviceId || null;
}

// ------------------------------------------------------------------------------------------- grabación
function formato() {
  const tipos = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return tipos.find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || '';
}

/** Graba un MediaStream. iniciar() -> promesa con el instante (performance.now) en que empezó; detener() -> Blob. */
export function crearGrabadora(stream, bitsPorSegundo = 2_500_000) {
  const tipo = formato();
  const rec = new MediaRecorder(stream, { mimeType: tipo || undefined, videoBitsPerSecond: bitsPorSegundo });
  const trozos = [];
  rec.ondataavailable = (e) => { if (e.data.size) trozos.push(e.data); };
  return {
    tipo: rec.mimeType || tipo || 'video/webm',
    iniciar: () => new Promise((ok) => { rec.onstart = () => ok(performance.now()); rec.start(1000); }),
    detener: () => new Promise((ok) => {
      if (rec.state === 'inactive') return ok(new Blob(trozos, { type: rec.mimeType || tipo }));
      rec.onstop = () => ok(new Blob(trozos, { type: rec.mimeType || tipo }));
      rec.stop();
    }),
    activa: () => rec.state === 'recording',
  };
}

// ------------------------------------------------------------------------------------------- nivel
export const nivel = { disponible: null, horizontal: null, recto: null, inclinacion: null, quieto: null, giro: 0, cabeceo: 0 };
let filtro = null, sacudidas = [], escuchando = false;

function alMoverse(e) {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x === null) return;
  const a = [g.x, g.y, g.z];
  filtro = filtro ? filtro.map((v, i) => 0.85 * v + 0.15 * a[i]) : a;
  sacudidas.push(Math.hypot(a[0] - filtro[0], a[1] - filtro[1], a[2] - filtro[2]));
  if (sacudidas.length > 40) sacudidas.shift();
  const [x, y, z] = filtro.map(Math.abs);
  nivel.disponible = true;
  nivel.horizontal = x > y * 1.5;
  // en horizontal: el horizonte se tuerce si la gravedad tiene parte en «y»; se inclina si la tiene en «z»
  nivel.recto = Math.round((Math.atan2(nivel.horizontal ? y : x, nivel.horizontal ? x : y) * 180) / Math.PI);
  nivel.inclinacion = Math.round((Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI);
  nivel.quieto = Math.max(...sacudidas) < 0.6;
  // Con signo, para dibujar el horizonte sobre la imagen. `giro`: grados que el teléfono está girado en el sentido de
  // las agujas del reloj, mirando la pantalla. `cabeceo` > 0: la pantalla mira hacia arriba. Los ejes del sensor son
  // los del teléfono en vertical (x a la derecha, y hacia arriba): se pasan a los de la pantalla según cómo esté girada.
  const [gx, gy, gz] = filtro;
  const giroPantalla = ((screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
  const arriba = giroPantalla === 90 ? gx : giroPantalla === 270 ? -gx : giroPantalla === 180 ? -gy : gy;
  const derecha = giroPantalla === 90 ? -gy : giroPantalla === 270 ? gy : giroPantalla === 180 ? -gx : gx;
  nivel.giro = (Math.atan2(-derecha, arriba) * 180) / Math.PI;
  nivel.cabeceo = (Math.atan2(gz, Math.hypot(gx, gy)) * 180) / Math.PI;
}

/** Empieza a leer el acelerómetro. En iPhone hay que llamarlo dentro de un toque (pide permiso). */
export async function activarNivel() {
  if (escuchando) return;
  try {
    if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
      if (await DeviceMotionEvent.requestPermission() !== 'granted') { nivel.disponible = false; return; }
    }
  } catch { nivel.disponible = false; return; }
  window.addEventListener('devicemotion', alMoverse);
  escuchando = true;
  setTimeout(() => { if (nivel.disponible === null) nivel.disponible = false; }, 1500);
}

// ------------------------------------------------------------------------------------------- pantalla
let bloqueo = null;
export async function mantenerPantallaEncendida() {
  if (window.AppAndroid) { window.AppAndroid.pantallaEncendida(true); return; }  // dentro del APK
  try { bloqueo = await navigator.wakeLock?.request('screen'); } catch { /* no soportado */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && bloqueo?.released) mantenerPantallaEncendida();
});
export function soltarPantalla() { window.AppAndroid?.pantallaEncendida(false); bloqueo?.release?.(); bloqueo = null; }

/** Pantalla completa y en horizontal (Android). En iPhone no se puede: se pide girar el teléfono. */
export async function pantallaHorizontal() {
  if (window.AppAndroid) { window.AppAndroid.horizontal(true); return; }  // dentro del APK
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen && matchMedia('(pointer: coarse)').matches) {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    }
    await screen.orientation?.lock?.('landscape');
  } catch { /* no soportado */ }
}
export async function salirPantallaCompleta() {
  if (window.AppAndroid) { window.AppAndroid.horizontal(false); return; }
  try { screen.orientation?.unlock?.(); } catch { /* */ }
  try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* */ }
}
