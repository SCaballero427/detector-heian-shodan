#!/usr/bin/env python3
"""
Descargador y recortador VISUAL de videos de YouTube (tkinter).

Flujo:
  1. Pega la URL y pulsa «Cargar video» (se descarga a una carpeta temporal).
  2. Mueve las dos manijas del slider: verás el fotograma exacto de inicio y de fin.
     También puedes afinar con los botones ±1 s / ±0.1 s o escribir el tiempo.
  3. Pulsa «Agregar sección» (con el nombre que quieras) y repite las veces que necesites.
  4. Pulsa «Guardar videos»: se guarda el video completo y/o cada sección como archivo individual.

Requisitos:
    pip install -U yt-dlp
    ffmpeg (y de preferencia ffplay, que viene con él) en el PATH.
    https://ffmpeg.org/download.html   |   Windows: winget install ffmpeg

Ejecutar:
    python youtube_recortador_visual.py
"""

from __future__ import annotations

import base64
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

try:
    import yt_dlp
    from yt_dlp.utils import DownloadCancelled as _BaseCancel
except ImportError:
    _root = tk.Tk()
    _root.withdraw()
    messagebox.showerror(
        "Falta yt-dlp", "Instala la dependencia con:\n\n    pip install -U yt-dlp"
    )
    sys.exit(1)

NO_WINDOW = subprocess.CREATE_NO_WINDOW if sys.platform.startswith("win") else 0


class Cancelado(_BaseCancel):
    """Se lanza cuando el usuario cancela el proceso."""


# ----------------------------------------------------------------------------
# Utilidades
# ----------------------------------------------------------------------------
def limpiar_nombre(texto: str) -> str:
    texto = re.sub(r'[\\/:*?"<>|]+', "", texto).strip().strip(".")
    texto = re.sub(r"\s+", " ", texto)
    return texto[:150] or "video"


def a_segundos(tiempo: str) -> float:
    """'SS', 'MM:SS' o 'HH:MM:SS' (admite decimales) -> segundos."""
    partes = tiempo.strip().split(":")
    if not tiempo.strip() or len(partes) > 3:
        raise ValueError(f"Tiempo inválido: '{tiempo}'")
    try:
        valores = [float(p) for p in partes]
    except ValueError:
        raise ValueError(f"Tiempo inválido: '{tiempo}'")
    total = 0.0
    for v in valores:
        total = total * 60 + v
    return total


def fmt(t: float) -> str:
    """Segundos -> 'MM:SS' o 'H:MM:SS' (con .d si hay décimas)."""
    t = round(t, 1)
    entero = int(t)
    dec = int(round((t - entero) * 10))
    h, r = divmod(entero, 3600)
    m, s = divmod(r, 60)
    base = f"{h}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"
    return f"{base}.{dec}" if dec else base


def ruta_unica(ruta: Path) -> Path:
    if not ruta.exists():
        return ruta
    n = 2
    while True:
        candidata = ruta.with_name(f"{ruta.stem} ({n}){ruta.suffix}")
        if not candidata.exists():
            return candidata
        n += 1


def duracion_ffprobe(ruta: Path):
    if shutil.which("ffprobe") is None:
        return None
    try:
        r = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=nw=1:nk=1", str(ruta)],
            capture_output=True, text=True, creationflags=NO_WINDOW, timeout=30,
        )
        return float(r.stdout.strip())
    except (ValueError, subprocess.SubprocessError):
        return None


def abrir_carpeta(ruta: Path):
    try:
        if sys.platform.startswith("win"):
            os.startfile(ruta)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(ruta)])
        else:
            subprocess.Popen(["xdg-open", str(ruta)])
    except Exception as e:  # noqa: BLE001
        messagebox.showerror("Error", f"No se pudo abrir la carpeta:\n{e}")


# ----------------------------------------------------------------------------
# Slider de rango (dos manijas) dibujado en un Canvas
# ----------------------------------------------------------------------------
class RangoTiempo(tk.Canvas):
    MARGEN = 16
    Y = 28

    def __init__(self, master, comando=None):
        bg = ttk.Style().lookup("TFrame", "background") or "#f0f0f0"
        super().__init__(master, height=72, bg=bg, highlightthickness=0)
        self.comando = comando
        self.dur = 0.0
        self.v0 = 0.0          # inicio de la vista visible
        self.v1 = 0.0          # fin de la vista visible
        self.low = 0.0
        self.high = 0.0
        self.activo = None
        self._habilitado = False
        self.bind("<Configure>", lambda _e: self.redibujar())
        self.bind("<Button-1>", self._press)
        self.bind("<B1-Motion>", self._drag)
        self.bind("<ButtonRelease-1>", self._release)

    # --- propiedades
    @property
    def habilitado(self) -> bool:
        return self._habilitado

    @habilitado.setter
    def habilitado(self, valor: bool):
        self._habilitado = valor
        self.redibujar()

    # --- configuración
    def set_duracion(self, dur: float):
        self.dur = dur
        self.v0, self.v1 = 0.0, dur
        self.low, self.high = 0.0, min(30.0, dur)
        self.redibujar()

    def set_values(self, low: float, high: float):
        low = max(0.0, min(low, self.dur))
        high = max(0.0, min(high, self.dur))
        if high - low < 0.1:
            high = min(self.dur, low + 0.1)
            low = max(0.0, high - 0.1)
        self.low, self.high = low, high
        if low < self.v0 or high > self.v1:
            self.vista_completa()
        else:
            self.redibujar()

    def zoom_seleccion(self):
        span = self.high - self.low
        pad = max(span * 0.5, 5.0)
        self.v0 = max(0.0, self.low - pad)
        self.v1 = min(self.dur, self.high + pad)
        self.redibujar()

    def vista_completa(self):
        self.v0, self.v1 = 0.0, self.dur
        self.redibujar()

    # --- conversión píxel <-> tiempo
    def _ancho_util(self):
        return max(1, self.winfo_width() - 2 * self.MARGEN)

    def _x(self, t: float) -> float:
        span = (self.v1 - self.v0) or 1.0
        return self.MARGEN + (t - self.v0) / span * self._ancho_util()

    def _t(self, x: float) -> float:
        span = self.v1 - self.v0
        t = self.v0 + (x - self.MARGEN) / self._ancho_util() * span
        return max(self.v0, min(self.v1, t))

    def _paso(self) -> float:
        return 1.0 if (self.v1 - self.v0) > 120 else 0.1

    # --- dibujo
    def redibujar(self):
        self.delete("all")
        w = self.winfo_width()
        if w < 60:
            return
        m, y = self.MARGEN, self.Y
        activo = self._habilitado and self.dur > 0
        c_pista = "#cfcfcf"
        c_rango = "#3b82f6" if activo else "#a8a8a8"
        c_manija = "#1d4ed8" if activo else "#8a8a8a"

        self.create_rectangle(m, y - 4, w - m, y + 4, fill=c_pista, outline="")
        if self.dur > 0:
            x1, x2 = self._x(self.low), self._x(self.high)
            x1c, x2c = max(m, min(w - m, x1)), max(m, min(w - m, x2))
            self.create_rectangle(x1c, y - 4, x2c, y + 4, fill=c_rango, outline="")

            n = 6
            for i in range(n + 1):
                t = self.v0 + (self.v1 - self.v0) * i / n
                x = self._x(t)
                self.create_line(x, y + 14, x, y + 20, fill="#777")
                anchor = "w" if i == 0 else ("e" if i == n else "center")
                self.create_text(x, y + 30, text=fmt(t), anchor=anchor, fill="#555", font=("TkDefaultFont", 8))

            for x in (x1, x2):
                self.create_rectangle(x - 6, y - 14, x + 6, y + 14, fill=c_manija, outline="white", width=2)

    # --- ratón
    def _press(self, e):
        if not (self._habilitado and self.dur > 0):
            return
        xl, xh = self._x(self.low), self._x(self.high)
        dl, dh = abs(e.x - xl), abs(e.x - xh)
        if dl == dh:
            self.activo = "low" if e.x < xl else "high"
        else:
            self.activo = "low" if dl < dh else "high"
        self._mover(e.x, final=False)

    def _drag(self, e):
        if self.activo:
            self._mover(e.x, final=False)

    def _release(self, e):
        if self.activo:
            self._mover(e.x, final=True)
            self.activo = None

    def _mover(self, x: float, final: bool):
        paso = self._paso()
        t = round(round(self._t(x) / paso) * paso, 1)
        gap = max(0.1, paso)
        if self.activo == "low":
            self.low = max(self.v0, min(t, self.high - gap))
        else:
            self.high = min(self.v1, max(t, self.low + gap))
        self.redibujar()
        if self.comando:
            self.comando(self.activo, final)


# ----------------------------------------------------------------------------
# Aplicación
# ----------------------------------------------------------------------------
class App(tk.Tk):
    CALIDADES = {"Mejor disponible": 0, "1080p": 1080, "720p": 720, "480p": 480, "360p": 360}
    MINIATURA_ANCHO = 256

    def __init__(self):
        super().__init__()
        self.title("Recortador visual de videos de YouTube")
        self.geometry("1100x800")
        self.minsize(1000, 740)

        self.q: "queue.Queue[tuple]" = queue.Queue()
        self.cancel = threading.Event()
        self.ocupado = False
        self.cargado = False
        self.tmp: str | None = None
        self.ruta_video: Path | None = None
        self.titulo = ""
        self.duracion = 0.0
        self.ultima_carpeta: Path | None = None
        self.ffplay: subprocess.Popen | None = None
        self.clips: dict[str, dict] = {}

        self._frame_token = {"ini": 0, "fin": 0}
        self._frame_job: dict[str, str | None] = {"ini": None, "fin": None}
        self._imgs: dict[str, tk.PhotoImage] = {}

        # Variables
        self.var_url = tk.StringVar()
        self.var_salida = tk.StringVar(value=str(Path.home() / "Videos" / "YouTube"))
        self.var_calidad = tk.StringVar(value="1080p")
        self.var_completo = tk.BooleanVar(value=True)
        self.var_rapido = tk.BooleanVar(value=False)
        self.var_ini = tk.StringVar(value="00:00")
        self.var_fin = tk.StringVar(value="00:00")
        self.var_nombre = tk.StringVar()
        self.var_info = tk.StringVar(value="Aún no has cargado ningún video.")
        self.var_lbl_ini = tk.StringVar(value="Inicio")
        self.var_lbl_fin = tk.StringVar(value="Fin")
        self.var_dur_sel = tk.StringVar(value="")

        self._construir()
        self._actualizar_estados()
        self.protocol("WM_DELETE_WINDOW", self._cerrar)
        self.after(100, self._procesar_cola)

    # ------------------------------------------------------------------ UI
    def _construir(self):
        pad = {"padx": 10, "pady": 5}
        self.columnconfigure(0, weight=3)
        self.columnconfigure(1, weight=2)
        self.rowconfigure(1, weight=1)

        # ---- 1. Video
        self.f_video = ttk.LabelFrame(self, text="1. Video")
        self.f_video.grid(row=0, column=0, columnspan=2, sticky="ew", **pad)
        self.f_video.columnconfigure(1, weight=1)

        ttk.Label(self.f_video, text="URL:").grid(row=0, column=0, sticky="w", padx=8, pady=3)
        e_url = ttk.Entry(self.f_video, textvariable=self.var_url)
        e_url.grid(row=0, column=1, sticky="ew", padx=4, pady=3)
        e_url.bind("<Return>", lambda _e: self._cargar_video())
        ttk.Combobox(self.f_video, textvariable=self.var_calidad, values=list(self.CALIDADES),
                     state="readonly", width=16).grid(row=0, column=2, padx=4, pady=3)
        ttk.Button(self.f_video, text="Cargar video", command=self._cargar_video).grid(
            row=0, column=3, padx=8, pady=3)

        ttk.Label(self.f_video, text="Carpeta de salida:").grid(row=1, column=0, sticky="w", padx=8, pady=3)
        ttk.Entry(self.f_video, textvariable=self.var_salida).grid(
            row=1, column=1, columnspan=2, sticky="ew", padx=4, pady=3)
        ttk.Button(self.f_video, text="Examinar...", command=self._elegir_carpeta).grid(
            row=1, column=3, padx=8, pady=3)
        ttk.Label(self.f_video, textvariable=self.var_info, foreground="#555").grid(
            row=2, column=0, columnspan=4, sticky="w", padx=8, pady=(0, 4))

        # ---- 2. Editor visual
        self.f_editor = ttk.LabelFrame(self, text="2. Elige la sección con el slider")
        self.f_editor.grid(row=1, column=0, sticky="nsew", **pad)
        self.f_editor.columnconfigure(0, weight=1)

        fp = ttk.Frame(self.f_editor)
        fp.grid(row=0, column=0, sticky="ew", padx=8, pady=(6, 0))
        fp.columnconfigure(0, weight=1)
        fp.columnconfigure(1, weight=1)
        self._blank = tk.PhotoImage(width=self.MINIATURA_ANCHO, height=144)
        self.prev = {}
        for col, (slot, var) in enumerate((("ini", self.var_lbl_ini), ("fin", self.var_lbl_fin))):
            sub = ttk.Frame(fp)
            sub.grid(row=0, column=col, padx=4)
            ttk.Label(sub, textvariable=var, font=("TkDefaultFont", 10, "bold")).pack()
            lbl = tk.Label(sub, image=self._blank, text="Sin vista previa", compound="center",
                           bg="#222", fg="#aaa", width=self.MINIATURA_ANCHO, height=144)
            lbl.pack()
            self.prev[slot] = lbl

        self.rango = RangoTiempo(self.f_editor, comando=self._on_rango)
        self.rango.grid(row=1, column=0, sticky="ew", padx=8, pady=(8, 0))

        fz = ttk.Frame(self.f_editor)
        fz.grid(row=2, column=0, sticky="ew", padx=8, pady=2)
        ttk.Button(fz, text="Ampliar a la selección", command=self._zoom).pack(side="left")
        ttk.Button(fz, text="Vista completa", command=self._vista_completa).pack(side="left", padx=6)
        ttk.Button(fz, text="▶ Reproducir sección", command=self._reproducir).pack(side="right")
        ttk.Label(fz, textvariable=self.var_dur_sel, foreground="#555").pack(side="right", padx=10)

        fi = ttk.Frame(self.f_editor)
        fi.grid(row=3, column=0, sticky="ew", padx=8, pady=4)
        for fila, (cual, texto, var) in enumerate((("low", "Inicio:", self.var_ini),
                                                   ("high", "Fin:", self.var_fin))):
            ttk.Label(fi, text=texto, width=7).grid(row=fila, column=0, sticky="w", pady=2)
            e = ttk.Entry(fi, textvariable=var, width=11)
            e.grid(row=fila, column=1, padx=4)
            e.bind("<Return>", lambda _e, c=cual: self._commit(c))
            e.bind("<FocusOut>", lambda _e, c=cual: self._commit(c))
            for j, (txt, delta) in enumerate((("−1 s", -1), ("−0.1", -0.1), ("+0.1", 0.1), ("+1 s", 1))):
                ttk.Button(fi, text=txt, width=5,
                           command=lambda c=cual, d=delta: self._nudge(c, d)).grid(row=fila, column=2 + j, padx=1)

        fn = ttk.Frame(self.f_editor)
        fn.grid(row=4, column=0, sticky="ew", padx=8, pady=(4, 8))
        fn.columnconfigure(1, weight=1)
        ttk.Label(fn, text="Nombre:", width=7).grid(row=0, column=0, sticky="w")
        e_nom = ttk.Entry(fn, textvariable=self.var_nombre)
        e_nom.grid(row=0, column=1, sticky="ew", padx=4)
        e_nom.bind("<Return>", lambda _e: self._agregar_clip())
        ttk.Button(fn, text="Agregar sección", command=self._agregar_clip).grid(row=0, column=2, padx=2)
        ttk.Button(fn, text="Actualizar seleccionada", command=self._actualizar_clip).grid(row=0, column=3, padx=2)

        # ---- 3. Lista de secciones
        self.f_lista = ttk.LabelFrame(self, text="3. Secciones y qué guardar")
        self.f_lista.grid(row=1, column=1, sticky="nsew", **pad)
        self.f_lista.columnconfigure(0, weight=1)
        self.f_lista.rowconfigure(0, weight=1)

        marco = ttk.Frame(self.f_lista)
        marco.grid(row=0, column=0, sticky="nsew", padx=8, pady=6)
        marco.columnconfigure(0, weight=1)
        marco.rowconfigure(0, weight=1)
        self.tabla = ttk.Treeview(marco, columns=("ini", "fin", "dur", "nombre"),
                                  show="headings", selectmode="extended")
        for col, txt, ancho, stretch in (("ini", "Inicio", 66, False), ("fin", "Fin", 66, False),
                                         ("dur", "Dur.", 56, False), ("nombre", "Nombre", 130, True)):
            self.tabla.heading(col, text=txt)
            self.tabla.column(col, width=ancho, anchor="center" if col != "nombre" else "w", stretch=stretch)
        sb = ttk.Scrollbar(marco, orient="vertical", command=self.tabla.yview)
        self.tabla.configure(yscrollcommand=sb.set)
        self.tabla.grid(row=0, column=0, sticky="nsew")
        sb.grid(row=0, column=1, sticky="ns")
        self.tabla.bind("<Double-1>", lambda _e: self._cargar_en_editor())
        self.tabla.bind("<Delete>", lambda _e: self._quitar_clip())

        ttk.Label(self.f_lista, text="Doble clic en una fila para editarla con el slider.",
                  foreground="#666").grid(row=1, column=0, sticky="w", padx=8)

        fb = ttk.Frame(self.f_lista)
        fb.grid(row=2, column=0, sticky="ew", padx=8, pady=4)
        ttk.Button(fb, text="Quitar seleccionadas", command=self._quitar_clip).pack(side="left")
        ttk.Button(fb, text="Limpiar lista", command=self._limpiar_clips).pack(side="left", padx=6)

        ttk.Separator(self.f_lista).grid(row=3, column=0, sticky="ew", padx=8, pady=4)
        ttk.Checkbutton(self.f_lista, text="Guardar también el video completo",
                        variable=self.var_completo).grid(row=4, column=0, sticky="w", padx=8, pady=2)
        ttk.Checkbutton(self.f_lista, text="Corte rápido (sin recodificar; menos preciso)",
                        variable=self.var_rapido).grid(row=5, column=0, sticky="w", padx=8, pady=(2, 8))

        # ---- Progreso
        f4 = ttk.LabelFrame(self, text="Progreso")
        f4.grid(row=2, column=0, columnspan=2, sticky="ew", **pad)
        f4.columnconfigure(0, weight=1)
        self.lbl_estado = ttk.Label(f4, text="Listo.")
        self.lbl_estado.grid(row=0, column=0, sticky="w", padx=8, pady=(4, 0))
        self.barra = ttk.Progressbar(f4, mode="determinate", maximum=100)
        self.barra.grid(row=1, column=0, sticky="ew", padx=8, pady=3)
        ml = ttk.Frame(f4)
        ml.grid(row=2, column=0, sticky="ew", padx=8, pady=(0, 6))
        ml.columnconfigure(0, weight=1)
        self.log = tk.Text(ml, height=4, state="disabled", wrap="word")
        sb2 = ttk.Scrollbar(ml, orient="vertical", command=self.log.yview)
        self.log.configure(yscrollcommand=sb2.set)
        self.log.grid(row=0, column=0, sticky="ew")
        sb2.grid(row=0, column=1, sticky="ns")

        # ---- Botones
        f5 = ttk.Frame(self)
        f5.grid(row=3, column=0, columnspan=2, sticky="ew", padx=10, pady=(0, 10))
        self.btn_guardar = ttk.Button(f5, text="Guardar videos", command=self._guardar)
        self.btn_guardar.pack(side="left")
        self.btn_cancelar = ttk.Button(f5, text="Cancelar", command=self._cancelar, state="disabled")
        self.btn_cancelar.pack(side="left", padx=6)
        self.btn_abrir = ttk.Button(f5, text="Abrir carpeta de resultados", command=self._abrir, state="disabled")
        self.btn_abrir.pack(side="right")

        self._bloqueables = [self.f_video, self.f_editor, self.f_lista]

    # ------------------------------------------------------------- Estados
    @staticmethod
    def _poner_estado(widget, habilitado: bool):
        for w in widget.winfo_children():
            try:
                w.state(["!disabled"] if habilitado else ["disabled"])
            except (tk.TclError, AttributeError):
                pass
            App._poner_estado(w, habilitado)

    def _actualizar_estados(self):
        self._poner_estado(self.f_video, not self.ocupado)
        activo = self.cargado and not self.ocupado
        self._poner_estado(self.f_editor, activo)
        self._poner_estado(self.f_lista, activo)
        self.rango.habilitado = activo
        self.btn_guardar.state(["!disabled"] if activo else ["disabled"])

    # ------------------------------------------------------ Vista previa
    def _sync_entradas(self):
        self.var_ini.set(fmt(self.rango.low))
        self.var_fin.set(fmt(self.rango.high))
        self.var_lbl_ini.set(f"Inicio — {fmt(self.rango.low)}")
        self.var_lbl_fin.set(f"Fin — {fmt(self.rango.high)}")
        self.var_dur_sel.set(f"Duración de la sección: {fmt(self.rango.high - self.rango.low)}")

    def _pedir_frame(self, slot: str, t: float, inmediato: bool = False):
        if not self.ruta_video:
            return
        if self._frame_job.get(slot):
            self.after_cancel(self._frame_job[slot])
        self._frame_job[slot] = self.after(0 if inmediato else 150, lambda: self._lanzar_frame(slot, t))

    def _lanzar_frame(self, slot: str, t: float):
        self._frame_job[slot] = None
        if not self.ruta_video:
            return
        self._frame_token[slot] += 1
        threading.Thread(
            target=self._extraer_frame,
            args=(slot, self._frame_token[slot], self.ruta_video, t),
            daemon=True,
        ).start()

    def _extraer_frame(self, slot: str, token: int, ruta: Path, t: float):
        if self.duracion > 1:
            t = min(t, self.duracion - 0.5)
        cmd = ["ffmpeg", "-loglevel", "error", "-ss", str(max(0.0, t)), "-i", str(ruta),
               "-frames:v", "1", "-vf", f"scale={self.MINIATURA_ANCHO}:-2",
               "-f", "image2pipe", "-vcodec", "png", "pipe:1"]
        try:
            r = subprocess.run(cmd, capture_output=True, creationflags=NO_WINDOW, timeout=30)
            if r.returncode == 0 and r.stdout:
                self.q.put(("frame", slot, token, base64.b64encode(r.stdout).decode("ascii")))
        except (subprocess.SubprocessError, OSError):
            pass

    def _refrescar_previews(self):
        self._sync_entradas()
        self._pedir_frame("ini", self.rango.low, inmediato=True)
        self._pedir_frame("fin", self.rango.high, inmediato=True)

    # ------------------------------------------------- Eventos del editor
    def _on_rango(self, cual: str, final: bool):
        self._sync_entradas()
        slot = "ini" if cual == "low" else "fin"
        t = self.rango.low if cual == "low" else self.rango.high
        self._pedir_frame(slot, t, inmediato=final)

    def _commit(self, cual: str):
        if not self.cargado:
            return
        var = self.var_ini if cual == "low" else self.var_fin
        try:
            t = a_segundos(var.get())
        except ValueError:
            self._sync_entradas()
            return
        low, high = self.rango.low, self.rango.high
        if cual == "low":
            low = max(0.0, min(t, high - 0.1))
        else:
            high = min(self.duracion, max(t, low + 0.1))
        self.rango.set_values(low, high)
        self._refrescar_previews()

    def _nudge(self, cual: str, delta: float):
        low, high = self.rango.low, self.rango.high
        if cual == "low":
            low = max(0.0, min(low + delta, high - 0.1))
        else:
            high = min(self.duracion, max(high + delta, low + 0.1))
        self.rango.set_values(low, high)
        self._sync_entradas()
        self._pedir_frame("ini" if cual == "low" else "fin", low if cual == "low" else high, inmediato=True)

    def _zoom(self):
        self.rango.zoom_seleccion()

    def _vista_completa(self):
        self.rango.vista_completa()

    def _detener_ffplay(self):
        if self.ffplay and self.ffplay.poll() is None:
            self.ffplay.terminate()
        self.ffplay = None

    def _reproducir(self):
        if not self.ruta_video:
            return
        if shutil.which("ffplay") is None:
            messagebox.showinfo(
                "ffplay no encontrado",
                "La reproducción usa ffplay, que normalmente viene con ffmpeg.\n"
                "Aun así puedes guiarte por las vistas previas del inicio y del fin.",
            )
            return
        self._detener_ffplay()
        ini, fin = self.rango.low, self.rango.high
        cmd = ["ffplay", "-loglevel", "error", "-ss", str(ini), "-t", str(fin - ini), "-autoexit",
               "-x", "854", "-window_title", f"Sección {fmt(ini)} – {fmt(fin)}", str(self.ruta_video)]
        try:
            self.ffplay = subprocess.Popen(cmd, creationflags=NO_WINDOW)
        except OSError as e:
            messagebox.showerror("Error", f"No se pudo abrir ffplay:\n{e}")

    # --------------------------------------------------- Lista de secciones
    def _fila_valores(self, c: dict):
        return (fmt(c["inicio"]), fmt(c["fin"]), fmt(c["fin"] - c["inicio"]), c["nombre"])

    def _agregar_clip(self):
        if not self.cargado:
            return
        ini, fin = self.rango.low, self.rango.high
        nombre = limpiar_nombre(self.var_nombre.get()) if self.var_nombre.get().strip() \
            else f"clip_{len(self.clips) + 1:02d}"
        clip = {"inicio": ini, "fin": fin, "nombre": nombre}
        iid = self.tabla.insert("", "end", values=self._fila_valores(clip))
        self.clips[iid] = clip
        self.var_nombre.set("")
        # Comodidad: la siguiente sección arranca donde terminó esta
        if fin < self.duracion - 0.5:
            span = fin - ini
            self.rango.set_values(fin, min(self.duracion, fin + span))
            self._refrescar_previews()

    def _actualizar_clip(self):
        sel = self.tabla.selection()
        if len(sel) != 1:
            messagebox.showinfo("Actualizar", "Selecciona una sola sección de la lista.")
            return
        iid = sel[0]
        nombre = limpiar_nombre(self.var_nombre.get()) if self.var_nombre.get().strip() \
            else self.clips[iid]["nombre"]
        self.clips[iid] = {"inicio": self.rango.low, "fin": self.rango.high, "nombre": nombre}
        self.tabla.item(iid, values=self._fila_valores(self.clips[iid]))
        self.var_nombre.set("")

    def _cargar_en_editor(self):
        sel = self.tabla.selection()
        if len(sel) != 1:
            return
        c = self.clips[sel[0]]
        self.rango.set_values(c["inicio"], c["fin"])
        self.var_nombre.set(c["nombre"])
        self._refrescar_previews()

    def _quitar_clip(self):
        for iid in self.tabla.selection():
            self.tabla.delete(iid)
            self.clips.pop(iid, None)

    def _limpiar_clips(self):
        for iid in self.tabla.get_children():
            self.tabla.delete(iid)
        self.clips.clear()

    # ------------------------------------------------------------- Acciones
    def _elegir_carpeta(self):
        d = filedialog.askdirectory(initialdir=self.var_salida.get() or str(Path.home()))
        if d:
            self.var_salida.set(d)

    def _empezar_trabajo(self):
        self.cancel.clear()
        self.ocupado = True
        self.btn_cancelar.state(["!disabled"])
        self.btn_abrir.state(["disabled"])
        self.barra.configure(mode="determinate", value=0)
        self._actualizar_estados()

    def _terminar(self):
        self.ocupado = False
        self.barra.stop()
        self.btn_cancelar.state(["disabled"])
        if self.ultima_carpeta:
            self.btn_abrir.state(["!disabled"])
        self._actualizar_estados()

    def _cancelar(self):
        self.cancel.set()
        self.lbl_estado.configure(text="Cancelando...")

    def _abrir(self):
        if self.ultima_carpeta and self.ultima_carpeta.exists():
            abrir_carpeta(self.ultima_carpeta)

    def _verificar_ffmpeg(self) -> bool:
        if shutil.which("ffmpeg") is None:
            messagebox.showerror(
                "Falta ffmpeg",
                "No se encontró ffmpeg en el PATH.\n\nWindows: winget install ffmpeg\n"
                "macOS: brew install ffmpeg\nLinux: sudo apt install ffmpeg",
            )
            return False
        return True

    # ---- Cargar video
    def _cargar_video(self):
        if self.ocupado:
            return
        url = self.var_url.get().strip()
        if not url:
            messagebox.showwarning("Falta la URL", "Escribe la URL del video de YouTube.")
            return
        if not self._verificar_ffmpeg():
            return
        self._detener_ffplay()
        self._empezar_trabajo()
        self._escribir_log(f"Cargando: {url}")
        altura = self.CALIDADES.get(self.var_calidad.get(), 1080)
        threading.Thread(target=self._trabajo_carga, args=(url, altura), daemon=True).start()

    def _trabajo_carga(self, url: str, altura: int):
        nuevo_tmp = tempfile.mkdtemp(prefix="yt_recortador_")
        try:
            self.q.put(("estado", "Descargando video..."))
            ruta, titulo, dur_info = self._descargar(url, Path(nuevo_tmp), altura)
            dur = duracion_ffprobe(ruta) or dur_info
            if not dur:
                raise RuntimeError("No se pudo determinar la duración del video.")
            self.q.put(("cargado", nuevo_tmp, ruta, titulo, float(dur)))
        except Cancelado:
            shutil.rmtree(nuevo_tmp, ignore_errors=True)
            self.q.put(("cancelado",))
        except Exception as e:  # noqa: BLE001
            shutil.rmtree(nuevo_tmp, ignore_errors=True)
            self.q.put(("error", str(e)))

    def _descargar(self, url, carpeta_tmp: Path, altura: int):
        formato = (f"bv*[height<={altura}]+ba/b[height<={altura}]/bv*+ba/b" if altura else "bv*+ba/b")

        def hook(d):
            if self.cancel.is_set():
                raise Cancelado()
            if d["status"] == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate")
                if total:
                    pct = d["downloaded_bytes"] / total * 100
                    txt = f"Descargando... {pct:.1f}%"
                    if d.get("speed"):
                        txt += f"  ({d['speed'] / 1_048_576:.1f} MB/s)"
                    self.q.put(("progreso", pct, txt))
            elif d["status"] == "finished":
                self.q.put(("estado", "Procesando video descargado..."))

        opciones = {
            "format": formato,
            "format_sort": ["res", "ext:mp4:m4a"],   # prefiere mp4/h264 + aac (más compatible)
            "merge_output_format": "mp4",
            "outtmpl": str(carpeta_tmp / "%(id)s.%(ext)s"),
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "noprogress": True,
            "progress_hooks": [hook],
        }
        with yt_dlp.YoutubeDL(opciones) as ydl:
            info = ydl.extract_info(url, download=True)
            ruta = Path(ydl.prepare_filename(info)).with_suffix(".mp4")
        return ruta, limpiar_nombre(info.get("title", "video")), info.get("duration")

    # ---- Guardar
    def _guardar(self):
        if self.ocupado or not self.cargado or not self.ruta_video:
            return
        completo = self.var_completo.get()
        clips = [dict(c) for c in (self.clips[i] for i in self.tabla.get_children())]
        if not completo and not clips:
            messagebox.showwarning(
                "Nada que guardar",
                "Agrega al menos una sección o marca «Guardar también el video completo».",
            )
            return
        if not self._verificar_ffmpeg():
            return
        salida = Path(self.var_salida.get().strip() or ".")
        self._detener_ffplay()
        self._empezar_trabajo()
        threading.Thread(
            target=self._trabajo_guardar,
            args=(self.ruta_video, self.titulo, self.duracion, clips, completo, salida, self.var_rapido.get()),
            daemon=True,
        ).start()

    def _trabajo_guardar(self, ruta_video, titulo, duracion, clips, completo, salida, rapido):
        try:
            carpeta = salida / titulo
            carpeta.mkdir(parents=True, exist_ok=True)
            self.q.put(("carpeta", carpeta))
            self.q.put(("modo", "indeterminate"))

            if completo:
                self.q.put(("estado", "Guardando video completo..."))
                destino = ruta_unica(carpeta / f"{titulo}.mp4")
                shutil.copy2(ruta_video, destino)
                self.q.put(("log", f"Video completo guardado: {destino.name}"))

            for i, c in enumerate(clips, 1):
                if self.cancel.is_set():
                    raise Cancelado()
                self.q.put(("estado", f"Recortando {i}/{len(clips)}: {c['nombre']}"))
                destino = ruta_unica(carpeta / f"{c['nombre']}.mp4")
                self._recortar(ruta_video, destino, c["inicio"], min(c["fin"], duracion), rapido)
                self.q.put(("log", f"Sección guardada: {destino.name}"))

            self.q.put(("exportado", carpeta))
        except Cancelado:
            self.q.put(("cancelado",))
        except Exception as e:  # noqa: BLE001
            self.q.put(("error", str(e)))

    def _recortar(self, origen: Path, destino: Path, inicio: float, fin: float, rapido: bool):
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-ss", str(inicio), "-i", str(origen),
               "-t", str(fin - inicio)]
        if rapido:
            cmd += ["-c", "copy", "-avoid_negative_ts", "make_zero"]
        else:
            cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
                    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"]
        cmd.append(str(destino))
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                                text=True, creationflags=NO_WINDOW)
        while proc.poll() is None:
            if self.cancel.is_set():
                proc.terminate()
                proc.wait()
                destino.unlink(missing_ok=True)
                raise Cancelado()
            time.sleep(0.2)
        if proc.returncode != 0:
            err = (proc.stderr.read() if proc.stderr else "").strip()
            destino.unlink(missing_ok=True)
            raise RuntimeError(f"ffmpeg falló al recortar «{destino.stem}»:\n{err}")

    # -------------------------------------------- Mensajes del hilo -> UI
    def _escribir_log(self, texto: str):
        self.log.configure(state="normal")
        self.log.insert("end", texto + "\n")
        self.log.see("end")
        self.log.configure(state="disabled")

    def _procesar_cola(self):
        try:
            while True:
                msg = self.q.get_nowait()
                tipo = msg[0]
                if tipo == "log":
                    self._escribir_log(msg[1])
                elif tipo == "estado":
                    self.lbl_estado.configure(text=msg[1])
                elif tipo == "progreso":
                    self.barra.configure(mode="determinate", value=msg[1])
                    self.lbl_estado.configure(text=msg[2])
                elif tipo == "modo" and msg[1] == "indeterminate":
                    self.barra.configure(mode="indeterminate")
                    self.barra.start(12)
                elif tipo == "carpeta":
                    self.ultima_carpeta = msg[1]
                elif tipo == "frame":
                    _, slot, token, b64 = msg
                    if token == self._frame_token[slot]:
                        try:
                            img = tk.PhotoImage(data=b64)
                        except tk.TclError:
                            continue
                        self._imgs[slot] = img
                        self.prev[slot].configure(image=img, text="")
                elif tipo == "cargado":
                    self._al_cargar(*msg[1:])
                elif tipo == "exportado":
                    self.barra.stop()
                    self.barra.configure(mode="determinate", value=100)
                    self.lbl_estado.configure(text="¡Listo!")
                    self._escribir_log(f"Archivos en: {msg[1]}")
                    self._terminar()
                    messagebox.showinfo("Terminado", f"Archivos guardados en:\n{msg[1]}")
                elif tipo == "cancelado":
                    self.barra.stop()
                    self.barra.configure(mode="determinate", value=0)
                    self.lbl_estado.configure(text="Cancelado.")
                    self._escribir_log("Proceso cancelado.")
                    self._terminar()
                elif tipo == "error":
                    self.barra.stop()
                    self.barra.configure(mode="determinate", value=0)
                    self.lbl_estado.configure(text="Error.")
                    self._escribir_log(f"ERROR: {msg[1]}")
                    self._terminar()
                    messagebox.showerror("Error", msg[1])
        except queue.Empty:
            pass
        self.after(100, self._procesar_cola)

    def _al_cargar(self, nuevo_tmp, ruta, titulo, dur):
        if self.tmp and self.tmp != nuevo_tmp:
            shutil.rmtree(self.tmp, ignore_errors=True)
        self.tmp, self.ruta_video, self.titulo, self.duracion = nuevo_tmp, ruta, titulo, dur
        self.cargado = True
        self._limpiar_clips()
        self._frame_token = {"ini": 0, "fin": 0}
        self.rango.set_duracion(dur)
        self.var_info.set(f"Cargado: {titulo}  ({fmt(dur)})")
        self.barra.stop()
        self.barra.configure(mode="determinate", value=100)
        self.lbl_estado.configure(text="Video cargado. Elige las secciones con el slider.")
        self._escribir_log(f"Video cargado: {titulo} ({fmt(dur)})")
        self._terminar()
        self._refrescar_previews()

    # ------------------------------------------------------------- Cierre
    def _cerrar(self):
        self.cancel.set()
        self._detener_ffplay()
        if self.tmp:
            shutil.rmtree(self.tmp, ignore_errors=True)
        self.destroy()


if __name__ == "__main__":
    try:
        from ctypes import windll  # type: ignore[attr-defined]
        windll.shcore.SetProcessDpiAwareness(1)  # nitidez en Windows
    except Exception:  # noqa: BLE001
        pass
    App().mainloop()