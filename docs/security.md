# Nidito: seguridad y privacidad (revisión previa al lanzamiento, 19-dic-2026)

## Mapa de datos
| Dato | Dónde | Quién lo ve | Se borra |
|---|---|---|---|
| Correo, nombre, método de ingreso | Firebase Auth | solo la cuenta | al eliminar la cuenta |
| Fecha en que aceptó los términos | `users/{uid}` | solo la cuenta | al eliminar la cuenta |
| Familia, plan, fechas de prueba/suscripción | `families/{id}` | los dos miembros | al irse la última persona |
| Nombre y correo de papá/mamá | `families/{id}/members` | los dos miembros | al salir |
| Nombre, nacimiento, sexo, ajustes del hijo | `babies/{id}`, `meta/settings` | los dos miembros | al irse la última persona |
| Registros (sueño, comida, pañales, pantalla) | `babies/{id}/events` | los dos miembros | idem; borrar uno a uno siempre se puede |
| Compras | RevenueCat, Apple, Google | titular | según cada proveedor |

No hay publicidad, ni analítica con datos personales, ni venta o cesión de datos.

## Qué cubren hoy las reglas de Firestore (probado: 66 casos en `tests/rules.test.mjs`)
- Solo los dos miembros de una familia leen o escriben sus datos; nadie más, ni con sesión iniciada.
- Dos puestos por familia (papá y mamá); el puesto solo se toma junto con el documento de miembro, así nadie "reserva" el lugar en la familia de otro.
- El código de invitación: 10 caracteres sin ambigüedades (unos 10^15 combinaciones), vence a los 7 días, se renueva solo al abrirse los ajustes, y solo sirve si queda un puesto libre.
- Un teléfono no puede cambiar: dueño, plan, fechas de prueba o suscripción, contador de eventos de pago. Solo el servidor (webhook de RevenueCat) o la consola.
- Cada documento se valida: campos permitidos, tipos y tamaños (entradas, ajustes, hijos, miembros, invitaciones, usuario). Impide guardar basura o documentos enormes.
- Sin plan activo, la app queda en solo lectura; ver, exportar y borrar siempre se puede.
- Interruptor de emergencia: `config/app` → `readOnly: true` detiene todas las escrituras al instante.
- Sin acceso a listados de usuarios, familias ni invitaciones.

## Ingreso
- Google, Apple (iPhone) y correo. Las cuentas de correo deben confirmar el correo antes de entrar (evita que alguien registre una contraseña con el correo de otra persona).
- Activar en la consola de Firebase: **protección contra enumeración de correos**, **política de contraseñas** (mínimo 8) y **límite de registros por IP**.

## Cloud Functions
- Webhook de RevenueCat: método POST, clave secreta guardada en Secret Manager y comparada en tiempo constante, ignora eventos viejos o desconocidos, máximo 10 instancias.
- `deleteAccount`: exige un inicio de sesión de los últimos 10 minutos, máximo 5 instancias; borra familia, hijos, entradas, invitaciones y la cuenta de acceso.
- **App Check** está preparado en el código (`ENFORCE_APP_CHECK` en `functions/index.js`) pero apagado hasta registrar las apps en la consola.

## Android, iOS y el repositorio
- Android: copia de seguridad en la nube y transferencia entre teléfonos **desactivadas** (el almacenamiento de la app guarda la sesión y una copia sin conexión de los registros).
- No se publican claves: `google-services.json`, `GoogleService-Info.plist`, llaves de firma van a secretos de GitHub, y una prueba falla si alguien los sube al repositorio. La configuración web de Firebase es pública por diseño; la protegen las reglas.
- GitHub: escaneo de secretos con bloqueo al subir activo, Dependabot semanal, `npm audit` en cada PR y cada lunes, y permisos mínimos en los flujos de CI.
- Exportar a CSV neutraliza fórmulas (`=`, `+`, `-`, `@`) para que una hoja de cálculo no ejecute texto de otra persona.
- Todo texto que escribe el usuario se escapa antes de mostrarse.

## Riesgos aceptados o pendientes
1. **Sin límite de frecuencia real por usuario**: Firestore no permite limitar escrituras por segundo en las reglas. Mitigación: App Check, validación de tamaño, tope de instancias de las funciones, alerta de presupuesto e interruptor `readOnly`.
2. **Política de contenido (CSP)** no activada: un error en la lista de dominios rompería el ingreso con Google. Activar solo después de probarla contra el proyecto de pruebas.
3. **Reglas antiguas** (`events` y `meta` de la versión 1): se borran del archivo cuando Cesar y Maybel hayan importado sus datos.
4. El consentimiento se registra con fecha, pero no hay aún pantalla para retirarlo (hoy se retira eliminando la cuenta).
5. Ley 21.719 (Chile) y GDPR: revisar con un abogado (base legal, aviso de transferencia internacional, plazos de respuesta, nombre del responsable).
