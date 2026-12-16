import json
import numpy as np
import os
from pathlib import Path

# Configuración
ESQUELETOS_DIR = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\datos\esqueletos"
KIMES_FILE = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\datos\kime\heian_shodan_reference.csv"
OUTPUT_MODEL = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\app\web\modelo\detector.json"
OUTPUT_PARITY = r"C:\Users\sergi\Desktop\Detector Heian Shodan explicado\app\web\modelo\prueba_paridad.json"

# Los 21 movimientos de Heian Shodan (sin yoi/yame para el modelo)
MOVIMIENTOS_21 = [
    "hidari gedan-barai",           # 1
    "migi chudan oi-zuki",          # 2
    "migi gedan-barai",             # 3
    "migi tettsui-uchi",            # 4
    "hidari chudan oi-zuki",        # 5
    "hidari gedan-barai",           # 6
    "migi jodan age-uke",           # 7
    "hidari jodan age-uke",         # 8
    "migi jodan age-uke",           # 9 (kiai)
    "hidari gedan-barai",           # 10
    "migi chudan oi-zuki",          # 11
    "migi gedan-barai",             # 12
    "hidari chudan oi-zuki",        # 13
    "hidari gedan-barai",           # 14
    "migi chudan oi-zuki",          # 15
    "hidari chudan oi-zuki",        # 16
    "migi chudan oi-zuki",          # 17 (kiai)
    "hidari chudan shuto-uke",      # 18
    "migi chudan shuto-uke",        # 19
    "migi chudan shuto-uke",        # 20
    "hidari chudan shuto-uke",      # 21
]

# 10 posiciones distintas (como en el modelo actual)
POSICIONES = [
    "yoi",
    "hidari gedan-barai",
    "migi gedan-barai",
    "hidari oi-zuki",
    "migi oi-zuki",
    "hidari age-uke",
    "migi age-uke",
    "hidari shuto-uke",
    "migi shuto-uke",
    "migi tettsui-uchi",
]

# 8 articulaciones para ángulos (índices MediaPipe)
ARTICULACIONES = [
    "codo izquierdo",    # 11,13,15
    "codo derecho",      # 12,14,16
    "hombro izquierdo",  # 13,11,23
    "hombro derecho",    # 14,12,24
    "cadera izquierda",  # 11,23,25
    "cadera derecha",    # 12,24,26
    "rodilla izquierda", # 23,25,27
    "rodilla derecha",   # 24,26,28
]

def parse_kimes(csv_path):
    """Lee el archivo CSV de kimes y devuelve lista ordenada"""
    kimes = []
    with open(csv_path, 'r', encoding='utf-8') as f:
        header = f.readline()  # saltar encabezado
        for line in f:
            parts = line.strip().split(',')
            if len(parts) >= 4:
                mov_num = int(parts[0])
                nombre = parts[1]
                frame = int(parts[2])
                timestamp = float(parts[3])
                kimes.append({
                    'movimiento': mov_num,
                    'nombre': nombre,
                    'frame': frame,
                    'timestamp': timestamp
                })
    return sorted(kimes, key=lambda x: x['timestamp'])

def extraer_esqueleto_frame(npz_path):
    """Lee un archivo NPZ y devuelve los keypoints"""
    data = np.load(npz_path)
    if 'keypoints' in data:
        return data['keypoints']  # shape (33, 3)
    elif 'poses' in data:
        return data['poses']
    else:
        # Intentar leer cualquier array
        for key in data.files:
            arr = data[key]
            if arr.shape[0] == 33 and arr.shape[1] >= 3:
                return arr[:, :3]
        raise ValueError(f"No se encontró array de keypoints en {npz_path}")

def calcular_angulo(p1, p2, p3):
    """Calcula el ángulo entre tres puntos (p1-p2-p3) en grados"""
    v1 = p1 - p2
    v2 = p3 - p2
    cos_angle = np.dot(v1, v2) / (np.linalg.norm(v1) * np.linalg.norm(v2) + 1e-9)
    cos_angle = np.clip(cos_angle, -1.0, 1.0)
    return np.degrees(np.arccos(cos_angle))

def extraer_medidas_keypoints(keypoints):
    """
    Extrae las 53 medidas por frame (igual que en modelo.js)
    keypoints: array (33, 3) con x, y, z
    """
    # Convertir a flat array (99 valores)
    plano = keypoints.flatten()
    
    medidas = []
    
    # 1. Vectores de segmento (11 pares)
    segmentos = [
        [11, 13], [13, 15], [12, 14], [14, 16],
        [23, 25], [25, 27], [24, 26], [26, 28],
        [27, 31], [28, 32], [11, 12]
    ]
    
    for a, b in segmentos:
        v = plano[b*3:(b*3)+3] - plano[a*3:(a*3)+3]
        norma = np.linalg.norm(v) + 1e-9
        v_unit = v / norma
        medidas.extend(v_unit.tolist())
    
    # 2. Ángulos (8 articulaciones)
    angulos_indices = [
        (11, 13, 15), (12, 14, 16),  # codos
        (13, 11, 23), (14, 12, 24),   # hombros
        (11, 23, 25), (12, 24, 26),   # caderas
        (23, 25, 27), (24, 26, 28),   # rodillas
    ]
    
    for a, v, c in angulos_indices:
        p_a = plano[a*3:(a*3)+3]
        p_v = plano[v*3:(v*3)+3]
        p_c = plano[c*3:(c*3)+3]
        ang = calcular_angulo(p_a, p_v, p_c) / 180.0
        medidas.append(ang)
    
    # 3. Extremos relativos a cadera (4 puntos)
    cadera = (plano[23*3:(23*3)+3] + plano[24*3:(24*3)+3]) / 2
    extremos = [15, 16, 27, 28]
    for p in extremos:
        v = plano[p*3:(p*3)+3] - cadera
        norma = np.linalg.norm(v) + 1e-9
        v_norm = v / norma
        medidas.extend(v_norm.tolist())
    
    return np.array(medidas, dtype=np.float64)

def cargar_esqueletos(esqueletos_dir):
    """Carga todos los archivos NPZ de un directorio"""
    archivos = sorted(Path(esqueletos_dir).glob("*.npz"))
    esqueletos = {}
    for archivo in archivos:
        try:
            kp = extraer_esqueleto_frame(str(archivo))
            # Extraer número de frame del nombre
            nombre = archivo.stem  # frame_000001
            frame_num = int(nombre.split('_')[1]) if '_' in nombre else 0
            esqueletos[frame_num] = kp
        except Exception as e:
            print(f"Error cargando {archivo}: {e}")
    return esqueletos

def construir_modelo(esqueletos, kimes):
    """Construye el modelo JSON basado en los esqueletos y kimes etiquetados"""
    
    # Para cada movimiento, obtener el frame del kime
    datos_movimientos = []
    for kime in kimes:
        frame_idx = kime['frame']
        if frame_idx in esqueletos:
            kp = esqueletos[frame_idx]
            medidas = extraer_medidas_keypoints(kp)
            datos_movimientos.append({
                'numero': kime['movimiento'],
                'nombre': kime['nombre'],
                'frame': frame_idx,
                'timestamp': kime['timestamp'],
                'medidas': medidas.tolist()
            })
        else:
            print(f"Advertencia: No hay esqueleto para frame {frame_idx}")
    
    # Calcular ángulos típicos y rangos por posición
    posiciones_datos = {}
    for mov in datos_movimientos:
        nombre = mov['nombre']
        if nombre not in posiciones_datos:
            posiciones_datos[nombre] = []
        posiciones_datos[nombre].append(mov['medidas'])
    
    # Para cada posición, calcular media y desviación estándar de los ángulos
    # Los ángulos están en índices 53 a 60 de las medidas (después de 11 segmentos x 3 = 33 + ... )
    # En realidad: 11 segmentos * 3 = 33, luego 8 ángulos, luego 4 extremos * 3 = 12
    # Total: 33 + 8 + 12 = 53
    # Ángulos en índices 33 a 40
    
    angulos_tipicos = {}
    rangos_angulos = {}
    
    for nombre, medidas_lista in posiciones_datos.items():
        arr = np.array(medidas_lista)
        # Extraer ángulos (índices 33-40)
        angulos = arr[:, 33:41]
        angulos_tipicos[nombre] = np.mean(angulos, axis=0).tolist()
        # Rango: ±1 desvío estándar o mínimo/máximo observado
        std = np.std(angulos, axis=0)
        rangos_angulos[nombre] = [
            (np.mean(angulos, axis=0) - 2*std).tolist(),
            (np.mean(angulos, axis=0) + 2*std).tolist()
        ]
    
    # Construir modelo JSON
    modelo = {
        "version": "detector_posiciones_reference-2026-12-16",
        "fps": 25,
        "filtro_saltos": 5,
        "contexto_s": 0.08,
        "umbral_posicion": 0.3,
        "usar_velocidad": False,
        "rojo_desde": 30,
        "clases": POSICIONES[1:],  # sin yoi
        "ninguna": "ninguna",
        "movimientos": MOVIMIENTOS_21,
        "posicion_de": MOVIMIENTOS_21,
        "articulaciones": ARTICULACIONES,
        "angulos": [
            [11, 13, 15], [12, 14, 16], [13, 11, 23], [14, 12, 24],
            [11, 23, 25], [12, 24, 26], [23, 25, 27], [24, 26, 28]
        ],
        "segmentos": [
            [11, 13], [13, 15], [12, 14], [14, 16],
            [23, 25], [25, 27], [24, 26], [26, 28],
            [27, 31], [28, 32], [11, 12]
        ],
        "extremos": [15, 16, 27, 28],
        "angulos_tipicos": angulos_tipicos,
        "rangos_angulos": rangos_angulos,
        "datos_entrenamiento": datos_movimientos,
        "num_movimientos": 21,
        "kata": "heian_shodan"
    }
    
    return modelo

def main():
    print("=== Entrenamiento de Modelo de Referencia - Heian Shodan ===\n")
    
    # 1. Cargar kimes etiquetados
    print("Cargando kimes etiquetados...")
    kimes = parse_kimes(KIMES_FILE)
    print(f"Kimes encontrados: {len(kimes)}")
    
    # 2. Cargar esqueletos
    print("Cargando esqueletos...")
    esqueletos = cargar_esqueletos(ESQUELETOS_DIR)
    print(f"Esqueletos cargados: {len(esqueletos)}")
    
    # 3. Construir modelo
    print("Construyendo modelo de referencia...")
    modelo = construir_modelo(esqueletos, kimes)
    
    # 4. Guardar modelo
    print(f"Guardando modelo en {OUTPUT_MODEL}")
    Path(OUTPUT_MODEL).parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT_MODEL, 'w', encoding='utf-8') as f:
        json.dump(modelo, f, indent=2, ensure_ascii=False)
    
    print("\n=== Entrenamiento completado ===")
    print(f"Modelo guardado en: {OUTPUT_MODEL}")
    print(f"Movimientos entrenados: {len(modelo['movimientos'])}")
    print(f"Posiciones reconocidas: {len(modelo['clases'])}")
    
    # 5. Generar datos de prueba de paridad
    print("\nGenerando datos de prueba de paridad...")
    # Tomar un esqueleto de referencia como ejemplo
    if esqueletos:
        frame_ref = list(esqueletos.keys())[0]
        kp_ref = esqueletos[frame_ref]
        medidas_ref = extraer_medidas_keypoints(kp_ref)
        
        prueba_paridad = {
            "video": "video_referencia.mp4",
            "T": 1,
            "pred": [POSICIONES.index("yoi") if "yoi" in POSICIONES else 0],
            "prob": [1.0] + [0.0] * len(POSICIONES),
            "movimientos": [],
            "t": [frame_ref / 25.0],
            "mundo": kp_ref.flatten().tolist(),
            "img": kp_ref.flatten().tolist()
        }
        
        # Agregar movimientos de ejemplo
        for i, mov in enumerate(MOVIMIENTOS_21[:3]):
            prueba_paridad["movimientos"].append({
                "numero": i + 1,
                "momento": 0.0,
                "texto": "correcta",
                "problemas": []
            })
        
        Path(OUTPUT_PARITY).parent.mkdir(parents=True, exist_ok=True)
        with open(OUTPUT_PARITY, 'w', encoding='utf-8') as f:
            json.dump(prueba_paridad, f, indent=2, ensure_ascii=False)
        
        print(f"Datos de paridad guardados en: {OUTPUT_PARITY}")

if __name__ == "__main__":
    main()