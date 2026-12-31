# Requerimiento técnico de registro, activación y gobernanza

**Estado** — Implementado y desplegado. Validado con pruebas de dominio, pruebas SQL transaccionales y el flujo de membresías en demostración.

## 1. Objetivo

Implementar el registro de usuarios con aprobación explícita, una administración central de la plataforma y el aislamiento de los espacios de trabajo institucionales y privados. Mantener el flujo de observación, retroalimentación, firma y seguimiento existente conforme a los permisos de cada perfil.

## 2. Perfiles y permisos

| Permiso | Superadmin | Organización | Directivo | Privado | Docente |
| --- | --- | --- | --- | --- | --- | --- |
| Activar y deshabilitar cualquier perfil | Sí | — | — | — | — |
| Activar y deshabilitar membresías de docentes | Todos los colegios | Sus colegios institucionales | Su colegio | Sus colegios privados | — |
| Habilitar y deshabilitar colegios | Todos los colegios | — | — | — | — |
| Crear colegios institucionales | Sí | Sí, su organización | — | — | — |
| Crear colegios privados | — | — | — | Sí, su espacio | — |
| Generar y renovar códigos de inscripción privada | — | — | — | Sus colegios privados | — |
| Administrar la operación de un colegio | — | Sus colegios | Su colegio | Sus colegios privados | — |
| Consultar su propio acompañamiento y firmar acuerdos | — | — | — | — | Sí, en todos sus colegios autorizados |

- El superadmin puede consultar y gestionar perfiles, solicitudes y establecimientos de toda la plataforma. Deshabilitar un colegio bloquea su operación y nuevas inscripciones, conserva sus membresías y registra el cambio en `td_school_events`. El acceso al contenido académico se define separadamente del permiso de administración global.
- Una organización activa puede crear y administrar múltiples colegios institucionales. Cada colegio pertenece a una organización o a un espacio institucional habilitado por el superadmin.
- Un directivo debe estar asociado a un solo colegio institucional existente. Sus acciones operativas se limitan a ese establecimiento. La creación de colegios está reservada al superadmin y a las organizaciones o privados según el tipo de espacio.
- Un privado activo puede crear múltiples colegios en su espacio de trabajo, generar códigos de inscripción para cada uno y activar o deshabilitar las membresías de sus docentes. Sus datos son independientes de los colegios institucionales y de los espacios de otros privados.
- Un docente tiene una única cuenta y puede pertenecer a múltiples colegios institucionales y privados, incluso dentro del mismo espacio de trabajo. El acceso a sus evaluaciones y la firma de acuerdos se conceden de forma independiente en cada colegio cuya membresía esté activa.

## 3. Registro de usuarios

El formulario público solicita nombre completo, correo electrónico, contraseña y tipo de perfil. El superadmin se aprovisiona mediante un procedimiento administrativo protegido y queda excluido de las opciones del formulario público.

| Perfil solicitado | Información adicional obligatoria | Validación de registro |
| --- | --- | --- |
| Organización | Nombre de la organización | Crea una solicitud de perfil. El espacio de trabajo se habilita al aprobarla. |
| Directivo | Colegio institucional | Selección de un colegio institucional activo y existente. |
| Privado | Ninguna | Su espacio de trabajo se habilita al aprobarlo. |
| Docente | Colegio institucional o código de inscripción privado | Selección de un colegio institucional activo y existente, o ingreso manual de un código válido de un colegio privado. |

El selector público muestra únicamente los datos mínimos de identificación de los colegios institucionales habilitados, por ejemplo nombre, comuna y RBD cuando corresponda. Si el colegio institucional que necesita un directivo o docente no existe en el catálogo, se informa que debe ser incorporado por una autoridad habilitada antes de completar el registro.

El servidor valida la información adicional, las referencias al colegio y el tipo de perfil, incluso si el cliente envía una petición manipulada. La solicitud queda asociada al UID de Supabase Auth y al colegio seleccionado cuando corresponda.

### 3.1. Inscripción mediante código privado

1. El privado activo genera un código de inscripción asociado a una instancia específica de colegio de su espacio de trabajo y lo comparte directamente con los docentes que desea acompañar.
2. El docente selecciona la opción de inscripción mediante código e ingresa el valor manualmente. Durante el registro inicial proporciona además los datos básicos de su cuenta. Si ya posee una cuenta docente, utiliza la opción de vincular colegio desde su sesión existente.
3. El servidor valida el código y el estado del colegio privado. Si es válido, registra una solicitud de membresía `pending` vinculada al UID del docente y al colegio exacto identificado por el código.
4. El propietario privado consulta las solicitudes de sus colegios y puede aprobarlas o deshabilitarlas. El código identifica el colegio y permite solicitar inscripción. La aprobación explícita habilita su acceso académico.

Cada colegio privado dispone de un código alfanumérico aleatorio, único, reutilizable por diferentes docentes y revocable por su propietario. Se permite regenerarlo cuando sea necesario, invalidando el anterior para nuevas solicitudes. Los códigos se almacenan mediante hash, se muestran al propietario al generarse y se verifican en servidor con limitación de intentos. Los códigos inválidos o revocados se rechazan, y un nuevo intento para el mismo usuario y colegio reutiliza su membresía existente. La aprobación de solicitudes previas se mantiene independiente de la rotación del código.

### 3.2. Incorporación a colegios adicionales

Un docente registrado puede solicitar nuevas membresías desde su sesión, seleccionando otro colegio institucional o ingresando otro código privado. Se utiliza el mismo UID y una solicitud por cada colegio. Las membresías existentes conservan su estado mientras se tramita una nueva solicitud.

## 4. Ciclo de activación

El estado global del perfil se gestiona independientemente del estado de cada membresía a un colegio.

| Estado | Acceso |
| --- | --- |
| `pending` | Solicitud registrada. Puede consultar su estado y, si es docente, solicitar otras membresías. |
| `active` | Perfil habilitado; las funciones académicas requieren además una membresía activa en el colegio. |
| `disabled` | Acceso operativo bloqueado en toda la plataforma si se aplica al perfil global, o en un colegio específico si se aplica a una membresía. |

1. El usuario registra su cuenta mediante Supabase Auth y confirma su correo.
2. Se registra el perfil nuevo en estado `pending` y, si corresponde, su primera membresía también en `pending`, incluso si Supabase ha autenticado una sesión válida.
3. El superadmin puede aprobar cualquier perfil y membresía. Una organización o un directivo activos pueden aprobar las membresías de docentes de sus colegios institucionales. Un privado activo puede aprobar las membresías de docentes de sus propios colegios privados.
4. La activación exige correo confirmado y una asociación válida para directivos y docentes. En una organización o privado, la primera activación habilita su espacio de trabajo. Al aprobarse la primera membresía de un docente cuyo perfil global está pendiente, se activa también su perfil global en la misma transacción.
5. Cada membresía adicional se aprueba individualmente. Una aprobación o deshabilitación local afecta exclusivamente el colegio correspondiente. Por ejemplo, un docente habilitado en Colegio A y pendiente en Colegio B conserva su acceso a Colegio A.
6. La deshabilitación global, reservada al superadmin, bloquea el acceso a todos los colegios desde la siguiente petición protegida, incluidas las sesiones previamente iniciadas. Una aprobación local respeta el bloqueo global. Al reactivar globalmente un perfil, se recupera únicamente el acceso a las membresías que siguen activas.
7. Cada transición guarda el ámbito de la acción, estado anterior, nuevo estado, actor, fecha y motivo cuando corresponda. Los registros académicos históricos y las firmas se conservan.

## 5. Colegios institucionales y privados

Cada espacio de trabajo posee su propio identificador, y cada instancia de colegio tiene un identificador independiente. Todos los cursos, fichas de docentes, rúbricas, procesos, observaciones y acuerdos referencian la instancia específica del colegio.

| Espacio | Colegio | Visible en registro público | Administradores |
| --- | --- | --- | --- |
| Organización X | Colegio A (instancia institucional) | Sí, si está habilitado | Organización X y directivos asignados |
| Privado 1 | Colegio A (instancia privada 1) | — | Privado 1 |
| Privado 2 | Colegio A (instancia privada 2) | — | Privado 2 |

Los tres colegios pueden representar el mismo establecimiento físico y compartir nombre o RBD, pero mantienen IDs, catálogos y expedientes separados. Los duplicados dentro de un mismo espacio se validan por RBD cuando se dispone de él y, en su ausencia, por nombre y comuna normalizados. La propuesta para el catálogo institucional es mantener una sola instancia pública por RBD, para que el docente pueda identificar de forma inequívoca el establecimiento a seleccionar.

Los colegios privados mantienen sus fichas de docentes y permiten la participación de docentes con una membresía activa obtenida mediante código y aprobación del propietario. Su identificación mediante correo electrónico por sí sola no concede acceso a un usuario de otro espacio. Un mismo docente puede participar en los tres colegios del ejemplo con su misma cuenta y expedientes independientes en cada instancia. Las observaciones, retroalimentaciones y firmas se consultan dentro del colegio autorizado que corresponda.

## 6. Modelo de datos propuesto

Se ampliará el esquema Supabase existente mediante migraciones versionadas. Los nombres de tablas son orientativos y se ajustarán a las convenciones actuales del repositorio.

| Entidad | Campos principales y relaciones |
| --- | --- |
| `td_profiles` | `user_id` (PK, FK a `auth.users`), `full_name`, `role`, `status`, `created_at`, `activated_at`, `activated_by`, `disabled_at` |
| `td_workspaces` | `id`, `kind` (`institutional` / `private`), `owner_user_id`, `name`, `status`, `created_at` |
| `td_schools` | `id`, `workspace_id`, `name`, `rbd`, `commune`, `status` |
| `td_school_memberships` | `user_id`, `school_id`, `role`, `status`, fechas y actor de aprobación; unicidad por usuario y colegio |
| `td_school_join_codes` | `id`, `school_id` (colegio privado), `code_hash`, `created_at`, `created_by`, `revoked_at`; un código vigente por colegio, hash único |
| `td_profile_events` | `id`, `user_id`, `actor_id`, `school_id` (cuando aplique), `scope` (`profile` / `membership`), `previous_status`, `new_status`, `reason`, `created_at` |
| `td_school_join_code_events` | `id`, `school_id`, `code_id`, `actor_id`, `action` (`create` / `revoke`), `created_at` |
| `td_teachers` | Ficha académica por colegio. Referencia explícita al UID del docente cuando la membresía está autorizada. |

Un directivo tiene una única afiliación institucional vigente. Un docente tiene tantas membresías como colegios institucionales o privados a los que se haya inscrito, con un estado independiente por colegio. Las escuelas institucionales pueden tener varios directivos aprobados. El dato del espacio de trabajo determina la visibilidad pública del colegio junto con su estado. La unicidad de la ficha docente vinculada por `school_id` y `user_id` impide que una segunda solicitud genere un expediente duplicado.

## 7. Arquitectura y autorización

- Next.js conserva la interfaz y Supabase Auth gestiona la identidad y confirmación de correo.
- Postgres conserva los roles oficiales, estados, relaciones y auditoría. Los roles y el estado de un perfil se verifican en la base de datos antes de cada operación protegida. El rol declarado en el formulario constituye una solicitud hasta su aprobación.
- Las políticas RLS de lectura y las funciones de escritura deben comprobar perfil activo, membresía vigente, tipo del espacio y pertenencia al colegio. Se actualizarán las funciones existentes de autorización de `td_command` para reflejar la nueva gobernanza.
- Un RPC o endpoint específico devuelve información mínima del catálogo público institucional. Las tablas de perfiles, docentes y expedientes permanecen sujetas a sus permisos de acceso.
- Un RPC o endpoint de inscripción por código resuelve únicamente colegios privados vigentes. La solicitud autenticada registra el UID y la membresía vinculada en una transacción. Los hashes y valores de los códigos se mantienen fuera del catálogo público, de las respuestas de otras cuentas y de los registros de aplicación.
- Las transiciones de activación/deshabilitación y la creación de espacios o membresías se realizan en transacciones, con validación de autoridad y registro de auditoría. Los reintentos mantienen la unicidad de los perfiles y asociaciones.
- Las lecturas académicas del docente filtran por UID del docente, membresía activa e instancia de colegio. Cada firma verifica que la visita pertenezca a ese expediente y que el actor tenga acceso vigente al colegio.
- El superadmin inicial se asigna por UID de una cuenta verificada mediante un procedimiento administrativo puntual. Su correo exacto debe confirmarse antes de provisionar el acceso.

## 8. Interfaces

- **Registro:** selector de perfil y campos condicionales, búsqueda de colegios institucionales o entrada manual de código privado para docentes, y confirmación de solicitud.
- **Activación pendiente:** vista disponible tras iniciar sesión que informa el estado y bloquea las rutas operativas.
- **Superadmin:** panel de solicitudes y perfiles con filtros por tipo, estado y colegio, altas de colegios institucionales y mantenedor por colegio. Desde el mantenedor puede cambiar el estado del establecimiento, activar o deshabilitar la cuenta global del responsable y gestionar las membresías de docentes y directivos del colegio. El historial registra los cambios de estado.
- **Organización:** administración de sus colegios institucionales y solicitudes de docentes de dichos colegios.
- **Directivo:** espacio del colegio asignado y gestión de solicitudes de docentes.
- **Privado:** listado y creación de colegios en su espacio privado, generación y renovación de códigos por colegio, gestión de solicitudes de docentes y acceso a sus fichas y evaluaciones.
- **Docente:** selector de sus colegios institucionales y privados con estado de cada membresía, opción para solicitar acceso a otro colegio y acceso a sus propios acompañamientos y firmas en cada colegio aprobado.

## 9. Migración y compatibilidad

1. Inventariar los usuarios y colegios existentes, junto con sus eventuales firmas y procesos.
2. Incorporar perfiles, espacios y membresías mediante una migración que preserve los IDs académicos existentes.
3. Clasificar los colegios anteriores según el tipo de su propietario. Para colegios creados previamente por directivos, confirmar su asignación institucional con el superadmin.
4. Vincular las fichas de docentes existentes a las cuentas verificadas mediante UID y colegio, revisar las solicitudes preexistentes y aprobar explícitamente las cuentas y membresías que deban conservar acceso. Configurar la cuenta inicial de superadmin antes de activar la nueva restricción.
5. Verificar el aislamiento y las transiciones de permisos en pruebas de dominio y SQL. Probar los flujos en una preview antes de migrar producción.

## 10. Criterios de aceptación

| ID | Escenario | Resultado esperado |
| --- | --- | --- |
| CA-01 | Registro de cualquiera de los cuatro perfiles públicos | Se crea un perfil pendiente y la sesión tiene acceso únicamente a su estado. |
| CA-02 | Superadmin aprueba una organización o privado con correo confirmado | El perfil se activa y puede crear colegios de su tipo. |
| CA-03 | Un directivo intenta registrarse sin un colegio existente | El formulario y el servidor rechazan la solicitud. |
| CA-04 | Un directivo activo intenta crear un colegio por interfaz o petición directa | Operación rechazada por el servidor. |
| CA-05 | Un docente intenta seleccionar un ID de colegio privado | Identificador rechazado, incluso manipulando la solicitud. |
| CA-06 | Un directivo aprueba un docente de su propio colegio | El docente adquiere acceso a su espacio y a sus propios registros. |
| CA-07 | Una organización aprueba un docente de un colegio de otra organización | Operación rechazada por el servidor. |
| CA-08 | Dos privados crean un colegio con el mismo nombre y RBD que uno institucional | Se crean tres instancias independientes y solo la institucional aparece en el catálogo público. |
| CA-09 | Un privado intenta consultar datos de otro espacio | Las políticas de acceso rechazan la consulta y cualquier modificación. |
| CA-10 | El superadmin deshabilita una cuenta con sesión activa | Se bloquea su siguiente lectura o escritura protegida en cualquier colegio y se conserva el historial firmado. |
| CA-11 | Un usuario manipula el formulario, metadatos o RPC para asignarse `superadmin` | La operación es rechazada. |
| CA-12 | Se aprueba un perfil docente ya existente y se ejecuta el flujo de acompañamiento | Las observaciones, acuerdos y firmas respetan las reglas existentes con la nueva autorización por membresía. |
| CA-13 | Un docente se registra introduciendo un código privado válido | Se crea una cuenta pendiente y una solicitud para el colegio privado correspondiente. |
| CA-14 | El dueño privado aprueba a un docente de su colegio | Activa esa membresía y, si estaba pendiente, su perfil docente. Puede consultar y firmar únicamente sus propios expedientes de ese colegio. |
| CA-15 | Un privado intenta aprobar o deshabilitar una membresía de otro espacio | La operación es rechazada por el servidor. |
| CA-16 | Un docente con cuenta existente se incorpora a dos colegios institucionales y tres privados | Se conserva una sola cuenta y se registran cinco membresías independientes. |
| CA-17 | Un docente activo en Colegio A solicita acceso al Colegio B | Puede seguir usando Colegio A y consultar el estado pendiente de Colegio B hasta su aprobación. |
| CA-18 | Un administrador deshabilita la membresía del Colegio B de un docente activo en A y B | Se bloquea el acceso a B y se conserva el acceso a A. |
| CA-19 | Se ingresa un código inválido o revocado, o se reintenta una inscripción existente | Los códigos no válidos son rechazados. El reintento válido conserva la membresía sin duplicarla. |
| CA-20 | Un privado intenta habilitar una membresía de un docente con bloqueo global | La operación local no restituye el acceso. La reactivación global se reserva al superadmin. |
| CA-21 | Un docente pertenece al mismo colegio físico en tres espacios distintos | Puede cambiar de espacio y consultar únicamente los expedientes propios de cada instancia, siempre que su membresía esté activa. |

## 11. Decisiones de implementación

1. La cuenta inicial de superadmin se creó con el correo autorizado por el propietario. La activación se completa al confirmar el correo e iniciar sesión.
2. Un establecimiento institucional dispone de un único RBD en el catálogo público; un superadmin puede crear colegios institucionales en el espacio de plataforma.
3. El inventario de producción previo a la migración no contenía usuarios, colegios ni procesos. La migración conserva IDs y prepara la aprobación de eventuales registros preexistentes.
4. El rol docente admite una cuenta con múltiples membresías y el acceso por código a los colegios privados. Cada aprobación y bloqueo local se aplica al colegio correspondiente.
