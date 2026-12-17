# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Detector Heian Shodan** is a karate kata analysis application that evaluates Heian Shodan (a 21-movement Shotokan karate kata). It uses MediaPipe Pose Landmarker for skeleton detection and a custom gradient-boosted decision tree model to recognize positions and evaluate joint angles against reference data from expert practitioners.

The project has two delivery formats:
- **Web app** (`app/web/`) — runs in browser (desktop and mobile), can be served locally
- **Android app** (`app/android/`) — wraps the web app in a WebView with native camera/audio permissions

Data for training the model lives in `datos/` (NPZ skeleton files and CSV kime annotations).

---

## Architecture

### Web App Structure (`app/web/`)

```
app/web/
├── index.html              # Single-page app with 15+ screens (sections)
├── estilos.css             # All styling
├── manifest.webmanifest    # PWA manifest
├── js/
│   ├── app.js              # Entry point, imports all screen modules
│   ├── modelo.js           # Core ML inference (model loading, skeleton prep, angle calc, evaluation)
│   ├── kata.js             # Heian Shodan movement metadata (names, joint descriptions)
│   ├── almacen.js          # IndexedDB (recordings) + localStorage (settings, consent)
│   ├── nube.js             # Supabase client (auth, recordings, grades)
│   ├── pose.js             # MediaPipe Pose Landmarker wrapper
│   ├── camara.js           # Camera handling, MediaRecorder, simulation for testing
│   ├── guia.js             # Real-time pose guidance (yoi detection, alignment)
│   ├── voz.js              # Text-to-speech (Web Speech API + Android TTS bridge)
│   ├── analisis.js         # Video file analysis pipeline
│   ├── navegacion.js       # Screen transitions
│   ├── estado.js           # Shared state (model, user profile, role, exercise)
│   ├── config.js           # Version + Supabase credentials
│   ├── subidas.js          # Upload queue with progress
│   ├── dialogo.js          # Modal dialogs
│   ├── util.js             # Helpers (DOM, time formatting, etc.)
│   ├── prueba.js           # Parity test vs Python model
│   ├── compartor.js        # Share sheet (Web Share API)
│   └── pantallas/          # One module per screen (enter/exit logic + buttons)
├── modelo/
│   ├── detector.json       # Exported ML model (~480KB, base64-encoded trees)
│   ├── pose_landmarker_full.task  # MediaPipe model bundle
│   └── prueba_paridad.json # Test vectors for JS/Python parity
└── vendor/
    ├── mediapipe/          # MediaPipe vision bundle + WASM
    └── supabase/           # Supabase JS client (bundled)
```

### Android App (`app/android/`)

- **MainActivity.kt** — WebView hosting `app/web/` from `assets/`, exposes `window.AppAndroid` JS interface for:
  - Camera permission handling
  - System TTS (Spanish, offline-preferred)
  - Wake lock (keep screen on)
  - Forced landscape during camera use
  - File picker for "Analizar un video"
  - Back button handling
- Gradle Kotlin DSL, minSdk 28, targetSdk 36
- Web assets served from `https://appassets.androidplatform.net` (internal, no network)

### Model (`app/web/modelo/detector.json`)

Exported from Python (`5_exportar_modelo_app.py`). Contains:
- Gradient-boosted trees (portero: "is there a pose?" + experto: "which pose?")
- 10 pose classes + "ninguna"
- 21 movement → position mapping
- 8 joint angle definitions (MediaPipe landmark indices)
- Typical angles per position + allowed ranges
- Feature engineering: 53 measurements per frame (segment vectors, angles, extremes in torso frame)
- Temporal context: ±`contexto_s` frames (default 0.08s @ 25fps = 2 frames each side)

---

## Key Data Flows

### Recording & Evaluation (Camera)

1. **Setup screens** (`p-espacio`, `p-telefono`) → user positions phone
2. **Camera screen** (`p-camara`):
   - `camara_vista.js` + `camara_nivel.js` + `camara_marca.js` → alignment checks
   - `camara_kata.js` → waits for *yoi* (ready stance), 3-2-1 countdown, records via `MediaRecorder`
   - `guia.js` → real-time pose feedback (voice + visual)
3. **Finish screen** (`p-fin`) → `fin.js` calls `modelo.evaluar()` on recorded frames
4. **Result screen** (`p-resultado`) → shows score, per-movement grades, error details
5. **Repetition screen** (`p-repeticion`) → video playback with skeleton overlay

### Video File Analysis (`p-analizar`)

`analizar.js` → loads video, runs MediaPipe frame-by-frame (offscreen), calls `modelo.evaluar()`.

### Supabase Sync (Optional)

- Anonymous auth per role (Seito / Sensei)
- Seito: uploads recording (video + analysis JSON) → appears in Sensei list
- Sensei: grades each movement (1–5), adds errors/comments, can correct time segments
- RLS policies enforce: Seito sees only own; Sensei sees all shared + own grades

---

## Development Commands

### Run Web App Locally

```bash
cd app
python servir_app.py
# PC: http://localhost:8000
# Phone (same Wi-Fi): https://<PC-IP>:8443 (accept self-signed cert)
```

The script auto-generates a TLS cert for the phone. First run requires `openssl` (from Git for Windows).

### Test Model Parity (JS vs Python)

Open `http://localhost:8000/prueba.html` — runs test vectors from `modelo/prueba_paridad.json` and compares JS `modelo.js` output to Python reference.

### Android Build

```bash
cd app/android
./gradlew assembleDebug
# Or open in Android Studio and Run ▷
```

The web assets are packaged from `../web` via `assets.srcDir` in `app/build.gradle.kts` — changes to `app/web/` reflect immediately on rebuild.

### Deploy to Production (Cloudflare Pages)

```bash
git add .
git commit -m "descripción del cambio"
git push origin main
# Cloudflare Pages auto-deploys in ~1-2 minutes
```

- **Production URL**: https://evaluacion-katas-karate.pages.dev
- **Sensei direct link**: https://evaluacion-katas-karate.pages.dev/?sensei
- Cloudflare root directory is set to `app/web/`, so only web files are deployed.
- Monitor deployments at https://dash.cloudflare.com/ → Workers & Pages → Deployments

### Python ML Pipeline (model retraining)

Jupyter notebooks run in sequence; `herramientas/` is a local package imported by all of them:

```
1_extraer_esqueleto.ipynb   → videos → MediaPipe skeletons → datos/esqueletos/*.npz
2_etiquetar.ipynb           → label kime frames → datos/kime/*.csv  (also: 2_ventana_etiquetado.py GUI)
3_entrenar.ipynb            → train gradient-boosted model → modelos/detector_posiciones.joblib
4_probar_video.ipynb        → evaluate a video against the trained model
5_exportar_modelo_app.py    → export model to app/web/modelo/detector.json
```

Install Python deps: `pip install -r requirements.txt`

---

## Important Files to Know

| File | Purpose |
|------|---------|
| `app/web/js/modelo.js` | All ML inference: skeleton prep, angle calc, tree evaluation, movement detection, scoring |
| `app/web/js/kata.js` | Human-readable movement names, joint descriptions, drawing helpers |
| `app/web/js/almacen.js` | IndexedDB (recordings) + localStorage (settings, consent) |
| `app/web/js/nube.js` | Supabase client: auth, upload, grading, RLS-aware queries |
| `app/web/js/pose.js` | MediaPipe PoseLandmarker wrapper (GPU→CPU fallback) |
| `app/web/js/camara.js` | Camera stream, MediaRecorder, test video simulation |
| `app/web/js/guia.js` | Real-time *yoi* detection, alignment checks, voice cues |
| `app/web/js/analisis.js` | Video file → frames → MediaPipe → evaluation pipeline |
| `app/web/js/estado.js` | Shared singleton state: `M` (model), `PERFIL`, `ROL`, `EJERCICIO` |
| `app/web/js/pantallas/*.js` | Screen lifecycle (enter/exit) + button bindings |
| `app/android/app/src/main/java/com/example/kata/MainActivity.kt` | WebView host + native bridges |

---

## Model Details (for modifications)

The model in `modelo.js` replicates Python exactly:

- **Input**: Raw MediaPipe frames (33 landmarks × 3 = 99 values, world + image coords)
- **Preprocessing**: Resample to 25fps grid, median filter (jump removal), 3-frame moving average
- **Features**: 53 per frame (segment unit vectors in torso frame, 8 joint angles normalized, 4 extremities relative to hips)
- **Temporal context**: Current + `contexto` frames before/after (default 2 each side = 159 features)
- **Portero** (gate): Binary classifier "person in frame?" (logistic on tree output)
- **Experto**: 10-class classifier over poses (softmax on tree outputs)
- **Smoothing**: 5-frame moving average on probabilities
- **Segment detection**: Contiguous runs of same pose ≥ 0.12s
- **Movement assignment**: Sequential match to 21 expected positions (allows 1 skip)
- **Kime frame**: Highest-probability frame within detected segment
- **Scoring**: Per-movement angle deviation vs. expert ranges → `bien` (100), `una` (60), `varias` (30), `no` (0)
- **Final score**: Mean of 21 movements

To update the model: retrain in Python, run `5_exportar_modelo_app.py`, replace `detector.json`, verify with `prueba.html`.

---

## Supabase Setup (if enabling cloud)

See `app/supabase/LEEME.md` for full steps. Summary:

1. Create Supabase project
2. Run `supabase/esquema.sql` in SQL Editor
3. Enable **Anonymous sign-ins** (Auth → Providers)
4. Copy **Project URL** and **Publishable key** to `app/web/js/config.js`
5. Rebuild Android app

---

## Testing Checklist

- **Model parity**: `prueba.html` shows "OK" for all test vectors
- **Camera flow**: yoi detection → countdown → recording → evaluation → result
- **Video analysis**: Pick a test video → analyze → result matches camera flow
- **Supabase**: Seito upload → Sensei sees it → grade → Seito sees grade
- **Android**: APK installs, camera permission works, TTS speaks, landscape locks during recording
- **PWA**: `manifest.webmanifest` valid, works offline (except Supabase)

---

## Notes for Future Work

- **Model retraining**: Data in `datos/esqueletos/*.npz` (skeletons) + `datos/kime/*.csv` (kime timestamps). Python pipeline in repo root (not included here).
- **New katas**: Add movement list to model export, update `kata.js` `TECNICA` map and `posicion_de` in model JSON.
- **Grading export**: `LEEME.md` mentions a future script to download `.json` + videos + grades for retraining.
- **Teacher approval**: `esquema.sql` has commented section for `aprobado` flag on Sensei profiles.