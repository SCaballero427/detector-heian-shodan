"""
Dibujar: esqueletos y textos sobre imágenes, recortes alrededor de la persona y guardar imágenes.

Dos trampas de Windows que resuelve este archivo:
  - OpenCV no sabe escribir acentos: los textos se escriben con PIL (escribir).
  - cv2.imwrite falla en silencio si la ruta tiene acentos: se codifica en memoria y se escribe aparte
    (guardar_imagen).
"""
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# Huesos que se dibujan (pares de puntos de MediaPipe).
HUESOS = [(11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24), (23, 25), (25, 27),
          (24, 26), (26, 28), (27, 31), (28, 32)]
BLANCO, GRIS, OSCURO = (255, 255, 255), (170, 170, 170), (24, 24, 24)
VERDE, ROJO, AMARILLO = (80, 200, 120), (230, 75, 75), (250, 220, 60)

# Un color (RGB) por posición, el mismo en la ventana de etiquetado, los gráficos y los videos.
# Izquierda (hidari) en tono claro, derecha (migi) en tono fuerte.
COLOR_POSICION = {"yoi": (235, 235, 235), "hidari gedan-barai": (120, 175, 255), "migi gedan-barai": (40, 90, 210),
                  "hidari oi-zuki": (255, 160, 130), "migi oi-zuki": (215, 60, 50), "hidari age-uke": (150, 225, 140),
                  "migi age-uke": (40, 155, 65), "hidari shuto-uke": (205, 160, 255), "migi shuto-uke": (135, 75, 205),
                  "migi tettsui-uchi": (245, 205, 60), "ninguna": (110, 110, 110)}


def color_mpl(etiqueta):
    """Color de una etiqueta para matplotlib (0-1). None (dudoso / fuera de la kata) en gris oscuro."""
    return tuple(x / 255 for x in COLOR_POSICION.get(etiqueta, (45, 45, 45)))


def fuente(tam, negrita=False):
    """Fuente Arial de Windows."""
    return ImageFont.truetype(f"C:/Windows/Fonts/{'arialbd' if negrita else 'arial'}.ttf", tam)


def escribir(img, textos):
    """Escribe textos con acentos sobre una imagen RGB. textos: [(texto, (x, y), tamaño, color[, negrita])]."""
    im = Image.fromarray(img)
    d = ImageDraw.Draw(im)
    for texto, xy, tam, color, *negrita in textos:
        d.text(xy, texto, font=fuente(tam, bool(negrita and negrita[0])), fill=color)
    return np.asarray(im).copy()


def guardar_imagen(ruta, img_rgb):
    """Guarda una imagen RGB como JPG (funciona aunque la ruta tenga acentos)."""
    Path(ruta).parent.mkdir(parents=True, exist_ok=True)
    datos = cv2.imencode(".jpg", cv2.cvtColor(img_rgb, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 88])[1]
    Path(ruta).write_bytes(datos.tobytes())


def leer_fotograma(cap, t):
    """Fotograma RGB del segundo t de un cv2.VideoCapture (None si no hay)."""
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
    ok, fr = cap.read()
    return cv2.cvtColor(fr, cv2.COLOR_BGR2RGB) if ok else None


def recorte(fr, puntos, ancho, alto, centro=None):
    """Recorta la imagen alrededor de la persona.
      puntos  (33, 2+) en coordenadas 0-1 (o None si no hay persona)
      centro  (x, y, alto) en píxeles del recorte anterior, para que la cámara siga a la persona con suavidad
    Devuelve el panel (alto, ancho, 3), el centro usado y una función que pasa puntos 0-1 a píxeles del panel."""
    H, W = fr.shape[:2]
    if puntos is not None and np.isfinite(puntos[0, 0]):
        xs, ys = puntos[:, 0] * W, puntos[:, 1] * H
        nuevo = np.array([(xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2, (ys.max() - ys.min()) * 1.3])
        centro = nuevo if centro is None else 0.85 * centro + 0.15 * nuevo
    cx, cy, h = centro if centro is not None else (W / 2, H / 2, H)
    h = min(max(h, 0.3 * H), 1.5 * H)
    w = h * ancho / alto
    x0, y0, ih, iw = int(cx - w / 2), int(cy - h / 2), int(h), int(w)
    marco = cv2.copyMakeBorder(fr, ih, ih, iw, iw, cv2.BORDER_CONSTANT)
    panel = cv2.resize(marco[y0 + ih:y0 + 2 * ih, x0 + iw:x0 + 2 * iw], (ancho, alto))
    a_panel = lambda p: np.stack([(p[:, 0] * W - x0) * ancho / w, (p[:, 1] * H - y0) * alto / h], 1)
    return np.ascontiguousarray(panel), centro, a_panel


def dibujar_esqueleto(panel, P, colores=None):
    """Dibuja los huesos en blanco sobre el panel (lo modifica). P: (33, 2) en píxeles.
    colores: {punto: color} para poner círculos grandes en algunas articulaciones (verde/rojo/gris)."""
    for a, b in HUESOS:
        if np.isfinite(P[[a, b]]).all():
            cv2.line(panel, tuple(P[a].astype(int)), tuple(P[b].astype(int)), BLANCO, 2, cv2.LINE_AA)
    for k in (0, 15, 16, 27, 28):
        if np.isfinite(P[k]).all():
            cv2.circle(panel, tuple(P[k].astype(int)), 4, BLANCO, -1, cv2.LINE_AA)
    for k, color in (colores or {}).items():
        if np.isfinite(P[k]).all():
            cv2.circle(panel, tuple(P[k].astype(int)), 10, (15, 15, 15), -1, cv2.LINE_AA)
            cv2.circle(panel, tuple(P[k].astype(int)), 8, color, -1, cv2.LINE_AA)


def hoja(paneles, por_fila):
    """Junta paneles del mismo tamaño en una cuadrícula (rellena con negro la última fila)."""
    paneles = list(paneles)
    while len(paneles) % por_fila:
        paneles.append(np.zeros_like(paneles[0]))
    return np.vstack([np.hstack(paneles[i:i + por_fila]) for i in range(0, len(paneles), por_fila)])
