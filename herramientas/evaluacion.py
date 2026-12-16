"""
Pasar el detector por un video y evaluar cada uno de los 21 movimientos (lo usan el notebook 4 y el 5).

Para cada movimiento dice:
  correcta                     detecta la posición y todas las articulaciones caen en el rango de los maestros
  revisar: <articulaciones>    detecta la posición pero esas articulaciones se salen del rango
  no detectada                 en ese movimiento no detecta la posición que toca

La app del teléfono hace exactamente lo mismo en JavaScript (app/web/js/modelo.js). Si se cambia algo aquí, hay
que cambiarlo también allí y comprobarlo con la prueba de paridad (notebook 5 y app/web/prueba.html).
"""
import numpy as np

from . import dibujo, esqueleto, kata, medidas
from .etiquetas import fuera_de_rango
from .modelo import decidir

ROJO_DESDE = 30  # grados: solo para modelos antiguos sin rangos (se permitía ±30° alrededor del ángulo medio)


def detectar(guardado, e):
    """Posición detectada en cada fotograma, sus probabilidades y las clases.
      guardado  lo que guardó el notebook 3 (joblib.load): modelo, config, rangos…
      e         esqueleto (esqueleto.leer_esqueleto)
    Devuelve pred (T,) con la posición, «ninguna» o None (sin persona), p (T, 11) y la lista de clases."""
    cfg, modelo = guardado["config"], guardado["modelo"]
    p = esqueleto.suavizar(modelo.predict_proba(medidas.ficha(e["mundo"], cfg["CONTEXTO_S"])), 5)
    pred = decidir(modelo.classes_[:-1], p, cfg["UMBRAL_POSICION"]).astype(object)
    pred[~e["hay"]] = None
    return pred, p, list(modelo.classes_)


def tramos_detectados(t, pred, minimo_s=0.12):
    """Tramos seguidos con la misma posición detectada (sin «ninguna») de al menos minimo_s:
    [(posición, inicio, fin)]."""
    tramos, j = [], 0
    while j < len(t):
        k = j
        while k + 1 < len(t) and pred[k + 1] == pred[j]:
            k += 1
        if pred[j] not in (None, kata.NINGUNA) and t[k] - t[j] >= minimo_s - 1e-6:
            tramos.append((pred[j], t[j], t[k]))
        j = k + 1
    return tramos


def momentos(e, pred, p, clases, kime, secciones):
    """En qué instante se evalúa cada movimiento 1..21: {n: (instante o None, detectada, qué dice si no)}.
    - Con etiquetas (kime o tramos del notebook 2): se mira dentro del tramo del movimiento (o ±0,2 s del kime).
      Si en algún fotograma detecta la posición que toca, se evalúa el más seguro de ellos.
    - Sin etiquetas (lo normal en la app): se recorren los tramos detectados en orden y se asignan a los
      movimientos de la kata uno tras otro; si un tramo es la posición del movimiento siguiente, se da el que
      tocaba por no detectado y se sigue."""
    t = e["t"]
    res = {}
    if any(k is not None for k in kime[1:22]):
        for n in range(1, 22):
            ini, fin = secciones[0][n], secciones[1][n]
            if ini is None and kime[n] is not None:
                ini, fin = kime[n] - 0.2, kime[n] + 0.2
            if ini is None:
                res[n] = (None, False, "")
                continue
            esperada = kata.posicion_de(n)
            sel = np.where((t >= ini) & (t <= fin))[0]
            buenos = [j for j in sel if pred[j] == esperada]
            if buenos:
                j = max(buenos, key=lambda j: p[j, clases.index(esperada)])
                res[n] = (float(t[j]), True, "")
            else:
                j = sel[len(sel) // 2] if len(sel) else int(np.argmin(np.abs(t - (ini + fin) / 2)))
                res[n] = (float(t[j]), False, pred[j] or "")
        return res
    n = 1
    for pos, a, b in tramos_detectados(t, pred):
        if n > 21:
            break
        for salto in (0, 1):  # el que toca, o el siguiente (si el que toca no se detectó)
            if n + salto <= 21 and pos == kata.posicion_de(n + salto):
                if salto:
                    res[n] = (None, False, "")
                sel = np.where((t >= a) & (t <= b))[0]
                j = max(sel, key=lambda j: p[j, clases.index(pos)])
                res[n + salto] = (float(t[j]), True, "")
                n += 1 + salto
                break
    for m in range(1, 22):
        res.setdefault(m, (None, False, ""))
    return res


def exceso(a, pos, guardado):
    """Grados que cada articulación (8) se sale de lo permitido en esa posición (0 = bien). Lo permitido es el rango
    de los maestros (rangos_angulos, notebook 3); en un modelo antiguo sin rangos, ±ROJO_DESDE del ángulo medio."""
    rangos = guardado.get("rangos_angulos") or {}
    if pos in rangos:
        return fuera_de_rango(a, rangos[pos])
    tipico = guardado["angulos_tipicos"].get(pos)
    return np.zeros(8) if tipico is None else np.maximum(np.abs(a - tipico) - ROJO_DESDE, 0)


def evaluar(e, res, guardado):
    """Por movimiento: dict(momento, texto, corto, color, problemas). problemas = articulaciones fuera de rango,
    de peor a mejor. texto: «correcta», «revisar: codo der., …» o «no detectada (dice …)»."""
    ang = esqueleto.suavizar(medidas.angulos(e["mundo"]), 5)
    filas = {}
    for n in range(1, 22):
        momento, detectada, dice = res[n]
        pos = kata.posicion_de(n)
        if not detectada:
            texto = "no detectada" + (f" (dice {dice})" if dice else "")
            filas[n] = dict(momento=momento, texto=texto, corto="no detectada", color=dibujo.GRIS, problemas=[])
            continue
        j = int(np.argmin(np.abs(e["t"] - momento)))
        dif = exceso(ang[j], pos, guardado)
        problemas = [medidas.ARTICULACIONES[i] for i in np.argsort(-dif) if dif[i] > 0]  # de peor a mejor
        cortos = [a.replace("izquierd", "izq.").replace("derech", "der.").replace("izq.a", "izq.").replace("izq.o", "izq.")
                  .replace("der.a", "der.").replace("der.o", "der.") for a in problemas]
        texto = "correcta" if not problemas else "revisar: " + ", ".join(cortos[:2]) + (f" (+{len(cortos) - 2})" if len(cortos) > 2 else "")
        filas[n] = dict(momento=momento, texto=texto, corto="bien" if not problemas else ", ".join(cortos[:2]),
                        color=dibujo.VERDE if not problemas else dibujo.ROJO, problemas=problemas)
    return filas
