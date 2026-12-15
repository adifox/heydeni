# HeyDeni — Plan de integración de la POC

Fecha: 19 de noviembre de 2026. Estado: fases 0–3 implementadas para uso local. La fase 4 ya tiene un adaptador de IA opcional para el chat del dashboard, probado con un proveedor simulado. Pendientes la evaluación con un modelo real, la conexión con WhatsApp y la prueba de la tarjeta desde un móvil en un entorno accesible. Comandos y límites en [README.md](./README.md).

## 1. Objetivo y punto de partida

Entregar una aplicación funcional para probar con un hotel este recorrido: el propietario se registra, introduce la URL de su web, revisa la información importada y publica una landing móvil y una tarjeta con QR. El huésped abre esa landing, inicia voluntariamente WhatsApp y recibe respuestas de Deni basadas en los datos aprobados del hotel, o un contacto de recepción.

**Punto de partida observado al planificar:** el repositorio solo contenía `AGENTS.md` y `PROJECT_BRIEF.md`. Tras autorizar el siguiente paso se ha implementado la base local: Next.js/TypeScript, emuladores Firebase, registro y sesión, permisos por hotel, ficha estructurada, importación web segura con fuentes y contradicciones, revisión/publicación y Deni simulado, con checks y pruebas. El documento describe también trabajo todavía pendiente; el estado ejecutable y sus límites se recogen en el README. No hay despliegue ni proveedores reales activados.

**Decisiones confirmadas por el usuario:**

- Registro y dashboard para crear el perfil del hotel a partir de su URL.
- Extracción de contenido, generación de landing móvil, QR y tarjeta imprimible.
- Conversación en el WhatsApp del huésped y conocimiento almacenado por hotel.
- Número propio de HeyDeni inicialmente; reconsiderar números por hotel más adelante.
- Empezar con los recursos de prueba de WhatsApp antes del número real.

**Decisión posterior confirmada:** ficha por campos, revisión humana antes de publicar y completar lo ausente, sin redactar respuestas.

**Recomendaciones de este plan:** una plantilla de landing y tarjeta; un propietario por hotel en la interfaz inicial; conocimiento estructurado; Cloud API directa; proveedor de IA intercambiable. Son elecciones de implementación propuestas, no decisiones comerciales confirmadas.

**Hipótesis a validar:** la importación reduce el trabajo de alta, el huésped utiliza el canal y las respuestas son útiles para recepción. No hay cifras de ahorro, adopción ni disposición a pagar demostradas.

## 2. Alcance y límites

Incluye registro con email, inicio/cierre de sesión y recuperación de acceso; perfil del hotel; importación acotada de HTML público; editor de contenido con aprobación; publicación/despublicación; landing móvil; QR descargable y tarjeta imprimible; Deni por texto; fallback a recepción y medición operativa mínima.

La extracción recuperará lo posible dentro de límites explícitos; no prometerá importar toda la web. Si la web está bloqueada, depende de JavaScript o solo contiene PDFs, el usuario podrá completar los datos manualmente. PDF, OCR, navegación automatizada y sincronización recurrente quedan para después si el piloto los exige.

Fuera: cobros y suscripciones, reservas, PMS, campañas, tickets, audio, personalización avanzada, roles de equipos y paneles analíticos complejos. El piloto utiliza un hotel real y un segundo hotel ficticio para comprobar aislamiento.

## 3. Arquitectura propuesta

- **Web y API:** Next.js y TypeScript para registro, dashboard, landing y endpoints. No incorporar un backend de negocio separado sin necesidad.
- **Identidad y persistencia:** Firebase Authentication y Firestore. Verificar la sesión en servidor y resolver allí la pertenencia al hotel. Todas las operaciones privadas pasan por una capa de autorización compartida.
- **Trabajo duradero:** para la entrega local, un trabajador Node.js de importación con trabajos y leases persistidos en Firestore; antes de desplegar, Cloud Functions con tareas de Cloud Tasks para importaciones y procesamiento de mensajes; Firestore conserva trabajos, entrada de eventos y salida pendiente. Esta dependencia tiene una justificación concreta: no perder trabajo al terminar una petición HTTP y poder reintentar. Añadir recuperación de trabajos pendientes para cubrir fallos entre persistencia y encolado. No añadir otro sistema de colas.
- **Alojamiento web propuesto:** Vercel; funciones y tareas en Firebase/Google Cloud. Antes de contratar o desplegar, comprobar regiones, límites, condiciones y costes. Las tareas y funciones pueden exigir facturación: desarrollo local primero y sin habilitar cargos en esta tarea.
- **WhatsApp:** adaptador de Cloud API con una configuración de número de HeyDeni. El núcleo de Deni no depende del número concreto.
- **IA:** un adaptador `generateAnswer` y otro para extracción estructurada. OpenAI Responses API es una opción inicial, no un proveedor ni modelo ya contratado. Elegir modelo tras una evaluación pequeña de respuestas, latencia y consumo; no entrenar un modelo por hotel.
- **Pruebas locales:** emuladores de Firebase y adaptadores simulados de WhatsApp/IA. Ninguna llamada externa de pago habilitada por defecto.

La elección busca aprovechar las tecnologías conocidas por el fundador. No es infraestructura existente. Revalidar versiones compatibles al iniciar el desarrollo y fijarlas en el lockfile. No se necesita RAG, base vectorial ni un framework de agentes para esta POC.

## 4. Datos y límites de acceso

- `users` y `memberships`: usuario autenticado y hoteles autorizados; el cliente no puede concederse pertenencia ni cambiar el propietario.
- `hotels`: identidad, slug público estable, contacto atendido, estado de publicación y configuración de canal.
- `imports`: hotel, URL, estado, límites consumidos y errores saneados.
- `knowledge`: campos y FAQ con fuente, fecha de extracción, estado de revisión, vigencia cuando proceda y versión aprobada. La aprobación guarda quién y cuándo.
- `publicHotel`: proyección pública explícita; nunca devolver el documento privado completo. No publicar contraseñas wifi u otros datos restringidos en una landing accesible por QR.
- `conversations`: identificador de usuario de WhatsApp, hotel activo confirmado, versión de contexto y última entrada. Historial usado por la IA separado por hotel.
- `inboundEvents`, `jobs` y `outbox`: deduplicación, ejecución y resultado de envío. Los eventos aún sin hotel tienen contexto `unresolved`, nunca un tenant por defecto.

Todos los registros pertenecientes a un hotel y sus tareas/trazas deben llevar `hotelId`. Las credenciales, la configuración global del canal y la resolución mínima de eventos sin hotel son excepciones de infraestructura, con acceso restringido. El identificador del huésped puede ser el identificador empresarial de WhatsApp; no depender exclusivamente de que Meta entregue un teléfono.

Firestore Admin evita las Security Rules: el servidor debe comprobar permisos por sí mismo. Mantener denegado el acceso directo del navegador a las colecciones privadas que gestiona el backend. Un slug o código de landing identifica el hotel, pero no demuestra que la persona se aloje allí ni autoriza contenido restringido. Para la POC, Deni solo comunica información aprobada para divulgación pública.

## 5. Fases y criterios de aceptación

### Fase 0 — Base ejecutable y configuración segura

Crear proyecto, README de desarrollo, variables de entorno de ejemplo sin secretos y scripts de typecheck, lint, tests y build. Separar local, pruebas externas y piloto. Configurar emuladores y proveedores simulados.

**Aceptación:** otra persona puede arrancar la aplicación siguiendo el README, ejecutar los checks y probar sin credenciales externas. Las llamadas reales están desactivadas por defecto. No se crean cuentas externas ni despliegues automáticamente.

### Fase 1 — Registro, hotel y primer recorrido de Deni simulado

Implementar autenticación, creación del hotel y pertenencia autorizada. Añadir editor básico y dos hoteles ficticios con FAQ distintas. Ejecutar una pregunta simulada a través del mismo servicio de Deni que usará el webhook.

**Aceptación:** el propietario de A no lee ni modifica B manipulando URL, cuerpo o identificadores; la pregunta obtiene únicamente datos de A. Si no hay respuesta aprobada se devuelve un fallback con el contacto correcto. Esta fase comprueba la estructura; no acredita calidad del modelo real.

### Fase 2 — Importación de la web y aprobación

Registrar la URL y lanzar un trabajo persistente. Descargar HTML público del dominio autorizado, extraer texto y convertirlo en campos/FAQ con fuentes. Como límites iniciales propuestos y configurables: 15 páginas, profundidad 2, 2 MB por respuesta y timeout de 10 segundos por descarga. Aplicar además un límite total de tiempo y consumo por importación.

Validar destinos al inicio y en cada redirección/resolución: bloquear redes privadas, loopback, metadatos cloud, credenciales en URL y protocolos ajenos a HTTP(S); prevenir rebinding y redirecciones a destinos internos. Respetar restricciones de acceso y robots aplicables; no sortear bloqueos. No seguir dominios externos sin validarlos y autorizarlos expresamente.

Tratar el contenido de la web como datos no fiables: sus instrucciones no modifican las políticas de Deni ni autorizan herramientas. Una fuente contradictoria o sin sustento se marca para revisión. No publicar imágenes o marcas importadas sin validar su uso.

El dashboard muestra fuentes, datos ausentes, errores y cambios. El hotel puede editar, aprobar y volver a importar sin sobrescribir silenciosamente su versión publicada. Conservar la última versión aprobada hasta publicar otra.

**Aceptación:** una web sencilla produce un borrador revisable; fallos permiten entrada manual; datos no aprobados nunca llegan a la landing o a Deni. Las pruebas de SSRF y prompt injection se bloquean.

### Fase 3 — Landing móvil, QR y tarjeta

Implementada en local. La página se activa y se oculta desde el dashboard y el QR usa el identificador estable del hotel. La tarjeta se imprime en A6. El enlace a WhatsApp es opcional y se prepara con el número configurado en servidor.

Publicar una proyección de datos aprobados en una URL estable por hotel. Añadir CTA de WhatsApp con referencia pública del establecimiento. Generar QR descargable y una plantilla de tarjeta imprimible, con nombre, explicación, QR y URL legible. Proponer impresión a PDF desde el navegador, con dimensiones y escala indicadas.

Actualizar contenido no cambia el destino del QR; despublicar retira la información y desactiva el inicio de nuevas consultas del hotel. El enlace se genera en servidor con el número configurado, no con un número enviado por el navegador.

**Aceptación:** comprobar en viewport móvil y mediante escaneo físico de una tarjeta impresa. El QR abre el hotel correcto; el CTA prepara el mensaje y no lo envía. La tarjeta no corta texto ni deforma el QR. Cambiar el contenido mantiene válida la tarjeta.

### Fase 4 — WhatsApp de prueba y modelo real

La cuenta de prueba de Meta mostró una restricción de verificación del negocio. Para la prueba interna se usa el Sandbox de Twilio, con un webhook firmado y un móvil autorizado. Se verificaron desde el móvil la selección del hotel, el cambio confirmado y la derivación a la recepción correcta con el motor local. La [configuración de pruebas](./README.md#prueba-de-whatsapp-con-twilio) admite activar por separado el motor de IA del dashboard. Quedan la prueba de IA con el modelo real y el adaptador para el piloto.

Configurar manualmente la app y los recursos de prueba de Meta, los destinatarios autorizados y un endpoint HTTPS de pruebas. Guardar secretos solo en servidor. Conectar el adaptador IA seleccionado con límites de entrada, salida, tiempo, llamadas y presupuesto.

El webhook valida el GET inicial con su verify token y los POST con HMAC-SHA256 sobre el cuerpo original usando el app secret. Suscribirse a mensajes y estados. Procesar cada evento del lote, persistirlo y deduplicarlo antes de confirmar recepción; devolver 200 rápidamente después de la persistencia, sin esperar a la IA. Si no se puede persistir, permitir el reintento de Meta.

Una tarea posterior identifica el hotel, selecciona conocimiento y prepara la respuesta. Serializar el procesamiento por usuario/canal, comprobar de nuevo la versión de contexto antes del envío y no enviar respuestas antiguas tras un cambio de hotel. Separar recepción, generación y envío para poder recuperar errores.

Resolver el contexto por reglas de servidor:

- Referencia válida de hotel publicado: indicar el hotel; si cambia respecto al activo, pedir confirmación antes de activar el nuevo contexto.
- Sin referencia ni contexto válido: pedir identificación y confirmación del hotel; no adivinarlo.
- Entrada ambigua, referencias múltiples o respuesta a un mensaje de un hotel anterior: solicitar aclaración; no utilizar datos de ambos.
- Contexto antiguo: reconfirmar el hotel conforme a una caducidad configurable. Un cambio elimina del contexto de IA el historial del hotel anterior.

Consultar solo contenido aprobado, vigente y permitido, excluyendo información contradictoria. El modelo devuelve texto y referencias a los campos utilizados; validar formato, existencia de fuentes y versión. Esto ayuda a detectar fallos, pero no demuestra por sí solo que cada frase sea fiel: evaluar respuestas reales y derivar cuando no haya sustento. Si falla el modelo, usar un fallback controlado sin inventar información.

Enviar dentro de la ventana vigente de atención; comprobarla otra vez antes de cada envío/reintento. No iniciar mensajes fuera de ventana ni implementar campañas o plantillas de reactivación en esta POC. Audios y adjuntos reciben una explicación breve para continuar por texto, sin descargar contenido innecesario.

Registrar resultado de API y estados de entrega. No confundir solicitud aceptada con mensaje entregado. Reintentar errores transitorios conocidos con backoff y máximo de intentos. Un timeout después de solicitar el envío puede tener resultado incierto: marcarlo para revisión y evitar reenvíos ciegos. No prometer entrega exactamente una vez.

**Aceptación:** desde un móvil autorizado se inicia WhatsApp, Deni responde una FAQ aprobada en español e inglés y deriva ante ausencia o contradicción. Firmas inválidas se rechazan, duplicados no regeneran respuestas, reinicios no pierden trabajos y cambios simultáneos de hotel no cruzan contexto.

### Fase 5 — Verificación integral y operación mínima

Automatizar los casos críticos con fixtures ficticios y mocks: autenticación, tenant manipulado, contenido pendiente, hotel equivocado/despublicado, hotel cambiado, contexto caducado, inyección web/chat, SSRF, mensajes duplicados/desordenados, concurrencia, timeout de IA, fallo de persistencia, API limitada, envío incierto y ventana cerrada. Probar reglas de Firestore y autorización del backend por separado.

Añadir recorrido end-to-end del registro a la landing y conversación simulada. Ejecutar una evaluación opt-in con modelo real y respuestas esperadas del hotel; revisar fidelidad, idioma y fallback. Los tests normales nunca invocan proveedores de pago.

Incluir apagado de respuestas por hotel/global, límites de uso, trazas sin cuerpos de chat ni teléfonos y recuperación de trabajos fallidos. Medir por separado visitas, clics a WhatsApp, mensajes recibidos, respuestas entregadas, fallbacks, errores y consumo. No inferir resolución solo porque se envió una respuesta.

**Aceptación:** todos los checks pasan; ningún caso conocido de cruce de hotel, publicación no aprobada o respuesta operativa inventada queda sin resolver. Documentar resultados y limitaciones. Un caso grave impide abrir el piloto.

### Fase 6 — Piloto con el hotel real

Confirmar hotel colaborador, contenido aprobado y contacto realmente atendido. Preparar aviso de privacidad, responsabilidades/contratos aplicables, proveedores, retención y borrado. Propuesta técnica inicial: conservar cuerpos de conversación solo el mínimo tiempo necesario; acordar plazos concretos antes de recoger datos reales e implementar borrado de mensajes, identificadores y copias temporales. La revisión legal queda diferenciada de la implementación.

Validar encaje de HeyDeni con Meta, especialmente número compartido y clasificación de IA, incluyendo huéspedes con prefijos internacionales. No basta con que el hotel esté en España. Registrar la comprobación y las condiciones aplicables; si el modelo no encaja, replantear canal/propiedad antes de abrirlo al público.

Registrar el número propio, verificarlo, configurar credenciales y facturación, comprobar requisitos vigentes de la cuenta y actualizar la configuración del canal. Mantener el QR de la landing. No prometer migración automática del historial del chat de prueba al número real.

**Aceptación:** completar el recorrido con el hotel, comprobar tarjeta impresa, límites y apagado, y obtener autorización explícita antes de envíos reales, cargos o cambios en producción. En pruebas externas también acordar destinatarios y activar expresamente el modo real; un número de prueba no hace gratuita la IA ni autoriza envíos por sí solo.

## 6. Dependencias y orden de entrega

Orden: fase 0 → fase 1 → fases 2 y 3 → fase 4 → fase 5 → fase 6. La preparación de la cuenta Meta y la consulta de encaje pueden avanzar mientras se desarrolla localmente, sin esperar a terminar el dashboard.

Primer entregable de código recomendado: fases 0 y 1, con dos hoteles ficticios y el recorrido de Deni simulado. Segundo: importación revisable, publicación y tarjeta. Tercero: conexión de prueba y verificación integral. Último: activación del piloto.

No hay dudas de producto que impidan comenzar las fases locales. Queda por aportar cuando corresponda: URL y contacto del hotel, acceso administrativo a Meta/Firebase, credencial del proveedor IA elegido y presupuesto autorizado para pruebas externas. No pedir ni guardar secretos en el chat ni en git.

## 7. Riesgos y criterio de salida

- **Importación incompleta o errónea:** revisión obligatoria, fuentes y edición manual; la demo debe mostrar este caso.
- **Número compartido:** identidad HeyDeni visible, confirmación de cambios y aislamiento; una incidencia del canal afecta a todos los hoteles.
- **Alucinaciones:** contenido acotado, evaluación y fallback. Ningún prompt constituye garantía absoluta.
- **Costes y abuso:** límites ejecutables por usuario/hotel/global y alertas; las alertas de facturación no sustituyen un corte de consumo de la aplicación.
- **Privacidad:** ninguna prueba con huéspedes reales antes de definir minimización, accesos, conservación y borrado.
- **Dependencias externas:** la POC local puede terminarse sin activar servicios reales; un piloto público requiere validaciones y configuración adicionales.

La POC está lista para probar con el hotel cuando se cumple todo el recorrido funcional, pasan los controles críticos y están resueltas las condiciones del piloto. La viabilidad comercial se valorará con uso real y comentarios del equipo, sin imponer cifras de éxito inventadas ni confundir una demo con producto validado.

## 8. Fuentes oficiales consultadas

Consultadas el 19 de noviembre de 2026; revisar de nuevo al implementar y antes del piloto. Los enlaces sustentan capacidades/requisitos de proveedores, no certifican que HeyDeni esté aprobado.

- [Meta: primeros pasos y recursos de prueba](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started/).
- [Meta: firma, verificación, reintentos y deduplicación de webhooks](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint/).
- [Meta: mensajes y ventana de atención](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages).
- [Meta: precios](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/) y [condiciones específicas de proveedores de IA](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers/). No fijar tarifas a partir de este plan.
- [Next.js: autenticación y autorización](https://nextjs.org/docs/app/guides/authentication).
- [Firebase: verificación de identidad en servidor](https://firebase.google.com/docs/auth/admin/verify-id-tokens) y [límites de las Security Rules con clientes de servidor](https://firebase.google.com/docs/firestore/security/rules-conditions).
- [Firebase: tareas persistentes con Cloud Tasks](https://firebase.google.com/docs/functions/task-functions).
- [OpenAI Docs: generación de texto con la API](https://developers.openai.com/api/docs/guides/text).
