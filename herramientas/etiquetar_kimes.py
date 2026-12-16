import cv2
import numpy as np
import os
import json
from pathlib import Path

# Configuración
VIDEO_PATH = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\videos\HEIAN KATA 1,2,3,4,5 🥋⛩️ (FRONT + BACK)\Heian Shodan vista frontal.mp4"
OUTPUT_KIMES = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\datos\kime\heian_shodan_reference.csv"
OUTPUT_FRAMES = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\datos\esqueletos_reference"

# Los 21 movimientos de Heian Shodan (en orden)
MOVIMIENTOS = [
    "yoi",                          # 0: Posición inicial
    "hidari gedan-barai",           # 1
    "migi chudan oi-zuki",          # 2
    "migi gedan-barai",             # 3
    "migi tettsui-uchi",            # 4
    "hidari chudan oi-zuki",        # 5
    "hidari gedan-barai",           # 6
    "migi jodan age-uke",           # 7
    "hidari jodan age-uke",         # 8
    "migi jodan age-uke kiai",      # 9
    "hidari gedan-barai",           # 10
    "migi chudan oi-zuki",          # 11
    "migi gedan-barai",             # 12
    "hidari chudan oi-zuki",        # 13
    "hidari gedan-barai",           # 14
    "migi chudan oi-zuki",          # 15
    "hidari chudan oi-zuki",        # 16
    "migi chudan oi-zuki kiai",     # 17
    "hidari chudan shuto-uke",      # 18
    "migi chudan shuto-uke",        # 19
    "migi chudan shuto-uke",        # 20
    "hidari chudan shuto-uke",      # 21
    "yame"                          # 22: Posición final
]

Path(OUTPUT_KIMES).parent.mkdir(parents=True, exist_ok=True)
Path(OUTPUT_FRAMES).mkdir(parents=True, exist_ok=True)

def get_frame(cap, frame_idx):
    """Obtiene un frame específico del video"""
    cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
    ret, frame = cap.read()
    if ret:
        return frame
    return None

def save_frame(frame, frame_idx, output_dir):
    """Guarda un frame como imagen para referencia"""
    output_path = os.path.join(output_dir, f"frame_{frame_idx:06d}.jpg")
    cv2.imwrite(output_path, frame)
    return output_path

def main():
    print("=== Herramienta de Etiquetado de Kimes - Heian Shodan ===\n")
    print("Instrucciones:")
    print("- Para cada movimiento, se mostrará el frame del video")
    print("- Presiona ESPACIO para marcar ese frame como el kime del movimiento")
    print("- Presiona ENTER para saltar al siguiente movimiento sin marcar")
    print("- Presiona 'q' para salir y guardar progreso")
    print("- Presiona 'r' para repetir el movimiento anterior\n")
    
    cap = cv2.VideoCapture(VIDEO_PATH)
    if not cap.isOpened():
        print(f"Error: No se pudo abrir el video {VIDEO_PATH}")
        return
    
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    fps = cap.get(cv2.CAP_PROP_FPS)
    print(f"Video: {total_frames} frames, {fps:.2f} FPS")
    print(f"Duración: {total_frames/fps:.2f} segundos\n")
    
    kimes = []  # Lista de (movimiento_numero, frame_idx, timestamp)
    
    try:
        for i, movimiento in enumerate(MOVIMIENTOS):
            print(f"\n{'='*50}")
            print(f"Movimiento {i}: {movimiento}")
            print(f"{'='*50}")
            
            # Mostrar frame inicial para este movimiento
            frame_idx = int((i / len(MOVIMIENTOS)) * total_frames) if i > 0 else 0
            frame = get_frame(cap, frame_idx)
            if frame is None:
                print(f"No se pudo obtener frame {frame_idx}")
                continue
            
            # Redimensionar para mostrar mejor
            height, width = frame.shape[:2]
            max_dim = 800
            if max(height, width) > max_dim:
                scale = max_dim / max(height, width)
                new_width = int(width * scale)
                new_height = int(height * scale)
                frame = cv2.resize(frame, (new_width, new_height))
            
            cv2.imshow(f"Heian Shodan - Movimiento {i}: {movimiento}", frame)
            
            # Esperar input del usuario
            while True:
                key = cv2.waitKey(30) & 0xFF
                if key == ord(' '):  # Espacio - marcar como kime
                    timestamp = frame_idx / fps
                    kimes.append((i, frame_idx, timestamp))
                    print(f"  -> Marcado kime en frame {frame_idx} (t={timestamp:.2f}s)")
                    save_frame(frame, frame_idx, OUTPUT_FRAMES)
                    break
                elif key == ord('\r') or key == ord('\n'):  # Enter - saltar
                    print(f"  -> Saltado movimiento {i}")
                    break
                elif key == ord('q'):  # Salir
                    print("\nSaliendo...")
                    return
                elif key == ord('r'):  # Repetir anterior
                    if i > 0:
                        print(f"  -> Repetir movimiento anterior")
                        i -= 2  # Se incrementará en el bucle
                        break
    
    except KeyboardInterrupt:
        print("\nInterrumpido por el usuario")
    
    cap.release()
    cv2.destroyAllWindows()
    
    # Guardar kimes en CSV
    if kimes:
        print(f"\nGuardando {len(kimes)} kimes en {OUTPUT_KIMES}")
        with open(OUTPUT_KIMES, 'w', encoding='utf-8') as f:
            f.write("movimiento,nombre,frame,timestamp_segundos\n")
            for mov_num, frame_idx, timestamp in kimes:
                nombre = MOVIMIENTOS[mov_num] if mov_num < len(MOVIMIENTOS) else "desconocido"
                f.write(f"{mov_num},{nombre},{frame_idx},{timestamp:.4f}\n")
        print("¡Guardado exitoso!")
    else:
        print("\nNo se marcaron kimes para guardar.")

if __name__ == "__main__":
    main()