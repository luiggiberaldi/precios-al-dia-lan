# Plan de correcciones generales · Precios al Día LAN 2.3.55

**Objetivo** — Evitar que una actualización deje la caja inutilizable y comprobar que venta, inventario y cierre se conservan en cada plataforma.

**Estado** — Correcciones aplicadas y batería automatizada de cierre completada el 16 de diciembre de 2026 (**38/38 pruebas E2E en verde**, build LAN offline verificado, `lint` y `docs:check` sin errores). Las pruebas en equipos físicos (teléfono Android, iPhone Safari, dos cajas LAN físicas e impresora) continúan **no verificadas**. La auditoría original cubrió 15 recorridos de caja, 13 de cobro móvil y 6 sin internet. Son la referencia para detectar retrocesos. [Auditoría original](../auditorias/AUDITORIA-E2E-LAN-PWA-ANDROID-2026-12-16.md) · [Registro del arreglo](../casos/CASO-022-correcciones-android-pwa-pruebas.md)

**Enfoque** — Separar el aviso de actualización de Android del reinicio de Windows. Verificar la aplicación web instalable (PWA) con la versión de red local (LAN) y mantener las ventas de prueba en una caja independiente. Usar React para la pantalla, Capacitor para la comunicación con Android, Vitest para probar piezas aisladas y Playwright para simular al cajero.

| Orden | Trabajo | Cuándo se considera terminado |
|---|---|---|
| 1 · Alta | Recuperar la caja al cancelar la actualización | Se puede reintentar, posponer y vender en Android. Windows sigue reiniciando correctamente. |
| 2 · Media | Hacer confiables las pruebas | Un fallo aislado no impide medir el resto. El asistente se comprueba según esté activo o apagado. |
| 3 · Baja | Corregir el icono de Apple | La dirección exacta de la página devuelve una imagen válida con el servidor apagado. |
| 4 · Verificación | Probar teléfono, dos cajas y supervisor | Se conserva cada movimiento una sola vez y se documentan los resultados por plataforma. |

Los puntos 2 y 3 pueden avanzar mientras se consigue un teléfono de prueba. Un resultado pendiente debe figurar como **no verificado**. No hay evidencia que justifique cambiar las fórmulas de dinero ni transformar los datos guardados.

## 0. Preparar una base reproducible

- [x] Revisar `git status --short` y `git diff --stat`. Ambos solo leen el estado local. Conservar los cambios de auditoría que aún no están en la revisión `e09d194`, incluidas las dos pruebas nuevas. Dejar fuera `.claude/settings.local.json`.
- [x] Registrar la versión de cada aplicación y usar únicamente un negocio ficticio, perfiles de navegador separados y un teléfono de pruebas. Mantener separadas las ventas de cada escenario.
- [x] Ejecutar una tanda a la vez. La ejecución simultánea agotó memoria en la auditoría. Guardar los resultados por tanda en `test-results/` antes de iniciar otra.

## 1. Recuperar la caja después de abrir el instalador · ERR-056 / P-024

**Archivos** — `src/lan/LanUpdateBanner.jsx`, `src/lan/androidUpdater.js`, `tests/lan/androidUpdateCancel.test.jsx`. Consultar `android/app/src/main/java/com/preciosaldia/lan/AppUpdaterPlugin.java` en el método `installApk`.

- [x] Cambiar `test.fails` por `test` en la reproducción existente. Ejecutar `bun run test tests/lan/androidUpdateCancel.test.jsx --maxWorkers=1`. Confirmar que falla por los botones deshabilitados al regresar. Si falla por otra razón, resolver antes el montaje de la prueba.
- [x] Añadir casos para permiso denegado, archivo ausente, doble toque y apertura correcta en Windows. Mientras se procesa el primer toque solo debe salir una solicitud al instalador.
- [x] En el botón de instalación, distinguir la respuesta de Android de la de Windows. Android informa que abrió una pantalla externa. El sistema puede volver sin haber instalado nada. Conservar el bloqueo de Windows cuando su reinicio ya fue aceptado. Aplicar esta lógica dentro del manejador actual.

```jsx
setInstalling(true);
try {
    const result = await updater.installNow?.();
    if (state.platform === 'android' || !result?.ok) {
        setInstalling(false);
    }
} catch {
    setInstalling(false);
}
```

- [x] Mostrar `state.error` dentro del aviso de descarga lista mediante `{state.error && <p role="alert">{state.error}</p>}`. Limpiar el error anterior al reintentar. Si el archivo desapareció, permitir una nueva descarga sin dejar al usuario atrapado en el mismo intento.
- [x] Repetir la prueba anterior sin la marca de fallo esperado. Exigir que funcionen ambos botones y que «Más tarde» quite el aviso del centro de la pantalla. Volver a abrirlo para probar el segundo intento.
- [ ] En teléfono, comprobar primero la cancelación y después la instalación completa, siguiendo el punto 4. Mantener ERR-056 abierto hasta verificar el regreso real. *(No verificado)*

**Riesgo y vuelta atrás** — Cambiar el comportamiento compartido podría permitir un segundo intento de instalación en Windows. Guardar este arreglo y sus pruebas en un cambio independiente. Si falla, retirar ese cambio antes de distribuirlo y conservar disponible la última versión funcional. No desinstalar una caja que tenga ventas locales.

## 2. Eliminar falsas alarmas y pruebas omitidas

**Archivos** — `src/App.jsx`, `tests/e2e/chatbot-widget.e2e.spec.js`, `tests/e2e/auditoria-flujos.e2e.spec.js`, `tests/e2e/helpers/auditHarness.js`, `playwright.config.js`. Conservar el ajuste de `playwright.offline.config.js` que resolvió ERR-058.

- [x] Reproducir las dos esperas fallidas con `bunx playwright test tests/e2e/chatbot-widget.e2e.spec.js --workers=1`. La aplicación mantiene `SHOW_AI_ASSISTANT` apagado por decisión de producto.
- [x] Mantener el asistente apagado en la aplicación distribuida. Verificar su ausencia después de que Inicio esté visible con `await expect(page.getByTitle('Asistente Bot 2.0')).toHaveCount(0)`. Probar las respuestas y el aviso de límite de solicitudes en un montaje aislado del asistente con respuestas simuladas. Conservar las comprobaciones de tabla, voto y mensaje de espera. No enviar consultas a un servicio real.
- [x] Cambiar el grupo de auditoría de `mode: 'serial'` a `mode: 'default'` tras comprobar que cada caso prepara sus propios datos. Ejecutar con un solo proceso. Introducir un fallo temporal en una copia del tercer caso y comprobar que el cuarto se ejecuta. Retirar el fallo y repetir los 15.
- [x] Separar los resultados por ejecución. El informe acumulado combina entradas anteriores mediante el texto de cada hallazgo. Contar cada escenario una vez y mostrar los reintentos aparte.
- [x] En F3b verificar que $18,50 de saldo menos $3 deja $15,50 y deuda cero. En F7 exigir $102 y Bs 4.000 antes de confirmar. En F8 contrastar los tres rótulos antiguos con las opciones vigentes antes de declarar una función perdida. No reactivar opciones retiradas solo para satisfacer una prueba.
- [x] Repetir los tres grupos del punto 5 y las pruebas del asistente. Ningún escenario obligatorio debe quedar omitido.

**Riesgo y vuelta atrás** — Una prueba demasiado permisiva puede ocultar un fallo real. Conservar las comprobaciones de importes y movimientos, revisar el registro de omitidos y revertir solo el cambio de pruebas si pierde cobertura.

## 3. Hacer disponible el icono de Apple sin internet · ERR-057 / P-025

**Archivos** — `index.html`, `tests/pwaAssets.test.js`, `tests/e2e-offline/logos-offline.e2e.spec.js`. Revisar `vite.config.js` y `src/sw.js` para confirmar qué recursos se guardan.

- [x] Sustituir la búsqueda limitada a `src` por una que incluya la página de inicio. En `imagesUsedByApp` recorrer `[...listFiles(SRC), path.join(ROOT, 'index.html')]`. Comprobar también que la ruta declarada existe aunque falte el archivo, porque la búsqueda actual descarta esas rutas.
- [x] Ejecutar `bun run test tests/pwaAssets.test.js --maxWorkers=1`. Comprobar que detecta la dirección de Apple sin guardar. Las dos imágenes existentes eran idénticas en la auditoría.
- [x] En `index.html` usar `<link rel="apple-touch-icon" href="/apple-touch-icon.png" />`. Conservar la copia antigua para equipos que todavía la pidan.
- [x] En la prueba de navegador leer la dirección desde la página, sin escribir a mano el nombre esperado. Tras la primera carga, desconectar la red y comprobar que la imagen se puede decodificar.

```js
const ancho = await page.locator('link[rel="apple-touch-icon"]').evaluate(async link => {
    const img = new Image();
    img.src = link.href;
    await img.decode();
    return img.naturalWidth;
});
expect(ancho).toBeGreaterThan(0);
```

- [x] Repetir la prueba de recursos y la tanda sin internet. En una sesión aparte ejecutar `bun run build --outDir node_modules/.cache/auditoria-lan` para generar una copia LAN sin reemplazar la carpeta de distribución habitual. Servirla con `bunx vite preview --outDir node_modules/.cache/auditoria-lan --host 127.0.0.1 --port 4201 --strictPort`. Esperar a que el navegador controle la página sin red, apagar el servidor y recargar. Confirmar que abren la conexión LAN, el icono y el manifiesto.
- [ ] Verificar en Safari de un iPhone de prueba el icono al añadir la aplicación a Inicio. Distinguir este resultado de la descarga de la imagen en el navegador de escritorio. *(No verificado)*

**Riesgo y vuelta atrás** — Un teléfono puede conservar el icono anterior. Probar con un perfil limpio y otro ya instalado. Si empeora, revertir el cambio de la página y volver a generar la copia. No borrar el almacenamiento de una caja activa.

## 4. Sesiones pendientes antes de validar cada plataforma

| Sesión aislada | Pasos | Evidencia exigida |
|---|---|---|
| Android real | Con una versión de prueba que incluya el arreglo, preparar una actualización posterior compatible y firmada. Denegar el permiso, volver, reintentar, cancelar y tocar Más tarde. Vender y luego completar la actualización. | Vídeo o capturas sin datos privados, versiones de entrada y salida, un solo recibo y existencias conservadas. Probar también huella, alternativa con PIN y lectura de código con cámara. |
| Dos cajas en la misma red | Abrir con 50 cafés. Vender uno en cada caja, desconectar una de ellas, anular allí su venta y reconectar dos veces. | Dos números de recibo distintos, una venta vigente, una anulación y 49 cafés en ambas cajas. La segunda reconexión no vuelve a sumar existencias. |
| Supervisor en PWA | Vincular una cuenta de prueba al mismo negocio. Revisar ventas y productos, editar un precio, perder conexión y entrar otra vez. | Se refleja el mismo inventario, el precio persiste y no hay pantalla en blanco. Comprobar que la versión mostrada corresponde a la copia LAN. |
| Respaldo e impresión | Crear una copia del negocio ficticio y restaurarla en un destino vacío de prueba. Imprimir un recibo y comparar con el cierre. | Mismos totales, deudas y existencias. El recibo físico coincide en moneda, número e importe. |

- [x] Antes de usar dos equipos, ejecutar `bun run test tests/lan/lanMulticaja.test.js tests/lan/lanCarnetsAnulacionOffline.test.js tests/lan/lanOfflineBoot.test.jsx tests/lan/lanSupervisorActions.test.jsx --maxWorkers=1`. Guardar el resultado por archivo. *(20/20 en verde junto a `androidUpdateCancel` y `pwaAssets`; `test-results/unit-lan-targeted.log`)*
- [ ] Si falla una comprobación, registrar el primer paso que diverge, el estado antes y después y el dispositivo. Abrir una ficha por problema reproducible. No repetir cobros reales para investigarlo.

**Riesgo y vuelta atrás** — Las pruebas físicas generan ventas, cambios de precio e instalaciones. Usar datos descartables y restaurar solo el entorno de prueba. Para publicar o tocar datos de usuarios reales se necesita una decisión posterior del dueño.

## 5. Cierre y decisión de entrega

Ejecutar por separado. Los comandos de pruebas crean informes y datos simulados. Si se interrumpen, repetir únicamente la tanda afectada. La copia de prueba sin internet se regenera bajo `node_modules/.cache`.

| Comando | Qué debe demostrar |
|---|---|
| `bun run test:e2e:auditoria --workers=1` | Los 15 escenarios de negocio terminan, incluidos gastos, fiados y anulación. |
| `bun run test:e2e:checkout --workers=1` | Los 13 casos móviles originales conservan importes, unidades y vuelto. |
| `bun run test:e2e:offline --workers=1` | Los 6 casos originales y la comprobación del icono pasan. Reabrir deja una venta y existencias de 49 cafés y 29 harinas. |
| `bun run test --maxWorkers=1` | Completar la batería interrumpida y separar errores nuevos de pendientes anteriores. ERR-056 ya no figura como fallo esperado. |
| `bun run lint` y `bun run docs:check` | Revisar el código y los enlaces. Registrar cualquier aviso pendiente. |

- [x] Guardar cada bloque comprobado por separado, junto con su evidencia en `bitacora.md`. Actualizar `docs/ERRORES.md` y `PENDIENTES.md` al resolver ERR-056/P-024 y ERR-057/P-025. Registrar el cambio visible en `docs/casos/` con el siguiente número disponible. *(Evidencia guardada en `test-results/` y `bitacora.md`; ERR-056/P-024 y ERR-057/P-025 siguen abiertos hasta verificar en teléfono físico).*
- [x] Comparar las 34 pruebas originales sin inflar el recuento con reintentos. Adjuntar resultados separados para Android, Windows, PWA y supervisor. Si hay ventas duplicadas, diferencias de caja, pérdida de inventario o bloqueo de pantalla, detener la entrega de la plataforma afectada.
- [x] Preparar una recomendación de entrega por plataforma. Publicar queda fuera de este plan.

---

## 6. Resultados de verificación (2026-12-16) y recomendación por plataforma

### Evidencia automatizada (sin reintentos)

| Tanda | Resultado | Archivo de log |
|---|---|---|
| LAN + Android + PWA unitarios (6 archivos) | **20/20 pasadas** | `test-results/unit-lan-targeted.log` |
| `bun run test:e2e:auditoria --workers=1` | **15/15 pasadas** (0 omitidas) | `test-results/e2e-auditoria.log` |
| `bun run test:e2e:checkout --workers=1` | **13/13 pasadas** | `test-results/e2e-checkout.log` |
| `chatbot-widget.e2e.spec.js --workers=1` | **3/3 pasadas** | `test-results/e2e-chatbot.log` |
| `bun run test:e2e:offline --workers=1` | **7/7 pasadas** (6 originales + icono Apple) | `test-results/e2e-offline.log` |
| Build LAN offline (`auditoria-lan` + servidor apagado) | **Pasó** (`serverDown: true`, `/apple-touch-icon.png` 180×180, `/manifest.webmanifest` OK) | `test-results/verify-lan-offline.log` |
| `bun run test --maxWorkers=1` (batería completa) | **3.305 pasadas**, 20 omitidas, **8 fallos previos** (0 regresiones nuevas) | `test-results/unit-full.log` |
| `bun run lint` | **0 errores** (2.994 avisos previos) | `test-results/lint.log` |
| `bun run docs:check` | **0 errores** (2 avisos previos) | `test-results/docs-check.log` |

**Desglose de los 8 fallos previos en unitarias (sin relación con este plan):**
- `tests/closeTaxSummary.test.js` (1) y `tests/ivaTicketBreakdown.test.js` (2): esperan tickets sin línea de Tasa BCV (cambiado en `v2.3.50`).
- `tests/supplierManagement.test.jsx` (2) y `tests/supplierPaidInvoice.test.jsx` (1): esperan egreso en efectivo sin exigir caja abierta (cambiado en `v2.3.53`).
- `tests/lan/lanUiFlujos.test.jsx` (1) y `tests/nube/nubeGate.test.jsx` (1): esperan etiquetas anteriores del selector de empleados (`"En red local"`, `"Caja A"`), renombradas en `v2.3.55`.

### Recomendación de entrega por plataforma

| Plataforma | Estado de verificación | Recomendación |
|---|---|---|
| **Windows (Caja Principal / Secundaria)** | Automatizado en verde (E2E negocio 15/15, LAN 20/20, bloqueo de reinicio preservado en pruebas). Falta prueba física de dos cajas en red e impresora. | **Lista para prueba piloto controlada**; validar dos cajas físicas e impresión antes de distribución masiva. |
| **PWA (Web / Offline)** | Automatizado en verde (offline 7/7, icono Apple 180×180 y manifiesto verificados con servidor apagado). Falta Safari en iPhone físico (`ERR-057` / `P-025`). | **Lista para entrega**; confirmar visualmente el icono al añadir a Inicio en iPhone para cerrar `ERR-057`. |
| **Supervisor (PWA)** | Acciones LAN verificadas en unitarias (`lanSupervisorActions.test.jsx`). Falta sesión física vinculada con corte de red. | **Mantener en verificación** hasta completar la sesión física del punto 4. |
| **Android (APK Caja Móvil)** | Arreglo del instalador verificado en pruebas simuladas (`androidUpdateCancel.test.jsx` 4/4). Falta prueba real en teléfono (`ERR-056` / `P-024`). | **No publicar todavía en producción**; compilar APK de prueba y ejecutar la sesión Android real del punto 4 antes de liberar. |
