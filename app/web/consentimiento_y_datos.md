# Recoger datos para mejorar el modelo: qué exige la ley y cómo hacerlo

Revisión hecha el 30-nov-2026 a partir de las fuentes que se citan al final. **No es asesoría legal**: revísalo con un
abogado colombiano antes de publicar la app. **[NV]** = no se pudo verificar en la fuente original. **[!]** = puede
cambiar pronto.

## Resumen para la app

Desde el 4-dic-2026 la app no tiene cuentas: al abrirla se elige Sensei (profesor) o Seito (estudiante), y cada
teléfono tiene en Supabase una identidad anónima para cada uno, con el nombre que escribe la persona la primera vez
(ver `supabase/LEEME.md`). **Desde el 4-dic-2026 la app no tiene política de tratamiento ni pide autorización al
compartir**: solo se envía a personas conocidas que ya dieron su autorización fuera de la app. Lo que sigue describe la
versión anterior y queda como referencia por si algún día se abre a desconocidos. Lo que hacía:

- Todo se analiza en el teléfono. Compartir es **opcional y grabación por grabación**: nada sale del teléfono hasta
  que el estudiante pulsa «Compartir» en una grabación concreta. La app funciona igual sin compartir.
- **Una sola autorización por grabación** cubre las dos cosas: que los profesores la vean y califiquen, y que se use
  para entrenar el modelo. Casilla sin marcar por defecto y texto propio, no mezclado con la política.
- Se sube el video con la cara pixelada, sin sonido y reducido (lado corto de 480 px), y el esqueleto sin los puntos
  de la cara (MediaPipe 0–10). Los profesores ven **el nombre** del estudiante: ya no hay código anónimo.
- Cada grabación pregunta «¿Quién aparece en el video?». Si es un menor, autoriza su madre, padre o representante
  legal (nombre y parentesco quedan guardados con la autorización). **Cambio respecto a la versión 1**: antes el
  video de menores no se compartía nunca; ahora se comparte con esa autorización. Pendiente de revisar con el abogado
  (ver dudas 3 y 4).
- El estudiante no ve las calificaciones de los profesores. Cada profesor ve solo las suyas.
- El estudiante retira y borra cada grabación compartida desde «Mis grabaciones», y borra su nombre (con todo lo
  compartido y sus calificaciones) desde «Mis datos». El profesor también puede borrar lo suyo. Si se borra la app o
  sus datos, ese teléfono pierde su identidad: lo que ya compartió solo se puede borrar desde el panel de Supabase.
- Cada autorización queda guardada con la grabación: texto aceptado, versión, fecha, usos, si es menor y quién
  autoriza, y versión de la app (columna `consentimiento` de la tabla `grabaciones`).
- Quién puede ver qué lo hace cumplir la base de datos (reglas de seguridad por fila en `supabase/esquema.sql`), no
  la app. Por ahora cualquiera que tenga la app puede elegir Sensei y ver las grabaciones compartidas (la app solo se
  envía a personas de confianza); hay que activar la aprobación de profesores antes de abrir la app a desconocidos.

## Estado de la normativa (Colombia)

- Siguen vigentes la **Ley 1581/2012** y el **Decreto 1377/2013** (compilado en el Decreto 1074/2015).
- La reforma va en el **PL 282/2026 Cámara** **[!]**: se radicó el 26-ago-2026 y sigue en comisión. Si se aprueba,
  añadiría tres obligaciones:
  - evaluación de impacto obligatoria;
  - reporte de incidentes en 72 h;
  - consentimiento propio desde los 14 años.
- **Nuevo, el Decreto 0769/2026 de MinTIC** **[!]**, vigente desde el 18-jul-2026. Obliga a quien desarrolla apps o
  sistemas de IA accesibles a menores en Colombia a:
  - verificar la edad de forma proporcional al riesgo;
  - aplicar privacidad desde el diseño y por defecto;
  - hacer debida diligencia;
  - enviar un informe semestral a MinTIC.
  Se aplica según el riesgo y la capacidad de cada actor.
- **Cómo se clasifican los datos:**
  - **Video con la cara:** es dato personal. Para la SIC (Concepto 17-299565) es biométrico y sensible cuando se
    trata con medios que permiten identificar a la persona.
  - **Puntos del cuerpo:** son dato personal si van ligados a un usuario o a un dispositivo. No hay doctrina de la SIC
    sobre ellos.
  - **Recomendación:** tratar los dos como sensibles. Como compartir es voluntario, pedir autorización explícita no
    cuesta nada.

## Qué debe hacer la app

- [ ] **Apagado por defecto.** Ninguna función puede depender de que el usuario comparta datos sensibles (D1377
  art. 6). Lo mismo piden las normas de Apple (5.1.1 y 5.1.2).
- [ ] **Pedir la autorización antes de la primera subida**, en una pantalla propia y no solo en la política (D1377
  art. 5; Ley 1581 art. 9; norma de Google «Prominent Disclosure»).
- [ ] **Dos interruptores separados**, sin mezclarlos con los términos de uso.
- [ ] **Acción afirmativa.** Nunca una casilla ya marcada. Callar o cerrar el aviso no cuenta como aceptar (D1377
  art. 7).
- [ ] **Video, en cada grabación:**
  - vista previa y opción de recortarlo;
  - difuminar la cara en el teléfono;
  - quitar el audio y los metadatos (como la ubicación);
  - confirmar «Enviar este video».
  La base es la minimización de datos (Circular SIC 002/2024; D1377 art. 4).
- [ ] **Puntos del cuerpo:** sin los de la cara, con código anónimo y con rango de edad.
- [ ] **Pregunta de edad neutral.** Si es menor, pasar al flujo del tutor.
- [ ] **Pantalla «Mis datos»:** ver lo enviado, borrarlo y retirar el permiso (D1377 art. 9).
- [ ] **Si algún día hay cuentas:** borrar la cuenta desde la app (Apple 5.1.1(v)) y también desde un enlace web
  (Google).
- [ ] **Cámara:** pedir el permiso solo al ir a grabar, explicando para qué se usa.
- [ ] **Política de tratamiento** enlazada dentro de la app.

## Qué debe hacer el responsable, fuera de la app

- [ ] **Política de Tratamiento** publicada en una dirección web, no en un PDF. Debe incluir (D1377 art. 13):
  identificación y contacto, tratamiento y finalidad, derechos, área que atiende, procedimiento y vigencia.
- [ ] **Aviso de privacidad** (D1377 arts. 14–16).
- [ ] **Registro de cada autorización**, con copia si la piden (Ley 1581 art. 12 parágrafo y art. 17; D1377 art. 8).
- [ ] **Canal para consultas y reclamos** (Ley 1581 arts. 14–15):
  - consultas: 10 días hábiles, ampliables 5;
  - reclamos: 15 días hábiles, ampliables 8.
- [ ] **Proveedor en la nube:** contrato de transmisión con el proveedor como encargado (D1377 arts. 24–25).
  - EE. UU. y la UE están en la lista de países con nivel adecuado de la SIC (Circular 005/2017).
  - Cláusulas modelo de la SIC: Circular 003/2025 **[NV]**.
- [ ] **RNBD:** no aplica a personas naturales ni a sociedades con activos de hasta 100.000 UVT (Decreto 090/2018).
- [ ] **Estudio de impacto de privacidad, antes de construir.** Menores y video son alto riesgo (Circular SIC
  002/2024, instrucción IV).
- [ ] **Retención:** fijar plazos y borrar al cumplir la finalidad, por ejemplo el video crudo tras sacar el esqueleto
  (D1377 art. 11).
- [ ] **Seguridad:**
  - cifrado al enviar y al guardar;
  - el mínimo acceso posible;
  - registro de accesos;
  - avisar a la SIC de los incidentes (Ley 1581 art. 17 lit. n).
- [ ] **Menores:** documentar la debida diligencia y el informe semestral del Decreto 0769/2026 **[!]**.

## Lo mínimo que debe decir la solicitud de autorización

- Quién es el responsable: nombre, dirección o correo y teléfono (Ley 1581 art. 12).
- Qué datos exactamente: (a) puntos del cuerpo y puntuaciones, sin imagen; (b) video con cara, entorno y audio.
- Cuáles son sensibles, que autorizar es **voluntario** y que no hacerlo no limita la app.
- Para qué: entrenar y evaluar el modelo, sin identificar a nadie, sin publicidad y sin venta. Publicar un conjunto de
  datos necesitaría otra autorización.
- Proveedor y país donde se guardan, quién accede y durante cuánto tiempo.
- Derechos y cómo ejercerlos:
  - conocer, actualizar y rectificar;
  - pedir prueba de la autorización;
  - quejarse ante la SIC;
  - revocar la autorización y pedir que se borren los datos.
  El acceso es gratuito.
- Cómo revocar desde la app y qué pasa con los modelos ya entrenados.
- Enlace a la política y cómo se avisarán los cambios.
- Si es menor: que autoriza su representante legal y que se escuchó al menor (D1377 art. 12).

## Menores de edad

- **Colombia:** solo se pueden tratar sus datos si responde a su interés superior. Autoriza su representante legal
  después de escuchar al menor (Ley 1581 art. 7; Sentencia C-748/2011; D1377 art. 12).
  - Hoy no hay una edad propia de consentimiento digital. Serían 14 años si se aprueba el PL 282/2026 **[!]**.
- **Flujo propuesto:**
  - pantalla para el tutor con nombre, parentesco y correo, y confirmación por correo;
  - explicación sencilla para el menor;
  - el menor también acepta.
- **España:** los menores de 14 necesitan autorización de sus padres (LOPDGDD art. 7).

## Tiendas de apps

- **Google Play:**
  - Aviso destacado y aceptación expresa antes de recoger datos.
  - En el formulario «Data safety» se declara lo que se sube por opción del usuario, marcado como «optional». Lo que
    solo se procesa en el teléfono no se declara.
  - Si el público incluye niños, aplica la política de Familias.
- **Apple:**
  - 5.1.1: política de privacidad, consentimiento, retirada fácil y minimización.
  - 5.1.2(i): permiso explícito antes de compartir datos con terceros, incluidas IA de terceros.
  - 5.1.4: reglas para fotos o videos de menores.
  - Etiquetas de privacidad: lo que se sube se declara como «Photos or Videos» y «Fitness/Other».

## UE / España (resumen)

- **Consentimiento:** debe ser demostrable, separado y revocable (RGPD arts. 6.1.a y 7). En España la edad para dar
  el consentimiento es 14 años.
- **Datos biométricos:** imágenes y puntos del cuerpo solo cuentan como biométricos si se usan para identificar a
  alguien (art. 9).
- **Evaluación de impacto (EIPD):** conviene hacerla (datos de menores de 14).
- **Representante en la UE:** probablemente hace falta si el responsable no tiene sede allí (art. 27).

## Dudas para el abogado

1. ¿Los puntos del cuerpo sin imagen son dato biométrico o sensible en Colombia? La SIC menciona la forma de andar
   como rasgo biométrico.
2. ¿Una casilla en la app vale como autorización «escrita» para datos sensibles (Ley 527/1999)? **[NV]**
3. ¿Cómo verificar quién es el tutor y cómo documentar que se escuchó al menor?
4. ¿Entrenar con video de menores cumple el test de interés superior?
5. ¿Qué efecto tiene retirar la autorización sobre modelos ya entrenados?
6. ¿Obliga a un desarrollador pequeño el informe semestral del Decreto 0769/2026?
7. ¿Qué hacer con otras personas que salgan en el video, como otros alumnos del dojo?
8. ¿El responsable será una persona natural o una sociedad?
9. ¿Qué exigen otros países de Latinoamérica? Por ejemplo, Chile (Ley 21.719) **[NV]**.
10. Los profesores ven el nombre y el video del estudiante: ¿hace falta un acuerdo de confidencialidad con ellos o
    tratarlos como encargados?
11. Supabase guarda los datos en la región elegida al crear el proyecto (p. ej. EE. UU.): ¿basta su DPA como
    contrato de transmisión?

## Fuentes

- Ley 1581/2012: https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981
- Decreto 1377/2013: https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=53646
- SIC Concepto 17-299565: https://enlegislacion.com/files/susc/cdj/doct/sic_299565_17.pdf
- SIC Circular 002/2024 (IA): https://cancilleria.gov.co/normograma/compilacion/docs/circular_superindustria_0002_2024.htm
- SIC Circular 005/2017: https://cancilleria.gov.co/normograma/compilacion/docs/circular_superindustria_0005_2017.htm
- SIC Circular 003/2025: https://sedeelectronica.sic.gov.co/sites/default/files/normativa/Circular%20Externa%20003%20de%202025.pdf
- Decreto 090/2018: https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=85039
- Decreto 0769/2026: https://normograma.mintic.gov.co/mintic/compilacion/docs/decreto_0769_2026.htm
- PL 282/2026C: https://www.camara.gov.co/proteccion-de-datos-personales/
- Google Play User Data: https://support.google.com/googleplay/android-developer/answer/10144311
- Google Play Data safety: https://support.google.com/googleplay/android-developer/answer/10787469
- Google Play Families: https://support.google.com/googleplay/android-developer/answer/9893335
- Apple App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- Apple App Privacy Details: https://developer.apple.com/app-store/app-privacy-details/
- RGPD: https://eur-lex.europa.eu/eli/reg/2016/679/oj
- LOPDGDD art. 7: https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673#a7
- AEPD lista EIPD: https://www.aepd.es/documento/listas-dpia-es-35-4.pdf
- Sentencia C-748/2011: https://www.corteconstitucional.gov.co/relatoria/2011/C-748-11.htm
