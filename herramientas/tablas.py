"""
Leer y escribir las dos tablas del proyecto:

  datos/videos.csv          una fila por video. Columnas:
      nombre          nombre corto y único; se usa en todos los notebooks (p. ej. kata1_benar1)
      video           ruta del archivo respecto a rutas.RAIZ_VIDEOS (p. ej. videos/kaggle/kata1_benar1.mp4)
      enlace          opcional: enlace de YouTube; si el archivo no existe, el notebook 1 lo descarga
      inicio_s, fin_s opcional: segundos del video entre los que está la kata (vacío = todo el video)
      persona         a quién seguir: unica, un número, cinturon rojo / cinturon azul, o ? para elegir
      karateka        quién es (el notebook 3 lo usa para no probar con alguien ya visto)
      fuente          maestro, kaggle o torneo (el notebook 3 da un peso distinto a cada fuente)
      vista           frente, lado, espaldas o diagonal (solo informativo)
      uso             entrenar, probar o no
      notas           libre

  datos/kime/<nombre>.csv   23 filas (pasos 0..22) por video. Columnas:
      numero, movimiento, posicion   qué paso es (se rellenan solas)
      inicio_s, fin_s                tramo en que la persona mantiene la posición (lo pone la ventana de etiquetado)
      kime_s                         instante del kime (el momento más quieto)
      revisado                       «sí» si una persona lo comprobó: esas filas no se sobrescriben nunca
"""
import csv

from . import rutas
from .kata import nombre_paso, posicion_de


def abrir_csv(ruta):
    """Lee un CSV con coma o con punto y coma (Excel en español guarda con ';'). Devuelve una lista de dicts."""
    with open(ruta, encoding="utf-8-sig") as f:
        texto = f.read()
    primera = texto.split("\n", 1)[0]
    sep = ";" if primera.count(";") > primera.count(",") else ","
    return list(csv.DictReader(texto.splitlines(), delimiter=sep))


def numero(texto):
    """'12,5' o '12.5' -> 12.5; vacío -> None."""
    texto = (texto or "").strip().replace(",", ".")
    return float(texto) if texto else None


def leer_videos():
    """Filas de datos/videos.csv como {nombre: fila}."""
    return {r["nombre"].strip(): {k: (v or "").strip() for k, v in r.items()}
            for r in abrir_csv(rutas.TABLA_VIDEOS) if (r.get("nombre") or "").strip()}


def leer_kime(nombre):
    """Instante (s) del kime de los pasos 0..22 (None si falta) y si cada uno lo revisó una persona."""
    ruta = rutas.CARPETA_KIME / f"{nombre}.csv"
    tiempos, revisados = [None] * 23, [False] * 23
    if ruta.exists():
        for r in abrir_csv(ruta):
            n = int(r["numero"])
            tiempos[n] = numero(r["kime_s"])
            revisados[n] = r.get("revisado", "").strip().lower() in ("sí", "si", "s", "x", "1")
    return tiempos, revisados


def leer_secciones(nombre):
    """Inicio y fin (s) de cada paso 0..22: el tramo en que la persona mantiene la posición (None si no hay).
    Los pone la ventana de etiquetado (2_ventana_etiquetado.py)."""
    ruta = rutas.CARPETA_KIME / f"{nombre}.csv"
    inicios, fines = [None] * 23, [None] * 23
    if ruta.exists():
        for r in abrir_csv(ruta):
            n = int(r["numero"])
            inicios[n], fines[n] = numero(r.get("inicio_s")), numero(r.get("fin_s"))
    return inicios, fines


def escribir_kime(nombre, tiempos, revisados, inicios=None, fines=None):
    """Escribe datos/kime/<nombre>.csv. Si no se dan inicios y fines, conserva los que ya hubiera."""
    if inicios is None:
        inicios, fines = leer_secciones(nombre)
    rutas.CARPETA_KIME.mkdir(parents=True, exist_ok=True)
    dos_decimales = lambda x: "" if x is None else f"{x:.2f}"
    with open(rutas.CARPETA_KIME / f"{nombre}.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["numero", "movimiento", "posicion", "inicio_s", "kime_s", "fin_s", "revisado"])
        for n in range(23):
            w.writerow([n, nombre_paso(n), posicion_de(n), dos_decimales(inicios[n]), dos_decimales(tiempos[n]),
                        dos_decimales(fines[n]), "sí" if revisados[n] else "no"])
