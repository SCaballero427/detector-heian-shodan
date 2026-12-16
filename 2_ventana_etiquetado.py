"""
Ventana para etiquetar las posiciones de un video moviendo tramos sobre una línea de tiempo.
(Va aparte del notebook 2 porque una ventana interactiva de OpenCV no funciona bien dentro de un notebook.)

Uso:  .venv\Scripts\python.exe 2_ventana_etiquetado.py <nombre del video>
      o cambia VIDEO aquí abajo y pulsa ▷ (Run Python File), o ábrela desde el notebook 2.

Abre una ventana con el video y el esqueleto encima. Debajo hay dos barras:
  - la ampliada (unos segundos alrededor del momento actual): un tramo de color por cada paso de la kata
    (0 yoi, 1..21 movimientos, 22 yame) con su nombre. Cada tramo es el tiempo en que la persona MANTIENE esa
    posición; lo gris entre tramos es «ninguna» (está pasando de una posición a otra);
  - la de abajo del todo: la kata entera, para moverse rápido.
Los tramos empiezan con lo que haya en datos/kime/<nombre>.csv (si no hay nada, ejecuta antes el notebook 2).
Los tramos de color apagado son propuestas; al tocarlos pasan a revisados (color fuerte).

Ratón (barra ampliada):
  arrastrar el borde de un tramo     mueve ese borde (el video muestra ese fotograma)
  arrastrar el centro de un tramo    mueve el tramo entero
  clic en lo gris                    va a ese momento
Ratón (barra de abajo): clic o arrastrar para ir a ese momento.
Teclas:
  espacio            reproducir / pausar
  a  d  (o ← →)      un fotograma atrás / adelante
  p  n               tramo anterior / siguiente
  i  f               poner el inicio / el fin del tramo elegido en el fotograma actual
  r                  marcar el tramo elegido como revisado (o quitarlo)
  g                  guardar
  q  o  Esc          guardar y salir (cerrar la ventana también guarda)
Guarda en datos/kime/<nombre>.csv: inicio_s y fin_s de cada tramo, kime_s (el momento más quieto dentro del
tramo) y revisado.
"""
import sys
import time

import cv2
import numpy as np

from herramientas import dibujo, esqueleto, kata, medidas, rutas, tablas

# ======================================== CONFIGURACIÓN ========================================
VIDEO = "torneo_6romiY4nG4c"   # nombre en datos/videos.csv (si no se da otro al ejecutar)
VELOCIDAD = 0.5                # velocidad al reproducir (1 = normal, 0.5 = la mitad)
ZOOM_S = 4                     # segundos a cada lado del momento actual que muestra la barra ampliada
ANCHO = 1280                   # ancho de la ventana en píxeles
# ================================================================================================

ALTO_VIDEO, ALTO_INFO, ALTO_ZOOM, ALTO_TODO, ALTO_AYUDA = 560, 34, 80, 40, 30
AYUDA = ("Espacio: reproducir/pausar   A/D: fotograma atrás/adelante   P/N: tramo anterior/siguiente   "
         "I/F: inicio/fin aquí   R: revisado   G: guardar   Q: salir      Ratón: arrastra los bordes de los tramos")
COLOR = dibujo.COLOR_POSICION  # un color por posición (herramientas/dibujo.py)
BORDE_PX = 7  # a cuántos píxeles de un borde se puede agarrar


def secciones_iniciales(e, v, kime, inicios, fines):
    """Inicio y fin de cada paso: los guardados o, si no hay, el tramo quieto alrededor del kime propuesto."""
    t = e["t"]
    ini, fin = list(inicios), list(fines)
    for n in range(23):
        if ini[n] is not None and fin[n] is not None:
            continue
        if kime[n] is None:  # sin propuesta: justo después del anterior
            previo = fin[n - 1] if n and fin[n - 1] is not None else t[0]
            ini[n], fin[n] = previo + 0.5, previo + 0.9
            continue
        j = int(np.argmin(np.abs(t - kime[n])))
        limite, max_s = v[j] + 0.15, (0.8 if n in (0, 22) else 0.4)
        a = b = j
        while a > 0 and t[j] - t[a - 1] <= max_s and v[a - 1] <= limite:
            a -= 1
        while b < len(t) - 1 and t[b + 1] - t[j] <= max_s and v[b + 1] <= limite:
            b += 1
        ini[n], fin[n] = float(t[a]), float(t[b])
    return ini, fin


class Etiquetador:
    def __init__(self, video):
        self.video = video
        fila = tablas.leer_videos()[video]
        self.e = esqueleto.leer_esqueleto(video)
        self.v = medidas.velocidad(self.e["mundo"])
        kime, self.revisado = tablas.leer_kime(video)
        self.ini, self.fin = secciones_iniciales(self.e, self.v, kime, *tablas.leer_secciones(video))
        self.cap = cv2.VideoCapture(str(rutas.ruta_video(fila)))
        self.fps = self.cap.get(cv2.CAP_PROP_FPS) or 25
        self.T0, self.T1 = float(self.e["t"][0]), float(self.e["t"][-1])
        self.t = self.ini[0]
        self.elegida = 0
        self.play = False
        self.arrastre = None      # (qué, tramo, desfase) mientras se arrastra con el ratón
        self.ventana_zoom = None  # la barra ampliada no se mueve mientras se arrastra
        self.k_leido, self.fotograma = -1, None
        self.centro = None
        self.cambios = False

    # ------------------------------------------------------------------ tiempo <-> píxeles
    def zoom(self):
        return self.ventana_zoom or (self.t - ZOOM_S, self.t + ZOOM_S)

    def x_de(self, s, a, b):
        return int((s - a) / (b - a) * ANCHO)

    def s_de(self, x, a, b):
        return a + x / ANCHO * (b - a)

    # ------------------------------------------------------------------ video
    def leer(self):
        k = int(round(self.t * self.fps))
        if k != self.k_leido:
            if k != self.k_leido + 1:  # saltar es lento: solo si no es el fotograma siguiente
                self.cap.set(cv2.CAP_PROP_POS_FRAMES, k)
            ok, fr = self.cap.read()
            if ok:
                self.fotograma = fr
            self.k_leido = k
        return self.fotograma

    def mover_a(self, s):
        self.t = float(np.clip(s, self.T0, self.T1))

    # ------------------------------------------------------------------ tramos
    def poner_borde(self, n, cual, s):
        """Mueve el inicio o el fin del tramo n sin pasarse de los vecinos ni dejarlo vacío."""
        minimo = 1 / esqueleto.FPS
        if cual == "ini":
            bajo = self.fin[n - 1] + minimo if n > 0 else self.T0
            self.ini[n] = float(np.clip(s, bajo, self.fin[n] - minimo))
        else:
            alto = self.ini[n + 1] - minimo if n < 22 else self.T1
            self.fin[n] = float(np.clip(s, self.ini[n] + minimo, alto))
        self.revisado[n] = True
        self.cambios = True

    def mover_seccion(self, n, nuevo_ini):
        largo = self.fin[n] - self.ini[n]
        bajo = self.fin[n - 1] + 1 / esqueleto.FPS if n > 0 else self.T0
        alto = (self.ini[n + 1] - 1 / esqueleto.FPS if n < 22 else self.T1) - largo
        self.ini[n] = float(np.clip(nuevo_ini, bajo, max(bajo, alto)))
        self.fin[n] = self.ini[n] + largo
        self.revisado[n] = True
        self.cambios = True

    def guardar(self):
        kime = []
        for n in range(23):  # kime: el momento más quieto dentro del tramo
            sel = np.where((self.e["t"] >= self.ini[n]) & (self.e["t"] <= self.fin[n]))[0]
            kime.append(float(self.e["t"][sel[np.argmin(self.v[sel])]]) if len(sel) else (self.ini[n] + self.fin[n]) / 2)
        tablas.escribir_kime(self.video, kime, self.revisado, self.ini, self.fin)
        self.cambios = False
        print(f"Guardado: datos/kime/{self.video}.csv ({sum(self.revisado)} de 23 revisados)")

    # ------------------------------------------------------------------ ratón
    def raton(self, evento, x, y, flags, _):
        y_zoom = ALTO_VIDEO + ALTO_INFO
        y_todo = y_zoom + ALTO_ZOOM
        if evento == cv2.EVENT_LBUTTONDOWN:
            if y_zoom <= y < y_todo:
                a, b = self.zoom()
                self.ventana_zoom = (a, b)
                s = self.s_de(x, a, b)
                for n in range(23):  # ¿un borde?
                    for cual, borde in (("ini", self.ini[n]), ("fin", self.fin[n])):
                        if abs(self.x_de(borde, a, b) - x) <= BORDE_PX:
                            self.arrastre, self.elegida = (cual, n, 0.0), n
                            return
                for n in range(23):  # ¿dentro de un tramo?
                    if self.ini[n] <= s <= self.fin[n]:
                        self.arrastre, self.elegida = ("toda", n, s - self.ini[n]), n
                        return
                self.ventana_zoom = None
                self.mover_a(s)
            elif y >= y_todo:
                self.arrastre = ("ir", None, 0.0)
                self.mover_a(self.s_de(x, self.T0, self.T1))
        elif evento == cv2.EVENT_MOUSEMOVE and self.arrastre:
            que, n, desfase = self.arrastre
            if que == "ir":
                self.mover_a(self.s_de(x, self.T0, self.T1))
                return
            s = self.s_de(x, *self.zoom())
            if que == "toda":
                self.mover_seccion(n, s - desfase)
                self.mover_a(self.ini[n])
            else:
                self.poner_borde(n, que, s)
                self.mover_a(self.ini[n] if que == "ini" else self.fin[n])
        elif evento == cv2.EVENT_LBUTTONUP:
            self.arrastre, self.ventana_zoom = None, None

    # ------------------------------------------------------------------ dibujo
    def color(self, n, fuerte):
        col = np.array(COLOR[kata.posicion_de(n)], float)
        return tuple(int(x) for x in (col if fuerte else 0.45 * col + 0.55 * 90))

    def dibujar(self):
        """La imagen entera de la ventana (RGB): video, barra ampliada, barra de toda la kata e información."""
        lienzo = np.full((ALTO_VIDEO + ALTO_INFO + ALTO_ZOOM + ALTO_TODO + ALTO_AYUDA, ANCHO, 3), 30, np.uint8)
        # video con esqueleto: recorte que sigue a la persona
        fr = self.leer()
        if fr is not None:
            k = int(np.argmin(np.abs(self.e["t"] - self.t)))
            puntos = self.e["img"][k] if self.e["hay"][k] else None
            img, self.centro, a_panel = dibujo.recorte(cv2.cvtColor(fr, cv2.COLOR_BGR2RGB), puntos, ANCHO,
                                                       ALTO_VIDEO, self.centro)
            if puntos is not None:
                dibujo.dibujar_esqueleto(img, a_panel(puntos))
            lienzo[:ALTO_VIDEO] = img
        # barra ampliada
        a, b = self.zoom()
        y0, y1 = ALTO_VIDEO + ALTO_INFO, ALTO_VIDEO + ALTO_INFO + ALTO_ZOOM - 6
        lienzo[y0:y1] = 70
        textos = []
        for n in range(23):
            xa, xb = self.x_de(self.ini[n], a, b), self.x_de(self.fin[n], a, b)
            if xb < 0 or xa > ANCHO:
                continue
            cv2.rectangle(lienzo, (xa, y0), (xb, y1), self.color(n, self.revisado[n]), -1)
            for xx in (xa, xb):
                cv2.line(lienzo, (xx, y0), (xx, y1), (255, 255, 255), 2)
            if n == self.elegida:
                cv2.rectangle(lienzo, (xa, y0), (xb, y1), (255, 255, 255), 2)
            nombre = "yoi" if n == 0 else "yame" if n == 22 else kata.posicion_de(n)
            textos += [(f"{n}", (xa + 4, y0 + 4), 16, (0, 0, 0), True), (nombre, (xa + 4, y0 + 26), 13, (0, 0, 0))]
        xc = self.x_de(self.t, a, b)
        cv2.line(lienzo, (xc, y0 - 4), (xc, y1 + 4), (255, 255, 0), 2)
        # barra de toda la kata
        z0, z1 = ALTO_VIDEO + ALTO_INFO + ALTO_ZOOM, ALTO_VIDEO + ALTO_INFO + ALTO_ZOOM + ALTO_TODO - 6
        lienzo[z0:z1] = 70
        for n in range(23):
            xa, xb = self.x_de(self.ini[n], self.T0, self.T1), self.x_de(self.fin[n], self.T0, self.T1)
            cv2.rectangle(lienzo, (xa, z0), (max(xb, xa + 2), z1), self.color(n, self.revisado[n]), -1)
        cv2.rectangle(lienzo, (self.x_de(a, self.T0, self.T1), z0), (self.x_de(b, self.T0, self.T1), z1), (200, 200, 200), 1)
        xc = self.x_de(self.t, self.T0, self.T1)
        cv2.line(lienzo, (xc, z0 - 2), (xc, z1 + 2), (255, 255, 0), 2)
        # línea de información
        n = self.elegida
        dentro = next((m for m in range(23) if self.ini[m] <= self.t <= self.fin[m]), None)
        ahora = f"en {dentro} · {kata.nombre_paso(dentro)}" if dentro is not None else "ninguna (transición)"
        info = (f"{self.t:6.2f} s   {ahora}      elegido: {n} · {kata.nombre_paso(n)}  [{self.ini[n]:.2f} – {self.fin[n]:.2f}]"
                f"  {'revisado' if self.revisado[n] else 'propuesto'}      {sum(self.revisado)}/23 revisados"
                f"{'   (sin guardar)' if self.cambios else ''}")
        textos.append((info, (10, ALTO_VIDEO + 7), 17, (255, 255, 255)))
        textos.append((AYUDA, (10, ALTO_VIDEO + ALTO_INFO + ALTO_ZOOM + ALTO_TODO + 5), 15, (200, 200, 200)))
        return dibujo.escribir(lienzo, textos)

    # ------------------------------------------------------------------ bucle
    def ejecutar(self):
        ventana = f"Etiquetar {self.video}"  # el título de la ventana no admite acentos: la ayuda va abajo
        cv2.namedWindow(ventana, cv2.WINDOW_AUTOSIZE)
        cv2.setMouseCallback(ventana, self.raton)
        ultimo = time.time()
        while True:
            if self.play:
                ahora = time.time()
                self.mover_a(self.t + (ahora - ultimo) * VELOCIDAD)
                ultimo = ahora
                if self.t >= self.T1:
                    self.play = False
            cv2.imshow(ventana, cv2.cvtColor(self.dibujar(), cv2.COLOR_RGB2BGR))
            tecla = cv2.waitKeyEx(15)
            if cv2.getWindowProperty(ventana, cv2.WND_PROP_VISIBLE) < 1:
                break
            if tecla == -1:
                continue
            ch = chr(tecla).lower() if tecla < 256 else ""
            if ch == " ":
                self.play, ultimo = not self.play, time.time()
            elif ch == "a" or tecla == 2424832:   # ←
                self.play = False
                self.mover_a(self.t - 1 / self.fps)
            elif ch == "d" or tecla == 2555904:   # →
                self.play = False
                self.mover_a(self.t + 1 / self.fps)
            elif ch in ("n", "p"):
                self.elegida = int(np.clip(self.elegida + (1 if ch == "n" else -1), 0, 22))
                self.mover_a(self.ini[self.elegida])
            elif ch == "i":
                self.poner_borde(self.elegida, "ini", self.t)
            elif ch == "f":
                self.poner_borde(self.elegida, "fin", self.t)
            elif ch == "r":
                self.revisado[self.elegida] = not self.revisado[self.elegida]
                self.cambios = True
            elif ch == "g":
                self.guardar()
            elif ch == "q" or tecla == 27:
                break
        self.guardar()
        cv2.destroyAllWindows()


if __name__ == "__main__":
    Etiquetador(sys.argv[1] if len(sys.argv) > 1 else VIDEO).ejecutar()
