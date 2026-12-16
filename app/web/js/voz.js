// La app habla: desde 5 metros no se lee la pantalla.
let voz = null;
let audio = null;
let ultimo = { texto: '', t: 0 };
let hablaHasta = 0;  // estimado (la voz de Android no avisa de cuándo termina)
let callada = localStorage.getItem('kata.callada') === '1';
// Dentro del APK de Android (carpeta android/) habla la voz del sistema: el WebView no trae speechSynthesis.
const nativa = window.AppAndroid || null;

function elegirVoz() {
  if (!('speechSynthesis' in window)) return null;
  const voces = speechSynthesis.getVoices().filter((v) => (v.lang || '').toLowerCase().startsWith('es'));
  for (const pref of ['es-co', 'es-419', 'es-mx', 'es-us', 'es-es']) {
    const v = voces.find((x) => x.lang.toLowerCase().replace('_', '-') === pref);
    if (v) return v;
  }
  return voces[0] || null;
}
if ('speechSynthesis' in window) {
  voz = elegirVoz();
  speechSynthesis.addEventListener?.('voiceschanged', () => { voz = elegirVoz(); });
}

/** Hay que llamarlo dentro de un toque del usuario (iPhone no deja sonar nada antes). */
export function desbloquearAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { /* sin audio */ }
  if ('speechSynthesis' in window && !desbloquearAudio.hecho) {
    speechSynthesis.speak(new SpeechSynthesisUtterance(' '));
    desbloquearAudio.hecho = true;
  }
}

export function estaCallada() { return callada; }
export function callar(si) {
  callada = si;
  localStorage.setItem('kata.callada', si ? '1' : '0');
  if (si && nativa) nativa.callar();
  else if (si && 'speechSynthesis' in window) speechSynthesis.cancel();
}

/** ¿Está hablando ahora (o tiene frases en cola)? */
export function estaHablando() {
  if (callada) return false;
  const ahora = performance.now() / 1000;
  // con margen: si la voz del navegador se queda «hablando» sin decir nada, no bloquea la guía
  if (!nativa && 'speechSynthesis' in window) return (speechSynthesis.speaking || speechSynthesis.pending) && ahora < hablaHasta + 3;
  return ahora < hablaHasta;
}

/** Dice un texto. No repite el mismo texto antes de `repetirTras` segundos. Por defecto no corta lo que se está
 *  diciendo: la frase nueva va detrás. */
export function decir(texto, { repetirTras = 8, interrumpir = false } = {}) {
  const ahora = performance.now() / 1000;
  if (texto === ultimo.texto && ahora - ultimo.t < repetirTras) return;
  ultimo = { texto, t: ahora };
  if (callada) return;
  hablaHasta = (interrumpir ? ahora : Math.max(ahora, hablaHasta)) + 0.4 + texto.length * 0.07;
  if (nativa) { nativa.decir(texto, interrumpir); return; }
  if (!('speechSynthesis' in window)) return;
  if (interrumpir) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = voz?.lang || 'es-ES';
  if (voz) u.voice = voz;
  u.rate = 1.02;
  speechSynthesis.speak(u);
}

export function olvidarUltimo() { ultimo = { texto: '', t: 0 }; }

/** Pitidos cortos: 'cuenta' (cada número), 'inicio' (hajime), 'ok' (paso conseguido), 'fin' (yame). */
export function pitido(tipo) {
  if (callada || !audio) return;
  const notas = { cuenta: [[660, 0.12]], inicio: [[880, 0.45]], ok: [[660, 0.1], [990, 0.16]], fin: [[880, 0.15], [660, 0.15], [440, 0.3]] }[tipo] || [[660, 0.1]];
  let t = audio.currentTime;
  for (const [f, d] of notas) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + d + 0.02);
    t += d + 0.04;
  }
}
