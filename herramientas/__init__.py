"""
Herramientas que comparten los notebooks (antes estaban todas juntas en comun.py).

Cada archivo es un tema. Los notebooks las importan así:

    from herramientas import rutas, kata, tablas, esqueleto, medidas, etiquetas, modelo, dibujo

  rutas.py       dónde está cada carpeta y cada archivo (datos, videos, modelos, resultados)
  kata.py        la kata Heian Shodan: los 21 movimientos y las 10 posiciones
  tablas.py      leer y escribir los CSV (datos/videos.csv y datos/kime/<nombre>.csv)
  esqueleto.py   leer el esqueleto de un video, pasarlo a 25 fps, quitar saltos y suavizar
  medidas.py     las 53 medidas del cuerpo que ve el modelo (y los 8 ángulos)
  etiquetas.py   la etiqueta de cada fotograma a partir de los kime, y los rangos de ángulos de los maestros
  modelo.py      el detector de dos etapas (portero + experto)
  evaluacion.py  pasar el detector por un video y evaluar los 21 movimientos (correcta / revisar / no detectada)
  dibujo.py      dibujar esqueletos y textos sobre imágenes, recortes y guardar imágenes

Nada de aquí se ejecuta solo: son funciones que usan los notebooks.
"""
