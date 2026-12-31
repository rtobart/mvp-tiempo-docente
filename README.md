# Tiempo Docente

MVP de acompañamiento de aula. Permite registrar observaciones con rúbricas, publicar retroalimentación, acordar mejoras, programar nuevas visitas y cerrar el proceso con evidencia del avance.

## Empezar

Node.js 22.13 o superior.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Abre http://localhost:3000. Sin variables de Supabase, la aplicación funciona con datos ficticios persistidos en el navegador. Con Supabase configurado, se puede iniciar sesión o explorar la demostración.

Para conectar una base real, completa `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` con el URL y la clave publicable del proyecto. Las migraciones de `supabase/migrations` se ejecutan en orden. El proyecto seleccionado por el propietario ya tiene las migraciones aplicadas. La app utiliza Supabase Auth con correo y contraseña. En Authentication → URL Configuration, usa `https://mvp-tiempo-docente.vercel.app` como Site URL y permite `https://mvp-tiempo-docente.vercel.app/**` y `http://localhost:3000/**` como redirecciones. El formulario de recuperación solicita el enlace y permite establecer una nueva contraseña con la sesión de recuperación. No se requiere una clave de servicio en el cliente.

La producción de Vercel está conectada a GitHub (`rtobart/mvp-tiempo-docente`). Los pushes a `main` generan un despliegue de producción y las demás ramas generan previews.

## Administración

| Tipo de cuenta | Alcance |
| --- | --- |
| Superadmin | Gestiona perfiles globales, solicitudes de membresía y el estado de colegios institucionales y privados. |
| Directivo | Administra el colegio institucional existente elegido al registrarse y aprueba a sus docentes. |
| Privado | Crea y administra colegios privados, genera códigos y aprueba sus docentes. |
| Organización | Crea y administra múltiples colegios institucionales y aprueba sus docentes. |
| Docente | Solicita acceso a múltiples colegios y participa en sus propios acompañamientos cuando cada membresía está activa. |

Cada cuenta se registra con nombre, correo, contraseña y perfil. Las cuentas nuevas quedan pendientes y deben confirmar su correo. Los directivos eligen un colegio institucional existente; los docentes eligen un colegio institucional o introducen el código de un colegio privado. Un docente utiliza la misma cuenta para solicitar membresías adicionales. El estado global y el de cada membresía se comprueban en Postgres antes de acceder a datos académicos. Solo el superadmin puede activar o deshabilitar globalmente los perfiles; los administradores gestionan las membresías dentro de su ámbito.

Desde **Colegios → Administrar colegio**, el superadmin puede habilitar o deshabilitar el establecimiento, el perfil global del responsable y las membresías individuales de docentes o directivos. Al deshabilitar un colegio se suspende su operación y registro de nuevas solicitudes, se conservan sus datos y queda una auditoría del cambio.

Cada instancia de colegio conserva su catálogo de docentes, cursos, rúbricas y procesos independientes, aunque comparta nombre y RBD con un colegio privado de otro espacio. Los códigos privados son reutilizables y el propietario puede renovarlos o revocarlos. La aprobación vincula la ficha docente por UID y colegio, conservando los expedientes existentes. El observador y el docente confirman sus acuerdos desde sus cuentas.

La cuenta inicial de superadmin se autoriza mediante una invitación puntual en `td_private.superadmin_invites` desde una sesión administrativa de base de datos. Al iniciar sesión con su correo confirmado se reclama la invitación una sola vez y se registra la activación. El formulario público contiene exclusivamente los cuatro perfiles ordinarios.

Consulta el [requerimiento de registro y gobernanza](docs/REQUERIMIENTO_REGISTRO_Y_GOBERNANZA.md) para los criterios de aceptación.

## Observabilidad

El perfil Superadmin puede consultar **Observabilidad** para revisar sesiones autenticadas, última actividad, errores técnicos, advertencias y operaciones lentas. Los accesos se atribuyen a la identidad y al momento de inicio de sesión registrados por Supabase Auth. Los errores incluyen operación, código, duración, versión desplegada y un ID de evento, sin registrar contraseñas, códigos privados, parámetros de solicitudes ni contenido académico.

Los diagnósticos usan la base existente y se conservan durante 90 días. La ingestión está acotada a 200 registros anónimos y 2.000 autenticados por día, con un máximo de 100 por cuenta. Supabase Cron limpia diariamente los registros vencidos. Si falla el almacenamiento, la ruta `/api/observability` emite un diagnóstico estructurado en los [logs de Vercel](https://vercel.com/docs/logs/runtime) y el navegador reintenta la entrega. Los [logs nativos de Supabase Auth](https://supabase.com/docs/guides/auth/audit-logs) complementan las sesiones que llegaron a la aplicación. La observabilidad no requiere otro servicio ni credenciales adicionales.

## Reglas de negocio

1. El proceso pertenece a un colegio, docente, curso y rúbrica. Solo puede haber un proceso abierto por combinación docente/curso. Las referencias deben pertenecer al mismo colegio.
2. La rúbrica tiene de 1 a 30 indicadores agrupados por dimensión, cada uno con ponderación entera de 1 a 5. Se utiliza una escala de 0 a 3 (Inicial, En desarrollo, Logrado, Destacado). La rúbrica publicada es reutilizable e inmutable; los procesos conservan la versión utilizada.
3. Una observación requiere asignatura, fecha y evidencia descriptiva. La fecha debe ser posterior a la visita anterior y no futura. Todos los indicadores deben tener puntuación.
4. El porcentaje de logro es el resultado redondeado de `100 × sum(puntaje × peso) / sum(3 × peso)`. Las categorías provisionales del MVP son Inicial (0–39%), En desarrollo (40–59%), Logrado (60–79%) y Destacado (80–100%).
5. Después de cada observación, el observador publica retroalimentación, un acuerdo de mejora y la fecha de la próxima visita (posterior a la observación).
6. El observador y el docente confirman el mismo registro desde sus cuentas. Se guardan la identidad de la cuenta autenticada y las marcas de tiempo de ambas firmas; ningún actor puede firmar por el otro. El contenido publicado es inmutable. Estas firmas representan aceptación registrada en la aplicación.
7. El seguimiento se habilita cuando ambas partes firmaron. En la nueva observación se vuelven a medir los mismos indicadores y se evalúa el acuerdo anterior (Pendiente, En progreso o Logrado, con evidencia). El ciclo puede repetirse.
8. El cierre requiere al menos dos observaciones. El último feedback registra el avance del acuerdo anterior y un acuerdo para el próximo proceso. Ambas firmas cierran el proceso, que queda disponible como historial.
9. El resumen muestra evolución en puntos porcentuales, avances por indicador y acuerdos logrados sobre acuerdos evaluados. El observador puede comparar con otros procesos del mismo colegio que utilizan la misma rúbrica, tomando el último resultado de cada proceso.
10. Postgres valida las transiciones y bloquea las mutaciones directas de las tablas. Las operaciones están autorizadas por identidad confirmada y alcance de colegio; RLS limita las consultas. Se serializan la creación de procesos y las transiciones de cada ciclo.

## Validación

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

La prueba SQL en `supabase/tests/accompaniment.sql` ejecuta un escenario integrado con cuentas sintéticas y revierte todos los registros al finalizar. Ejecutar como administrador SQL del proyecto.

El MVP usa Next.js, TypeScript y Supabase (Postgres y Auth). La interfaz en español utiliza una navegación lateral y tablas minimalistas, con formularios laterales.
