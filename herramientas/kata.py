"""
La kata Heian Shodan: sus 21 movimientos y las 10 posiciones distintas que aparecen en ella.

Vocabulario:
  hidari / migi          izquierda / derecha (qué brazo y qué pierna van delante)
  zenkutsu / kokutsu     postura adelantada / postura atrasada
  gedan-barai, oi-zuki…  la técnica (bloqueo bajo, puñetazo…)
  kime                   el instante en que se llega a la posición y se queda quieto
  yoi / yame             la postura de preparada antes de empezar / la de después de terminar (son la misma)

El CSV de etiquetas tiene 23 «pasos»: 0 = yoi, 1..21 = los movimientos, 22 = yame.
"""

# Los 21 movimientos en orden. Entre paréntesis la postura de las piernas.
MOVIMIENTOS = [
    "hidari gedan-barai (zenkutsu)", "migi chudan oi-zuki (zenkutsu)", "migi gedan-barai (zenkutsu)",
    "migi tettsui-uchi (zenkutsu)", "hidari chudan oi-zuki (zenkutsu)", "hidari gedan-barai (zenkutsu)",
    "migi jodan age-uke (zenkutsu)", "hidari jodan age-uke (zenkutsu)", "migi jodan age-uke (zenkutsu) · kiai",
    "hidari gedan-barai (zenkutsu)", "migi chudan oi-zuki (zenkutsu)", "migi gedan-barai (zenkutsu)",
    "hidari chudan oi-zuki (zenkutsu)", "hidari gedan-barai (zenkutsu)", "migi chudan oi-zuki (zenkutsu)",
    "hidari chudan oi-zuki (zenkutsu)", "migi chudan oi-zuki (zenkutsu) · kiai", "hidari chudan shuto-uke (kokutsu)",
    "migi chudan shuto-uke (kokutsu)", "migi chudan shuto-uke (kokutsu)", "hidari chudan shuto-uke (kokutsu)",
]

# Lo que dice el detector cuando la persona está pasando de una posición a otra.
NINGUNA = "ninguna"

# Las 10 posiciones que distingue el detector (varios movimientos comparten posición: el 1, el 6, el 10 y el 14
# son todos «hidari gedan-barai»).
POSICIONES = ["yoi", "hidari gedan-barai", "migi gedan-barai", "hidari oi-zuki", "migi oi-zuki", "hidari age-uke",
              "migi age-uke", "hidari shuto-uke", "migi shuto-uke", "migi tettsui-uchi"]


def nombre_paso(n):
    """Nombre del paso n del CSV de kime: 0 = yoi, 1..21 = movimientos, 22 = yame."""
    return "yoi" if n == 0 else "yame" if n == 22 else MOVIMIENTOS[n - 1]


def posicion_de(n):
    """Posición (de las 10) del paso n: 'hidari gedan-barai (zenkutsu)' -> 'hidari gedan-barai'.
    Yoi y yame son la misma posición: 'yoi'."""
    if n in (0, 22):
        return "yoi"
    nombre = MOVIMIENTOS[n - 1]
    lado = nombre.split()[0]
    tecnica = next(t for t in ("gedan-barai", "oi-zuki", "tettsui-uchi", "age-uke", "shuto-uke") if t in nombre)
    return f"{lado} {tecnica}"
