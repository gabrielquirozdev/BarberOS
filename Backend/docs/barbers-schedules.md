# Barberos y horarios (fase 4)

## Modelo

User tiene cero o un BarberProfile (userId único). ADMIN y BARBER pueden tener perfil.
El rol sigue controlando permisos; el perfil controla si la persona ofrece atención.
Desactivar un perfil no desactiva su cuenta ni cambia su rol.

BarberService une perfiles y servicios, con una única fila por pareja y baja lógica.
WeeklyWorkInterval guarda día ISO (lunes=1, domingo=7) y minutos locales desde medianoche.
Puede haber varios intervalos por día. Los huecos representan descansos y los días sin filas activas,
días libres. Se conservan las filas reemplazadas desactivadas.
ScheduleBlock representa descansos puntuales, ausencias y bloqueos mediante instantes UTC.
Sus motivos solo se incluyen en consultas privadas.

Migración: 20261202000000_add_barbers_schedules.
Solo crea tablas, enum, índices, claves foráneas y restricciones de rango en tablas nuevas.
Se aplica atómicamente. No modifica las migraciones anteriores ni las filas existentes.
Las restricciones SQL validan rangos; la exclusión de jornadas superpuestas se valida en la API
y se protege con transacciones y bloqueo de la fila del perfil.

## Endpoints públicos

- GET /api/barbers: perfiles activos de cuentas habilitadas con rol ADMIN o BARBER; pagina y limite.
- GET /api/barbers/:id: datos profesionales sin userId, email ni teléfono privado.
- GET /api/barbers/:id/services: servicios y asignaciones activos; precio decimal como texto.
- GET /api/barbers/:id/availability?date=YYYY-MM-DD&serviceId=UUID.

## Administración (ADMIN)

- GET /api/barbers/admin y GET /api/barbers/admin/:id: incluyen perfiles inactivos.
- POST /api/barbers: { userId, displayName, bio? }. La cuenta debe existir y estar habilitada.
  Para una cuenta nueva, primero usar POST /api/users; no hay un registro público.
- PATCH /api/barbers/:id: displayName, bio y/o active; no cambia userId.
- DELETE /api/barbers/:id: baja lógica.
- PUT /api/barbers/:id/services: { serviceIds: [UUID, ...] }; reemplazo transaccional.
- GET /api/barbers/:id/schedule?from=YYYY-MM-DD&to=YYYY-MM-DD.
- PUT /api/barbers/:id/schedule:
  { version: 0, intervals: [{ weekday: 1, start: "09:00", end: "13:00" }] }.
- GET /api/barbers/:id/blocks?from=YYYY-MM-DD&to=YYYY-MM-DD.
- POST /api/barbers/:id/blocks: { date: "YYYY-MM-DD", kind?, reason? } para un día completo,
  o { startsAt, endsAt, kind?, reason? } con instantes ISO que incluyan Z u offset.
- PATCH /api/barbers/:id/blocks/:blockId: fechas/instantes, kind y/o reason.
- DELETE /api/barbers/:id/blocks/:blockId: baja lógica.

kind admite BREAK, TIME_OFF y UNAVAILABLE (predeterminado).
Un bloqueo dura como máximo 31 días y puede extenderse fuera de la jornada, por ejemplo para
cubrir un día completo o vacaciones. Eso no crea disponibilidad fuera de la jornada.
El rango de consulta abarca como máximo 31 fechas; si se omite, comienza hoy.
No se admiten intervalos semanales que crucen medianoche: dividirlos entre ambos días.
Se admite 24:00 únicamente como cierre.
La ventana de disponibilidad es hoy y los próximos 7 días (actualizada en fase 5).

## Agenda propia (ADMIN o BARBER)

GET /api/barbers/me/schedule?from=YYYY-MM-DD&to=YYYY-MM-DD.
El perfil se obtiene desde req.user.id; no se admite userId por query.
Si no tiene perfil devuelve 404. Puede consultar su histórico aunque el perfil esté inactivo.
Las cuentas deshabilitadas siguen rechazadas por el middleware JWT.

## Concurrencia

Toda modificación de agenda/asignaciones bloquea el perfil mediante SELECT FOR UPDATE.
Las modificaciones semanales envían la versión consultada. Si cambió, responden
409 AGENDA_DESACTUALIZADA en lugar de sobrescribir silenciosamente.
Asignaciones, bloqueos y reemplazos semanales incrementan scheduleVersion.
Consultar nuevamente la agenda después de un 409.

## Disponibilidad

Zona: America/Argentina/Buenos_Aires. La semana representa horas locales recurrentes;
los bloqueos guardan instantes UTC. Las respuestas indican la zona y devuelven slots ISO UTC.
Se unen intervalos consecutivos y se proponen inicios cada 15 minutos desde la apertura.
Un servicio debe caber completo dentro de la jornada y no atravesar ningún bloqueo activo.
Los intervalos son [inicio, fin): se permite comenzar exactamente cuando termina un bloqueo.
Hoy se excluyen inicios pasados. Perfil, cuenta, asignación y servicio deben estar activos.

Desde la fase 5 la respuesta indica considersAppointments=true y descuenta turnos RESERVED.
El motor revalida jornada, bloqueos y turnos dentro de la transacción de confirmación.
Una consulta de disponibilidad no garantiza un cupo confirmado; ver docs/appointments.md.

## Verificación

- npm run build
- npm run test:schedules (pruebas puras sin base).
- npm run test:admin-password (regresión aislada del script).
- Con un backend de prueba iniciado:
  $env:BARBEROS_INTEGRATION="1"
  $env:BARBEROS_TEST_BASE_URL="http://127.0.0.1:3100"
  npm run test:integration

Para iniciar el servidor aislado en otra terminal:
  $env:PORT="3100"; npm run dev
Esto no modifica .env y no requiere detener el backend de 3000.
Las pruebas solo admiten barberos en localhost. Crean filas ficticias y las desactivan al final;
no eliminan físicamente registros ni modifican los preexistentes.
