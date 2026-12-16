// Datos de Heian Shodan para mostrar al usuario. La lista de movimientos y posiciones viene del modelo
// (detector.json, que la copia de comun.py); aquí solo están los textos en castellano.

const TECNICA = {
  'gedan-barai': 'Bloqueo bajo',
  'oi-zuki': 'Puñetazo avanzando',
  'tettsui-uchi': 'Golpe de martillo',
  'age-uke': 'Bloqueo alto',
  'shuto-uke': 'Bloqueo con el canto de la mano',
};

/** 'hidari gedan-barai' -> 'izquierda'; 'yoi' -> null. Es el lado de la mano que trabaja y de la pierna de delante. */
export function frontal(posicion) {
  if (!posicion || posicion === 'yoi') return null;
  return posicion.startsWith('hidari') ? 'izquierda' : 'derecha';
}

/** Nombre y descripción de un movimiento, a partir de su nombre en el modelo, p. ej.
 *  'migi jodan age-uke (zenkutsu) · kiai' -> {nombre: 'Migi age-uke', descripcion: 'Bloqueo alto con la derecha · zenkutsu-dachi · kiai'} */
export function describirMovimiento(nombreModelo, posicion) {
  const tecnica = Object.keys(TECNICA).find((t) => posicion.includes(t));
  const lado = frontal(posicion);
  const postura = nombreModelo.includes('kokutsu') ? 'kokutsu-dachi' : 'zenkutsu-dachi';
  const kiai = nombreModelo.includes('kiai') ? ' · kiai' : '';
  return {
    nombre: posicion.charAt(0).toUpperCase() + posicion.slice(1),
    descripcion: `${TECNICA[tecnica]} con la ${lado} · ${postura}${kiai}`,
  };
}

// En el orden de comun.ANGULOS: codos, hombros, caderas, rodillas (izquierda, derecha)
export const ARTICULACION = [
  { tipo: 'codo', nombre: 'Codo', genero: 'm', lado: 'izquierdo', ladoCorto: 'izquierda', ladoBrazo: 'izquierdo', corto: 'codo izq.' },
  { tipo: 'codo', nombre: 'Codo', genero: 'm', lado: 'derecho', ladoCorto: 'derecha', ladoBrazo: 'derecho', corto: 'codo der.' },
  { tipo: 'hombro', nombre: 'Hombro', genero: 'm', lado: 'izquierdo', ladoCorto: 'izquierda', ladoBrazo: 'izquierdo', corto: 'brazo izq.' },
  { tipo: 'hombro', nombre: 'Hombro', genero: 'm', lado: 'derecho', ladoCorto: 'derecha', ladoBrazo: 'derecho', corto: 'brazo der.' },
  { tipo: 'cadera', nombre: 'Cadera', genero: 'f', lado: 'izquierda', ladoCorto: 'izquierda', corto: 'cadera izq.' },
  { tipo: 'cadera', nombre: 'Cadera', genero: 'f', lado: 'derecha', ladoCorto: 'derecha', corto: 'cadera der.' },
  { tipo: 'rodilla', nombre: 'Rodilla', genero: 'f', lado: 'izquierda', ladoCorto: 'izquierda', corto: 'rodilla izq.' },
  { tipo: 'rodilla', nombre: 'Rodilla', genero: 'f', lado: 'derecha', ladoCorto: 'derecha', corto: 'rodilla der.' },
];

/** Grupos de articulaciones que están bien en un movimiento: 'Codos, hombros y caderas'. */
export function gruposBien(problemas) {
  const malos = new Set(problemas.map((p) => ARTICULACION[p.articulacion].tipo));
  const g = [['codo', 'codos'], ['hombro', 'hombros'], ['cadera', 'caderas'], ['rodilla', 'rodillas']]
    .filter(([t]) => !malos.has(t)).map(([, n]) => n);
  if (!g.length) return '';
  const texto = g.length === 1 ? g[0] : `${g.slice(0, -1).join(', ')} y ${g[g.length - 1]}`;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Huesos que se dibujan (comun.HUESOS) y articulaciones con círculo (vértices de comun.ANGULOS)
export const HUESOS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27],
  [24, 26], [26, 28], [27, 31], [28, 32]];
export const VERTICES = [13, 14, 11, 12, 23, 24, 25, 26];
