# Nidito: manual de operación

## Antes de abrir al público (una vez)
1. **Proyecto de pruebas separado** (por ejemplo `nidito-staging`): pruebas de compra, reglas nuevas y la política CSP se prueban allí primero.
2. **Plan Blaze con presupuesto**: Google Cloud > Facturación > Presupuestos y alertas. Alertas al 50%, 90% y 100% de, por ejemplo, US$20 al mes. Un presupuesto solo avisa, no corta el gasto: si llega al 100%, activar el interruptor `readOnly` (abajo) mientras se investiga.
3. **Copias de seguridad de Firestore**:
   - Recuperación a un punto en el tiempo (7 días): `gcloud firestore databases update --database='(default)' --enable-pitr`
   - Copia diaria con retención de 14 días: `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=14d`
   - Probar una restauración en el proyecto de pruebas antes del lanzamiento: `gcloud firestore databases restore --source-backup=... --destination-database=restore-test`
4. **App Check**: registrar las apps (Play Integrity en Android, App Attest en iOS, reCAPTCHA Enterprise en la web), dejarlo primero en modo "monitorear" una semana, y luego "exigir" en Firestore. Después poner `ENFORCE_APP_CHECK = true` en `functions/index.js`.
5. **Autenticación**: activar protección contra enumeración de correos, política de contraseñas y límites de registro.
6. **Errores**: crear un proyecto en Sentry y poner su clave de carga en `sentryLoaderKey` (`public/app-config.js`). Para fallos nativos, sumar Crashlytics cuando existan los archivos de Firebase.

## Interruptores de emergencia (consola de Firestore, colección `config`, documento `app`)
- `readOnly: true`  → nadie puede escribir; la app muestra "en mantenimiento". Poner `false` para reabrir.
- `minBuild: N`     → las versiones de la tienda con `appBuild` menor ven "actualiza la app".

## Publicar con red de seguridad
- **Google Play**: lanzamiento gradual (1% → 5% → 20% → 50% → 100%), mirando fallos entre pasos. Se puede detener o dar marcha atrás subiendo una versión corregida; no se puede "desinstalar" a quien ya la tiene, por eso existe `minBuild`.
- **App Store**: activar "liberación por fases" (7 días).
- **Web**: GitHub Pages se publica desde `main`; revertir es `git revert` del cambio y subir.
- **Reglas de Firestore**: antes de publicar, `npm test` y las pruebas de reglas deben pasar; guardar una etiqueta de git por cada despliegue (`git tag rules-2026-12-19`) para volver con `git checkout <etiqueta> -- firestore.rules && firebase deploy --only firestore:rules`.
- **Funciones**: igual, con `firebase deploy --only functions` desde la etiqueta anterior.

## Si algo sale mal
| Síntoma | Qué hacer |
|---|---|
| Gasto de Firebase sube de golpe | `readOnly: true`, mirar uso en la consola, revisar App Check y la última versión |
| Familias dicen que no pueden anotar | Revisar `config/app.readOnly` y el plan de esa familia (`families/{id}`); si pagó y no se activó, mirar el webhook en RevenueCat y los registros de la función |
| Se borró algo por error | Restaurar la copia o el punto en el tiempo a una base nueva, copiar solo lo necesario |
| Se filtró una clave | Rotarla (RevenueCat, secreto del webhook, llave de firma de Play no se puede cambiar: avisar a Google), revisar el historial de git |
| Un cliente pide sus datos o su borrado | Ajustes > Exportar (CSV) y Eliminar mi cuenta; si no puede entrar, borrar desde la consola con la función `deleteAccount` o a mano, y responder en menos de 30 días |

## Costos: modelo y vigilancia
- Cada apertura en frío de la app lee unos 360 documentos (últimos 14 días + ajustes). Con 3 aperturas al día son ~1.200 lecturas por familia al día; con 10, ~3.700.
- Cada escritura cuesta además hasta 3 lecturas internas de las reglas.
- Con los precios supuestos (US$0,06 por 100.000 lecturas): 1.000 familias ≈ US$22 a US$67 al mes; 10.000 familias ≈ US$225 a US$673 al mes, frente a ingresos de unos US$4.200 por cada 1.000 suscriptores. Confirmar los precios de la región `southamerica-west1` en la consola.
- Si el costo por familia sube: bajar la ventana viva de 14 a 7 días y calcular el Resumen en un documento diario (ver plan), o activar la caché más agresiva.
- Revisar cada semana: lecturas por día, instancias de funciones, errores de Sentry, y la tabla de planes (demo, mensual, anual, vencido).

## Prueba de carga
`npx firebase-tools emulators:exec --only firestore --project demo-load "node tests/load.mjs 300"`: simula familias abriendo la app y anotando a la vez, con las reglas reales. Comprueba que no falle nada y calcula las lecturas; la velocidad del emulador no representa a producción. La prueba real de latencia se hace en el proyecto de pruebas con Firebase Test Lab o k6 antes de una campaña de publicidad.
