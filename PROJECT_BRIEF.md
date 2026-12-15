# HeyDeni — Project Brief

> Documento de contexto para el desarrollo. Estado: **base local, ficha estructurada e importación web implementadas; extracción IA conectada y probada localmente con autorización; página móvil y tarjeta con QR implementadas en local; chat del dashboard con IA opcional implementado y verificado con mocks; evaluación con el modelo real y WhatsApp pendientes**.
> La existencia de código, integraciones o funcionalidades implementadas **no se presupone**: comprobar primero el repositorio.
> Actualizado: 2026-11-29.

## 1. Resumen ejecutivo

**HeyDeni** (`heydeni.com`) es un proyecto de SaaS B2B para hoteles. **Deni** es el asistente virtual con IA que responde, **en el WhatsApp del huésped**, preguntas sobre un hotel concreto usando únicamente información fiable y autorizada por ese establecimiento.

**Propuesta de valor:** «El concierge de tu hotel, en WhatsApp». Deni ayuda a los huéspedes a consultar información del hotel durante la estancia y les facilita el contacto de recepción cuando necesitan al equipo.

Deni habla en nombre del hotel con un tono cercano y directo. Si hay información útil confirmada, ofrece esa parte y omite los detalles sin confirmar. La evidencia de las respuestas con IA queda disponible para revisión en el dashboard, separada del mensaje que recibe el huésped.

El objetivo inicial es **reducir el coste y las interrupciones de informar a los huéspedes** sin sustituir la atención personal. La visión futura contempla solicitudes y coordinación operativa, pero **eso no forma parte del MVP**.

**Estado de decisiones:** nombre *HeyDeni* elegido. `heydeni.com` es el dominio previsto para la marca; no presuponer que el registro, la marca o la configuración del dominio estén verificados desde el código.

**POC acordada el 19 de noviembre de 2026:** el propietario se registra, introduce la URL del hotel y obtiene un perfil con información extraída de la web, una landing móvil y un QR descargable en formato de tarjeta imprimible. Deni utiliza la información almacenada del hotel desde WhatsApp. Se empezará con los recursos de prueba de Meta y se utilizará inicialmente un número propio de HeyDeni; los números por hotel se reconsiderarán si hace falta. El usuario ha confirmado priorizar páginas útiles para huéspedes e ignorar empleo, cookies, privacidad y similares. La importación conserva además servicios, instalaciones, FAQ y condiciones como elementos con fuentes, editables y excluibles antes de aprobar. El usuario ha confirmado la edición mediante campos sencillos: el hotel revisa lo importado y completa lo ausente, sin redactar respuestas. La ficha mantiene borrador y versión publicada separadas; la revisión y aprobación están implementadas. Véase [POC_INTEGRATION_PLAN.md](./POC_INTEGRATION_PLAN.md).

## 2. Clientes, usuarios y problema

- **Comprador:** propietario, director o responsable de hotel; inicialmente, hoteles independientes y establecimientos pequeños en España.
- **Usuarios:** huéspedes que consultan por WhatsApp y empleados que mantienen la información y atienden los casos derivados.
- **Problema:** recepción responde repetidamente preguntas sobre wifi, desayuno, horarios, check-in/out, instalaciones, aparcamiento y servicios. Los datos están dispersos y pueden quedar desactualizados.
- **Resultado buscado:** respuestas fiables y accesibles, menos interrupciones para el equipo y mejor experiencia del huésped.

No asumir que los hoteles pagarán ni que habrá ahorros específicos: son **hipótesis a validar mediante pilotos**.

## 3. Experiencia deseada del huésped

### Flujo preferido para la primera prueba

1. El hotel coloca códigos QR en recepción, habitaciones u otros lugares relevantes.
2. El huésped escanea un QR que abre una **landing móvil muy sencilla**, identificada con el hotel y con una explicación breve de Deni.
3. La landing incluye una CTA clara: **«Hablar con Deni por WhatsApp»**.
4. El enlace abre WhatsApp con un **mensaje predefinido**. **El huésped debe pulsar «Enviar»** para iniciar la conversación; escanear el QR no envía mensajes automáticamente ni permite que Deni le escriba antes de que inicie el contacto.
5. HeyDeni recibe el mensaje a través de la API oficial y responde con la bienvenida y la información del hotel correcto.
6. El huésped realiza preguntas en lenguaje natural, en su idioma, y puede volver a abrir el chat después.
7. Cuando la respuesta no está sustentada o se necesita intervención humana, Deni reconoce el límite y ofrece un canal real de recepción.

**Elección para la POC:** QR que abre la landing móvil del hotel, con CTA a WhatsApp. El acceso directo desde QR a WhatsApp queda como alternativa futura si el piloto aconseja compararlos.

**Persistencia:** la conversación aparece en el WhatsApp del huésped y puede permanecer allí mientras el usuario la conserve; esto no implica permiso para que la empresa envíe mensajes fuera de las condiciones de WhatsApp, ni supone retención ilimitada de datos por HeyDeni.

### Ejemplos de preguntas

- «¿Cuál es el wifi?»
- «¿Hasta qué hora sirven el desayuno?»
- «¿Dónde está el aparcamiento?»
- «¿A qué hora tengo que salir?»
- «¿Tenéis piscina? ¿Cuál es su horario?»
- «¿Qué restaurantes recomendáis cerca?»

Nunca inventar horarios, precios, características ni disponibilidad. No anunciar reservas ni gestiones que el MVP no puede realizar.

## 4. MVP / «Producto Aspirina»

«Producto Aspirina» = solución pequeña, sencilla de implantar, asequible y vendible de forma independiente. **El MVP es un asistente informativo por WhatsApp**, no un PMS ni una suite de gestión hotelera.

### Dentro del MVP (prioridad P0/P1)

1. **Multi-hotel:** el piloto confirmado es una cadena de tres establecimientos. Una misma cuenta de propietario puede añadir hoteles y elegir el activo en el dashboard. Cada hotel tiene sus propios datos, importación, página, QR y contexto de conversación, con permisos comprobados en servidor. Las invitaciones y los roles por equipo quedan fuera de este incremento.
2. **Conocimiento editable por hotel:** nombre/identidad, contactos, wifi, horarios, entrada/salida, instalaciones, servicios, condiciones y precios, FAQ y recomendaciones locales aprobadas.
3. **Asistente multilingüe:** respuestas naturales con contexto del hotel correcto y fundamentadas en sus datos; fallback explícito ante información ausente, incierta o contradictoria.
4. **WhatsApp Business Platform:** integración oficial, recepción de eventos mediante webhooks y envío de respuestas dentro de los permisos vigentes de Meta.
5. **Landing y QR específicos por hotel:** CTA a WhatsApp con mecanismo de identificación del establecimiento.
6. **Continuidad mínima de conversación:** asociar correctamente mensajes a huésped/hotel, con controles de privacidad y retención; atender el caso en que un mismo número consulte distintos hoteles.
7. **Atención humana sencilla:** cuando un huésped necesite ayuda durante la estancia, Deni le invita a acercarse a recepción. El MVP se limita a orientar al huésped.
8. **Observabilidad proporcional:** métricas básicas, errores, volumen de mensajes y costes de IA/WhatsApp, evitando guardar más datos personales de los necesarios.
9. **Alta desde la web del hotel:** registro y únicamente URL para crear la ficha e iniciar la importación. El nombre y el contacto se extraen cuando hay evidencia, se muestran como borrador editable y quedan vacíos si no se encuentran. El hotel corrige o completa estos campos antes de publicar; ambos son necesarios para la publicación actual. El hotel revisa y aprueba los campos antes de utilizarlos; la extracción no garantiza integridad ni exactitud.
   Tras la importación, la ficha propone preguntas de huéspedes sobre los datos que faltan de los servicios detectados. El hotel puede completar los datos al revisar el borrador y aprobarlos al publicar.
10. **Tarjeta imprimible:** una plantilla inicial con QR a la landing estable del hotel.
11. **Documentos del establecimiento:** el hotel puede añadir un PDF con texto o un Word (.docx) a su ficha. Los datos se proponen en el borrador con su cita de origen y se incorporan al conocimiento de Deni tras publicar.

### Fuera del MVP

Reservas, pagos, integración PMS, CRM, campañas de marketing, housekeeping, mantenimiento, creación/asignación de tareas, automatizaciones entre departamentos, recomendaciones inventadas por la IA y dashboards analíticos complejos.

### Criterios de aceptación funcionales de referencia

- Un hotel puede mantener sus propios datos sin acceder a los de otro.
- El QR/landing lleva inequívocamente al hotel correspondiente.
- El primer mensaje lo envía voluntariamente el huésped.
- Deni contesta una FAQ correcta en el idioma de la consulta utilizando datos de ese hotel.
- Ante datos inexistentes o contradictorios, Deni no improvisa y remite a recepción.
- Se puede probar el circuito sin enviar mensajes reales ni generar costes en producción.
- Los webhooks tienen verificación de autenticidad, tratamiento idempotente de eventos y registro seguro de errores.

## 5. Arquitectura conceptual (no decisión de stack)

```text
QR específico del hotel
  -> landing / enlace con mensaje predefinido
  -> WhatsApp del huésped (envía primer mensaje)
  -> WhatsApp Business Platform / webhook
  -> backend HeyDeni (verifica + identifica hotel + contexto)
  -> consulta datos autorizados del hotel
  -> modelo IA (respuesta fundamentada + límites)
  -> envío de respuesta vía API oficial
  -> chat de WhatsApp del huésped
```

Componentes esperados: web comercial; alta/login; dashboard; almacenamiento multi-tenant; landing pública; generador QR; webhooks/backend de mensajes; capa de IA/conocimiento; observabilidad; control de costes y seguridad.

**Stack conocido por el fundador:** Next.js, React, TypeScript, Firebase, Vercel y Stripe. Son conocimientos previos, **no una arquitectura obligatoria**. Elegir tecnología según la base existente, sencillez, seguridad, coste y mantenimiento. Comenzar con conocimiento estructurado si cubre el caso; no incorporar una base vectorial, RAG complejo, colas o servicios adicionales sin necesidad demostrada.

**Preview de HeyDeni:** Firebase Authentication y Firestore de pruebas, con Frankfurt como ubicación elegida para Firestore. Vercel alojará el dashboard, la ficha y las páginas de huéspedes. En esta fase las fichas se completan a mano o desde documentos. El importador web necesita un ejecutor externo antes de activarse en cloud.

### Decisión inicial confirmada: número de WhatsApp de HeyDeni

- **Elección del usuario para el inicio:** un número central de HeyDeni, para reducir el trabajo de alta del hotel. Primero se usarán los recursos de prueba de Meta.
- **Consecuencias:** el huésped tendrá un único chat con HeyDeni aunque consulte varios hoteles; el backend debe confirmar los cambios de hotel y separar sus datos e historiales de contexto. El mensaje predefinido identifica el establecimiento, pero no acredita que el usuario sea huésped ni autoriza información privada.
- **Alternativa futura:** un número por hotel. Mantener la configuración del canal separada del conocimiento y del núcleo de Deni para permitir reconsiderarla.

**Pendiente de validación externa:** la preferencia del usuario no equivale a aprobación de Meta. Confirmar el encaje del servicio compartido, identidad, clasificación de IA y condiciones aplicables antes del piloto real. No asumir que las reglas para huéspedes con distintos prefijos son idénticas.

## 6. Requisitos no funcionales y precauciones

- **Separación de datos:** cada consulta, lectura y respuesta debe estar acotada al hotel correcto; prohibido mezclar conocimiento de establecimientos.
- **Seguridad:** verificar firmas/webhooks, proteger secretos, aplicar permisos de escritura/lectura, validar entradas, limitar abusos y tratar reintentos/duplicados.
- **Privacidad/RGPD:** minimización de datos, información transparente al huésped, base jurídica y contratos aplicables, políticas de conservación y borrado. Revisar las obligaciones específicas antes de producción.
- **Normas de Meta:** utilizar exclusivamente la API oficial y revisar política vigente, categorías de mensajes, ventana de atención de 24 h, plantillas y requisitos de consentimiento; no asumir que sus precios ni condiciones son estáticos.
- **Fiabilidad:** respuestas con datos confirmados; distinguir «no consta» de «no existe»; no inventar disponibilidad ni servicios.
- **Costes:** instrumentar consumo por establecimiento, límites razonables y alertas antes de escalar.
- **Atención humana:** señalar las limitaciones del bot y cómo contactar con el equipo, especialmente ante urgencias.

## 7. Modelo económico (hipótesis, no tarifas confirmadas)

Negocio SaaS B2B con suscripción mensual o anual; explorar setup inicial, volumen de uso y costes variables de mensajería e IA. Analizar coste por hotel, margen, soporte y disposición a pagar.

**Referencia histórica que NO debe aplicarse automáticamente:** antes de la versión IA se planteó una guía QR estática a **149 € + IVA el primer año / 99 € + IVA la renovación anual**. Esos precios no están validados para HeyDeni con WhatsApp e IA.

## 8. Piloto y validación

Empezar con uno o varios hoteles. Medir escaneos/visitas (si se instrumentan), clics hacia WhatsApp, conversaciones realmente iniciadas, preguntas habituales, precisión de respuestas, derivaciones humanas, percepción del equipo, mantenimiento de contenidos, coste por conversación y disposición a pagar.

Las visitas a la landing, los clics y las conversaciones enviadas son eventos distintos: **no confundirlos** en analítica ni atribuir resolución sin evidencia.

Existe la posibilidad de colaborar con un director de hotel como asesor o socio estratégico. **No hay pacto societario, participación ni funciones acordadas.**

## 9. Evolución posible (no hacer ahora)

1. **Fase 1:** Deni, asistente informativo por WhatsApp (**MVP**).
2. **Fase 2:** solicitudes de huéspedes dentro del chat.
3. **Fase 3:** derivación y seguimiento entre recepción, limpieza y mantenimiento.
4. **Fase 4:** plataforma de comunicación y operaciones hoteleras con integraciones.

La incorporación de cada fase depende de validación comercial y necesidad real.

## 10. Decisiones abiertas a resolver antes o durante la implementación

1. Base local implementada con Next.js/TypeScript, Firebase Emulator, ficha por campos, importación web con fuentes y revisión/publicación; el dashboard incluye una cabecera con foto de la web o URL elegida por el propietario y una única sección «Información del hotel», que reúne los datos y la web de importación; existe un adaptador opcional de extracción con OpenAI, desactivado por defecto para nuevas instalaciones y probado con mocks y dos llamadas reales autorizadas a GPT-6.2 Sol; la página móvil y la tarjeta con QR están implementadas en local. El chat del dashboard admite una IA opcional con fuentes aprobadas y cupo independiente. Quedan la prueba desde un móvil, WhatsApp y la evaluación de precisión. Véase [README.md](./README.md).
2. Validación con Meta del número propio de HeyDeni elegido para la POC; costes, limitaciones y alta.
3. Mecanismo robusto de vinculación huésped–hotel (incluido un mismo huésped en varios hoteles).
4. Página móvil y tarjeta A6 con QR estable implementadas en local. El hotel activa u oculta la página desde el dashboard. El escaneo físico está pendiente de un entorno accesible desde el móvil.
5. Formato mínimo de la base de conocimiento, gobernanza de datos y validación de contenido.
6. Método de derivación a recepción que resulte atendible por el hotel.
7. Modelo de extracción y de chat, política de contexto, costes y evaluación de precisión. La extracción incluye un adaptador OpenAI opcional con límites y fallback, dos pruebas locales autorizadas con GPT-6.2 Sol, sin evaluación formal de precisión; no supone una elección comercial definitiva de proveedor.
8. Privacidad, textos legales, encargos de tratamiento y retención.
9. Modelo de precios y condiciones del piloto.

## 11. Próximo paso recomendado para Codex

La base ejecutable, registro, permisos por hotel, ficha estructurada, importación web y revisión/publicación están implementados para uso local. Deni responde desde la ficha publicada mediante un adaptador simulado o con una IA opcional verificada con respuestas ficticias del proveedor. A petición del usuario se ha añadido un agente opcional que interpreta el texto rastreado y propone campos con citas para revisión; la activación exige configuración explícita y autorización de coste. El usuario autorizó el 22 de noviembre de 2026 conectar su clave y realizar pruebas reales: se completaron dos extracciones de Miraflor Suites con GPT-6.2 Sol, guardadas como borrador sin publicar. La corrección posterior de la recuperación se ha verificado con una importación real de 11 páginas y 48 elementos, incluidas las cinco FAQ y las condiciones de acceso a STARK; la ficha de prueba sigue sin publicar. No cambia las decisiones de WhatsApp ni la obligación de aprobación del hotel. El estado y los comandos están en [README.md](./README.md). La página móvil y la tarjeta con QR ya están implementadas en local. Siguiente incremento del [plan](./POC_INTEGRATION_PLAN.md): evaluación del modelo real para el chat y conexión de WhatsApp de prueba, seguidas de validación integral. OpenAI está configurado solo en el entorno local. El usuario ha autorizado temporalmente desactivar los cupos diarios global y por hotel para pruebas manuales (`IMPORT_AI_DAILY_CALL_LIMIT=unlimited`); se conservan el recuento y la protección frente a duplicados, y los tests automáticos continúan sin llamadas de pago. No hay despliegues ni envíos de WhatsApp, y esta autorización de pruebas no habilita producción ni otros servicios de pago.
