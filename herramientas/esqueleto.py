"""
Leer el esqueleto que guardó el notebook 1 y dejarlo listo para medir.

MediaPipe da, en cada fotograma, 33 puntos del cuerpo (0 nariz, 11-12 hombros, 13-14 codos, 15-16 muñecas,
23-24 caderas, 25-26 rodillas, 27-28 tobillos, 31-32 puntas de los pies; los impares son el lado izquierdo de la
persona). De cada punto guarda dos versiones:
  mundo  (x, y, z) en metros, con el origen entre las caderas: es lo que se mide (no depende de la cámara)
  img    (x, y) en la imagen, de 0 a 1, y la visibilidad: solo se usa para dibujar el esqueleto sobre el video

Tres arreglos antes de medir (los tres forman parte del modelo: si se cambian hay que volver a entrenar y
también cambiarlos en la app, app/web/js/modelo.js):
  1. Pasar a 25 fotogramas por segundo (FPS), interpolando: así todos los videos van al mismo ritmo.
  2. Mediana de FILTRO_SALTOS fotogramas: quita los saltos sueltos (una mano que salta 1-2 fotogramas a la cara
     de alguien del fondo).
  3. Media móvil de 3 fotogramas: quita el temblor.
"""
import numpy as np
from scipy.ndimage import median_filter

from . import rutas

FPS = 25           # todos los esqueletos se pasan a 25 fotogramas por segundo
FILTRO_SALTOS = 5  # fotogramas de la mediana que quita los saltos sueltos de MediaPipe (1 = sin filtro)


def suavizar(x, ventana=5):
    """Media móvil a lo largo del tiempo (eje 0). En los bordes repite el primer y el último valor."""
    if ventana <= 1:
        return x
    a = ventana // 2
    x2 = np.pad(x, ((a, ventana - 1 - a),) + ((0, 0),) * (x.ndim - 1), mode="edge")
    k = np.ones(ventana) / ventana
    return np.apply_along_axis(lambda v: np.convolve(v, k, mode="valid"), 0, x2)


def leer_esqueleto(nombre):
    """Esqueleto de un video pasado a 25 fps, sin saltos y suavizado. Devuelve un dict:
      t      (T,)        segundo del video de cada fotograma
      mundo  (T, 33, 3)  puntos en metros
      img    (T, 33, 3)  x, y en la imagen (0 a 1) y visibilidad
      hay    (T,)        si hay persona detectada (los huecos de más de 0,25 s no se rellenan)"""
    d = np.load(rutas.CARPETA_ESQUELETOS / f"{nombre}.npz")
    t0 = d["t"]
    ok = np.isfinite(d["mundo"][:, 11, 0])  # fotogramas con persona (se mira el hombro: la app no guarda la cara)
    t = np.arange(t0[0], t0[-1] + 1e-9, 1 / FPS)  # rejilla de 25 fps

    def a_rejilla(x):
        """Interpola cada coordenada de los fotogramas con persona a la rejilla de 25 fps."""
        plano = x.reshape(len(t0), -1).astype(float)
        res = np.full((len(t), plano.shape[1]), np.nan)
        if ok.sum() >= 2:
            for col in range(plano.shape[1]):
                res[:, col] = np.interp(t, t0[ok], plano[ok, col])
        return res.reshape((len(t),) + x.shape[1:])

    # ¿a qué distancia está cada instante de la rejilla del fotograma con persona más cercano?
    tdet = t0[ok]
    k = np.clip(np.searchsorted(tdet, t), 0, max(len(tdet) - 1, 0))
    dist = np.minimum(np.abs(t - tdet[k]), np.abs(t - tdet[np.maximum(k - 1, 0)])) if len(tdet) else np.inf

    mundo, img = a_rejilla(d["mundo"]), a_rejilla(d["img"])
    if FILTRO_SALTOS > 1:  # mediana en el tiempo de cada punto: un salto de 1-2 fotogramas desaparece
        mundo = median_filter(mundo, size=(FILTRO_SALTOS, 1, 1), mode="nearest")
        img[..., :2] = median_filter(img[..., :2], size=(FILTRO_SALTOS, 1, 1), mode="nearest")
    img[..., :2] = suavizar(img[..., :2], 3)  # el esqueleto que se dibuja, filtrado igual que el que se mide
    return dict(t=t, mundo=suavizar(mundo, 3), img=img, hay=dist <= 0.25)
