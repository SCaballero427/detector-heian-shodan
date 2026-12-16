"""
Las medidas del cuerpo que ve el modelo.

Todo se mide con los ejes del propio cuerpo, no con los de la cámara:
  x  de la cadera izquierda a la derecha
  y  de las caderas hacia los hombros (hacia arriba)
  z  hacia delante (perpendicular a los dos)
Así los números de una posición son los mismos aunque la cámara esté de frente, de lado o de espaldas, o la
persona haya girado (en la kata se gira mucho).

Las 53 medidas de cada fotograma:
  33 = dirección (x, y, z) de 11 segmentos: brazos, antebrazos, muslos, piernas, pies y la línea de los hombros
   8 = ángulos de codos, hombros, caderas y rodillas (divididos entre 180 para que vayan de 0 a 1)
  12 = posición (x, y, z) de las 2 muñecas y los 2 tobillos respecto al centro de la cadera, en largos de torso
       (así da igual que la persona sea alta o baja)

La «ficha» que ve el modelo junta las 53 de ese instante con las 53 de CONTEXTO_S antes y las 53 de CONTEXTO_S
después: 159 números por fotograma.
"""
import numpy as np

from .esqueleto import FPS, suavizar

# Segmentos (punto inicial, punto final): brazos, antebrazos, muslos, piernas, pies y hombros.
SEGMENTOS = [(11, 13), (13, 15), (12, 14), (14, 16), (23, 25), (25, 27), (24, 26), (26, 28), (27, 31), (28, 32),
             (11, 12)]
# Ángulos (punto, articulación, punto): el del medio es la articulación que se mide.
ANGULOS = [(11, 13, 15), (12, 14, 16), (13, 11, 23), (14, 12, 24), (11, 23, 25), (12, 24, 26), (23, 25, 27),
           (24, 26, 28)]
ARTICULACIONES = ["codo izquierdo", "codo derecho", "hombro izquierdo", "hombro derecho", "cadera izquierda",
                  "cadera derecha", "rodilla izquierda", "rodilla derecha"]  # en el orden de ANGULOS
EXTREMOS = (15, 16, 27, 28)  # muñecas y tobillos


def _unitario(v):
    """Vector de largo 1 en la misma dirección (el 1e-9 evita dividir entre 0)."""
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def ejes_cuerpo(m):
    """Ejes del cuerpo en cada fotograma: (T, 3, 3), filas x, y, z. m: (T, 33, 3) puntos en metros."""
    x = _unitario(m[:, 24] - m[:, 23])                                 # cadera izquierda -> derecha
    arriba = (m[:, 11] + m[:, 12]) / 2 - (m[:, 23] + m[:, 24]) / 2     # centro de la cadera -> centro de los hombros
    y = _unitario(arriba - (arriba * x).sum(-1, keepdims=True) * x)    # «arriba», pero perpendicular a x
    return np.stack([x, y, np.cross(x, y)], axis=1)                    # z: perpendicular a los dos


def angulos(m):
    """(T, 8) ángulos en grados de codos, hombros, caderas y rodillas (180 = estirado)."""
    res = []
    for a, v, b in ANGULOS:
        u1, u2 = _unitario(m[:, a] - m[:, v]), _unitario(m[:, b] - m[:, v])
        res.append(np.degrees(np.arccos(np.clip((u1 * u2).sum(-1), -1, 1))))
    return np.stack(res, axis=1)


def medidas(m):
    """(T, 53): las 53 medidas de cada fotograma (ver el principio del archivo)."""
    R = ejes_cuerpo(m)
    cadera = (m[:, 23] + m[:, 24]) / 2
    torso = np.linalg.norm((m[:, 11] + m[:, 12]) / 2 - cadera, axis=1)[:, None] + 1e-6
    # R @ v pasa un vector v de los ejes de la cámara a los del cuerpo
    direcciones = [np.einsum("tij,tj->ti", R, _unitario(m[:, b] - m[:, a])) for a, b in SEGMENTOS]
    extremos = [np.einsum("tij,tj->ti", R, m[:, p] - cadera) / torso for p in EXTREMOS]
    return np.concatenate(direcciones + [angulos(m) / 180] + extremos, axis=1)


def nombres_medidas():
    """Nombre legible de cada una de las 53 medidas (para gráficos y explicaciones)."""
    segmentos = ["brazo izq.", "antebrazo izq.", "brazo der.", "antebrazo der.", "muslo izq.", "pierna izq.",
                 "muslo der.", "pierna der.", "pie izq.", "pie der.", "hombros"]
    extremos = ["muñeca izq.", "muñeca der.", "tobillo izq.", "tobillo der."]
    return ([f"dirección {s} {e}" for s in segmentos for e in "xyz"]
            + [f"ángulo {a}" for a in ARTICULACIONES]
            + [f"posición {s} {e}" for s in extremos for e in "xyz"])


def velocidad(m):
    """(T,) velocidad media (m/s) de muñecas, tobillos y caderas: casi 0 en el kime. No la ve el modelo: se usa
    para etiquetar (qué fotogramas están quietos alrededor de cada kime) y para proponer los kime."""
    v = np.r_[np.linalg.norm(np.diff(m[:, [15, 16, 27, 28, 23, 24]], axis=0), axis=2).mean(1), 0] * FPS
    return suavizar(v, 7)


def ficha(m, contexto_s):
    """(T, 159) los números que ve el modelo en cada fotograma: las 53 medidas de ese instante, las de
    `contexto_s` segundos antes y las de `contexto_s` después (si contexto_s es 0, solo las 53 del instante)."""
    b = medidas(m)
    T, c = len(b), int(round(contexto_s * FPS))
    partes = [b]
    if c > 0:
        partes += [b[np.clip(np.arange(T) - c, 0, T - 1)], b[np.clip(np.arange(T) + c, 0, T - 1)]]
    return np.concatenate(partes, axis=1).astype(np.float32)


def nombres_ficha(contexto_s):
    """Nombre de cada columna de la ficha."""
    base = nombres_medidas()
    if int(round(contexto_s * FPS)) <= 0:
        return base
    return base + [f"{n} (antes)" for n in base] + [f"{n} (después)" for n in base]
