// Vista de cámara, paso 3: elegir la cámara y dejar el teléfono recto (nivel, horizonte y luz).
import * as cam from '../camara.js';
import { medirLuz } from '../guia.js';
import * as alm from '../almacen.js';
import { $, marcaLista } from '../util.js';
import { V, cabeceraPaso, chip, irPaso, pasoAnterior, ponerEspejo } from './camara_vista.js';

// ---------------------------------------------------------------- paso 3: cámara y nivel
export function entrarCamara() {
  const actualId = cam.idCamaraActual();
  const botones = V.camaras.map((c) => `<button class="boton-cam" data-camara="${c.id}" aria-pressed="${c.id === actualId}">${c.nombre}</button>`).join('');
  $('cam-riel').innerHTML = `${cabeceraPaso('Paso 3 de 4')}<span class="nombre">Cámara</span>${V.camaras.length > 1 ? botones : ''}
    <div class="relleno"></div>
    <button class="siguiente" id="cam-siguiente">Siguiente</button>`;
  $('cam-checks').hidden = false;  // el nivel y la luz van sobre la imagen (frameCamara)
  $('cam-riel').querySelectorAll('[data-camara]').forEach((b) => {
    b.onclick = async () => {
      V.video.srcObject = await cam.abrirCamara(b.dataset.camara);
      alm.guardarAjustes({ ...alm.leerAjustes(), camaraId: b.dataset.camara, marca: null });
      ponerEspejo();
      entrarCamara();
      $('cam-atras').onclick = pasoAnterior;
    };
  });
  $('cam-siguiente').onclick = () => irPaso('marca');
  const elegida = V.camaras.find((c) => c.id === actualId);
  chip('cam-chip-izq', elegida ? elegida.nombre : V.espejo ? 'Delantera' : 'Cámara trasera');
}
export function frameCamara(t) {
  dibujarHorizonte();
  if (t - V.uiT < 0.4) return;
  V.uiT = t;
  if (t - V.luzT > 1) { V.luz = medirLuz(V.video, V.luzLienzo, V.enc); V.luzT = t; }
  const n = cam.nivel, l = [];
  if (n.disponible === false || n.disponible === null) l.push(marcaLista('nd', 'Nivel: no disponible'));
  else {
    l.push(marcaLista(n.horizontal ? 'si' : 'no', n.horizontal ? 'Horizontal' : 'Ponlo en horizontal'));
    l.push(marcaLista(n.inclinacion <= 15 ? 'si' : 'no', n.inclinacion <= 15 ? 'Sin inclinar' : `Inclinado ${n.inclinacion}°`));
    l.push(marcaLista(n.quieto ? 'si' : 'no', n.quieto ? 'Quieto' : 'Se mueve'));
  }
  if (V.luz) l.push(marcaLista(V.luz.oscura || V.luz.contraluz ? 'no' : 'si', V.luz.oscura ? 'Poca luz' : V.luz.contraluz ? 'Contraluz' : 'Buena luz'));
  $('cam-checks').innerHTML = l.join('');
}
/** Paso 3: la línea del horizonte sobre la imagen. Se tuerce y sube o baja con el teléfono, como el horizonte real
 *  en la imagen; en ámbar hasta que el teléfono queda recto (3°) y sin inclinar (15°), entonces verde. */
function dibujarHorizonte() {
  const n = cam.nivel, h = $('cam-horizonte');
  h.hidden = !n.disponible;
  if (h.hidden) return;
  const torcido = Math.round(Math.abs(n.giro));
  h.classList.toggle('ok', torcido <= 3 && n.inclinacion <= 15);
  // con la cámara de atrás, si la pantalla mira hacia arriba la cámara mira hacia abajo: el horizonte sube
  const dy = Math.max(-1, Math.min(1, n.cabeceo / 30)) * $('cam-escenario').clientHeight * 0.35 * (V.espejo ? 1 : -1);
  $('cam-horizonte-linea').style.transform = `translateY(${dy.toFixed(1)}px) rotate(${(-n.giro).toFixed(1)}deg)`;
  $('cam-horizonte-grados').style.transform = `translateY(${dy.toFixed(1)}px)`;
  $('cam-horizonte-grados').textContent = torcido > 3 ? `${torcido}°` : '';
}
