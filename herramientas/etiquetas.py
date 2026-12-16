"""
De lo que etiquetó una persona (los kime y los tramos de cada paso) a una etiqueta por fotograma, que es lo que
necesita el modelo para aprender. Y los rangos de ángulos de los maestros, con los que se evalúa cada movimiento.

Cada fotograma acaba con una de estas tres etiquetas:
  una posición   (p. ej. «migi oi-zuki») si la persona la está manteniendo
  «ninguna»      si está pasando de una posición a otra
  None           si es dudoso (en la frontera entre las dos cosas) o está fuera de la kata: no se usa para entrenar
"""
import numpy as np

from .esqueleto import FPS
from .kata import NINGUNA, POSICIONES, posicion_de
from .medidas import angulos


def etiquetas(t, v, kime, ventana_s=0.4, quieto_mas=0.15, borde_s=0.12, secciones=None):
    """Etiqueta de cada fotograma a partir de los pasos 0..22.
      t          (T,) segundo de cada fotograma
      v          (T,) velocidad del cuerpo (medidas.velocidad)
      kime       23 instantes (s) o None
      secciones  (inicios, fines) de cada paso, si los puso la ventana de etiquetado
    Reglas:
      - posición: si el paso tiene tramo (inicio y fin), los fotogramas de ese tramo. Si solo tiene kime, los que
        están alrededor del kime mientras la persona sigue quieta (velocidad hasta quieto_mas m/s por encima de
        la del kime), como mucho ventana_s a cada lado (0,8 s en yoi y yame, que duran más);
      - «ninguna»: entre yoi y yame, lejos de cualquier posición;
      - None: los borde_s segundos entre las dos cosas (dudosos) y todo lo que queda fuera de la kata."""
    y = np.full(len(t), None, dtype=object)
    posicion = np.zeros(len(t), bool)
    inicios, fines = secciones if secciones is not None else ([None] * 23, [None] * 23)
    for n, k in enumerate(kime):
        if inicios[n] is not None and fines[n] is not None:  # tramo puesto a mano: se usa tal cual
            sel = (t >= inicios[n]) & (t <= fines[n])
            y[sel] = posicion_de(n)
            posicion |= sel
            continue
        if k is None:
            continue
        # solo el kime: se crece hacia los dos lados mientras siga quieto
        j = int(np.argmin(np.abs(t - k)))
        limite, max_s = v[j] + quieto_mas, (0.8 if n in (0, 22) else ventana_s)
        for paso in (-1, 1):
            i = j
            while 0 <= i < len(t) and abs(t[i] - t[j]) <= max_s and v[i] <= limite:
                y[i] = posicion_de(n)
                posicion[i] = True
                i += paso
    # «ninguna»: dentro de la kata (de yoi a yame) y a más de borde_s de cualquier fotograma con posición
    validos = [k for k in kime if k is not None] + [x for x in inicios + fines if x is not None]
    dentro = (t >= min(validos)) & (t <= max(validos))
    b = int(borde_s * FPS)
    cerca = np.convolve(posicion, np.ones(2 * b + 1), "same") > 0
    y[dentro & ~cerca] = NINGUNA
    return y


def rangos_angulos(conjuntos, percentil=2, margen=10):
    """Rango permitido de cada articulación (8) en cada posición, sacado de los maestros: del percentil
    `percentil` al `100 - percentil` de sus ángulos en los fotogramas de esa posición, ampliado `margen` grados
    por cada lado (ruido de MediaPipe). Así cada articulación tiene el margen que de verdad varía entre maestros.
      conjuntos  lista de dict(m=puntos (T, 33, 3), y=etiquetas (T,)) de los videos de maestros
    Devuelve {posición: (bajo (8,), alto (8,))}."""
    rangos = {}
    for p in POSICIONES:
        V = [angulos(d["m"])[d["y"] == p] for d in conjuntos]
        V = [v for v in V if len(v)]
        if V:
            V = np.concatenate(V)
            rangos[p] = (np.percentile(V, percentil, axis=0) - margen, np.percentile(V, 100 - percentil, axis=0) + margen)
    return rangos


def fuera_de_rango(a, rango):
    """Grados que cada articulación se sale del rango (0 = dentro). a: (8,) ángulos; rango: (bajo, alto)."""
    bajo, alto = np.asarray(rango[0]), np.asarray(rango[1])
    return np.maximum(bajo - a, 0) + np.maximum(a - alto, 0)