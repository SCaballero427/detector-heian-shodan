"""
Probar la app del teléfono (carpeta web/, al lado de este archivo) desde este PC y desde el teléfono.

La cámara del navegador solo funciona en páginas seguras: en este PC basta con http://localhost; el teléfono
necesita https. Este script sirve las dos cosas a la vez:
  En este PC        http://localhost:8000              (y la prueba del modelo: http://localhost:8000/prueba.html)
  En el teléfono    https://<IP de este PC>:8443       (el teléfono tiene que estar en la misma Wi-Fi)
La primera vez el teléfono avisa de que el certificado no es de confianza (lo genera este script): pulsa
«Configuración avanzada → Continuar» (Android) o «Mostrar detalles → visitar este sitio web» (iPhone).
Windows puede preguntar si deja a Python usar la red: acepta para redes privadas.

Lo que los estudiantes comparten no pasa por aquí: va a Supabase (ver supabase/LEEME.md).

Uso: pulsa ▷ (Run Python File) y deja la ventana abierta. Ctrl+C para parar. No necesita nada del modelo: solo
Python (y openssl, que viene con Git para Windows, para el https del teléfono).
"""
import json
import shutil
import socket
import ssl
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

# ======================================== CONFIGURACIÓN ========================================
PUERTO_PC = 8000          # http://localhost:<puerto> en este PC
PUERTO_TELEFONO = 8443    # https://<ip>:<puerto> desde el teléfono
VIDEOS_PRUEBA = True      # True: en este PC (no en el teléfono) sirve CARPETA_VIDEOS_PRUEBA en /videos-prueba/, para
                          # probar la app sin cámara: http://localhost:8000/?simular=videos-prueba/kata1_salah1_copy.mp4
CARPETA_VIDEOS_PRUEBA = Path(r"C:\Users\sergi\Desktop\Pruebas deteccion posición\videos\kaggle")  # videos de Kaggle
# ================================================================================================

CARPETA = Path(__file__).parent
APP = CARPETA / "web"                  # la app web que se sirve
CERTIFICADO = CARPETA / ".certificado"  # certificado propio para el https del teléfono (se genera solo)

class Manejador(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript",
                      ".wasm": "application/wasm", ".task": "application/octet-stream", ".json": "application/json",
                      ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".mp4": "video/mp4"}

    def __init__(self, *args, en_pc=False, **kwargs):
        self.en_pc = en_pc
        super().__init__(*args, directory=str(APP), **kwargs)

    def log_message(self, formato, *args):
        if "/api/" in self.path or (args and str(args[1])[0] in "45"):
            print(f"  {self.address_string()} {formato % args}")

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def json(self, estado, datos):
        cuerpo = json.dumps(datos, ensure_ascii=False).encode()
        self.send_response(estado)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(cuerpo)))
        self.end_headers()
        self.wfile.write(cuerpo)

    # ---------------------------------------------------------------- archivos (con rangos, para poder saltar en los videos)
    def do_GET(self):
        ruta_url = unquote(urlsplit(self.path).path)
        if ruta_url == "/api/estado":
            return self.json(200, {"ok": True})
        if ruta_url.startswith("/videos-prueba/"):
            if not (self.en_pc and VIDEOS_PRUEBA):
                return self.send_error(404)
            ruta = CARPETA_VIDEOS_PRUEBA / Path(ruta_url).name
        else:
            ruta = Path(self.translate_path(self.path))
            if ruta.is_dir():
                ruta = ruta / "index.html"
        if not ruta.is_file():
            return self.send_error(404)
        tam = ruta.stat().st_size
        inicio, fin = 0, tam - 1
        rango = self.headers.get("Range", "")
        if rango.startswith("bytes="):
            a, _, b = rango[6:].split(",")[0].strip().partition("-")
            if a:
                inicio, fin = int(a), min(int(b), tam - 1) if b else tam - 1
            elif b:
                inicio = max(0, tam - int(b))
            if inicio > fin:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{tam}")
                return self.end_headers()
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {inicio}-{fin}/{tam}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", self.guess_type(str(ruta)))
        self.send_header("Content-Length", str(fin - inicio + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.end_headers()
        try:
            with open(ruta, "rb") as f:
                f.seek(inicio)
                quedan = fin - inicio + 1
                while quedan > 0:
                    trozo = f.read(min(1 << 20, quedan))
                    if not trozo:
                        break
                    self.wfile.write(trozo)
                    quedan -= len(trozo)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

def ip_local():
    """IP de este PC en la red local (no envía nada: solo pregunta qué interfaz se usaría)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def certificado(ip):
    """Certificado propio para https en la red local (se rehace si cambia la IP)."""
    CERTIFICADO.mkdir(exist_ok=True)
    crt, clave, marca = CERTIFICADO / "cert.pem", CERTIFICADO / "clave.pem", CERTIFICADO / "ip.txt"
    if crt.exists() and clave.exists() and marca.exists() and marca.read_text() == ip:
        return crt, clave
    openssl = shutil.which("openssl") or next((p for p in (r"C:\Program Files\Git\usr\bin\openssl.exe",
                                                             r"C:\Program Files\Git\mingw64\bin\openssl.exe")
                                               if Path(p).exists()), None)
    if not openssl:
        raise SystemExit("No encuentro openssl (viene con Git para Windows): sin él no hay https para el teléfono")
    subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365", "-keyout", str(clave),
                    "-out", str(crt), "-subj", "/CN=localhost",
                    "-addext", f"subjectAltName=IP:{ip},IP:127.0.0.1,DNS:localhost"], check=True, capture_output=True)
    marca.write_text(ip)
    return crt, clave


def main():
    ip = ip_local()
    crt, clave = certificado(ip)
    pc = ThreadingHTTPServer(("127.0.0.1", PUERTO_PC), partial(Manejador, en_pc=True))
    telefono = ThreadingHTTPServer(("0.0.0.0", PUERTO_TELEFONO), Manejador)
    contexto = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    contexto.load_cert_chain(crt, clave)
    telefono.socket = contexto.wrap_socket(telefono.socket, server_side=True)
    threading.Thread(target=telefono.serve_forever, daemon=True).start()
    print("App lista.")
    print(f"  En este PC:        http://localhost:{PUERTO_PC}")
    print(f"  En el teléfono:    https://{ip}:{PUERTO_TELEFONO}   (misma Wi-Fi; acepta el aviso del certificado)")
    print(f"  Prueba del modelo: http://localhost:{PUERTO_PC}/prueba.html")
    if VIDEOS_PRUEBA:
        print(f"  Sin cámara:        http://localhost:{PUERTO_PC}/?simular=videos-prueba/kata1_salah1_copy.mp4")
    print("Ctrl+C para parar.", flush=True)
    try:
        pc.serve_forever()
    except KeyboardInterrupt:
        print("Parado.")


if __name__ == "__main__":
    main()
