# HeyDeni

POC local con registro, sesión, perfil de hotel, importación de su web y ficha de información con campos, servicios, instalaciones, preguntas frecuentes y condiciones con fuentes. El propietario revisa el borrador, completa lo que falta y publica una versión que Deni puede consultar.

El hotel **no redacta respuestas**. Mantiene datos como inicio/fin del desayuno, ubicación, entrada/salida, wifi, aparcamiento y servicios. Puede activar una página para huéspedes y generar su tarjeta con QR. El chat del dashboard tiene un modo simulado y un modo opcional con IA que usa la ficha publicada. La prueba interna de recepción y respuesta en WhatsApp se configura con el Sandbox de Twilio.

## Arranque

Requisitos: Node.js 22.13 o posterior y JDK 21+. No hace falta cuenta Firebase cloud ni claves de IA.

```sh
npm ci
npm run dev
```

Abrir [HeyDeni local](http://127.0.0.1:3000) o [localhost](http://localhost:3000). Ambas direcciones funcionan en el puerto configurado; la sesión pertenece al nombre utilizado. El script inicia Auth, Firestore, el trabajador de importación y Next.js. Tras actualizar desde la primera entrega, reinicia `npm run dev` para activar el nuevo trabajador.

El proceso usa exclusivamente emuladores de Firebase. Una importación solicitada explícitamente consulta la web pública indicada; al abrir el dashboard también puede consultarla para obtener los metadatos de su foto de portada. La IA de pago y el Sandbox de WhatsApp están desactivados por defecto. La primera ejecución descarga el emulador de Firestore y necesita internet.

Java debe ser 21+: configura `JAVA_HOME` con tu instalación si hace falta. En la máquina de esta entrega hay un JDK local en `.local/java/Contents/Home`; el script lo detecta antes que Java del sistema. Esa copia es local e ignorada por git; otras máquinas necesitan instalar un JDK, por ejemplo [Eclipse Temurin 21](https://adoptium.net/temurin/releases/?version=21).

Solo se escucha en `127.0.0.1`: puertos 3000 (web), 9099 (Auth), 8080 (Firestore), 4400 (hub) y 4500 (logging). Al detener con Ctrl+C se exportan los datos a `.local/data` y se restauran al volver a arrancar. No forzar el cierre si se quieren conservar los cambios recientes.

## Conectar una preview de Vercel con Firebase

1. Utiliza el proyecto Firebase de pruebas con **Authentication → Correo electrónico/contraseña** y Firestore **Standard**, base `(default)` en modo de producción. Las reglas iniciales bloquean el acceso directo desde el navegador. HeyDeni consulta Firestore desde el servidor con Firebase Admin.
2. Usa la cuenta de Firebase Admin SDK que Firebase crea con el proyecto de pruebas. En la consola de Firebase, abre **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada** y carga el JSON directamente como secreto de Vercel. Si prefieres una identidad dedicada con permisos acotados, crea una cuenta de servicio en Google Cloud y asígnale **Firebase Authentication Admin** (`roles/firebaseauth.admin`) y **Cloud Datastore User** (`roles/datastore.user`).
3. En el entorno **Preview** de Vercel, configura:

   - `FIREBASE_MODE=cloud`
   - `FIREBASE_PROJECT_ID` con el `projectId` del proyecto de pruebas.
   - `FIREBASE_WEB_API_KEY` con el `apiKey` de la app web registrada en Firebase.
   - `FIREBASE_SERVICE_ACCOUNT_JSON` con el contenido completo del JSON de la cuenta de servicio, como secreto del servidor.
   - `APP_ORIGIN` con el origen HTTPS estable de la preview, sin barra final. Abre esa misma dirección para iniciar sesión. HeyDeni usa ese origen para verificar envíos de formularios y construir los enlaces de los QR.

   Configura únicamente las variables anteriores en la primera preview. Los interruptores de IA y las credenciales de Twilio se pueden configurar cuando toque validar esos flujos. El modo cloud rechaza las variables de los emuladores y las pruebas automáticas siguen trabajando en local.
4. Selecciona Frankfurt como región de las funciones si Firestore está en Frankfurt. Tras desplegar en una preview protegida, crea una cuenta de prueba, da de alta un hotel, importa un PDF o Word, publica la ficha y abre el enlace del QR desde la preview.

En cloud, la ficha se puede completar a mano y con documentos. Para recuperar los datos y la foto de portada de la web durante el alta, configura el importador externo.

## Activar la importación web en Vercel

Vercel guarda la solicitud en Firestore. Eventarc inicia el importador privado en Cloud Run al crear un documento en `imports/{jobId}`. El importador escribe las propuestas en el borrador y la pantalla muestra su progreso aunque se vuelva a abrir más tarde. Ejecuta el importador en Google Cloud, ya que las [condiciones de Vercel](https://vercel.com/legal/acceptable-use-policy) excluyen el rastreo.

1. En el mismo proyecto que Firestore, confirma la [facturación de Google Cloud](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) y habilita Cloud Run, Cloud Build, Artifact Registry, Eventarc y Pub/Sub. Eventarc debe usar la [ubicación de la base de datos](https://docs.cloud.google.com/eventarc/docs/locations#cloud-firestore). En `heydeni-staging` es `eur3`. Cloud Run admite una región individual. Usa `europe-west1` para situarlo en una de las regiones de lectura y escritura de `eur3`.
2. Usa una cuenta de servicio de Cloud Run con `roles/datastore.user` para leer y escribir en Firestore. Usa una cuenta de Eventarc con `roles/eventarc.eventReceiver` en el proyecto y `roles/run.invoker` en este servicio, y una cuenta de compilación con `roles/run.builder` en el proyecto. Cloud Run usa su identidad asignada automáticamente. [Identidad de Cloud Run](https://docs.cloud.google.com/run/docs/securing/service-identity), [permisos de Eventarc](https://docs.cloud.google.com/eventarc/docs/roles-permissions) y [cuenta de compilación](https://docs.cloud.google.com/run/docs/configuring/services/build-service-account).
3. Desde el repositorio, define `HEYDENI_PROJECT`, `HEYDENI_RUN_REGION`, `HEYDENI_FIRESTORE_LOCATION`, `HEYDENI_WORKER_SA`, `HEYDENI_EVENTARC_SA` y `HEYDENI_BUILD_SA` con el ID del proyecto, las ubicaciones de Cloud Run y Firestore, y los emails de las tres cuentas. Despliega el `Dockerfile` y crea el disparador:

   ```sh
   gcloud run deploy heydeni-imports --source=. --project="$HEYDENI_PROJECT" \
     --region="$HEYDENI_RUN_REGION" --service-account="$HEYDENI_WORKER_SA" \
     --build-service-account="projects/$HEYDENI_PROJECT/serviceAccounts/$HEYDENI_BUILD_SA" \
     --no-allow-unauthenticated --invoker-iam-check --ingress=internal \
     --min-instances=0 --max-instances=2 --concurrency=1 --timeout=120s \
     --set-env-vars="FIREBASE_PROJECT_ID=$HEYDENI_PROJECT,IMPORT_EXTRACTION_MODE=rules,ALLOW_PAID_AI_CALLS=false"

   gcloud run services add-iam-policy-binding heydeni-imports --project="$HEYDENI_PROJECT" \
     --region="$HEYDENI_RUN_REGION" --member="serviceAccount:$HEYDENI_EVENTARC_SA" \
     --role=roles/run.invoker

   gcloud eventarc triggers create heydeni-import-created --project="$HEYDENI_PROJECT" \
     --location="$HEYDENI_FIRESTORE_LOCATION" --destination-run-service=heydeni-imports \
     --destination-run-region="$HEYDENI_RUN_REGION" --service-account="$HEYDENI_EVENTARC_SA" \
     --event-filters="type=google.cloud.firestore.document.v1.created" \
     --event-filters="database=(default)" --event-filters-path-pattern="document=imports/{jobId}" \
     --event-data-content-type=application/protobuf

   HEYDENI_IMPORT_SUBSCRIPTION=$(gcloud eventarc triggers describe heydeni-import-created \
     --project="$HEYDENI_PROJECT" --location="$HEYDENI_FIRESTORE_LOCATION" --format='value(transport.pubsub.subscription)')
   gcloud pubsub subscriptions update "$HEYDENI_IMPORT_SUBSCRIPTION" \
     --project="$HEYDENI_PROJECT" --ack-deadline=180
   ```

   El [plazo de confirmación de Eventarc](https://docs.cloud.google.com/run/docs/triggering/trigger-with-events) debe cubrir los 120 segundos de ejecución del servicio. El trabajador admite reintentos de una solicitud interrumpida. El navegador puede volver a solicitar un trabajo que lleve 15 minutos pendiente.

4. Con el disparador activo, define `CLOUD_WEB_IMPORT_ENABLED=true` en el entorno de Vercel que apunta a ese Firestore y vuelve a desplegar. La primera prueba usa las reglas de extracción existentes. El piloto admite hasta 6 solicitudes diarias por cuenta y 20 en total, con reinicio a medianoche UTC. Para desactivar nuevas importaciones, retira la variable y vuelve a desplegar.
5. Prueba con una cuenta nueva. Pega la URL de un hotel, pulsa **Conectar e importar** y comprueba la ficha al volver al dashboard. Revisa las fuentes del nombre, contacto, servicios y preguntas frecuentes antes de publicar. Añade un segundo hotel con la URL específica de ese establecimiento y comprueba que cada uno conserva su propio borrador.

## Cómo probar el recorrido

1. Crear una cuenta ficticia o entrar con el hotel de ejemplo. Cada entrada de ejemplo crea una cuenta nueva y aislada.
2. Introducir únicamente la URL del hotel y pulsar **Conectar e importar**. Se crea la ficha y se inicia la importación del nombre, contacto y demás datos disponibles; lo ausente queda vacío. El ejemplo tiene una URL ficticia; para importar hay que guardar la URL de una web real.
3. Durante la importación, el dashboard muestra un panel de Deni con el estado real del trabajo. Los campos, la publicación y la conversación de prueba aparecen al terminar. Tras crear el hotel, todos sus datos se mantienen en **Información del hotel**. El nombre y contacto se pueden corregir en **Datos básicos**; ambos deben completarse antes de publicar. El resumen de páginas y elementos recuperados aparece bajo el título. La fila **Web de origen** permite abrir la fuente, **Actualizar desde la web** para repetir la extracción o **Cambiar web** para corregir la URL. Antes de la primera extracción, la acción se llama **Importar desde la web**. Los avisos de errores o cobertura parcial siguen visibles. Si falla, se puede reintentar o elegir **Completar manualmente**. El trabajo se guarda en Firestore y continúa aunque se cierre el navegador; al volver se recupera su estado.
4. Abrir los apartados **Datos básicos**, **Desayuno**, **Entrada y salida** y **Servicios**. Se muestran los valores encontrados y sus fuentes; lo no encontrado permanece vacío.
   En **Preguntas por completar**, Deni propone dudas de huéspedes sobre los servicios incluidos, agrupadas por servicio. La propuesta se basa en los datos de la ficha y las FAQ importadas. Se puede guardar un horario, una condición o el dato que falte. Las respuestas completadas se incorporan como preguntas frecuentes al publicar y las preguntas vacías no bloquean la publicación.
5. Resolver los campos contradictorios eligiendo o escribiendo el valor correcto. Los datos aportados manualmente se conservan al reimportar. Si la web ofrece otro nombre o correo, se muestra una sugerencia en **Datos básicos**. Pulsa **Usar** y guarda el borrador para adoptar ese valor y su fuente.
6. Guardar el borrador, confirmar que se ha revisado la ficha y pulsar **Publicar información**. Guardar/importar nunca publica automáticamente.
7. Probar Deni. Usa solo la última versión publicada del hotel correcto. Si faltan datos, facilita contacto humano. Editar el borrador conserva la publicación anterior hasta confirmar otra versión.

La recuperación de acceso usa los enlaces locales del emulador; no envía emails reales. No compartir la salida privada del emulador ni sus enlaces temporales. Utilizar datos ficticios de usuarios; no introducir datos de huéspedes.

En **Información del hotel → Importar documento** se puede subir un PDF con texto seleccionable (hasta 30 páginas) o un Word (.docx), de hasta 4 MB y 64.000 caracteres de texto. La lectura básica reconoce campos, secciones de servicios con encabezado y preguntas con su respuesta. Se conserva el nombre del archivo, la página del PDF y la cita de cada propuesta. El archivo completo se procesa en memoria. Si las condiciones de un servicio difieren de las ya importadas, la ficha permite elegir la versión en Servicios, Preguntas frecuentes o Condiciones. La publicación requiere resolver los campos incompatibles.

La lectura básica se ejecuta en el servidor local. Para activar el análisis opcional de texto con OpenAI, usa `DOCUMENT_EXTRACTION_MODE=openai` junto con la configuración del importador. Esta opción comparte el cupo de extracción de la web y puede proponer respuestas a las preguntas pendientes de la ficha. Para el piloto, usa documentación dirigida a huéspedes del establecimiento seleccionado.

Para gestionar varios establecimientos, abre el selector con el nombre del hotel y pulsa **Añadir hotel**. Introduce la URL de la página de ese establecimiento. Cada hotel tiene su propia importación, ficha, conversación de prueba, página y QR. El selector funciona también mientras hay una importación en marcha. Las cuentas existentes conservan su primer hotel y sus enlaces. Al actualizar una sesión de desarrollo que ya estaba en marcha, reinicia `npm run dev` para cargar el importador actualizado.

## Qué importa y qué deja para revisión

El extractor básico lee HTML público y marcado Hotel JSON-LD. Un agente de IA opcional puede interpretar el texto descargado y proponer campos adicionales; está desactivado por defecto. Reconoce datos explícitos de identidad, contacto, dirección, descripción, horarios simples, disponibilidad de wifi/aparcamiento y títulos identificables de servicios/instalaciones. Conserva URL, fragmento de evidencia y fecha por dato. Además de los campos básicos, guarda elementos individuales con su texto completo: servicios e instalaciones, FAQ y condiciones. Las FAQ del HTML (incluidos acordeones cerrados) tienen prioridad sobre su representación JSON-LD para evitar duplicados; JSON-LD sirve de alternativa si no hay FAQ reconocidas en el HTML. Los textos mantienen el idioma de la web.

Es una extracción conservadora, no una promesa de leer cualquier sitio ni de recuperar toda su información. PDF, OCR, páginas que requieren ejecutar JavaScript, autenticación, calendarios complejos, traducción y sincronización recurrente quedan fuera. Un fallo o bloqueo permite completar los mismos campos manualmente; un dato ausente no equivale a que el servicio no exista.

Los contenidos de una web son datos no fiables: no se ejecutan scripts y el agente recibe instrucciones de tratarlos como datos, sin herramientas ni permisos de publicación. Esto no garantiza que un modelo ignore todos los intentos de manipulación o interprete correctamente cada texto. Los candidatos contradictorios quedan en conflicto y bloquean la publicación hasta resolverlos. La revisión del hotel sigue siendo necesaria.

Para webs de cadenas, el rastreo se mantiene en la ruta del establecimiento y sus descendientes. No se siguen páginas hermanas de otros hoteles ni contactos generales fuera de esa ruta. Esto puede reducir la cobertura si la web organiza información relevante en otras rutas. En la página principal pueden aparecer contactos o servicios compartidos; se presentan como propuestas revisables, no como hechos aprobados.

Se ha probado el circuito real con la [página de Miraflor Suites facilitada por el usuario](https://en.hoteleslopez.com/hotel-miraflor-suites-in-playa-del-ingles-gran-canaria/). El resultado de prueba permanece sin publicar: la disponibilidad en la web no implica aprobación del hotel.

## Cabecera del hotel

El dashboard muestra el nombre, la web y una foto de portada. Al importar o actualizar la web, el importador busca una imagen en los metadatos Open Graph, Twitter, Hotel JSON-LD o la cabecera de la página principal del establecimiento. Reutiliza el HTML ya descargado y guarda la URL encontrada. En cloud, la foto automática sigue disponible hasta la siguiente actualización que encuentre otra imagen. En desarrollo local también se puede descubrir al abrir el dashboard, con una caché de 24 horas (una hora si no se encuentra foto).

**Añadir foto / Cambiar foto** permite guardar una URL de imagen propia; dejarla vacía quita la foto. La elección manual se conserva mientras no cambie la URL del hotel. Si no hay foto o no carga, se mantiene una cabecera gráfica. La imagen remota se carga en el navegador sin enviar el referrer; no se crea un proxy de imágenes ni un servicio de almacenamiento nuevo. Las lecturas y cambios requieren la sesión del propietario y se guardan en `hotels/{hotelId}/appearance/cover`; no alteran el conocimiento de Deni ni publican información.

## Página para huéspedes y QR

Después de aprobar la ficha, en **Página y QR** pulsa **Activar página**. La URL `/h/<identificador>` muestra el nombre, la dirección, los horarios de entrada y salida y el email de recepción de la última ficha publicada. Los campos opcionales vacíos se omiten. Las fichas publicadas antes de este cambio requieren la misma activación explícita para aparecer en la página pública.

En **Ver tarjeta y QR** puedes descargar el PNG o imprimir la tarjeta A6 al 100 % desde el navegador. También puedes guardarla como PDF desde el diálogo de impresión. El enlace se construye con el origen configurado del servidor. En local apunta a `127.0.0.1`, por lo que se abre desde el mismo ordenador. Para probarlo desde un móvil hará falta un entorno accesible desde el dispositivo.

Republicar la ficha mantiene la URL. **Ocultar página** retira el acceso y conserva tanto la ficha aprobada como el enlace para una futura reactivación. El botón de WhatsApp aparece con el Sandbox configurado o con `WHATSAPP_CONTACT_NUMBER` en `.env.local`. Abre el chat con un mensaje preparado y la referencia del hotel. El usuario debe enviarlo desde WhatsApp.

## Prueba de WhatsApp con Twilio

El [Sandbox de WhatsApp](https://www.twilio.com/docs/whatsapp/sandbox) usa su número compartido. Vincula primero el móvil de prueba con el QR de Twilio y el mensaje de unión.

1. Con la app en el puerto 3000, ejecuta `node scripts/twilio-relay.mjs`. El relay escucha en `127.0.0.1:3081` y solo admite el `POST` del webhook. Si HeyDeni usa otro puerto, antepón `PORT=<puerto>` al comando.
2. Abre un túnel HTTPS **al relay**. Por ejemplo, con [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/), ejecuta `cloudflared tunnel --url http://127.0.0.1:3081`. Añade `/api/whatsapp/twilio` al origen HTTPS que te devuelva.
3. En `.env.local`, pon esa URL completa en `TWILIO_WHATSAPP_WEBHOOK_URL`. Añade el `TWILIO_ACCOUNT_SID` y el `TWILIO_AUTH_TOKEN` de la consola y tu móvil de prueba en `TWILIO_WHATSAPP_TEST_PHONE` con formato internacional y `+`. Los cuatro valores activan el Sandbox al reiniciar HeyDeni. Mantén el token en el archivo local ignorado por git.
4. En Twilio, abre **Sandbox settings → When a message comes in**. Pega la misma URL HTTPS, selecciona **POST** y pulsa **Save**. Si reinicias el túnel y cambian el origen HTTPS o las credenciales, actualiza ambos lados y reinicia HeyDeni.
5. Activa una ficha publicada en **Página y QR**. Desde el móvil, envía el mensaje preparado de su CTA. Si la página solo abre en el ordenador, copia allí el texto preparado y envíalo desde el móvil vinculado. Pregunta por un horario aprobado, abre la página de un segundo hotel y responde `CAMBIAR` para confirmar el nuevo contexto.

La prueba usa el motor local de respuestas de Deni por defecto y siempre consulta la última ficha publicada de una página activa. El webhook comprueba la firma y responde al móvil autorizado. Firestore local conserva un identificador derivado del móvil, la referencia del hotel y hasta 100 identificadores de mensajes en la ventana de deduplicación de 24 horas. El contexto caduca tras 24 horas. Si se pierde la respuesta HTTP después del registro de un mensaje, un reintento no vuelve a generar el envío. Para cerrar la prueba, detén el túnel y el relay y quita las variables del Sandbox de `.env.local`.

Para probar preguntas abiertas en español e inglés, activa `ALLOW_PAID_WHATSAPP_AI_CALLS=true` en `.env.local` después de autorizar la prueba con coste. WhatsApp usa el modelo y los contadores diarios globales y por hotel del chat. Tiene su propio interruptor de activación. Con `CHAT_AI_DAILY_CALL_LIMIT=unlimited`, la llamada desde WhatsApp aplica un tope de 10 a los contadores compartidos. El modelo recibe la pregunta y las fuentes aprobadas, sin el número ni el historial. El webhook concede hasta 7 segundos a la generación y deriva a recepción si se agota el plazo o falta información confirmada. Si durante la generación cambia el contexto del hotel, se descarta la respuesta anterior.

Cuando el huésped pide una visión general, Deni muestra hasta cuatro servicios principales de la ficha publicada del hotel activo. Da prioridad a piscinas, spa, restauración y gimnasio si figuran en la ficha. Para este resumen usa los títulos aprobados directamente. Las preguntas específicas siguen el flujo habitual. Si hace falta ayuda durante la estancia, Deni invita al huésped a acercarse a recepción.

## Piloto con un remitente real de Twilio

Cuando el remitente esté disponible, configura en el servidor las variables
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y `TWILIO_WHATSAPP_WEBHOOK_URL`.
Usa el número del remitente en formato internacional con `+` en
`TWILIO_WHATSAPP_SENDER_NUMBER`, el ID de un hotel de la cuenta piloto en
`TWILIO_WHATSAPP_PILOT_HOTEL_ID` y un secreto aleatorio estable de al menos
32 caracteres en `TWILIO_WHATSAPP_PILOT_SECRET`. En el
[remitente de WhatsApp de Twilio](https://www.twilio.com/docs/whatsapp/api#configuring-inbound-message-webhooks),
configura esa misma URL HTTPS como webhook de mensajes entrantes con método
`POST`. La URL acaba en `/api/whatsapp/twilio`. El QR del hotel sigue apuntando
a su página pública.

WhatsApp aparece en todas las páginas activas con ficha publicada de esa cuenta,
incluidas las de hoteles que se añadan después. Cada QR sigue identificando su
propio hotel. Al abrir el chat desde otro hotel, el huésped confirma el cambio
de contexto con `CAMBIAR`.

Las primeras cinco personas que envíen el mensaje preparado de cualquiera de
esos hoteles obtienen una plaza. Las plazas y los diez mensajes entrantes al día
por número se comparten entre todos los hoteles de la cuenta. El cupo incluye
el mensaje de apertura. Las plazas se conservan entre días y el
contador se reinicia a medianoche de Madrid. Si la lista o el cupo están
completos, el webhook devuelve una respuesta vacía. Mantén el secreto del
piloto si rotas el token de Twilio para conservar las plazas.

Para activar la IA en el piloto, usa `ALLOW_PAID_WHATSAPP_AI_CALLS=true`,
`OPENAI_API_KEY`, `OPENAI_CHAT_MODEL` y `CHAT_AI_DAILY_CALL_LIMIT=50`. El
piloto tiene su propio contador de llamadas de IA. Twilio puede cobrar
mensajes entrantes aunque Deni haya agotado el cupo.

## Chat de Deni con IA

**Probar Deni** consulta la última ficha publicada del hotel seleccionado. En el modo con IA, el modelo recibe solo la pregunta actual y campos, servicios, preguntas frecuentes y condiciones publicados de ese hotel. El nombre y algunos contactos se tratan por separado: el email de recepción se incluye localmente al derivar. La selección da prioridad a los elementos que coinciden con la consulta y conserva los bloques completos dentro de un límite de 32.000 caracteres de fuentes serializadas.

Deni admite español e inglés. Las respuestas generadas muestran los fragmentos de la ficha que se citaron. El servidor comprueba las citas y descarta cifras que no aparezcan en ellas. La validación de citas no acredita por sí sola que la interpretación sea exacta. Si falta información, el modelo no entrega una respuesta válida, se agota el cupo o cambia la ficha publicada durante la consulta, el servidor facilita el contacto aprobado de recepción si está disponible.

El modo de pago se activa por separado con `ALLOW_PAID_CHAT_AI_CALLS=true`, la variable `OPENAI_API_KEY` existente, `OPENAI_CHAT_MODEL`, `CHAT_AI_DAILY_CALL_LIMIT` y, si el modelo lo admite, `OPENAI_CHAT_REASONING_EFFORT`. Configura estos valores en `.env.local` solo tras autorizar las llamadas de chat y reinicia la app. La configuración de extracción no activa el chat y los tests bloquean cualquier llamada real.

Cada consulta se registra antes de enviarse. El cupo diario habitual, en UTC, se configura entre 1 y 60 llamadas en total y admite hasta 10 por hotel. Para pruebas locales autorizadas, `CHAT_AI_DAILY_CALL_LIMIT=unlimited` quita ambos cupos y conserva el recuento. Para volver al cupo habitual, usa un número. `CHAT_AI_TRIAL_EXPIRES_AT` puede fijar el fin de una prueba con una fecha ISO 8601. El límite de respuesta es de 1.000 tokens y el tiempo de espera del proveedor es de 15 segundos. Cada petición envía un único mensaje a Responses con `store: false`. HeyDeni guarda contadores y consumo comunicado por el proveedor, sin guardar las preguntas ni las respuestas. Usa datos ficticios durante las pruebas.

## Agente de extracción opcional

El rastreador sigue controlando qué páginas se descargan. El agente recibe únicamente texto acotado de las páginas autorizadas del establecimiento y devuelve campos con una cita literal y un identificador de página. El servidor comprueba el esquema, el formato de los valores y que cada cita exista en el texto enviado; asigna la URL desde sus propias fuentes. No tiene herramientas, navegación autónoma ni permiso para publicar. El HTML y los bloques de análisis se mantienen en memoria durante el trabajo; se guardan las propuestas, los elementos extraídos y sus fragmentos de evidencia. Hay un máximo de 100 elementos, 4.000 caracteres por elemento y 200.000 bytes para su conjunto, para conservar espacio para el borrador y la publicación en Firestore. Si se supera un límite, se muestra un aviso de cobertura parcial; no se presenta el resultado como completo.

**Una cita existente no demuestra que el valor sea una interpretación correcta.** Los datos operativos se combinan con la extracción básica y sus discrepancias quedan para revisión. La IA recibe secciones priorizadas y un inventario de títulos ya recuperados; puede añadir elementos con evidencia, sin reemplazar el inventario por un resumen. Una descripción única de IA sustituye la redacción básica del borrador. Los servicios e instalaciones completos se guardan como elementos separados; los antiguos campos de texto quedan como índice breve compatible. El hotel puede corregir el detalle o excluir un elemento; sus correcciones se conservan al reimportar. La publicación guarda solo los elementos incluidos, siempre separada del borrador. Direcciones que son un prefijo completo de otra conservan la versión más extensa. Estas reglas no prueban equivalencia semántica: el hotel revisa todos los campos y la versión publicada no cambia. El hotel debe aprobar la ficha. Se han realizado dos pruebas reales con GPT-6.2 Sol sobre Miraflor Suites; no constituyen una evaluación de precisión ni aprobación del hotel.

El adaptador utiliza la [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) de OpenAI con [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs). No añade SDK, base vectorial ni otro servicio. Deni en el chat continúa simulado; esta opción solo afecta a la importación.

Para activarlo, tras autorizar una prueba con coste, configurar localmente `.env.local` (ignorado por git) a partir de `.env.example`: `IMPORT_EXTRACTION_MODE=openai`, `ALLOW_PAID_AI_CALLS=true`, una `OPENAI_API_KEY`, un `OPENAI_EXTRACTION_MODEL` compatible con Structured Outputs y `IMPORT_AI_DAILY_CALL_LIMIT` entre 1 y 20. No compartir claves en el chat. Reiniciar `npm run dev`: web y trabajador deben cargar la misma configuración. La plantilla no incluye un modelo predeterminado ni una clave. La configuración local autorizada usa GPT-6.2 Sol con razonamiento bajo; `OPENAI_EXTRACTION_REASONING_EFFORT` permite elegir un nivel admitido por el modelo. Las claves deben estar únicamente en `.env.local` o en el entorno, nunca en `.env.example`.

Límites: una reserva/solicitud de IA por trabajo, máximo global configurable por día UTC, máximo de tres por hotel y día, hasta 64.000 caracteres de texto de entrada, 6.000 tokens de salida y timeout de 45 segundos. Las reservas son transaccionales; no se devuelven tras un error, timeout o interrupción, para evitar repetir una llamada cuyo coste se desconoce. Solo los trabajos creados con la activación explícita pueden usar IA: activar después no transforma los pendientes antiguos en llamadas de pago. El límite de llamadas **no es un presupuesto monetario**; el coste depende del modelo y los tokens. Se guarda el consumo comunicado por el proveedor, o desconocido si la llamada falla.

Para pruebas manuales locales, `IMPORT_AI_DAILY_CALL_LIMIT=unlimited` desactiva los cupos diarios global y por hotel. Requiere la misma autorización de llamadas de pago y una configuración válida de proyecto `demo-` con emuladores en loopback; los tests automáticos siguen sin poder activarlo. El recuento de consumo, la reserva única por trabajo, el intervalo mínimo entre importaciones y los límites de texto, tokens, tiempo y rastreo se conservan. Para restaurar el cupo, sustituir `unlimited` por un número de 1 a 20 y reiniciar. El 22 de noviembre de 2026 el usuario pidió activar este modo temporalmente para probar desde el dashboard; cada extracción real seguirá generando consumo en OpenAI.

Ante configuración incompleta, límite agotado, rechazo o fallo del proveedor, se conservan los resultados básicos y se muestra un aviso. Los tests bloquean esta activación y usan respuestas ficticias. La petición solicita `store: false`; esto no equivale a una garantía de retención cero del proveedor ni sustituye la revisión de privacidad antes del piloto.

### Prueba real autorizada del 22 de noviembre de 2026

Se consultó la API oficial con la clave proporcionada localmente y se ejecutaron dos extracciones con `gpt-6.2-sol`, razonamiento `low`, sin herramientas del modelo. Ambas terminaron con HTTP 200 y estado `completed`, tras rastrear 13 páginas del establecimiento cada una. Primera: 7.387 tokens de entrada y 1.749 de salida. Segunda: 7.450 y 425. Coste estimado conjunto a tarifas estándar sin descuentos: 0,051414 USD; no es una lectura de la factura. Véanse las [tarifas del modelo](https://developers.openai.com/api/docs/models/gpt-6.2-sol).

La prueba detectó alternativas de redacción que el código trataba como contradicciones. Se ajustaron las instrucciones y la combinación, manteniendo las discrepancias de contacto y conservando los servicios de la extracción básica. La combinación final se verificó de nuevo con las respuestas guardadas, sin otra llamada de pago. El borrador de prueba conserva el conflicto de teléfono; desayuno, entrada/salida y aparcamiento no encontrados permanecen vacíos. Ningún resultado se publicó. Los resultados detallados de depuración están en `.local/live-import-result*.json`, ignorados por git; contienen propuestas y fuentes, sin claves ni textos completos de páginas.

### Recuperación por utilidad y conservación del detalle

El rastreador normaliza las rutas con y sin barra final y filtra los enlaces antes de encolarlos. Prioriza servicios, instalaciones y restauración; después FAQ, condiciones, contactos y ubicación; deja las habitaciones en una prioridad menor. Ignora empleo, cookies, privacidad, avisos legales, newsletters y enlaces de acceso; no dedica el presupuesto a ofertas, fotos o reseñas. La clasificación usa la ruta relativa y el texto del enlace, nunca el nombre del dominio. Mantiene el aislamiento de la ruta del establecimiento, robots y controles de red.

La información se separa por elementos y por bloques antes de aplicar el presupuesto de IA. Las FAQ y las condiciones se seleccionan primero; un bloque que no cabe se omite entero y se informa de la cobertura parcial. Los elementos ya extraídos del HTML se conservan aunque la IA falle o no reciba todo el texto. La interfaz muestra el número de elementos y FAQ recuperados, además de páginas leídas/analizadas. Estos recuentos no son una medición de exactitud.

Verificación real posterior a la corrección: una importación de Miraflor solicitada a través de la app, con la URL sin barra final y GPT-6.2 Sol, terminó leyendo y analizando 11 páginas, recuperando 48 elementos (25 servicios, 14 instalaciones, 5 FAQ y 4 condiciones), sin texto omitido por el presupuesto de IA. Se comprobó la conservación de las cinco FAQ y de la ubicación y condiciones de acceso a STARK; el resultado quedó sin publicar en un perfil de prueba. Son elementos de conocimiento y no una cifra de servicios únicos ni una medición de precisión. El informe local está en `.local/miraflor-import-v2-live.json`, sin claves.

Los apartados **Servicios**, **Preguntas frecuentes** y **Condiciones** permiten revisar el contenido, ver las fuentes, corregirlo o desmarcar **Incluir**. No se exige al hotel redactar respuestas nuevas. El sistema conserva las condiciones de acceso a instalaciones de otro hotel cuando la web del propio establecimiento las declara; no rastrea por ello otras propiedades. Se conservan datos heredados sin migraciones destructivas. El chat de Deni sigue siendo el adaptador simulado; el almacenamiento ampliado no activa por sí mismo un chat generativo.

## Trabajos y seguridad del rastreo

- Trabajo persistente con tenant, autor, revisión inicial, estado, lease y máximo de tres recuperaciones tras interrupciones. Un trabajador local procesa los pendientes; antes de desplegar habrá que conectar un ejecutor gestionado.
- Una importación activa por hotel y un minuto mínimo entre solicitudes. Límite de 15 páginas, profundidad 2, 30 direcciones intentadas, 2 MiB por descarga/contenido descomprimido y 45 segundos por trabajo. Presupuesto global de contenido de 6 MiB comprobado entre descargas.
- Solo HTTP(S), puertos estándar y dominio autorizado (con su alias `www`). Bloqueo de credenciales en URL, redes privadas, loopback, direcciones reservadas, metadatos cloud y DNS mixto público/privado.
- Cada resolución y redirección se valida; la conexión utiliza la IP ya comprobada para impedir un segundo DNS no validado. Se conserva la validación TLS del hostname. Se respetan robots antes de descargar cada destino, incluidos destinos redirigidos; no se sortean bloqueos.
- Si el hotel guarda cambios mientras se importa, los resultados no pisan su revisión. Tampoco se modifica la versión publicada. Un trabajador antiguo no puede completar un trabajo reclamado por otro gracias a su lease.

Las antiguas colecciones de FAQ de la primera entrega se conservan en la base de datos, pero la nueva interfaz y Deni utilizan la ficha estructurada. No se ejecuta una migración destructiva ni se convierten textos antiguos en campos sin revisión.

## Verificación

```sh
npm run check
npm run test:integration
npm run test:browser:install
npm run test:e2e
```

`check` ejecuta TypeScript, ESLint, pruebas unitarias y build. Las pruebas API cubren autenticación, aislamiento bidireccional, esquemas, CSRF, Firestore cerrado a acceso directo, revisión/publicación y trabajos recuperables. Las pruebas de navegador cubren registro, campos, aprobación, chat y móvil, además de `localhost`/`127.0.0.1` y errores del servidor. Las capturas se guardan en `test-results/`.

Los tests normales solo usan páginas y usuarios ficticios. Las descargas y respuestas del modelo se inyectan en los tests; se prueban citas inexistentes, páginas de otros hoteles, reservas de consumo y fallback. Las pruebas no hacen llamadas de pago; no habilitan una excepción de red en la aplicación. El trabajador que rastrea webs reales no se inicia en el entorno `HEYDENI_TEST=1`.

Por defecto los tests arrancan sus propios emuladores: detener la sesión de desarrollo antes de ejecutarlos. Para verificar contra una app local que ya está activa, sin reiniciarla:

```sh
HEYDENI_TEST_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
```

Esta opción crea únicamente cuentas/hoteles de prueba y procesa solo sus IDs de importación con descargas ficticias. No usarla con una instancia con un trabajador real activo, que podría reclamar los trabajos antes del ejecutor de fixtures. No ejecutar build en la misma carpeta `.next` mientras se usa `next dev`.

## Archivos principales

- `src/components/hotel-header.tsx`, `src/lib/hotel-cover.ts`: portada por hotel, descubrimiento de foto y elección manual.
- `src/components/information-editor.tsx`: campos, fuentes, contradicciones, importación y publicación.
- `src/lib/information.ts`, `knowledge.ts`: esquema y separación entre borrador y versión publicada, con control de revisiones.
- `src/lib/importer/`: transporte seguro, rastreo y extracción.
- `src/lib/import-jobs.ts`, `scripts/import-worker.ts`: trabajos persistentes y recuperación.
- `src/lib/hotels.ts`, `auth.ts`: permisos por hotel y sesión verificada en servidor.
- `src/lib/deni.ts`, `deni-ai.ts` y `deni-provider.ts`: simulación, respuestas con fuentes aprobadas y adaptador de IA con cupos.
- `firestore.rules`: acceso directo denegado; toda operación privada pasa por el backend autorizado.

## Límites del entorno local

Los tokens del emulador son exclusivos del entorno local. La preview cloud usa un proyecto Firebase distinto y cookies seguras sobre HTTPS. Antes de abrir el piloto: ejecutor duradero gestionado, límites distribuidos, privacidad/retención/borrado y revisión de las condiciones de Meta para el número compartido de HeyDeni.

La auditoría de dependencias de ejecución tras este incremento no detectó incidencias conocidas; la completa señaló 13 incidencias moderadas transitivas del CLI de Firebase. No se aplicó el downgrade incompatible propuesto por `--force`. ESLint 9 se mantiene por compatibilidad con los plugins de Next.js. Revisar estas herramientas antes de desplegar; esto no equivale a una auditoría de seguridad del producto.

El siguiente incremento del [plan](./POC_INTEGRATION_PLAN.md) es evaluar desde el móvil las respuestas del Sandbox con el modelo real.
