import cv2
import numpy as np
import os
import json
from pathlib import Path
import mediapipe as mp

# Configuración
VIDEO_PATH = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\videos\HEIAN KATA 1,2,3,4,5 🥋⛩️ (FRONT + BACK)\Heian Shodan vista frontal.mp4"
OUTPUT_DIR = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\datos\esqueletos"
FRAME_RATE = 25  # Asumimos 25 FPS como en el modelo actual

# Crear directorio de salida
Path(OUTPUT_DIR).mkdir(parents=True, exist_ok=True)

# Inicializar MediaPipe Pose
mp_pose = mp.solutions.pose
pose = mp_pose.Pose(
    static_image_mode=False,
    model_complexity=1,
    enable_segmentation=False,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5
)

def extract_keypoints(frame):
    """Extrae las 33 coordenadas (x, y, z) de MediaPipe Pose"""
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = pose.process(rgb)
    
    if not results.pose_landmarks:
        return None
    
    landmarks = results.pose_landmarks.landmark
    keypoints = []
    for i in range(33):
        x, y, z = landmarks[i].x, landmarks[i].y, landmarks[i].z
        keypoints.append([x, y, z])
    return keypoints

def save_keypoints(keypoints, frame_idx, output_dir):
    """Guarda los keypoints como archivo NPZ"""
    # Convertir a numpy array
    keypoints_array = np.array(keypoints, dtype=np.float32)
    
    # Guardar como NPZ (formato que usa el modelo actual)
    output_path = os.path.join(output_dir, f"frame_{frame_idx:06d}.npz")
    np.savez_compressed(output_path, keypoints=keypoints_array)
    return output_path

def main():
    print("Iniciando extracción de esqueletos...")
    cap = cv2.VideoCapture(VIDEO_PATH)
    
    if not cap.isOpened():
        print(f"Error: No se pudo abrir el video {VIDEO_PATH}")
        return
    
    frame_count = 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
            
        # Procesar cada frame
        keypoints = extract_keypoints(frame)
        if keypoints:
            save_keypoints(keypoints, frame_count, OUTPUT_DIR)
            
        frame_count += 1
        if frame_count % 100 == 0:
            print(f"Procesado {frame_count} frames...")
    
    cap.release()
    print(f"Extracción completada. {frame_count} frames procesados.")
    print(f"Resultados guardados en: {OUTPUT_DIR}")

if __name__ == "__main__":
    main()