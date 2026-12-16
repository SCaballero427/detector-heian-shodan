// Vista de cámara, paso 4: la marca de inicio en el suelo.
import { ContadorPasos, instruccionEntero } from '../guia.js';
import { decir, pitido } from '../voz.js';
import * as alm from '../almacen.js';
import { $, ICONO, marcaLista } from '../util.js';
import { V, aviso, cabeceraPaso, hablarEstable, irPaso } from './camara_vista.js';

// ---------------------------------------------------------------- paso 4: la marca de inicio
// Primero se aleja del teléfono hasta que se ve entera: es lo más cerca que estará durante la kata. Después da 3 pasos
// largos hacia atrás, como los de la kata, y ahí queda su marca de inicio. Al verse entera no puede ocupar más del
// ALTO_MAX_CERCA de la imagen, para que siga cabiendo si en la kata se acerca un poco más de lo previsto. Ese margen no
// se le dice a la persona. Si empieza muy lejos (menos de ALTO_MIN_CERCA), se le pide que se acerque. El margen entre
// los dos es amplio a propósito: un paso corto no debe pasar de «Aléjate» a «Acércate».
const ALTO_MAX_CERCA = 0.85;
const ALTO_MIN_CERCA = 0.38;
// Los 3 pasos se cuentan con los tobillos (ContadorPasos). Valen si además se ve algo más pequeño que de cerca
// (ATRAS_CON_PASOS). Si no se reconocen los pasos (cámara de lado, pies tapados…), vale igual cuando ya se ve mucho
// más pequeño (ATRAS_SIN_PASOS), que es lo que dan 3 pasos largos desde cerca.
const ATRAS_CON_PASOS = 0.85;
const ATRAS_SIN_PASOS = 0.55;
export function entrarMarca() {
  V.sub.fase = 'entero';
  $('cam-riel').innerHTML = `${cabeceraPaso('Paso 4 de 4')}<span class="nombre">Tu marca de inicio</span>
    <div class="lista" id="lista-marca"></div>
    <div class="voz">${ICONO.voz}<span>Te lo digo en voz alta. Cuando estés bien, marca el punto en el suelo.</span></div>
    <div class="relleno"></div><button class="saltar" id="cam-saltar">Saltar este paso</button>`;
  $('cam-saltar').onclick = () => irPaso('kata');
  aviso('primario', 'Aléjate hasta que te vea entero', { sub: 'Mirando al teléfono', icono: 'atras' });
  decir('Aléjate hasta que te vea entero.', { repetirTras: 0 });
}
/** La instrucción solo cambia si la nueva se mantiene un momento: un paso corto o un salto del esqueleto no la hace
 *  saltar de «Aléjate» a «Acércate» y vuelta. La lista de comprobaciones sí va al día. */
function instruccionEstable(ins, t, espera = 0.7) {
  const s = V.sub;
  if (!s.mostrada || ins.texto === s.mostrada.texto) { s.mostrada = ins; s.nueva = null; return ins; }
  if (s.nueva !== ins.texto) { s.nueva = ins.texto; s.nuevaT = t; }
  if (t - s.nuevaT >= espera) { s.mostrada = ins; s.nueva = null; return ins; }
  return { ...s.mostrada, checks: ins.checks };
}
function listaMarca(checks) {
  const lista = $('lista-marca');
  if (!lista) return;
  const f = V.sub.fase, cerca = f === 'entero';
  const estado = (ok) => (!cerca ? 'si' : !V.enc.hay ? 'nd' : ok ? 'si' : 'no');
  lista.innerHTML = marcaLista(estado(checks?.entero), 'Te veo entero') + marcaLista(estado(checks?.distancia), 'Distancia')
    + marcaLista(estado(checks?.centrado), 'Centrado')
    + marcaLista(f === 'hecho' ? 'si' : f === 'atras' ? 'actual' : 'nd', '3 pasos largos hacia atrás');
}
export function frameMarca(t) {
  const s = V.sub, e = V.enc;
  if (s.fase === 'hecho') return;
  if (s.fase === 'entero') {
    const ins = instruccionEstable(instruccionEntero({ ...e, alto: V.hist.altoMediano() ?? e.alto }, ALTO_MIN_CERCA, ALTO_MAX_CERCA), t);
    if (t - V.uiT > 0.25) {
      V.uiT = t;
      listaMarca(ins.checks);
      if (ins.ok) aviso('verde', 'Quieto ahí…', { sub: '¡Bien!', icono: 'ok' });
      else if (e.hay || t - (s.inicioT ??= t) > 2) aviso('ambar', ins.texto, { icono: ins.flecha || 'persona' });
    }
    hablarEstable(ins.voz, t);
    if (ins.ok && V.hist.quieto(1.0)) {
      s.fase = 'atras';
      s.cerca = V.hist.altoMediano() ?? e.alto;
      s.pasos = new ContadorPasos();
      pitido('ok');
      listaMarca();
      aviso('verde', 'Da 3 pasos largos hacia atrás', { sub: 'Como los de la kata', icono: 'atras' });
      decir('Ahora da tres pasos largos hacia atrás y quédate quieto.', { repetirTras: 0 });
    }
    return;
  }
  // s.fase === 'atras'
  if (t - V.uiT > 0.25) {
    V.uiT = t;
    if (e.hay) aviso('primario', 'Da 3 pasos largos hacia atrás', { sub: 'Como los de la kata', icono: 'atras' });
    else aviso('ambar', 'No te veo', { icono: 'persona' });
  }
  if (!e.hay) return;
  const alto = V.hist.altoMediano() ?? e.alto;
  const pasos = s.pasos.agregar(V.ultimo?.img, e.alto, t);
  if (alto <= s.cerca * 0.93 || pasos > 0) s.seMovio = true;
  const lejos = (pasos >= 3 && alto <= s.cerca * ATRAS_CON_PASOS) || alto <= s.cerca * ATRAS_SIN_PASOS;
  if (e.entero && lejos && V.hist.quieto(1.5)) {
    s.fase = 'hecho';
    alm.guardarAjustes({ ...alm.leerAjustes(), marca: { cx: e.cx, alto } });
    listaMarca();
    pitido('ok');
    aviso('verde', '¡Perfecto! Esta es tu marca', { sub: 'Márcala en el suelo', icono: 'ok' });
    decir('Esa es tu marca de inicio.', { repetirTras: 0 });
    s.temporizador = setTimeout(() => irPaso('kata'), 3500);
  } else if (s.seMovio && V.hist.quieto(2.0)) {
    hablarEstable('Aléjate un poco.', t, { espera: 1.5 });  // se paró antes de tiempo
  }
}
