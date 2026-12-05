# Reservas (fase 5)

## Estructura y migración

Appointment guarda cliente, barbero, instantes UTC, totales, estado e idempotencia.
AppointmentService conserva nombre, precio y duración contratados: no se recalculan al editar el catálogo.
AppointmentAccessToken guarda únicamente hashes de accesos privados; se explicó su necesidad antes de implementarla.

Migración: 20261202010000_add_appointments. Crea estructuras nuevas y activa btree_gist en barberos.
Se revisó antes de aplicarla y se ejecuta atómicamente. No cambia migraciones anteriores.
La exclusión appointments_no_overlap usa UUID y tstzrange(starts_at, ends_at, '[)').
Impide superposición por barbero para cualquier estado distinto de CANCELLED.
Los turnos completados/ausentes conservan su intervalo histórico ocupado.

## Flujo público

1. GET /api/services y GET /api/barbers para seleccionar servicios y profesionales.
2. GET /api/appointments/availability?date=YYYY-MM-DD&serviceIds=UUID1,UUID2&barberId=UUID.
   Omitir barberId consulta cualquier barbero compatible.
3. Conservar quoteVersion y elegir un inicio ofrecido.
4. Generar en el cliente 32 bytes aleatorios criptográficos, codificados en base64url sin padding,
   para Idempotency-Key. Conservar esta clave PRIVADA y el mismo cuerpo hasta recibir la respuesta.
   No usar IDs secuenciales, textos predecibles ni una clave nueva para cada reintento.
5. POST /api/public/appointments, JSON:
   { serviceIds: [UUID, ...], barberId: UUID o null, startsAt: ISO con zona,
     quoteVersion, clientName, clientPhone, notes? }.
   Encabezado: Idempotency-Key.
6. Respuesta 201 (nueva) o 200 (reintento):
   datos.appointment, datos.managementToken, datos.managementExpiresAt, datos.replayed.
7. GET /api/public/appointments/:id con X-Appointment-Token para consultar.
8. POST /api/public/appointments/:id/cancel con el mismo encabezado para cancelar.

Los clientes no requieren cuenta ni DNI. El teléfono debe ser internacional: + y entre 8 y 15
dígitos; se eliminan espacios, guiones y paréntesis. No se verifica su titularidad por SMS.
La respuesta pública enmascara el teléfono y omite observaciones y creador interno.
No se aceptan precio, duración, endsAt ni estado enviados por el cliente.
Los valores económicos se operan con Prisma.Decimal y se devuelven como texto.

## Respuesta perdida e idempotencia recuperable

La clave es un secreto de recuperación: el servidor solo almacena su SHA-256.
También guarda una huella del cuerpo normalizado y del actor que crea el turno.
Una transacción con bloqueo advisory por clave evita duplicados incluso si el modo es cualquier barbero.
Misma clave y mismos datos: misma reserva, sin nueva ocupación y con un acceso privado nuevo.
Misma clave y datos distintos: 409 IDEMPOTENCIA_INCOMPATIBLE.

Cada acceso se genera con randomBytes(32), pero en la base solo queda su hash.
Los accesos anteriores NO se invalidan: todas las respuestas simultáneas pueden gestionarse,
independientemente del orden en que las reciba el navegador.
Todos vencen al mismo instante: 24 horas después del final original del turno.
La clave de recuperación tampoco permite crear otro turno cuando la gestión expiró:
se devuelve 409 GESTION_EXPIRADA y debe intervenir la barbería.
Máximo 32 accesos por reserva; al agotarlos responde 409 LIMITE_RECUPERACION, sin crear otra.
El rate limit por clave permite 10 intentos cada 15 minutos.
Si el cliente pierde tanto la clave de recuperación como todos los tokens recibidos,
no existe recuperación pública por nombre/teléfono: debe contactar a ADMIN.
No almacenar cuerpos, claves ni tokens en logs, exports compartidos o URLs de consulta.

La futura pantalla React puede usar /mi-turno/:id#token=... para transportar el token
en el fragmento, extraerlo y enviarlo en X-Appointment-Token. El backend devuelve el token;
no publica todavía una pantalla ni un enlace funcional de React.
Las respuestas privadas llevan Cache-Control: no-store y Referrer-Policy: no-referrer.

## Disponibilidad y reglas

Zona: America/Argentina/Buenos_Aires. Bloqueos y turnos se guardan como UTC.
Ventana: hoy y hasta la fecha local de hoy + 7 inclusive (no una ventana móvil de 168 horas).
De 1 a 5 servicios distintos; duración total de 1 a 480 minutos.
Se ofrecen inicios cada 15 minutos desde el inicio de la jornada, como en fase 4.
Un servicio completo debe caber en la jornada y no atravesar descansos, bloqueos o turnos RESERVED.
Se revalida al confirmar. Cancelar libera disponibilidad.
Se permite empezar exactamente al terminar otro turno.
En modo cualquiera, se examinan candidatos por UUID ascendente; se asigna el primero compatible
disponible al confirmar. No es un sistema de reparto equilibrado.
Si el catálogo cambió, una nueva reserva responde 409 CATALOGO_CAMBIADO.
Un reintento reconocido conserva el contrato ya creado aunque el catálogo haya cambiado.

La ruta GET /api/barbers/:id/availability?date=...&serviceId=...
delega en el mismo motor con un servicio y devuelve considersAppointments=true.
Conserva el 404 anterior para un servicio no disponible.
La documentación de fase 4 queda superada en su ventana de 60 días y en que no descontaba turnos.

## Transacciones y coherencia de agenda

La confirmación bloquea la clave de idempotencia y los perfiles mediante SELECT FOR UPDATE.
Los candidatos se bloquean en orden estable; las lecturas de servicios bloquean sus filas FOR SHARE.
La transacción usa READ COMMITTED y no realiza llamadas externas.
La exclusión GiST es una segunda garantía: una colisión SQLSTATE 23P01 se traduce en 409.
Se probó también directamente con pg, revirtiendo la inserción rechazada.

Las modificaciones semanales y los bloqueos comparten el bloqueo del perfil.
Se rechazan con 409 TURNOS_AFECTADOS si invalidarían turnos RESERVED futuros o en curso.
También se impide desactivar un perfil con reservas pendientes.
No se cancela ni reprograma automáticamente. ADMIN debe resolver explícitamente los turnos.
Deshabilitar una cuenta por seguridad no cancela reservas: ADMIN debe revisar su agenda.
Los cambios del catálogo/asignaciones afectan nuevas reservas; los contratos previos mantienen snapshots.

## Gestión interna

JWT ADMIN:
- GET /api/appointments?date=... o from/to; filtros barberId, status, pagina, limite.
- GET /api/appointments/:id.
- POST /api/appointments: mismo cuerpo e Idempotency-Key; creador tomado de JWT.
- POST /api/appointments/:id/cancel.

JWT ADMIN o BARBER:
- GET /api/appointments/me: agenda del perfil obtenido desde req.user.id, sin aceptar otro barberId.
- PATCH /api/appointments/:id/status: { status: COMPLETED o NO_SHOW }.
  ADMIN gestiona todos; BARBER únicamente sus turnos.

Se permite RESERVED -> CANCELLED antes del inicio, tanto pública como administrativamente.
COMPLETED y NO_SHOW solo después del fin. No hay retorno desde un estado final.
Repetir el mismo estado es idempotente; cambiar entre estados finales devuelve 409.
No hay reprogramación en esta fase.
La agenda interna contiene teléfono y observaciones necesarios; no se expone al público.

## Límites y pruebas

Disponibilidad: 120 solicitudes/minuto por IP.
Creación pública: 60 solicitudes/15 minutos por IP, y 10/15 minutos por clave.
Acceso privado: 120 solicitudes/15 minutos por IP.
Los límites usan memoria local; un despliegue con varias instancias requiere un store compartido.
No configurar trust proxy abierto. Para React queda configurar CORS con el origen real y permitir
Authorization, Content-Type, Idempotency-Key y X-Appointment-Token. Usar HTTPS fuera de localhost.

- npm run build
- npm run test:appointments
- npm run test:schedules
- npm run test:admin-password
- Servidor de prueba en otra terminal: $env:PORT="3100"; npm run dev
- $env:BARBEROS_INTEGRATION="1"; $env:BARBEROS_TEST_BASE_URL="http://127.0.0.1:3100"; npm run test:integration

Las pruebas solo usan datos ficticios. Se cancelan/desactivan al terminar, sin eliminar filas.
Para comprobar COMPLETED/NO_SHOW se desplazan exclusivamente turnos ficticios al pasado mediante SQL.
Los registros preexistentes se comparan antes y después y permanecen intactos.
