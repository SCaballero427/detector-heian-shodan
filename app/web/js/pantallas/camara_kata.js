// Vista de cámara, la kata: esperar el yoi, la cuenta atrás y la grabación.
import * as cam from '../camara.js';
import { dePie } from '../guia.js';
import { decir, estaHablando, pitido } from '../voz.js';
import * as alm from '../almacen.js';
import { $, ICONO, esperar, mmss } from '../util.js';
import { ir } from '../navegacion.js';
import { FLECHA_ATRAS, G, V, aviso, chip, hablarEstable, ponerGrabacion } from './camara_vista.js';
import { procesarGrabacion } from './fin.js';

// ---------------------------------------------------------------- la kata: yoi, cuenta atrás, grabación
const PIE_DETENER = 'Al terminar, acércate y pulsa ■ Detener';
export function entrarKata() {
  $('cam-riel').innerHTML = `<button class="atras-riel" id="cam-atras" aria-label="Paso anterior">${FLECHA_ATRAS}</button><div class="relleno"></div>
    <button class="cerrar" id="cam-cerrar" aria-label="Salir"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button><div class="relleno"></div>`;
  $('cam-cerrar').onclick = () => ir('p-inicio');
  V.sub.estado = 'esperando';
  cam.reiniciarSimulacion(() => terminarKata());
  aviso('primario', 'Ponte en la posición inicial', { pie: PIE_DETENER, icono: 'persona' });
  decir('Ponte en la posición inicial.', { repetirTras: 0 });
}
function enMarca(e) {
  const m = alm.leerAjustes().marca;
  if (!m) return { ok: true };
  const alto = V.hist.altoMediano() ?? e.alto;  // margen amplio: no hace falta pisar la marca exacta
  if (alto < m.alto * 0.62) return { ok: false, texto: 'Acércate a tu marca', voz: 'Acércate un poco.' };
  if (alto > m.alto * 1.5) return { ok: false, texto: 'Aléjate hasta tu marca', voz: 'Aléjate un poco.' };
  if (e.cx - m.cx > 0.1) return { ok: false, texto: 'Tu marca está a tu derecha', voz: 'Un poco a tu derecha.' };
  if (m.cx - e.cx > 0.1) return { ok: false, texto: 'Tu marca está a tu izquierda', voz: 'Un poco a tu izquierda.' };
  return { ok: true };
}
export function frameKata(t) {
  const e = V.enc, r = V.ultimo, s = V.sub;
  if (s.estado === 'esperando') {
    const marca = e.hay ? enMarca(e) : { ok: false };
    const yoi = e.hay && e.entero && marca.ok && dePie(r.mundo, r.img);
    if (t - V.uiT > 0.3) {
      V.uiT = t;
      if (!e.hay) aviso('primario', 'Ponte en la posición inicial', { pie: PIE_DETENER, icono: 'persona' });
      else if (!marca.ok) { aviso('ambar', marca.texto, { pie: PIE_DETENER, icono: 'persona' }); hablarEstable(marca.voz, t, { espera: 1.5 }); }
      else if (!yoi) aviso('primario', 'Ponte en la posición inicial', { pie: PIE_DETENER, icono: 'persona' });
    }
    if (yoi && V.hist.quieto(1.0) && !estaHablando()) empezarCuenta();
  } else if (s.estado === 'cuenta') {
    // Moverse no cancela: la grabación ya empezó, así que si arranca antes del «Hajime» no se pierde nada.
    // Solo se cancela si deja de verse a la persona.
    if (V.hist.sinPersona() > 1) cancelarCuenta();
  } else if (s.estado === 'grabando') {
    const transcurrido = t - s.hajime;
    if (t - V.uiT > 0.25) {
      V.uiT = t;
      chip('cam-chip-izq', `<span class="punto"></span>${mmss(transcurrido)}`);
      $('cam-chip-izq').classList.add('grande');
      chip('cam-chip-der', e.hay ? `<span style="color:#3DD6A3;display:flex;width:18px">${ICONO.ojo}</span>Te veo bien` : `<span style="color:#FF8A80;display:flex;width:18px">${ICONO.alerta}</span>No te veo`);
      $('cam-tiempo-izq').textContent = mmss((performance.now() - G.inicio) / 1000);
    }
    // No se para sola: la persona viene y pulsa Detener. Sí se apunta dónde acabó la kata (de pie y quieta tras
    // moverse), para que el análisis no cuente el camino hasta el teléfono.
    if (G && !G.finKata && transcurrido >= 15 && V.hist.recorrido >= 4 && e.hay && dePie(r.mundo, r.img) && V.hist.quieto(2.0)) {
      G.finKata = (performance.now() - G.inicio) / 1000 + 0.5;
    }
  }
}
async function empezarCuenta() {
  const s = V.sub;
  s.estado = 'arrancando';
  ponerGrabacion({ grabadora: cam.crearGrabadora(V.video.srcObject), muestras: [], grabando: false });
  G.inicio = await G.grabadora.iniciar();
  G.grabando = true;
  $('cam-rec').hidden = false;
  s.estado = 'cuenta';
  aviso('primario', 'Yoi', { sub: 'Heian Shodan' });
  let n = 3;
  const mostrar = () => {
    $('cam-cuenta').hidden = false;
    $('cam-cuenta-num').textContent = n;
    $('cam-cuenta-pie').hidden = false;
    $('cam-cuenta-pie').textContent = 'Al oír «¡Empieza!», comienza la kata';
    decir(['Uno.', 'Dos.', 'Tres.'][n - 1], { repetirTras: 0 });
  };
  await esperar(900);
  if (s.estado !== 'cuenta') return;
  mostrar();
  s.intervalo = setInterval(() => {
    if (s.estado !== 'cuenta') { clearInterval(s.intervalo); return; }
    n -= 1;
    if (n > 0) { mostrar(); return; }
    clearInterval(s.intervalo);
    s.estado = 'grabando';
    s.hajime = performance.now() / 1000;
    V.hist.recorrido = 0;
    $('cam-cuenta').hidden = true;
    $('cam-cuenta-pie').hidden = true;
    aviso(null);
    decir('¡Empieza!', { repetirTras: 0 });
    cam.velocidadSimulacion(1);
    $('cam-riel').innerHTML = '<button class="parar" id="cam-parar" aria-label="Detener la grabación"><i></i></button><span class="mini">Detener</span>';
    $('cam-parar').onclick = () => terminarKata();
  }, 1000);
}
async function cancelarCuenta() {
  const s = V.sub;
  if (s.estado !== 'cuenta') return;
  s.estado = 'esperando';
  clearInterval(s.intervalo);
  $('cam-cuenta').hidden = true;
  $('cam-cuenta-pie').hidden = true;
  $('cam-rec').hidden = true;
  G.grabando = false;
  await G.grabadora.detener();
  ponerGrabacion(null);
  aviso('ambar', 'Vuelve a tu marca y ponte en yoi', { sub: 'Te perdí de vista', icono: 'alerta' });
  decir('No te veo.', { repetirTras: 0 });
  V.uiT = performance.now() / 1000 + 2;
}
async function terminarKata() {
  if (!G?.grabando) return;
  V.sub.estado = 'terminado';
  G.grabando = false;
  const g = G;
  pitido('fin');
  decir('Grabación terminada.', { repetirTras: 0 });
  const blob = await g.grabadora.detener();
  const ancho = V.video.videoWidth, alto = V.video.videoHeight;
  ir('p-fin');
  procesarGrabacion(g, blob, ancho, alto);
}
