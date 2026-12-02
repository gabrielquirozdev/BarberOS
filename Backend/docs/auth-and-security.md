# Autenticación y revisión de dependencias

## Configuración y ejecución

Ejecutar los comandos desde Backend. La aplicación requiere DATABASE_URL y JWT_SECRET.
JWT_SECRET contiene de 32 a 64 bytes aleatorios codificados en base64, sin valor por defecto.
JWT_ISSUER y JWT_AUDIENCE tienen valores predeterminados documentados en .env.example.
El secreto local no se registra en Git ni debe compartirse entre entornos.

- npm run build: compila el backend y verifica los tipos del script administrativo.
- npm run dev: inicia el servidor de desarrollo.
- npm run admin:create: solicita datos y contraseña con entrada oculta en una terminal interactiva.
  No se ejecuta automáticamente. No pasar contraseñas como argumentos.
- Para pruebas, iniciar el servidor en otra terminal y luego ejecutar:
  $env:BARBEROS_INTEGRATION="1"; npm run test:integration

Las pruebas usan exclusivamente barberos en localhost; crean filas ficticias y las conservan
desactivadas. No borran ni alteran registros preexistentes.
La prueba del administrador inicial puede crear una cuenta ficticia mediante el servicio interno,
pero la desactiva al terminar; nunca crea un administrador real para el proyecto.
El comando interactivo rechaza entrada no TTY. La interacción visual de contraseña debe revisarse
manualmente antes del primer alta real, que requiere autorización del responsable.

## Contrato y permisos

POST /api/auth/login recibe email y password; solo ADMIN y BARBER activos pueden ingresar.
Devuelve datos.accessToken, tokenType, expiresIn (900 segundos) y usuario sin hash.
GET /api/auth/me requiere Authorization: Bearer <token> y rol ADMIN o BARBER.

JWT se firma con HS256. Solo contiene sub, iat, exp, iss y aud.
La verificación fija algoritmo, emisor, audiencia, vencimiento y duración máxima de 15 minutos.
El middleware consulta el usuario y rol actual en la base en cada petición protegida.

GET /api/services y GET /api/services/:id siguen públicos y solo devuelven servicios activos.
Todo /api/users y POST/PATCH/DELETE /api/services requieren ADMIN.
No existe registro público. El rol solo puede asignarlo un administrador autenticado.
Un administrador no puede desactivarse a sí mismo.
Credenciales incorrectas, cuenta inexistente, desactivada o CLIENT reciben el mismo 401.
JWT inválido o vencido: 401; permisos insuficientes: 403; demasiados intentos: 429.

El login limita 10 intentos fallidos por cuenta normalizada y 100 por IP cada 15 minutos.
Los contadores están en memoria por proceso. Para varias instancias se requiere un store compartido.
No habilitar trust proxy indiscriminadamente; configurar el proxy real antes de desplegar.

No hay refresh token ni revocación individual. Borrar el token del cliente no invalida una copia
robada antes del vencimiento. Desactivar la cuenta sí bloquea sus siguientes peticiones.
Para el frontend se recomienda conservar el token en memoria. Usar HTTPS fuera de localhost,
definir CORS para el origen real y no registrar tokens, contraseñas ni cuerpos de login.

## Administrador inicial

El comando busca el rol ADMIN y aplica las validaciones de usuarios.
Serializa ejecuciones mediante pg_advisory_xact_lock dentro de una transacción.
Rechaza el alta si ya existe un ADMIN activo o si el email ya pertenece a otra cuenta.
No promueve cuentas, no sobrescribe contraseñas y no cambia usuarios existentes.
Se permite inicializar nuevamente si todos los administradores están desactivados:
requiere acceso local confiable a la base y un email nuevo.
No se modificaron el esquema Prisma ni las migraciones.

## Dependencias y límites de la auditoría (1 de diciembre de 2026)

- cross-spawn pasó de 7.0.6 a 7.1.2 por sus rangos existentes, sin override.
  Sus consumidores son cross-env (Argon2) y foreground-child (herramientas de Prisma).
  7.1.1 corrige otro caso de inyección de Windows que seguía afectando a 7.1.0.
  7.1.2 corrige la regresión de rutas de archivos batch introducida por las correcciones.
  Se comprobaron el arranque, las pruebas Argon2, npm scripts y la CLI de Prisma en Windows.
  Fuentes:
  https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.1
  https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.2

- Prisma y @prisma/config permanecen en 7.10.1, la última versión 7 estable consultada.
  @prisma/config fija effect 3.20.0. El override está limitado a ese consumidor y usa 3.22.5,
  dentro de la misma versión mayor de Effect. El aviso se corrige desde 3.22.1.
  El override debe retirarse cuando una versión compatible de Prisma use Effect corregido.
  Pasaron prisma validate, migrate status, build y las suites de integración.
  @prisma/config no utiliza Schema.TemplateLiteral en su código instalado.
  Fuente: https://github.com/advisories/GHSA-7589-6fvf-x4pw

- npm audit informa cero vulnerabilidades en el árbol de paquetes tras la corrección.
  Esto no acredita que todo el código de proveedores esté libre de fallos.
  prisma/build/cli.js aún contiene una referencia a Effect 3.20.0 y funciones TemplateLiteral
  embebidas: un override no reescribe ese bundle y npm audit no inventaría otra versión
  para ese código. No se parcheó código dentro de node_modules.
  No se encontró un camino desde los endpoints HTTP de BarberOS hacia esa CLI;
  los handlers usan el cliente Prisma y Zod, no Schema.TemplateLiteral de Effect.
  La explotación requiere aplicar un esquema afectado a entrada no confiable.
  No se certificaron todos los caminos internos de la CLI. Mantener configuración y archivos
  de CLI bajo control local y seguir la actualización de Prisma 7.
  Este residual de herramientas no bloquea la implementación local de JWT y no debe
  interpretarse como exposición comprobada de la API.
