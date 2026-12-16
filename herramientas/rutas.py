"""
Dónde está cada cosa. Si mueves una carpeta, este es el único archivo que hay que cambiar.

  datos/videos.csv               una fila por video (o tramo de video): de dónde sale, a quién seguir, para qué se usa
  datos/esqueletos/<nombre>.npz  esqueleto de MediaPipe de cada video                      (notebook 1)
  datos/dibujos_3d.npz           esqueleto 3D de los dibujos de cada posición               (notebook 1, dibujos)
  datos/kime/<nombre>.csv        instante y tramo de yoi, de los 21 movimientos y de yame   (notebook 2)
  modelos/<nombre>.joblib        detector entrenado                                         (notebook 3)
  resultados/<notebook>/         lo que deja cada notebook para revisarlo (imágenes, videos, informes)
"""
from pathlib import Path

# La carpeta del proyecto: la que contiene esta carpeta «herramientas».
CARPETA = Path(__file__).resolve().parent.parent

# Los videos ocupan unos 2 GB y no se copiaron aquí: se leen de la carpeta del proyecto original.
# La columna «video» de datos/videos.csv dice la ruta de cada uno respecto a esta carpeta (p. ej.
# videos/kaggle/kata1_benar1.mp4). Si copias la carpeta videos/ dentro de este proyecto, cambia esto por CARPETA.
RAIZ_VIDEOS = Path(r"C:\Users\sergi\Desktop\Pruebas deteccion posición")

TABLA_VIDEOS = CARPETA / "datos/videos.csv"
CARPETA_ESQUELETOS = CARPETA / "datos/esqueletos"
CARPETA_KIME = CARPETA / "datos/kime"
DIBUJOS_3D = CARPETA / "datos/dibujos_3d.npz"
CARPETA_DIBUJOS = CARPETA / "datos/dibujos_posiciones/heian_shodan/vistas"
CARPETA_MODELOS = CARPETA / "modelos"
CARPETA_RESULTADOS = CARPETA / "resultados"
CARPETA_VIDEOS_EXPLICATIVOS = CARPETA / "videos_explicativos"
CARPETA_APP = CARPETA / "app/web"          # la app web: el notebook 5 deja el modelo en app/web/modelo/

# El modelo de MediaPipe. No cambiarlo: todo el dataset se sacó con este («full»). El «heavy» da coordenadas
# distintas (se probó y no mejora) y obligaría a volver a sacar todos los esqueletos.
MODELO_MEDIAPIPE = CARPETA_MODELOS / "pose_landmarker_full.task"


def ruta_video(fila):
    """Ruta completa del video de una fila de datos/videos.csv."""
    return RAIZ_VIDEOS / fila["video"]


def resultados(nombre_notebook):
    """Carpeta resultados/<notebook>/ (la crea si no existe)."""
    carpeta = CARPETA_RESULTADOS / nombre_notebook
    carpeta.mkdir(parents=True, exist_ok=True)
    return carpeta
