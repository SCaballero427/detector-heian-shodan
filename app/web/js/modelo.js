// Evaluación de la kata en el teléfono. Hace exactamente lo mismo que comun.leer_esqueleto + 4_probar_video.py
// (sin kime), con el modelo que exporta 5_exportar_modelo_app.py. Si cambias algo aquí, comprueba con prueba.html
// que sigue dando lo mismo que Python.
import { frontal, ARTICULACION } from './kata.js';

export const NINGUNA = 'ninguna';
const PUNTOS = 33, VALORES = PUNTOS * 3;
const PUNTOS_ESTADO = { bien: 100, una: 60, varias: 30, no: 0 };

// ------------------------------------------------------------------------------------------- carga
function decodificar(b64, Tipo) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Tipo(bytes.buffer);
}

function arboles(a) {
  return {
    K: a.clases_por_iteracion, iteraciones: a.iteraciones, base: Float64Array.from(a.base),
    inicio: decodificar(a.inicio, Int32Array), variable: decodificar(a.variable, Int16Array),
    umbral: decodificar(a.umbral, Float64Array), valor: decodificar(a.valor, Float64Array),
    izquierda: decodificar(a.izquierda, Int32Array), derecha: decodificar(a.derecha, Int32Array),
    hueco: decodificar(a.hueco_izquierda, Uint8Array), hoja: decodificar(a.hoja, Uint8Array),
  };
}

export async function cargarModelo(url = 'modelo/detector.json') {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo cargar el modelo (${r.status})`);
  const d = await r.json();
  const M = { ...d, portero: arboles(d.portero), experto: arboles(d.experto) };
  M.contexto = Math.round(d.contexto_s * d.fps);
  M.variables = 53 * (M.contexto > 0 ? 3 : 1);
  return M;
}

// ------------------------------------------------------------------------------------------- árboles
function sumarArboles(A, x, salida) {
  salida.set(A.base);
  let t = 0;
  for (let it = 0; it < A.iteraciones; it++) {
    for (let k = 0; k < A.K; k++, t++) {
      const raiz = A.inicio[t];
      let n = raiz;
      while (!A.hoja[n]) {
        const v = x[A.variable[n]];
        const izquierda = v !== v ? A.hueco[n] === 1 : v <= A.umbral[n];
        n = raiz + (izquierda ? A.izquierda[n] : A.derecha[n]);
      }
      salida[k] += A.valor[n];
    }
  }
}

/** Probabilidades (T × 11): las 10 posiciones (prob. de posición × prob. de cada una) y «ninguna» al final. */
export function probabilidades(M, X, T) {
  const C = M.clases.length, F = M.variables;
  const P = new Float64Array(T * (C + 1));
  const r1 = new Float64Array(1), rK = new Float64Array(C), e = new Float64Array(C);
  for (let i = 0; i < T; i++) {
    const x = X.subarray(i * F, (i + 1) * F);
    sumarArboles(M.portero, x, r1);
    const pPos = 1 / (1 + Math.exp(-r1[0]));
    sumarArboles(M.experto, x, rK);
    let max = -Infinity;
    for (let k = 0; k < C; k++) if (rK[k] > max) max = rK[k];
    let s = 0;
    for (let k = 0; k < C; k++) { e[k] = Math.exp(rK[k] - max); s += e[k]; }
    for (let k = 0; k < C; k++) P[i * (C + 1) + k] = (e[k] / s) * pPos;
    P[i * (C + 1) + C] = 1 - pPos;
  }
  return P;
}

// ------------------------------------------------------------------------------------------- filtros
/** Media móvil a lo largo del tiempo (como comun.suavizar): datos T × columnas. */
export function suavizar(datos, T, columnas, ventana) {
  if (ventana <= 1) return datos;
  const a = Math.floor(ventana / 2), k = 1 / ventana, out = new Float64Array(T * columnas);
  for (let i = 0; i < T; i++) {
    for (let c = 0; c < columnas; c++) {
      let s = 0;
      for (let d = -a; d < ventana - a; d++) {
        const j = Math.min(T - 1, Math.max(0, i + d));
        s += datos[j * columnas + c] * k;
      }
      out[i * columnas + c] = s;
    }
  }
  return out;
}

/** Mediana de 5 a lo largo del tiempo, con los bordes repetidos (scipy median_filter, mode="nearest"). */
function mediana(datos, T, columnas, cols, tam) {
  const a = Math.floor(tam / 2), out = Float64Array.from(datos), v = new Float64Array(tam);
  for (const c of cols) {
    for (let i = 0; i < T; i++) {
      for (let d = 0; d < tam; d++) v[d] = datos[Math.min(T - 1, Math.max(0, i - a + d)) * columnas + c];
      v.sort();
      out[i * columnas + c] = v[a];
    }
  }
  return out;
}

/** Esqueleto crudo (lo que da MediaPipe, a su ritmo) -> rejilla de 25 fps filtrada, como comun.leer_esqueleto.
 *  crudo: {t: segundos, mundo: N×99, img: N×99} con NaN donde no hay persona. */
export function prepararEsqueleto(M, crudo) {
  const t0 = crudo.t, N = t0.length;
  if (N === 0) return { t: new Float64Array(0), mundo: new Float64Array(0), img: new Float64Array(0), hay: new Uint8Array(0), T: 0 };
  const paso = 1 / M.fps;
  const T = Math.max(1, Math.ceil((t0[N - 1] + 1e-9 - t0[0]) / paso));
  const t = new Float64Array(T);
  for (let i = 0; i < T; i++) t[i] = t0[0] + i * paso;
  const ok = [];
  for (let i = 0; i < N; i++) if (Number.isFinite(crudo.mundo[i * VALORES + 33])) ok.push(i);  // punto 11 (hombro)

  const aRejilla = (x) => {
    const res = new Float64Array(T * VALORES).fill(NaN);
    if (ok.length < 2) return res;
    const xp = ok.map((i) => t0[i]);
    for (let c = 0; c < VALORES; c++) {
      let j = 0;
      for (let i = 0; i < T; i++) {
        const q = t[i];
        let v;
        if (q <= xp[0]) v = x[ok[0] * VALORES + c];
        else if (q >= xp[xp.length - 1]) v = x[ok[ok.length - 1] * VALORES + c];
        else {
          while (j < xp.length - 2 && xp[j + 1] <= q) j++;
          const y0 = x[ok[j] * VALORES + c], y1 = x[ok[j + 1] * VALORES + c];
          v = ((y1 - y0) / (xp[j + 1] - xp[j])) * (q - xp[j]) + y0;
        }
        res[i * VALORES + c] = v;
      }
    }
    return res;
  };

  // hay persona: el fotograma detectado más cercano está a 0,25 s o menos
  const hay = new Uint8Array(T);
  if (ok.length) {
    let k = 0;
    for (let i = 0; i < T; i++) {
      while (k < ok.length && t0[ok[k]] < t[i]) k++;
      const kk = Math.min(k, ok.length - 1);
      const d = Math.min(Math.abs(t[i] - t0[ok[kk]]), Math.abs(t[i] - t0[ok[Math.max(kk - 1, 0)]]));
      hay[i] = d <= 0.25 ? 1 : 0;
    }
  }

  let mundo = aRejilla(crudo.mundo), img = aRejilla(crudo.img);
  const todas = [...Array(VALORES).keys()], xy = todas.filter((c) => c % 3 !== 2);
  if (M.filtro_saltos > 1) {
    mundo = mediana(mundo, T, VALORES, todas, M.filtro_saltos);
    img = mediana(img, T, VALORES, xy, M.filtro_saltos);
  }
  const imgSuave = suavizar(img, T, VALORES, 3);
  for (let i = 0; i < T; i++) for (const c of xy) img[i * VALORES + c] = imgSuave[i * VALORES + c];
  return { t, mundo: suavizar(mundo, T, VALORES, 3), img, hay, T };
}

// ------------------------------------------------------------------------------------------- medidas
/** Ángulos (grados) de las 8 articulaciones en cada fotograma: T × 8. */
export function angulos(M, mundo, T) {
  const out = new Float64Array(T * 8);
  for (let f = 0; f < T; f++) {
    const b = f * VALORES;
    M.angulos.forEach(([a, v, c], k) => {
      const u = [0, 1, 2].map((i) => mundo[b + a * 3 + i] - mundo[b + v * 3 + i]);
      const w = [0, 1, 2].map((i) => mundo[b + c * 3 + i] - mundo[b + v * 3 + i]);
      const nu = Math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]) + 1e-9;
      const nw = Math.sqrt(w[0] * w[0] + w[1] * w[1] + w[2] * w[2]) + 1e-9;
      const p = (u[0] / nu) * (w[0] / nw) + (u[1] / nu) * (w[1] / nw) + (u[2] / nu) * (w[2] / nw);
      out[f * 8 + k] = Math.acos(Math.min(1, Math.max(-1, p))) * (180 / Math.PI);
    });
  }
  return out;
}

/** Las 53 medidas de comun.medidas en cada fotograma (T × 53). */
function medidas(M, m, T) {
  const out = new Float64Array(T * 53);
  const P = (b, k, i) => m[b + k * 3 + i];
  const unit = (v) => { const n = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) + 1e-9; return [v[0] / n, v[1] / n, v[2] / n]; };
  const rotar = (R, v) => R.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const ang = angulos(M, m, T);
  for (let f = 0; f < T; f++) {
    const b = f * VALORES, o = f * 53;
    const x = unit([0, 1, 2].map((i) => P(b, 24, i) - P(b, 23, i)));
    const arriba = [0, 1, 2].map((i) => (P(b, 11, i) + P(b, 12, i)) / 2 - (P(b, 23, i) + P(b, 24, i)) / 2);
    const proy = arriba[0] * x[0] + arriba[1] * x[1] + arriba[2] * x[2];
    const y = unit([0, 1, 2].map((i) => arriba[i] - proy * x[i]));
    const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    const R = [x, y, z];
    const cad = [0, 1, 2].map((i) => (P(b, 23, i) + P(b, 24, i)) / 2);
    const hom = [0, 1, 2].map((i) => (P(b, 11, i) + P(b, 12, i)) / 2);
    const dt = [0, 1, 2].map((i) => hom[i] - cad[i]);
    const torso = Math.sqrt(dt[0] * dt[0] + dt[1] * dt[1] + dt[2] * dt[2]) + 1e-6;
    let j = o;
    for (const [a, c] of M.segmentos) {
      for (const v of rotar(R, unit([0, 1, 2].map((i) => P(b, c, i) - P(b, a, i))))) out[j++] = v;
    }
    for (let k = 0; k < 8; k++) out[j++] = ang[f * 8 + k] / 180;
    for (const p of M.extremos) {
      for (const v of rotar(R, [0, 1, 2].map((i) => P(b, p, i) - cad[i]))) out[j++] = v / torso;
    }
  }
  return out;
}

/** Lo que ve el modelo (comun.ficha): las 53 medidas del instante, las de `contexto` fotogramas antes y después,
 *  redondeado a float32 como en Python. */
export function ficha(M, mundo, T) {
  const b = medidas(M, mundo, T), c = M.contexto, F = M.variables;
  const X = new Float64Array(T * F);
  const copiar = (dest, origen) => { for (let k = 0; k < 53; k++) X[dest + k] = Math.fround(b[origen * 53 + k]); };
  for (let f = 0; f < T; f++) {
    copiar(f * F, f);
    if (c > 0) {
      copiar(f * F + 53, Math.max(0, f - c));
      copiar(f * F + 106, Math.min(T - 1, f + c));
    }
  }
  return X;
}

// ------------------------------------------------------------------------------------------- posiciones
export function detectar(M, e) {
  const C = M.clases.length;
  const P = suavizar(probabilidades(M, ficha(M, e.mundo, e.T), e.T), e.T, C + 1, 5);
  const pred = new Array(e.T);
  for (let i = 0; i < e.T; i++) {
    if (!e.hay[i]) { pred[i] = null; continue; }
    if (1 - P[i * (C + 1) + C] < M.umbral_posicion) { pred[i] = NINGUNA; continue; }
    let mejor = 0;
    for (let k = 1; k < C; k++) if (P[i * (C + 1) + k] > P[i * (C + 1) + mejor]) mejor = k;
    pred[i] = M.clases[mejor];
  }
  return { pred, P };
}

function tramos(t, pred, minimo = 0.12) {
  const out = [];
  let j = 0;
  while (j < t.length) {
    let k = j;
    while (k + 1 < t.length && pred[k + 1] === pred[j]) k++;
    if (pred[j] !== null && pred[j] !== NINGUNA && t[k] - t[j] >= minimo - 1e-6) out.push([pred[j], t[j], t[k]]);
    j = k + 1;
  }
  return out;
}

/** Como 4_probar_video.momentos sin kime: recorre los tramos detectados en orden y los asigna a los 21 movimientos.
 *  Devuelve el fotograma del kime de cada movimiento y, aparte, el tramo [inicio, fin] en que se mantiene la posición. */
function momentos(M, t, pred, P) {
  const C = M.clases.length, res = {}, rango = {};
  let n = 1;
  for (const [pos, a, b] of tramos(t, pred)) {
    if (n > 21) break;
    for (const salto of [0, 1]) {
      if (n + salto <= 21 && pos === M.posicion_de[n + salto - 1]) {
        if (salto) res[n] = null;
        const c = M.clases.indexOf(pos);
        let mejor = -1, pm = -Infinity;
        for (let i = 0; i < t.length; i++) {
          if (t[i] >= a && t[i] <= b && P[i * (C + 1) + c] > pm) { pm = P[i * (C + 1) + c]; mejor = i; }
        }
        res[n + salto] = mejor;
        rango[n + salto] = [a, b];
        n += 1 + salto;
        break;
      }
    }
  }
  return { idx: res, rango };
}

// ------------------------------------------------------------------------------------------- evaluación
/** Evalúa una ejecución completa. Devuelve los 21 movimientos, la puntuación y el error principal. */
export function evaluar(M, crudo) {
  const e = prepararEsqueleto(M, crudo);
  const { pred, P } = detectar(M, e);
  const { idx, rango } = momentos(M, e.t, pred, P);
  const ang = suavizar(angulos(M, e.mundo, e.T), e.T, 8, 5);
  const movimientos = [];
  for (let n = 1; n <= 21; n++) {
    const pos = M.posicion_de[n - 1];
    const j = idx[n];
    if (j === undefined || j === null || j < 0) {
      movimientos.push({ numero: n, posicion: pos, momento: null, estado: 'no', problemas: [] });
      continue;
    }
    // Grados que cada articulación se sale de lo permitido (0 = bien), como exceso() en 4_probar_video.py:
    // el rango de los maestros si el modelo lo trae; si no, ±rojo_desde del promedio.
    const permitido = M.rangos_angulos && M.rangos_angulos[pos];
    const tipico = M.angulos_tipicos[pos];
    const difs = new Array(8).fill(0).map((_, k) => {
      const a = ang[j * 8 + k];
      if (permitido) return a < permitido[0][k] ? a - permitido[0][k] : a > permitido[1][k] ? a - permitido[1][k] : 0;
      if (!tipico) return 0;
      const d = a - tipico[k];
      return Math.abs(d) > M.rojo_desde ? d : 0;
    });
    const problemas = difs.map((d, k) => ({ articulacion: k, dif: d }))
      .filter((p) => p.dif !== 0)
      .sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif));
    movimientos.push({
      numero: n, posicion: pos, momento: e.t[j], problemas,
      estado: problemas.length === 0 ? 'bien' : problemas.length === 1 ? 'una' : 'varias',
      inicio: rango[n][0], fin: rango[n][1],
    });
  }
  aproximarMomentos(movimientos, e.t);
  const res = resumir(movimientos);
  return { ...res, movimientos, version_modelo: M.version, prediccion: { t: e.t, pred }, esqueleto: e };
}

/** Para los movimientos no reconocidos, un instante aproximado (entre sus vecinos) para poder verlos en el video. */
function aproximarMomentos(movs, t) {
  const conocidos = movs.filter((m) => m.momento !== null);
  for (const m of movs) {
    if (m.momento !== null) { m.aprox = false; continue; }
    const antes = [...conocidos].reverse().find((c) => c.numero < m.numero);
    const despues = conocidos.find((c) => c.numero > m.numero);
    const t0 = antes ? antes.momento : (t.length ? t[0] : 0), n0 = antes ? antes.numero : 0;
    const t1 = despues ? despues.momento : (t.length ? t[t.length - 1] : 0), n1 = despues ? despues.numero : 22;
    m.momento_aprox = t0 + ((t1 - t0) * (m.numero - n0)) / (n1 - n0);
    m.aprox = true;
    m.inicio = m.momento_aprox - 0.3;  // tramo aproximado, para que el profesor lo vea y lo corrija
    m.fin = m.momento_aprox + 0.3;
  }
}

// ------------------------------------------------------------------------------------------- textos
function lista(nums) {
  if (nums.length === 1) return `el movimiento ${nums[0]}`;
  return `los movimientos ${nums.slice(0, -1).join(', ')} y ${nums[nums.length - 1]}`;
}

/** Cómo se dice que una articulación está distinta. signo > 0: ángulo mayor que en los maestros. */
export function describir(k, dif, posicion = null) {
  const a = ARTICULACION[k];
  const mas = dif > 0;
  const g = a.genero === 'f' ? 'a' : 'o';
  let nombre = `${a.nombre} ${a.lado}`;
  if (posicion && (a.tipo === 'rodilla' || a.tipo === 'cadera')) {
    const delante = frontal(posicion);
    if (delante) nombre = `${a.nombre} de ${delante === a.ladoCorto ? 'delante' : 'atrás'} (${a.lado})`;
  }
  const grados = Math.round(Math.abs(dif));
  if (a.tipo === 'hombro') {
    return {
      nombre, error: `Brazo ${a.ladoBrazo} demasiado ${mas ? 'separado' : 'pegado'}`,
      titulo: `Brazo ${a.ladoBrazo} más ${mas ? 'separado del' : 'pegado al'} cuerpo`,
      detalle: `Brazo ${grados}° más ${mas ? 'separado del' : 'pegado al'} cuerpo que en los maestros: ${mas ? 'acércalo' : 'sepáralo'} un poco.`,
      corto: `brazo ${a.ladoBrazo} más ${mas ? 'separado' : 'pegado'}`,
      frase: (n) => `En ${n} tu brazo ${a.ladoBrazo} queda hasta GRADOS° más ${mas ? 'separado del' : 'pegado al'} cuerpo que en los maestros.`,
    };
  }
  const adj = a.tipo === 'cadera' ? (mas ? 'estirad' : 'flexionad') : (mas ? 'estirad' : 'doblad');
  const consejo = a.tipo === 'cadera' ? '' : `: ${mas ? 'dóbla' : 'estíra'}l${g} un poco más`;
  return {
    nombre, error: `${a.nombre} ${a.lado} demasiado ${adj}${g}`,
    titulo: `${a.nombre} ${a.lado} más ${adj}${g}`,
    detalle: `${grados}° más ${adj}${g} que en los maestros${consejo}.`,
    corto: `${a.corto} más ${adj}${g}`,
    frase: (n) => `En ${n} tu ${a.nombre.toLowerCase()} ${a.lado} queda hasta GRADOS° más ${adj}${g} que en los maestros.`,
  };
}

/** Puntuación (media de los 21: bien 100, una articulación 60, varias 30, no reconocido 0) y el error principal. */
export function resumir(movimientos) {
  const cuenta = { bien: 0, una: 0, varias: 0, no: 0 };
  for (const m of movimientos) cuenta[m.estado]++;
  const puntuacion = Math.round(movimientos.reduce((s, m) => s + PUNTOS_ESTADO[m.estado], 0) / movimientos.length);
  const etiqueta = puntuacion >= 85 ? 'Muy bien' : puntuacion >= 70 ? 'Bien' : puntuacion >= 50 ? 'Regular' : 'A mejorar';

  let principal;
  if (cuenta.no >= 8) {
    principal = {
      tipo: 'reconocimiento', titulo: 'No reconocimos bien tu kata', movimientos: movimientos.filter((m) => m.estado === 'no').map((m) => m.numero),
      texto: `No pudimos reconocer ${cuenta.no} de los 21 movimientos. Puede ser por el encuadre o la luz, o porque algún movimiento fue distinto. Mira la repetición.`,
    };
  } else {
    const grupos = new Map();
    for (const m of movimientos) {
      for (const p of m.problemas) {
        const clave = `${p.articulacion}|${p.dif > 0 ? '+' : '-'}`;
        const g = grupos.get(clave) || { articulacion: p.articulacion, dif: p.dif, nums: [], max: 0, suma: 0 };
        g.nums.push(m.numero);
        g.max = Math.max(g.max, Math.abs(p.dif));
        g.suma += Math.abs(p.dif);
        grupos.set(clave, g);
      }
    }
    const orden = [...grupos.values()].sort((a, b) => b.nums.length - a.nums.length || b.suma - a.suma);
    if (!orden.length) {
      principal = { tipo: 'ninguno', titulo: '¡Sin errores destacados!', movimientos: [],
        texto: 'Todas las posiciones que reconocimos se parecen a las de los maestros.' };
    } else {
      const g = orden[0], d = describir(g.articulacion, g.dif);
      principal = {
        tipo: 'articulacion', titulo: d.titulo, movimientos: g.nums,
        texto: d.frase(lista(g.nums)).replace('GRADOS', Math.round(g.max)),
      };
      if (orden[1]) {
        const d2 = describir(orden[1].articulacion, orden[1].dif);
        principal.segundo = `También: ${d2.corto} (${lista(orden[1].nums).replace('el movimiento', 'mov.').replace('los movimientos', 'mov.')}).`;
      }
    }
  }
  return { puntuacion, etiqueta, cuenta, principal };
}

// ------------------------------------------------------------------------------------------- en vivo
/** Para la guía en directo: posición detectada en el último instante de un trozo corto de esqueleto. */
export function posicionReciente(M, crudo, segundos = 0.6) {
  const e = prepararEsqueleto(M, crudo);
  if (e.T < 8) return null;
  const { pred } = detectar(M, e);
  const n = Math.min(e.T, Math.round(segundos * M.fps));
  const cuenta = {};
  for (let i = e.T - n; i < e.T; i++) cuenta[pred[i]] = (cuenta[pred[i]] || 0) + 1;
  const [pos, veces] = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0];
  return veces / n >= 0.7 ? pos : null;
}
