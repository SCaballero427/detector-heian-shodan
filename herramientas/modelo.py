"""
El detector de posiciones: dos modelos de árboles de decisión, uno detrás de otro.

  1. El portero:  ¿la persona está en una posición o en transición («ninguna»)?   Responde sí / no.
  2. El experto:  si está en una posición, ¿en cuál de las 10?                    Solo se entrena con posiciones.

¿Por qué dos y no uno con 11 respuestas? Porque son preguntas distintas: el portero mira sobre todo si la postura
está «asentada» (y el contexto antes/después), el experto mira qué brazo y qué pierna van delante. Separarlas
permite además subir o bajar la exigencia del portero (UMBRAL_POSICION) sin reentrenar.

Cada uno es un HistGradientBoostingClassifier de scikit-learn: 200 rondas; en cada ronda se añade un árbol
pequeño (uno por clase en el experto) que corrige lo que los anteriores todavía hacen mal. El resultado de todos
los árboles sumados se pasa a probabilidades.
"""
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

from .kata import NINGUNA


def clasificador():
    """Un HistGradientBoostingClassifier con los ajustes del proyecto.
      max_iter=200          como mucho 200 rondas (para antes si deja de mejorar: early stopping automático)
      learning_rate=0.1     cuánto corrige cada árbol nuevo
      class_weight=balanced las clases con pocos fotogramas cuentan tanto como las que tienen muchos
      random_state=0        siempre el mismo resultado con los mismos datos"""
    return HistGradientBoostingClassifier(max_iter=200, learning_rate=0.1, class_weight="balanced", random_state=0)


class DosEtapas:
    """Portero + experto. X: fichas (N, 159); y: etiquetas (posición o «ninguna»); w: peso de cada fotograma."""

    def __init__(self, X, y, w):
        es_pos = y != NINGUNA
        self.portero = clasificador().fit(X, es_pos, sample_weight=w)
        self.experto = clasificador().fit(X[es_pos], y[es_pos], sample_weight=w[es_pos])
        self.classes_ = np.array(list(self.experto.classes_) + [NINGUNA])

    def predict_proba(self, X):
        """(N, 11): probabilidad de cada posición (prob. de estar en una posición × prob. de que sea esa) y, en la
        última columna, la de «ninguna». Las 11 suman 1."""
        p_pos = self.portero.predict_proba(X)[:, list(self.portero.classes_).index(True)]
        return np.column_stack([self.experto.predict_proba(X) * p_pos[:, None], 1 - p_pos])


def decidir(clases, p, umbral_posicion):
    """La respuesta final de cada fotograma: «ninguna» si la probabilidad de estar en una posición no llega al
    umbral; si llega, la posición más probable. clases: las 10 posiciones (sin «ninguna»); p: (N, 11)."""
    return np.where(1 - p[:, -1] < umbral_posicion, NINGUNA, np.asarray(clases)[np.argmax(p[:, :-1], axis=1)])
