// Medidas sencillas para guiar a la persona: ¿se la ve entera?, ¿está centrada?, ¿está quieta?, ¿de pie?
// Coordenadas de imagen de 0 a 1. Con la persona mirando al teléfono, su derecha está a la izquierda de la imagen.

const V = (img, k) => [img[k * 3], img[k * 3 + 1], img[k * 3 + 2]];

/** Cómo sale la persona en la imagen. */
export function encuadre(img) {
  if (!img) return { hay: false };
  const nariz = V(img, 0), hi = V(img, 11), hd = V(img, 12), ci = V(img, 23), cd = V(img, 24);
  const hombrosY = (hi[1] + hd[1]) / 2;
  const cabezaY = nariz[1] - 0.75 * Math.max(0.01, hombrosY - nariz[1]);  // la coronilla, aproximada
  const pies = [27, 28, 29, 30, 31, 32].map((k) => V(img, k));
  const piesY = Math.max(...pies.map((p) => p[1]));
  let minX = 1, maxX = 0;
  for (let k = 11; k < 33; k++) { minX = Math.min(minX, img[k * 3]); maxX = Math.max(maxX, img[k * 3]); }
  const visiblesPies = Math.min(V(img, 27)[2], V(img, 28)[2]);
  const piesVisibles = piesY < 0.975 && visiblesPies > 0.2;  // tolerante: con poca luz los tobillos salen «poco seguros»
  const cabezaVisible = cabezaY > 0.015;
  const dentroX = minX > 0.015 && maxX < 0.985;
  return {
    hay: true, cx: (ci[0] + cd[0]) / 2, cy: (ci[1] + cd[1]) / 2, alto: piesY - cabezaY, cabezaY, piesY, minX, maxX,
    piesVisibles, cabezaVisible, dentroX, entero: piesVisibles && cabezaVisible && dentroX,
  };
}

/** Paso 4, primera parte: que se aleje hasta verse entera y centrada, ocupando entre `altoMin` y `altoMax` del alto
 *  de la imagen (si empieza muy lejos, que se acerque). */
export function instruccionEntero(e, altoMin, altoMax) {
  const checks = { entero: false, distancia: false, centrado: false };
  if (!e.hay) return { ok: false, checks, texto: 'No te veo', voz: 'No te veo.', flecha: null };
  checks.entero = e.entero;
  checks.distancia = e.alto >= altoMin && e.alto <= altoMax;
  checks.centrado = Math.abs(e.cx - 0.5) <= 0.06;
  const aleja = { ok: false, checks, texto: 'Aléjate del teléfono', voz: 'Aléjate un poco.', flecha: 'atras' };
  if (!e.piesVisibles || !e.cabezaVisible) return aleja;
  if (e.alto > altoMax) return aleja;
  if (e.alto < altoMin) return { ok: false, checks, texto: 'Acércate al teléfono', voz: 'Acércate un poco.', flecha: 'adelante' };
  if (e.cx > 0.56) {
    const medio = e.cx < 0.62;
    return { ok: false, checks, texto: `${medio ? 'Medio paso' : 'Da un paso'} a tu derecha`, voz: 'Un poco a tu derecha.', flecha: 'izq' };
  }
  if (e.cx < 0.44) {
    const medio = e.cx > 0.38;
    return { ok: false, checks, texto: `${medio ? 'Medio paso' : 'Da un paso'} a tu izquierda`, voz: 'Un poco a tu izquierda.', flecha: 'der' };
  }
  if (!e.dentroX) return aleja;
  return { ok: true, checks, texto: 'Quieto ahí…', voz: null, flecha: null };
}

/** Ángulo (grados) en el vértice v entre a y b, con los puntos 3D del esqueleto. */
function angulo(m, a, v, b) {
  const u = [0, 1, 2].map((i) => m[a * 3 + i] - m[v * 3 + i]);
  const w = [0, 1, 2].map((i) => m[b * 3 + i] - m[v * 3 + i]);
  const c = (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w) + 1e-9);
  return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
}

/** De pie y recto, con las manos abajo: así se está en yoi y al terminar (yame). */
export function dePie(mundo, img) {
  if (!mundo) return false;
  const rodillas = Math.min(angulo(mundo, 23, 25, 27), angulo(mundo, 24, 26, 28));
  const caderas = Math.min(angulo(mundo, 11, 23, 25), angulo(mundo, 12, 24, 26));
  const hombrosY = (img[11 * 3 + 1] + img[12 * 3 + 1]) / 2, caderasY = (img[23 * 3 + 1] + img[24 * 3 + 1]) / 2;
  const manosAbajo = Math.min(img[15 * 3 + 1], img[16 * 3 + 1]) > hombrosY + 0.5 * (caderasY - hombrosY);
  return rodillas > 155 && caderas > 155 && manosAbajo;
}

/** Recuerda las últimas posiciones de la cadera para saber si la persona está quieta y cuánto se ha movido. */
export class Historial {
  constructor(segundos = 4) { this.segundos = segundos; this.datos = []; this.recorrido = 0; }
  agregar(t, e) {
    if (!e.hay) { this.datos.push({ t, hay: false }); }
    else {
      const ult = [...this.datos].reverse().find((d) => d.hay);
      if (ult && t - ult.t < 0.5) this.recorrido += Math.hypot(e.cx - ult.cx, e.cy - ult.cy) / Math.max(e.alto, 0.05);
      this.datos.push({ t, hay: true, cx: e.cx, cy: e.cy, alto: e.alto });
    }
    while (this.datos.length && t - this.datos[0].t > this.segundos) this.datos.shift();
  }
  /** ¿Quieto durante los últimos `seg` segundos? (la cadera se mueve menos de `tol` alturas de cuerpo) */
  quieto(seg, tol = 0.06) {
    if (!this.datos.length) return false;
    const fin = this.datos[this.datos.length - 1].t;
    if (fin - this.datos[0].t < seg - 0.05) return false;
    const tramo = this.datos.filter((d) => fin - d.t <= seg);
    if (tramo.some((d) => !d.hay) || tramo.length < 3) return false;
    const alto = tramo.reduce((s, d) => s + d.alto, 0) / tramo.length;
    const xs = tramo.map((d) => d.cx), ys = tramo.map((d) => d.cy);
    return (Math.max(...xs) - Math.min(...xs)) / alto < tol && (Math.max(...ys) - Math.min(...ys)) / alto < tol;
  }
  /** Alto de la persona en la imagen en los últimos `seg` segundos (mediana: quita los saltos del esqueleto). */
  altoMediano(seg = 0.6) {
    if (!this.datos.length) return null;
    const fin = this.datos[this.datos.length - 1].t;
    const altos = this.datos.filter((d) => d.hay && fin - d.t <= seg).map((d) => d.alto).sort((a, b) => a - b);
    return altos.length ? altos[altos.length >> 1] : null;
  }
  /** Segundos seguidos sin ver a la persona (hasta ahora). */
  sinPersona() {
    let n = 0;
    for (let i = this.datos.length - 1; i >= 0 && !this.datos[i].hay; i--) n = this.datos[this.datos.length - 1].t - this.datos[i].t;
    return this.datos.length && !this.datos[this.datos.length - 1].hay ? Math.max(n, 0.01) : 0;
  }
  limpiar() { this.datos = []; this.recorrido = 0; }
}

/** Cuenta los pasos de la persona hacia el teléfono o alejándose de él. Con la cámara a la altura de la cintura, el pie
 *  que está más lejos sale más arriba en la imagen: cada vez que un tobillo pasa a estar claramente más arriba que el
 *  otro (o se vuelve a abrir tras juntar los pies) es un paso. La postura de partida no cuenta. */
export class ContadorPasos {
  constructor() { this.pasos = 0; this.lado = null; this.candidato = null; this.desde = 0; }
  /** `t` en segundos. Un lado nuevo solo cuenta si se mantiene 0,25 s (así un salto del esqueleto no es un paso). */
  agregar(img, alto, t) {
    if (!img || !(alto > 0)) return this.pasos;
    const iz = V(img, 27), de = V(img, 28);
    if (Math.min(iz[2], de[2]) < 0.2) return this.pasos;            // tobillos poco seguros: no se cuenta nada
    const d = (iz[1] - de[1]) / alto;                               // en altos de cuerpo: > 0, el derecho más arriba
    const lado = d > 0.035 ? 1 : d < -0.035 ? -1 : Math.abs(d) < 0.015 ? 0 : null;  // null: zona dudosa
    if (lado === null) return this.pasos;
    if (this.lado === null) { this.lado = lado; return this.pasos; }  // la postura de partida
    if (lado === this.lado) { this.candidato = null; return this.pasos; }
    if (lado !== this.candidato) { this.candidato = lado; this.desde = t; }
    if (t - this.desde >= 0.25) {
      if (lado !== 0) this.pasos++;
      this.lado = lado;
      this.candidato = null;
    }
    return this.pasos;
  }
}

/** Luz: brillo medio de la imagen y si hay contraluz (la persona mucho más oscura que el fondo). */
export function medirLuz(video, lienzo, e) {
  const w = 48, h = 27;
  lienzo.width = w; lienzo.height = h;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let total = 0, dentro = 0, nDentro = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      total += l;
      if (e?.hay && x / w > e.minX && x / w < e.maxX && y / h > e.cabezaY && y / h < e.piesY) { dentro += l; nDentro++; }
    }
  }
  const media = total / (w * h);
  const fuera = (total - dentro) / Math.max(1, w * h - nDentro);
  return { media, oscura: media < 45, contraluz: nDentro > 8 && dentro / nDentro < 0.55 * fuera };
}
