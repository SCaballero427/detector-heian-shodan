# Supabase: cuentas, grabaciones compartidas y calificaciones

La app guarda en Supabase (plan gratuito) las grabaciones que los seitos deciden compartir y las calificaciones de
los senseis. No hay cuentas: cada teléfono tiene una identidad anónima para Seito y otra para Sensei, que se crean la
primera vez que se elige cada una, con el nombre que escribe la persona. Sin Supabase todo se queda en el teléfono y no
se puede compartir ni calificar.

## Ponerlo en marcha (una vez, unos 10 minutos)

1. **Crea el proyecto.** Entra en https://supabase.com, crea una cuenta y pulsa *New project*.
   - Nombre: el que quieras.
   - *Database password*: genera una y guárdala; la app no la usa.
   - *Region*: la más cercana a quienes usarán la app (p. ej. *East US* para Colombia).
2. **Crea las tablas y los permisos.** En el menú de la izquierda, *SQL Editor* → *New query*. Pega todo
   `supabase/esquema.sql` y pulsa *Run*. Debe decir *Success. No rows returned*. Se puede volver a ejecutar sin
   romper nada (por ejemplo, si cambia el archivo).
3. **Activa el inicio anónimo.** *Authentication* → *Sign In / Providers* → activa *Allow anonymous sign-ins* →
   *Save*. Sin esto la app no puede dar identidad a cada teléfono.
4. **Copia los dos datos que necesita la app.** En *Project Settings* (la rueda dentada):
   - *Data API* (o el botón *Connect* de arriba): la **Project URL**, del estilo `https://abcdefgh.supabase.co`.
   - *API Keys*: la **Publishable key** (`sb_publishable_...`). Si solo ves las *Legacy API keys*, usa la
     **anon public**.
   - **Nunca** la *Secret key* ni la *service_role*: esas saltan todos los permisos y no pueden ir en la app.
5. **Pégalos en `app/js/config.js`**:
   ```js
   supabaseUrl: 'https://abcdefgh.supabase.co',
   supabaseClave: 'sb_publishable_...',
   ```
   La clave publicable puede ir en la app y en git: lo que protege los datos son los permisos de `esquema.sql`.
6. **Prueba en el PC.** Ejecuta `6_servir_app.py`, abre http://localhost:8000, elige Seito y escribe un nombre;
   luego vuelve, elige Sensei y escribe otro.
7. **Rehaz el APK** (Android Studio → ▷ Run) para que el teléfono use la nueva configuración.

## Qué hay en Supabase

| Dónde | Qué guarda |
|---|---|
| *Authentication → Users* | Una identidad anónima por teléfono y rol (sin correo ni contraseña) |
| Tabla `perfiles` | Nombre y rol (`estudiante` = Seito, `profesor` = Sensei) de cada identidad |
| Tabla `grabaciones` | Una fila por grabación compartida: fechas, duración, evaluación automática por movimiento (con sus tramos) y `consentimiento` (hoy siempre «autorización dada antes, fuera de la app») |
| Tabla `calificaciones` | Una fila por profesor y movimiento: nota 1–5, errores, comentario y, si lo corrigió, el tramo (`inicio_s`, `fin_s`) |
| *Storage → grabaciones* | `<id del estudiante>/<id de la grabación>.mp4` o `.webm` (video con la cara pixelada, sin sonido, 480p) y `.json` (esqueleto sin la cara y evaluación) |

Los tiempos de los tramos y del esqueleto están en segundos del video original. En el video subido son
`t + adelanto_video` (está en el `.json`; casi siempre 0).

Quién ve qué lo decide la base de datos, no la app:
- **Seito**: sube y borra solo sus grabaciones; no ve ninguna calificación.
- **Sensei**: ve todas las grabaciones compartidas con el nombre del seito; crea, ve y cambia solo sus
  calificaciones. Cualquiera que tenga la app puede elegir Sensei: por ahora la app solo se envía a personas de
  confianza.
- Si se borra la app o sus datos, ese teléfono pierde su identidad. Lo que ya había compartido se borra a mano desde
  el panel (*Table Editor* → `grabaciones`, y sus archivos en *Storage*).

## Límites del plan gratuito

- 1 GB de archivos: unas 150 grabaciones (cada una ocupa unos 6–7 MB).
- 5 GB al mes de descarga: cada vez que un profesor abre una grabación descarga unos 6–7 MB.
- 500 MB de base de datos: de sobra.
- **El proyecto se pausa tras 7 días sin uso.** Se reactiva desde el panel de Supabase (*Restore project*).

Para ver el uso: *Project Settings → Usage* (o *Organization → Usage*).

## Más adelante

- **Aprobar a los senseis** antes de que vean nada (cuando la app no sea solo para conocidos): ejecuta en el
  *SQL Editor* lo que explica el final de `esquema.sql`. La app ya muestra «Este teléfono aún no está aprobado como
  sensei» a quien no lo esté.
- **Bajar los datos para entrenar**: falta un script que descargue los `.json`, los videos y las calificaciones al
  formato de `datos/esqueletos/` y `datos/videos.csv`. Ese script usaría la *Secret key*, solo en el PC y fuera de
  git.
- **Profesores desde el PC**: la app tiene vista de PC, pero hoy solo se abre con `6_servir_app.py` en este equipo o
  con el APK. Para que un profesor la use desde su propio PC hay que publicarla en un hosting estático gratuito
  (p. ej. Netlify o Cloudflare Pages).
