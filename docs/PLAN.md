# Plan del proyecto: Reservas

App fullstack para que un negocio pequeño (barbería, consultorio, cancha...) gestione citas.
Los clientes ven horarios libres y reservan; el administrador gestiona servicios, horarios y citas.

## Roles

- **client**: se registra, ve servicios, reserva, cancela o reprograma sus propias citas.
- **admin**: crea y edita servicios, define el horario del negocio, ve y gestiona todas las citas.

## Modelo de datos (Fase 1)

Supuesto inicial: el negocio atiende **una cita a la vez** (un solo profesional).
Más adelante se puede añadir una tabla `staff` para varios profesionales.

| Tabla | Campos principales |
| --- | --- |
| `users` | id, email (único), hashed_password, full_name, role (`client`/`admin`), created_at |
| `business_settings` | id (siempre 1), timezone (IANA, p. ej. `America/Bogota`), currency (ISO 4217, p. ej. `COP`) |
| `services` | id, name (único sin distinguir mayúsculas), description, duration_minutes (5–480, múltiplo de 5), price (Numeric), is_active, created_at |
| `business_hours` | id, weekday (0=lunes … 6=domingo), opens_at, closes_at (hora local del negocio; sin tramos solapados ni contiguos, garantizado con `EXCLUDE`) |
| `bookings` | id, client_id → users, service_id → services, starts_at, ends_at, status (`confirmed`/`cancelled`), price (copia del precio al reservar), cancelled_at (solo si está cancelada), created_at |

Reglas importantes:
- Fechas y horas se guardan como `timestamptz` en UTC. La zona horaria del negocio vive en la
  tabla `business_settings` (la elige el administrador desde la app, no es una variable de
  entorno) y se usa para calcular los horarios disponibles. Los clientes ven siempre la hora
  del negocio; si su equipo está en otra zona, la interfaz lo indica ("hora de Bogotá").
- La moneda también la elige el administrador. Cambiarla **no convierte** los precios.
- Los servicios no se borran: se archivan con `is_active = false` (las citas los referencian).
- `time` no puede representar 24:00: el cierre más tardío de un tramo es 23:59.
- **No puede haber dos citas confirmadas que se solapen.** Se garantiza en la base de datos con
  una restricción de exclusión de PostgreSQL (extensión `btree_gist`):
  `EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&) WHERE (status = 'confirmed')`.
  La API además valida antes de insertar para dar un mensaje de error claro (409 Conflict).

## Autenticación

Implementada a mano para aprender cómo funciona:
- Hash de contraseñas con **Argon2** (`pwdlib[argon2]`). Nunca se guarda la contraseña en texto plano.
- **Access token** JWT (`PyJWT`), dura 15 minutos, se devuelve en el JSON del login y el frontend
  lo guarda **solo en memoria** (no en localStorage). Se envía en `Authorization: Bearer <token>`.
- **Refresh token** JWT, dura 7 días, va en una cookie `httpOnly`, `SameSite=Lax`, `path=/api/auth`.
  Cuando el access token expira, el frontend llama a `/api/auth/refresh` y obtiene uno nuevo.
- Endpoints: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/refresh`,
  `POST /api/auth/logout`, `GET /api/auth/me`.
- Dependencias de FastAPI: `get_current_user` y `require_admin`.

Limitaciones conocidas y pendientes (decididas al implementar la autenticación):
- Los tokens no se guardan en la base de datos: el logout solo borra la cookie y un refresh token
  robado vale hasta que caduca. Revocación real (tabla de `jti` o `token_version` en `users`)
  → Fase 4.
- Sin límite de intentos en `/login` y `/register` (rate limiting) → Fase 3.
- El registro devuelve 409 si el email existe, lo que permite saber qué emails están registrados.
  Es lo habitual en este tipo de app; se acepta.
- Sin sincronización entre pestañas: cerrar sesión en una no afecta a otra hasta que su token
  caduca (15 min). Mejora opcional: `BroadcastChannel`.
- Si el access token caducó y la renovación también falla (p. ej. se cerró sesión en otra
  pestaña), `GET /api/services` responde 401 una vez y la portada muestra un error; "Reintentar"
  ya funciona porque la sesión quedó cerrada. Mejora opcional: que `apiFetch` repita las
  peticiones públicas sin token tras una renovación fallida.
- Si el logout no llega al servidor (sin conexión), la cookie sigue viva: la interfaz avisa al
  usuario de que vuelva a cerrar sesión cuando tenga conexión.
- Tope de 3 citas por venir por cliente (hecho en la Fase 2). Una sola persona con varias
  cuentas aún podría ocupar muchos huecos; se aceptará hasta tener rate limiting (Fase 3).
- El tope de 3 y el corte de 2 h para cancelar son constantes en el código
  (`services/bookings.py`), no ajustes del negocio. El tope depende del aislamiento READ
  COMMITTED de PostgreSQL (el predeterminado).
- `GET /api/bookings/me` devuelve como mucho 50 citas por sección (próximas / historial), sin
  paginación; la página avisa cuando llega al tope. Si el historial crece: paginación por cursor
  (`before=<starts_at,id>`).
- **Despliegue:** con frontend y API en dominios distintos (Vercel + Render), `SameSite=Lax`
  impide enviar la cookie. Habrá que servir la API bajo el mismo dominio (rewrite de `/api` en
  Vercel) o usar `SameSite=None; Secure` con protección CSRF.

## Fases

### Fase 0 – Preparación ✅
- [x] Monorepo con `backend/` y `frontend/`
- [x] Docker Compose con PostgreSQL, API y frontend
- [x] FastAPI con configuración, conexión a BD, Alembic y `GET /api/health`
- [x] React + Vite + TypeScript + Tailwind + React Router + TanStack Query consumiendo `/api/health`
- [x] Test del endpoint de salud

### Fase 1 – Versión mínima
- [x] Infraestructura de tests: base de datos `*_test` separada, recreada y migrada en cada
      ejecución; cada test en una transacción que se deshace (`tests/conftest.py`)
- [x] Modelo `User` + migración
- [x] Autenticación completa (registro, login, refresh, logout, me) + tests
- [x] Sistema de diseño "Tinta y resaltador" (tokens, tipografías, skeletons) → `docs/DESIGN.md`
- [x] Páginas de registro e inicio de sesión (React Hook Form + Zod), sesión con TanStack Query
      (`['auth','me']`, sin Context propio), renovación del token al recibir 401 y rutas
      protegidas (`RequireAuth`, `RequireAdmin`)
- [x] Modelos `Service` y `BusinessHours` + CRUD solo para admin + tests (más
      `BusinessSettings` con zona horaria y moneda, y `OptionalUser` para rutas públicas que
      muestran más a un admin)
- [x] Página pública de servicios: es la portada (`/`). Carta de precios con la moneda del
      negocio y horario semanal con el día de hoy (en la zona del negocio); aviso de zona
      horaria solo si el reloj del visitante marca otra hora. Reemplaza al panel de salud
- [x] Endpoint `GET /api/availability?service_id=&date=` que devuelve los horarios libres + tests.
      Público. Huecos cada 15 min desde la apertura de cada tramo, el servicio cabe entero en
      el tramo, horas en UTC (el frontend las muestra en la zona del negocio). Fecha pasada o
      a más de 60 días → 422. Cambios de hora: las horas inexistentes no se ofrecen y la
      repetida sale una vez. Las citas confirmadas se descuentan de los huecos
- [x] Modelo `Booking` con restricción de exclusión + `POST /api/bookings` + tests de solapamiento.
      `EXCLUDE USING gist (tstzrange(starts_at, ends_at) WITH &&) WHERE status = 'confirmed'`
      (rangos `[)`: una cita que empieza cuando acaba otra no choca) y `CHECK ends_at > starts_at`.
      Solo clientes (admin → 403). El cuerpo lleva `service_id` + `starts_at`; `ends_at` lo
      calcula el servidor. Hora que no es un hueco válido → 422; hueco ya ocupado → 409, tanto
      por la comprobación previa como por la restricción si dos peticiones llegan a la vez.
      Test de concurrencia con dos conexiones reales
- [x] Flujo de reserva en el frontend (elegir servicio → día → hora → confirmar). Diseño "la
      ficha de cita": `/reservar?servicio=&dia=&hora=` (la selección vive en la URL y sobrevive
      al login), `/reservar/confirmar` y `/reservar/listo`. Semana de días y horas con radios
      nativos, horas en la zona del negocio. Sin sesión, el login devuelve a la confirmación;
      los admin no reservan. Un 409 deja la hora tachada y el foco en "Elegir otra hora"
- [x] Página "Mis citas" para el cliente. `GET /api/bookings/me?scope=upcoming|past` (solo
      clientes; cada cita trae el nombre del servicio, que no se pierde si se archiva). Próximas =
      confirmadas que no han terminado (una en curso sigue ahí); las canceladas van al historial.
      La cita guarda una copia del precio al reservar (`bookings.price`), así una cita antigua
      muestra lo que costó. Página: la próxima cita como ficha, historial agrupado por mes

### Fase 2 – Funcionalidad completa
- [ ] Panel de administración con vista de calendario (día/semana)
- [ ] Pantallas de admin para servicios, horario y configuración del negocio. Zona horaria con
      un botón "Detectar" que la sugiere con `Intl.DateTimeFormat().resolvedOptions().timeZone`
      (sin pedir la ubicación) y el admin confirma o cambia; listas de zonas y monedas con
      `Intl.supportedValuesOf`. Avisar de que cambiar la zona mueve la hora local en que se
      muestran las citas y que cambiar la moneda no convierte los precios
- [x] Cancelar citas (cliente) + tope de 3 citas por venir. `POST /api/bookings/{id}/cancel`:
      la cita de otro cliente da el mismo 404 que una que no existe; se puede cancelar hasta 2 h
      antes (con menos, o ya empezada → 409); cancelar dos veces devuelve 200 sin cambios. La
      cita guarda `cancelled_at` (CHECK: existe si y solo si está cancelada). El tope cuenta las
      mismas citas que "Próximas" (una en curso cuenta) con la fila del usuario bloqueada
      (`FOR NO KEY UPDATE`) para que dos reservas a la vez no se lo salten. Los 409 llevan un
      `code` (`slot_taken`, `booking_limit_reached`, `cancellation_closed`). Interfaz:
      confirmación en el mismo sitio de la cita, sin ventana modal
- [x] Reprogramar citas (cliente), con las mismas reglas que cancelar (hasta 2 h antes de la hora
      actual). Se mueve la misma cita (UPDATE): conserva id, precio y duración aunque el servicio
      haya cambiado o esté archivado. Solo se bloquea la fila de la cita: mover no cambia cuántas
      citas por venir tiene el cliente, así que no hace falta el tope ni bloquear al usuario.
      Pedir la misma hora responde 200 sin cambios (un reintento nunca falla)
  - [x] API: `POST /api/bookings/{id}/reschedule` (409 `reschedule_closed` / `slot_taken`) y
        `GET /api/bookings/{id}/availability`, solo para su dueño, que no cuenta la propia cita
        como ocupada. Las escrituras de citas se turnan con un candado de Postgres
        (`pg_advisory_xact_lock`): sin él, dos peticiones a la misma hora se interbloqueaban en la
        restricción de exclusión (antes, un 500)
  - [x] Interfaz: `/mis-citas/:id/reprogramar?dia=&hora=`, sin paso extra de confirmación: se
        elige día y hora y se confirma en la misma página. La hora anterior se ve tachada en tinta
        con "Antes" y la nueva debajo ("el renglón corregido", en `docs/DESIGN.md`). Si el
        servidor guardó el cambio pero la respuesta se perdió, se trata como éxito
- [ ] Cancelar citas desde el admin, guardando quién canceló (`cancelled_by`)
- [ ] Bloqueos de horario (vacaciones, festivos)
- [ ] Correos de confirmación y cancelación (Resend o similar), enviados en segundo plano
- [ ] Script de datos de ejemplo (`seed`) con un admin y servicios de prueba

### Fase 3 – Calidad y despliegue
- [ ] Cobertura de tests razonable en el backend; tests de componentes clave en el frontend (Vitest).
      Empezar por la renovación del token de `src/lib/api.ts` y los esquemas de Zod (ya
      verificados a mano con scripts en la Fase 1)
- [x] GitHub Actions: lint + tests en cada push y pull request (adelantado a la Fase 1,
      `.github/workflows/ci.yml`)
- [ ] Despliegue: backend + Postgres en Render o Railway, frontend en Vercel
- [ ] README final con capturas, enlace a la demo, diagrama de arquitectura y decisiones técnicas

### Fase 4 – Extras para destacar
- [ ] Recordatorios automáticos 24 h antes de la cita (tarea programada)
- [ ] Iniciar sesión con Google (OAuth)
- [ ] Panel de estadísticas (reservas por semana, servicios más pedidos, horas pico)
- [ ] Pagos en modo de prueba (Stripe o Mercado Pago)
- [ ] Varios profesionales (tabla `staff`)
